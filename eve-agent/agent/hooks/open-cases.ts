import { defineHook } from "eve/hooks";
import { handOff, openCases } from "../lib/cases.ts";

// No case is left hanging. If a turn ends with a case the agent read but
// neither acted on nor handed off (Felspar was down, refused the request, or
// the model just stopped), it goes to a person now.
export default defineHook({
  events: {
    async "turn.settled"(event) {
      for (const caseId of openCases()) {
        await handOff(caseId, `turn:${event.data.outcome}`, null);
      }
    },
  },
});
