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

const HOUR_MS = 3_600_000;
/** A call counts for at least this long, so opening and closing many costs as much as one. */
const SHORTEST_CALL_MS = 10_000;

interface AddressCall {
  from: number;
  /** Undefined while the call is open. */
  to: number | undefined;
}

export type AddressRefusal = "address_open" | "address_time";

/**
 * Keeps one address from taking every place: it gets one call at a time, and half an hour of calls
 * within any hour. An address that is not known has no such limit, since many visitors may share it.
 */
export class AddressCalls {
  private readonly maxMs: number;
  private readonly now: () => number;
  private readonly calls = new Map<string, AddressCall[]>();

  constructor(maxMs = HOUR_MS / 2, now: () => number = () => performance.now()) {
    this.maxMs = maxMs;
    this.now = now;
  }

  /** Starts a call and returns the function that ends it, or says why there is none to start. */
  start(address: string | undefined): (() => void) | AddressRefusal {
    if (address === undefined) {
      return () => undefined;
    }
    this.forgetOld();
    const calls = this.calls.get(address) ?? [];
    if (calls.some(({ to }) => to === undefined)) {
      return "address_open";
    }
    const hourAgo = this.now() - HOUR_MS;
    const used = calls.reduce(
      (sum, { from, to = from }) => sum + Math.max(SHORTEST_CALL_MS, to - Math.max(from, hourAgo)),
      0,
    );
    if (used >= this.maxMs) {
      return "address_time";
    }
    const call: AddressCall = { from: this.now(), to: undefined };
    this.calls.set(address, [...calls, call]);
    return () => {
      call.to ??= this.now();
    };
  }

  private forgetOld(): void {
    const hourAgo = this.now() - HOUR_MS;
    for (const [address, calls] of this.calls) {
      const recent = calls.filter(({ to }) => to === undefined || to > hourAgo);
      if (recent.length === 0) {
        this.calls.delete(address);
      } else {
        this.calls.set(address, recent);
      }
    }
  }
}

/** Connections open at the same time from each address. */
export class AddressConnections {
  private readonly max: number;
  private readonly open = new Map<string, number>();

  constructor(max: number) {
    this.max = max;
  }

  /** Returns the function to call when the connection is gone, or undefined when there are too many. */
  add(address: string | undefined): (() => void) | undefined {
    if (address === undefined) {
      return () => undefined;
    }
    const open = this.open.get(address) ?? 0;
    if (open >= this.max) {
      return undefined;
    }
    this.open.set(address, open + 1);
    return () => {
      const left = (this.open.get(address) ?? 1) - 1;
      if (left === 0) {
        this.open.delete(address);
      } else {
        this.open.set(address, left);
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
