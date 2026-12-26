## Why

Every number this repository has about how the agent behaves came from calls typed by hand, once, on one afternoon: nine of thirteen, three of five, in 44 calls. They live in `docs/what-we-tried.md`, and they are the best evidence the demo has. Nobody can repeat them, and we cannot repeat them on the same day, because the caller's words, their order and the model all move. Several of those numbers turn on whether the caller interrupted the read-back, which the prose carries and no script does.

`pnpm check:agent` already plays typed conversations through the real call server and the real model, records refused saves, turn timings and tokens, and reports pass or fail. But it plays three conversations written into `run.ts`, each once, and it answers a yes-or-no question. A reviewer of the demo gets one conversation, and we cannot say how often it goes right.

## What Changes

- A call becomes data: the lines the caller types, in order, each marked where it matters, the record the call must leave, and whether a contact is expected at all. One entry per call, so a call is added without touching code.
- A call is played several times, so that a rate exists. One play of one call can only say 0 or 100 per cent, which is the question the change is trying to answer.
- A judge scores a played call from the record it left and from nothing the agent said: a pass, or exactly one name from a closed set, with a fixed order when two conditions hold at once.
- A typed call gains a way to interrupt the read-back: today it answers `speech_done` at once for every sentence, so the form has been read to its end before the caller can type. The server sends no action when it reads the form, so the script builds the sentence again from the form in its CRM and compares the two word for word. The server builds that sentence, not the model (`src/server/agent/read-back.ts`), and the recognition is tested against `readBackSentence` and `changesSentence`, so a change that stops it from being recognised breaks a test rather than a run.
- The run plays against the in-memory CRM, so it needs no browser, no real CRM and no clean-up, and can be repeated. The real driver stays where it is covered: `check:agent` and `check:live` both drive the EspoCRM demo, the second without the model.
- Refused saves, turns, the time to the first sentence and the tokens are numbers beside the verdict, not part of it.
- A run writes its numbers into `docs/evals/`, one file per run and one summary that every run rewrites. The files pass `format:check`, which is the only check that reaches that folder.

Rejected:

- Replay as a gate. The scripted model returns the replies it was given and never sees `SYSTEM_PROMPT`, which lives inside the real client. A replay run would pass whatever the prompt said, so it cannot catch a prompt change, and the calls it would play are already covered by integration tests with canned replies. The scripted model stays in one place: the spec that tests the judge.
- A second runner. `scripts/agent-check/run.ts` already starts the real server, plays typed lines, and records refused saves, turn timings and tokens. A new runner would drift from it within a month.
- A top-level `evals/` folder. `tsconfig.json` includes `src`, `scripts` and `*.config.ts`, and `vitest.config.ts` includes `{src,scripts}/**/*.spec.ts`, so code there would be neither typechecked nor run.
- Playing the evals on the real EspoCRM demo. Each run would leave contacts behind, the next one would meet the similar-contact question, and the numbers would carry the driver's behaviour, which `check:agent` and `check:live` already measure.
- Judging by the tools the model called, or by the words it said. The record is what the caller asked for; a call can reach the right record another way, and the words belong to the model.
- A step in the checks. The run costs money and its result moves with the model, so it is run by hand, like `check:agent`.
- A budget per call with its own failure name. A call that goes long is a number, not a verdict; the only limit left is the runner's own safety timeout.

## Capabilities

### New Capabilities

- `agent-evals`: what a call is, how often it is played, how a played call is scored, how a failure is named, and where a run's numbers are written.

### Modified Capabilities

- `repository-docs`: the README says how to run the evals, keeps the hand-measured numbers beside the new ones, and names the run file a stated rate came from.

## Impact

New: `scripts/agent-check/calls.ts`, `play.ts`, `score.ts` and `score.spec.ts`, `scripts/check-evals.ts`, and `docs/evals/`. `typed-call.ts` gains a mode that holds a spoken sentence and interrupts it. `run.ts` exposes what a played call needs without changing what its three conversations do. `package.json` gains `eval`. No production code changes, and no new dependency.
