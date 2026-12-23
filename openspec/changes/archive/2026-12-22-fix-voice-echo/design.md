## Decisions

### Cut the echo off, do not drop the result

The recognizer joins the agent's sentence and the user's answer into one result. Dropping it loses the answer; passing it makes the model read its own words as the user's. The guard aligns the start of the result with the agent's sentences, word by word, and tolerates a misheard word in the middle. Only words from the start of a sentence on are cut, so a correction that repeats a piece from inside a read-back stays whole.

### Words shown before the agent's voice stay the user's

The final version of the user's words can come after the agent has begun a sentence that repeats them. The page keeps the words it showed while no voice could be heard and does not compare them with that sentence. What follows them is cut only when it begins like a sentence of the agent: a short remainder is easily "mostly" the agent's words, and cutting it could turn "save it but change the last name" into "save it". When only permission to save would be left, the whole result is sent. One word alone can be a noise, so a longer result that begins with it is compared as a whole. The last of three or more words may still change, since the recognizer writes a word before it is said to its end.

### Two unfamiliar words before the agent stops

The first interim words of an echo are often wrong ("hear" for "here"). Waiting for a second unfamiliar word costs a real interruption a fraction of a second. Words of an answer are exempt.

### 150 requests per call

The limit counts model requests, not the user's turns, and one form field can take a request. The call that ran out had used 40 in under four minutes. The time limit of 10 minutes and the daily token budget still cap the cost.

### `gemini-3.5-flash-lite`

It made 35 successful requests in one call on a free key, where `gemini-3.8-flash` was refused with 429 after four or five. Google publishes no numbers for the free tier.

## Risks

- [A user who repeats the agent's sentence word for word and changes one inside it can lose the changed word: "first name Hanna last name Testenko with an H" over "First name: Anna. Last name: Testenko."] → a misheard echo looks the same. The read-back starts with "Here is what the form holds", so a correction of it is not cut, and the next read-back shows the old value.
- [A user who repeats a short sentence of the agent right after it and changes only its last word ("the last name is Shevchenko") is taken for the echo] → they say it again; after a second of silence it passes.
- [An echo that is misheard in the middle, or that starts inside a read-back, and is followed by "yes" is sent whole, so the save is refused] → the question is asked again, and a name the recognizer always mishears can be refused each time; saving after a swallowed "no" would be worse.
- [A browser voice without word events reports an estimate, and its echo can pass when the voice got more than two words further] → it reaches the agent as a few stray words.
- ["No" or "okay" from the middle of a sentence counts as the user's when the words on both sides of it are misheard, or the word before it when nothing follows yet] → the agent stops for nothing; swallowing the user's "no" would be worse.
- [A name before the agent's next "Okay," that is misheard as two words stops the agent] → it stops for nothing and goes on after five seconds.
- [A lone "no" over a sentence of the agent that itself begins with "No" is taken for the echo] → the same word is all there is to compare; "no no" or "no, wait" stops the agent, and so does the button. The same goes for a "no" after a misheard name when the sentence after that name begins with "No".
- [The browser ends the first part of a result and corrects its first moved word or its word count in the same step, or splits it in two steps: the rest counts as said now] → an echo in it can reach the agent as a stray message; dating new words of the user back could lose them.
- [Words the browser first reports after the agent has begun, or whose earlier words it rewrites, are compared as a whole] → they cannot be told from an echo; the user says them again.
- [An echo first heard more than a second after its sentence, or two noise words, count as the user's, also when the next sentence begins before their final result] → they reach the agent as a stray message, as they already do in silence.
- ["Hold on" before the question's echo is dropped with it when nothing else follows] → "hold" is too close to the "holds" of every read-back; said over the agent it still stops the agent as two words.
- [One misheard word after a question's echo is sent as an answer] → losing a one-word answer is worse.
- [A long call can use a large part of the daily token budget: every request counts its whole context] → the budget still stops new requests.
- [The guard was tested against phrases from one call, not on loudspeakers again] → a call on loudspeakers before the merge.
