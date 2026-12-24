## ADDED Requirements

### Requirement: The demo has a link that outlives its machine

The README SHALL give a link to the demo that does not hold the machine's address. The link SHALL lead to the machine named in `DEMO_HOST`. Pointing it to another machine SHALL need no change to a file.

#### Scenario: The demo moves to another machine

- **WHEN** `DEMO_HOST` names the new machine and the `Link` workflow is run
- **THEN** the link that was sent out before opens the demo on the new machine
