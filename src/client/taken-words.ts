// Finds words that were already sent in a result that comes for them later. The recognizer may
// have changed, joined or split them since, and may end them in several results.

export interface Alignment {
  /** How many of the result's first words are a version of the sent ones. */
  used: number;
  /** How many of the last sent words the result does not hold yet. */
  missing: number;
}

/** The letters of all the words, and after how many of them each word ends, from 0 on. */
function lettersOf(words: readonly string[]): { letters: string[]; ends: number[] } {
  const letters: string[] = [];
  const ends = [0];
  for (const word of words) {
    for (const letter of word.toLowerCase().replaceAll(/[^\p{L}\p{N}]/gu, "")) {
      letters.push(letter);
    }
    ends.push(letters.length);
  }
  return { letters, ends };
}

/** The changes that turn one more letter into each number of the other letters, row by row. */
function nextRow(row: readonly number[], letter: string, others: readonly string[]): number[] {
  const next = [(row[0] ?? 0) + 1];
  for (const [position, other] of others.entries()) {
    next.push(
      Math.min(
        (row[position] ?? 0) + (letter === other ? 0 : 1),
        (row[position + 1] ?? 0) + 1,
        (next[position] ?? 0) + 1,
      ),
    );
  }
  return next;
}

/** How many letters differ between two words. */
export function changesBetween(word: string, other: string): number {
  const letters = Array.from(other);
  let row = [0, ...letters].map((_, count) => count);
  for (const letter of word) {
    row = nextRow(row, letter, letters);
  }
  return row.at(-1) ?? 0;
}

/**
 * The fewest changed letters that turn the sent words into the result's first words, or the first
 * sent words into the whole result. Letters and not words: "testing co" becomes "Testenko". Of
 * equal matches the one that leaves more of the result as new.
 */
export function alignTaken(sent: readonly string[], result: readonly string[]): Alignment {
  const from = lettersOf(sent);
  const to = lettersOf(result);
  /** The changes from the sent letters so far to each number of the result's letters. */
  let row = [0, ...to.letters].map((_, count) => count);
  let best = { changes: Infinity, used: result.length, missing: sent.length };
  const endOfResult = (sentWords: number) => {
    const changes = row.at(-1) ?? 0;
    if (changes <= best.changes) {
      best = { changes, used: result.length, missing: sent.length - sentWords };
    }
  };
  endOfResult(0);
  for (const [index, letter] of from.letters.entries()) {
    row = nextRow(row, letter, to.letters);
    const word = from.ends.indexOf(index + 1);
    if (word !== -1) {
      endOfResult(word);
    }
  }
  for (const [used, end] of to.ends.entries()) {
    const changes = row[end] ?? 0;
    if (changes < best.changes) {
      best = { changes, used, missing: 0 };
    }
  }
  return { used: best.used, missing: best.missing };
}

/**
 * How many of the words shown late a recording's text holds after the ones known before: with
 * them the text is matched best. Of equal matches the longest: those words are misheard ones.
 */
export function countRecorded(
  text: string,
  known: readonly string[],
  late: readonly string[],
): number {
  const target = lettersOf([text]).letters;
  const { letters, ends } = lettersOf([...known, ...late]);
  let row = [0, ...target].map((_, count) => count);
  const changes = [row.at(-1) ?? 0];
  for (const letter of letters) {
    row = nextRow(row, letter, target);
    changes.push(row.at(-1) ?? 0);
  }
  const after = ends.slice(known.length).map((end) => changes[end] ?? 0);
  return after.lastIndexOf(Math.min(...after));
}
