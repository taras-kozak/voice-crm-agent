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
   * and the latest user message. The user may still have answered it in an earlier message.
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
  | "other_question"
  | "mixed_answers";

export type SaveDecision =
  | { allowed: true }
  | { allowed: false; reason: RefusalReason; message: string };

/** Whole phrases that give permission to save, without punctuation and apostrophes. */
const CONSENT_PHRASES = [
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
  "thats correct",
  "thats right",
  "that is correct",
  "that is right",
  "all correct",
  "everything is correct",
  "looks good",
  "sounds good",
  "confirm",
  "confirmed",
  "i confirm",
  "do it",
  "please do",
  "go for it",
  "go ahead",
  "save",
  "save it",
  "save the contact",
  "go ahead and save it",
  "go ahead and save the contact",
];
/** Phrases that may stand beside a consent phrase but give no permission alone. */
const COURTESY_PHRASES = [
  "please",
  "thanks",
  "thank you",
  "now",
  "go on",
  "create it",
  "create the contact",
];
/** The word that asks for the save itself, whatever the agent said last. */
const SAVE_WORD = "save";

/** Matches words joined by single spaces that are these phrases and nothing else. */
function onlyPhrases(phrases: string[]): RegExp {
  return new RegExp(`^(?:(?:${phrases.join("|")})(?: |$))+$`);
}

const CONSENT_OR_COURTESY = onlyPhrases([...CONSENT_PHRASES, ...COURTESY_PHRASES]);
const COURTESY_ONLY = onlyPhrases(COURTESY_PHRASES);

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
  mixed_answers: `Not saved: since the read-back the user also said something that is not permission to save, so the short answer after it is not clear. Deal with what they said first. If the form stays as it is: ${ASK_PLAINLY}`,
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
 * Plain permission to save: whole consent phrases, with nothing beside them but courtesy.
 * Phrases and not single words, because allowed words can add up to something else: "That's
 * all right, thanks" declines, and "So is it correct" asks. Anything the lists do not know is
 * not permission.
 */
function permits(text: string): boolean {
  if (/[?\uFF1F]/u.test(text)) {
    return false;
  }
  const words = wordsOf(text).join(" ").replaceAll("'", "");
  return CONSENT_OR_COURTESY.test(words) && !COURTESY_ONLY.test(words);
}

function refuse(reason: RefusalReason): SaveDecision {
  return { allowed: false, reason, message: MESSAGES[reason] };
}

/**
 * The save runs only when all of these hold:
 * 1. a read-back was heard to its end after the last change to the form;
 * 2. the quote appears in a user message received after that read-back ended;
 * 3. that message is the latest user message;
 * 4. it holds no question mark;
 * 5. it is plain permission: consent phrases, with nothing beside them but courtesy; the
 *    quote is too;
 * 6. it asks for the save itself ("save"), or it answers the read-back's save question: the
 *    agent said nothing after that question, and every user message since is plain permission.
 *    A bare "yes" to another question, or an "okay" after a "no", is not permission to save.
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
  const latestMessage = userMessages[latest] ?? "";
  if (holders[latest] !== true || latest < readBack.userMessagesBefore) {
    return refuse("not_latest");
  }
  if (!permits(latestMessage) || !permits(quote)) {
    return refuse("not_a_confirmation");
  }
  if (wordsOf(latestMessage).includes(SAVE_WORD)) {
    return { allowed: true };
  }
  if (!state.answersSaveQuestion) {
    return refuse("other_question");
  }
  if (!userMessages.slice(readBack.userMessagesBefore).every(permits)) {
    return refuse("mixed_answers");
  }
  return { allowed: true };
}
