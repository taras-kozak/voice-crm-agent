## ADDED Requirements

### Requirement: One call is described step by step

`docs/one-call.md` SHALL follow one call through the code in the order in which it happens, from the start of the server to the end of the call. Each step SHALL name the file and the function where it is. The README SHALL link to it.

#### Scenario: Somebody reads the code for the first time

- **WHEN** a reader wants to know what happens after the user says something
- **THEN** the document names each file and function on the way, in order, up to the agent's answer
