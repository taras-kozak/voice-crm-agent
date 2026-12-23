// Whether a save may run. The model asks for it with `save_contact`; this check, not the
// prompt, decides. It errs towards refusing: a refused save costs one more sentence, a wrong
// save cannot be undone in this demo.

import { AGREEING_WORDS } from "./heard-details.ts";
import { SAVE_QUESTION } from "./read-back.ts";

export interface SaveGateState {
  /** Grows with every change to the form. */
  formVersion: number;
  /** The last read-back whose values the user heard to their end. */
  readBack: HeardReadBack | undefined;
  /** Since when the user can see the form as it is: it was filled, or began to be read aloud. */
  begun: HeardReadBack | undefined;
  /** Every user message of the call, in the order received. */
  userMessages: string[];
  /** The user knows that the CRM has a contact like this one, so "a new one" is this one. */
  knowsSimilar: boolean;
  /**
   * True when the agent said nothing but the same values between the save question that ends the
   * heard read-back and the latest user message. The user may still have answered it in an earlier
   * message.
   */
  answersSaveQuestion: boolean;
  /** Every sentence the agent sent for speech before the latest user message, in order. */
  agentSentences: readonly string[];
}

interface HeardReadBack {
  /** The form's version the read-back described. */
  formVersion: number;
  /** How many user messages had arrived when its values were heard, or began to be read. */
  userMessagesBefore: number;
  /** How many sentences the agent had sent for speech when the read-back began. */
  agentSentencesBefore: number;
}

type RefusalReason =
  | "no_read_back"
  | "form_changed"
  | "quote_not_found"
  | "not_latest"
  | "not_a_confirmation"
  | "own_words"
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
  "i agree",
  "agreed",
  "approved",
  "i approve",
  "i approve it",
  "its good",
  "it is correct",
  "it looks good",
  "everything is good",
  "its all correct",
  "this is correct",
  "everythings correct",
  "thats perfect",
  "all right",
];
/** Whole answers to "Shall I create this contact?", so nothing but thanks may follow them. */
const LEAVE = ["you can", "you may", "you shall", "you can yes"];
/** Whole phrases that tell the agent to go on with the save. */
const PLAIN_REQUESTS = [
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
  "go ahead and create it",
  "go ahead and create the contact",
  "go ahead and create this contact",
  "go ahead and do it",
  "go ahead and create",
  "save contact",
  "save this",
  "save that",
];
/**
 * Requests that count only beside a phrase above: "create this contact" is the end of the
 * read-back's question, and "create the contact" is how the recognizer may mishear it.
 */
const CREATE_REQUESTS = [
  "create",
  ...["create", "add", "make"].flatMap((verb) =>
    ["contact", "the contact", "this contact"].map((object) => `${verb} ${object}`),
  ),
  ...["it", "this", "that", "him", "her", "this one"].map((object) => `create ${object}`),
  "create this contact for me",
  "save him",
  "save her",
];
const WEAK_REQUESTS = [
  ...CREATE_REQUESTS,
  "go on",
  "continue",
  "proceed",
  "do that",
  // Not "a new contact", which can be another one, nor "add her" and "make it", which can go on
  // with a detail.
  "create a contact",
];
/**
 * "You can save it", "I want you to create it": the same request as a whole sentence. Not "you can
 * add it" or "let's continue": those can be about one more detail, or the talk.
 */
const LEADS = [
  "you can",
  "you can please",
  "you can go ahead and",
  "you may",
  "you shall",
  "you should",
  "i want you to",
  "i would like you to",
  "id like you to",
  "lets",
];
const REQUESTS = [
  ...PLAIN_REQUESTS,
  ...LEADS.flatMap((lead) =>
    [...PLAIN_REQUESTS, ...CREATE_REQUESTS].map((request) => `${lead} ${request}`),
  ),
  "you can create a contact",
  "you can do that",
];
/** Said around a permission; none of them is one. */
const COURTESY = [
  "thanks",
  "thank you",
  "nice",
  "great",
  "good",
  "very good",
  "cool",
  "fine",
  "all good",
  "thats fine",
  "its fine",
  "that is fine",
  // Alone it can begin a polite "no": "It is all right, thanks".
  "(?<=\\b(?:yes|yeah|yep|yup) )it is",
  "i do",
  "thats it",
];
/** What the user may ask for in the same breath, after the save. */
const NEXT_STEP =
  "(?:(?:and )?(?:then )?(?:please )?(?:open|show)(?: me)? (?:it|the record|this record|the contact|her record|his record) )?";
/**
 * Words the agent may say, a name above all, that the recognizer can write as a phrase above
 * because they sound the same.
 */
const SOUND_ALIKES: readonly [RegExp, string][] = [
  [/\b(?:\w*wright|write|rite)\b/g, "right"],
  [/\b(?:shore|shure|schur)\b/g, "sure"],
  [/\bde ?witt?\b/g, "do it"],
];
/** No plain permission is longer. */
const MAX_PERMISSION_WORDS = 40;
/** The word that asks for the save itself, whatever the agent said last. */
const SAVE_WORD = "save";
/**
 * All the words of a clear request to create or save, however it is put: "I already checked it. This
 * is correct. Please create a contact." Any other word can be about a value, or turn it around.
 */
const REQUEST_WORDS = new Set(AGREEING_WORDS);
const ASKS_FOR_SAVE = /\b(?:create|save)\b/;
/** "Should I save it", "let me", "correct it": a question, or something to do before the save. */
const NOT_YET = new RegExp(
  [
    "\\b(?:can|could|let|may|would) (?:i|me)\\b",
    // "Is it ready to save", but not "this is the contact" or "that is all".
    "(?<!\\b(?:this|that|it) )\\bis (?:it|this|that|everything|all|the)\\b",
    "\\bi (?:(?:already|can|just|may|now) )*(?:create|save)\\b",
    "\\b(?:please|to|you|me|lets|can|could|may) (?:approve|correct|confirm)\\b",
    "\\bcorrect (?:it|this|that|the)\\b",
    // "Everything is correct and" agrees, "so correct and" asks.
    "^(?:(?:and|just|now|please|so|then) )*correct (?:please )?and\\b",
    "(?<!\\b(?:all|is|its|thats) )\\bcorrect everything (?!fine|good|great|is|looks|perfect|sounds)",
    // "The contact is ready to save" can be a question. "It is ready to save, please save it" asks.
    "^(?!.*\\b(?:please|sure|yeah|yep|yes|yup)\\b)(?!.*(?<!\\bready to )\\b(?:create|save)\\b).*\\bready to (?:create|save)\\b",
    "\\bwould it\\b",
    "\\bright (?:now )?(?:it|this|that|the)\\b",
    "\\b(?:create|save) (?:a|the) (?:correct|right)\\b",
    // One word is what the recognizer can make of a name: "Crete".
    "^create$",
  ].join("|"),
);
/** The user may put a request as a question to the agent. */
const ASKS_THE_AGENT = /\b(?:can|could) you (?:please )?(?:just )?(?:create|save)\b/;
/** What "Shall I" can come back as: beside the rest of the question none of these is the user's. */
export const SOUNDS_LIKE_SHALL_I = new Set(
  "a all can could i id i'd its ive just may now so sure that thats the then to well would".split(
    " ",
  ),
);

const anyOf = (phrases: string[]) => `(?:${phrases.join("|")})`;

/**
 * Answers, then requests, then courtesy; thanks may also stand among the answers. The order
 * matters: "Please correct" and "Do it right" hold only listed words, but ask for a change, and
 * so may "Correct, please". Some texts can be read in more than one way ("it is correct" is one
 * phrase or two), and each such phrase doubles the work, so only short texts are checked.
 */
const PERMISSION = new RegExp(
  "^(?!.*\\b(?:correct|right) please $)" +
    `(?:${anyOf([...ANSWERS, ...COURTESY])} )*` +
    `(?:${anyOf(LEAVE)} |(?:(?:and|so|then|now) )?(?:(?:please )?${anyOf([...REQUESTS, ...WEAK_REQUESTS])} )+(?:now )?${NEXT_STEP})?` +
    `(?:${anyOf(["please", ...COURTESY])} )*$`,
);
/** The same without an answer or a full request: no permission alone. */
const NO_CONSENT = new RegExp(
  `^(?:${anyOf([...WEAK_REQUESTS, ...COURTESY, "please", "now", "and", "so", "then"])} )*$`,
);

/** A question mark, or a symbol such as an emoji, which can turn a "yes" around. */
const QUESTION_OR_SYMBOL = /[?\u061F\u203D\u2047-\u2049\uFE56\uFF1F]|\p{S}/u;

// No refusal gives the model words of consent to ask for: it would say them first, and the check
// could no longer tell the user's "save it" from the agent's own.
const ASK_AGAIN =
  "Call read_back: it also asks the user whether to save. Then wait for their answer, and do not tell them which words to say.";
const THEIR_WORDS_FIRST = `Deal with what they said first. If they still want the contact saved: ${ASK_AGAIN}`;

const MESSAGES: Record<RefusalReason, string> = {
  no_read_back: `Not saved: the user has not heard the current details to the end. ${ASK_AGAIN}`,
  form_changed: `Not saved: the form changed after the last read-back, so the user has not heard what it holds now. ${ASK_AGAIN}`,
  quote_not_found: `Not saved: no message from the user contains that quote. ${ASK_AGAIN}`,
  not_latest: `Not saved: that quote is not from the user's latest message after the read-back. ${THEIR_WORDS_FIRST}`,
  not_a_confirmation: `Not saved: the user's latest message is not a plain permission to save. ${THEIR_WORDS_FIRST}`,
  own_words: `Not saved: the user's message repeats words you said yourself since the read-back began, so it may be your own voice, returned by their microphone. ${ASK_AGAIN}`,
  other_question: `Not saved: you spoke after the read-back's question, so the user's short answer may be meant for what you said. ${ASK_AGAIN}`,
  mixed_answers: `Not saved: since the read-back the user also said something that is not permission to save, so the short answer after it is not clear. ${THEIR_WORDS_FIRST}`,
};

/** Lower-case words, with punctuation dropped and apostrophes inside a word kept. */
function wordsOf(text: string): string[] {
  const plain = text.toLowerCase().replaceAll(/[\u2018\u2019]/g, "'");
  return plain.match(/[\p{L}\p{N}]+(?:'\p{L}+)*/gu) ?? [];
}

/** "O.K.", "O K" and "O-K", which would else be read as the two words "o" and "k". */
const SPELLED_OK = /(?<![\p{L}\p{N}])o(?:\.\s?|[\s-])k(?![\p{L}\p{N}])/giu;

const UH_UH = /\buh[\s-]+uh\b/giu;
/** Sounds that say nothing. */
const FILLER = /^(?:u+m+|uh|hm+)$/;
/** Nor do these before a plain "yes"; "Oh, right" can be a reaction to something else. */
const EXCLAMATION = /^(?:oh|ah|well)$/;
const PLAIN_YES = /^(?:yes|yeah|yep|yup|sure)$/;

/** What the recognizer makes of the words of an answer. */
const HEARD_AS: Partial<Record<string, string>> = {
  ok: "okay",
  contacts: "contact",
  contract: "contact",
  contracts: "contact",
};

/** The words as the lists of phrases write them; the recognizer spells "okay" in several ways. */
function plainWords(text: string): string[] {
  return wordsOf(text.replaceAll(SPELLED_OK, "ok").replaceAll(UH_UH, "no"))
    .filter((word) => !FILLER.test(word))
    .filter((word, index, all) => !EXCLAMATION.test(word) || !PLAIN_YES.test(all[index + 1] ?? ""))
    .map((word) => HEARD_AS[word] ?? word.replaceAll("'", ""));
}

/**
 * A clear request to create or save the contact, and nothing beside it that can be about a value.
 * Unlike a "yes" it needs no question before it.
 */
export function asksToSave(text: string): boolean {
  const plain = plainWords(text);
  const words = plain.join(" ");
  const isQuestion = QUESTION_OR_SYMBOL.test(text);
  return (
    plain.length <= MAX_PERMISSION_WORDS &&
    ASKS_FOR_SAVE.test(words) &&
    plain.every((word) => REQUEST_WORDS.has(word)) &&
    !NOT_YET.test(words) &&
    (!isQuestion || (ASKS_THE_AGENT.test(words) && !/\p{S}/u.test(text)))
  );
}

/** A sentence of the agent as its own words, and as the recognizer may write them. */
function heardAs(sentence: string): string[][] {
  const words = plainWords(sentence);
  const alike = SOUND_ALIKES.reduce(
    (text, [sound, phrase]) => text.replaceAll(sound, phrase),
    words.join(" "),
  );
  return [
    words,
    alike.split(" "),
    alike.replaceAll(/\ball? right\b/g, "alright").split(" "),
    alike.replaceAll(/\balright\b/g, "all right").split(" "),
  ];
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
export function permits(text: string): boolean {
  if (QUESTION_OR_SYMBOL.test(text)) {
    return false;
  }
  const plain = plainWords(text);
  if (plain.length > MAX_PERMISSION_WORDS) {
    return false;
  }
  const words = plain.map((word) => `${word} `).join("");
  return PERMISSION.test(words) && !NO_CONSENT.test(words);
}

/**
 * The words of consent in a message that must be the user's own. The microphone can return the
 * agent's voice, and the page's echo guard lets a short piece of a sentence pass, so a phrase
 * does not count when the agent said it, or a listed phrase inside it, or words that sound the
 * same: the surname "Wright" comes back as "right".
 */
function ownConsent(message: string, agentSentences: readonly string[]): string[] {
  const said = plainWords(message);
  const spoken = agentSentences.flatMap(heardAs);
  const phrases = [...ANSWERS, ...LEAVE, ...REQUESTS].filter((phrase) =>
    containsSequence(said, plainWords(phrase)),
  );
  const agents = phrases.filter((phrase) =>
    spoken.some((sentence) => containsSequence(sentence, plainWords(phrase))),
  );
  return phrases.filter(
    (phrase) => !agents.some((other) => containsSequence(plainWords(phrase), plainWords(other))),
  );
}

/** A piece of the save question that came back through the microphone: it answers nothing. */
function isPieceOfQuestion(message: string): boolean {
  return containsSequence(plainWords(SAVE_QUESTION), plainWords(message));
}

/**
 * Whether a request is the user's and not the agent's voice. Once the agent asked its question,
 * which ends in "create this contact", the message needs a word beside that end.
 */
function isOwnRequest(message: string, agentSentences: readonly string[]): boolean {
  const words = plainWords(message);
  const others = agentSentences.filter((sentence) => sentence !== SAVE_QUESTION).flatMap(heardAs);
  const asked = agentSentences.includes(SAVE_QUESTION);
  const spoken = asked ? [...others, plainWords(SAVE_QUESTION)] : others;
  const saidByAgent = [...REQUESTS, ...WEAK_REQUESTS]
    .map(plainWords)
    .filter((phrase) => containsSequence(words, phrase))
    // "You can create the contact" is the user's, though the agent said "create" before.
    .filter(
      (phrase, _, all) =>
        !all.some((other) => other.length > phrase.length && containsSequence(other, phrase)),
    )
    .some((phrase) => others.some((sentence) => containsSequence(sentence, phrase)));
  return (
    !saidByAgent &&
    words.some(
      (word) =>
        !(asked && SOUNDS_LIKE_SHALL_I.has(word)) &&
        !spoken.some((sentence) => sentence.includes(word)),
    )
  );
}

/** Said about the CRM's warning, "a new one" is the contact on the form. */
const ANOTHER_ONE = /\b(?:(?:a|the) )?(?:another|new|second|separate) (?:contact|one)\b/gi;

/** The words of a user who knows of a similar contact, as the Save check reads them. */
export function aboutThisContact(text: string): string {
  return text.replaceAll(ANOTHER_ONE, "it");
}

function refuse(reason: RefusalReason): SaveDecision {
  return { allowed: false, reason, message: MESSAGES[reason] };
}

/**
 * A clear request to create or save the contact is enough once the form holds its current values:
 * the user sees them. It must be the latest message, come after the last change, hold the quote, and
 * be the user's own.
 *
 * Any other permission, such as "yes", saves only when all of these hold:
 * 1. the values were heard to their end after the last change to the form;
 * 2. the quote appears in a user message received after that;
 * 3. that message is the latest user message;
 * 4. it holds no question mark and no symbol such as an emoji;
 * 5. it is plain permission: answers, requests and courtesy from the lists, in that order, and
 *    nothing else; the quote is too;
 * 6. some of its consent is nothing the agent said, or that sounds like what it said, since that
 *    read-back began, or since its question was asked again;
 * 7. that consent asks for the save itself ("save"), or it answers the read-back's save question: the
 *    agent said nothing after that question, and every user message since is plain permission
 *    or a piece of the question, returned by the microphone.
 *    A bare "yes" to another question, or an "okay" after a "no", is not permission to save.
 */
export function checkSave(state: SaveGateState, saidByUser: string): SaveDecision {
  const said = (text: string) => (state.knowsSimilar ? aboutThisContact(text) : text);
  const userMessages = state.userMessages.map(said);
  const quote = said(saidByUser);
  const isCurrent = (readBack: HeardReadBack | undefined) =>
    readBack?.formVersion === state.formVersion;
  const heard = isCurrent(state.readBack) ? state.readBack : undefined;
  const readBack = heard ?? (isCurrent(state.begun) ? state.begun : undefined);
  if (readBack === undefined) {
    return refuse(state.readBack === undefined ? "no_read_back" : "form_changed");
  }
  const quoted = plainWords(quote);
  const holders = userMessages.map((message) => containsSequence(plainWords(message), quoted));
  if (!holders.includes(true)) {
    return refuse("quote_not_found");
  }
  const latest = userMessages.length - 1;
  const latestMessage = userMessages[latest] ?? "";
  if (heard === undefined && latest < readBack.userMessagesBefore) {
    // Said before the form held what it holds now.
    return refuse("no_read_back");
  }
  if (holders[latest] !== true || latest < readBack.userMessagesBefore) {
    return refuse("not_latest");
  }
  // Read the same way: the agent's "I can create a new one" is no permission when it comes back.
  const agentSentences = state.agentSentences.slice(readBack.agentSentencesBefore).map(said);
  if (
    asksToSave(latestMessage) &&
    (asksToSave(quote) || permits(quote)) &&
    isOwnRequest(latestMessage, agentSentences)
  ) {
    return { allowed: true };
  }
  if (!permits(latestMessage) || !permits(quote)) {
    return refuse("not_a_confirmation");
  }
  if (heard === undefined) {
    return refuse("no_read_back");
  }
  const consent = ownConsent(latestMessage, agentSentences);
  if (consent.length === 0) {
    return refuse("own_words");
  }
  if (consent.some((phrase) => plainWords(phrase).includes(SAVE_WORD))) {
    return { allowed: true };
  }
  if (!state.answersSaveQuestion) {
    return refuse("other_question");
  }
  const answers = userMessages
    .slice(readBack.userMessagesBefore)
    .filter((message) => !isPieceOfQuestion(message));
  if (!answers.every((message) => permits(message) || asksToSave(message))) {
    return refuse("mixed_answers");
  }
  return { allowed: true };
}
