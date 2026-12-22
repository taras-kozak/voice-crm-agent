## Why

Status: the supply-chain policy and the code quality checks are done and archived as `2026-12-21-set-up-repository-dependencies-and-checks`. The CI workflow and the Dependabot config are done and archived as `2026-12-22-set-up-repository-ci`. Git hooks and the repository documents are open.

This repository is a take-home demo for a hiring team that will read the code as well as run the agent. A well-run repository is part of the deliverable: safe dependency handling, consistent code, checks that run before code reaches `main`, and documents that explain how to work in it. Setting this up before the agent code means every later change goes through the same gates.

## What Changes

- Enforce a dependency supply-chain policy with pnpm: minimum release age, no exotic sub-dependencies, provenance downgrade check, build scripts off by default, exact versions, minimum Node and pnpm versions. (Done: PR #1, archived.)
- Close the gaps PR #1 left: a check that direct dependencies are exact registry versions, and pnpm pinned through `packageManager`. (Done, archived.)
- Add strict TypeScript settings and a `typecheck` script. (Done, archived.)
- Add formatting (oxfmt), type-aware linting (oxlint with oxlint-tsgolint) and a dependency check (knip), each with a script. The lint rules match the code rules in `.coderabbit.yaml` (PR #3), so CI and the review bot agree. (Done, archived.)
- Add Git hooks with husky: commit messages checked by commitlint (Conventional Commits); a pre-push hook running format check, lint, dependency check, typecheck, tests, and an informational `pnpm audit`.
- Add a GitHub Actions workflow that runs the same checks on every pull request, with read-only permissions and actions pinned to commit SHAs. (Done, archived.)
- Add Dependabot for npm and GitHub Actions, weekly and grouped, with a 3-day cooldown that matches the pnpm release-age rule for version updates, and a documented way to handle a security update that is younger. (Done, archived; the alerts and security updates setting is open.)
- Add repository documents: a README skeleton for reviewers, `CLAUDE.md` with rules for AI agents working in the repo, `docs/definition-of-done.md` (which `.coderabbit.yaml` already references), `.editorconfig`, `.env.example`, a pull request template with the headings CodeRabbit reads, and a license.

## Capabilities

### New Capabilities

- `git-hooks`: what runs on commit and on push, and when the hooks are skipped.
- `repository-docs`: the documents a reviewer or contributor (human or AI agent) needs to run and work in the repository.

### Modified Capabilities

- `dependency-supply-chain`: adds vulnerability reporting to the spec that `2026-12-21-set-up-repository-dependencies-and-checks` created.

## Impact

- New dev dependencies: `oxfmt`, `oxlint`, `oxlint-tsgolint`, `knip` (done), `husky`, `@commitlint/cli`, `@commitlint/config-conventional`, at exact versions that pass the release-age rule.
- New files: `tsconfig.json`, `.oxfmtrc.json`, `.oxlintrc.json`, `knip.json`, `vitest.config.ts` and the specifier check under `scripts/` (done), then `commitlint.config.js`, `.husky/`, `.github/workflows/checks.yml`, `.github/dependabot.yml`, `.github/pull_request_template.md`, `README.md`, `CLAUDE.md`, `docs/definition-of-done.md`, `.editorconfig`, `.env.example`, `LICENSE`.
- `package.json` gains scripts (`typecheck`, `format`, `format:check`, `lint`, `deps:check`, `test` and `packageManager` are done; `prepare` and `license` are open).
- Every push runs the pre-push checks locally; every pull request runs them in CI. All checks pass before any application code exists.
- Repository settings: Dependabot alerts and security updates turned on.
- No runtime code changes; the only TypeScript files are the specifier check and its spec. The agent itself is planned in a separate change.
