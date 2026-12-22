## 2. Browser driver and live check

- [x] 2.1 Add `src/server/config.ts`: read and validate the environment with zod (EspoCRM URL, host, port, model, effort, allowed origins, access code, video address, session and budget limits; refuse a network host without a code of 20 characters or more), and add the variables with defaults to `.env.example`
- [x] 2.2 Add `src/server/crm/browser.ts`: launch Chromium with its sandbox on, create a context with a 1280 × 800 viewport (the page's Content Security Policy stays on), log into the demo and wait for the navbar
- [x] 2.3 Add the cursor overlay through `addInitScript` and `highlight(target)`
- [x] 2.4 Add the form actions (`openContacts`, `startNewContact`, `fillForm`, `readForm`, `cancel`) with page checks and read-back results; `fillForm` clears a field before typing and clears it for an empty value; every action that moves the page takes an `AbortSignal` (`readForm` and `listAccounts` only read, and take none), and `fillForm` checks it between fields and reports filled and skipped fields
- [x] 2.5 Add `selectAccount` with typed input and the one / none / several match results, replacing an existing link; add `clearAccount`; add `listAccounts` and confirm on the demo that `GET api/v1/Account` answers with the session cookies
- [x] 2.6 Add `save`: read the form, move the cursor, check the abort signal, click; wait for the record view, a validation message or the duplicate dialog; on success read `api/v1/Contact/<id>`, compare stored values with the form and return both
- [x] 2.7 Add `findContacts` and `openRecord`, with the record id format check, encoded search text and the refusal to leave the EspoCRM URL
- [x] 2.8 Add `scripts/check-live.ts` and the `check:live` script: create a contact with an account under a name unique to the run, replace one filled field, verify the record through the API, print the record URL, and delete the record unless `--keep` is given; confirm on the demo that the delete works
- [x] 2.9 Run `pnpm check:live` against the demo three times in a row and confirm each run passes and leaves no contact behind; record the run time in the PR
