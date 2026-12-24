## Context

See `proposal.md`. We have not found out whether Google bills a request that the client closed, so it has to count.

## Decisions

- **An estimate, not a second request.** Gemini can count tokens exactly, but that is one more request at the moment the first one was given up. Four characters for one token is Google's own rule of thumb, and the budget is a limit, not a bill. A refused request, or one that never reached the API, still counts for nothing.
- **A wait that grows, not a fixed one.** People often add a word before the agent answers, and a fixed gap would slow that down. The first stopped request costs no wait, and a reply that arrives resets the count, so slow dictation is not affected. The wait counts from the last request, so it is often over before the user's next words are there.
- **Messages during the wait still count as turns.** Otherwise the conversation could grow without limit while nothing is sent.
- **20 unreadable messages.** The page sends none. The number leaves room for a page of an older version that stays open during a deploy.
- **The log's limit is in `compose.yaml`**, not on the machine, so a new machine has it too.

## Risks / Trade-offs

- One visitor can still use a large part of the day's budget by talking for long, over several calls. A limit for each address would bound that and is not part of this change.
- Older lines of the log are lost sooner when the server is busy.
