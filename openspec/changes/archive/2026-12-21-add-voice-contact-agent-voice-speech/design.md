## Context

Slice 7 of `add-voice-contact-agent`: speech output. The page it extends is slice 3 (`2026-12-21-add-voice-contact-agent-call-page`); the agent that reads the reports is slice 5 (`2026-12-21-add-voice-contact-agent-agent-loop`).

The agent adds a reply to its history only when the page reports it as spoken to its end, and tells the model what the user heard of a reply that was cut off. So the page must know how far a sentence got.

## Decisions

### One sentence at a time, queued on the page

The page hands the browser one utterance at a time and keeps its own queue. A cancel then knows exactly which sentence was being spoken and which ones never started, and each gets its own report.

### The spoken part comes from boundary events, else from the clock

A voice that runs on the device sends a boundary event at the start of each word, with the word's position in the text. The words before the last such position were heard. A voice that sends no boundary events (network voices) gives only a start time: the page then estimates the spoken part at one character per 65 milliseconds, cuts it back to a whole word and marks it approximate, and the agent's note to the model says "approximately".
The page prefers a US English voice on the device, then any English voice on the device, and otherwise leaves the choice to the browser.

### A sentence that cannot be spoken does not stop the call

Speech can fail (no voice, an engine error), and some voices never send the end event. Either would leave the agent waiting. A failed sentence, and one that has been "speaking" for longer than 4 seconds plus 200 milliseconds per character, counts as spoken: the transcript shows it in any case.

### Testing

The page tests replace the browser's speech objects with a stand-in before any page script runs: a synthesizer that speaks one utterance at a time and lets the test say where the voice is and when it ends. The page code under test is the real bundle. The tests assert what the server receives (`speech_done`, `interrupt`), what the stand-in was asked to do, and which transcript lines are marked as cut off.
Eight deliberate breakages each failed a test: speech left playing after a cancel, boundary events ignored, no voice chosen, a report sent before the voice ended, waiting sentences not reported, a typed line that does not stop speech, speech left on at the end of a call, an estimate not marked approximate.

By hand, in Chrome 160 on macOS with the volume of each utterance set to zero: the voice "Samantha" (on the device) sent a boundary event for every word; five sentences were spoken in order and each reported when it ended; Escape three seconds into a long sentence gave the words up to the last boundary, and the transcript line was cut there.

## Risks / Trade-offs

- A long sentence takes longer to speak than the agent's 6-second wait: the read-back of three fields took 8.6 seconds in Chrome. The agent then sends its next sentence while the read-back is still being spoken; the page queues it, so the user hears them in order, and the read-back still counts only once it was heard to its end.
- The estimate for voices without boundary events is rough: speech rate differs between voices.
- Not heard by a person yet: the hand run was silent. Task 5.7 (the reviewer scenarios by voice) covers that.
