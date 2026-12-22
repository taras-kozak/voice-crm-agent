# Voice CRM agent

A voice-driven agent that creates a contact in [EspoCRM's public demo](https://demo.us.espocrm.com/),
in a real browser that you watch while it speaks. You tell it who the contact is; it opens the
form, fills it in, reads the details back, and saves only after you say yes. You can talk over
it at any moment: it stops, takes the correction, and tells you what it has and has not done.

One workflow, end to end: **create a contact**.

## Try it

### The hosted demo

The link comes with the submission and carries an access code: `https://<host>/#code=<code>`.
Without the code the server starts nothing.

1. Open the link in **Chrome or Edge** (other browsers have no speech recognition; typing still
   works there). Headphones help: on speakers the microphone hears the agent too.
2. Press **Start call** and allow the microphone.
3. Say who the contact is. Use **invented details only**: the CRM is a public demo that anyone
   can read, and speech recognition sends your audio to the browser's vendor.

If the server has no Claude credential of its own, or its daily budget is spent, the page asks
for **your own Claude API key**. That key is sent once, over HTTPS, used for that one call, kept
in memory until the call ends, and never written to a log, a file or the page. Make a key for
this trial, give it a spending limit, and revoke it afterwards. When the daily
budget is spent, the page also links a recorded video of the scenarios below, if the server has
one configured (`VIDEO_URL`).

### On your machine

Needs Node 26.15.1 and pnpm 12.29.0.

```sh
pnpm install
pnpm exec playwright install chromium
pnpm start
```

Then open <http://127.0.0.1:3000>. The server needs a Claude credential, given in one of three
ways: `ant auth login` on the same machine, `ANTHROPIC_API_KEY` in `.env` (copy `.env.example`),
or a key typed into the page. Everything else has a default; `.env.example` lists every setting.
Run it as a normal user, not as root: Chromium's sandbox stays on, and on Linux Chromium refuses to
start as root with it, so no call would open.

### What to try

- **Watch it work.** "Create a contact: Anna Kovalenko, anna@example.com, she works at …" The
  browser on the left moves while the agent says what it is doing.
- **Check what it saved.** After the save the browser shows the stored record, and the agent
  reports what EspoCRM returned: the driver reads the record back through the REST API and
  compares it with the form, field by field.
- **Interrupt it.** Correct a name while it reads the details back, or ask a question halfway.
  Interrupt by voice, with the Interrupt button, or with Escape.

### What a call costs

Not measured yet. `pnpm check:agent` runs three typed conversations with the real model, two
in the real CRM and one in an in-memory CRM that holds an account named like an instruction. It
prints the tokens they used and the server's response time: from receiving the text to sending
the first sentence, without speech recognition or the start of the voice. It needs a Claude
credential, and its numbers belong here once it has run.

## Architecture

```
Browser page ──WebSocket──► Node server ──Playwright──► Chromium ──► EspoCRM demo
  mic, speech,   ◄─ frames,      session, agent loop,      (one context
  transcript        speech,      driver                     per call)
                    events   ──HTTPS──► Claude API
```

- **The page** (`src/client/`, plain TypeScript bundled by esbuild) does the listening and the
  speaking with the browser's own speech recognition and synthesis. It shows the CRM on the
  left, the transcript on the right, and the call controls below.
- **The server** (`src/server/`, Node running TypeScript directly) opens one Chromium context
  per call, logs in to the demo, and streams the browser's screen to the page as JPEG frames
  over the same WebSocket that carries the conversation.
- **The driver** (`src/server/crm/`) is one function per CRM action. Each checks the page it is
  on, acts through EspoCRM's own attributes, and reports what the page shows afterwards. Save
  reads the stored record back through EspoCRM's REST API and compares it with the form.
- **The agent** (`src/server/agent/`) is a streaming tool loop on the Claude Messages API
  (`claude-opus-5-5`, effort `low`). Its tools are the driver's actions.

## Decisions

- **The voice narrates the screen.** Every action tool carries a `say` sentence. The sentence is
  spoken when the action starts, and the next action waits for it, so what you hear is what you
  see. Text a model writes between tool calls cannot be used for this: on this model it comes
  back as thinking, not as text.
- **Save is decided in code, not by the model.** `save_contact` runs only if the user heard a
  read-back built from the form as it is now, and then agreed, in their latest message, with a
  plain yes that is not a question and holds no correction. The server itself asks "Shall I save
  it?" after the read-back, and a bare "yes" counts only as the answer to that question; after
  anything else the agent asked, the user has to say "save it". A refusal goes back to the model
  as an error, and the agent asks again. A refused save is cheap; a wrong one is not.
- **An interruption is honest.** The page stops the voice at once and reports how much of the
  sentence was spoken. The agent's history only grows: a note records what the user actually
  heard and which actions ran, so the next turn does not assume a question that never left the
  speakers.
- **The agent's own voice is not the user.** Browser speech recognition has no echo
  cancellation. A result made mostly of the words the agent is speaking is dropped, and for one
  second after a sentence a result counts as an echo only if it repeats most of that sentence.
- **CRM text is data.** The demo is shared, and its records are written by strangers. Text read
  from the CRM reaches the model inside a marked data block, cut to length, with a fixed tool
  list and navigation limited to records the driver has seen.
- **Browser speech, not a speech service.** No extra paid service and no extra key for whoever
  runs it. The cost is the limits below; a streaming speech-to-text service is the fallback if
  browser speech cannot hold a call on speakers.
- **Local by default, and still guarded.** The server listens on `127.0.0.1`. Opening it to the
  network requires an access code. Either way it checks the `Origin` of every WebSocket, limits
  message sizes, starts a browser only on `start_call`, and caps calls: 2 at once, 2 minutes
  idle, 10 minutes and 40 turns per call, 2 million tokens a day on the server's credential.
- **The sandbox stays on.** Chromium runs as an unprivileged user with its sandbox, in the
  container too, with Playwright's seccomp profile instead of `--no-sandbox`.

The reasoning behind each, with the alternatives that were rejected, is in
`openspec/changes/` (the open plan and, under `archive/`, one folder per slice that was built).

## Limits

- **Voice needs Chrome or Edge.** Elsewhere the page falls back to typing, and to showing the
  agent's sentences without speaking them where there is no speech synthesis.
- **Headphones.** On speakers the echo guard does the work, with numbers that are defaults, not
  measurements: nobody has yet run a call by ear, with a microphone.
- **A shared public demo.** It can reset its data, change its pages or be down. Invented details
  only. `pnpm check:live` tells in under a minute whether the driver still fits the demo.
- **One workflow.** The agent creates a contact. It cannot edit one after Save: it says what was
  saved and that it cannot change it.
- **English only**, for recognition, speech and the Save check's words.
- **Response time is not measured yet.** The target is a first spoken sentence within 2 seconds
  of the user's last word; `pnpm check:agent` measures only the server's part of that, from
  the text it receives to the sentence it sends, and has not yet run with a real credential: so
  far the agent has been driven by a scripted model only. The whole time, from the last word to
  audible speech, has to be measured in a call by voice.
- **The daily budget is counted in memory**, so a restart resets it. The Claude key's own
  spending limit is the cap that does not depend on this server.

## Checks

| Command            | What it does                                                                                                              |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------- |
| `pnpm test`        | Unit and integration tests; the model and the CRM are faked at the edge                                                   |
| `pnpm check:live`  | Drives the real demo without the model: create, verify, delete                                                            |
| `pnpm check:agent` | Three typed conversations with the real model, two in the real CRM and one in an in-memory CRM; server timings and tokens |
| `pnpm typecheck`   | TypeScript, server and page                                                                                               |
| `pnpm lint`        | oxlint, type-aware                                                                                                        |
| `pnpm deps:check`  | Exact dependency versions, and no unused code or dependency (knip)                                                        |
| `pnpm format`      | oxfmt                                                                                                                     |

The integration tests drive the server through a real WebSocket and the built page in Chromium,
the way their real callers do. [docs/testing.md](docs/testing.md) says how tests are chosen here.

## Deploying

One machine, two containers (the server, and Caddy for HTTPS), updated by a GitHub Actions
workflow on every push to `main`. [docs/deploy.md](docs/deploy.md) has the details.
