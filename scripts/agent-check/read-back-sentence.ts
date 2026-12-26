// How a script knows that the agent is reading the form back. The protocol does not mark it, but
// the server writes that sentence itself, not the model (`src/server/agent/read-back.ts`).
const OPENINGS = ["Here is what the form holds.", "Here is what changed."];

export function isReadBack(sentence: string): boolean {
  return OPENINGS.some((opening) => sentence.startsWith(opening));
}

/** How much of a reading the caller heard before they cut it off. */
export type Heard = "nothing" | "part";

/** A part is the opening and the first value: enough for the server to count the form as seen. */
export function heardOf(reading: string, heard: Heard): string {
  if (heard === "nothing") {
    return "";
  }
  return `${reading.split(". ").slice(0, 2).join(". ").replace(/\.$/u, "")}.`;
}
