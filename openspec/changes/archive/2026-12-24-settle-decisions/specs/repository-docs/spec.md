## MODIFIED Requirements

### Requirement: Decisions are written down with their reasons

`docs/decisions.md` SHALL list the decisions that had an alternative: what was decided, why, and what was turned down, with a link to the plan where there is one. A decision that replaced an earlier one SHALL say what changed and why. Where no reason was recorded, the entry SHALL say so. The file SHALL NOT contain keys, details of real contacts or a security fault that is still to be fixed. A security risk that was accepted MAY be in it, together with what limits it.

#### Scenario: A reader asks why something is the way it is

- **WHEN** a reader looks up a decision, also one that was reversed later
- **THEN** the file tells them what holds now, the reason, and what was turned down
