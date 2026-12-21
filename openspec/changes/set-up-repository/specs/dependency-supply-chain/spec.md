## ADDED Requirements

### Requirement: Only aged registry releases are installed

The workspace SHALL install only package versions published at least 3 days earlier (`minimumReleaseAge: 4320`), and only from the configured registry (`blockExoticSubdeps: true`).

#### Scenario: A version younger than 3 days is requested

- **WHEN** `pnpm add` or `pnpm install` resolves a version published less than 3 days ago
- **THEN** the install fails with `ERR_PNPM_MINIMUM_RELEASE_AGE_VIOLATION`
- **AND** the contributor picks the newest version that is at least 3 days old instead of adding an exclusion

#### Scenario: A sub-dependency points at a git or tarball URL

- **WHEN** a dependency's own dependency resolves to anything other than the registry
- **THEN** the install fails

### Requirement: Provenance downgrades are refused

The workspace SHALL refuse a version that lost the provenance or trusted-publisher evidence an earlier version had (`trustPolicy: no-downgrade`), for versions published within the last 30 days (`trustPolicyIgnoreAfter: 43200`).

#### Scenario: A new version lacks provenance its predecessor had

- **WHEN** a version published in the last 30 days has weaker provenance than an earlier version of the same package
- **THEN** the install fails with `TRUST_DOWNGRADE`
- **AND** no `trustPolicyExclude` entry is added without the maintainer's approval

### Requirement: Dependency build scripts are off unless approved

Dependency install scripts SHALL NOT run unless the package is listed as `true` under `allowBuilds`. A package with a build script that is not listed SHALL be added as `false`.

#### Scenario: A new dependency ships a postinstall script

- **WHEN** an install reports an ignored build script
- **THEN** the package is added to `allowBuilds` as `false`, unless the maintainer approves running it

### Requirement: Versions and toolchain are pinned

`package.json` SHALL list exact dependency versions (no `^` or `~`), and `pnpm add` SHALL save exact versions (`saveExact: true`). Node and pnpm SHALL be pinned through `.nvmrc` and `engines`, and an install outside those ranges SHALL fail (`engineStrict: true`). Both settings SHALL live in `pnpm-workspace.yaml`, because pnpm 12 ignores them in `.npmrc`.

#### Scenario: A dependency is added

- **WHEN** a contributor runs `pnpm add <package>`
- **THEN** `package.json` records the exact resolved version

#### Scenario: Install on the wrong Node version

- **WHEN** `pnpm install` runs on a Node version outside `engines`
- **THEN** the install fails instead of warning

### Requirement: Known vulnerabilities are surfaced

The repository SHALL surface known vulnerabilities on every push (`pnpm audit --audit-level high`, informational) and through GitHub's Dependabot alerts.

#### Scenario: An advisory is published for an installed package

- **WHEN** an installed package has a known high or critical advisory
- **THEN** the pre-push output shows it, and GitHub raises a Dependabot alert
- **AND** the fix lands in its own pull request, not mixed with feature work

### Requirement: Dependency updates respect the release-age rule

Dependabot SHALL propose updates for npm packages and GitHub Actions weekly, grouped, and only for versions at least 3 days old (`cooldown`), so a proposed update never fails the release-age rule.

#### Scenario: A new patch release is published

- **WHEN** a dependency publishes a new version
- **THEN** Dependabot proposes it no earlier than 3 days after publication, in a grouped weekly pull request
