## Why

Dependabot reports a package with a known fault only once it is in `main`. Nothing shows it in the pull request that brings it in.

## What Changes

- `.github/workflows/audit.yml` runs `pnpm audit --audit-level=high` when a pull request changes the packages. It needs no account, no secret and no new tool.
- It is a check of its own, and a merge does not require it. An advisory can appear without any change here, and its fix may be younger than the three days a new version has to wait.
- The audit that `set-up-repository` planned for the pre-push hook is dropped: this takes its place, and everyone who reads the pull request sees the result.

Rejected: osv-scanner, which reads the same lockfile and would be one more tool to pin and update; the audit as a part of `checks`, where a new advisory would stop unrelated pull requests and the deploy.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `dependency-supply-chain`: known vulnerabilities are shown in the pull request.

## Impact

One more workflow, with `contents: read`. Nothing the application runs changes.
