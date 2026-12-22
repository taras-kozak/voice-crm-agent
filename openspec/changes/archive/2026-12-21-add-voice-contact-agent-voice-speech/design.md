## Context

Slice 7 of `add-voice-contact-agent`: speech output. The page it extends is slice 3 (`2026-12-21-add-voice-contact-agent-call-page`); the agent that reads the reports is slice 5 (`2026-12-21-add-voice-contact-agent-agent-loop`).

The agent adds a reply to its history only when the page reports it as spoken to its end, and tells the model what the user heard of a reply that was cut off. So the page must know how far a sentence got.

## Decisions

### One sentence at a time, queued on the page

The page hands the browser one utterance at a time and keeps its own queue. A cancel then knows exactly which sentence was being spoken and which ones never started, and each gets its own report.

### The spoken part comes from boundary events, else from the clock

A voice that runs on the device sends a boundary event at the start of each word, with the word's position in the text. The words before the last such position were heard. A voice that sends no boundary events (network voices) gives only a start time: the page then estimates the spoken part at one character per 65 milliseconds, cuts it back to a whole word and marks it approximate, and the agent's note to the model says "approximately".
The page prefers a US English voice on the device, then any English voice on the device, and otherwise leaves the choice to the browser. Chrome returns no voices to the first request, so the page asks for them when it loads.

### A sentence that cannot be spoken does not stop the call

Speech can fail (no voice, an engine error), and some voices never send the end event. Either would leave the agent waiting. A failed sentence, and one that has been "speaking" for longer than 4 seconds plus 200 milliseconds per character, counts as spoken: the transcript shows it in any case. The page cancels a sentence that ran out of that time, so the next one does not wait behind it in the browser and End call leaves nothing playing.

This also holds for a read-back: with a broken voice, the details on the transcript count as heard and a "yes" can save them, as in a browser without speech. Reporting the failure as cut off instead would read as an interruption after every reply and read-back, and a user without a working voice could never save.

### The interrupt goes before the reports

A report wakes an agent that waits to speak its next sentence or to start its next action, so a report that arrives before the interrupt can start either. A final reply can wait in the page's queue while an earlier sentence is spoken. Its empty report alone makes the agent record an interruption with nothing heard, so the page sends `interrupt`, with the part of the sentence being spoken, before the reports.

### The end of the call does not shorten the transcript

The goodbye may be the only word on whether the contact was saved, and the server's time for it is limited. So on `call_ending` the page drops what it was still saying and speaks the goodbye at once, and a goodbye that is cut off all the same stays whole in the transcript. Only the user's interruption cuts a line.

### Testing

The page tests replace the browser's speech objects with a stand-in before any page script runs: a synthesizer that speaks one utterance at a time and lets the test say where the voice is and when it ends. The page code under test is the real bundle. The tests assert what the server receives (`speech_done`, `interrupt`), what the stand-in was asked to do, and which transcript lines are marked as cut off.
Fifteen deliberate breakages each failed a test: speech left playing after a cancel, boundary events ignored, no voice chosen, a report sent before the voice ended, waiting sentences not reported, a typed line that does not stop speech, speech left on at the end of a call, an estimate not marked approximate, a timed-out sentence left playing, the interrupt sent after the reports, voices not requested up front, a goodbye cut in the transcript by the end of the call, a goodbye queued behind an older sentence, a sentence's boundary taken for a word's, a speech error ignored.

By hand, in Chrome 160 on macOS with the volume of each utterance set to zero: the voice "Samantha" (on the device) sent a boundary event for every word; five sentences were spoken in order and each reported when it ended; Escape three seconds into a long sentence gave the words up to the last boundary, and the transcript line was cut there.

## Risks / Trade-offs

- A long sentence can take longer to speak than the agent waits for its report (6 seconds, or 80 milliseconds per character when that is longer): the read-back of three fields took 8.6 seconds in Chrome. The agent then sends its next sentence while the read-back is still being spoken; the page queues it, so the user hears them in order, and the read-back still counts only once the page reported it as complete.
- The estimate for voices without boundary events is rough: speech rate differs between voices.
- Not heard by a person yet: the hand run was silent. Task 5.7 (the reviewer scenarios by voice) covers that.
