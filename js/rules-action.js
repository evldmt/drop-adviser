// "get_rules" is the same for this page's assistant and for other sites' agents.
import { rulesSummary } from "./report.js";

export class RulesAction {
  static define(extra = {}) {
    return {
      name: "get_rules",
      description: "Read the scholarship, withdrawal and graduation rules of Inha University's College of International Studies, with links to the official guides. Call it before answering about a rule or an entry group (cohort).",
      effect: "read",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: () => rulesSummary(),
      ...extra,
    };
  }
}
