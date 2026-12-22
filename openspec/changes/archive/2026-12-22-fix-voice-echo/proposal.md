## Why

The first full call on a real Gemini key, made on loudspeakers, went badly. About half of the lines shown as the user's began with the agent's own words. The agent stopped at its own voice, and took its own sentence for part of the user's answer. The call then ended at its limit of 40 requests before the contact was saved. On another call `gemini-3.8-flash` refused after four or five requests on a free key.

## What Changes

- One or two unclear words no longer stop the agent; "no", "stop", "wait" and other answers still do at once.
- When one recognition result holds the agent's sentence and the user's answer, only the answer is sent.
- An echo is recognized by when its words were first heard, not by when they became final.
- `GEMINI_MODEL` defaults to `gemini-3.5-flash-lite`, and `CALL_MAX_TURNS` to 150.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `voice-interface`: the echo guard.

## Impact

- `src/client/echo-guard.ts`, `src/client/voice-input.ts`, defaults in `src/server/config.ts` and `.env.example`. No new dependency.
- The browser still mishears names and addresses. Recognizing speech with Gemini is a change of its own.
