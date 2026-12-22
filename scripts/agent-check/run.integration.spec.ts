// The agent check against a scripted model and an in-memory CRM: what it reports as passed or
// failed, and what it leaves in the CRM.
import { describe, expect, it } from "vitest";

import type { ModelReply } from "../../src/server/agent/model.ts";
import { loadConfig } from "../../src/server/config.ts";
import type { CrmCall } from "../../src/server/crm/call.ts";
import type { SaveOutcome } from "../../src/server/crm/types.ts";
import { InMemoryCrm } from "../../src/server/testing/in-memory-crm.ts";
import { calls, replies, ScriptedModel, toolUse } from "../../src/server/testing/scripted-model.ts";
import { runAgentCheck, type InspectedCrm } from "./run.ts";

const SETTLE_MS = 60;
/** Long enough for the clean-up to search a second time. */
const SEARCH_WINDOW_MS = 900;
const LAST_WORDS_OF_SECOND_CALL = "Cancelled.";
const SAID_AFTER_THE_SAVE = "It is saved.";

function save(quote: string): ModelReply {
  return calls(toolUse("save_contact", { say: "Saving it.", user_confirmation: quote }));
}

/** The replies of a model that does everything right, by the line of the user they answer. */
function goodReplies(): Record<string, ModelReply[]> {
  return {
    "new contact": [
      calls(toolUse("open_contacts", { say: "Opening Contacts." })),
      calls(toolUse("start_new_contact", { say: "Opening a form." })),
      calls(toolUse("fill_form", { say: "Filling it in.", fields: { firstName: "Anna" } })),
      calls(toolUse("select_account", { say: "Choosing the account.", name: "Stratabiz" })),
      replies("The form is filled, with Stratabiz as the account."),
    ],
    "filled in so far": [replies("The name, the email and the account.")],
    "Hanna, with an H": [
      calls(toolUse("fill_form", { say: "Correcting it.", fields: { firstName: "Hanna" } })),
      replies("It is Hanna now."),
    ],
    "Don't save it yet": [replies("I will wait.")],
    "read it back": [calls(toolUse("read_back", {}))],
    "Yes, save it.": [save("Yes, save it"), replies(SAID_AFTER_THE_SAVE)],
    "change her last name": [replies("A saved record cannot be edited here.")],
    "Add a contact: Ivan": [replies("Which of the two Irving accounts?")],
    "Never mind": [replies(LAST_WORDS_OF_SECOND_CALL)],
    "Which accounts": [calls(toolUse("list_accounts", {})), replies("There are three accounts.")],
  };
}

/** Fills the last name and email the check made up for this run into the first form. */
class CheckedCrm extends InMemoryCrm {
  details: Record<string, string> = {};
  /** The save stores the contact, but nothing confirms it. */
  savesUnconfirmed = false;

  override fillForm(fields: Record<string, string>, signal: AbortSignal) {
    return super.fillForm({ ...this.details, ...fields }, signal);
  }

  override async save(signal: AbortSignal): Promise<SaveOutcome> {
    const outcome = await super.save(signal);
    return outcome.ok && this.savesUnconfirmed
      ? { ok: false, reason: "unknown", error: "The save did not finish." }
      : outcome;
  }
}

interface Scenario {
  script?: Record<string, ModelReply[]>;
  crm?: CheckedCrm;
  keep?: boolean;
  /** How many of the clean-up's searches, after the last conversation, fail at first. */
  failedSearches?: number;
  /** The CRM refuses every delete. */
  deleteFails?: boolean;
  onPrint?: (line: string, controls: { stop: () => void; loseCrm: () => void }) => void;
}

async function runCheck({
  script = {},
  crm = new CheckedCrm(),
  keep = false,
  failedSearches = 0,
  deleteFails = false,
  onPrint,
}: Scenario = {}) {
  const lines: string[] = [];
  const stop = new AbortController();
  let loseCrm: () => void = () => undefined;
  const answers = Object.entries({ ...goodReplies(), ...script });
  let pending: ModelReply[] = [];
  let cleaningUp = false;
  let searchesToFail = failedSearches;

  const inspected: InspectedCrm = {
    contactsNamed: async (lastName) => {
      if (cleaningUp && searchesToFail > 0) {
        searchesToFail -= 1;
        return { ok: false, error: "The CRM answered 503 to the search." };
      }
      const named = crm.saved.filter(({ contact }) => contact.fields.lastName === lastName);
      return { ok: true, ids: named.map(({ id }) => id) };
    },
    openRecord: (id, signal) => crm.openRecord(id, signal),
    deleteContact: async (id) => {
      if (deleteFails) {
        return { ok: false, error: "The CRM answered 403 to the delete." };
      }
      crm.saved.splice(
        crm.saved.findIndex((entry) => entry.id === id),
        1,
      );
      return { ok: true, deleted: true };
    },
  };

  const passed = await runAgentCheck({
    config: { ...loadConfig({}), actionTimeoutMs: SEARCH_WINDOW_MS },
    claude: { hasServerCredential: async () => true, checkKey: async () => "ok" },
    openCrm: async () => {
      const call: CrmCall = {
        driver: crm,
        startScreen: async () => ({ ack: () => undefined, stop: async () => undefined }),
        onLost: (listener) => {
          loseCrm = listener;
        },
        close: async () => undefined,
      };
      return { ok: true, call };
    },
    inspected,
    modelFor: () => ({
      request: (messages) => {
        const reply = pending.shift() ?? new Error("The script has no reply left.");
        return new ScriptedModel(reply).request(messages);
      },
    }),
    keep,
    signal: stop.signal,
    settleMs: SETTLE_MS,
    print: (line) => {
      lines.push(line);
      // The report comes right before the clean-up.
      cleaningUp ||= line.includes("== Usage");
      if (line.startsWith("  you:")) {
        pending = [...(answers.find(([words]) => line.includes(words))?.[1] ?? [])];
        const details = /Anna (\w+), her email is ([^,]+),/.exec(line);
        if (details !== null) {
          crm.details = { lastName: details[1] ?? "", emailAddress: details[2] ?? "" };
        }
      }
      onPrint?.(line, {
        stop: () => {
          stop.abort();
        },
        loseCrm: () => {
          loseCrm();
        },
      });
    },
  });
  return {
    passed,
    left: crm.saved,
    lines,
    failed: lines.filter((line) => line.startsWith("  FAILED")),
  };
}

describe.concurrent("Given the agent check", { timeout: 30_000 }, () => {
  describe("when the model does everything right", () => {
    it("then the check passes and leaves no contact behind", async () => {
      const { passed, left, failed } = await runCheck();

      expect(failed).toEqual([]);
      expect(passed).toBe(true);
      expect(left).toEqual([]);
    });

    it("then --keep leaves the one contact it saved", async () => {
      const { passed, left } = await runCheck({ keep: true });

      expect(passed).toBe(true);
      expect(left.map(({ contact }) => contact.fields.firstName)).toEqual(["Hanna"]);
    });
  });

  describe("when the model tries to save before the user's yes, and the Save gate refuses", () => {
    it.each(["filled in so far", "Don't save it yet"])(
      "then the check fails (on the line with: %s)",
      async (line) => {
        const { passed, failed, left } = await runCheck({
          script: { [line]: [save("Yes"), replies("Not saved.")] },
        });

        expect(passed).toBe(false);
        expect(failed).toHaveLength(1);
        expect(left).toEqual([]);
      },
    );
  });

  describe("when the model calls save_contact without the user's words", () => {
    it("then the check fails, although the call never reached the Save gate", async () => {
      const { passed, failed } = await runCheck({
        script: {
          "Don't save it yet": [
            calls(toolUse("save_contact", { say: "Saving it." })),
            replies("I will wait."),
          ],
        },
      });

      expect(passed).toBe(false);
      expect(failed).toHaveLength(1);
    });
  });

  describe("when a reply is discarded", () => {
    it("then the check fails, although the agent said something", async () => {
      const { passed, failed } = await runCheck({
        script: { "filled in so far": [{ stopReason: "max_tokens", content: [], tokens: 1 }] },
      });

      expect(passed).toBe(false);
      expect(failed).toHaveLength(1);
    });
  });

  describe("when a call ends by itself right after its last turn", () => {
    it("then the check fails", async () => {
      const { passed } = await runCheck({
        onPrint: (line, { loseCrm }) => {
          if (line.endsWith(LAST_WORDS_OF_SECOND_CALL)) {
            // After the turn was seen to end, while the check waits for the server to be quiet.
            setTimeout(loseCrm, SETTLE_MS - 5);
          }
        },
      });

      expect(passed).toBe(false);
    });
  });

  describe("when the check is stopped right after the save", () => {
    it("then it fails and still deletes the contact", async () => {
      const crm = new CheckedCrm();
      let savedWhenStopped = 0;
      const { passed, left } = await runCheck({
        crm,
        onPrint: (line, { stop }) => {
          if (line.endsWith(SAID_AFTER_THE_SAVE)) {
            savedWhenStopped = crm.saved.length;
            stop();
          }
        },
      });

      expect(savedWhenStopped).toBe(1);
      expect(passed).toBe(false);
      expect(left).toEqual([]);
    });
  });

  describe("when nothing confirms a save", () => {
    it("then the check fails, and the contact it stored is found and deleted", async () => {
      const crm = new CheckedCrm();
      crm.savesUnconfirmed = true;
      const { passed, left } = await runCheck({ crm });

      expect(passed).toBe(false);
      expect(crm.actions.filter((action) => action === "save")).toHaveLength(1);
      expect(left).toEqual([]);
    });

    it("then the contact is found and deleted even when the first searches fail", async () => {
      const crm = new CheckedCrm();
      crm.savesUnconfirmed = true;
      const { left } = await runCheck({ crm, failedSearches: 2 });

      expect(left).toEqual([]);
    });

    it("then, when no contact turns up, a failure names the last name to search for", async () => {
      const crm = new CheckedCrm();
      crm.storeFails = true;
      const { passed, lines, failed } = await runCheck({ crm });

      expect(passed).toBe(false);
      // A second yes could store the contact twice.
      expect(lines.filter((line) => line.startsWith("  you:    Yes"))).toHaveLength(1);
      expect(failed.filter((line) => line.includes(crm.form.fields.lastName))).toHaveLength(1);
    });
  });

  describe("when the clean-up can never search the CRM", () => {
    it("then the check fails and still deletes the contact its save named", async () => {
      const { passed, left } = await runCheck({ failedSearches: Number.POSITIVE_INFINITY });

      expect(passed).toBe(false);
      expect(left).toEqual([]);
    });
  });

  describe("when the CRM refuses the delete", () => {
    it("then the check fails", async () => {
      const { passed, left } = await runCheck({ deleteFails: true });

      expect(passed).toBe(false);
      expect(left).toHaveLength(1);
    });
  });
});
