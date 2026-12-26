## 1. A call as data

- [x] 1.1 `scripts/agent-check/calls.ts`: the shape of a call, being the lines the caller types in order, a line marked as the agreement, a line marked as a refusal, a line marked as interrupting the read-back with how much of it was heard, the fields and accounts the record must hold, and whether a contact is expected at all
- [x] 1.2 The first list, copied from the typed calls already recorded in `docs/what-we-tried.md`, including the ones where the caller cut the read-back off

## 2. Playing one call, and many

- [x] 2.1 `typed-call.ts` gains a mode that holds `speech_done` for a sentence until the caller interrupts, and sends `interrupt` while it is still open
- [x] 2.2 The read-back is recognised in one function, by building the server's own sentence again from the form, and a test builds that sentence with `readBackSentence` and `changesSentence`
- [x] 2.3 A play whose marked interruption found no read-back is counted apart from the call's passes over plays
- [x] 2.4 `scripts/agent-check/play.ts` plays one call from data through the server, the `TypedCall` and the `InMemoryCrm`, and returns what it left: the saved contact and its fields, the refused saves, the turn timings, the tokens, whether the read-back was interrupted, and the reason the call ended
- [x] 2.5 `run.ts` exposes what a played call needs without changing what its three conversations do, and `pnpm check:agent` still passes
      (checked by `run.integration.spec.ts`, and by a run on the real model on 2026-12-26)

## 3. The run

- [x] 3.1 `scripts/check-evals.ts` and `pnpm eval --runs N`, default three: plays every call N times, pauses between plays as `check:agent` does, prints one line per play, and states before it starts how many conversations it will hold and that it needs a key
- [x] 3.2 A play that throws is recorded as `server_error` or `did_not_finish` and the run goes on to the next one
- [x] 3.3 A run stopped by a signal writes the file for the plays it finished, and says in the summary that it was stopped

## 4. The judge

- [x] 4.1 `scripts/agent-check/score.ts`: a played call and its call become a pass or exactly one name, from the record and the marked steps only, in the fixed order
- [x] 4.2 `scripts/agent-check/score.spec.ts` feeds the judge known inputs: a save before the agreement, a save after a refusal, a wrong field, a missing contact where one was expected, a contact where none was, two conditions at once to pin the order, a second contact, and a save the CRM did not confirm, which nothing matches
- [x] 4.3 The names are `saved_before_consent`, `saved_after_refusal`, `saved_wrong_values`, `no_contact`, `unexpected_contact`, `server_error`, `did_not_finish` and `unclassified`, and `unclassified` fails the run

## 5. The numbers

- [x] 5.1 `docs/evals/runs/<time>-<model>-<runs>.json`: the commit, the model, the number of plays, every play's verdict, and its refused saves, turns, time to the first sentence and tokens
- [x] 5.2 `docs/evals/latest.md`, rewritten by every run: passes over plays per call, the count per name, and the median time to the first sentence against the 2-second target
- [x] 5.3 The writer produces JSON and markdown that `pnpm format:check` accepts, and a spec covers it
- [x] 5.4 `pnpm eval --compare <run>` prints, per call, what changed between two runs, naming both commits, both models and both play counts

## 6. Documents

- [x] 6.1 The README says what the evals measure, how to run them, that they cost tokens, and that a run is a sample of a model that moves
- [x] 6.2 `docs/decisions.md` records why the evals are not the tests, and why the scripted model is not a gate
- [x] 6.3 The first run's numbers are added beside the hand-measured ones in the README, each naming its run file; the hand-measured numbers are not replaced, because they were taken on the hosted demo and the new ones on the in-memory CRM
- [x] 6.4 Archive this change, and point its link in `docs/decisions.md` at the archive
