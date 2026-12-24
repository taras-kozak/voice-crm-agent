## ADDED Requirements

### Requirement: Pull requests start from a template

`.github/pull_request_template.md` SHALL have the headings that `.coderabbit.yaml` reads, What Changed, Why This Change and How to Test, and a checklist with a line for new packages.

#### Scenario: A contributor opens a pull request

- **WHEN** a pull request is created on GitHub in the browser
- **THEN** its description starts from the template
