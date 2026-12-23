// What the user said about the contact's values. Speech arrives misheard, and repairing it is the
// model's work, so nothing here compares a value: it only tells whether one was given or doubted.

/**
 * An address, or a word people say only in one. "Point" and "period" stand for a dot after "at"
 * and a word, as in "at example point com"; "at this point" is ordinary talk.
 */
const ADDRESS_SIGN =
  /@|\p{L}\.\p{L}|\b(?:dot|underscore|com|net|org|io|gmail|outlook|yahoo|hotmail|icloud|proton|protonmail)\b|\bat (?!(?:this|that|some|the|a|any|no|what|which|one|every|another)\b)\p{L}+ (?:point|period)\b/iu;
/**
 * "anna.testenko@": the user was cut off, and a model would make up the rest. The "at" of
 * "firma.at" and "firma dot at" is the end of an address.
 */
const UNFINISHED_ADDRESS = /(?:@|(?<!\.|\b(?:dot|point|period) )\bat)[^\p{L}\p{N}]*$/iu;
const WHOLE_ADDRESS = /[\p{L}\p{N}]@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+[^@]*$/iu;
/** A new address that was cut off: the ones before it are no longer meant. */
const BEGUN_ADDRESS = /[\p{L}\p{N}]@[^\p{L}\p{N}]*$/iu;
const ADDRESS = /\S+@\S+/gu;
/** Three digits or number words in a row: "wait, one moment" and "two fields" give no number. */
const NUMBER_SIGN =
  /(?:(?:\d|\b(?:zero|oh|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|double|triple)\b)[\s,.()+-]*){3}/iu;

/**
 * The fields of these values that the user said nothing like, in any message of the call. A model
 * can make up an email address that fits the name, and the read-back would then ask the user to
 * confirm something they never said.
 */
export function unheardDetails(
  fields: { emailAddress?: string; phoneNumber?: string },
  userMessages: readonly string[],
): string[] {
  const unheard: string[] = [];
  const { emailAddress = "", phoneNumber = "" } = fields;
  const begunAt = userMessages.findLastIndex((said) => BEGUN_ADDRESS.test(said));
  if (emailAddress !== "" && !userMessages.slice(begunAt + 1).some(holdsAddress)) {
    unheard.push("email address");
  }
  if (
    phoneNumber !== "" &&
    !userMessages.some((said) => NUMBER_SIGN.test(said.replaceAll(ADDRESS, " ")))
  ) {
    unheard.push("phone number");
  }
  return unheard;
}

function holdsAddress(said: string): boolean {
  return WHOLE_ADDRESS.test(said) || (ADDRESS_SIGN.test(said) && !UNFINISHED_ADDRESS.test(said));
}

/** Words that say nothing about a value. Any other can be a value, or name one. */
const SMALL_TALK = new Set(
  (
    "a absolutely agree agreed ahead all alright and can confirm confirmed contact continue cool " +
    "correct could course create definitely do everything fine for go good great her him hmm hold " +
    "i is it its just later let lets like looks may me moment nice now of oh ok okay on one open " +
    "perfect please proceed record right save sec second shall should show so sounds sure thank " +
    "thanks that thats the then this to uh um very want well would yeah yep yes yet you yup"
  ).split(" "),
);
/** "Correct it", "please correct": the user asks for a change. "That's correct" does not. */
const ASKS_TO_CORRECT =
  /\b(?:please|to|you|we|i|me|us|lets|can|could|should|shall|may) correct\b|\bcorrect (?:it|this|that|the)\b/u;
const UH_UH = /\buh[\s-]+uh\b/iu;

/** Whether a message can be about the values that were read: it holds more than a yes. */
export function questionsValues(message: string): boolean {
  const plain = message.toLowerCase().replaceAll(/['\u2019]/gu, "");
  const words = plain.match(/[\p{L}\p{N}@]+/gu) ?? [];
  return (
    UH_UH.test(message) ||
    ASKS_TO_CORRECT.test(plain) ||
    words.some((word) => !SMALL_TALK.has(word))
  );
}
