---
name: architecture
description: Explain how a project is built - its parts, what each one owns, how they talk and where the boundaries are - with a diagram. Use when someone asks for the architecture, the big picture or a system overview of a codebase.
---

# How it is built

> The parts, what each one owns, and how they talk, with a diagram.

Explain the architecture of this project to someone who has never seen it.

1. Find what actually runs: each program, service, job, database, queue and outside service. Read the manifests, the deployment
   files and the entry points. A folder is not a part unless it has a job of its own.
2. Follow one important request or run from start to end, and note every boundary it crosses.
3. Look for the rule that keeps the parts apart: what may call what, and where the code breaks that rule.

The diagram shows the running parts and the outside systems, with the direction that calls or data travel.

Write 5 to 9 points. Cover each major part, the main path through them, and the boundaries. For each give these labelled parts:

- **Owns:** the data or decisions that belong to it and to nothing else.
- **Depends on:** what stops working here when something else is down.
- **Change it when:** the kind of change that starts here.
