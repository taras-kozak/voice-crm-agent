## ADDED Requirements

### Requirement: Agent instructions live in the repository

`CLAUDE.md` SHALL state the rules an AI coding agent follows in this repository: the commands to run, the supply-chain rules, commit and pull request conventions, the configuration rules (`.env.example`, live checks in separate scripts), and the checks to run before declaring work done.

#### Scenario: An AI agent reads the dependency rules

- **WHEN** `CLAUDE.md` is read
- **THEN** it says to add packages with pnpm at an exact version at least 3 days old, from the registry, and not to loosen the policy

### Requirement: Shared editor and contribution conventions

The repository SHALL include `.editorconfig` (UTF-8, LF, final newline, 2-space indent), a `LICENSE` file, and a matching `license` field in `package.json`.

#### Scenario: A contributor opens a file in an editor

- **WHEN** the editor reads `.editorconfig`
- **THEN** it saves the file as UTF-8 with LF line ends, a final newline and an indent of 2 spaces
