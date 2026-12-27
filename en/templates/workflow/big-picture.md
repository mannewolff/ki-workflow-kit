<!-- SPDX-License-Identifier: MIT -->
# Chapter big-picture — the big picture of the project in planning
<!-- de: 50e52a2b50bd -->

Whatever is not marked as Pro belongs to Community.

## Project outline and architecture document
<!-- de: 7858b20a2a68 -->

<!-- rule: R-big-picture -->

**Pro.** **Planning reads the big picture before it proposes anything.** In Community the kit plans without this comparison: it reads neither of the two documents, writes no block, names no contradiction and shows no notice that one is missing. The big picture consists of two optional files in the project directory next to the project's `CLAUDE.md`, never under `.claude/`: the project outline `CLAUDE-project.md` and the architecture document `CLAUDE-architecture.md`. A kit update writes neither of them. The project outline carries, in this order, the sections purpose, audience, must list, non-goals and positioning (what already exists, who pays for it, why this project in particular), together at most 800 words. The architecture document carries platform, building blocks, data storage, external interfaces and guiding decisions; every guiding decision has a line `Rationale:`, and an entry the human has not confirmed ends with `(open)`. Screens and design are not in it. The headings are in the language of the conversation, German or English. Reading happens in `/requirement`, `/techplan`, `/issues`, `/task` and `/triage`, each time before the first proposal, via `node .claude/kit/board.mjs overview` — attended as well as unattended. Nothing is read when implementing a work package and nothing at session start; the core does not contain the two files. A fixed block in the result shows what was read: in requirement and plan the subsection `### Big picture` stands at the end of `## Goal`, in work package and `[Task]` the lines stand in `## Context`, in the idea in `## Clarified state`. One line per touched point `Big picture: must list | non-goal | guiding decision "<wording>"` — one of the three kinds, followed by the wording from the document —; if the result touches no point, exactly the line `Big picture: touches no point.` In `/triage` a touched non-goal stands in the template before the skill proposes a lane.

<!-- rule: R-big-picture-contradiction -->

**Pro.** **A contradiction is named; the human decides it.** If the requirement contradicts one of the two documents, the block carries one line per contradiction `- Contradiction: <file> "<quote>" — <section>; <why>`, with the quote of the passage from the document. Attended, the session asks exactly one question about it: does the requirement adapt, or does the document change? If the human says yes to changing the document, the session changes the document at the named passage, shows the human the change and commits it as its own commit with a green check run, separate from the planning result. Unattended there is no halt, no question and no change to the two files: the session keeps planning according to the requirement, writes the contradiction line into the block, and the run report names it; the human decides afterwards. No document changes without the human's yes.

<!-- rule: R-big-picture-missing -->

**Pro.** **If a document is missing, planning runs as before.** If one of the two documents is missing, planning reads the one that exists; if both are missing, it reads none. In both cases it shows exactly one line, namely the one from the field `zeile` of the output of `overview`: that the document does not exist and how it comes about. The same line stands in the block of the result. No setting switches the notice off, and there is no halt.
