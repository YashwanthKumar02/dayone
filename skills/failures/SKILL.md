---
name: failures
description: Explain what happens when things go wrong in a system - each dependency failing, bad input, crashes half way, duplicates - and how someone would notice. Use when preparing for on-call, or when someone asks about failure modes, resilience or error handling.
---

# What happens when it breaks

> Each way it can fail, what the user sees, and how you would notice.

Explain how this project behaves when something goes wrong, for someone who will have to fix it.

1. List what can fail: each outside service, the database, the network, bad input, two requests at once, and a crash half way
   through a piece of work.
2. For each, follow the code from the failure to the end: what is caught, retried, undone, logged or lost.
3. Be clear about the difference between "handled" and "nobody wrote code for this".

The diagram shows where failures start and where they end up. Write 5 to 9 points, the most harmful first. For each give:

- **What the user sees:** the response, message or silence.
- **What the system does:** retry, undo, stop, or nothing.
- **How you notice:** the log line, metric, alert or state to look at. Say if there is none.
- **First thing to check:** where to look in the code or the system.
