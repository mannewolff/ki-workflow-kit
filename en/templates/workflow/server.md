<!-- SPDX-License-Identifier: MIT -->
# Chapter server — the server as the project's computer
<!-- de: 63fca9eac3ea -->

Whatever is not marked as Pro belongs to Community.

## The project's computer
<!-- de: 87ff007d8f10 -->

<!-- rule: R-server-project-machine -->

**Pro.** **One computer implements.** With the setting `pacer.projectMachine` (default off) the pacer computer from `pacer.machine` is the project's computer; only it implements tasks. No implementation begins on your own computer: a manual start there becomes a start request (rule `R-server-start-request`), and the gate rejects a commit in the main copy on `mainBranch`, except a commit solely to `.claude/workflow.config.json`. Exceptions: `hotfix production`, `push main` and `rollback production` stay on your own computer; the hotfix works in a workspace of its own that the gate does not lock. The publish run runs as before on the pacer computer; on your own computer only the phrase is typed. A trifle under lane 1 is not changed on your own computer but offered as `/task` via the server. Switched off, nothing changes.

## Start request
<!-- de: e4b69ee33461 -->

<!-- rule: R-server-start-request -->

**Pro.** **A manual start begins on the server.** A manual start on your own computer or in the app writes a comment `## Start request` with the imprint of the approved version, the kind of start and the computer that wrote it to every chosen card in Ready, and starts nothing itself. The server takes it in the short pass (`pacer.dialogMinutes`) and implements only the imprinted version. A start request is a manual start and needs no stage 3, but it is subject to the same locks as a start by the pacer: daily limit, quota, one implementation at a time, `kit:manual`, dependencies and maximum count; if the pacer is switched off, the server takes none. A run contains only technical follow-ups or only other tasks, depending on the first open one; the remaining requests stay open for a later pass. Its cost counts towards the daily limit, but not towards the share `pacer.followUpsCostShare`. **Request and answer count only with proven origin,** because anyone may comment on the board: written with the kit's access on the task board (`vonKi`), on GitHub and GitLab under the account the server is signed in with. Any other comment starts nothing and settles no request; if a computer cannot prove the origin, it writes no start request, and the server begins and answers none. A chain with a goal from `implementation` writes the start request to the marked card. Repair cards likewise begin on the server; your own computer does not implement them.

## One implementation per server
<!-- de: 2d0e7da9379f -->

<!-- rule: R-server-one-implementation -->

**Pro.** **One implementation at a time.** On the project's computer, across all its projects only one run at a time implements (machine-wide lock next to the project's lock). It is taken by the implementation run, the chain stage `implementation`, "Do it now" and the continuation of a waiting session; if it is held, the pacer skips the implementation and names the project holding it. Checking and planning do not take it.

## Waiting for quota
<!-- de: 0fc2e4e5bd59 -->

<!-- rule: R-server-quota-wait -->

**Pro.** **An exhausted quota is not a failure.** If the provider reports an exhausted quota or an exhausted spending limit, the run waits until the reported time; otherwise it shows "time unknown" with the next attempt after the interval. Until then no session begins on the computer, in none of its projects, neither implementation nor checking, planning or preparation; a run already going or started by hand also waits before every session. The card stays in In progress, its run state names the time. Afterwards the run continues the begun task in the same workspace without a new approval; only a failure after that counts. A check or a plan that stops at the quota is an obstacle of the computer, not a failure. This holds on every computer with a pacer, also without `pacer.projectMachine`. Only the provider's structured error in the session's stream counts as its report, never the session's free text: what a session writes or quotes stops no computer. The run continues the same task at most 24 times. Before every continuation it checks the stops again: if the run is halting, the pacer or its implementation is switched off, the card carries `kit:clarify` or `kit:protected`, is no longer in Ready or In progress, or cannot be read, it does not continue. Both count as a failed attempt. If the first session of an implementation already has to wait, the same stops apply afterwards.

## State of the server
<!-- de: e764e6249e98 -->

<!-- rule: R-server-status -->

**Pro.** **What the server does is in the repository.** The server writes its state to refs of its own, `refs/kit/server/<machine>/status`, and next to it the head of its `mainBranch` to `refs/kit/server/<machine>/stand`, only to these refs and by replacing them; no workflow triggers on them. The state names time, interval, condition (working, waiting, ready, stopped), the card in progress, the last completed one with its result, the last result of the check per card and, while waiting, reason, time and next attempt. It counts as silent when its latest state is older than twice the interval plus 10 minutes; the app reports it with a notification, also at its next start if it was closed.

## Copy on your own computer
<!-- de: b7f52b30b552 -->

<!-- rule: R-server-local-copy -->

**Pro.** **The copy follows the server.** At session start and before every conversation in the app your own computer fetches the server's state and only fast-forwards `mainBranch` when the main copy stands cleanly on `mainBranch` and no implementation lock is held; otherwise a line names the reason. A fast-forward overwrites nothing and starts no project hooks. Only a state with a proven origin is taken over, because anyone with write access to the repository can write these refs: the server has signed it with the key your own computer knows (`kit.serverSigningKey` on the server, `kit.serverSigner` on your own computer, both only in the git config), or it is on `mainBranch` of `origin`. Commits of your own computer that remain allowed reach the server via `push main`: it fetches `origin` before every implementation. If the copy carries commits the server does not have yet, the line names their number and the step `push main`.
