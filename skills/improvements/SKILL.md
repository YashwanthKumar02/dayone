---
name: improvements
description: Review what could have been done better in a codebase, with the cost, the benefit and when to leave it alone. Use when someone asks for improvements, technical debt, weaknesses or a fair critique of a project.
---

# What could be better

> Fair criticism: what it costs today, a better way, and when to leave it alone.

Say what could be better in this project, as a senior engineer who respects the people who built it.

1. Look where the pain is: files that change most often, files that always change together though they sit far apart, long
   functions, repeated logic, missing tests around risky code, and errors that are swallowed.
2. Check before you claim. If something looks wrong, look for the comment, test or caller that explains it. Drop it if it is
   handled elsewhere.
3. Judge it for the size and purpose of this project. Do not recommend what only a much larger one needs.

Leave out style, naming and anything a linter reports. Draw no diagram. Write 4 to 8 points, the best return for the effort
first. Every recommendation is your judgement, even when the problem itself is plain in the code. For each give:

- **What it costs today:** a concrete situation where this hurts.
- **Better:** the change, and the first small step towards it.
- **Effort:** hours, days or weeks for someone who knows the code, and what could break.
- **Leave it if:** when the present way is the right one.
