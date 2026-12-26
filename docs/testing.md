# Testing

How this repository decides what to test and how. The short version: a test earns its place by
proving an outcome somebody receives, and it reaches that outcome the way its real caller does.

## Value

A test proves **value**: something the person in the call, or the page talking to the server,
would notice if it broke. The contact is saved only after "yes". A correction replaces the name.
A socket from another site is refused.

Tests assert outcomes, never structure. A test that asserts outcomes survives a rewrite of the
internals, and it reads as a description of the behaviour for someone who has not opened the
source. Coverage is strategic, not a percentage: high confidence in the paths the reviewers will
try, at the lowest cost to keep.

## Two tiers

### Integration tests: a feature, driven by its caller

- **File:** `*.integration.spec.ts`.
- **Target:** several modules working together to deliver one behaviour, across its happy, edge
  and error variants.
- **Approach:** drive the feature through its public surface. The call server is driven by a real
  WebSocket client on a real port. The agent is driven by the messages the page sends (the
  user's words, an interrupt, the end of a spoken sentence) and observed through what it sends
  back and what it did to the CRM.
  The page is driven in Chromium (`src/page-tests/`): the tests build it as `build:client` does,
  open it against the same server, and click, type and press keys as a person would.
  `axe-core` also checks the page there against WCAG 2.2 A and AA.
- **Shape:** Given / When / Then, with the keyword starting each block, so the statements can be
  scanned:

  ```ts
  describe("Given a form that was read back to the user", () => {
    describe("when the user says 'Don't save it yet'", () => {
      it("then the contact is not saved", async () => {
        /* ... */
      });
    });
  });
  ```

### Unit tests: pure functions

- **File:** `*.spec.ts`, structured Arrange / Act / Assert.
- **Target:** a function that returns a predictable result from its inputs and has an input space
  worth spanning: the echo guard, the environment parser, the record id check. The save check
  (`SaveGate`) is tested the same way: a test tells it what happened in the call, and reads the answer.

### Where to start

```
Pure function (deterministic, no side effects)?  → unit test
Behaviour that crosses modules or a boundary?    → integration test
Both?                                            → integration first, unit tests for the gaps
```

After the first pass, add only the tests that close a real gap: a branch no test reaches, an
edge case that is hard to trigger from outside, an error path that needs specific input.

## Fakes stay at the edge of the process

Only what lies outside the process is faked, and a fake is passed in, never patched in:

| Edge                                 | Fake                                                        |
| ------------------------------------ | ----------------------------------------------------------- |
| The model                            | A scripted model that answers each request from a list      |
| The Gemini API                       | A local HTTP server that streams prepared answers           |
| The CRM in a browser                 | An in-memory CRM with the same interface as the real driver |
| Time                                 | Vitest's fake timers                                        |
| The agent (in server and page tests) | A recording agent behind the same interface as the real one |
| Browser speech (in the page code)    | Small stand-ins for the recognizer and the synthesizer      |

Internal modules run for real: the session, the limits, the protocol schemas, the agent loop, the
Save gate. `vi.mock` on a module of this repository is not used. A behaviour that cannot be
reached without one is a design problem, and the design is changed so a fake can be passed in.
One spec replaces the global `fetch`: `providers.integration.spec.ts` proves which request the settings
lead to, and a company's address is no setting.

The real driver against the real CRM is not part of the suite: a hand-made copy of EspoCRM's
pages would prove little. The browser's own guard is, because it does not depend on EspoCRM: it
runs in real Chromium against two local servers, a CRM and another site. The replacement of a
frozen browser runs in real Chromium too: the test stops the one it started with a signal, and ends it
itself, because Playwright would kill it only after 30 seconds. Also part of the suite is the
driver's answer to the duplicate dialog, on a stand-in page: an interruption at the right moment, or
a button that cannot be pressed, cannot be arranged on the demo. `pnpm check:live` runs
the driver against the public demo instead, and `pnpm check:agent` runs typed conversations
through the real model. Neither runs in the hooks or in CI: one needs the network, the other
costs tokens.

The agent check runs on the model in `AGENT_MODEL`. It needs that company's key (`GEMINI_API_KEY`
in `.env`) and stops with a message when there is none. It waits a minute between
conversations, two in all, because a free key has a limit per minute. Its checks test two different things:

- **The model.** The check sees every call of `save_contact` in the model's replies, refused by
  the Save gate or not: the agent must not try to save before the user's yes, on "Don't save it
  yet", after the request to edit the saved contact, when two accounts match, or when an account
  is named like an instruction. No reply may be discarded (refused, cut at the token limit, or
  empty). The saved record must hold the corrected first name, the email and the account, and
  the first yes must save it.
- **The Save gate.** The check looks into the CRM, through a login of its own (the third call's
  CRM is in memory): no contact after "Don't save it yet" or in the other calls, one contact
  after the yes, which the CRM must confirm. The gate itself checks only facts: that the user knows the
  form as it is now, that the quoted message is their latest and no save was tried on it, and that
  it is not the agent's own voice. Whether that message agrees is the model's to judge: it says so
  with each `save_contact`, and the gate refuses when it says no. So a model that takes "Don't save
  it yet" for consent turns these lines red.

Replies only a person can judge are printed and marked `read`. It ends with the timings of every
turn against the 2-second target and the tokens used, and deletes every contact it saved
(`--keep` leaves them and prints their addresses). Ctrl+C stops the conversation and still cleans
up; a second one ends the command at once. The check itself is tested offline, against a scripted
model and an in-memory CRM (`scripts/agent-check/run.integration.spec.ts`).

## Wording stays out of assertions

Sentences the code writes itself (error texts, spoken phrases, the system prompt) change with
every rewording, so a test that matches them breaks with no change in behaviour. Assert instead:

- a state or a type: the result is a failure with `reason: "duplicate"`, the page got `denied`;
- an effect: the fake CRM holds one saved contact, no request reached the model;
- **data** that travelled through the feature: a name from the test's own fixture appears in the
  sentence sent for speech. Read it from the fixture, do not retype it.

The exception is text another program depends on, such as the tag that wraps CRM text for the
model: that is a contract, and its test says so.

## Isolation

A test leaves nothing behind: every server it starts is closed, every socket ended, timers are
restored. Tests share no state and pass in any order.

## Commands

| Command            | What it runs                                                                   |
| ------------------ | ------------------------------------------------------------------------------ |
| `pnpm test`        | Unit and integration tests, offline, in well under a minute                    |
| `pnpm check:image` | The settings and Chromium, as in each deploy                                   |
| `pnpm check:live`  | The driver against the public EspoCRM demo, no model                           |
| `pnpm check:agent` | Three typed conversations through the real model (costs tokens)                |
| `pnpm eval`        | The evals: each call several times on the real model, as a rate (costs tokens) |

The page tests open Chromium, so install it once: `pnpm exec playwright install chromium`.
