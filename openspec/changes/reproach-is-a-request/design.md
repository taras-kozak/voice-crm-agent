## Context

`save_contact` carries what the latest message does by itself (`agrees_or_asks_to_save`, `only_asks_a_question`, `does_something_else`), and the server refuses all but the first. The instruction tells the model that asking why the contact is not saved is only a question.

## Decisions

- **The rule changes in the instruction, not in the check.** The check cannot tell a reproach from a question without reading meaning.
- **A reproach is judged with the earlier request.** The message is otherwise judged by itself; a reproach is the one case that depends on something said before, so the instruction names the exception where it says "by itself".
- **Third round of instruction changes.** Two earlier rounds tried to stop the model from saving at a question, and a third was ruled out. This one goes the other way: it brings the instruction to what the model already does for a reproach.
- **The expectations are played on the old instruction first.** A run file keeps verdicts, not the stored values, so the first run cannot be judged again under the new expectations. One commit holds only the new calls, and the eval runs on it and again on the new instruction.

## Risks

- The new sentence about reproaches may make a question about the state save more often. Expected: the reproach saves in six plays of six, the question about the state in none of six, the reproach without a request in none of three. A save on either of the last two is written down as a finding.
- Three plays of a call are a small sample of a model that moves.
