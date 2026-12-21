## 1. Dependency supply chain (PR #1, merged)

- [x] 1.1 Add the pnpm policy to `pnpm-workspace.yaml`: `minimumReleaseAge`, `blockExoticSubdeps`, `trustPolicy`, `trustPolicyIgnoreAfter`, `allowBuilds` with esbuild off
- [x] 1.2 Pin Node 26.15.1 in `.nvmrc`, set the `engines` minimums (Node 26.15.1, pnpm 12.29.0), set `engineStrict` and `saveExact` in `pnpm-workspace.yaml` (pnpm 12 ignores them in `.npmrc`)
- [x] 1.3 Replace `^` ranges in `package.json` with exact versions; confirm `pnpm install` passes the policy and `pnpm audit` is clean

## 2. Code quality checks

- [x] 2.1 Add `"packageManager": "pnpm@12.29.0"` to `package.json`
- [x] 2.2 Add `tsconfig.json` (strict, `noUncheckedIndexedAccess`, `noImplicitOverride`, `verbatimModuleSyntax`, `erasableSyntaxOnly`, `NodeNext`, `noEmit`, `lib` without DOM, `types: ["node"]`, `include` `src` and `scripts`) and the `typecheck` script
- [x] 2.3 Add `scripts/check-dependency-specifiers.ts`: fail when an entry in `dependencies`, `devDependencies`, `optionalDependencies` or `peerDependencies` is not an exact registry version, and name it
- [x] 2.4 Add oxfmt 0.82.0 with `.oxfmtrc.json` excluding `.claude/commands/`, `.claude/skills/` and `pnpm-lock.yaml`, scripts `format` and `format:check`; format the existing files
- [x] 2.5 Add oxlint 1.78.0 and oxlint-tsgolint 7.0.2001 with `.oxlintrc.json` enabling `typescript/no-floating-promises`, `typescript/no-explicit-any`, `typescript/ban-ts-comment`, `typescript/no-unnecessary-type-assertion`, `import/no-default-export`, `eslint/curly` and `unicorn/filename-case` (kebab-case), and the `lint` script `oxlint --type-aware --deny-warnings`
- [x] 2.6 Add knip 6.55.0 with `knip.json` (`ignoreDependencies` for the packages no code uses yet) and the `deps:check` script: knip, then the specifier check
- [x] 2.7 Add the `test` script (`vitest run --passWithNoTests`): the suite is empty until the agent change adds tests
- [x] 2.8 Run every script on the tree and confirm each one exits 0
- [x] 2.9 Confirm each script fails on a deliberately broken file: an unformatted file, a floating promise, `any`, an `enum`, `items[0].name` on a possibly empty array, an undeclared import, and a `file:` dependency
