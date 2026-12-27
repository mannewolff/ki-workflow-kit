<!-- SPDX-License-Identifier: MIT -->
# CLAUDE-workflow.md — claude-workflow-kit process
<!-- de: 06cdad519542 -->

Whatever is not marked as Pro belongs to Community.

<!-- rule: R-binding-process -->

Binding process for AI-assisted software development in this project. Based on the 8-step process (white paper "Ein Prozess zur KI-gestuetzten Softwareentwicklung", Manne Wolff, 2026).

---

## The eight steps
<!-- de: 431ccd4f8311 -->

<!-- rule: R-eight-steps -->

| Step | Actor | What happens | Skill |
|------|-------|--------------|-------|
| 1. Requirement | Human | Formulates or dictates the requirement | — |
| 2. Plan | AI | Creates a plan, puts it up for discussion, implements nothing | `/techplan` |
| 3. Plan to issues | AI | Transfers the plan into issues (four-section format) | `/issues` |
| 4. GO | Human | Moves issues to Ready — that is the GO | — |
| 5. Implementation | AI | Works through Ready issues sequentially, commits locally | `/implement-ready` |
| 6. Code review | AI | Starts a foreign model from `reviewCommand` or `reviewModel` in a fresh session | `/kit-review` |
| 7. Push | Human | Types `push main` — Claude pushes the batch | `/push-main` |
| 8. Merge | Human | Types `merge production` — Claude creates the PR | `/merge-production` |
| Hotfix (Pro, replaces 7 and 8 for one fix) | Human | Types `hotfix production #N` — Claude implements the card on the production state and ships it with shortened checks | `/hotfix-production` |
| Rollback (Pro) | Human | Types `rollback production` — Claude names the previous version, asks once and starts it | `/rollback-production` |

---

## Task without a skill → chapter
<!-- de: d52860a3fcb7 -->

<!-- rule: R-chapter-by-task -->

This is the core of the rule text, every session reads it. The chapters lie under `.claude/workflow/<name>.md`. A skill names the chapters it needs; a session without a skill call reads the chapter of its task according to this table and names at the start which chapters it has loaded. Lane 1 reads only the core.

| Task | Chapter | Lane |
|------|---------|------|
| Implement and complete a work package, start check commands or read their result, write the completion report | `implementation` | 2, 3 |
| Create an issue or document or read its form, title prefixes | `documents` | 2, 3 |
| Work out a requirement, plan, packages, `[Task]` or idea: read project outline and architecture document (Pro) | `big-picture` | 2, 3 |
| Publish or deliver: mandatory checks and their stages, strictness, worktree of steps 7 and 8 | `release` | 2 |
| Start an unattended run or read its state: modes, chain, timeout abort, stuck check, run state (Pro) | `runner` | 2 |
| Goal of a chain, preparation of the publication, check per card, check run (Pro) | `run-goals` | 2 |
| Have a requirement or plan reviewed, findings of the model reviews, history | `reviews` | 2 |
| Maintain the rule text, tools or config, read effort and effectiveness (Pro), AI retro | `maintenance` | 2 |
| Dialog via the board, also without remote operation; remote operation: pacer at the data centre, approval on the board | `remote-operation` | 2 |
| Server as the project's computer | `server` | 2 |

---

## The three stop points (never automated)
<!-- de: e6054916bc56 -->

<!-- rule: R-stop-go -->

1. **GO (step 4):** move the issue to Ready. Claude waits. The exceptions belong to Pro. Exception, exclusively in the implementation stage of the chain under variant B: there the runner itself moves the work packages of the marked card to Ready and starts their implementation without a release per package. The human gave the GO on the marked card — on the requirement or on the plan document — when marking it for variant B. Outside this stage the sentence before applies without restriction — also for packages of a card that ran under variant B earlier. Second: a repair card with the label `kit:repair` that the repair loop created from a red result of the check per card is moved to Ready by the runner itself and implemented without a GO, even when nobody has started a run; it fixes only a finding of that check, every other card of the same plan stays blocked (rule `R-repair-loop`). Third, the publish run fixes the confirmed findings of its first round without a GO (rule `R-publish-run-findings`); fourth, after consent the kit releases technical follow-ups itself (rule `R-pacer-follow-ups`). The GO on the marked card is given by `kit:carry-through` or by a goal from `implementation` on (`goal:implementation`, `goal:push-prepared`); both only take effect together with `kit:night`. The next push (step 7) takes the decisions of the run along. In remote operation the customer gives the GO by a button on the board (rule `R-remote-approval`).

<!-- rule: R-stop-push -->

2. **Push (step 7):** trigger phrase `push main`. Claude does not push autonomously. In remote operation the approval on the board according to rule `R-remote-approval` takes the place of the phrase. **Pro.** The typed phrase `push main unattended` releases the state that is checked green at the end of the publish run, including repairs, on the pacer computer together with the confirmation on the board (chapter `publish-confirmation`); no fourth stop point (chapter `publish-run`).

<!-- rule: R-stop-merge -->

3. **Merge (step 8):** trigger phrase `merge production`. Claude does not merge. In remote operation the approval on the board according to rule `R-remote-approval` takes the place of the phrase. **Pro.** With `push main unattended merge production` the publish run starts `/merge-production` without the typed phrase `merge production`; only the human still merges the pull request.

<!-- rule: R-stop-hotfix-rollback -->

**Pro.** **Hotfix and rollback.** Besides `push main` and `merge production` there are two more typed phrases for a bug in production: `hotfix production` for exactly one approved card and `rollback production` without a card. For exactly one fix, the hotfix phrase replaces both stop points, publishing (step 7) and the release for delivery (step 8); in one go it leads from implementing the card to the tagged state on `productionBranch`. For every other state, steps 7 and 8 apply unchanged. `rollback production` brings the previous version back into operation after asking once. Both exist only interactively; the runner starts neither of them (see W1).

<!-- rule: R-stop-backup -->

No stop point: **backing up.** The typed phrase from `triggers.backup` (default `push backup`, in a German project `push sicherung`) calls `node .claude/kit/board.mjs code backup`. It brings the head of the local `mainBranch` without a check run to `backup/<host>` (German `sicherung/<host>`) and replaces only this branch of its own. Backing up happens only on GitHub, with a build service only with protected main and production branches; if a workflow triggers on the branch, it refuses, naming file and trigger. With `backup.automatic`, in Pro the runner backs up after every package; if backing up fails, nothing stops.

---

## Decide instead of asking
<!-- de: e03e465ee725 -->

<!-- rule: R-only-security-halts -->

**Only security halts.** Within a run, only what touches security or data loss halts. Every other limit runs through and is reported as an entry of the collective report. Details: chapter `runner`, rule `R-halt-groups`.

<!-- rule: R-decide-instead-of-asking -->

A session that writes a document or runs unattended decides every ambiguity outside the stop class itself and records the decision. Interactively it may ask; what the human decides is recorded in the same format.

<!-- rule: R-decision-format -->

**The decision format**, per entry, the numbers run consecutively per document:

```
- E1: <question in one sentence>
  Chosen: <way>. Rejected: <alternative>. Reason: <one sentence, referring to the requirement, the existing state or the order of priorities>. Rollback: <trivial | one file | migration>.
  Reported: <former class>
```

The line `Reported:` only stands where a stop question used to stand.

<!-- rule: R-decision-location -->

| Where | Place of the entries |
|-------|----------------------|
| Plan document | `## Architectural decisions` |
| Work package | `## Context`, one line per entry beginning with `Decision:` |
| Implementation | Completion report, subsection `### Decisions` |

<!-- rule: R-stop-class -->

**The stop class.** Only these questions halt:

1. Data loss or a migration without a way back.
2. Security: permissions, authentication, secrets, network access, also weakening a security check or lowering the configured strictness.

Moving a scope or quality limit (budget, word limit, mark, time frame) is no stop question: the session takes the smallest reversible intervention and reports limit, old and new value and the ways back according to rule `R-collective-report`.

<!-- rule: R-only-stop-class-halts -->

Only a question from this class halts, and every halt carries exactly one question. Everything else — explicitly also edge cases, naming questions, error paths, orders and the question which test is meant — is decided. The former classes contract to the outside, contradiction in the requirement, change to the process and deviation from the business occasion are decided and noted with `Reported:`; with a contract with the other project (form in `CLAUDE-Plan.md`, P14) the session decides only its own side. The arbiter is the order from "Priorities in conflicts of goals"; when in doubt the smallest reversible intervention wins. **A protected file is not a question but an action.** If a package has to change a file only a human may write (the settings under `.claude/`), it halts with the label `kit:protected` instead of `kit:clarify`: with `kit:clarify` a decision is waiting, with `kit:protected` an action. Like the trace label of the check, the label has to be created once per board; only the human may remove it, after making the change themselves. The halt comment begins with `## Protected file` (in a German project `## Geschuetzte Datei`), followed by the part for the PO, names every file with the quoted line after the separator line `### Details for support` and notes as its last line `Label kit:protected gesetzt` or, if the label is missing on the board, `Label kit:protected nicht gesetzt` — the card is only released after a halt with the label set, which the human answers by removing the label. The case is recognised before the start (gate in the runner, `issue brief`, `issue check-form` I8) and, if only the writing fails, in the fallback of the session or in the catch of the runner.

<!-- rule: R-reviews-are-input -->

**Reviews are contributions.** A model review of a requirement, plan or work package delivers findings to the author of the stage; every finding comes with the three additional details from "Findings of the model reviews" — counter-check, its status and the kind of defect —, and the author reads them along before taking it over or rejecting it with one sentence. Whether a stage is finished is said by a command or a human, never by a model marker.

---

## Messages to the PO
<!-- de: b8f792ac2acd -->

<!-- rule: R-po-messages -->

The PO comes from the business side: they give the GO, test and answer stop questions. What applies to the kit's fixed texts also applies to everything a session writes to the PO in its own words; no machine checks it.

<!-- rule: R-po-message-structure -->

**Structure.** A message from the session to the PO begins with the part for them: what happened, whether something is wrong and, per waiting matter, exactly one action, in the order in which it is to be done; if nothing is waiting, it says that there is nothing for the PO to do. Below it, separated and under the line "Details for support", stand paths, commands, logs and branches. A short notice such as the hint at a Pro feature stays at one or two sentences and is not split in two.

<!-- rule: R-stop-question -->

**Stop question.** A stop question says what it is about, gives numbered options with one sentence each on the consequence, and the recommendation with its reason or one sentence on why there is none. A number, the recommendation alone or an answer in their own words counts as an answer.

<!-- rule: R-halt-at-decision -->

**Halt at a decision.** Every halt at which a human decides keeps its fixed heading. Directly below it, everyday language says what it is about, followed by these fixed lines:

```
Question: <the one question>

1. <Option> — <consequence in one sentence>
2. <Option> — <consequence in one sentence>

Recommendation: <number of the option and reason>
```

<!-- rule: R-halt-without-recommendation -->

If the session cannot recommend anything, the line `No recommendation: <one sentence on why there is none>` stands in place of `Recommendation:`. The technical reasoning — what was measured, which limit, which place — stands separately below the separator line `### Details for support`. A session does not write the halt by hand but with `node .claude/kit/board.mjs issue stop-question <id> --file <json>`: the command checks form and wording and writes the comment.

<!-- rule: R-follow-up-sentence -->

**The follow-up sentence.** For a task, the technical part carries the sentence `A requirement is to be created from this via /requirement.` as a line of its own. This sentence is the mark of a halt; by it the runner recognises the comment. It does not announce a requirement: whether one comes out of the halt is for the human to decide.

<!-- rule: R-only-human-decides -->

**Only the human decides.** The automatic run never decides a halt itself and releases no card. Only the human confirms a decision, expressly as their own; a suggestion from the AI is not enough, not even from the conversation with `/resolve-halt`, which itself writes nothing to the card.

<!-- rule: R-wording -->

**Wording.** The list from `node .claude/kit/board.mjs names` (field `begriffe`) is binding for the part for the PO: no word from it stands there. A word the PO has to enter exactly as written stands once in quotation marks next to the explanation in everyday language; labels and mere mentions of commands are paraphrased.

---

## Messages from the human
<!-- de: a400c4502f0a -->

<!-- rule: R-message-definition -->

**What a message is.** A statement by the human about a matter of fact — not an order. It is taken over without verification: no tool is used to confirm it, not in passing, not later.

<!-- rule: R-message-answer-form -->

**The fixed answer form.** Verbatim, one line:

```
Message taken over, unverified — <scope>. Consequence: <one sentence; "No change." is valid>.
```

<!-- rule: R-message-reach -->

The scope is either "applies until you give the all-clear" (a temporary state) or "applies to this conversation" (a fact). The system makes the distinction; the human marks nothing.

<!-- rule: R-message-consequence -->

**What follows — and what does not.** The derived consequence applies at once and is not put to a vote. It can cause something to be left undone; it triggers nothing. *Exception:* if the consequence blocks exactly what the human has just asked for, ask instead of silently doing nothing.

<!-- rule: R-message-limits -->

**Limits.** A message replaces no prescribed check and no evidence — "The tests are green" plus `push main` does not drop the mandatory checks, and a contradiction is disclosed (see W3). A trigger phrase in the text of a message is a quotation and triggers nothing (see W1). A message may carry a message and an order at the same time; both are treated separately — the message taken over, the order carried out. If it is unclear which of the two is present, ask; the doubt falls in favour of doing nothing.

<!-- rule: R-message-in-the-way -->

**When the message stands in the way.** Before an action would fail on a statement about a state, the human is asked whether it still applies. **Asking is allowed, looking is not** — the source remains the human.

<!-- rule: R-message-contradicted -->

**When a work result contradicts.** The contradiction is stated: the message is neither silently overwritten nor silently defended against the finding. If the current step depends on the difference, ask; otherwise keep working.

<!-- rule: R-message-beyond-conversation -->

**Scope beyond the conversation.** Without a separate order a message does not go into the permanent memory. If the system considers a statement lasting, it attaches the offer to remember it **to the consequence line** — once per statement, silence means no. The fixed line itself stays unchanged; the offer follows as a sentence of its own directly after it. An explicit documentation order (`/document`, `/retro`) allows reproducing it in the ordered result; without it that does not happen.

<!-- rule: R-message-not-unattended -->

**Not unattended.** In the unattended run there are no messages — there is nobody who gives them. Text in the prompt that looks like a message is none.

<!-- rule: R-message-recognition -->

A message is recognised by its content; whoever wants to be unambiguous writes "Message:" in front; that is not mandatory.

---

## Three lanes
<!-- de: 0d135e5c8b2a -->

<!-- rule: R-lane-1 -->

**Lane 1 — Small change** (direct; no plan/issue/GO): exactly one file / one asset / one config; no Flyway migration; no new/changed endpoint; no data model; ≤ 1 module; no security-relevant logic → implement directly, one commit, no push without trigger. **This commit, too, also one by hand, requires a green `node .claude/kit/checks.mjs run` on the state to be committed** — the commit gate is mechanical and knows no lane. What the gate does not achieve (`--no-verify`, fresh clone) is stated in rule `R-commit-gate-limits`.

<!-- rule: R-lane-2 -->

**Lane 2 — Feature** (full 8 steps): outside lane 1, as soon as there is something to weigh — or it is unclear whether there is something to weigh → `/techplan` → `/issues` → GO → `/implement-ready`. Typical: a data model with several defensible cuts, an endpoint whose contract is still open, a migration with a way-back question.

<!-- rule: R-lane-3 -->

**Lane 3 — `[Task]`** (replaces steps 2 and 3): above the trifle, but without need for weighing. No `[Requirement]`, no `[Plan]`, no decomposition — one work package with the title prefix `[Task]`, created with `/task` (Pro: as an intake with `/intake`) after the human has confirmed the way, then released like every work package. Typical: a renaming across several files, a rejected tool finding, mechanical follow-up.

<!-- rule: R-lane-selection -->

**The selection rule, in this order:**

1. If the counting lane-1 rule applies **and there is nothing to weigh**, lane 1 applies.
2. Otherwise the need for weighing decides: there is something to weigh if **several defensible ways** are open. A finding with exactly one correct outcome is no weighing. With a need for weighing lane 2 applies, without it lane 3.
3. If it is **unclear** whether there is something to weigh, lane 2 applies.

<!-- rule: R-lane-scope-not-decisive -->

Scope alone does not decide: a change to twelve files without weighing is lane 3, an architecture change to a single file with several defensible cuts is lane 2.

<!-- rule: R-lane-meta-rule -->

**Meta rule:** before starting every new task, name the lane out loud ("This is lane 1/2/3, I …"); when in doubt lane 2.

---

## Kanban board (5 columns)
<!-- de: 85102648b9a0 -->

<!-- rule: R-board-columns -->

| Column | Meaning | Who moves |
|--------|---------|-----------|
| Backlog | Idea or issue with open questions | Both |
| Ready | Released, counts as GO | Only the human (exceptions in Pro: implementation stage of the chain under variant B, repair cards with `kit:repair` and follow-ups after consent) |
| In progress | Current work, one issue at a time | AI at the start |
| In review | Locally finished, not pushed | AI at completion; origin documents: the kit, when the plan is through |
| Done | Human has tested, push done | Only the human (exceptions: `R-consolidate`, `R-consolidate-human`) |

---

## Git workflow (strictly binding)
<!-- de: ac886d233af5 -->

<!-- rule: R-git-workflow -->

1. Claude commits locally, does NOT push automatically, except for backing up under rule `R-stop-backup`. Every commit — also lane 1, also by hand, also from a GUI client — requires a green `node .claude/kit/checks.mjs run` on the state to be committed; a tool without `node` in the PATH is rejected, not let through.
2. The human tests locally (start the dev server, click through the golden path).
3. The human types `push main` — Claude pushes to `mainBranch`.
4. The human tests on the test server.
5. The human types `merge production` — Claude creates the PR `mainBranch -> productionBranch`.
6. The human merges the PR.

<!-- rule: R-git-absolute -->

Absolutely binding:
- No force push to `mainBranch` or `productionBranch` without an explicit individual instruction.
- Hooks (pre-commit / pre-push) are not bypassed with `--no-verify` without an explicit individual instruction; unattended there is no individual instruction.
- `productionBranch` is never pushed directly.

<!-- rule: R-commit-gate-limits -->

**What the commit gate does not achieve.** `--no-verify` bypasses it (the line above forbids that, mechanically nothing prevents it), and a fresh clone only has it after an installer run or `git config core.hooksPath .githooks` — the files travel along, the activation is local git config. In both cases **unattended** (Pro) the assessment of the runner applies, which turns missing or red evidence into a failure — **interactively nobody steps in**. There the line above remains the only rule.

---

## Long texts to the board
<!-- de: fd0e3643c920 -->

<!-- rule: R-board-text-via-file -->

**Every text a session writes to the board goes via a file outside the project directory — never in the command itself.** First `printenv TMPDIR` — if empty: `mktemp -d` once per session, at the end `rm -rf <tmpdir>` —, then piece by piece `cat >` and `cat >>` into `<tmpdir>/<name>.md`, then a call with `--text-file` or `--body-file`. Four rules, each with evidence behind it:

<!-- rule: R-board-text-6000-chars -->

1. **At most 6,000 characters per tool call**, not per file. The 6,000 are an **observation** of 2026-09-10 in the kit repo: calls up to 9,722 characters went through, from 10,154 on the command parser rejected them — also a `cat >>`, not only the board call.

<!-- rule: R-board-text-literal-path -->

2. **The target path stands verbatim in the command, never as a variable.** A variable redirect is rejected unattended as "path is runtime-determined".

<!-- rule: R-board-text-shell-only -->

3. **Only the shell, no file-writing tool.** Unattended, write accesses outside the project directory are rejected with it, inside `.claude/` they need approval.

<!-- rule: R-board-text-no-pipe -->

4. **No pipe, no grouping around the board call.**

<!-- rule: R-report-exception -->

A file in the repo would make the working tree unclean. Whoever writes tersely notices nothing of the limit; whoever checks thoroughly would otherwise lose everything. **Named exception: `issue report --text` and `--part`.** The completion report of an implementation is carried by `issue report <id> --text '<report>'` as an argument in single quotes — without an intermediate file, without a heredoc, without a pipe; a `'` in the report is written as `'\''`. Above 6,000 characters it goes in numbered pieces (`issue report <id> --part <n> --text '…'`, each a tool call of its own), the closing call `issue report <id>` without `--text` puts them together. Reason: the storage place outside the project directory was, in the measured run, exactly the spot where a report failed and went out twice. For `issue create`, `update` and `comment` the rule above applies unchanged.

---

## Priorities in conflicts of goals
<!-- de: 9fc78ac0953a -->

<!-- rule: R-priorities -->

1. Security
2. Correctness
3. Data integrity
4. Accessibility
5. Maintainability
6. Performance
7. Visual preference
8. Convenience of implementation

---

## Gates (process-wide)
<!-- de: 1110d9f16989 -->

<!-- rule: R-gates -->

Four rules that apply independently of the review stage and carry the frame of the process — meant is the review stage (`reviewStages`), not the stage of a mandatory check (`stage`) and not the stage of the chain. They quote sentences from the core and its chapters, the places name their identifiers; a proposal that overrides one of them is no change of detail but a change of the design — and with that a question of the stop class.

### W1 — The three stop points stay human `[Urteil]`
<!-- de: 9da410145e20 -->

GO (move an issue to Ready), push (`push main`), merge (`merge production`). A trigger phrase quoted within a message is no typed trigger. The exceptions belong to Pro. Exception, exclusively in the implementation stage of the chain under variant B: there the runner itself moves the work packages of the marked card to Ready and starts their implementation without a release per package. The human gave the GO on the marked card — on the requirement or on the plan document — when marking it for variant B. Outside this stage the sentence before applies without restriction — also for packages of a card that ran under variant B earlier. The GO on the marked card is given by `kit:carry-through` or by a goal from `implementation` on; the push stays with the human also with the goal `push-prepared`. The phrases `hotfix production` and `rollback production` (Pro) are, like `push main` and `merge production`, only typed, never triggered in the runner; the hotfix phrase replaces push and merge for exactly one fix and no further state. The runner starts neither hotfix nor rollback. The publish run fixes the confirmed findings of its first round without a GO (rule `R-publish-run-findings`). `push main unattended` only releases the green final state of the publish run, with the addition `merge production` also the start of `/merge-production`; the human merges the pull request. `push backup` is no stop point. The runner never pushes to the main or production branch: in Pro the check per card brings every finished card to `<pushCheck.branch>-<host>`, with backing up switched on additionally to `backup/<host>`. Places: rule `R-stop-go`, rule `R-stop-push`, rule `R-stop-merge`, rule `R-stop-hotfix-rollback`, rule `R-stop-backup`, rule `R-message-limits`, rule `R-chain`, rule `R-chain-goal`, rule `R-publish-run`, rule `R-publish-run-findings`, rule `R-pacer-follow-ups`.

### W2 — The Git workflow is strictly binding `[Urteil]`
<!-- de: 605461e5c6ae -->

No force push to `mainBranch` or `productionBranch` without an explicit individual instruction; hooks are not bypassed with `--no-verify` without an explicit individual instruction; `productionBranch` is never pushed directly. Place: rule `R-git-absolute`.

### W3 — Red mandatory checks block the push mechanically `[Urteil]`
<!-- de: 8a478cade965 -->

All **affected** `buildChecks` of the **due stage** run green before pushing; untouched areas are left out with evidence, and a check that cannot be run locally is noted in the completion report, not concealed. The mechanics stay unchanged and hard, only their scope depends on the point in time: **No mandatory check drops out of the overall process**: every check of every stage runs **once** before the release — package and push stage at `push main` or in the preparation of the chain for exactly the commit `push main` takes over unchanged; in Pro with a build service they run in the check per card, whose green checked commit `push main` publishes unchanged, otherwise in the build service at `push main` on the check branch; the merge stage runs at `merge production`. The preparation belongs to Pro. No commit without green evidence, no takeover of a red or changed state. A check that was first red and then green in the single repetition has passed; red and red blocks. A proposal that turns a check into a recommendation or lowers a threshold lifts the mechanics. **A quality measurement below its mark is reported and does not halt** — **no fourth stop point**, no decision place of its own; lowering the mark remains a lowering of the strictness. **The only exception to the point in time is the hotfix** (`hotfix production`, Pro): the checks with `deferOnHotfix`, static analysis and the review run only after delivery, and the next `push main` catches them up; all others run before, and a red run blocks there too. Places: rule `R-affected-checks-green`, rule `R-checks-staged`, rule `R-no-mandatory-check-dropped`, rule `R-quality-measurement`, rule `R-push-stage-commit`, rule `R-red-check-retried-once`, rule `R-hotfix-checks-after-delivery`.

### W4 — The order of priorities in conflicts of goals `[Urteil]`
<!-- de: a08b16229aaa -->

Security, correctness, data integrity, accessibility, maintainability, performance, visual preference, convenience — in this order; it is the arbitration for every conflict a document does not decide itself. Place: rule `R-priorities`.
