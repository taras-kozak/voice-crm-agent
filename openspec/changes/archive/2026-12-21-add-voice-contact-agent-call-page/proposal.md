## Why

Slice 3 of `add-voice-contact-agent`, the plan for the voice-driven agent that creates a contact in EspoCRM's public demo. The browser driver and the call server are archived as `2026-12-21-add-voice-contact-agent-crm-driver` and `2026-12-21-add-voice-contact-agent-call-server`. This slice records the page a reviewer opens. With it a person can open the link, start a call, watch the real CRM on screen and type to the placeholder agent. The agent loop, speech and the deployment stay open in `add-voice-contact-agent`.

## What Changes

- `public/index.html` and `public/styles.css`: the CRM view on the left, the transcript on the right, the controls at the bottom; Start call with the notice about the public CRM, audio and invented details.
- `src/client/`: the page's code in plain TypeScript. The access code is taken from the link's fragment, removed from the address bar and kept in memory. The server's refusals are told in plain words; a spent budget shows the link to the recorded video. A password field takes the visitor's own Claude key, in no storage, and is emptied when the call starts. Frames are drawn from object URLs that are revoked after use, and each one is confirmed to the server. Every transcript line is inserted as text. Typed text, Interrupt (button and Escape) and End call work; the microphone control is present and off until the voice slice.
- The server tells the page when the call listens (`call_open`, after `call_started`): the page enables typing and Interrupt only then, and turns them off at `call_ending`, before the agent's goodbye. A frame acknowledged while the call is still starting counts, so the screen does not stall on its first frame.
- `build:client` bundles the page with esbuild into `public/build/`; `dev` and `start` build it first; `typecheck` also checks the page code against the DOM types.
- Tests in `src/page-tests/`: the built page opened in Chromium against the real server, with the CRM browser and the agent faked at the edge.

## Capabilities

### New Capabilities

- `voice-interface`: the page layout, the start of a call, the access code, the key field, typed text and the transcript. Speech recognition, synthesis, barge-in and the echo guard are added by the voice slice.

### Modified Capabilities

- `call-session`: `call_open` and `call_ending` tell the page when its messages are routed; a frame acknowledged before the call is open counts.

## Impact

- New code: `public/`, `src/client/`, `src/page-tests/`, `src/server/start-call-limits.ts` (the `start_call` rules the page and the schema share).
- Changed: `src/server/session.ts` and `src/server/protocol.ts` (`call_open`, `call_ending`, the early frame acknowledgement).
- `esbuild` gets its first user; `knip.json` has nothing left to ignore.
- The test suite now opens Chromium for the page tests, so `playwright install chromium` is needed once before `pnpm test`.
- External systems: none new.
