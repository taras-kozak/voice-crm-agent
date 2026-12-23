// Words that are likely an answer to the agent. The page only guesses from them: whether a result
// that shares words with the agent's own speech is the user's, and whether a save may already be
// running that the user's next words have to stop. What the user means is the model's to say, on the
// server, and no words are missing here for a save.

/** Words of agreement, courtesy and a request to save: none is a value, or names one. */
const AGREEING_WORDS: readonly string[] = (
  "a absolutely agree agreed ahead all already alright and anyway approve approved can checked " +
  "confirm confirmed contact contacts contract contracts correct could course create definitely done everything filled fine for go good great i id is it " +
  "its ive just let lets like looks may me nice now of okay on perfect please proceed ready record " +
  "right save seen so sounds sure thank thanks that thats the then this to very want well would " +
  "yeah yep yes you yup"
).split(" ");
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
 * Requests the page takes for the user's only beside a phrase above: "create this contact" is the
 * end of the read-back's question, and "create the contact" is how the recognizer may mishear it.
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
/** No plain permission is longer. */
const MAX_PERMISSION_WORDS = 40;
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
 * Unlike a "yes", the page takes it for the user's also when no question came before it.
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

/** Said about the CRM's warning, "a new one" is the contact on the form. */
const ANOTHER_ONE = /\b(?:(?:a|the) )?(?:another|new|second|separate) (?:contact|one)\b/gi;

/** The words of a user who knows of a similar contact, as these lists read them. */
export function aboutThisContact(text: string): string {
  return text.replaceAll(ANOTHER_ONE, "it");
}
