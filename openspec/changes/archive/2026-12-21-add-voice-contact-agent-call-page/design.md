## Context

Slice 3 of `add-voice-contact-agent`: the page without speech. The server it talks to is slice 2, archived as `2026-12-21-add-voice-contact-agent-call-server`. The agent loop, speech and the deployment stay open in `add-voice-contact-agent`.

What was checked while building it, in a run against the real demo: two pages started two calls and each showed its own CRM screen; closing one page closed its call; a socket from another origin was refused with 403; the link without the code got the plain message; markup typed into the text input stayed text in the transcript.

## Decisions

### Client: plain TypeScript bundled by esbuild

`src/client/` is a single page in plain TypeScript and CSS, bundled by esbuild into `public/build/`. The UI is three regions and four controls; a framework adds nothing that pays for itself here.
Alternative: React with Vite. Rejected: more dependencies under the supply-chain policy for a page this small.

The page code has its own `tsconfig.json` with the DOM types; the server's has none, so a `document` in server code does not compile. Element ids live in one file (`src/client/locators.ts`) that the page and its tests share.

### The code and the key never rest anywhere

The access code is read from the fragment once, and the fragment is removed with `history.replaceState`, so the code is not in the address bar, the history entry or a copied link. The browser's history list may still hold the link as it was opened, and a reload starts without the code: the page asks for the full link again rather than store it. The visitor's key lives in the password field and in the one `start_call` message; the page empties the field when the call starts or the field is closed. Neither value is written to local storage or session storage, and the page's policy allows connections to its own origin only.

### Speech is a seam

Sentences from the agent go through a `Speaker` interface. This slice ships a silent one that reports every sentence as spoken to its end, so the server's wait for `speech_done` already works; the voice slice replaces it with speech synthesis without touching the rest of the page.

### Testing

`docs/testing.md` holds the approach. `src/page-tests/call-page.integration.spec.ts` builds the page with esbuild, opens it in Chromium against the real server on a free port, and acts as a person does: clicks, keys, typed text. Passed in at the edge of the server: the fake CRM call and a recording agent. The suite covers what only a browser can show: the address bar and storage after the link is read, the layout without scrolling, text that stays text, Tab order.

## Risks / Trade-offs

- The page tests open Chromium, so the suite needs `playwright install chromium` once and takes about two seconds longer. Accepted: they cover the requirements a WebSocket client cannot see.
- The microphone control is off in this slice, with a line that says voice is not connected yet.
