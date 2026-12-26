import type { Logger } from "../../src/server/log.ts";

export interface TurnTiming {
  toRequestMs: number;
  toFirstSentenceMs: number;
  toEndMs: number;
}

interface Save {
  /** Undefined when nothing confirmed the save and the CRM named no record. */
  id: string | undefined;
  inMemory: boolean;
}

/**
 * What the server logged that the check reads: the timing of each turn, API errors, discarded
 * replies, refused saves, and the saves that stored a contact or may have. The server admits
 * only the check's own calls, one at a time, so every event belongs to the current one.
 */
export class ServerEvents {
  readonly timings: Omit<TurnTiming, "text">[] = [];
  readonly modelErrors: string[] = [];
  /** The API said that a day's quota of the key is used up. */
  dayQuotaSpent = false;
  readonly refusedSaves: string[] = [];
  readonly discardedReplies: string[] = [];
  readonly saves: Save[] = [];
  unconfirmedSaves = 0;
  closedCalls = 0;
  /** While true, the calls run on an in-memory CRM, so their saves need no clean-up. */
  inMemory = false;

  readonly log: Logger = (event, fields = {}) => {
    switch (event) {
      case "turn_timing":
        this.timings.push({
          toRequestMs: Number(fields["toRequestMs"]),
          toFirstSentenceMs: Number(fields["toFirstSentenceMs"]),
          toEndMs: Number(fields["toEndMs"]),
        });
        return;
      case "model_error":
        this.modelErrors.push(`${String(fields["errorType"])}, status ${String(fields["status"])}`);
        this.dayQuotaSpent ||= fields["spentForTheDay"] === true;
        return;
      case "save_refused":
        this.refusedSaves.push(String(fields["reason"]));
        return;
      case "reply_discarded":
        this.discardedReplies.push(String(fields["stopReason"]));
        return;
      case "save_unconfirmed":
        this.unconfirmedSaves += 1;
        this.saves.push({ id: fields["id"]?.toString(), inMemory: this.inMemory });
        return;
      case "contact_saved":
        this.saves.push({ id: fields["id"]?.toString(), inMemory: this.inMemory });
        return;
      case "call_closed":
        this.closedCalls += 1;
        return;
      default:
    }
  };

  /** The contacts the saves in the real CRM named. */
  savedIds(): string[] {
    return this.saves.flatMap((save) => (save.inMemory || save.id === undefined ? [] : [save.id]));
  }

  /** How many saves in the real CRM may have stored a contact without naming it. */
  unnamedSaves(): number {
    return this.saves.filter((save) => !save.inMemory && save.id === undefined).length;
  }
}
