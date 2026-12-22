## Context

The CI slice of `set-up-repository`: the workflow that runs the local check scripts on pull requests. Git hooks, Dependabot and the repository documents stay open in `set-up-repository`.

The repository is private on GitHub Free: Actions minutes come from the account's monthly allowance, and GitHub does not offer required checks there. A failed run shows on the pull request but does not block the merge.

## Decisions

### One CI workflow, least privilege, pinned actions

One `checks.yml` workflow on every pull request, skipping drafts, with `permissions: contents: read`, a job timeout, and concurrency per branch that cancels the older run. Third-party actions are pinned to full commit SHAs with the version in a comment: a version tag can be moved to other code, which is the same risk `trustPolicy` covers for npm.
Alternative: pinning by tag. Rejected: Dependabot keeps the SHAs current at no cost, so the stricter pin costs nothing.

### Every pull request, not only those into main

Work here lands as stacked pull requests, where only the lowest one targets `main`. A `branches: [main]` filter would leave the others unchecked until the one below them merges, so there is no filter.

### Chromium is installed in the job

The page tests build the page and drive it in Chromium, so the job runs `playwright install --with-deps chromium`, which picks the build the locked `playwright` version expects.
Alternative: run the job in the Playwright image. Rejected: its tag would be a second copy of the Playwright version, and the image brings its own Node.

### One source for each toolchain version

`.nvmrc` pins Node (26.15.1) and the `packageManager` field in `package.json` pins pnpm (`pnpm@12.29.0`). CI reads both: `actions/setup-node` with `node-version-file: .nvmrc`, and `pnpm/action-setup` with no version, so it uses `packageManager`. `engines` stays a minimum (`>=26.15.1`, `>=12.29.0`), and `engineStrict` fails an install below it. A Node or pnpm bump changes one file each, in its own pull request.
Alternative: versions written into the workflow. Rejected: a second copy drifts from the local pin.
