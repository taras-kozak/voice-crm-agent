Everything else in this capability is archived and lives in `openspec/specs/call-session/spec.md`. What follows is still open: a clicked save that outlives its call.

## ADDED Requirements

### Requirement: A clicked save finishes after the call ends

When a call ends for any reason after Save was clicked, a disconnect of the page included, the server SHALL let that save report its outcome, for up to the action timeout, before it closes the call's browser context and frees the call's place, and SHALL log the outcome without the contact's details. This is the one exception to closing the context when the call ends.

#### Scenario: Disconnect after the Save click

- **WHEN** the page disconnects after Save was clicked and before the stored record was read back
- **THEN** the server closes the browser only after the save reported its outcome or the action timeout passed, and the log holds that outcome without the contact's details
