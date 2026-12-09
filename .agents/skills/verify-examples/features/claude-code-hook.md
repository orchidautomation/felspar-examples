# The coding-agent hook

Drive:

```bash
npm test --prefix claude-code-hooks
```

Expect: exit 0, 20 tests passing, among them "a decided block: why, next, who takes it and the receipt" and "Linear error: throws, so enforce blocks".

Live (only with `FELSPAR_AGENT_KEY` for a released `check-agent-action` job): `cd claude-code-hooks && npm run dry-run`. Expect one line per sample with `allow`, `flag` or `block`, as the README shows. Without the key: **Not run: no FELSPAR_AGENT_KEY**.

Failure control: the "no ticket in the branch" and "Linear error" tests: a hook that allowed a production change without an approved ticket fails them.
