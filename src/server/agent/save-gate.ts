// Whether a save may run. The model understands the user, in whatever words they agree, and asks
// for the save with `save_contact`. This check looks at no meaning: it holds what the model cannot
// know, or could get wrong without noticing. The user has seen the form as it is now, spoke after
// that, and it was the user who spoke.
import { SAVE_QUESTION } from "../../shared/agent-wording.ts";

export interface SaveGateState {
  /** Grows with every change to the form. */
  formVersion: number;
  /** Since when the user knows the form: it was filled, read aloud, or asked about again. */
  shown: ShownForm | undefined;
  /** Every user message of the call, in the order received. */
  userMessages: string[];
  /** The page knows that the latest user message is not the agent's voice: typed, for one. */
  latestNotEcho: boolean;
  /** Every sentence the agent sent for speech before the latest user message, in order. */
  agentSentences: readonly string[];
}

interface ShownForm {
  /** The form's version the user knows. */
  formVersion: number;
  /** How many user messages had arrived by then. */
  userMessagesBefore: number;
  /** How many sentences the agent had sent for speech by then. */
  agentSentencesBefore: number;
}

type RefusalReason = "not_shown" | "form_changed" | "said_before" | "not_latest" | "own_words";

export type SaveDecision =
  | { allowed: true }
  | { allowed: false; reason: RefusalReason; message: string };

// No refusal gives the model words of consent to ask for: it would say them first, and the
// microphone could return them as the user's.
const ASK_AGAIN =
  "Call read_back: it also asks the user whether to save. Then wait for their answer, and do not tell them which words to say.";

const MESSAGES: Record<RefusalReason, string> = {
  not_shown: `Not saved: the user does not know yet what the form holds. ${ASK_AGAIN}`,
  form_changed: `Not saved: the form changed, and the user does not know yet what it holds now. ${ASK_AGAIN}`,
  said_before: `Not saved: the user said that before the form held what it holds now. ${ASK_AGAIN}`,
  not_latest:
    "Not saved: that quote is not from the user's latest message. Read their latest message again. If it agrees to the save, call save_contact with words from it. Otherwise deal with what they said.",
  own_words: `Not saved: the user's message only repeats words you said yourself, so it may be your own voice, returned by their microphone. ${ASK_AGAIN}`,
};

/** What the recognizer makes of the same word. */
const HEARD_AS: Partial<Record<string, string>> = {
  ok: "okay",
  contacts: "contact",
  contract: "contact",
  contracts: "contact",
  1: "one",
};

/**
 * Values the agent reads aloud, a name above all, that can come back through the microphone as
 * words of consent, because they sound the same.
 */
const SOUND_ALIKES: readonly [RegExp, string][] = [
  [/\b(?:\w*wright|write|rite)\b/g, "right"],
  [/\b(?:shore|shure|schur)\b/g, "sure"],
  [/\bde ?witt?\b/g, "do it"],
];

/** "O.K.", "O K" and "O-K" are one word, as they are for the page (`request-words.ts`). */
const SPELLED_OK = /\bo(?:\.\s?|[\s-])k\b/g;

/** Lower-case words, without punctuation and apostrophes. */
function wordsOf(text: string): string[] {
  const plain = text
    .toLowerCase()
    .replaceAll(/['\u2018\u2019]/g, "")
    .replaceAll(SPELLED_OK, "ok");
  return (plain.match(/[\p{L}\p{N}]+/gu) ?? []).map((word) => HEARD_AS[word] ?? word);
}

function containsSequence(words: string[], sequence: string[]): boolean {
  return words.some((_, start) => sequence.every((word, offset) => words[start + offset] === word));
}

/**
 * Whether all of a message is a piece of what the agent said, as it was said or as it may be heard.
 * The microphone can return the end of one sentence and the next one together.
 */
function isPieceOf(sentences: readonly string[], message: string[]): boolean {
  // "Create" is a whole answer to "Shall I create this contact?".
  const compared =
    message.length === 1 ? sentences.filter((sentence) => sentence !== SAVE_QUESTION) : sentences;
  const words = compared.flatMap(wordsOf);
  const heard = SOUND_ALIKES.reduce(
    (text, [sound, consent]) => text.replaceAll(sound, consent),
    words.join(" "),
  );
  return containsSequence(words, message) || containsSequence(heard.split(" "), message);
}

/**
 * Whether the model quotes that message. It tidies a quote up ("you can you can create" becomes
 * "you can create"), so half of the words are enough.
 */
function isQuoteOf(message: string[], quote: string[]): boolean {
  const known = quote.filter((word) => message.includes(word));
  return known.length > 0 && known.length * 2 >= quote.length;
}

function refuse(reason: RefusalReason): SaveDecision {
  return { allowed: false, reason, message: MESSAGES[reason] };
}

/**
 * Whether the model may save on what it takes for the user's consent:
 * 1. the user knows the form as it is now;
 * 2. their latest message came after that;
 * 3. the model means that message, and not an earlier one;
 * 4. the message is not just a piece of what the agent has said since, unless the page
 *    knows that it is no echo.
 */
export function checkSave(state: SaveGateState, saidByUser: string): SaveDecision {
  const { shown, userMessages } = state;
  if (shown === undefined) {
    return refuse("not_shown");
  }
  if (shown.formVersion !== state.formVersion) {
    return refuse("form_changed");
  }
  if (userMessages.length <= shown.userMessagesBefore) {
    return refuse("said_before");
  }
  const latest = wordsOf(userMessages.at(-1) ?? "");
  if (!isQuoteOf(latest, wordsOf(saidByUser))) {
    return refuse("not_latest");
  }
  const agentSentences = state.agentSentences.slice(shown.agentSentencesBefore);
  return !state.latestNotEcho && isPieceOf(agentSentences, latest)
    ? refuse("own_words")
    : { allowed: true };
}
