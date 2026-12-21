Everything else in this capability is archived and lives in `openspec/specs/call-session/spec.md`. What follows is still open: the container.

## ADDED Requirements

### Requirement: The browser sandbox stays on

The server MUST launch Chromium with its sandbox enabled, in the container as well, and MUST NOT pass `--no-sandbox`.

#### Scenario: Container start

- **WHEN** the server runs in the Docker image as the non-root user
- **THEN** Chromium starts with the sandbox, and the live check passes inside the container
