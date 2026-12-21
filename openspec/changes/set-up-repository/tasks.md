Each group lands as one pull request into `main`.

## 1. Dependency supply chain (PR #1, merged)

- [x] 1.1 Add the pnpm policy to `pnpm-workspace.yaml`: `minimumReleaseAge`, `blockExoticSubdeps`, `trustPolicy`, `trustPolicyIgnoreAfter`, `allowBuilds` with esbuild off
- [x] 1.2 Pin Node 26.15.1 in `.nvmrc`, set the `engines` minimums (Node 26.15.1, pnpm 12.29.0), set `engineStrict` and `saveExact` in `pnpm-workspace.yaml` (pnpm 12 ignores them in `.npmrc`)
- [x] 1.3 Replace `^` ranges in `package.json` with exact versions; confirm `pnpm install` passes the policy and `pnpm audit` is clean

## 2. Code quality checks

- [ ] 2.1 Add `"packageManager": "pnpm@12.29.0"` to `package.json`
- [ ] 2.2 Add `tsconfig.json` (strict, `noUncheckedIndexedAccess`, `noImplicitOverride`, `verbatimModuleSyntax`, `erasableSyntaxOnly`, `NodeNext`, `noEmit`, `lib` without DOM, `types: ["node"]`, `include` `src` and `scripts`) and the `typecheck` script
- [ ] 2.3 Add `scripts/check-dependency-specifiers.ts`: fail when an entry in `dependencies` or `devDependencies` is not an exact registry version, and name it
- [ ] 2.4 Add oxfmt 0.82.0 with `.oxfmtrc.json` excluding `.claude/commands/`, `.claude/skills/` and `pnpm-lock.yaml`, scripts `format` and `format:check`; format the existing files
- [ ] 2.5 Add oxlint 1.78.0 and oxlint-tsgolint 7.0.2001 with `.oxlintrc.json` enabling `typescript/no-floating-promises`, `typescript/no-explicit-any`, `typescript/ban-ts-comment`, `typescript/no-unnecessary-type-assertion`, `import/no-default-export`, `eslint/curly` and `unicorn/filename-case` (kebab-case), and the `lint` script `oxlint --type-aware --deny-warnings`
- [ ] 2.6 Add knip 6.55.0 with `knip.json` (`ignoreDependencies` for the packages no code uses yet) and the `deps:check` script: knip, then the specifier check
- [ ] 2.7 Add the `test` script (`vitest run --passWithNoTests`): the suite is empty until the agent change adds tests
- [ ] 2.8 Run every script on the tree and confirm each one exits 0
- [ ] 2.9 Confirm each script fails on a deliberately broken file: an unformatted file, a floating promise, `any`, an `enum`, `items[0].name` on a possibly empty array, an undeclared import, and a `file:` dependency

## 3. Git hooks

- [ ] 3.1 Add husky 9.1.7 and `.husky/install.mjs`, wired through the `prepare` script, skipped when `CI=true` or `NODE_ENV=production`
- [ ] 3.2 Add `@commitlint/cli` and `@commitlint/config-conventional` 20.5.3, `commitlint.config.js` and the `commit-msg` hook
- [ ] 3.3 Add the `pre-push` hook: format check, lint, deps check, typecheck, test, then informational `pnpm audit --audit-level high`
- [ ] 3.4 Confirm a bad commit message is rejected and a type error blocks a push
- [ ] 3.5 Confirm a push goes through when only the audit reports an advisory, and that `NODE_ENV=production pnpm install` does not run husky

## 4. Continuous integration

- [ ] 4.1 Add `.github/workflows/checks.yml`: non-draft pull requests into `main` plus manual dispatch, `contents: read`, `timeout-minutes`, concurrency per branch with `cancel-in-progress: true`
- [ ] 4.2 Set up Node from `.nvmrc` (`node-version-file`) and pnpm from `packageManager` (no version in the workflow), install with the frozen lockfile, run the five checks
- [ ] 4.3 Pin every action to a full commit SHA with the version in a comment
- [ ] 4.4 Add `.github/dependabot.yml`: npm and github-actions, weekly, one group per ecosystem, `cooldown.default-days: 3`
- [ ] 4.5 Turn on Dependabot alerts and security updates in the repository settings (maintainer; a setting, not a file)
- [ ] 4.6 Confirm the workflow passes on its own pull request, fails on a pushed lint warning, and skips a draft

## 5. Repository documents

- [ ] 5.1 Add `.editorconfig` and `.env.example` (`ANTHROPIC_API_KEY` placeholder and the model settings)
- [ ] 5.2 Add `.github/pull_request_template.md` with What Changed, Why This Change and How to Test
- [ ] 5.3 Add `LICENSE` once the maintainer picks the license, and set `package.json` `license` to match (`MIT` or `UNLICENSED`)
- [ ] 5.4 Add `CLAUDE.md`: commands, supply-chain rules (including direct dependencies only from the registry), commit and pull request conventions, `.env.example` and live-check rules, end-of-work checks
- [ ] 5.5 Add `docs/definition-of-done.md`: checks, tests for new behaviour, updated documents and `.env.example`, how to record an exception
- [ ] 5.6 Add the `README.md` skeleton: purpose, prerequisites, setup and run commands, configuration through `.env`, checks, and placeholder sections for architecture, decisions and limitations
