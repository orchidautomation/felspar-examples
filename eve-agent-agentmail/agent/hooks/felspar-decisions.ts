import { felsparDecisionEvents } from "@felspar/sdk/eve";
import { defineHook } from "eve/hooks";
import { gate, state } from "../lib/felspar-gate.ts";

// Record each Felspar decision and output check as Felspar returned it, with
// the case the call asked about, so the action gate can check it. Keep this
// in its own file: it handles every event, and a second "*" would replace it.
export default defineHook({ events: felsparDecisionEvents(gate, { state }) });
