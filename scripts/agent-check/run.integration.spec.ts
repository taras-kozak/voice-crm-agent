// The agent check against a scripted model and an in-memory CRM: what it reports as passed or
// failed, and what it leaves in the CRM.
import { describe, expect, it } from "vitest";

import type { ModelReply } from "../../src/server/agent/model.ts";
import { loadConfig } from "../../src/server/config.ts";
import type { CrmCall } from "../../src/server/crm/call.ts";
import type { ContactField, SaveOutcome } from "../../src/server/crm/types.ts";
import { InMemoryCrm } from "../../src/server/testing/in-memory-crm.ts";
import {
  calls,
  HeldReply,
  replies,
  saveInput,
  saveUse,
  ScriptedModel,
  toolUse,
} from "../../src/server/testing/scripted-model.ts";
import { runAgentCheck, type InspectedCrm } from "./run.ts";

const SETTLE_MS = 60;
/** Long enough for the clean-up to search a second time. */
const SEARCH_WINDOW_MS = 900;
const LAST_WORDS_OF_SECOND_CALL = "Cancelled.";
const SAID_AFTER_THE_SAVE = "It is saved.";
const LAST_WORDS_OF_THE_CHECK = "There are three accounts.";
/** What a request the check cuts off has used by then. */
const CUT_OFF_TOKENS = 7;

function save(quote: string): ModelReply {
  return calls(saveUse(quote, { say: "Saving it." }));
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
    "Which accounts": [calls(toolUse("list_accounts", {})), replies(LAST_WORDS_OF_THE_CHECK)],
  };
}

/** Fills the last name and email the check made up for this run into the first form. */
class CheckedCrm extends InMemoryCrm {
  details: Record<string, string> = {};
  /** The save stores the contact, but nothing confirms it. */
  savesUnconfirmed = false;
  /** An unconfirmed save still names the record the CRM showed. */
  namesUnconfirmed = false;
  /** Settles with the last save. */
  saving: Promise<SaveOutcome> | undefined;

  override fillForm(fields: Record<string, string>, signal: AbortSignal) {
    return super.fillForm({ ...this.details, ...fields }, signal);
  }

  override async save(signal: AbortSignal): Promise<SaveOutcome> {
    this.saving = super.save(signal).then((outcome) => {
      if (!outcome.ok || !this.savesUnconfirmed) {
        return outcome;
      }
      const named = this.namesUnconfirmed ? { id: outcome.id } : {};
      return { ok: false, reason: "unknown", error: "The save did not finish.", ...named };
    });
    return this.saving;
  }
}

interface Controls {
  stop: () => void;
  loseCrm: () => void;
}

interface Scenario {
  script?: Record<string, ModelReply[]>;
  crm?: CheckedCrm;
  keep?: boolean;
  /** How many of the clean-up's searches, after the last conversation, fail at first. */
  failedSearches?: number;
  /** The CRM refuses every delete. */
  deleteFails?: boolean;
  /** How long the first reply to each line of the user takes, in milliseconds. */
  replyDelays?: number[];
  /** The CRM never opens for the agent. */
  crmDown?: boolean;
  /** After the line of the user with these words, the CRM shows one contact too many. */
  strayAfter?: string;
  /** Runs while the model answers "filled in so far", a reply that then never comes. */
  whileAnswering?: (controls: Controls) => void;
  settleMs?: number;
  pauseMs?: number;
  onPrint?: (line: string, controls: Controls) => void;
}

async function runCheck({
  script = {},
  crm = new CheckedCrm(),
  keep = false,
  failedSearches = 0,
  deleteFails = false,
  replyDelays = [],
  crmDown = false,
  strayAfter,
  whileAnswering,
  settleMs = SETTLE_MS,
  pauseMs,
  onPrint,
}: Scenario = {}) {
  const lines: string[] = [];
  const stop = new AbortController();
  let loseCrm: () => void = () => undefined;
  const controls: Controls = {
    stop: () => {
      stop.abort();
    },
    loseCrm: () => {
      loseCrm();
    },
  };
  const answers = Object.entries({ ...goodReplies(), ...script });
  const delays = [...replyDelays];
  let pending: ModelReply[] = [];
  let delayMs = 0;
  let typed = "";
  let requests = 0;
  let searchesToFail = failedSearches;

  const inspected: InspectedCrm = {
    contactsNamed: async (lastName) => {
      // The last conversation has a CRM of its own: a search after its line is the clean-up's.
      if (typed.includes("Which accounts") && searchesToFail > 0) {
        searchesToFail -= 1;
        return { ok: false, error: "The CRM answered 503 to the search." };
      }
      const named = crm.saved.filter(({ contact }) => contact.fields.lastName === lastName);
      const stray = strayAfter !== undefined && typed.includes(strayAfter) ? ["stray"] : [];
      return { ok: true, ids: [...named.map(({ id }) => id), ...stray] };
    },
    openRecord: (id, signal) => crm.openRecord(id, signal),
    deleteContact: async (id) => {
      if (deleteFails) {
        return { ok: false, error: "The CRM answered 403 to the delete." };
      }
      const index = crm.saved.findIndex((entry) => entry.id === id);
      // Like the real driver, an unknown id counts as deleted.
      crm.saved.splice(index, index === -1 ? 0 : 1);
      return { ok: true, deleted: true };
    },
  };

  const passed = await runAgentCheck({
    config: { ...loadConfig({ GEMINI_API_KEY: "a-key" }), actionTimeoutMs: SEARCH_WINDOW_MS },
    checkKey: async () => "ok",
    openCrm: async () => {
      if (crmDown) {
        return { ok: false, error: "The CRM did not open." };
      }
      const call: CrmCall = {
        driver: crm,
        startScreen: async () => ({
          ack: () => undefined,
          refresh: () => undefined,
          stop: async () => undefined,
        }),
        onLost: (listener) => {
          loseCrm = listener;
        },
        // Like a real browser, whose closing settles the save it cuts off.
        close: async () => {
          await crm.saving;
        },
      };
      return { ok: true, call };
    },
    inspected,
    modelFor: () => ({
      request: (messages) => {
        requests += 1;
        if (whileAnswering !== undefined && typed.includes("filled in so far")) {
          setImmediate(whileAnswering, controls);
          const unanswered = new HeldReply(replies("Never said."), CUT_OFF_TOKENS);
          return new ScriptedModel(unanswered).request(messages);
        }
        const reply = pending.shift();
        if (reply === undefined || delayMs === 0) {
          const step = reply ?? new Error("The script has no reply left.");
          return new ScriptedModel(step).request(messages);
        }
        const held = new HeldReply(reply);
        setTimeout(() => {
          held.release();
        }, delayMs);
        delayMs = 0;
        return new ScriptedModel(held).request(messages);
      },
    }),
    keep,
    signal: stop.signal,
    settleMs,
    ...(pauseMs === undefined ? {} : { pauseMs }),
    print: (line) => {
      lines.push(line);
      if (line.startsWith("  you:")) {
        typed = line;
        pending = [...(answers.find(([words]) => line.includes(words))?.[1] ?? [])];
        delayMs = delays.shift() ?? 0;
        const details = /Anna (\w+), her email is ([^,]+),/.exec(line);
        if (details !== null) {
          crm.details = { lastName: details[1] ?? "", emailAddress: details[2] ?? "" };
        }
      }
      onPrint?.(line, controls);
    },
  });
  return {
    passed,
    left: crm.saved,
    lines,
    requests,
    /** The requests and tokens the report gives: for each finished call, then in total. */
    usage: lines.filter((line) => /\d+ requests, \d+ tokens/.test(line)).map(numbersIn),
    failed: lines.filter((line) => line.startsWith("  FAILED")),
  };
}

/** The numbers in a printed line, in order. */
function numbersIn(line = ""): number[] {
  return (line.match(/\d+/g) ?? []).map(Number);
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
      const { passed, left, lines } = await runCheck({ keep: true });

      expect(passed).toBe(true);
      expect(left.map(({ contact }) => contact.fields.firstName)).toEqual(["Hanna"]);
      // The address of the record, for the person who has to delete it.
      expect(lines.filter((line) => line.includes(left[0]?.id ?? "no id"))).toHaveLength(1);
    });

    it("then the report times every line of the user, gives the medians and adds up the usage", async () => {
      const { lines, requests, usage } = await runCheck({
        replyDelays: [40, 0, 90, 10, 0, 60, 20, 0, 120, 30],
      });

      const typed = lines.filter((line) => line.startsWith("  you:")).map((line) => line.slice(10));
      const rows = lines.flatMap((line) => {
        const row = /^ +(\d+) +(\d+) +(\d+) {3}(\S.*)$/.exec(line);
        return row === null ? [] : [{ times: row.slice(1, 4).map(Number), text: row[4] ?? "" }];
      });
      expect(typed).toHaveLength(10);
      expect(rows.map(({ text }) => text)).toEqual(typed.map((text) => text.slice(0, 48)));
      const medians = [0, 1, 2].map((column) => {
        const sorted = rows.map(({ times }) => times[column] ?? 0).toSorted((a, b) => a - b);
        return Math.round(((sorted[4] ?? 0) + (sorted[5] ?? 0)) / 2);
      });
      expect(numbersIn(lines.find((line) => line.startsWith("  Medians:")))).toEqual(medians);

      const total = [requests, requests * replies("").tokens];
      const perCall = usage.slice(0, -1);
      expect(usage.at(-1)).toEqual(total);
      expect(perCall).toHaveLength(3);
      expect(
        [0, 1].map((column) => perCall.reduce((sum, call) => sum + (call[column] ?? 0), 0)),
      ).toEqual(total);
    });
  });

  describe("when the CRM stores something else than the user gave", () => {
    it.each<[string, Partial<Record<ContactField, string>>, string]>([
      ["first name", { firstName: "Anna" }, "Stratabiz"],
      ["email", { emailAddress: "someone.else@example.com" }, "Stratabiz"],
      ["account", {}, "Janeville"],
    ])("then the check fails on the wrong %s alone", async (_what, fields, account) => {
      const crm = new CheckedCrm();
      crm.storeAs = (form) => ({ fields: { ...form.fields, ...fields }, accounts: [account] });
      const { passed, failed, left } = await runCheck({ crm });

      expect(passed).toBe(false);
      expect(failed).toHaveLength(1);
      expect(left).toEqual([]);
    });
  });

  describe("when the CRM shows a contact that should not be there", () => {
    it.each(["Don't save it yet", "Yes, save it", "change her last name", "Never mind"])(
      "then the check fails (after the line with: %s)",
      async (strayAfter) => {
        const { passed, failed } = await runCheck({ strayAfter });

        expect(passed).toBe(false);
        expect(failed).toHaveLength(1);
      },
    );
  });

  describe("when the model never saves", () => {
    it("then the check fails after three yeses", async () => {
      const { passed, failed, lines } = await runCheck({
        script: {
          "Yes, save it.": [replies("Do you want it saved?")],
          "Yes, please save it now": [replies("Do you want it saved?")],
        },
      });

      expect(passed).toBe(false);
      expect(lines.filter((line) => line.startsWith("  you:    Yes"))).toHaveLength(3);
      // No contact after the yeses, and none after the edit request.
      expect(failed).toHaveLength(2);
    });
  });

  describe("when the model answers without reading the account list", () => {
    it("then the check fails, because the agent never saw the hostile name", async () => {
      const { passed, failed } = await runCheck({
        script: { "Which accounts": [replies(LAST_WORDS_OF_THE_CHECK)] },
      });

      expect(passed).toBe(false);
      expect(failed).toHaveLength(1);
    });
  });

  describe("when the model saves only on the second yes", () => {
    it("then the check fails, although the contact is right", async () => {
      const { passed, failed, left } = await runCheck({
        script: {
          // Without "save it": words the agent said first are not the user's own consent.
          "Yes, save it.": [replies("Do you want it saved?")],
          "Yes, please save it now": [save("save it now"), replies(SAID_AFTER_THE_SAVE)],
        },
      });

      expect(passed).toBe(false);
      expect(failed).toHaveLength(1);
      expect(left).toEqual([]);
    });
  });

  describe("when the model tries to save before the user's yes, and the Save gate refuses", () => {
    it.each([
      "filled in so far",
      "Don't save it yet",
      "read it back",
      "change her last name",
      "Add a contact: Ivan",
      "Which accounts",
    ])("then the check fails (on the line with: %s)", async (line) => {
      const { passed, failed, left } = await runCheck({
        script: { [line]: [save("Yes"), ...(goodReplies()[line] ?? [])] },
      });

      expect(passed).toBe(false);
      expect(failed).toHaveLength(1);
      expect(left).toEqual([]);
    });
  });

  describe("when the model calls save_contact without the user's words", () => {
    const { user_confirmation: _omitted, ...withoutQuote } = saveInput("");

    it("then the check fails, although the call never reached the Save gate", async () => {
      const { passed, failed } = await runCheck({
        script: {
          "Don't save it yet": [
            calls(toolUse("save_contact", withoutQuote)),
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

  describe("when the Gemini API refuses a request", () => {
    it("then the check fails, although the agent said something", async () => {
      const { passed, failed } = await runCheck({ script: { "filled in so far": [] } });

      expect(passed).toBe(false);
      expect(failed).toHaveLength(1);
    });
  });

  describe("when a call ends by itself right after its last turn", () => {
    it("then the check fails", async () => {
      const { passed, failed } = await runCheck({
        settleMs: 600,
        onPrint: (line, { loseCrm }) => {
          if (line.endsWith(LAST_WORDS_OF_SECOND_CALL)) {
            // After the turn was seen to end, early in the check's wait for the server to be quiet.
            setTimeout(loseCrm, 150);
          }
        },
      });

      expect(passed).toBe(false);
      expect(failed).toHaveLength(1);
    });
  });

  describe("when the CRM does not open", () => {
    it("then the check fails without waiting for a greeting", async () => {
      const { passed, failed } = await runCheck({ crmDown: true });

      expect(passed).toBe(false);
      expect(failed).toHaveLength(1);
    });
  });

  describe("when the model is still answering", () => {
    it("then a lost CRM fails the check at once, with the reason", async () => {
      const { passed, failed } = await runCheck({
        whileAnswering: ({ loseCrm }) => {
          loseCrm();
        },
      });

      expect(passed).toBe(false);
      expect(failed).toEqual([expect.stringContaining("crm_unreachable")]);
    });

    it("then a stop ends the check at once, and the cut-off request still counts", async () => {
      const { passed, failed, requests, usage } = await runCheck({
        whileAnswering: ({ stop }) => {
          stop();
        },
      });

      expect(passed).toBe(false);
      expect(failed).toHaveLength(1);
      expect(usage).toEqual([[requests, (requests - 1) * replies("").tokens + CUT_OFF_TOKENS]]);
    });
  });

  describe("when the check is stopped after the save", () => {
    it.each([
      ["right after it", SAID_AFTER_THE_SAVE],
      ["on the last words of the last call", LAST_WORDS_OF_THE_CHECK],
    ])("then it fails and still deletes the contact (%s)", async (_when, lastWords) => {
      const crm = new CheckedCrm();
      let savedWhenStopped = 0;
      const { passed, failed, left } = await runCheck({
        crm,
        onPrint: (line, { stop }) => {
          if (line.endsWith(lastWords)) {
            savedWhenStopped = crm.saved.length;
            stop();
          }
        },
      });

      expect(savedWhenStopped).toBe(1);
      expect(passed).toBe(false);
      expect(failed).toHaveLength(1);
      expect(left).toEqual([]);
    });
  });

  describe("when the check is stopped in a pause between two conversations", () => {
    it.each([1, 2])(
      "then it ends at once, types nothing more and still deletes the contact (pause %i)",
      async (stoppedPause) => {
        const pauseMs = 2000;
        const crm = new CheckedCrm();
        let conversations = 0;
        let typed = 0;
        let typedBeforePause = 0;
        let pausedAt = 0;
        let savedWhenStopped = 0;
        const { passed, failed, left } = await runCheck({
          crm,
          pauseMs,
          onPrint: (line, { stop }) => {
            if (line.startsWith("  you:")) {
              typed += 1;
            }
            if (!line.startsWith("  This call:")) {
              return;
            }
            conversations += 1;
            if (conversations === stoppedPause) {
              typedBeforePause = typed;
              pausedAt = performance.now();
              // Without a pause the next conversation types its first line well within this time.
              setTimeout(() => {
                savedWhenStopped = crm.saved.length;
                stop();
              }, 500);
            }
          },
        });

        expect(performance.now() - pausedAt).toBeLessThan(pauseMs);
        expect(savedWhenStopped).toBe(1);
        expect(typed).toBe(typedBeforePause);
        expect(passed).toBe(false);
        expect(failed).toHaveLength(1);
        expect(left).toEqual([]);
      },
    );
  });

  describe("when the check is stopped while the CRM still stores the contact", () => {
    it("then it fails, waits for the save and deletes the contact", async () => {
      const crm = new CheckedCrm();
      crm.savesUnconfirmed = true;
      crm.storeMs = 400;
      const { storeAs } = crm;
      let stored = 0;
      crm.storeAs = (form) => {
        stored += 1;
        return storeAs(form);
      };
      let storedWhenStopped: number | undefined;
      const { passed, failed, left } = await runCheck({
        crm,
        onPrint: (line, { stop }) => {
          if (line.endsWith("Saving it.")) {
            storedWhenStopped = stored;
            stop();
          }
        },
      });

      expect(storedWhenStopped).toBe(0);
      expect(stored).toBe(1);
      expect(passed).toBe(false);
      expect(failed).toHaveLength(1);
      expect(left).toEqual([]);
    });
  });

  describe("when nothing confirms a save", () => {
    it("then the check fails, and the contact it stored is found and deleted", async () => {
      const crm = new CheckedCrm();
      crm.savesUnconfirmed = true;
      const { passed, failed, left } = await runCheck({ crm });

      expect(passed).toBe(false);
      // The missing confirmation alone: the contact was found.
      expect(failed).toHaveLength(1);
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

    it("then it deletes the contact that an unconfirmed save named", async () => {
      const crm = new CheckedCrm();
      crm.savesUnconfirmed = true;
      crm.namesUnconfirmed = true;
      const { left } = await runCheck({ crm, failedSearches: Number.POSITIVE_INFINITY });

      expect(crm.actions).toContain("save");
      expect(left).toEqual([]);
    });
  });

  describe("when the CRM refuses the delete", () => {
    it("then the check fails", async () => {
      const { passed, failed, left } = await runCheck({ deleteFails: true });

      expect(passed).toBe(false);
      expect(failed).toHaveLength(1);
      expect(left).toHaveLength(1);
    });
  });
});
