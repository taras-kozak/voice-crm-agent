import { describe, expect, it } from "vitest";

import { CallSlots, codeMatches, DailyBudget } from "./limits.ts";

describe("codeMatches", () => {
  const code = "0123456789abcdefghij";

  it("accepts the configured code", () => {
    expect(codeMatches(code, code)).toBe(true);
  });

  it.each([undefined, "", "0123456789abcdefghi", `${code}k`, code.toUpperCase(), ` ${code}`])(
    "refuses %j",
    (given) => {
      expect(codeMatches(code, given)).toBe(false);
    },
  );
});

describe("CallSlots", () => {
  it("hands out as many places as the cap allows", () => {
    const slots = new CallSlots(2);

    const taken = [slots.acquire(), slots.acquire(), slots.acquire()];

    expect(taken.map((release) => release !== undefined)).toEqual([true, true, false]);
  });

  it("frees a place once, however often its release is called", () => {
    const slots = new CallSlots(1);
    const release = slots.acquire();

    release?.();
    release?.();

    expect(slots.acquire()).toBeDefined();
    expect(slots.acquire()).toBeUndefined();
  });
});

describe("DailyBudget", () => {
  const noon = Date.UTC(2026, 11, 21, 12);
  const midnight = Date.UTC(2026, 11, 22);

  it("is spent once the day's tokens reach the limit", () => {
    const budget = new DailyBudget(1000, () => noon);

    budget.add(999);
    const before = budget.spent();
    budget.add(1);

    expect(before).toBe(false);
    expect(budget.spent()).toBe(true);
  });

  it("starts again at midnight UTC", () => {
    let now = midnight - 1;
    const budget = new DailyBudget(1000, () => now);
    budget.add(1000);

    const before = budget.spent();
    now = midnight;

    expect(before).toBe(true);
    expect(budget.spent()).toBe(false);
  });

  it("counts tokens added after midnight for the new day", () => {
    let now = midnight - 60_000;
    const budget = new DailyBudget(1000, () => now);
    budget.add(1);

    now = midnight + 60_000;
    budget.add(1000);

    expect(budget.spent()).toBe(true);
  });

  it("is spent from the start when the limit is zero", () => {
    expect(new DailyBudget(0, () => noon).spent()).toBe(true);
  });
});
