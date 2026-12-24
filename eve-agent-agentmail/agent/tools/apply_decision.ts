import { felsparGate } from "@felspar/sdk/eve";
import { defineTool } from "eve/tools";
import { closeCase, isOpen, logShadow, newestDecision } from "../lib/cases.ts";
import { gate, state } from "../lib/felspar-gate.ts";
import { settings } from "../settings.ts";

export default defineTool({
  description:
    "Carry out Felspar's decision on a case. It does what the company set up for that outcome, and is refused for a case Felspar didn't decide. Call it once, after get_job_decision returns an outcome.",
  inputSchema: {
    type: "object",
    properties: { case: { type: "string", description: "The case's ID" } },
    required: ["case"],
    additionalProperties: false,
  },
  // Felspar re-verifies the decision's receipt before every call.
  approval: felsparGate(gate, { state }),
  async execute(input) {
    const caseId = String(input.case);
    // The outcome comes from the recorded decision, never from the model.
    const decision = newestDecision(caseId);
    const outcome = decision?.outcome;
    const todo =
      outcome && Object.hasOwn(settings.outcomes, outcome) ? settings.outcomes[outcome] : undefined;
    if (!outcome || !todo || !decision.executionObjectId) {
      throw new Error("No decision to carry out. Call hand_off.");
    }
    if (!isOpen(caseId)) return { case: caseId, status: "already done" };
    const action = { key: decision.executionObjectId, case: caseId, outcome, ...todo };
    if (settings.mode === "live") {
      await settings.desk.act(action);
    } else {
      await logShadow(caseId, todo, outcome);
    }
    closeCase(caseId);
    return { ...action, status: settings.mode === "live" ? "done" : "shadow: nothing was changed" };
  },
});
