// The examples' entry scripts parse (node --check), without running them: most need a Felspar key.
import { execFileSync } from "node:child_process";

const scripts = [
  "no-agent/decide.mjs",
  "crm-and-agent/decide.mjs",
  "crm-and-agent/verify.mjs",
  "crm-and-agent/cases.mjs",
  "claude-code-hooks/.claude/hooks/felspar-hook.mjs",
  "claude-code-hooks/.claude/hooks/change-record.mjs",
  "claude-code-hooks/dry-run.mjs",
];
for (const script of scripts) execFileSync(process.execPath, ["--check", script], { stdio: "inherit" });
console.log(`${scripts.length} example scripts parse`);
