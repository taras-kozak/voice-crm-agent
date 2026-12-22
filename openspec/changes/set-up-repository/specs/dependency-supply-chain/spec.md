## ADDED Requirements

### Requirement: Known vulnerabilities are surfaced

The repository SHALL surface known vulnerabilities on every push (`pnpm audit --audit-level high`, informational) and through GitHub's Dependabot alerts, which are turned on in the repository settings. A fix SHALL land in its own pull request, not mixed with feature work.

#### Scenario: An advisory is published for an installed package

- **WHEN** an installed package has a known high or critical advisory
- **THEN** the pre-push output shows it, and GitHub lists a Dependabot alert for it
