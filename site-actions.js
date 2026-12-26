// What the assistant may do on this page. Each action wraps a function the page already
// uses (js/app.js); there are no rules or sums in this file.
import { App } from "./js/app.js";
import { RulesAction } from "./js/rules-action.js";
import { GRADES, INHA_CIS } from "./js/rules.js";

const id = { type: "string", maxLength: 12, description: "Course id from website_get_plan, such as c3." };
const grade = { type: "string", enum: GRADES, description: "Expected grade, given by the visitor." };

const PLAN = {
  name: "get_plan",
  description: "Read the courses on this page and the calculator's result: scholarship, GPA, credits and graduation, keeping everything against dropping the marked courses. Call it first in every turn that is about the visitor's own courses: they can also edit the page. If example is true, the courses are made up: say so, and ask for the visitor's real ones.",
  effect: "read",
  inputSchema: { type: "object", properties: {}, additionalProperties: false },
  execute: () => App.page.getPlan(),
};

const WHAT_IF = {
  name: "what_if",
  description: "Run the calculator on another scenario without changing the page: other courses dropped, other grades, or both. Use it for any 'what if' question and never work a result out yourself. Needs course ids from website_get_plan, read in the same turn.",
  effect: "read",
  inputSchema: {
    type: "object",
    additionalProperties: false,
    properties: {
      drop: { type: "array", maxItems: 12, items: id, description: "Every course dropped in this scenario. Empty means keep everything. The marks on the page are ignored." },
      grades: {
        type: "array", maxItems: 12, description: "Grades that differ from the page.",
        items: { type: "object", additionalProperties: false, required: ["id", "grade"], properties: { id, grade } },
      },
    },
  },
  execute: (args) => App.page.whatIf(args),
};

const UPDATE = {
  name: "update_plan",
  description: "Fill in or change the visible form. Call it only when the visitor asks or tells you their courses. Leave out whatever stays the same. A course with an id is edited, one without is added, and added courses replace the made-up example. Ask for missing credits or grades, never guess them. Returns the new plan and result. The page offers an Undo button. This never withdraws anyone from a course.",
  effect: "write",
  inputSchema: {
    type: "object",
    additionalProperties: false,
    properties: {
      courses: {
        type: "array", maxItems: 12, description: "Courses to add or edit.",
        items: {
          type: "object", additionalProperties: false,
          properties: {
            id,
            name: { type: "string", minLength: 1, maxLength: 60, description: "Course name." },
            credits: { type: "integer", minimum: 1, maximum: 9, description: "Credits." },
            grade,
            retake: { type: "boolean", description: "True if the visitor is retaking it." },
            drop: { type: "boolean", description: "True to mark it as dropped." },
          },
        },
      },
      removeIds: { type: "array", maxItems: 12, items: id, description: "Courses to delete from the list. To drop a course, set drop instead." },
      semester: { type: "integer", minimum: 1, maximum: 8, description: "The semester the visitor is in now." },
      cohort: { type: "string", enum: Object.keys(INHA_CIS.cohorts), description: "Entry group, from website_get_rules." },
      creditsBefore: { type: "integer", minimum: 0, maximum: 300, description: "Credits earned before this semester." },
      tuitionWon: { type: "integer", minimum: 0, maximum: 1000000000, description: "Full tuition for one semester, in won." },
    },
  },
  execute: (args) => App.page.updatePlan(args),
};

export function registerActions(actions) {
  for (const action of [PLAN, WHAT_IF, UPDATE, RulesAction.define()]) actions.register(action);
}
