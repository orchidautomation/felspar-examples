import {
  createActionGate,
  felsparJobDescriber,
  felsparOutputCheckVerifier,
  felsparVerifier,
} from "@felspar/sdk/draft/action-gate";
import type { EveGateState } from "@felspar/sdk/eve";
import { defineState } from "eve/context";
import { settings } from "../settings.ts";

// Felspar's action gate for this agent: whatever acts verifies first. The
// rules live in the SDK and the policy in the released job. This file only
// says which tool acts on which outcomes or writes which output.
const origin = (process.env.FELSPAR_MCP_URL || "https://mcp.felspar.ai/mcp").replace(
  /\/mcp\/?$/u,
  ""
);
const agentKey = process.env.FELSPAR_AGENT_KEY;
const felspar = { origin, ...(agentKey ? { agentKey } : {}) };
const { drafts } = settings;

// What Felspar returned in this session, recorded by the felspar-decisions
// hook. Never expose this handle to a tool the model can write through.
export const state = defineState<EveGateState | null>("agent.felspar-gate", () => null);

export const gate = createActionGate({
  job: settings.job,
  environment: settings.environment,
  // Eve's qualified connection tool names.
  decisionTool: "felspar__get_job_decision",
  outputCheckTool: "felspar__check_output",
  tools: {
    // Allowed only for a case Felspar decided, with an outcome the settings
    // list. The tool takes no outcome: it does what that decision says.
    apply_decision: {
      outcomes: Object.keys(settings.outcomes),
      entity: { field: "case" },
      fields: ["case"],
    },
    ...(drafts && {
      agentmail__create_draft: {
        writes: drafts.output,
        ...(drafts.caseField && { entity: { field: drafts.caseField } }),
        // Any other field denies the call: attachment URLs are fetched by the
        // server, sendAt schedules sending, and html could carry text Felspar
        // never checked.
        fields: ["inboxId", "to", "cc", "bcc", "replyTo", "subject", "text", "labels"],
        // The draft's text must be exactly what check_output passed.
        outputCheck: { fields: ["text"] },
      },
    }),
  },
  refuse: ["attachments", "sendAt", "send_at", "html"],
  ...(drafts?.onlyTo && { testRecipients: drafts.onlyTo }),
  verify: felsparVerifier(felspar),
  verifyOutputCheck: felsparOutputCheckVerifier(felspar),
  describe: felsparJobDescriber(felspar),
  onVerdict: (toolName, verdict) =>
    console.info(
      `[felspar gate] ${toolName}: ${verdict.allow ? "allowed" : "denied"}: ${verdict.reason}`
    ),
});
