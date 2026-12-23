## Decisions

- **The model judges consent, the code judges facts.** This reverses an earlier decision ("ask the model whether the user agreed: rejected, it can be talked into a save"). In the call that led here the model was right every time and the list wrong every time. What a model cannot see, such as a change to the form after the user spoke, stays in code.
- **A bare "yes" over the values may save.** The form is on the screen, and the model knows what it asked. It used to be refused because it could be about one value.
- **Half of the quoted words are enough.** The quote is there to tie the call to the latest message, not to prove the wording. An exact match refused quotes the model had tidied up.
- **The page keeps its word lists.** There they only help to tell a quick answer from an echo, and to stop a save the user takes back. A phrase they do not know still reaches the model.

## Risks

- The model can take a message for consent that is not. The save cannot be undone here. The prompt names the cases that are no consent, and the last tries of a voice test are the check: a scripted model cannot show this.
- After a correction the model missed, only the question is asked and the old value is not read again. The user sees the form, and can ask to hear it.
