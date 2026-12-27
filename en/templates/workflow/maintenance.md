<!-- SPDX-License-Identifier: MIT -->
# Chapter maintenance — maintaining the process
<!-- de: a62270d0506b -->

Whatever is not marked as Pro belongs to Community.

## Rule in the text or rule in the tool
<!-- de: f596eb18af26 -->

<!-- rule: R-rule-kinds -->

Every rule of a supplied instruction is of one of two kinds. The kind decides where it belongs.

<!-- rule: R-operating-instruction -->

**Operating instruction.** It says how a tool is to be operated. Following it can be read from output or result, and a tool could carry it out in place of the reader. Example: read the real return value of the check command, not that of a chain the reader builds around the call. An operating instruction belongs in the tool — in the text it is a request every session has to follow anew.

<!-- rule: R-judgment-rule -->

**Judgement rule.** It demands a decision or an attitude in the individual case. Example: if the coverage report lies below the agreed target, show that as a signal instead of silently waving it through. A judgement rule stays in the text — a tool could only guess it.

<!-- rule: R-mixed-rules-split -->

**Mixed rules are taken apart, not rounded.** The time-frame rule for long check commands carries both: "an abort at the clock appears as a failure" is an operating instruction and enforceable — the tool then leaves behind an unfinished, non-green summary. "Set a generous time frame" is a judgement rule and stays in the text, because a tool cannot give itself more time than its caller grants.

<!-- rule: R-kind-not-transferability -->

**The kind says nothing about transferability.** An operating instruction does not become a judgement rule just because a tool can only partly ensure it. The transferable part moves, the rest stays named in the text — and remains an operating instruction.

<!-- rule: R-yardstick-scope -->

The yardstick applies to all supplied instructions, also to those that remain unchanged today: it is the source against which an instruction is read, not just a note on the one being converted right now.

<!-- rule: R-lint-config-justifies-itself -->

**The lint configuration justifies itself.** When a recurring class of findings becomes a guard rail, how its admission runs and how whole `recommended` sets are decided belongs in the head of the project's lint configuration, next to the rules themselves — not here.

---

## Tools beside the process
<!-- de: 066a4806e8dd -->

<!-- rule: R-tools-beside-process -->

The eight steps above are the process from the white paper. What stands here is a tool of the kit: helpful, often used — but **the process runs without these skills as well**. They therefore carry no number; a number would claim an order and an obligation that do not exist.

<!-- rule: R-tools-supplementing -->

**Supplement the process**

| Skill | What for |
|-------|----------|
| `/session-start` | Session start: load the memory vault, fetch the state of the project |
| `/triage` | talk an idea through with the human and bring it onto the chosen lane |
| `/requirement` | Requirement as a business issue for grooming with the PO |
| `/issue-review` | have a requirement, a plan document **or** a work package checked — one command, three stages |
| `/groom` | decide the open questions of a reviewed business plan with the PO: all at once with recommendations, the human objects only where needed |
| `/resolve-halt` | talk through a halt with the human, in Pro also one of the automatic run; writes nothing to the card |
| `/retro` | AI retrospective, consolidate memory |
| `/document` | Session end: write the daily log and the project note |

<!-- rule: R-tools-replacing-steps-2-3 -->

**Replaces steps 2 and 3**

| Skill | What for |
|-------|----------|
| `/task` | Requirement without need for weighing as a single work package `[Task]` |

<!-- rule: R-tools-replacing-step-5 -->

**Replace step 5 with a finer gait**

| Skill | What for |
|-------|----------|
| `/implement-next` | exactly one Ready issue instead of the whole column |
| `/implement-test` | only the red tests, stop before the implementation |
| `/implement-done` | implementation against the prepared red tests |

---

## Effort of the process
<!-- de: 6bc4ca378725 -->

<!-- rule: R-effort-report -->

**Pro.** Every unattended run writes its evaluation to `.claude/aufwand.md`; it lies there completely, even if nothing stands out. A finding appears unasked at exactly two places: in the closing block of the run log `.claude/night-run-<date>.log` and at the start of `/push-main`. The finding holds nothing up anywhere and is no gate. At the start of every run the runner deletes the daily logs `.claude/night-run-<date>.log` and the run folders under `.claude/protokolle/` that are older than `night.logRetentionDays` days (default 14); `night-run-*.json` and the `.tsv` files with the key figures remain.

<!-- rule: R-effort-terms -->

**Pro.** Three terms carry the evaluation: **thinking** is the time in which the model works; **tool work** is the time in which something else works for the run; a **check** is an entry from `buildChecks`, multiple executions of the same entry are summed up. Time that cannot be assigned to either side is a third item of its own.

<!-- rule: R-implementation-target-mark -->

**Pro.** A block of its own shows the **target mark of the implementation**: how many implementations lie above the mark of the respective run and by how much, averaged over the overruns. Timeout aborts stand separately in it and enter no average — their completion time is unknown.

<!-- rule: R-effort-config -->

**Pro.** Number of runs and thresholds stand optionally in the config block `workload`; if it is missing, the built-in defaults apply.

---

## Effectiveness of the checks
<!-- de: 045cea3493ff -->

<!-- rule: R-effectiveness-report -->

**Pro.** What the mandatory checks yield stands in `.claude/wirksamkeit.md` for humans and in `.claude/wirksamkeit.json` for the output places; both lie there completely, even if nothing stands out. Per check it says how often it ran, how often it objected and how much time it cost, plus the rate of returns from "In review". A finding appears unasked at the same two places as the effort finding: in the closing block of the run log and at the start of `/push-main`. The finding holds nothing up anywhere and is no gate.

<!-- rule: R-effectiveness-terms -->

**Pro.** Four terms carry the evaluation: an **execution** is a run of a check for a work package — one line in the execution log; a **run** is an unattended run; **objected** means that an execution did not end green — a check that did not even start is no execution; a **return** is every move from "In review" back, no matter who triggers it. From this follows the difference that matters: "never objected" is a result of many executions, "not run" is none at all — only the first says something about the check. A **flaky** check is one that was first red and then green in the single repetition: such a pair counts as one flake and not as an objection; red that stayed red in the repetition counts as one objection, red without repetition as before, and taken-over results create no cases. From three flakes in the time window on, a check is marked as a **repair candidate** — information, not a gate.

<!-- rule: R-completion-scope-metrics -->

**Pro.** What reducing the completion scope yields stands there as a key figure block of its own: the **average check time per card** — calculated over the **completion runs** of this card —, next to it the comparison value the same runs would have cost without the omissions of the completion, and per omitted check what it cost at publication. The reference quantity is the card, not the run; an average per run would be a different number. Only completion runs count — check times during the work and at publication stay out. If the basis is missing, it says "not measured" and no 0. Like the rest of the report the block is information and not a gate.

<!-- rule: R-effectiveness-config -->

**Pro.** Window, rate and minimum quantities stand optionally in the config block `effectiveness`; if it is missing, the built-in defaults apply.

<!-- rule: R-effectiveness-measurement-limits -->

**Pro.** Two measurement limits belong to the picture: the post-check of the runner runs past `checks.mjs` and therefore does not count; the salvage pre-check, by contrast, runs `checks.mjs` and counts (since Issue #919). And a card the kit never moved does not stand in the denominator of the return rate — what came about without the process, the process does not measure either.

---

## Finding density of the code analysis
<!-- de: dbcc9d2fbdb2 -->

<!-- rule: R-finding-density -->

**Pro.** **Finding density of the code analysis.** The rule applies in Pro with the check per card in the build service (`pushCheck.location` `buildService`); in Community and in Pro without a build service nothing changes. With every verdict of the code analysis, green or red, the measuring step "Measure code analysis findings" (in German „Funde der Codeanalyse messen“) runs: it writes the findings of the new code in the fixed form from rule `R-card-code-analysis` (`Finding:`, `Findings incomplete:`) and the line `Changed lines: <n>` (in German `Geänderte Zeilen: <n>`) — counted only in files the code analysis assesses, without tests — and ends green; with GitLab it is a job of its own with this name. Findings of the types `BUG`, `VULNERABILITY` and `CODE_SMELL` count; `SECURITY_HOTSPOT` does not count. A verdict is incomplete with `Findings incomplete:`, with a finding without a type or without the line `Changed lines:`. Each machine keeps its verdicts since the last publication in `.claude/befunddichte.json`. The first verdict of a card is the one of the first full check that contains the card, whichever machine the card was made on and whether the check ran in the publish run, on `push main` or by hand. If this check contains several cards and a finding cannot be attributed to any of them, the reason `not-attributable` below applies; taking out the commit of a finding card counts like any removal (`cards-removed`). `worktree.mjs attempt` completes the measurement on the outcome `pushed`, exactly one per publication, and sends it as raw numbers to the configured Toolbox tracker; a failed send stays in the queue and is repeated on the next pass. A measurement does not count and then names its reason: `no-measurement` (the verdict carries no measuring lines), `missing-before` (no verdict before the first fix), `missing-final` (no verdict about the published state), `cards-removed` (cards taken out before publishing), `incomplete` (a verdict is incomplete), `not-attributable` (the findings cannot be attributed to the cards). If the project's own analysis gave the verdict (line `Analysis:` from rule `R-card-code-analysis`), the message carries `analysis` with `own` and `analysisSince` with the day of the switch as `YYYY-MM-DD`; if both are missing, the measurement comes from SonarQube. If the first verdict and the published state come from different analyses, the measurement does not count (`missing-before`) and carries `analysis` with `mixed`, along with `analysisSince`. The measurement is information: it halts nothing and releases nothing.

---

## Config (.claude/workflow.config.json)
<!-- de: 3b117e3c4de2 -->

<!-- rule: R-config -->

The file is the only project-local place the skills read from. Fields: `codeHost` (github | gitlab | local) and `issueTracker` (github | gitlab | local | toolbox); `buildChecks` with optional `checkAreas` for area-related checks, optional stage `stage`, optional quality measurement `quality` and optional `notAtCompletion` for checks the completion of a single work package does not have to carry; `mutationCommand` (or empty); `strictness` (`light` | `normal` | `strict`, default `normal`) with `strictnessOverrides` and `mutationQuality`, see "Strictness (strictness)"; `mainBranch` and `productionBranch`; `reviewScope` (`diff` or `all`) and exactly one of `reviewCommand` (foreign CLI) or `reviewModel`; `triggers` for GO, push and merge, plus `triggers.hotfix` (default `hotfix production`) and `triggers.rollback` (default `rollback production`); `local.issuesDir`; **Pro:** `hotfixMinutes` (target of the hotfix in minutes, default 20), `runsInstance` (`false` for a project without a live instance, then the rollback-point halt and rollback are dropped; default `true`) and per `buildChecks` entry `deferOnHotfix` (the check runs only after delivery on a hotfix; default `false`); optionally `issueReview` with `reviewers`, `pairs` and `reviewStages`. Personal deviations belong in `.claude/workflow.config.local.json`. An example per stack and the field description stand in the kit documentation, section "The config file". A file that still carries the German field names keeps working; the kit writes only the English ones.

**What a setting is.** A setting exists only where a project decides something. There are two kinds: "Needed at setup" — what the kit cannot guess and every project states itself — and "Default suffices" — the kit ships a fitting default, a project changes it when it has a reason. Not a setting are fixed defaults (time limits and retries, thresholds of the evaluations, labels on the board, typed phrases), values the kit derives from another setting, and values the kit manages itself. A fixed value always applies with its default value and cannot be set; if it stands in the file, the kit drops it on load. Which kind a setting has is decided solely by the catalogue `kit/board/config-arten.mjs`, one entry per setting; a new setting gets its kind there before a reader uses it. The update removes set fixed entries from the file and reports per entry the name, the previous value and the value that applies from now on.

---

## Confirmed task board
<!-- de: 9737bc558507 -->

<!-- rule: R-confirmed-board -->

The kit sends an access key for the task board only to the address recorded as confirmed on the machine outside the project: the field `host` in `<TBX_CONFIG_DIR | ~/.config/toolbox-cli>/config.json`, whichever access source the key comes from. The address in the shared settings alone never suffices. The ways there are setup, the update, the step `tracker confirm` of the board command (`node .claude/kit/board.mjs tracker confirm`) and the login with `tbx auth login`, which writes the same place. **No silent remembering:** only a human at the terminal can confirm, never a session (set `KIT_AGENT_MODEL` or `KIT_APP_SESSION`); there is no option for it, piped input does not count as an answer, and the default is No. Only `https://…` or `http://` on the own machine (localhost, 127.0.0.0/8, [::1]) can be confirmed. If the confirmation is missing or does not match the address in the shared settings, session start and committing show the message and carry on; in Pro, automatic runs abort before the first access to the board and name the reason on the machine and in the desktop app, not on the board. The completion of a package whose pinned places can be read neither confirmed from the board nor from the file `.claude/berichte/<n>.festgeschrieben.json` stays red, and its commit does not succeed; every other commit succeeds. **Pro.** The setup check, `update run` and `update all` (at most one question per call), the pacer, the publish run and the check per card name the same missing or mismatched confirmation; the three runs abort before the first access to the board.

---

## Allowed reviewer programs
<!-- de: 3f73e019b6ee -->

<!-- rule: R-allowed-reviewer-program -->

A foreign reviewer program from `reviewCommand` or `issueReview.reviewers`, whether from the shared or the personal settings, starts only if the human has allowed exactly this call on this machine: the program at the place where it is found and all arguments after it including the read limit. If anything in it changes, the permission no longer applies; if only the program itself changes, it still does. Reviewers with `kind: claude` need no permission. The permission is stored outside the project in `~/.config/claude-workflow-kit/pruefprogramme.json` and applies on the machine to every project; a change to the settings never allows anything. **Only a human allows and revokes:** at the terminal with `node .claude/kit/board.mjs reviewer confirm` and `reviewer revoke`, at setup and on the update, never a session (set `KIT_AGENT_MODEL`, `KIT_APP_SESSION` or `CLAUDECODE`). The default is No, and there is no option that skips the question. What cannot be allowed: a call whose program or named file lies in the project, starters such as `npx`, an interpreter such as `node` or `python3` whose first argument is not the absolute path of a script outside the project (otherwise it loads code from the project through `-m` or `--require`), and entries with variables through which a program loads foreign code. Without permission the reviewer drops out and the run continues; the message and the collective report name the reason and the step. If no reviewer runs for a review, the review does not count as done. **Pro.** The human can also allow and revoke in the dialog of the app, only for the machine it runs on. The setup check names a reviewer program that is not allowed, with the step; `update run` and `update all` ask about every call not yet allowed, at most once per update call about the same one.

---

## AI retro (every 1-2 weeks)
<!-- de: 4e7e16a4690c -->

<!-- rule: R-retro -->

`/retro` starts the AI retrospective. Four questions:
- Where did the human-AI collaboration get stuck?
- Which memory entries are outdated?
- Which workflow rule needs sharpening?
- What do the numbers say? (overturned decisions of unattended runs, stop questions, requirement to GO, GO to push)

<!-- rule: R-retro-output -->

Output: concrete changes to memory files and CLAUDE*.md files, plus the key figures as a table.
