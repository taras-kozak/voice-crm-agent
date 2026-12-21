## Why

Slice 1 of `set-up-repository`, the plan for how this repository is run. It records what is built so far: the dependency supply-chain policy from PR #1 and the local code quality checks from this pull request. Reviewers of the demo get code that is type-checked, formatted, linted and checked for unused or undeclared dependencies, and dependencies that enter only under the policy. Git hooks, CI, Dependabot and the repository documents stay open in `set-up-repository`, and are archived as their own slices when they land.

## What Changes

- Supply-chain policy in `pnpm-workspace.yaml`: minimum release age, no exotic sub-dependencies, provenance downgrade check, build scripts off by default, exact versions, `engines` minimums (PR #1).
- `packageManager` pins pnpm 12.29.0.
- `scripts/check-dependency-specifiers.ts`: fails when a direct dependency is not an exact registry version.
- `tsconfig.json` with strict extras, and the `typecheck` script.
- oxfmt (`format`, `format:check`), type-aware oxlint with rules that mirror `.coderabbit.yaml` (`lint`), knip plus the specifier check (`deps:check`), and vitest (`test`).

## Capabilities

### New Capabilities

- `code-quality-checks`: the local check commands (typecheck, format, lint, dependency check, tests) and their configuration.
- `dependency-supply-chain`: how dependencies are admitted: pnpm policy, direct-dependency check, exact versions, pinned toolchain. Vulnerability reporting and Dependabot updates are added by `set-up-repository`.

## Impact

- New dev dependencies: `oxfmt`, `oxlint`, `oxlint-tsgolint`, `knip`.
- New files: `tsconfig.json`, `.oxfmtrc.json`, `.oxlintrc.json`, `knip.json`, `scripts/check-dependency-specifiers.ts`.
- `package.json` gains the `typecheck`, `format`, `format:check`, `lint`, `deps:check` and `test` scripts and the `packageManager` field.
- No runtime code changes.
