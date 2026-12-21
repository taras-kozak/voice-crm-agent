## 1. Dependency supply chain (PR #1)

- [x] 1.1 Add the pnpm policy to `pnpm-workspace.yaml`: `minimumReleaseAge`, `blockExoticSubdeps`, `trustPolicy`, `trustPolicyIgnoreAfter`, `allowBuilds` with esbuild off
- [x] 1.2 Pin Node 26.15.1 in `.nvmrc` and `engines` (with pnpm 12.29.0), set `engineStrict` and `saveExact` in `pnpm-workspace.yaml` (pnpm 12 ignores them in `.npmrc`)
- [x] 1.3 Replace `^` ranges in `package.json` with exact versions; confirm `pnpm install` passes the policy and `pnpm audit` is clean

## 2. Code quality checks

- [ ] 2.1 Add `tsconfig.json` (strict, `noUncheckedIndexedAccess`, `noImplicitOverride`, `verbatimModuleSyntax`, `NodeNext`, `noEmit`) and the `typecheck` script
- [ ] 2.2 Add oxfmt 0.82.0 with `.oxfmtrc.json`, scripts `format` and `format:check`; format the existing files
- [ ] 2.3 Add oxlint 1.78.0 and oxlint-tsgolint 7.0.2001 with `.oxlintrc.json` (type-aware, `no-floating-promises` on) and the `lint` script
- [ ] 2.4 Add knip 6.55.0 with `knip.json` and the `deps:check` script
- [ ] 2.5 Add the `test` script (`vitest run --passWithNoTests`): the suite is empty until the agent change adds tests
- [ ] 2.6 Run every script on the clean tree and confirm each one fails on a deliberately broken file

## 3. Git hooks

- [ ] 3.1 Add husky 9.1.7 and `.husky/install.mjs`, wired through the `prepare` script, skipped when `CI=true` or `NODE_ENV=production`
- [ ] 3.2 Add commitlint 20.5.3 with `@commitlint/config-conventional`, `commitlint.config.js` and the `commit-msg` hook
- [ ] 3.3 Add the `pre-push` hook: format check, lint, deps check, typecheck, test, then informational `pnpm audit --audit-level high`
- [ ] 3.4 Confirm a bad commit message is rejected and a type error blocks a push

## 4. Continuous integration

- [ ] 4.1 Add `.github/workflows/checks.yml`: non-draft pull requests into `main` plus manual dispatch, `contents: read`, concurrency per branch
- [ ] 4.2 Set up pnpm 12.29.0 and Node 26.15.1 as in `engines`, install with the frozen lockfile, run the five checks
- [ ] 4.3 Pin every action to a full commit SHA with the version in a comment
- [ ] 4.4 Add `.github/dependabot.yml`: npm and github-actions, weekly, grouped, `cooldown.default-days: 3`
- [ ] 4.5 Confirm the workflow passes on its own pull request

## 5. Repository documents

- [ ] 5.1 Add `.editorconfig` and `.env.example` (`ANTHROPIC_API_KEY` placeholder and the model settings)
- [ ] 5.2 Add `.github/pull_request_template.md` with What, Why and How it was checked
- [ ] 5.3 Add `LICENSE` once the maintainer picks the license
- [ ] 5.4 Add `CLAUDE.md`: commands, supply-chain rules, commit and pull request conventions, end-of-work checks
- [ ] 5.5 Add the `README.md` skeleton: purpose, prerequisites, setup, checks, and placeholder sections for architecture, decisions and limitations
