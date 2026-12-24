## Decisions

- **A contact begins with the message that ended the one before it.** "Yes, and then add Olha, olha at example dot com" confirms one contact and describes the next, so that message counts for the next one too.
- **Earlier words count when they hold the value.** Refusing all of them would make the user repeat an address they gave for two contacts at once. Any sign of an address is not enough there: that was the fault.
- **Accepted values count as given.** After a save that nothing confirmed, or a dropped form, the same contact can be typed again. A misheard address, repaired by the model, is not in the user's words as written.
- **The text next to an action is not spoken.** Speaking it would put a sentence between the user's words and the action, often one that says the same as `say`. A note costs no request: the results of the actions go to the model anyway. After a read-back they go with the user's answer, and so does the note.
- **No comparison for the contact in progress.** Speech arrives misheard, so the value there can differ from the words for good reasons.

## Risks

- An address that was misheard and said before the first contact was saved, but meant for the second, is refused once, and the agent asks for it.
- The model can still give the second contact the address of the first: the user said that one.
- Within one contact, an address the model changes is not noticed by this check. The form on the screen and the read-back show it.
- How often Gemini writes text next to an action is not known. The log will tell.
