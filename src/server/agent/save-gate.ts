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

/** Whole phrases that say yes, without punctuation and apostrophes. */
const ANSWERS = [
  "yes",
  "yeah",
  "yep",
  "yup",
  "sure",
  "of course",
  "definitely",
  "absolutely",
  "okay",
  "ok",
  "alright",
  "perfect",
  "correct",
  "right",
  "its correct",
  "thats correct",
  "thats right",
  "that is correct",
  "that is right",
  "all correct",
  "thats all correct",
  "everything is correct",
  "looks good",
  "that looks good",
  "everything looks good",
  "sounds good",
  "confirm",
  "confirmed",
  "i confirm",
];
/** Whole phrases that tell the agent to go on with the save. */
const REQUESTS = [
  "do it",
  "please do",
  "go for it",
  "go ahead",
  "save",
  "save it",
  "save the contact",
  "save this contact",
  "go ahead and save",
  "go ahead and save it",
  "go ahead and save the contact",
];
/** Requests that count only beside a phrase above: some are words of the agent's own question. */
const WEAK_REQUESTS = ["go on", "create it", "create the contact", "create this contact"];
const THANKS = ["thanks", "thank you"];
/** The word that asks for the save itself, whatever the agent said last. */
const SAVE_WORD = "save";

const anyOf = (phrases: string[]) => `(?:${phrases.join("|")})`;

/**
 * Answers, then requests, then courtesy; thanks may also stand among the answers. The order
 * matters: "Please correct" and "Do it right" hold only listed words, but ask for a change, and
 * so may "Correct, please". A "now" has one place before the first request and one after the
 * last, so no text can be read in many ways and slow the check down.
 */
const PERMISSION = new RegExp(
  "^(?!.*\\b(?:correct|right) please $)" +
    `(?:${anyOf([...ANSWERS, ...THANKS])} )*` +
    `(?:(?:now )?(?:(?:please )?${anyOf([...REQUESTS, ...WEAK_REQUESTS])} )+(?:now )?)?` +
    `(?:${anyOf(["please", ...THANKS])} )*$`,
);
/** The same without an answer or a full request: no permission alone. */
const NO_CONSENT = new RegExp(`^(?:${anyOf([...WEAK_REQUESTS, ...THANKS, "please", "now"])} )*$`);

/** A question mark, or a symbol such as an emoji, which can turn a "yes" around. */
const QUESTION_OR_SYMBOL = /[?\u061F\u203D\u2047-\u2049\uFE56\uFF1F]|\p{S}/u;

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
 * Plain permission to save: whole phrases from the lists, in their order, and nothing else.
 * Phrases and not single words, because allowed words can add up to something else: "That's
 * all right, thanks" declines, and "So is it correct" asks. Anything the lists do not know is
 * not permission.
 */
function permits(text: string): boolean {
  if (QUESTION_OR_SYMBOL.test(text)) {
    return false;
  }
  const words = wordsOf(text)
    .map((word) => `${word.replaceAll("'", "")} `)
    .join("");
  return PERMISSION.test(words) && !NO_CONSENT.test(words);
}

function refuse(reason: RefusalReason): SaveDecision {
  return { allowed: false, reason, message: MESSAGES[reason] };
}

/**
 * The save runs only when all of these hold:
 * 1. a read-back was heard to its end after the last change to the form;
 * 2. the quote appears in a user message received after that read-back ended;
 * 3. that message is the latest user message;
 * 4. it holds no question mark and no symbol such as an emoji;
 * 5. it is plain permission: answers, requests and courtesy from the lists, in that order, and
 *    nothing else; the quote is too;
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
