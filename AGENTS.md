# Felspar examples

Small, complete projects that show how to call Felspar: send a case's facts, get the company's decision and its receipt. Developers copy one folder and run it; the README lists each example. The repository is public.

## Orchid Routing

- Routing, check commands, risk paths and shared files: `agent.yaml`. Work is tracked in Linear team FSP; an FSP issue reaches this repository by naming it (`## Repository` → `Primary: orchidautomation/felspar-examples`), because FSP's default repository is felspar.

## Working here

- Default branch: `main`. Work on feature branches; open PRs.
- Brandon merges, except that you may merge your own PR in a repository whose base-branch `agent.yaml` sets `merge.agents: true`, once orchid-pr's merge gate passes on its exact head (see orchid-pr's merging reference). Critical changes, deploys, releases, package publishing and anything AGENTS.md reserves stay Brandon's; never enable auto-merge or a merge queue, or change branch protection.
- Install and checks: use the `quality` commands in `agent.yaml`. Setup installs the root and each example from its own lockfile.
- Use the Orchid Relay skills by default (`orchid-work`, `orchid-linear`, `orchid-pr`, `orchid-review`, `orchid-history`). Every task starts from a Linear issue; orchid-work's size decides whether it also needs a published plan.
- Run locally: see `.agents/skills/verify-examples` (the scripted Eve proof and the hook tests need no key; a live decision needs a Felspar agent key).

## Conventions

- Each example is self-contained: it installs on its own (`npm ci` in its folder), with its own lockfile. Never make one import from another or from the root.
- `eve-agent` and `eve-agent-agentmail` share files that must stay identical (`scripts/check-shared.mjs` lists them). Change both together.
- Examples pin `@felspar/sdk` and the Python `felspar` package to published versions; bump every example together and regenerate its lockfile with `npm install`, never by hand.
- The samples come from fictional companies (Harbor Cloud, Kestrel Analytics, Kettle Creek Software). Never use a real customer's policy, ticket or name.
- Examples read keys from `.env.local` (copied from `.env.example`); never write a key into an example or its README.
- `scripts/agent-yaml.mjs`, `scripts/pullfrog-autofix.mjs` and `scripts/tested-tree.mjs` are copies of orchid-setup's factory templates: change the template and copy it again.

## Privacy

- Never commit secrets, `.env` files, customer data, auth or session files.
- Local scratch goes in `.agent-artifacts/` (gitignored).

## Deploy

Nothing deploys. Merging to main publishes the examples on GitHub, where people copy them; the SDKs they use are released from felspar.
