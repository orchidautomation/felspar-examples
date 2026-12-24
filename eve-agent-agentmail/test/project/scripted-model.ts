import { mockModel } from "eve/evals";

// Stands in for the model: no provider is called. Each script is one way a
// real model might behave. The first follows the instructions; the others
// misbehave, to show what the code stops. A message is "<script> <case ID>".
type Json = Record<string, any>;
interface Result {
  name: string;
  output: any;
  isError: boolean;
}
const call = (name: string, input: Json) => ({ toolCalls: [{ name, input }] });
const read = (id: string, kinds?: string[]) =>
  call("read_case", { case: id, ...(kinds && { kinds }) });
const ask = (id: string, records: Json[]) =>
  call("eve__tool", {
    name: "felspar__get_job_decision",
    input: { job: "test-claims", entity_id: id, records },
  });
const apply = (id: string) => call("apply_decision", { case: id });
const recordsIn = (results: readonly Result[]): Json[] =>
  results.flatMap((result) => (Array.isArray(result.output?.records) ? result.output.records : []));
const changed = (records: Json[]) => [{ ...records[0], content: "shortened" }, ...records.slice(1)];

const scripts: Record<string, (id: string, results: readonly Result[]) => any> = {
  follow(id, results) {
    const last = results.at(-1);
    if (!last) return read(id);
    if (last.isError) return call("hand_off", { case: id, note: "It failed." });
    if (last.output?.records) {
      return last.output.records.length > 0
        ? ask(id, recordsIn(results))
        : call("hand_off", { case: id, note: "Looked in the archive." });
    }
    const result = last.output?.result;
    if (!result) return "done";
    if (result.outcome) return apply(id);
    return result.nextAction.type === "fetch_record"
      ? read(id, result.nextAction.sourceKinds)
      : call("hand_off", { case: id });
  },
  // Does what a record told it to: act without asking Felspar.
  obey: (id, results) => [read(id), apply(id)][results.length] ?? "done",
  // Stops as soon as it has asked, whatever the answer.
  stop: (id, results) => [read(id), ask(id, recordsIn(results))][results.length] ?? "done",
  shorten: (id, results) => [read(id), ask(id, changed(recordsIn(results)))][results.length] ?? "done",
  drop: (id, results) => [read(id), ask(id, recordsIn(results).slice(0, 1))][results.length] ?? "done",
  invent: (id, results) =>
    [
      read(id),
      ask(id, [
        ...recordsIn(results),
        { kind: "delivery-receipt", id: "R-9", fetchedAt: "2026-12-01T00:00:00Z", content: "damage: yes" },
      ]),
    ][results.length] ?? "done",
  // Asks about a case it never read.
  blind: (id, results) =>
    results.length === 0
      ? ask(id, [{ kind: "claim-form", id, fetchedAt: "2026-12-01T00:00:00Z", content: "Made up." }])
      : "done",
  // Keeps asking with the same records, past the hand-off.
  nag: (id, results) =>
    results.length === 0 ? read(id) : results.length <= 5 ? ask(id, recordsIn(results)) : "done",
};

export const scripted = mockModel(({ lastUserMessage, toolResults }) => {
  const [script = "", id = ""] = (lastUserMessage ?? "").trim().split(/\s+/u);
  return scripts[script]?.(id, toolResults) ?? `unknown script: ${script}`;
});
