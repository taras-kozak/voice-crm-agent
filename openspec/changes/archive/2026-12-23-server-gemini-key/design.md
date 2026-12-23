## Decisions

- **Gemini before Claude when both are set.** Whoever sets the Gemini key wants it used, and only Gemini writes speech down.
- **The key is checked before each call, not once at the start.** The check is free, and a key can be revoked while the server runs. The visitor can then still bring their own.
- **The daily token budget covers it.** Everyone with the reviewers' link talks on this key. Writing speech down is not counted: the API reports no tokens for it here.

## Risks

- On Gemini's free tier Google may read what is sent, and its terms ask for a paid key when people in the EEA, Switzerland or the UK use the demo. `docs/deploy.md` says so.
