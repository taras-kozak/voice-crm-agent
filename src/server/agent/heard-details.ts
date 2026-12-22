// Whether the user gave a detail at all. A model can make up an email address that fits the name;
// the read-back would then ask the user to confirm something they never said. This check does not
// compare the value: speech arrives misheard, and repairing it is the model's work.

/** An address, or a word people say only in one. */
const ADDRESS_SIGN =
  /@|\p{L}\.\p{L}|\b(?:dot|period|point|underscore|com|net|org|gmail|outlook)\b/iu;
const NUMBER_SIGN =
  /\d|\b(?:zero|one|two|three|four|five|six|seven|eight|nine|oh|double|triple)\b/giu;
/** A shorter number is no phone number: "one contact, two fields". */
const MIN_PHONE_DIGITS = 3;

/** The fields of these values that the user said nothing like, in any message of the call. */
export function unheardDetails(
  fields: { emailAddress?: string; phoneNumber?: string },
  userMessages: readonly string[],
): string[] {
  const said = userMessages.join("\n");
  const unheard: string[] = [];
  if (fields.emailAddress !== undefined && fields.emailAddress !== "" && !ADDRESS_SIGN.test(said)) {
    unheard.push("email address");
  }
  if (
    fields.phoneNumber !== undefined &&
    fields.phoneNumber !== "" &&
    (said.match(NUMBER_SIGN) ?? []).length < MIN_PHONE_DIGITS
  ) {
    unheard.push("phone number");
  }
  return unheard;
}
