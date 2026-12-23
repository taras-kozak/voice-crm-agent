## Decisions

### A request over the read-back saves

The user watches the form in the page. Someone who says "please create the contact" once it is filled, or over the reading, has seen enough, and reading it does not make the save safer. Two things still have to hold: the request came after the last change to the form, and the message holds nothing else that could be about a value. "And save it" said together with the details comes before the change, so the form is still read.

A bare "yes" is weaker: over the values it can be a reaction to one of them. It counts only when the values were heard to their end. The question after them does not have to be: a user who knows it answers early. After a "yes" over the values the agent asks only the question.

Alternative: ask the model whether the user agreed. Rejected as before: it can be talked into a save.

### A request is known by its words

The list of phrases fails on real speech ("Okay, you can create you please create the contact"). A request to create or save now counts when every word of the message belongs to a small vocabulary of agreement and courtesy. A word outside it, such as a name, "but", "not", "before" or "add", can be about a value, so the message is refused. Words that put the save off ("later", "wait", "one moment") and questions about oneself ("should I save it") are refused too. The old list stays for answers without such a request.

"Create the contact" alone can be the end of the agent's own question, misheard, so after that question it needs a word the agent did not say, such as "please" or "yes". "So create this contact" is not enough: "Shall I" can come back as "so".

### Read only what changed

The user who heard the whole form knows the rest. The whole form is read for the first time, when the user asks for it, when every value in it is new, and when the user objected and nothing changed. A reading that was cut off does not count as heard, so its values are read again.

### Compare the agent's words by their letters

"Tishiana" for "Tetiana" is an echo when it stands where the agent said the name, between words of the agent. The guard aligns the result with what the agent said from the start of a sentence on, and takes a word for the agent's when most of its letters agree, in a piece with four words in a row as the agent said them. An answer word or a number has to match exactly. A name on its own, or after "first name", stays the user's: it can be a correction. Two corrected values in a row, as close as that to the agent's, cannot be told from its voice: they are ignored, and of "first name Tatiana last name Testenko yes" only the "yes" is sent. "Save it" or "hold on" said exactly where the agent says a name is dropped too, since a name can come back like that.

### Begin the recording at the user's words

One result of the recognizer can begin with ten seconds of the agent. While its versions hold only the agent's words, the page moves the start of the recording forward, up to 1.5 seconds before the last such version.

### Do not let the agent interrupt itself

Its own "I've saved ..." came back with the name written as other words, stopped it, and left no words of the user's. The model then said the sentence again, three times over. Now a word in the place of a name does not count as new, a final result that can be the agent's waits for the text of its recording while the agent speaks on, and the note about an interruption without words tells the model not to repeat itself. Once the contact is saved, words no longer hold a save that is done. Words that can be the agent's do not hold a save on an earlier "yes" either, until their recording shows a word of the user's. A short correction over "Saving Anna Testenko now" ("last name Bondarenko") can therefore come too late; a "no", "wait" or "change" still stops the save at once.

Words that were shown before the agent's voice cannot be its own: they stop it at once, or when they are sent, without waiting for that text. Words that can be its own are recorded also when it is not known when they began. Such a recording can lack the user's first words, so its text only tells whose the words are, and the server gets the browser's.

Alternative: stop at once and go on when nothing was said. Rejected: the browser's voice cannot resume in the middle of a sentence.

## Risks

- [A value was misheard, and the user asks for the save without listening] → the value stands in the form they see; the agent names the stored values after the save.
- [A correction that sounds like the agent's word is taken for its echo] → only inside a longer piece of the agent's sentence; "no", "please" or "change" in front gets through.
- [Tested with the words of the real call, not with its sound] → a call on speakers before the merge.
