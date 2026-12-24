# Features and how to check them

| Feature | Source | Feature file | Boundary |
| --- | --- | --- | --- |
| Both Eve agents read a case, act only on a decision, and give everything else to a person | `eve-agent*/agent/`, `eve-agent*/test/` | `eve-agents.md` | Scripted model, local fake Felspar; no key, no network beyond loopback |
| The AgentMail agent's action gate allows a draft only for a decided case, its allowed output and checked text | `eve-agent-agentmail/agent/lib/felspar-gate.ts`, `agent/hooks/felspar-decisions.ts` | `eve-action-gate.md` | Scripted Eve runtime and a local fake Felspar; no model, no email, no network beyond loopback |
| The coding-agent hook allows, flags or blocks a command, with approvals read from Linear | `claude-code-hooks/.claude/hooks/felspar-hook.mjs`, `change-record.mjs` | `claude-code-hook.md` | Recorded Linear and Felspar answers; a live run needs `FELSPAR_AGENT_KEY` |
| eve-agent and eve-agent-agentmail stay in step; every example script parses | `scripts/check-shared.mjs`, `scripts/check-syntax.mjs` | `shared-and-syntax.md` | Static: reads and parses files, runs none |
