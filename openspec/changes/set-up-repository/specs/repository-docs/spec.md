## ADDED Requirements

### Requirement: README explains how to run and how it works

`README.md` SHALL be written in English for reviewers and SHALL cover: what the demo does, prerequisites, setup and run commands, configuration through `.env`, how the system works, the main technical choices and why, and known limitations. Sections about the agent MAY start as placeholders and SHALL be completed by the agent change.

#### Scenario: A reviewer clones the repository

- **WHEN** a reviewer follows the README from a fresh clone
- **THEN** they can install dependencies and run every check without reading other files

### Requirement: Agent instructions live in the repository

`CLAUDE.md` SHALL state the rules an AI coding agent follows in this repository: the commands to run, the supply-chain rules, commit and pull request conventions, and the checks to run before declaring work done.

#### Scenario: An AI agent adds a dependency

- **WHEN** an agent working in the repository needs a new package
- **THEN** `CLAUDE.md` tells it to use pnpm with an exact version at least 3 days old and not to loosen the policy

### Requirement: Configuration is documented without secrets

`.env.example` SHALL list every environment variable the app reads, with a comment and a safe placeholder, and SHALL contain no real secret. Real `.env` files SHALL stay ignored by Git.

#### Scenario: A new environment variable is introduced

- **WHEN** code starts reading a new environment variable
- **THEN** the same change adds it to `.env.example`

### Requirement: Shared editor and contribution conventions

The repository SHALL include `.editorconfig` (UTF-8, LF, final newline, 2-space indent), a pull request template with What, Why and How it was checked sections, and a `LICENSE` file.

#### Scenario: A contributor opens a pull request

- **WHEN** a pull request is created on GitHub
- **THEN** its description starts from the template
