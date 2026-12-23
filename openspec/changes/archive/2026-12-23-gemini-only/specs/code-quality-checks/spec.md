## MODIFIED Requirements

### Requirement: Tests run headless and offline by default

`pnpm test` SHALL run the vitest suite without network access to EspoCRM or a model API. Checks that need the live EspoCRM demo or an API key SHALL live in separate, explicitly named scripts.

#### Scenario: Running the default test suite without credentials

- **WHEN** `pnpm test` runs with no `GEMINI_API_KEY` and no network
- **THEN** the suite completes, and no test is skipped for lack of credentials
