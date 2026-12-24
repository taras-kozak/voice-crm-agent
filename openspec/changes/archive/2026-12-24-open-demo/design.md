## Decisions

- **Open the hosted demo, keep the setting.** The check in `start_call` is small and tested, and a server with a paid key may still want it. Alternative: remove the code from the server and the page. Rejected: more change, and closing a server again would need it back.
- **The workflow stops passing the secret.** An `ACCESS_CODE` left on GitHub would otherwise keep the demo closed after this change.

## Risks

- Strangers can use up the day's budget, or hold both calls at once, and a reviewer then sees "budget spent" or "busy". The limits per call (2 minutes idle, 10 minutes in all) free a place soon, and a visitor's own key works when the budget is spent.
- A free key can reach the provider's own quota before the day's budget here is spent. A call then still opens, and the agent only says that it cannot answer and to try again. A visitor's own key works; a `DAILY_TOKEN_BUDGET` below the provider's daily token quota makes the page say so before the call.
- An `ACCESS_CODE` secret left on GitHub is no longer read. The maintainer can delete it.
