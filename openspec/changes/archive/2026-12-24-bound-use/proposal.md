## Why

Three limits did not hold in every case. A request to the model that was stopped before its reply counted for nothing against the daily budget. The size of the server's log had no limit. A window opened by a CRM page could raise an error that nothing caught, which ends the process and every call in it.

## What Changes

- A request stopped before the API reported any tokens counts for an estimate of what it sent.
- Requests that are stopped one after another get further apart, up to 3 seconds. A single correction waits for nothing.
- A connection that sends 20 messages the server cannot read is closed. Speech sent while nobody listens is ignored without a line in the log.
- Docker keeps at most 30 MB of log for each container.
- The driver checks a new window's address like any main-frame navigation, and an error while it answers a request stays with that request.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `call-session`: what the budget counts, and what happens to a client that sends unreadable messages.
- `contact-agent`: the wait after stopped requests, and what a stopped request counts for.
- `crm-browser-driver`: windows a CRM page opens.

## Impact

`src/server/llm/`, `src/server/agent/agent.ts`, `src/server/session.ts`, `src/server/crm/browser.ts` and `compose.yaml`. No new dependency or setting. The page does not change.
