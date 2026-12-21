## ADDED Requirements

### Requirement: Commit messages follow Conventional Commits

A `commit-msg` hook SHALL check every commit message with commitlint and `@commitlint/config-conventional`, and SHALL reject a message that does not comply, including body lines over 100 characters.

#### Scenario: A non-conventional message

- **WHEN** a contributor commits with the message `fixed stuff`
- **THEN** the commit is rejected with commitlint's explanation

#### Scenario: A conventional message

- **WHEN** a contributor commits with `feat: add contact form driver`
- **THEN** the commit is created

### Requirement: Pre-push runs the local checks

A `pre-push` hook SHALL run, in order: `pnpm format:check`, `pnpm lint`, `pnpm deps:check`, `pnpm typecheck`, `pnpm test`, then `pnpm audit --audit-level high`. Any check except the audit SHALL block the push when it fails; the audit SHALL only report.

#### Scenario: A type error blocks the push

- **WHEN** a contributor pushes a branch with a type error
- **THEN** the push is aborted and the typecheck output is shown

#### Scenario: An audit finding does not block the push

- **WHEN** `pnpm audit` reports a high advisory and every other check passes
- **THEN** the advisory is printed and the push goes through

### Requirement: Hooks install only for local development

Hooks SHALL be installed by the `prepare` script on `pnpm install`, and SHALL NOT be installed when `CI=true` or `NODE_ENV=production` (CI runners and Docker builds).

#### Scenario: Install inside a Docker build

- **WHEN** `pnpm install` runs with `NODE_ENV=production`
- **THEN** husky is not invoked and the install succeeds
