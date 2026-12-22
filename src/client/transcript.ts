// The conversation as lines of text. Everything is inserted with `textContent`: account names
// and other CRM text are written by strangers and must never become markup.

export type LineRole = "user" | "agent" | "action" | "system";

/** Colour and side tell the speakers apart on screen; a screen reader hears these words. */
const SPEAKERS: Partial<Record<LineRole, string>> = { user: "You: ", agent: "Agent: " };

export interface TranscriptLine {
  setText(text: string): void;
  /** Keeps only the part that was spoken and marks the line as interrupted. */
  cutOff(spoken: string): void;
  /** For a line that shows words still being recognized. */
  setPending(pending: boolean): void;
  remove(): void;
}

export class Transcript {
  private readonly list: HTMLElement;

  constructor(list: HTMLElement) {
    this.list = list;
  }

  /** A new call starts with an empty transcript. */
  clear(): void {
    this.list.replaceChildren();
  }

  add(role: LineRole, text: string): TranscriptLine {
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
    this.list.append(item);
    this.list.scrollTop = this.list.scrollHeight;
    return {
      setText: (next) => {
        words.textContent = next;
      },
      cutOff: (spoken) => {
        words.textContent = spoken === "" ? "…" : `${spoken}…`;
        item.classList.add("interrupted");
      },
      setPending: (pending) => {
        item.classList.toggle("hearing", pending);
      },
      remove: () => {
        item.remove();
      },
    };
  }
}
