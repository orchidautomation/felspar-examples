import { defineDynamic, defineMcpClientConnection } from "eve/connections";
import { settings } from "../settings.ts";

// Web search and page reading through Exa's hosted MCP server, when the
// settings let the agent read the web. It needs no key at its free rate limit;
// set EXA_API_KEY for more. It works with any model, including one with no
// search of its own, and can read sites that block a plain fetch.
const exa = defineMcpClientConnection({
  url: process.env.EXA_API_KEY
    ? `https://mcp.exa.ai/mcp?exaApiKey=${encodeURIComponent(process.env.EXA_API_KEY)}`
    : "https://mcp.exa.ai/mcp",
  description:
    "Exa: search the web (web_search_exa) and read a page's text (web_fetch_exa), including sites that block a plain fetch.",
  tools: { allow: ["web_search_exa", "web_fetch_exa"] },
});
export default defineDynamic(() => (settings.reads.web ? exa : null));
