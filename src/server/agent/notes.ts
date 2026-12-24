// What the server tells the model beside the user's words: notes about what the user heard, and why
// an action did not run. The results of actions are in `tool-results.ts`, the instructions in
// `prompt.ts`.
import { crmDataBlock } from "./crm-text.ts";
import type { ToolName } from "./tools.ts";

export function callStarted(greeting: string): string {
  return `[The call has started. You greeted the user with: "${greeting}"]`;
}

export interface Interruption {
  /** The part of the agent's sentence the user heard, when the page knew it. */
  heard: string | undefined;
  approximate: boolean;
  /** What the user said since, in order. */
  words: string[];
  /** They went on after their own words, before any of the reply to those was heard. */
  isGoingOn: boolean;
  /** True once the wait for words ran out. */
  expired: boolean;
}

/** Tells the model that the words are the rest of a message it has not answered. */
export const WENT_ON =
  "The user went on before you answered: these words belong to their last message, and correct it where they differ.";

/**
 * What the user heard can quote values read from the CRM (a cut-off read-back names the
 * account), so it reaches the model inside the data block like any other CRM text. It is not
 * cut: the user heard all of it.
 */
export function interruptionNote(interruption: Interruption): string {
  const heard =
    interruption.heard === undefined
      ? ""
      : ` The part of your sentence the user heard${interruption.approximate ? " (approximately)" : ""}:\n${crmDataBlock({ heard: interruption.heard }, Number.POSITIVE_INFINITY)}\n`;
  if (interruption.words.length === 0) {
    return `[The user interrupted; no words were recognized, so it may have been noise. Do not say that sentence again: go on with the next step or question, in a few words.${heard}]`;
  }
  return `[${interruption.isGoingOn ? WENT_ON : "The user interrupted."}${heard}]\n${interruption.words.join(" ")}`;
}

/** The sentence that the contact is saved was cut off. */
export function saveNotHeard(sentence: string): string {
  return `[The sentence below was cut off, so the user may not know yet that the contact is saved. Tell them in your next reply, also when another note says not to repeat a sentence.\n${crmDataBlock({ cutOff: sentence })}]`;
}

export function replyDiscarded(stopReason: string): string {
  return `[Your last reply ended with "${stopReason}" and was discarded: none of it was spoken and none of its actions ran.]`;
}

/** The result of an action that had been given up with `UNREPORTED`. */
export function lateResult(result: string): string {
  return `[An action that had not reported when you were last asked has finished now. Its result: ${result}]`;
}

/** `missing`: what the model wrote into the form though the user never said it. */
export function detailNotHeard(missing: readonly string[], tool: ToolName): string {
  return `Nothing was opened or filled: the user has not told you any ${missing.join(" or ")} for this contact, or only the beginning. Never make one up or complete it. Call ${tool} again without it, and ask the user for it.`;
}

export const UNREPORTED =
  "The action did not report in time after the user interrupted, so its outcome is not known yet. Do not repeat it: a note in a later message gives its result once it arrives.";

export const STOPPED_PARTWAY =
  "The user interrupted while this action was running, and it failed, so it may have partly happened. Do not assume either way: read the form before relying on what it holds.";

export const FORM_NOT_SAVED =
  "Nothing was opened: the form holds a contact that is not saved, and it still does. If the user means the same contact, use fill_form. If they mean another one, ask them whether to drop this one, and only when they agree call open_contacts, which discards it, and then start_new_contact.";

export const FORM_MAY_BE_STORED =
  "Nothing was opened: save was clicked on the form on the screen and nothing confirmed it, so that contact may already be stored. Tell the user so. When they want another contact all the same, call open_contacts and then start_new_contact.";

export const CHANGE_FAILED =
  "Not executed: an action before it in the same reply did not do all it was asked, so the form does not hold what the user asked for. Deal with that first.";

export const MAY_BE_STORED =
  "Save was not clicked again: it was clicked before and nothing confirmed it, so the contact may already be stored. Do not save this form again, whatever the user says. Tell the user, and offer to look for the contact: open_contacts first, then find_contacts. If it is not there, start_new_contact opens a form that can be saved.";

/** For the next request, after a reply that held text as well as actions. */
export const TEXT_NOT_SPOKEN =
  '[The text you wrote next to your last actions was not spoken: the user does not know it. When they still need it, such as a question or a warning, say it in your next reply. Do not repeat what a "say" sentence told them, or what the results say they heard or were asked.]';
