## Context

Slice 2 of `add-voice-contact-agent`: the server a call runs on and the screen stream. The browser driver it starts for each call is slice 1, archived as `2026-12-21-add-voice-contact-agent-crm-driver`. The page, the agent loop, speech and the deployment stay open in `add-voice-contact-agent`.

What was checked while building it:

- Chromium's headless shell sends screencast frames: a call against the real demo, opened from the page of the next slice, showed 1280 × 800 frames of the CRM.
- `ws` closes a connection that sends a frame over `maxPayload` by itself, with code 1009, before any handler sees the data.
- The policy sent with the page's files allows scripts, styles and connections from the server's own origin, and images from `blob:` for the frames.

## Decisions

### Architecture: one Node server, one page, one WebSocket per call

```
Browser page ──WebSocket──► Node server ──Playwright──► Chromium ──► EspoCRM demo
  mic, speech,   ◄─ frames,      session, agent loop,      (one context
  transcript        speech,      driver                     per call)
                    events   ──HTTPS──► Claude API
```

The page sends `start_call`, user text, interrupts, recognition activity, speech progress (`speech_done` per sentence: complete, or cut off with the spoken part) and frame acknowledgements; the server sends JPEG frames (binary), sentences to speak (each with an id), transcript events and call state (JSON). Every incoming message is parsed with a zod schema. The browser for a call starts on `start_call`, not on connect, so an idle or hostile connection costs no Chromium and no login on the demo.
Alternative: WebRTC for media. Rejected: there is no audio on the server, and one WebSocket carries frames and events with less moving parts.

### Screen: CDP screencast, not screenshots

`Page.startScreencast` through a Playwright CDP session sends a frame only when the page repaints. The page confirms each frame it shows, so a slow client drops frames instead of building a backlog. JPEG at quality about 70, viewport 1280 × 800.
Alternative: a screenshot loop. Rejected: fixed cost even when nothing changes, and higher latency. Alternative: a VNC or noVNC stream. Rejected: a desktop to run and a second protocol, for a view-only stream.

The gate between the browser and the socket (`FrameGate`) holds at most one frame: while the page has not confirmed the last one, a newer frame replaces the held one, and the confirmation sends it. A frame refused because too much still waits in the socket is offered again every 100 ms. The CDP side is acknowledged at once, so Chromium keeps producing frames and the newest state is what the page sees next.

### The order of checks on `start_call`

A call is refused as early and as cheaply as possible, and each refusal names its reason to the page and to the log, without the value that failed:

1. the access code, when one is configured (`denied`);
2. a free place under the cap (`busy`);
3. a credential: a visitor's key is checked with a free request (`key_rejected`); without a key the server's own credential is needed (`key_required`) and the day's budget must not be spent (`budget_spent`, with the video address);
4. only then `call_started`, the browser and the login to the CRM (`call_ended` with `crm_unreachable` when that fails).

So a stranger without the code costs no request to the Claude API and no Chromium, and a mistyped key fails before the login to the demo. A check gets one try of at most 10 seconds, since it holds a place under the cap. The server's own credential is looked up at start; when the API cannot be reached then, the next call without a key looks again instead of treating the server as keyless until a restart.

### Ending a call

Every ending goes through two steps. `finish(reason)` (End call, idle, duration, a lost CRM page, an agent that throws) asks the agent for its goodbye and closes the socket; the socket's `close` then closes the agent at once, waits for a start that is still opening the browser, stops the screen and closes the context together (a crashed page never answers the stop on its own), and only then frees the place under the cap. A page that does not answer the close within 5 seconds is cut off. Each step of the start checks whether the call ended meanwhile and keeps what it opened on the session first, so a page that leaves during the login or the screen start leaves nothing running. The server pings the page every 20 seconds and drops a connection that misses a pong, so a dropped network is found long before the idle limit.

### The agent behind an interface

The session talks to the agent through `CallAgent` (`start`, `userText`, `interrupt`, `activity`, `speechDone`, `end`, `close`) and gives it a context: the session id, the driver, a port to say a sentence or show an action line, the visitor's key, and a way to ask for the call to end. This slice ships a placeholder that says the call is open; the agent loop replaces it without touching the session. When a limit ends the call, the session calls `end(reason)` and waits up to 12 seconds for the spoken goodbye before it closes.

### Local by default, and still protected

Built in this slice, except the cap on turns and the count of tokens against the daily budget (agent loop), the notice on the page (next slice) and the sandbox in the container (packaging): the list below is the whole design, as the parent change states it.

Without configuration the server listens on `127.0.0.1` and needs no access code: this is the development run, on the credential of whoever starts it. `HOST` opens it to the network (the container sets `0.0.0.0`), and then the access code is required. A local server still needs guarding: any website open in the same browser can reach `ws://localhost`, and a loop that runs away spends the credential's quota. So the server has:

- an `Origin` check on the upgrade (allowed origins from the environment, the server's own by default), so no other site can open the socket from the user's browser;
- at most 500 connections at once, and a page with more than 4 MB unread cut off when there is text to send;
- a 16 KB frame limit (`maxPayload`) and a 1000-character limit on `user_text`;
- the browser started on `start_call` only, and a connection that sends none closed after 10 seconds;
- caps on concurrent calls, on turns, idle time and duration per call, and a daily token budget across all calls, because reconnecting resets the per-call limits;
- static files resolved inside `public/` only, `nosniff`, and a Content Security Policy for the page;
- Chromium's sandbox left on in the container (non-root user, no `--no-sandbox`), since the pages it renders hold text written by strangers.

Defaults in `.env.example`: 2 calls at once, 2 minutes idle, 10 minutes per call, 40 turns per call, 2 million tokens per day. The page tells the user before the call starts that the CRM is public and that speech recognition sends audio to the browser vendor, and asks for invented details only.
Limits per client address are not built: the access code decides who may call, and the budget decides how much.

### Testing

`docs/testing.md` holds the approach. `src/server/server.integration.spec.ts` starts the real server on a free port and drives it with a real WebSocket client. Passed in at the edge: a fake CRM call (the in-memory CRM and the real frame gate), the key check, a recording agent, and short timers through the configuration. Unit tests cover the pure parts with an input space: the code comparison, the places, the day's budget, the path resolution.

## Risks / Trade-offs

- The daily budget is kept in memory, so a restart resets it. The provider-side spending limit on the demo key is the second bound (parent task 6.6).
- The placeholder agent answers typed text with one sentence. It is removed by the agent slice (parent task 4.0).
