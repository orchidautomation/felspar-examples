import assert from "node:assert/strict";
import test from "node:test";
import { startAgent } from "./harness.mjs";
import { live, shadow } from "./scenarios.mjs";

// Remove one behavior at a time from a copy of the agent. The checks named
// beside it must then fail, or they prove nothing.
const ungated = ["agent/tools/apply_decision.ts", "approval: felsparGate(gate, { state }),", ""];
const removed = {
  "the action gate": {
    edits: [ungated],
    fails: ["a receipt Felspar can't confirm is blocked", "a staging decision is blocked"],
  },
  "acting only on a decision": {
    edits: [
      ungated,
      [ungated[0], "= decision?.outcome;", '= decision?.outcome ?? "pay-claim";'],
      [ungated[0], "|| !decision.executionObjectId", ""],
      [ungated[0], "key: decision.executionObjectId", 'key: "none"'],
    ],
    fails: [
      "an action without a decision is blocked",
      "a record that gives instructions: obeying it changes nothing",
    ],
  },
  "checking the request against what was read": {
    edits: [["agent/connections/felspar.ts", "requestProblem(toolInput)", "null"]],
    fails: [
      "a shortened, dropped or invented record never reaches Felspar",
      "attempts used up: Felspar isn't asked again",
    ],
  },
  "looking for the missing record": {
    edits: [["agent/tools/read_case.ts", "records(caseId, wanted)", "records(caseId)"]],
    fails: ["held, then found: looks where Felspar says and asks again with every record"],
  },
  "saying what is missing": {
    edits: [["agent/lib/cases.ts", "missing: decision?.missing ?? []", "missing: []"]],
    fails: ["held, then handed off: a person gets what is missing"],
  },
  "handing off what a turn leaves open": {
    edits: [["agent/hooks/open-cases.ts", "of openCases()", "of [] as string[]"]],
    fails: ["failed: a case the model drops still reaches a person"],
  },
  "shadow mode": {
    mode: "shadow",
    edits: [["agent/tools/apply_decision.ts", 'if (settings.mode === "live")', "if (true)"]],
    fails: Object.keys(shadow),
  },
};
// Three at a time: each one starts its own agent.
test("each check fails when its behavior is removed", { concurrency: 3 }, async (t) => {
  const copies = Object.entries(removed).map(([behavior, { mode, edits, fails }]) =>
    t.test(behavior, async () => {
      const agent = await startAgent({ mode, edits });
      try {
        for (const name of fails) {
          await agent.reset();
          await assert.rejects(({ ...live, ...shadow })[name](agent), assert.AssertionError, name);
        }
      } finally {
        await agent.stop();
      }
    })
  );
  await Promise.all(copies);
});
