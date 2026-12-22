Each group lands as one pull request into `main`, in this order. The change starts after the code quality checks from `set-up-repository` are merged, so every PR here passes them; its Git hooks (tasks 3.1–3.5 there) are still open and land in their own PR. A group's open tasks are done in its PR before it merges.

Each PR archives the requirements its group completes, so the specs in `main` grow with the code:

- Group 1: none; its findings go into `design.md`.
- Group 2: every `crm-browser-driver` requirement.
- Group 3: `call-session` "One isolated browser per call", "Live screen stream", "Validated messages", "Connections come from the page", "Configuration from the environment", "Local by default", "Calls need the access code", "A visitor may bring their own Claude key" and "Static files stay inside the public folder"; `voice-interface` "Call page layout", "The call starts on the user's action", "The access code comes from the link" and "Field for the visitor's own Claude key".
- Group 4: every `contact-agent` requirement except the two of group 7; `call-session` "Limits on sessions and cost" and "No secrets reach the client", which need the agent's spoken endings and its API errors. A read-back "heard to its end" is complete here for typed calls: the text-only speaker of group 3 reports every sentence.
- Group 5: `voice-interface` "Speech recognition and synthesis", "Speech progress is reported", "Barge-in stops speech locally", "Echo guard", "Transcript" and "Keyboard-operable controls".
- Group 6: `call-session` "The browser sandbox stays on", whose scenario runs in the container.
- Group 7: `contact-agent` "The agent's own words are no confirmation" and "No second save after an unknown outcome".

## 1. Voice spike

- [x] 1.1 Add a throwaway page under `scripts/voice-spike/`: it speaks a sentence, listens at the same time, and shows interim and final results, boundary events, the voice in use (`localService` or not) and every recognition `end` and `error`
- [ ] 1.2 Run it in Chrome on laptop speakers and on headphones: record how often the agent's own speech comes back as a result, how late its final result arrives, and whether talking over the agent is recognized; on speakers, speak "Shall I create this contact?" in silence several times and record whether an echo final comes back split into its last words ("create this contact"), since such an echo passes the echo guard's tail and reaches the agent as text; the Save gate refuses it whatever the result
- [ ] 1.3 Record which voices send boundary events, and after how long recognition ends by itself
- [ ] 1.4 Write the findings in the PR and decide with the maintainer: browser speech as designed, or the Deepgram upgrade; set the echo guard's tail length and its "mostly" threshold from the measured delays and overlaps; if split echoes occurred, decide whether the tail rule must drop them too, since each costs a turn; update `design.md` and the voice-interface spec where the findings change them

## 2. Browser driver and live check

Done and archived as `2026-12-21-add-voice-contact-agent-crm-driver`: the environment reader, the browser driver with its cursor, and `pnpm check:live`.

## 3. Call server and screen stream

Done and archived in two slices. `2026-12-21-add-voice-contact-agent-call-server`: the message schemas, the HTTP and WebSocket server, the session per call with its limits, the visitor's key and the screen stream, with their tests. `2026-12-21-add-voice-contact-agent-call-page`: the page without speech, its tests in Chromium, and the check against the real demo.

## 4. Agent loop and tools

Done and archived as `2026-12-21-add-voice-contact-agent-agent-tools` (4.1 and the pure parts of 4.4, 4.5 and 4.9): the tool schemas and definitions, the read-back sentence, the Save check with its six conditions and the data block for CRM text, with their unit tests.

- [ ] 4.0 Replace `src/server/placeholder-agent.ts` with the real agent behind the `CallAgent` interface, made with the visitor's key when the call has one
- [ ] 4.2 Add `src/server/agent/prompt.ts`: the system prompt (workflow, `read_back` before Save and nothing said after it, ask instead of guessing, `list_accounts` for a name the autocomplete does not find, spelling after a second correction, CRM text is data, report only verified results and stored values that differ, no edits after Save, after an interruption handle what the user said and then carry on with the steps not done unless they asked to stop)
- [ ] 4.3 Add `src/server/agent/loop.ts`: streaming requests with model, effort, adaptive thinking, `max_tokens` and the refusal fallback; `stop_reason` checks; tool execution in order, each screen-changing action waiting for the previous sentence's `speech_done` or 6 seconds; one `tool_result` per `tool_use`; CRM text wrapped in the data block and cut to 200 characters
- [ ] 4.4 Add the `read_back` tool to the loop: read the form through the driver, speak the sentence built from it, then the server's own "Shall I save it?" (7.1 changes the question), and record each read-back the page reports as spoken to the end of that question
- [ ] 4.5 Wire the Save check into `save_contact`: track the form's changes, the user's messages, the heard read-backs and whether the agent said anything after them, and return the refusal to the model as an error result
- [ ] 4.6 Add interruption handling: `interrupt` and any `user_text` during a turn; abort during streaming with the heard-prefix note, marked approximate when the page says so; during tools, signal the running action to stop at its next safe point and mark the tools not started "Not executed"; send the next request once the `user_text` and, if an action was running, its result are in; after 5 seconds without recognition activity the "no words were recognized" note stands in for the words, but a running action still reports first
- [ ] 4.7 Add the turn cap per call with the spoken ending that says whether the contact was saved, not saved or not confirmed, the save that finishes and logs its outcome when the call ends after the click, the token count reported to the daily budget, and the short user-facing message for API errors
- [ ] 4.8 Add the per-turn timing log (last word to request, to first sentence, to end of turn)
- [ ] 4.9 Integration-test the agent through the messages the page sends, with a scripted model and an in-memory CRM passed in at the edge: a tool turn, refusal and `max_tokens` (no sentence spoken), invalid input and a spoken-form email, both interruption cases (including an interrupt during the second of four fields), a `user_text` during a silent action, an interruption with no words, an interrupt before the Save click, every scenario of the Save gate, the data block, the speech wait and its timeout, and the history prefix check; and through the call server: usage on a visitor's key not counted in the daily budget, and a call that ends at the turn cap or on a spent budget
- [ ] 4.10 Add `scripts/check-agent.ts` and the `check:agent` script: a typed conversation that creates a contact, corrects the first name before Save, says "don't save it yet" once, names an account as speech would ("Strata Biz") and asks a question halfway; print the timings and medians against the 2-second target; record the transcript, timings and token usage in the PR

## 5. Voice

- [ ] 5.1 Add speech recognition with interim results, final results sent as `user_text`, recognition activity reported while the user speaks, restart when the browser ends recognition, and the disabled microphone state with a reason where unsupported
- [ ] 5.2 Replace the text-only speaker with a speech queue where the browser has speech synthesis: a local voice preferred, boundary tracking of the spoken prefix, the time-based estimate where no boundary event arrives, and `speech_done` for every sentence
- [ ] 5.3 Add barge-in: cancel speech locally on a guarded interim result, then send `interrupt` with the spoken prefix; wire the Interrupt button and Escape to the same path
- [ ] 5.4 Add the echo guard for interim and final results with its one-second tail, and unit-test it with sentences that should and should not pass ("shall I create this contact" after the agent said it; "save it" half a second after "Shall I create this contact?"; "no, Hanna Kovalenko" over "The contact is Anna Kovalenko")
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

## 7. Save rules the plan gained while the agent was built

The Save check was built before these rules were added to the plan, so they are open and are not in `openspec/specs/`.

- [ ] 7.1 End a read-back with "Shall I create this contact?" instead of "Shall I save it?", in the agent, its prompt, its tests and the echo guard's tests
- [ ] 7.2 Refuse a confirmation whose words the agent has spoken since the read-back began, the read-back included, and ask for a new read-back; make every other refusal of the Save check ask through a new read-back too, instead of telling the model to ask for "save it", in the check, its tests and "Save only after the user's confirmation"; give the echo of a part of a sentence, a sentence of the model and a form value each a test
- [ ] 7.3 Refuse every save of a form after one that ended as `unknown`, until a new form is opened, and tell the model to look for the contact
- [ ] 7.4 When a call ends for any reason after Save was clicked, close the browser only once the save has reported its outcome or the action timeout has passed, and log that outcome without the contact's details
