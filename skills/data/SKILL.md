---
name: data
description: Trace where data goes in a system - what comes in, what is stored, what is sent to other systems, and who can see it. Use for privacy, security or compliance questions, or when someone asks what a project does with its data.
---

# Where the data goes

> What comes in, what is kept, what leaves, and who is allowed to see it.

Trace the data in this project from where it enters to where it ends up.

1. Find every way in: requests, files, messages, scheduled imports. Then every place it is stored, and every place it leaves to,
   including logs, metrics, emails and outside services.
2. Mark what is personal, secret or about money.
3. Find where the code checks who is asking, and any path that reaches data without such a check.

Describe where secrets are read from, and never repeat a secret value. The diagram shows data moving from its sources, through
where it is handled, to where it is stored or sent. Write 5 to 9 points, the most sensitive first. For each give:

- **Holds:** the fields that matter.
- **Who can reach it:** the check in the code. Say if there is none.
- **Leaves to:** the systems it is sent to, or "nowhere".
- **Kept until:** what deletes it. Say if nothing does.
