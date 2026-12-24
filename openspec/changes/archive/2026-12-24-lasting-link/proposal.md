## Why

The demo's address holds the address of its machine, and that machine runs on trial credits. When the demo moves, every link that was sent out breaks.

## What Changes

- `link/index.html`, published on GitHub Pages at `https://taras-kozak.github.io/voice-crm-agent/`, sends the visitor on to the demo.
- `.github/workflows/link.yml` publishes it and takes the demo's host name from `DEMO_HOST`, the variable the deploy uses. After a move it is run again; no file changes.
- The README gives this link in place of the machine's.

Rejected: a page with the address written into it, which would have to be edited in step with `DEMO_HOST`; free subdomains, which depend on somebody else's approval (is-a.dev) or have outages that stop certificates from being renewed (DuckDNS); a paid domain.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `repository-docs`: adds the lasting link.

## Impact

GitHub Pages is turned on for the repository. The publishing job gets `pages: write` and `id-token: write`, and runs no code of the repository. The server does not change: the visitor's browser opens the demo itself, so its origin check sees the same origin as before.
