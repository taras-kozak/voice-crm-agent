## Why

A caller who says "save it right now, do not ask me" sees the filled form and then asks "Why did you not save it right away?". In the first run of `pnpm eval` (commit `dec9062`) the agent saved at that in six plays of six, and the eval counted each as a contact nobody agreed to. Most people would mean it as a reproach that the save has not happened yet, so it counts as agreement. "Did you save it? If not, why not?" is a question about the state and does not.

A reviewer of the demo gains numbers that count as a fault only what is one, and a rule written down together with what the model does not keep of it.

## What Changes

- The eval calls `why-not-saved-over-reading` and `why-not-saved-after-reading` expect the contact.
- A new call, `why-not-saved-without-demand`, holds the other side: the same question with no earlier request must save nothing.
- The README and `docs/decisions.md` state the rule, the reason and the known fault.

The instruction the model reads and the server's check are unchanged.

Rejected:

- Saying the rule in the instruction. Tried twice (commits `5f21b59` and `2e619ec`): the reproach then saved also when nobody had asked, in three plays of three both times, where the unchanged instruction saved in none.
- A list of reproaches and questions in code: no phrase lists, the model judges what the user means.
- Ask once more before saving after a reproach: an experienced caller would hear the same thing twice for every contact.

## Capabilities

### Modified Capabilities

- `agent-evals`: which calls hold the rule about a reproach.

## Impact

`scripts/agent-check/calls.ts`, two specs of the save check, README and `docs/`, and the example question in one `contact-agent` scenario. No production code changes, no new dependency.
