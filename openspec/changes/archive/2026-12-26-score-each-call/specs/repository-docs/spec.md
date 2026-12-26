## ADDED Requirements

### Requirement: The evals are written down and can be rerun

The README SHALL say what the evals measure, how to run them, that a run costs tokens and needs a key, and that a run is a sample of a model that moves. It SHALL name the run file a stated rate came from. Where a number was measured by hand on the hosted demo, the README SHALL keep it and say where it came from, beside any number the evals produce. `docs/decisions.md` SHALL record why the evals are not the tests and why the scripted model is not a gate.

#### Scenario: A reader who wants to rerun a number

- **WHEN** the README states a rate from the evals of how often the agent saves before the caller agrees
- **THEN** it names the file under `docs/evals/runs/` that holds that number, and the command that produces it

#### Scenario: Two numbers from two places

- **WHEN** the README states a rate measured by hand on the hosted demo and a rate from a run on the in-memory CRM
- **THEN** it says which is which, so the two are not read as one measurement

#### Scenario: A reader who takes one run for the truth

- **WHEN** the README describes a run
- **THEN** it says that the number is a sample of a model that moves, and names the model, the commit and the number of plays the file records
