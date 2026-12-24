## MODIFIED Requirements

### Requirement: The page and the server share one folder

What both the page and the server need SHALL be in `src/shared/`. `pnpm lint` SHALL fail when a file in `src/client/` imports from `src/server/` or the other way round, and when a file in `src/shared/` imports from either. The specs in `src/client/` MAY import from `src/server/`, to check the page against what the server really sends. The page SHALL take only types from `src/shared/protocol.ts`, so that zod stays out of its bundle, and `pnpm lint` SHALL fail otherwise.

#### Scenario: The page takes something from the server

- **WHEN** a file of the page imports `../server/config.ts`
- **THEN** `pnpm lint` fails and names `src/shared/` as the place for what both need

#### Scenario: The page takes a value from the protocol

- **WHEN** a file of the page has `import { MAX_FRAME_BYTES } from "../shared/protocol.ts"`
- **THEN** `pnpm lint` fails, while `import type { ServerMessage }` from the same file passes
