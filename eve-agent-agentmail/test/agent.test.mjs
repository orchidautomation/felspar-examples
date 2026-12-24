// npm test: no key, no model call, no network.
import test from "node:test";
import { startAgent } from "./harness.mjs";
import { live, shadow } from "./scenarios.mjs";

for (const [mode, scenarios] of Object.entries({ live, shadow })) {
  test(mode, async (t) => {
    const agent = await startAgent({ mode });
    try {
      for (const [name, check] of Object.entries(scenarios)) {
        await t.test(name, async () => {
          await agent.reset();
          await check(agent);
        });
      }
    } finally {
      await agent.stop();
    }
  });
}
