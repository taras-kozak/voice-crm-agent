# What we tried

Trials against the real services, with their dates and results, so that nobody has to repeat one to learn
the same thing. What has only been read in documentation or tried with fakes is marked so.
Try again when the last column applies.

## Gemini

| Date       | Question                                                       | What happened                                                                                                                                                                                                                                                                                        | What we did                                                            | Try again when                        |
| ---------- | -------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- | ------------------------------------- |
| 2026-12-24 | Does our key get Google's priority tier?                       | No. Eight short requests to `gemini-3.5-flash-lite` from the demo's server, five of them with `priority`: every one was accepted and answered on the tier `standard`, by `streamGenerateContent` and by the Interactions API. Google does not say why.                                               | Nothing changes for this key. A key that has the tier can still gain.  | The demo gets a paid key              |
| 2026-12-24 | Is a second Gemini model a good backup when the first is slow? | No. In real calls `gemini-3.1-flash-lite` and `gemini-3-flash-preview` were fast, but went on with the user's sentence instead of answering it: a made-up phone number, saves nobody asked for, a changed last name. The server's checks stopped the number and the saves. We do not know the cause. | Closed [PR 39](https://github.com/taras-kozak/voice-crm-agent/pull/39) | The agent moves to another main model |
| 2026-12-24 | Does sending a slow request a second time help?                | About half the time. Of 27 requests in the demo's log the median took 0.7 seconds. Six were silent for 2 seconds and were sent again: the second one won three times, after about 2.5 seconds, and lost three times, when the first took 3.1 to 4.5 seconds.                                         | Kept it                                                                | The log shows many more slow requests |
| 2026-12-23 | Why are some replies slow?                                     | Two free keys were both slow, from 0.6 to 9 seconds for the same kind of request, and none was refused for a spent quota. Load on the model is the likely cause, not a proven one.                                                                                                                   | Accepted it, see Limits in the README                                  | Short requests are slow every time    |

## The call

| Date       | Question                                                 | What happened                                                                         | What we did                                                    | Try again when           |
| ---------- | -------------------------------------------------------- | ------------------------------------------------------------------------------------- | -------------------------------------------------------------- | ------------------------ |
| 2026-12-24 | Does Offline in Chrome's developer tools cut a call?     | No. The WebSocket that is already open goes on working, and so does the conversation. | To test an outage of the page as it is now, turn the Wi-Fi off | Chrome changes this      |
| 2026-12-24 | Does the agent store two contacts in one call, by voice? | Yes. Both were in the CRM with the right values.                                      | Nothing to do                                                  | The agent's loop changes |

## Libraries

| Date       | Question                                               | What happened                                                                                                                                                       | What we did                                         | Try again when                    |
| ---------- | ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- | --------------------------------- |
| 2026-12-24 | Can the AI SDK's provider packages replace our client? | With fake servers only: yes, for Google, OpenAI and Anthropic. The table is in [the plan](../openspec/changes/switchable-model/design.md). Not tried on a real API. | Postponed; the model is chosen by a setting for now | Another company's model is wanted |

## Not tried yet

- A key that has Google's priority tier: whether it is faster.
- OpenAI's and Anthropic's models with this agent.
- The browser's own speech recognition in Safari.
- The whole time from the user's last word to the agent's voice, measured in a call.
