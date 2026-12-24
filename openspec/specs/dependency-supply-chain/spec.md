# dependency-supply-chain Specification

## Purpose

How dependencies enter the project: the pnpm policy in `pnpm-workspace.yaml`, the direct-dependency specifier check, exact versions and the pinned toolchain.

## Requirements

### Requirement: Only aged registry releases are installed

The workspace SHALL install only package versions published at least 3 days earlier (`minimumReleaseAge: 4320`). Transitive dependencies SHALL come only from the configured registry (`blockExoticSubdeps: true`). pnpm does not apply that setting to direct dependencies, so `pnpm deps:check` SHALL fail when an entry in `package.json` `dependencies`, `devDependencies`, `optionalDependencies` or `peerDependencies` is not an exact registry version (`scripts/check-dependency-specifiers.ts`).

#### Scenario: A version younger than 3 days is requested

- **WHEN** `pnpm add` or `pnpm install` resolves a version published less than 3 days ago
- **THEN** the install fails with `ERR_PNPM_MINIMUM_RELEASE_AGE_VIOLATION`
- **AND** `pnpm-workspace.yaml` gains no `minimumReleaseAgeExclude` entry without a comment and an exact version

#### Scenario: A sub-dependency points at a git or tarball URL

- **WHEN** a dependency's own dependency resolves to anything other than the registry
- **THEN** the install fails

#### Scenario: A direct dependency points at a git URL, tarball or local path

- **WHEN** `package.json` lists a dependency as `github:owner/repo`, a tarball URL or `file:../local`
- **THEN** `pnpm deps:check` fails and names the dependency

### Requirement: Provenance downgrades are refused

The workspace SHALL refuse a version that lost the provenance or trusted-publisher evidence an earlier version had (`trustPolicy: no-downgrade`), for versions published within the last 30 days (`trustPolicyIgnoreAfter: 43200`).

#### Scenario: A new version lacks provenance its predecessor had

- **WHEN** a version published in the last 30 days has weaker provenance than an earlier version of the same package
- **THEN** the install fails with `TRUST_DOWNGRADE`
- **AND** `pnpm-workspace.yaml` gains no `trustPolicyExclude` entry without a comment that names the maintainer's approval

### Requirement: Dependency build scripts are off unless approved

Dependency install scripts SHALL NOT run unless the package is listed as `true` under `allowBuilds`. A package with a build script that is not listed SHALL be added as `false`.

#### Scenario: A new dependency ships a postinstall script

- **WHEN** an install reports an ignored build script
- **THEN** `allowBuilds` lists the package, as `false` unless the pull request description gives the reason for `true`

### Requirement: Versions and toolchain are pinned

`package.json` SHALL list exact dependency versions (no `^` or `~`), and `pnpm add` SHALL save exact versions (`saveExact: true`). `.nvmrc` SHALL pin the Node version and the `packageManager` field SHALL pin the pnpm version. `engines` SHALL set the minimum Node and pnpm versions, and an install below them SHALL fail (`engineStrict: true`). `saveExact` and `engineStrict` SHALL live in `pnpm-workspace.yaml`, because pnpm 12 ignores them in `.npmrc`.

#### Scenario: A dependency is added

- **WHEN** a contributor runs `pnpm add <package>`
- **THEN** `package.json` records the exact resolved version

#### Scenario: Install on an older Node version

- **WHEN** `pnpm install` runs on a Node version below the `engines` minimum
- **THEN** the install fails instead of warning

### Requirement: Dependency updates respect the release-age rule

Dependabot SHALL propose version updates for npm packages and GitHub Actions weekly, grouped, and only for versions at least 3 days old (`cooldown.default-days: 3`). The cooldown does not apply to Dependabot security updates: when one proposes a version younger than 3 days, its CI install fails, and the maintainer SHALL either re-run CI once the version is 3 days old or add a `minimumReleaseAgeExclude` entry for that exact version with a comment, removed once the version is 3 days old.

#### Scenario: The Dependabot config is inspected

- **WHEN** `.github/dependabot.yml` is read
- **THEN** both the `npm` and `github-actions` ecosystems have a weekly schedule, one group for all updates, and `cooldown.default-days: 3`

#### Scenario: A security update proposes a version younger than 3 days

- **WHEN** a Dependabot security update proposes a version published less than 3 days ago
- **THEN** the CI install fails with `ERR_PNPM_MINIMUM_RELEASE_AGE_VIOLATION` and the pull request is not merged until the version is 3 days old or excluded as above

### Requirement: Known vulnerabilities are surfaced

A pull request that changes the packages SHALL be compared with the published advisories (`pnpm audit --audit-level=high`), and the check SHALL fail on a high or critical one. A merge SHALL NOT require this check. GitHub's Dependabot alerts, turned on in the repository settings, SHALL report advisories that are published later. A fix SHALL land in its own pull request, not mixed with feature work.

#### Scenario: A pull request brings in a package with a known fault

- **WHEN** the lockfile of a pull request holds a package with a high or critical advisory
- **THEN** the `audit` check fails and its log names the package and the advisory

#### Scenario: A pull request leaves the packages alone

- **WHEN** a pull request changes none of `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml` and the audit workflow itself
- **THEN** the audit does not run

#### Scenario: An advisory is published for an installed package

- **WHEN** an advisory appears for a package that is already in `main`
- **THEN** GitHub lists a Dependabot alert for it

### Requirement: New packages are looked at by a person

The description of a pull request that brings a new package into `pnpm-lock.yaml` SHALL say, for each one, who publishes it, how many downloads it has and what it does here. This holds for packages that come in through another package too.

#### Scenario: A pull request adds a package

- **WHEN** `pnpm-lock.yaml` gets a package name that `main` does not have
- **THEN** the description of the pull request answers the three questions about it before the merge
