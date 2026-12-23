## MODIFIED Requirements

### Requirement: Save and verify

The driver SHALL save only through the form's Save button. It SHALL read the form just before the click, move the cursor to the button, check the abort signal once more, and only then click. After the click it SHALL wait for either the record view or an error shown by EspoCRM, SHALL read the stored record back through EspoCRM's REST API in the same browser session before reporting success, and SHALL compare each stored value with the value the form held. The caller MAY name the similar contacts the user already knows; when EspoCRM's duplicate dialog lists only those, the driver SHALL create the contact through the dialog's own button, unless the abort signal has fired by the time the cursor reached that button: then the dialog is closed as for any other duplicate. When the button cannot be pressed, the dialog SHALL be closed too, and the result SHALL be a plain failure that says so. Once the click was made, a result that is not confirmed SHALL be `unknown`, never a success or a plain failure.

#### Scenario: Saved

- **WHEN** Save is clicked on a valid form
- **THEN** the browser reaches `#Contact/view/<id>`, `GET api/v1/Contact/<id>` returns the record, and the result holds the id, the stored values and the list of fields whose stored value differs from the form, which is empty

#### Scenario: Stored value differs

- **WHEN** EspoCRM stores the phone in another format than the form held
- **THEN** the result is a success that names the phone with both values

#### Scenario: Aborted before the click

- **WHEN** the abort signal fires while the cursor moves to the Save button
- **THEN** Save is not clicked, and the result says the contact was not saved

#### Scenario: Validation error

- **WHEN** EspoCRM shows a validation message (for example, the required last name is empty)
- **THEN** the result is a failure that quotes the message and names the field, and the form stays open

#### Scenario: Possible duplicate

- **WHEN** EspoCRM shows its duplicate dialog, and it lists a contact the caller did not name
- **THEN** the dialog is closed without creating the record, and the result lists the existing contacts it named

#### Scenario: Known duplicate

- **WHEN** EspoCRM shows its duplicate dialog, and the caller named every contact in it
- **THEN** the contact is created beside them, and the result is that of any other save

#### Scenario: Duplicate dialog does not close

- **WHEN** EspoCRM shows its duplicate dialog and closing it fails
- **THEN** the result is a plain failure that lists the existing contacts: the dialog stands before the record is created

#### Scenario: No outcome in time

- **WHEN** after the click neither the record view, a validation message nor the duplicate dialog shows within the action timeout, reading what the page shows fails (the page stops answering, or the browser is closed), or the record view shows but reading the record back fails or finds no record
- **THEN** the result is `unknown`: it says the contact may be stored, carries the record id when the browser showed one, and is never reported as a plain failure that invites a second save
