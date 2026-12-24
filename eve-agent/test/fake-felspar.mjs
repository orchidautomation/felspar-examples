// A stand-in for Felspar on this machine: the MCP tools the agent calls and the
// REST calls the action gate makes. It is not how Felspar decides. It reads one
// word in one record so the tests can tell the cases apart.
import { createHash } from "node:crypto";
import { once } from "node:events";
import http from "node:http";

const job = "test-claims";
const releaseId = "release-1";
const digest = (text) => `sha256:${createHash("sha256").update(text).digest("hex")}`;
const quoted = (text) => ({
  text,
  source: { sourceId: "policy", revision: "1", locator: "policy.md", contentDigest: digest(text) },
  parts: [{ locator: "policy.md", text }],
});

// The released job, as GET /v0/releases/{id}/describe returns it.
const description = {
  schema: "felspar.hosted-job-description.draft/v0",
  job,
  trustDomain: "test",
  release: {
    releaseId,
    releaseDigest: digest("release"),
    materialDigest: digest("material"),
    expectedAuthorityDigest: digest("authority"),
  },
  subject: {
    type: "claim",
    match: "exact",
    definition: quoted("A claim."),
    identifier: "claim number",
    example: "CLM-1",
    send: "Send the claim's number.",
    related: [],
  },
  identity: { mode: "provided", send: "Send the claim's number as entityId." },
  resolutionPolicy: "test",
  guidance: { gather: "Read the claim." },
  questions: [],
  rules: [],
  outcomes: ["pay-claim", "decline-claim", "ask-legal"].map((id) => ({
    id,
    meaning: quoted(id),
    nextStep: quoted(`Next step for ${id}.`),
  })),
  whenUnresolved: quoted("The claims lead decides."),
  input: { example: null, exampleNote: "None.", jsonSchema: {} },
  limits: {
    facts: {
      maxExcerptCharacters: 1000,
      maxExcerptsPerQuestion: 64,
      maxFactsBytes: 100000,
      maxQuestions: 64,
    },
    maxEvidenceItems: 192,
    maxPassages: 64,
  },
};

export async function fakeFelspar() {
  const attempts = new Map();
  const decided = new Map();
  // A test sets mode ("up", "refuse" or "down"), verifies and environment.
  const felspar = {
    reset() {
      attempts.clear();
      Object.assign(felspar, {
        mode: "up",
        verifies: true,
        environment: "production",
        requests: [],
      });
    },
  };
  felspar.reset();

  function decide(args) {
    const id = args.entity_id;
    const used = (attempts.get(id) ?? 0) + 1;
    attempts.set(id, used);
    const executionObjectId = `execution-${decided.size + 1}`;
    const receipt = {
      schema: "felspar.job-handoff-receipt.draft/v0",
      authority: "unapproved",
      runtimeContract: "felspar.job-handoff/v1",
      route: "supplied",
      status: "ready",
      inputDigest: digest("input"),
      handoffDigest: digest("handoff"),
      artifactDigest: digest("artifact"),
      downstreamRunDigest: digest("run"),
      capsuleDigest: null,
      receiptDigest: digest(executionObjectId),
    };
    const base = {
      executionObjectId,
      releaseId,
      case: { id, mode: "provided" },
      receipt,
      context: null,
    };
    const proof = args.records.find((record) => record.kind === "delivery-receipt");
    let result;
    if (proof) {
      const word = /damage: (\w+)/u.exec(proof.content)?.[1];
      const outcome = { yes: "pay-claim", no: "decline-claim", unclear: "ask-legal" }[word];
      result = { ...base, outcome, nextStep: quoted(`Next step for ${outcome}.`) };
    } else {
      const over = used >= 3;
      result = {
        ...base,
        outcome: null,
        nextStep: quoted("Look for the delivery receipt."),
        needs: [{ key: "damage_noted", reasons: ["evidence_missing"] }],
        attempts: { used, remaining: Math.max(0, 3 - used), next: over ? "escalate" : "retry" },
        nextAction: over
          ? { type: "handoff", escalation: "claims-lead" }
          : {
              type: "fetch_record",
              question: "damage_noted",
              sourceKinds: ["delivery-receipt"],
              subject: { type: "claim" },
            },
        ...(over && {
          escalation: { id: "claims-lead", trigger: "attempt_limit", why: quoted("The lead.") },
        }),
      };
    }
    decided.set(executionObjectId, { ...result, id });
    return { status: result.outcome ? "ready" : "gap", reason: null, result };
  }

  function callTool(name, args) {
    if (name === "get_job_decision") {
      felspar.requests.push(args);
      if (felspar.mode === "refuse") {
        const refusal = { error: "access_denied", fix: "Ask for access.", recovery: "escalate" };
        return { isError: true, content: [{ type: "text", text: JSON.stringify(refusal) }] };
      }
      const reply = decide(args);
      return { structuredContent: reply, content: [{ type: "text", text: JSON.stringify(reply) }] };
    }
    return { content: [{ type: "text", text: JSON.stringify({ job }) }] };
  }

  function rest(url, raw) {
    const verify = /^\/v0\/executions\/([^/]+)\/verify$/u.exec(url.pathname);
    if (verify) {
      const row = decided.get(verify[1]);
      const same = Boolean(felspar.verifies && row && raw.includes(row.receipt.receiptDigest));
      return {
        authority: "unapproved",
        status: same ? "reproduced" : "mismatch",
        mismatches: same ? [] : ["receiptDigest"],
        ...(same && {
          decided: {
            jobId: job,
            entityId: row.id,
            releaseId,
            outcome: row.outcome,
            environment: felspar.environment,
            case: row.case,
          },
        }),
      };
    }
    return url.pathname === `/v0/releases/${releaseId}/describe` ? description : null;
  }

  const server = http.createServer(async (req, res) => {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    const url = new URL(req.url, "http://127.0.0.1");
    const send = (status, value) =>
      res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(value));
    if (url.pathname !== "/mcp") {
      const answer = rest(url, raw);
      return answer ? send(200, answer) : send(404, { error: "not_found" });
    }
    const body = JSON.parse(raw || "{}");
    if (req.headers.authorization !== "Bearer test-key") return send(401, {});
    if (body.id === undefined) return res.writeHead(202).end();
    // Down for decisions only: the connection was made while it was up.
    if (felspar.mode === "down" && body.method === "tools/call") {
      felspar.requests.push(body.params.arguments);
      return send(503, { error: "unavailable" });
    }
    let result = {};
    if (body.method === "initialize") {
      result = {
        protocolVersion: body.params.protocolVersion,
        capabilities: { tools: {} },
        serverInfo: { name: "fake-felspar", version: "1" },
      };
    } else if (body.method === "tools/list") {
      const names = ["list_jobs", "get_job_requirements", "get_job_decision", "check_output"];
      result = {
        tools: [...names, "record_customer_result"].map((name) => ({
          name,
          inputSchema: { type: "object", properties: { job: { type: "string" } } },
        })),
      };
    } else if (body.method === "tools/call") {
      result = callTool(body.params.name, body.params.arguments);
    }
    return send(200, { jsonrpc: "2.0", id: body.id, result });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  felspar.origin = `http://127.0.0.1:${server.address().port}`;
  felspar.close = () => {
    server.closeAllConnections();
    server.close();
  };
  return felspar;
}
