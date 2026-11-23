<!-- SPDX-License-Identifier: MIT -->
# Chapter documents — issue format and title prefixes
<!-- de: 24b612ebb7c2 -->

Whatever is not marked as Pro belongs to Community.

## Issue format (four sections)
<!-- de: 086346a8e668 -->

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

Derivation convention: `issue create --derived-from <number>` additionally carries the card number of the nearest ancestor to the board as a field — `/requirement` and `/task` only to an idea as input, otherwise never (root or no ancestor), `/techplan` to the business issue or to the idea, `/issues` to the plan document. If an idea was the input, it is the ancestor; only the field points to it, no body line. The body lines `Plan:` and `Requirement:` (in a German project `Fachliche Quelle:`) stay alongside: a project change deletes the field, the text survives it. Only effective at creation, there is no adding later.

### Four title prefixes, four special cases
<!-- de: 6192f3d6068c -->

<!-- rule: R-title-prefixes -->

An issue without a prefix is a work package in the four-section format above. Four prefixes mark cards that **no session implements**; implement skills and runner mechanically put them back into the backlog with a comment, without starting a session. The first three are documents and never go to Ready; `[Human]` is a work package only a human can do. **The kit writes English, recognises both.** New cards carry only the English prefixes, and the kit sets only English labels, also in a German project; `issue create --art requirement|plan|idea|human|task` sets the English prefix. Cards with the earlier German names keep working: the kit recognises them when reading, treats them the same, also with regard to release rights, and removes a German label where it would remove the English one. `[Plan]`, `[Task]`, `kit:night`, `kit:nightrun` and `planreview:1|2` are the same in both languages. The complete name table stands in the section "Labels and title prefixes" of the kit documentation, with the earlier names.

<!-- rule: R-prefix-table -->

| Prefix | What it is | Way forward |
|--------|------------|-------------|
| `[Requirement]` | requirement from `/requirement`, story format | groom with the PO, then `/techplan #N` |
| `[Plan]` | plan document from `/techplan`, binding plan format | `/issues #N` breaks it down into work packages |
| `[Idea]` | raw idea, not yet a document | `/triage #N` — directly: weighing needed `/requirement #N`, otherwise `/task #N` |
| `[Human]` | work package whose task lies outside the repository | the human acts and moves the card on themselves |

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

<!-- rule: R-done-by-human -->

**Done is set by the human** — here too. The kit moves plan document and requirement to **In review** as soon as the plan is through: at least one of its work packages lies verifiably in In review or Done, none in Backlog, Ready or In progress. It moves the requirement only when every one of its plans not noted as superseded is through. What already lies in In review or Done stays there. That applies no matter which way built the last package — chain, implementation run or interactive session. In review means for origin documents exclusively: everything built, review is due.

<!-- rule: R-ideas -->

**Ideas** (`[Idea]`) are a raw requirement, not an implementable issue. Their regular way is `/triage #N`: the skill talks the idea through with the human, proposes a lane with its reason, and the human chooses one of four exits — `1` implements the trifle at once and closes the idea with a reference to the commit, `2, fachlich` leads via `/requirement #N` into a requirement, `2, technisch` via `/techplan #N` directly into a technical plan, `3` via `/task #N` into exactly one work package. Whoever already knows what the idea wants calls two of these ways without `/triage`: if the idea demands a weighing, `/requirement #N` is the way and turns it into a requirement; if there is nothing to weigh or the human has already decided, it becomes exactly one work package via `/task #N`. The human chooses the way, in `/triage` or with the call — a skill that answers it for itself would make the decision it is supposed to hand over. An idea goes directly to the technical plan only after `/triage` with the chosen lane `2, technisch`: there the goal is decided, and the human chooses the lane; without this place the way would skip it. Such a plan has no business source and is therefore no input for the chain — it runs interactively via `/issues #N` with the number of the plan. Without the gate a session would correctly reject an idea in Ready, but the runner cannot tell this rejection apart from a failure — the session is burnt and the comment on the board misleading.

<!-- rule: R-human-steps -->

**Human steps** (`[Human]`) are work packages in the four-section format, but their task lies outside the repository: a setting in a web interface, an account, an access, a release. No move of a session does them, therefore none starts. In the form check they fall into the stage `issue` like every other package. The return comment says explicitly that the card **waits** and has not failed — in the backlog it otherwise looks like a failed package, and whoever reads the columns at the next look at the board no longer finds it where they put it. Without the gate the runner would start a session that recognises the case correctly and does nothing; it cannot tell this correct inaction apart from a failure.

<!-- rule: R-task-prefix -->

**`[Task]` is the only prefix that marks an implementable work package**; it is implemented and moved to Ready like a package without a prefix. The four prefixes of the table above denote cards no session implements — `[Task]` explicitly does not belong to them, and adding it to the same list would reverse its purpose. `[Human]` is a work package too, but one that does not have its task in the repository; `[Task]` remains the only prefix whose package a session builds.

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
