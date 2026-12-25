## 1. The save check

- [x] 1.1 `save_contact` takes what the user's latest message does, and the server refuses a save on anything but an agreement or a request
- [x] 1.2 The prompt and the results say that a refused request is used up
- [x] 1.3 The model can answer that the message only asks a question, and the save question comes with what allows a save

## 2. Tests and documents

- [x] 2.1 A question after a refused request does not save; an agreement after it does, also over the reading
- [x] 2.2 The decisions, the README and the description of one call say what the check holds
- [ ] 2.3 Repeat the typed calls on the hosted demo after each step, also with "yes", "Why not?" and "Can you save it?" as the answer, and write the results into `docs/what-we-tried.md`
- [ ] 2.4 Archive this change, and point its link in `docs/decisions.md` at the archive
