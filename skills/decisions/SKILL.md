---
name: decisions
description: Recover why a codebase is the way it is - the design decisions, the reasons that were written down, the alternatives and the consequences - keeping recorded reasons apart from guesses. Use when someone asks why something was built this way or wants decision records for an existing project.
---

# Why it is this way

> The choices that shaped the project, and which reasons were really written down.

Find the decisions that shaped this project and the reason for each.

1. Start with what people wrote: decision records, design docs, README sections on trade-offs, comments that explain, and commit
   messages that give a reason. If the git history has not been supplied, read it with `git log`.
2. Then look for choices nobody explained: an unusual library, a hand-written version of something standard, an extra layer, a
   limit or timeout with an odd value, two ways of doing one thing.
3. Commits usually show what changed and not why. If you cannot find the reason, say that it was not recorded. You may add the
   most likely reason, marked as your judgement.

A decision is a choice where a sensible team could have gone another way, and that would be costly to reverse. Using functions
or writing tests is not a decision. Draw no diagram.

Write 5 to 10 points. The title states the choice: "Orders are written to an outbox, not sent directly". For each give:

- **Why:** the reason. Say if it was not recorded.
- **Instead of:** the realistic alternative, and whether the project shows it was considered.
- **The price:** what this choice makes harder.
- **Revisit when:** the change in circumstances that would make another choice better.
