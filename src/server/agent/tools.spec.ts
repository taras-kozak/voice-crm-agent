import { describe, expect, it } from "vitest";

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
  save_contact: { say: SAY, user_confirmation: "Yes, save it" },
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

  it("accepts an empty email, which empties the field", () => {
    const parsed = parseToolCall("fill_form", { say: SAY, fields: { emailAddress: "" } });

    expect(parsed.ok).toBe(true);
  });

  it("refuses fill_form with no field to fill", () => {
    expect(parseToolCall("fill_form", { say: SAY, fields: {} }).ok).toBe(false);
  });

  it.each(["../../Account/1", "#Contact/view/1", "6a1b2c3d4e5f60718?x=1", "", "a b"])(
    "refuses %j as a record id",
    (id) => {
      expect(errorOf("open_record", { say: SAY, id })).toContain("id");
    },
  );

  it("refuses a highlight target the screen does not have", () => {
    expect(parseToolCall("highlight", { say: SAY, target: "logoutButton" }).ok).toBe(false);
  });

  it("refuses a tool that does not exist", () => {
    expect(parseToolCall("delete_contact", { id: RECORD_ID }).ok).toBe(false);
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
      expect(tool.description).not.toBe("");
    }
  });

  it("offers no tool that deletes or edits a saved record", () => {
    const names = TOOL_DEFINITIONS.map((tool) => tool.name).join(" ");

    expect(names).not.toMatch(/delete|remove|edit|update/);
  });
});
