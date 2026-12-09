#!/usr/bin/env node

// Skip the re-test on a push to main when a pull request already passed that exact tree
// (orchid-ci rule 3, Orchid factory template, ORCHID-397).
//
// A pull request's `validate` run tests its merge candidate and, once every check has
// passed, uploads that candidate's tree SHA as the `tested-tree` artifact. On the push to
// main this script decides whether the test jobs can be skipped. It says skip only when all
// of these hold, and otherwise says run:
//
// - exactly one merged pull request produced the pushed commit (its merge_commit_sha is the
//   pushed SHA), its base is the pushed branch, and its head branch is in this repository;
// - a successful `pull_request` run of this same workflow, from this repository and that
//   pull request's head branch and final head SHA, recorded a tree;
// - that tree equals the pushed commit's tree.
//
// Trees, not head SHAs: the head SHA is the same whether or not main moved under the pull
// request, the tree is not. Every failed lookup, missing or malformed artifact, fork, direct
// push or second candidate means run (fail closed). The script never fails the job on a
// lookup error; it writes skip=false and says why.
//
// Usage (GitHub Actions, push to main): node scripts/tested-tree.mjs decide
// Reads GITHUB_EVENT_NAME, GITHUB_REPOSITORY, GITHUB_SHA, GITHUB_WORKFLOW_REF, BASE_REF and
// GITHUB_OUTPUT; needs GH_TOKEN with actions: read, contents: read and pull-requests: read.

import { execFileSync } from "node:child_process";
import { appendFileSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

export const artifactName = "tested-tree";
const TREE = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/u;
const short = (sha) => String(sha).slice(0, 12);

// The workflow file name from GITHUB_WORKFLOW_REF
// (owner/repo/.github/workflows/validate.yml@refs/heads/main), or null.
export function workflowFile(workflowRef) {
  const match = /\/\.github\/workflows\/([^/@]+\.ya?ml)@/u.exec(String(workflowRef ?? ""));
  return match ? match[1] : null;
}

// A tree SHA, or null when the value is anything else.
export function parseTree(text) {
  const tree = String(text ?? "").trim();
  return TREE.test(tree) ? tree : null;
}

const run = (reason) => ({ skip: false, reason });

// The decision. `api` is injectable so tests can replay any GitHub answer.
export function decide(api, { event, repository, base, sha, workflow }) {
  if (event !== "push") return run(`${event || "this event"} is not a push; running tests`);
  if (!repository || !base || !sha || !workflow) return run("missing repository, branch, commit or workflow file; running tests");
  try {
    const tree = parseTree(api.commitTree(repository, sha));
    if (!tree) return run(`could not read the tree of ${short(sha)}; running tests`);

    const candidates = api.commitPulls(repository, sha).filter(
      (pull) => pull.merged && pull.base === base && pull.mergeCommitSha === sha
    );
    if (candidates.length === 0) return run(`no merged pull request produced ${short(sha)} (a direct push?); running tests`);
    if (candidates.length > 1) {
      return run(`${candidates.length} merged pull requests claim ${short(sha)} (${candidates.map((p) => `#${p.number}`).join(", ")}); running tests`);
    }
    const [pull] = candidates;
    if (pull.headRepository !== repository) return run(`#${pull.number} comes from another repository (${pull.headRepository ?? "deleted"}); running tests`);

    const runs = api.passingRuns(repository, workflow, pull.headSha).filter(
      (r) =>
        r.event === "pull_request" &&
        r.conclusion === "success" &&
        r.headSha === pull.headSha &&
        r.headRepository === repository &&
        r.headBranch === pull.headRef
    );
    if (runs.length === 0) return run(`no successful pull_request run of ${workflow} for #${pull.number} at ${short(pull.headSha)}; running tests`);

    const misses = [];
    for (const candidate of runs) {
      let recorded;
      try {
        recorded = parseTree(api.testedTree(repository, candidate.id));
      } catch (error) {
        misses.push(`run ${candidate.id}: ${firstLine(error)}`);
        continue;
      }
      if (!recorded) {
        misses.push(`run ${candidate.id}: no valid ${artifactName} artifact`);
        continue;
      }
      if (recorded === tree) {
        return { skip: true, reason: `tree ${short(tree)} passed in #${pull.number}'s run ${candidate.id}; skipping tests`, run: candidate.id, pull: pull.number };
      }
      misses.push(`run ${candidate.id} tested tree ${short(recorded)}`);
    }
    return run(`no passing run of #${pull.number} tested tree ${short(tree)} (${misses.join("; ")}); running tests`);
  } catch (error) {
    return run(`lookup failed (${firstLine(error)}); running tests`);
  }
}

function firstLine(error) {
  return String(error?.message ?? error).split("\n")[0].slice(0, 200);
}

// GitHub access through the gh CLI.
export function githubApi(exec = execFileSync) {
  const gh = (args) => String(exec("gh", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }));
  const json = (args) => JSON.parse(gh(["api", ...args]));
  return {
    commitTree: (repository, sha) => gh(["api", `repos/${repository}/git/commits/${sha}`, "--jq", ".tree.sha"]).trim(),
    commitPulls: (repository, sha) =>
      json([
        `repos/${repository}/commits/${sha}/pulls?per_page=100`,
        "--jq",
        "[.[] | {number, merged: (.merged_at != null), base: .base.ref, headRepository: .head.repo.full_name, headSha: .head.sha, headRef: .head.ref, mergeCommitSha: .merge_commit_sha}]",
      ]),
    passingRuns: (repository, workflow, headSha) =>
      json([
        `repos/${repository}/actions/workflows/${encodeURIComponent(workflow)}/runs?event=pull_request&status=success&head_sha=${headSha}&per_page=100`,
        "--jq",
        "[.workflow_runs[] | {id, event, conclusion, headSha: .head_sha, headBranch: .head_branch, headRepository: .head_repository.full_name}]",
      ]),
    // The tree a run recorded, or throws when its artifact is missing or expired.
    testedTree: (repository, runId) => {
      const dir = mkdtempSync(join(tmpdir(), "tested-tree-"));
      try {
        gh(["run", "download", String(runId), "--repo", repository, "--name", artifactName, "--dir", dir]);
        return readFileSync(join(dir, "tree"), "utf8").slice(0, 200);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    },
  };
}

function main(mode) {
  if (mode !== "decide") throw new Error("usage: tested-tree.mjs decide");
  let result;
  try {
    result = decide(githubApi(), {
      event: process.env.GITHUB_EVENT_NAME,
      repository: process.env.GITHUB_REPOSITORY,
      base: process.env.BASE_REF,
      sha: process.env.GITHUB_SHA,
      workflow: workflowFile(process.env.GITHUB_WORKFLOW_REF),
    });
  } catch (error) {
    result = run(`decision failed (${firstLine(error)}); running tests`);
  }
  console.log(`${artifactName}: ${result.reason}`);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `skip=${result.skip ? "true" : "false"}\n`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main(process.argv[2]);
}
