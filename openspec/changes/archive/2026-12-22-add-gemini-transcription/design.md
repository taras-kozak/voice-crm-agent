## Decisions

### Gemini writes, the browser listens

The browser's recognizer reports a word while it is being said; `gemini-transcribe-1` takes a finished recording. So the browser keeps deciding when the user speaks and when the agent stops, and Gemini only replaces the final text. The browser's own text stays as the fallback, so a slow, refused or spent request costs quality, not the utterance. Alternative: the streaming model on the Live API. Rejected for now: it needs a second connection and its own detection of speech, and the fallback would be lost.

### The text comes back to the page

The page knows what the agent said and when, so the echo guard stays in one place, and `user_text` stays the only way words reach the agent and the Save check. The cost is one more trip between the page and the server.

### Short answers skip the model

"Yes" and "no" are what the browser hears well, and the Save check waits for them.

### PCM over the call's WebSocket

Samples are cut at any moment and need no container. An utterance of five seconds is 160 KB. `MediaRecorder` output is smaller but cannot be cut in the middle.

### A recording holds a whole utterance, or none is made

A text of half an utterance looks right and replaces the browser's whole one. So the page records only when it knows that the utterance began after the previous one became final, short answers aside. Two that become final in one result share one recording and are sent as one, when the first is recorded.

### Words shown before the agent's voice are counted, not compared

The recording can spell those words in another way, or hold a few more. So the page only counts them, and looks for the agent's echo after that many words, or up to three words later. It cuts from a place where a sentence of the agent begins with its right first word: otherwise the user's last word, often a name, could go with it. The browser's version went through the same guard, so when the cut would leave fewer words than that version has, the whole text of the recording is sent.

### Desktop only

On phones the recognizer and a recording take the microphone from each other.

## Risks

- [The agent answers later by the time of one request] → measured per utterance in the log (`speech_transcribed`).
- [The free tier's limits for this model are not published] → a refused request falls back to the browser's words.
- [An echo the browser mishears after a "yes", with no other message since, stops what the agent is doing, and uses the "yes" up] → the agent asks again; a save that overtakes a correction would be worse.
- [A "yes, save it" with one more word that only the browser heard ("so yes save it") is sent as the browser heard it, and the save is refused] → the agent asks again; the extra word could have been a refusal.
- [The user goes on speaking while an utterance becomes final] → the next one, when its first words were already shown, is sent as the browser heard it, and its first words can also stand at the end of the recording before it, so the agent can get them twice. Words that repeat are better than words that are lost, and the read-back lets the user hear a wrong value before the save.
- [An echo the browser misheard becomes final in one result with the user's "yes, save it"] → the two are sent as one and the save is refused once; the agent asks again.
- [An echo in the recording stays when noise was shown before the agent's voice, when the recording has fewer words than the browser's version or its first word of the echo wrong, or when the browser's version kept a misheard echo] → the agent's sentence reaches the agent as a stray message; the save check refuses words of permission the agent said itself.
- [What the user goes on to say while the agent begins, in the words the agent's sentence begins with, is cut when the browser's version was cut there too] → the user says it again; permission to save is never what is left.
