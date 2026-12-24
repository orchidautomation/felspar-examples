# The AgentMail agent's action gate

Drive (from the repository root, after setup):

```bash
npm run test:gate --prefix eve-agent-agentmail
node --test tests/gate.test.mjs
```

Expect: exit 0. The Eve proof prints a JSON report whose `decisions` include an `approved` draft ("Felspar reproduced the receipt") and denied ones with the company's reason. `gate.test.mjs` passes every case.

Failure control: the proof also runs a session whose hook recorded nothing, and expects the gate to refuse it with "Felspar's Eve hook has not recorded supported events for this session". A gate that allowed every draft fails the proof; one that refused every draft fails the `approved` case.
