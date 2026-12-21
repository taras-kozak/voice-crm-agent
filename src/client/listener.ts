// The browser's speech recognition, kept running for the length of a call. The browser ends
// a run after a silence; the listener starts the next one.

/** The part of the browser's recognizer this page uses. The DOM typings do not have it yet. */
interface Recognition {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: SpeechRecognitionEvent) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEvent) => void) | null;
  onend: (() => void) | null;
  start(): void;
  abort(): void;
}

type RecognitionConstructor = new () => Recognition;

/** Why recognition is off and will not come back by itself. */
export type ListenerFailure = "blocked" | "no_microphone" | "failing";

export interface ListenerEvents {
  /** Words the recognizer may still change. */
  interim(text: string): void;
  final(text: string): void;
  /** A run ended: words that were shown and never became final are gone. */
  runEnded(): void;
  failed(reason: ListenerFailure): void;
}

/** A run that ends this soon after its start did not listen at all. */
const QUICK_END_MS = 1000;
/** After this many such runs in a row the listener gives up. */
const MAX_QUICK_ENDS = 3;
const RETRY_AFTER_MS = 300;

/** Chrome and Edge still name it with a prefix. Undefined in a browser without recognition. */
export function recognitionOf(scope: object): RecognitionConstructor | undefined {
  const holder = scope as {
    SpeechRecognition?: RecognitionConstructor;
    webkitSpeechRecognition?: RecognitionConstructor;
  };
  return holder.SpeechRecognition ?? holder.webkitSpeechRecognition;
}

export class Listener {
  private readonly Recognition: RecognitionConstructor;
  private readonly events: ListenerEvents;
  private recognition: Recognition | undefined;
  private wanted = false;
  private startedAt = 0;
  private quickEnds = 0;
  private retry: ReturnType<typeof setTimeout> | undefined;

  constructor(Recognition: RecognitionConstructor, events: ListenerEvents) {
    this.Recognition = Recognition;
    this.events = events;
  }

  /** True from `start` until `stop` or a failure. */
  get on(): boolean {
    return this.wanted;
  }

  start(): void {
    if (this.wanted) {
      return;
    }
    this.wanted = true;
    this.quickEnds = 0;
    this.run();
  }

  /** Stops listening and releases the microphone. */
  stop(): void {
    this.wanted = false;
    clearTimeout(this.retry);
    const recognition = this.recognition;
    this.recognition = undefined;
    recognition?.abort();
  }

  private run(): void {
    const recognition = new this.Recognition();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = "en-US";
    recognition.onresult = (event) => {
      if (this.recognition === recognition) {
        this.results(event);
      }
    };
    recognition.onerror = (event) => {
      if (this.recognition !== recognition) {
        return;
      }
      if (event.error === "not-allowed" || event.error === "service-not-allowed") {
        this.fail("blocked");
      } else if (event.error === "audio-capture") {
        this.fail("no_microphone");
      }
      // Anything else ("no-speech", "network", "aborted") ends the run; `onend` decides.
    };
    recognition.onend = () => {
      if (this.recognition === recognition) {
        this.ended();
      }
    };
    this.recognition = recognition;
    this.startedAt = performance.now();
    try {
      recognition.start();
    } catch {
      this.fail("failing");
    }
  }

  private ended(): void {
    this.recognition = undefined;
    this.events.runEnded();
    if (!this.wanted) {
      return;
    }
    if (performance.now() - this.startedAt >= QUICK_END_MS) {
      this.quickEnds = 0;
      this.run();
      return;
    }
    this.quickEnds += 1;
    if (this.quickEnds >= MAX_QUICK_ENDS) {
      this.fail("failing");
      return;
    }
    this.retry = setTimeout(() => {
      if (this.wanted) {
        this.run();
      }
    }, RETRY_AFTER_MS);
  }

  private fail(reason: ListenerFailure): void {
    this.stop();
    this.events.runEnded();
    this.events.failed(reason);
  }

  private results(event: SpeechRecognitionEvent): void {
    const interim: string[] = [];
    for (let index = event.resultIndex; index < event.results.length; index += 1) {
      const result = event.results[index];
      const text = result?.[0]?.transcript.trim() ?? "";
      if (text === "") {
        continue;
      }
      if (result?.isFinal === true) {
        this.events.final(text);
      } else {
        interim.push(text);
      }
    }
    if (interim.length > 0) {
      this.events.interim(interim.join(" "));
    }
  }
}
