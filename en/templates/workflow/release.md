<!-- SPDX-License-Identifier: MIT -->
# Chapter release — mandatory checks before push and merge
<!-- de: 33ecae732dea -->

Whatever is not marked as Pro belongs to Community.

## Mandatory checks before push
<!-- de: c4aba42c27a5 -->

<!-- rule: R-affected-checks-green -->

All **affected** `buildChecks` from the config run green; untouched areas are left out with evidence. Red checks still block the push mechanically. For UI changes: start the dev server, check the golden path and at least one edge case manually. If a check cannot be run locally: note it in the completion report, do not conceal it.

<!-- rule: R-checks-staged -->

**The checks run staggered:** each carries a stage — `package` at the completion of a work package, `push` before publishing, `merge` before the release; without a value `package` applies. A later stage does **not run along** with the earlier one (a check of the stage `push` stays out at the completion of a work package), and `push` runs the **preceding stage** along (`push` executes `package` and `push`). `merge` only checks what `push main` did not check, because there is never a `merge production` without a preceding `push main`: the stage `merge` always, the package stage by areas over the release files, the stage `push` not.

<!-- rule: R-no-mandatory-check-dropped -->

**No mandatory check drops out of the overall process with this**; it only runs at the point in time at which its result counts, and not twice for the same state. Which check belongs in which stage is decided by the project. The stage of a mandatory check (`stage`) is something different from the review stages (`reviewStages`) and from the stages of the chain: it says *when* a check runs, not how thoroughly is read and not which section of an unattended run is due.

<!-- rule: R-quality-measurement -->

**One** of its checks a project may also name as a **quality measurement** (`quality` with `pattern` and `marker`): it measures how many deliberately inserted faults the tests notice. If the measured share lies below the mark, **it is reported and does not stop** (W3): an entry with the mark, the measured share and the ways "fix" or "raise the mark", the run goes on (rule `R-halt-groups`, group 2) — no new stop point, no personal mark (the mark applies team-wide, a deviation in `workflow.config.local.json` stays ineffective). Lowering the mark remains a lowering of the strictness. **Without naming there is neither measurement nor mark nor entry.**

<!-- rule: R-collect-all-findings -->

**The integration run and the check before publishing collect all findings.** There a red check ends neither the pre-phase nor the following phase, every check gets a result until the upper limit is reached; only the run with `--finish`, with `--hotfix` and at the package stage without integration run stops at the first red.

<!-- rule: R-repair-cards -->

**A red run creates the repair cards itself in the backlog**, all at once via `node .claude/kit/board.mjs issue repair`: one card per cause, an already open card of the same cause gets a comment instead of a second card, and a finding in the environment becomes a manual step instead of a card. A cause is the red check command together with the red test file if the finding names one, otherwise the command alone; line numbers and times never belong to it. This way `issue repair` and the check per card group alike. The card names all causers, also from different plans, and carries one line `Plan: Issue #N` per plan; its title names no plan. The line `Case:` says whether the red location was foreseeable from `### Pinned behavior` (rule `R-pinned-behavior`): `missing from the plan (plan #M)`, `in the plan, assigned to no card (plan #M)`, `assigned to #N, not done (plan #M)`, `not determinable` or `no plan with a change in behaviour`. If a card is created again for a cause whose card was set aside (rule `R-repair-loop`), it carries the line `Earlier card: #N`. The integration runs — in Pro the runner's, and the interactive one with `issue repair --summary` from `checks.mjs run --integration` — stay with one card per cause and plan and lock the plan (#1964). For the integration run and `push main`, `issue repair --summary <file>` reads the summary of the run. In the build service it is not the build job that creates the cards but whoever reads its verdict — in Pro the runner after the preparation, and the session of `push main` —, via `issue repair --ci <sha>` from the log of the red jobs. The human moves these cards to Ready, the GO for the repair stays with them; the exception remains in Pro the repair cards with `kit:repair` from the check per card (step 4). This deliberately deviates from #1964, PO answer 5 (no card for a red build service) and PO answer 6 (only the human triggers the integration run interactively), and from #1827, PO answer 2 (no card by the runner for red in the build service); the requirement #2079 decided this with answer 1 and criterion 8 (plan #2087, A1, A4, A5, A11).

<!-- rule: R-full-run-before-push -->

**The full run before `push main` takes place locally, unless the project moves it to its build service with `pushCheck`** — then `/push-main` first pushes to a check branch and to `mainBranch` only when the build service reports green; the obligation is the same in both places. If the project has set up the protection, the code host rejects unchecked states on `mainBranch`; only the owner gets past the protection via `/push-main notfall` (emergency), after a green full local run. **Pro.** In remote operation the approval on the board triggers this run instead of the typed phrase `push main`, for exactly the approved commit (rule `R-remote-approval`); the obligation stays the same.

<!-- rule: R-push-stage-commit -->

**The push stage runs at `push main` or in the preparation of the chain for exactly the commit `push main` takes over unchanged; in Pro with a build service it runs in the check per card, whose green checked commit `push main` publishes unchanged, otherwise in the build service at `push main` on the check branch.** No commit without green evidence, no takeover of a red or changed state: `push main` only takes over a preparation of the chain (`.claude/push-vorbereitung.json`) with the result green or green with an open check, and only as long as `mainBranch`, `origin/<mainBranch>` and the prepared commit stand unchanged; otherwise it checks completely as without a preparation. What stayed open in the preparation, `push main` catches up on. The preparation of the chain belongs to Pro.

<!-- rule: R-red-check-retried-once -->

**A red check is repeated once — only where its result decides:** if the run runs with `--finish <card number>` (completion of a work package) or with `--retry` (check before `push main` and `merge production`), `checks.mjs` repeats every red check exactly once on the same state, only this one and not the whole run; green afterwards counts as passed, stands as a `Flaky:` line in the report and becomes, without a question, an entry of the collective report (rule `R-halt-groups`, group 2); red also on the repetition stays red (group 4). During the implementation, in a check run by hand and in the commit gate there is no repetition; what the check per card repeats in the build service is stated by rule `R-card-check-keeps-green`. If a run of the package stage is red and `formatFixCommand` is set, `checks.mjs run` runs the fix once and a second pass; that is not a repetition in the sense of `--retry`.

<!-- rule: R-security-check-before-push -->

**Before every `push main` the security check runs by itself** — in Community as in Pro, on the local route, via the build service and on the emergency route. After the green check run and before the commit a model reads the changes that go out (`git diff <anker>...HEAD`, the anchor is `git merge-base HEAD origin/<mainBranch>`) with the check role `sicherheit` — the same checker as for `/kit-review` (`reviewModel` or `reviewCommand`), at most 10 minutes. The kit evaluates the result, not the session. **A finding `KRITISCH` (critical) stops the push** like a red mandatory check: no commit, no push; for unchanged parts of the kit rule `R-security-kit-parts` applies. Findings `WICHTIG` and `HINWEIS` appear in the result of the push and do not stop it. **If the check fails** — no evaluable answer, time limit exceeded, too much material —, the push stops as well and asks; only an explicit yes of the human publishes without the security check, and that appears in the result of the push. **For each finding `KRITISCH` or `WICHTIG` about the project a `[Task]` card with the label `kit:security-finding` lies in the backlog afterwards** with the finding verbatim and the causing card; the same finding at a later push gets a comment on the open card instead of a second one, and no card goes to Ready on its own, except under rule `R-pacer-follow-ups`. `push main` takes over the result of a preparation of the chain (Pro) only if it is green and for exactly the checked state. **Pro.** Immediately before the push the code review reads the state that goes out according to rule `R-card-code-review`, on the route via `publish-state` and on the full route (`/push-main full`) alike, via `worktree.mjs code-review-run`. Only an applicable finding `KRITISCH` of the kind security or without a recognisable kind of the fixed list of kinds makes it stop: then only the explicit word of the human publishes, without a human `push main` ends without a push. Every other finding `KRITISCH`, also one of order fidelity, and a failure are reported: an entry, no stop, no question, and the result of the push names the state as published without a green code review. If it does not run because of the strictness, nothing stops, and the report names the reason. **Exception in the publish run (Pro):** there the security check always runs before publishing, also in a strictness that otherwise puts it before the delivery, and publishing happens only if the security check is `gruen` at the final state and the code review does not stop; `entfallen` and a failure of the security check do not suffice, because the human's word is missing (rule `R-publish-run`).

<!-- rule: R-security-kit-parts -->

**Unchanged parts of the kit are not a finding about the project.** Unchanged files of the kit (content equal to the delivered state of the installed version) do not belong to the material of the security check. A finding `KRITISCH` or `WICHTIG` at an unchanged part of the kit (a file or an entry of the kit in a settings file) becomes a `[Human]` card with a text to the vendor, stops nothing and is not created again as long as a card with the same title stands in any column or in the archive. A changed part of the kit and everything the project owns are findings about the project; without a readable delivered state of the installed version everything is project. A single piece of material above the limit is the failure "too much material" with reason and next step and stops. `node .claude/kit/worktree.mjs push --to main` transfers only with green evidence for the tree of the commit or after the explicit word of the human (`--with-human-word`); the hard protection remains the protection of the main branch at the code host.

<!-- rule: R-hotfix-checks-after-delivery -->

**Pro.** **Exception on a hotfix: checks only after delivery.** The rule that every mandatory check runs before the release has exactly one exception, the hotfix (`hotfix production`). Before its delivery run the tests the fix writes or changes, the project's full test run, the mutation check over the changed lines, the security check and every further mandatory check without `deferOnHotfix`; a red run stops the hotfix like any other path. The checks with `deferOnHotfix`, static analysis and the review run only after delivery, and the next `push main` catches them up. Until then the hotfix is marked as “checked in short”. **Deferred, not waived:** even on a hotfix no check is dropped from the overall process; if a caught-up check turns red, the regular path stops as with every red mandatory check.

---

## Strictness (strictness)
<!-- de: 0608cf150ba3 -->

<!-- rule: R-strictness -->

Every project has exactly one strictness, set in the field `strictness` of the config: `light` (for ideas, prototypes and experiments), `normal` (for an ordinary project) or `strict` (for projects with high security demands). Without it, `normal` applies. The strictness determines **which** checks run before publishing (`push main`) and before delivery (`merge production`); how fast they run is determined by the project type. What it prescribes, the kit derives in exactly one place; no skill carries its own interpretation.

<!-- rule: R-strictness-invariants -->

**The same at every strictness:** test first, the checks at the completion of a work package (`checks.mjs run --finish`, only the touched areas), the three stop points, marking done by the human and the protection rules. The strictness never changes by itself.

<!-- rule: R-strictness-table -->

| Strictness | before publishing (`push main`) | before delivery (`merge production`) |
| --- | --- | --- |
| `light` | the checks of the package and push stage only over the areas touched since the last publish (`always` checks run); no mutation test, no security check, no code review (Pro), no full run. Requirement and plan are reviewed by one reviewer each instead of two. | first the catch-up: `checks.mjs run --stage push --catch-up` runs the full scope over the whole state with mutation test, plus the security check over everything since the last delivery, both stopping as in `normal`; then the merge stage as always |
| `normal` | full run as usual; a configured mutation test runs and reports; the security check runs before every publish, in Pro also the code review immediately before it (rule `R-card-code-review`); a named quality measurement reports when it is below its mark | the merge stage as usual |
| `strict` | everything from `normal`, plus the mutation test measures against the mark the project set in `mutationQuality` and reports when it is below it; a mutation test without a result that can be evaluated is reported as a failure. If mutation test, mark or quality measurement are missing, the run names the gap in a line of its own | the merge stage as usual |

The quality mark, mutation mark and Quality Gate stop in no strictness: a missed mark becomes an entry, the run goes on (rule `R-halt-groups`, group 2). The strictness still decides which checks run; its switches remain, so that a milder setting is recognised as a lowering.

<!-- rule: R-strictness-postponed -->

**Postponed, not waived.** `light` leaves out before publishing what is caught up before delivery; no check drops out of the overall process, and the mechanism from "Mandatory checks before push" stays hard: a red catch-up run and a CRITICAL finding of the security check stop `merge production`.

<!-- rule: R-strictness-overrides -->

**Settings override the strictness individually.** An own block `reviewStages` determines the reviewers, in `light` as well; an own `quality` entry determines the quality measurement. Excepted are mutation test and security check in `light`: a configured `mutationCommand` does not switch them back on there, only an entry in the block `strictnessOverrides` does. Likewise in Pro only `strictnessOverrides.codeReview` (`an` or `aus`) switches the code review differently from the strictness; `aus` in normal or strict is a lowering. The kit names every deviation from the strictness when publishing.

<!-- rule: R-strictness-raise-full-run -->

**Raising it demands a full run.** If the strictness has risen since the last publish, the next `push main` runs the scope of `--catch-up` at the new strictness before it publishes. Lowering it applies at once and is recorded with date and author (line `Strenge: <alt> -> <neu> (<Urheber>)` in the commit message).

<!-- rule: R-hotfix-ignores-strictness -->

**The hotfix does not read the strictness.** `hotfix production` (Pro) checks at every strictness what stands in the section "Mandatory checks before push" under the exception on a hotfix; `checks.mjs run --hotfix` ignores the strictness.

<!-- rule: R-only-human-lowers-strictness -->

**Only the human lowers the strictness.** Lowering means: setting `strictness` milder or weakening a setting that carries a check the strictness demands — removing a check from `buildChecks`, emptying `mutationCommand`, lowering a mark (`quality.marker`, `mutationQuality.marker`), reducing reviewers in `reviewStages` or switching something off in `strictnessOverrides`. An AI session and an automated run never lower it: the hook rejects a write to `.claude/workflow.config.json` that lowers it, and the commit gate rejects unattended (`KIT_AGENT_MODEL` set) every commit that lowers it; interactively it lets one through only with the `Strenge:` line. The settings interface and the app demand a confirmation for lowering, never via an argument. Anyone may raise it. An AI that thinks the strictness is too high writes that into the report; the decision stays with the human.

---

## Worktree of steps 7 and 8
<!-- de: 18b8bdfac985 -->

<!-- rule: R-release-worktree -->

**Steps 7 and 8 run in a worktree of their own.** `/push-main` and `/merge-production` create their release files, run their check run and commit not in the main working tree but in a fresh worktree outside the repo (`node .claude/kit/worktree.mjs create --prefix release`, the same way as for the worktree of the chain). The worktree for publishing (prefixes `release` and `vorbereitung`, so also the one of `merge production`) lies fixed under `~/.cache/claude-workflow-kit/worktrees/<project>-<id>/` (the id derives from the path of the project and separates projects of the same name), in the sandbox and without it at the same place, without a setting; all other worktrees stay in the temp directory. Fetching and transferring run through `node .claude/kit/worktree.mjs fetch` and `node .claude/kit/worktree.mjs push` (target only `main`, `check-branch` — the own check branch of the card check — or `full-check-branch` — `pushCheck.branch` for the full run via the build service, separate from the per-machine check branches —, never `productionBranch`, never `--force`, deleting only with `--lease`), which the setup exempts from the sandbox; `worktree.mjs in` stays in the sandbox. If such a step finds a `pre-push` or `reference-transaction` hook of the project, it rejects, and the skill takes the previous `git` call in the sandbox; afterwards they push from there and remove it again, also after a red run. The reason is simultaneity: in the main tree in Pro the implementation stage of the runner can be building under variant B, and two runs in one tree mix their files — the release check run would see foreign, half-finished work, and the runner found the release files as uncommitted leftovers and stopped hard. `/merge-production` builds on `origin/<mainBranch>`, because what is published is what has been pushed; `/push-main` on the local `<mainBranch>`, rebased onto `origin/<mainBranch>` in the worktree. The skill afterwards only moves the local `<mainBranch>` along if no lock of the runner is held and the main tree is clean — otherwise it outputs the command. **Pro.** In remote operation a single approval of the customer on the board takes the place of `push main` and `merge production`, bound to the approved commit; a deviating state is rejected (rule `R-remote-approval`). Worktree and check run stay as described here.
