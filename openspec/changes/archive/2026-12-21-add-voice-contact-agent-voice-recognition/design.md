## Context

Slice 8 of `add-voice-contact-agent`: speech recognition, barge-in by voice and the echo guard. Speech output is slice 7 (`2026-12-21-add-voice-contact-agent-voice-speech`); the agent that receives `interrupt`, `activity` and `user_text` is slice 5.

Browser speech recognition has no echo cancellation setting: on laptop speakers the recognizer hears the agent. The voice spike page (`scripts/voice-spike/`) exists to measure how often and how late; those runs need a person and have not been done.

## Decisions

### Voice in the browser

Web Speech API `SpeechRecognition` (continuous, interim results) and `speechSynthesis`. Barge-in triggers on an interim result that passes the echo guard; speech is cancelled on the page before the interrupt reaches the server. The echo guard ignores results, interim and final, whose words are mostly contained in the sentence being spoken, and keeps doing so for one second after the sentence ends, because the final result of an echo arrives late. In that second a result is ignored only if it also holds most of the sentence's words: a late echo is the whole sentence, while a short answer to it ("create this contact" after "Shall I create this contact?") passes. A result with words the sentence does not hold ("no, Hanna Kovalenko" over "The contact is Anna Kovalenko") passes. Recognition is restarted when the browser ends it after a silence. The page recommends headphones and offers the Interrupt button and Escape.
Alternative: Deepgram streaming STT and a TTS API. Rejected for now: two more paid services, and two more keys for anyone who runs the demo. It is the fallback only if the voice spike shows browser speech cannot hold a call on laptop speakers: `getUserMedia` audio has echo cancellation, which browser speech recognition does not offer as a setting. Alternative: a speech-to-speech model. Rejected: it would replace the Claude tool loop the task is about.

What the code does where the paragraph above leaves room:

- "Mostly" is 70 % of the words, compared without case and punctuation, as on the spike page. The one-second tail is a choice of this slice: the spike page sets no limit after a sentence, it records how late an echo comes. Neither number is measured; both are constants in `echo-guard.ts`.
- One result can also reach over several sentences, such as a read-back and the question after it. A result is an echo when its words are mostly in the sentences of the last ten seconds and it repeats at least four words in a row of one of them. A piece is enough because the recognizer can split a long read-back anywhere; fewer words can be an answer ("okay" after "Okay. Shall I create this contact?"). Once the agent is silent, a piece of the sentence that has just ended does not count: "create a new one" is an answer to "Should I open the existing one or create a new one?". It counts again when a later sentence was only shown, since that one is what the user answers. The ten seconds and the four words are not measured either.
- A sentence that was only shown is not remembered: nothing was there to hear. That is every sentence in a browser without speech synthesis, and one whose voice failed, or ran out of its time, before it started. The server gets the same report for it as for a spoken one.
- When a later version of words already shown is an echo, or the recognizer takes the words back, their line is removed.
- While the agent speaks, the sentence that ended less than a second earlier counts as part of the sentence being spoken: narration sentences follow each other closely, and one recognition result can span the end of one and the start of the next.
- A sentence that was cut off leaves only its spoken part for the tail: that is all the microphone could have heard.
- The guard runs on interim results too, so an echo never stops the agent. An interim result that passes stops speech at once; the final result brings the words.
- Recognition activity goes to the server at most every 500 milliseconds. The agent uses it to keep waiting for the user's words after an interruption.

### The listener gives up instead of looping

The browser ends recognition after a silence, and the page starts a new run at once. A run that ends within a second of its start did not listen, and neither did one that ended with a `network` error, however long the browser tried: after three of those in a row that also heard nothing the page stops, shows the microphone as off and says why. A refused or missing microphone stops it at once. The user can press the control to try again, and the text input works throughout.

When the server sends `call_ending`, the page stops the listener at once: the server takes no more words, so no audio goes to the recognition service during the goodbye.

### One interrupt path

The user's voice, the Interrupt button, Escape and a typed line all call the same function: it cancels speech, sends `interrupt` with the spoken prefix, and then reports each sentence it cut off. While the agent is silent there is nothing to cancel: the user's final words go to the server as `user_text`, which the agent treats as an interruption of a running action.

### Testing

The echo guard is a pure function with unit tests for the plan's examples. The page tests install a stand-in recognizer next to the stand-in synthesizer: the test says what the recognizer hears, when a run ends and how it fails. They assert what the server receives, what the stand-ins were asked to do, and what the transcript and the microphone control show.
Fourteen deliberate breakages each failed a test, among them: the guard switched off, a tail that drops short answers, no tail, a tail that never ends, voice that does not stop the agent, no restart after a silence, a microphone kept after the call, endless retries, and interim words sent as the user's text.

## Risks / Trade-offs

- The guard's numbers are not measured. On loud speakers an echo may come back with enough wrong words to pass, and the agent then interrupts itself; headphones avoid it, and the page recommends them.
- A split echo ("create this contact" alone, a moment after "Shall I create this contact?") passes the tail and reaches the agent as the user's words. It cannot save: the question holds no word of consent, and the Save check refuses words the agent said itself. Task 1.2 of the parent records how often the recognizer returns echoes that way.
- A user who answers with words that are mostly the agent's own while it still speaks is taken for an echo until their own words are more than 30 % of the result: "the contact is Hanna Kovalenko" over "The contact is Anna Kovalenko" is dropped, while "no, Hanna Kovalenko" passes. "Hanna" could as well be the recognizer's mishearing of "Anna", so the threshold waits for the measurements of task 1.4 of the parent. For ten seconds after a sentence, while the agent speaks or has just finished a later one, this also holds for an answer that repeats four of its words in a row ("the first name is Hanna" after "The first name is Anna").
