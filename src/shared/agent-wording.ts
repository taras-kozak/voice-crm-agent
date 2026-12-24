// Words of the agent that both sides need to know.

/**
 * Asked by the server after every read-back, so a bare "yes" has one question to answer. The
 * microphone may return the end of it as the user's words: the page and the Save check both look
 * for it by its text.
 */
export const SAVE_QUESTION = "Shall I create this contact?";
