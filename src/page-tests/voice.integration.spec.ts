import type { Page } from "playwright";
import { describe, expect, it, vi } from "vitest";

import { pageLocators as ids } from "../client/locators.ts";
import { MICROPHONE } from "../client/messages.ts";
import { until } from "../server/testing/harness.ts";
import {
  endingAtOnce,
  HEARING,
  hear,
  hearAll,
  microphone,
  openPage,
  pageUntil,
  received,
  recognizer,
  setUpCalls,
  server,
  SLOW_TEST_MS,
  userLines,
  userTexts,
  userWords,
} from "./recognized-call.ts";
import { NO_SPEECH_RECOGNITION, RECOGNITION_STAND_IN } from "./speech-stand-in.ts";

setUpCalls();

describe("Given the page in a browser with speech recognition", () => {
  describe("when no call has started", () => {
    it("then the microphone is off and nothing listens", async () => {
      const { page } = await openPage(RECOGNITION_STAND_IN, false);

      expect(await microphone(page).isDisabled()).toBe(true);
      expect((await recognizer(page)).starts).toBe(0);
    });
  });

  describe("when the call starts", () => {
    it("then recognition runs in English with interim results, and the microphone shows as on", async () => {
      const { page } = await openPage();

      expect(await page.evaluate("JSON.stringify(window.recognitionStandIn.state.settings)")).toBe(
        JSON.stringify({ continuous: true, interimResults: true, lang: "en-US" }),
      );
      expect(await microphone(page).getAttribute("aria-pressed")).toBe("true");
      expect(await microphone(page).isEnabled()).toBe(true);
    });
  });
});

describe("Given a call with the microphone on", () => {
  describe("when the user says a sentence", () => {
    it("then the words show while they are recognized, and the final text is one line and one message", async () => {
      const { page, server: started } = await openPage();
      const said = "Create a contact called Anna Kovalenko";

      await hear(page, "create a contact", "interim");
      await userLines(page).filter({ hasText: "create a contact" }).waitFor();
      expect(await userLines(page).first().getAttribute("class")).toContain(HEARING);
      await hear(page, said, "final");

      await until(() => started.agents[0]?.received.includes(`user_text:${said}`) === true);
      expect(await userWords(page)).toEqual([said]);
      expect(await userLines(page).first().getAttribute("class")).not.toContain(HEARING);
      const got = await received(page, started);
      expect(got.filter((entry) => entry.startsWith("user_text:"))).toEqual([`user_text:${said}`]);
      expect(got).toContain("activity");
    });
  });

  describe("when the user keeps speaking", () => {
    it("then the server keeps hearing about it, but not on every result", async () => {
      const { page, server: started } = await openPage();

      // In one go, so that no pause of a busy machine falls between the results.
      await page.evaluate(
        `for (const words of ["create", "create a", "create a contact"]) {
          window.recognitionStandIn.hear(words, false);
        }`,
      );
      // Longer than the page stays quiet about the user's speech. A longer wait changes nothing.
      await new Promise((resolve) => {
        setTimeout(resolve, 600);
      });
      await hear(page, "create a contact called Anna", "interim");

      const got = await received(page, started);
      expect(got.filter((entry) => entry === "activity")).toHaveLength(2);
    });
  });

  describe("when the user says two sentences in one run", () => {
    it("then they are sent as one message, each once: the recognizer repeats the first in its list of results", async () => {
      const { page, server: started } = await openPage();

      await hear(page, "The first name is Anna", "final");
      await hear(page, "The last name is Kovalenko", "final");

      await received(page, started);
      expect(userTexts(started)).toEqual([
        "The first name is Anna The last name is Kovalenko",
        "marker",
      ]);
    });
  });

  describe("when the user goes on after a pause", () => {
    it("then the agent gets the whole of it in one message, and only once they are done", async () => {
      const { page, server: started } = await openPage();

      await hear(page, "Create a contact for Anna Kovalenko", "final");
      await hear(page, "her email", "interim");
      // Longer than the pause that ends a turn: the user is still speaking.
      await new Promise((resolve) => {
        setTimeout(resolve, 1000);
      });
      const whileSpeaking = userTexts(started);
      await hear(page, "her email is anna@example.com and save it", "final");

      await until(() => userTexts(started).length > 0);
      expect(whileSpeaking).toEqual([]);
      const whole = "Create a contact for Anna Kovalenko her email is anna@example.com and save it";
      expect(userTexts(started)).toEqual([whole]);
      expect(await userWords(page)).toEqual([whole]);
    });
  });

  describe("when the user stops in the middle of a thought", () => {
    it("then the page waits longer for the rest", async () => {
      const { page, server: started } = await openPage();

      await hear(page, "Create Anna Kovalenko her email is", "final");
      // Longer than after a finished sentence.
      await new Promise((resolve) => {
        setTimeout(resolve, 1000);
      });
      await hear(page, "anna@example.com", "final");

      await until(() => userTexts(started).length > 0);
      expect(userTexts(started)).toEqual(["Create Anna Kovalenko her email is anna@example.com"]);
    });
  });

  describe("when the recognizer changes only the last of the words it is still hearing", () => {
    it("then the line keeps the earlier words too", async () => {
      const { page } = await openPage();
      await hearAll(page, ["create a", "contact"], 0);

      await hearAll(page, ["create a", "contact called Anna"], 1);

      expect(await userWords(page)).toEqual(["create a contact called Anna"]);
    });
  });

  describe("when the recognizer takes back words that never became final", () => {
    it("then they leave the line, and what is final of it stays", async () => {
      const { page } = await openPage();
      await hear(page, "Create a contact", "final");
      await hear(page, "called", "interim");
      expect(await userWords(page)).toEqual(["Create a contact called"]);

      await hearAll(page, [], 0);

      expect(await userWords(page)).toEqual(["Create a contact"]);
    });
  });

  describe("when the user says more than one message can carry", () => {
    it("then the line shows what the agent received, and that something is missing", async () => {
      const { page, server: started } = await openPage();

      await hear(page, "words ".repeat(300).trim(), "final");

      await until(() => userTexts(started).length === 1);
      const sent = userTexts(started)[0] ?? "";
      expect(sent.length).toBeGreaterThan(900);
      expect(sent.endsWith(" words")).toBe(true);
      expect(await userWords(page)).toEqual([`${sent}…`]);
    });
  });

  describe("when the browser ends recognition after a silence", () => {
    it("then the page starts it again and the microphone still shows as on", async () => {
      const { page } = await openPage();
      await new Promise((resolve) => {
        setTimeout(resolve, 1100);
      });

      await page.evaluate("window.recognitionStandIn.end()");

      await pageUntil(page, "window.recognitionStandIn.state.starts === 2");
      expect((await recognizer(page)).running).toBe(true);
      expect(await microphone(page).getAttribute("aria-pressed")).toBe("true");
    });
  });

  describe("when recognition ends with words that never became final", () => {
    it("then the words are taken back from the transcript", async () => {
      const { page } = await openPage();
      await hear(page, "create a", "interim");
      await userLines(page).first().waitFor();

      await page.evaluate("window.recognitionStandIn.end()");

      await userLines(page).first().waitFor({ state: "detached" });
    });
  });

  describe.each([
    { title: "with an error", ending: 'fail("network")' },
    { title: "with no error", ending: "end()" },
  ])("when recognition ends at once again and again, $title", ({ ending }) => {
    it("then the page stops trying, shows the microphone as off and says why", async () => {
      const { page } = await openPage(endingAtOnce(ending));

      await page.locator(`#${ids.microphoneReason}:not(:empty)`).waitFor();

      expect(await microphone(page).getAttribute("aria-pressed")).toBe("false");
      expect(await recognizer(page)).toMatchObject({ starts: 3, running: false });
    });
  });

  describe("when the user presses the Microphone button after the page stopped trying", () => {
    it(
      "then recognition runs again, and one more failure does not end it",
      async () => {
        const { page } = await openPage();
        for (let run = 1; run <= 3; run += 1) {
          await pageUntil(page, `window.recognitionStandIn.state.starts === ${run}`);
          await page.evaluate('window.recognitionStandIn.fail("network")');
        }
        await page.locator(`#${ids.microphoneReason}:not(:empty)`).waitFor();

        await microphone(page).click();
        await pageUntil(page, "window.recognitionStandIn.state.starts === 4");
        await page.evaluate('window.recognitionStandIn.fail("network")');

        await pageUntil(page, "window.recognitionStandIn.state.starts === 5");
        expect((await recognizer(page)).running).toBe(true);
        expect(await microphone(page).getAttribute("aria-pressed")).toBe("true");
      },
      SLOW_TEST_MS,
    );
  });

  describe("when recognition loses its service again and again, each time after a while", () => {
    it(
      "then the page stops trying all the same",
      async () => {
        const { page } = await openPage();

        for (let run = 1; run <= 3; run += 1) {
          await pageUntil(page, `window.recognitionStandIn.state.starts === ${run}`);
          await new Promise((resolve) => {
            setTimeout(resolve, 1100);
          });
          await page.evaluate('window.recognitionStandIn.fail("network")');
        }

        await page.locator(`#${ids.microphoneReason}:not(:empty)`).waitFor();
        expect(await microphone(page).getAttribute("aria-pressed")).toBe("false");
        expect(await recognizer(page)).toMatchObject({ starts: 3, running: false });
      },
      SLOW_TEST_MS,
    );
  });

  describe("when recognition works again between failures", () => {
    it(
      "then the count of failures starts again",
      async () => {
        const { page } = await openPage();
        await page.evaluate('window.recognitionStandIn.fail("network")');
        await pageUntil(page, "window.recognitionStandIn.state.starts === 2");
        // A run that listened for a while and heard nothing.
        await new Promise((resolve) => {
          setTimeout(resolve, 1100);
        });
        await page.evaluate("window.recognitionStandIn.end()");
        await page.evaluate("window.recognitionStandIn.end()");
        await pageUntil(page, "window.recognitionStandIn.state.starts === 4");
        await page.evaluate("window.recognitionStandIn.end()");
        await pageUntil(page, "window.recognitionStandIn.state.starts === 5");
        // A run that heard the user before it failed.
        await hear(page, "Create a contact", "final");
        for (const next of [6, 7, 8]) {
          await page.evaluate('window.recognitionStandIn.fail("network")');
          await pageUntil(page, `window.recognitionStandIn.state.starts === ${next}`);
        }

        expect((await recognizer(page)).running).toBe(true);
        expect(await microphone(page).getAttribute("aria-pressed")).toBe("true");
        // The third in a row that heard nothing: what an earlier run heard counts no more.
        await page.evaluate('window.recognitionStandIn.fail("network")');
        await page.locator(`#${ids.microphoneReason}:not(:empty)`).waitFor();
        expect(await microphone(page).getAttribute("aria-pressed")).toBe("false");
      },
      SLOW_TEST_MS,
    );
  });

  describe.each([
    { title: "finds no microphone", error: "audio-capture" },
    { title: "does not allow its recognition service", error: "service-not-allowed" },
  ])("when the browser $title", ({ error }) => {
    it("then the microphone shows as off with the reason, unfinished words are removed, and recognition is not retried", async () => {
      const { page } = await openPage();
      await hear(page, "create a", "interim");
      expect(await userWords(page)).toEqual(["create a"]);

      await page.evaluate(`window.recognitionStandIn.fail(${JSON.stringify(error)})`);

      await page.locator(`#${ids.microphoneReason}:not(:empty)`).waitFor();
      expect(await userWords(page)).toEqual([]);
      expect(await microphone(page).getAttribute("aria-pressed")).toBe("false");
      await new Promise((resolve) => {
        setTimeout(resolve, 500);
      });
      expect(await recognizer(page)).toMatchObject({ starts: 1, running: false });
    });
  });

  describe("when recognition cannot even start", () => {
    it("then the microphone shows as off with the reason", async () => {
      const { page } = await openPage(
        `${RECOGNITION_STAND_IN} window.webkitSpeechRecognition.prototype.start = () => {
          throw new Error("cannot start");
        };`,
      );

      expect(await microphone(page).getAttribute("aria-pressed")).toBe("false");
      expect(await page.locator(`#${ids.microphoneReason}`).textContent()).not.toBe("");
    });
  });

  describe("when the user turns the microphone off in the middle of a sentence", () => {
    it("then the unfinished words are removed, and turning it on again at once listens in one run", async () => {
      const { page } = await openPage();
      await hear(page, "create a", "interim");

      await page.evaluate(
        `(() => {
          const button = document.getElementById(${JSON.stringify(ids.microphone)});
          button.click();
          button.click();
        })()`,
      );

      expect(await userWords(page)).toEqual([]);
      // Longer than the pause before a retry: the first run's late end must start nothing.
      await new Promise((resolve) => {
        setTimeout(resolve, 500);
      });
      expect(await recognizer(page)).toMatchObject({ starts: 2, running: true });
      expect(await microphone(page).getAttribute("aria-pressed")).toBe("true");
    });
  });

  describe("when the user turns the microphone off right after words a sentence does not end with", () => {
    it("then they are sent without the wait for the rest", async () => {
      const { page, server: started } = await openPage();

      await hear(page, "Her email is", "final");
      await microphone(page).click();
      await vi.waitFor(() => {
        expect(userTexts(started)).toEqual(["Her email is"]);
      }, 1000);
    });
  });

  describe("when the server ends the call and the agent still says goodbye", () => {
    it("then the microphone is released at once, unfinished words are removed, and focus moves to the call's status", async () => {
      const { page, server: started } = await openPage(RECOGNITION_STAND_IN, true, true);
      await page.evaluate("window.speechStandIn.hold()");
      await hear(page, "create a", "interim");
      await microphone(page).focus();

      started.agents[0]?.context.requestEnd("turns");

      await pageUntil(page, "window.speechStandIn.speaking() !== null");
      expect(await recognizer(page)).toMatchObject({ starts: 1, running: false });
      expect(await microphone(page).isDisabled()).toBe(true);
      expect(await userWords(page)).toEqual([]);
      expect(await page.evaluate("document.activeElement.id")).toBe(ids.callStatus);
    });
  });

  describe("when the user presses the Microphone button", () => {
    it("then recognition stops with a visible note, and a second press starts it again", async () => {
      const { page } = await openPage();

      await microphone(page).click();

      await pageUntil(page, "window.recognitionStandIn.state.running === false");
      expect(await microphone(page).getAttribute("aria-pressed")).toBe("false");
      expect(await page.locator(`#${ids.microphoneReason}`).textContent()).not.toBe("");
      await microphone(page).click();
      await pageUntil(page, "window.recognitionStandIn.state.running === true");
      expect(await microphone(page).getAttribute("aria-pressed")).toBe("true");
      expect(await page.locator(`#${ids.microphoneReason}`).textContent()).toBe("");
    });
  });

  describe("when the user presses Shift+Tab in the text input", () => {
    it("then focus reaches the microphone", async () => {
      const { page } = await openPage();
      await page.locator(`#${ids.textInput}`).focus();

      await page.keyboard.press("Shift+Tab");

      expect(await page.evaluate("document.activeElement.id")).toBe(ids.microphone);
    });
  });

  describe("when the call ends in the middle of a sentence and the user starts the next one", () => {
    it("then the new call listens, and its first words get a line of their own", async () => {
      const { page, server: started } = await openPage();
      await hear(page, "create a", "interim");
      await page.locator(`#${ids.endCall}`).click();
      await until(() => started.crmCalls[0]?.closed === true);

      await page.locator(`#${ids.startCall}`).click();
      await page.locator(`#${ids.interrupt}:enabled`).waitFor();
      await hear(page, "Create a contact", "final");

      await until(
        () => started.agents[1]?.received.includes("user_text:Create a contact") === true,
      );
      expect(await userWords(page)).toEqual(["Create a contact"]);
    });
  });

  describe.each([
    {
      title: "the user presses End call",
      end: (page: Page) => page.locator(`#${ids.endCall}`).click(),
    },
    {
      title: "the server ends the call",
      end: async () => {
        server?.agents[0]?.context.requestEnd("error");
      },
    },
  ])("when $title", ({ end }) => {
    it("then recognition stops, is not started again, and the microphone is off", async () => {
      const { page } = await openPage();

      await end(page);

      await page.locator(`#${ids.startCall}:enabled`).waitFor();
      await pageUntil(page, "window.recognitionStandIn.state.running === false");
      await new Promise((resolve) => {
        setTimeout(resolve, 400);
      });
      expect(await recognizer(page)).toMatchObject({ starts: 1, running: false });
      expect(await microphone(page).isDisabled()).toBe(true);
    });
  });
});

describe("Given a browser in which the user refuses the microphone", () => {
  describe("when the call starts", () => {
    it("then the microphone shows as off with the reason, recognition is not retried, and typing works", async () => {
      const { page, server: started } = await openPage(
        `${RECOGNITION_STAND_IN} window.recognitionStandIn.block();`,
      );

      await page.locator(`#${ids.microphoneReason}:not(:empty)`).waitFor();

      expect(await page.locator(`#${ids.microphoneReason}`).textContent()).toBe(MICROPHONE.blocked);
      expect(await microphone(page).getAttribute("aria-pressed")).toBe("false");
      await new Promise((resolve) => {
        setTimeout(resolve, 500);
      });
      expect((await recognizer(page)).starts).toBe(1);
      expect(await received(page, started)).toEqual([]);
    });
  });

  describe("when the user then allows the microphone and presses the Microphone button", () => {
    it("then recognition runs, the microphone shows as on and the reason is gone", async () => {
      const { page } = await openPage(`${RECOGNITION_STAND_IN} window.recognitionStandIn.block();`);
      await page.locator(`#${ids.microphoneReason}:not(:empty)`).waitFor();
      await page.evaluate("window.recognitionStandIn.state.blocked = false");
      expect(await microphone(page).isEnabled()).toBe(true);

      await microphone(page).click();

      expect(await recognizer(page)).toMatchObject({ starts: 2, running: true });
      expect(await microphone(page).getAttribute("aria-pressed")).toBe("true");
      expect(await page.locator(`#${ids.microphoneReason}`).textContent()).toBe("");
    });
  });
});

describe("Given a browser without speech recognition", () => {
  describe("when no call has started", () => {
    it("then the reason already stands beside the microphone", async () => {
      const { page } = await openPage(NO_SPEECH_RECOGNITION, false);

      expect(await page.locator(`#${ids.microphoneReason}`).textContent()).not.toBe("");
    });
  });

  describe("when the call starts", () => {
    it("then the microphone is disabled with a visible reason, and the text input works", async () => {
      const { page, server: started } = await openPage(NO_SPEECH_RECOGNITION);

      expect(await microphone(page).isDisabled()).toBe(true);
      expect(await page.locator(`#${ids.microphoneReason}`).isVisible()).toBe(true);
      expect(await page.locator(`#${ids.microphoneReason}`).textContent()).not.toBe("");
      await page.locator(`#${ids.textInput}`).fill("Create a contact");
      await page.locator(`#${ids.textInput}`).press("Enter");
      await until(
        () => started.agents[0]?.received.includes("user_text:Create a contact") === true,
      );
    });
  });
});
