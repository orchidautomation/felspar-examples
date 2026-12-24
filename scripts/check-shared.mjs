// eve-agent-agentmail is eve-agent plus the AgentMail parts. Keep the files
// they share identical, so a fix in one reaches the other.
import { readFile } from "node:fs/promises";

const shared = [
  ".gitignore",
  "tsconfig.json",
  "agent/agent.ts",
  "agent/connections/exa.ts",
  "agent/connections/felspar.ts",
  "agent/hooks/felspar-decisions.ts",
  "agent/hooks/open-cases.ts",
  "agent/lib/cases.ts",
  "agent/lib/felspar-gate.ts",
  "agent/lib/local-desk.ts",
  "agent/lib/local-source.ts",
  "agent/lib/log.ts",
  "agent/lib/types.ts",
  "agent/skills/writing/SKILL.md",
  "agent/tools/apply_decision.ts",
  "agent/tools/current_time.ts",
  "agent/tools/hand_off.ts",
  "agent/tools/read_case.ts",
  "agent/tools/web_fetch.ts",
  "agent/tools/web_search.ts",
  "test/agent.test.mjs",
  "test/fake-felspar.mjs",
  "test/harness.mjs",
  "test/local-only.mjs",
  "test/project/cases.json",
  "test/project/scripted-model.ts",
  "test/project/settings.ts",
  "test/removed.test.mjs",
  "test/scenarios.mjs",
];
const differing = [];
for (const file of shared) {
  const [basic, gated] = await Promise.all(
    ["eve-agent", "eve-agent-agentmail"].map((example) => readFile(`${example}/${file}`, "utf8"))
  );
  if (basic !== gated) {
    differing.push(file);
  }
}
if (differing.length > 0) {
  console.error(`eve-agent and eve-agent-agentmail differ in: ${differing.join(", ")}`);
  process.exit(1);
}
console.log(`${shared.length} shared files identical`);
