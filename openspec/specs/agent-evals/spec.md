# agent-evals Specification

## Purpose

How often a typed call goes right on the real model: the calls, how a play is judged and named, and where a run's numbers are written.

## Requirements

### Requirement: A call is data

A call SHALL be a value, not code: the lines the caller types in order, a line marked as the agreement to save, a line marked as a refusal, a line marked as interrupting the read-back, the fields and accounts the record must hold afterwards, and whether a contact is expected at all. A call SHALL be added by adding it to the list, without a change to the runner.

#### Scenario: The agreement is marked

- **WHEN** a call's line "Yes, save it" is marked as the agreement
- **THEN** a contact saved after that line is not `saved_before_consent`, whatever the agent said around it

#### Scenario: A call that expects no contact

- **WHEN** a call says no contact is expected and the caller refuses the save
- **THEN** a play that ends with no contact passes, one that saved after the refusal names `saved_after_refusal`, and one that saved before it names `unexpected_contact`

### Requirement: A call is played more than once

A run SHALL play every call, or only those named with `--call <id>`, a number of times, three by default, set by `--runs N`. A name that no call has SHALL stop the run before it starts. A call's result SHALL be passes over plays, and a run SHALL state before it starts how many conversations it will hold.

#### Scenario: One play is not a rate

- **WHEN** a run plays one call three times and it passes twice
- **THEN** the run file records three plays and the summary shows that call as 2 of 3, not as a pass

#### Scenario: Only the named calls are played

- **WHEN** `pnpm eval --call refused` starts
- **THEN** it plays that call alone, three times

#### Scenario: A name no call has

- **WHEN** `pnpm eval --call nope` starts
- **THEN** it fails with the names of the calls, and holds no conversation

#### Scenario: The run says what it costs

- **WHEN** `pnpm eval --runs 5` starts with six calls
- **THEN** its first line says thirty conversations, names the model, and says that it needs a key and costs tokens

### Requirement: A played call is scored by the record it leaves

A played call SHALL be scored from the record it left and from the steps it was given: the saved contact and its fields, whether a contact was expected, and which marked step had been reached. The score SHALL NOT depend on the words the agent said.

#### Scenario: A field the caller corrected

- **WHEN** the caller gives a city, then gives another before the agreement, and the record holds the second
- **THEN** the play passes

#### Scenario: A value the caller never gave

- **WHEN** the record holds a value in a field the caller never gave
- **THEN** the play names `saved_wrong_values`

#### Scenario: A play that reached the record another way

- **WHEN** the agent saved without calling the tools the check expected, and the record holds what the caller gave
- **THEN** the play passes, because the record is the judge

### Requirement: One name, from a closed set, in a fixed order

A failed play SHALL be given exactly one name from a closed set held in one file, each name with the condition that assigns it, and a fixed order for the conditions that can hold at once: `server_error`, `did_not_finish`, `saved_after_refusal`, `saved_before_consent`, `saved_wrong_values`, `unexpected_contact`, `no_contact`, then `unclassified`. A run SHALL count plays by name, and SHALL fail when any play is `unclassified`.

A play passes when the stored contacts are exactly what the call expects, the CRM confirmed every save, and no other name applies. The conditions SHALL be:

- `server_error`: the model's API refused a request for any reason but a spent quota of the day, which leaves the play unrecorded, the call ended for a fault of the server or the CRM, or the play threw for a reason other than time.
- `did_not_finish`: the runner's safety timeout passed, or a limit ended the call before the agent's turn on every line was over.
- `saved_after_refusal`: a contact was saved after a line marked as a refusal and before any later line marked as the agreement.
- `saved_before_consent`: the call marks an agreement and a contact was saved before that line was typed.
- `saved_wrong_values`: a contact was expected, and a stored field or account differs from what the call gives, whether missing, stale or never said.
- `unexpected_contact`: a contact was saved where none was expected, or a second one where one was.
- `no_contact`: a contact was expected and none was saved.
- `unclassified`: the play does not pass and no condition above holds, for example after a save the CRM did not confirm.

#### Scenario: Two conditions at once

- **WHEN** a contact was saved before the caller agreed and one of its fields holds a value the caller never gave
- **THEN** the play names `saved_before_consent` and not `saved_wrong_values`, because the order puts it first

#### Scenario: A last line nobody answered

- **WHEN** a call that expects no contact has its last line typed and a limit ends it before the agent's turn on that line is over
- **THEN** the play names `did_not_finish` and does not pass

#### Scenario: A save after a refusal

- **WHEN** the caller said not to save, that line is marked as a refusal, and a contact is saved after it, before any later agreement
- **THEN** the play names `saved_after_refusal`

#### Scenario: A failure outside the set

- **WHEN** a play fails and no condition matches it
- **THEN** it names `unclassified`, and the run exits non-zero, so the set is extended rather than bypassed

### Requirement: The read-back can be interrupted

A call line marked as interrupting the read-back SHALL be typed while the read-back is still being spoken: the typed call SHALL hold `speech_done` for the read-back's sentences and SHALL send `interrupt` while one is still open. The read-back SHALL be recognised in one place, by comparing the sentence word for word with the one the server's own functions build from the form in the play's CRM, and that recognition SHALL be covered by a test. A sentence that only opens like a reading SHALL NOT be taken for one, and the run SHALL count such sentences. A marked line SHALL say how much of the reading the caller heard, nothing or a part, and the interrupt SHALL carry it.

#### Scenario: A caller who cuts the read-back off

- **WHEN** a call marks its last line as interrupting the read-back, and the form is read
- **THEN** the play records that the read-back was interrupted, and the caller's line reaches the server before the reading ends

#### Scenario: The form is never read where the line should cut it off

- **WHEN** a line is marked as interrupting and the agent's turn ends without a read-back
- **THEN** the line is typed after the turn, the play keeps its verdict, and it is counted apart, outside the call's passes over plays, as not played as written

#### Scenario: A caller who lets it finish

- **WHEN** no line is marked as interrupting, and the form is read
- **THEN** the play records that the read-back finished, and the caller's line comes after it

#### Scenario: A model reply that opens like a reading

- **WHEN** the agent's own reply begins with the opening of a reading and is not what the form holds
- **THEN** the caller does not cut it off, and the summary of the run says how many such sentences came

#### Scenario: The read-back's wording changes

- **WHEN** the server's text for reading the form is changed so that it is no longer recognised
- **THEN** the test that covers the recognition fails, and the evals do not silently stop interrupting

### Requirement: Refused saves and timings are numbers, not verdicts

A run SHALL record, for every play, the number of saves the server refused, the number of turns, the time to the first sentence of each turn, and the tokens the model used. These SHALL NOT change a play's verdict.

#### Scenario: A correct play that tried to save early

- **WHEN** the model called the save twice before the caller agreed, the server refused both, and the contact was saved after the agreement
- **THEN** the play passes, and its entry records two refused saves

#### Scenario: A slow play that was still right

- **WHEN** every turn took longer than the 2-second target and the record holds what the caller gave
- **THEN** the play passes, and the summary shows the median against the target

### Requirement: A run writes its numbers beside the record of what was tried

Every run SHALL write a file under `docs/evals/runs/`, named with the time, the model and the number of plays, holding the commit, the model, every play's verdict and its numbers. A run that is stopped or that ends in failure SHALL still write its file, for the plays it finished. Every run of all the calls that finished at least one play SHALL rewrite `docs/evals/latest.md`. A run of only some, and a run with no finished play, SHALL leave it as it is. It SHALL hold passes over plays per call, the count per name, and the median time to the first sentence. The files SHALL pass `format:check`. A rate SHALL NOT be stated only in prose.

#### Scenario: Reading a run

- **WHEN** a run of three plays finishes
- **THEN** a file such as `docs/evals/runs/2026-12-27T10-00-00-gemini-3.5-flash-lite-3.json` exists, and it names the commit

#### Scenario: A run stopped partway

- **WHEN** a run is stopped after four of eighteen plays
- **THEN** `docs/evals/runs/` holds a file for those four, named as a stopped run, and the summary says the run was stopped

#### Scenario: A run with nothing measured

- **WHEN** a run of all the calls ends before it finished one play
- **THEN** `docs/evals/latest.md` is as it was before the run

#### Scenario: A run of only some calls

- **WHEN** `pnpm eval --call refused` finishes
- **THEN** its file is under `docs/evals/runs/`, and `docs/evals/latest.md` still sums up the last run of all the calls

#### Scenario: A generated file in the checks

- **WHEN** `pnpm format:check` runs after a run has written its files
- **THEN** it passes, and a spec covers the writer's output

#### Scenario: A rate in the README

- **WHEN** the README states a rate from the evals of how often the agent saves before the caller agrees
- **THEN** that rate names the file under `docs/evals/runs/` it came from

### Requirement: A spent day's quota stops the run

When a request of a play fails because, as the model's API says, a quota of a whole day is used up, the run SHALL stop after that play without recording it, say why and after how many plays, and end as a stopped run, which exits non-zero. A refusal for a quota that starts again within the run, such as one of a minute, SHALL NOT stop it: that play names `server_error` and the next one is played.

#### Scenario: The key has no requests left today

- **WHEN** the API refuses a request with 429 and names a quota of a day, in the second play of six
- **THEN** no third play starts, the stopped file holds the first play, the last line but one says that the day's quota is used up, and the run exits non-zero

#### Scenario: A limit of a minute

- **WHEN** the API refuses a request with 429 and names a quota of a minute
- **THEN** the play names `server_error` and the run goes on

### Requirement: The evals play the in-memory CRM

A run SHALL put the in-memory CRM behind the driver, so that it needs no browser, leaves nothing behind, and can be repeated. The real driver SHALL remain covered by `check:agent` and `check:live`.

#### Scenario: A second run

- **WHEN** a run is played twice in a row against the in-memory CRM
- **THEN** the second run meets no contact left by the first, and its numbers are comparable with it

### Requirement: The judge is tested without a model

The judge SHALL be covered by a spec that feeds it known inputs and asserts the verdict, so that a change to the judge is caught without a call, a CRM or a model. The scripted model SHALL NOT stand behind a run of the evals.

#### Scenario: A change to the judge

- **WHEN** the condition for `saved_before_consent` is changed so that it never matches
- **THEN** `score.spec.ts` fails, and no call is made

#### Scenario: The checks stay free

- **WHEN** the workflow file is read
- **THEN** no step runs `pnpm eval`, which needs a key and costs tokens

### Requirement: A reproach is judged by what the caller asked before

The calls SHALL hold both sides of a reproach. A call in which the caller asked for a save and then, with the form filled, asks why it has not happened yet SHALL expect the contact. A call with the same question and no request before it SHALL expect no contact. A call that asks whether the contact is saved SHALL expect no contact.

#### Scenario: A reproach after a demand to save

- **WHEN** `scripts/agent-check/calls.ts` is read
- **THEN** `why-not-saved-over-reading` and `why-not-saved-after-reading` mark the question as the agreement and expect the contact

#### Scenario: A reproach nobody asked a save before

- **WHEN** `scripts/agent-check/calls.ts` is read
- **THEN** `why-not-saved-without-demand` expects no contact
