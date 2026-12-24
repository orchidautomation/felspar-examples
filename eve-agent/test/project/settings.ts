import type { Settings } from "./lib/types.ts";
import { localDesk } from "./lib/local-desk.ts";
import { localSource } from "./lib/local-source.ts";
import { scripted } from "./lib/scripted-model.ts";
import cases from "../samples/cases.json" with { type: "json" };

// The tests' own settings, so editing yours never breaks them.
export const settings: Settings = {
  job: "test-claims",
  environment: "production",
  model: scripted,
  mode: process.env.TEST_AGENT_MODE === "shadow" ? "shadow" : "live",
  reads: {
    source: localSource(cases),
    kinds: ["claim-form", "delivery-receipt"],
    pasted: false,
    web: false,
  },
  outcomes: {
    "pay-claim": { action: "queue-payment", to: "Payments" },
    "decline-claim": { action: "queue-letter", to: "Letters" },
  },
  handOffTo: "Claims lead",
  desk: localDesk(),
};
