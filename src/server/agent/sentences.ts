// What the agent says in the server's own words, when no reply of the model is spoken: the greeting,
// a failure, the end of the call. The sentences about a contact are in `read-back.ts`.
import type { EndReason } from "../../shared/protocol.ts";

export const GREETING =
  "Hi! I can create a contact in the CRM for you while you watch. Who is the contact?";

export const CANNOT_ANSWER = "Sorry, I can't answer right now. Please try again in a moment.";

/** The visitor's key ran out of requests or tokens, which can last until the next day. */
export const QUOTA_SPENT =
  "Sorry, I can't answer: this API key has reached its usage limit. Please try again later, or call with another key.";

/** The API turned the visitor's key or account down: no credit, a spend limit, a region. */
export function keyRefused(company: string): string {
  return `Sorry, I can't answer: ${company} refused the request made with your API key. Please check the key's account, credit and limits, or call with another key.`;
}

export const COULD_NOT_FINISH = "Sorry, I could not finish that step. Could you say that again?";

/** For a reply without text: the actions before it may all have worked. */
export const WHAT_NEXT = "What would you like to do next?";

/** Said before the server ends a call, for the limits the user should know about. */
export const LIMIT_SENTENCES: Partial<Record<EndReason, string>> = {
  idle: "I haven't heard anything for a while, so I'm ending the call.",
  duration: "This call has reached its time limit, so I'm ending it.",
  turns: "This call has reached its limit of steps, so I'm ending it.",
  budget: "Today's budget for this demo is used up, so I'm ending the call.",
};
