#!/usr/bin/env node

// Decides what .github/workflows/pullfrog-autofix.yml asks Pullfrog to do for one pull request after CI or a Pullfrog run finishes: a one-time security review when the pull request changes a trust boundary, and one fix run when CI failed or Pullfrog review threads are still open. Pullfrog's console fixes these only on pull requests Pullfrog opened; agent pull requests come from a person's account, so this workflow covers them. See docs/pullfrog.md.

import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { parseAgentYaml } from "./agent-yaml.mjs";

// Paths whose change needs a dedicated security review: agent.yaml's `risk.security` (authentication,
// authorization, keys and sessions, migrations, deploy bindings: whatever this repository declares), plus
// the instructions and CI that grant agents their permissions, which every repository shares.
export const builtInBoundary = [".github/workflows/**", "**/AGENTS.md", "**/CLAUDE.md", ".claude/**", ".agents/**", "agent.yaml"];

export function securityBoundary(agentYaml) {
  const security = parseAgentYaml(agentYaml)?.risk?.security ?? [];
  if (!Array.isArray(security) || security.some((glob) => typeof glob !== "string" || !glob.trim())) {
    throw new Error("agent.yaml risk.security: expected a list of globs");
  }
  return [...builtInBoundary, ...security];
}

// After this many autofix runs on one pull request (a security review and up to
// three fixes), stop and ask a person. Each
// run adds the running label, and the issue timeline keeps every addition, so
// the count holds whoever authored the commits.
export const maxAutofixRuns = 4;
export const labels = {
  running: "autofix:running",
  // Held while this workflow has Pullfrog review a head Pullfrog pushed. Unlike
  // `running` it does not count toward the run limit.
  reviewing: "autofix:reviewing",
  securityReviewed: "security-reviewed",
  needsHuman: "needs-human",
};

const pullfrogLogin = /^pullfrog(\[bot\])?$/;

// Every pull_request workflow whose failure blocks a ready pull request. The
// trigger list in pullfrog-autofix.yml is these names plus Pullfrog, and
// pullfrog-autofix.test.mjs holds both against .github/workflows/*.yml, so a
// new pull_request workflow must be added here or to `uncheckedWorkflows`.
// Names shown to Pullfrog come from here, never from a run: a pull request
// can rename a workflow in its own copy of the file.
export const checkedWorkflows = [{ name: "Validate", path: ".github/workflows/validate.yml" }];

// pull_request workflows that are not merge checks, with the reason.
export const uncheckedWorkflows = {
  ".github/workflows/draft-verification.yml": "opt-in CI for drafts, which autofix skips",
};

const failedConclusions = new Set(["failure", "timed_out", "startup_failure"]);

const checkedPaths = new Set(checkedWorkflows.map((workflow) => workflow.path));

export const isCheckedRun = (run) => checkedPaths.has(run?.path);

// "Last" orders by when a run finished, then by id, so exactly one run wins.
const isFinishedAfter = (left, right) =>
  left.updated_at === right.updated_at ? left.id > right.id : left.updated_at > right.updated_at;

// runs: every pull_request workflow run on the head. Keeps the latest run of
// each checked workflow (a re-run keeps its id, so the newest id is the latest)
// and reports whether any is still going, which failed and, once all have
// settled, which run finished last. A workflow a path filter left out has no
// run, and a skipped or cancelled run is not a failure.
// `checked` defaults to this repository's list; tests pass a longer one.
export function summarizeRuns(runs, checked = checkedWorkflows) {
  const paths = new Set(checked.map((workflow) => workflow.path));
  const latest = new Map();
  for (const run of runs) {
    const file = run.path;
    if (!paths.has(run?.path)) {
      continue;
    }
    const seen = latest.get(file);
    if (!seen || run.id > seen.id) {
      latest.set(file, run);
    }
  }
  if (latest.size === 0) {
    return { ciStatus: null, ciConclusion: null, failedWorkflows: [], lastRunId: null };
  }
  const isSettled = latest.values().every((run) => run.status === "completed");
  const failedWorkflows = checked
    .filter((workflow) => {
      const run = latest.get(workflow.path);
      return run?.status === "completed" && failedConclusions.has(run.conclusion);
    })
    .map((workflow) => workflow.name);
  let last = null;
  for (const run of latest.values()) {
    if (!last || isFinishedAfter(run, last)) {
      last = run;
    }
  }
  return {
    ciStatus: isSettled ? "completed" : "in_progress",
    ciConclusion: failedWorkflows.length > 0 ? "failure" : "success",
    failedWorkflows,
    lastRunId: isSettled ? last.id : null,
  };
}

// The merge gate's glob semantics (orchid-pr merge-gate.mjs): * and ** also match dotfiles, {a,b}
// alternatives, case-insensitive. Repository-relative.
export function globMatch(file, glob) {
  const literal = (text) => text.replace(/[.+^$()|[\]\\{}]/g, "\\$&");
  let re = "";
  for (let i = 0; i < glob.length; i++) {
    if (glob.startsWith("**/", i)) { re += "(?:.*/)?"; i += 2; continue; }
    if (glob.startsWith("/**", i) && i + 3 === glob.length) { re += "(?:/.*)?"; break; }
    if (glob.startsWith("**", i)) { re += ".*"; i += 1; continue; }
    const c = glob[i];
    const close = c === "{" ? glob.indexOf("}", i) : -1;
    if (c === "*") re += "[^/]*";
    else if (c === "?") re += "[^/]";
    else if (close > i) {
      re += `(?:${glob.slice(i + 1, close).split(",").map((alt) => literal(alt).replace(/\*/g, "[^/]*")).join("|")})`;
      i = close;
    } else re += literal(c);
  }
  return new RegExp(`^${re}$`, "si").test(file);
}

export function boundaryFiles(files, boundary) {
  return files.filter((file) => boundary.some((glob) => globMatch(file, glob)));
}

// Pullfrog names its runs "Review #656 [x]", "Fix CI on #649 [y]" and so on.
export function pullNumberFromTitle(title) {
  const match = /#(\d+)\b/.exec(title ?? "");
  return match ? Number(match[1]) : null;
}

// A Pullfrog run is named after its task, not the workflow, so match its file.
export function isPullfrogRun(run) {
  return run?.path === ".github/workflows/pullfrog.yml";
}

export function isPullfrog(login) {
  return pullfrogLogin.test(login ?? "");
}

const skip = (reason) => ({ security: false, fix: false, needsHuman: false, reason });

// state: { head, open, draft, author, sameRepository, labels, locked,
// ciStatus, ciConclusion, failedWorkflows, lastRunId, triggerRunId,
// pullfrogRunning, openThreads, autofixRuns, boundary, pushedByPullfrog,
// approvalCheck, reviewRequested }. triggerRunId is the check run that started
// this decision, when one did. locked: a lock label is on the pull request and
// this is the route decision. pushedByPullfrog: Pullfrog committed the head
// commit (a person's rebase of it is theirs, and the console reviews it). approvalCheck: the Pullfrog app posted `pullfrog-approval`
// on the head. reviewRequested: this workflow already asked for its review.
export function decide(state) {
  if (!state.open) {
    return skip("pull request is closed");
  }
  if (state.draft) {
    return skip("pull request is a draft");
  }
  if (!state.sameRepository) {
    return skip("fork pull requests get no autofix");
  }
  // Pullfrog's console already reviews and fixes the pull requests it opened.
  if (isPullfrog(state.author)) {
    return skip("Pullfrog opened it; the console covers it");
  }
  // When several check workflows finish close together, each one's decision
  // can see them all settled. Only the run that finished last on the head
  // acts, so two check runs never start two fixes for the same head.
  if (state.triggerRunId && state.lastRunId && state.triggerRunId !== state.lastRunId) {
    return skip("a later check run on the head decides");
  }

  const isSecurity = state.boundary.length > 0 && !state.labels.includes(labels.securityReviewed);
  // Wait until every checked workflow and Pullfrog's own review have settled, so
  // one run fixes everything; whichever finishes last triggers the workflow
  // again.
  const isCiRunning = state.ciStatus !== null && state.ciStatus !== "completed";
  const busy = isCiRunning || state.pullfrogRunning;
  const isCiFailed = state.ciStatus === "completed" && state.ciConclusion === "failure";
  const isWork = isCiFailed || state.openThreads > 0;

  if (!isWork || busy) {
    return { security: isSecurity, fix: false, needsHuman: false, ...withoutFix(state, busy, isSecurity) };
  }
  if (state.autofixRuns >= maxAutofixRuns) {
    return {
      security: isSecurity,
      fix: false,
      needsHuman: !state.labels.includes(labels.needsHuman),
      reason: `autofix already ran ${state.autofixRuns} times`,
    };
  }
  const parts = [
    isCiFailed &&
      (state.failedWorkflows.length
        ? `CI failed (${state.failedWorkflows.join(", ")})`
        : "CI failed"),
    state.openThreads > 0 && `${state.openThreads} open Pullfrog threads`,
  ];
  return {
    security: isSecurity,
    fix: true,
    needsHuman: false,
    reason: parts.filter(Boolean).join(", "),
  };
}

// Pullfrog's console does not review commits Pullfrog pushed itself (felspar
// #870 and #883), so a head a fix run pushed never gets `pullfrog-approval` and
// the pull request cannot merge. Once CI on such a head has passed with no
// thread open, this workflow has Pullfrog review it, once: a PR comment carrying
// this marker records the request. It is not an `@pullfrog` mention, because
// Pullfrog ignores mentions from the workflow's bot account.
const reviewRequestPattern = /<!-- pullfrog-autofix:review-request ([0-9a-f]{40}) -->/g;

export function reviewRequestComment(head) {
  return `Autofix pushed \`${head.slice(0, 7)}\`. Pullfrog's console does not review its own pushes, so this run asks Pullfrog to review it for \`pullfrog-approval\`. <!-- pullfrog-autofix:review-request ${head} -->`;
}

// The heads already requested, from the workflow bot's comment bodies.
export function requestedHeads(bodies) {
  return new Set(bodies.flatMap((body) => [...(body ?? "").matchAll(reviewRequestPattern)].map((match) => match[1])));
}

// No fix run. An autofix run holding the pull request (route only: inside the
// act job's queue, a lock label is either this job's own or left by a lost
// runner) means decide again once it releases it. Otherwise, a head Pullfrog
// pushed with no `pullfrog-approval` gets one review, and a person is asked
// once if that review posted no verdict. A pending security review posts the
// verdict itself.
function withoutFix(state, busy, isSecurity) {
  if (state.locked) {
    return { requeue: true, reason: "an autofix run is working on it; decide again when it finishes" };
  }
  if (busy) {
    return { reason: "CI or a Pullfrog run is still running" };
  }
  if (!state.pushedByPullfrog || state.approvalCheck || isSecurity) {
    return { reason: "CI passed and no Pullfrog thread is open" };
  }
  if (!state.reviewRequested) {
    return { review: true, reason: `Pullfrog pushed ${state.head}, which its console does not review` };
  }
  return {
    needsHuman: !state.labels.includes(labels.needsHuman),
    reason: `Pullfrog was asked to review ${state.head} but posted no pullfrog-approval`,
  };
}

// A plain-text prompt leaves a headless Pullfrog run unscoped, and Pullfrog then
// refuses to push the pull request's branch ("this run is not scoped to PR #N").
// Wrapping the prompt in Pullfrog's dispatch payload with the pull request as its
// event scopes the run to it. The "unknown" trigger keeps standalone mode and
// starts no review of its own; version 0.1.0 is accepted by every v0.1 action.
export function dispatchPayload(pr, prompt) {
  return JSON.stringify({
    "~pullfrog": true,
    version: "0.1.0",
    prompt,
    event: { trigger: "unknown", is_pr: true, issue_number: pr },
  });
}

function gh(args) {
  return execFileSync("gh", args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
}

const ghJson = (args) => JSON.parse(gh(args));

// `--jq` per page keeps pagination working on gh versions without `--slurp`.
const lines = (endpoint, jq) =>
  gh(["api", "--paginate", endpoint, "--jq", jq]).split("\n").filter(Boolean);

function resolvePullNumber(repo, run) {
  if (!run) {
    return null;
  }
  if (isPullfrogRun(run)) {
    return pullNumberFromTitle(run.display_title);
  }
  if (run.event !== "pull_request") {
    return null;
  }
  if (run.pull_requests?.[0]) {
    return run.pull_requests[0].number;
  }
  const [owner] = repo.split("/", 1);
  const open = ghJson(["api", `repos/${repo}/pulls?state=open&head=${owner}:${run.head_branch}`]);
  return open[0]?.number ?? null;
}

const threadsQuery = `query($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) {
    pullRequest(number: $number) {
      reviewThreads(first: 100) { nodes { isResolved comments(first: 1) { nodes { author { login } } } } }
    }
  }
}`;

function gatherState(repo, number, trigger, isRoute) {
  const pull = ghJson(["api", `repos/${repo}/pulls/${number}`]);
  const [owner, name] = repo.split("/", 2);
  const runs = lines(
    `repos/${repo}/actions/runs?head_sha=${pull.head.sha}&event=pull_request&per_page=100`,
    ".workflow_runs[] | {id, path, status, conclusion, updated_at} | @json"
  ).map((line) => JSON.parse(line));
  const ci = summarizeRuns(runs);
  const threads = ghJson([
    "api",
    "graphql",
    "-f",
    `query=${threadsQuery}`,
    "-f",
    `owner=${owner}`,
    "-f",
    `name=${name}`,
    "-F",
    `number=${number}`,
  ]).data.repository.pullRequest.reviewThreads.nodes;
  const checks = ghJson([
    "api",
    `repos/${repo}/commits/${pull.head.sha}/check-runs?check_name=pullfrog`,
  ]).check_runs;
  const autofixRuns = lines(
    `repos/${repo}/issues/${number}/events?per_page=100`,
    `.[] | select(.event == "labeled" and .label.name == "${labels.running}") | .id`
  ).length;
  const files = lines(`repos/${repo}/pulls/${number}/files?per_page=100`, ".[].filename");
  const commit = ghJson(["api", `repos/${repo}/commits/${pull.head.sha}`]);
  // Only the Pullfrog app's finished check counts: any workflow token can post one with that name.
  const approvalChecks = lines(
    `repos/${repo}/commits/${pull.head.sha}/check-runs?check_name=pullfrog-approval&per_page=100`,
    '.check_runs[] | select(.app.slug == "pullfrog" and .status == "completed") | .id'
  ).length;
  const comments = lines(
    `repos/${repo}/issues/${number}/comments?per_page=100`,
    '.[] | select(.user.login == "github-actions[bot]") | .body | @json'
  ).map((line) => JSON.parse(line));
  const prLabels = pull.labels.map((label) => label.name);
  return {
    head: pull.head.sha,
    open: pull.state === "open",
    draft: pull.draft,
    author: pull.user.login,
    sameRepository: pull.head.repo?.full_name === repo,
    labels: prLabels,
    // Inside the act job's queue a lock label is this job's own or a lost
    // runner's, so only the route decision waits on one.
    locked: isRoute && (prLabels.includes(labels.running) || prLabels.includes(labels.reviewing)),
    ...ci,
    // A check run on an older head is never the last one on this head.
    triggerRunId: isCheckedRun(trigger) ? trigger.id : null,
    pullfrogRunning: checks.some((check) => check.status !== "completed"),
    openThreads: threads.filter(
      (thread) => !thread.isResolved && isPullfrog(thread.comments.nodes[0]?.author?.login)
    ).length,
    autofixRuns,
    // The default branch's agent.yaml: every trigger is workflow_run, so the checkout is the default branch.
    boundary: boundaryFiles(files, securityBoundary(readFileSync("agent.yaml", "utf8"))),
    pushedByPullfrog: isPullfrog(commit.committer?.login),
    approvalCheck: approvalChecks > 0,
    reviewRequested: requestedHeads(comments).has(pull.head.sha),
  };
}

function writeOutputs(outputs) {
  const text = Object.entries(outputs)
    .map(([key, value]) => `${key}=${value}`)
    .join("\n");
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(process.env.GITHUB_OUTPUT, `${text}\n`);
  }
  console.log(text);
}

// `route` reads the triggering event; `state --pr N` re-reads one pull request
// once the per-PR queue reaches it; `recheck --pr N` re-reads it after the
// security review or the review of a head Pullfrog pushed, whose threads the fix
// run must also address; `payload --pr N` wraps $PROMPT so the Pullfrog run is
// scoped to that pull request.
function main(argv) {
  const option = (name) => argv[argv.indexOf(name) + 1];
  if (argv[0] === "payload") {
    const pr = Number(option("--pr"));
    if (!pr || !process.env.PROMPT) {
      throw new Error("payload needs --pr N and a PROMPT environment variable");
    }
    writeOutputs({ payload: dispatchPayload(pr, process.env.PROMPT) });
    return;
  }
  const repo = process.env.GITHUB_REPOSITORY;
  const isRoute = argv[0] !== "state" && argv[0] !== "recheck";
  // Only `route` has a triggering run; the later steps re-read the pull
  // request inside its per-PR queue and decide on what they find.
  const trigger = isRoute
    ? JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, "utf8")).workflow_run
    : null;
  const number = isRoute
    ? resolvePullNumber(repo, trigger)
    : Number(argv[argv.indexOf("--pr") + 1]);
  if (!number) {
    writeOutputs({
      pr: "",
      security: false,
      fix: false,
      needsHuman: false,
      act: false,
      reason: "no pull request",
    });
    return;
  }
  const state = gatherState(repo, number, trigger, isRoute);
  const decision = decide(state);
  writeOutputs({
    pr: number,
    head: state.head,
    security: argv[0] !== "recheck" && decision.security,
    act: decision.security || decision.fix || decision.needsHuman || Boolean(decision.review || decision.requeue),
    fix: decision.fix,
    needsHuman: decision.needsHuman,
    review: argv[0] !== "recheck" && Boolean(decision.review),
    reviewComment: decision.review ? reviewRequestComment(state.head) : "",
    // A lock label the act job finds before taking its own was left by a lost runner.
    staleLock: argv[0] === "state" && (state.labels.includes(labels.running) || state.labels.includes(labels.reviewing)),
    boundary: state.boundary.join(" "),
    failed: state.failedWorkflows.join(", "),
    reason: decision.reason,
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main(process.argv.slice(2));
}
