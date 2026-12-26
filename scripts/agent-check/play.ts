// Plays one call from data: a real call server with an in-memory CRM, a typed call that says the
// caller's lines, and the record of what the call left.
import { randomUUID } from "node:crypto";

import type { ModelFor } from "../../src/server/agent/model.ts";
import type { Config } from "../../src/server/config.ts";
import type { SaveOutcome } from "../../src/server/crm/types.ts";
import type { CheckKey } from "../../src/server/model-api.ts";
import { InMemoryCrm } from "../../src/server/testing/in-memory-crm.ts";
import type { Call, Line } from "./calls.ts";
import {
  CALL_CLOSE_TIMEOUT_MS,
  memoryCall,
  startCheckServer,
  TURN_TIMEOUT_MS,
} from "./check-server.ts";
import type { PlayedCall, Save } from "./played-call.ts";
import { heardOf, isReadBack, opensAsReadBack } from "./read-back-sentence.ts";
import { ServerEvents } from "./server-events.ts";
import { TypedCall, waitFor } from "./typed-call.ts";
import { Usage } from "./usage.ts";

const SETTLE_MS = 300;
/** Ends of a call that a limit of the call caused, not a fault. */
const LIMITS = new Set(["turns", "budget", "idle", "duration"]);

export interface PlayDeps {
  config: Config;
  checkKey: CheckKey;
  modelFor: ModelFor;
  signal: AbortSignal;
  settleMs?: number;
  turnTimeoutMs?: number;
  /** The CRM of one play. A test replaces it to break a save. */
  newCrm?: () => InMemoryCrm;
}

/** The call did not run to its end. */
class Unfinished extends Error {}

/** Keeps, with every contact it stores, how far the caller was when Save was clicked. */
class RecordedSaves {
  readonly saves: Save[] = [];
  linesTyped = 0;

  watch(crm: InMemoryCrm): void {
    const save = crm.save.bind(crm);
    crm.save = async (signal, known): Promise<SaveOutcome> => {
      const linesTyped = this.linesTyped;
      const before = crm.saved.length;
      const outcome = await save(signal, known);
      for (const { contact } of crm.saved.slice(before)) {
        this.saves.push({ contact, linesTyped });
      }
      return outcome;
    };
  }
}

class Play {
  readonly events = new ServerEvents();
  readonly usage = new Usage();
  readonly record = new RecordedSaves();
  asWritten = true;
  interrupted = false;
  /** Sentences that began as a reading and are not the server's. */
  openingOnly = 0;
  /** How many lines the call has. */
  private lines = 0;
  /** The server times only a turn that ends, so a turn that is cut off is timed here. */
  private readonly cutTurnsMs: number[] = [];
  private readonly deps: PlayDeps;

  constructor(deps: PlayDeps) {
    this.deps = deps;
  }

  heard(sentence: string, crm: InMemoryCrm): void {
    if (opensAsReadBack(sentence) && !isReadBack(sentence, crm.form)) {
      this.openingOnly += 1;
    }
  }

  /** Types every line of the call, over the reading where the line says so. */
  async speak(call: TypedCall, lines: readonly Line[], crm: InMemoryCrm): Promise<void> {
    this.lines = lines.length;
    await call.quiet(this.settleMs);
    for (const [index, line] of lines.entries()) {
      const next = lines[index + 1];
      if (next?.cutsIn !== undefined) {
        call.hold((sentence) => isReadBack(sentence, crm.form));
      }
      await this.type(call, line);
      if (call.held !== undefined && next?.cutsIn !== undefined) {
        this.interrupted = true;
        call.cutOff(heardOf(call.held, next.cutsIn));
      } else if (next?.cutsIn !== undefined) {
        // The turn ended without a reading: the next line cannot be typed over one.
        this.asWritten = false;
        call.holdNothing();
      }
    }
    // The server can fail right after the last turn.
    await this.throwIfOver(call);
  }

  private get settleMs(): number {
    return this.deps.settleMs ?? SETTLE_MS;
  }

  /** Types a line and waits until the agent's turn ended, or until it reads what is to be cut. */
  private async type(call: TypedCall, line: Line): Promise<void> {
    await this.throwIfOver(call);
    const turns = this.events.timings.length;
    const errors = this.events.modelErrors.length;
    this.record.linesTyped += 1;
    const said = call.saidAt.length;
    const typedAt = Date.now();
    call.type(line.text);
    const ended = await waitFor(
      () =>
        call.held !== undefined ||
        this.events.timings.length > turns ||
        this.events.modelErrors.length > errors ||
        call.ended !== undefined ||
        this.deps.signal.aborted,
      this.deps.turnTimeoutMs ?? TURN_TIMEOUT_MS,
    );
    const error = this.events.modelErrors[errors];
    if (error !== undefined) {
      throw new Error(`The model's API refused a request (${error}).`);
    }
    await this.throwIfOver(call);
    if (!ended) {
      throw new Unfinished("The agent did not finish its turn in time.");
    }
    const answered = this.events.timings.length > turns;
    if (call.ended !== undefined && !answered) {
      throw new Unfinished(`The call ended before the agent's turn was over: ${call.ended}.`);
    }
    if (call.held === undefined) {
      await call.quiet(this.settleMs);
    } else if (!answered) {
      // A turn that had ended is already timed by the server.
      this.cutTurnsMs.push((call.saidAt[said] ?? typedAt) - typedAt);
    }
  }

  /**
   * Throws when no more of the call can be played. A limit that ends the call once every line was
   * typed is no fault by itself: the record says what the call left.
   */
  private async throwIfOver(call: TypedCall): Promise<void> {
    if (this.deps.signal.aborted) {
      throw new Unfinished("The run was stopped.");
    }
    const reason = await call.endReason();
    if (reason === undefined || (LIMITS.has(reason) && this.record.linesTyped === this.lines)) {
      return;
    }
    const message = `The call ended early: ${reason}.`;
    throw LIMITS.has(reason) ? new Unfinished(message) : new Error(message);
  }

  result(fault: PlayedCall["fault"], problem: string | undefined): PlayedCall {
    return {
      saves: this.record.saves,
      unconfirmedSaves: this.events.unconfirmedSaves,
      fault,
      problem,
      dayQuotaSpent: this.events.dayQuotaSpent,
      asWritten: this.asWritten,
      interrupted: this.interrupted,
      openingOnly: this.openingOnly,
      linesTyped: this.record.linesTyped,
      refusedSaves: this.events.refusedSaves.length,
      firstSentenceMs: [
        ...this.events.timings.map((timing) => timing.toFirstSentenceMs),
        ...this.cutTurnsMs,
      ],
      tokens: this.usage.tokens,
    };
  }
}

/** Never throws: a play that went wrong says so in its record. */
export async function playCall(call: Call, deps: PlayDeps): Promise<PlayedCall> {
  // A code of its own: nobody else on the machine can open a call on this server.
  const config: Config = { ...deps.config, accessCode: randomUUID() };
  const play = new Play(deps);
  let fault: PlayedCall["fault"];
  let problem: string | undefined;
  let server: Awaited<ReturnType<typeof startCheckServer>> | undefined;
  try {
    const crm = deps.newCrm?.() ?? new InMemoryCrm();
    play.record.watch(crm);
    server = await startCheckServer({
      config,
      events: play.events,
      usage: play.usage,
      checkKey: deps.checkKey,
      modelFor: deps.modelFor,
      openCrm: async () => ({ ok: true, call: memoryCall(crm) }),
    });
    const typed = await TypedCall.open({
      url: server.url,
      origin: config.allowedOrigins[0] ?? "",
      accessCode: config.accessCode,
      signal: deps.signal,
      onSentence: (sentence) => {
        play.heard(sentence, crm);
      },
      onAction: () => undefined,
    });
    try {
      await play.speak(typed, call.lines, crm);
    } finally {
      await typed.end();
      // A save cut off by the end reports its outcome while the call closes.
      await waitFor(() => play.events.closedCalls > 0, CALL_CLOSE_TIMEOUT_MS);
    }
  } catch (error) {
    fault = error instanceof Unfinished ? "unfinished" : "server";
    problem = error instanceof Error ? error.message : String(error);
  } finally {
    await server?.close();
  }
  return play.result(fault, problem);
}
