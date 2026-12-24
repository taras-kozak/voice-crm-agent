// What the user said about the contact's values. Speech arrives misheard, and repairing it is the
// model's work, so for the contact in progress nothing here compares a value: it only tells whether
// one was given. What was said for an earlier contact counts only when it holds the value itself.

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

/** What people say for the signs of an address. */
const SPOKEN_SIGNS: readonly [RegExp, string][] = [
  [/\s+at\s+/gu, "@"],
  [/\s+(?:dot|point|period)\s+/gu, "."],
  [/\s+underscore\s+/gu, "_"],
  [/\s+(?:dash|hyphen|minus)\s+/gu, "-"],
];
const DIGIT_WORDS = [
  "zero",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
];
const DIGIT_WORD = new RegExp(`\\b(?:oh|${DIGIT_WORDS.join("|")})\\b`, "gu");

export interface SaidDetails {
  /** The user's messages about the contact in progress. */
  current: readonly string[];
  /** Their messages from before it, and the values already accepted in this call. */
  earlier: readonly string[];
}

/**
 * The fields of these values that the user said nothing like. A model can make up an email address
 * that fits the name, and the user would then save something they never said.
 */
export function unheardDetails(
  fields: { emailAddress?: string; phoneNumber?: string },
  { current, earlier }: SaidDetails,
): string[] {
  const unheard: string[] = [];
  const { emailAddress = "", phoneNumber = "" } = fields;
  const begunAt = current.findLastIndex((said) => BEGUN_ADDRESS.test(said));
  if (
    emailAddress !== "" &&
    !current.slice(begunAt + 1).some(holdsAddress) &&
    !earlier.some((said) => holdsWholeAddress(said, emailAddress))
  ) {
    unheard.push("email address");
  }
  if (
    phoneNumber !== "" &&
    !current.some((said) => NUMBER_SIGN.test(said.replaceAll(ADDRESS, " "))) &&
    !earlier.some((said) => holdsNumber(said, phoneNumber))
  ) {
    unheard.push("phone number");
  }
  return unheard;
}

/**
 * Whether a message holds this very address, as written or as spoken: "bob at example dot com". An
 * address that only ends or begins like it is another one: "a.testenko@" is not "anna.testenko@".
 */
function holdsWholeAddress(said: string, emailAddress: string): boolean {
  const written = SPOKEN_SIGNS.reduce(
    (text, [spoken, sign]) => text.replaceAll(spoken, sign),
    said.toLowerCase(),
  );
  // Spaces can stand anywhere in an address that was spelled out.
  const spelled = Array.from(emailAddress.toLowerCase().replaceAll(/\s+/gu, ""), (character) =>
    RegExp.escape(character),
  ).join(String.raw`\s*`);
  return new RegExp(
    String.raw`(?<![\p{L}\p{N}@._%+-])${spelled}(?![\p{L}\p{N}@_]|[.-][\p{L}\p{N}])`,
    "u",
  ).test(written);
}

function digitsOf(said: string): string {
  return said
    .toLowerCase()
    .replaceAll(DIGIT_WORD, (word) => String(Math.max(0, DIGIT_WORDS.indexOf(word))))
    .replaceAll(/\D/gu, "");
}

function holdsNumber(said: string, phoneNumber: string): boolean {
  const digits = digitsOf(phoneNumber);
  return digits !== "" && digitsOf(said).includes(digits);
}

function holdsAddress(said: string): boolean {
  return WHOLE_ADDRESS.test(said) || (ADDRESS_SIGN.test(said) && !UNFINISHED_ADDRESS.test(said));
}
