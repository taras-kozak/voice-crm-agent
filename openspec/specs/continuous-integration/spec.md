# continuous-integration Specification

## Purpose

The GitHub Actions workflow that runs the check scripts on every pull request and before every deploy, and its security settings.

## Requirements

### Requirement: Pull requests run the checks

A GitHub Actions workflow SHALL run on every pull request that is not a draft, whatever branch it targets (opened, synchronized, reopened, marked ready for review) and on manual dispatch. It SHALL install with the frozen lockfile, install the Chromium build that the locked `playwright` version expects, let Chromium's sandbox start on the runner, and run `format:check`, `lint`, `deps:check`, `typecheck`, `build:client` and `test`. The tests SHALL run in parts, side by side with the other checks. One last job named `checks` SHALL pass only when every other job passed: it is the check that a merge into `main` requires.

#### Scenario: A ready pull request with a lint warning

- **WHEN** a non-draft pull request contains a lint warning
- **THEN** the workflow fails on the lint step

#### Scenario: A failing test

- **WHEN** a test fails
- **THEN** the `checks` job fails, the other parts still run to their end, and the report of the failed part can be downloaded from the run

#### Scenario: The page does not build

- **WHEN** `build:client` fails
- **THEN** the `checks` job fails, whatever the tests say

#### Scenario: A stacked pull request

- **WHEN** a pull request targets a feature branch and its branch contains the workflow
- **THEN** the checks run on it as they do on a pull request into `main`

#### Scenario: A draft pull request

- **WHEN** a pull request is still a draft
- **THEN** every job is skipped until it is marked ready for review

#### Scenario: A draft is marked ready

- **WHEN** a draft is marked ready for review and its checks still run
- **THEN** no skipped check named `checks` stands on its commit, so it cannot be merged yet

### Requirement: Toolchain in CI matches local development

The workflow SHALL read the Node version from `.nvmrc` and the pnpm version from the `packageManager` field of `package.json`, the same pins used locally, so the supply-chain policy and engine checks behave the same as locally. The workflow SHALL NOT repeat either version.

#### Scenario: A dependency changes without a lockfile update

- **WHEN** a dependency specifier in `package.json` is added, removed or changed, and `pnpm-lock.yaml` does not reflect it
- **THEN** the frozen install step fails

#### Scenario: Only package metadata changes

- **WHEN** a field that pnpm does not lock, such as `description`, changes and `pnpm-lock.yaml` is unchanged
- **THEN** the frozen install step passes

### Requirement: The workflow runs with least privilege and pinned actions

The workflow SHALL declare `permissions: contents: read` only, SHALL pin every third-party action to a full commit SHA with the version in a comment, SHALL set a job timeout (`timeout-minutes`), and SHALL cancel an older run of the same pull request when a new commit arrives (`cancel-in-progress`). The checks of a deploy SHALL NOT be cancelled by another run.

#### Scenario: The workflow file is inspected

- **WHEN** `.github/workflows/checks.yml` and the action it uses, `.github/actions/setup/action.yml`, are read
- **THEN** every `uses:` of a third-party action is a 40-character commit SHA followed by a comment with its version

#### Scenario: A new commit arrives while the checks run

- **WHEN** a commit is pushed to a pull request whose previous run has not finished
- **THEN** the previous run is cancelled

### Requirement: The demo is deployed only from a checked main

The deploy SHALL run the same checks on the commit it is about to send, and SHALL NOT start when one of them fails. This holds for a push to `main` and for a deploy started by hand.

#### Scenario: Two pull requests that pass alone and fail together

- **WHEN** both are merged and a test fails on the resulting `main`
- **THEN** nothing is sent to the machine, and the demo stays on the version it had

### Requirement: A version that does not work does not take the demo down

Before it replaces the running containers, the deploy SHALL check the new images: the server's settings can be read, Chromium starts with its sandbox, and Caddy can read its configuration. When a check fails, the deploy SHALL fail and leave the running version as it is. When the new server does not become healthy, the deploy SHALL start the last healthy version again, and SHALL fail. A connection that is lost while the containers are replaced SHALL NOT stop the deploy, nor the return to the last healthy version.

#### Scenario: Chromium does not start in the new image

- **WHEN** the new image is built and Chromium does not start in it
- **THEN** the deploy fails and the running containers are not replaced

#### Scenario: The new server does not become healthy

- **WHEN** the containers were replaced and Docker reports the new server unhealthy, or it is not healthy after 5 minutes
- **THEN** the last healthy version is built and started again with its own settings, and the deploy fails

#### Scenario: Caddy cannot read its configuration

- **WHEN** the new Caddy image is built and refuses the Caddyfile
- **THEN** the deploy fails and the running containers are not replaced

#### Scenario: The connection is lost while the containers are replaced

- **WHEN** GitHub's connection to the machine ends after the old containers were stopped
- **THEN** the machine finishes the deploy, or starts the last healthy version again

#### Scenario: The first deploy on a machine fails

- **WHEN** the new server does not become healthy and the machine has no earlier version
- **THEN** the deploy fails and says that there is none
