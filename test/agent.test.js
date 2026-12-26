// Runs the real page code and the real agent runtime, with a scripted stand-in for the model.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { ActionRegistry } from "../runtime/actions.js";
import { AgentNetwork, validateNetwork } from "../runtime/kernel.js";
import { runAgent } from "../runtime/runner.js";
import { TraceBus } from "../runtime/trace.js";
import { ScriptedModel } from "./stubs/scripted_model.mjs";
import { StubDocument } from "./stubs/stub_document.mjs";

const BASE = "http://localhost:8080", NETWORK = "course_drop_adviser";
const file = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");
globalThis.document = StubDocument.fromHtml(
  // The stand-in only knows ids written in the HTML; app.js adds the twelve custom-rule fields itself.
  await file("index.html") + [...(await file("js/app.js")).matchAll(/\["(\w+)", "[^"]+"\]/g)].map((m) => `<input id="c-${m[1]}">`).join(""),
  `${BASE}/`,
);
const { App } = await import("../js/app.js");
const { registerActions } = await import("../site-actions.js");
const bridge = await import("../bridge/bridge-actions.js");

const page = App.page;
const manifest = JSON.parse(await file("agent-manifest.json"));
const network = new AgentNetwork(JSON.parse(await file(`${NETWORK}.network.json`)), NETWORK);
const idOf = (name) => page.getPlan().courses.find((c) => c.name === name).id;

/** Lets the runtime run a list of scripted steps, and returns the model's view of it. */
async function converse(steps) {
  const actions = new ActionRegistry();
  await registerActions({ register: actions.register.bind(actions, { base: BASE, network: NETWORK }) });
  const llm = new ScriptedModel(steps);
  await runAgent({
    network, manifest, actions, llm, baseOrigin: BASE, displayOrigin: "localhost:8080", trace: new TraceBus(),
    isTop: true, frontMan: network.findFrontMan(), history: [], confirmWebsiteActions: async () => true,
  }, network.findFrontMan(), "test", null, []);
  return llm;
}

test("the network is valid and offers the page's four actions", async () => {
  assert.deepEqual(validateNetwork(network).errors, []);
  const llm = await converse([{ text: "Hello" }]);
  assert.deepEqual(llm.toolNames(0).filter((n) => n.startsWith("website_")).sort(),
    ["website_get_plan", "website_get_rules", "website_update_plan", "website_what_if"]);
});

test("get_plan gives the page's own numbers and says that the example is made up", async () => {
  const llm = await converse([{ tool: "website_get_plan", arguments: {} }, { text: "Done" }]);
  const { status, result } = llm.toolResults(1)[0];
  assert.equal(status, "succeeded");
  assert.equal(result.example, true);
  // By hand: 64.5 / 17 = 3.794 with every course, 57 / 14 = 4.07 without Signals.
  assert.equal(result.result.keepEverything.gpa, "3.79");
  assert.equal(result.result.keepEverything.nextScholarship, "1/3 of tuition");
  assert.equal(result.result.afterDropping.gpa, "4.07");
  assert.equal(result.result.afterDropping.nextScholarship, "None");
  assert.match(result.result.afterDropping.reasons[0], /14 credits would remain; the scholarship needs 15/);
  assert.equal(result.result.nextLevelUp.from, "keeping everything", "14 credits can't be fixed by grades");
  assert.equal(result.result.effectOnNextTuition, "About ₩1,666,667 more to pay");
});

test("what_if changes nothing on the page", () => {
  const before = page.getPlan();
  const r = page.whatIf({ drop: [], grades: [{ id: idOf("Signals and Systems"), grade: "A+" }] });
  // By hand: 70.5 / 17 = 4.147.
  assert.equal(r.result.keepEverything.gpa, "4.14");
  assert.equal(r.result.keepEverything.nextScholarship, "1/2 of tuition");
  assert.equal(r.result.afterDropping, undefined);
  assert.deepEqual(page.getPlan(), before);
  assert.equal(page.whatIf({ drop: ["c999"] }).ok, false);
});

test("update_plan replaces the example with real courses, and Undo brings the page back", () => {
  const before = page.getPlan();
  const after = page.updatePlan({ semester: 6, creditsBefore: 88, courses: [
    { name: "Algorithms", credits: 3, grade: "A+" }, { name: "Physics", credits: 3, grade: "C+", drop: true },
  ] });
  assert.equal(after.example, false);
  assert.deepEqual(after.courses.map((c) => [c.name, c.drop]), [["Algorithms", false], ["Physics", true]]);
  assert.equal(after.semester, 6);
  assert.equal(document.getElementById("undo").hidden, false);
  // A second change edits by id and keeps the other course.
  const edited = page.updatePlan({ courses: [{ id: after.courses[1].id, grade: "B0", drop: false }] });
  assert.deepEqual(edited.courses.map((c) => [c.name, c.credits, c.grade, c.drop]), [["Algorithms", 3, "A+", false], ["Physics", 3, "B0", false]]);
  document.getElementById("undo").dispatch("click");
  assert.deepEqual(page.getPlan(), after);
  assert.equal(document.getElementById("undo").hidden, true);
  assert.notDeepEqual(after, before);
});

test("a refused change leaves the page as it was", () => {
  const before = page.getPlan();
  for (const bad of [
    { courses: [{ name: "No grade", credits: 3 }] },
    { courses: [{ name: "No credits", grade: "A0" }] },
    { courses: [{ name: "   ", credits: 3, grade: "A0" }] },
    { courses: [{ id: "c999", grade: "A0" }] },
    { removeIds: before.courses.map((c) => c.id) },
    { courses: Array.from({ length: 12 }, () => ({ name: "Extra", credits: 1, grade: "A0" })) },
  ]) {
    const r = page.updatePlan({ semester: 2, ...bad });
    assert.equal(r.ok, false, JSON.stringify(bad));
    assert.ok(r.reason);
    assert.deepEqual(page.getPlan(), before);
  }
});

test("other sites get two reads that never see this page", async () => {
  const shared = [];
  await bridge.registerActions({ register: (a) => shared.push(a) });
  assert.deepEqual(shared.map((a) => [a.name, a.effect, a.availability]), [["check_drop_plan", "read", "bridge"], ["get_rules", "read", "bridge"]]);
  for (const path of ["bridge/bridge-actions.js", "js/report.js", "js/rules-action.js", "js/engine.js", "js/rules.js"]) {
    assert.doesNotMatch(await file(path), /app\.js"|localStorage|document\./, path);
  }
  const check = shared[0].execute;
  const plan = { semester: 5, cohort: "2020-2", creditsBefore: 70, courses: [
    { name: "A", credits: 3, grade: "A+" }, { name: "B", credits: 3, grade: "A0" }, { name: "C", credits: 3, grade: "B+" },
    { name: "D", credits: 3, grade: "A0" }, { name: "E", credits: 3, grade: "C+", drop: true }, { name: "F", credits: 2, grade: "A+" },
  ] };
  const r = check(plan);
  assert.equal(r.keepEverything.nextScholarship, "1/3 of tuition");
  assert.equal(r.afterDropping.nextScholarship, "None");
  assert.equal(r.effectOnNextTuition, undefined, "no tuition was given, so no amount is made up");
  assert.equal(check({ ...plan, cohort: "toString" }).ok, false);
  assert.equal(check({ ...plan, courses: [] }).ok, false);
  assert.equal(check({ ...plan, courses: [{ name: "A", credits: 2.5, grade: "A0" }] }).ok, false);
});
