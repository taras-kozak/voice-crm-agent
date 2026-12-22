## Why

Status: the voice spike page, the browser driver, the call server and its page are built. The driver is archived as `2026-12-21-add-voice-contact-agent-crm-driver`, the call server as `2026-12-21-add-voice-contact-agent-call-server`, the page without speech as `2026-12-21-add-voice-contact-agent-call-page`. The agent's tool schemas, read-back sentence and Save check are archived as `2026-12-21-add-voice-contact-agent-agent-tools`. The agent loop is archived as `2026-12-21-add-voice-contact-agent-agent-loop`. The agent check is archived as `2026-12-21-add-voice-contact-agent-agent-check`; its first run with a Claude credential is open. Speech output is archived as `2026-12-21-add-voice-contact-agent-voice-speech`, speech recognition with barge-in and the echo guard as `2026-12-21-add-voice-contact-agent-voice-recognition`. The container and the deploy from GitHub are archived as `2026-12-21-add-voice-contact-agent-deploy`. The runs by voice (tasks 1.2 to 1.4 and 5.7), the video and the first deploy with the maintainer's secrets are open.

The repository exists to answer one request: build a small voice-driven agent that operates EspoCRM's public demo through the browser and completes one workflow end to end. The setup work (supply chain, checks, hooks, CI) is in place or planned. When this change began, nothing talked, listened or touched the CRM. The voice spike page now speaks and listens, and the browser driver and its live check touch the CRM, but the agent itself cannot yet speak or listen. This change builds the agent itself.

The reviewers will judge it in three ways, and each one shapes the design:

1. They talk to it and watch it navigate the CRM while it speaks. The screen and the voice must move together.
2. They give contact details and then open the saved record. What the agent says it saved must be what EspoCRM stored.
3. They interrupt it: correct a name before Save, or ask a question halfway. The agent must stop speaking at once, take the correction, ask when something is unclear, and explain accurately what it has and has not done.

## What Changes

- A voice spike first: a throwaway page that measures echo, speech progress events and recognition restarts in Chrome, so the choice of browser speech is checked before the rest is built on it.
- A web page with three areas: the live CRM view on the left, the conversation transcript on the right, and the call controls at the bottom (microphone, text input, Interrupt, End call).
- A server that opens a real Chromium per call with Playwright, logs into the EspoCRM demo, and streams the browser screen to the page while the agent works.
- A browser driver for the "create a contact" workflow: open Contacts, start a new contact, fill name, account, email, phone, address and description, pick an existing account from the autocomplete, save, read the stored record back through EspoCRM's REST API and compare it with the form. Filling a field replaces its value, so a correction works on a filled form. A visible cursor and highlight show where it acts.
- An agent built on the Claude API (`claude-opus-5-5`, effort `low`) with a streaming tool loop. Each action tool carries the sentence the agent says while the action runs, and the next action waits for that sentence, so the voice narrates what the screen shows. Time to the first spoken sentence is logged per turn against a 2-second target.
- Voice in the browser: speech recognition for the user, speech synthesis for the agent. The agent's speech stops locally the moment the user starts talking. Typing works as a fallback.
- Interruption handling: an interrupted reply is dropped from the history and replaced by a note of what the user actually heard and which actions ran; actions not started are reported as not executed. Anything the user says during a turn counts, also while the agent types in silence; an interruption that brings no words ends in a short question, not in silence; one that arrives before the Save click cancels the save.
- A Save gate in code: the agent can save only after the user heard a read-back built from the form as it is now, and then confirmed in their own words, in their latest message, with a plain yes and nothing that refuses, delays, corrects or asks.
- A local server that is still guarded: it listens on `127.0.0.1` by default and runs on the credential of whoever starts it, with an `Origin` check, message size limits, caps per call, a daily token budget, CRM text passed to the model as data, record ids checked before navigation, and Chromium's sandbox left on.
- A link for the reviewers: the hosted page starts a call only with the access code carried in the link. The maintainer's Claude credits are for the maintainer's own testing and stop at a daily token budget; a reviewer who wants to talk to the agent can enter their own Claude key, which is used for that call only and stored nowhere. When the budget is spent, the page also shows a recorded video.
- Offline tests that drive the server and the agent the way the page does, with the model and the CRM faked at the edge, for the loop, the gate, the interruption bookkeeping and the limits; unit tests for the pure parts such as the echo guard; and a separate live check against the demo that cleans up after itself.
- README sections on architecture, decisions and limitations, a Dockerfile, a hosted HTTPS link with the access code, and a recorded video of the three reviewer scenarios.

## Capabilities

### New Capabilities

- `crm-browser-driver`: drives the EspoCRM demo in Chromium for the create-contact workflow, shows a visible cursor, and verifies every action and the saved record. (Done: archived as `2026-12-21-add-voice-contact-agent-crm-driver`.)
- `call-session`: the HTTP and WebSocket server, one isolated browser per call, the live screen stream, configuration, the checks on who may connect and what they may send, and limits on sessions and cost. (Built: archived as `2026-12-21-add-voice-contact-agent-call-server`, with the turn cap and the budget count in `2026-12-21-add-voice-contact-agent-agent-loop` and the sandbox in the container in `2026-12-21-add-voice-contact-agent-deploy`.)
- `contact-agent`: the Claude tool loop, the tools, the read-back and the Save confirmation gate, interruption bookkeeping, clarification, CRM text handled as data, response-time measurement and an accurate account of what was done.
- `voice-interface`: the page layout, speech recognition and synthesis, barge-in, speech progress reports, the echo guard, the notice before a call, the text fallback and the transcript. (The page, the access code, the key field, the text fallback and the transcript are built and archived as `2026-12-21-add-voice-contact-agent-call-page`; speech is open.)

### Modified Capabilities

None. The capabilities from `set-up-repository` (supply chain, checks, hooks, CI, documents) keep their requirements; this change only adds code that runs under them.

## Impact

- New code in `src/server/` (`crm/`, `agent/`, session and streaming), `src/client/` (page, voice) and `scripts/` (voice spike, live check, agent check).
- Uses the dependencies already declared in `package.json`: `@anthropic-ai/sdk`, `playwright`, `ws`, `zod`, and for development `esbuild` and `vitest` (`dotenv` and `tsx` were removed in the driver slice). No new dependency is planned. Chromium is downloaded with `playwright install chromium`, outside `pnpm install`.
- New environment variables in `.env.example`: the Anthropic credentials, model and effort, the EspoCRM URL, host, port, allowed origins, access code, video address, and the limits on sessions and daily tokens.
- External systems: the Claude API (paid per token) and the shared public EspoCRM demo, which other people use, read and write, and which may reset its data; and a free Oracle Cloud machine for the reviewers' link, with Caddy in front for HTTPS and deploys from GitHub Actions on every push to `main`.
- Browser support: speech recognition through the Web Speech API works in Chrome and Edge. A browser without it gets the text input only; Safari has its own, which was not tried.
