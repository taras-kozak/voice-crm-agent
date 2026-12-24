## Why

`agent.ts` is the longest file of the server, and a reader gets lost in it. Whether a save may run was decided in three places: `checkSave` in `save-gate.ts`, a flag beside it in the agent, and a record that the agent filled in field by field from seven places. The agent's texts and lists of tools stood between its types and its class.

## What Changes

- `SaveGate` in `save-gate.ts` is a class that holds all it needs. The agent tells it what happened (`userSaid`, `agentSaid`, `formChanged`, `userKnowsForm`, `asked`, `userStopped`, `consentUsed`), and `check` gives the answer, with one "yes" for one try as the fifth and last rule.
- `agent/notes.ts` holds what the server tells the model beside the user's words, `agent/sentences.ts` what the agent says in the server's own words.
- The lists of tools that change the form or end with a question are in `tools.ts`, next to the tools.

What the agent says and does stays the same, so no requirement changes. The integration tests of the agent pass without a change to what they check.

The rule after a save that nothing confirmed stays in the agent: it is about that save, not about what the user said.

Rejected: splitting the class of the agent itself. Its parts share the phase of the call, and each part would have to ask the others for it.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

None.

## Impact

`src/server/agent/` only.
