## Why

A pull request waited about three minutes for its checks, and what reached `main` was deployed without any. On 24 December two green pull requests each failed a test once the newest `main` was merged into them.

Time before the change, over ten runs: 159 to 219 seconds for the whole check, of which 115 to 131 for the tests and 19 to 44 for installing Chromium. One test file took 103 seconds by itself; the other checks took about 4 seconds together.

## What Changes

- The deploy calls the checks on what was pushed to `main` and starts only when they pass.
- The checks run as four jobs side by side: the tests in three parts, and formatting, lint, dependencies, types and the build in one. A last job, `checks`, keeps the name that a merge into `main` requires.
- The slowest test file, on the recorded voice, is split, since a part can be no shorter than its longest file.
- Chromium comes from a cache. It is installed without the system packages, which the runner already has and which took most of that step.
- The build no longer waits for the tests.
- The report of a failed part can be downloaded from the run.
- The tests have their own time limit, so a test that hangs is stopped before the job is.

Rejected: a job for every static check, since each would spend more time on setting up than on checking; requiring a pull request to take in the newest `main` before it is merged.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `continuous-integration`: parts side by side, and checks before the deploy.

## Impact

A deploy starts later by the time the checks take, also one started by hand to change a setting. The application does not change.
