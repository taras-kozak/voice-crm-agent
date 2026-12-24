// The edge between the agent and the model. The loop sees a model as something that takes the
// conversation so far and returns one reply; the real ones are in `llm/`, and the tests pass in a
// scripted one.

/** A piece of a message. The loop reads `type` and little else; the files in `llm/` translate it. */
export type ContentBlock = Readonly<Record<string, unknown>> & { readonly type: string };

export interface HistoryMessage {
  readonly role: "user" | "assistant";
  readonly content: readonly ContentBlock[];
}

export interface ModelReply {
  /** `tool_use`, `end_turn`, or why the reply cannot be used. */
  stopReason: string;
  /** Every block of the reply, thinking included, to be sent back unchanged. */
  content: ContentBlock[];
  /** Tokens this request used, input and output, cached or not. */
  tokens: number;
}

export interface ModelRequest {
  reply: Promise<ModelReply>;
  /** Stops the request; `reply` then rejects. */
  abort(): void;
  /**
   * What this request counts for so far: the tokens the API reported or, when it was stopped before
   * any report, an estimate of what it sent. Such a request may be billed, though it never returns
   * a reply.
   */
  tokensSoFar(): number;
  /**
   * What made the user wait, for the log: new tries after a failed one, and thinking. Known for a
   * request that was stopped or failed too. The thinking is `undefined` until the API reported
   * it, which it does only with a piece of the reply.
   */
  effortSoFar(): {
    retries: number;
    thinkingTokens: number | undefined;
    /** Set when a slow request was sent a second time: whether the copy answered first. */
    copy?: "sent" | "answered";
    /** How urgently the API handled the copy, in its own word, once it reported that. */
    copyTier?: string;
  };
}

export interface Model {
  request(messages: readonly HistoryMessage[]): ModelRequest;
}

/** The model for a call, on the key the call runs on. */
export type ModelFor = (key: string) => Model;
