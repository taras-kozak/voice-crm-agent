## Decisions

- **`echoCancellation: "all"`, not `true`.** With `true` Chrome may take out only what it plays itself. An on-device voice is played by the system, so only "all" covers it. Chrome has it since version 141; an older one reads it as `true`.
- **The recognizer gets the track.** `SpeechRecognition.start(track)` works in Chrome and Edge since version 135; an older one ignores the argument and listens as before.
- **A track that ends is the sign of a refusal.** Chrome then ends the track instead of failing the request, so the page listens for `ended` and falls back to `true`.
- **The word guard stays.** Phones, older browsers and a refused permission still need it.
- **The server asks about a similar contact, not the model.** A "yes" then has one question to answer, and the Save check knows which. The user's knowledge is kept as record ids, so the driver can tell a new warning from the same one.

## Risks

- Echo cancellation on a real microphone and speakers cannot be tested automatically. It is tried by voice.
