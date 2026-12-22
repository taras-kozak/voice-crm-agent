// The limits that bound who may start a call and what the calls may cost.
import { createHash, timingSafeEqual } from "node:crypto";

/**
 * Compares the access code in constant time. Both values are hashed first, so the comparison
 * takes the same time whatever the given value's length or content.
 */
export function codeMatches(expected: string, given: string | undefined): boolean {
  if (given === undefined) {
    return false;
  }
  const digest = (value: string) => createHash("sha256").update(value).digest();
  return timingSafeEqual(digest(expected), digest(given));
}

/** The cap on calls open at the same time. */
export class CallSlots {
  private readonly max: number;
  private open = 0;

  constructor(max: number) {
    this.max = max;
  }

  /** Takes a slot and returns its release function, or undefined when every slot is taken. */
  acquire(): (() => void) | undefined {
    if (this.open >= this.max) {
      return undefined;
    }
    this.open += 1;
    let released = false;
    return () => {
      if (!released) {
        released = true;
        this.open -= 1;
      }
    };
  }
}

/**
 * Tokens used on the server's credential since midnight UTC, across all calls: reconnecting
 * resets a call's own limits, but not this one. The count lives in memory and starts again
 * with the server; the provider's spend limit on the key is the cap that survives a restart.
 */
export class DailyBudget {
  private readonly limit: number;
  private readonly now: () => number;
  private day: string;
  private used = 0;

  constructor(limit: number, now: () => number = Date.now) {
    this.limit = limit;
    this.now = now;
    this.day = this.today();
  }

  add(tokens: number): void {
    this.rollOver();
    this.used += tokens;
  }

  spent(): boolean {
    this.rollOver();
    return this.used >= this.limit;
  }

  private today(): string {
    return new Date(this.now()).toISOString().slice(0, 10);
  }

  private rollOver(): void {
    const today = this.today();
    if (today !== this.day) {
      this.day = today;
      this.used = 0;
    }
  }
}
