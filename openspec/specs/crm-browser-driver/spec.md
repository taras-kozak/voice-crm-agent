# crm-browser-driver Specification

## Purpose

How the agent acts in EspoCRM: one browser action per step of the create-contact workflow, each reporting what the page shows afterwards, a save that is verified against the stored record, and limits on where the browser may go.

## Requirements

### Requirement: Log into the EspoCRM demo

The driver SHALL open the configured EspoCRM URL in Chromium, log in as the demo administrator, and report the session ready only when the main navigation bar is visible.

#### Scenario: Login succeeds

- **WHEN** the driver starts against `https://demo.us.espocrm.com/`
- **THEN** the login form is submitted, the navbar link to `#Contact` is visible, and the driver returns the logged-in session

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

#### Scenario: Value the field cannot take

- **WHEN** `fillForm` receives a value longer than 500 characters, a control character, or a line break for a field other than the street and the description
- **THEN** that field is reported as not filled with the reason, nothing is typed into it, and the other fields are still filled

#### Scenario: Typing fails part-way

- **WHEN** typing into a field fails (the page stops answering, or the browser is closed)
- **THEN** the action fails, naming that field, the fields filled before it and the fields not reached, and returns the form as it stands when it can still be read

#### Scenario: Leaving a changed form

- **WHEN** `openContacts`, `cancel` or `openRecord` is called while the form holds changes, and EspoCRM asks whether to leave it
- **THEN** the question is answered yes, and the action succeeds only once the Contacts list, or the record view with no form field left, is shown

#### Scenario: Address already at the destination

- **WHEN** `openContacts` or `openRecord` is called while the address already names its destination, but an earlier move stopped half-way and the form, or its question, is still on screen
- **THEN** the question is answered yes, and the action succeeds only once that destination is shown

### Requirement: Filling a field replaces its value

`fillForm` SHALL clear a field before typing into it, so the field holds exactly the new value, and SHALL clear a field that receives an empty value.

#### Scenario: Correction of a filled field

- **WHEN** the first name holds "Anna" and `fillForm` receives first name "Hanna"
- **THEN** the field holds "Hanna", not "AnnaHanna"

#### Scenario: Field removed

- **WHEN** the phone holds "050 123 45 67" and `fillForm` receives an empty phone
- **THEN** the phone field is empty, and the result reports it as empty

### Requirement: Account selection through the autocomplete

The driver SHALL link an account only by choosing an existing account from the EspoCRM autocomplete, typing the name with real key presses, and only the entry whose name equals the requested one, ignoring case and outer spaces. Selecting an account while another is linked SHALL replace the link once the new one is linked, and `clearAccount` SHALL remove it.

#### Scenario: One match

- **WHEN** `selectAccount` receives "Stratabiz" and the autocomplete offers exactly one entry with that name
- **THEN** the entry is chosen and the result reports the linked account name read from the field

#### Scenario: No match or several matches

- **WHEN** the autocomplete offers no entry with exactly that name ("Strata" offers only "Stratabiz"), or several entries carry it
- **THEN** nothing is chosen, the typed text is cleared, an account linked before stays linked, and the result lists the entries offered so the agent can ask the user

#### Scenario: Account changed

- **WHEN** "Stratabiz" is linked and `selectAccount` receives "Janeville"
- **THEN** the field holds "Janeville" only

#### Scenario: Account names for a misheard name

- **WHEN** `listAccounts` is called
- **THEN** it returns the names of the demo's accounts, read through EspoCRM's REST API in the same browser session, at most 50, with the number of accounts the CRM has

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

### Requirement: Navigation stays inside the demo

The driver MUST accept a record id only when it matches the EspoCRM id format (letters and digits, up to 24 characters; the demo's ids have 17), MUST encode search text before it enters a URL, and MUST NOT navigate to an address outside the configured EspoCRM URL, by a redirect or in a window the CRM opens either. A request the driver cannot answer SHALL fail alone: it MUST NOT end the server or another call.

#### Scenario: Id that is not an id

- **WHEN** `openRecord` receives `../../Admin` or a full URL
- **THEN** the action fails with "not a record id", and the browser does not navigate

#### Scenario: Redirect out of the CRM

- **WHEN** a page inside the CRM answers a main-frame navigation with a redirect, at any hop, to an address outside the configured EspoCRM URL
- **THEN** the navigation is blocked before the browser follows it

#### Scenario: Redirect that changes its answer

- **WHEN** a hop inside the CRM redirects inside the CRM the first time it is asked and outside it every time after
- **THEN** the browser follows the answer that was checked, the hop is asked once, and the other site is never asked

#### Scenario: Page that opens a window

- **WHEN** a page of the CRM opens a new window, inside the CRM or outside it
- **THEN** an address outside the CRM is blocked, and the call and the server go on

### Requirement: Waits target page state

The driver MUST wait for a locator, URL or network response to decide that the application is ready. Fixed delays SHALL be used only to pace the visible cursor and typing. A REST call the driver makes SHALL end at the action timeout, its body included, and so SHALL reading the body of an answer the driver observes in the page.

#### Scenario: Slow demo

- **WHEN** every request to the demo takes 1.5 seconds longer and the action timeout is 15 seconds
- **THEN** starting a form, the duplicate dialog, the validation message and leaving a changed form are each reported without a retry

### Requirement: Visible cursor and highlight

The driver SHALL show a cursor overlay inside the page that moves to each element before the driver clicks or types there, and SHALL be able to outline an element on request. The page's Content Security Policy SHALL stay in force: the overlay is installed through the DevTools protocol, which the policy does not govern.

#### Scenario: Cursor on the element acted on

- **WHEN** the driver has typed into the phone field
- **THEN** the overlay cursor stands in the middle of that field

### Requirement: Live check leaves the demo clean

The live check SHALL create its contact under a last name that is unique to the run, and SHALL delete every contact a save reported and every contact with that last name through EspoCRM's REST API at the end, whether the check passed or failed, unless it is asked to keep the records. After a save that ended as `unknown` and named no record, the check SHALL repeat the search until it finds, for each such save, a contact no save reported, or the action timeout has passed, and SHALL NOT take an empty search, or a search that finds only contacts other saves reported, as proof that nothing was stored. The contacts the saves reported SHALL be deleted even when the search fails. When the cleanup fails or stays unproven, the check SHALL fail and name what is left, or the name to search for.

#### Scenario: Three runs in a row

- **WHEN** `pnpm check:live` runs three times in a row
- **THEN** each run meets the duplicate dialog only for the contact it created itself, and no contact of the three stays in the demo

#### Scenario: A check fails after the save

- **WHEN** a check fails once the contact is stored (a stored value differs, a later action fails)
- **THEN** the contact is still deleted, and the check's own error is the one reported

#### Scenario: Contact renamed before the cleanup

- **WHEN** another demo user changes the last name of the contact the run saved before the cleanup runs
- **THEN** the contact is still deleted, by the id the save reported

#### Scenario: Save finishes after the first search

- **WHEN** the save ended as `unknown`, the first search finds nothing, and EspoCRM stores the contact a moment later
- **THEN** a repeated search finds the contact and deletes it

#### Scenario: Unknown save and nothing found

- **WHEN** the save ended as `unknown` and no search finds the contact before the action timeout passes
- **THEN** the check fails and prints the run's last name to look for

#### Scenario: Unknown save after a reported one

- **WHEN** one save reported its contact, a later save ended as `unknown` without an id, and EspoCRM stores that second contact a moment after the first search
- **THEN** the search is repeated past the reported contact, finds the second one, and both are deleted

#### Scenario: Search fails

- **WHEN** the search under the run's name fails after a save reported its contact
- **THEN** the reported contact is still deleted, and the check fails naming the failed search

#### Scenario: Delete fails

- **WHEN** EspoCRM refuses to delete the run's contact
- **THEN** the check fails and prints the address of the record that is left
