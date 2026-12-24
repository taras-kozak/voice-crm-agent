## Decisions

- **Open the hosted demo, keep the setting.** The check in `start_call` is small and tested, and a server with a paid key may still want it. Alternative: remove the code from the server and the page. Rejected: more change, and closing a server again would need it back.
- **The workflow stops passing the secret.** An `ACCESS_CODE` left on GitHub would otherwise keep the demo closed after this change.

## Risks

- Strangers can use up the day's budget, or hold both calls at once, and a reviewer then sees "budget spent" or "busy". The limits per call (2 minutes idle, 10 minutes in all) free a place soon, and a visitor's own key works when the budget is spent.
- An `ACCESS_CODE` secret left on GitHub is no longer read. The maintainer can delete it.
