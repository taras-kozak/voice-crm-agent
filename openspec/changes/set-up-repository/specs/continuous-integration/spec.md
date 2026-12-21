## ADDED Requirements

### Requirement: Pull requests into main run the checks

A GitHub Actions workflow SHALL run on every pull request into `main` that is not a draft (opened, synchronized, reopened, marked ready for review) and on manual dispatch. It SHALL install with the frozen lockfile and run `format:check`, `lint`, `deps:check`, `typecheck` and `test`; any failure SHALL fail the workflow.

#### Scenario: A ready pull request with a lint warning

- **WHEN** a non-draft pull request into `main` contains a lint warning
- **THEN** the workflow fails on the lint step

#### Scenario: A draft pull request

- **WHEN** a pull request is still a draft
- **THEN** the checks job is skipped until it is marked ready for review

### Requirement: Toolchain in CI matches local development

The workflow SHALL use the same pnpm and Node versions as `package.json` `engines` and `.nvmrc`, so the supply-chain policy and engine checks behave the same as locally.

#### Scenario: Lockfile out of date

- **WHEN** `package.json` changed but `pnpm-lock.yaml` was not updated
- **THEN** the install step fails

### Requirement: The workflow runs with least privilege and pinned actions

The workflow SHALL declare `permissions: contents: read` only, SHALL pin every third-party action to a full commit SHA with the version in a comment, and SHALL cancel an older run of the same branch when a new commit arrives.

#### Scenario: A tag of a used action is moved to different code

- **WHEN** the owner of an action re-points its version tag
- **THEN** the workflow keeps running the pinned commit until Dependabot proposes the update in a pull request
