import { describe, expect, it } from "vitest";

import { CONTACT_FIELDS } from "../crm/types.ts";
import { valueProblem } from "../crm/driver.ts";
import { saveInput } from "../testing/scripted-model.ts";
import { parseToolCall, TOOL_DEFINITIONS, TOOL_NAMES, type ToolName } from "./tools.ts";

const SAY = "I'm doing that now.";
const RECORD_ID = "6a1b2c3d4e5f60718";

/** A valid input for every tool, so each can be broken one field at a time. */
const VALID: Record<ToolName, Record<string, unknown>> = {
  open_contacts: { say: SAY },
  start_new_contact: { say: SAY },
  fill_form: { say: SAY, fields: { firstName: "Anna", emailAddress: "anna@example.com" } },
  select_account: { say: SAY, name: "Stratabiz" },
  clear_account: { say: SAY },
  list_accounts: {},
  read_back: {},
  save_contact: saveInput("Yes, save it"),
  cancel_form: { say: SAY },
  find_contacts: { say: SAY, query: "Kovalenko" },
  open_record: { say: SAY, id: RECORD_ID },
  highlight: { say: SAY, target: "saveButton" },
};

const SCREEN_CHANGING = TOOL_NAMES.filter((name) => "say" in VALID[name]);

function errorOf(name: string, input: unknown): string {
  const parsed = parseToolCall(name, input);
  return parsed.ok ? "" : parsed.error;
}

describe("parseToolCall", () => {
  it.each(TOOL_NAMES)("accepts a valid %s call", (name) => {
    const parsed = parseToolCall(name, VALID[name]);

    expect(parsed).toMatchObject({ ok: true, call: { name } });
  });

  it.each(SCREEN_CHANGING)("refuses %s without the sentence to say, naming the field", (name) => {
    const { say: _omitted, ...withoutSay } = VALID[name];

    expect(errorOf(name, withoutSay)).toContain("say");
  });

  it.each(["firstName", "lastName"])(
    "refuses a new contact without its %s, naming the field and that it may be empty",
    (name) => {
      const { [name]: _omitted, ...fields } = { firstName: "Anna", lastName: "Testenko" } as Record<
        string,
        string
      >;

      const error = errorOf("start_new_contact", { say: SAY, fields });
      expect(error).toContain(name);
      expect(error).toContain("empty string");
    },
  );

  it.each([
    ["is missing", {}],
    ["is not one of the answers", { latest_message: "yes" }],
  ])("refuses a save when what the latest message does %s, naming the field", (_case, given) => {
    const { latest_message: _omitted, ...rest } = saveInput("Yes, save it");

    expect(errorOf("save_contact", { ...rest, ...given })).toContain("latest_message");
  });

  it("refuses a blank sentence to say, naming the field", () => {
    expect(errorOf("open_contacts", { say: "  " })).toContain("say");
  });

  it("covers every tool that changes the screen", () => {
    expect(SCREEN_CHANGING).toEqual(
      TOOL_NAMES.filter((name) => name !== "list_accounts" && name !== "read_back"),
    );
  });

  it.each(["anna at example dot com", "anna@", "anna example.com", "@example.com"])(
    "refuses the email %j, naming the field",
    (emailAddress) => {
      const error = errorOf("fill_form", { say: SAY, fields: { emailAddress } });

      expect(error).toContain("emailAddress");
    },
  );

  it.each(CONTACT_FIELDS)("fills %s with the value, trimmed", (field) => {
    const value = field === "emailAddress" ? "anna@example.com" : "Lviv 79008";
    const parsed = parseToolCall("fill_form", { say: SAY, fields: { [field]: `  ${value} ` } });

    expect(parsed).toMatchObject({ ok: true, call: { input: { fields: { [field]: value } } } });
  });

  it("accepts an email with spaces around it, as the user's words often have", () => {
    const parsed = parseToolCall("fill_form", {
      say: SAY,
      fields: { emailAddress: " anna@example.com " },
    });

    expect(parsed).toMatchObject({
      ok: true,
      call: { input: { fields: { emailAddress: "anna@example.com" } } },
    });
  });

  it("refuses a field the form does not have, naming it", () => {
    const fields = { firstName: "Anna", nickname: "Annie" };

    expect(errorOf("fill_form", { say: SAY, fields })).toContain("nickname");
  });

  it("refuses an input key the tool does not take, naming it", () => {
    expect(errorOf("open_contacts", { say: SAY, force: true })).toContain("force");
  });

  it("accepts an empty email, which empties the field", () => {
    const parsed = parseToolCall("fill_form", { say: SAY, fields: { emailAddress: "" } });

    expect(parsed.ok).toBe(true);
  });

  it("accepts a description as long as the driver types, and no longer", () => {
    const accepts = (length: number) =>
      parseToolCall("fill_form", { say: SAY, fields: { description: "x".repeat(length) } }).ok;

    expect(accepts(500)).toBe(true);
    expect(accepts(501)).toBe(false);
  });

  // A value the driver would not type must be refused before the tool runs.
  it.each(CONTACT_FIELDS)("refuses a %s too long for the driver", (field) => {
    const value = field === "emailAddress" ? `anna@${"example.".repeat(70)}com` : "x".repeat(501);

    expect(valueProblem(field, value)).toBeDefined();
    expect(errorOf("fill_form", { say: SAY, fields: { [field]: value } })).toContain(field);
  });

  it("tells the model that a well-formed email is too long, not malformed", () => {
    const fields = { emailAddress: `anna@${"example.".repeat(70)}com` };

    expect(errorOf("fill_form", { say: SAY, fields })).toMatch(/500/);
  });

  it("refuses fill_form with no field to fill", () => {
    expect(parseToolCall("fill_form", { say: SAY, fields: {} }).ok).toBe(false);
  });

  const BAD_IDS = ["../../Account/1", "#Contact/view/1", "6a1b2c3d4e5f60718?x=1", "", "a b"];

  it.each(BAD_IDS)("refuses %j as a record id, naming the field", (id) => {
    expect(errorOf("open_record", { say: SAY, id })).toMatch(/\bid: /);
  });

  it("refuses a highlight target the screen does not have", () => {
    expect(parseToolCall("highlight", { say: SAY, target: "logoutButton" }).ok).toBe(false);
  });

  // "constructor" is a key every object inherits, so a loose lookup would find it.
  it.each(["delete_contact", "constructor"])("refuses %s, a tool that does not exist", (name) => {
    expect(parseToolCall(name, { id: RECORD_ID }).ok).toBe(false);
  });

  it("refuses an input that is not an object", () => {
    expect(parseToolCall("open_contacts", "open them").ok).toBe(false);
  });

  it("returns the input trimmed, as the tool will use it", () => {
    const parsed = parseToolCall("select_account", { say: ` ${SAY} `, name: "  Stratabiz " });

    expect(parsed).toMatchObject({ ok: true, call: { input: { say: SAY, name: "Stratabiz" } } });
  });
});

describe("TOOL_DEFINITIONS", () => {
  it("describes every tool to the model with an object schema", () => {
    expect(TOOL_DEFINITIONS.map((tool) => tool.name)).toEqual(TOOL_NAMES);
    for (const tool of TOOL_DEFINITIONS) {
      expect(tool.input_schema.type).toBe("object");
      expect(tool.input_schema.additionalProperties).toBe(false);
      expect(tool.description).not.toBe("");
    }
  });

  it("marks a key as required exactly when the check refuses the call without it", () => {
    for (const { name, input_schema: schema } of TOOL_DEFINITIONS) {
      const valid = VALID[name];
      const refusedWithout = Object.keys(valid).filter((key) => {
        const input = Object.fromEntries(Object.entries(valid).filter(([other]) => other !== key));
        return !parseToolCall(name, input).ok;
      });

      expect(new Set((schema["required"] ?? []) as string[]), name).toEqual(
        new Set(refusedWithout),
      );
    }
  });

  // The model sees the definition, the server applies the check: a call the definition allows
  // and the check refuses costs a turn.
  it("describes the record id to the model as the check accepts it", () => {
    const properties = TOOL_DEFINITIONS.find((tool) => tool.name === "open_record")?.input_schema
      .properties as { id: { pattern: string } } | undefined;
    const pattern = properties?.id.pattern ?? "";

    for (const id of [RECORD_ID, "../../Account/1", "#Contact/view/1", "", "a b"]) {
      expect(new RegExp(pattern).test(id)).toBe(parseToolCall("open_record", { say: SAY, id }).ok);
    }
  });

  it("tells the model that fill_form needs at least one field, as the check does", () => {
    const properties = TOOL_DEFINITIONS.find((tool) => tool.name === "fill_form")?.input_schema
      .properties as { fields: { minProperties?: number } } | undefined;

    expect(properties?.fields.minProperties).toBe(1);
  });

  it("offers no tool that deletes or edits a saved record", () => {
    const names = TOOL_DEFINITIONS.map((tool) => tool.name).join(" ");

    expect(names).not.toMatch(/delete|remove|edit|update/);
  });
});
