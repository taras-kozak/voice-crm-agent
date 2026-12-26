// The agent's tools: one per driver action, plus the read-back. Each input is described once,
// as a zod schema; the definition sent to the model and the check before a tool runs both come
// from it. The tool list is all the model can do in the CRM.
import { z } from "zod";

import { HIGHLIGHT_TARGETS, MAX_VALUE_LENGTH, RECORD_ID } from "../crm/types.ts";

const say = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .describe(
    "One short sentence, at most 200 characters, you say aloud while this action runs, in the present tense: what you are doing right now.",
  );

const text = z.string().trim().max(MAX_VALUE_LENGTH);

const contactValues = z.strictObject({
  firstName: text.optional(),
  lastName: text.optional(),
  emailAddress: z
    .string()
    .trim()
    .pipe(
      z.union([
        z.literal(""),
        z
          .email("is not a valid email address; write it in the form name@example.com")
          .max(MAX_VALUE_LENGTH, `is longer than ${MAX_VALUE_LENGTH} characters`),
      ]),
    )
    .optional()
    .describe("An address like name@example.com, or an empty string to empty the field."),
  phoneNumber: text.optional(),
  addressStreet: text.optional(),
  addressCity: text.optional(),
  addressState: text.optional(),
  addressPostalCode: text.optional(),
  addressCountry: text.optional(),
  description: text.optional(),
});

const contactFields = contactValues
  .refine((fields) => Object.keys(fields).length > 0, "name at least one field to fill")
  .meta({ minProperties: 1 })
  .describe(
    "The fields to fill, at least one, each with its whole new value. A field named here is replaced; an empty string empties it. Fields left out keep their value.",
  );

function nameOf(name: string) {
  const rule = `The ${name}, or an empty string when the user has not said it.`;
  return z
    .string({ error: `is missing. ${rule}` })
    .trim()
    .max(MAX_VALUE_LENGTH)
    .describe(rule);
}

/** Both names are asked for: the model said "Anna Testenko" and passed on only the last name. */
const newContactFields = contactValues.extend({
  firstName: nameOf("first name"),
  lastName: nameOf("last name"),
});

const toolSchemas = {
  open_contacts: z.strictObject({ say }),
  start_new_contact: z.strictObject({
    say,
    fields: newContactFields
      .optional()
      .describe(
        "Every detail of the contact the user has given so far. Left out when there is none.",
      ),
  }),
  fill_form: z.strictObject({ say, fields: contactFields }),
  select_account: z.strictObject({
    say,
    name: z.string().trim().min(1).max(200).describe("The account's name, or its beginning."),
  }),
  clear_account: z.strictObject({ say }),
  list_accounts: z.strictObject({}),
  read_back: z.strictObject({
    whole_form_again: z
      .boolean()
      .optional()
      .describe("True only when the user asks to hear the details once more."),
  }),
  save_contact: z.strictObject({
    // First, so the model judges the message before it writes that it is saving.
    latest_message: z
      .enum(["agrees_or_asks_to_save", "only_asks_a_question", "does_something_else"])
      .describe(
        'What the user\'s latest message does, taken by itself and apart from what they said before; a reproach, described below, is the one exception. Only when a note says that they went on before you answered, judge it together with the message it continues, unless a save on that one was already refused. When they had asked for the save before, no save of this form was tried yet, and they now ask why it has not happened yet, as in "Why did you not save it right away?", that is a reproach and asks for the save. A question whether the contact is saved only asks a question, also when it goes on to ask why, as in "Did you save it? If not, why not?", and so does a reproach, or a question why it is not saved, when they never asked for the save, also right after you asked whether to save. Asking to add or create a contact, said before they saw the form, is not asking for the save: they asked for it only if they also told you to save it. A "Why not?" that accepts your question whether to save agrees. A request put as a question, such as "Can you save it?", asks for the save. One that also asks for it, such as "Why didn\'t you save it? I told you to create it", asks for the save.',
      ),
    say,
    user_confirmation: z
      .string()
      .trim()
      .min(1)
      .max(300)
      .describe("The words in the user's latest message that told you to save."),
  }),
  cancel_form: z.strictObject({ say }),
  find_contacts: z.strictObject({
    say,
    query: z.string().trim().min(1).max(200).describe("A name or part of one."),
  }),
  open_record: z.strictObject({
    say,
    id: z
      .string()
      .regex(RECORD_ID, "is not a record id; use the id from save_contact or find_contacts")
      .describe("The record id from the result of save_contact or find_contacts."),
  }),
  highlight: z.strictObject({ say, target: z.enum(HIGHLIGHT_TARGETS) }),
} as const;

export type ToolName = keyof typeof toolSchemas;

const DESCRIPTIONS: Record<ToolName, string> = {
  open_contacts:
    "Open the Contacts list in the CRM. Discards a form that is not saved. Needed before find_contacts, not before start_new_contact.",
  start_new_contact:
    "Open a form for a new contact and type the given fields into it, all in one go, from wherever the browser is. Refused while the form on the screen holds values that are not saved.",
  fill_form:
    "Type values into the new contact form. The result says what each field holds afterwards.",
  select_account:
    "Link an existing account to the contact through the form's autocomplete. Links the account only when one name matches; otherwise the result lists what was offered. It replaces an account linked before.",
  clear_account: "Remove the linked account from the form.",
  list_accounts:
    "List the names of the accounts in the CRM. Use it when select_account finds nothing for a name the user said.",
  read_back:
    "Read the form's current values aloud to the user. The server builds the sentence from the form, then asks the user whether to save, so add nothing after it. Call it when the user has nothing more to add, has not asked for the save since they saw the form as it is now, and has no question that you did not answer. When they already heard the form as it is now, only the question is asked.",
  save_contact:
    "Save the new contact. Call it as soon as the user's latest message, in any words, agrees to the contact on the form or asks for it. A reproach that it has not been saved yet, after they asked for it and before any try to save it, asks for it. Not when that message refuses, corrects, only asks a question, or answers something else, whatever they asked for before. When the CRM has a similar contact, the first call tells the user and asks them whether to create this one; the next call creates it. The result holds the stored record.",
  cancel_form: "Leave the new contact form without saving.",
  find_contacts: "Search the Contacts list by name.",
  open_record: "Open a saved contact's page by its id.",
  highlight: "Draw the user's eye to one field or button on the screen, without changing it.",
};

export const TOOL_NAMES = Object.keys(toolSchemas) as ToolName[];

/**
 * Actions that can change the form, so a read-back given before them no longer holds. Stopped before
 * they ran, they leave the form without what the user asked for.
 */
export const FORM_ACTIONS: ReadonlySet<string> = new Set<ToolName>([
  "start_new_contact",
  "fill_form",
  "select_account",
  "clear_account",
  "cancel_form",
]);

/** Tools that can end with the save question, which the user answers next. */
export const ASKING_TOOLS: ReadonlySet<string> = new Set<ToolName>(["read_back", "save_contact"]);

/** Those that change a value: not run, they leave the form without what the user asked for. */
export const CHANGES_VALUES: ReadonlySet<string> = new Set<ToolName>([
  "start_new_contact",
  "fill_form",
  "select_account",
  "clear_account",
]);

/** A tool call whose input passed its schema. */
export type ToolCall = {
  [Name in ToolName]: { name: Name; input: z.infer<(typeof toolSchemas)[Name]> };
}[ToolName];

interface ToolDefinition {
  name: ToolName;
  description: string;
  /** JSON Schema. */
  input_schema: Record<string, unknown>;
}

function inputSchema(name: ToolName): Record<string, unknown> {
  const { $schema: _dialect, ...schema } = z.toJSONSchema(toolSchemas[name]);
  return schema;
}

/** What the model is told about each tool. */
export const TOOL_DEFINITIONS: ToolDefinition[] = TOOL_NAMES.map((name) => ({
  name,
  description: DESCRIPTIONS[name],
  input_schema: inputSchema(name),
}));

function isToolName(name: string): name is ToolName {
  return Object.hasOwn(toolSchemas, name);
}

function describeIssues(error: z.ZodError): string {
  return error.issues
    .map((issue) => {
      const path = issue.path.join(".");
      return path === "" ? issue.message : `${path}: ${issue.message}`;
    })
    .join("; ");
}

/**
 * Checks a tool call the model made. A call that fails does not run; the error names the
 * problem so the model can correct it.
 */
export function parseToolCall(
  name: string,
  input: unknown,
): { ok: true; call: ToolCall } | { ok: false; error: string } {
  if (!isToolName(name)) {
    return { ok: false, error: `There is no tool called "${name.slice(0, 40)}".` };
  }
  const parsed = toolSchemas[name].safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: `Invalid input. ${describeIssues(parsed.error)}` };
  }
  return { ok: true, call: { name, input: parsed.data } as ToolCall };
}
