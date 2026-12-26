// What one play of a call left behind.
import type { ContactSnapshot } from "../../src/server/crm/types.ts";

export interface Save {
  contact: ContactSnapshot;
  /** How many of the caller's lines were typed when Save was clicked. */
  linesTyped: number;
}

export interface PlayedCall {
  saves: Save[];
  /** Saves that nothing confirmed. */
  unconfirmedSaves: number;
  /** Set when the call did not run to the end of its lines, or a request or the server failed. */
  fault: "server" | "unfinished" | undefined;
  /** What went wrong, for a person to read. */
  problem: string | undefined;
  /** The key had no requests left for the day: the play says nothing about the agent. */
  dayQuotaSpent?: boolean;
  /** False when a line was to cut the reading off and no reading came. */
  asWritten: boolean;
  interrupted: boolean;
  /** Sentences that began as a reading of the form and were not one. */
  openingOnly: number;
  linesTyped: number;
  refusedSaves: number;
  firstSentenceMs: number[];
  tokens: number;
}
