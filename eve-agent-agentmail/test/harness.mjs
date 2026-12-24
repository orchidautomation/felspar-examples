// Runs this folder's own agent/ files under Eve, with a scripted model, a fake
// Felspar and fictional cases. No key, no model call, no network.
import { spawn } from "node:child_process";
import { once } from "node:events";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "eve/client";
import { fakeFelspar } from "./fake-felspar.mjs";

const test = path.dirname(fileURLToPath(import.meta.url));
const example = path.dirname(test);

// `edits` change the copy of the agent: [file, text to find, its replacement].
export async function startAgent({ mode = "live", edits = [] } = {}) {
  const scratch = path.join(example, ".agent-artifacts");
  await mkdir(scratch, { recursive: true });
  const project = await mkdtemp(path.join(scratch, "test-"));
  const put = (from, to) => cp(path.join(test, "project", from), path.join(project, to));
  await cp(path.join(example, "agent"), path.join(project, "agent"), { recursive: true });
  await cp(path.join(example, "package.json"), path.join(project, "package.json"));
  await put("settings.ts", "agent/settings.ts");
  await put("scripted-model.ts", "agent/lib/scripted-model.ts");
  await put("cases.json", "samples/cases.json");
  for (const [file, find, replacement] of edits) {
    const source = await readFile(path.join(project, file), "utf8");
    if (!source.includes(find)) throw new Error(`${file} no longer contains: ${find}`);
    await writeFile(path.join(project, file), source.replace(find, replacement));
  }

  const felspar = await fakeFelspar();
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !/KEY|TOKEN|SECRET|PASSWORD|FELSPAR/iu.test(name))
  );
  const eve = spawn(
    path.join(example, "node_modules/.bin/eve"),
    ["dev", "--no-ui", "--no-default-extensions", "--port", "0"],
    {
      cwd: project,
      detached: true,
      stdio: ["ignore", "pipe", "pipe"],
      env: {
        ...env,
        EVE_TELEMETRY_DISABLED: "1",
        NODE_OPTIONS: `--import=${new URL("./local-only.mjs", import.meta.url).href}`,
        FELSPAR_AGENT_KEY: "test-key",
        FELSPAR_MCP_URL: "https://felspar.test/mcp",
        TEST_FELSPAR_ORIGIN: felspar.origin,
        TEST_AGENT_MODE: mode,
      },
    }
  );
  let log = "";
  const baseUrl = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Eve did not start:\n${log}`)), 120_000);
    const read = (chunk) => {
      log += chunk;
      const ready = /\[DEV\] ready at (\S+)/u.exec(log);
      if (ready) {
        clearTimeout(timer);
        resolve(ready[1]);
      }
    };
    eve.stdout.on("data", read);
    eve.stderr.on("data", read);
    eve.once("exit", (code) => reject(new Error(`Eve exited ${code}:\n${log}`)));
  });
  const client = new Client({ baseUrl });
  let logStart = 0;

  return {
    felspar,
    // What Eve printed since the last reset.
    log: () => log.slice(logStart),
    async reset() {
      felspar.reset();
      logStart = log.length;
      await rm(path.join(project, ".data"), { recursive: true, force: true });
    },
    // One message in a new session, to the end of its turn.
    async say(message) {
      const { session } = await client.sessions.create();
      const delivery = await session.send(message);
      const result = await delivery.result({ signal: AbortSignal.timeout(180_000) });
      if (result.status !== "completed") throw new Error(`${result.status}\n${log}`);
    },
    // What the agent wrote for one case: actions, hand-offs or shadow.
    async wrote(file, caseId) {
      const text = await readFile(path.join(project, ".data", `${file}.jsonl`), "utf8").catch(() => "");
      const rows = text.split("\n").filter(Boolean).map((line) => JSON.parse(line));
      return rows.filter((row) => row.case === caseId);
    },
    requests: (caseId) => felspar.requests.filter((request) => request.entity_id === caseId),
    async stop() {
      if (eve.exitCode === null) {
        process.kill(-eve.pid, "SIGTERM");
        await once(eve, "exit");
      }
      felspar.close();
      await rm(project, { recursive: true, force: true });
    },
  };
}
