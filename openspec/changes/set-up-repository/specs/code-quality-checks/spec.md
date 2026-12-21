## ADDED Requirements

### Requirement: Strict type checking

The project SHALL type-check with TypeScript `strict` mode plus `noUncheckedIndexedAccess`, `noImplicitOverride` and `verbatimModuleSyntax`, through `pnpm typecheck`, which emits no files.

#### Scenario: Code reads a possibly missing array element without a check

- **WHEN** code uses `items[0].name` where `items` may be empty
- **THEN** `pnpm typecheck` fails

### Requirement: Consistent formatting

All source, config and Markdown files SHALL be formatted with oxfmt. `pnpm format` SHALL rewrite files; `pnpm format:check` SHALL fail on any unformatted file without changing it.

#### Scenario: An unformatted file is committed

- **WHEN** `pnpm format:check` runs on a tree with an unformatted file
- **THEN** it exits non-zero and names the file

### Requirement: Type-aware linting with no warnings

The project SHALL be linted with oxlint in type-aware mode, and any warning SHALL fail the run (`pnpm lint` = `oxlint --type-aware --deny-warnings`). The rules SHALL include catching floating promises.

#### Scenario: A promise is neither awaited nor handled

- **WHEN** code calls an async function without `await`, `.catch` or `void`
- **THEN** `pnpm lint` fails

### Requirement: Imports match declared dependencies

`pnpm deps:check` (knip) SHALL fail when code imports a package missing from `package.json`, when an import does not resolve, or when a declared dependency is unused.

#### Scenario: Code imports an undeclared package

- **WHEN** a file imports a package that is only present as a transitive dependency
- **THEN** `pnpm deps:check` fails and names the package

### Requirement: Tests run headless and offline by default

`pnpm test` SHALL run the vitest suite without network access to EspoCRM or the Claude API. Checks that need the live EspoCRM demo or an API key SHALL live in separate, explicitly named scripts.

#### Scenario: Running the default test suite without credentials

- **WHEN** `pnpm test` runs with no `ANTHROPIC_API_KEY` and no network
- **THEN** the suite completes, and no test is skipped for lack of credentials
