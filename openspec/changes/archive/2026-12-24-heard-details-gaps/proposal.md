## Why

The check against made-up details (`2026-12-24-heard-and-said`) has four gaps:

- After an accepted address, "No, anna@" did not stop the old address from being typed again.
- "Five five five oh one hundred", said before the contact in progress, did not count as `555 0100`.
- The digits of an email address given earlier counted as a phone number.
- Emptying the form counted as the end of the contact, so the words about it no longer counted.

## What Changes

- While a new address is cut off, no address from before it counts.
- "Hundred" stands for two zeros, and written addresses are left out when digits are compared.
- Emptying the form keeps the contact. The next contact still begins with the message that emptied the form.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `contact-agent`: which earlier words count as a given detail, and when a contact ends.

## Impact

- `src/server/agent/` (`heard-details.ts`, `agent.ts`).
