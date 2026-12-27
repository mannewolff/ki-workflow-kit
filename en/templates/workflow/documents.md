<!-- SPDX-License-Identifier: MIT -->
# Chapter documents — issue format and title prefixes
<!-- de: 24b612ebb7c2 -->

Whatever is not marked as Pro belongs to Community.

## Issue format (four sections)
<!-- de: d654afc8d83a -->

<!-- rule: R-issue-format -->

```markdown
## Context
Why is this task being done?

## Task
What concretely has to be done?

## Acceptance criteria
How is it verified that the task is done?
Portability convention: if a file is meant to be portable on its own (installer, copyable script), this must state: "runs without further repo context".

## Dependencies
Keine. (or: Issue #N must be finished before)
```

<!-- rule: R-dependency-convention -->

Dependency convention: exactly "Keine." or explicit references of the form `Issue #N`. Free text is additionally allowed, but the `#N` reference is mandatory when another issue is meant — the runner (`kit/night.mjs`) only evaluates `#N` references. Refer to foreign repos as `owner/repo#N` (does not count as a local issue). Every local `#N` in the section counts as a dependency, also in explanations: "Not #N: …" holds the package just as firmly as `Issue #N`. Only references of the form `owner/repo#N` do not count. A reference line begins, after optional whitespace and an optional list marker (`-`, `*`, `+`, `1.`), with `Issue #N` and carries no further local number; the addition `(wartet auf Push)` (waits for push) behind it says that the package needs the changed tool, skill or rule text of the other package as a tool and can only run after its push — if it only builds on its code, the addition is dropped; every other number comes from explanatory text, also one in the code block of the section. When writing, `issue check-form`, `issue create` and `issue update` report under `hinweise` per number from text an entry `schreibweise` and per reference to a document (`[Plan]`, `[Requirement]`, `[Idea]`) an entry `dokument`, also from a reference line, and per number the board does not know an entry `unbekannt` — without touching `ok` or the exit code. A dependency is unfulfilled as long as its card lies in Backlog, Ready or In progress, and so is a work package (no prefix or `[Task]`) in In review as long as no commit (`git log --all`) ends its subject with `(Issue #N)` — the finding then says "In review without a commit"; every other position — `[Human]` card or document in In review, Done, archived, not on the board — counts as fulfilled, also a mistyped number. If the board does not answer, the package stays where it is. The document hint says: the document is no work package and is not done through implementation, a plan document never, a requirement or idea only when its packages are finished; the runner nevertheless counts the reference as a dependency. Dry run (`night.mjs --dry-run`) and the deferral comment name per dependency, fulfilled or unfulfilled, its origin (reference line or explanatory text) with the text passage. If packages hold each other, directly or via a chain, the cycle finding stands as a line of its own `Kreis: #A -> #B -> #A`; a package that does not stand in the cycle itself but hangs on it via its unfulfilled dependencies gets the addition "this package waits for a cycle".

<!-- rule: R-origin-convention -->

Derivation convention: `issue create --derived-from <number>` additionally carries the card number of the nearest ancestor to the board as a field — `/requirement` and `/task` only to an idea as input, otherwise never (root or no ancestor), `/techplan` to the business issue or to the idea, `/issues` to the plan document, `/intake` to the card of the intake; every task additionally carries the whole line `Intake: Issue #N` (in a German project `Stapel: Issue #N`) in its `## Context` and every idea in its text. If an idea was the input, it is the ancestor; only the field points to it, no body line. The body lines `Plan:` and `Requirement:` (in a German project `Fachliche Quelle:`) stay alongside: a project change deletes the field, the text survives it. Only effective at creation, there is no adding later.

### Five title prefixes, five special cases
<!-- de: a37149d9a175 -->

<!-- rule: R-title-prefixes -->

An issue without a prefix is a work package in the four-section format above. Five prefixes mark cards that **no session implements**; implement skills and runner mechanically put them back into the backlog with a comment, without starting a session. `[Requirement]`, `[Plan]`, `[Idea]` and `[Intake]` are documents and never go to Ready; `[Human]` is a work package only a human can do. **The kit writes English, recognises both.** New cards carry only the English prefixes, and the kit sets only English labels, also in a German project; `issue create --art requirement|plan|idea|human|task|intake` sets the English prefix. Cards with the earlier German names keep working: the kit recognises them when reading, treats them the same, also with regard to release rights, and removes a German label where it would remove the English one. `[Plan]`, `[Task]`, `kit:night`, `kit:nightrun` and `planreview:1|2` are the same in both languages. The complete name table stands in the section "Labels and title prefixes" of the kit documentation, with the earlier names.

<!-- rule: R-prefix-table -->

| Prefix | What it is | Way forward |
|--------|------------|-------------|
| `[Requirement]` | requirement from `/requirement`, story format | groom with the PO, then `/techplan #N` |
| `[Plan]` | plan document from `/techplan`, binding plan format | `/issues #N` breaks it down into work packages |
| `[Idea]` | raw idea, not yet a document | `/triage #N` — directly: weighing needed `/requirement #N`, otherwise `/task #N` |
| `[Human]` | work package whose task lies outside the repository | the human acts and moves the card on themselves |
| `[Intake]` | card of an intake from `/intake` (Pro) | release its tasks; once all are implemented, the kit moves the card to In review, the human sets Done |

<!-- rule: R-plan-documents -->

**Plan documents** (`[Plan]`) record the released state instead of implementing it. A plan describes a way, it is no task: it is **never implemented**, **never goes to Ready** and is first broken down into work packages with `/issues #N`. Its format is binding — exactly these six headings in this order:

```markdown
## Goal
## Affected areas
## Architectural decisions
## Planned changes
## Open questions
## Verification
```

<!-- rule: R-pinned-behavior -->

**Pinned behavior.** Under `## Affected areas`, before `### History`, stands the subsection `### Pinned behavior`. It names the existing tests, texts and references that pin a behaviour the plan deliberately changes, found also via names of settings, fixed messages and page references (`node .claude/kit/board.mjs code pinned-behavior`). It has exactly one of three forms:

- the line `Searched for: <terms>` and per location a line `- <path> — <Test|Text|Reference> — Concerns: <building block|setting|message|anchor> — <what holds>`;
- `No location found.` with the line `Searched for:`;
- `No deliberate change in behaviour.`

If it is missing or carries none of the three forms, gate P15 reports a violation (`CLAUDE-Plan.md`). Every package of the plan carries in `## Context` per assigned location a line `Pinned: <path> — <change|runs along> — <what>`. `change` goes to exactly one package, the first whose `## Task` names the path or the reference literally; `runs along` to every further one that names it. A test without a match goes as `runs along` to every package of the plan, a text or reference location without a match to none; it stands in the report of the stage or in the question of `/issues`. `node .claude/kit/board.mjs issue pinned-coverage <plan>` does the matching, `--fix` assigns the missing locations; `/issues` calls it at the end, the chain after the stage `pakete`.

The completion reads the lines: `issue brief <id>` writes them to `.claude/berichte/<id>.festgeschrieben.json`, also as an empty list, and `checks.mjs run --finish <card>` reads this file, otherwise the card on the board; if both are missing, it is red with `Pinned: not read: <reason>`. A named test always runs along, also from an entry with `notAtCompletion` or a later stage; if it belongs to no check command, the completion is red with `Pinned, no check command: <path>`. For texts and references the tests that load or name them run along. If a file with `change` is unchanged, the completion is red with `Pinned, unchanged: <path>`; `runs along` requires no change. `--finish` without a card number reads neither file nor board.

<!-- rule: R-done-by-human -->

**Done is set by the human** — here too. The kit moves plan document and requirement to **In review** as soon as the plan is through: at least one of its work packages lies verifiably in In review or Done, none in Backlog, Ready or In progress. It moves the requirement only when every one of its plans not noted as superseded is through; the note counts only from the kit or an authorised person. What already lies in In review or Done stays there. That applies no matter which way built the last package — chain, implementation run or interactive session. In review means for origin documents exclusively: everything built, review is due.

<!-- rule: R-consolidate -->

**The kit clears up outdated tasks itself.** This is a named exception to "Done is set by the human": the kit moves a provably outdated task to Done without asking, with reason, evidence and checked state as a comment.

- **Occasion:** after every publishing to the main branch and at any time on `/consolidate`; not without a publication and not through the delivery. An error in it does not turn the publishing red, the report names it.
- **Scope:** in the task part, which this rule describes, only tasks with `[Task]` in the Backlog; cards for a human (`[Human]`) follow afterwards, chapter `human-cards`, rule `R-consolidate-human`. Measured is the last published state.
- **Already fixed:** The quoted passage of the task was in the file, a published commit removed it, it is missing today in the whole file, and the passage that stands there now rules the error out. For a task with `Repair:` or `Cause:` (in a German project `Reparatur:` or `Ursache:`) it is enough that exactly this check command is green on the published commit; if the cause lies in a test file, it also takes a published commit for the task or a change to the test file since the red. For a flaky test this way never applies.
- **Subject gone:** Every named file or function was published and is missing today without a rename, a function also in every other file; or the requirement behind it has been given up.
- **Given up** is a requirement or a plan only when the human has moved the card to Done and written a line into its text that begins with `Rejected:` (in a German project `Abgewiesen:`); a comment is not enough, anyone on the board may comment. `Requirement:` (in a German project `Fachliche Quelle:`) counts only with a `[Requirement]` card, `Plan:` only with a `[Plan]` card; if the plan names a `Requirement:`, only its rejection counts. Otherwise none counts as given up, not even an archived one.
- **Origin:** A comment counts as evidence only when the board attributes it to the kit (`vonKi`). Without a `## Cleaned up` proven that way (in a German project `## Aufgeräumt`) the kit measures anew after an interruption, and a finding reported again follows it only to a merged task whose text names the task. `Repair:` and `Cause:` from other comments can at most hold a task back; when merging, these comments are marked.
- **Covered elsewhere:** Another task carries the same objection at the same place. It is open and not moved in the same pass, or it is done, not itself sorted out, and its fix is measured.
- **Below the threshold** applies only once the threshold from #3540 is built; until then the reason sorts nothing out, and the report says so.
- **Evidence:** The judgement of a model alone is no evidence.
- **Merging:** Tasks with the same cause that one fix settles together become exactly one new task that is not released, in the Backlog. It names cause, places and original tasks; these go to Done with a reference to it.
- **Protection:** A security task is never sorted out and only merged with its own kind; unsure counts as security. A task with an open question is never sorted out; when merged, the new one stays halted. One the human brought back from Done stays untouched. The prerequisite of another open card and a card with `kit:repair` are never merged and go to Done only as "already fixed" or "subject gone". Tasks with different `Plan:` lines are neither merged nor count as covered elsewhere.
- **Pro.** In the publish run the clean-up is a session of its own right after the transfer, at most 30 minutes, in the phase `aufraeumen`; afterwards `aufgeraeumt: <commit>` stands in the state of the run.
- **Report:** It names every moved task with its reason, every new one with its original tasks, and the number of those staying. When in doubt the task stays. Nothing is deleted, archived or released.

<!-- rule: R-ideas -->

**Ideas** (`[Idea]`) are a raw requirement, not an implementable issue. Their regular way is `/triage #N`: the skill talks the idea through with the human, proposes a lane with its reason, and the human chooses one of four exits — `1` implements the trifle at once and closes the idea with a reference to the commit, `2, fachlich` leads via `/requirement #N` into a requirement, `2, technisch` via `/techplan #N` directly into a technical plan, `3` via `/task #N` into exactly one work package. Whoever already knows what the idea wants calls two of these ways without `/triage`: if the idea demands a weighing, `/requirement #N` is the way and turns it into a requirement; if there is nothing to weigh or the human has already decided, it becomes exactly one work package via `/task #N`. The human chooses the way, in `/triage` or with the call — a skill that answers it for itself would make the decision it is supposed to hand over. An idea goes directly to the technical plan only after `/triage` with the chosen lane `2, technisch`: there the goal is decided, and the human chooses the lane; without this place the way would skip it. Such a plan has no business source and is its own point of reference: it runs via the chain (rule `R-chain`) or interactively via `/issues #N` with the number of the plan; in Pro, with `pacer.stage2`, the pacer checks it by itself and splits it into work packages. Without the gate a session would correctly reject an idea in Ready, but the runner cannot tell this rejection apart from a failure — the session is burnt and the comment on the board misleading.

<!-- rule: R-human-steps -->

**Human steps** (`[Human]`) are work packages in the four-section format, but their task lies outside the repository: a setting in a web interface, an account, an access, a release. No move of a session does them, therefore none starts. In the form check they fall into the stage `issue` like every other package. The return comment says explicitly that the card **waits** and has not failed — in the backlog it otherwise looks like a failed package, and whoever reads the columns at the next look at the board no longer finds it where they put it. Without the gate the runner would start a session that recognises the case correctly and does nothing; it cannot tell this correct inaction apart from a failure.

<!-- rule: R-human-step-notice -->

**Pro.** **A human step in the chain is reported at once.** If there are open human steps among the cut packages of a chain, the chain reports each one right after the cut: with the run status `wartet` (waiting) on the card of the human step and a unit in the run report to the control centre. The notice names the card, the manual step (the first sentence under `## Task`, at most 300 characters), number and numbers of the packages that depend on it directly or via others, or that nothing depends on it, and that In review or Done is enough. Waiting happens only in the last chain of the run and only without a budget reason, at most until the rest of `night.chain.implementationMin`; while waiting, the implementation lock is released. If a human step stays open and the goal includes the implementation, the chain is called "waiting for you: <n> human step(s), <m> packages depend on it" or "…, nothing depends on it" and carries no `fertig bis <ziel>`; if it ends before the implementation (goal `pakete`, variant A), it stays `fertig` (finished). The marked card gets no `run:waiting`. Exception to rule `R-collective-report`: the collective report of the repair cycle written at once (`menschKarteSofort`) carries the run status `wartet` and counts as a waiting matter. Without a control centre the run status still stands on the card, and the run does not halt.

<!-- rule: R-task-prefix -->

**`[Task]` is the only prefix that marks an implementable work package**; it is implemented and moved to Ready like a package without a prefix. The five prefixes of the table above denote cards no session implements — `[Task]` explicitly does not belong to them, and adding it to the same list would reverse its purpose. `[Human]` is a work package too, but one that does not have its task in the repository; `[Task]` remains the only prefix whose package a session builds.

<!-- rule: R-intake -->

**Pro.** **Taking in a findings list with `/intake`.** `/intake <file>` takes a findings list as a file, `/intake` without an argument as pasted text. An intake only comes about in conversation with the human: never unattended, not even in the dialogue via the board; such a run creates nothing and says why. Before creating anything, the skill shows an overview in five parts, in this order: security or data loss, remaining tasks, own idea, already present (with number), not substantiated. A finding stands in exactly one part; if it meets several, the first applicable one in the ranking not substantiated, already present, own idea, security or data loss, remaining tasks applies. The human strikes out individual lines; a single yes creates the remaining tasks and ideas. None of them is released; the human gives the GO per task as usual. The card of the intake (`[Intake]`) is created first and only if at least one task is created; if only ideas are created, they name the findings list in their text. If creation fails midway, what was created stays, and taking in the same findings list again finds the card via the identifier of the findings list and creates only the rest. What goes to the board is redacted beforehand: secrets from the findings list never stand on a card.

---

## Examples of the lanes
<!-- de: 28f2209e829b -->

<!-- rule: R-lane-examples -->

| Example | Lane |
|---------|------|
| Icon/favicon swap | 1 |
| Text correction | 1 |
| Config default | 1 |
| Renaming across several files without weighing | 3 |
| Architecture change to a single file (several defensible cuts) | 2 |
| New table | 2 |
| New endpoint | 2 |
| New UI feature | 2 |
