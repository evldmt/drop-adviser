// The page: reads the form into `state`, asks engine.js for the answer, draws it.
// `App.page` at the end is what the assistant may use. It calls the same code as the form.

import { INHA_CIS, GRADES } from "./rules.js";
import { evaluate, bestChoice, breakEvenGrade, waysUp } from "./engine.js";
import { MAX_COURSES, blockedText, courseProblem, credits, gpaText, listNames, lostText as lostWords, pace, report, shareText, won } from "./report.js";

const $ = (id) => document.getElementById(id);
const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const KEY = "drop-adviser";

// ---------- State ----------

let lastId = 0;
const course = (name, credits, grade, dropped = false) =>
  ({ id: `c${++lastId}`, name, credits, grade, retake: false, dropped });

const EXAMPLES = {
  trap: () => [
    course("Data Structures", 3, "A+"), course("Linear Algebra", 3, "A0"),
    course("Technical Writing", 3, "B+"), course("Computer Networks", 3, "A0"),
    course("Signals and Systems", 3, "C+", true), course("Python Lab", 2, "A+"),
  ],
  rescue: () => [
    course("Data Structures", 3, "A0"), course("Linear Algebra", 3, "A0"),
    course("Technical Writing", 3, "A+"), course("Computer Networks", 3, "B+"),
    course("Korean Culture", 3, "A+"), course("Signals and Systems", 3, "F", true),
  ],
  blank: () => [course("", 3, "A0")],
};

const defaults = () => ({
  example: true,   // the courses are made up until the visitor changes something
  courses: EXAMPLES.trap(),
  cohort: "2020-2", semester: 5, before: 70, tuition: 5000000,
  custom: { on: false, registerMin: 12, earnMin: 12, maxDrops: 1, maxCredits: 18, graduationCredits: 120, totalSemesters: 8,
    gpa1: 4.0, pct1: 100, gpa2: 3.5, pct2: 50, gpa3: 3.0, pct3: 25 },
});

const CUSTOM_FIELDS = [
  ["registerMin", "Credits you must register for"], ["earnMin", "Credits you must earn"],
  ["maxDrops", "Drops allowed with a scholarship"], ["maxCredits", "Most credits per semester"],
  ["graduationCredits", "Credits to graduate"], ["totalSemesters", "Regular semesters"],
  ["gpa1", "Top level: GPA from"], ["pct1", "Top level: % of tuition"],
  ["gpa2", "Middle level: GPA from"], ["pct2", "Middle level: % of tuition"],
  ["gpa3", "Lowest level: GPA from"], ["pct3", "Lowest level: % of tuition"],
];

function load() {
  const base = defaults();
  try {
    const saved = JSON.parse(localStorage.getItem(KEY));
    if (saved?.courses?.length) {
      lastId = Math.max(0, ...saved.courses.map((c) => Number(String(c.id).slice(1)) || 0));
      return { ...base, ...saved, custom: { ...base.custom, ...saved.custom } };
    }
  } catch { /* storage can be off: start from the example */ }
  return base;
}
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* nothing to do */ }
}

let state = load();
let undoState = null;   // the page as it was before the assistant changed it

function activeRules() {
  const c = state.custom;
  if (!c.on) return { rules: INHA_CIS, tiers: INHA_CIS.cohorts[state.cohort].tiers };
  return {
    rules: { ...c, lateSemester: null, warningGpa: INHA_CIS.warningGpa },
    tiers: [1, 2, 3].map((n) => ({ gpa: c[`gpa${n}`], share: c[`pct${n}`] / 100 })),
  };
}

// ---------- Words ----------

const lostText = (l) => lostWords(l, state.custom.on);

function verdict(keep, drop, dropped) {
  const name = listNames(dropped);
  if (!dropped.length) return keep.share ? `On track for ${shareText(keep.share).toLowerCase()}` : "No scholarship next semester as things stand";
  if (drop.blocked.length) return "You can't drop this";
  if (state.semester >= activeRules().rules.totalSemesters) return `Dropping ${name}: check graduation first`;
  if (drop.share < keep.share) return drop.share ? `Dropping ${name} shrinks your scholarship` : `Dropping ${name} costs you the scholarship`;
  if (drop.share > keep.share) return `Dropping ${name} helps your scholarship`;
  return drop.share ? `Dropping ${name} doesn't change your scholarship` : "No scholarship either way";
}

// ---------- Drawing ----------

function drawEditor() {
  $("courses").innerHTML = state.courses.map((c, i) => {
    const n = escapeHtml(c.name.trim() || `course ${i + 1}`);
    return `<li data-id="${escapeHtml(c.id)}" class="${c.dropped ? "dropped" : ""}">
      <input class="name" data-f="name" value="${escapeHtml(c.name)}" placeholder="Course name" aria-label="Course name" maxlength="60">
      <input data-f="credits" type="number" min="1" max="9" step="1" value="${Number(c.credits)}" inputmode="numeric" aria-label="Credits for ${n}" title="Credits">
      <select data-f="grade" aria-label="Expected grade for ${n}" title="Expected grade">${GRADES.map((g) => `<option${g === c.grade ? " selected" : ""}>${g}</option>`).join("")}</select>
      <button type="button" class="drop" aria-pressed="${c.dropped}" aria-label="Drop ${n}">${c.dropped ? "Dropped" : "Drop"}</button>
      <button type="button" class="remove" aria-label="Remove ${n} from the list" title="Remove from the list">×</button>
      <label class="retake"><input data-f="retake" type="checkbox"${c.retake ? " checked" : ""}> I'm retaking this course</label>
    </li>`;
  }).join("");
  $("cohort").value = state.cohort;
  $("semester").value = state.semester;
  $("before").value = state.before;
  $("tuition").value = state.tuition;
  $("custom").checked = state.custom.on;
  for (const [key] of CUSTOM_FIELDS) $(`c-${key}`).value = state.custom[key];
}

function bar(title, result, droppedIds, scale) {
  const isOff = (c) => droppedIds.has(c.id) || c.grade === "F";
  // Courses that count go first, so the solid part ends at the number of passed credits.
  const ordered = [...state.courses].sort((a, b) => isOff(a) - isOff(b));
  const blocks = ordered.map((c) => {
    const off = isOff(c);
    const label = droppedIds.has(c.id) ? "dropped" : c.grade;
    return `<i class="${off ? "off" : ""}" style="width:${(c.credits / scale) * 100}%" title="${escapeHtml(c.name)}: ${credits(c.credits)}, ${label}">${c.credits}</i>`;
  }).join("");
  return `<div class="row"><span>${title}<em style="font-style:normal">${credits(result.earned)} passed</em></span>
    <div class="track">${blocks}<div class="need" style="left:${(result.earnMin / scale) * 100}%"></div></div></div>`;
}

function drawResult() {
  const { rules, tiers } = activeRules();
  const plan = { semester: state.semester, creditsBefore: state.before, courses: state.courses };
  const dropped = state.courses.filter((c) => c.dropped);
  const ids = new Set(dropped.map((c) => c.id));
  const keep = evaluate(plan, new Set(), rules, tiers);
  const drop = evaluate(plan, ids, rules, tiers);
  const shown = dropped.length ? drop : keep;

  $("verdict").textContent = $("mini").textContent = verdict(keep, drop, dropped);

  const change = (keep.share - drop.share) * state.tuition;
  let why = drop.blocked.length ? drop.blocked.map(blockedText).join(" ") : shown.lost.map(lostText).join(" ");
  if (!drop.blocked.length && change > 0) why += ` That is about ${won(change)} more to pay next semester.`;
  if (!drop.blocked.length && change < 0) why += ` That is about ${won(-change)} less to pay next semester.`;
  if (!why && !dropped.length) why = `Your expected GPA is ${gpaText(keep.gpa)}. Tap Drop next to a course to compare.`;
  if (!why) why = `The expected GPA goes from ${gpaText(keep.gpa)} to ${gpaText(drop.gpa)}, which stays on the same scholarship level.`;
  $("why").textContent = why.trim();

  // Leave room to the right of the line so that it is never on the edge.
  const scale = Math.max(keep.registered, keep.earnMin) + 0.5;
  $("bars").innerHTML = bar("Keep everything", keep, new Set(), scale)
    + (dropped.length ? bar("After dropping", drop, ids, scale) : "")
    + `<p class="key">Each block is a course, with its credits. The red line is the ${keep.earnMin} credits the scholarship needs; dashed blocks don't count.</p>`;

  const rows = [
    ["GPA this semester", gpaText(keep.gpa), gpaText(drop.gpa), drop.gpa < keep.gpa],
    ["Next scholarship", shareText(keep.share), shareText(drop.share), drop.share < keep.share],
    ["Credits left to graduate", keep.graduation.left, drop.graduation.left, drop.graduation.left > keep.graduation.left],
    ["Needed per semester", pace(keep.graduation), pace(drop.graduation), !drop.graduation.onTime],
  ];
  const two = dropped.length > 0;
  $("figures").style.gridTemplateColumns = two ? "" : "1.3fr 1fr";
  $("figures").innerHTML = `<span class="h"></span><span class="h">Keep</span>${two ? '<span class="h">Drop</span>' : ""}`
    + rows.map(([name, a, b, worse]) => `<span>${name}</span><b>${a}</b>${two ? `<b class="${worse ? "worse" : ""}">${b}</b>` : ""}`).join("");

  $("notes").innerHTML = notes(plan, keep, drop, dropped, ids, rules, tiers).map((n) => `<li>${escapeHtml(n)}</li>`).join("");

  const best = bestChoice(plan, rules, tiers);
  const same = best && best.ids.size === ids.size && [...best.ids].every((id) => ids.has(id));
  $("advice").textContent = !best || state.semester >= rules.totalSemesters || same || best.result.share <= shown.share ? ""
    : best.ids.size ? `Best for the scholarship: drop ${listNames(state.courses.filter((c) => best.ids.has(c.id)))} only.`
    : "Best for the scholarship: keep everything.";
  drawWaysUp(plan, ids, rules, tiers, { keep, drop });
  save();
}

function drawWaysUp(plan, ids, rules, tiers, { keep, drop }) {
  // When the drop itself loses the scholarship, grades can't fix it: show the way up without it.
  let up = waysUp(plan, ids, rules, tiers);
  let base = drop, lead = "";
  if (!up && ids.size && drop.share < keep.share) {
    up = waysUp(plan, new Set(), rules, tiers);
    base = keep;
    lead = "If you keep everything: ";
  }
  $("up").hidden = !up;
  if (!up) return;
  const name = (id) => state.courses.find((c) => c.id === id).name.trim() || "Untitled course";
  const gain = (up.target - base.share) * state.tuition;
  $("up-title").textContent = `${lead}${lead ? "how" : "How"} to reach ${shareText(up.target).toLowerCase()}`;
  const list = up.single.length ? up.single.slice(0, 3) : up.together;
  $("up-lead").textContent = (list.length > 1 ? (up.single.length ? "Any one of these is enough" : "You would need all of these") : "One better grade is enough")
    + (gain ? `, and saves about ${won(gain)}.` : ".");
  $("up-list").innerHTML = list.map((s) =>
    `<li><span>${escapeHtml(name(s.id))}</span><b>${s.from} → ${s.to}</b></li>`).join("");
}

function notes(plan, keep, drop, dropped, ids, rules, tiers) {
  const out = [];
  const shown = dropped.length ? drop : keep;
  if (dropped.length && !drop.blocked.length) {
    if (state.semester < rules.totalSemesters) {
      for (const c of dropped) {
        const limit = breakEvenGrade(plan, c.id, ids, rules, tiers);
        const name = c.name.trim() || "this course";
        if (!limit) out.push(`For the scholarship, no grade in ${name} beats dropping it.`);
        else if (limit.always) out.push(`For the scholarship, keeping ${name} is never worse, even with an F.`);
        else out.push(`Keep ${name} if you expect ${limit.grade} or better: from there the scholarship is at least as good as after dropping.`);
      }
    }
    if (drop.gpa > keep.gpa && drop.share < keep.share) out.push(`Your GPA would look better (${gpaText(drop.gpa)}), but credits are checked first.`);
    if (!state.custom.on) out.push("Tuition is not refunded, and you can't request extra credits next semester.");
    if (!state.custom.on && drop.share > 0) out.push("The October 2026 guide also says in general that withdrawing affects scholarships. Confirm with the CIS Office first.");
  }
  if (!shown.graduation.onTime) out.push(shown.graduation.semesters
    ? `Graduating on time would take more than the usual ${rules.maxCredits} credits per semester.`
    : `You would be ${credits(shown.graduation.left)} short of graduating this semester.`);
  if (shown.warning) out.push(`A GPA below ${rules.warningGpa.toFixed(2)} brings an academic warning.`);
  return out;
}

const draw = () => { drawEditor(); drawResult(); };

// The visitor's own change: the courses are theirs now, and there is nothing to undo.
function touched() {
  state.example = false;
  undoState = null;
  $("undo").hidden = true;
}

// ---------- Input ----------

function number(input, { min, max, whole }) {
  const n = Number(input.value);
  if (input.value === "" || !Number.isFinite(n)) return min;
  const clamped = Math.min(max, Math.max(min, n));
  return whole ? Math.round(clamped) : clamped;
}
const rowCourse = (el) => state.courses.find((c) => c.id === el.closest("li")?.dataset.id);

$("courses").addEventListener("input", (e) => {
  const c = rowCourse(e.target), field = e.target.dataset.f;
  if (!c || !field) return;
  touched();
  if (field === "retake") c.retake = e.target.checked;
  else if (field === "credits") c.credits = number(e.target, { min: 1, max: 9, whole: true });
  else c[field] = e.target.value;
  drawResult();
});
$("courses").addEventListener("change", (e) => {
  if (e.target.dataset.f === "credits") e.target.value = rowCourse(e.target).credits;
});
$("courses").addEventListener("click", (e) => {
  const c = rowCourse(e.target), button = e.target.closest("button");
  if (!c || !button) return;
  touched();
  const index = state.courses.indexOf(c);
  if (button.classList.contains("drop")) c.dropped = !c.dropped;
  else state.courses = state.courses.length > 1 ? state.courses.filter((x) => x !== c) : EXAMPLES.blank();
  draw();
  const row = $("courses").children[Math.min(index, state.courses.length - 1)];
  row.querySelector(button.classList.contains("drop") ? ".drop" : ".remove").focus({ preventScroll: true });
});
$("add").addEventListener("click", () => {
  if (state.courses.length >= MAX_COURSES) return;
  touched();
  state.courses.push(course("", 3, "A0"));
  draw();
  $("courses").lastElementChild.querySelector(".name").focus();
});
$("example").addEventListener("change", (e) => {
  if (!e.target.value) return;
  touched();
  state = { ...defaults(), courses: EXAMPLES[e.target.value](), example: e.target.value !== "blank" };
  e.target.value = "";
  draw();
});
$("cohort").addEventListener("change", (e) => { touched(); state.cohort = e.target.value; drawResult(); });
$("semester").addEventListener("change", (e) => { touched(); state.semester = Number(e.target.value); drawResult(); });
$("before").addEventListener("input", (e) => { touched(); state.before = number(e.target, { min: 0, max: 300, whole: true }); drawResult(); });
$("tuition").addEventListener("input", (e) => { touched(); state.tuition = number(e.target, { min: 0, max: 1e9 }); drawResult(); });
$("custom").addEventListener("change", (e) => { touched(); state.custom.on = e.target.checked; drawResult(); });
$("custom-fields").addEventListener("input", (e) => {
  touched();
  state.custom[e.target.dataset.key] = number(e.target, { min: 0, max: 300 });
  drawResult();
});
$("copy").addEventListener("click", async () => {
  const cells = [...$("figures").children].map((el) => el.textContent);
  const width = state.courses.some((c) => c.dropped) ? 3 : 2;
  const lines = [$("verdict").textContent, $("why").textContent, ""];
  for (let i = width; i < cells.length; i += width) {
    lines.push(`${cells[i]}: ${width === 3 ? `keep ${cells[i + 1]}, drop ${cells[i + 2]}` : cells[i + 1]}`);
  }
  lines.push("", "Estimate from expected grades. Is this correct under the current rules?");
  let label = "Copied";
  try { await navigator.clipboard.writeText(lines.join("\n")); } catch { label = "Copying is blocked in this browser"; }
  $("copy").textContent = label;
  setTimeout(() => { $("copy").textContent = "Copy summary for your adviser"; }, 2000);
});

$("undo").addEventListener("click", () => {
  state = undoState;
  undoState = null;
  $("undo").hidden = true;
  draw();
});

// ---------- For the assistant ----------

const planNow = () => ({ semester: state.semester, creditsBefore: state.before, courses: state.courses });
const reportNow = (plan, ids) => report(plan, ids, { ...activeRules(), tuition: state.tuition, custom: state.custom.on });
const refuse = (reason) => ({ ok: false, reason });
const unknownId = (id) => refuse(`There is no course with the id ${id}. Read the plan again.`);

/** Everything the page shows, as plain data. */
function getPlan() {
  return {
    ok: true,
    example: state.example,
    rules: state.custom.on ? "The visitor's own numbers, typed on the page" : INHA_CIS.name,
    cohort: state.cohort, semester: state.semester, creditsBefore: state.before, tuitionWon: state.tuition,
    courses: state.courses.map(({ id, name, credits, grade, retake, dropped }) => ({ id, name, credits, grade, retake, drop: dropped })),
    result: reportNow(planNow(), new Set(state.courses.filter((c) => c.dropped).map((c) => c.id))),
  };
}

/** Another scenario for the same courses. Changes nothing on the page. */
function whatIf({ drop = [], grades = [] }) {
  const missing = [...drop, ...grades.map((g) => g.id)].find((id) => !state.courses.some((c) => c.id === id));
  if (missing) return unknownId(missing);
  const expected = new Map(grades.map((g) => [g.id, g.grade]));
  const courses = state.courses.map((c) => ({ ...c, grade: expected.get(c.id) ?? c.grade }));
  return { ok: true, example: state.example, pageChanged: false, result: reportNow({ ...planNow(), courses }, new Set(drop)) };
}

/** Changes the form as the visitor could, all or nothing, and offers an Undo button. */
function updatePlan({ semester, cohort, creditsBefore, tuitionWon, courses = [], removeIds = [] }) {
  const ids = [...removeIds, ...courses.filter((c) => c.id).map((c) => c.id)];
  const missing = ids.find((id) => !state.courses.some((c) => c.id === id));
  if (missing) return unknownId(missing);
  const added = courses.filter((c) => !c.id);
  // Real courses replace the made-up ones instead of mixing with them.
  const base = state.example && added.length ? [] : state.courses.filter((c) => !removeIds.includes(c.id));
  const edits = new Map(courses.filter((c) => c.id).map((c) => [c.id, c]));
  const merge = (old, c) => ({ ...old, name: c.name ?? old.name, credits: c.credits ?? old.credits, grade: c.grade ?? old.grade, retake: c.retake ?? old.retake, dropped: c.drop ?? old.dropped });
  const next = [
    ...base.map((c) => (edits.has(c.id) ? merge(c, edits.get(c.id)) : c)),
    ...added.map((c) => merge({ id: null, name: "", credits: undefined, grade: undefined, retake: false, dropped: false }, c)),
  ];
  if (!next.length || next.length > MAX_COURSES) return refuse(`The page holds 1 to ${MAX_COURSES} courses.`);
  const changed = next.filter((c) => c.id === null || edits.has(c.id));
  const problem = changed.map(courseProblem).find(Boolean);
  if (problem) return refuse(problem);

  undoState = state;
  for (const c of next) c.id ??= `c${++lastId}`;
  state = {
    ...state, courses: next,
    example: state.example && !added.length,
    semester: semester ?? state.semester, cohort: cohort ?? state.cohort,
    before: creditsBefore ?? state.before, tuition: tuitionWon ?? state.tuition,
  };
  draw();
  $("undo").hidden = false;
  return getPlan();
}

export class App {
  static page = { getPlan, whatIf, updatePlan };
}

// ---------- Start ----------

$("cohort").innerHTML = Object.entries(INHA_CIS.cohorts).map(([k, c]) => `<option value="${k}">${c.label}</option>`).join("");
$("semester").innerHTML = Array.from({ length: 8 }, (_, i) => `<option value="${i + 1}">${i + 1}</option>`).join("");
$("custom-fields").innerHTML = CUSTOM_FIELDS.map(([k, label]) =>
  `<label for="c-${k}">${label}<input id="c-${k}" data-key="${k}" type="number" min="0" step="any" inputmode="decimal"></label>`).join("");
draw();
