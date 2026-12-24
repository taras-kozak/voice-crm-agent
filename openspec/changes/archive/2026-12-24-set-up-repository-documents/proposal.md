## Why

`.coderabbit.yaml` names `docs/definition-of-done.md` as its only guideline file, and the file never existed, so CodeRabbit reviewed without the rules of this repository. The README and `.env.example` were done long ago, but `set-up-repository` still listed them as open.

## What Changes

- Add `docs/definition-of-done.md`: checks, tests, behaviour, documents, dependencies, and how to record an exception.
- Archive the README and `.env.example`, which other changes had already finished.

## Capabilities

### New Capabilities

- `repository-docs`: the documents a reviewer or contributor needs to run and work in the repository.

### Modified Capabilities

None.

## Impact

Documents only. The other parts of `set-up-repository` (hooks, `CLAUDE.md`, `.editorconfig`, the pull request template, the license) stay open there.
