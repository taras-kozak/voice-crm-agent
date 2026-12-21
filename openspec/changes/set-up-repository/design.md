## Context

The repository holds a voice-driven agent that operates EspoCRM's public demo, built as a job application demo. The reviewers will clone it, run it, and read the code. Today it has dependencies, an OpenSpec setup and (in PR #1) the pnpm supply-chain policy, but no type checking, formatting, linting, hooks, CI or documents.

The setup chosen here is a set of tools that work together and are fast on a small project: pnpm supply-chain policy, oxfmt, type-aware oxlint, knip, husky with commitlint, and a pre-push hook with an informational `pnpm audit`, for a single-package Node project.

## Goals / Non-Goals

**Goals:**

- Every change reaches `main` through the same checks, locally (pre-push) and in CI.
- Dependencies enter the project only under the supply-chain policy, and updates arrive without breaking it.
- A reviewer can clone, install and run all checks from the README alone.
- An AI coding agent working in the repository gets the rules from `CLAUDE.md`.

**Non-Goals:**

- Application code, Docker image and deployment (planned with the agent change).
- Branch protection on GitHub: a repository setting the maintainer decides on separately.
- Coverage thresholds, Sonar or Snyk: out of proportion for a demo of this size.

## Decisions

### oxc toolchain, knip, husky and commitlint

oxfmt 0.82.0, oxlint 1.78.0 with oxlint-tsgolint 7.0.2001, knip 6.55.0, husky 9.1.7, commitlint 20.5.3. These versions already pass the release-age rule and work together.
Alternative: Prettier + ESLint (typescript-eslint). Rejected: slower and more config files for the same checks.

### Type-aware lint, warnings fail

The agent code is asynchronous throughout (browser actions, streams, WebSocket). A floating promise there means an action that silently runs out of order or an error nobody sees. Type-aware rules such as `no-floating-promises` catch that; `--deny-warnings` keeps the rule from decaying into noise.

### TypeScript 7 with strict extras

TypeScript 7.1.2 (native compiler) is already installed and fast. `noUncheckedIndexedAccess` matters here: much of the code reads DOM query results, stream blocks and tool inputs that may be missing. `verbatimModuleSyntax` keeps type-only imports explicit for the ESM build. `module`/`moduleResolution` `NodeNext` for the server; the browser client is bundled by esbuild.
Alternative: TypeScript 6.0.3. Rejected: 7 is the current major, its native compiler is much faster, and this project has no legacy code to hold it back.

### husky hooks, audit informational

The commit-msg hook runs commitlint; pre-push runs format check, lint, dependency check, typecheck, tests, then `pnpm audit --audit-level high || true`. The audit only reports: a new advisory can appear without any change in the branch, and the policy forbids silencing it with overrides, so blocking would stall unrelated work. Advisories are fixed in their own pull request.
Alternatives: lefthook or simple-git-hooks. Rejected: no gain over husky for a few hooks. A pre-commit hook with lint-staged is left out to keep commits fast; pre-push and CI cover it.

### One CI workflow, least privilege, pinned actions

One `checks.yml` workflow on pull requests into `main`, skipping drafts, with `permissions: contents: read` and concurrency per branch. Third-party actions are pinned to full commit SHAs with the version in a comment: a version tag can be moved to other code, which is the same risk `trustPolicy` covers for npm.
Alternative: pinning by tag. Rejected: Dependabot keeps the SHAs current at no cost, so the stricter pin costs nothing.

### Dependabot with a 3-day cooldown

Dependabot for `npm` and `github-actions`, weekly, one grouped pull request per ecosystem, `cooldown.default-days: 3` so proposals never violate `minimumReleaseAge`. Security updates still come through Dependabot alerts.
Alternative: Renovate (supports `minimumReleaseAge` natively). Rejected: needs a GitHub App install; Dependabot is built in and sufficient here.

### Documents written for their readers

`README.md` in English for reviewers. `CLAUDE.md` for AI agents: supply-chain rules, commit format and end-of-work checks. Both start in this change; the agent change fills in the architecture and limitations sections.

## Risks / Trade-offs

- [oxlint type-aware mode depends on oxlint-tsgolint keeping pace with TypeScript 7] → versions are pinned as a pair; if a TypeScript bump breaks it, bump them together in one pull request.
- [Pre-push takes longer as tests grow] → keep `pnpm test` offline and unit-level; live EspoCRM and Claude checks stay in separate scripts.
- [Dependabot pull requests can conflict with the pnpm policy, e.g. a version losing provenance] → the install in CI fails with `TRUST_DOWNGRADE`; the maintainer decides, as the policy requires.
- [Pinned action SHAs are harder to read] → each pin carries the version in a comment, and Dependabot updates both.

## Migration Plan

Lands as small pull requests into `main`, each green on its own:

1. Supply-chain policy (PR #1).
2. Code quality: `tsconfig.json`, oxfmt, oxlint, knip, scripts.
3. Git hooks: husky, commitlint, pre-push.
4. CI workflow and Dependabot.
5. Repository documents.

Rollback is reverting the pull request; no runtime behavior depends on these files.

## Open Questions

- License: MIT (recommended for a public demo) or all rights reserved. Decided before the documents pull request.
- Branch protection on `main` (pull requests only, CI required): the maintainer decides; it is a GitHub setting, not a file.
