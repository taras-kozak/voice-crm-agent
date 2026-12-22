## Context

The CI slice of `set-up-repository`: the workflow that runs the local check scripts on pull requests, and the Dependabot config. Git hooks and the repository documents stay open in `set-up-repository`.

The repository is private on GitHub Free: Actions minutes come from the account's monthly allowance, and GitHub does not offer required checks there. A failed run shows on the pull request but does not block the merge.

## Decisions

### One CI workflow, least privilege, pinned actions

One `checks.yml` workflow on every pull request, skipping drafts, with `permissions: contents: read`, a job timeout, and concurrency per pull request that cancels the older run. Third-party actions are pinned to full commit SHAs with the version in a comment: a version tag can be moved to other code, which is the same risk `trustPolicy` covers for npm.
Alternative: pinning by tag. Rejected: Dependabot keeps the SHAs current at no cost, so the stricter pin costs nothing.

### Every pull request, not only those into main

Work here lands as stacked pull requests, where only the lowest one targets `main`. A `branches: [main]` filter would leave the others unchecked until the one below them merges, so there is no filter.

### Chromium is installed in the job

The page tests build the page and drive it in Chromium, so the job runs `playwright install --with-deps chromium`, which picks the build the locked `playwright` version expects.
Alternative: run the job in the Playwright image. Rejected: its tag would be a second copy of the Playwright version, and the image brings its own Node.

### The build comes last

The job ends with `build:client`, so a pull request that breaks the page's bundle fails before it is merged. It is a step after the tests, not a job of its own: a second job would repeat the install, and GitHub rounds each job up to a full minute.
The script arrives with the call page, so the step uses `--if-present` until then.

### One source for each toolchain version

`.nvmrc` pins Node (26.15.1) and the `packageManager` field in `package.json` pins pnpm (`pnpm@12.29.0`). CI reads both: `actions/setup-node` with `node-version-file: .nvmrc`, and `pnpm/action-setup` with no version, so it uses `packageManager`. `engines` stays a minimum (`>=26.15.1`, `>=12.29.0`), and `engineStrict` fails an install below it. A Node or pnpm bump changes one file each, in its own pull request.
Alternative: versions written into the workflow. Rejected: a second copy drifts from the local pin.

### Dependabot with a 3-day cooldown

Dependabot for `npm` and `github-actions`, weekly, one grouped pull request per ecosystem, `cooldown.default-days: 3`. The cooldown applies to version updates only: it keeps them in line with `minimumReleaseAge`, and the install in CI is the backstop for anything else the policy refuses.
Dependabot alerts and security updates are turned on in the repository settings. Security updates ignore the cooldown, so one can propose a version younger than 3 days; its CI install then fails with `ERR_PNPM_MINIMUM_RELEASE_AGE_VIOLATION`. The maintainer either re-runs CI once the version is 3 days old, or, when the advisory is exploitable here, adds a `minimumReleaseAgeExclude` entry for that exact version with a comment, and removes it once the version is 3 days old.
Alternative: Renovate (supports `minimumReleaseAge` natively). Rejected: needs a GitHub App install; Dependabot is built in and sufficient here.
