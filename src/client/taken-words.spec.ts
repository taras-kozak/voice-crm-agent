import { expect, it } from "vitest";

import { alignTaken } from "./taken-words.ts";

it.each([
  ["the same words", "create a contact", "Create a contact.", 3, 0],
  ["words that go on", "create a contact", "create a contact for Anna", 3, 0],
  ["a misheard word corrected", "for Anna testing co", "for Anna Testenko no email", 3, 0],
  ["a refusal before them", "save it", "don't save it", 3, 0],
  ["only the first of them", "create a contact for Anna", "create a contact", 3, 2],
  ["none of them yet", "create a contact", "", 0, 3],
])("finds %s", (_, sent, result, used, missing) => {
  const tokens = result === "" ? [] : result.split(" ");

  expect(alignTaken(sent.split(" "), tokens)).toEqual({ used, missing });
});
