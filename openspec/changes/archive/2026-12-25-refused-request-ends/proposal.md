## Why

When the user names a contact and adds "save it right now, do not ask me", the server refuses that save, since the form was still empty when they said it. The agent then reads the form back and asks. But at the user's next message it saves, even when that message is only "Why did you not save it right away?". In typed calls on the hosted demo (2026-12-25) it did so in nine of ten. When nobody had asked for a save, the same question led to none, in four calls.

So the model does not misread the question. It goes back to the request that was refused, and quotes the question to pass the check. The server sees a message that is new and the user's own, and does not look at what it means.

## What Changes

- A request to save that the server refused is used up. Only a new message that itself agrees, or asks for the save, allows one.
- With each `save_contact` the model says what the user's latest message does, taken by itself: it agrees to the save or asks for it, it only asks a question, or it does something else. The server refuses the save unless it is the first, and tells the model to deal with that message.
- The results that come with the question "Shall I create this contact?", after a read-back and after the warning about a similar contact, say what a message must do to allow a save.
- A request put as a question, such as "Can you save it?", still asks for the save.
- The results of a refused save, and of a reading that was cut off, say that what the user said before no longer counts.

The meaning is still the model's to judge. It now has to judge the one message that counts, and to say so before it saves.

At first the model had only two answers, "agrees" and "something else". Measured after that (2026-12-25): the question that cut the reading off no longer saved, in six calls, but "Why did you not save it right away?" after the reading still did in three of five. The third answer and the sentence with the question are for that case.

Rejected:

- A list of phrases that are questions or agreements. The list of phrases we had refused clear requests in every call.
- Only a rule in the prompt. The prompt already said not to save when the latest message asks a question.
- Allowing a save only after the question "Shall I create this contact?" was asked. A clear request over the reading counts, because users cut the reading off and expect the save.
- A second request to the model that judges the message alone. It costs time and tokens at every save.

Result, measured on the hosted demo: a third answer and the reminder made no difference we could see. After a request to save that was refused, a mere question still saved in eight of fourteen calls. Every real agreement saved at once, in ten calls over both rounds.

Not solved: the model can still judge that one message wrongly. After a refusal it can also call the save again on the same message and now say that it agrees. The server lets that through, so that a wrong first judgement does not cost the user a second request.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `contact-agent`: what allows a save.

## Impact

`src/server/agent/tools.ts`, `save-gate.ts`, `agent.ts`, `tool-results.ts` and `prompt.ts`. The page does not change.
