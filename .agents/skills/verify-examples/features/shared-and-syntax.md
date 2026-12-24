# Shared files and example scripts

Drive:

```bash
node scripts/check-shared.mjs
node scripts/check-syntax.mjs
```

Expect: `29 shared files identical` and `7 example scripts parse`, exit 0.

Failure control: edit one shared file in `eve-agent` only (for example add a line to `eve-agent/agent/tools/current_time.ts`); `check-shared.mjs` exits 1 naming that file. Undo the edit afterwards.
