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
  /** Listens to the track instead of the microphone; a browser that cannot ignores it. */
  start(track?: MediaStreamTrack): void;
  abort(): void;
}

type RecognitionConstructor = new () => Recognition;

/** Why recognition is off and will not come back by itself. */
export type ListenerFailure = "blocked" | "no_microphone" | "failing";

/**
 * `heardAt` is when the first of the words was heard; a final result can come seconds later. It is
 * not known for words that were final from the start.
 */
export interface ListenerEvents {
  /** Comes with every result: all the words that may still change, or "" when none are left. */
  interim(text: string, heardAt: number): void;
  final(text: string, heardAt: number | undefined): void;
  /** A run ended: words that were shown and never became final are gone. */
  runEnded(): void;
  failed(reason: ListenerFailure): void;
  /** A run began: from now on words are heard. */
  listening(): void;
}

/** Where the recognizer listens instead of opening the microphone itself. */
export interface SoundSource {
  /** Opens it; never rejects. */
  start(): Promise<void>;
  /** Undefined when it could not be opened. */
  readonly track: MediaStreamTrack | undefined;
}

/** A run that ends this soon after its start did not listen at all. */
const QUICK_END_MS = 1000;
/** After this many runs in a row that failed and heard nothing the listener gives up. */
const MAX_FAILED_RUNS = 3;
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
  private readonly source: SoundSource | undefined;
  /** Counts starts and stops: a source that opens after a stop starts nothing. */
  private session = 0;
  private recognition: Recognition | undefined;
  private wanted = false;
  /** Another track is being opened: no run begins before it is there. */
  private sourceOpening = false;
  private startedAt = 0;
  private failedRuns = 0;
  /** This run lost the recognition service, which can take longer than a quick end. */
  private lostService = false;
  /** This run brought a result: however it ends, recognition works. */
  private heard = false;
  /** The words of each result of this run, and when it first held one. */
  private firstHeard = new Map<number, { text: string; at: number }>();
  private retry: ReturnType<typeof setTimeout> | undefined;

  constructor(Recognition: RecognitionConstructor, events: ListenerEvents, source?: SoundSource) {
    this.Recognition = Recognition;
    this.events = events;
    this.source = source;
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
    this.failedRuns = 0;
    this.session += 1;
    if (this.source === undefined) {
      this.run();
      return;
    }
    const { session } = this;
    this.source
      .start()
      .then(() => {
        if (session === this.session) {
          this.run();
        }
      })
      .catch(() => undefined);
  }

  /**
   * The track has ended and another one is being opened. The run may still bring the words it heard;
   * the next one waits for `sourceChanged`.
   */
  sourceLost(): void {
    this.sourceOpening = true;
    clearTimeout(this.retry);
  }

  /** Listens to the source as it is now, after `sourceLost`. */
  sourceChanged(): void {
    this.sourceOpening = false;
    if (!this.wanted) {
      return;
    }
    // What failed on the old track says nothing about this one.
    this.failedRuns = 0;
    if (this.recognition !== undefined) {
      this.recognition.abort();
      this.recognition = undefined;
      this.events.runEnded();
    }
    this.run();
  }

  /** The network is back: the runs that failed without it say nothing about the next ones. */
  networkBack(): void {
    this.failedRuns = 0;
  }

  /** Stops listening and releases the microphone. */
  stop(): void {
    this.wanted = false;
    this.sourceOpening = false;
    this.session += 1;
    clearTimeout(this.retry);
    const recognition = this.recognition;
    this.recognition = undefined;
    recognition?.abort();
  }

  private run(): void {
    const track = this.source?.track;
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
      } else if (event.error === "audio-capture" && track === undefined) {
        this.fail("no_microphone");
      } else if (event.error === "network" || event.error === "audio-capture") {
        // Without a sound from its track a run can also last longer than a quick end.
        this.lostService = true;
      }
      // Anything else ("no-speech", "aborted") ends the run; `onend` decides. So does the loss of a
      // track: the next run takes the one that replaces it, or opens the microphone itself.
    };
    recognition.onend = () => {
      if (this.recognition === recognition) {
        this.ended();
      }
    };
    this.recognition = recognition;
    this.startedAt = performance.now();
    this.lostService = false;
    this.heard = false;
    this.firstHeard = new Map();
    try {
      if (track === undefined) {
        recognition.start();
      } else {
        recognition.start(track);
      }
    } catch {
      this.fail("failing");
      return;
    }
    this.events.listening();
  }

  private ended(): void {
    this.recognition = undefined;
    this.events.runEnded();
    if (!this.wanted || this.sourceOpening) {
      return;
    }
    if (!this.lostService && performance.now() - this.startedAt >= QUICK_END_MS) {
      this.failedRuns = 0;
      this.run();
      return;
    }
    this.failedRuns = this.heard ? 0 : this.failedRuns + 1;
    if (this.failedRuns >= MAX_FAILED_RUNS) {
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

  /** `resultIndex` is the first result that changed: earlier ones may still be interim. */
  private results(event: SpeechRecognitionEvent): void {
    this.heard = true;
    const now = performance.now();
    const interim: string[] = [];
    let interimSince = now;
    /** The browser can end the first part of a result and move the rest to the next place. */
    let moved: { rest: string; at: number } | undefined;
    for (const [index, result] of [...event.results].entries()) {
      const text = result[0]?.transcript.trim() ?? "";
      if (text === "") {
        this.firstHeard.delete(index);
        continue;
      }
      const before = this.firstHeard.get(index);
      const knownAt = before?.at ?? (moved?.rest === wordAt(text, 0) ? moved?.at : undefined);
      const rest = before && wordAt(before.text, text.split(/\s+/).length);
      moved = before !== undefined && rest !== undefined ? { rest, at: before.at } : undefined;
      if (knownAt !== undefined || !result.isFinal) {
        this.firstHeard.set(index, { text, at: knownAt ?? now });
      }
      if (!result.isFinal) {
        interim.push(text);
        interimSince = Math.min(interimSince, knownAt ?? now);
      } else if (index >= event.resultIndex) {
        this.events.final(text, knownAt);
      }
    }
    // The browser can merge results: the next one at this place is new.
    for (const index of this.firstHeard.keys()) {
      if (index >= event.results.length) {
        this.firstHeard.delete(index);
      }
    }
    this.events.interim(interim.join(" "), interimSince);
  }
}

function wordAt(text: string, index: number): string | undefined {
  return text.toLowerCase().split(/\s+/)[index];
}
