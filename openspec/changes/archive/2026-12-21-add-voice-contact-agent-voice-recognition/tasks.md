Slice 8 of `add-voice-contact-agent`: speech recognition, the second half of task group 5. The numbers are the parent's.

## 5. Voice

- [x] 5.1 Add speech recognition with interim results, final results sent as `user_text`, recognition activity reported while the user speaks, restart when the browser ends recognition, and the disabled microphone state with a reason where unsupported
- [x] 5.3 Add barge-in by voice: cancel speech locally on a guarded interim result, then send `interrupt` with the spoken prefix, on the path the Interrupt button and Escape already use
- [x] 5.4 Add the echo guard for interim and final results with its one-second tail, and unit-test it with sentences that should and should not pass ("shall I create this contact" after the agent said it; "no, Hanna Kovalenko" over "The contact is Anna Kovalenko")
- [x] 5.6 Release the microphone on End call and on disconnect

Task 5.7 (the reviewer scenarios by voice, with a recording) stays in the parent: it needs a person at a microphone.
