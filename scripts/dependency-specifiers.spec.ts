import { describe, expect, it } from "vitest";

import { findInvalidSpecifiers } from "./dependency-specifiers.ts";

describe("findInvalidSpecifiers", () => {
  it.each([
    "1.2.3",
    "0.0.0",
    "26.6.12",
    "1.0.0-beta.1",
    "7.0.2001",
    "0.0.0-rc-1",
    "1.2.3-0",
    "1.2.3-x.7.z.92",
    "1.2.3-0a.1",
  ])("accepts the exact version %s", (specifier) => {
    expect(findInvalidSpecifiers({ dependencies: { pkg: specifier } })).toEqual([]);
  });

  it.each([
    "^1.2.3",
    "~1.2.3",
    ">=1.2.3",
    "1.x",
    "*",
    "latest",
    "v1.2.3",
    "=1.2.3",
    "1.2.3+build.1",
    "",
    "01.2.3",
    "1.02.3",
    "1.2.03",
    "1.2.3-",
    "1.2.3-.",
    "1.2.3-01",
    "1.2.3-alpha..1",
    "1.2.3-alpha.",
    "file:../local",
    "link:../local",
    "github:owner/repo",
    "git+https://github.com/owner/repo.git",
    "https://example.com/pkg.tgz",
    "npm:other@1.2.3",
    "workspace:*",
    "catalog:",
    "jsr:@scope/pkg@1.2.3",
  ])("rejects %j", (specifier) => {
    expect(findInvalidSpecifiers({ dependencies: { pkg: specifier } })).toEqual([
      `dependencies: pkg@${specifier}`,
    ]);
  });

  it("checks every section that pnpm installs", () => {
    const manifest = {
      dependencies: { a: "file:../a" },
      devDependencies: { b: "^1.0.0" },
      optionalDependencies: { c: "github:owner/c" },
      peerDependencies: { d: "https://example.com/d.tgz" },
    };

    expect(findInvalidSpecifiers(manifest)).toEqual([
      "dependencies: a@file:../a",
      "devDependencies: b@^1.0.0",
      "optionalDependencies: c@github:owner/c",
      "peerDependencies: d@https://example.com/d.tgz",
    ]);
  });

  it("accepts a manifest without dependency sections", () => {
    expect(findInvalidSpecifiers({})).toEqual([]);
  });
});
