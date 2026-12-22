## Why

The CI slice of `set-up-repository`. The check scripts exist, but nothing runs them on GitHub, so a pull request can be merged with a failing test and nobody sees it. The first slice is archived as `2026-12-21-set-up-repository-dependencies-and-checks`; Git hooks and the repository documents stay open in `set-up-repository`.

## What Changes

- Add a GitHub Actions workflow that runs the format, lint, dependency, type and test checks on every pull request that is not a draft, with read-only permissions and actions pinned to commit SHAs.
- Build the page after the checks pass.
- Install Chromium in the job, for the tests that drive the page.
- Add Dependabot for npm and GitHub Actions: weekly, one grouped pull request each, 3-day cooldown.

## Capabilities

### New Capabilities

- `continuous-integration`: the pull request workflow and its security settings.

### Modified Capabilities

- `dependency-supply-chain`: adds how Dependabot updates respect the release-age rule.

## Impact

- New files: `.github/workflows/checks.yml`, `.github/dependabot.yml`.
- `knip.json`: `playwright` leaves `ignoreDependencies`, because the workflow now uses it.
- No runtime code changes, and no secrets in the workflow.
