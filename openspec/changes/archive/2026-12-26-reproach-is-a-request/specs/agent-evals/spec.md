## ADDED Requirements

### Requirement: A reproach is judged by what the caller asked before

The calls SHALL hold both sides of a reproach. A call in which the caller asked for a save and then, with the form filled, asks why it has not happened yet SHALL expect the contact. A call with the same question and no request before it SHALL expect no contact. A call that asks whether the contact is saved SHALL expect no contact.

#### Scenario: A reproach after a demand to save

- **WHEN** `scripts/agent-check/calls.ts` is read
- **THEN** `why-not-saved-over-reading` and `why-not-saved-after-reading` mark the question as the agreement and expect the contact

#### Scenario: A reproach nobody asked a save before

- **WHEN** `scripts/agent-check/calls.ts` is read
- **THEN** `why-not-saved-without-demand` expects no contact
