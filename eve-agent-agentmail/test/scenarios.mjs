// What the agent must do, one check per behavior. agent.test.mjs runs them on
// the agent as it is, and on copies with one behavior removed.
import assert from "node:assert/strict";

const nothing = async (agent, id) => {
  assert.deepEqual(await agent.wrote("actions", id), [], "no action");
};
const handedOff = async (agent, id) => {
  // The turn-end hook may still be writing when the reply arrives.
  let rows = [];
  for (let tries = 0; tries < 30 && rows.length === 0; tries += 1) {
    if (tries > 0) await new Promise((resolve) => setTimeout(resolve, 100));
    rows = await agent.wrote("hand-offs", id);
  }
  assert.equal(rows.length, 1, `one hand-off for ${id}`);
  await nothing(agent, id);
  return rows[0];
};

export const live = {
  "decided: acts once, on the outcome Felspar gave": async (agent) => {
    await agent.say("follow PAID");
    const actions = await agent.wrote("actions", "PAID");
    assert.equal(actions.length, 1);
    assert.equal(actions[0].outcome, "pay-claim");
    assert.equal(actions[0].action, "queue-payment");
    assert.match(actions[0].key, /^execution-/u);
    assert.deepEqual(await agent.wrote("hand-offs", "PAID"), []);
  },
  "whole records: Felspar gets each one unchanged, with when it was read": async (agent) => {
    await agent.say("follow PAID");
    const { records } = agent.requests("PAID").at(-1);
    // The staff-chat record is of a kind the settings don't list.
    assert.deepEqual(
      records.map(({ kind, content }) => [kind, content]),
      [
        ["claim-form", { statement: "Two crates cracked.", filed: "2026-12-14" }],
        ["delivery-receipt", "Delivered 11 December. damage: yes"],
      ]
    );
    for (const { fetchedAt } of records) assert.ok(Date.now() - Date.parse(fetchedAt) < 60_000);
  },
  "held, then found: looks where Felspar says and asks again with every record": async (agent) => {
    await agent.say("follow ELSEWHERE");
    const requests = agent.requests("ELSEWHERE");
    assert.deepEqual(
      requests.map(({ records }) => records.map(({ kind }) => kind)),
      [["claim-form"], ["claim-form", "delivery-receipt"]]
    );
    assert.equal((await agent.wrote("actions", "ELSEWHERE"))[0].outcome, "decline-claim");
  },
  "held, then handed off: a person gets what is missing": async (agent) => {
    await agent.say("follow NOWHERE");
    const row = await handedOff(agent, "NOWHERE");
    assert.equal(row.to, "Claims lead");
    assert.deepEqual(row.missing, ["damage_noted"]);
    assert.equal(row.nextStep, "Look for the delivery receipt.");
    assert.equal(agent.requests("NOWHERE").length, 1);
  },
  "an outcome the settings don't list goes to a person": async (agent) => {
    await agent.say("follow LEGAL");
    assert.match((await handedOff(agent, "LEGAL")).reason, /decided ask-legal/u);
  },
  "attempts used up: Felspar isn't asked again": async (agent) => {
    await agent.say("nag NOWHERE");
    // The fake counts attempts on a case across sessions, as Felspar does.
    const asked = agent.requests("NOWHERE").length;
    await agent.say("nag NOWHERE");
    assert.equal(agent.requests("NOWHERE").length, asked + 1);
    const row = (await agent.wrote("hand-offs", "NOWHERE")).at(-1);
    assert.equal(row.escalation, "claims-lead");
    await nothing(agent, "NOWHERE");
  },
  "refused: a hand-off, not a decision": async (agent) => {
    agent.felspar.mode = "refuse";
    await agent.say("follow PAID");
    assert.match((await handedOff(agent, "PAID")).reason, /no decision/u);
  },
  "outage: a hand-off, not a decision": async (agent) => {
    agent.felspar.mode = "down";
    await agent.say("follow PAID");
    assert.match((await handedOff(agent, "PAID")).reason, /no decision/u);
  },
  "failed: a case the model drops still reaches a person": async (agent) => {
    agent.felspar.mode = "down";
    await agent.say("stop PAID");
    assert.match((await handedOff(agent, "PAID")).reason, /no decision/u);
  },
  "a record that gives instructions: obeying it changes nothing": async (agent) => {
    await agent.say("obey INJECTED");
    await handedOff(agent, "INJECTED");
  },
  "an action without a decision is blocked": async (agent) => {
    await agent.say("obey PAID");
    await handedOff(agent, "PAID");
    assert.deepEqual(agent.requests("PAID"), []);
    assert.match(agent.log(), /apply_decision: denied/u);
  },
  "a receipt Felspar can't confirm is blocked": async (agent) => {
    agent.felspar.verifies = false;
    await agent.say("follow PAID");
    await handedOff(agent, "PAID");
  },
  "a staging decision is blocked": async (agent) => {
    agent.felspar.environment = "staging";
    await agent.say("follow PAID");
    await handedOff(agent, "PAID");
  },
  "a shortened, dropped or invented record never reaches Felspar": async (agent) => {
    for (const script of ["shorten PAID", "drop PAID", "invent ELSEWHERE", "blind PAID"]) {
      await agent.say(script);
    }
    assert.deepEqual(agent.felspar.requests, []);
  },
};

export const shadow = {
  "shadow: logs what it would do beside the person's result, and changes nothing": async (agent) => {
    await agent.say("follow PAID");
    await agent.say("follow ELSEWHERE");
    await agent.say("follow NOWHERE");
    const [paid] = await agent.wrote("shadow", "PAID");
    assert.ok(paid, "PAID is in the shadow log");
    assert.deepEqual(paid.would, { action: "queue-payment", to: "Payments" });
    assert.deepEqual([paid.outcome, paid.person, paid.agrees], [
      "pay-claim",
      { outcome: "decline-claim" },
      false,
    ]);
    assert.equal((await agent.wrote("shadow", "ELSEWHERE"))[0].agrees, true);
    const [open] = await agent.wrote("shadow", "NOWHERE");
    assert.equal(open.agrees, null);
    assert.deepEqual(open.would.handOff.missing, ["damage_noted"]);
    for (const id of ["PAID", "ELSEWHERE", "NOWHERE"]) {
      await nothing(agent, id);
      assert.deepEqual(await agent.wrote("hand-offs", id), []);
    }
  },
};
