import type { Desk } from "./types.ts";
import { appendLine } from "./log.ts";

// Writes actions and hand-offs to files, in place of a real system.
export function localDesk(): Desk {
  return {
    act: (action) => appendLine("actions.jsonl", action),
    handOff: (handOff) => appendLine("hand-offs.jsonl", handOff),
  };
}
