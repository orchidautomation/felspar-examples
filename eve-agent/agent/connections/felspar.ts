import { felsparConnection } from "@felspar/sdk/eve";
import { defineMcpClientConnection } from "eve/connections";
import { requestProblem } from "../lib/cases.ts";

// Felspar as a registered company agent, with its own key in FELSPAR_AGENT_KEY.
export default defineMcpClientConnection({
  ...felsparConnection(),
  // A request for a decision must carry the case's records as they were read.
  approval: ({ toolName, toolInput }) => {
    const problem =
      toolName === "felspar__get_job_decision" ? requestProblem(toolInput) : null;
    return problem === null ? "not-applicable" : { type: "denied", reason: problem };
  },
});
