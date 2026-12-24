## ADDED Requirements

### Requirement: A version that does not work does not take the demo down

Before it replaces the running containers, the deploy SHALL check the new images: the server's settings can be read, Chromium starts with its sandbox, and Caddy can read its configuration. When a check fails, the deploy SHALL fail and leave the running version as it is. When the new server does not become healthy, the deploy SHALL start the last healthy version again, and SHALL fail. A connection that is lost while the containers are replaced SHALL NOT stop the deploy, nor the return to the last healthy version.

#### Scenario: Chromium does not start in the new image

- **WHEN** the new image is built and Chromium does not start in it
- **THEN** the deploy fails and the running containers are not replaced

#### Scenario: The new server does not become healthy

- **WHEN** the containers were replaced and Docker reports the new server unhealthy, or it is not healthy after 5 minutes
- **THEN** the last healthy version is built and started again with its own settings, and the deploy fails

#### Scenario: Caddy cannot read its configuration

- **WHEN** the new Caddy image is built and refuses the Caddyfile
- **THEN** the deploy fails and the running containers are not replaced

#### Scenario: The connection is lost while the containers are replaced

- **WHEN** GitHub's connection to the machine ends after the old containers were stopped
- **THEN** the machine finishes the deploy, or starts the last healthy version again

#### Scenario: The first deploy on a machine fails

- **WHEN** the new server does not become healthy and the machine has no earlier version
- **THEN** the deploy fails and says that there is none
