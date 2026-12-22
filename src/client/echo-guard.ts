// Decides whether a recognition result is the agent's own voice coming back through the
// microphone. Browser speech recognition has no echo cancellation, so on speakers the
// recognizer hears the agent too.

/** "Mostly": at least this share of the words. */
const MOSTLY = 0.7;
/** The final result of an echo arrives late: the guard looks back this long. */
export const ECHO_TAIL_MS = 1000;
/** One result can span several sentences: those that ended this long ago still count. */
export const ECHO_SPAN_MS = 10_000;
/** A shorter sentence ("Okay.") is also a likely answer, so it never makes a result an echo alone. */
const MIN_SPANNED_WORDS = 4;

interface EndedSentence {
  /** The sentence, or its spoken part if it was cut off. */
  text: string;
  agoMs: number;
}

export interface AgentSpeech {
  /** The sentence being spoken now, if any. */
  speaking: string | undefined;
  /** The sentences that ended, the last one at the end. */
  ended: readonly EndedSentence[];
}

function wordsOf(text: string): string[] {
  return text
    .toLowerCase()
    .replaceAll("’", "'")
    .replaceAll(/[^\p{L}\p{N}\s']/gu, " ")
    .split(/\s+/)
    .filter((word) => word !== "");
}

/** Whether most of these words are among the others. */
function mostlyIn(words: string[], others: string[]): boolean {
  if (words.length === 0) {
    return false;
  }
  const known = new Set(others);
  return words.filter((word) => known.has(word)).length / words.length >= MOSTLY;
}

/**
 * While the agent speaks, a result made mostly of the sentence's words is an echo; the
 * sentence that ended just before counts too, since one result can span both. In the second
 * after a sentence, only a result that is mostly that sentence and holds most of it is an
 * echo: a late echo is the whole sentence, a short answer to it ("save it") is not.
 * In both cases a result can also reach further back, over a read-back and the question after
 * it: it is an echo when it is mostly the last sentences' words and holds most of one of them.
 */
export function isEcho(result: string, agent: AgentSpeech): boolean {
  const words = wordsOf(result);
  const current = agent.speaking === undefined ? [] : wordsOf(agent.speaking);
  const last = agent.ended.at(-1);
  const recent = last !== undefined && last.agoMs <= ECHO_TAIL_MS ? wordsOf(last.text) : [];
  if (agent.speaking !== undefined && mostlyIn(words, [...current, ...recent])) {
    return true;
  }
  if (agent.speaking === undefined) {
    if (recent.length === 0) {
      return false;
    }
    if (mostlyIn(words, recent) && mostlyIn(recent, words)) {
      return true;
    }
  }
  const spanned = agent.ended
    .filter((sentence) => sentence.agoMs <= ECHO_SPAN_MS)
    .map((sentence) => wordsOf(sentence.text));
  return (
    mostlyIn(words, [...current, ...spanned.flat()]) &&
    spanned.some((sentence) => sentence.length >= MIN_SPANNED_WORDS && mostlyIn(sentence, words))
  );
}
