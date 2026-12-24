## Decisions

- **A cut-off address blocks the earlier ones only while it is the latest message.** After "No, anna@", the words "keep the old one" bring back an address the user did give. Refusing it until they spell it again would ask them twice, and telling such words from others is the model's work.
- **An emptied form keeps its contact until a new one is started.** The user may only be starting over with the same person. When `start_new_contact` follows, the boundary is the message that emptied the form, as before.
- **Only "hundred" is read as digits.** "Double", "twenty" and the like need a decision of their own.

## Risks

- After "No, anna@" and a message without an address, such as "wait", the model can type the old address again. The user gave that one, and the read-back shows it.
- When the model empties the form and fills it for another person without `start_new_contact`, the words about the first one still count.
- "No, not anna@example.com, anna@" lets the rejected address through: the message holds it whole, and telling a refusal from a request is the model's work.
- Rare ways let an address made up for the next contact through: the action that emptied the form reported a failure, the form could not be read after its account was removed, or the user gave another address between emptying the form and starting the next contact, for example in a search.
