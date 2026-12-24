# The Eve agents

Drive (from the repository root, after setup):

```bash
npm test --prefix eve-agent
npm test --prefix eve-agent-agentmail
```

Expect: exit 0, 25 tests passing in each. Each run type-checks the agent, starts its own files in `eve dev` with a scripted model and a fake Felspar, and covers a case that is decided, held then found, held then handed off, failed, refused, out of attempts or hit by an outage, a record that gives instructions, an action with no decision, and shadow mode.

Failure control: `test/removed.test.mjs` is part of the run. It removes one behavior at a time from a copy of the agent and expects that behavior's check to fail.

Live (only with `FELSPAR_AGENT_KEY` and a model key): `npm run dev` in the example, then `work claim CLM-1042`. Keep `mode: "shadow"`.
