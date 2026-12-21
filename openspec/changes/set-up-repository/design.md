## Context

The repository holds a voice-driven agent that operates EspoCRM's public demo, built as a job application demo. The reviewers will clone it, run it, and read the code. It has dependencies, an OpenSpec setup, the pnpm supply-chain policy (PR #1), a CodeRabbit review config, `.coderabbit.yaml` (PR #3), and the code quality checks, done and archived as `2026-12-21-set-up-repository-dependencies-and-checks`. Hooks, CI and documents are still open. There is no source code yet: the agent is planned in a separate change.

The setup chosen here is a set of tools that work together and are fast on a small project: pnpm supply-chain policy, oxfmt, type-aware oxlint, knip, husky with commitlint, and a pre-push hook with an informational `pnpm audit`, for a single-package Node project.

## Goals / Non-Goals

**Goals:**

- Every change reaches `main` through the same checks, locally (pre-push) and in CI.
- Dependencies enter the project only under the supply-chain policy, and updates arrive without breaking it.
- A reviewer can clone, install and run all checks from the README alone.
- An AI coding agent working in the repository gets the rules from `CLAUDE.md`.
- The automated checks and the CodeRabbit review apply the same rules where a tool can check them.

**Non-Goals:**

- Application code, Docker image and deployment (planned with the agent change).
- Branch protection on GitHub: a repository setting the maintainer decides on separately.
- Coverage thresholds, Sonar or Snyk: out of proportion for a demo of this size.

## Decisions

Done and archived as `2026-12-21-set-up-repository-dependencies-and-checks`: oxfmt, type-aware oxlint with oxlint-tsgolint, knip, the direct-dependency specifier check, TypeScript 7 settings and vitest, with their purposes and rejected alternatives.

Versions still to add: husky 9.1.7, `@commitlint/cli` and `@commitlint/config-conventional` 20.5.3. They pass the release-age rule.

### husky hooks, audit informational

Purpose: husky installs the Git hooks from `.husky/` on `pnpm install`.
Alternatives: lefthook or simple-git-hooks. Rejected: no gain over husky for a few hooks. A pre-commit hook with lint-staged is left out to keep commits fast; pre-push and CI cover it.

The commit-msg hook runs commitlint; pre-push runs format check, lint, dependency check, typecheck, tests, then `pnpm audit --audit-level high || true`. The audit only reports: a new advisory can appear without any change in the branch, and the policy forbids silencing it with overrides, so blocking would stall unrelated work. Advisories are fixed in their own pull request.

### commitlint with config-conventional

Purpose: rejects commit messages that are not Conventional Commits, including body lines over 100 characters.
Alternative: a regular expression in the hook. Rejected: it would cover the subject line only; config-conventional also checks the type list, header and body length, and blank lines, and is the reference rule set.

### One CI workflow, least privilege, pinned actions

One `checks.yml` workflow on pull requests into `main`, skipping drafts, with `permissions: contents: read`, a job timeout, and concurrency per branch that cancels the older run. Third-party actions are pinned to full commit SHAs with the version in a comment: a version tag can be moved to other code, which is the same risk `trustPolicy` covers for npm.
Alternative: pinning by tag. Rejected: Dependabot keeps the SHAs current at no cost, so the stricter pin costs nothing.

### One source for each toolchain version

`.nvmrc` pins Node (26.15.1) and the `packageManager` field in `package.json` pins pnpm (`pnpm@12.29.0`). CI reads both: `actions/setup-node` with `node-version-file: .nvmrc`, and `pnpm/action-setup` with no version, so it uses `packageManager`. `engines` stays a minimum (`>=26.15.1`, `>=12.29.0`), and `engineStrict` fails an install below it. A Node or pnpm bump changes one file each, in its own pull request.
Alternative: versions written into the workflow. Rejected: a second copy drifts from the local pin.

### Dependabot with a 3-day cooldown

Dependabot for `npm` and `github-actions`, weekly, one grouped pull request per ecosystem, `cooldown.default-days: 3`. The cooldown applies to version updates only: it keeps them in line with `minimumReleaseAge`, and the install in CI is the backstop for anything else the policy refuses.
Dependabot alerts and security updates are turned on in the repository settings. Security updates ignore the cooldown, so one can propose a version younger than 3 days; its CI install then fails with `ERR_PNPM_MINIMUM_RELEASE_AGE_VIOLATION`. The maintainer either re-runs CI once the version is 3 days old, or, when the advisory is exploitable here, adds a `minimumReleaseAgeExclude` entry for that exact version with a comment, and removes it once the version is 3 days old.
Alternative: Renovate (supports `minimumReleaseAge` natively). Rejected: needs a GitHub App install; Dependabot is built in and sufficient here.

### Documents written for their readers

`README.md` in English for reviewers. `CLAUDE.md` for AI agents: commands, supply-chain rules, commit and pull request conventions, configuration rules and end-of-work checks. `docs/definition-of-done.md` lists what a pull request needs before merge; `.coderabbit.yaml` already points its knowledge base at this path. The pull request template uses the headings CodeRabbit reads (What Changed, Why This Change, How to Test). All start in this change; the agent change fills in the architecture and limitations sections.

## Risks / Trade-offs

- [Pre-push takes longer as tests grow] → keep `pnpm test` offline and unit-level; live EspoCRM and Claude checks stay in separate scripts.
- [Dependabot pull requests can conflict with the pnpm policy, e.g. a version losing provenance, or a security update younger than 3 days] → the install in CI fails with `TRUST_DOWNGRADE` or `ERR_PNPM_MINIMUM_RELEASE_AGE_VIOLATION`; the maintainer decides, as the policy requires.
- [Pinned action SHAs are harder to read] → each pin carries the version in a comment, and Dependabot updates both.

## Migration Plan

Lands as small pull requests into `main`, each green on its own:

1. Supply-chain policy (PR #1, merged): done and archived as `2026-12-21-set-up-repository-dependencies-and-checks`.
2. Code quality: done and archived as `2026-12-21-set-up-repository-dependencies-and-checks`.
3. Git hooks: husky, commitlint, pre-push.
4. CI workflow and Dependabot.
5. Repository documents.

Rollback is reverting the pull request; no runtime behavior depends on these files.

## Open Questions

- License: MIT (recommended for a public demo) or all rights reserved (`UNLICENSED` in `package.json`). Decided before the documents pull request.
- Branch protection on `main` (pull requests only, CI required): the maintainer decides; it is a GitHub setting, not a file.
