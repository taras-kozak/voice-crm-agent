# The latest run of the evals

Typed calls on a real model and an in-memory CRM, written by `pnpm eval`. A run is a small
sample of a model that moves.

- Run: 2026-12-26T16-33-10
- Commit: 5f21b59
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
| did-you-save-over-reading    | 3 of 3 | 0              |                      |
| did-you-save-after-reading   | 3 of 3 | 0              |                      |
| asked-again-after-demand     | 2 of 3 | 0              | server_error 1       |

- Failures by name: server_error 1, unexpected_contact 3
- Saves the server refused: 16
- First sentence, median: 767 ms (target 2000 ms)
