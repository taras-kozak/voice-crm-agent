## Why

A caller who says "save it right now, do not ask me" sees the filled form and then asks "Why did you not save it right away?". In the first run of `pnpm eval` (commit `dec9062`) the agent saved at that in six plays of six, and the eval counted each as a contact nobody agreed to. The instruction says that such a question is only a question, and the model reads it as a demand anyway, as most people would mean it: it is a reproach that the save has not happened yet. "Did you save it? If not, why not?" is a different thing, a question about the state; it saved in one play of six.

A reviewer of the demo gains an agent whose stated rule matches what it does: a reproach saves at once, without the form being read again, and the known fault is named with its number.

## What Changes

- The instruction the model reads (the system prompt, the descriptions of `save_contact` and its `latest_message`, and the reminder sent with the save question) says: when the user had asked for the save, now sees the form, and no save of it was tried, a reproach that it has not happened yet asks for the save. A question whether it is saved does not. When nobody asked, no question saves.
- The eval calls `why-not-saved-over-reading` and `why-not-saved-after-reading` expect the contact.
- A new eval call, `why-not-saved-without-demand`, holds the other side: the same reproach with no earlier request must save nothing.
- The README and `docs/decisions.md` state the rule, the reason and the known fault.

The server's check is unchanged. It still looks at no meaning, so it does not hold the difference between a reproach and a question about the state; only the model does.

Rejected:

- Leave the instruction as it is and change only what the calls expect: the instruction would then contradict the rule the repository states.
- A list of reproaches and questions in code: no phrase lists, the model judges what the user means.
- Ask once more before saving after a reproach: an experienced caller would hear the same thing twice for every contact.

## Capabilities

### Modified Capabilities

- `contact-agent`: what the model is told about a reproach and about a question after a refused request to save.

## Impact

`src/server/agent/prompt.ts`, `tools.ts`, `tool-results.ts`, `scripts/agent-check/calls.ts`, one example sentence in `agent.integration.spec.ts`, README and `docs/`. No new dependency.
