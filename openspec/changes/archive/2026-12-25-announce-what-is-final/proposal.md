## Why

A screen reader announced every change of the transcript. The recognizer changes its guess several times in one sentence, so the user would have heard their own unfinished words again and again. The line that says why the microphone does not work was not announced at all. The transcript scrolls, but not every browser lets the keyboard reach it.

This comes from reading the code. Nobody has tried the page with a screen reader yet.

## What Changes

- The transcript is a log that announces only added lines. A line with words still being recognized is left out, and the final words are added as a new line in its place.
- The line next to the Microphone button is a status, so a change is announced.
- The transcript can be reached with Tab and shows the focus ring.

Rejected: `role="log"` on the list itself. It is then no list any more, and `axe-core` reports its lines as misplaced, so the list stands inside the log. Announcing additions and nothing else changed: the first guess would be announced ("her") and the final words never.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `voice-interface`: what the transcript announces, how it is reached, and the announcement of trouble with the microphone.

## Impact

`public/index.html`, `public/styles.css` and `src/client/transcript.ts`. What the page looks like and what the server receives stay the same.
