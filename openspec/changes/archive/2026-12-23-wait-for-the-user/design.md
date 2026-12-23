## Decisions

- **The recording is written down after 1.2 seconds, no longer 0.4.** How words shown late are matched to a message depends on the time between this moment and the sending. It stays 0.3 seconds, as it was tested; after an unfinished sentence it is 1.3 (it was 1.1).
- **No exception for "yes" and "no".** "No" is often the beginning of a correction.
- **A refusal stops the agent at its first word.** The "no" itself now leaves 1.5 seconds later, and a save cannot be undone. The page knows only plain permissions, so a refusal counts after any message while a form is open.

## Risks

- Every answer comes at least 0.8 seconds later than before, and a short one 1.5. When the browser shows a word more than a second after it was said, the wait begins anew from there.
