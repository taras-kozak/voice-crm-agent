## ADDED Requirements

### Requirement: Log into the EspoCRM demo

The driver SHALL open the configured EspoCRM URL in Chromium, log in as the demo administrator, and report the session ready only when the main navigation bar is visible.

#### Scenario: Login succeeds

- **WHEN** the driver starts against `https://demo.us.espocrm.com/`
- **THEN** the login form is submitted, the navbar link to `#Contact` is visible, and the driver returns `ready`

#### Scenario: Demo unreachable

- **WHEN** the demo does not show the login form or the navbar within the configured timeout
- **THEN** the driver returns an error that names the step that failed, and no later action runs

### Requirement: Create-contact actions

The driver SHALL provide these actions: open the Contacts list, start a new contact, fill form fields, pick an existing account, clear the account, list accounts, read the form, save, cancel, find contacts and open a record. Each action SHALL return what it observed on the page after it ran, not what it attempted.

#### Scenario: Fill fields

- **WHEN** `fillForm` receives first name "Anna", last name "Kovalenko" and email "anna@example.com"
- **THEN** the result lists the value each input holds afterwards, read from the page, and these are "Anna", "Kovalenko" and "anna@example.com"

#### Scenario: Unknown field

- **WHEN** `fillForm` receives a field name the form does not have
- **THEN** that field is reported as not filled with the reason, and the other fields are still filled

#### Scenario: Action on the wrong page

- **WHEN** `fillForm` is called while the browser is not on `#Contact/create`
- **THEN** the action fails with an error that names the current page, and nothing is typed

### Requirement: Filling a field replaces its value

`fillForm` SHALL clear a field before typing into it, so the field holds exactly the new value, and SHALL clear a field that receives an empty value.

#### Scenario: Correction of a filled field

- **WHEN** the first name holds "Anna" and `fillForm` receives first name "Hanna"
- **THEN** the field holds "Hanna", not "AnnaHanna"

#### Scenario: Field removed

- **WHEN** the phone holds "050 123 45 67" and `fillForm` receives an empty phone
- **THEN** the phone field is empty, and the result reports it as empty

### Requirement: Account selection through the autocomplete

The driver SHALL link an account only by choosing an existing account from the EspoCRM autocomplete, typing the name with real key presses. Selecting an account while another is linked SHALL replace the link, and `clearAccount` SHALL remove it.

#### Scenario: One match

- **WHEN** `selectAccount` receives "Stratabiz" and the autocomplete offers exactly one entry with that name
- **THEN** the entry is chosen and the result reports the linked account name read from the field

#### Scenario: No match or several matches

- **WHEN** the autocomplete offers no entry, or several entries match
- **THEN** nothing is chosen, the field is cleared, and the result lists the entries offered so the agent can ask the user

#### Scenario: Account changed

- **WHEN** "Stratabiz" is linked and `selectAccount` receives "Janeville"
- **THEN** the field holds "Janeville" only

#### Scenario: Account names for a misheard name

- **WHEN** `listAccounts` is called
- **THEN** it returns the names of the demo's accounts, read through EspoCRM's REST API in the same browser session, at most 50

### Requirement: Save and verify

The driver SHALL save only through the form's Save button. It SHALL read the form just before the click, move the cursor to the button, check the abort signal once more, and only then click. After the click it SHALL wait for either the record view or an error shown by EspoCRM, SHALL read the stored record back through EspoCRM's REST API in the same browser session before reporting success, and SHALL compare each stored value with the value the form held. When the click was made but the stored record could not be read back, the result SHALL be `unknown`, never a success or a plain failure.

#### Scenario: Saved

- **WHEN** Save is clicked on a valid form
- **THEN** the browser reaches `#Contact/view/<id>`, `GET api/v1/Contact/<id>` returns the record, and the result holds the id, the stored values and the list of fields whose stored value differs from the form, which is empty

#### Scenario: Stored value differs

- **WHEN** EspoCRM stores the phone in another format than the form held
- **THEN** the result is a success that names the phone with both values

#### Scenario: Aborted before the click

- **WHEN** the abort signal fires while the cursor moves to the Save button
- **THEN** Save is not clicked, and the result says the contact was not saved

#### Scenario: Save not confirmed

- **WHEN** Save was clicked, and neither the record view nor an error appears in time, or the read of the stored record fails
- **THEN** the result is `unknown`: it says the contact may be stored and carries the record id when the browser showed one

#### Scenario: Validation error

- **WHEN** EspoCRM shows a validation message (for example, the required last name is empty)
- **THEN** the result is a failure that quotes the message and names the field, and the form stays open

#### Scenario: Possible duplicate

- **WHEN** EspoCRM shows its duplicate dialog
- **THEN** the dialog is closed without creating the record, and the result lists the existing contacts it named

### Requirement: Navigation stays inside the demo

The driver MUST accept a record id only when it matches the EspoCRM id format (letters and digits, up to 24 characters; the demo's ids have 17), MUST encode search text before it enters a URL, and MUST NOT navigate to an address outside the configured EspoCRM URL.

#### Scenario: Id that is not an id

- **WHEN** `openRecord` receives `../../Admin` or a full URL
- **THEN** the action fails with "not a record id", and the browser does not navigate

### Requirement: Waits target page state

The driver MUST wait for a locator, URL or network response to decide that the application is ready. Fixed delays SHALL be used only to pace the visible cursor and typing.

#### Scenario: Slow demo

- **WHEN** the demo takes 8 seconds to render the create form and the action timeout is 15 seconds
- **THEN** the action succeeds without retrying

### Requirement: Visible cursor and highlight

The driver SHALL show a cursor overlay inside the page that moves to each element before the driver clicks or types there, and SHALL be able to outline an element on request.

#### Scenario: Click is shown

- **WHEN** the driver clicks the "Create Contact" button
- **THEN** the overlay cursor is at the button's position in the frame captured just before the click

### Requirement: Live check leaves the demo clean

The live check SHALL create its contact under a name that is unique to the run, and SHALL delete every contact under that name through EspoCRM's REST API at the end of the run, whether the run passed or failed, unless it is asked to keep the record. After a save that ended as `unknown`, the check SHALL repeat the search until it finds the contact or the action timeout has passed, and SHALL NOT take an empty search as proof that nothing was stored. When the cleanup fails or stays unproven, the check SHALL fail and name what is left, or the name to search for.

#### Scenario: Three runs in a row

- **WHEN** `pnpm check:live` runs three times in a row
- **THEN** no run meets the duplicate dialog, and no contact of the three stays in the demo

#### Scenario: Verification fails after the save

- **WHEN** the contact is stored and the check then fails before verifying it
- **THEN** the cleanup finds the contact by the run's name and deletes it, and the check still reports its first failure

#### Scenario: Save finishes after the first search

- **WHEN** the save ended as `unknown`, the first search finds nothing, and EspoCRM stores the contact a moment later
- **THEN** a repeated search finds the contact and deletes it

#### Scenario: Unknown save and nothing found

- **WHEN** the save ended as `unknown` and no search finds the contact before the action timeout passes
- **THEN** the check fails and prints the run's name to look for

#### Scenario: Delete fails

- **WHEN** EspoCRM refuses to delete the run's contact
- **THEN** the check fails and prints the address of the record that is left
