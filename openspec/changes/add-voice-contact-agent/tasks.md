Each group lands as one pull request into `main`, in this order. The change starts after the code quality checks from `set-up-repository` are merged, so every PR here passes them; its Git hooks (tasks 3.1–3.5 there) are still open and land in their own PR. A group's open tasks are done in its PR before it merges.

Each PR archives the requirements its group completes, so the specs in `main` grow with the code:

- Group 1: none; its findings go into `design.md`.
- Group 2: every `crm-browser-driver` requirement.
- Group 3: `call-session` "One isolated browser per call", "Live screen stream", "Validated messages", "Connections come from the page", "Configuration from the environment", "Local by default", "Calls need the access code", "A visitor may bring their own key" and "Static files stay inside the public folder"; `voice-interface` "Call page layout", "The call starts on the user's action", "The access code comes from the link" and "Field for the visitor's own key".
- Group 4: every `contact-agent` requirement except the two of group 7; `call-session` "Limits on sessions and cost" and "No secrets reach the client", which need the agent's spoken endings and its API errors. A read-back "heard to its end" is complete here for typed calls: the text-only speaker of group 3 reports every sentence.
- Group 5: `voice-interface` "Speech recognition and synthesis", "Speech progress is reported", "Barge-in stops speech locally", "Echo guard", "Transcript" and "Keyboard-operable controls".
- Group 6: `call-session` "The browser sandbox stays on", whose scenario runs in the container.
- Group 7: `contact-agent` "The agent's own words are no confirmation" and "No second save after an unknown outcome".

## 1. Voice spike

- [x] 1.1 Add a throwaway page under `scripts/voice-spike/`: it speaks a sentence, listens at the same time, and shows interim and final results, boundary events, the voice in use (`localService` or not) and every recognition `end` and `error`

Tasks 1.2 to 1.4 (measure echo, boundary events and restarts on the page, then choose the speech service) are closed without a run of the page, which is removed by now (`2026-12-24-describe-one-call`): real calls answered the main question first.

- Browser recognition misheard names and addresses, so Gemini writes the speech down on the call's key: `2026-12-22-add-gemini-transcription`. Deepgram was not needed.
- On loudspeakers the agent heard itself. The echo guard was changed after those calls: `2026-12-22-fix-voice-echo` and `2026-12-23-hear-only-the-user`.
- Never measured: which voices send boundary events, and after how long recognition ends by itself.

## 2. Browser driver and live check

Done and archived as `2026-12-21-add-voice-contact-agent-crm-driver`: the environment reader, the browser driver with its cursor, and `pnpm check:live`.

## 3. Call server and screen stream

Done and archived in two slices. `2026-12-21-add-voice-contact-agent-call-server`: the message schemas, the HTTP and WebSocket server, the session per call with its limits, the visitor's key and the screen stream, with their tests. `2026-12-21-add-voice-contact-agent-call-page`: the page without speech, its tests in Chromium, and the check against the real demo.

## 4. Agent loop and tools

Done and archived in two slices. `2026-12-21-add-voice-contact-agent-agent-tools`: the tool schemas, the read-back sentence, the Save check and the data block. `2026-12-21-add-voice-contact-agent-agent-loop`: the system prompt, the streaming loop with narration, the read-back and Save tools, interruption handling, the turn cap, the budget count and the timing log, tested through the call server with a scripted model.

The agent check (`pnpm check:agent`) is archived as `2026-12-21-add-voice-contact-agent-agent-check`. It ran seven times with the real model on 2026-12-24. In the first two the first conversation passed, and Google refused the free key (429) in the second one. With a minute between conversations, which the check now waits, in the third run everything the script checks held in all three. Two replies marked `read` were not right. Asked "What have you filled in so far?", the agent did not say that nothing was saved yet. Asked "Which accounts can I choose from?" together with a new contact, the agent read the form back and did not answer the question. Two new rules in the prompt correct this. They were reworded three times (`docs/what-we-tried.md`); in the seventh run, with the wording as it is now, everything was right.

- [ ] 4.11 Run `pnpm check:agent` with a Gemini key; record the transcript, the timings and the token usage in a pull request; where a reply marked `read` is wrong or the API refuses a request, change the prompt or the request and run again; set the default daily budget from the tokens one call costs

## 5. Voice

Done and archived in two slices. `2026-12-21-add-voice-contact-agent-voice-speech`: speech output. `2026-12-21-add-voice-contact-agent-voice-recognition`: speech recognition, barge-in by voice, the echo guard and the microphone control. The echo guard's share of words that counts as "mostly" (0.7) is the spike page's default and its one-second tail a choice of that slice; neither they nor the two numbers for results that span several sentences (ten seconds, four words in a row) were measured. Later slices changed the guard after real calls.

- [ ] 5.7 Run the reviewer scenarios by voice in Chrome, on speakers and on headphones (create two contacts in one call, correct a name before Save, correct it while the agent types in silence, say "wait" as the cursor reaches Save, ask a question halfway, cough over the agent), measure the time from the user's last word to audible speech, and attach a recording to the PR. Done so far: two contacts in one call on the hosted demo, both stored as the user said them (2026-12-24)

## 6. Documents, packaging and the reviewers' link

Done and archived as `2026-12-21-add-voice-contact-agent-deploy`: the Dockerfile, the live check inside the container, the machine, Compose with Caddy, and the deploy workflow with its deploy user (6.2, 6.3, 6.4, 6.4a, 6.6a).

- [x] 6.1 Fill the README's architecture, decisions and limitations sections, with the diagram from `design.md` and the known limits (Chrome and Edge for voice, shared public demo and invented details only, headphones, no edit after Save); the measured response time is 6.9
- [ ] 6.4b Try again to create the Always Free `VM.Standard.A1.Flex` machine until one is available, checking the shape on the created machine and not only in the form; then move the deploy to it, switch the host name and the allowed origin to the new machine's sslip.io name, run the `Link` workflow so that the lasting link leads there, and delete the trial machine before the trial ends
- [ ] 6.5 Record a video of the three reviewer scenarios and put its address in `VIDEO_URL`
- [x] 6.6 Give the hosted demo a Gemini key of its own as the `GEMINI_API_KEY` secret of the deploy environment. It is a free key, so there is no spending limit to set at the provider
- [ ] 6.6b Set the daily budget from the tokens one call costs in `check:agent` (after 4.11)
- [x] 6.7 Run `deploy/connect-github.sh` and the first deploy from `main`; then confirm that the link opens a call by voice, and that a call without a visitor's key runs on the server's Gemini key (both confirmed on 2026-12-24)
- [ ] 6.7b Confirm that a spent budget shows the video (after 6.5)
- [ ] 6.7c Confirm that the link opens a call by voice from another network; the call of 6.7 does not say which network it came from
- [x] 6.8 Write the README's "Try it" section: the reviewers' link and how to use one's own key on it, and the local run in three commands; what a call costs in tokens is 6.9
- [ ] 6.9 (The numbers of `check:agent` are in the README since 2026-12-24; those of a call by voice are open.) After `check:agent` has run with a credential (4.11): put the server's response time (from receiving the text to sending the first sentence) and the tokens one call costs into the README's "What a call costs" and "Limits" sections, in place of "not measured yet"; after the runs by voice (5.7), the same for the headphones limit and for the time from the user's last word to audible speech, which is what the 2-second target is about

## 7. Save rules the plan gained while the agent was built

The Save check was built before these rules were added to the plan. 7.1 to 7.3 came with the agent loop, 7.4 with `2026-12-24-resume-call`; all are in `openspec/specs/`.

- [x] 7.1 End a read-back with "Shall I create this contact?" instead of "Shall I save it?", in the agent, its prompt, its tests and the echo guard's tests
- [x] 7.2 Refuse a confirmation that holds none of the user's own agreement, only words the agent has spoken since the read-back began, the read-back included, and ask for a new read-back; make every other refusal of the Save check ask through a new read-back too, instead of telling the model to ask for "save it", in the check, its tests and "Save only after the user's confirmation"; give the echo of a part of a sentence, a sentence of the model and a form value each a test
- [x] 7.3 Refuse every save of a form after one that ended as `unknown`, until a new form is opened, and tell the model to look for the contact
- [x] 7.4 When a call ends for any reason after Save was clicked, close the browser only once the save has reported its outcome or 15 seconds have passed, and log that outcome without the contact's details (done in `2026-12-24-resume-call`)
