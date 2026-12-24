---
name: verify-examples
description: Run felspar-examples on a branch and check a change to an example works - the offline Eve agent tests, the scripted Eve proof of the action gate, the coding-agent hook against recorded Linear answers, and a live decision when a Felspar agent key is available. Use for orchid-work's Verify step in this repository, or when asked to run, try or check an example.
---

# Verify felspar-examples

Each example is a small program people copy. Prove a change on the example it touches, on this checkout's unmerged code. Nothing here deploys: merging only publishes the files.

## Launch

From the repository root, on the branch:

```bash
node scripts/setup.mjs          # npm ci at the root and in each example with a lockfile
```

Ready means the next command prints `ready`. Node must match `.node-version` (24.15.0).

Keys, by environment variable name only (never print them; each example reads `.env.local`, copied from its `.env.example`):

- `FELSPAR_AGENT_KEY`: a company agent's key for a released job (app.felspar.ai, Workspace, Company agents). Every live decision needs it. Factory VMs have none for this repository, so a live run is **Not run: no FELSPAR_AGENT_KEY** there.
- `AI_GATEWAY_API_KEY` (or a ChatGPT login), `EXA_API_KEY`, `AGENTMAIL_API_KEY`: only for running an Eve agent by hand with `npm run dev`.

The checks below need no key and make no call outside this machine.

## Doctor

```bash
node scripts/setup.mjs --check
```

Expect `ready`, exit 0. `not ready: ...` names what to fix (usually: run setup again); stop until it says `ready`.

## Drive

Pick the features the change touches (`features/README.md` maps each to its files):

- How the Eve agents work a case, and shadow mode: `features/eve-agents.md`.
- Action gate in the AgentMail Eve agent: `features/eve-action-gate.md`.
- Coding-agent hook and its Linear approvals: `features/claude-code-hook.md`.
- Shared files and example scripts: `features/shared-and-syntax.md`.
- A live decision (`no-agent`, `crm-and-agent`, the Eve agents, `dry-run`): only with `FELSPAR_AGENT_KEY` set, against the job that key is for. It reads decisions and writes nothing in Felspar beyond the run's receipt.

`npm run check` runs every keyless feature at once; it is also `quality.verify`. The Python example (`bash scripts/check-python.sh`) needs Python 3.11+ with `venv`; without it, record **Not run** and rely on CI.

## Evidence

Write `.agent-artifacts/verification.md` in orchid-work's shape: the head commit, the surface (which example, keyless or live), each command and the lines of its output that prove the result (test counts, the gate's decisions, `ready`), and a **Not run** line for each path that needed a key or tool you lacked. The Eve proof leaves its project under `eve-agent-agentmail/.agent-artifacts/eve-runtime/`; quote from it, do not commit it.

## Cleanup

The checks start and stop their own processes. Leave `.agent-artifacts/` (gitignored) for the evidence. Never delete another example's `node_modules` or `.env.local`.
