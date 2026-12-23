## Decisions

### A request over the read-back saves

The user watches the form in the page while it is read. Someone who says "please create the contact" over the reading has seen enough, and reading it again does not make the save safer. Three things still have to hold: the reading of the current values has begun and the user heard some of it, the request came after that, and the message holds nothing else that could be about a value.

A bare "yes" is weaker: over the values it can be a reaction to one of them. It counts only when the values were heard to their end. The question after them does not have to be: a user who knows it answers early. After a "yes" over the values the agent asks only the question.

Alternative: ask the model whether the user agreed. Rejected as before: it can be talked into a save.

### A request is known by its words

The list of phrases fails on real speech ("Okay, you can create you please create the contact"). A request to create or save now counts when every word of the message belongs to a small vocabulary of agreement and courtesy. A word outside it, such as a name, "but", "not", "before" or "add", can be about a value, so the message is refused. Words that put the save off ("later", "wait", "one moment") and questions about oneself ("should I save it") are refused too. The old list stays for answers without such a request.

"Create the contact" alone can be the end of the agent's own question, misheard, so after that question it needs a word the agent did not say, such as "please" or "yes".

### Read only what changed

The user who heard the whole form knows the rest. The whole form is read for the first time, when the user asks for it, when most of it changed, and when the user objected and nothing changed. A reading that was cut off does not count as heard, so its values are read again.

### Compare the agent's words by their letters

"Tishiana" for "Tetiana" is an echo when it stands where the agent said the name, between words of the agent. The guard aligns the result with what the agent said from the start of a sentence on, and takes a word for the agent's when most of its letters agree, in a piece with four words in a row as the agent said them. An answer word or a number has to match exactly. A name on its own, or after "first name", stays the user's: it can be a correction.

### Begin the recording at the user's words

One result of the recognizer can begin with ten seconds of the agent. While its versions hold only the agent's words, the page moves the start of the recording forward, up to 1.5 seconds before the last such version.

## Risks

- [A value was misheard, and the user asks for the save without listening] → the value stands in the form they see; the agent names the stored values after the save.
- [A correction that sounds like the agent's word is taken for its echo] → only inside a longer piece of the agent's sentence.
- [Tested with the words of the real call, not with its sound] → a call on speakers before the merge.
