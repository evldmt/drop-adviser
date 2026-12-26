// What other agent sites may ask this site. The bridge loads this file in a hidden frame
// on this site's origin. It imports only the rules and the calculator, not the page, so a
// calling site can't read what a visitor typed here. Both actions are pure reads of
// published rules, so every site may call them.
import { GRADES, INHA_CIS } from "../js/rules.js";
import { MAX_COURSES, checkPlan } from "../js/report.js";
import { RulesAction } from "../js/rules-action.js";

const shared = { availability: "bridge", callerOrigins: ["*"] };

const CHECK = {
  ...shared,
  name: "check_drop_plan",
  description: "For agents of other sites: check a student's whole semester before a course is dropped. Send every course with credits and expected grade, and mark the ones to drop. Returns scholarship, GPA, credits and graduation for keeping against dropping, the break-even grade and the best choice. Inha University CIS rules only. Send no student names. Stores nothing and withdraws no one.",
  effect: "read",
  inputSchema: {
    type: "object",
    additionalProperties: false,
    required: ["semester", "cohort", "creditsBefore", "courses"],
    properties: {
      semester: { type: "integer", minimum: 1, maximum: 8, description: "Semester the student is in now." },
      cohort: { type: "string", enum: Object.keys(INHA_CIS.cohorts), description: "Entry group, from website_get_rules." },
      creditsBefore: { type: "integer", minimum: 0, maximum: 300, description: "Credits earned before this semester." },
      tuition: { type: "integer", minimum: 0, maximum: 1000000000, description: "Full tuition for one semester, in won. Optional." },
      courses: {
        type: "array", minItems: 1, maxItems: MAX_COURSES, description: "All courses this semester.",
        items: {
          type: "object", additionalProperties: false, required: ["name", "credits", "grade"],
          properties: {
            name: { type: "string", minLength: 1, maxLength: 60, description: "Course name." },
            credits: { type: "integer", minimum: 1, maximum: 9, description: "Credits." },
            grade: { type: "string", enum: GRADES, description: "Expected grade." },
            retake: { type: "boolean", description: "True if it is a retake." },
            drop: { type: "boolean", description: "True if it would be dropped." },
          },
        },
      },
    },
  },
  execute: checkPlan,
};

export function registerActions(actions) {
  actions.register(CHECK);
  actions.register(RulesAction.define(shared));
}
