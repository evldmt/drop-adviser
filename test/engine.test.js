import test from "node:test";
import assert from "node:assert/strict";
import { INHA_CIS as R } from "../js/rules.js";
import { gpa, shareForGpa, evaluate, bestChoice, breakEvenGrade, waysUp } from "../js/engine.js";

const T = R.cohorts["2020-2"].tiers;
const NEW = R.cohorts["2024-2"].tiers;
const course = (id, credits, grade, extra = {}) => ({ id, name: id, credits, grade, retake: false, ...extra });
const plan = (courses, extra = {}) => ({ semester: 5, creditsBefore: 70, courses, ...extra });
const drop = (...ids) => new Set(ids);

const trap = plan([
  course("a", 3, "A+"), course("b", 3, "A0"), course("c", 3, "B+"),
  course("d", 3, "A0"), course("e", 3, "C+"), course("f", 2, "A+"),
]);

test("GPA is weighted by credits, counts F as 0 and leaves P out", () => {
  assert.equal(gpa([course("a", 3, "A+"), course("b", 1, "F")]), 13.5 / 4);
  assert.equal(gpa([course("a", 3, "A0"), course("b", 3, "P")]), 4);
  assert.equal(gpa([course("a", 3, "P")]), null);
});

test("each entry group has its own thresholds, and a GPA is never rounded up", () => {
  assert.equal(shareForGpa(4.3, T), 1);
  assert.equal(shareForGpa(4.3, NEW), 3 / 4);
  assert.equal(shareForGpa(4.299, T), 1 / 2);
  assert.equal(shareForGpa(2.99, T), 0);
});

test("the trap: dropping the weakest course raises the GPA and loses the scholarship", () => {
  const keep = evaluate(trap, drop(), R, T);
  const less = evaluate(trap, drop("e"), R, T);
  assert.equal(keep.share, 1 / 3);
  assert.ok(less.gpa > keep.gpa);
  assert.equal(less.gpaShare, 1 / 2);
  assert.equal(less.share, 0);
  assert.deepEqual(less.lost, [{ code: "remaining", have: 14, need: 15 }]);
});

test("official example: 15 credits, four A+ and one F gives GPA 3.6 but no scholarship", () => {
  // Registered for 18, withdrew from one 3-credit course.
  const p = plan([..."abcd"].map((id) => course(id, 3, "A+")).concat(course("e", 3, "F"), course("x", 3, "B0")));
  const r = evaluate(p, drop("x"), R, T);
  assert.equal(r.gpa, 3.6);
  assert.equal(r.share, 0);
  assert.deepEqual(r.lost, [{ code: "earned", have: 12, need: 15 }]);
});

test("15 registered credits are not enough, even with top grades", () => {
  const r = evaluate(plan([..."abcde"].map((id) => course(id, 3, "A+"))), drop(), R, T);
  assert.equal(r.share, 0);
  assert.equal(r.lost[0].code, "registered");
});

test("the 7th semester needs only 12 registered and 9 earned", () => {
  const four = [..."abcd"].map((id) => course(id, 3, "A+"));
  assert.equal(evaluate(plan(four, { semester: 7 }), drop("a"), R, T).share, 1);
  assert.equal(evaluate(plan(four, { semester: 6 }), drop(), R, T).share, 0);
});

test("dropping two courses loses the scholarship even with enough credits", () => {
  const p = plan([..."abcdefg"].map((id) => course(id, 3, "A+")));
  assert.equal(evaluate(p, drop("a"), R, T).share, 1);
  assert.equal(evaluate(p, drop("a", "b"), R, T).lost[0].code, "too-many-drops");
});

test("a retaken course cannot be dropped, and one course must stay", () => {
  const p = plan([course("a", 3, "A0", { retake: true }), course("b", 3, "A0")]);
  assert.equal(evaluate(p, drop("a"), R, T).blocked[0].code, "retake");
  assert.equal(evaluate(plan([course("a", 3, "A0")]), drop("a"), R, T).blocked[0].code, "none-left");
});

test("there is no next-semester scholarship after the 8th semester", () => {
  assert.equal(evaluate({ ...trap, semester: 8 }, drop(), R, T).lost[0].code, "last-semester");
});

test("graduation: credits left are spread over the regular semesters left", () => {
  const g = evaluate(trap, drop(), R, T).graduation;
  assert.deepEqual([g.left, g.semesters, g.onTime], [43, 3, true]);
  assert.equal(evaluate({ ...trap, creditsBefore: 50 }, drop(), R, T).graduation.onTime, false);
  assert.equal(evaluate({ ...trap, semester: 8, creditsBefore: 113 }, drop(), R, T).graduation.onTime, true);
  assert.equal(evaluate({ ...trap, semester: 8, creditsBefore: 112 }, drop(), R, T).graduation.onTime, false);
});

test("best choice keeps everything in the trap, and drops a coming F when credits allow", () => {
  assert.equal(bestChoice(trap, R, T).ids.size, 0);
  const p = plan([..."abcde"].map((id) => course(id, 3, "A0")).concat(course("x", 3, "F")));
  assert.deepEqual([...bestChoice(p, R, T).ids], ["x"]);
});

test("break-even grade: the lowest grade that makes keeping the course worth it", () => {
  // 5 x 3 credits of A0 = 60 points; dropping gives GPA 4.0, one half.
  const p = plan([..."abcde"].map((id) => course(id, 3, "A0")).concat(course("x", 3, "C0")));
  assert.deepEqual(breakEvenGrade(p, "x", drop(), R, T), { grade: "A0", always: false });
  // In the trap dropping leaves nothing, so keeping can never be worse.
  assert.deepEqual(breakEvenGrade(trap, "e", drop("e"), R, T), { grade: "F", always: true });
});

test("a semester GPA below 1.70 raises an academic warning", () => {
  assert.equal(evaluate(plan([course("a", 3, "D+")]), drop(), R, T).warning, true);
  assert.equal(evaluate(plan([course("a", 3, "C0")]), drop(), R, T).warning, false);
});

test("ways up: one better grade that reaches the next level", () => {
  // 64.5 points over 17 credits; GPA 4.0 needs 68. Only the C+ has enough room.
  const up = waysUp(trap, drop(), R, T);
  assert.equal(up.target, 1 / 2);
  assert.deepEqual(up.single, [{ id: "e", from: "C+", to: "A0", steps: 3 }]);
});

test("ways up: several small improvements when one course is not enough", () => {
  // Six A0 courses: GPA 4.3 needs 5.4 more points, and each A+ adds 1.5.
  const p = plan([..."abcdef"].map((id) => course(id, 3, "A0")));
  const up = waysUp(p, drop(), R, T);
  assert.equal(up.target, 1);
  assert.equal(up.single.length, 0);
  assert.equal(up.together.length, 4);
  const better = { ...p, courses: p.courses.map((c) => ({ ...c, grade: up.together.find((u) => u.id === c.id)?.to ?? c.grade })) };
  assert.equal(evaluate(better, drop(), R, T).share, 1);
});

test("ways up: passing an F can bring the credits back", () => {
  const p = plan([..."abcde"].map((id) => course(id, 3, "A0")).concat(course("x", 2, "F")));
  p.courses[4].credits = 2; // 14 earned, 16 registered
  const up = waysUp(p, drop(), R, T);
  assert.ok(up.single.some((s) => s.id === "x"));
});

test("ways up: nothing to suggest at the top, with missing credits, or above the retake limit", () => {
  const top = plan([..."abcdef"].map((id) => course(id, 3, "A+")));
  assert.equal(waysUp(top, drop(), R, T), null);
  assert.equal(waysUp(trap, drop("e"), R, T), null);
  const retakes = plan([..."abcdef"].map((id) => course(id, 3, "A0", { retake: true })));
  assert.equal(waysUp(retakes, drop(), R, T), null);
});
