// Decides whether a recognition result is the agent's own voice coming back through the
// microphone. Browser speech recognition has no echo cancellation, so on speakers the
// recognizer hears the agent too.

/** "Mostly": at least this share of the words. */
const MOSTLY = 0.7;
/** The final result of an echo arrives late: the guard looks back this long. */
export const ECHO_TAIL_MS = 1000;
/** One result can span several sentences: those that ended this long ago still count. */
export const ECHO_SPAN_MS = 10_000;
/** That many words in a row from an earlier sentence are its echo; fewer can be an answer. */
const ECHO_RUN_WORDS = 4;

/** A word of an answer that the agent did not say is the user's, whatever stands beside it. */
const ANSWER_WORDS = new Set([
  "yes",
  "yeah",
  "yep",
  "sure",
  "okay",
  "ok",
  "no",
  "nope",
  "not",
  "don't",
]);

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
  /** Whether a sentence was shown after the last of those without a voice. */
  shownAfter?: boolean;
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

/** Whether some of these words repeat a long enough piece of the sentence, word for word. */
function repeatsPieceOf(sentence: string[], words: string[]): boolean {
  const spoken = ` ${sentence.join(" ")} `;
  return words.some((_, start) => {
    const run = words.slice(start, start + ECHO_RUN_WORDS);
    return run.length === ECHO_RUN_WORDS && spoken.includes(` ${run.join(" ")} `);
  });
}

/**
 * While the agent speaks, a result made mostly of the sentence's words is an echo; the
 * sentence that ended just before counts too, since one result can span both. In the second
 * after a sentence, only a result that is mostly that sentence and holds most of it is an
 * echo: a late echo is the whole sentence, its last words alone may be an answer.
 * In both cases a result can also reach further back, over a read-back and the question after
 * it: it is an echo when it is mostly the last sentences' words and repeats a piece of an
 * earlier one. A piece is enough: the recognizer can split a long read-back anywhere. A piece
 * of the sentence that has just ended is not: it can be the answer to a question with options.
 * It is one again when a later sentence was only shown: that one is what the user answers.
 * A result with an answer in it that none of these sentences holds is never an echo: "yes
 * create this contact" over that very question.
 */
export function isEcho(result: string, agent: AgentSpeech): boolean {
  const words = wordsOf(result);
  const spanned = agent.ended
    .filter((sentence) => sentence.agoMs <= ECHO_SPAN_MS)
    .map((sentence) => wordsOf(sentence.text));
  const last = agent.ended.at(-1);
  const recent = last !== undefined && last.agoMs <= ECHO_TAIL_MS ? wordsOf(last.text) : undefined;
  const heard = new Set([...wordsOf(agent.speaking ?? ""), ...spanned.flat()]);
  if (words.some((word) => ANSWER_WORDS.has(word) && !heard.has(word))) {
    return false;
  }
  if (agent.speaking !== undefined) {
    const current = wordsOf(agent.speaking);
    return (
      mostlyIn(words, [...current, ...(recent ?? [])]) ||
      (mostlyIn(words, [...current, ...spanned.flat()]) &&
        spanned.some((sentence) => repeatsPieceOf(sentence, words)))
    );
  }
  if (recent === undefined) {
    return false;
  }
  const earlier = agent.shownAfter === true ? spanned : spanned.slice(0, -1);
  return (
    (mostlyIn(words, recent) && mostlyIn(recent, words)) ||
    (mostlyIn(words, spanned.flat()) && earlier.some((sentence) => repeatsPieceOf(sentence, words)))
  );
}
