# Felspar agent on Eve

An [Eve](https://github.com/vercel/eve) agent that works a queue of cases from your company's own decisions. It reads the case, sends the records to Felspar, and carries out what Felspar decided. When Felspar can't decide yet, it looks for the missing record. When that fails, a person gets the case with what is missing.

It is a starting point for your first agent: to use it for another queue, you change one settings file.

```text
you: work claim CLM-1077

agent ─ read_case ────────► the claim form
      ─ get_job_decision ─► not decided: read the delivery receipt
      ─ read_case ────────► the delivery receipt, from the archive
      ─ get_job_decision ─► outcome: decline-claim, why, next step, receipt
      ─ apply_decision ───► Felspar confirms the receipt ─► shadow: would queue the decline letter
```

The sample queue is damaged-freight claims at Pennywhistle Freight, a fictional carrier.

## Try it without a key

```sh
npm install   # Node.js 24.15 or later
npm test
```

The tests run this agent's own files with a scripted model and a fake Felspar on your machine.

## Run it

1. In [Felspar](https://app.felspar.ai), release a job. To try the sample, make one from [`samples/policy.md`](samples/policy.md), with the outcomes `pay-claim`, `decline-claim` and `claims-lead`. The settings leave `claims-lead` out on purpose, so those claims go to a person. Felspar also holds declines for a person unless the job says they may act alone, so tell your assistant to draft the job with `adverseOutcomes: "act"` if you want sample declines such as `CLM-1077` to go through.
2. In Settings → Company agents, register an agent for that job and create its key.
3. `cp .env.example .env.local` and paste in the key, plus a [Vercel AI Gateway](https://vercel.com/ai-gateway) key for the model.
4. Check that the job ID, record kinds and outcomes in [`agent/settings.ts`](agent/settings.ts) match your job.
5. `npm run dev`, then type `work claim CLM-1042`. The other samples are `CLM-1077` (a record kept elsewhere), `CLM-1103` (a record nobody can find) and `CLM-1118` (a record that tries to give the agent instructions).

It starts in shadow mode: it changes nothing, and writes what it would do to `.data/shadow.jsonl`.

No Gateway key? Set `model: chatgpt()` in `settings.ts` (import it from `eve/models/openai`) and use `/login` in `npm run dev` to sign in with a ChatGPT subscription. That works on your machine only.

## Point it at a different queue

Edit two files, `agent/settings.ts` and `.env.local`. For example, for a property manager's repair requests:

```ts
job: "repair-requests",
environment: "staging",
mode: "shadow",
reads: {
  source: localSource(cases), // your own reader goes here
  kinds: ["tenant-request", "lease", "inspection-report"],
  pasted: false,
  web: false,
},
outcomes: {
  "send-contractor": { action: "open-work-order", to: "Maintenance desk" },
  "tenant-repair": { action: "send-guide", to: "Tenant services" },
},
handOffTo: "Property manager",
```

| Setting | What it does |
| --- | --- |
| `job` | The one job this agent runs, by its ID in Felspar |
| `environment` | Decisions from any other environment are refused. The key must belong to the same one |
| `model` | Any model Eve supports |
| `mode` | `shadow` changes nothing; `live` acts |
| `reads.source`, `reads.kinds` | Where records come from, and which kinds the job takes |
| `reads.pasted`, `reads.web` | Also accept records a person pastes, or pages the agent reads. Both are off: the code can't check these against your own system, so the agent could send one with the wrong words |
| `outcomes` | What each outcome does. One you leave out goes to a person |
| `handOffTo` | Who takes a case the agent can't finish |
| `desk` | Where actions and hand-offs go |

Put the new key in `.env.local`. The sample cases are in `samples/cases.json`: replace them with a few of your own while you test, and keep real customer records out of Git.

## Connect your records

The agent reads through one small interface, `CaseSource` in [`agent/lib/types.ts`](agent/lib/types.ts). `localSource` implements it from a JSON file. To read from a CRM, an ERP or a help desk, write your own and name it in `settings.ts`:

```ts
import type { CaseSource } from "./types.ts";

export function myDesk(): CaseSource {
  return {
    async records(caseId, kinds) {
      // No kinds: what you normally open for a case.
      // With kinds: look for those in particular, wherever they are kept.
      const ticket = await fetchTicket(caseId);
      return [
        { kind: "ticket-thread", id: caseId, fetchedAt: new Date().toISOString(), content: ticket },
      ];
    },
  };
}
```

- Return each record whole, as your system gave it. Don't summarize it.
- Set `fetchedAt` to when you read it.
- For a record that exists but didn't load, send `notLoaded` in place of `content`.
- Keep one case's records under about 40 KB in all. Eve shortens longer tool results before the model sees them, and the agent then hands the case off instead of sending a shortened record.

Use a read-only login for it. The other half is `Desk`, in the same file: `act` carries out an outcome and `handOff` gives a case to a person. `localDesk` writes both to files in `.data/`. Each call carries a `key`, so your system can ignore a repeat.

## Shadow mode

With `mode: "shadow"` the agent decides as usual, but `Desk` is never called. Each case adds a line to `.data/shadow.jsonl`: Felspar's outcome, what the agent would have done, what a person did, and whether they agree.

```json
{"case":"CLM-1077","outcome":"decline-claim","would":{"action":"queue-decline-letter","to":"Claims correspondence"},"person":{"outcome":"decline-claim","decidedAt":"2026-12-17T10:30:00Z"},"agrees":true}
```

The person's result comes from `personResult` on your source, an optional second method. It is read after the decision and never shown to the agent.

Two limits today:

- **Felspar doesn't know these decisions are a shadow run.** The tools an Eve agent uses have no shadow option, so Felspar records them as ordinary decisions, and they use the case's attempts. Use a staging key, or cases that no live agent is working.
- **The agent doesn't send the person's result to Felspar.** To see the comparison there too, send it from your own backend with `recordCustomerResult` in [`@felspar/sdk`](https://www.npmjs.com/package/@felspar/sdk), and read the agreement report without its shadow filter.

## What the code makes sure of

The model can be wrong or be talked into something, so these don't depend on it:

- **It acts only on a decision.** `apply_decision` passes Felspar's [action gate](https://docs.felspar.ai/guides/pre-action-gate): the case was decided, in the right environment, and Felspar confirms the receipt. The tool takes no outcome from the model.
- **It sends whole records.** A request with a record shortened, left out or made up is stopped before it reaches Felspar.
- **It stops asking** once Felspar hands a case to a person.
- **No case is dropped.** An outage, a refusal or a turn that just ends gives the case to a person.
- **Records are data.** Text in a record that tells the agent to act can't get past the checks above.

`npm test` checks each one, then removes it from a copy of the agent and confirms the check fails.

## What's in it

| File | What it does |
| --- | --- |
| `agent/settings.ts` | Everything about your queue |
| `agent/instructions.md` | How the agent works a case, for any job |
| `agent/connections/felspar.ts` | Connects to Felspar with [`@felspar/sdk`](https://www.npmjs.com/package/@felspar/sdk), and checks each request's records |
| `agent/tools/` | `read_case`, `apply_decision`, `hand_off`, the clock, and web reading when you turn it on |
| `agent/hooks/` | Records Felspar's decisions for the gate, and hands off a case left open |
| `agent/lib/` | The interfaces, the local source and desk, the gate, and the open cases |
| `agent/skills/writing/SKILL.md` | How to write a reply, when a decision asks for one |

It is written for a job whose cases have their own ID, such as a claim or ticket number. It pins Eve 1.27.0 exactly, because Eve releases often; run `npm test` when you move it.

## Before you deploy

- Replace `localDesk`: files in `.data/` don't outlive most hosts.
- Choose who may call the agent. A built Eve server refuses everyone until you [set its authentication](https://eve.dev/docs/guides/auth-and-route-protection).
- Run in shadow mode first, and read the disagreements with the person who owns the policy.

## Next

- Let the agent write email drafts too: [`eve-agent-agentmail`](../eve-agent-agentmail).
- No agent at all: [`no-agent`](../no-agent).
- Docs: [docs.felspar.ai/integrations/eve](https://docs.felspar.ai/integrations/eve).
