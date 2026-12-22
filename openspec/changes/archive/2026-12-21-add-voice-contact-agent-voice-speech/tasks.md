Slice 7 of `add-voice-contact-agent`: speech output, the first half of task group 5. The numbers are the parent's.

## 5. Voice

- [x] 5.2 Add the speech queue with a local voice preferred, boundary tracking of the spoken prefix, the time-based estimate where no boundary event arrives, and `speech_done` for every sentence
- [x] 5.3 (the part without the microphone) Cancel speech locally on the Interrupt button, on Escape and on a typed line, then send `interrupt` with the spoken prefix
- [x] 5.5 Show cut-off sentences and action lines in the transcript; check the `aria-live` region and keyboard order
- [x] 5.6 (the part without the microphone) Stop speech on End call and on disconnect
