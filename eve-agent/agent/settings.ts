import type { Settings } from "./lib/types.ts";
import { localDesk } from "./lib/local-desk.ts";
import { localSource } from "./lib/local-source.ts";
import cases from "../samples/cases.json" with { type: "json" };

// Everything that makes this agent about one queue. To point it at another,
// edit this file and .env.local; nothing else in agent/ names a job.
//
// The sample queue: damaged-freight claims at Pennywhistle Freight, a fictional
// carrier, decided by the policy in samples/policy.md.
export const settings: Settings = {
  // The job's ID in Felspar, and the environment its decisions must come from.
  // A key is bound to one environment: use a staging key with "staging".
  job: "freight-damage-claims",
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
    kinds: ["claim-form", "inspection-report", "delivery-receipt"],
    // Also accept records a person pastes into the chat. The job must allow it.
    pasted: false,
    // Also let the agent search and read the web for evidence.
    web: false,
  },

  // What each of the job's outcomes does. An outcome that isn't listed, and
  // any case Felspar doesn't decide, goes to a person.
  outcomes: {
    "pay-claim": { action: "queue-payment", to: "Claims payments" },
    "decline-claim": { action: "queue-decline-letter", to: "Claims correspondence" },
  },
  // Who takes a case the agent hands off.
  handOffTo: "Claims lead",

  // Where actions and hand-offs go. Replace localDesk with your own system.
  desk: localDesk(),
};
