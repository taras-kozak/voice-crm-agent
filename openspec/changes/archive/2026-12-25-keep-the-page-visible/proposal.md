## Why

The page can be used from the keyboard and read by a screen reader, and tests cover that. Its colours were never checked. Three of them are too faint for the contrast that WCAG 2.2 AA asks for: the words that are still being recognized (3.99 to 1 instead of 4.5), the ring around the control that has focus (2.2 instead of 3) and the edge of the text fields (1.8 instead of 3). Somebody who works from the keyboard may not see where they are.

## What Changes

- The three colours are darker.
- `axe-core` checks the page in the page tests: before a call, with the key panel open, and in a call. It finds missing names, wrong roles and faint text.
- `axe-core` does not measure a focus ring or the edge of a field, so a test of our own measures these two.

Rejected: `@axe-core/playwright`, a second package around the same check, which a test can run in the page itself. A scan of the hosted demo in CI: it would find a fault only after the deploy.

Not part of this: a trial with a real screen reader. It would read the agent's lines aloud while the agent speaks them, and only a call can show whether that disturbs.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `voice-interface`: the page's text, focus and fields have enough contrast, and an automatic check finds no fault.

## Impact

`public/styles.css`, the page tests, and one new development package, `axe-core`. It has no dependencies and no install script, and is not part of what the server or the page runs.
