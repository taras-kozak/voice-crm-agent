## Why

The CI slice of `set-up-repository`. The check scripts exist, but nothing runs them on GitHub, so a pull request can be merged with a failing test and nobody sees it. The first slice is archived as `2026-12-21-set-up-repository-dependencies-and-checks`; Git hooks, Dependabot and the repository documents stay open in `set-up-repository`.

## What Changes

- Add a GitHub Actions workflow that runs the format, lint, dependency, type and test checks on every pull request that is not a draft, with read-only permissions and actions pinned to commit SHAs.
- Install Chromium in the job, for the tests that drive the page.

## Capabilities

### New Capabilities

- `continuous-integration`: the pull request workflow and its security settings.

## Impact

- New file: `.github/workflows/checks.yml`.
- `knip.json`: `playwright` leaves `ignoreDependencies`, because the workflow now uses it.
- No runtime code changes, and no secrets in the workflow.
