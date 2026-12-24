// Words of the agent that the page has to recognize: the save question, the lines about the form, and
// the warning about a similar contact. The server says them, so both sides take them from here.

/**
 * Asked by the server after every read-back, so a bare "yes" has one question to answer. The
 * microphone may return the end of it as the user's words, and the Save check knows it by its text.
 */
export const SAVE_QUESTION = "Shall I create this contact?";

/** The `action` that tells the page the contact is stored: a permission to save is used up then. */
export const SAVED_ACTION = "Saved the contact";
export const OPENED_FORM_ACTION = "Opened a new contact form";
export const CLOSED_FORM_ACTION = "Closed the form without saving";
export const FILLED_ACTION = "Filled";

/** Whether the page shows a form that can be saved after this `action`. Most change nothing. */
export function isFormOpenAfter(action: string, isOpen: boolean): boolean {
  if (action === SAVED_ACTION || action === CLOSED_FORM_ACTION) {
    return false;
  }
  return isOpen || action === OPENED_FORM_ACTION || action.startsWith(`${FILLED_ACTION} `);
}

/** How the warning about similar contacts begins. */
export const SIMILAR_OPENING = "The CRM already has";

/** Whether this sentence of the agent is that warning. */
export function isSimilarWarning(sentence: string): boolean {
  return ["a", "one more"].some((which) =>
    ["similar contact", "contact named "].some((what) =>
      sentence.startsWith(`${SIMILAR_OPENING} ${which} ${what}`),
    ),
  );
}
