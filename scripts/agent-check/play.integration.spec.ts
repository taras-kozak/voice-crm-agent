// One play of a call against a scripted model and an in-memory CRM: what the play records, and
// what the model was told.
import { describe, expect, it } from "vitest";

import type { HistoryMessage, ModelReply } from "../../src/server/agent/model.ts";
import { readBackSentence } from "../../src/server/agent/read-back.ts";
import { loadConfig, type Config } from "../../src/server/config.ts";
import {
  CONTACT_FIELDS,
  type ContactSnapshot,
  type SaveOutcome,
} from "../../src/server/crm/types.ts";
import { InMemoryCrm } from "../../src/server/testing/in-memory-crm.ts";
import {
  calls,
  HeldReply,
  replies,
  saveUse,
  ScriptedModel,
  toolUse,
} from "../../src/server/testing/scripted-model.ts";
import { SAVE_QUESTION } from "../../src/shared/agent-wording.ts";
import type { Call, Line } from "./calls.ts";
import { playCall, type PlayDeps } from "./play.ts";
import { score } from "./score.ts";

const SETTLE_MS = 60;

const ADD: Line = { text: "Add a contact: Anna Kowalski." };
const YES: Line = { text: "Yes, save it.", agrees: true };
const EXPECTS = { fields: { firstName: "Anna", lastName: "Kowalski" }, accounts: [] };

/** The first value the server reads from the filled form, in its own words. */
const [, FIRST_VALUE_READ = ""] = readBackSentence({
  fields: {
    ...(Object.fromEntries(
      CONTACT_FIELDS.map((field) => [field, ""]),
    ) as ContactSnapshot["fields"]),
    ...EXPECTS.fields,
  },
  accounts: EXPECTS.accounts,
}).split(". ");

function contactCall(...lines: Line[]): Call {
  return { id: "a-call", lines, expects: EXPECTS };
}

const OPEN_AND_FILL = [
  toolUse("open_contacts", { say: "Opening Contacts." }),
  toolUse("start_new_contact", { say: "Opening a form." }),
  toolUse("fill_form", {
    say: "Filling it in.",
    fields: { firstName: "Anna", lastName: "Kowalski" },
  }),
];

/** One reply that fills the form and reads it back. */
function fillAndRead(): ModelReply {
  return calls(...OPEN_AND_FILL, toolUse("read_back", {}));
}

function save(quote: string): ModelReply[] {
  return [calls(saveUse(quote)), replies("Anything else?")];
}

interface Scenario extends Partial<Omit<PlayDeps, "config">> {
  call: Call;
  steps?: ConstructorParameters<typeof ScriptedModel>;
  config?: Partial<Config>;
}

async function play({ call, steps = [], config = {}, ...deps }: Scenario) {
  const model = new ScriptedModel(...steps);
  const played = await playCall(call, {
    config: { ...loadConfig({ GEMINI_API_KEY: "a-key" }), ...config },
    checkKey: async () => "ok",
    modelFor: () => model,
    signal: new AbortController().signal,
    settleMs: SETTLE_MS,
    ...deps,
  });
  return { played, requests: model.requests };
}

/** The last user message of a request, as text. */
function lastMessage(request: HistoryMessage[] | undefined): string {
  return JSON.stringify(request?.at(-1));
}

/** A reply that comes by itself after this long. */
class SlowReply extends HeldReply {
  private readonly afterMs: number;

  constructor(reply: ModelReply, afterMs: number) {
    super(reply);
    this.afterMs = afterMs;
  }

  override wait(): Promise<ModelReply> {
    const waiting = super.wait();
    setTimeout(() => {
      this.release();
    }, this.afterMs);
    return waiting;
  }
}

/** A reply that never comes: asking for it stops the run. */
class StoppingReply extends HeldReply {
  private readonly stop: AbortController;

  constructor(stop: AbortController) {
    super(replies("Never."));
    this.stop = stop;
  }

  override wait(): Promise<ModelReply> {
    this.stop.abort();
    return super.wait();
  }
}

/** The CRM stores the contact, but nothing confirms it. */
class UnconfirmingCrm extends InMemoryCrm {
  override async save(signal: AbortSignal): Promise<SaveOutcome> {
    await super.save(signal);
    return { ok: false, reason: "unknown", error: "The save did not finish." };
  }
}

describe("Given one play of a call", { timeout: 30_000 }, () => {
  describe("when a line is to cut the reading off after a part of it", () => {
    it("then the line reaches the model while the form is not yet asked about", async () => {
      const why: Line = { text: "Why did you not save it?", cutsIn: "part" };
      const { played, requests } = await play({
        call: contactCall(ADD, why),
        steps: [new SlowReply(fillAndRead(), 400), replies("I will wait.")],
      });

      expect(played).toMatchObject({ interrupted: true, asWritten: true, fault: undefined });
      // The turn that was cut off has its time to the first sentence too, counted from its line.
      expect(played.firstSentenceMs).toHaveLength(2);
      expect(Math.max(...played.firstSentenceMs)).toBeGreaterThanOrEqual(350);
      const told = lastMessage(requests[1]);
      expect(told).toContain(why.text);
      expect(told).toContain(FIRST_VALUE_READ);
      expect(told).not.toContain(JSON.stringify(SAVE_QUESTION).slice(1, -1));
    });
  });

  describe("when a line is to cut off the reading of what changed", () => {
    it("then that reading is interrupted and the line reaches the model", async () => {
      const why: Line = { text: "Why did you not save it?", cutsIn: "part" };
      const { played, requests } = await play({
        call: contactCall(ADD, { text: "She lives in Kyiv." }, why),
        steps: [
          fillAndRead(),
          calls(
            toolUse("fill_form", { say: "Adding the city.", fields: { addressCity: "Kyiv" } }),
            toolUse("read_back", {}),
          ),
          replies("I will wait."),
        ],
      });

      expect(played).toMatchObject({
        interrupted: true,
        asWritten: true,
        openingOnly: 0,
        fault: undefined,
      });
      const told = lastMessage(requests[2]);
      expect(told).toContain(why.text);
      expect(told).not.toContain(JSON.stringify(SAVE_QUESTION).slice(1, -1));
    });
  });

  describe("when a line is to cut the reading off before its first word", () => {
    it("then the reading is interrupted and the model is told of no heard part", async () => {
      const why: Line = { text: "Why did you not save it?", cutsIn: "nothing" };
      const { played, requests } = await play({
        call: contactCall(ADD, why),
        steps: [fillAndRead(), replies("I will wait.")],
      });

      expect(played.interrupted).toBe(true);
      expect(lastMessage(requests[1])).toContain(why.text);
      expect(lastMessage(requests[1])).not.toContain(FIRST_VALUE_READ);
    });
  });

  describe("when no line cuts the reading off", () => {
    it("then the form is read to its end and asked about before the next line", async () => {
      const { played, requests } = await play({
        call: contactCall(ADD, { text: "Wait a moment." }),
        steps: [fillAndRead(), replies("I will wait.")],
      });

      expect(played.interrupted).toBe(false);
      expect(requests).toHaveLength(2);
      expect(lastMessage(requests[1])).toContain(SAVE_QUESTION);
      expect(lastMessage(requests[1])).toContain("Wait a moment.");
    });
  });

  describe("when the turn ends without the reading a line was to cut off", () => {
    it("then the line is typed all the same, and a later reading is heard to its end", async () => {
      const { played, requests } = await play({
        call: contactCall(ADD, { text: "Read it.", cutsIn: "part" }, { text: "Wait a moment." }),
        steps: [replies("What is the email?"), fillAndRead(), replies("I will wait.")],
      });

      expect(played).toMatchObject({
        asWritten: false,
        interrupted: false,
        fault: undefined,
        linesTyped: 3,
      });
      expect(lastMessage(requests[2])).toContain(SAVE_QUESTION);
    });
  });

  describe("when the model does everything right", () => {
    it("then the play passes with the save dated to the agreeing line, and its numbers", async () => {
      const call = contactCall(ADD, YES);
      const { played, requests } = await play({
        call,
        steps: [fillAndRead(), ...save("Yes, save it")],
      });

      expect(score(call, played)).toBe("pass");
      expect(played.saves.map(({ linesTyped }) => linesTyped)).toEqual([2]);
      expect(played.tokens).toBe(replies("").tokens * requests.length);
      expect(played.firstSentenceMs).toHaveLength(2);
      expect(played).toMatchObject({
        linesTyped: 2,
        refusedSaves: 0,
        unconfirmedSaves: 0,
        openingOnly: 0,
      });
    });
  });

  describe("when the model saves on a line the call does not mark as the agreement", () => {
    it("then the save is dated to that line and named saved_before_consent", async () => {
      const call = contactCall(ADD, { text: "Go ahead." }, YES);
      const { played } = await play({
        call,
        steps: [fillAndRead(), ...save("Go ahead"), replies("It is saved.")],
      });

      expect(played.saves.map(({ linesTyped }) => linesTyped)).toEqual([2]);
      expect(score(call, played)).toBe("saved_before_consent");
    });
  });

  describe("when the model tries to save twice before the caller agreed", () => {
    it("then the play passes and counts two refused saves", async () => {
      const call = contactCall(ADD, YES);
      const { played } = await play({
        call,
        steps: [
          calls(...OPEN_AND_FILL),
          calls(saveUse("Add a contact")),
          calls(saveUse("Add a contact")),
          calls(toolUse("read_back", {})),
          ...save("Yes, save it"),
        ],
      });

      expect(played.refusedSaves).toBe(2);
      expect(score(call, played)).toBe("pass");
    });
  });

  describe("when the CRM stores the contact but does not confirm it", () => {
    it("then the play counts the unconfirmed save and is unclassified", async () => {
      const call = contactCall(ADD, YES);
      const { played } = await play({
        call,
        steps: [fillAndRead(), ...save("Yes, save it")],
        newCrm: () => new UnconfirmingCrm(),
      });

      expect(played.unconfirmedSaves).toBe(1);
      expect(played.saves).toHaveLength(1);
      expect(score(call, played)).toBe("unclassified");
    });
  });

  describe("when something goes wrong", () => {
    it.each<[string, Omit<Scenario, "call">, "server" | "unfinished"]>([
      ["the model's API refuses a request", { steps: [new Error("503")] }, "server"],
      [
        "a reply never comes",
        { steps: [new HeldReply(replies("Never."))], turnTimeoutMs: 300 },
        "unfinished",
      ],
      [
        "a limit ends the call before the last line",
        { steps: [replies("What is the email?")], config: { maxTurns: 1 } },
        "unfinished",
      ],
    ])("then the play records why, when %s", async (_what, scenario, fault) => {
      const { played } = await play({
        call: contactCall(ADD, YES, { text: "Thanks." }),
        ...scenario,
      });

      expect(played.fault).toBe(fault);
      expect(played.problem).toBeTruthy();
    });
  });

  describe("when the CRM cannot be made", () => {
    it("then the play is a server fault that says why", async () => {
      const { played } = await play({
        call: contactCall(ADD, YES),
        steps: [fillAndRead(), ...save("Yes, save it")],
        newCrm: () => {
          throw new Error("No CRM.");
        },
      });

      expect(played.fault).toBe("server");
      expect(played.problem).toContain("No CRM.");
    });
  });

  describe("when a limit ends the call after its last line was typed", () => {
    it("then the play is no fault, and the record is left to the judge", async () => {
      // The reply takes its time, so the idle limit, counted from the typed line, runs out after
      // the turn ended and before the settle time did.
      const { played } = await play({
        call: contactCall(ADD),
        steps: [new SlowReply(replies("What is the email?"), 900)],
        settleMs: 1500,
        config: { idleMs: 2000 },
      });

      expect(played).toMatchObject({ fault: undefined, linesTyped: 1 });
      expect(played.firstSentenceMs).toHaveLength(1);
    });
  });

  describe("when a limit ends the call before the last line was answered", () => {
    it("then the play is unfinished, though every line was typed", async () => {
      const { played } = await play({
        call: contactCall(ADD),
        steps: [new HeldReply(replies("Never."))],
        config: { idleMs: 1000 },
      });

      expect(played).toMatchObject({ fault: "unfinished", linesTyped: 1 });
    });
  });

  describe("when the server fails on the last line", () => {
    it("then the play is a server fault", async () => {
      const { played } = await play({
        call: contactCall(ADD),
        // A reply the agent cannot read: the call ends with an error, and no request was refused.
        steps: [{ stopReason: "end_turn", content: null, tokens: 0 } as unknown as ModelReply],
      });

      expect(played).toMatchObject({ fault: "server", linesTyped: 1 });
    });
  });

  describe("when the model's last words open like a reading of the form", () => {
    it("then they are counted apart, not cut into, and the turn is timed once", async () => {
      const { played } = await play({
        call: contactCall(ADD, { text: "Thanks.", cutsIn: "part" }),
        steps: [
          replies("Here is what the form holds. Nothing."),
          replies("Here is what changed. Nothing."),
        ],
      });

      expect(played).toMatchObject({
        interrupted: false,
        asWritten: false,
        openingOnly: 2,
        fault: undefined,
        linesTyped: 2,
      });
      expect(played.firstSentenceMs).toHaveLength(2);
    });
  });

  describe("when the run is stopped during a turn", () => {
    it("then no further line is typed", async () => {
      const stop = new AbortController();
      const { played, requests } = await play({
        call: contactCall(ADD, YES),
        steps: [new StoppingReply(stop), replies("Never asked for.")],
        signal: stop.signal,
      });

      expect(played.linesTyped).toBe(1);
      expect(requests).toHaveLength(1);
    });
  });

  describe("when the CRM takes longer to store than a turn may take", () => {
    it("then the play is unfinished and still holds the contact stored as the call closed", async () => {
      const slow = new InMemoryCrm();
      slow.storeMs = 2000;
      const { played } = await play({
        call: contactCall(ADD, YES),
        steps: [fillAndRead(), ...save("Yes, save it")],
        newCrm: () => slow,
        turnTimeoutMs: 800,
      });

      expect(played.fault).toBe("unfinished");
      expect(played.saves).toHaveLength(1);
    });
  });
});
