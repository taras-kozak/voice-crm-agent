import { describe, expect, it } from "vitest";

import { takeAccessCode } from "./access.ts";

function openLink(hash: string) {
  const addresses: string[] = [];
  const code = takeAccessCode(
    { hash, pathname: "/", search: "?from=mail" },
    { replaceState: (_data, _unused, url) => addresses.push(url) },
  );
  return { code, addresses };
}

describe("takeAccessCode", () => {
  it.each([
    { title: "a plain code", hash: "#code=abc-123_X", code: "abc-123_X" },
    { title: "a code after another pair", hash: "#lang=en&code=abc", code: "abc" },
    { title: "a percent-encoded code", hash: "#code=a%2Db", code: "a-b" },
    { title: "a code with an equals sign", hash: "#code=a=b", code: "a=b" },
    { title: "a plus sign, kept as it is", hash: "#code=a+b", code: "a+b" },
    { title: "broken percent-encoding, kept as it is", hash: "#code=a%ZZ", code: "a%ZZ" },
    {
      title: "the longest code the server takes",
      hash: `#code=${"a".repeat(200)}`,
      code: "a".repeat(200),
    },
    { title: "a longer code, which is dropped", hash: `#code=${"a".repeat(201)}`, code: undefined },
  ])("reads $title and cleans the address", ({ hash, code }) => {
    const link = openLink(hash);

    expect(link.code).toBe(code);
    expect(link.addresses).toEqual(["/?from=mail"]);
  });

  it.each(["", "#", "#code=", "#section"])("leaves the address %j alone", (hash) => {
    const link = openLink(hash);

    expect(link.code).toBeUndefined();
    expect(link.addresses).toEqual([]);
  });
});
