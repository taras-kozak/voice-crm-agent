## Decisions

### Gemini writes, the browser listens

The browser's recognizer reports a word while it is being said; `gemini-transcribe-1` takes a finished recording. So the browser keeps deciding when the user speaks and when the agent stops, and Gemini only replaces the final text. The browser's own text stays as the fallback, so a slow, refused or spent request costs quality, not the utterance. Alternative: the streaming model on the Live API. Rejected for now: it needs a second connection and its own detection of speech, and the fallback would be lost.

### The text comes back to the page

The page knows what the agent said and when, so the echo guard stays in one place, and `user_text` stays the only way words reach the agent and the Save check. The cost is one more trip between the page and the server.

### Short answers skip the model

"Yes" and "no" are what the browser hears well, and the Save check waits for them.

### PCM over the call's WebSocket

Samples are cut at any moment and need no container. An utterance of five seconds is 160 KB. `MediaRecorder` output is smaller but cannot be cut in the middle.

### Desktop only

On phones the recognizer and a recording take the microphone from each other.

## Risks

- [The agent answers later by the time of one request] → measured per utterance in the log (`speech_transcribed`).
- [The free tier's limits for this model are not published] → a refused request falls back to the browser's words.
- [An echo the browser mishears within 90 seconds of a "yes", with no other message since, stops what the agent is doing, and uses the "yes" up] → the agent asks again; a save that overtakes a correction would be worse.
- [A "yes, save it" with one more word that only the browser heard ("so yes save it") is sent as the browser heard it, and the save is refused] → the agent asks again; the extra word could have been a refusal.
