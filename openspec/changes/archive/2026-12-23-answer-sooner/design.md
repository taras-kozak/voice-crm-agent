## Decisions

- **Less thinking, not a shorter pause.** The text of the recording arrives about 0.3 seconds after the page's 0.7-second pause ends, so a shorter pause alone would not be felt, and it would cut off a user who stops to think.
- **"minimal" is said, not left out.** The default of another model can be a high level.
- **A setting.** Not every Gemini model takes "minimal", and `GEMINI_MODEL` can name another one.

## Risks

- With less thinking the model may choose a wrong step more often. The Save check is code and does not depend on it. It is tried by voice.
