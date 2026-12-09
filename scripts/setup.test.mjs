import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { matchesPin, nodeProblem } from "./setup.mjs";

test("a pin matches as far as it is written", () => {
  assert.equal(matchesPin("24.15.0", "24"), true);
  assert.equal(matchesPin("24.15.0", "v24.15"), true);
  assert.equal(matchesPin("24.15.0", "24.15.0\n"), true);
  assert.equal(matchesPin("24.15.0", "24.14"), false);
  assert.equal(matchesPin("22.1.0", "24"), false);
  // "2" is not a prefix match for 24.
  assert.equal(matchesPin("24.15.0", "2"), false);
});

test("--check changes nothing and says what is wrong", () => {
  const dir = mkdtempSync(join(tmpdir(), "setup check "));
  try {
    mkdirSync(join(dir, "scripts"));
    cpSync(new URL("./setup.mjs", import.meta.url), join(dir, "scripts/setup.mjs"));
    const run = () => spawnSync(process.execPath, [join(dir, "scripts/setup.mjs"), "--check"], { encoding: "utf8", cwd: tmpdir() });
    let r = run();
    assert.equal(r.status, 1);
    assert.match(r.stderr, /\.node-version is missing/);
    writeFileSync(join(dir, ".node-version"), "1.0.0\n");
    assert.match(run().stderr, /does not match \.node-version 1\.0\.0/);
    writeFileSync(join(dir, ".node-version"), `${process.versions.node.split(".")[0]}\n`);
    r = run();
    assert.equal(r.status, 0, r.stderr);
    writeFileSync(join(dir, "package.json"), "{}\n");
    r = run();
    assert.equal(r.status, 1);
    assert.match(r.stderr, /dependencies are not installed/);
    assert.equal(nodeProblem(dir), null);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("installs the root and every example with a lockfile, root first", async () => {
  const { installDirs } = await import("./setup.mjs");
  const dir = mkdtempSync(join(tmpdir(), "setup dirs "));
  try {
    for (const name of ["b-example", "a-example", "no-lock", ".hidden", "node_modules"]) mkdirSync(join(dir, name));
    for (const name of ["b-example", "a-example", ".hidden", "node_modules"]) writeFileSync(join(dir, name, "package-lock.json"), "{}\n");
    writeFileSync(join(dir, "no-lock", "package.json"), "{}\n");
    assert.deepEqual(installDirs(dir), [dir, join(dir, "a-example"), join(dir, "b-example")]);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
