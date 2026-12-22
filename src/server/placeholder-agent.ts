// Stands in for the agent until the agent loop lands: the call opens, the CRM is on screen,
// and the page learns that nobody answers yet.
import type { CreateAgent } from "./call-agent.ts";

export const createPlaceholderAgent: CreateAgent = ({ port }) => ({
  start() {
    port.say(
      "greeting",
      "The call is open and the CRM is on screen. The agent joins in the next change.",
    );
  },
  userText() {
    port.say("not-yet", "I can't act yet: the agent loop is not part of this build.");
  },
  interrupt() {},
  activity() {},
  speechDone() {},
  async end() {},
  close() {},
});
