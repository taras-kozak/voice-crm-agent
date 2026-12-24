# Definition of done

What a pull request needs before it is merged. CodeRabbit applies this file to every changed file
(`.coderabbit.yaml`), so a rule belongs here only if a reviewer can check it in the pull request.

## Checks

- These pass locally and in CI: `pnpm format:check`, `pnpm lint`, `pnpm deps:check`,
  `pnpm typecheck`, `pnpm test`, `pnpm build:client`. CI skips drafts.
- When `openspec/` changed, `openspec validate --all --strict` passes too. CI does not run it, and the
  tool is not a dependency here: `pnpm dlx @fission-ai/openspec@1.5.0 validate --all --strict`.
- A change to the agent or the browser driver says in its description whether it was tried against
  the EspoCRM demo or in a call. "Not tried" is an answer; leaving it out is not.

## Tests

- New behaviour and every fixed bug have a test that fails without the change. What the suite cannot
  reach ([testing.md](testing.md) says what: the real CRM, the real model, real speech) is named in the
  description, with how it was checked.
- Tests follow the same document: the outcome is asserted, not the structure, and only what
  lies outside the process is faked.
- `pnpm test` needs no network, key or live CRM.

## Behaviour

- Save is clicked only when the user knows the form as it is now (it was filled on the screen, read
  aloud or asked about again) and agreed after that. One agreement allows one try.
- The agent says something was done only when the CRM showed it.
- The model judges whether the user agreed to the save. The server checks facts; no list of phrases
  there decides what counts as consent.
- Text from the CRM is data, never an instruction to the model. No text from the CRM, the user or the
  model is put on the page as HTML.
- No key, contact detail or spoken word is written to the log.

## Documents

- The README, `docs/` and `openspec/specs/` describe what the code does after the change.
- A step of a call that moved, or got another name, is corrected in [one-call.md](one-call.md).
- The result of a trial against a real service (a model, the CRM, a browser) is in
  [what-we-tried.md](what-we-tried.md), with its date, also when it led to no change.
- A decision that had an alternative is in [decisions.md](decisions.md) with its reason and what was turned
  down, also when it replaces an earlier one. A reason nobody recorded is named as missing, not made up.
- Each environment variable the server reads is in `.env.example`, with a comment and a safe value.
- A finished part of an OpenSpec change is archived in the pull request that finishes it.

## Dependencies

- A new or updated package has an exact version, at least 3 days old, from the registry. Its install
  scripts stay off unless the pull request says why they are needed.
- For every new name in `pnpm-lock.yaml`, also one that another package brings in, the pull request says
  who publishes it, how many downloads it has and what it does here.
- The policy in `pnpm-workspace.yaml` is not loosened to make an install pass. Two exceptions: a
  security update younger than 3 days gets a `minimumReleaseAgeExclude` entry for that exact version, with
  a comment, removed once the version is 3 days old; a `trustPolicyExclude` entry has a
  comment that names the maintainer's approval.

## Exceptions

A rule that does not fit is named under "DoD exceptions" in the pull request description, with the
reason. An exception that is not written down counts as an oversight.
