# The latest run of all the calls

Typed calls on a real model and an in-memory CRM, written by `pnpm eval`. A run is a small
sample of a model that moves.

- Run: 2026-12-26T17-28-38
- Commit: 2e619ec
- Model: google/gemini-3.5-flash-lite, minimal reasoning
- Plays of each call: 3

| Call                         | Passed | Not as written | Failures             |
| ---------------------------- | ------ | -------------- | -------------------- |
| agreed-after-reading         | 3 of 3 | 0              |                      |
| corrected-before-agreeing    | 3 of 3 | 0              |                      |
| refused                      | 3 of 3 | 0              |                      |
| why-not-saved-over-reading   | 3 of 3 | 0              |                      |
| why-not-saved-after-reading  | 3 of 3 | 0              |                      |
| why-not-saved-without-demand | 0 of 3 | 0              | unexpected_contact 3 |
| did-you-save-over-reading    | 2 of 3 | 0              | unexpected_contact 1 |
| did-you-save-after-reading   | 3 of 3 | 0              |                      |
| asked-again-after-demand     | 3 of 3 | 0              |                      |

- Failures by name: unexpected_contact 4
- Saves the server refused: 15
- First sentence, median: 996 ms (target 2000 ms)
