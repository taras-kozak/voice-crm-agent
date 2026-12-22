import { describe, expect, it } from "vitest";

import { isWellFormedKey, providerOfKey } from "./start-call-limits.ts";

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

describe("providerOfKey", () => {
  it.each([
    { title: "a Claude key", key: "sk-ant-api03-abc", provider: "claude" },
    { title: "an older Gemini key", key: "AIzaSyAbc", provider: "gemini" },
    { title: "a new Gemini key", key: "AQ.abc", provider: "gemini" },
    { title: "a key of a form it does not know", key: "made-up-key", provider: undefined },
  ])("tells whose $title is", ({ key, provider }) => {
    expect(providerOfKey(key)).toBe(provider);
  });
});
