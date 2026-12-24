import { describe, expect, it } from "vitest";

import { pageLocators as ids } from "../client/locators.ts";
import { until } from "../server/testing/harness.ts";
import {
  AFTER_THE_TAIL_MS,
  agentSaid,
  agentSpeaks,
  ECHO,
  hear,
  microphone,
  NEXT_SENTENCE,
  openPage,
  pageUntil,
  QUESTION,
  received,
  SENTENCE,
  setUpCalls,
  userTexts,
  userWords,
} from "./recognized-call.ts";
import { NO_SPEECH_SYNTHESIS, RECOGNITION_STAND_IN } from "./speech-stand-in.ts";

setUpCalls();

describe("Given a call in which the agent is speaking", () => {
  describe("when the user talks over it with words of their own", () => {
    it("then speech stops at once, waiting sentences are dropped, and the server learns what was heard, then the words", async () => {
      const { page, server: started } = await openPage();
      await agentSpeaks(page, started, "s1", SENTENCE);
      started.agents[0]?.context.port.say("s2", NEXT_SENTENCE);
      await page.locator(`#${ids.transcript} li`).filter({ hasText: NEXT_SENTENCE }).waitFor();
      await page.evaluate(`window.speechStandIn.boundary(${SENTENCE.indexOf("Anna")})`);

      await hear(page, "no Hanna", "interim");

      await until(() => started.agents[0]?.interrupts.length === 1);
      expect(started.agents[0]?.interrupts[0]).toEqual({
        spoken: "The contact is",
        approximate: false,
      });
      expect(await page.evaluate("window.speechStandIn.speaking()")).toBeNull();
      expect(started.agents[0]?.speechReports.map((report) => report.complete)).toEqual([
        false,
        false,
      ]);
      await hear(page, "no, Hanna Kovalenko", "final");
      const got = await received(page, started);
      expect(got.filter((entry) => entry.startsWith("interrupt:"))).toHaveLength(1);
      expect(got.indexOf("interrupt:The contact is")).toBeLessThan(got.indexOf("activity"));
      expect(got.at(-1)).toBe("user_text:no, Hanna Kovalenko");
    });
  });

  describe("when the user interrupts and the voice got a word further than reported", () => {
    it("then that word is still taken for the agent's", async () => {
      const { page, server: started } = await openPage();
      const sentence = "I am updating the last name.";
      await agentSpeaks(page, started, "s1", sentence);
      await page.evaluate(`window.speechStandIn.boundary(${sentence.indexOf("last")})`);
      await page.locator(`#${ids.interrupt}`).click();

      await hear(page, "I am updating the last name", "final");

      await received(page, started);
      expect(userTexts(started)).toEqual(["marker"]);
    });
  });

  describe("when the first interim word is one the sentence does not hold", () => {
    it("then the agent keeps speaking: it can be its own voice, misheard", async () => {
      const { page, server: started } = await openPage();
      await agentSpeaks(page, started, "s1", SENTENCE);

      await hear(page, "a", "interim");
      await hear(page, "a contact", "interim");
      await hear(page, "the contact is Anna", "interim");

      expect(await page.evaluate("window.speechStandIn.speaking()")).toBe(SENTENCE);
      expect(started.agents[0]?.interrupts).toEqual([]);
      expect(await userWords(page)).toEqual([]);
    });
  });

  describe("when its sentence and the user's answer come back as one result", () => {
    it("then the server gets the answer without the agent's words", async () => {
      const { page, server: started } = await openPage();
      await agentSpeaks(page, started, "s1", SENTENCE);

      await hear(page, "the contact is Anna Kovalenko no Hanna", "final");

      await until(() => userTexts(started).length === 1);
      expect(userTexts(started)).toEqual(["no Hanna"]);
      expect(await userWords(page)).toEqual(["no Hanna"]);
    });
  });

  describe("when its echo becomes final long after the sentence ended", () => {
    it("then nothing is sent: the words were first heard while it spoke", async () => {
      const { page, server: started } = await openPage();
      await agentSpeaks(page, started, "s1", SENTENCE);
      await hear(page, "the contact", "interim");
      await page.evaluate("window.speechStandIn.finish()");
      await until(() => started.agents[0]?.received.includes("speech_done:s1:true") === true);
      await new Promise((resolve) => {
        setTimeout(resolve, AFTER_THE_TAIL_MS);
      });

      await hear(page, "the contact is Anna Kovalenko", "final");

      await received(page, started);
      expect(userTexts(started)).toEqual(["marker"]);
    });
  });

  describe("when the user's words arrive only as a final result", () => {
    it("then speech stops, and the server gets one interrupt before the words", async () => {
      const { page, server: started } = await openPage();
      const said = "No, it's Hanna";
      await agentSpeaks(page, started, "s1", SENTENCE);
      await page.evaluate(`window.speechStandIn.boundary(${SENTENCE.indexOf("Anna")})`);

      await hear(page, said, "final");

      await until(() => userTexts(started).length === 1);
      // Before the marker: typing interrupts the agent too.
      expect(await page.evaluate("window.speechStandIn.speaking()")).toBeNull();
      const got = await received(page, started);
      const other = (entry: string) => !entry.startsWith("speech_done:") && entry !== "activity";
      expect(got.filter(other)).toEqual(["interrupt:The contact is", `user_text:${said}`]);
    });
  });

  describe.each([
    { title: "the agent's own sentence as interim words", words: ECHO, kind: "interim" },
    { title: "the agent's own sentence as final words", words: ECHO, kind: "final" },
    { title: "an empty final result", words: " ", kind: "final" },
  ] as const)("when the recognizer returns $title", ({ words, kind }) => {
    it("then no interrupt is sent, nothing is added to the transcript, and the agent keeps speaking", async () => {
      const { page, server: started } = await openPage();
      await agentSpeaks(page, started, "s1", SENTENCE);

      await hear(page, words, kind);

      expect(await page.evaluate("window.speechStandIn.speaking()")).toBe(SENTENCE);
      await page.evaluate("window.speechStandIn.finish()");
      await until(() => started.agents[0]?.received.includes("speech_done:s1:true") === true);
      await new Promise((resolve) => {
        setTimeout(resolve, AFTER_THE_TAIL_MS);
      });
      expect(await received(page, started)).toEqual(["speech_done:s1:true"]);
      expect(await userWords(page)).toEqual(["marker"]);
    });
  });
});

describe("Given a sentence the user has just cut off with the Interrupt button", () => {
  describe("when the recognizer returns its spoken part a moment later", () => {
    it("then it is taken for the agent's echo: nothing is sent", async () => {
      const { page, server: started } = await openPage();
      await agentSpeaks(page, started, "s1", SENTENCE);
      // A sentence that waits is dropped unheard: it must not hide the one that was cut off.
      started.agents[0]?.context.port.say("s2", NEXT_SENTENCE);
      await page.locator(`#${ids.transcript} li`).filter({ hasText: NEXT_SENTENCE }).waitFor();
      await page.evaluate(`window.speechStandIn.boundary(${SENTENCE.indexOf("Anna")})`);
      await page.locator(`#${ids.interrupt}`).click();

      await hear(page, "the contact is", "final");

      await received(page, started);
      expect(userTexts(started)).toEqual(["marker"]);
    });
  });
});

describe("Given a call in which the agent has just asked a question", () => {
  describe("when the recognizer returns the whole question a moment later", () => {
    it("then it is taken for the agent's echo: nothing is sent", async () => {
      const { page, server: started } = await openPage();
      await agentSaid(started, "s1", QUESTION);

      await hear(page, "shall I create this contact", "final");

      await new Promise((resolve) => {
        setTimeout(resolve, AFTER_THE_TAIL_MS);
      });
      expect(await received(page, started)).toEqual(["speech_done:s1:true"]);
    });
  });

  describe("when the recognizer returns the sentence before the question together with it", () => {
    it("then it is taken for the agent's echo: nothing is sent", async () => {
      const { page, server: started } = await openPage();
      await agentSaid(started, "s1", SENTENCE);
      await agentSaid(started, "s2", QUESTION);

      await hear(page, "the contact is Anna Kovalenko shall I create this contact", "final");

      await received(page, started);
      expect(userTexts(started)).toEqual(["marker"]);
    });
  });

  describe.each(["interim", "final"] as const)(
    "when words that passed the guard turn out to be the question as %s words",
    (kind) => {
      it("then their line is removed and nothing is sent", async () => {
        const { page, server: started } = await openPage();
        await agentSaid(started, "s1", QUESTION);
        await hear(page, "should we create this contact", "interim");
        expect(await userWords(page)).toEqual(["should we create this contact"]);

        await hear(page, "shall I create this contact", kind);

        expect(await userWords(page)).toEqual([]);
        await received(page, started);
        expect(userTexts(started)).toEqual(["marker"]);
      });
    },
  );

  describe("when the user answers at once with the question's last words", () => {
    it("then the answer reaches the server", async () => {
      const { page, server: started } = await openPage();
      await agentSaid(started, "s1", QUESTION);

      await hear(page, "create this contact", "final");

      await until(
        () => started.agents[0]?.received.includes("user_text:create this contact") === true,
      );
      expect(await userWords(page)).toEqual(["create this contact"]);
    });
  });

  describe("when the user turned the microphone off and on in the middle of a word before it", () => {
    it("then the question repeated later still reaches the server", async () => {
      const { page, server: started } = await openPage();
      await hear(page, "create", "interim");
      await microphone(page).click();
      await microphone(page).click();
      await agentSpeaks(page, started, "s1", QUESTION);
      await page.evaluate("window.speechStandIn.finish()");
      await until(() => started.agents[0]?.received.includes("speech_done:s1:true") === true);
      await new Promise((resolve) => {
        setTimeout(resolve, AFTER_THE_TAIL_MS);
      });

      await hear(page, QUESTION, "final");

      await received(page, started);
      expect(userTexts(started)).toEqual([QUESTION, "marker"]);
    });
  });

  describe("when the user repeats the question more than a second later", () => {
    it("then it reaches the server: the guard no longer looks back", async () => {
      const { page, server: started } = await openPage();
      await agentSaid(started, "s1", QUESTION);
      await new Promise((resolve) => {
        setTimeout(resolve, AFTER_THE_TAIL_MS);
      });

      await hear(page, "shall I create this contact", "final");

      await until(
        () =>
          started.agents[0]?.received.includes("user_text:shall I create this contact") === true,
      );
    });
  });
});

describe("Given a call in which the browser cannot voice the agent's question", () => {
  const answer = "shall I create this contact";
  /** What the server got for a question that was only shown, and then for the answer to it. */
  const questionThenAnswer = ["speech_done:s1:true", `user_text:${answer}`];

  describe("when the voice fails before it starts and the user answers with the question's words", () => {
    it("then the question still counts as spoken for the server, and the answer reaches it", async () => {
      const { page, server: started } = await openPage();
      await page.evaluate('window.speechStandIn.loseVoice("fails")');
      await agentSaid(started, "s1", QUESTION);
      expect(started.agents[0]?.speechReports).toEqual([
        { id: "s1", complete: true, spoken: QUESTION, approximate: false },
      ]);

      await hear(page, answer, "final");

      expect(await received(page, started)).toEqual(questionThenAnswer);
    });
  });

  describe("when the voice never starts, the page gives up on it, and the user answers with the question's words", () => {
    it("then the answer reaches the server", async () => {
      const { page, server: started } = await openPage();
      await page.clock.install();
      await page.evaluate('window.speechStandIn.loseVoice("hangs")');
      started.agents[0]?.context.port.say("s1", QUESTION);
      await pageUntil(page, "window.speechStandIn.speaking() !== null");
      // Longer than the page waits for a sentence of this length.
      await page.clock.fastForward(20_000);
      await until(() => started.agents[0]?.received.includes("speech_done:s1:true") === true);

      await hear(page, answer, "final");

      expect(await received(page, started)).toEqual(questionThenAnswer);
    });
  });

  describe("when the voice fails in the middle of the question and the recognizer returns the question", () => {
    it("then it is taken for the agent's echo: nothing is sent", async () => {
      const { page, server: started } = await openPage();
      await agentSpeaks(page, started, "s1", QUESTION);
      await page.evaluate("window.speechStandIn.fail()");
      await until(() => started.agents[0]?.received.includes("speech_done:s1:true") === true);

      await hear(page, answer, "final");

      expect(await received(page, started)).toEqual(["speech_done:s1:true"]);
    });
  });

  describe("when the voice starts and then never ends, and the page gives up on it", () => {
    it("then the late echo of the question is dropped", async () => {
      const { page, server: started } = await openPage();
      await page.clock.install();
      await agentSpeaks(page, started, "s1", QUESTION);
      await page.clock.fastForward(20_000);
      await until(() => started.agents[0]?.received.includes("speech_done:s1:true") === true);

      await hear(page, answer, "final");

      expect(await received(page, started)).toEqual(["speech_done:s1:true"]);
    });
  });

  describe("when the voice fails for the question after a read-back", () => {
    it("then a piece of the read-back is still taken for its echo", async () => {
      const { page, server: started } = await openPage();
      const readBack = "Here is what the form holds. First name: Anna. Last name: Kovalenko.";
      await agentSpeaks(page, started, "s1", readBack);
      started.agents[0]?.context.port.say("s2", QUESTION);
      await page.locator(`#${ids.transcript} li`).filter({ hasText: QUESTION }).waitFor();
      await page.evaluate('window.speechStandIn.loseVoice("fails")');
      await page.evaluate("window.speechStandIn.finish()");
      await until(() => started.agents[0]?.received.includes("speech_done:s2:true") === true);

      await hear(page, "first name Anna last name Kovalenko", "final");

      expect(await received(page, started)).toEqual(["speech_done:s1:true", "speech_done:s2:true"]);
    });
  });

  describe("when the voice fails for a question that waited behind a spoken sentence", () => {
    it("then the late echo of the spoken sentence is still dropped, and the answer still passes", async () => {
      const { page, server: started } = await openPage();
      // Too short to be known as an echo by a piece of it: only as the last sentence spoken.
      const spoken = "One moment please.";
      await agentSpeaks(page, started, "s1", spoken);
      started.agents[0]?.context.port.say("s2", QUESTION);
      await page.locator(`#${ids.transcript} li`).filter({ hasText: QUESTION }).waitFor();
      await page.evaluate('window.speechStandIn.loseVoice("fails")');
      await page.evaluate("window.speechStandIn.finish()");
      await until(() => started.agents[0]?.received.includes("speech_done:s2:true") === true);

      await hear(page, "one moment please", "final");
      await hear(page, answer, "final");

      expect(await received(page, started)).toEqual([
        "speech_done:s1:true",
        "speech_done:s2:true",
        `user_text:${answer}`,
      ]);
    });
  });
});

describe("Given a form that is no longer on the screen", () => {
  describe("when the user agrees and goes on", () => {
    it.each([
      {
        title: "a record was opened after a save",
        steps: ["Saved the contact", "Opened the record"],
      },
      { title: "the agent went back to the list", steps: ["Opened Contacts"] },
    ])(
      "then the agent is not told to wait, because there is no form to save: $title",
      async ({ steps }) => {
        const { page, server: started } = await openPage();
        const port = started.agents[0]?.context.port;
        port?.action("Filled the first name", "open");
        for (const step of steps) {
          port?.action(step, "closed");
        }
        await page.getByText(steps.at(-1) ?? "").waitFor();
        await hear(page, "yes", "final");
        await until(() => started.agents[0]?.received.includes("user_text:yes") === true);

        await hear(page, "Wait, it's Hanna", "final");
        await until(
          () => started.agents[0]?.received.includes("user_text:Wait, it's Hanna") === true,
        );

        expect(await received(page, started)).not.toContain("interrupt:");
      },
    );
  });
});

describe("Given a call in which the agent works on a permission to save, in silence", () => {
  describe("when the user says a correction", () => {
    it("then the agent is told to wait at the first words, once, and gets the words when the user is done", async () => {
      const { page, server: started } = await openPage();
      started.agents[0]?.context.port.action("Filled the first name", "open");
      await page.getByText("Filled the first name").waitFor();
      await hear(page, "yes", "final");
      await until(() => started.agents[0]?.received.includes("user_text:yes") === true);

      await hear(page, "wait it's", "interim");
      await until(() => started.agents[0]?.received.includes("interrupt:") === true);
      expect(userTexts(started)).toEqual(["yes"]);
      await hear(page, "Wait, it's Hanna", "final");

      await until(
        () => started.agents[0]?.received.includes("user_text:Wait, it's Hanna") === true,
      );
      const got = await received(page, started);
      expect(got.filter((entry) => entry.startsWith("interrupt:"))).toEqual(["interrupt:"]);
    });
  });
});

describe("Given a browser with speech recognition and no speech output", () => {
  describe("when the user answers with the words of the question shown", () => {
    it("then the answer reaches the server: a shown sentence has no echo", async () => {
      const { page, server: started } = await openPage(RECOGNITION_STAND_IN + NO_SPEECH_SYNTHESIS);
      await agentSaid(started, "s1", QUESTION);

      await hear(page, "shall I create this contact", "final");

      await until(() => userTexts(started).includes("shall I create this contact"));
    });
  });
});
