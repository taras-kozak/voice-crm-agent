// What the user said about the contact's values. Speech arrives misheard, and repairing it is the
// model's work, so nothing here compares a value: it only tells whether one was given or doubted.

/**
 * An address, or a word people say only in one. "Point" and "period" stand for a dot after "at"
 * and a word, as in "at example point com"; "at this point" is ordinary talk.
 */
const ADDRESS_SIGN =
  /@|\p{L}\.\p{L}|\b(?:dot|underscore|com|net|org|io|gmail|outlook|yahoo|hotmail|icloud|proton|protonmail)\b|\bat (?!this|that|some|the|a|any|no|what)\p{L}+ (?:point|period)\b/iu;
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
  if (emailAddress !== "" && !userMessages.some((said) => ADDRESS_SIGN.test(said))) {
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

/** A refusal, a field, or a value: the user may think that the form was changed. */
const DOUBT =
  /\b(?:no|nope|nah|not|wrong|incorrect|change|fix|instead|actually|wait|should be|first|last|name|e-?mail|phone|number|account|company|title|address|description)\b|n['\u2019]t\b|[\d@]/iu;

/** Whether a message says something about the values that were read, beyond a yes. */
export function questionsValues(message: string): boolean {
  return DOUBT.test(message);
}
