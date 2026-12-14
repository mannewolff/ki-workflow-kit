<!-- SPDX-License-Identifier: MIT -->
# Chapter remote-operation — remote operation, dialog and approval on the board
<!-- de: 0b9e991d5e7f -->

Whatever is not marked as Pro belongs to Community.

## Remote operation
<!-- de: 46fc552a4336 -->

<!-- rule: R-remote-operation -->

**Pro.** **Remote operation** means: the kit runs at the provider, not at the customer. It is set with `hosting.mode: "provider"` in the config of the project; without this setting nothing in this chapter applies, and every other rule stays as it is. The work of the AI — clarifying an idea, grooming, review, planning, implementation, check per card and publishing — runs on a machine of the provider ("data centre") that cannot be reached from outside. The customer has only the control centre in the browser and the app. **The board is the only connection:** the data centre polls the control centre with the token of the project and writes back there; app and control centre read and write only cards, labels and comments. Every dialog that otherwise runs in a session on the human's machine is, in remote operation, a dialog via comments on the card (rule `R-board-dialog`), and the customer gives every approval by a button on the board (rule `R-remote-approval`). The path of an idea, the answers to questions and the approvals to implement and to publish are given by the human only, here as well.

## Dialog via the board
<!-- de: 0387ed5e7bc9 -->

<!-- rule: R-board-dialog -->

**Pro.** **Question and answer.** Every question to the customer stands as a comment with the fixed heading `## Question` and a block `kit-vorlage` on the card, in the form that `/triage` and `/groom` write in their template today. The customer's answer stands as a comment with the fixed heading `## Answer` and a block `kit-antwort` in exactly this form (contract V1 from plan #2521):

```json
{ "vorlage": "<id of the comment of the question>", "ja": true, "antworten": [{ "nr": 1, "wahl": 2 }, { "nr": 2, "text": "<own answer>" }, { "nr": 3, "zurueckstellen": true }], "weg": "<number of the chosen path, triage only>", "commit": "<approved commit, publishing only>" }
```

`ja: true` takes over all recommendations, `antworten` then names only the deviations; `ja: false` means only what `antworten` names applies. `wahl` counts from 1 in the order of the point's `optionen`. The id of the comment is supplied by the control centre. An answer without this block or in another form is no answer.

<!-- rule: R-board-dialog-open -->

**Pro.** **When a question is open.** A question is open until each of its points is answered in a comment `## Answer` carrying its id. A deferred point counts as unanswered; a further answer to the same question complements the earlier one instead of replacing it. If a new question replaces an older one, it carries the line `Replaces: <id>` directly under the heading; the older one is closed by that, even with unanswered points, and a later answer to it does not count. Per card the youngest open question applies. The headings `## Question`, `## Answer` and `## Conversation` and the line `Replaces:` stand in the project language as `node .claude/kit/board.mjs names` names them.

<!-- rule: R-board-conversation -->

**Pro.** **Conversation.** If a point needs a conversation, it is a thread of comments `## Conversation` on the card. Every turn of the customer is a comment; the data centre continues the session of the card with `--resume <id>` and writes its turn as a comment with the line `From: AI`. A turn counts as a turn of the AI only if the access of the data centre wrote it. The session id lies in the data centre per card, not on the board. A conversation decides nothing: it ends with a question or an answer given by the customer.

<!-- rule: R-board-dialog-mode -->

**Pro.** **Board dialog mode.** `/triage`, `/groom` and `/resolve-halt` know, besides the conversation in a session, a second mode, recognisable by `KIT_DIALOG=board`. Part 1 writes the list of points, posts the question as a comment and ends — the session does not wait for the answer. Part 2 reads the comment `## Answer`, writes answers, lane and note, and takes the chosen path as after the yes in the conversation; `/resolve-halt` writes the customer's decision via `app decide`. In board dialog `app decide` and `app continue` write to the board themselves, under the kit's login; there is no app here to write for them. Only with `KIT_DIALOG=board` does the rejection reason "unattended" drop away for these commands; without the variable it stays. A session waiting for an answer could not be told apart from a failure by the runner; in board dialog none waits.

## Pacer in remote operation
<!-- de: 4f036c33a870 -->

<!-- rule: R-remote-pacer -->

**Pro.** **Three kinds of the pacer.** In the data centre the pacer triggers the work; nothing runs at the customer. Besides its previous cycle it knows three kinds:

- `dialog` — a new idea without a question starts part 1 of triage; a new `## Answer` starts part 2 of triage or grooming; a reviewed requirement with open questions starts part 1 of grooming; a new turn in the `## Conversation` starts the conversation turn. It has its own short cycle (`pacer.dialogMinutes`, default 2), runs next to a living run like reviewing and planning, starts at most one dialog session per project per pass and counts against `pacer.dailyCostUsd`.
- `umsetzen` (implement) — packages in Ready or a card with `kit:night` start the implementation run or the chain as before.
- `veroeffentlichen` (publish) — an approval according to rule `R-remote-approval` is present and starts publishing the approved commit.

`umsetzen` and `veroeffentlichen` exist only with `hosting.mode: "provider"`; outside remote operation the pacer stays as it is.

**Next to a run of the human.** `umsetzen` and `veroeffentlichen` do not start while a run started by a human is alive; the pass then names the reason in the log and chooses among the remaining kinds instead of ending. Reviewing and planning (kinds `pruefen` and `kette`) run next to a run of the human and skip only the requirement that this run occupies.

## Approval on the board
<!-- de: 5f38c9876b5b -->

<!-- rule: R-remote-approval -->

**Pro.** **One approval replaces steps 7 and 8.** In remote operation nobody types `push main` or `merge production`. Their place is taken by a single approval of the customer on the board: a comment `## Answer` to the question about publishing whose block `kit-antwort` names the approved commit in the field `commit`. It approves exactly this commit, for publishing (step 7) and delivery (step 8) in one go, and no further state. If the state that would go out differs from the approved commit, the approval is rejected: nothing is published, and for the newer commit a new question replaces the older one with the line `Replaces:`. The question about publishing names the commit of the preview and its address; until the preview exists, it names the commit that the check per card checked green. Every mandatory check, the security check and the code review apply unchanged (W3); the approval replaces the typed phrase, not the check. Because nobody answers the question about the code review, `push main` ends here without a push when the code review is red or fails, and names the finding (rule `R-card-code-review`). The GO and the other approvals are governed by rule `R-remote-approval-label`.

<!-- rule: R-remote-approval-label -->

**Pro.** **The other approvals and the label.** The customer approves the implementation from the app as today: the label `kit:night` on the card or, for a package, the move to Ready via the token of the app; that is the GO from rule `R-stop-go`. The path of an idea is chosen in their `## Answer` to the question of the triage. While an approval is pending — path, implementation or publishing —, the data centre sets the label `kit:approval` on the card and removes it again after the approval. The control centre shows every card with an open `## Question` or with `kit:approval` at the top as "waiting for you". Only the human can approve: the data centre writes no `## Answer` and moves no card to Ready that the customer has not approved; the exceptions from rule `R-stop-go` stay as they are.
