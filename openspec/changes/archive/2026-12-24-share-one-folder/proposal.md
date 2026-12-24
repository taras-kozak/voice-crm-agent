## Why

The page imported five files from `src/server/`, among them one of the agent's. A reader of the page landed in the server's folder and could not tell which files there the page may use. Nothing stopped the page from taking more, also code that needs Node or knows a key.

## What Changes

- `src/shared/` is new. It holds what the page and the server have to agree on: `protocol.ts`, `resume.ts`, `speech-audio.ts` and `start-call-limits.ts`, moved as they are.
- `src/shared/agent-wording.ts` is new: the words of the agent that the page has to recognize. They come out of `src/server/agent/read-back.ts`.
- A lint rule forbids imports between `src/client/` and `src/server/`, and from `src/shared/` into either. Specs of the page may import from the server: `echo-guard.spec.ts` checks the page against the sentences that the server really says.

Rejected: packages in a pnpm workspace. Three `package.json` files and their builds are too much for one server and one page.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `code-quality-checks`: adds that the page and the server do not import each other.

## Impact

Imports in `src/` and `scripts/`, and `.oxlintrc.json`. What the page and the server do stays the same.
