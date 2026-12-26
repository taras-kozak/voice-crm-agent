import type { Model } from "../../src/server/agent/model.ts";

/** Counts the requests, the tokens and the save_contact calls of every model the check hands out. */
export class Usage {
  requests = 0;
  tokens = 0;
  /** How many times the model has called save_contact, whatever came of it. */
  saveAttempts = 0;

  counted(model: Model): Model {
    return {
      request: (messages) => {
        const request = model.request(messages);
        this.requests += 1;
        request.reply.then(
          (reply) => {
            this.tokens += reply.tokens;
            if (reply.stopReason === "tool_use") {
              this.saveAttempts += reply.content.filter(
                (block) => block.type === "tool_use" && block["name"] === "save_contact",
              ).length;
            }
          },
          () => {
            // A failed request still used tokens before it stopped.
            this.tokens += request.tokensSoFar();
          },
        );
        return request;
      },
    };
  }
}
