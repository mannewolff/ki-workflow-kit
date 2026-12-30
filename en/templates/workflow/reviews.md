<!-- SPDX-License-Identifier: MIT -->
# Chapter reviews — review of requirement and plan
<!-- de: 578722751d73 -->

Whatever is not marked as Pro belongs to Community.

## Review of requirement and plan
<!-- de: c27f9668254a -->

<!-- rule: R-reviewed-documents -->

What gets checked are the requirement and the plan document: `/issue-review` has them read by models that did not write them; how many, says `reviewStages`. A work package is not checked by default — whoever wants it calls `/issue-review #N`. The switch `issueReview.requiredBeforeReady` remains for projects that want the gate; switched off is the rule. With `issueReview.requiredBeforeReady` set, in Pro the runner puts unchecked Ready issues back.

<!-- rule: R-issue-review-call -->

**The call is always the same: `/issue-review #N`.** Which stage applies — requirement, plan document or work package — the skill reads from the title prefix; there is deliberately no command of its own per stage. That applies interactively just as unattended: a plan document can be checked interactively at any time. The marker the check leaves behind is a trace and not a release. Besides, the check sets the label `review:done` as a visible trace on the board; it has to be created once per board (GitHub and GitLab as a repo label, kanban-kit via `POST /api/boards/{boardId}/labels`).
The label remains a trace of the check and does not release the content; the chain does require this trace as a precondition, though — a marked card without `review:done` is skipped even if it carries the chain label; that applies to the requirement as well as to the plan document. Alongside it, the label `kit:clarified` shows on the board that no question to the PO is open on a business requirement; `/issue-review` and `/groom` set it as soon as the first line under `## Offene Fragen an den PO` begins with `Keine`. It is a help, not a criterion: the chain keeps checking the note, not the label. Only the human removes it. A business requirement can also wait for an external event, say until a tariff can be chosen. What counts is the line `Waiting for event: <reason>` in the section `## Goal`; the label `kit:on-hold` shows the waiting on the board and is a help, not a criterion. `node .claude/kit/board.mjs issue hold <N> --reason "<reason>"` sets line and label, `issue hold <N> --lift` removes both. Only the human lifts it, the kit never does. As long as the line stands, the chain skips the requirement and every plan for it and names the reason in the report; `kit:night` stays on the card and applies again after lifting. Waiting is not an open question: no answer is missing, an event is. `kit:clarify` and `## Open questions for the PO` stay separate from it, `--lift` touches neither of them. The check run keeps running, and lifting needs no new check.

<!-- rule: R-review-resume -->

**A round left lying is incorporated, not checked again.** A round is left lying if the latest `## <stage>-Review, Runde <n>` carries at least one reviewer block and no incorporation of the same round follows it, not even as a halt. Only a review comment that `issue comment` wrote and recorded as proof in the main copy can count; the kit does not resume a foreign one, one changed afterwards or a further copy of a genuine one, and the review runs as usual. Then `/issue-review` starts no reviewers but incorporates this round, interactively as well as unattended. If the body already carries the marker of the stage from the date of the round on, it only writes the incorporation comment, the booking and `review:done` afterwards; if the body was changed without a marker, it checks again. If a triggered check ends with a round left lying, the pacer books no failure once, and the next pass incorporates; if this attempt fails too, the failure counts.

---

## Findings of the model reviews
<!-- de: 95fe40cf7f67 -->

<!-- rule: R-finding-structure -->

**Structure of a finding.** Every finding of a model review provided by the kit — requirement, plan, work package, code — carries, besides severity, location and suggestion, three further details: the observation that would refute it; the status of this counter-check, `geprueft, bestaetigt` (checked, confirmed) or `nicht geprueft` (not checked); and its kind of defect. A finding refuted by its own counter-check is not reported. A finding KRITISCH or WICHTIG of the code review also carries `Folge: <sentence in everyday language>` (consequence), what can go wrong; the line stands on its card. If it is missing, nothing halts. The form words of the findings (`KRITISCH|BLOCKER|WICHTIG|HINWEIS`, `Fundstelle:`, `Vorschlag:`, `Gegenprobe:`, `Folge:`, `Art:` and the kind names) are machine words and stay German in every project language.

<!-- rule: R-finding-kinds -->

**The list of kinds has exactly one wording:** `node .claude/kit/board.mjs issue-review kinds`. This section does not list the kinds itself but refers to the command — two places drift apart as soon as a kind is added or changes its name. A project adds no kinds of its own.

<!-- rule: R-finding-form-no-gate -->

**No gate comes out of this form.** A finding without a counter-check or with a missing detail holds nothing up. If a detail is missing, it is requested from the delivering reviewer exactly once; if it stays missing, the finding block carries `Angaben: unvollstaendig` (details: incomplete) and is incorporated anyway.

<!-- rule: R-finding-terms -->

Four terms carry the findings and in Pro their evaluation: a **finding** is a reported objection of a model review; the **counter-check** is the observation that would refute the finding, together with its status; the **kind** is the classification from the fixed list; an **occurrence** is a taken-over finding with a confirmed counter-check — unchecked, incomplete and rejected findings are no occurrences.

<!-- rule: R-finding-measurement-limits -->

**Pro.** Two measurement limits belong to the picture here as well: findings written before the introduction of this form do not count and are not classified retroactively. And bookings made in the worktree of a crashed run are lost — `worktreesAufraeumen` in `kit/night.mjs` clears leftover worktrees at the next start, together with everything still waiting unsaved in them.

<!-- rule: R-finding-question-program -->

Findings stand completely on the card in both editions. **Pro.** **Only the finished program counts for the question about a check.** For the kinds `sicherheit` and `konvention` (field `nurProgramm` in `node .claude/kit/board.mjs issue-review kinds`), only findings in the finished program count for the question about an automated check: from the security check, the code review and the check for faithfulness to the assignment before publishing, both at a manual `push main` and in the publish run, and from a manually started code review. Security counts per attack type; a finding counts once per new task or per task reported again for the first time. At most one idea with this question is open per attack type; it is answered in Done or with a comment of the kit `Fortsetzung:` or `Abgewiesen:`. Findings from requirement, plan and task stay in the evaluation. Counting holds nothing up; if it fails, one sentence appears in the report.

---

## Measuring the findings
<!-- de: cdb9583877e1 -->

<!-- rule: R-finding-measurement -->

**Pro.** **A finding is measured against facts before it becomes a card.** Every finding KRITISCH and WICHTIG from the code review and the order-fidelity check (rule `R-card-order-fidelity`) is measured, between evaluation and booking and only on the automatic path: in the publish run and on a manual `push main`. A manual `/kit-review` stays without measurement and without cards. The assessment of a model is no measurement, neither the reviewer's nor another one's. **Evidence:** the reviewer supports every finding with a line `Beleg:` (evidence) in one of three forms.

- `Beleg: Urteil` (verdict) applies only to a finding that objects to a result of the check: the kit compares with the verdict of the check for exactly the commit read; green refutes the finding, red confirms it, without a verdict it stays unresolved. On any other finding this form is unresolved.
- `Beleg: Stelle <datei>:<zeile> „<Wortlaut>“` (location with file, line and wording) — the kit reads the file in the commit read; if the wording is there, the finding is confirmed, otherwise it failed.
- `Beleg: Test` with a code block — the finding is confirmed only if the test loads and fails at an assertion; if the test is green, the finding failed; a load error, a crash, a timeout, a missing setting or a load error that cannot be told apart from a failed assertion leave it unresolved.

Without a line `Beleg:` the finding is unresolved. **Four outcomes:** confirmed, failed, unresolved and unmeasured (in German bestätigt, durchgefallen, ungeklärt, ungemessen). Only a confirmed finding becomes a card; a failed or unresolved finding becomes none and stands with finding and reason in the final message of the publish run or in the result of `push main`, and the human decides. **Exception security:** findings of the role `sicherheit` are never measured. Findings of the code review and of the order fidelity of the kind `sicherheit`, whatever their severity, and findings KRITISCH of the code review without a recognizable kind from the fixed list of kinds are unmeasured: they become cards in the backlog as today, halt where they halt today, never count as confirmed and are never fixed within the run. A finding WICHTIG without a recognizable kind is measured. **Limit of the evidence "location":** the kit only measures that the quoted wording stands at the named location; whether it carries the finding is read afterwards by the implementing session or by the human at the card, which names quote and location. For `fehlt` (missing) and `unbelegt` (unproven) of the order fidelity a location does not count, because what is missing cannot be quoted: `fehlt` needs a red test or the verdict, `unbelegt` stays unresolved without such evidence. **Place of the test:** the test of an evidence never runs in the process of `board.mjs`, `night.mjs` or `worktree.mjs code-review-run`, because these are exempt from the shielding. The kit puts each test under a file name of its own into a throwaway worktree of its own of the commit read, outside the temp directory, and starts one session per test there, which calls `node .claude/kit/checks.mjs finding-test --file <datei>`; it reads the proof after that session has ended and removes the worktree before the next test begins, so that no test reaches the proof or the file of another. **The shielding is a precondition:** the kit writes the settings of the session itself (sandbox on, no command outside it) and hands them to it at the start. If the platform runs without a sandbox, a managed setting switches it off, or a settings file the session reads names an exception from the sandbox or an extended write list, no session starts and the finding is unresolved; `checks.mjs` runs the test with the optional setting `findingMeasurement.testCommand` (placeholder `{file}`) and a deadline of its own and writes a proof per file. The kit reads this proof alone; what the session says does not count, and a missing proof is unresolved. Without the setting there is no evidence "test".

---

## Audit of the existing system
<!-- de: a7d9ac30d9cd -->

<!-- rule: R-audit -->

**Pro.** **An audit of the existing system reads a whole system after a yes and delivers a list of findings with evidence.** It applies, in this order:

- **Proposal and yes.** Before reading, the audit makes a proposal: the areas of the system with their number and size, the perspectives security, maintainability and test coverage, the estimated range and a cap in US dollars, the estimated duration as an indication next to them, and model and provider of the cross-reading; if excerpts of the system go to another provider, the proposal says so. The human chooses areas and perspectives and confirms range and cap with a yes. Before the yes the audit only determines areas and sizes, and no file is created in the project; a no ends it.
- **Read only.** The audit changes nothing in the system, runs nothing from it, not even its tests, and creates no task and no idea. Its sessions read shielded: sandbox on, no command outside it, only tools for reading and searching, neither hooks nor tool connections of the state under review, no access credentials of the caller. If the shielding cannot be established, the audit does not start and names the missing boundary.
- **State.** An audit reads exactly one commit, that of the proposal, in a working copy of its own; uncommitted changes do not belong to it. First reading, counter-check and cross-reading judge the same state, and the list of findings and the summary name the commit.
- **Form of a finding.** Every finding names area, location, evidence, severity (KRITISCH, WICHTIG or HINWEIS), perspective and the counter-check with its result: the assumption that would refute it, where it was looked up and what was found there. A finding KRITISCH or WICHTIG names the occasion on which the defect takes effect and the consequence, for security the attacker, the boundary crossed and the consequence. The severity is measured by the consequence: maintainability KRITISCH if an obvious change to a central part damages something else unnoticed with high probability, WICHTIG if changes in the area become considerably more expensive or more error-prone; test coverage KRITISCH if a case is without a test whose failure loses data, crosses a security boundary or concerns money, WICHTIG if a functionally central flow is without a meaningful test; otherwise HINWEIS.
- **Evidence check and cross-reading.** The kit checks per finding that the named location exists in the state and the quoted wording stands there (evidence "location" as in rule `R-finding-measurement`). Every finding KRITISCH or WICHTIG that passes this check is cross-read by a second model; it checks the evidence at the location, and its agreement alone does not replace the counter-check. What counter-check, evidence check or cross-reading does not confirm does not stand in the list of findings but in the part "nicht bestätigt" (not confirmed) with the reason, after the cross-reading with the reasoning of both. A HINWEIS is not cross-read and carries this note.
- **Cap.** Counter-check and cross-reading count towards the cap; a session starts only if its estimate fits into the remainder. Once the cap is reached, the audit ends: the list of findings contains the findings of the areas read completely, whatever check is still pending stands under "nicht bestätigt" with the reason "nicht fertig geprüft, Obergrenze erreicht" (not fully checked, cap reached) and does not count as refuted, and message and summary name per area and perspective whether it was read completely, partly or not at all.
- **Abort and resume.** If the audit aborts, what is read completely per area and perspective is kept. A new attempt on the same state names what was kept, the costs so far and the remaining range and resumes only after a new yes; the costs so far count towards the cap, an area begun is read again. If it ends without an abort but with an area read only partly or a severe finding whose counter-reading failed or is still pending, it ends as incomplete and can be resumed the same way; the counter-reading of such a finding counts towards the remaining range. On another state it does not resume.
- **Storage.** State, list of findings, summary and logs lie under `.claude/audit/<kennung>/`, not versioned. The list of findings is not passed on; the message at the end names its location and says so.
- **Access credentials.** If the audit finds an access key or a password, it names the location; it writes the value into no output, neither into the list of findings, "nicht bestätigt", summary and message nor into the log.

---

## History
<!-- de: a418cad66344 -->

<!-- rule: R-history -->

Applies unless `.claude/workflow.config.json` sets `history` to `false`; then the document comes about without section and without note. Otherwise the author of a requirement (`/requirement`) and of a plan (`/techplan`) reads, before writing, the earlier requirements on the same subject, archived ones included. An earlier decision blocks nothing; it only becomes visible.

<!-- rule: R-history-search -->

**Searching.** A command searches, not the author:
```bash
node .claude/kit/board.mjs issue history --terms <term> [--terms <term>]... [--files <path>]... [--without <N>]...
```

<!-- rule: R-history-search-terms -->

The author chooses the search terms from title and goal of the new requirement, one `--terms` per term. The plan additionally passes one `--files` per file from `## Affected areas` and takes its business source out of the hits with `--without <N>` — it is the requirement itself, not history. The document names what was searched for in the line `Suchbegriffe: <a>; <b>; …`, the plan additionally in the line `Dateien: <path>; …`. From these lines the review brief of `/issue-review` repeats the same search and attaches the requirements found to the reviewers in full.

<!-- rule: R-history-location -->

**Place.** In a requirement the section `## History` stands between `## Non-goals` and `## Open questions for the PO`. In a plan the subsection `### History` stands at the end of `## Affected areas` — a seventh `##` section would be a form violation.

<!-- rule: R-history-content -->

**Content.** At most five places, each with number, title and one sentence that counts for the new requirement: a PO answer, a non-goal or a discarded option. If the new requirement contradicts an earlier PO answer or an earlier non-goal, every contradiction stands in full as a line of its own `- Widerspruch: #N „<Zitat>“ — <Fundstelle>; <warum>` (contradiction: quote, place, why); contradictions do not count towards the five. In addition exactly one of the three fixed notes, where it applies:

- `Nichts Einschlägiges gefunden.` (nothing relevant found) — searched, but no hit counts.
- `Keine Vorgeschichte gelesen: <Grund>` (no history read: reason) — the command reports `ok: false` (for instance without network or without a reachable archive); the document comes about anyway.
- `Weitere Treffer: <Zahl>` (further hits: number) — there were more hits than the document names. The number = (hits of the command − places named in the document) + `weitere`, where `weitere` is the field of that name in the output.

<!-- rule: R-history-fixed-starts -->

The notes, `Suchbegriffe:`, `Dateien:` and `- Widerspruch:` are fixed beginnings by which the run report and the reviewers read them; they stay German in every project language.

<!-- rule: R-history-contradiction-no-halt -->

**A contradiction holds nothing up.** No halt, not unattended either, no question to the PO from a contradiction and no entry under `## Open questions for the PO` or `## Open questions` — the contradiction stands in the history section, the run report names it, and the human sees it at the next look at the board. The plan takes the `- Widerspruch:` lines from `## History` of its business source verbatim into `### History`; only so does a contradiction noted in the requirement reach the run report. If the section is missing while `history` is not `false`, `issue check-form` reports that as a hint, not as a violation.
