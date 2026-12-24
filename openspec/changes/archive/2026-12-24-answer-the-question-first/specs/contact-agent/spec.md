## ADDED Requirements

### Requirement: The user's question is answered first

When the user's latest message asks something, the system prompt SHALL tell the agent to answer that before it calls `read_back`, and to call it only after the user has spoken again. A request to hear the form SHALL be answered with `read_back` itself. When the user asks what the agent has done, the agent SHALL say whether the contact on the form is saved, and that it may be saved when the CRM did not confirm the save.

#### Scenario: A question together with a new contact

- **WHEN** the user says "Add a contact called Omar Testenko. Which accounts can I choose from?"
- **THEN** the agent fills the form and names the accounts, and does not ask whether to save in the same turn

#### Scenario: A question about what was done

- **WHEN** the form is filled, no save was tried, and the user asks "What have you filled in so far?"
- **THEN** the agent names what is filled and says that the contact is not saved yet
