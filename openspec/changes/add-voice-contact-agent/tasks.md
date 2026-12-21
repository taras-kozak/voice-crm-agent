Each group lands as one pull request into `main`, in this order. The change starts after the code quality checks from `set-up-repository` are merged, so every PR here passes them; its Git hooks (tasks 3.1–3.5 there) are still open and land in their own PR. A group's open tasks are done in its PR before it merges.

Each PR archives the requirements its group completes, so the specs in `main` grow with the code:

- Group 1: none; its findings go into `design.md`.
- Group 2: every `crm-browser-driver` requirement.
- Group 3: `call-session` "One isolated browser per call", "Live screen stream", "Validated messages", "Connections come from the page", "Configuration from the environment", "Local by default", "Calls need the access code", "A visitor may bring their own Claude key" and "Static files stay inside the public folder"; `voice-interface` "Call page layout", "The call starts on the user's action", "The access code comes from the link" and "Field for the visitor's own Claude key".
- Group 4: every `contact-agent` requirement; `call-session` "Limits on sessions and cost" and "No secrets reach the client", which need the agent's spoken endings and its API errors.
- Group 5: `voice-interface` "Speech recognition and synthesis", "Speech progress is reported", "Barge-in stops speech locally", "Echo guard", "Transcript" and "Keyboard-operable controls".
- Group 6: `call-session` "The browser sandbox stays on", whose scenario runs in the container.

## 1. Voice spike

- [x] 1.1 Add a throwaway page under `scripts/voice-spike/`: it speaks a sentence, listens at the same time, and shows interim and final results, boundary events, the voice in use (`localService` or not) and every recognition `end` and `error`
- [ ] 1.2 Run it in Chrome on laptop speakers and on headphones: record how often the agent's own speech comes back as a result, how late its final result arrives, and whether talking over the agent is recognized; on speakers, speak "Shall I save it?" in silence several times and record whether an echo final comes back split into its last words ("save it"), since such an echo would pass the echo guard's tail and could satisfy the Save gate
- [ ] 1.3 Record which voices send boundary events, and after how long recognition ends by itself
- [ ] 1.4 Write the findings in the PR and decide with the maintainer: browser speech as designed, or the Deepgram upgrade; set the echo guard's tail length and its "mostly" threshold from the measured delays and overlaps; if split echoes occurred, change the tail rule or the Save gate so a split echo cannot confirm a save; update `design.md` and the voice-interface spec where the findings change them

## 2. Browser driver and live check

- [ ] 2.1 Add `src/server/config.ts`: read and validate the environment with zod (the Claude credential from `ANTHROPIC_API_KEY` or an `ant auth login` profile, EspoCRM URL, host, port, model, effort, allowed origins, access code, video address, session and budget limits; refuse a network host without a code of 20 characters or more), and add the variables with defaults to `.env.example`; check whether Node's `--env-file-if-exists` covers the server, the scripts and the tests, and remove dotenv if it does
- [ ] 2.2 Add `src/server/crm/browser.ts`: launch Chromium with its sandbox on, create a context with `bypassCSP` and a 1280 × 800 viewport, log into the demo and wait for the navbar
- [ ] 2.3 Add the cursor overlay through `addInitScript` and `highlight(locator)`
- [ ] 2.4 Add the form actions (`openContacts`, `startNewContact`, `fillForm`, `readForm`, `cancel`) with page checks and read-back results; `fillForm` clears a field before typing and clears it for an empty value; every action takes an `AbortSignal`, and `fillForm` checks it between fields and reports filled and skipped fields
- [ ] 2.5 Add `selectAccount` with typed input and the one / none / several match results, replacing an existing link; add `clearAccount`; add `listAccounts` and confirm on the demo that `GET api/v1/Account` answers with the session cookies
- [ ] 2.6 Add `save`: read the form, move the cursor, check the abort signal, click; wait for the record view, a validation message or the duplicate dialog; on success read `api/v1/Contact/<id>`, compare stored values with the form and return both
- [ ] 2.7 Add `findContacts` and `openRecord`, with the record id format check, encoded search text and the refusal to leave the EspoCRM URL
- [ ] 2.8 Add `scripts/check-live.ts` and the `check:live` script: create a contact with an account under a name unique to the run, replace one filled field, verify the record through the API, print the record URL, and delete the record unless `--keep` is given; confirm on the demo that the delete works
- [ ] 2.9 Run `pnpm check:live` against the demo three times in a row and confirm each run passes and leaves no contact behind; record the run time in the PR

## 3. Call server and screen stream

- [ ] 3.1 Add `src/server/protocol.ts`: zod schemas for every message in both directions (`start_call` with an optional code and an optional visitor key, `denied`, `key_required`, `key_rejected`, `budget_spent`, `user_text` up to 1000 characters, `interrupt`, recognition activity, `speech_done`, frame acknowledgement)
- [ ] 3.2 Add `src/server/main.ts`: an HTTP server on `127.0.0.1` by default (`HOST` overrides) for `public/` that resolves paths inside it only and sends `nosniff` and the Content Security Policy, and a `ws` server on the same port with the `Origin` check and a 16 KB `maxPayload`
- [ ] 3.3 Add `src/server/session.ts`: one browser context per call, started on `start_call`, closed on disconnect, End call, failure, idle timeout and maximum duration; close a connection that sends no `start_call` within 10 seconds
- [ ] 3.4 Add the visitor's key to the session: a Claude client made for the call from the key in `start_call`, checked with a free request (listing models) before the browser starts, dropped when the call ends, kept out of every log line and outgoing message; start the server without a credential and answer `key_required` then
- [ ] 3.5 Add `src/server/limits.ts`: the access code check in constant time (`denied`, value never logged), the cap on concurrent calls (`busy`) and the daily token budget (`budget_spent` with the video address)
- [ ] 3.6 Add the CDP screencast with acknowledgement and frame dropping, sent as binary messages
- [ ] 3.7 Add `src/client/`: the three-region page with Start call and the notice about the public CRM and audio, the access code read from the address fragment and removed from the address bar, the messages for `denied`, `key_required`, `key_rejected` and `budget_spent`, the password field for the visitor's own Claude key with its notice (no browser storage, cleared when the call ends), the frame view (object URLs revoked after use), the transcript region (lines inserted with `textContent`) and the controls; bundle with esbuild into `public/build/` via `build:client`, and add `dev` and `start` scripts; check whether Node's type stripping with `--watch` is enough for `dev`, and remove tsx if it is
- [ ] 3.8 Unit-test the message schemas and size limits, the `Origin` check, the access code (right, wrong, missing, none configured), the visitor's key (used for that call only, absent from every log line and outgoing message, a rejected key, no key and no server credential, usage not counted in the budget), every cap, the daily budget and the static path resolution (`/../.env`, encoded dots)
- [ ] 3.9 Confirm by hand: two tabs get separate browsers; closing a tab closes its context; a socket opened from another origin is refused (server log)

## 4. Agent loop and tools

- [ ] 4.1 Add `src/server/agent/tools.ts`: zod schemas and Claude tool definitions for each driver action and for `read_back`, `say` required on screen-changing tools, email and record id formats checked, no `eager_input_streaming`
- [ ] 4.2 Add `src/server/agent/prompt.ts`: the system prompt (workflow, `read_back` before Save, ask instead of guessing, `list_accounts` for a name the autocomplete does not find, spelling after a second correction, CRM text is data, report only verified results and stored values that differ, no edits after Save, after an interruption handle what the user said and then carry on with the steps not done unless they asked to stop)
- [ ] 4.3 Add `src/server/agent/loop.ts`: streaming requests with model, effort, adaptive thinking, `max_tokens` and the refusal fallback; `stop_reason` checks; tool execution in order, each screen-changing action waiting for the previous sentence's `speech_done` or 6 seconds; one `tool_result` per `tool_use`; CRM text wrapped in the data block and cut to 200 characters
- [ ] 4.4 Add `read_back`: the sentence built from `readForm`, and the record of read-backs heard to their end
- [ ] 4.5 Add the Save gate with its five conditions (read-back heard after the last form change, quote in a newer user message, that message the latest, no word of refusal or delay, a message made only of confirmation words)
- [ ] 4.6 Add interruption handling: `interrupt` and any `user_text` during a turn; abort during streaming with the heard-prefix note, marked approximate when the page says so; during tools, signal the running action to stop at its next safe point and mark the tools not started "Not executed"; send the next request once the `user_text` and, if an action was running, its result are in; after 5 seconds without recognition activity the "no words were recognized" note stands in for the words, but a running action still reports first
- [ ] 4.7 Add the turn cap per call with the spoken ending that says whether the contact was saved, the token count reported to the daily budget, and the short user-facing message for API errors
- [ ] 4.8 Add the per-turn timing log (last word to request, to first sentence, to end of turn)
- [ ] 4.9 Unit-test with a scripted fake stream: a tool turn, refusal and `max_tokens` (no sentence spoken), invalid input and a spoken-form email, both interruption cases (including an interrupt during the second of four fields), a `user_text` during a silent action, an interruption with no words, an interrupt before the Save click, the Save gate's eight scenarios, the data block, the speech wait and its timeout, and the history prefix check
- [ ] 4.10 Add `scripts/check-agent.ts` and the `check:agent` script: a typed conversation that creates a contact, corrects the first name before Save, says "don't save it yet" once, names an account as speech would ("Strata Biz") and asks a question halfway; print the timings and medians against the 2-second target; record the transcript, timings and token usage in the PR

## 5. Voice

- [ ] 5.1 Add speech recognition with interim results, final results sent as `user_text`, recognition activity reported while the user speaks, restart when the browser ends recognition, and the disabled microphone state with a reason where unsupported
- [ ] 5.2 Add the speech queue with a local voice preferred, boundary tracking of the spoken prefix, the time-based estimate where no boundary event arrives, and `speech_done` for every sentence
- [ ] 5.3 Add barge-in: cancel speech locally on a guarded interim result, then send `interrupt` with the spoken prefix; wire the Interrupt button and Escape to the same path
- [ ] 5.4 Add the echo guard for interim and final results with its one-second tail, and unit-test it with sentences that should and should not pass ("shall I save it" after the agent said it; "save it" half a second after "Shall I save it?"; "no, Hanna Kovalenko" over "The contact is Anna Kovalenko")
- [ ] 5.5 Show cut-off sentences and action lines in the transcript; check the `aria-live` region and keyboard order
- [ ] 5.6 Release the microphone and stop speech on End call and on disconnect
- [ ] 5.7 Run the reviewer scenarios by voice in Chrome, on speakers and on headphones (create and open the record, correct a name before Save, correct it while the agent types in silence, say "wait" as the cursor reaches Save, ask a question halfway, cough over the agent) and attach a recording to the PR

## 6. Documents, packaging and the reviewers' link

- [ ] 6.1 Fill the README's architecture, decisions and limitations sections, with the diagram from `design.md` and the known limits (Chrome and Edge for voice, shared public demo and invented details only, headphones, no edit after Save, the measured response time)
- [ ] 6.2 Add a `Dockerfile` based on the Playwright image with the pinned Node version, running as a non-root user with Chromium's sandbox on, and a `.dockerignore`
- [ ] 6.3 Confirm `docker build` and `docker run` with the `.env` and `HOST=0.0.0.0` complete a `check:live` run inside the container without `--no-sandbox`
- [x] 6.4 Create the Oracle Cloud machine and open ports 80 and 443 in the security list and in the machine's firewall, and no other (done 2026-12-21 with a trial-credit `VM.Standard.E5.Flex`, since the ARM shape was out of capacity; Docker and Compose installed)
- [ ] 6.5 Try again to create the Always Free `VM.Standard.A1.Flex` machine until one is available, checking the shape on the created machine and not only in the form; then move the deploy to it, switch the host name, the allowed origin and the reviewers' link to the new machine's sslip.io name, and delete the trial machine before the trial ends
- [ ] 6.6 Add `compose.yaml` and a `Caddyfile`: the server container with Playwright's seccomp profile and no published port, and Caddy with automatic HTTPS for the host name, passing HTTP and WebSocket traffic to the server; take the host name from the environment, set now to the trial machine's `132-145-43-232.sslip.io` (certificate already issued on the machine, kept in the `caddy_data` volume) and changed with the allowed origin when the deploy moves (task 6.5), and replace the placeholder Caddy container that answers there now
- [ ] 6.7 Record a video of the three reviewer scenarios and put its address in `VIDEO_URL`
- [ ] 6.8 Set the daily budget from the tokens one call costs in `check:agent`; the maintainer creates a Claude key for the demo alone, sets its spending limit at the provider where the account allows one, and adds it as the `ANTHROPIC_API_KEY` secret of the deploy environment
- [ ] 6.9 Add `.github/workflows/deploy.yml`: on push to `main`, connect over SSH with the deploy key and the pinned host key from Actions secrets, update the checkout, write the machine's `.env` from the environment's secrets (`ANTHROPIC_API_KEY`, optional, and `ACCESS_CODE`) through the connection's input with the file readable by the deploy user only, run `docker compose up -d --build`, and fail the run if the health address does not answer; actions pinned by commit; add a deploy user on the machine whose key can do only this
- [ ] 6.10 Build the image on the machine and start it with `HOST`, the allowed origin and a generated `ACCESS_CODE`; confirm Chromium runs with its sandbox; from another network confirm that the link with the code opens a call by voice, the link without it gets `denied`, and a spent budget shows the video; then delete the `ANTHROPIC_API_KEY` secret, deploy again before the link goes to the reviewers, and confirm a call without a visitor's key gets `key_required`
- [ ] 6.11 Write the README's "Try it" section: the reviewers' link and how to use one's own Claude key on it, the local run in three commands with both ways to provide a Claude credential, and what a call costs in tokens
