import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { artifactName, decide, githubApi, parseTree, workflowFile } from "./tested-tree.mjs";

const repository = "acme/shop";
const base = "main";
const workflow = "validate.yml";
const sha = (label) => label.padEnd(40, "0");
const mergeSha = sha("m");
const headSha = sha("h");
const tree = sha("7a");

// An in-memory GitHub holding one merged pull request and one passing run that recorded the merge's tree.
// Each field can be overridden; a function value is called, so it can throw like a failed gh call.
function fakeGithub(overrides = {}) {
  const state = {
    tree,
    pulls: [{ number: 12, merged: true, base, headRepository: repository, headSha, headRef: "feature", mergeCommitSha: mergeSha }],
    runs: [{ id: 501, event: "pull_request", conclusion: "success", headSha, headBranch: "feature", headRepository: repository }],
    artifacts: { 501: `${tree}\n` },
    ...overrides,
  };
  const value = (v) => (typeof v === "function" ? v() : v);
  const calls = [];
  return {
    calls,
    commitTree: (repo, commit) => {
      calls.push(["commitTree", repo, commit]);
      return value(state.tree);
    },
    commitPulls: (repo, commit) => {
      calls.push(["commitPulls", repo, commit]);
      return value(state.pulls);
    },
    passingRuns: (repo, file, head) => {
      calls.push(["passingRuns", repo, file, head]);
      return value(state.runs);
    },
    testedTree: (repo, id) => {
      calls.push(["testedTree", repo, id]);
      if (!(id in state.artifacts)) throw new Error(`no artifact matches any of the names or patterns provided`);
      return value(state.artifacts[id]);
    },
  };
}
const push = { event: "push", repository, base, sha: mergeSha, workflow };
const fail = (message) => () => {
  throw new Error(message);
};

test("a push whose tree a passing pull request run recorded skips the tests and names the run", () => {
  const github = fakeGithub();
  const result = decide(github, push);
  assert.equal(result.skip, true);
  assert.equal(result.run, 501);
  assert.equal(result.pull, 12);
  assert.match(result.reason, /#12's run 501; skipping tests$/u);
  assert.deepEqual(github.calls[2], ["passingRuns", repository, workflow, headSha]);
});

test("a push whose tree differs from the tested one runs the tests", () => {
  const result = decide(fakeGithub({ tree: sha("8") }), push);
  assert.equal(result.skip, false);
  assert.match(result.reason, /tested tree 800000000000 \(run 501 tested tree 7a0000000000\); running tests$/u);
});

test("a missing artifact runs the tests", () => {
  const result = decide(fakeGithub({ artifacts: {} }), push);
  assert.equal(result.skip, false);
  assert.match(result.reason, /run 501: no artifact matches/u);
});

test("an empty or malformed artifact runs the tests", () => {
  for (const content of ["", "not a tree\n", `${tree}extra`, tree.toUpperCase()]) {
    assert.equal(decide(fakeGithub({ artifacts: { 501: content } }), push).skip, false, JSON.stringify(content));
  }
});

test("an API error at any step runs the tests and never throws", () => {
  for (const field of ["tree", "pulls", "runs"]) {
    const result = decide(fakeGithub({ [field]: fail("HTTP 502: Bad Gateway") }), push);
    assert.equal(result.skip, false, field);
    assert.match(result.reason, /lookup failed \(HTTP 502: Bad Gateway\); running tests/u, field);
  }
  assert.equal(decide(fakeGithub({ tree: "" }), push).skip, false);
});

test("a pull request from a fork runs the tests", () => {
  const pulls = [{ number: 12, merged: true, base, headRepository: "someone/shop", headSha, headRef: "feature", mergeCommitSha: mergeSha }];
  const github = fakeGithub({ pulls });
  const result = decide(github, push);
  assert.equal(result.skip, false);
  assert.match(result.reason, /#12 comes from another repository \(someone\/shop\)/u);
  assert.ok(!github.calls.some(([name]) => name === "passingRuns"), "no run is consulted for a fork");
  // A deleted fork has no head repository at all.
  assert.equal(decide(fakeGithub({ pulls: [{ ...pulls[0], headRepository: null }] }), push).skip, false);
});

test("a direct push with no merged pull request runs the tests", () => {
  for (const pulls of [
    [],
    // Open, merged into another branch, or merged as a different commit: none produced this push.
    [{ number: 12, merged: false, base, headRepository: repository, headSha, headRef: "feature", mergeCommitSha: mergeSha }],
    [{ number: 12, merged: true, base: "release", headRepository: repository, headSha, headRef: "feature", mergeCommitSha: mergeSha }],
    [{ number: 12, merged: true, base, headRepository: repository, headSha, headRef: "feature", mergeCommitSha: sha("x") }],
  ]) {
    const result = decide(fakeGithub({ pulls }), push);
    assert.equal(result.skip, false);
    assert.match(result.reason, /no merged pull request produced/u);
  }
});

test("two candidate pull requests run the tests", () => {
  const one = { number: 12, merged: true, base, headRepository: repository, headSha, headRef: "feature", mergeCommitSha: mergeSha };
  const result = decide(fakeGithub({ pulls: [one, { ...one, number: 13, headRef: "other" }] }), push);
  assert.equal(result.skip, false);
  assert.match(result.reason, /2 merged pull requests claim .* \(#12, #13\)/u);
});

test("only a successful pull_request run from this repository, branch and head counts", () => {
  const good = { id: 501, event: "pull_request", conclusion: "success", headSha, headBranch: "feature", headRepository: repository };
  for (const bad of [
    { headRepository: "someone/shop" },
    { headBranch: "other" },
    { headSha: sha("z") },
    { event: "push" },
    { event: "workflow_dispatch" },
    { conclusion: "failure" },
  ]) {
    const result = decide(fakeGithub({ runs: [{ ...good, ...bad }] }), push);
    assert.equal(result.skip, false, JSON.stringify(bad));
    assert.match(result.reason, /no successful pull_request run/u);
  }
});

test("any one matching run among several is enough, after misses", () => {
  const good = { event: "pull_request", conclusion: "success", headSha, headBranch: "feature", headRepository: repository };
  const github = fakeGithub({
    runs: [{ id: 1, ...good }, { id: 2, ...good }, { id: 3, ...good }],
    artifacts: { 1: sha("6"), 3: tree },
  });
  const result = decide(github, push);
  assert.equal(result.skip, true);
  assert.equal(result.run, 3);
});

test("anything but a push runs the tests without asking GitHub", () => {
  for (const event of ["pull_request", "workflow_dispatch", "", undefined]) {
    const github = fakeGithub();
    assert.equal(decide(github, { ...push, event }).skip, false);
    assert.equal(github.calls.length, 0);
  }
  assert.equal(decide(fakeGithub(), { ...push, workflow: null }).skip, false);
});

test("workflowFile and parseTree accept only what they should", () => {
  assert.equal(workflowFile("acme/shop/.github/workflows/validate.yml@refs/heads/main"), "validate.yml");
  assert.equal(workflowFile("acme/shop/.github/workflows/ci.yaml@refs/pull/4/merge"), "ci.yaml");
  assert.equal(workflowFile(undefined), null);
  assert.equal(workflowFile("validate.yml"), null);
  assert.equal(parseTree(`${tree}\n`), tree);
  assert.equal(parseTree("a".repeat(64)), "a".repeat(64));
  assert.equal(parseTree("a".repeat(39)), null);
});

test("githubApi asks gh for the commit's pull requests, this workflow's passing runs and the named artifact", () => {
  const seen = [];
  const exec = (cmd, args) => {
    seen.push([cmd, ...args]);
    if (args[0] === "run") throw new Error("no artifact");
    return args.includes(".tree.sha") ? `${tree}\n` : "[]";
  };
  const api = githubApi(exec);
  assert.equal(api.commitTree(repository, mergeSha), `${tree}`);
  assert.deepEqual(api.commitPulls(repository, mergeSha), []);
  assert.deepEqual(api.passingRuns(repository, workflow, headSha), []);
  assert.throws(() => api.testedTree(repository, 501), /no artifact/u);
  assert.ok(seen[1][2].startsWith(`repos/${repository}/commits/${mergeSha}/pulls`));
  assert.equal(seen[2][2], `repos/${repository}/actions/workflows/validate.yml/runs?event=pull_request&status=success&head_sha=${headSha}&per_page=100`);
  assert.deepEqual(seen[3].slice(0, 8), ["gh", "run", "download", "501", "--repo", repository, "--name", artifactName]);
});

// The validate job's condition, run with bash exactly as the workflow writes it.
const workflowText = readFileSync(new URL("../.github/workflows/validate.yml", import.meta.url), "utf8");
const gate = /^\s*run: (test "\$CHECKS_RESULT" = success \|\|.*)$/mu.exec(workflowText)?.[1];

test("the validate job accepts skipped checks only on a push whose scope said skip", { skip: !hasBash() && "bash is not available" }, () => {
  assert.ok(gate, "validate.yml's `Require every check to pass` step is missing its condition");
  const passes = (env) => spawnSync("bash", ["-c", gate], { env: { ...env, PATH: process.env.PATH } }).status === 0;
  const pr = { EVENT_NAME: "pull_request", SCOPE_RESULT: "skipped", SCOPE_SKIP: "" };
  const pushed = { EVENT_NAME: "push", SCOPE_RESULT: "success" };
  assert.equal(passes({ ...pr, CHECKS_RESULT: "success" }), true);
  assert.equal(passes({ ...pr, CHECKS_RESULT: "skipped" }), false);
  assert.equal(passes({ ...pr, CHECKS_RESULT: "failure" }), false);
  // A pull request event can never use the skip, even with a forged skip output.
  assert.equal(passes({ ...pr, SCOPE_RESULT: "success", SCOPE_SKIP: "true", CHECKS_RESULT: "skipped" }), false);
  assert.equal(passes({ ...pushed, SCOPE_SKIP: "true", CHECKS_RESULT: "skipped" }), true);
  assert.equal(passes({ ...pushed, SCOPE_SKIP: "false", CHECKS_RESULT: "skipped" }), false);
  assert.equal(passes({ ...pushed, SCOPE_SKIP: "false", CHECKS_RESULT: "success" }), true);
  assert.equal(passes({ ...pushed, SCOPE_SKIP: "false", CHECKS_RESULT: "failure" }), false);
  assert.equal(passes({ ...pushed, SCOPE_SKIP: "false", CHECKS_RESULT: "cancelled" }), false);
  assert.equal(passes({ ...pushed, SCOPE_RESULT: "failure", SCOPE_SKIP: "", CHECKS_RESULT: "skipped" }), false);
  assert.equal(passes({ ...pushed, SCOPE_RESULT: "failure", SCOPE_SKIP: "", CHECKS_RESULT: "success" }), true);
});

test("validate.yml wires the scope job with least privilege and keeps validate on always()", () => {
  const job = (name) => {
    const start = workflowText.indexOf(`\n  ${name}:\n`);
    assert.ok(start >= 0, `job ${name} is missing`);
    const rest = workflowText.slice(start + 1);
    const next = rest.slice(1).search(/\n {2}[\w-]+:\n/u);
    return next < 0 ? rest : rest.slice(0, next + 1);
  };
  const scope = job("scope");
  assert.match(scope, /^ {4}if: github\.event_name == 'push'$/mu);
  assert.match(scope, /^ {4}permissions:\n {6}actions: read\n {6}contents: read\n {6}pull-requests: read\n {4}outputs:/mu);
  assert.match(scope, /node scripts\/tested-tree\.mjs decide/u);
  assert.match(workflowText, /^permissions:\n {2}contents: read\n/mu);
  assert.match(job("checks"), /^ {4}if: \$\{\{ !cancelled\(\) && needs\.scope\.outputs\.skip != 'true' && /mu);
  const validate = job("validate");
  assert.match(validate, /^ {4}needs: \[scope, checks\]$/mu);
  assert.match(validate, /^ {4}if: always\(\) && /mu);
  assert.match(validate, /name: tested-tree\n/u);
});

function hasBash() {
  try {
    execFileSync("bash", ["-c", "true"]);
    return true;
  } catch {
    return false;
  }
}
