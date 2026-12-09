#!/usr/bin/env node
// Setup entry point (Orchid factory contract, ORCHID-383), for Node repositories.
//   node scripts/setup.mjs          prepare a fresh checkout: npm ci at the root and in each example with a lockfile
//   node scripts/setup.mjs --check  change nothing; exit 1 and say why when the checkout is not ready
// agent.yaml declares both (quality.setup and quality.setupCheck). Briefs and agents call it explicitly,
// never through hooks. Extend checkReady() with the repository's other prerequisites (a generated
// client, a second toolchain), each with the command that fixes it.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const npm = process.platform === "win32" ? "npm.cmd" : "npm";

// A pin of "24" accepts any 24.x; "24.15" any 24.15.x; "24.15.0" only that release.
export function matchesPin(version, pin) {
  const want = pin.trim().replace(/^v/, "").split(".");
  const have = version.replace(/^v/, "").split(".");
  return want.every((part, i) => part === have[i]);
}

export function nodeProblem(dir = root, version = process.versions.node) {
  const file = join(dir, ".node-version");
  if (!existsSync(file)) return ".node-version is missing: commit the Node version CI uses";
  const pin = readFileSync(file, "utf8").trim();
  return matchesPin(version, pin) ? null : `Node ${version} does not match .node-version ${pin}: install ${pin} (for example \`fnm use\` or \`nvm use\`)`;
}

// felspar-examples: each example installs on its own, exactly as someone copying it would (and as CI does).
// The root's tests import from them, so a fresh checkout installs every folder that has a lockfile.
export function installDirs(dir = root) {
  const examples = readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith(".") && entry.name !== "node_modules")
    .map((entry) => join(dir, entry.name))
    .filter((path) => existsSync(join(path, "package-lock.json")))
    .sort();
  return [dir, ...examples];
}

function checkReady() {
  const problems = [];
  const node = nodeProblem();
  if (node) problems.push(node);
  for (const dir of installDirs()) {
    if (!existsSync(join(dir, "package.json"))) continue;
    const where = dir === root ? "" : ` in ${dir.slice(root.length + 1)}`;
    if (!existsSync(join(dir, "node_modules"))) problems.push(`dependencies are not installed${where}: run node scripts/setup.mjs`);
    else {
      try { execFileSync(npm, ["ls", "--silent"], { cwd: dir, stdio: "ignore" }); }
      catch { problems.push(`installed dependencies do not match package.json${where}: run node scripts/setup.mjs`); }
    }
  }
  return problems;
}

function main(argv) {
  if (argv.includes("--check")) {
    const problems = checkReady();
    for (const p of problems) console.error(`not ready: ${p}`);
    if (!problems.length) console.log("ready");
    return problems.length ? 1 : 0;
  }
  const node = nodeProblem();
  if (node) { console.error(`setup: ${node}`); return 1; }
  for (const dir of installDirs()) {
    if (existsSync(join(dir, "package-lock.json"))) execFileSync(npm, ["ci", "--no-audit", "--no-fund"], { cwd: dir, stdio: "inherit" });
  }
  return main(["--check"]);
}

// realpath: run through a symlink, it must still run rather than exit 0 having checked nothing.
const entry = (() => { try { return pathToFileURL(realpathSync(process.argv[1] ?? "")).href; } catch { return ""; } })();
if (import.meta.url === entry) process.exitCode = main(process.argv.slice(2));
