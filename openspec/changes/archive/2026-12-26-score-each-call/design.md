## Context

`scripts/agent-check/run.ts` already holds most of what a measurement needs. It starts the real call server on a free port, plays a call through `TypedCall` as the page would, and records what the server logged: the timing of every turn (`toRequestMs`, `toFirstSentenceMs`, `toEndMs`), refused saves, model errors, discarded replies, and the saves that stored a contact. It can already put `InMemoryCrm` behind the driver instead of the real one. `check-agent.ts` puts the real model and the real CRM behind it and pauses a minute between conversations for the limit of a free key.

What it does not have is a call that is data, a judge, a rate, or a place for the numbers.

## Decisions

**A call is data, not code.** The lines, the marked steps and the expected record are a value, so a call is added by adding it to a list. The alternative, more conversations written into `run.ts`, means every new call edits the runner and every call's assertions are bespoke.

**A call is played more than once.** One play gives 0 or 100 per cent, and the model moves between plays. A run plays every call `--runs N` times, default three, and reports passes over plays. The alternative, one play and a rate, would report noise as a result.

**The record is the judge.** A call passes when the record holds what the caller last gave, and a contact exists only when one was expected. The alternative, judging by the tools called, marks a call wrong that reached the right record another way, and marks a call right that called the tools and saved nothing.

**One name, in a fixed order.** Two conditions can hold at once: a contact saved before the agreement, holding a field the caller never gave. The order is fixed in one file, worst first: `server_error`, `did_not_finish`, `saved_after_refusal`, `saved_before_consent`, `saved_wrong_values`, `unexpected_contact`, `no_contact`. A call that matches none is `unclassified`, and that fails the run. The alternative, every name that matched, makes the counts overlap and stop adding up to the number of plays.

**The in-memory CRM, not the demo.** The run measures the agent, and a contact left in the demo would meet the next run as a similar contact. The alternative, playing on EspoCRM and deleting afterwards, needs a clean-up that can fail, and folds the driver into the number.

**The read-back is interrupted, not described.** `TypedCall` answers `speech_done` at once for every sentence, so a caller cannot speak while the form is being read. The play layer holds that answer for the read-back's sentences and sends `interrupt` while one is still open. The protocol does not mark the read-back and the server sends no action for it. It is recognised in one function, which builds the sentence again with `readBackSentence` and `changesSentence` from the form in the play's CRM and compares the two word for word; a sentence that only opens like a reading is counted and not cut off. The alternative, a mark in the protocol, changes production code for the sake of a script.

**Refused saves are a number, not a verdict.** The events already carry them. A call can be correct and still show that the model tried to save three times before the caller agreed, and that is the number to watch when the prompt changes.

**No replay mode.** The scripted model returns the replies it is handed, so it never reads the prompt. A run built on it measures the server's plumbing, which the integration tests already cover, and would report a prompt change as a pass. It stays where it can be trusted: in a spec that feeds the judge known inputs.

**The numbers live in `docs/evals/`.** Beside `what-we-tried.md`, where the prose numbers live now. That folder is not covered by `tsconfig` or by `vitest`; it is covered by `oxfmt`, which formats JSON and markdown, so a generated file is written in the form `format:check` accepts, and a spec covers that.

**A stopped run keeps its numbers.** The file is written after every play, not once at the end, so a run stopped by a signal still leaves what it measured. The alternative, writing at the end, loses an hour of calls to a Ctrl+C.

**No new dependency.** The run writes JSON and markdown with `node:fs`. The alternative, an eval library, brings a schema and a version to keep for a hundred lines of counting.

## Risks

- A run is a small sample of a model that moves. The run file names the commit, the model and the number of plays, and a rate in the README names its file.
- The calls can drift from how people actually speak. The first list is copied from the typed calls recorded in `docs/what-we-tried.md`, which are real.
- Recognising the read-back by building its text again is a contract with the server's own functions, not with a mark in the protocol. A change of the labels or values goes through the same functions and is still recognised. A change of the openings, which the script holds itself, needs the recognizer updated: no sentence is then taken or counted, the plays are not as written, and the spec of the recognition fails. A mark in the protocol is left for a change of its own.
