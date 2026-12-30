<!-- SPDX-License-Identifier: MIT -->
# Chapter remote-operation — remote operation, dialog and approval on the board
<!-- de: 0b9e991d5e7f -->

Whatever is not marked as Pro belongs to Community.

## Remote operation
<!-- de: 15bc6a7d23a2 -->

<!-- rule: R-remote-operation -->

**Pro.** **Remote operation** means: the kit runs at the provider, not at the customer. It is set with `hosting.mode: "provider"` in the config; without this setting nothing in this chapter applies. Excepted are the rules `R-board-dialog`, `R-board-dialog-open`, `R-board-conversation`, `R-board-dialog-mode`, `R-app-board-dialog` and `R-pacer-preparation` as well as the kind `dialog` from rule `R-remote-pacer`: they also apply with the consent `pacer.preparation`, then without remote operation, and the pacer of the project takes the place of the data centre, the human in the project that of the customer. Rule `R-app-plan-approval` and the display of the form from rule `R-app-at-provider` apply in every project. All work of the AI, from clarifying an idea to publishing, runs on a machine of the provider ("data centre") that cannot be reached from outside. The customer has only the control centre in the browser and the app. **The board is the only connection:** the data centre polls the control centre with the token of the project and writes back there; app and control centre read and write only cards, labels and comments. Every dialog runs via comments on the card instead of in a session on the human's machine (rule `R-board-dialog`), the customer gives every approval by a button on the board (rule `R-remote-approval`). Path, answers and approvals are given by the human only, here as well.

<!-- rule: R-app-at-provider -->

**Pro.** **App at the provider.** In remote operation the app needs neither project nor kit on the computer. The customer signs in with their access to the control centre and sees only their own projects, the state of the work in one sentence, but no check states, runs, costs and settings of the project. The app uses its bundled kit; only this kit receives the human's access, and only for reading; only the app writes. The customer approves the implementation in the app, publishing only in the control centre. Next to the name of every project stands "At the provider" or "On this computer"; the form follows the setup.

## Dialog via the board
<!-- de: 09de1e423dfa -->

<!-- rule: R-board-dialog -->

**Pro.** **Question and answer.** Every question to the customer stands as a comment with the fixed heading `## Question` and a block `kit-vorlage` on the card, in the form that `/triage` and `/groom` write in their template today. The customer's answer stands as a comment with the fixed heading `## Answer` and a block `kit-antwort` in exactly this form (contract V1 from plan #2521):

```json
{ "vorlage": "<id of the comment of the question>", "ja": true, "antworten": [{ "nr": 1, "wahl": 2 }, { "nr": 2, "text": "<own answer>" }, { "nr": 3, "zurueckstellen": true }], "weg": "<number of the chosen path, triage only>", "commit": "<approved commit, publishing only>" }
```

`ja: true` takes over all recommendations, `antworten` then names only the deviations; `ja: false` means only what `antworten` names applies. `wahl` counts from 1 in the order of the point's `optionen`. The id of the comment is supplied by the control centre. An answer without this block or in another form is no answer.

**Origin.** Anybody may comment on the board. A question and a turn of the AI therefore count only with `vonKi: true`, an answer, an approval and a turn of the customer only with `vonKi: false` and `zugangArt: "APP"` or, written in the browser, without `zugangArt` and with `verfasserBerechtigt: true`. The board proves either only for customer, administrator and owner of the project; if it does not name the fields, none of it counts.

<!-- rule: R-board-dialog-open -->

**Pro.** **When a question is open.** A question is open until each of its points is answered in a comment `## Answer` carrying its id. A deferred point counts as unanswered; a further answer to the same question complements the earlier one instead of replacing it. If a new question replaces an older one, it carries the line `Replaces: <id>` directly under the heading; the older one is closed by that, even with unanswered points, and a later answer to it does not count. Per card the youngest open question applies. The headings `## Question`, `## Answer` and `## Conversation` and the line `Replaces:` stand in the project language as `node .claude/kit/board.mjs names` names them.

<!-- rule: R-board-conversation -->

**Pro.** **Conversation.** If a point needs a conversation, it is a thread of comments `## Conversation` on the card. Every turn of the customer is a comment; the data centre continues the session of the card with `--resume <id>` and writes its turn as a comment with the line `From: AI`. The session id lies in the data centre per card, not on the board. A conversation decides nothing: it ends with a question or an answer given by the customer.

<!-- rule: R-board-dialog-mode -->

**Pro.** **Board dialog mode.** `/triage`, `/groom` and `/resolve-halt` know, besides the conversation in a session, a second mode, recognisable by `KIT_DIALOG=board`. It applies wherever preparation applies according to rule `R-pacer-preparation`, in remote operation as well as outside remote operation. Part 1 writes the list of points, posts the question as a comment and ends — the session does not wait for the answer. Part 2 reads the comment `## Answer`, writes answers, lane and note; a session of its own then takes the chosen path as after the yes in the conversation, and only with the human's choice from `## Answer`. This choice is also the confirmation that `/task` demands; the task is created in the Backlog. `/resolve-halt` writes the customer's decision via `app decide`. In board dialog `app decide` and `app continue` write to the board themselves, under the kit's login; there is no app here to write for them. Only with `KIT_DIALOG=board` does the rejection reason "unattended" drop away for these commands; without the variable it stays.

<!-- rule: R-app-board-dialog -->

**Pro.** **Dialog in the app.** The human answers the questions in the app instead of talking to the AI on their own machine. This path applies per project where preparation applies according to rule `R-pacer-preparation`, and only with the Pro part `hosting` available; the kit computes this in one place, in `app inbox` as the field `vorarbeit` (`gilt`, `grund`), there is no setting in the app. Otherwise today's conversation stays. The app reads the situation per card (open question with points, answer given and worked in, conversation thread, whether the path can be chosen) via `app inbox` and parses no comment itself. It writes `## Answer` and `## Conversation` with the human's access via the write list that `app answer` and `app talk` compute. `listePruefen` admits an `## Answer` only without a field `commit`, with the shown `vorlage` and exactly the entered answers including the path, a `## Conversation` only with the entered text; both only on the clicked card, never on its plan card, and only in the channels `antwortAbgeben` and `wegWaehlen` or `gespraechSchreiben` respectively. It reads the state of processing from `## Einarbeitung der Antwort` with the lines `Antworten: <Kennungen>` and `Stand: begonnen` (`issue dialog answer --begin`) or `Stand: eingearbeitet` (`--done`), in the project language as `node .claude/kit/board.mjs names` names them. Only an answer of its own chooses the path of an idea, with `ja: false`, the point of the path in `antworten` and the field `weg`, never an answer to the questions; it can be chosen only when all its questions are answered and worked in. The app checks the origin by rule `R-board-dialog`; `## Answer being processed` too counts only with `vonKi: true`, and `issue dialog answer` never replaces a comment by anybody else. If the path applies and an AI is set up on the machine, the app additionally offers "Discuss yourself" on every item, today's conversation (`/triage #N`, `/groom #N`); without an AI the button is missing.

## Pacer in remote operation
<!-- de: 227bb007ddcc -->

<!-- rule: R-remote-pacer -->

**Pro.** **Three kinds of the pacer.** In remote operation the pacer triggers the work in the data centre; nothing runs at the customer. Besides its previous cycle it knows three kinds, the kind `dialog` also outside remote operation:

- `dialog` — preparation, wherever it applies according to rule `R-pacer-preparation`: a new idea without a question starts part 1 of triage; a new `## Answer` starts part 2 of triage or grooming, a chosen path its own session; a reviewed requirement or a reviewed implementation plan with open questions starts part 1 of grooming; a new turn in the `## Conversation` starts the conversation turn. It has its own short cycle (`pacer.dialogMinutes`, default 2), runs next to a living run like reviewing and planning, starts at most one dialog session per project per pass and counts against `pacer.dailyCostUsd`.
- `umsetzen` (implement) — packages in Ready or a card with `kit:night` start the implementation run or the chain as before.
- `veroeffentlichen` (publish) — an approval according to rule `R-remote-approval` is present and starts publishing the approved commit.

`umsetzen` and `veroeffentlichen` exist only with `hosting.mode: "provider"`; with `pacer.stage3` the approval alone suffices for `umsetzen`, without `kit:nightrun`. Outside remote operation rule `R-pacer-implementation` applies to implementing.

**Next to a run of the human.** `umsetzen` and `veroeffentlichen` do not start while a run started by a human is alive; the pass then names the reason in the log and chooses among the remaining kinds instead of ending. Reviewing and planning (kinds `pruefen` and `kette`) run next to a run of the human and skip only the requirement that this run occupies.

## Pacer: preparation
<!-- de: 9fa0b3590fad -->

<!-- rule: R-pacer-preparation -->

**Pro.** **Preparation.** The pacer clarifies ideas, prepares open questions on requirements and implementation plans with a recommendation, works in answers, takes the chosen path of an idea and answers in the conversation.

- **Where it applies.** In remote operation (`hosting.mode: "provider"`) it always applies, otherwise only with the consent `pacer.preparation` (default off), both only with the tracker `toolbox` and independent of `pacer.stage2` and `pacer.stage3`. Only a human gives the consent: the write hook, the commit lock and the settings treat switching it on like lowering the strictness. Without it, outside remote operation the human discusses ideas and questions with the AI themselves. After a withdrawal nothing new begins, what has begun is finished. Answers already given stay valid, and the human's own discussion takes them over as well.
- **New ideas.** On its own it clarifies only ideas added after the most recent consent. It clarifies an older one when the human writes the comment `## Prepare this` on it; one by the AI does not count. In remote operation it clarifies all of them.
- **Order.** One item at a time per project: first answers including the chosen path, then conversations, then new and triggered ideas, finally open questions. In every group the oldest comes first, counted from the answer, the conversation turn or the trigger, otherwise from the creation. It leaves an item with `kit:manual` alone entirely, one that another run is working on for as long as that lasts.
- **Attempts.** A session has failed if its result is not on the board. The pacer tries a second time on its own; if that fails too, it begins again only after `## Prepare this`. A changed text alone triggers no new attempt.
- **Reason on the item.** If it does not do pending preparation, the reason and, as far as known, the time at which it continues stand once on the item. In remote operation no technical reason stands there, only that the item is being worked on at the provider; the reason stands in the log.
- **Access of its own.** Preparation exists only with the kit's own access to the board. If the pacer writes with a human's access, it prepares nothing and says so once in the collective report and next to the consent.
- **Model and costs.** Preparing, working in and the conversation run with the model of preparation, without a value with that of the other runs; the chosen path and "Do it now" always run with that of the other runs. Everything counts towards `pacer.dailyCostUsd`; once the limit is reached, nothing new begins.
- **"Do it now"** counts as implementation, not as preparation: in a working copy of its own, never in the human's files, at most one implementation at a time, within the limits from `app.quickFix` and without a second attempt. It needs only that preparation applies and the human's choice on the idea. Only a state checked green stands under "Publish" afterwards. Preparation continues alongside.
- **Limits.** The pacer answers no question, chooses no path, approves no task and publishes nothing, except under rule `R-publish-run-by-pacer`. In remote operation it publishes only what the customer has approved according to rule `R-remote-approval`.

## Pacer: implementing on its own
<!-- de: a2042c37e937 -->

<!-- rule: R-pacer-implementation -->

**Pro.** **Third stage.** Only with the consent `pacer.stage3` does the pacer start the implementation of approved tasks on its own, in remote operation as well as outside it. It takes every task in Ready in board order, follow-ups in the group order of rule `R-pacer-follow-ups`, also without `kit:nightrun`, and never one the human has excluded. Per implementation it takes at most `pacer.maxTasks` tasks, without a value the limit of the manual start. At most one implementation runs at a time, whoever started it; reviewing and planning run alongside, and if several things are ready in a pass, it starts implementing first, then reviewing, then planning. Before each further task the switch, the consent and the daily limit apply; what has begun is finished and checked. It implements a failed task again only after the human approves it anew, a follow-up after the kit approves it once more. It publishes nothing, except under rule `R-publish-run-by-pacer`, and approves nothing, except under rule `R-pacer-follow-ups`: the GO remains the move to Ready (W1). Only a human gives the consent: the write hook, the commit lock and the settings treat switching on `pacer.stage3` like lowering the strictness.

<!-- rule: R-pacer-follow-ups -->

**Pro.** **After consent the kit releases technical follow-ups itself.** The setting `pacer.followUps` (default off) only takes effect with `pacer.stage3` and `pacer.enabled`; switching it on counts like lowering the strictness. A follow-up is a `[Task]` card in the backlog with `kit:review-finding` without the title start `Auftragstreue:`, with `kit:security-finding`, or with `kit:repair`, the line `Herausgenommen:` and without the title start `Code-Review:` or `Auftragstreue:`; a repair card only once its causing card does not lie in the backlog. It is never a `[Human]` card, one with `kit:clarify`, `kit:manual`, `kit:protected` or `kit:on-hold`, or one the human withdrew: back in the backlog with `## Follow-up approved`, without `run:aborted` and without an abort or halt comment after it that provably comes from the runner (origin as in rule `R-server-start-request`). The pacer skips cards from `funde.karten` of a running publish run. It approves in the pass immediately before the implementation: move to Ready with `## Approved version` and the comment `## Follow-up approved` with time and finding. It implements in three groups: security, business tasks, other follow-ups. Follow-ups use at most the share `pacer.followUpsCostShare` of the daily limit; once it or the daily limit is reached, the kit approves no further one that day. **No running on without end:** the kit approves a failed follow-up once more, after the second failure no longer, and reports it with `## Needs support`; likewise a card from a finding on a follow-up it approved itself, as the cause or in one of its files.

<!-- rule: R-app-plan-approval -->

**Pro.** **Approving a plan from the app.** One confirmation in the desktop app approves the tasks of a plan that it names for approval and is the GO for each named task (W1); excluded ones stay as they are, and one that only comes into being afterwards is not approved. "Start now" starts the runner with `--tasks <numbers> --max-tasks <count>`. `--tasks` takes exactly the named cards, as far as they lie in Ready, instead of filtering by `kit:nightrun`; together with `--label` or a set `KIT_PACER_TASKS` it is rejected. "Approve only" starts nothing; implementation begins by hand or according to rule `R-pacer-implementation`. **The approval holds only for the confirmed version.** The comment `## Approved version` on the card carries the digest of title and text. Only the kit writes it, at the provider the app with the text that its bundled kit computes. Every start of an implementation checks it; a changed card does not begin, goes back to the backlog and needs a new approval. If one of the valid notes does not match (rule `R-own-comment`), the card does not begin. A move to Ready without a digest is a new GO without this binding.

## Approval on the board
<!-- de: 5557928340ce -->

<!-- rule: R-remote-approval -->

**Pro.** **One approval replaces steps 7 and 8.** In remote operation nobody types `push main` or `merge production`. Their place is taken by a single approval of the customer on the board: a comment `## Answer` to the question about publishing whose block `kit-antwort` names the approved commit in the field `commit`. It approves exactly this commit, for publishing (step 7) and delivery (step 8) in one go, and no further state. If the state that would go out differs from the approved commit, the approval is rejected: nothing is published, and for the newer commit a new question replaces the older one with the line `Replaces:`. The question about publishing names the commit of the preview and its address; until the preview exists, it names the commit that the check per card checked green. Every mandatory check, the security check and the code review apply unchanged (W3); the approval replaces the typed phrase, not the check. Because nobody answers the question about the code review, `push main` ends here without a push when the code review is red or fails, and names the finding (rule `R-card-code-review`). The GO and the other approvals are governed by rule `R-remote-approval-label`.

<!-- rule: R-remote-approval-label -->

**Pro.** **The other approvals and the label.** The customer approves the implementation from the app as today: the label `kit:night` on the card or, for a package, the move to Ready via the token of the app; that is the GO from rule `R-stop-go`. The path of an idea is chosen in their `## Answer` to the question of the triage. While an approval is pending — path, implementation or publishing —, the data centre sets the label `kit:approval` on the card and removes it again after the approval. The control centre shows every card with an open `## Question` or with `kit:approval` at the top as "waiting for you". Only the human can approve: the data centre writes no `## Answer` and moves no card to Ready that the customer has not approved, except under rule `R-pacer-follow-ups`; the exceptions from rule `R-stop-go` stay as they are.
