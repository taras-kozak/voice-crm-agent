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

#### Scenario: CodeRabbit reviews a pull request

- **WHEN** CodeRabbit loads its code guidelines
- **THEN** the path `docs/definition-of-done.md` that `.coderabbit.yaml` names exists

### Requirement: Configuration is documented without secrets

`.env.example` SHALL list every environment variable the app reads, with a comment and a safe placeholder, and SHALL contain no real secret. Real `.env` files SHALL stay ignored by Git.

#### Scenario: The environment variables are compared with the example

- **WHEN** the environment variables that the code reads are listed
- **THEN** each one appears in `.env.example`

### Requirement: Trials are written down

`docs/what-we-tried.md` SHALL list the trials made against real services: the date, the question, what happened, what was done about it, and when it is worth trying again. A trial that led to no change SHALL be listed too, and one made with fakes only SHALL say so. The file SHALL NOT contain keys or details of real contacts.

#### Scenario: An idea that was tried before

- **WHEN** someone considers an idea that was tried against a real service
- **THEN** the file tells them the result and whether it is worth trying again

### Requirement: Decisions are written down with their reasons

`docs/decisions.md` SHALL list the decisions that had an alternative: what was decided, why, and what was turned down, with a link to the plan where there is one. A decision that replaced an earlier one SHALL say what changed and why. Where no reason was recorded, the entry SHALL say so. The file SHALL NOT contain keys, details of real contacts or a security fault that is still to be fixed. A security risk that was accepted MAY be in it, together with what limits it.

#### Scenario: A reader asks why something is the way it is

- **WHEN** a reader looks up a decision, also one that was reversed later
- **THEN** the file tells them what holds now, the reason, and what was turned down

### Requirement: The demo has a link that outlives its machine

The README SHALL give a link to the demo that does not hold the machine's address. The link SHALL lead to the machine named in `DEMO_HOST`. Pointing it to another machine SHALL need no change to a file.

#### Scenario: The demo moves to another machine

- **WHEN** `DEMO_HOST` names the new machine and the `Link` workflow is run
- **THEN** the link that was sent out before opens the demo on the new machine

### Requirement: Pull requests start from a template

`.github/pull_request_template.md` SHALL have the headings that `.coderabbit.yaml` reads, What Changed, Why This Change and How to Test, and a checklist with a line for new packages.

#### Scenario: A contributor opens a pull request

- **WHEN** a pull request is created on GitHub in the browser
- **THEN** its description starts from the template

### Requirement: One call is described step by step

`docs/one-call.md` SHALL follow one call through the code in the order in which it happens, from the start of the server to the end of the call. Each step SHALL name the file and the function where it is. The README SHALL link to it.

#### Scenario: Somebody reads the code for the first time

- **WHEN** a reader wants to know what happens after the user says something
- **THEN** the document names each file and function on the way, in order, up to the agent's answer

### Requirement: The evals are written down and can be rerun

The README SHALL say what the evals measure, how to run them, that a run costs tokens and needs a key, and that a run is a sample of a model that moves. It SHALL name the run file a stated rate came from. Where a number was measured by hand on the hosted demo, the README SHALL keep it and say where it came from, beside any number the evals produce. `docs/decisions.md` SHALL record why the evals are not the tests and why the scripted model is not a gate.

#### Scenario: A reader who wants to rerun a number

- **WHEN** the README states a rate from the evals of how often the agent saves before the caller agrees
- **THEN** it names the file under `docs/evals/runs/` that holds that number, and the command that produces it

#### Scenario: Two numbers from two places

- **WHEN** the README states a rate measured by hand on the hosted demo and a rate from a run on the in-memory CRM
- **THEN** it says which is which, so the two are not read as one measurement

#### Scenario: A reader who takes one run for the truth

- **WHEN** the README describes a run
- **THEN** it says that the number is a sample of a model that moves, and names the model, the commit and the number of plays the file records
