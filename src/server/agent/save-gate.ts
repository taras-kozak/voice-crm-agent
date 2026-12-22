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
  /**
   * True when the agent said nothing between the save question that ends the heard read-back
   * and the latest user message, so that message can only be the answer to it.
   */
  answersSaveQuestion: boolean;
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
  | "not_a_confirmation"
  | "other_question";

export type SaveDecision =
  | { allowed: true }
  | { allowed: false; reason: RefusalReason; message: string };

/** Words that give permission to save. */
const CONSENT_WORDS = new Set([
  "yes",
  "yeah",
  "yep",
  "yup",
  "sure",
  "okay",
  "ok",
  "alright",
  "correct",
  "right",
  "perfect",
  "absolutely",
  "fine",
  "good",
  "save",
  "confirm",
  "confirmed",
  "ahead",
]);
/** Words that may sit around a consent word without changing what it means. */
const FILLER_WORDS = new Set([
  "please",
  "it",
  "now",
  "go",
  "on",
  "do",
  "that",
  "that's",
  "thats",
  "this",
  "is",
  "it's",
  "its",
  "all",
  "looks",
  "sounds",
  "great",
  "the",
  "contact",
  "thanks",
  "thank",
  "you",
  "i",
  "so",
  "just",
  "everything",
  "thing",
]);
/** The word that asks for the save itself, whatever the agent said last. */
const SAVE_WORD = "save";
/** Whole messages that give permission without a consent word. */
const CONSENT_PHRASES = [
  ["do", "it"],
  ["please", "do"],
  ["go", "for", "it"],
];
/** A message that opens with one of these asks something ("Is the email correct?"). */
const QUESTION_OPENERS = new Set([
  "is",
  "are",
  "am",
  "can",
  "could",
  "should",
  "would",
  "will",
  "do",
  "does",
  "did",
  "shall",
  "may",
  "must",
  "have",
  "has",
]);

const READ_BACK_FIRST =
  "Call read_back: it also asks the user whether to save. Then wait for their answer.";
// A bare "yes" to the model's own question would be refused again, so the user has to say "save".
const ASK_PLAINLY =
  'The user has heard the current details, so do not read them back again: ask them to say "save it" if they want the contact saved, and wait. After a question of yours, "yes" alone is not enough.';

const MESSAGES: Record<RefusalReason, string> = {
  no_read_back: `Not saved: the user has not heard the current details to the end. ${READ_BACK_FIRST}`,
  form_changed: `Not saved: the form changed after the last read-back, so the user has not heard what it holds now. ${READ_BACK_FIRST}`,
  quote_not_found: `Not saved: no message from the user contains that quote. ${ASK_PLAINLY}`,
  not_latest: `Not saved: that quote is not from the user's latest message after the read-back. ${ASK_PLAINLY}`,
  not_a_confirmation: `Not saved: the user's latest message is not a plain permission to save. ${ASK_PLAINLY}`,
  other_question: `Not saved: you spoke after the read-back's question, so the user's short answer may be meant for what you said. ${ASK_PLAINLY}`,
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

/**
 * Plain permission to save: consent words or a consent phrase, with nothing beside them but
 * filler. Anything else (a refusal, a delay, a correction, a question, a language the lists do
 * not know) is not permission. The lists err towards refusing.
 */
function permits(text: string): boolean {
  if (/[?\uFF1F]/u.test(text)) {
    return false;
  }
  const words = wordsOf(text);
  const phrases = CONSENT_PHRASES.filter((phrase) => containsSequence(words, phrase));
  const opensWithPhrase = phrases.some((phrase) => phrase.every((word, at) => words[at] === word));
  if (QUESTION_OPENERS.has(words[0] ?? "") && !opensWithPhrase) {
    return false;
  }
  const allowed = (word: string) =>
    CONSENT_WORDS.has(word) ||
    FILLER_WORDS.has(word) ||
    phrases.some((phrase) => phrase.includes(word));
  const consents = phrases.length > 0 || words.some((word) => CONSENT_WORDS.has(word));
  return consents && words.every(allowed);
}

function refuse(reason: RefusalReason): SaveDecision {
  return { allowed: false, reason, message: MESSAGES[reason] };
}

/**
 * The save runs only when all of these hold:
 * 1. a read-back was heard to its end after the last change to the form;
 * 2. the quote appears in a user message received after that read-back ended;
 * 3. that message is the latest user message;
 * 4. it is not a question: no question mark, and it does not open with a word such as "is"
 *    or "can";
 * 5. it is plain permission: a consent word or phrase, with nothing beside it but filler;
 *    the quote is one too;
 * 6. it asks for the save itself ("save"), or it answers the read-back's save question: a bare
 *    "yes" to anything else the agent asked is not permission to save.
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
  if (!permits(userMessages[latest] ?? "") || !permits(quote)) {
    return refuse("not_a_confirmation");
  }
  if (!state.answersSaveQuestion && !wordsOf(userMessages[latest] ?? "").includes(SAVE_WORD)) {
    return refuse("other_question");
  }
  return { allowed: true };
}
