## Context

Slice 1 of `add-voice-contact-agent`: the browser driver for the create-contact workflow, the environment reader it needs, and the live check. The call server, the agent, the voice code and the deployment stay open in `add-voice-contact-agent`.

Facts about the target, checked on the demo:

- The login page has a user select preset to Administrator, no password, and a Login button (`#btn-login`).
- The create form lives at `#Contact/create`. Its inputs carry stable `data-name` attributes: `firstName`, `lastName` (Name is required), `salutationName` (a selectize control), `emailAddress`, `phoneNumber` (with a type select, default Mobile), `addressStreet` / `addressCity` / `addressState` / `addressPostalCode` / `addressCountry`, `description`. Buttons use `data-action="save"` and `data-action="cancel"`.
- The account field on the create form is "Accounts" (`data-name="accounts"`), a list of links with one text input. The input is an autocomplete that reacts only to real key presses; setting the value from a script does not open the suggestions. Each key press sends `GET api/v1/Account?…&q=<text typed so far>`, and a chosen entry becomes an item with a remove button (`data-action="clearLink"`). The driver keeps at most one account linked. The demo has a dozen accounts (Stratabiz, Janeville, Intelacard and others).
- Record ids on the demo are 17 letters and digits; EspoCRM's id column allows up to 24, which is the limit the driver checks. Save on an empty form shows a popover ("Last Name is required") and marks the cell `has-error`. Saving a name that exists opens a dialog ("The record you are creating might already exist") that lists the existing contacts, with Create and Cancel buttons. Cancel on a changed form leaves it without a second question.
- After login the address holds `?l=en_US`. The driver moves between pages by clicking EspoCRM's own links and buttons, as a person would; it sets the address fragment, which never reloads the application, only to open a record that no link on screen points to. From a changed form EspoCRM moves the address first and then asks "Are you sure you want to leave the form?", so arriving is told by the destination's own element, not by the address.
- After login, `fetch('api/v1/Contact/<id>', {headers: {'X-Requested-With': 'XMLHttpRequest'}})` from the page returns the record using the session cookies, so the saved record can be read back without separate credentials. `GET api/v1/Account` lists the accounts the same way, and `DELETE api/v1/Contact/<id>` removes a record: a later `GET` still answers 200, with `"deleted": true`, and the list no longer finds it.
- The demo's Content Security Policy (`script-src 'self' 'nonce-…' 'unsafe-eval' …`) blocks inline scripts and inline event handlers. Scripts sent through the DevTools protocol (`addInitScript`, `evaluate`) are outside it, so the cursor overlay runs with the policy on.
- The demo is shared and may reset its data at any time.

## Decisions

### Browser driver: small actions that verify themselves

`src/server/crm/` exposes one function per action (`openContacts`, `startNewContact`, `fillForm`, `selectAccount`, `readForm`, `save`, `cancel`, `findContacts`, `openRecord`, `highlight`). Each one checks it is on the right page, acts through the attributes and classes EspoCRM puts on its own controls (`data-name`, `data-action`, and classes such as `input.phone-number` where an input carries no `data-name`), reads the result back from the page and returns it. Typing uses `locator.pressSequentially` with a short delay so typing is visible and the autocomplete fires. `pressSequentially` appends, so `fillForm` clears a field first: a correction ("Anna" to "Hanna") replaces the value, and an empty value clears the field. `selectAccount` links only the entry whose name equals the requested one and replaces an earlier link once the new one is linked; with no such entry the earlier link stays. `clearAccount` removes the link. A value the keyboard would turn into keys (a line break outside the street and the description, a tab) or one over 500 characters is not typed. When typing fails part-way, `fillForm` names the field, keeps what it filled and reads the form back. `listAccounts` reads the account names through the REST API, so the model can map a name as speech recognition heard it ("Strata Biz") to the real one ("Stratabiz"). `addInitScript` installs the cursor overlay, with the page's Content Security Policy left on; the overlay moves to an element's box before each click or fill, and `highlight(target)` outlines a named element.
`save` reads the form, moves the cursor to the button, checks the abort signal once more and only then clicks: an interruption before the click cancels the save, one after it does not. After Save, the driver waits for the first of: the URL `#Contact/view/<id>`, a validation message, or the duplicate dialog. On success it reads the record with the REST call above, compares each stored value with the value the form held, and returns the stored values and the differences. When nothing shows within the action timeout, or the read-back fails, the result is `unknown`, not a failure: the contact may be stored, and a second save could create it twice. Each REST call is aborted at the action timeout, since `evaluate` has none of its own.
The browser is an administrator session, so nothing the model writes becomes an address: a record id must match EspoCRM's id format, search text is URL-encoded, and the driver refuses to leave the configured EspoCRM URL. Chromium follows redirects without asking the route again, so a main-frame navigation inside the CRM is fetched first and its redirect chain checked hop by hop before the browser opens it.
Alternative: a computer-use model clicking on screenshots. Rejected: slower, costlier per step, and harder to verify than DOM reads on a known form. Alternative: create the record through the REST API and only show the form. Rejected: the reviewers want to watch the agent operate the UI.

### In-page code is kept as strings

The server is type-checked without the DOM library, so no server module can reach for `document` by mistake. The few scripts that must run inside the CRM page (the cursor overlay, the check of what Save led to) are string constants in one file, `src/server/crm/in-page.ts`; everything else goes through Playwright locators. The few values that vary are built in by `in-page.ts` itself: numbers rounded, text through `JSON.stringify`.
Alternative: add the DOM library to the server's TypeScript settings. Rejected: it makes every browser global type-check in server code.

### Escape is never pressed in the form

EspoCRM takes Escape on the create form as Cancel and leaves the page. The driver closes the account suggestions by emptying and leaving the input instead. Found by the live check.

### Environment through Node, not a package

`node --env-file-if-exists=.env` loads `.env`, and Node runs the TypeScript files directly, so `dotenv` and `tsx` are removed. An empty value in `.env` counts as unset, so `ACCESS_CODE=` means no code.

### Testing

The driver's pure parts (the id check, the address check, the choice among suggestions, the comparison of stored and form values) and the environment reader have unit tests. The driver itself is not tested against a copy of EspoCRM: a hand-made copy would prove little. `pnpm check:live` runs it against the public demo under a name unique to the run and deletes every contact under that name at the end, whatever failed. Measured on 2026-12-21 after the review fixes: three runs in a row passed, about 47 seconds each (the slow-network part adds about 12), each met the duplicate dialog only for its own contact, and each deleted its one record. `docs/testing.md` describes the approach for the whole repository.
