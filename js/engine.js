// The calculator. Pure functions only: no page, no storage, no network.
// That is what makes every rule here testable (see test/engine.test.js).

import { GRADE_POINTS } from "./rules.js";

const sumCredits = (courses) => courses.reduce((sum, c) => sum + c.credits, 0);

/** Credit-weighted GPA. F counts as 0, P is left out. Null when nothing is graded. */
export function gpa(courses) {
  const graded = courses.filter((c) => c.grade in GRADE_POINTS);
  const credits = sumCredits(graded);
  if (!credits) return null;
  return graded.reduce((sum, c) => sum + GRADE_POINTS[c.grade] * c.credits, 0) / credits;
}

/** The highest scholarship share whose GPA threshold is met. */
export function shareForGpa(value, tiers) {
  if (value === null) return 0;
  // The tiny margin only absorbs floating-point error; it never rounds a GPA up.
  const met = tiers.filter((t) => value + 1e-9 >= t.gpa).map((t) => t.share);
  return Math.max(0, ...met);
}

/**
 * What happens at the end of this semester if exactly the courses in
 * `droppedIds` are dropped.
 * plan = { semester, creditsBefore, courses: [{ id, name, credits, grade, retake }] }
 */
export function evaluate(plan, droppedIds, rules, tiers) {
  const dropped = plan.courses.filter((c) => droppedIds.has(c.id));
  const kept = plan.courses.filter((c) => !droppedIds.has(c.id));

  const late = rules.lateSemester?.semester === plan.semester ? rules.lateSemester : null;
  const registerMin = late?.registerMin ?? rules.registerMin;
  const earnMin = late?.earnMin ?? rules.earnMin;

  const registered = sumCredits(plan.courses);
  const remaining = sumCredits(kept);
  const earned = sumCredits(kept.filter((c) => c.grade !== "F"));
  const semesterGpa = gpa(kept);

  // Things the registration system will not let you do at all.
  const blocked = [];
  if (!kept.length) blocked.push({ code: "none-left" });
  for (const c of dropped.filter((c) => c.retake)) blocked.push({ code: "retake", course: c.name });

  // Reasons the scholarship for next semester is lost, whatever the GPA.
  const lost = [];
  if (plan.semester >= rules.totalSemesters) lost.push({ code: "last-semester" });
  if (registered < registerMin) lost.push({ code: "registered", have: registered, need: registerMin });
  if (remaining < earnMin) lost.push({ code: "remaining", have: remaining, need: earnMin });
  else if (earned < earnMin) lost.push({ code: "earned", have: earned, need: earnMin });
  if (dropped.length > rules.maxDrops) lost.push({ code: "too-many-drops", have: dropped.length, max: rules.maxDrops });

  const gpaShare = shareForGpa(semesterGpa, tiers);
  if (!lost.length && gpaShare === 0) lost.push({ code: "gpa" });

  return {
    registered, remaining, earned, earnMin, registerMin,
    gpa: semesterGpa,
    gpaShare,                              // what the GPA alone would have given
    share: lost.length || blocked.length ? 0 : gpaShare,
    lost, blocked,
    warning: semesterGpa !== null && semesterGpa < rules.warningGpa,
    graduation: graduation(plan, earned, rules),
  };
}

/** Can the remaining credits still fit into the regular semesters that are left? */
export function graduation(plan, earned, rules) {
  const left = Math.max(0, rules.graduationCredits - plan.creditsBefore - earned);
  const semesters = Math.max(0, rules.totalSemesters - plan.semester);
  const perSemester = semesters ? left / semesters : left ? Infinity : 0;
  return { left, semesters, perSemester, onTime: perSemester <= rules.maxCredits };
}

/**
 * Tries every allowed combination of drops and returns the best one:
 * highest scholarship first, then fewest dropped courses, then highest GPA.
 */
export function bestChoice(plan, rules, tiers) {
  const droppable = plan.courses.filter((c) => !c.retake);
  let best = null;
  for (let mask = 0; mask < 2 ** droppable.length; mask++) {
    const ids = new Set(droppable.filter((_, i) => mask & (1 << i)).map((c) => c.id));
    const result = evaluate(plan, ids, rules, tiers);
    if (result.blocked.length) continue;
    const better = !best
      || result.share > best.result.share
      || (result.share === best.result.share && ids.size < best.ids.size)
      || (result.share === best.result.share && ids.size === best.ids.size && result.gpa > best.result.gpa);
    if (better) best = { ids, result };
  }
  return best;
}

/**
 * The lowest grade at which keeping one course is at least as good for the
 * scholarship as dropping it. Other drops stay as they are.
 * Returns { grade, always } or null when no grade is enough.
 */
export function breakEvenGrade(plan, courseId, droppedIds, rules, tiers) {
  const without = new Set(droppedIds).add(courseId);
  const target = evaluate(plan, without, rules, tiers).share;
  const kept = new Set(droppedIds);
  kept.delete(courseId);

  const lowestFirst = Object.keys(GRADE_POINTS).reverse();
  for (const grade of lowestFirst) {
    const courses = plan.courses.map((c) => (c.id === courseId ? { ...c, grade } : c));
    if (evaluate({ ...plan, courses }, kept, rules, tiers).share >= target) {
      return { grade, always: grade === "F" };
    }
  }
  return null;
}

/** The grade one step up, or null at the top. Retakes stop at the retake limit. */
function nextGrade(course, rules) {
  if (!(course.grade in GRADE_POINTS)) return null; // "P" has no steps
  const top = course.retake && rules.retakeMaxGrade ? GRADE_POINTS[rules.retakeMaxGrade] : Infinity;
  const higher = Object.keys(GRADE_POINTS)
    .filter((g) => GRADE_POINTS[g] > GRADE_POINTS[course.grade] && GRADE_POINTS[g] <= top);
  return higher.at(-1) ?? null; // grades are listed from highest to lowest
}

/**
 * How better grades could raise the scholarship to the next level.
 * `single`: courses that would be enough on their own, easiest first.
 * `together`: when no single course is enough, a set of small improvements.
 * Returns null when grades can't help (missing credits, or already at the top).
 */
export function waysUp(plan, droppedIds, rules, tiers) {
  const now = evaluate(plan, droppedIds, rules, tiers);
  const target = Math.min(...tiers.map((t) => t.share).filter((s) => s > now.share));
  if (target === Infinity || now.blocked.length) return null;

  const enough = (courses) => evaluate({ ...plan, courses }, droppedIds, rules, tiers).share >= target;
  const raise = (courses, id, grade) => courses.map((c) => (c.id === id ? { ...c, grade } : c));
  const kept = plan.courses.filter((c) => !droppedIds.has(c.id));

  const single = [];
  for (const course of kept) {
    let grade = course.grade;
    for (let steps = 1; (grade = nextGrade({ ...course, grade }, rules)); steps++) {
      if (enough(raise(plan.courses, course.id, grade))) {
        single.push({ id: course.id, from: course.grade, to: grade, steps });
        break;
      }
    }
  }
  if (single.length) return { target, single: single.sort((a, b) => a.steps - b.steps), together: [] };

  // Greedy: always take the step that adds the most grade points, until it is enough.
  let courses = plan.courses;
  while (!enough(courses)) {
    const steps = courses
      .filter((c) => !droppedIds.has(c.id))
      .map((c) => ({ c, to: nextGrade(c, rules) }))
      .filter((s) => s.to)
      .map((s) => ({ ...s, gain: (GRADE_POINTS[s.to] - GRADE_POINTS[s.c.grade]) * s.c.credits }));
    if (!steps.length) return null;
    const best = steps.reduce((a, b) => (b.gain > a.gain ? b : a));
    courses = raise(courses, best.c.id, best.to);
  }
  const together = kept
    .map((c) => ({ id: c.id, from: c.grade, to: courses.find((x) => x.id === c.id).grade }))
    .filter((c) => c.from !== c.to);
  return { target, single: [], together };
}
