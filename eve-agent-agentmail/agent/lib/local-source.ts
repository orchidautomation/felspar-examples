import type { CaseRecord, CaseSource, PersonResult } from "./types.ts";

// Fictional records from a JSON file, in place of a real system.
interface LocalCases {
  [caseId: string]: {
    records: (Omit<CaseRecord, "fetchedAt"> & {
      // Kept somewhere else: found only when looked for by kind.
      elsewhere?: boolean;
    })[];
    personResult?: PersonResult;
  };
}

export function localSource(cases: unknown): CaseSource {
  const all = cases as LocalCases;
  const found = (caseId: string) => (Object.hasOwn(all, caseId) ? all[caseId] : undefined);
  return {
    async records(caseId, kinds) {
      const fetchedAt = new Date().toISOString();
      return (found(caseId)?.records ?? [])
        .filter((record) => (kinds ? kinds.includes(record.kind) : !record.elsewhere))
        .map(({ elsewhere: _, ...record }) => ({ ...record, fetchedAt }));
    },
    async personResult(caseId) {
      return found(caseId)?.personResult ?? null;
    },
  };
}
