## ADDED Requirements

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
