# repository-docs Specification

## Purpose

The documents a reviewer or contributor needs to run and work in the repository.

## Requirements

### Requirement: README explains how to run and how it works

`README.md` SHALL be written in English for reviewers and SHALL cover: what the demo does, prerequisites, setup and run commands, configuration through `.env`, how the system works, the main technical choices and why, and known limitations. Sections about the agent MAY start as placeholders and SHALL be completed by the agent change.

#### Scenario: A reviewer clones the repository

- **WHEN** a reviewer follows the README from a fresh clone
- **THEN** they can install dependencies and run every check without reading other files

### Requirement: The definition of done is written down

`docs/definition-of-done.md` SHALL list what a pull request needs before merge: the checks that pass, tests for new behaviour, updated documents and `.env.example`, and how an exception is recorded in the pull request description. `.coderabbit.yaml` SHALL reference this file in its knowledge base.

#### Scenario: CodeRabbit reviews a pull request that changes `src/`

- **WHEN** CodeRabbit loads its code guidelines
- **THEN** the path `docs/definition-of-done.md` that `.coderabbit.yaml` names exists

### Requirement: Configuration is documented without secrets

`.env.example` SHALL list every environment variable the app reads, with a comment and a safe placeholder, and SHALL contain no real secret. Real `.env` files SHALL stay ignored by Git.

#### Scenario: The environment variables are compared with the example

- **WHEN** the environment variables that the code reads are listed
- **THEN** each one appears in `.env.example`
