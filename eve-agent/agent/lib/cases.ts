import { createHash } from "node:crypto";
import { defineState } from "eve/context";
import { settings } from "../settings.ts";
import { gate, state as felsparState } from "./felspar-gate.ts";
import { appendLine } from "./log.ts";
import type { CaseRecord, HandOff } from "./types.ts";

// The cases this session has read, and what became of each.
interface OpenCase {
  // Each record read, by kind and ID: a fingerprint of exactly what the
  // source returned and when.
  read: Record<string, string>;
  closed: boolean;
}
const cases = defineState<Record<string, OpenCase>>("agent.cases", () => ({}));

type JsonObject = Record<string, unknown>;
const isObject = (value: unknown): value is JsonObject =>
  typeof value === "object" && value !== null && !Array.isArray(value);

// The same JSON, whatever order its keys arrive in.
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (isObject(value)) {
    const fields = Object.keys(value).sort();
    return `{${fields.map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}
const fingerprint = (record: unknown) =>
  createHash("sha256").update(canonical(record)).digest("hex");
const nameOf = (record: JsonObject) => `${String(record.kind)} ${String(record.id)}`;

export function noteRead(caseId: string, records: readonly CaseRecord[]) {
  cases.update((all) => {
    const read = { ...all[caseId]?.read };
    for (const record of records) read[nameOf({ ...record })] = fingerprint(record);
    return { ...all, [caseId]: { read, closed: false } };
  });
}
export const openCases = () =>
  Object.entries(cases.get())
    .filter(([, row]) => !row.closed)
    .map(([caseId]) => caseId);
export const isOpen = (caseId: string) => openCases().includes(caseId);
export function closeCase(caseId: string) {
  cases.update((all) => ({ ...all, [caseId]: { read: all[caseId]?.read ?? {}, closed: true } }));
}

// Felspar's newest result for a case, exactly as Felspar returned it. A
// refusal or an outage records none.
export interface Decision {
  outcome: string | null;
  executionObjectId: string | null;
  nextStep: string | null;
  escalation: string | null;
  missing: string[];
  // Felspar said to stop asking and give the case to a person.
  handOff: boolean;
}
const text = (value: unknown) => {
  const words = isObject(value) ? value.text : value;
  return typeof words === "string" && words !== "" ? words : null;
};
function decisionIn(output: unknown): { caseId: string | null; decision: Decision } | null {
  let reply = output;
  if (typeof reply === "string") {
    try {
      reply = JSON.parse(reply);
    } catch {
      return null;
    }
  }
  const result = isObject(reply) ? reply.result : undefined;
  if (!isObject(result)) return null;
  const next = isObject(result.nextAction) ? result.nextAction : {};
  const attempts = isObject(result.attempts) ? result.attempts : {};
  const needs = Array.isArray(result.needs) ? result.needs.filter(isObject) : [];
  return {
    caseId: isObject(result.case) ? text(result.case.id) : null,
    decision: {
      outcome: text(result.outcome),
      executionObjectId: text(result.executionObjectId),
      nextStep: text(result.nextStep),
      escalation: isObject(result.escalation) ? text(result.escalation.id) : null,
      missing: needs.map((need) => String(need.key)),
      handOff:
        isObject(result.escalation) || next.type === "handoff" || attempts.next === "escalate",
    },
  };
}
export function newestDecision(caseId: string): Decision | null {
  const rows = felsparState.get()?.completed ?? [];
  for (const { toolName, input, output } of [...rows].reverse()) {
    if (!gate.isDecisionTool(toolName)) continue;
    const found = decisionIn(output);
    const asked = isObject(input) ? text(input.entity_id) : null;
    // Felspar may return the ID in its job's own form, such as lower case.
    if (found && (asked === caseId || found.caseId === caseId)) return found.decision;
  }
  return null;
}
// Why this request for a decision must not be sent, or null. The model writes
// the request, so code checks that the evidence is what the source returned:
// every record, whole, with the time it was read, and nothing invented.
export function requestProblem(input: unknown): string | null {
  if (!isObject(input)) return "Send the request as an object.";
  if (input.job !== settings.job) return `This agent only runs the job ${settings.job}.`;
  if (input.facts !== undefined) return "Send whole records under records, not facts.";
  const records = Array.isArray(input.records) ? input.records.filter(isObject) : [];
  const caseId = text(input.entity_id);
  // A job that issues or derives its case IDs is asked without one at first.
  const candidates = caseId === null ? openCases() : [caseId];
  if (!candidates.some((id) => Object.hasOwn(cases.get(), id))) {
    return "Read the case first with read_case, then send its records.";
  }
  const names = records.map(nameOf);
  const row = candidates
    .map((id) => ({ id, read: cases.get()[id]?.read ?? {} }))
    .find(({ read }) => names.some((name) => Object.hasOwn(read, name)));
  if (caseId !== null && newestDecision(caseId)?.handOff) {
    return `Felspar handed ${caseId} to a person. Don't ask again: call hand_off.`;
  }
  for (const record of records) {
    const name = nameOf(record);
    const known = row && Object.hasOwn(row.read, name) ? row.read[name] : undefined;
    if (known !== undefined) {
      if (known !== fingerprint(record)) {
        return `Send ${name} exactly as read_case returned it: every field, whole, with its fetchedAt.`;
      }
    } else if (
      !(record.manual === true && settings.reads.pasted) &&
      !(typeof record.url === "string" && settings.reads.web)
    ) {
      return `${name} isn't a record read_case returned for this case. Send only records you read.`;
    }
  }
  const left = Object.keys(row?.read ?? {}).filter((name) => !names.includes(name));
  if (left.length > 0) return `Send every record you read. Missing: ${left.join(", ")}.`;
  return records.length === 0 ? "There are no records to decide on. Call hand_off." : null;
}

// What a shadow run would have done, beside what a person did.
export async function logShadow(caseId: string, would: object, outcome: string | null) {
  // Read only now, after the decision, and never returned to the model.
  const person = (await settings.reads.source.personResult?.(caseId)) ?? null;
  await appendLine("shadow.jsonl", {
    case: caseId,
    outcome,
    would,
    person,
    agrees: person === null || outcome === null ? null : person.outcome === outcome,
  });
}

// Give a case to a person, with what Felspar said is missing. The facts come
// from Felspar's own result, not from the model's account of it.
export async function handOff(caseId: string, callId: string, note: string | null) {
  const decision = newestDecision(caseId);
  let reason = "Felspar returned no decision: it was unavailable or refused the request.";
  if (decision?.outcome) {
    reason = `Felspar decided ${decision.outcome}, and the agent did not act on it.`;
  } else if (decision) {
    reason = decision.handOff
      ? "Felspar could not decide this case and handed it to a person."
      : "Felspar needs more evidence, and the agent could not find it.";
  }
  const entry: HandOff = {
    key: `${caseId}:${callId}`,
    case: caseId,
    to: settings.handOffTo,
    reason,
    missing: decision?.missing ?? [],
    nextStep: decision?.nextStep ?? null,
    escalation: decision?.escalation ?? null,
    note,
  };
  if (settings.mode === "live") {
    await settings.desk.handOff(entry);
  } else {
    await logShadow(caseId, { handOff: entry }, decision?.outcome ?? null);
  }
  closeCase(caseId);
  return entry;
}
