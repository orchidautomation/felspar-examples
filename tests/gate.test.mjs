import assert from "node:assert/strict";
import test from "node:test";
import { felsparDecisionEvents, felsparGate } from "@felspar/sdk/eve";

// This agent's gate, wired through the SDK's Eve adapter, for three settings
// files. The rules themselves are tested in @felspar/sdk; every case here is
// decided before Felspar's verification, so the test makes no network call.
// The gate reads the settings when it loads, so each is its own import.
process.env.FELSPAR_MCP_URL = "https://felspar.invalid/mcp";
const { settings } = await import("../eve-agent-agentmail/agent/settings.ts");
async function gateWith(changes, tag) {
  Object.assign(settings, changes);
  const { gate } = await import(`../eve-agent-agentmail/agent/lib/felspar-gate.ts?${tag}`);
  felsparDecisionEvents(gate)["*"](
    { type: "call.requested", data: {} },
    { session: { id: "s" } }
  );
  return gate;
}
const shipped = await gateWith({}, "shipped");
const company = await gateWith(
  { job: "qualify-company", drafts: { output: "outreach-email" } },
  "company"
);
const tickets = await gateWith(
  { job: "route-support-ticket", drafts: { output: "billing-team-reply", caseField: "labels" } },
  "tickets"
);
const unset = await gateWith({ drafts: { output: "" } }, "unset");
const undrafted = await gateWith({ drafts: undefined }, "undrafted");
const session = { id: "s" };
const draftWith = (gate) => (toolInput) =>
  felsparGate(gate)({ session, toolName: "agentmail__create_draft", toolInput });

test("the example gates create_draft and apply_decision, and nothing else", async () => {
  const draft = draftWith(company);
  assert.deepEqual(Object.keys(shipped.rules.tools), ["apply_decision", "agentmail__create_draft"]);
  assert.deepEqual(Object.keys(undrafted.rules.tools), ["apply_decision"]);
  assert.equal(shipped.rules.environment, "production");
  assert.equal(company.rules.job, "qualify-company");
  assert.equal(
    await felsparGate(company)({ session, toolName: "agentmail__list_drafts", toolInput: {} }),
    "not-applicable"
  );
  for (const field of ["attachments", "sendAt", "send_at", "SendAt", "inReplyTo", "html"]) {
    const verdict = await draft({ to: ["ceo@kestrel.example"], [field]: "x" });
    assert.equal(verdict.type, "denied");
    assert.match(verdict.reason, new RegExp(`the call sets ${field}`, "u"));
  }
  // A full AgentMail draft passes the field check and reaches the company check.
  const full = {
    inboxId: "agent@agentmail.to",
    to: ["ceo@kestrel.example"],
    cc: ["cfo@kestrel.example"],
    bcc: [],
    replyTo: "ceo@kestrel.example",
    subject: "Hello",
    text: "Hi",
    labels: ["outreach"],
  };
  assert.match((await draft(full)).reason, /not at a company/u);
  // Only the exact qualified name is gated.
  assert.equal(
    await felsparGate(company)({ session, toolName: "othermail__create_draft", toolInput: full }),
    "not-applicable"
  );
});

test("for tickets, the draft's one label is the ticket the decision is for", async () => {
  const draft = draftWith(tickets);
  const reply = { inboxId: "agent@agentmail.to", to: ["sam@mail.example"], text: "Hi" };
  assert.match((await draft(reply)).reason, /must set labels to exactly one ID/u);
  assert.match(
    (await draft({ ...reply, labels: ["HC-1201", "billing"] })).reason,
    /must set labels to exactly one ID/u
  );
  assert.match((await draft({ ...reply, labels: ["HC-1201"] })).reason, /no decision for HC-1201/u);
  assert.equal(tickets.rules.tools.agentmail__create_draft.writes, "billing-team-reply");
});

test("without a configured output, every draft is denied", async () => {
  const verdict = await draftWith(unset)({ to: ["ceo@kestrel.example"], text: "Hi" });
  assert.equal(verdict.type, "denied");
  assert.match(verdict.reason, /unreadable writes/u);
});

test("no draft is written in shadow mode, or without an inbox", async () => {
  process.env.FELSPAR_AGENT_INBOX = "";
  const { default: agentmail } = await import("../eve-agent-agentmail/agent/connections/agentmail.ts");
  const draft = () =>
    agentmail.approval({ session, toolName: "agentmail__create_draft", toolInput: {} });
  settings.mode = "shadow";
  assert.match((await draft()).reason, /Shadow mode/u);
  settings.mode = "live";
  assert.match((await draft()).reason, /FELSPAR_AGENT_INBOX/u);
});

test("the example's hook records Felspar's decisions for the gate", () => {
  const events = felsparDecisionEvents(tickets);
  const output = JSON.stringify({
    result: {
      outcome: "billing-team",
      executionObjectId: "exec-1201",
      receipt: { receiptDigest: "sha256:abc" },
      context: null,
    },
  });
  events["*"](
    {
      type: "call.requested",
      data: {
        callId: "c1",
        capability: { kind: "tool", name: "felspar__get_job_decision" },
        input: { entity_id: "HC-1201" },
      },
    },
    { session },
  );
  events["*"](
    {
      type: "call.settled",
      data: { callId: "c1", outcome: "completed", output },
    },
    { session },
  );
  assert.deepEqual(
    tickets.decisions.decisionsIn("s").map((row) => row.entity),
    ["HC-1201"],
  );
});
