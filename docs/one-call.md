# One call, step by step

Where a call goes in the code, in the order in which it happens. Each step names the file and the function
to open. Read it from top to bottom once; later, use the [table at the end](#where-to-look-for).

Two programs talk over one WebSocket: the page (`src/client/`) and the server (`src/server/`). Every message
between them is described in [protocol.ts](../src/server/protocol.ts), which is the shortest way to see what
each side can say.

```
page                              server                              outside
main.ts ── connection.ts ──────►  server.ts ► session.ts
listener.ts ► voice-input.ts ──►  session.ts ► agent/agent.ts ──────► Gemini   (llm/)
                                               agent/agent.ts ──────► the CRM  (crm/)
browser-speaker.ts ◄────────────  agent/agent.ts
frame-view.ts ◄─────────────────  screencast.ts ◄──────────────────── Chromium
```

## 1. The server starts

[main.ts](../src/server/main.ts), `main`: reads the settings (`config.ts`), then puts the parts together: the
limits (`limits.ts`), the model's company (`llm/providers.ts`), the CRM (`crm/call.ts`) and the agent. No browser
runs yet.

## 2. The user presses Start call

1. Page: [main.ts](../src/client/main.ts), `startCall`, opens a `CallConnection`
   ([connection.ts](../src/client/connection.ts)), which sends `start_call`.
2. Server: [server.ts](../src/server/server.ts), `createCallServer`, checks where the connection comes from and
   makes a `CallSession` for it.
3. [session.ts](../src/server/session.ts), `start`: the access code when there is one, a free place, the key. A
   refusal ends here. Otherwise the page gets `call_started`.
4. `openCall`, in the same file: opens the CRM (`crm/call.ts`, then `crm/browser.ts`, which logs in), starts the
   screen stream (`screencast.ts`) and creates the agent. The page gets `call_open` and turns the microphone on.
5. [agent.ts](../src/server/agent/agent.ts), `start`: says the greeting.

## 3. The user speaks

1. [listener.ts](../src/client/listener.ts): the browser's speech recognition turns speech into words, first as a
   guess that still changes, then as a final result.
2. [voice-input.ts](../src/client/voice-input.ts), `interim` and `final`: drop what is the agent's own voice
   (`echo-guard.ts` decides that) and collect the rest as the user's turn.
3. `tick`: decides that the user is done, after a silence. `sendTurn` then closes the turn.
4. `transcription.ts` on the page and `transcriber.ts` on the server get a better text of the same words, from the
   recording. When that fails, the browser's words are used.
5. The page sends `user_text`.

A typed line skips all of this: `sendTypedText` in the page's `main.ts` sends it as `user_text` at once.

## 4. The agent asks the model

1. Server: `session.ts`, `route`, passes the words to `userText` in `agent.ts`.
2. `sendRequest`: adds them to the conversation and asks the model.
3. [llm/gemini-model.ts](../src/server/llm/gemini-model.ts), `geminiModel`: translates the conversation for Gemini,
   with the instructions from `agent/prompt.ts` and the tools from `agent/tools.ts`. `llm/patience.ts` asks a second
   time when the first request stays silent.
4. `handleReply` in `agent.ts`: a reply is either a sentence (step 5) or a list of actions (step 6).

## 5. The agent says something

1. Server: `say` in `agent.ts` sends the sentence to the page as `say`.
2. Page: `sayAloud` in `main.ts` shows it, and [browser-speaker.ts](../src/client/browser-speaker.ts) speaks it.
3. The page answers `speech_done`: spoken to its end, or how far it got. `speechDone` in `agent.ts` notes what the
   user heard.

The agent now waits for the user: back to step 3.

## 6. The agent does something in the CRM

1. `runTools` in `agent.ts` runs the actions one after another. `runTool` checks what the model asked for
   (`parseToolCall` in `tools.ts`), and `execute` does it.
2. `narrate`: the action's sentence is spoken first, so the user hears what they are about to see.
3. `act` calls [crm/driver.ts](../src/server/crm/driver.ts), which clicks and types in the CRM's own pages and
   reports what the page shows afterwards.
4. `agent/tool-results.ts` turns that into words for the model. The model gets them with the next request: back to
   step 4.

Meanwhile every change on the screen goes from `screencast.ts` to `frame-view.ts` on the page.

## 7. The contact is saved

1. The model calls `read_back`. `readBack` in `agent.ts` reads the form in the CRM, says its values and asks "Shall I
   create this contact?" (`agent/read-back.ts` holds the sentences). A user who has seen the form can also ask for the
   save without this.
2. The user answers: steps 3 and 4. Whether the answer means yes is for the model to say.
3. The model calls `save_contact`. `save` in `agent.ts` first asks `checkSave` in
   [save-gate.ts](../src/server/agent/save-gate.ts): did the user speak after they saw the form as it is now, and was
   it the user and not the agent's echo?
4. `save` in `crm/driver.ts` clicks Save, reads the stored record back and compares it with the form.
5. Only then does the agent say that the contact is saved.

## The user interrupts

It can happen in steps 4 to 7. The page stops the voice at once (`interrupt` in `main.ts`) and tells the server how
much of the sentence was heard. `interrupt` in `agent.ts` drops the reply, or stops the action at its next safe point.
The next request to the model says what the user heard (`interruptionNote`). A save that was already clicked is not
stopped.

## The connection breaks

`connection.ts` opens a new one and asks for the same call. The server keeps the call for 30 seconds: `onClose` and
`resume` in `session.ts`. What both sides have to agree on is in [resume.ts](../src/server/resume.ts).

## The call ends

Whoever ends it, the server's part is in `session.ts`: `finish` tells the agent and the page. When a limit ended
the call, the agent first says which one, and whether the contact was saved. Once the connection is closed, `dispose`
closes what the call opened, and its place is free for the next one.

## Where to look for

| Question                                                                  | File                                                                                             |
| ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Which messages are there?                                                 | [src/server/protocol.ts](../src/server/protocol.ts)                                              |
| What is the agent told to do?                                             | [src/server/agent/prompt.ts](../src/server/agent/prompt.ts)                                      |
| Which actions can it take?                                                | [src/server/agent/tools.ts](../src/server/agent/tools.ts)                                        |
| When may it save?                                                         | [src/server/agent/save-gate.ts](../src/server/agent/save-gate.ts)                                |
| Why did it take the agent's voice for the user's, or the other way round? | [src/client/echo-guard.ts](../src/client/echo-guard.ts)                                          |
| How does it find a field on the CRM's page?                               | [src/server/crm/driver.ts](../src/server/crm/driver.ts)                                          |
| How many calls, how long, how much?                                       | [src/server/limits.ts](../src/server/limits.ts), [src/server/config.ts](../src/server/config.ts) |
| Why was it built this way?                                                | [decisions.md](decisions.md)                                                                     |
