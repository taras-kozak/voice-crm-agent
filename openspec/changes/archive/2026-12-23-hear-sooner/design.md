## Decisions

- **One word only with a clean microphone.** The second word guards against the agent's own voice, misheard. With `echoCancellation: "all"` that voice is taken out, and the track's settings tell whether the browser really does it. A voice must also have been heard within the last second, so a leftover too quiet to be speech does not count.
- **The word guard stays.** A word the agent is saying does not stop it, also with a clean microphone.
- **Not on sound alone.** That would be faster, but a cough or a door would stop the agent, and the browser's voice cannot go on in the middle of a sentence.
- **The correction is left to the model.** No list of words such as "sorry": the note and the prompt say how the messages belong together.

## Risks

- The browser needs about half a second to show the first word. This wait stays.
- Without the permission to record the system's sound on a Mac nothing changes: two words are needed.
- Whether the model follows the new wording shows only in a call.
