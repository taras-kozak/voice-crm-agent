## MODIFIED Requirements

### Requirement: Interruption before and after Save

The agent SHALL cancel a save when the interruption arrives before the driver clicks Save, and SHALL let a save finish once Save was clicked. When Save was clicked and the CRM did not confirm the save, the `tool_result` SHALL say that the contact may be saved and must not be saved again, and nothing SHALL tell the user it was not saved. As soon as the CRM confirmed a save, the server SHALL tell the user itself that the contact is saved, by the stored name, without waiting for the model, and the `tool_result` SHALL say that they were told. When that sentence was cut off, the next request SHALL tell the model that the user may not know of the save yet. The page SHALL show the save before that sentence. When the user interrupted before that sentence began, the server SHALL NOT speak it: the `tool_result`, or the later note of a save that did not report in time, SHALL NOT say that they were told, and the agent tells them. After a save the agent SHALL NOT claim it can change the saved record; this change has no edit action. The CRM shows the new record by itself after a save: the `tool_result` SHALL say so and that another contact starts from the Contacts list, unless it arrives late, as a note, since later actions may have moved the browser on, and the agent SHALL ask whether to add another contact, and offer neither to open that record nor to edit it.

#### Scenario: Interrupted before the click

- **WHEN** the cursor is moving to the Save button and the user says "Wait"
- **THEN** Save is not clicked, and the `tool_result` says "Not saved: the user interrupted"

#### Scenario: Save not confirmed

- **WHEN** Save was clicked and reading the stored record back fails
- **THEN** the `tool_result` says the contact may be saved and is not to be saved again, and a closing sentence at a limit says the save could not be confirmed

#### Scenario: Model slow after a save

- **WHEN** the CRM confirmed the save and the model takes seconds to reply
- **THEN** the user has already heard that the contact is saved, and the model's reply does not have to say it

#### Scenario: News of the save cut off

- **WHEN** the user interrupts the sentence that the contact is saved before its end
- **THEN** the next request says that they may not know it, so the agent tells them

#### Scenario: The question after a save

- **WHEN** a contact was saved
- **THEN** the `tool_result` says the browser is at the saved record, and the agent asks whether to add another contact without offering to open or edit that record

#### Scenario: A save that reports late

- **WHEN** the user interrupts after Save was clicked, the save does not report in time, and its result arrives after a new form was opened
- **THEN** the note tells of the save and the stored values, and does not say where the next contact starts

#### Scenario: Another contact after a save

- **WHEN** a contact was saved and the user asks for another one
- **THEN** the agent opens the Contacts list and then a new form

### Requirement: Measured response time

The agent SHALL log, for every turn that is not cut off by an interruption, the time from the server receiving the user's words to the start of the first request, to the first sentence sent for speech, and to the end of the turn. For every request to the model, one that failed or was stopped included, it SHALL log how it ended, how long it took, how many times it was tried again and how many tokens the model spent on thinking, once the API reported them, and whether a slow request was sent a second time and which of the two answered. The target is a median of 2 seconds or less from the server receiving the user's words to the first sentence sent for speech; the time speech recognition takes before that is not part of it.

#### Scenario: Timing in the agent check

- **WHEN** `pnpm check:agent` finishes
- **THEN** it prints the three timings for each turn and their medians, and says whether the 2-second target was met

#### Scenario: Slow reply

- **WHEN** the model was overloaded twice before it replied
- **THEN** the log holds the time that request took, two new tries, and the tokens spent on thinking

#### Scenario: No reply

- **WHEN** a request to the model fails after its new tries, or the user speaks before it replied
- **THEN** the log holds the time it took and the new tries, and says that it failed or was stopped

### Requirement: The loop on the Gemini API

On the call's key, the visitor's or the server's, the agent SHALL run its loop on the Gemini API with the model from `GEMINI_MODEL`, the thinking level from `GEMINI_THINKING_LEVEL` ("minimal" unless set, since the user waits in silence while the model thinks) and a limit on output tokens. A reply SHALL go back in the next request with its parts unchanged, thought signatures included, and every tool result SHALL name the tool it answers. A reply that ended for any reason but `STOP`, or a conversation the API blocked, SHALL be discarded like a truncated one, and a stream that closed before a reason to finish arrived SHALL count as a failed request. A request the API could not take (408 or 5xx, or no connection) SHALL be tried again: up to three more times, after 0.5, 1.5 and 3 seconds, when the API answered so, and once in all when there was no connection. One refused for a spent quota SHALL NOT. When nothing of a reply, and no error, came within 2 seconds at the thinking level "minimal", the same request SHALL be sent once more: the first complete reply that can be used SHALL be used and the other request stopped. A copy that fails SHALL NOT be tried again and SHALL change nothing for the first request. At a higher level the API is silent while the model thinks, so no copy SHALL be sent. A request that was still running when the other one's reply was used SHALL count against the daily token budget for at least as much as that reply, since it may be billed and has not reported it; one that had ended or failed SHALL count for what it reported. When the user stops both, each SHALL count for what it reported so far.

#### Scenario: Request that hangs

- **WHEN** Gemini stays silent on a request for 2 seconds and answers its copy at once
- **THEN** the user hears that reply, the first request is stopped, and only one reply is acted on

#### Scenario: Refused just before the copy is due

- **WHEN** Gemini refuses a request as overloaded shortly before the 2 seconds are over
- **THEN** it is tried again as usual, and no copy is sent

#### Scenario: Copy without a usable reply

- **WHEN** the copy ends with a reply that has to be discarded while the first request is still open
- **THEN** the agent waits for the first request and uses its reply

#### Scenario: Tool turn on Gemini

- **WHEN** a Gemini reply calls two tools, one of them with a thought signature
- **THEN** both tools run in order, and the next request holds that reply unchanged and then one user turn with two function responses in the same order

#### Scenario: Truncated reply on Gemini

- **WHEN** a Gemini reply holds a function call and ends with `MAX_TOKENS`
- **THEN** the tool does not run, and the agent tells the user it could not finish that step

#### Scenario: Spent quota

- **WHEN** the Gemini API answers 429
- **THEN** the request is not repeated, and the log holds the error's type and status only
