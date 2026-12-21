// Decides whether a recognition result is the agent's own voice coming back through the
// microphone. Browser speech recognition has no echo cancellation, so on speakers the
// recognizer hears the agent too.

/** "Mostly": at least this share of the words. */
const MOSTLY = 0.7;
/** The final result of an echo arrives late: the guard looks back this long. */
export const ECHO_TAIL_MS = 1000;

export interface AgentSpeech {
  /** The sentence being spoken now, if any. */
  speaking: string | undefined;
  /** The sentence that ended last (the spoken part, if it was cut off), and how long ago. */
  ended: { text: string; agoMs: number } | undefined;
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
 */
export function isEcho(result: string, agent: AgentSpeech): boolean {
  const words = wordsOf(result);
  const recent =
    agent.ended !== undefined && agent.ended.agoMs <= ECHO_TAIL_MS
      ? wordsOf(agent.ended.text)
      : undefined;
  if (agent.speaking !== undefined) {
    return mostlyIn(words, [...wordsOf(agent.speaking), ...(recent ?? [])]);
  }
  return recent !== undefined && mostlyIn(words, recent) && mostlyIn(recent, words);
}
