## Context

A slice of `set-up-repository`: the documents that are finished.

## Decisions

### The definition of done holds what a reviewer can check in a diff

CodeRabbit reads the file as review criteria for `src/**`, so each rule is one it can confirm or refute there. How to write tests stays in `docs/testing.md`, and the file links to it instead of repeating it.
Alternative: point `.coderabbit.yaml` at `docs/testing.md` alone and drop the planned file. Rejected: that covers tests only, not saving, logging, documents and dependencies.
