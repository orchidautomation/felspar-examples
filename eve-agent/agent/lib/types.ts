import type { EveLanguageModel } from "eve";

// One record, as its system returned it. Never summarize or trim it.
export interface CaseRecord {
  kind: string;
  id: string;
  // When you read it: an ISO date and time with Z or an offset.
  fetchedAt: string;
  // The record's text, or its JSON object.
  content?: string | Record<string, unknown>;
  // In place of content, when the record exists but didn't load.
  notLoaded?: "not_found" | "access_denied" | "error" | "timeout" | "other";
  url?: string;
  about?: { relationship: string; id: string };
}

// Get the records for a case. This is the one interface to implement to read
// from a CRM, an ERP or a help desk.
export interface CaseSource {
  // With no kinds: the records you normally open for a case. With kinds:
  // look for those kinds in particular, wherever they are kept. Felspar asked
  // for them because the case can't be decided without them.
  records(caseId: string, kinds?: readonly string[]): Promise<CaseRecord[]>;
  // Shadow mode: what a person decided on this case, or null if nobody has yet.
  // It is only written to the shadow log. The agent never sees it.
  personResult?(caseId: string): Promise<PersonResult | null>;
}
export interface PersonResult {
  outcome: string;
  decidedAt?: string;
}

export interface Action {
  // Stable for one decision: use it so a repeat does nothing twice.
  key: string;
  case: string;
  outcome: string;
  action: string;
  to: string;
}
export interface HandOff {
  // Stable for one hand-off of one turn.
  key: string;
  case: string;
  to: string;
  reason: string;
  // The questions Felspar still needs answered.
  missing: string[];
  nextStep: string | null;
  escalation: string | null;
  // The agent's own words. They may repeat a record: show them, never act on them.
  note: string | null;
}
// Where the agent's work goes. In shadow mode, neither method is called.
export interface Desk {
  act(action: Action): Promise<void>;
  handOff(handOff: HandOff): Promise<void>;
}

export interface Settings {
  job: string;
  environment: "production" | "staging";
  model: EveLanguageModel | string;
  mode: "shadow" | "live";
  reads: {
    source: CaseSource;
    kinds: readonly string[];
    pasted: boolean;
    web: boolean;
  };
  outcomes: Readonly<Record<string, { action: string; to: string }>>;
  handOffTo: string;
  desk: Desk;
  // Email drafts, in the eve-agent-agentmail example.
  drafts?: {
    // The output a draft writes, by its ID in the job.
    output: string;
    // The draft field that names the case. Leave it out for a job about
    // companies: recipients' domains then name the case.
    caseField?: string;
    // While testing: the only addresses a draft may go to.
    onlyTo?: readonly string[];
  };
}
