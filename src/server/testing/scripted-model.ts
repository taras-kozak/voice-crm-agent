// A model that answers each request from a list: the fake that stands where the Gemini API
// is. It records every request as it was sent, so a test can read the conversation the agent
// built.
import type {
  ContentBlock,
  HistoryMessage,
  Model,
  ModelReply,
  ModelRequest,
} from "../agent/model.ts";

let toolUseCount = 0;

/** A `tool_use` block of a reply. */
export function toolUse(name: string, input: unknown): ContentBlock {
  toolUseCount += 1;
  return { type: "tool_use", id: `call_${toolUseCount}`, name, input };
}

interface SaveOptions {
  /** What the model says of the user's latest message, taken by itself. */
  latest?: "agrees_or_asks_to_save" | "only_asks_a_question" | "does_something_else";
  say?: string;
}

/** The input of a `save_contact` that quotes the user, by default as an agreement. */
export function saveInput(
  quote: string,
  { latest = "agrees_or_asks_to_save", say = "I'm doing that now." }: SaveOptions = {},
): Record<string, string> {
  return { latest_message: latest, say, user_confirmation: quote };
}

/** A `save_contact` block of a reply. */
export function saveUse(quote: string, options?: SaveOptions): ContentBlock {
  return toolUse("save_contact", saveInput(quote, options));
}

/** A reply that asks for these tools. It opens with a block the loop does not read, as real replies do. */
export function calls(...uses: ContentBlock[]): ModelReply {
  const thinking = { type: "thinking", thinking: "", signature: `signature-${toolUseCount}` };
  return { stopReason: "tool_use", content: [thinking, ...uses], tokens: 100 };
}

/** A reply that ends the turn with this text. */
export function replies(text: string): ModelReply {
  return { stopReason: "end_turn", content: [{ type: "text", text }], tokens: 100 };
}

/** A reply the test releases itself, to act while the request is still open. */
export class HeldReply {
  readonly reply: ModelReply;
  /** What the API reports while the reply is still on its way: the input, already billed. */
  readonly tokensSoFar: number;
  private resolve: ((reply: ModelReply) => void) | undefined;

  constructor(reply: ModelReply, tokensSoFar = 0) {
    this.reply = reply;
    this.tokensSoFar = tokensSoFar;
  }

  /** Called by the model when the request for this step starts. */
  wait(): Promise<ModelReply> {
    return new Promise((resolve) => {
      this.resolve = resolve;
    });
  }

  release(): void {
    this.resolve?.(this.reply);
  }
}

type Step = ModelReply | HeldReply | Error;

export class ScriptedModel implements Model {
  /** The messages of every request, copied at the moment it was sent. */
  readonly requests: HistoryMessage[][] = [];
  /** When each request was sent, on the clock of `performance.now()`. */
  readonly requestedAt: number[] = [];
  /** How many requests the agent stopped before their reply. */
  aborted = 0;
  private readonly steps: Step[];

  constructor(...steps: Step[]) {
    this.steps = steps;
  }

  request(messages: readonly HistoryMessage[]): ModelRequest {
    this.requestedAt.push(performance.now());
    this.requests.push(structuredClone(messages) as HistoryMessage[]);
    const step = this.steps.shift() ?? new Error("The script has no reply left.");
    let stop: (error: Error) => void = () => undefined;
    const stopped = new Promise<never>((_resolve, reject) => {
      stop = reject;
    });
    const answer =
      step instanceof Error
        ? Promise.reject(step)
        : step instanceof HeldReply
          ? step.wait()
          : Promise.resolve(step);
    const reply = Promise.race([answer, stopped]);
    // The agent may stop listening to a request it aborted.
    reply.catch(() => undefined);
    return {
      reply,
      abort: () => {
        this.aborted += 1;
        stop(new Error("aborted"));
      },
      tokensSoFar: () => (step instanceof HeldReply ? step.tokensSoFar : 0),
      effortSoFar: () => ({ retries: 0, thinkingTokens: undefined }),
    };
  }
}
