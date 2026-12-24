import type { Settings } from "./lib/types.ts";
import { localDesk } from "./lib/local-desk.ts";
import { localSource } from "./lib/local-source.ts";
import cases from "../samples/cases.json" with { type: "json" };

// Everything that makes this agent about one queue. To point it at another,
// edit this file and .env.local; nothing else in agent/ names a job.
//
// The sample queue: support tickets at Harbor Cloud, a fictional hosting company,
// decided by the policy in samples/policy.md.
export const settings: Settings = {
  // The job's ID in Felspar, and the environment its decisions must come from.
  // A key is bound to one environment: use a staging key with "staging".
  job: "support-ticket-routing",
  environment: "production",

  // Any model Eve supports. A string is a Vercel AI Gateway model ID.
  model: "anthropic/claude-opus-5.5",

  // "shadow": decide, and log what the agent would do beside what a person
  // did. Nothing is changed. "live": do it.
  mode: "shadow",

  reads: {
    // Where a case's records come from. Replace localSource with your own
    // reader (see "Connect your records" in the README).
    source: localSource(cases),
    // The kinds of record the job takes, as get_job_requirements names them.
    // Records of any other kind never reach the agent.
    kinds: ["ticket-thread", "account-record"],
    // Also accept records a person pastes into the chat. The job must allow it.
    pasted: false,
    // Also let the agent search and read the web for evidence.
    web: false,
  },

  // What each of the job's outcomes does. An outcome that isn't listed, and
  // any case Felspar doesn't decide, goes to a person.
  outcomes: {
    "billing-team": { action: "assign", to: "Billing" },
    "technical-support": { action: "assign", to: "Technical support" },
  },
  // Who takes a case the agent hands off.
  handOffTo: "Support lead",

  // Where actions and hand-offs go. Replace localDesk with your own system.
  desk: localDesk(),

  // Email drafts, in the inbox named in .env.local. Never written in shadow mode.
  drafts: {
    // The output a draft writes, by its ID in the job (get_job_requirements
    // lists each outcome's outputs).
    output: "customer-reply",
    // The draft field that names the case: its one label is the ticket ID.
    // Leave this out for a job about companies: recipients then name the case.
    caseField: "labels",
    // While testing, the only addresses a draft may go to:
    // onlyTo: ["you@example.com"],
  },
};
