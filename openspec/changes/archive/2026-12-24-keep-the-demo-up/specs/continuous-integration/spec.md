## ADDED Requirements

### Requirement: A version that does not work does not take the demo down

Before it replaces the running containers, the deploy SHALL run a check in the new image that reads the server's settings and starts Chromium with its sandbox. When the check fails, the deploy SHALL fail and leave the running version as it is. When the new server does not become healthy, the deploy SHALL start the last healthy version again, and SHALL fail.

#### Scenario: Chromium does not start in the new image

- **WHEN** the new image is built and Chromium does not start in it
- **THEN** the deploy fails and the running containers are not replaced

#### Scenario: The new server does not become healthy

- **WHEN** the containers were replaced and the new server is not healthy within 5 minutes
- **THEN** the last healthy version is built and started again with its own settings, and the deploy fails

#### Scenario: The first deploy on a machine fails

- **WHEN** the new server does not become healthy and the machine has no earlier version
- **THEN** the deploy fails and says that there is none
