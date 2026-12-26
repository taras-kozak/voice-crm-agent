## Context

`save_contact` carries what the latest message does by itself, and the server refuses all but an agreement or a request. The instruction tells the model that asking why the contact is not saved is only a question; for a reproach after a demand to save, the model calls it a request anyway.

## Decisions

- **The rule is written in the repository, not in the instruction.** With the unchanged instruction the reproach saved in six of six after a demand and in none of three without one, which is the rule. Naming the reproach in the instruction broke the second number.
- **The instruction and the rule disagree in words.** It calls such a question only a question. This is left as it is and named in `docs/decisions.md`.
- **The call without a demand stays.** It is what caught the fault, and guards the next change of the instruction.

## Risks

- The behaviour rests on the model reading past its instruction; another model or wording can change it. The evals show it.
- "Did you save it? If not, why not?" still saved in one play of six.
