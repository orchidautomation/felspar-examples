# Felspar agent on Eve, with gated email drafts

The [`eve-agent`](../eve-agent) example, plus an [AgentMail](https://agentmail.to) inbox the agent can write drafts in. Read that README first: the settings file, your own records, shadow mode and the checks work the same way here.

Every draft passes Felspar's **action gate** first. The gate allows a draft only when all of these hold:

- Felspar decided this case, and Felspar re-verifies that decision's receipt.
- The decided outcome lists the output the draft writes (here, a `customer-reply`).
- The draft's text is exactly what Felspar's `check_output` passed.

Anything else is denied, with the company's next step instead. The agent never sends email; a person reviews and sends each draft.

```text
agent ─ get_job_decision ─► outcome: billing-team   (lists the output customer-reply)
      ─ check_output ─────► pass
      ─ create_draft ─────► gate: receipt verified, outcome allows customer-reply, text matches ─► draft saved
      ─ apply_decision ───► gate: receipt verified ─► ticket assigned to Billing
```

The sample queue is support tickets at Harbor Cloud, a fictional hosting company.

## Run it

1. Do steps 1 and 2 of [`eve-agent`](../eve-agent#run-it). To try the sample, make the job from [`samples/policy.md`](samples/policy.md), with the outcomes `billing-team`, `technical-support` and `support-lead`, and the output `customer-reply` for the first two. The settings leave `support-lead` out on purpose, so those tickets go to a person.
2. In [AgentMail](https://agentmail.to), create an inbox for the agent and an API key.
3. `npm install`, then `cp .env.example .env.local` and fill in the keys and the inbox.
4. Check that the job, record kinds, outcomes and `drafts` in [`agent/settings.ts`](agent/settings.ts) match your job.
5. `npm run dev`, then type `work ticket HC-1201`.

It starts in shadow mode, which writes no drafts. Set `mode: "live"` to write them. Until you trust it, list your own address in `drafts.onlyTo`: a draft to anyone else is denied.

## What's added to `eve-agent`

| File | What it does |
| --- | --- |
| `agent/connections/agentmail.ts` | The inbox: list, read and create drafts. No tool that sends or edits one |
| `drafts` in `agent/settings.ts` | The output a draft writes, the draft field that names the case, and test addresses |
| `agent/instructions.md` | When to write a draft |

The rules come from the released job, not from this code: change the policy, release it, and the gate follows. [How the gate works](https://docs.felspar.ai/guides/pre-action-gate).

## How long a decision counts

The hook in `agent/hooks/felspar-decisions.ts` saves each decision and output check in the Eve session, and the gate reads them back, so a session on a deployed agent can still act after a restart. `eve dev` keeps sessions only while it runs.

- Saved evidence is never enough alone. Every action needs Felspar to confirm the receipt and the output check again, for the same case and the exact text.
- Each subagent needs its own decision and output check.
- Keep the saved state private to the app: never give the model a tool that writes it.
- Keep the hook in its own file. It handles every event, and another `*` handler in the same file would replace it. Removing it is not detected, but nothing new can then be approved.

`npm run test:gate`, from a clone of the whole repository, checks this on real Eve sessions with a scripted model and no key: a wrong case, changed text, altered evidence, another session, a subagent, and a restart of the built agent.
