// The list of calls the evals play: what every entry of it must keep true.
import { describe, expect, it } from "vitest";

import { CALLS } from "./calls.ts";

describe("Given the calls the evals play", () => {
  describe("when two runs are compared by the calls' names", () => {
    it("then no two calls share one", () => {
      const ids = CALLS.map((call) => call.id);

      expect(new Set(ids).size).toBe(ids.length);
    });
  });

  describe("when a call says what the CRM must hold", () => {
    it.each(CALLS)(
      "then $id expects a contact exactly when the caller agrees to a save",
      ({ lines, expects }) => {
        expect(expects !== null).toBe(lines.some((line) => line.agrees === true));
      },
    );
  });

  describe("when a call's name says a line is typed over the reading", () => {
    it.each(CALLS.filter((call) => call.id.endsWith("-over-reading")))(
      "then $id has a line that cuts it off",
      ({ lines }) => {
        expect(lines.some((line) => line.cutsIn !== undefined)).toBe(true);
      },
    );
  });
});
