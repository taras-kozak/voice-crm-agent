import { describe, expect, it } from "vitest";

import { isWellFormedKey } from "./start-call-limits.ts";

describe("isWellFormedKey", () => {
  it.each([
    { title: "the shortest key", key: "k".repeat(20) },
    { title: "a key as long as Claude's are", key: `sk-ant-api03-${"aB3_-".repeat(19)}` },
    { title: "the longest key", key: "k".repeat(300) },
  ])("accepts $title", ({ key }) => {
    expect(isWellFormedKey(key)).toBe(true);
  });

  it.each([
    { title: "one character too few", key: "k".repeat(19) },
    { title: "one character too many", key: "k".repeat(301) },
    { title: "a space inside", key: `${"k".repeat(20)} ${"k".repeat(20)}` },
    { title: "a character outside ASCII", key: `${"k".repeat(20)}é` },
  ])("refuses a key with $title", ({ key }) => {
    expect(isWellFormedKey(key)).toBe(false);
  });
});
