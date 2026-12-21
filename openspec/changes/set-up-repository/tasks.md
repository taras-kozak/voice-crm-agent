Each group lands as one pull request into `main`.

Groups 1 and 2 (supply-chain policy and code quality checks) are done and archived as `2026-12-21-set-up-repository-dependencies-and-checks`.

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
