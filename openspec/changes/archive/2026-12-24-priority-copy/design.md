## Context

Tried on 2026-12-24 with the demo's key and `gemini-3.5-flash-lite`: `streamGenerateContent` and the Interactions API both accept `service_tier: "priority"`, and both answered on the tier `standard`. Google's page shows the field for the Interactions API only, does not say which accounts have the tier, and gives no figures for its speed. The tier is in preview.

## Decisions

- **Only the second request.** Priority costs about 1.8 times the usual price. Most replies come within a second, so paying for each would buy little. The second request goes out when the user is already waiting.
- **For every key, without a setting.** Google handles the request as usual when the key has no priority, at the usual price. If a model refuses the field instead, only the copy fails, and a failed copy changes nothing for the first request.
- **The log names the tier Google reports**, not the one we asked for. That is the only way to see whether priority was given.

## Risks / Trade-offs

- A visitor with a paid key pays more for those second requests. The README says so.
- No key with priority was at hand. That it is faster is what Google documents, and we rely on that; the log shows the tier and the time as soon as such a key is used.
