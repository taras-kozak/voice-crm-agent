## Why

One Chromium process serves every call. When it dies, a new one starts. When it freezes, which means it is alive but answers nothing, nobody notices: Playwright waits for the close of a page without a limit, so the call keeps its place until the server restarts. Three such calls, and the demo tells everybody that it is busy.

A second, small gap: the page takes "O-K" for "OK", and the check before a save does not. The model quotes "OK", and the server answers that the user did not say it.

## What Changes

- Opening and closing a call's page and starting its screen stream may take 15 seconds each. The steps of the login keep their own limits, so a slow CRM is not taken for a frozen browser. After those 15 seconds the browser counts as frozen: the next call starts a new one, and the old one is closed, or killed 30 seconds later. The call's place is free then.
- A call that is over closes its page before it waits for a screen stream that is still starting: a frozen page never starts it.
- The shared browser moves out of `src/server/crm/call.ts` into `shared-browser.ts`, so each file has one job.
- The save check reads "O-K" as "OK".

Rejected:

- Freeing the place after a time and leaving the browser alone. The next call would get the same frozen browser.
- A browser for each call. The machine has one core and little memory, and a start takes seconds.
- Asking the browser from time to time whether it is alive. It is one more timer, and a call notices the same thing when it opens or closes its page.

The cost: when the browser is given up, the other calls on it end too. A process that cannot close a page in 15 seconds does not serve them either.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `call-session`: adds what happens to a frozen browser, and closes the page at once when the user leaves while the screen stream starts.

## Impact

`src/server/crm/`, `src/server/session.ts`, `src/server/agent/save-gate.ts`. A new line in the log, `browser_frozen`. No new setting.
