<!-- SPDX-License-Identifier: MIT -->
# Chapter reviews — review of requirement and plan
<!-- de: 578722751d73 -->

Whatever is not marked as Pro belongs to Community.

## Review of requirement and plan
<!-- de: 13c5fb80b054 -->

<!-- rule: R-reviewed-documents -->

What gets checked are the requirement and the plan document: `/issue-review` has them read by models that did not write them; how many, says `reviewStages`. A work package is not checked by default — whoever wants it calls `/issue-review #N`. The switch `issueReview.requiredBeforeReady` remains for projects that want the gate; switched off is the rule. With `issueReview.requiredBeforeReady` set, the runner puts unchecked Ready issues back.

<!-- rule: R-issue-review-call -->

**The call is always the same: `/issue-review #N`.** Which stage applies — requirement, plan document or work package — the skill reads from the title prefix; there is deliberately no command of its own per stage. That applies interactively just as unattended: a plan document can be checked interactively at any time. The marker the check leaves behind is a trace and not a release. Besides, the check sets the label `review:done` as a visible trace on the board; it has to be created once per board (GitHub and GitLab as a repo label, kanban-kit via `POST /api/boards/{boardId}/labels`).
The label remains a trace of the check and does not release the content; the chain does require this trace as a precondition, though — a marked card without `review:done` is skipped even if it carries the chain label; that applies to the requirement as well as to the plan document. Alongside it, the label `kit:clarified` shows on the board that no question to the PO is open on a business requirement; `/issue-review` and `/groom` set it as soon as the first line under `## Offene Fragen an den PO` begins with `Keine`. It is a help, not a criterion: the chain keeps checking the note, not the label. Only the human removes it. A business requirement can also wait for an external event, say until a tariff can be chosen. What counts is the line `Waiting for event: <reason>` in the section `## Goal`; the label `kit:on-hold` shows the waiting on the board and is a help, not a criterion. `node .claude/kit/board.mjs issue hold <N> --reason "<reason>"` sets line and label, `issue hold <N> --lift` removes both. Only the human lifts it, the kit never does. As long as the line stands, the chain skips the requirement and every plan for it and names the reason in the report; `kit:night` stays on the card and applies again after lifting. Waiting is not an open question: no answer is missing, an event is. `kit:clarify` and `## Open questions for the PO` stay separate from it, `--lift` touches neither of them. The check run keeps running, and lifting needs no new check.

<!-- rule: R-review-resume -->

**A round left lying is incorporated, not checked again.** A round is left lying if the latest `## <stage>-Review, Runde <n>` carries at least one reviewer block and no incorporation of the same round follows it, not even as a halt. Only a review comment that `issue comment` wrote and recorded as proof in the main copy can count; the kit does not resume a foreign one, one changed afterwards or a further copy of a genuine one, and the review runs as usual. Then `/issue-review` starts no reviewers but incorporates this round, interactively as well as unattended. If the body already carries the marker of the stage from the date of the round on, it only writes the incorporation comment, the booking and `review:done` afterwards; if the body was changed without a marker, it checks again. If a triggered check ends with a round left lying, the pacer books no failure once, and the next pass incorporates; if this attempt fails too, the failure counts.

---

## Findings of the model reviews
<!-- de: 8ee4c4b4eff7 -->

<!-- rule: R-finding-structure -->

**Structure of a finding.** Every finding of a model review provided by the kit — requirement, plan, work package, code — carries, besides severity, location and suggestion, three further details: the observation that would refute it; the status of this counter-check, `geprueft, bestaetigt` (checked, confirmed) or `nicht geprueft` (not checked); and its kind of defect. A finding refuted by its own counter-check is not reported. The form words of the findings (`KRITISCH|BLOCKER|WICHTIG|HINWEIS`, `Fundstelle:`, `Vorschlag:`, `Gegenprobe:`, `Art:` and the kind names) are machine words and stay German in every project language.

<!-- rule: R-finding-kinds -->

**The list of kinds has exactly one wording:** `node .claude/kit/findings.mjs kinds`. This section does not list the kinds itself but refers to the command — two places drift apart as soon as a kind is added or changes its name. A project adds no kinds of its own.

<!-- rule: R-finding-form-no-gate -->

**No gate comes out of this form.** A finding without a counter-check or with a missing detail holds nothing up. If a detail is missing, it is requested from the delivering reviewer exactly once; if it stays missing, the finding block carries `Angaben: unvollstaendig` (details: incomplete) and is incorporated anyway.

<!-- rule: R-finding-terms -->

Four terms carry the evaluation: a **finding** is a reported objection of a model review; the **counter-check** is the observation that would refute the finding, together with its status; the **kind** is the classification from the fixed list; an **occurrence** is a taken-over finding with a confirmed counter-check — unchecked, incomplete and rejected findings are no occurrences.

<!-- rule: R-finding-measurement-limits -->

Two measurement limits belong to the picture here as well: findings written before the introduction of this form do not count and are not classified retroactively. And bookings made in the worktree of a crashed run are lost — `worktreesAufraeumen` in `kit/night.mjs` clears leftover worktrees at the next start, together with everything still waiting unsaved in them.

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
