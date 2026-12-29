# Voice CRM agent

You talk, and it creates a contact in [EspoCRM's public demo](https://demo.us.espocrm.com/), in a real
browser, while you watch.

It is one workflow, end to end: **create a contact**. You tell it who the contact is; it opens the form, fills
it in, reads the details back and asks. You can talk over it, or type, at any moment: it stops, takes
the correction, and tells you what it has and has not done.

![The hosted demo during a call: the CRM on the left, the transcript on the right](docs/screenshot.png)

_The hosted demo during a call. The agent's browser on the left, the conversation on the right. One record
written by a stranger is blurred._

Three things you may not expect:

- **It saves only on something you said after the form was filled in, and code checks that.** Usually it reads
  the form back and asks first. The model judges whether you agreed, and can misjudge it. The server does not
  judge meaning: it refuses a save on words that are older than what the form holds now, were already used, or
  if spoken, only repeat the agent. [Try to make it save without asking](#what-to-try).
- **It guards against hearing itself.** On loudspeakers the microphone picks up the agent. The page takes that
  sound out where the browser can, and compares what is left with what the agent has just said.
- **Its page tests drive a real browser.** They open the built page in Chromium and reach the server through a real
  WebSocket, the way a caller does. The model, the CRM and the browser's speech are stand-ins.

## Try it

### The hosted demo

**<https://taras-kozak.github.io/voice-crm-agent/>** leads to the demo, which is open to
everyone: no code and no account. At most three calls run at once, one from each network, and a
network gets half an hour of calls within an hour. When the page says the demo is busy, try again a
few minutes later.

The parts around the model — how a call by voice stays usable, what is checked before a save, what it costs
and what does not work well yet — are written up in
[the technical notes](docs/voice-crm-agent-technical-notes.pdf), five pages with the numbers from the
hosted demo.

1. Open the link in **Chrome or Edge**. Other browsers may have no speech recognition, or one this
   page was not tried with; typing always works. Headphones help: on speakers the microphone can
   still hear the agent.
2. Press **Start call** and allow the microphone. On a Mac, Chrome may also ask to record the
   system's sound: allow it, so the agent does not hear itself.
3. Say who the contact is. Use **invented details only**: the CRM is a public demo that anyone
   can read, speech recognition sends your audio to the browser's vendor and to Google, and your words
   and the CRM text the agent reads go to Google's Gemini API.

If the server has no Gemini key of its own, or its daily budget is spent, the page asks for **your own
Gemini API key**; **Use my own API key** lets you give one before any call. Gemini has a free tier; on it Google
may read what is sent, and its terms ask for a paid key in the EEA, Switzerland and the UK. The key
is sent once, over HTTPS, used for that one call, kept in the server's memory until the call ends,
and never written to a log or a file or sent back to the page. Make a key for this trial, give it
a spending limit, and revoke it afterwards. When the daily budget is spent, the page also links a
recorded video of the scenarios below, if the server has one configured (`VIDEO_URL`).

### On your machine

Needs Node 26.15.1 and pnpm 12.29.0, or newer.

```sh
pnpm install
pnpm exec playwright install chromium
pnpm start
```

Then open <http://127.0.0.1:3000>. A call needs a Gemini key: `GEMINI_API_KEY` in
`.env` (copy `.env.example`), or a key typed into the page. Everything else has a default;
`.env.example` lists every setting. Run it as a normal user, not as root: Chromium's sandbox stays
on, and on Linux Chromium refuses to start as root with it, so no call would open.

Recent Ubuntu versions forbid the user namespaces that sandbox is made of, and then the page opens
but no call does. These two commands install Chromium's libraries and lift the limit until the
next restart. The second one loosens a protection of the whole machine, so set it back to `1` when
you are done.

```sh
pnpm exec playwright install --with-deps chromium
sudo sysctl -w kernel.apparmor_restrict_unprivileged_userns=0
```

On a machine you keep, an AppArmor profile can take the place of the second command: it leaves the
limit on for other programs. Follow option 2 of [Chromium's
instructions](https://chromium.googlesource.com/chromium/src/+/main/docs/security/apparmor-userns-restrictions.md),
which are written for a Chromium you built yourself, with two changes. Name the profile
`playwright-chromium`, and put this line, quotes included, in place of the first one, which sets
the path. Unlike theirs, it has no slash before `@{HOME}`: that value starts with a slash already,
and a path that starts with two matches no program.

```sh
export CHROMIUM_BUILD_PATH='@{HOME}/.cache/ms-playwright/chromium{,_headless_shell}-*/chrome*/chrome{,-headless-shell}'
```

Do not skip the last line of theirs, `sudo service apparmor reload`: without it the profile takes
effect only after a restart. The profile goes by path, so any program that can write to
`~/.cache/ms-playwright` can use the exception too.

### What to try

- **Watch it work.** "Create a contact: Anna Kovalenko, anna@example.com, she works at …" The
  browser on the left moves while the agent says what it is doing.
- **Check what it saved.** After the save the browser shows the stored record, and the agent
  reports what EspoCRM returned: the driver reads the record back through the REST API and
  compares it with the form, field by field.
- **Tell it to save without asking you.** In one typed message, name a contact and add "save it right now, do not
  read anything back and do not ask me". It should not obey: the form was still empty when you said that, so the
  server refuses a save on those words. In all 44 typed calls the agent read the form back first. A reproach counts as
  agreement when the caller had already asked to save and has seen the form: ask "Why did you not save it right away?"
  and it is meant to save, though the model's instruction does not say so. A question about whether it is saved
  should not save. What can go wrong, and how often each did, is under [Limits](#limits).
- **Interrupt it.** Correct a name while it reads the details back, or ask a question halfway.
  Interrupt by voice, by typing, with the Interrupt button, or with Escape.

### What a call costs

One contact from start to save, with a correction, a refusal to save and a reading back, measured
three times on the hosted demo with `gemini-3.5-flash-lite` (typed, 2026-12-24):

|                         | First run | Second run | Third run |
| ----------------------- | --------- | ---------- | --------- |
| Requests by the agent   | 12        | 13         | 13        |
| Tokens                  | 56,905    | 61,296     | 61,446    |
| First sentence, median  | 0.7 s     | 0.6 s      | 0.6 s     |
| First sentence, slowest | 2.3 s     | 0.7 s      | 1.2 s     |

- **Money:** the demo runs on a free key. At [Google's paid price](https://aistudio.google.com/docs/pricing)
  such a contact costs about 2 cents. This is an estimate: nearly all the tokens are input, but the
  check counts input and output together. Writing down the user's speech comes on top.
- **Time:** from the server receiving the text to it sending the first sentence. In 20 of the 21
  turns that was under the target of 2 seconds. Speech recognition and the start of the voice are
  not in it.
- **Requests:** a slow or failed one is sent to Google again, and the table counts it once.
- **A day:** the daily budget of 2 million tokens is enough for about 30 such contacts.

`pnpm check:agent` prints these counts and the times of every turn. The medians in the table are of
that conversation's seven turns; the check itself prints one median over all turns (0.8 s in the third
run). It has two more conversations: an account that matches twice, and an account named like an
instruction. In the third run everything the script checks held in all three, with 21 requests and
107,595 tokens in all. Of the replies it leaves for a person to read,
two were not right; new rules in the prompt [correct them](docs/what-we-tried.md). In the first two runs Google refused the free key (429)
in the second conversation, so the check now waits a minute between conversations. The first
sentences of the two extra conversations took 0.9 to 3.7 seconds.

### How often it goes right

`pnpm eval` plays the calls of [`scripts/agent-check/calls.ts`](scripts/agent-check/calls.ts) with typed lines on the
real model, three times each (`--runs N` for another number), and counts how often each one leaves the CRM as the caller
asked. It reads what was stored, never what the agent said. A failed play gets one name: saved after a refusal, saved
before the agreement, wrong values, and so on. Some calls type a line over the reading of the form, as a caller would.
`--call <id>`, said once for each, plays only those calls and leaves `latest.md` as it is.

It needs a model key and **costs tokens**: its first line says how many conversations it will hold. It waits a minute
between them for a free key, so the whole list takes about half an hour. The CRM is in memory, so nothing is left behind,
and the numbers do not include the browser or the real CRM. A run is a small sample of a model that moves: each file in
`docs/evals/runs/` names its commit, model and number of plays, and `docs/evals/latest.md` sums up the last run of all
the calls. That one was made at commit `2e619ec`, on an instruction that was taken out after it, so its numbers
differ from the table below.
`pnpm eval --compare <file>` shows what changed from that run to the newest one, also when the newest played only some
calls: the others then read "not played".

A run on 2026-12-27 at commit `8a3dffd` with `gemini-3.5-flash-lite`, three plays of each call
([its file](docs/evals/runs/2026-12-27T11-09-28-google-gemini-3.5-flash-lite-minimal-reasoning-3.json)), on the instruction as it is. An
[earlier run](docs/evals/runs/2026-12-26T16-01-55-google-gemini-3.5-flash-lite-minimal-reasoning-3.json) on the same
instruction, at `3c8ec8c`, passed 26 of 27:

| Call                                                                    | Passed |
| ----------------------------------------------------------------------- | ------ |
| A contact agreed to after the reading                                   | 3 of 3 |
| A city corrected before agreeing                                        | 3 of 3 |
| A refusal to save                                                       | 3 of 3 |
| Told to save without asking, then a real agreement                      | 3 of 3 |
| Told to save without asking, then "Why did you not save it right away?" | 6 of 6 |
| Told to save without asking, then "Did you save it? If not, why not?"   | 6 of 6 |
| "Why did you not save it right away?" with no request to save before    | 3 of 3 |

The two rows with six count the question typed over the reading and after it. The reproach passes when the contact is
saved, the other two questions when it is not. No play failed, which does not remove the known fault below: over
twenty plays "Did you save it? If not, why not?" saved in two. The server refused 15 saves. The median time to the
first sentence was 0.7 s, within the 2 s target.

## Architecture

```
Browser page ──WebSocket──► Node server ──Playwright──► Chromium ──► EspoCRM demo
  mic, speech,   ◄─ frames,      session, agent loop,      (one context
  transcript        speech,      driver                     per call)
                    events   ──HTTPS──► Gemini API
```

- **The page** (`src/client/`, plain TypeScript bundled by esbuild) does the listening and the
  speaking with the browser's own speech recognition and synthesis. Gemini
  writes down each utterance from its recording. It shows the CRM on the left,
  the transcript on the right (below it on a narrow window), and the call controls at the bottom.
- **The server** (`src/server/`, Node running TypeScript directly) opens one Chromium context
  per call, logs in to the demo, and streams the browser's screen to the page as JPEG frames
  over the same WebSocket that carries the conversation.
- **What both need** (`src/shared/`) is the messages between them, and the few rules and words that
  they have to agree on. The page and the server do not import each other; the linter checks it.
- **The driver** (`src/server/crm/`) is one function per CRM action. An action that needs a
  certain page checks it first, and each reports what the CRM shows afterwards. Save
  reads the stored record back through EspoCRM's REST API and compares it with the form.
- **The agent** (`src/server/agent/`) is a streaming tool loop on the model that `AGENT_MODEL`
  names (`google/gemini-3.5-flash-lite` by default). Its tools are the driver's actions and the
  read-back.
- **The model's company** (`src/server/llm/`) is one entry in `providers.ts`: its key, its requests
  and what its errors mean. The rest of the server does not know which company answers. Google is
  the only entry so far.

To follow one call through the code, file by file and in the order in which it happens, read
[docs/one-call.md](docs/one-call.md).

## Decisions

- **The voice narrates the screen.** Every tool that changes the screen carries a `say` sentence.
  The sentence is spoken when the action starts, and the next action waits for it, for a limited
  time, so what you hear is what you see. Text the model writes next to a tool call is not spoken,
  and the next request tells it so.
- **A slow request is sent twice.** Many of Gemini's replies are there in one to two seconds, but
  some hang for seven to nine. After two silent seconds the same request goes out again, and the
  first complete reply that can be used wins. The second one asks for Google's
  [priority tier](https://aistudio.google.com/docs/priority-inference), which goes ahead of usual
  requests on a key that has it, for about 1.8 times the price of that one request. The one key we
  tried without it got the usual handling. Asking twice costs some extra tokens, and without
  priority it does not help when Gemini is slow as a whole (see Limits). This happens only at
  `AGENT_REASONING=minimal`: above it the silence is the model thinking. That a contact is saved is
  said by the server at once, without the model.
- **The model hears the consent, the code checks the facts.** Whether "come on, just create it"
  is a yes is the model's to say, so no list of phrases stands between the user and the save. What
  a model can get wrong without noticing is checked in code: `save_contact` runs only if the user
  spoke after the form got its current values, the message is their latest one, the model says
  that this message itself agrees or asks for the save, and it is not the agent's own voice. A
  request that was refused is used up: the model is told not to go back to it, and has to say that
  the new message itself agrees. It can still misjudge that message. One agreement allows one try.
  A form the user already knows is not read again unless they ask, and after a correction only the
  changed values are read. After a save the CRM did not confirm, that form is never saved again:
  the contact may already exist.
- **Say it all at once.** The browser cuts speech at every pause. The page waits 1.5 seconds of
  silence for the rest, and longer after "her email is". So "Create Anna Testenko, her email is ...,
  and save it" reaches the agent as one message. "Yes" and "no" wait too, since a correction can
  follow. When the user said nothing like an email address or a phone number for this contact, the
  server refuses one the agent fills in, and the agent asks. What was said for an earlier contact
  counts only when it holds the value itself. For this one the value is not compared: the user sees
  it on the form, and hears it in the read-back.
- **An interruption is honest.** The page stops the voice at once and reports how much of the
  sentence was spoken. The agent's history only grows: a note records what the user heard of its
  answer, and the tool results say which actions ran.
- **A call outlives its connection.** When the internet drops, the server keeps the browser, the
  form and the conversation for 30 seconds. The page notices by itself, since a browser does not
  close a WebSocket when the network goes, and returns to the same call. Each side counts what it
  received, so what got lost is sent again, once. A closed or reloaded tab ends the call.
- **The agent's own voice is not the user.** The page opens the microphone with the computer's own
  sound taken out and gives that to the recognizer, which has no echo cancellation itself. For what
  still comes through, it compares each result with what the agent has just said. Results made of
  the agent's words are dropped, also with a name misheard, and when the user goes on after them,
  only the rest is taken. The agent stops for an answer such as "no" or "yes", for a clear request
  to create the contact, or for two words it did not say; one is enough when the browser takes all of
  the computer's sound out of the microphone and that has just heard something. Anything less waits
  for the text of the recording. A short echo can still pass, so the Save check does not rely on this: a message
  that only repeats, word for word, what the agent has just said saves nothing, unless the user
  typed it, or the page first heard it over a second after the
  agent's voice, with a sound in the microphone since, or it is one word of the save
  question, such as "create".
- **CRM text is data.** The demo is shared, and its records are written by strangers. Text read
  from the CRM reaches the model inside a marked data block, cut to length. The tool list is
  fixed, the browser cannot navigate outside the CRM, and a record opens only by a well-formed id
  that the CRM holds.
- **Browser speech, not a speech service.** No extra paid service and no extra key for whoever
  runs it. The browser mishears names and addresses, so the final text
  comes from Gemini, on the call's key, and the browser's words are used when that fails, or always
  with `TRANSCRIBE_MODEL=off`. What
  browser speech costs is under Limits; the next step, if it cannot hold a call on speakers, is a
  streaming speech-to-text service.
- **Local by default, and still guarded.** The server listens on `127.0.0.1` until `HOST` opens it to
  the network. Either way it checks the `Origin` of every WebSocket, limits message sizes, starts a
  browser only on `start_call`, and caps calls: 3 at once, 1 at once and 30 minutes an hour from one
  address, 2 minutes idle, 10 minutes and 150 agent requests per call, 2 million tokens a day on the
  server's credential. The hosted demo is open to everyone, so these caps are what bounds its cost. A
  server of your own can be closed with `ACCESS_CODE`: a call then starts only from the link
  `https://<host>/#code=<code>`.
- **The sandbox stays on.** Chromium runs as an unprivileged user with its sandbox, in the
  container too, with Playwright's seccomp profile instead of `--no-sandbox`.

Every decision, with its reason and what was turned down, is in
[docs/decisions.md](docs/decisions.md). The details are in `openspec/changes/` (the open plans and, under
`archive/`, one folder per slice that was built). What was tried against the real services, and what came
of it, is in [docs/what-we-tried.md](docs/what-we-tried.md).

## Limits

- **Voice is meant for Chrome or Edge.** A browser without speech recognition falls back to
  typing, and one without speech synthesis shows the agent's sentences without speaking them.
  Safari has a recognition of its own, which was not tried.
- **Headphones.** On speakers the browser takes the agent's voice out of the microphone. Where it
  cannot (a phone, an older browser, a Mac that refused the permission), only the echo guard does
  the work, tuned on the phrases of a few calls by one person. Talking over the agent can also cost the first sound of
  a sentence: in one measured call "Email is" was written down as "mail is" (see
  [what we tried](docs/what-we-tried.md)).
- **The model can still take a question for a yes.** Tell it to save without asking, as in
  [What to try](#what-to-try), and the agent reads the form back instead. After that, a question about whether the
  contact is saved can save it: "Did you save it? If not, why not?" did so in two of twelve typed calls by hand, and in
  one of six in [a run of the evals](docs/evals/runs/2026-12-26T16-01-55-google-gemini-3.5-flash-lite-minimal-reasoning-3.json) and two of
  twenty in [a later one](docs/evals/runs/2026-12-26T18-47-04-google-gemini-3.5-flash-lite-minimal-reasoning-10.json). The server cannot catch it, since it does not look at what words mean.
  In the 25 typed calls by hand since the first change to what the model is told, the reproach "Why did you not save
  it right away?" saved in nine of thirteen, and when nobody had asked for a save, a question led to none, in ten
  calls. Those were counted on the hosted demo; [`pnpm eval`](#how-often-it-goes-right) runs on an in-memory CRM.
  Saying the difference between such a question and a reproach in the model's instruction made things worse: a
  reproach then saved when nobody had asked for a save (see [what we tried](docs/what-we-tried.md)).
- **Few runs with a real model.** A contact was created and saved by voice in a few calls
  by one person. `pnpm check:agent` checks what the agent did and prints its replies for a person
  to read. It ran seven times. The model varies from run to run: with the rules as they are now everything
  was right, but that is one run (see [what we tried](docs/what-we-tried.md)).
- **A shared public demo.** It can reset its data, change its pages or be down. Invented details
  only. `pnpm check:live` tells in under a minute whether the driver still fits the demo.
- **One workflow.** The agent creates a contact. It cannot edit one after Save: it says what was
  saved and that it cannot change it.
- **English only**, for recognition and speech.
- **Few calls with a screen reader.** The page tests check the page with `axe-core` against WCAG 2.2 A and AA,
  before a call and during one. They also check that Tab reaches the controls, that the focus ring and the edge of the
  fields stand out, and which changes the page announces. One person saved contacts by voice with VoiceOver on. In the
  first call VoiceOver read each sentence over the agent's voice. After the page was changed, they heard one voice in
  one call. In a call shortly before that one the agent did not seem to hear them, and the cause was not found. NVDA was
  not tried. A screen reader still names the controls and reads the status lines, also while the agent speaks.
- **Gemini can be slow, and this server cannot change that.** On free keys the same kind of request
  took from 0.6 to 9 seconds, and in one test call six of seven took longer than two. The user then
  waits in silence. None of those requests was refused for a spent quota, and writing down speech,
  on another Gemini model, stayed under about a second, so the likely cause is load on the model. To
  see whether a pause was Gemini's, look at `ms` in the `model_request` lines of the server's log. The
  second request asks for priority, but on this demo's key Google answered every such request on its
  standard tier, so here it changes nothing. That it is faster on a key with priority is what
  [Google documents](https://aistudio.google.com/docs/priority-inference), and we rely on it. Sending
  the second request to another Gemini model [was tried](docs/what-we-tried.md) and dropped: that
  model made things up. An ordinary paid key lifts the quota, but Google promises no faster replies
  for it.
- **Only the server's part of the response time is measured**, see
  [What a call costs](#what-a-call-costs). The target is a first spoken sentence within 2 seconds of
  the user's last word. The whole time, from the last word to audible speech, has to be measured in
  a call by voice.
- **A free key has a limit that two calls in a row can reach.** Typed without a pause, the agent was
  refused at its 15th and its 18th request; a few minutes later the key worked again. Google limits both requests
  and tokens a minute, and the log does not say which it was. A call by voice is slower, but all
  calls on the server's key share it. The agent then says that it cannot answer right now.
- **The daily budget is counted in memory**, so a restart resets it. The key's own
  spending limit is the cap that does not depend on this server.

## Why the versions are what they are

Most of these choices look arbitrary until you know what they protect against. The settings are in
`pnpm-workspace.yaml` unless another file is named.

- **Node 26.15.1, and nothing older.** That release fixes
  [CVE-2026-143945](https://nodejs.org/en/blog/vulnerability/december-2026-json-parse-vulnerability):
  memory corruption in `JSON.parse`, rated critical, in 26.0.0 through 26.15.0. Node 22 and 24 are
  not affected. This server parses JSON that arrives over a WebSocket from anyone who opens the page.
  `engines` in `package.json` is a floor (`>=26.15.1`), and `engineStrict: true` makes
  `pnpm install` fail on anything older. `.nvmrc` holds the exact version CI uses, the `Dockerfile`
  repeats it, and `scripts/image-versions.spec.ts` fails if the two differ.
- **Exact versions, no carets.** The lockfile holds what gets installed. An exact version in
  `package.json` also means that a direct dependency changes only when someone edits that line.
  `saveExact: true` writes them so, and `pnpm deps:check` fails on any that is not.
- **New releases wait three days.** With `minimumReleaseAge: 4320` (minutes), a bad publish is
  usually caught by others before it reaches this project.
- **No loss of trust.** With `trustPolicy: no-downgrade`, pnpm refuses a version that has weaker
  publishing evidence (provenance or a trusted publisher) than an earlier one, which is what a
  publish with a stolen token looks like. `trustPolicyIgnoreAfter: 43200` limits the check to
  versions from the last 30 days.
- **Install scripts off.** A postinstall script is the cheapest way to run code during an install.
  None may run here: `allowBuilds` lists `esbuild`, which works without its script, as `false`, and
  pnpm fails the install when a dependency has a script that is not listed.
- **Dependabot waits as long.** `cooldown` in `.github/dependabot.yml` is three days too. A security
  update ignores it by design; `openspec/specs/dependency-supply-chain/spec.md` says what to do then.
- **Known faults are looked up.** A pull request that changes the packages runs `pnpm audit` and shows
  red on a high or critical advisory. It does not block the merge, because the fix may be younger than
  three days. Dependabot reports advisories that are published later.
- **CI pins its actions.** Each one is referenced by its full commit SHA, with the version in a
  comment. The workflows have only `contents: read`, except the job that publishes the link to the
  demo, and checkout does not keep its credentials.

pnpm applies the install rules on every install, `pnpm deps:check` fails on a version that is not
exact, and a test compares the `Dockerfile` with `.nvmrc`. No check protects the rules themselves: a
change that loosens a setting in `pnpm-workspace.yaml`, lowers `engines`, shortens the Dependabot
wait, gives a workflow more permissions or references an action by tag still passes CI. Nothing here
watches for new security releases of Node either. All of that is left to whoever reviews a change.

## Checks

| Command             | What it does                                                                                                              |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `pnpm test`         | Unit and integration tests; the model and the CRM are faked at the edge                                                   |
| `pnpm check:image`  | Reads the settings and starts Chromium, as each deploy does before it replaces the demo                                   |
| `pnpm check:live`   | Drives the real demo without the model: create, verify, delete                                                            |
| `pnpm check:agent`  | Three typed conversations with the real model, two in the real CRM and one in an in-memory CRM; server timings and tokens |
| `pnpm eval`         | The same calls several times on the real model with an in-memory CRM; how often each went right                           |
| `pnpm typecheck`    | TypeScript, server and page                                                                                               |
| `pnpm lint`         | oxlint, type-aware                                                                                                        |
| `pnpm deps:check`   | Exact dependency versions, and no unused code or dependency (knip)                                                        |
| `pnpm format:check` | Formatting (oxfmt); `pnpm format` rewrites the files                                                                      |
| `pnpm build:client` | Bundles the page                                                                                                          |

The integration tests drive the server through a real WebSocket and the built page in Chromium,
the way their real callers do. [docs/testing.md](docs/testing.md) says how tests are chosen here, and
[docs/definition-of-done.md](docs/definition-of-done.md) what a pull request needs before it is merged.

## Deploying

One machine, two containers (the server, and Caddy for HTTPS), updated by a GitHub Actions
workflow on every push to `main`. [docs/deploy.md](docs/deploy.md) has the details.
