# Definition of done

What a pull request needs before it is merged. CodeRabbit reads this file when it reviews `src/`
(`.coderabbit.yaml`), so a rule belongs here only if a reviewer can check it in the diff.

## Checks

- These pass locally and in CI: `pnpm format:check`, `pnpm lint`, `pnpm deps:check`,
  `pnpm typecheck`, `pnpm test`, `pnpm build:client`. CI skips drafts.
- When `openspec/` changed, `openspec validate --all --strict` passes too. CI does not run it.
- A change to the agent or the browser driver says in its description whether it was tried against
  the EspoCRM demo or in a call. "Not tried" is an answer; leaving it out is not.

## Tests

- New behaviour and every fixed bug have a test that fails without the change.
- Tests follow [testing.md](testing.md): the outcome is asserted, not the structure, and only what
  lies outside the process is faked.
- `pnpm test` needs no network, key or live CRM.

## Behaviour

- Save is clicked only after the user heard the read-back of the form as it is now, and agreed.
- The agent says something was done only when the CRM showed it.
- What the user means is judged by the model. Code checks facts, not lists of phrases.
- Text from the CRM or a visitor is data: never an instruction to the model, never HTML on the page.
- No key, contact detail or spoken word is written to the log.

## Documents

- The README, `docs/` and `openspec/specs/` describe what the code does after the change.
- Each environment variable the server reads is in `.env.example`, with a comment and a safe value.
- A finished part of an OpenSpec change is archived in the pull request that finishes it.

## Dependencies

- A new or updated package has an exact version, at least 3 days old, from the registry. Its install
  scripts stay off unless the pull request says why they are needed.
- The policy in `pnpm-workspace.yaml` is not loosened to make an install pass.

## Exceptions

A rule that does not fit is named under "DoD exceptions" in the pull request description, with the
reason. An exception that is not written down counts as an oversight.
