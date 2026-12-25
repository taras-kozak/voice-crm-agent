import axe from "axe-core";
import type { Page } from "playwright";
import { describe, expect, it } from "vitest";

import { pageLocators as ids } from "../client/locators.ts";
import { ENDINGS, MICROPHONE } from "../client/messages.ts";
import { until, type TestServer } from "../server/testing/harness.ts";
import {
  agentSaid,
  agentSpeaks,
  HEARING,
  hear,
  NEXT_SENTENCE,
  openPage,
  pageUntil,
  QUESTION,
  SENTENCE,
  setUpCalls,
  SLOW_TEST_MS,
  userLines,
  userTexts,
  userWords,
} from "./recognized-call.ts";
import { NO_SPEECH_SYNTHESIS, RECOGNITION_STAND_IN } from "./speech-stand-in.ts";

/** WCAG 2.0, 2.1 and 2.2, levels A and AA. No rule of axe is only for 2.2 A, so it has no tag. */
const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
/** What WCAG asks of a focus ring and of the edge of a field. */
const LEAST_CONTRAST = 3;
/** In pixels. The browser's own ring is thinner, so it does not pass for the page's. */
const LEAST_RING_WIDTH = 2;
const STEP = "Filled the first name";
const USER_WORDS = "Create a contact called Anna Kovalenko";

/** A browser that hears the user but cannot speak. */
const WITHOUT_VOICE = `${RECOGNITION_STAND_IN}${NO_SPEECH_SYNTHESIS}`;

setUpCalls();

/** Through `evaluate`, which the page's policy does not stop: a script element would be refused. */
async function loadAxe(page: Page): Promise<void> {
  await page.evaluate(axe.source);
}

/** The rules the page breaks, each with the element that breaks it. */
async function faults(page: Page): Promise<string[]> {
  await loadAxe(page);
  const options = { runOnly: { type: "tag", values: WCAG_TAGS } };
  const { incomplete, passes, violations } = JSON.parse(
    await page.evaluate(`axe.run(${JSON.stringify(options)}).then(JSON.stringify)`),
  ) as axe.AxeResults;
  // An empty list proves something only if the text was measured.
  expect(passes.map((rule) => rule.id)).toContain("color-contrast");
  expect(incomplete.map((rule) => rule.id)).not.toContain("color-contrast");
  return violations.flatMap((rule) =>
    rule.nodes.map((node) => `${rule.id}: ${node.html}\n${node.failureSummary ?? ""}`),
  );
}

/**
 * An expression for the contrast between a colour of `element` and what is painted behind the
 * element: the nearest background among its ancestors.
 */
function contrastWithBehind(colour: "borderTopColor" | "outlineColor"): string {
  return `(() => {
    const { Color, getContrast } = axe.commons.color;
    const parse = (text) => {
      const parsed = new Color();
      parsed.parseString(text);
      return parsed;
    };
    let behind = element.parentElement;
    while (behind !== null && parse(getComputedStyle(behind).backgroundColor).alpha === 0) {
      behind = behind.parentElement;
    }
    const background = behind === null ? "rgb(255, 255, 255)" : getComputedStyle(behind).backgroundColor;
    return getContrast(parse(background), parse(getComputedStyle(element).${colour}));
  })()`;
}

async function edgeContrast(page: Page, id: string): Promise<number> {
  await loadAxe(page);
  return page.evaluate(
    `(() => {
      const element = document.getElementById(${JSON.stringify(id)});
      const { borderTopStyle, borderTopWidth } = getComputedStyle(element);
      const drawn = borderTopStyle !== "none" && parseFloat(borderTopWidth) > 0;
      return drawn ? ${contrastWithBehind("borderTopColor")} : 0;
    })()`,
  );
}

interface Stop {
  /** The control's id, or its text when it has none. */
  control: string;
  /** Zero when no ring is drawn, or only the browser's thin one. */
  contrast: number;
}

/** Presses Tab this many times and measures the ring at each stop. */
async function ringsAfterTab(page: Page, presses: number): Promise<Stop[]> {
  await loadAxe(page);
  const stops: Stop[] = [];
  for (let press = 0; press < presses; press += 1) {
    await page.keyboard.press("Tab");
    const stop = await page.evaluate<string>(
      `(() => {
        const element = document.activeElement;
        const { outlineStyle, outlineWidth } = getComputedStyle(element);
        const drawn = outlineStyle !== "none" && parseFloat(outlineWidth) >= ${LEAST_RING_WIDTH};
        return JSON.stringify({
          control: element.id || element.textContent.trim(),
          contrast: drawn ? ${contrastWithBehind("outlineColor")} : 0,
        });
      })()`,
    );
    stops.push(JSON.parse(stop) as Stop);
  }
  return stops;
}

function tooFaint(stops: Stop[]): Stop[] {
  return stops.filter((stop) => !(stop.contrast >= LEAST_CONTRAST));
}

function lines(page: Page, kind: string) {
  return page.locator(`#${ids.transcript} li.${kind}`);
}

/** What every line says, in order, without the speaker's name. */
function lineTexts(page: Page): Promise<string[]> {
  return page.locator(`#${ids.transcript} li > span:last-child`).allTextContents();
}

/**
 * Collects what a screen reader reads aloud from the transcript, by the rules of ARIA: an added
 * element, or a changed text where the log asks for that, unless the closest `aria-live` is "off".
 */
async function listenToTranscript(page: Page): Promise<void> {
  await page.evaluate(
    `(() => {
      const log = document.getElementById(${JSON.stringify(ids.transcript)});
      window.announced = [];
      new MutationObserver((changes) => {
        const relevant = log.getAttribute("aria-relevant") ?? "additions text";
        for (const { type, target, addedNodes } of changes) {
          const element = target.nodeType === Node.ELEMENT_NODE ? target : target.parentElement;
          const added = [...addedNodes].filter((node) => node.nodeType === Node.ELEMENT_NODE);
          const isText = type === "characterData" || added.length < addedNodes.length;
          for (const node of isText && relevant.includes("text") ? [...added, element] : added) {
            if (node.closest("[aria-live]")?.getAttribute("aria-live") === "off") continue;
            // A line that was taken out again has no log around it, and nobody hears it.
            if (log.contains(node)) window.announced.push(node.textContent);
          }
        }
      }).observe(log, { childList: true, characterData: true, subtree: true });
    })()`,
  );
}

async function announced(page: Page): Promise<string[]> {
  return JSON.parse(await page.evaluate("JSON.stringify(window.announced)")) as string[];
}

/** The browser takes a sentence and never starts it. The test's clock runs the page from here. */
async function sentenceHangs(page: Page, server: TestServer): Promise<void> {
  await page.clock.install();
  await page.evaluate('window.speechStandIn.loseVoice("hangs")');
  server.agents[0]?.context.port.say("s1", QUESTION);
  await pageUntil(page, "window.speechStandIn.speaking() !== null");
}

/** A call whose transcript holds a line of every kind a running call can show. */
async function callWithEveryLine(): Promise<{ page: Page; server: TestServer }> {
  const { page, server } = await openPage();
  await agentSaid(server, "s1", QUESTION);
  await hear(page, USER_WORDS, "final");
  await until(() => userTexts(server).includes(USER_WORDS));
  server.agents[0]?.context.port.action(STEP);
  await agentSpeaks(page, server, "s2", NEXT_SENTENCE);
  await page.locator(`#${ids.interrupt}`).click();
  await hear(page, "her email", "interim");
  for (const kind of ["agent", "user", "action", "interrupted", HEARING]) {
    await lines(page, kind).first().waitFor();
  }
  return { page, server };
}

describe("Given the page before a call", () => {
  describe("when it is checked against WCAG 2.2 A and AA", () => {
    it("then no fault is found", async () => {
      const { page } = await openPage(RECOGNITION_STAND_IN, false);

      expect(await faults(page)).toEqual([]);
    });
  });

  describe("when the key panel is open", () => {
    it("then no fault is found", async () => {
      const { page } = await openPage(RECOGNITION_STAND_IN, false);

      await page.locator(`#${ids.ownKeyToggle}`).click();
      await page.locator(`#${ids.key}`).waitFor();

      expect(await faults(page)).toEqual([]);
    });

    it("then the edge of the key field stands out from the page behind it", async () => {
      const { page } = await openPage(RECOGNITION_STAND_IN, false);

      await page.locator(`#${ids.ownKeyToggle}`).click();
      await page.locator(`#${ids.key}`).waitFor();

      expect(await edgeContrast(page, ids.key)).toBeGreaterThanOrEqual(LEAST_CONTRAST);
    });
  });

  describe("when the user moves through it with Tab", () => {
    it("then a ring that stands out shows each control", async () => {
      const { page } = await openPage(RECOGNITION_STAND_IN, false);
      await page.locator(`#${ids.ownKeyToggle}`).click();
      await page.locator(`#${ids.key}`).waitFor();
      // Back to the first control: opening the panel moved the focus into its field.
      await page.locator(`#${ids.startCall}`).focus();
      await page.keyboard.press("Shift+Tab");

      const stops = await ringsAfterTab(page, 5);

      const reached = stops.map((stop) => stop.control);
      expect(reached).toEqual([
        ids.startCall,
        ids.ownKeyToggle,
        expect.any(String),
        ids.key,
        ids.transcript,
      ]);
      expect(tooFaint(stops)).toEqual([]);
    });
  });
});

describe("Given a call with lines of every kind in its transcript", () => {
  describe("when the page is checked against WCAG 2.2 A and AA", () => {
    it(
      "then no fault is found",
      async () => {
        const { page } = await callWithEveryLine();

        expect(await faults(page)).toEqual([]);
        // The words were still being recognized while the check ran.
        expect(await lines(page, HEARING).count()).toBe(1);
      },
      SLOW_TEST_MS,
    );
  });

  describe("when the server ends the call and a system line says why", () => {
    it(
      "then no fault is found",
      async () => {
        const { page, server } = await callWithEveryLine();

        server.crmCalls[0]?.crash();
        await lines(page, "system").waitFor();

        expect(await faults(page)).toEqual([]);
      },
      SLOW_TEST_MS,
    );
  });
});

describe("Given a call that waits for the user", () => {
  describe("when the user looks for the text field", () => {
    it("then its edge stands out from the page behind it", async () => {
      const { page } = await openPage();

      expect(await page.locator(`#${ids.textInput}`).isEnabled()).toBe(true);
      expect(await edgeContrast(page, ids.textInput)).toBeGreaterThanOrEqual(LEAST_CONTRAST);
    });
  });

  describe("when the user moves through the controls with Tab", () => {
    it("then a ring that stands out shows each control", async () => {
      const { page } = await openPage();
      await page.locator(`#${ids.microphone}`).focus();

      const stops = await ringsAfterTab(page, 4);

      const reached = stops.map((stop) => stop.control);
      expect(reached).toEqual([ids.textInput, ids.sendText, ids.interrupt, ids.endCall]);
      expect(tooFaint(stops)).toEqual([]);
    });
  });
});

describe("Given a screen reader in a browser that speaks the agent's sentences", () => {
  describe("when the agent speaks, the user answers and the agent acts", () => {
    it("then no line is read over the voice, and every line stands in the transcript", async () => {
      const { page, server } = await openPage();
      await listenToTranscript(page);

      await agentSaid(server, "s1", QUESTION);
      await hear(page, USER_WORDS, "final");
      await until(() => userTexts(server).includes(USER_WORDS));
      server.agents[0]?.context.port.action(STEP);
      await lines(page, "action").waitFor();
      await agentSaid(server, "s2", NEXT_SENTENCE);

      expect(await lineTexts(page)).toEqual([QUESTION, USER_WORDS, STEP, NEXT_SENTENCE]);
      expect(await announced(page)).toEqual([]);
    });
  });

  describe("when the voice fails in the middle of the call and later comes back", () => {
    it("then lines are read from the failed sentence on, until a sentence is spoken again", async () => {
      const { page, server } = await openPage();
      const [whileFailed, whenBack, afterwards] = ["Filled the email", "It works again.", "Saved"];
      await listenToTranscript(page);
      await agentSaid(server, "s1", SENTENCE);

      await page.evaluate('window.speechStandIn.loseVoice("fails")');
      await agentSaid(server, "s2", QUESTION);
      server.agents[0]?.context.port.action(whileFailed);
      await lines(page, "action").waitFor();
      const readWhileFailed = await announced(page);
      await page.evaluate("window.speechStandIn.loseVoice(null)");
      // The page cannot know yet that this one will be heard.
      await agentSaid(server, "s3", whenBack);
      const readUntilBack = await announced(page);
      server.agents[0]?.context.port.action(afterwards);
      await lines(page, "action").nth(1).waitFor();

      expect(readWhileFailed).toEqual([expect.stringContaining(QUESTION), whileFailed]);
      expect(readUntilBack).toEqual([...readWhileFailed, expect.stringContaining(whenBack)]);
      expect(await announced(page)).toEqual(readUntilBack);
      expect(await lineTexts(page)).toEqual([
        SENTENCE,
        QUESTION,
        whileFailed,
        whenBack,
        afterwards,
      ]);
    });
  });

  describe("when the voice fails while another sentence waits behind the spoken one", () => {
    it("then each sentence nobody heard is read once", async () => {
      const { page, server } = await openPage();
      await listenToTranscript(page);
      await agentSpeaks(page, server, "s1", SENTENCE);
      server.agents[0]?.context.port.say("s2", QUESTION);
      server.agents[0]?.context.port.say("s3", NEXT_SENTENCE);
      await lines(page, "agent").nth(2).waitFor();

      await page.evaluate('window.speechStandIn.loseVoice("fails")');
      await page.evaluate("window.speechStandIn.finish()");
      await until(() => server.agents[0]?.received.includes("speech_done:s3:true") === true);

      expect(await announced(page)).toEqual([
        expect.stringContaining(QUESTION),
        expect.stringContaining(NEXT_SENTENCE),
      ]);
      expect(await lineTexts(page)).toEqual([SENTENCE, QUESTION, NEXT_SENTENCE]);
    });
  });

  describe("when the voice breaks off in the middle of a sentence", () => {
    it("then the sentence and the next line are read", async () => {
      const { page, server } = await openPage();
      await listenToTranscript(page);
      await agentSpeaks(page, server, "s1", SENTENCE);
      await page.evaluate(`window.speechStandIn.boundary(${SENTENCE.indexOf("Anna")})`);

      await page.evaluate("window.speechStandIn.fail()");
      server.agents[0]?.context.port.action(STEP);
      await lines(page, "action").waitFor();

      expect(await announced(page)).toEqual([expect.stringContaining(SENTENCE), STEP]);
    });
  });

  describe("when the voice hangs and the page gives up on it", () => {
    it("then the sentence is read, and the action that came during the silence", async () => {
      const { page, server } = await openPage();
      await listenToTranscript(page);
      await sentenceHangs(page, server);
      server.agents[0]?.context.port.action(STEP);
      await lines(page, "action").waitFor();

      // Longer than the page waits for a sentence of this length.
      await page.clock.fastForward(20_000);
      await until(() => server.agents[0]?.received.includes("speech_done:s1:true") === true);

      expect(await announced(page)).toEqual([expect.stringContaining(QUESTION), STEP]);
    });
  });

  describe("when the voice hangs and the user types into the silence", () => {
    it("then what came meanwhile and what follows is read, without the sentence they stopped", async () => {
      const { page, server } = await openPage();
      await listenToTranscript(page);
      await sentenceHangs(page, server);
      server.agents[0]?.context.port.action(STEP);
      await lines(page, "action").waitFor();
      // Longer than a slow voice takes to start, shorter than the page's own limit.
      await page.clock.fastForward(5000);

      await page.locator(`#${ids.textInput}`).fill(USER_WORDS);
      await page.locator(`#${ids.textInput}`).press("Enter");
      await until(() => userTexts(server).includes(USER_WORDS));
      server.agents[0]?.context.port.say("s2", NEXT_SENTENCE);
      await lines(page, "agent").nth(1).waitFor();

      expect(await announced(page)).toEqual([
        STEP,
        expect.stringContaining(USER_WORDS),
        expect.stringContaining(NEXT_SENTENCE),
      ]);
    });
  });

  describe("when the user interrupts a sentence the voice is only about to start", () => {
    it("then the voice is not taken for a failed one", async () => {
      const { page, server } = await openPage();
      await listenToTranscript(page);
      await sentenceHangs(page, server);

      await page.locator(`#${ids.interrupt}`).click();
      await lines(page, "interrupted").waitFor();
      server.agents[0]?.context.port.action(STEP);
      await lines(page, "action").waitFor();

      expect(await announced(page)).toEqual([]);
    });
  });

  describe.each([
    { title: "is still being spoken", prepare: "window.speechStandIn.hold()" },
    { title: "never starts", prepare: 'window.speechStandIn.loseVoice("hangs")' },
  ])("when the server closes the call over a goodbye that $title", ({ prepare }) => {
    it("then the goodbye is read whole, and the sentence it replaced is not", async () => {
      const { page, server } = await openPage(RECOGNITION_STAND_IN, true, true, 500);
      await listenToTranscript(page);
      await agentSpeaks(page, server, "s1", SENTENCE);
      await page.evaluate(prepare);

      server.agents[0]?.context.requestEnd("idle");
      await lines(page, "system").waitFor();

      const [, goodbye] = await lineTexts(page);
      const read = await announced(page);
      expect(read).toContainEqual(expect.stringContaining(String(goodbye)));
      expect(read).not.toContainEqual(expect.stringContaining(SENTENCE));
    });
  });

  describe("when the user ends the call while a sentence is being spoken", () => {
    it("then nothing of it is read", async () => {
      const { page, server } = await openPage();
      await listenToTranscript(page);
      await agentSpeaks(page, server, "s1", SENTENCE);

      await page.locator(`#${ids.endCall}`).click();
      await lines(page, "system").waitFor();

      expect(await announced(page)).toEqual([]);
    });
  });

  describe("when a call follows one that ended with a failed voice", () => {
    it("then its lines are not read over the voice", async () => {
      const { page, server } = await openPage();
      await page.evaluate('window.speechStandIn.loseVoice("fails")');
      await agentSaid(server, "s1", QUESTION);
      await page.locator(`#${ids.endCall}`).click();
      await page.evaluate("window.speechStandIn.loseVoice(null)");
      await listenToTranscript(page);

      await page.locator(`#${ids.startCall}`).click();
      await page.locator(`#${ids.interrupt}:enabled`).waitFor();
      server.agents[1]?.context.port.say("s1", SENTENCE);
      await lines(page, "agent").filter({ hasText: SENTENCE }).waitFor();

      expect(await announced(page)).toEqual([]);
    });
  });

  describe("when the server ends the call", () => {
    it("then the call status, a status region, says why", async () => {
      const { page, server } = await openPage();
      await listenToTranscript(page);

      server.agents[0]?.context.requestEnd("idle");

      await page.getByRole("status").filter({ hasText: ENDINGS.idle }).waitFor();
      expect(await lineTexts(page)).toEqual([ENDINGS.idle]);
      expect(await announced(page)).toEqual([]);
    });
  });
});

describe("Given a screen reader in a browser without a voice", () => {
  describe("when the agent, the user and an action each add a line", () => {
    it("then each line is read once", async () => {
      const { page, server } = await openPage(WITHOUT_VOICE);
      await listenToTranscript(page);

      await agentSaid(server, "s1", QUESTION);
      await hear(page, USER_WORDS, "final");
      await until(() => userTexts(server).includes(USER_WORDS));
      server.agents[0]?.context.port.action(STEP);
      await lines(page, "action").waitFor();

      expect(await announced(page)).toEqual([
        expect.stringContaining(QUESTION),
        expect.stringContaining(USER_WORDS),
        STEP,
      ]);
    });
  });

  describe("when the recognizer changes its guess several times before the words are final", () => {
    it(
      "then only the final words are read, once, and they stand where the guesses stood",
      async () => {
        const { page, server } = await openPage(WITHOUT_VOICE);
        await agentSaid(server, "s1", QUESTION);
        await lines(page, "agent").waitFor();
        await listenToTranscript(page);

        for (const guess of ["create", "create a con", "create a contact"]) {
          await hear(page, guess, "interim");
          await userLines(page).filter({ hasText: guess }).waitFor();
        }
        server.agents[0]?.context.port.action(STEP);
        await lines(page, "action").waitFor();
        const whileGuessing = await announced(page);
        await hear(page, USER_WORDS, "final");
        await page.locator(`#${ids.transcript} li.user:not(.${HEARING})`).waitFor();

        expect(whileGuessing).toEqual([STEP]);
        expect(await userWords(page)).toEqual([USER_WORDS]);
        expect(await announced(page)).toEqual([STEP, await userLines(page).textContent()]);
        expect(await lineTexts(page)).toEqual([QUESTION, USER_WORDS, STEP]);
      },
      SLOW_TEST_MS,
    );
  });
});

describe("Given a screen reader that read a line because the voice had failed before it", () => {
  describe("when the voice is back for that line and the user interrupts it", () => {
    it("then the line, cut to its spoken part, is not read a second time", async () => {
      const { page, server } = await openPage();
      await page.evaluate('window.speechStandIn.loseVoice("fails")');
      await agentSaid(server, "s1", QUESTION);
      await page.evaluate("window.speechStandIn.loseVoice(null)");
      await listenToTranscript(page);
      await agentSpeaks(page, server, "s2", NEXT_SENTENCE);
      const whole = await lines(page, "agent").nth(1).textContent();

      await page.locator(`#${ids.interrupt}`).click();
      await lines(page, "interrupted").waitFor();

      expect(await announced(page)).toEqual([whole]);
    });
  });
});

describe("Given a transcript longer than its panel", () => {
  describe("when the user moves to it with Tab", () => {
    it("then a ring shows it, and the arrow keys scroll it", async () => {
      const { page, server } = await openPage();
      const count = 60;
      for (let line = 1; line <= count; line += 1) {
        server.agents[0]?.context.port.action(`Step ${line}`);
      }
      await lines(page, "action")
        .nth(count - 1)
        .waitFor();
      const scrolled = `document.getElementById(${JSON.stringify(ids.transcript)}).scrollTop`;
      const newest = await page.evaluate<number>(scrolled);
      expect(newest).toBeGreaterThan(0);
      // The status stands before the transcript and is no stop of Tab itself.
      await page.locator(`#${ids.callStatus}`).focus();

      const stops = await ringsAfterTab(page, 1);

      expect(stops.map((stop) => stop.control)).toEqual([ids.transcript]);
      expect(tooFaint(stops)).toEqual([]);
      await page.keyboard.press("ArrowUp");
      await pageUntil(page, `${scrolled} < ${newest}`);
      await page.keyboard.press("ArrowDown");
      await pageUntil(page, `${scrolled} >= ${newest}`);
    });
  });
});

describe("Given a call in which the user is typing", () => {
  describe("when the browser refuses the microphone", () => {
    it("then a status says so, and focus stays in the text field", async () => {
      const { page } = await openPage();
      await page.locator(`#${ids.textInput}`).pressSequentially("Anna");

      await page.evaluate('window.recognitionStandIn.fail("not-allowed")');

      await page.getByRole("status").filter({ hasText: MICROPHONE.blocked }).waitFor();
      expect(await page.evaluate("document.activeElement.id")).toBe(ids.textInput);
      expect(await page.locator(`#${ids.textInput}`).inputValue()).toBe("Anna");
    });
  });
});
