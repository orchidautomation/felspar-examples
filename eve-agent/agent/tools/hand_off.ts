import { defineTool } from "eve/tools";
import { handOff, isOpen } from "../lib/cases.ts";
import { settings } from "../settings.ts";

export default defineTool({
  description:
    "Give a case to a person. Call it when Felspar says handoff, when you can't find the record it asks for, or when Felspar is unavailable or refuses the request. What is missing is added from Felspar's result.",
  inputSchema: {
    type: "object",
    properties: {
      case: { type: "string", description: "The case's ID" },
      note: { type: "string", maxLength: 1000, description: "Where you looked, in one or two sentences" },
    },
    required: ["case"],
    additionalProperties: false,
  },
  async execute(input, ctx) {
    const caseId = String(input.case);
    if (!isOpen(caseId)) return { case: caseId, status: "nothing to hand off: read the case first" };
    const note = typeof input.note === "string" ? input.note : null;
    const entry = await handOff(caseId, ctx.callId, note);
    return {
      ...entry,
      status: settings.mode === "live" ? "handed off" : "shadow: nothing was changed",
    };
  },
});
