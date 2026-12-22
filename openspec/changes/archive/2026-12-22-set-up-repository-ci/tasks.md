## 4. Continuous integration

- [x] 4.1 Add `.github/workflows/checks.yml`: non-draft pull requests into any branch plus manual dispatch, `contents: read`, `timeout-minutes`, concurrency per pull request with `cancel-in-progress: true`
- [x] 4.2 Set up Node from `.nvmrc` (`node-version-file`) and pnpm from `packageManager` (no version in the workflow), install with the frozen lockfile, install Chromium, run the five checks, then build the page
- [x] 4.3 Pin every action to a full commit SHA with the version in a comment
- [x] 4.4 Add `.github/dependabot.yml`: npm and github-actions, weekly, one group per ecosystem, `cooldown.default-days: 3`
- [x] 4.5 Turn on Dependabot alerts and security updates in the repository settings (maintainer; a setting, not a file)
- [x] 4.6 Confirm the workflow passes on its own pull request, fails on a pushed lint warning, and skips a draft
