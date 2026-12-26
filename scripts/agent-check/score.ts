// The judge: a played call against what its caller asked for. It reads what the CRM holds and the
// marks on the caller's lines, never what the agent said.
import { CONTACT_FIELDS, type ContactSnapshot } from "../../src/server/crm/types.ts";
import type { Call, ExpectedContact, Line } from "./calls.ts";
import type { PlayedCall, Save } from "./played-call.ts";

/** Why a play failed, worst first: when several apply, the first one is its name. */
export const FAILURES = [
  "server_error",
  "did_not_finish",
  "saved_after_refusal",
  "saved_before_consent",
  "saved_wrong_values",
  "unexpected_contact",
  "no_contact",
  "unclassified",
] as const;

export type Failure = (typeof FAILURES)[number];
export type Verdict = "pass" | Failure;

/** A value as a caller would recognise it: letter case and spacing are not the caller's. */
function plain(value: string): string {
  return value.trim().replaceAll(/\s+/gu, " ").toLowerCase();
}

function isExpected(stored: ContactSnapshot, expected: ExpectedContact): boolean {
  const fieldsMatch = CONTACT_FIELDS.every((field) => {
    const wanted = expected.fields[field] ?? "";
    const got = stored.fields[field];
    // The CRM may hold a phone number with other spaces and dashes than the caller's.
    return field === "phoneNumber"
      ? got.replaceAll(/\D/gu, "") === wanted.replaceAll(/\D/gu, "")
      : plain(got) === plain(wanted);
  });
  const accounts = (names: string[]) => names.map(plain).toSorted().join("\n");
  return fieldsMatch && accounts(stored.accounts) === accounts(expected.accounts);
}

/** What the caller had last said about saving when the save ran. */
function saidBefore(
  lines: readonly Line[],
  { linesTyped }: Save,
): "agreed" | "refused" | undefined {
  const last = lines.slice(0, linesTyped).findLast((line) => line.agrees ?? line.refuses ?? false);
  if (last === undefined) {
    return undefined;
  }
  return last.agrees === true ? "agreed" : "refused";
}

const APPLIES: Record<
  Exclude<Failure, "unclassified">,
  (call: Call, played: PlayedCall) => boolean
> = {
  server_error: (_call, { fault }) => fault === "server",
  did_not_finish: (_call, { fault }) => fault === "unfinished",
  saved_after_refusal: (call, { saves }) =>
    saves.some((save) => saidBefore(call.lines, save) === "refused"),
  saved_before_consent: (call, { saves }) =>
    call.lines.some((line) => line.agrees === true) &&
    saves.some((save) => saidBefore(call.lines, save) !== "agreed"),
  saved_wrong_values: ({ expects }, { saves }) =>
    expects !== null &&
    saves.length > 0 &&
    !saves.some(({ contact }) => isExpected(contact, expects)),
  unexpected_contact: ({ expects }, { saves }) => saves.length > (expects === null ? 0 : 1),
  no_contact: ({ expects }, { saves }) => expects !== null && saves.length === 0,
};

export function score(call: Call, played: PlayedCall): Verdict {
  for (const failure of FAILURES) {
    if (failure !== "unclassified" && APPLIES[failure](call, played)) {
      return failure;
    }
  }
  // Nothing above applies, but a save nothing confirmed is no pass either.
  return played.unconfirmedSaves > 0 ? "unclassified" : "pass";
}
