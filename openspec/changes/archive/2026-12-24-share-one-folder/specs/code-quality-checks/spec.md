## ADDED Requirements

### Requirement: The page and the server share one folder

What both the page and the server need SHALL be in `src/shared/`. `pnpm lint` SHALL fail when a file in `src/client/` imports from `src/server/` or the other way round, and when a file in `src/shared/` imports from either. The specs in `src/client/` MAY import from `src/server/`, to check the page against what the server really sends.

#### Scenario: The page takes something from the server

- **WHEN** a file of the page imports `../server/config.ts`
- **THEN** `pnpm lint` fails and names `src/shared/` as the place for what both need
