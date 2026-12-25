// Whether a save may run. The model understands the user, in whatever words they agree, and asks
// for the save with `save_contact`, saying what the latest message does. This check looks at no
// meaning itself: it takes the model's word for that, and holds what the model cannot know, or could
// get wrong without noticing. The user has seen the form as it is now, spoke after
// that, and it was the user who spoke.
import { SAVE_QUESTION } from "../../shared/agent-wording.ts";

/** A point in the call, as counts: what came before it, and which form was on the screen. */
export interface Moment {
  /** Grows with every change to the form. */
  formVersion: number;
  /** How many messages the user had sent. */
  messages: number;
  /** How many sentences the agent had sent for speech. */
  sentences: number;
}

type RefusalReason =
  | "not_shown"
  | "form_changed"
  | "said_before"
  | "not_latest"
  | "no_agreement"
  | "own_words"
  | "consent_used";

export type SaveDecision =
  | { allowed: true }
  | { allowed: false; reason: RefusalReason; message: string };

// No refusal gives the model words of consent to ask for: it would say them first, and the
// microphone could return them as the user's.
const ASK_AGAIN =
  "What they asked for before no longer counts. Call read_back: it also asks the user whether to save. Then wait for their next message, and do not tell them which words to say. Save only if that message itself agrees or asks for it.";

const MESSAGES: Record<RefusalReason, string> = {
  not_shown: `Not saved: the user does not know yet what the form holds. ${ASK_AGAIN}`,
  form_changed: `Not saved: the form changed, and the user does not know yet what it holds now. ${ASK_AGAIN}`,
  said_before: `Not saved: the user said that before the form held what it holds now. ${ASK_AGAIN}`,
  not_latest:
    "Not saved: that quote is not from the user's latest message. Read their latest message again. If it agrees to the save, call save_contact with words from it. Otherwise deal with what they said.",
  no_agreement:
    "Not saved: the user's latest message does not agree to the save, and what they asked for before no longer counts. Deal with their latest message. If it asks about the save, answer that, and say that the contact is not saved yet.",
  own_words: `Not saved: the user's message only repeats words you said yourself, so it may be your own voice, returned by their microphone. ${ASK_AGAIN}`,
  consent_used:
    'Not saved: the user has not agreed since they interrupted you, since they saw the form as it is now, or since the last try to save, and one "yes" allows one try. Deal with what they said first. If they still want the contact saved, call read_back: it also asks them whether to save. Then wait for their answer, and do not tell them which words to say.',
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
 * Follows the call and answers one question: may the model save now? The agent tells it what was
 * said and when the form changed. Then `check` decides.
 */
export class SaveGate {
  private formVersion = 0;
  /** Every user message of the call, in the order received. */
  private readonly messages: string[] = [];
  /** The sentences sent for speech, in order, without the greeting and the goodbye. */
  private readonly sentences: string[] = [];
  /** How many of them were sent before the latest user message: only those can be its echo. */
  private beforeLatest = 0;
  /** The page knows that the latest user message is not the agent's voice: typed, for one. */
  private latestNotEcho = false;
  /** Since when the user knows the form: it was filled, read aloud, or asked about again. */
  private knownSince: Moment | undefined;
  /** How many messages the user had sent when they were last asked whether to save. */
  private askedAfter: number | undefined;
  /** Whether the latest user message can still allow a save. */
  private consentStands = false;

  /** A sentence went to the page for speech. */
  agentSaid(sentence: string): void {
    this.sentences.push(sentence);
  }

  /** `behind`: said before the page had everything the agent sent, so it agrees to none of that. */
  userSaid(message: string, { notEcho, behind }: { notEcho: boolean; behind: boolean }): void {
    this.messages.push(message);
    this.latestNotEcho = notEcho;
    this.beforeLatest = this.sentences.length;
    this.consentStands = !behind;
  }

  /**
   * The user interrupted. The page reports that before the words that caused it, so a "yes" that is
   * already here is older than this stop. Words that follow can allow a save again.
   */
  userStopped(): void {
    this.consentStands = false;
  }

  /**
   * The form may hold something else now, or lacks a change the user asked for: what they knew of it
   * no longer counts.
   */
  formChanged(): void {
    this.formVersion += 1;
  }

  /**
   * The user knows the form as it was at that moment, and what they say after it can allow a save.
   * Its count of sentences may be of an earlier moment, when an echo of those can still arrive.
   */
  userKnowsForm(since: Moment): void {
    this.knownSince = since;
  }

  /** The user was asked whether to save. */
  asked(): void {
    this.askedAfter = this.messages.length;
  }

  /** Save is about to be clicked: one "yes" allows one try. */
  consentUsed(): void {
    this.consentStands = false;
  }

  now(): Moment {
    return {
      formVersion: this.formVersion,
      messages: this.messages.length,
      sentences: this.sentences.length,
    };
  }

  /** Whether the user has said nothing yet since they were asked. */
  get questionIsOpen(): boolean {
    return this.askedAfter !== undefined && this.messages.length <= this.askedAfter;
  }

  get userMessages(): readonly string[] {
    return this.messages;
  }

  /** How many sentences the agent had sent before the user's latest message. */
  get sentencesBeforeLatest(): number {
    return this.beforeLatest;
  }

  /**
   * Whether the model may save on what it takes for the user's consent:
   * 1. the user knows the form as it is now;
   * 2. their latest message came after that;
   * 3. the model means that message, and not an earlier one;
   * 4. the model says that this message, by itself, agrees to the save or asks for it;
   * 5. the message is not just a piece of what the agent has said since, unless the page knows that
   *    it is no echo;
   * 6. the message was not used for a try before, and no interruption came after it.
   */
  check({ quote, agrees }: { quote: string; agrees: boolean }): SaveDecision {
    const since = this.knownSince;
    if (since === undefined) {
      return refuse("not_shown");
    }
    if (since.formVersion !== this.formVersion) {
      return refuse("form_changed");
    }
    if (this.messages.length <= since.messages) {
      return refuse("said_before");
    }
    const latest = wordsOf(this.messages.at(-1) ?? "");
    if (!isQuoteOf(latest, wordsOf(quote))) {
      return refuse("not_latest");
    }
    if (!agrees) {
      return refuse("no_agreement");
    }
    const mayBeEchoOf = this.sentences.slice(since.sentences, this.beforeLatest);
    if (!this.latestNotEcho && isPieceOf(mayBeEchoOf, latest)) {
      return refuse("own_words");
    }
    return this.consentStands ? { allowed: true } : refuse("consent_used");
  }
}
