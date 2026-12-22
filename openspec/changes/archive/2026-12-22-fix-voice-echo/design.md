## Decisions

### Cut the echo off, do not drop the result

The recognizer joins the agent's sentence and the user's answer into one result. Dropping it loses the answer; passing it makes the model read its own words as the user's. The guard aligns the start of the result with the agent's sentences, word by word, and tolerates a misheard word in the middle. Only words from the start of a sentence on are cut, so a correction that repeats a piece from inside a read-back stays whole.

### Two unfamiliar words before the agent stops

The first interim words of an echo are often wrong ("hear" for "here"). Waiting for a second unfamiliar word costs a real interruption a fraction of a second. Words of an answer are exempt.

### 150 requests per call

The limit counts model requests, not the user's turns, and one form field can take a request. The call that ran out had used 40 in under four minutes. The time limit of 10 minutes and the daily token budget still cap the cost.

### `gemini-3.5-flash-lite`

It made 35 successful requests in one call on a free key, where `gemini-3.8-flash` was refused with 429 after four or five. Google publishes no numbers for the free tier.

## Risks

- [A user who repeats the agent's sentence and changes its last word, right after it ended, has the repeated part cut off] → the changed word still reaches the agent.
- [The guard was tested against phrases from one call, not on loudspeakers again] → a call on loudspeakers before the merge.
