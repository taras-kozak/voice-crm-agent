## Why

Slice 1 of `add-voice-contact-agent`, the plan for the voice-driven agent that creates a contact in EspoCRM's public demo. It records what is built first: the part that touches the CRM. Reviewers of the demo get an agent whose every claim about the CRM comes from the page or from the stored record, and a command that shows the workflow still works against the live demo before they try it. The call server, the agent loop, the voice code and the reviewers' link stay open in `add-voice-contact-agent`, and are archived as their own slices when they land.

## What Changes

- `src/server/config.ts`: the environment read and validated in one place, with `.env.example` listing every variable and its default. A network host is refused without an access code of 20 characters or more.
- `src/server/crm/`: Chromium started with its sandbox on, one logged-in context per call, and one function per CRM action: open Contacts, start a new contact, fill fields (replacing what they held), link or clear an account through the autocomplete, list accounts, read the form, save, cancel, find contacts, open a record, highlight an element.
- Save reads the stored record back through EspoCRM's REST API and names every field stored differently from the form. A validation message and the duplicate dialog are reported, not ignored.
- A visible cursor moves to each element before the driver acts there.
- Navigation limits: a record id must look like one, and the main frame cannot leave the configured CRM address.
- `pnpm check:live`: the whole workflow against the demo without the model, under a name unique to the run, deleting its record afterwards.
- `docs/testing.md`: how this repository decides what to test.

## Capabilities

### New Capabilities

- `crm-browser-driver`: drives the EspoCRM demo in Chromium for the create-contact workflow, shows a visible cursor, and verifies every action and the saved record.

## Impact

- New code: `src/server/config.ts`, `src/server/crm/`, `scripts/check-live.ts`; new files `.env.example` and `docs/testing.md`.
- `playwright` and `zod` get their first users. `dotenv` and `tsx` are removed.
- External system: the shared public EspoCRM demo. The live check writes one contact to it and deletes it.
