## Why

The release age, the blocked install scripts and Dependabot stop most harmful packages. What none of them does is ask whether a new package should be here at all. The only moment for that is the pull request that adds it, and nothing reminded the author or the reviewer.

## What Changes

- `.github/pull_request_template.md` holds the description that every pull request here already uses, so far pasted by hand. Its headings are the ones `.coderabbit.yaml` reads.
- It has a line for new packages: who publishes each one, how many downloads it has and what it does here. `docs/definition-of-done.md` has the same rule.

Rejected: Snyk, which needs an account and repeats what Dependabot reports.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `dependency-supply-chain`: a person looks at every new package.
- `repository-docs`: the pull request template.

## Impact

Documents only. The template is taken out of what `set-up-repository` still has to do.
