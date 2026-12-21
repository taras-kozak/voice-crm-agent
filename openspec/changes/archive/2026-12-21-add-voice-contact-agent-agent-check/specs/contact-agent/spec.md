## ADDED Requirements

### Requirement: Measured response time

The agent SHALL log, for every turn that is not cut off by an interruption, the time from the server receiving the user's words to the start of the first request, to the first sentence sent for speech, and to the end of the turn. The target is a median of 2 seconds or less from the server receiving the user's words to the first sentence sent for speech; the time speech recognition takes before that is not part of it.

#### Scenario: Timing in the agent check

- **WHEN** `pnpm check:agent` finishes
- **THEN** it prints the three timings for each turn and their medians, and says whether the 2-second target was met
