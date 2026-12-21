// Whether a save may run. The model asks for it with `save_contact`; this check, not the
// prompt, decides. It errs towards refusing: a refused save costs one more sentence, a wrong
// save cannot be undone in this demo.

export interface SaveGateState {
  /** Grows with every change to the form. */
  formVersion: number;
  /** The last read-back the user heard to its end. */
  readBack: HeardReadBack | undefined;
  /** Every user message of the call, in the order received. */
  userMessages: string[];
}

interface HeardReadBack {
  /** The form's version the read-back described. */
  formVersion: number;
  /** How many user messages had arrived when the read-back ended. */
  userMessagesBefore: number;
}

type RefusalReason =
  | "no_read_back"
  | "form_changed"
  | "quote_not_found"
  | "not_latest"
  | "not_a_confirmation";

export type SaveDecision =
  | { allowed: true }
  | { allowed: false; reason: RefusalReason; message: string };

const REFUSAL_WORDS = new Set([
  "no",
  "nope",
  "nah",
  "not",
  "never",
  "don't",
  "dont",
  "wait",
  "stop",
  "hold",
  "cancel",
  "change",
]);
const CONSENT_WORDS = new Set([
  "yes",
  "yeah",
  "yep",
  "sure",
  "okay",
  "ok",
  "correct",
  "save",
  "confirm",
]);
const CONSENT_PHRASES = [["go", "ahead"]];
const QUESTION_WORDS = new Set(["what", "why", "how", "when", "where", "who", "which", "shall"]);

const ASK_AGAIN = "Call read_back, then ask the user whether to save, and wait for their answer.";

const MESSAGES: Record<RefusalReason, string> = {
  no_read_back: `Not saved: the user has not heard the current details to the end. ${ASK_AGAIN}`,
  form_changed: `Not saved: the form changed after the last read-back, so the user has not heard what it holds now. ${ASK_AGAIN}`,
  quote_not_found: `Not saved: no message from the user contains that quote. ${ASK_AGAIN}`,
  not_latest: `Not saved: that quote is not from the user's latest message after the read-back. ${ASK_AGAIN}`,
  not_a_confirmation: `Not saved: the user's latest message is not a clear permission to save. ${ASK_AGAIN}`,
};

/** Lower-case words, with punctuation dropped and apostrophes inside a word kept. */
function wordsOf(text: string): string[] {
  const plain = text.toLowerCase().replaceAll(/[\u2018\u2019]/g, "'");
  return plain.match(/[\p{L}\p{N}]+(?:'\p{L}+)*/gu) ?? [];
}

function containsSequence(words: string[], sequence: string[]): boolean {
  if (sequence.length === 0) {
    return false;
  }
  return words.some((_, start) => sequence.every((word, offset) => words[start + offset] === word));
}

function refuses(words: string[]): boolean {
  return words.some((word) => REFUSAL_WORDS.has(word) || word.endsWith("n't"));
}

function permits(words: string[]): boolean {
  const consent =
    words.some((word) => CONSENT_WORDS.has(word)) ||
    CONSENT_PHRASES.some((phrase) => containsSequence(words, phrase));
  return consent && !words.some((word) => QUESTION_WORDS.has(word));
}

function refuse(reason: RefusalReason): SaveDecision {
  return { allowed: false, reason, message: MESSAGES[reason] };
}

/**
 * The save runs only when all of these hold:
 * 1. a read-back was heard to its end after the last change to the form;
 * 2. the quote appears in a user message received after that read-back ended;
 * 3. that message is the latest user message;
 * 4. it holds no word of refusal or delay;
 * 5. it holds a word of consent and no question word.
 */
export function checkSave(state: SaveGateState, quote: string): SaveDecision {
  const { readBack, userMessages } = state;
  if (readBack === undefined) {
    return refuse("no_read_back");
  }
  if (readBack.formVersion !== state.formVersion) {
    return refuse("form_changed");
  }
  const quoted = wordsOf(quote);
  const holders = userMessages.map((message) => containsSequence(wordsOf(message), quoted));
  if (!holders.includes(true)) {
    return refuse("quote_not_found");
  }
  const latest = userMessages.length - 1;
  if (holders[latest] !== true || latest < readBack.userMessagesBefore) {
    return refuse("not_latest");
  }
  const words = wordsOf(userMessages[latest] ?? "");
  if (refuses(words) || !permits(words)) {
    return refuse("not_a_confirmation");
  }
  return { allowed: true };
}
