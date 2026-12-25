// The conversation as lines of text. Everything is inserted with `textContent`: account names
// and other CRM text are written by strangers and must never become markup.

export type LineRole = "user" | "agent" | "action" | "system";

/** Colour and side tell the speakers apart on screen; a screen reader hears these words. */
const SPEAKERS: Partial<Record<LineRole, string>> = { user: "You: ", agent: "Agent: " };

export interface TranscriptLine {
  setText(text: string): void;
  /** Keeps only the part that was spoken and marks the line as interrupted. */
  cutOff(spoken: string): void;
  /** While words are still being recognized, the line changes and a screen reader leaves it out. */
  setPending(pending: boolean): void;
  /** Lets a screen reader read the line now, unless it was announced when it was added. */
  announce(): void;
  remove(): void;
}

function lineElements(role: LineRole, text: string): { item: HTMLElement; words: HTMLElement } {
  const item = document.createElement("li");
  item.className = role;
  const speaker = SPEAKERS[role];
  if (speaker !== undefined) {
    const label = document.createElement("span");
    label.className = "visually-hidden";
    label.textContent = speaker;
    item.append(label);
  }
  const words = document.createElement("span");
  words.textContent = text;
  item.append(words);
  return { item, words };
}

export class Transcript {
  /** What scrolls, and the log a screen reader may read new lines from. */
  private readonly panel: HTMLElement;
  private readonly list: HTMLElement;
  private announces = true;

  constructor(panel: HTMLElement, list: HTMLElement) {
    this.panel = panel;
    this.list = list;
  }

  /**
   * Whether a screen reader reads each new line aloud. While the agent speaks its sentences, that
   * would be a second voice saying the same.
   */
  announceLines(isOn: boolean): void {
    this.announces = isOn;
    this.panel.setAttribute("aria-live", isOn ? "polite" : "off");
  }

  /** A new call starts with an empty transcript. */
  clear(): void {
    this.list.replaceChildren();
  }

  add(role: LineRole, text: string): TranscriptLine {
    let { item, words } = lineElements(role, text);
    let wasAnnounced = this.announces;
    // Only an added line is read aloud, so the words come as a new one in its place.
    const addAgain = () => {
      const again = lineElements(role, words.textContent);
      item.replaceWith(again.item);
      ({ item, words } = again);
      wasAnnounced = this.announces;
    };
    this.list.append(item);
    this.panel.scrollTop = this.panel.scrollHeight;
    return {
      setText: (next) => {
        words.textContent = next;
      },
      cutOff: (spoken) => {
        words.textContent = spoken === "" ? "…" : `${spoken}…`;
        item.classList.add("interrupted");
      },
      setPending: (pending) => {
        if (pending) {
          item.classList.add("hearing");
          item.setAttribute("aria-live", "off");
          return;
        }
        addAgain();
      },
      announce: () => {
        if (!wasAnnounced) {
          addAgain();
        }
      },
      remove: () => {
        item.remove();
      },
    };
  }
}
