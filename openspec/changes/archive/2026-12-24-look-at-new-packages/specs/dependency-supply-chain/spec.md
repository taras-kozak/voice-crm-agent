## ADDED Requirements

### Requirement: New packages are looked at by a person

The description of a pull request that brings a new package into `pnpm-lock.yaml` SHALL say, for each one, who publishes it, how many downloads it has and what it does here. This holds for packages that come in through another package too.

#### Scenario: A pull request adds a package

- **WHEN** `pnpm-lock.yaml` gets a package name that `main` does not have
- **THEN** the description of the pull request answers the three questions about it before the merge
