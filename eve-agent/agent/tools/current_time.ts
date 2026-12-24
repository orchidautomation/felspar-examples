import { defineTool } from "eve/tools";

// The time now, for a web page's fetchedAt: when the agent read it.
// Without it the agent fetched time services to find out.
export default defineTool({
  description: "Get the current time (UTC, ISO 8601). Use it as fetchedAt on the record for a web page you read.",
  inputSchema: { type: "object", properties: {}, additionalProperties: false },
  execute() {
    return { now: new Date().toISOString() };
  },
});
