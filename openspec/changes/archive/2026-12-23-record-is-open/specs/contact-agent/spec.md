## MODIFIED Requirements

### Requirement: Interruption before and after Save

The agent SHALL cancel a save when the interruption arrives before the driver clicks Save, and SHALL let a save finish once Save was clicked. When Save was clicked and the CRM did not confirm the save, the `tool_result` SHALL say that the contact may be saved and must not be saved again, and nothing SHALL tell the user it was not saved. After a save the agent SHALL NOT claim it can change the saved record; this change has no edit action. The CRM shows the new record by itself after a save: the `tool_result` SHALL say so and that another contact starts from the Contacts list, unless it arrives late, as a note after later actions that may have moved the browser on, and the agent SHALL ask whether to add another contact, and offer neither to open that record nor to edit it.

#### Scenario: Interrupted before the click

- **WHEN** the cursor is moving to the Save button and the user says "Wait"
- **THEN** Save is not clicked, and the `tool_result` says "Not saved: the user interrupted"

#### Scenario: Save not confirmed

- **WHEN** Save was clicked and reading the stored record back fails
- **THEN** the `tool_result` says the contact may be saved and is not to be saved again, and a closing sentence at a limit says the save could not be confirmed

#### Scenario: The question after a save

- **WHEN** a contact was saved
- **THEN** the `tool_result` says the browser is at the saved record, and the agent asks whether to add another contact without offering to open or edit that record

#### Scenario: A save that reports late

- **WHEN** the user interrupts after Save was clicked, the save does not report in time, and its result arrives after a new form was opened
- **THEN** the note tells of the save and the stored values, and does not say where the next contact starts

#### Scenario: Another contact after a save

- **WHEN** a contact was saved and the user asks for another one
- **THEN** the agent opens the Contacts list and then a new form
