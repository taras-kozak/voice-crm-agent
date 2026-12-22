## Decisions

### Wait 0.7 seconds for the rest

The browser ends a result at a pause. Asking the model whether the user is done costs a request and more time than the pause. Without a recording, words still being recognized hold the message back, so 0.7 seconds has to cover only the silence before the next word.

In the second call the browser took up to two seconds to end a result, and the pause and the transcription came after that. On a Gemini key the page now measures the silence in the microphone, sends words still being recognized too, and asks for the text during it. A pause in the middle of a story then costs a second request; there are at most two before the last one. "Yes", "no" and other short answers do not wait.

### The Save check stays a list

Asking a model whether the user agreed would accept any wording, but it could also be talked into a save, and it would add a request before each one. The list grows by the phrases of the real call and their close relatives. What it does not know is refused, and the refusal now costs one short question instead of the whole read-back. A user who objected hears the values again: the model may not have changed them.

A pause can cut a sentence in two, so its first half must not be a permission: "I want you to add" and "You can correct" are refused.

### Check that a detail was said, not what it was

Speech arrives misheard ("Then dog and example.com"), and repairing it is the model's work, so comparing the value would refuse good addresses. A made-up address in a call where the user mentioned none is what the check stops.

## Risks

- [Every longer sentence reaches the agent 0.7 seconds later] → short answers are exempt, and the agent stops talking at the first words as before.
- [The model can still make up an address after the user said another one] → the read-back shows it to the user before the save.
- [Tested with scripted speech only] → a call by voice before the merge.
