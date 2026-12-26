// Turns the calculator's numbers into words and plain JSON. The page, the assistant and
// other agent sites all read results through this file, so they can never disagree.

import { GRADES, INHA_CIS } from "./rules.js";
import { evaluate, bestChoice, breakEvenGrade, waysUp } from "./engine.js";

export const SOURCES = [
  { title: "CIS Scholarship Guide, 1 September 2026", url: "https://sgcs.inha.ac.kr/bbs/sgcs/2315/190063/artclView.do", covers: "credits and GPA tables" },
  { title: "Academic Rules Guide, 12 October 2026", url: "https://sgcs.inha.ac.kr/bbs/sgcs/2315/193113/artclView.do", covers: "withdrawal, grade points, academic warning" },
  { title: "Graduation Guide, 12 October 2026", url: "https://sgcs.inha.ac.kr/bbs/sgcs/2315/193108/artclView.do", covers: "130 credits, 8 semesters" },
];

export const MAX_COURSES = 12;

const FRACTIONS = { 1: "Full tuition", 0.75: "3/4 of tuition", 0.5: "1/2 of tuition", 0.25: "1/4 of tuition", 0: "None" };
export const shareText = (s) => FRACTIONS[s]
  ?? (Math.abs(s - 1 / 3) < 1e-9 ? "1/3 of tuition" : Math.abs(s - 2 / 3) < 1e-9 ? "2/3 of tuition" : `${Math.round(s * 100)}% of tuition`);
export const won = (n) => `₩${Math.round(n).toLocaleString("en-US")}`;
// Cut, not rounded, so that 4.299 is never shown as 4.30.
export const gpaText = (g) => (g === null ? "–" : (Math.floor(g * 100 + 1e-7) / 100).toFixed(2));
export const credits = (n) => `${n} credit${n === 1 ? "" : "s"}`;
export const listNames = (cs) => cs.map((c) => c.name.trim() || "Untitled course").join(" and ");
export const pace = (g) => (!g.semesters ? (g.left ? "Not enough" : "Done") : (Math.ceil(g.perSemester * 10) / 10).toString());

export function lostText(l, custom = false) {
  switch (l.code) {
    case "last-semester": return "There is no regular semester after this one, so there is no next scholarship to lose.";
    case "registered": return `You registered for ${credits(l.have)}; the scholarship needs ${l.need}.`;
    case "remaining": return `${credits(l.have)} would remain; the scholarship needs ${l.need}.`;
    case "earned": return `You would pass only ${credits(l.have)}; the scholarship needs ${l.need}, and an F earns none.`;
    case "too-many-drops": return custom
      ? `Your rules allow ${l.max} dropped course${l.max === 1 ? "" : "s"} with a scholarship.`
      : "Withdrawing from two or more courses removes the scholarship (spring 2026 notice; ask the office if it still applies).";
    case "gpa": return "The GPA is below the lowest scholarship level.";
  }
}
export const blockedText = (b) => b.code === "none-left"
  ? "You must stay enrolled in at least one course."
  : `${b.course || "A retaken course"} is a retake, and retakes can't be withdrawn.`;

const side = (r, custom) => ({
  possible: !r.blocked.length,
  nextScholarship: shareText(r.share),
  reasons: [...r.blocked.map(blockedText), ...r.lost.map((l) => lostText(l, custom))],
  gpa: gpaText(r.gpa),
  creditsPassed: r.earned,
  creditsNeededForScholarship: r.earnMin,
  creditsLeftToGraduate: r.graduation.left,
  creditsNeededPerRemainingSemester: pace(r.graduation),
  graduatesOnTime: r.graduation.onTime,
  academicWarning: r.warning,
});

/** Keep everything against dropping `droppedIds`, as plain JSON in words a model can quote. */
export function report(plan, droppedIds, { rules, tiers, tuition, custom = false }) {
  const keep = evaluate(plan, new Set(), rules, tiers);
  const dropped = plan.courses.filter((c) => droppedIds.has(c.id));
  const out = { keepEverything: side(keep, custom) };
  if (dropped.length) {
    const drop = evaluate(plan, droppedIds, rules, tiers);
    const change = Math.round((keep.share - drop.share) * tuition);
    out.afterDropping = { courses: dropped.map((c) => c.name), ...side(drop, custom) };
    if (!drop.blocked.length) {
      out.effectOnNextTuition = change > 0 ? `About ${won(change)} more to pay`
        : change < 0 ? `About ${won(-change)} less to pay` : "No change";
      if (plan.semester < rules.totalSemesters) {
        out.breakEven = dropped.map((c) => {
          const limit = breakEvenGrade(plan, c.id, droppedIds, rules, tiers);
          return { course: c.name, keepItIfYouExpectAtLeast: !limit ? "no grade is enough" : limit.always ? "any grade, even F" : limit.grade };
        });
      }
    }
  }
  // The way up is counted from the choice in question; if the drop itself loses the
  // scholarship, better grades can't fix it, so count from keeping everything.
  const fromDrop = dropped.length ? waysUp(plan, droppedIds, rules, tiers) : null;
  const up = fromDrop ?? waysUp(plan, new Set(), rules, tiers);
  if (up) {
    const name = (id) => plan.courses.find((c) => c.id === id).name;
    out.nextLevelUp = {
      reach: shareText(up.target),
      from: fromDrop ? "after dropping" : "keeping everything",
      need: up.single.length ? "any one of these grades" : "all of these grades",
      grades: (up.single.length ? up.single.slice(0, 3) : up.together).map((g) => `${name(g.id)}: ${g.from} to ${g.to}`),
    };
  }
  const best = plan.semester < rules.totalSemesters ? bestChoice(plan, rules, tiers) : null;
  if (best) {
    out.bestForScholarship = {
      drop: plan.courses.filter((c) => best.ids.has(c.id)).map((c) => c.name),
      nextScholarship: shareText(best.result.share),
    };
  }
  return out;
}

/** The built-in rules in words, with links to the official pages. */
export function rulesSummary() {
  const r = INHA_CIS;
  return {
    university: r.name,
    scholarship: "Global Scholarship 2, for the next semester",
    creditsToRegister: r.registerMin,
    creditsToHoldAfterWithdrawalAndPass: r.earnMin,
    seventhSemester: { creditsToRegister: r.lateSemester.registerMin, creditsToPass: r.lateSemester.earnMin },
    order: "Credits are checked before GPA. An F earns no credits. A P earns credits but is left out of the GPA. A GPA is never rounded up.",
    withdrawals: "Withdrawing from two or more courses removes the scholarship (spring 2026 notice; later guides don't repeat it). Retaken courses can't be withdrawn. Tuition is not refunded.",
    levelsByEntry: Object.entries(r.cohorts).map(([id, c]) => ({
      cohort: id, entered: c.label, levels: c.tiers.map((t) => `GPA ${t.gpa.toFixed(2)} or higher: ${shareText(t.share)}`),
    })),
    graduation: `${r.graduationCredits} credits in ${r.totalSemesters} semesters, usually at most ${r.maxCredits} per semester`,
    checkedOn: "2026-12-24",
    sources: SOURCES,
    notOfficial: "Student project, not a university service. The CIS Office decides: ask it before withdrawing.",
  };
}

const refuse = (reason) => ({ ok: false, reason });
const whole = (n, min, max) => Number.isInteger(n) && n >= min && n <= max;

/** One reason a course can't be accepted, or null. */
export function courseProblem(c) {
  if (typeof c.name !== "string" || !c.name.trim()) return "Each course needs a name.";
  if (c.name.length > 60) return "A course name can have at most 60 characters.";
  if (!whole(c.credits, 1, 9)) return `${c.name} needs whole credits from 1 to 9.`;
  if (!GRADES.includes(c.grade)) return `${c.name} needs an expected grade: ${GRADES.join(", ")}.`;
  return null;
}

/**
 * Checks a whole plan sent by another site's agent. It has no access to the page:
 * everything it uses is in `input`, and nothing is stored.
 */
export function checkPlan(input) {
  const { semester, cohort, creditsBefore, tuition = 0, courses } = input;
  if (!whole(semester, 1, 8)) return refuse("The semester must be a whole number from 1 to 8.");
  if (!Object.hasOwn(INHA_CIS.cohorts, cohort)) return refuse(`The cohort must be one of: ${Object.keys(INHA_CIS.cohorts).join(", ")}.`);
  if (!whole(creditsBefore, 0, 300)) return refuse("Credits earned before must be a whole number from 0 to 300.");
  if (!(tuition >= 0 && tuition <= 1e9)) return refuse("Tuition must be between 0 and 1,000,000,000 won.");
  if (!Array.isArray(courses) || !courses.length || courses.length > MAX_COURSES) return refuse(`Give 1 to ${MAX_COURSES} courses.`);
  const problem = courses.map(courseProblem).find(Boolean);
  if (problem) return refuse(problem);
  const plan = { semester, creditsBefore, courses: courses.map((c, i) => ({ ...c, id: `p${i}`, retake: Boolean(c.retake) })) };
  const ids = new Set(plan.courses.filter((_, i) => courses[i].drop).map((c) => c.id));
  const result = report(plan, ids, { rules: INHA_CIS, tiers: INHA_CIS.cohorts[cohort].tiers, tuition });
  if (!tuition) delete result.effectOnNextTuition;
  return { ok: true, university: INHA_CIS.name, ...result, notOfficial: "An estimate from expected grades. Confirm with the CIS Office before withdrawing.", sources: SOURCES };
}
