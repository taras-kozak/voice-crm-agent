## ADDED Requirements

### Requirement: Known vulnerabilities are surfaced

The repository SHALL surface known vulnerabilities on every push (`pnpm audit --audit-level high`, informational) and through GitHub's Dependabot alerts, which are turned on in the repository settings. A fix SHALL land in its own pull request, not mixed with feature work.

#### Scenario: An advisory is published for an installed package

- **WHEN** an installed package has a known high or critical advisory
- **THEN** the pre-push output shows it, and GitHub lists a Dependabot alert for it

### Requirement: Dependency updates respect the release-age rule

Dependabot SHALL propose version updates for npm packages and GitHub Actions weekly, grouped, and only for versions at least 3 days old (`cooldown.default-days: 3`). The cooldown does not apply to Dependabot security updates: when one proposes a version younger than 3 days, its CI install fails, and the maintainer SHALL either re-run CI once the version is 3 days old or add a `minimumReleaseAgeExclude` entry for that exact version with a comment, removed once the version is 3 days old.

#### Scenario: The Dependabot config is inspected

- **WHEN** `.github/dependabot.yml` is read
- **THEN** both the `npm` and `github-actions` ecosystems have a weekly schedule, one group for all updates, and `cooldown.default-days: 3`

#### Scenario: A security update proposes a version younger than 3 days

- **WHEN** a Dependabot security update proposes a version published less than 3 days ago
- **THEN** the CI install fails with `ERR_PNPM_MINIMUM_RELEASE_AGE_VIOLATION` and the pull request is not merged until the version is 3 days old or excluded as above
