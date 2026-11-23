<!-- SPDX-License-Identifier: MIT -->
# Chapter implementation — implementing a work package
<!-- de: 16456fa94584 -->

Whatever is not marked as Pro belongs to Community.

## Completion of a work package
<!-- de: 5b66629117c0 -->

<!-- rule: R-completion-checks-own-work -->

**The completion of a work package checks the package's own work, the integration run the full scope.** `checks.mjs run --finish <card number>` runs at completion the new and changed tests, the tests that load or name a changed file themselves, format and style over the changed files, build, type check and analysis as before and every check with `always`; what is connected to the package only through shared foundations waits. A test command that runs only part of its tests appears in the report as `partial`, a waiting check as a skip with its reason. If a project cannot assign its tests to the changed files, the completion keeps the previous scope. `checks.mjs run --integration` runs at the end of an implementation every check of the stage `package` without area filter, including those with `notAtCompletion`; checks of the stages `push` and `merge` keep their point in time. Unattended the runner runs the integration run at the end of its run. Interactively the human triggers it, or the session of `/implement-next` and `/implement-ready` once it has brought the last open repair card of the same run to In review: if `issue report` then reports `reparaturenOffen: 0`, it starts `checks.mjs run --integration` as the post-check of the repairs and names the result; no other implementation of a package starts it. In Pro with a build service it is no longer mandatory: the check per card checks every finished state in full scope, the runner does not run it at the end of a run, and the human triggers it with `/integration-test` on request.

<!-- rule: R-no-check-dropped-at-completion -->

**No check drops out:** each runs at the latest in the integration run or in the check before `push main`.

<!-- rule: R-not-at-completion -->

**The completion of a work package does not have to carry every check.** Besides assignment (`areas`/`always`), point in time (`stage`) and quality measurement (`quality`), `notAtCompletion` stands as a fourth axis on an entry: it says **why** a check does not have to carry the completion of a single card — `interplay`, because it checks the interplay of several parts, or `fullTestSet`, because it only gains its finding from the complete test set. It only takes effect **in the run with `--finish <card number>`**, which the implement skills run at the completion of exactly one card, and only at the stage `package`; if the entry names in `completionAreas` an area the package touches directly, it runs at completion as well.

<!-- rule: R-not-at-completion-postponed -->

**Postponed, not waived:** every check left out in this way runs **before publishing** in `/push-main` — there the run unchanged covers the full scope, and in the report of the completion run it stands as an omission with its reason.

<!-- rule: R-without-finish-full-scope -->

**Without `--finish` every run covers today's scope** — a check run by hand, the commit gate, the post-check of the runner; whoever does not set the axis notices nothing of it either. If the run before publishing halts, it names on its own the cards whose change the red check touches; the repair is a **new card** — the named card does not wander back out of "In review".

---

## Completion report format
<!-- de: d205b566bec3 -->

<!-- rule: R-report-format -->

```
### Changes
- `File` — short description of the effect

### Tests and checks
- <lines from the block `For the completion report:` of `checks.mjs run`, verbatim: first `Wait time: <s> s, together <s> s in <n> runs for card #<n>` (without card number `Wait time: <s> s`), after a red partial run `Partial run: only the checks red last time`, then `ran: <command> → <result>, <duration> — <reason>`, after a flaky check directly below `Flaky: <command> → red first, then green`, or `skipped: <command> → <reason>`, among them `skipped: <command> → waits for the integration run` and `skipped: <command> → no file of the package`, after a test command that ran only the package's tests at completion `partial: <command> → <n> of <m> tests`; then per scenario the package took over from the requirement, `- Scenario "<title>" → test <test name>`>

### Notes
- <remaining risks, open points, manual follow-up steps>

### Decisions
- E1: <question>. Chosen: … Rejected: … Reason: … Rollback: …
```

<!-- rule: R-report-decisions -->

`### Decisions` is dropped if there was nothing to decide; otherwise the block carries the entries in the format from "Decide instead of asking". The last line `Report-Run: <stamp>` is set by the kit (`issue report`), not by the session: it marks the report of a run, so that a repetition replaces it instead of creating a second one. `issue report` only moves the card if a commit of this run names `Issue #N`; otherwise it rejects and leaves card, report and pieces untouched. `[Human]` cards are exempt, and `--without-commit '<reason>'` exists only for work without a change in the repo — the reason then stands in the report.

---

## Guardrails of the checks
<!-- de: e9e01851cb75 -->

<!-- rule: R-check-guardrails -->

Three guardrails apply to every session that starts check commands or reads their result — at the completion of a work package, before `push main` and in a check run by hand. The implementation skills refer here.

<!-- rule: R-guardrail-coverage-floor -->

**Guardrail: A coverage/quality gate is a floor, not proof of full coverage.** Green means "above the agreed threshold", not "completely tested". As a signal of trust a metric only carries if it stays honest: a gap must mean genuinely untested logic, never silently excluded noise. If the coverage report lies below the target agreed in the project (see the project guide or `workflow.config.json`), flag that explicitly as a signal instead of silently waving it through — the human decides whether to take a look or add tests.

<!-- rule: R-guardrail-model-errors-in-gate -->

**Guardrail: Recurring, class-wide model errors belong in the gate, not in prompts.** An AI model reproduces the most frequent, not the most current pattern of its training corpus — deprecated APIs and outdated idioms therefore show up repeatedly and across the board. Such error classes belong as a hard lint/compiler guardrail in the `buildChecks` of the mandatory checks, not as a request in a CLAUDE-`*`.md: an appeal to discipline is skipped under time pressure, a guardrail in the gate cannot commit green in the first place. The guardrail derives from the existing annotations instead of keeping a hand-maintained ban list (which itself goes stale) — e.g. `@typescript-eslint/no-deprecated` (reads JSDoc `@deprecated`), Java `-Xlint:deprecation` with `-Werror`. SonarQube or similar remains a safety net, not the main catch: the round trip via `main` catches reliably, but late — the check belongs up front, in the mandatory checks.

<!-- rule: R-guardrail-generous-timeout -->

**Guardrail: Long-running checks need a generous time frame.** The Bash tool kills commands after a generic default of about two minutes if no larger value is passed. An `mvn verify` with a full Testcontainers IT run, a mutation test or a multi-module build regularly exceed that under load — the check then dies not of a real error but of the clock. Therefore always set a generous time frame explicitly for such commands: as a guide at least 5 minutes, for IT-heavy multi-module builds 15 minutes and more. That remains a request to the caller, because a tool **cannot give itself more time than its caller** grants it. If a check still runs into the timeout, do **not** silently restart it with the same value — either raise the timeout and say so, or report the check unambiguously as a failure. A second run into the same limit costs twice the time and delivers the same non-answer. An abort at the clock does not stay invisible: `checks.mjs run` writes its summary as it goes, and only the last version is complete — if the run dies at the clock, it stays **incomplete and not green**.

<!-- rule: R-guardrail-waiting -->

The fourth, waiting for one's own running work, stands in rule `R-no-session-ends-with-running-work` and also applies interactively.

---

## Own work still running
<!-- de: 986f3924ec04 -->

<!-- rule: R-no-session-ends-with-running-work -->

**No session ends with its own work still running.** A session, attended or not, does not end its work as long as a long piece of work it started is still running — it waits for the result or aborts the long work and reports the abort as a failure. Interactively, background work explicitly remains allowed; the only thing not permitted is stopping while it still runs. Whoever waits checks two things: whether the result is there and whether the run **still exists**. A waiting loop that only polls the output waits its full length in the error case — and the most frequent error case is that the run never started. A run that no longer exists is a failure and is reported as such, not as a timeout (issue #983). Without supervision (with `KIT_AGENT_MODEL` set) there is no background work: the hook `bash-check` rejects a Bash call with `run_in_background` (issue #1081) — call the command in the foreground and wait for it. If an unattended session nevertheless ends with work still running, the runner names the case with a reason of its own, counts it as a quantity of its own and attaches a note `## Night run: waiting session` to the work package; the package is not done with that.
