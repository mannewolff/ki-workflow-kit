#!/usr/bin/env node
// SPDX-License-Identifier: MIT
/**
 * claude-workflow-kit Runner (Issue #131)
 *
 * Arbeitet die Ready-Spalte unbeaufsichtigt ab: pro Issue eine FRISCHE
 * Headless-Session (`claude -p "/implement-next #N"`), sequenziell, bis Ready
 * leer oder --max erreicht ist. Das Board ist einziges Koordinations- und
 * Erfolgssignal (Issue in In review = Erfolg). Der Runner pusht nie auf Haupt- oder
 * Veröffentlichungszweig; er sichert bei `backup.automatic` auf `sicherung/<rechner>`.
 *
 * Die Issue-Wahl liegt ausschliesslich hier (Issue #191): Label-Filter,
 * Abhaengigkeits-Pruefung und Board-Reihenfolge entscheiden, welches Issue dran
 * ist, und die Session bekommt es als Argument verbindlich uebergeben. Solange
 * der Skill selbst "das oberste Ready-Issue" waehlte, gab es zwei Wahrheiten
 * ueber das Dran-Sein: eine Session konnte am Label-Filter vorbei ein fremdes
 * Issue implementieren, waehrend das beauftragte faelschlich als Fehlschlag ins
 * Backlog wanderte (live beobachtet in kanban-kit, 2026-07-29).
 *
 * Aufruf im Projekt-Root:  node .claude/kit/night.mjs [Flags]
 *
 * Flags:
 *   --chain            Kette (Plan #638): je [Fachlich]-Issue mit dem Label aus
 *                      night.kette.label eine Kette aus /techplan, Formpruefung,
 *                      /issue-review — im eigenen Worktree, mit Zeit- und Kostenbudget.
 *                      --max zaehlt hier Ketten (Default 3). Laeuft neben einem
 *                      Umsetzungslauf; ein Issue in In progress haelt sie nicht auf.
 *                      Ausnahme unter Variante B: Deren Umsetzungsstufe baut in der
 *                      Hauptkopie und nimmt dafuer denselben Lock wie der
 *                      Umsetzungslauf (.claude/night-umsetzung.lock, Issue #696) —
 *                      wer ihn gehalten vorfindet, laesst die Umsetzung aus.
 *   --card <N>         nur mit --chain oder --check: genau diese Karte statt aller
 *                      vorgemerkten, mit denselben Pruefungen; erfuellt sie sie nicht,
 *                      startet nichts (Issue #1942, #2438)
 *   --prepare          nur die Vorbereitung der Veroeffentlichung mit der Reparaturschleife, ohne
 *                      Umsetzung aus Ready; Budget aus --timeout-min, sonst night.kette.vorbereitungMin.
 *                      Ab dem Start meldet check-preparation "laeuft" (Issue #2139)
 *   --detach           startet den Lauf losgeloest als eigene Prozessgruppe, Log in
 *                      .claude/night-run-<zeit>.log, und kehrt sofort zurueck (Issue #2139)
 *   --card-check       nur die Pruefung je fertiger Karte (Pro, Issue #2149): sperrt ueber
 *                      .claude/kartenpruefung.json, fuehrt fremde Pruefzweige und eigene Commits
 *                      in einem Worktree auf origin/<mainBranch> zusammen, legt mit
 *                      release.commands den Release-Commit oben auf; laeuft schon eine Pruefung,
 *                      vermerkt der Start nur den Nachlauf. In Community wirkungslos
 *   --again            nur mit --card-check: prueft den juengsten Stand auch ohne neuen Commit;
 *                      bei unveraendertem Stand behaelt der Lauf im Build-Dienst die gruenen
 *                      Ergebnisse (Issue #3065)
 *   --full             nur mit --card-check --again: verlangt den vollen Prueflauf ueber die Zeile
 *                      `Voller Prüflauf: verlangt` im Commit des Durchgangs (Issue #3065)
 *   --from-hook        nur mit --card-check, der Start aus den Git-Hooks: prueft nur, wenn seit dem
 *                      zuletzt geprueften Stand ein Commit eine Karte fertig gemacht hat (Issue #2509);
 *                      in Pro mit Build-Dienst uebertraegt er dann statt zu pruefen (Issue #3244)
 *   --abort            nur mit --card-check: bricht die laufende Pruefung je Karte im Vordergrund ab,
 *                      samt ihrer Teile und des Laufs im Build-Dienst; nur der Mensch (Issue #2517)
 *   --card-transfer    nur die Uebertragung ohne Pruefung (Pro mit Build-Dienst, Issue #3242): hinter
 *                      der Sperre der Pruefung je Karte der zusammengefuehrte Stand ohne Release-Commit
 *                      auf transfer/<pushCheck.branch>-<rechner>, nur wenn kein Workflow darauf
 *                      anspringt; nie auf den Pruefzweig. Laeuft schon eine Pruefung oder
 *                      Uebertragung, endet der Start ohne Push. Mit --detach losgeloest
 *   --pacer            ein Durchgang des Taktgebers (Pro, Issue #2440): waehlt hoechstens eine
 *                      Anforderung und startet fuer sie losgeloest --check oder --chain mit
 *                      --card <N>; nur auf dem Rechner aus pacer.machine und mit pacer.enabled.
 *                      Im Fernbetrieb zuerst veroeffentlichen, dann umsetzen (Issue #2531).
 *                      In Community endet er mit der Pro-Meldung und Exit 3
 *   --retry <N>        nur mit --pacer: loescht den Fehlschlag der Karte N im Zustand des
 *                      Taktgebers; der naechste Durchgang nimmt sie wieder auf (Issue #2441)
 *   --dialog           mit --pacer ein Dialog-Durchgang (Pro, Issue #2529): nur mit hosting.mode
 *                      "provider", auch neben einem lebenden Lauf; startet fuer hoechstens eine
 *                      Karte losgeloest --dialog --card <N> --part <1|2|weg|gespraech>. Ohne --pacer genau diese
 *                      Dialog-Sitzung: /triage #N bzw. /groom #N mit KIT_DIALOG=board
 *   --part <1|2|weg|gespraech|veroeffentlichen> nur mit --dialog: der Teil der Dialog-Sitzung, weg geht den
 *                      gewaehlten Weg einer Idee (Issue #3601), gespraech ist der Gespraechszug,
 *                      veroeffentlichen /push-main und /merge-production nach der Freigabe am Board (Issue #2531)
 *   --publish-run      der Veroeffentlichungslauf (Pro, Issue #2702, Plan #2642): mit genau einer Geste.
 *                      --request [--merge-production] legt den Auftrag als leeren Commit auf
 *                      publish-run/<pushCheck.branch> an (Stand wie bei --card-check); ein offener
 *                      Auftrag endet mit Exit 1 und seiner ID. --resume uebernimmt den Auftrag oder
 *                      setzt ihn fort und prueft den Stand des Auftrags (Issue #2704), Zustand in
 *                      .claude/publish-run.json; ohne Auftrag Exit 0.
 *                      --abort setzt den Abbruch-Commit Publish-Run-Abort auf den Auftragszweig, von
 *                      jedem Rechner. --detach nur mit --request und --resume. Laufart veroeffentlichung
 *   --repair <N>       setzt genau die Reparaturkarte N um, gestartet vom Reparatur-Kreislauf der
 *                      Pruefung je Karte in seinem Worktree (Pro, Issue #2153); Laufart reparatur
 *   --direct <N>       „Gleich erledigen“ an genau der Idee N (Pro, Issue #3603, Plan #3581 E10): nur mit
 *                      der Wahl eines Menschen, in eigener Arbeitskopie unter der Umsetzungssperre und im
 *                      Rahmen aus app.quickFix; nur Gruenes kommt in den Hauptzweig. Wartet die Aenderung
 *                      an offenen Dateien unter refs/kit/direkt/<N>, holt der naechste Aufruf nur die
 *                      Uebernahme nach. Veroeffentlicht nichts
 *   --max <N>          maximale Session-Starts pro Lauf (Default 10)
 *   --max-tasks <N>    hoechstens N Aufgaben aus Ready, die Zahl eines Starts aus der App; nicht
 *                      mit --max, --chain, --check, --card-check, --prepare und --repair. Steht
 *                      als aufgabenGrenze am Ergebnisstand (Issue #2395, Plan #2393)
 *   --tasks <N,M>      nur diese Karten aus Ready, durch Komma getrennt, auch ohne Label; die
 *                      Karten eines Starts aus der App. Allein ohne Zahl, mit --max-tasks gilt
 *                      die Zahl; nicht mit --label und KIT_PACER_TASKS, nur in der Umsetzung
 *                      aus Ready. Kein Feld am Ergebnisstand (Issue #3640, Plan #3545, E4).
 *                      <N>:<Abdruck> nimmt die Karte nur in dieser Fassung von Titel und Body (Issue #3675)
 *   --model <id>       Modell der Sessions des Laufs (sonst night.modell, sonst claude-opus-5-5)
 *   --timeout-min <N>  Zeitlimit pro Runde in Minuten (Default 60)
 *   --concurrent <N>   gleichzeitige Pakete (sonst night.concurrentPackages, sonst 1 = aus)
 *   --implementation-night-min <N>
 *                      Gesamtgrenze des Umsetzungslaufs in Minuten (sonst
 *                      night.implementationNightMin, sonst keine)
 *   --dry-run          zeigt Reihenfolge + Abhaengigkeits-Bewertung, startet nichts
 *   --no-checks-ok     Start ohne Pruefung der Paketstufe erlauben
 *   --label <name>     verarbeitet nur Ready-Issues mit diesem Label (Default
 *                      kit:nightrun); --label none schaltet den Filter ab (altes
 *                      Verhalten: striktes ready[0])
 *   --verbose [no|yes] Live-Verlaufsprotokoll: liest den stream-json-Output der
 *                      Session und loggt Tool-Aufrufe und Text-Snippets mit. Das
 *                      ist der Normalfall und braucht kein Flag; --verbose no
 *                      schaltet es ab, --verbose allein ist der Vorgabewert und
 *                      damit wirkungslos
 *   --version          Kit-Stand dieser Datei (greift vor allen Checks)
 *   --help, -h         Usage-Uebersicht (greift vor allen Checks, keine Config noetig)
 *
 * Verhalten bei Fehlschlag einer Runde (Issue nicht in In review):
 *   - Session-Exit != 0 (kein Timeout) -> Infrastruktur-Fehler (Auth, CLI kaputt):
 *     harter Stopp, Issue bleibt unangetastet (kein Kommentar, kein Backlog-Move)
 *   - Working Tree dirty  -> Salvage-Versuch (siehe unten); kommt er nicht zustande
 *     oder endet ohne Commit, liegen die Reste im Stash `nachtrest #<id> <lauf>`, das
 *     Issue geht mit Vermerk ins Backlog, Laufstand `abgebrochen`, und der Lauf geht
 *     weiter (Issue #1089). Seit Issue #2888 (Plan #2858, E21) gilt das auch, wenn die
 *     Rettung committet oder gezogen und doch Reste hinterlassen hat, und fuer Reste nach
 *     einem Erfolg; jede herausgenommene Arbeit steht in der Sammelmeldung. Harter Stopp
 *     nur, wenn der Stash scheitert
 *   - Working Tree sauber -> Issue mit Kommentar zurueck ins Backlog, weiter
 *   - Bremse (Issue #1388-#1390): Faehrt die Session dieselbe Pruefung zu oft gleich
 *     rot, beendet der Runner sie vor der Zeitgrenze. Ausgang `festgefahren`: kein
 *     Salvage, Reste wie oben im Stash, Vermerk mit Pruefung und Fehler, Backlog, weiter
 *
 * Salvage (Issue #167): Eine Session, die einen langen Check im Hintergrund
 * startet und ihren Turn beendet, bevor das Ergebnis da ist, verliert es — eine
 * headless -p-Session hat keinen Folge-Turn. Das Board zeigt dann einen
 * Fehlschlag, obwohl die Arbeit fertig ist. Vor dem Stash verifiziert der
 * Runner deshalb die Pflicht-Pruefungen selbst — mit `checks.mjs run --finish <id>
 * --fresh` im Zielprojekt (Issue #919), damit der Nachweis entsteht, den das
 * Commit-Gate liest. Sind sie gruen,
 * bekommt genau eine Salvage-Session pro Issue die Chance, den Zwischenstand
 * gegen das Issue zu pruefen, zu committen und erst bei sauberem Arbeitsbaum das
 * Board zu bewegen. Rote Checks -> kein Salvage, die Reste gehen in den Stash.
 * Endet die Session nicht mit sauberem Baum UND der Karte in In review, unterscheidet
 * der Runner drei Endzustaende (Issue #672): kein Commit und kein Board-Zug (Stash wie
 * oben, Issue #1089), Commit ohne Board-Zug (unvollstaendig) und In review bei
 * unsauberem Baum (widerspruechlich) — seit Issue #2888 alle drei mit Stash und Backlog. Immer an; ein
 * Opt-out-Flag waere in der Praxis wirkungslos, weil man es beim Start vergisst.
 * Die Vorpruefung mergt den env-Block aus .claude/settings.json und
 * .claude/settings.local.json (local gewinnt, wie in Claude Code) in die eigene
 * Kindprozess-Umgebung (settingsEnv/runBuildChecksSync) — sonst fehlen
 * projektspezifische Variablen, die sonst nur Claude Codes eigene Bash-Aufrufe
 * bekommen, und die Vorpruefung liefert ein falsches Rot (kanban-kit #445, #168).
 * Sind die Checks rot und ist config.formatFixCommand gesetzt, laeuft das Kommando
 * genau einmal und die Checks werden genau einmal wiederholt (Issue #169): ein
 * reiner Formatverstoss ist mechanisch behebbar und darf keinen Lauf beenden, in
 * dem noch zwanzig Issues warten. Bleiben sie rot, war das Format nicht die Ursache.
 * Timeout (--timeout-min) zaehlt als issue-spezifisch, nicht als Infrastruktur.
 * Verhalten bei Erfolg einer Runde (Issue in In review):
 *   - Working Tree sauber -> weiter mit der naechsten Runde
 *   - Working Tree dirty   -> harter Stopp (unkommittete Reste wuerden die naechste
 *     Runde vergiften, siehe Issue #152)
 * Abhaengigkeiten: `## Abhaengigkeiten` muss erfuellt sein (referenzierte #N nicht in
 * Backlog, Ready oder In progress), sonst wandert das Issue kommentiert ins Backlog (Kaskade).
 * Nicht implementierbare Issues werden vor dem Session-Start am Titel erkannt und
 * kommentiert ins Backlog gestellt: `[Fachlich]` (PO-Story, wird gegroomt, #146),
 * `[Idee]` (rohe Anforderung, noch kein Arbeitspaket, #192) und `[Plan]` (Plandokument, muss erst
 * per /issues in Arbeitspakete zerlegt werden, #276).
 *
 * Seit Stufe 2 des Prozess-Umbaus (Plan #638) kennt diese Datei zwei Betriebsarten: die
 * Implementierung (ohne Flag) und die Kette (--chain). Die Flags --review,
 * --erzeuge, --stufe, --review-label und --erzeuge-label bleiben dem Parser bekannt und
 * enden mit einer Meldung, die das sagt — ein "unbekanntes Argument" liesse den
 * Menschen raten, ob er sich vertippt hat.
 *
 * Kette (--chain, Plan #638, Issue #643): Ein [Fachlich]-Issue mit dem Label aus
 * night.kette.label ist der Auftrag; der Start entfernt das Label (jedes Setzen
 * autorisiert genau eine Kette). Je Kette ein eigener Worktree unter dem
 * Temp-Verzeichnis, darin nacheinander /techplan #F (Stufe plan), issue check-form mit
 * hoechstens night.kette.korrekturrunden Korrektursessions, /issue-review #M (Stufe
 * review), /issues #M (Stufe pakete, Formpruefung je Paket) und eine lesende
 * Abdeckungs-Session, die die Pakete gegen den Fachplan haelt (Stufe abdeckung, ihr Text
 * steht im Ergebnisstand). Aeltere Plandokumente zum selben Fachplan bekommen den
 * Kommentar "Ueberholt durch Plan #M". Testhinweise der Formpruefung (eigene Tests
 * gefuehrter Bausteine, die der Plan nicht nennt) halten nichts an; was davon nach der
 * Planungssitzung stehen bleibt, schreibt der Runner als Kommentar "## Testhinweise der
 * Formpruefung" an den Plan (Issue #1033). Jede Stufe endet fertig, angehalten (genau eine Stopp-Frage: Kommentar
 * "## Kette angehalten" und kit:klaeren am Fachplan; eine offene Frage im Plan haelt erst nach
 * der Stufe review an, vor dem Schnitt in Pakete, Plan #1697) oder abgebrochen (Zeitbudget der
 * Stufe, Kostenbudget der Kette, technischer Fehler, kein Plan entstanden). Kandidaten
 * ausserhalb von Backlog oder mit kit:klaeren werden uebersprungen, ihr Label bleibt.
 * Ebenso ein Fachplan, der im Ziel die Zeile "Wartet auf Ereignis:" traegt, und ein Plan,
 * dessen Fachplan sie traegt; der Grund nennt den Wartegrund und `issue hold <N> --lift`
 * (Plan #1624, Issue #1663). Der Ergebnisstand traegt die Art "kette".
 *
 * Test-Hooks (nur fuer Tests gedacht):
 *   NIGHT_CLAUDE_CMD  ersetzt den claude-Aufruf durch ein Shell-Kommando
 *                     (erhaelt NIGHT_ISSUE_ID als Umgebungsvariable).
 *   NIGHT_VORFLUG_CMD ersetzt den Start der VORFLUG-Session durch ein
 *                     Shell-Kommando — getrennt von NIGHT_CLAUDE_CMD, damit ein
 *                     Test die beiden Session-Arten auseinanderhalten kann
 *                     (Issue #269).
 *   NIGHT_VORFLUG_TIMEOUT_MS ueberschreibt das Zeitlimit der Vorflug-Session.
 *   NIGHT_VORFLUG_ENGPASS_MS ueberschreibt die Wartezeit vor einem neuen Vorflug nach
 *                     einem voruebergehenden Engpass (Vorgabe 5 Minuten, Issue #1766).
 *   NIGHT_PROMPT      wird jeder Session als Umgebungsvariable gesetzt und
 *                     enthaelt genau den Prompt, mit dem sie gestartet wurde.
 *                     Nur so ist der uebergebene Auftrag (/implement-next #N)
 *                     auch dann pruefbar, wenn NIGHT_CLAUDE_CMD den echten
 *                     claude-Aufruf ersetzt (Issue #191).
 *   NIGHT_TIMEOUT_MS  ueberschreibt das Rundenzeitlimit in Millisekunden
 *                     (statt --timeout-min), damit der Timeout-Pfad schnell
 *                     testbar ist. Gilt auch fuer die Salvage-Session.
 *   NIGHT_TIMEOUT_STUFE beschraenkt NIGHT_TIMEOUT_MS auf die Sessions dieser
 *                     Stufe (plan, review, pakete, abdeckung, umsetzung); alle
 *                     anderen behalten ihr regulaeres Limit (Issue #1080).
 *   NIGHT_SALVAGE     wird der Salvage-Session als Umgebungsvariable gesetzt
 *                     (Wert "1"), damit ein Fake-Hook die beiden Session-Arten
 *                     unterscheiden kann.
 *   NIGHT_NACHBAR_DIR Verzeichnis, aus dem night.mjs board.mjs, board/ und checks.mjs
 *                     laedt (statt neben der eigenen Datei). Nur fuer Tests.
 *   NIGHT_AUSWERTUNG_TIMEOUT_MS ueberschreibt das Zeitlimit der beiden
 *                     Auswertungen (Aufwand, Wirksamkeit), damit der
 *                     Timeout-Pfad schnell testbar ist.
 *   NIGHT_PULS_MS     ueberschreibt den Takt der Puls-Datei (Vorgabe eine Minute),
 *                     damit ein Test ihre Erneuerung sehen kann (Issue #1084).
 *   NIGHT_BESTAETIGUNG_MS ueberschreibt die Bestaetigungsfrist des Beanspruchens
 *                     (Vorgabe zehn Sekunden), damit nicht jeder Kettentest sie
 *                     abwartet (Issue #1188).
 *   KIT_NIGHT_WAECHTER=0 unterdrueckt den Start des Waechters (Issue #1085).
 *   KIT_NIGHT_WAECHTER_FRIST_S setzt die Frist des Waechters in Sekunden statt
 *                     night.stand.fristMin (Issue #1085).
 */

import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, mkdirSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { homedir } from "node:os";

// Kit-Stand, aus dem diese Datei stammt (Issue #170). Bewusst KEINE eigene
// Versionsachse: der Wert ist die Kit-Version aus install.mjs und wird von
// tools/sync-blobs.mjs eingestempelt. Nicht von Hand aendern.
const KIT_VERSION = "6.6.0";

// ============================================================
// Texte an den Menschen (Issue #1484, Plan #1420 E13/E14)
// ============================================================
//
// Die Zeilen, die kanban-kit aus dem Textprotokoll liest (Laufstart, Laufende, Dry-Run,
// WARNUNG, Vorflug, Schlusszeile), nehmen englisch genau die Form der Vorlage am Plan #1420.
// Vertrag bleibt (E14): die Fehlerklassen von fail(), die Werte des Ergebnisstands und die
// Feldnamen (`ok`, `fehler`), der Ausgang `harterStopp`.
//
// Die Hilfe gibt es einmal, englisch, in jedem Projekt (Issue #1565, Plan #1548 E7); die
// uebrigen Meldungen stehen zweisprachig in TEXTE.
//
// SYNC: Die Vorgaben fuer --model und --label stehen als DEFAULT_MODEL und DEFAULT_LABEL in
// kit/night/grundlagen.mjs. Der Text steht hier, weil --help antwortet, bevor ein Teil
// geladen ist; test/night-grundlagen-argumente.test.mjs haelt beide Stellen gleich.
const HILFE = `Runner: works through the Ready column unattended —
one fresh headless session per issue (/implement-next #N), one after another.
Success is measured on the board (issue in In review). It never pushes to the
main or release branch; with backup.automatic it backs up to backup/<computer>.

Usage (in the project root):
  node .claude/kit/night.mjs [flags]

Flags:
  --chain            Chain instead of implementation: for each
                     [Requirement] issue with the label from night.kette.label (default
                     kit:night) a chain of /techplan, form check, /issue-review, /issues
                     and coverage in its own worktree, with a run report on the
                     requirement. A second label
                     from night.kette.varianteBLabel (default kit:carry-through) selects
                     variant B instead of variant A; without that label variant A runs.
                     A goal label decides where the chain ends: goal:plan, goal:packages,
                     goal:implementation or goal:push-prepared. planreview:1 or
                     planreview:2 on the requirement sets how many models review the
                     plan. With goal:push-prepared the stage preparation follows once after
                     all chains: prepare /push-main (the session does not push), result in
                     .claude/push-vorbereitung.json and as a run report. On the way via
                     the build service the runner then pushes the prepared commit to the
                     check branch (never the main or production branch), waits for the
                     verdict and records it there (Pro).
                     --max counts chains (default 3); --label does not apply here, the
                     label comes from the config. Budgets in night.kette.
  --card <N>         with --chain or --check only: exactly this card instead of all
                     marked ones, with the same checks; if it does not meet them,
                     nothing starts and the log names the reason
  --check            Check run instead of implementation: for each
                     [Requirement] or [Plan] issue with the label from pruefLauf.label
                     (default kit:check) one /issue-review session in a worktree per run,
                     one after another; a [Plan] is checked at stage plan. The run
                     moves no card and sets no label beyond what the review itself
                     leaves behind; it is limited by its budgets in pruefLauf, not by a
                     number — --max is allowed but not needed. --label does not apply
                     here, the label comes from the config. It has no preview:
                     /issue-review --dry-run shows documents and reviewers.
  --prepare          only the preparation of the release with the repair loop, no
                     implementation from Ready; budget from --timeout-min, otherwise
                     night.kette.vorbereitungMin. From the start check-preparation
                     reports "laeuft" (running). Pro.
  --detach           starts the run detached in its own process group, log in
                     .claude/night-run-<time>.log, and returns at once
  --card-check       only the check of finished cards (Pro): locks via
                     .claude/kartenpruefung.json, merges the other computers' check
                     branches and the own unpublished commits in a worktree on
                     origin/<mainBranch> and, with release.commands, puts a release
                     commit on top; if a check is already running, the start only
                     notes a follow-up. No effect in Community. Combinable with --detach
  --again            with --card-check only: checks the latest state even without a
                     new commit; with an unchanged state the run in the build service
                     keeps the green results
  --full             with --card-check --again only: requests the full check run via
                     the line 'Voller Prüflauf: verlangt' in the commit of the pass
  --from-hook        with --card-check only, the start from the git hooks: checks only
                     if a commit has finished a card since the last checked state; in
                     Pro with build service it transfers instead of checking
  --abort            with --card-check only: cancels the running card check in the
                     foreground, with all its parts and the run in the build service;
                     for humans only, never the runner or the pacer
  --card-transfer    only the transfer without a check (Pro with build service): behind
                     the lock of the card check, merges like --card-check, without a
                     release commit, and pushes the result to
                     transfer/<pushCheck.branch>-<computer> — only if no workflow runs
                     on that branch, never to the check branch. If a check or transfer
                     is already running, the start ends without a push. Combinable
                     with --detach
  --pacer            one pass of the pacer (Pro): picks at most one requirement and
                     starts --check or --chain with --card <N> for it, detached; only on
                     the computer named in pacer.machine and with pacer.enabled. In
                     remote operation publishing first, then implementing. In
                     Community it ends with the Pro message and exit 3
  --retry <N>        with --pacer only: clears the failure of card N in the pacer's
                     state; the next pass takes it up again
  --dialog           with --pacer one dialogue pass (Pro): only with hosting.mode
                     "provider" or pacer.preparation, also next to a living run; starts --dialog --card <N>
                     --part <1|2|weg|gespraech> detached for at most one card. Without --pacer exactly
                     this dialogue session: /triage #N or /groom #N with KIT_DIALOG=board
  --part <1|2|weg|gespraech|veroeffentlichen> with --dialog only: the part of the dialogue session, weg takes the path a
                     human chose for an idea, with the model of the other runs, gespraech is the conversation turn,
                     veroeffentlichen runs /push-main and /merge-production after the approval on the board
  --publish-run      the publish run (Pro), with exactly one gesture:
                     --request [--merge-production] creates the request as an empty
                     commit on publish-run/<pushCheck.branch> over the state of
                     --card-check; an open request ends with exit 1 and its ID.
                     --resume takes the request over or continues it and checks the
                     state of the request, state in .claude/publish-run.json; without
                     a request exit 0. --abort puts
                     the cancellation commit Publish-Run-Abort on the request branch,
                     from any computer. --detach only with --request and --resume
  --repair <N>       implements exactly the repair card N, started by the repair cycle
                     of the card check in its worktree (Pro)
  --direct <N>       fixes exactly the idea N right away (Pro): only with the choice of a human,
                     in a working copy of its own under the implementation lock and within
                     app.quickFix; only a green change reaches the main branch. A change that waits
                     for open files is kept under refs/kit/direkt/<N>, and the next call only
                     retries the merge. Publishes nothing
  --max <N>          maximum session starts per run (default 10)
  --max-tasks <N>    at most N tasks from Ready, the number of a start from the app;
                     not with --max, --chain, --check, --card-check, --prepare or --repair
  --tasks <N,M>      only these cards from Ready, separated by commas, also without the
                     label; the cards of a start from the app. Alone without a number, with
                     --max-tasks the number applies; not with --label or KIT_PACER_TASKS,
                     only in the implementation from Ready. <N>:<digest> takes the card only
                     while its title and body still carry this digest
  --model <id>       model of the sessions of the run (otherwise night.modell, otherwise claude-opus-5-5)
  --timeout-min <N>  time limit per round in minutes (default 60)
  --concurrent <N>   simultaneous packages (otherwise night.concurrentPackages, otherwise 1 = off)
  --implementation-night-min <N>
                     overall limit of the implementation run in minutes
                     (otherwise night.implementationNightMin, otherwise none)
  --dry-run          shows order + dependency assessment, starts nothing
  --no-checks-ok     allow a start without checks at package level
  --label <name>     process only Ready issues with this label
                     (default kit:nightrun); --label none switches the
                     filter off (old behaviour: strictly the first Ready issue)
  --verbose [no|yes] live log: tool calls and text snippets of the running
                     session are logged (via stream-json). On without a
                     flag; --verbose no switches it off, --verbose yes
                     switches it on explicitly, --verbose without a value
                     is the default and therefore has no effect
  --version          kit version of this file
  --help, -h         this overview

Salvage (always on): If a round ends without a board result but with changes in the
working tree, the runner verifies on its own — with "checks.mjs run --finish <id>
--fresh", the same run whose evidence the commit gate reads. If they are green, exactly
one salvage session per issue gets the chance to check the intermediate state against
the issue, to commit, and only with an empty "git status --porcelain" to move it to
In review (time limit 10 min). The command for this is in the session's prompt and
leaves out the same runtime files the leftover guard does not count as leftovers
— otherwise the session would judge more strictly than the runner. Red checks lead to a
hard stop, and so does every salvage that does not end with a clean tree and the card in
In review — the log then names one of three end states: "SALVAGE ATTEMPT failed"
(no commit, board not moved), "SALVAGE INCOMPLETE" (commit, board not moved) or
"SALVAGE CONTRADICTORY" (In review, but work was left behind).

If "formatFixCommand" is set in the config (e.g. "mvn spotless:apply" or
"npx prettier --write ."), it runs exactly once on red checks, then the checks are
repeated exactly once: a pure format violation no longer topples a run this way. If
the checks stay red, the format was not the cause -> hard stop.
Without the field nothing changes.

Examples:
  caffeinate -i node .claude/kit/night.mjs
  TBX_TOKEN="$(cat .claude/tbx-night.token)" caffeinate -i node .claude/kit/night.mjs

Details: page "Runner" in the kit documentation.
`;

export const TEXTE = Object.freeze({
  de: Object.freeze({
    dokumenteFehlt: "board/dokumente.mjs fehlt neben night.mjs — der Runner braucht den Board-Adapter.",
    boardFehltPraefix: "board.mjs liegt nicht neben night.mjs ({pfad}) — das Praefix {praefix} ist nicht erkennbar.",
    boardFehltAbhaengigkeiten: "board.mjs liegt nicht neben night.mjs ({pfad}) — die Herkunft der Abhaengigkeiten ist nicht lesbar.",
    boardFehltErkennung: "board.mjs liegt nicht neben night.mjs ({pfad}) — die Erkennung geschuetzter Dateien ist nicht verfuegbar.",
    boardFehltKommentar: "board.mjs liegt nicht neben night.mjs ({pfad}) — der Halt-Kommentar fuer geschuetzte Dateien ist nicht verfuegbar.",
    boardFehltFreigabe: "board.mjs liegt nicht neben night.mjs ({pfad}) — die Freigabe geschuetzter Dateien ist nicht verfuegbar.",
    checksFehlt: "checks.mjs liegt nicht neben night.mjs ({pfad}) — der Ort der Pruef-Zusammenfassung ist unbekannt.",
    nachbarFehlt: "{datei} liegt nicht neben night.mjs ({pfad})",
    auswertungAufwand: "Aufwands-Auswertung",
    auswertungWirksamkeit: "Wirksamkeits-Auswertung",
    auswertungBefunde: "Befunde-Auswertung",
    auswertungDateiFehlt: "{pfad} liegt nicht vor",
    auswertungZeitlimit: "Zeitlimit von {ms} ms ueberschritten",
    auswertungStart: "{pfad} liess sich nicht starten: {fehler}",
    auswertungExit: "Exit {status}: {zeile}",
    auswertungUnlesbar: "Ausgabe nicht lesbar: {fehler}",
    auswertungFehlgeschlagen: "{bezeichnung} fehlgeschlagen: {fehler} — der Lauf endet unveraendert.",
    ergebnisstandNichtReserviert: "Ergebnisstand konnte nicht reserviert werden: {fehler}",
    modusImplementierung: "Implementierung",
    modusKette: "Kette",
    modusPruefung: "Pruefung",
    modusReparatur: "Reparatur",
    modusVeroeffentlichung: "Veroeffentlichungslauf",
    versionUnbekannt: "unbekannt (Kopie ohne Versionsstempel)",
    versionsDrift: "WARNUNG: Versions-Drift in .claude/kit/ — night.mjs ist v{version}, board.mjs ist {andere}. "
      + "Die Installation ist halb aufgefrischt; bitte per install.mjs erneuern. Der Lauf geht weiter.",
    warnung: "WARNUNG: {meldung}",
    settingsUngueltig: "settings-Datei ungueltig — keine ihrer Einstellungen (env, sandbox, permissions) waere in den Sessions des Laufs wirksam: {befunde}",
    stufeNichtStartbar: "WARNUNG: Stufe {stufe} nicht startbar: {grund}",
    stufeModellUnbekannt: "Hinweis: Stufe {stufe}: {hinweis}",
    inProgress: "Issue(s) in In progress ({ids}) — Crash-Rest? Bitte manuell aufraeumen, dann neu starten.",
    baumUnsauber: "Working Tree ist nicht sauber. Bitte committen oder aufraeumen, dann neu starten.",
    // Kaputter Stand beim Start und ungueltige Budget-Zahlen (Issue #2888, Plan #2858, E21).
    inProgressBleibt: "Karte(n) in In progress ({ids}): Der Lauf setzt getrennt um und zieht keine Karte nach In progress — sie bleiben, wo sie sind.",
    inProgressZurueck: "Absturzrest: Karte #{id} stand beim Start in In progress — Kommentar, Backlog, weiter.",
    inProgressKommentar: "## Nachtlauf: Absturzrest\n\nDie Karte stand beim Start des automatischen Laufs in In progress, ohne "
      + "dass ein Lauf an ihr arbeitete. Sie liegt wieder im Backlog. Bitte ihren Stand sichten, bevor sie wieder nach Ready geht.",
    kaputterStandKarte: "Karte #{id}",
    inProgressMeldung: "Karte #{id} stand beim Start des Laufs in In progress, ohne dass ein Lauf an ihr arbeitete; sie liegt wieder "
      + "im Backlog, der Lauf ging mit den übrigen Karten weiter.",
    budgetErsatz: "Ungueltige Einstellung {feld} ({wert}) — der Lauf nimmt die Vorgabe {vorgabe} und meldet das.",
    budgetErsatzMeldung: "Die Einstellung {feld} war ungültig; der Lauf hat stattdessen die Vorgabe {vorgabe} genommen. Bitte "
      + "den Wert korrigieren oder entfernen.",
    boardFehlt: "board.mjs nicht gefunden unter {pfad}",
    configFehlt: "Keine .claude/workflow.config.json — bitte im Projekt-Root starten.",
    maxOhneDeckel: "max ohne Deckel",
    maxSessions: "max {max} Sessions",
    maxAufgaben: "max {max} Aufgaben",
    start: "Runner startet (Modus {modus}, {max}, Modell {modell} ({herkunft}), {auswahl}{dryRun})",
    startLabel: "Label {label}",
    startKarten: "Karten {karten}",
    fassungGeaendert: "#{id} beginnt nicht: Titel oder Text haben sich seit der Bestaetigung geaendert; sie braucht eine neue Freigabe.",
    keinGate: "buildChecks in workflow.config.json traegt keine Pruefung, die beim Abschluss eines Arbeitspakets laeuft — damit hat die unbeaufsichtigte Umsetzung kein Gate. Gezaehlt wird die Paketstufe ohne 'nichtBeimAbschluss' und ohne 'guete'-Block: Eintraege mit stufe 'push' oder 'merge' laufen erst beim Veroeffentlichen, Eintraege mit 'nichtBeimAbschluss' ebenso, und eine Guetemessung braucht die vollstaendige Testmenge. Override: --no-checks-ok",
    vorflugNichtAuswertbar: "Vorflug-Session nicht auswertbar: {grund}",
    reviewerVerfuegbar: "verfuegbar",
    reviewerNichtVerfuegbar: "NICHT verfuegbar — {grund}",
    reviewerZeile: "Reviewer {name} ({art}) in {umgebung}: {stand}",
    keinReviewerGrund: "issueReview.reviewers ist leer oder fehlt — Block aus .claude/workflow.config.example.jsonc uebernehmen",
    keinReviewer: "Kein Reviewer konfiguriert: {grund}",
    getUebersprungen: " — issue get uebersprungen: {grund}",
    trackerErreichbar: "erreichbar{vermerk}",
    trackerNichtErreichbar: "NICHT erreichbar — {grund}",
    trackerZeile: "Tracker ({umgebung}): {stand}",
    problemSession: "Die Vorflug-Session lieferte kein Ergebnis ({grund})",
    problemKeinReviewer: "Kein Reviewer konfiguriert ({grund}). Ohne Reviewer wuerde jede Session ergebnislos enden",
    problemReviewer: "Reviewer in der Session nicht verfuegbar: {liste}",
    problemTracker: "Tracker aus der Session nicht erreichbar: {grund}",
    vorflugEngpass: "Reviewer {liste} meldet einen Engpass — neuer Versuch {versuch} von {max} in {dauer}",
    engpassMinuten: "{n} Minuten",
    engpassMs: "{n} ms",
    probeIssue: "Issue #{id}",
    probeListe: "nur issue list",
    vorflugStart: "Vorflug-Session startet (Modell {modell}, Tracker-Probe {probe}).",
    vorflugVeraendert: "HARTER STOPP: die Vorflug-Session hat den Working Tree veraendert. Sie darf nichts anfassen — bitte nach dem Lauf sichten.",
    vorflugUnterbesetzt: "{probleme} — ein unterbesetzter Lauf sieht am Board aus wie ein vollstaendiger. Mit {hinweis} pruefen, dann das fehlende Werkzeug installieren, die Freigaben der Sessions weiten oder den Reviewer aus issueReview.reviewers nehmen.",
    dryModellKarte: ", Modell {modell} (Karte)",
    dryModellLauf: ", Modell {modell} (Lauf){nachsatz}",
    dryStufe: "Stufe {stufe}",
    dryStufeNichtBelegt: "Stufe {stufe} nicht belegt",
    dryGruendlichkeit: ", Gruendlichkeit {effort}",
    dryStufenVermerk: ", {stufe}, Modell {modell} (Stufe {verwendet}){effort}",
    artFachlich: "fachliches Issue",
    artIdee: "Idee",
    artPlan: "Plan-Dokument",
    artMensch: "Menschenschritt",
    artStapel: "Karte eines Stapels",
    dryGeschuetzt: "wuerde ins Backlog (geschuetzte Datei {pfade})",
    dryOhneLabel: "uebersprungen (kein Label '{label}')",
    dryPraefix: "wuerde ins Backlog ({art}, wird nicht implementiert)",
    dryKlaeren: "wuerde ins Backlog ({label}, offene Entscheidung)",
    dryGeschuetztLabel: "wuerde ins Backlog ({label}, menschliche Handlung wartet)",
    dryGate: "wuerde ins Backlog ({grund})",
    dryAbhaengigkeit: "wuerde ins Backlog (Abhaengigkeit {ids} nicht erfuellt)",
    dryKeineStufe: "wuerde nicht starten (keine startbare Stufe fuer Aufgabenstufe {stufe}: {grund})",
    dryUeberMax: "ueber --max {max}, bliebe liegen",
    drySession: "Session {nr}{vermerk}",
    dryEnde: "Dry-Run beendet: {anzahl} Session(s) wuerden starten.",
    endeAbgebrochen: ", {anzahl} abgebrochen mit Resten im Stash",
    endeFestgefahren: ", {anzahl} festgefahren",
    endeHarterStopp: ", HARTER STOPP",
    ende: "Runner beendet: {erfolgreich} erfolgreich, {zurueckgestellt} zurueckgestellt, {ohneNachweis} ohne gueltigen Nachweis, {sessions} Session(s) gestartet, {angehalten} angehalten{abgebrochen}{festgefahren}{harterStopp}.",
    morgenRitual: "Nach dem Lauf: /kit-review -> Test -> push main. Protokoll: {pfad}",
    kartenpruefungCommunity: "--card-check ist eine Funktion von Pro und bleibt in Community wirkungslos ({url}).",
  }),
  en: Object.freeze({
    dokumenteFehlt: "board/dokumente.mjs is missing next to night.mjs — the runner needs the board adapter.",
    boardFehltPraefix: "board.mjs is not next to night.mjs ({pfad}) — the prefix {praefix} cannot be recognised.",
    boardFehltAbhaengigkeiten: "board.mjs is not next to night.mjs ({pfad}) — the origin of the dependencies cannot be read.",
    boardFehltErkennung: "board.mjs is not next to night.mjs ({pfad}) — the detection of protected files is not available.",
    boardFehltKommentar: "board.mjs is not next to night.mjs ({pfad}) — the halt comment for protected files is not available.",
    boardFehltFreigabe: "board.mjs is not next to night.mjs ({pfad}) — the release of protected files is not available.",
    checksFehlt: "checks.mjs is not next to night.mjs ({pfad}) — the location of the check summary is unknown.",
    nachbarFehlt: "{datei} is not next to night.mjs ({pfad})",
    auswertungAufwand: "Effort evaluation",
    auswertungWirksamkeit: "Effectiveness evaluation",
    auswertungBefunde: "Findings evaluation",
    auswertungDateiFehlt: "{pfad} does not exist",
    auswertungZeitlimit: "time limit of {ms} ms exceeded",
    auswertungStart: "{pfad} could not be started: {fehler}",
    auswertungExit: "exit {status}: {zeile}",
    auswertungUnlesbar: "output not readable: {fehler}",
    auswertungFehlgeschlagen: "{bezeichnung} failed: {fehler} — the run ends unchanged.",
    ergebnisstandNichtReserviert: "Result file could not be reserved: {fehler}",
    modusImplementierung: "implementation",
    modusKette: "chain",
    modusPruefung: "check",
    modusReparatur: "repair",
    modusVeroeffentlichung: "publish run",
    versionUnbekannt: "unknown (copy without version stamp)",
    versionsDrift: "WARNING: version drift in .claude/kit/ — night.mjs is v{version}, board.mjs is {andere}. "
      + "The installation is half refreshed; please renew it with install.mjs. The run continues.",
    warnung: "WARNING: {meldung}",
    settingsUngueltig: "settings file invalid — none of its settings (env, sandbox, permissions) would take effect in the sessions of the run: {befunde}",
    stufeNichtStartbar: "WARNING: stage {stufe} cannot be started: {grund}",
    stufeModellUnbekannt: "Note: stage {stufe}: {hinweis}",
    inProgress: "Issue(s) in In progress ({ids}) — crash leftover? Please clean up manually, then restart.",
    baumUnsauber: "Working tree is not clean. Please commit or clean up, then restart.",
    inProgressBleibt: "Card(s) in In progress ({ids}): the run implements separately and moves no card to In progress — they stay where they are.",
    inProgressZurueck: "Crash leftover: card #{id} was in In progress at the start — comment, Backlog, continuing.",
    inProgressKommentar: "## Night run: crash leftover\n\nThe card was in In progress when the automatic run started, "
      + "although no run was working on it. It is back in Backlog. Please review its state before it goes back to Ready.",
    kaputterStandKarte: "card #{id}",
    inProgressMeldung: "Card #{id} was in In progress when the run started, although no run was working on it; it is back in "
      + "Backlog, the run went on with the other cards.",
    budgetErsatz: "Invalid setting {feld} ({wert}) — the run takes the default {vorgabe} and reports it.",
    budgetErsatzMeldung: "The setting {feld} was invalid; the run took the default {vorgabe} instead. Please correct or remove the value.",
    boardFehlt: "board.mjs not found at {pfad}",
    configFehlt: "No .claude/workflow.config.json — please start in the project root.",
    maxOhneDeckel: "max without cap",
    maxSessions: "max {max} sessions",
    maxAufgaben: "max {max} tasks",
    start: "Runner starting (mode {modus}, {max}, model {modell} ({herkunft}), {auswahl}{dryRun})",
    startLabel: "label {label}",
    startKarten: "cards {karten}",
    fassungGeaendert: "#{id} does not start: title or text have changed since the confirmation; it needs a new approval.",
    keinGate: "buildChecks in workflow.config.json has no check that runs when a work package is completed — so the unattended implementation has no gate. Counted is the package level without 'nichtBeimAbschluss' and without a 'guete' block: entries with stufe 'push' or 'merge' run only on publishing, entries with 'nichtBeimAbschluss' as well, and a quality measurement needs the complete test set. Override: --no-checks-ok",
    vorflugNichtAuswertbar: "Preflight session not evaluable: {grund}",
    reviewerVerfuegbar: "available",
    reviewerNichtVerfuegbar: "NOT available — {grund}",
    reviewerZeile: "Reviewer {name} ({art}) in {umgebung}: {stand}",
    keinReviewerGrund: "issueReview.reviewers is empty or missing — take over the block from .claude/workflow.config.example.jsonc",
    keinReviewer: "No reviewer configured: {grund}",
    getUebersprungen: " — issue get skipped: {grund}",
    trackerErreichbar: "reachable{vermerk}",
    trackerNichtErreichbar: "NOT reachable — {grund}",
    trackerZeile: "Tracker ({umgebung}): {stand}",
    problemSession: "The preflight session delivered no result ({grund})",
    problemKeinReviewer: "No reviewer configured ({grund}). Without a reviewer every session would end without a result",
    problemReviewer: "Reviewer not available in the session: {liste}",
    problemTracker: "Tracker not reachable from the session: {grund}",
    vorflugEngpass: "Reviewer {liste} reports a bottleneck — new attempt {versuch} of {max} in {dauer}",
    engpassMinuten: "{n} minutes",
    engpassMs: "{n} ms",
    probeIssue: "issue #{id}",
    probeListe: "issue list only",
    vorflugStart: "Preflight session starting (model {modell}, tracker probe {probe}).",
    vorflugVeraendert: "HARD STOP: the preflight session changed the working tree. It must not touch anything — please review after the run.",
    vorflugUnterbesetzt: "{probleme} — an understaffed run looks like a complete one on the board. Check with {hinweis}, then install the missing tool, widen the permissions of the sessions or remove the reviewer from issueReview.reviewers.",
    dryModellKarte: ", model {modell} (card)",
    dryModellLauf: ", model {modell} (run){nachsatz}",
    dryStufe: "stage {stufe}",
    dryStufeNichtBelegt: "stage {stufe} not assigned",
    dryGruendlichkeit: ", effort {effort}",
    dryStufenVermerk: ", {stufe}, model {modell} (stage {verwendet}){effort}",
    artFachlich: "requirement",
    artIdee: "idea",
    artPlan: "plan document",
    artMensch: "human step",
    artStapel: "intake card",
    dryGeschuetzt: "would go to Backlog (protected file {pfade})",
    dryOhneLabel: "skipped (no label '{label}')",
    dryPraefix: "would go to Backlog ({art}, not implemented)",
    dryKlaeren: "would go to Backlog ({label}, open decision)",
    dryGeschuetztLabel: "would go to Backlog ({label}, human action pending)",
    dryGate: "would go to Backlog ({grund})",
    dryAbhaengigkeit: "would go to Backlog (dependency {ids} not met)",
    dryKeineStufe: "would not start (no startable stage for task level {stufe}: {grund})",
    dryUeberMax: "over --max {max}, would remain pending",
    drySession: "session {nr}{vermerk}",
    dryEnde: "Dry run finished: {anzahl} session(s) would start.",
    endeAbgebrochen: ", {anzahl} aborted with leftovers in the stash",
    endeFestgefahren: ", {anzahl} stuck",
    endeHarterStopp: ", HARD STOP",
    ende: "Runner finished: {erfolgreich} succeeded, {zurueckgestellt} deferred, {ohneNachweis} without valid evidence, {sessions} session(s) started, {angehalten} halted{abgebrochen}{festgefahren}{harterStopp}.",
    morgenRitual: "After the run: /kit-review -> test -> push main. Log: {pfad}",
    kartenpruefungCommunity: "--card-check is a Pro feature and has no effect in Community ({url}).",
  }),
});

// Jeder Teil, den der Einstieg beim Laden holt, geht durch teilVollstaendig (Issue #3125): Unter
// Node 26.14.0 liefert import() den Namensraum eines Teils, der gerade selbst asynchron auswertet,
// zu frueh, und der erste unbelegte Export wirft. Abgefangen wie das Register darunter: Fehlt der
// Helfer neben einer einzeln kopierten Datei, reicht der Ersatz den Import unveraendert durch.
let teilVollstaendig;
try {
  ({ teilVollstaendig } = await import("./night/teil-laden.mjs"));
} catch {
  teilVollstaendig = async (laden, optionen = {}) => {
    try {
      return await laden;
    } catch (fehler) {
      if (!Object.hasOwn(optionen, "ersatz")) throw fehler;
      return optionen.ersatz;
    }
  };
}

// Der Texthelfer aus dem Register, mit literalem Pfad und abgefangen: --help antwortet auch
// als einzeln kopierte Datei (Issue #170). Fehlt das Register, spricht der Einstieg deutsch
// wie vor Plan #1420 — ohne board/ daneben arbeitet der Runner ohnehin nicht.
const namen = await teilVollstaendig(import("./board/namen.mjs"), { ersatz: null });

function t(schluessel, werte = {}) {
  if (namen) return namen.text(TEXTE, schluessel, werte);
  return TEXTE.de[schluessel].replaceAll(/\{([A-Za-z_]\w*)\}/g, (_, name) => String(werte[name]));
}

/** Der Name eines Kit-Labels, englisch in jedem Projekt (Issue #1553, Plan #1548 E2); ohne Register ebenso. */
function kitLabel(sache) {
  return namen ? namen.labelName(sache) : { klaeren: "kit:clarify", geschuetzt: "kit:protected" }[sache];
}

// Auskunft vor den Teilen (Plan #1199, E2): --version und --help antworten, bevor ein Teil
// geladen ist. Nur so beantwortet night.mjs sie auch als einzeln kopierte Datei, ohne
// kit/night/ daneben (Issue #170) — und genau dort will man wissen, aus welchem Kit-Stand
// eine gefundene Datei stammt. Es zaehlt das erste Auskunftsflag in argv, gleich an welcher
// Stelle: Sie greifen vor allen Vorflug-Checks, auch in einem Verzeichnis ohne Config.
const runAsCli = alsCliGestartet();
if (runAsCli) auskunftOhneTeile(process.argv.slice(2));

// Die Teile, mit literalem dynamischem Import und nie als `export { … } from`: Das liesse den
// Teil vor der ersten Codezeile laden. Was bisher exportiert war, bleibt unter demselben
// Namen exportiert.
export const { loeseModusDefaults, schrittProtokollPfad, ERSATZ_GRUND, ANKER_FEHLT, OHNE_ARBEIT_UNBEKANNT,
  grundOhneArbeit, sicherheitsnetzGrund, einheitAnlegen, laufStempelReservieren, boardFehlertext, boardUmgebung,
  gitResteAusnahmen, gitRestePathspec, salvageSauberkeitsKommando, UMSETZUNG_LOCK,
  KIT_STAND_MARKIERUNG, vergleicheText } = await teilVollstaendig(import("./night/grundlagen.mjs"));
// Was die uebrigen Abschnitte des Einstiegs aus den Grundlagen brauchen; exportiert war es nie
// und bleibt es nicht.
const { ZUSTAND, grundlagenAnbinden, NACHBAR_DIR, NACHBAR_BOARD, NACHBAR_CHECKS, NACHBAR_AUFWAND,
  NACHBAR_WIRKSAMKEIT, NACHBAR_BEFUNDE, BOARD_PATH, AUFWAND_PATH, WIRKSAMKEIT_PATH, BEFUNDE_PATH,
  parseArgs, nachtWerteAufloesen, log, fail, merkeHartenStopp, hefteStoppGrundAnLauf,
  resteText, vermerkeOhneArbeit, laufMelden, ersteZeile, schreibeErgebnisstand,
  BOARD_MAX_BUFFER, board, boardRoh, gitReste, gitClean,
  ladeConfigMitOverrides, laufConfigQuelle, ladeLaufConfig, laufArt, pacerFeld, aufgabenFelder, auswahlListe, auswahlFilter, ohneFuehrendeNullen, KIT_MODELLE } = await teilVollstaendig(import("./night/grundlagen.mjs"));
// Der Node-Pfad der Kindprozesse, mit Ausweichen auf node aus dem PATH (Issue #2818).
const { nodeBinaer } = await teilVollstaendig(import("./night/node-pfad.mjs"));
export const { nightStandLaden, STAND_VORGABEN, journalLesen, laufendeKarten, standSetzen, abgeben, staendeNachtragen,
  hatSitzungsereignis, verwaisteLaeufeAbschliessen, waechterStartOptionen, laufIdLebt, VORFLUG_ENGPASS_MUSTER,
  VORFLUG_ENGPASS_WARTEZEIT_MS } = await teilVollstaendig(import("./night/laufstand.mjs"));
const { anhaltenLaeuft, nightStandPruefen, pulsSchreiben, laufstandStarten, laufAbbrechen, abbruchHandlerSetzen,
  zweiterVersuch, vermerkAnDieKarte, laufAnhalten, waechterLaufen, waechterStarten,
  waechterBeenden, RECHNER, kitFassungPruefen, tafelVorpruefen } = await teilVollstaendig(import("./night/laufstand.mjs"));
export const { umsetzungLockNehmen, UMSETZUNG_WARTEN_MS, aufUmsetzungWarten, RUNNER_SPERREN, nachziehenPruefen,
  worktreeAnlegen, worktreeEntfernen, befundeZurueck, worktreesAufraeumen, kitStandErmitteln, kitStandBereitstellen,
  kitStandEinsetzen, kitStandFreigeben, istStandKind, kitStandZeile, vorbereitungFesthalten,
  vorbereitungPruefen } = await teilVollstaendig(import("./night/kitstand.mjs"));
const { KIT_STAND_BAEUME, kitStaendeAufraeumen, kitStandMelden, kitStandFeld, standConfigQuelleSetzen, einstellungenPruefen,
  kitStandSchritt, losgeloestStarten, kartenpruefungAktiv, taktgeberStarten } = await teilVollstaendig(import("./night/kitstand.mjs"));
export const { parseDeps, wartetAufPush, kreiseAb, abhaengigkeitsBefund, abhaengigkeitsBlock,
  abhaengigkeitsZeilen } = await teilVollstaendig(import("./night/abhaengigkeiten.mjs"));
const { satisfiedIds } = await teilVollstaendig(import("./night/abhaengigkeiten.mjs"));
export const { leseStromereignis, werkzeugZeitBeobachter, UEBERNAHME_MARKE, prueflaufBeobachter, fortschrittBeobachter,
  TOOL_RESULTS_PFAD, auskunftArt, auskunftBeobachter, umsetzungsStart, leseKennzahlen, kennzahlenAddieren, verbrauchLeer,
  verbrauchAddieren, verbrauchOhneEinheit, zeitenBauen, zeitenAddieren, prueflaeufeAddieren, kostenAddieren,
  leseErgebnisText, empfohlenesModell, aufgabenStufe, stufenEinstellung, konfigKommandoStart, stufeStartbar,
  modellFuerStufe, paketWahl, frischeStufenFelder, warteAufProzessgruppe, sessionUmgebung, baumBeendenAufruf,
  permissionArgs, BASH_RESERVE_MS, bashZeitlimit, sessionStart,
  runSession, lesePruefung, gueteAuswerten, fehlermerkmal, salvagePrompt, laufModell, KETTE_BUDGET_DEFAULTS,
  ladeKetteBudget, ladeUmsetzungKostenbudget, UMSETZUNG_KOSTEN_VORGABE_USD, KETTE_UEBERGAENGE_DEFAULTS, ladeKetteUebergaenge, ketteBudgetDefaults, PRUEFLAUF_BUDGET_DEFAULTS,
  ladePruefLaufBudget, pruefLaufBudgetDefaults, varianteVon, trackerProbeId, vorflugPrompt, parseVorflugBefund,
  normalisiereVorflug, neueKommentare, kennzeichenName } = await teilVollstaendig(import("./night/session.mjs"));
const { STUFEN_ORDNUNG, paketstufenChecks, VORFLUG_MODEL,
  reviewerVorflug } = await teilVollstaendig(import("./night/session.mjs"));
export const { PLAN_REVIEW_ZEILE, planReviewWert, hatPlanReviewMarker, FACHPLAN_REVIEW_ZEILE, fachplanReviewWert,
  hatFachplanReviewMarker, prueflaufZeilen, BERICHT_ANKER, BERICHT_SCHLUSS, kommentareVon, einarbeitungVon,
  berichtBauen, berichtSchreiben, berichteNachtragen, ketteEinheiten } = await teilVollstaendig(import("./night/bericht.mjs"));
const { pruefBericht, zielUmsetzungMin } = await teilVollstaendig(import("./night/bericht.mjs"));
export const { REVIEW_MARKER_ZEILE, hasReviewMarker, reviewFreigabe, KLAEREN_LABEL, hatKlaerenLabel,
  GESCHUETZT_LABEL, GESCHUETZT_ANKER, GESCHUETZT_ABGEWIESEN, hatGeschuetztLabel, GESCHUETZT_LABEL_GATE_TEXT,
  HALT_FOLGESATZ, pruefeIssueGates, geschuetztGate, wartendeSession, WARTEND_ANKER, wartendVermerk, ZEITLIMIT_ANKER,
  zeitlimitVermerk, rundenGrund, abgewieseneSchreibpfade, istHalt,
  laufeImplementierung } = await teilVollstaendig(import("./night/wartend.mjs"));
const { wartendAnbinden, GATE_ABLEHNUNG, hauptWurzel, gleichzeitigOhnePro, getrenntVerfuegbar,
  warnWennLabelNirgendsVorkommt, sammelmeldungAmLaufende, laufMeldung, ausfallFristSetzen } = await teilVollstaendig(import("./night/wartend.mjs"));
const { lockPid, prozessLaeuft } = await teilVollstaendig(import("./board/arbeitskopie.mjs"));
export const { wurzelBelegt, REVIEW_FERTIG_LABEL, hatReviewFertigLabel, UNGEPRUEFT_PRAEFIX, pruefungFehltGrund,
  KETTE_UNGEPRUEFT_ANKER, stoppFragenGrund, offeneFragenGrund, HERKUNFT_FELD, stammtAusErzeugung, fachlicheQuelleVon,
  KETTE_ZUSATZ, ABDECKUNG_ZUSATZ, KETTE_HALT_ANKER, UMSETZUNG_AUSGELASSEN_PRAEFIX, ISSUES_HALT_KOPF, ABDECKUNG_PROMPT,
  abdeckungPrompt, planAusschluss, waehleKettenKandidaten, korrekturPrompt, TESTHINWEIS_ANKER, REVIEW_REST_ANKER,
  pushVermerk, umsetzungHaltGrund, UEBERHOLT_UNBESTAETIGT_GRUND, paketUmgesetzt, ergebnisVorhanden,
  BESTAETIGUNGSFRIST_MS, beanspruchtGrund, beanspruchen, laufeKette } = await teilVollstaendig(import("./night/kette.mjs"));
const { ketteAnbinden, ketteBudgetSetzen, ketteBudgetStand, laufeReparatur, laufeVorbereitungAllein, reparaturSchleife,
  vorbereitungLaufen } = await teilVollstaendig(import("./night/kette.mjs"));
export const { pruefLaufAusschluss, waehlePruefLaufKandidaten, pruefLaufFassung, pruefLaufStand,
  PRUEFLAUF_BEFUNDE_ANKER, PRUEFLAUF_EINARBEITUNG_ANKER, PRUEFLAUF_PLAN_BEFUNDE_ANKER, pruefLaufErgebnis,
  PRUEFLAUF_REST_ANKER, pruefLaufRestVermerken, laufePrueflauf } = await teilVollstaendig(import("./night/tag.mjs"));
const { tagAnbinden, pruefLaufBudgetSetzen, pruefLaufBudgetStand } = await teilVollstaendig(import("./night/tag.mjs"));
export const { protokollFrist, protokolleAufraeumen, aufraeumZeilen } = await teilVollstaendig(import("./night/aufraeumen.mjs"));
// Der Abgleich der Hauptversion von Node mit dem Build-Dienst (Issue #3137, Plan #3123, E12).
const { nodeAbgleich, vorflugBefund: nodeVorflugBefund } = await teilVollstaendig(import("./checks/pruefmaschine.mjs"));

/**
 * Die Fence-Regel wird geteilt, nicht kopiert (Issue #308): board.mjs fuehrt sie als
 * einzige Auslegung fuer Abschnittsgrenzen, Parser und Bezugsstand, und ihr eigener
 * Kommentar warnt vor einer weiteren. Der Import ist nebenwirkungsfrei — die CLI von
 * board.mjs haengt an ihrem runAsCli-Guard.
 *
 * Bewusst DYNAMISCH und abgefangen, nicht statisch. night.mjs traegt seit Issue #170
 * die Zusage, `--version` und `--help` auch als allein kopierte Datei zu beantworten
 * — genau dort will man wissen, aus welchem Kit-Stand eine gefundene Datei stammt.
 * Ein statischer Import scheitert vor der ersten Codezeile und nimmt diese Auskunft
 * mit; der Ersatz unten laesst sie durch und meldet den fehlenden Nachbarn erst,
 * wenn ihn wirklich jemand braucht. Ehrlich ist das, weil night.mjs ohne board.mjs
 * ohnehin nichts tun kann: Jeder Board-Zugriff startet sie als Subprozess.
 *
 * Ueber NACHBAR_DIR und nicht ueber den literalen Spezifizierer "./board/dokumente.mjs":
 * Ein Literal haengt an keiner Pfadkonstante, NIGHT_NACHBAR_DIR erreichte dieses
 * `.catch` also nie — und die Board-Importe dieser Datei zeigten unter Hook auf
 * verschiedene Dateien (Issue #498).
 *
 * Die Fence-Auslegung fuehrt seit Issue #1218 der Board-Teil dokumente (Plan #1199, E17);
 * der Runner holt sie von dort und nicht aus dem Einstieg. Der Pfad ist nicht literal,
 * deshalb nennen die Gruppen des Runners den Bereich board-dokumente von Hand (E3).
 */
const { fenceLauf, kartenAbdruck } = await teilVollstaendig(import(pathToFileURL(join(NACHBAR_DIR, "board", "dokumente.mjs")).href), {
  ersatz: {
    fenceLauf: () => {
      throw new Error(t("dokumenteFehlt"));
    },
    kartenAbdruck: () => {
      throw new Error(t("dokumenteFehlt"));
    },
  },
});

// Die Praefix-Erkennung kommt seit Issue #464 aus demselben Modul, statt hier ein
// zweites Mal als Regex zu stehen. Ihr Fallback WIRFT wie der obige und liefert
// bewusst kein `false`: Ein stilles `false` liesse ein Plandokument als
// Arbeitspaket durch — der Runner implementierte es, und am Board saehe das wie
// ein Erfolg aus. Genau davor schuetzen die Praefixe.
const praefixFallback = (was) => (_title) => {
  throw new Error(t("boardFehltPraefix", { pfad: NACHBAR_BOARD, praefix: was }));
};
// Die Lesung mit Herkunft (Issue #1062, Plan #1057 E1) wirft ohne Nachbarn aus demselben
// Grund: Ein stiller Ersatz liesse den Befund ohne Herkunft stehen, als gaebe es keine.
const abhaengigkeitenFallback = (_body) => {
  throw new Error(t("boardFehltAbhaengigkeiten", { pfad: NACHBAR_BOARD }));
};
// Die Erkennung geschuetzter Dateien (Issue #1046, Plan #987, E1) wirft ohne Nachbarn wie
// die Praefixe: Ein stilles "keine Treffer" liesse ein Paket mit geschuetzter Datei in eine
// Session — genau der Ausgang, der zweimal einen ganzen Lauf gekostet hat.
const geschuetztFallback = (schluessel) => () => {
  throw new Error(t(schluessel, { pfad: NACHBAR_BOARD }));
};
// Warum bedingt und nicht als `import`-Zeile oben: `--version` und `--help` muessen auch
// dann Auskunft geben, wenn NICHTS neben der Datei liegt (Issue #170) — ein statischer
// Import scheitert vor jeder Zeile Code und nimmt genau diese Auskunft. Fehlt der Nachbar,
// bleibt der Stub stehen; arbeitsfaehig ist der Runner ohne board.mjs ohnehin nicht, main()
// bricht dafuer mit eigener Meldung ab.
const {
  istFachlich: isFachlich,
  istPlan: isPlan,
  istIdee: isIdee,
  istMensch: isMensch,
  istStapel: isStapel,
  abhaengigkeitenMitHerkunft,
  geschuetzteTreffer,
  geschuetztKommentar,
  geschuetztFreigabe,
} = existsSync(NACHBAR_BOARD)
  ? await teilVollstaendig(import(pathToFileURL(NACHBAR_BOARD).href))
  : {
      istFachlich: praefixFallback("[Requirement]"),
      istPlan: praefixFallback("[Plan]"),
      istIdee: praefixFallback("[Idea]"),
      istMensch: praefixFallback("[Human]"),
      istStapel: praefixFallback("[Intake]"),
      abhaengigkeitenMitHerkunft: abhaengigkeitenFallback,
      geschuetzteTreffer: geschuetztFallback("boardFehltErkennung"),
      geschuetztKommentar: geschuetztFallback("boardFehltKommentar"),
      geschuetztFreigabe: geschuetztFallback("boardFehltFreigabe"),
    };

// Der Ort der Pruef-Zusammenfassung kommt aus checks.mjs und wird NICHT nachgerechnet
// (Issue #428). Ein zweiter Rechenweg waere genau das, was checks.mjs fuer die Auswahl
// ausdruecklich ausschliesst — und "das Kommando nennt den Ort in seiner Ausgabe" hilft
// dem Runner nicht: Er sieht von einer Session nur Exit-Code, Board und Working Tree,
// nie ihren Text.
//
// Bedingt und abgefangen wie oben beim Board: `--version` und `--help` muessen auch
// dann antworten, wenn nichts neben der Datei liegt (Issue #170). Fehlt der Nachbar,
// bleibt der Stub stehen — er wirft erst, wenn wirklich jemand den Pfad braucht.
//
// NACHBAR_CHECKS steht oben neben NACHBAR_BOARD: Beide Nachbarn kommen aus demselben
// Verzeichnis, und beide folgen NIGHT_NACHBAR_DIR.
const zusammenfassungPfadFallback = (_root) => {
  throw new Error(t("checksFehlt", { pfad: NACHBAR_CHECKS }));
};
const { zusammenfassungPfad } = existsSync(NACHBAR_CHECKS)
  ? await teilVollstaendig(import(pathToFileURL(NACHBAR_CHECKS).href))
  : { zusammenfassungPfad: zusammenfassungPfadFallback };

// Die Form des Befundblocks kommt aus effort.mjs und wird NICHT nachgebaut (Issue #752):
// Es ist die eine Form, die an beiden Ausgabestellen erscheint — im Laufprotokoll hier und
// in `/push-main`. Ein zweiter Textbau waere eine zweite Wahrheit darueber, wie ein Befund
// aussieht, und die beiden liefen bei der ersten Aenderung auseinander.
//
// Bedingt und mit werfendem Ersatz wie die beiden Nachbarn darueber: `--version` und
// `--help` antworten auch ohne Nachbarn (Issue #170). Der Wurf ist hier ungefaehrlich —
// aufwandAuswerten() faengt ihn ab und macht daraus die eine Protokollzeile, die ein
// Fehlschlag der Auswertung sein darf (E15).
const befundTextFallback = () => {
  throw new Error(t("nachbarFehlt", { datei: "effort.mjs", pfad: NACHBAR_AUFWAND }));
};
const { befundText } = existsSync(NACHBAR_AUFWAND)
  ? await teilVollstaendig(import(pathToFileURL(NACHBAR_AUFWAND).href))
  : { befundText: befundTextFallback };

// Dieselbe Trennung fuer die Wirksamkeit (Issue #790): Die Textform kommt aus dem Modul,
// weil sie an beiden Ausgabestellen erscheint — im Laufprotokoll hier und im Kopf von
// `/push-main`. Der Wurf des Ersatzes ist ungefaehrlich, weil wirksamkeitAuswerten() ihn
// abfaengt und daraus die eine Protokollzeile macht, die ein Fehlschlag sein darf (E9).
const wirksamkeitBefundTextFallback = () => {
  throw new Error(t("nachbarFehlt", { datei: "effectiveness.mjs", pfad: NACHBAR_WIRKSAMKEIT }));
};
const { befundText: wirksamkeitBefundText } = existsSync(NACHBAR_WIRKSAMKEIT)
  ? await teilVollstaendig(import(pathToFileURL(NACHBAR_WIRKSAMKEIT).href))
  : { befundText: wirksamkeitBefundTextFallback };

// Und dieselbe Trennung ein drittes Mal fuer die Befunde der Modell-Pruefungen (Issue
// #806): Auch ihr Befundblock erscheint an zwei Stellen — im Laufprotokoll hier und im
// Kopf von `/push-main` —, und auch hier faengt befundeAuswerten() den Wurf des Ersatzes
// ab und macht daraus die eine Protokollzeile, die ein Fehlschlag sein darf.
const befundeBefundTextFallback = () => {
  throw new Error(t("nachbarFehlt", { datei: "findings.mjs", pfad: NACHBAR_BEFUNDE }));
};
const { befundText: befundeBefundText } = existsSync(NACHBAR_BEFUNDE)
  ? await teilVollstaendig(import(pathToFileURL(NACHBAR_BEFUNDE).href))
  : { befundText: befundeBefundTextFallback };

// Nur fuer Tests; der Runner nutzt die Bindungen direkt, nicht ueber dieses Objekt.
// Ohne den Export ist der Identitaetsnachweis nicht fuehrbar — ob im Regelbetrieb die
// echte Funktion oder ihr Ersatz gebunden ist, sieht man von aussen sonst an keinem
// Ergebnis, und zusammenfassungPfad bliebe ganz unerreichbar (Issue #498).
export const nachbarn = {
  fenceLauf,
  istFachlich: isFachlich,
  istPlan: isPlan,
  istIdee: isIdee,
  istMensch: isMensch,
  istStapel: isStapel,
  abhaengigkeitenMitHerkunft,
  geschuetzteTreffer,
  geschuetztKommentar,
  geschuetztFreigabe,
  zusammenfassungPfad,
};

// --- Hauptprogramm ---
//
// In eine Funktion gefasst, damit die reinen Funktionen dieser Datei importierbar
// sind, ohne dass der Runner losläuft (Issue #232). Vorher lag das Hauptprogramm auf
// Top-Level: Ein `import { parseDeps }` haette einen kompletten Lauf
// gestartet. Dieselbe Loesung wie in board.mjs seit Issue #135.
//
// Seit Issue #404 ist es kein einzelner Block mehr. Die Vermessung in #398 hatte den
// Befund geliefert, an dem der Schnitt haengt: main() war nicht eine Funktion, sondern
// DREI einander ausschliessende Programme mit gemeinsamem Vorspann — Review, Dry-Run,
// Implementierung. Der Vorspann heisst jetzt vorbereiten() und liefert den Kontext, die
// drei Programme stehen daneben, und main() dirigiert nur noch.
//
// Zum Hauptprogramm gehoert seit dem Abschluss der Zerlegung (Issue #1234) auch, was vorher
// als Abschnitt "Logging: Laufzustand und Lauf-Abschluss" hier stand: der Lauf-Kopf, die
// drei Auswertungen und der Abschluss des Laufs. Ihr Hauptaufrufer ist vorbereiten() bzw.
// der Vorflug; die Teile wartend, kette und tag rufen den Abschluss ueber ihre Anbindung.
// Der Kern des Logging steht in kit/night/grundlagen.mjs (Issue #1224).

// Die Budgets von Kette und Prueflauf stehen in ihren Teilen kit/night/kette.mjs und
// kit/night/tag.mjs und kommen ueber ketteBudgetStand() bzw. pruefLaufBudgetStand().

// Die Merker der laufenden Runde (Salvage- und Abbruchgrund, wartend, Zeitlimit, Art des
// Halts) stehen seit Issue #1231 im Teil kit/night/wartend.mjs; die Kette liest die Art des
// Halts ueber rundenMerker(). Der Pfad der Config steht als ZUSTAND.CONFIG_PATH in den
// Grundlagen.

/**
 * Ruft die Aufwands-Auswertung und legt ihr Ergebnis am Lauf-Kopf ab (Issue #752).
 *
 * Als KINDPROZESS und nicht als Funktion: Die Auswertung schreibt `.claude/aufwand.md`
 * und `.claude/aufwand.json` fuer das Projekt, in dem der Runner arbeitet — dieselbe
 * Trennung wie beim Board. Die Textform des Befundblocks kommt dagegen aus dem Modul
 * (siehe befundText oben), damit beide Ausgabestellen dieselbe Form zeigen.
 *
 * KEIN GATE (E15): Jeder Fehlschlag — ein Kindprozess mit Exit ungleich 0, eine
 * unlesbare Ausgabe, eine fehlende Datei — ist genau eine Protokollzeile und nie ein
 * `fail()`. Die Auswertung misst den Lauf; sie darf ihn nicht beenden, und ein Lauf, der
 * an seiner eigenen Buchhaltung scheitert, verlöre den Bericht ueber die Arbeit.
 *
 * KRITERIUM 11: Ohne Befund bleibt das Protokoll stumm. `befundText` liefert dann eine
 * leere Zeichenkette, und es wird nichts geschrieben — keine Ueberschrift, keine leere
 * Tabelle, kein beruhigender Satz.
 */
function aufwandAuswerten() {
  auswertungLaufen(AUFWAND_PATH, "aufwand", "auswertungAufwand", befundText);
}

/**
 * Ruft die Wirksamkeits-Auswertung und legt ihr Ergebnis am Lauf-Kopf ab (Issue #790).
 *
 * Die Zwillingsfunktion zu aufwandAuswerten(), mit derselben Aufloesung des Nachbarn,
 * derselben Fehlerbehandlung und derselben Zusage aus E9: Jeder Fehlschlag ist genau eine
 * Protokollzeile und nie ein `fail()`. Ihr Befundblock geht als EIGENER Block hinter den
 * Aufwands-Block; ohne Befund bleibt das Protokoll an dieser Stelle stumm.
 */
function wirksamkeitAuswerten() {
  auswertungLaufen(WIRKSAMKEIT_PATH, "wirksamkeit", "auswertungWirksamkeit", wirksamkeitBefundText);
}

/**
 * Ruft die Befunde-Auswertung und legt ihr Ergebnis am Lauf-Kopf ab (Issue #806).
 *
 * Die dritte Schwester der beiden darueber, ueber dieselbe geteilte Funktion und mit
 * derselben Zusage: Jeder Fehlschlag ist genau eine Protokollzeile und nie ein `fail()`.
 * Ihr Befundblock geht als EIGENER Block hinter den der Wirksamkeit; ohne Befund bleibt
 * das Protokoll an dieser Stelle stumm — und ohne `.claude/befunde.tsv` ist genau das
 * der Regelfall (AK 12 der Quelle #768): Ein Projekt ohne Modell-Pruefungen sieht nichts
 * und braucht dafuer keinen Schalter.
 */
function befundeAuswerten() {
  auswertungLaufen(BEFUNDE_PATH, "befunde", "auswertungBefunde", befundeBefundText);
}

// Das Zeitlimit beider Auswertungen (Issue #824, night-67). Ohne Limit haengt der
// ganze Abschluss an ihnen: `kit/effectiveness.mjs` ruft fuer die Ruecklaeuferquote
// `board.mjs issue activity` und damit das Netz — bleibt der Aufruf stehen, erreichte
// der Lauf `laufMelden()` erst, wenn die Grenzen von `fetch` greifen. Grosszuegig
// bemessen: Die Auswertung liest ein ganzes Bewegungsprotokoll und holt Aktivitaeten
// fuer bis zu `kandidatenMax` Karten; 120 s sind ein Hut ueber dem Normalfall und
// keine Vorgabe, wie schnell sie zu sein hat.
const AUSWERTUNG_TIMEOUT_MS = 120 * 1000;

/**
 * Der geteilte Kern beider Auswertungen (Issue #790).
 *
 * Geteilt und nicht zweimal geschrieben, weil „dieselbe Fehlerbehandlung" sonst bei der
 * ersten Aenderung an einer der beiden Stellen aufhoerte, dieselbe zu sein. Was die
 * beiden unterscheidet, steht in den vier Parametern: Pfad des Werkzeugs, Feldname am
 * Lauf-Kopf, Schluessel ihres Namens in TEXTE fuer die Protokollzeile und die Textform ihres
 * Befundblocks.
 */
function auswertungLaufen(pfad, feld, bezeichnung, textform) {
  const timeoutMs = process.env.NIGHT_AUSWERTUNG_TIMEOUT_MS
    ? Number(process.env.NIGHT_AUSWERTUNG_TIMEOUT_MS)
    : AUSWERTUNG_TIMEOUT_MS;
  try {
    // Die fehlende Datei wird vorher abgefangen, statt sie in Node laufen zu lassen: Der
    // Kindprozess endete dann zwar auch mit Exit 1, aber die erste Zeile seines stderr ist
    // ein Pfad aus dem Modul-Lader ("node:internal/modules/cjs/loader:1573"). Die eine
    // Zeile, die dieser Fehlschlag sein darf, soll den Grund nennen und nicht den Ort.
    if (!existsSync(pfad)) throw new Error(t("auswertungDateiFehlt", { pfad }));
    // maxBuffer wie bei den Board-Aufrufen: Der Stand traegt alle einbezogenen Laeufe,
    // und ein abgeschnittener Puffer machte daraus einen Parse-Fehler.
    const res = spawnSync(nodeBinaer(), [pfad, "evaluate"], {
      encoding: "utf-8",
      cwd: process.cwd(),
      maxBuffer: BOARD_MAX_BUFFER,
      timeout: timeoutMs,
    });
    // ETIMEDOUT bekommt eine eigene Meldung: "liess sich nicht starten" waere hier falsch
    // — das Werkzeug lief, es kam nur nicht zurueck.
    if (res.error?.code === "ETIMEDOUT") throw new Error(t("auswertungZeitlimit", { ms: timeoutMs }));
    if (res.error) throw new Error(t("auswertungStart", { pfad, fehler: res.error.message }));
    if (res.status !== 0) throw new Error(t("auswertungExit", { status: res.status, zeile: ersteZeile(res.stderr || res.stdout) }));
    let stand;
    try {
      stand = JSON.parse(res.stdout);
    } catch (err) {
      throw new Error(t("auswertungUnlesbar", { fehler: err.message }), { cause: err });
    }
    ZUSTAND.LAUF[feld] = stand;
    for (const zeile of textform(stand).split("\n")) {
      if (zeile.trim() !== "") log(zeile);
    }
  } catch (err) {
    // Nur, wenn kein Ergebnis vorliegt: Wirft erst der Textbau, bleibt das gelesene
    // Ergebnis am Lauf-Kopf stehen — es ist gemessen, und der Fehlschlag betrifft die Form.
    if (!(feld in ZUSTAND.LAUF)) ZUSTAND.LAUF[feld] = { ok: false, fehler: err.message };
    log(t("auswertungFehlgeschlagen", { bezeichnung: t(bezeichnung), fehler: err.message }));
  }
}

/**
 * Schliesst den Lauf ab — `regulaer` oder `harterStopp`, aber nie mehr `null`.
 *
 * Bei `harterStopp` greift hier das Sicherheitsnetz aus Issue #558: Kam kein Grund an,
 * traegt der Lauf den zuletzt gemerkten samt Ankervermerk, sonst den Ersatztext. Ein
 * Stand ohne Grund entsteht damit nicht mehr.
 *
 * DIE REIHENFOLGE IST BEGRUENDET (Issue #752, W6): erst schreiben, dann auswerten, dann
 * erneut schreiben. `abschluss` und `complete` stehen bis hierher nur im Speicher; auf
 * der Platte traegt die Datei dieses Laufs noch `abschluss: null, complete: false`. Genau
 * die liest die Auswertung, und der frischeste Lauf — der, um den es im Abschlussblock
 * geht — ginge als unvollstaendig ein. Wer diese Reihenfolge spaeter aendert, nimmt dem
 * Block seine Aussage.
 *
 * ALLE DREI Auswertungen stehen zwischen den zwei Schreibvorgaengen (Issue #790, #806):
 * erst der Aufwand, dann die Wirksamkeit, dann die Befunde, dann das zweite Schreiben.
 * Ein Schreibvorgang dazwischen waere nicht falsch, aber ueberfluessig; entscheidend ist,
 * dass der geschriebene Stand am Ende ALLE DREI Ergebnisse traegt. Die Folge der Aufrufe
 * ist die Folge ihrer Bloecke im Protokoll — Aufwand, Wirksamkeit, Befunde.
 *
 * Und erst danach `laufMelden()`: Eingeliefert wird der Stand einschliesslich seiner
 * Auswertung, nicht der Stand davor.
 *
 * Ganz am Ende der Anstoss des Taktgebers (Issue #2442, Plan #2427, A8): Erst jetzt traegt der
 * Ergebnisstand auf der Platte seinen `abschluss`, und der Durchgang sieht diesen Lauf nicht mehr
 * als lebend. Umsetzung, Kette, Prueflauf, Reparatur und Vorbereitung enden alle hier; ein
 * Durchgang selbst nie.
 */
function laufAbschliessen(abschluss) {
  if (!ZUSTAND.LAUF) return;
  ZUSTAND.LAUF.abschluss = abschluss;
  ZUSTAND.LAUF.complete = abschluss === "regulaer";
  if (abschluss === "harterStopp") {
    const netz = sicherheitsnetzGrund(ZUSTAND.LAUF, ZUSTAND.STOPP_GRUND);
    if (netz !== null) ZUSTAND.LAUF.fehlerText = netz;
  }
  schreibeErgebnisstand();
  aufwandAuswerten();
  wirksamkeitAuswerten();
  befundeAuswerten();
  schreibeErgebnisstand();
  // Genau eine Sammelmeldung je Lauf (Issue #2887, Plan #2858, E19), auch nach einem harten Stopp.
  sammelmeldungAmLaufende();
  laufMelden();
  waechterBeenden();
  taktgeberStarten(process.cwd());
}

/**
 * Der Abbruch ueber fail() mit der Sammelmeldung davor (Issue #2887): Der Abbruch endet im Prozess-
 * ende und erreicht `laufAbschliessen` nicht mehr; was der Lauf bis dahin eingetragen hat, steht
 * sonst nur in der Ablage. Signale und Ausnahmen gehen ohne sie den kurzen Weg des Abbruchs.
 */
function laufAbbrechenMitMeldung(grund, optionen) {
  sammelmeldungAmLaufende();
  return laufAbbrechen(grund, optionen);
}

// laufArt, die Art des Laufs, steht in kit/night/grundlagen.mjs: Der Teil kitstand braucht
// sie fuer den Praefix seines Stands (Issue #1226).

// Was je Art am Grundgeruest und in der Startzeile haengt. Die Labels der beiden
// unbeaufsichtigten Laeufe kommen aus der Config, die in vorbereiten() vor dieser Abfrage
// geladen ist.
const ART_MODUS = { implementierung: "modusImplementierung", kette: "modusKette", pruefung: "modusPruefung", reparatur: "modusReparatur", veroeffentlichung: "modusVeroeffentlichung" };
const ART_LABEL = {
  // Mit `--tasks` filtert kein Label (Issue #3640): Der Ergebnisstand traegt dann `label: null`.
  implementierung: (args) => (Array.isArray(args.aufgabenListe) ? "none" : args.label),
  kette: () => ketteBudgetStand().budget?.label ?? KETTE_BUDGET_DEFAULTS.label,
  pruefung: () => pruefLaufBudgetStand().budget?.label ?? PRUEFLAUF_BUDGET_DEFAULTS.label,
  // Der Reparaturlauf (Issue #2153) setzt eine genannte Karte um, ohne Filter ueber Ready.
  reparatur: () => "none",
  // Der Veroeffentlichungslauf (Issue #2702) arbeitet einen Auftrag ab, ohne Filter ueber Ready.
  veroeffentlichung: () => "none",
};

/**
 * Die Budgets DIESES Laufs und die Felder daraus, die aus den Vorgabewerten stammen —
 * `null` bei einer Art ohne Budget (Issue #909).
 *
 * Eine Stelle statt zweier Abfragen je Verwendung: Lauf-Kopf und Protokollzeile fragen
 * dasselbe, und zwei Fallunterscheidungen ueber dieselben drei Arten liefen bei der
 * naechsten Art auseinander.
 */
function laufBudget(args) {
  if (args?.kette) return ketteBudgetStand();
  if (args?.pruefen) return pruefLaufBudgetStand();
  return null;
}

/**
 * Legt Pfad und Grundgeruest des Ergebnisstands an (Issue #486).
 *
 * Nur, wo es etwas zu berichten gibt: Der Dry-Run arbeitet nichts ab und ist damit der
 * einzige Ausschluss. Bleiben beide Variablen null, schreibt schreibeErgebnisstand()
 * nichts.
 *
 * An --verbose haengt die Entstehung ausdruecklich NICHT mehr (Issue #557): Es fehlte
 * sonst genau in dem Lauf die Auswertung, in dem jemand das Flag vergessen hat — und
 * das ist der Lauf, in dem man sie braucht. Der Grund eines Abbruchs wiegt mehr als die
 * Kennzahlen eines glatten Laufs.
 *
 * Seit Issue #668 haengen auch die KENNZAHLEN nicht mehr am Flag: Der Implementierungslauf
 * fordert den Strom immer an, wie die Kette es seit Plan #638 tut. Der frueher hier
 * gesetzte `kennzahlenHinweis` ist damit gegenstandslos und entfallen.
 *
 * Die Uhrzeit gehoert in den Dateinamen, weil das Textprotokoll eine Tagesdatei zum
 * Anhaengen ist, JSON aber nicht angehaengt werden kann — der zweite Lauf eines Tages
 * ueberschriebe sonst den ersten. Ohne Trennzeichen, weil Doppelpunkte in Dateinamen
 * nicht ueberall erlaubt sind. Zwei Starts in derselben Sekunde trennt
 * `laufStempelReservieren` (Issue #1190).
 */
function ergebnisstandAnlegen(args, aktivesLabel, jetztVorher) {
  if (args.dryRun) return;
  const budgetStand = laufBudget(args);
  const { stempel, jetzt, pfad, fehler } = laufStempelReservieren(process.cwd(), jetztVorher);
  // Wie jeder Schreibfehler am Ergebnisstand bricht auch dieser den Lauf nicht ab: Der
  // Stempel bleibt der zuletzt gebildete, die Kollision ist dann hingenommen wie frueher.
  if (fehler) log(t("ergebnisstandNichtReserviert", { fehler }));
  const iso = jetzt.toISOString();
  ZUSTAND.LAUF_STEMPEL = stempel;
  ZUSTAND.ERGEBNIS_FILE = pfad;
  // Feldreihenfolge und Schluessel sind der Vertrag mit allen Auswertungen —
  // schemaFassung steht zuerst, damit ein Leser die Fassung kennt, bevor er den
  // Rest deutet.
  ZUSTAND.LAUF = {
    schemaFassung: 1,
    erzeugtVon: KIT_VERSION,
    start: iso,
    art: laufArt(args),
    modell: args.model,
    max: args.max,
    label: aktivesLabel === "none" ? null : aktivesLabel,
    // Bleibt als Feld erhalten, weil die Feldreihenfolge der Vertrag der Schemafassung 1
    // ist (Issue #522); seit Plan #638 gibt es keine Stufe mehr, der Wert ist immer null.
    stufe: null,
    // `kennzahlenHinweis` ist mit Issue #668 entfallen und kommt nicht zurueck: Seit
    // der Implementierungslauf den Strom immer anfordert, gibt es keinen Lauf mehr ohne
    // Kennzahlen, den er erklaeren koennte. Das Feld bedingt stehenzulassen waere
    // schlechter als es zu streichen — es behauptete ein Fehlen, das es nicht gibt.
    // Die Kette fordert den Strom immer an (Plan #638, A5) und traegt ihre Budgets
    // am Lauf-Kopf, damit eine Auswertung den Abbruchgrund gegen die Zahl halten kann.
    // Der Prueflauf ebenso (Issue #909): Er hat keinen Zahlendeckel, und die Deckel, an
    // denen seine Abbrueche gemessen werden, sind genau diese Budgets — ohne sie am
    // Lauf-Kopf waere der Grund "Kostenbudget erschoepft" gegen nichts zu halten.
    ...(budgetStand?.budget ? { budget: { ...budgetStand.budget } } : {}),
    // Nur wenn Felder aus den Defaults stammen (Issue #659): Ein vollstaendiger Block
    // hinterlaesst keine Spur, damit das Feld selbst schon der Befund ist.
    ...(budgetStand && budgetStand.ausDefault.length > 0 ? { budgetAusDefault: [...budgetStand.ausDefault] } : {}),
    einheiten: [],
    abschluss: null,
    // Ab hier Issue #669, hinter abschluss, weil die Folge stufe → einheiten Vertrag ist.
    // `complete` ist `false`, solange der Lauf laeuft, und `true` nur am regulaeren Ende: Ein
    // harter Stopp laesst es in der DATEI auf `false` stehen — der Lauf kam nie durch.
    // Die MELDUNG ans Board sagt seit Issue #881 etwas anderes: Sie leitet `complete` aus
    // `abschluss` ab und traegt den harten Stopp als abgeschlossen samt `abortReason`,
    // damit er dort nicht ewig unter den aktiven Laeufen steht.
    complete: false,
    // Der Verbrauch des ganzen Laufs, einschliesslich der Sessions ohne Karte, und der Teil
    // davon, der zu keiner Einheit gehoert.
    verbrauch: verbrauchLeer(),
    verbrauchOhneEinheit: verbrauchLeer(),
    // Die Zielmarke, mit der DIESER Lauf gerechnet hat (Issue #978) — hinten angehaengt,
    // wie jedes neue Feld der Schemafassung 1. Sie steht hier und nicht erst in der
    // Auswertung, weil sie zwischen zwei Naechten eine andere gewesen sein kann: Wer
    // spaeter die Config laese, bewertete den Lauf von gestern gegen die Vorgabe von
    // heute. Der Wert ist der aufgeloeste — die Vorgabe des Schemas, wo die Config
    // schweigt —, damit an keiner Stelle ein zweites Mal aufgeloest werden muss.
    zielUmsetzungMin: zielUmsetzungMin(ZUSTAND.config?.night?.zielUmsetzungMin),
    // Der feste Kit-Stand dieses Laufs (Issue #1102, A7) — hinten angehaengt, die Fassung
    // bleibt 1 (E9). `null` heisst: Der Lauf arbeitete mit der Kopie der Hauptkopie.
    kitStand: kitStandFeld(),
    // Der Rechner dieses Laufs (Issue #1687, Plan #1685) — hinten angehaengt, die Fassung
    // bleibt 1. Ein Bericht ueber kopierte Staende liest ihn aus dem Stand, nicht aus dem Pfad.
    rechner: RECHNER,
    // Die Gleichzeitigkeit des Umsetzungslaufs (Issue #1792, Plan #1404, E15, E17, E20) —
    // hinten angehaengt, die Fassung bleibt 1. Nur der Umsetzungslauf fuehrt sie; die
    // Schleife setzt `gleichzeitigGelaufen`, `zeitgrenzeErreicht` und `gemeinsamePruefungen`,
    // `hoechstePrueflaeufe` steht am Ende des Laufs.
    ...(laufArt(args) === "implementierung" ? {
      concurrentPackages: args.concurrentPackages ?? 1,
      gleichzeitigGelaufen: false,
      zeitgrenzeErreicht: false,
      gemeinsamePruefungen: [],
      hoechstePrueflaeufe: null,
      // Das Kostenbudget des Laufs (Issue #1949): Die Schleife setzt es nach jeder Session neu.
      kostenbudget: { deckelUsd: args.implementationCostUsd ?? null, summeUsd: null, erreicht: false },
    } : {}),
    // Die Zahl der Aufgaben dieses Starts (Issue #2395, Plan #2393, A3) — hinten angehaengt, die
    // Fassung bleibt 1, ohne --max-tasks und ohne Kartenliste fehlt das Feld. `begonnen` traegt die
    // Kartennummern als Text. Mit der Kartenliste des Taktgebers dazu `umsetzung` (Issue #3491).
    ...aufgabenFelder(args),
    // Die Kennung des Durchgangs des Taktgebers (Issue #2438, Plan #2427, A5) — hinten angehaengt,
    // die Fassung bleibt 1, ohne KIT_PACER_RUN fehlt das Feld.
    ...pacerFeld(args),
    // Setzt der Umsetzungslauf getrennt um, jedes Paket in einer eigenen Arbeitskopie (Issue #2553)?
    // Hinten angehaengt, die Fassung bleibt 1. Nur am Laufkopf; seine Einheiten tragen wie heute
    // `gleichzeitig`. `offeneDateienBeimStart` folgt im Vorflug, wenn der Baum offene Dateien traegt.
    ...(laufArt(args) === "implementierung" ? { getrennt: getrenntVerfuegbar() } : {}),
  };
}

// Die Abschnitte der Teile — Laufstand, Kit-Stand, Abhaengigkeiten, Session, Bericht, die
// wartende Sitzung samt Runde, Kette und Prueflauf am Tag — stehen seit der Zerlegung unter
// kit/night/ (Plan #1199, E17); der Einstieg laedt sie oben und exportiert ihre Namen weiter.

// Versions-Drift zwischen den beiden Kit-Dateien (Issue #172). Sie werden
// gemeinsam installiert, koennen aber auseinanderlaufen (einzeln kopiert,
// abgebrochenes Re-Install). Der Runner ruft dann Adapter-Funktionen auf, die eine
// aeltere board.mjs nicht kennt — das aeussert sich als schwer zuzuordnendes
// Fehlverhalten. Bewusst nur eine Warnung: ein Unterschied macht den Lauf nicht
// zwingend kaputt, und ein zusaetzlicher naechtlicher Abbruchgrund waere schlimmer
// als das Problem, das er meldet.
function boardKitVersion() {
  try {
    const m = readFileSync(BOARD_PATH, "utf-8").match(/const KIT_VERSION = "([^"]*)";/);
    return m ? m[1] : null;
  } catch {
    return null; // nicht lesbar -> wie fehlende Konstante behandeln
  }
}

function warnBeiVersionsDrift() {
  const andere = boardKitVersion();
  if (andere === KIT_VERSION) return;
  const andereAngabe = andere ? `v${andere}` : t("versionUnbekannt");
  log(t("versionsDrift", { version: KIT_VERSION, andere: andereAngabe }));
}

// Die Warnung zum Routing-Label steht seit Issue #1231 im Teil kit/night/wartend.mjs bei der
// Implementierungsschleife; der Dry-Run nimmt sie von dort.

// --- Ungueltige Budget-Zahlen (Issue #2888, Plan #2858, E21; Nr. 3 und 4 der Bestandsaufnahme) ---
//
// Eine ungueltige Zahl haelt den Lauf nicht mehr an: Der Lauf nimmt fuer das Feld die Vorgabe und
// schreibt einen Eintrag in die Sammelmeldung. Geladen wird vor dem Ergebnisstand, eingetragen
// erst danach — die Ablage der Eintraege haengt an der Kennung des Laufs. Ein Text, der kein
// Zahlenfeld betrifft (ein leeres Kennzeichen, ein unbekannter Schalter), bleibt ein Config-Fehler.

// Die Felder, die die Lader als Zahl pruefen, je Block — in der Schreibweise ihrer Meldungen.
const BUDGET_ZAHLEN = Object.freeze({
  kette: { block: (c) => c?.night?.kette, praefix: "night.kette", vorgaben: () => KETTE_BUDGET_DEFAULTS, felder: ["planMin", "paketeMin", "reviewMin", "abdeckungMin", "umsetzungMin", "vorbereitungMin", "kostenUsd", "kostenUsdB", "korrekturrunden"] },
  pruefLauf: { block: (c) => c?.pruefLauf, praefix: "pruefLauf", vorgaben: () => PRUEFLAUF_BUDGET_DEFAULTS, felder: ["pruefungMin", "kostenUsd"] },
  umsetzung: { block: (c) => c?.night, praefix: "night", vorgaben: () => ({ implementationCostUsd: UMSETZUNG_KOSTEN_VORGABE_USD }), felder: ["implementationCostUsd"] },
  stand: { block: (c) => c?.night?.stand, praefix: "night.stand", vorgaben: () => STAND_VORGABEN, felder: ["fristMin", "pauseMin"] },
});

/** Ob `wert` als Budget-Zahl des Felds gilt: endlich, groesser 0, die Korrekturrunden ganzzahlig. */
function budgetZahlGueltig(feld, wert) {
  if (typeof wert !== "number" || !Number.isFinite(wert) || wert <= 0) return false;
  return feld !== "korrekturrunden" || Number.isInteger(wert);
}

/**
 * Nimmt aus `config` jede ungueltige Budget-Zahl der Bloecke `arten` heraus und merkt sie in
 * `ZUSTAND.budgetErsatz` — die Config selbst bleibt unberuehrt, die Lader sehen eine Kopie ohne
 * das Feld und nehmen die Vorgabe. Bei `night.stand` gilt dazu die Pause unter der Frist; sonst
 * nehmen beide Felder die Vorgabe. Rueckgabe die bereinigte Kopie.
 */
export function budgetZahlenBereinigen(config, arten, ersatz = []) {
  const kopie = structuredClone(config ?? {});
  for (const art of arten) {
    const { block, praefix, felder, vorgaben } = BUDGET_ZAHLEN[art];
    const werte = block(kopie);
    if (!werte || typeof werte !== "object") continue;
    for (const feld of felder) {
      if (werte[feld] === undefined || budgetZahlGueltig(feld, werte[feld])) continue;
      ersatz.push({ feld: `${praefix}.${feld}`, wert: JSON.stringify(werte[feld]), vorgabe: String(vorgaben()[feld]) });
      delete werte[feld];
    }
    if (art === "stand" && nightStandLaden({ night: { stand: werte } }).fehler) {
      ersatz.push({ feld: praefix, wert: `pauseMin ${werte.pauseMin ?? "-"}, fristMin ${werte.fristMin ?? "-"}`,
        vorgabe: `pauseMin ${STAND_VORGABEN.pauseMin}, fristMin ${STAND_VORGABEN.fristMin}` });
      delete werte.fristMin;
      delete werte.pauseMin;
    }
  }
  return kopie;
}

/** Laedt einen Block mit bereinigter Config; was dann noch wirft, ist ein Config-Fehler. */
function budgetLadenMitVorgabe(art, laden) {
  const ersatz = [];
  const bereinigt = budgetZahlenBereinigen(ZUSTAND.config, [art], ersatz);
  try {
    laden(bereinigt);
  } catch (e) {
    fail(e.message, "zustand");
  }
  ZUSTAND.budgetErsatz = [...(ZUSTAND.budgetErsatz ?? []), ...ersatz];
}

/** Laedt die Budgets der Kette; eine ungueltige Zahl nimmt die Vorgabe (E21). */
function ketteBudgetLaden() {
  budgetLadenMitVorgabe("kette", (config) => ketteBudgetSetzen(config));
}

/** Dasselbe fuer das Kostenbudget der Umsetzung (Issue #1949). */
function umsetzungKostenbudgetLaden(args) {
  budgetLadenMitVorgabe("umsetzung", (config) => {
    args.implementationCostUsd = ladeUmsetzungKostenbudget(config);
  });
}

/** Dasselbe fuer den Prueflauf (Issue #909). */
function pruefLaufBudgetLaden() {
  budgetLadenMitVorgabe("pruefLauf", (config) => pruefLaufBudgetSetzen(config));
}

/**
 * Nennt jede ersetzte Budget-Zahl im Protokoll und, sobald der Lauf eine Kennung hat, als Eintrag
 * der Sammelmeldung: Schluessel `budget-zahl | <feld>`, der Wert ist der ungueltige.
 */
function budgetErsatzMelden() {
  for (const { feld, wert, vorgabe } of ZUSTAND.budgetErsatz ?? []) {
    log(t("budgetErsatz", { feld, wert, vorgabe }));
    laufMeldung({ regel: "budget-zahl", gegenstand: feld, text: t("budgetErsatzMeldung", { feld, vorgabe }), wert });
  }
  ZUSTAND.budgetErsatz = [];
}

/**
 * Prueft settings-Dateien auf gueltiges JSON (Issue #618, Idee #555). Nur die Syntax,
 * kein Schema: Eine ungueltige Datei setzt ALLE ihre Einstellungen ausser Kraft — env,
 * sandbox, permissions —, und unbeaufsichtigt sieht man davon nur eine Genehmigungsabfrage,
 * die niemand beantwortet. Eine fehlende Datei ist kein Befund. Liefert je ungueltiger Datei
 * den absoluten Pfad mit der Meldung des Parsers.
 */
export function pruefeSettingsSyntax(pfade) {
  const befunde = [];
  for (const pfad of pfade) {
    if (!existsSync(pfad)) continue;
    try {
      JSON.parse(readFileSync(pfad, "utf-8"));
    } catch (e) {
      befunde.push(`${pfad}: ${e.message}`);
    }
  }
  return befunde;
}

/**
 * Der Vorflug ueber die drei Dateien, die jede Session des Laufs liest — in jeder
 * Betriebsart: harter Stopp ohne Dry-Run, im Dry-Run nur berichtet (wie der Reviewer-
 * Vorflug). Home ueber homedir() wie in board.mjs, nicht ueber HOME (#187).
 * settingsEnv() bleibt daneben tolerant: fuer eine Datei, die erst waehrend des Laufs
 * unbrauchbar wird.
 */
function settingsVorflug(args) {
  const befunde = pruefeSettingsSyntax([
    join(process.cwd(), ".claude", "settings.json"),
    join(process.cwd(), ".claude", "settings.local.json"),
    join(homedir(), ".claude", "settings.json"),
  ]);
  if (befunde.length === 0) return;
  const meldung = t("settingsUngueltig", { befunde: befunde.join(" | ") });
  if (args.dryRun) {
    log(`  ${t("warnung", { meldung })}`);
    return;
  }
  fail(meldung, "zustand");
}

/**
 * Der Abgleich der Hauptversion von Node mit dem Build-Dienst (Issue #3137, Plan #3123, E12, E19,
 * E20; Fachplan #3091, Kriterium 8): Nur mit eingeschaltetem `nodeAbgleich`; ausgeschaltet liest er
 * keine Datei. Weicht die Hauptversion dieses Rechners von einer Pruefmaschine ab, beginnt der Lauf
 * keine Karte: genau ein Eintrag der Sammelmeldung mit beiden Versionen, dann `fail(…, "zustand")`,
 * das die Sammelmeldung schreibt — wie die abgelaufene Anmeldung (Regel `R-halt-groups`, Gruppe 6),
 * weil Warten nichts aendert. Im Dry-Run nur eine Warnung. Ist die Version nicht zu ermitteln, steht
 * das im Protokoll, und der Lauf beginnt trotzdem (PO-Antwort 9).
 */
function nodeAbgleichVorflug(args) {
  const befund = nodeVorflugBefund(nodeAbgleich(ZUSTAND.config, { root: process.cwd() }));
  for (const zeile of befund.zeilen) log(zeile);
  if (befund.halt === null) return;
  if (args.dryRun) {
    log(`  ${t("warnung", { meldung: befund.halt })}`);
    return;
  }
  laufMeldung(befund.meldung);
  fail(befund.halt, "zustand");
}

/**
 * Je belegter Stufe eine Pruefung ohne Netz, ob sie startbar ist (Issue #712, Plan #707).
 *
 * Dieselbe `stufeStartbar` wie vor jedem Paket, hier nur einmal vor der ersten Kette —
 * eine Probe-Session je Stufe kostete Zeit und Geld fuer eine Aussage, die `laufeRunde`
 * ohnehin vor jedem Paket neu erhebt. Kein `fail`, auch nicht ausserhalb des Dry-Runs: Eine
 * nicht erreichbare Stufe weicht bei den betroffenen Paketen nach oben aus (oder scheitert
 * ohne Session), das ist kein Grund, den Lauf abzusagen (Kriterium 11). Bei nicht aktiver
 * Einstellung schreibt sie keine Zeile (Kriterium 12).
 */
function stufenVorflug() {
  const einstellung = stufenEinstellung(ZUSTAND.config);
  if (!einstellung.aktiv) return;
  for (const stufe of STUFEN_ORDNUNG) {
    const eintrag = einstellung.stufen[stufe];
    if (!eintrag) continue;
    const { ok, grund, hinweis } = stufeStartbar(eintrag, KIT_MODELLE);
    if (!ok) log(`  ${t("stufeNichtStartbar", { stufe, grund })}`);
    // Ein unbekanntes Stufenmodell startet und wird genannt (Issue #2603, Plan #2593 E8).
    if (hinweis) log(`  ${t("stufeModellUnbekannt", { stufe, hinweis })}`);
  }
}

/**
 * Karten in In progress beim Start (Issue #2888, Plan #2858, E21; Nr. 6 der Bestandsaufnahme): Sie
 * halten den Lauf nicht mehr an. Haelt ein lebender Umsetzungslauf den Lock, gehoeren sie ihm, und
 * der Lauf endet wie bisher, bevor er sie anfasst. Setzt der Lauf getrennt um (Pro), zieht er nie eine
 * Karte nach In progress — eine Karte dort gehoert dem Menschen und bleibt, wo sie ist. Sonst ist sie
 * ein Absturzrest: Kommentar, Backlog, ein Eintrag, und der Lauf nimmt die naechste. Reste liegen in
 * Community nicht im Baum — ein unsauberer Baum haelt den Lauf danach wie bisher an (Nr. 7).
 */
function absturzresteZuruecklegen(inProgress, getrennt) {
  if (inProgress.length === 0) return;
  const ids = inProgress.map((i) => "#" + i.id).join(", ");
  const pid = lockPid(join(process.cwd(), UMSETZUNG_LOCK));
  if (pid !== null && pid !== process.pid && prozessLaeuft(pid)) fail(t("inProgress", { ids }), "zustand");
  if (getrennt) {
    log(t("inProgressBleibt", { ids }));
    return;
  }
  for (const karte of inProgress) {
    const id = String(karte.id);
    log(t("inProgressZurueck", { id }));
    boardRoh("issue", "comment", id, "--text", t("inProgressKommentar"));
    boardRoh("issue", "move", id, "backlog");
    laufMeldung({ regel: "kaputter-stand", gegenstand: t("kaputterStandKarte", { id }), text: t("inProgressMeldung", { id }) });
  }
}

/**
 * Die beiden Zustands-Vorfluege der Implementierung: kein Absturzrest, sauberer Baum. Setzt der
 * Lauf getrennt um (Pro, Issue #2553, #2506 Kriterium 2), gehoert die Hauptkopie dem Menschen: Ein
 * unsauberer Baum haelt nicht an, seine offenen Dateien stehen als `offeneDateienBeimStart` im
 * Ergebnisstand — der Lauf arbeitet mit dem festgeschriebenen Stand. Die Vorbereitung allein
 * arbeitet in der Hauptkopie und prueft den Baum wie bisher.
 */
function zustandsVorflug(args) {
  const getrennt = getrenntVerfuegbar() && laufArt(args) === "implementierung" && !args.vorbereiten;
  absturzresteZuruecklegen(board("issue", "list", "--status", "in_progress"), getrennt);
  if (getrennt) {
    const offen = gitReste(process.cwd(), ZUSTAND.config, { pfade: true });
    if (offen.length > 0 && ZUSTAND.LAUF) {
      ZUSTAND.LAUF.offeneDateienBeimStart = offen;
      schreibeErgebnisstand();
    }
    return;
  }
  if (!gitClean()) fail(t("baumUnsauber"), "zustand");
}

/**
 * Der gemeinsame Vorspann aller drei Programme: Phasen 2 bis 6 aus Issue #398.
 *
 * Config lesen, Logdatei festlegen, Label-Filter bilden, Versions-Drift melden,
 * Vorbedingungen pruefen. Liefert den Kontext, mit dem Dry-Run und Implementierung
 * arbeiten. Bricht bei verletzten Vorbedingungen selbst ab (`fail`) — das ist die
 * Stelle, an der ein Lauf gar nicht erst beginnen darf.
 */
/** Loescht die Protokolle jenseits der Frist und schreibt das Ergebnis ins Log des Laufs (Issue #1696). */
function protokolleAufraeumenMelden(args) {
  const ergebnis = protokolleAufraeumen(process.cwd(),
    { fristTage: protokollFrist(ZUSTAND.config), dryRun: args.dryRun === true });
  for (const zeile of aufraeumZeilen(ergebnis)) log(zeile);
}

/** Die Budgets der Laufart: eine kaputte Zahl haelt den Lauf vor der ersten Session an. */
function budgetsLaden(args) {
  if (args.kette) ketteBudgetLaden();
  if (args.pruefen) pruefLaufBudgetLaden();
  if (laufArt(args) === "implementierung") umsetzungKostenbudgetLaden(args);
}

/**
 * Ob eine Karte noch die Fassung traegt, die der Mensch bestaetigt hat (Issue #3675): `abdruecke` haelt je
 * Nummer den Abdruck aus `--tasks <N>:<Abdruck>`, eine Karte ohne Abdruck gilt. Gelesen wird bei jeder
 * Auswahl neu, denn zwischen Start und Beginn der Karte kann viel Zeit liegen. Eine geaenderte Karte nimmt
 * der Lauf nicht mehr und nennt sie einmal; eine nicht lesbare nimmt er diesmal nicht. Nachgeschlagen wird
 * ohne fuehrende Nullen wie in `auswahlFilter` (Issue #3679): Sonst gaelte `0046` als Karte ohne Abdruck.
 */
function bestaetigteFassung(abdruecke) {
  const erwartet = new Map(Object.entries(abdruecke).map(([nummer, abdruck]) => [ohneFuehrendeNullen(nummer), abdruck]));
  const geaendert = new Set();
  return (id) => {
    const abdruck = erwartet.get(ohneFuehrendeNullen(id));
    if (abdruck === undefined) return true;
    if (geaendert.has(id)) return false;
    const res = boardRoh("issue", "get", id);
    if (res?.status !== 0 || !res.json) return false;
    if (kartenAbdruck(res.json.title, res.json.body) === abdruck) return true;
    geaendert.add(id);
    log(t("fassungGeaendert", { id }));
    return false;
  };
}

/**
 * Der Auswahlkontext des Laufs: welche Ready-Karten er nehmen darf.
 *
 * Routing-Label (Issue #159): nur Ready-Issues mit diesem Label werden verarbeitet, alle anderen
 * bleiben unangetastet liegen. --label none schaltet den Filter ab (null = striktes ready[0], das
 * Verhalten vor #159). Mit der Kartenliste des Taktgebers (Issue #3491, Plan #3487, E3) ist die
 * Zugehoerigkeit zur Liste der Filter statt des Labels: Der Filter bleibt ungleich `null`, damit
 * `naechsteKarte` und `gleichzeitigeSchleife` weiter filtern, und die Warnung vor einem Label, das in
 * Ready nirgends vorkommt, entfaellt — der Lauf filtert dann nach keinem Label.
 */
function auswahlKontext(args) {
  const bestaetigt = bestaetigteFassung(args.aufgabenAbdruecke ?? {});
  // Dasselbe gilt fuer die Karten eines Starts aus der App (`--tasks`, Issue #3640, Plan #3545, E4).
  const karten = auswahlListe(args);
  if (karten) {
    const gewaehlt = auswahlFilter(args);
    const quelle = Array.isArray(args.taktAufgaben) ? "KIT_PACER_TASKS=" : "--tasks ";
    return { labelFilter: `${quelle}${karten.join(",")}`, hasLabel: (issue) => gewaehlt(issue.id) && bestaetigt(String(issue.id)), labelWarnungGezeigt: true };
  }
  const labelFilter = args.label === "none" ? null : args.label;
  return {
    labelFilter,
    // Unter jedem Namen des Labels (Issue #1425); ein Name ausserhalb des Registers fuer sich.
    hasLabel: (issue) => labelFilter === null || kennzeichenName(issue.labels, labelFilter) !== null,
    labelWarnungGezeigt: false,
  };
}

export function vorbereiten(args) {
  if (!existsSync(BOARD_PATH)) fail(t("boardFehlt", { pfad: BOARD_PATH }));
  // Im Kind des Kit-Stands kommen die gemeinsamen Einstellungen aus dem Stand (Issue #2988, Plan #2669,
  // A8); CONFIG_PATH bleibt die Datei der Hauptkopie.
  const { haupt: configPath } = laufConfigQuelle();
  if (!existsSync(configPath)) fail(t("configFehlt"));
  // Ohne passende Einstellungen haelt der Lauf an, bevor er etwas beginnt (Issue #2989, Plan #2669, A9):
  // keine Datei im Stand, unlesbar oder eine Einstellung, die dieses Kit nicht kennt — in jedem Projekt.
  const unpassend = einstellungenPruefen();
  if (unpassend) fail(unpassend.text, "zustand");
  ZUSTAND.config = ladeLaufConfig();
  ZUSTAND.CONFIG_PATH = configPath;
  const gleichzeitigAusArgument = args.concurrentPackages !== null;
  nachtWerteAufloesen(args, ZUSTAND.config);
  // Bis wann der Lauf auf einen ausgefallenen Dienst wartet (Issue #2889, E13), nach seiner Art.
  ausfallFristSetzen(args);
  // Ohne den Pro-Teil `parallel` gilt die Einstellung wie 1 (Issue #2015) — vor dem Ergebnisstand,
  // der sie festhaelt; die Zeile dazu steht nach der Startzeile, einmal je Lauf.
  const gleichzeitigUebergangen = laufArt(args) === "implementierung"
    ? gleichzeitigOhnePro(args, { ausArgument: gleichzeitigAusArgument })
    : null;
  const lauf = laufModell(args, ZUSTAND.config);
  if (lauf.fehler) fail(lauf.fehler, "zustand");
  args.model = lauf.modell;
  args.modellHerkunft = lauf.herkunft;
  args.modellHinweis = lauf.hinweis ?? null;
  // Vor der ersten Session und vor dem Laufbericht (Issue #1084, E6): Ein falscher Block
  // haelt den Lauf an, bevor er etwas veraendert.
  budgetLadenMitVorgabe("stand", (config) => nightStandPruefen(config));
  budgetsLaden(args);

  const jetzt = new Date();
  mkdirSync(join(process.cwd(), ".claude"), { recursive: true });
  ZUSTAND.LOG_FILE = join(process.cwd(), ".claude", `night-run-${jetzt.toISOString().slice(0, 10)}.log`);

  // Routing-Label oder Kartenliste des Taktgebers (Issue #159, #3491).
  const ctx = auswahlKontext(args);

  const art = laufArt(args);
  const modus = t(ART_MODUS[art]);
  const aktivesLabel = ART_LABEL[art](args);
  const dryRunAngabe = args.dryRun ? ", DRY-RUN" : "";

  ergebnisstandAnlegen(args, aktivesLabel, jetzt);
  // Vor dem ersten Zugriff auf die Tafel (Issue #3453, Plan #3442 E11): Ist sie auf diesem Rechner
  // nicht bestaetigt, endet der Lauf hier mit dem Grund in Ergebnisstand, Journal und Log.
  tafelVorpruefen();
  // Ab hier hat der Lauf eine Kennung: Die ersetzten Budget-Zahlen gehen in seine Ablage (E21).
  budgetErsatzMelden();
  // Meldet den Lauf sofort mit leerer Paketliste (Issue #743): Ein Stopp im Vorflug oder
  // in der ersten Session soll am Board sichtbar sein, nicht erst nach dem ersten Paket.
  // laufMelden() liest ERGEBNIS_FILE ueber einen eigenen Prozess von der Platte, darum
  // erst schreiben, dann melden — sonst faende board.mjs die Datei noch nicht vor.
  schreibeErgebnisstand();
  laufMelden();
  // Journal und Puls (Issue #1084): ab hier hinterlaesst der Lauf ein Lebenszeichen.
  laufstandStarten();
  // Der Waechter (Issue #1085): Stirbt der Lauf ohne Abschied, schliesst er ihn ab.
  waechterStarten();

  // Ein Lauf ohne Zahlendeckel sagt das aus (Plan #904, E9): "max null Sessions" liesse
  // offen, ob die Zahl fehlt oder keine gilt.
  // Mit --max-tasks zaehlt die Zahl Aufgaben, nicht Sessions (Plan #2393, E4).
  const maxSchluessel = args.maxTasks == null ? "maxSessions" : "maxAufgaben";
  const maxAngabe = args.max === null ? t("maxOhneDeckel") : t(maxSchluessel, { max: args.max });
  // Mit `--tasks` nennt die Startzeile die Karten statt des Labels (Issue #3640).
  const auswahl = Array.isArray(args.aufgabenListe)
    ? t("startKarten", { karten: args.aufgabenListe.join(", ") })
    : t("startLabel", { label: aktivesLabel });
  log(t("start", { modus, max: maxAngabe, modell: args.model, herkunft: args.modellHerkunft, auswahl, dryRun: dryRunAngabe }));
  // Ein Modell, das die Modellliste des Kits nicht kennt, haelt den Lauf nicht an; es steht in
  // einer Zeile beim Start (Issue #2603, Plan #2593 E8).
  if (args.modellHinweis) log(args.modellHinweis);
  if (gleichzeitigUebergangen) log(gleichzeitigUebergangen);
  // Der feste Kit-Stand (Issue #1102, A7): eine Zeile, mit der der Leser des Protokolls den Lauf vom Stand
  // in seiner Arbeitskopie unterscheidet.
  kitStandMelden();
  // Die Protokollfrist (Issue #1696): vor den Vorfluegen, damit sie fuer Implementierung,
  // Kette und Prueflauf gleichermassen gilt. Ein gescheitertes Loeschen haelt nicht an.
  protokolleAufraeumenMelden(args);

  // Vorflug-Checks
  warnBeiVersionsDrift();
  // Die veroeffentlichte Fassung (Issue #1846, Plan #1830 E17): eine Warnung im Protokoll und in
  // jedem Laufstand, kein Halt.
  kitFassungPruefen();
  // Die beiden Zustands-Vorfluege gelten der Implementierung: Sie arbeitet in der
  // Hauptkopie und darf nicht auf einem Absturzrest aufsetzen. Die Kette arbeitet in
  // einem eigenen Worktree und laeuft neben einem Umsetzungslauf (Plan #638, A3): Ein
  // Paket in In progress ist fuer sie kein Absturzrest, ein unsauberer Baum kein Hindernis.
  //
  // Fuer den Prueflauf gilt dasselbe, und bei ihm noch deutlicher (Issue #909): Er laeuft am
  // TAG, neben dem arbeitenden Menschen. Dass dessen Arbeitsbaum unsauber ist und eine Karte
  // in In progress steht, ist dort der Normalzustand — er fasst die Hauptkopie nicht an.
  //
  // Der Reparaturlauf (Issue #2153) ebenso: Er arbeitet im frischen Worktree des Kreislaufs neben
  // dem Menschen, dessen Karte in In progress stehen darf.
  if (!args.kette && !args.pruefen && !args.reparatur) zustandsVorflug(args);
  // In jeder Betriebsart, nach dem Baum (Issue #618): Eine ungueltige settings-Datei
  // traefe jede Session, ob sie baut oder plant.
  settingsVorflug(args);
  // Vor jeder Karte, in jeder Betriebsart (Issue #3137): Eine abweichende Hauptversion von Node
  // haelt den Lauf an, bevor eine Karte beginnt.
  nodeAbgleichVorflug(args);
  // Unbeaufsichtigt ohne Gate zu implementieren ist riskant; ein Lauf, der nichts baut, hebt die
  // Pflicht ueber `noChecksOk` auf (so machen es die Folgepakete fuer die Kette).
  //
  // Gezaehlt wird, was der ABSCHLUSS einer Karte faehrt, und nicht die Listenlaenge
  // (Plan #753, E14; Plan #944, E14): Eine gefuellte Liste aus lauter Push-Pruefungen
  // liefe hier sonst durch, ebenso eine, in der jeder Paketstufen-Eintrag
  // `nichtBeimAbschluss` oder eine Guetemessung traegt — obwohl die Umsetzung eines
  // Arbeitspakets damit kein einziges Gate haette, genau der Zustand, den dieser Guard
  // verhindern soll. Die Meldung nennt deshalb alle drei Gruende und nicht nur "leer":
  // Wer drei Eintraege in seiner Config sieht, sucht bei einem blossen "ist leer" an der
  // falschen Stelle.
  //
  // Dies ist der Halt, dem kit/settings.mjs dieselbe Bedingung als WARNUNG vor dem
  // Speichern gegenueberstellt (Issue #949): Die Config bleibt speicherbar, unbeaufsichtigt
  // implementiert wird auf ihr nicht.
  if (paketstufenChecks(ZUSTAND.config).length === 0 && !args.noChecksOk) {
    fail(t("keinGate"), "zustand");
  }
  // Nach den bestehenden Vorfluegen (Issue #712): eine Warnzeile je nicht erreichbarer
  // Stufe, ohne den Lauf aufzuhalten.
  stufenVorflug();

  // Erst hinter dem Vorflug (Issue #486): Ein Baum, der schon vor dem Lauf unsauber
  // war, soll weiterhin die alte Meldung bekommen und nicht eine, die die eben
  // angelegte Datei mitverschuldet haben koennte.
  schreibeErgebnisstand();

  return ctx;
}

/**
 * Wertet den Vorflug eines Review-Laufs aus und meldet ihn (Issue #404).
 *
 * Getrennt vom Programm, weil hier drei Befunde getrennt gehalten werden muessen:
 * Ein `verfuegbar: false`, das in Wahrheit ein toter Tracker war, schickt den
 * Menschen nach dem Lauf in die falsche Ecke. Liefert die Liste der Probleme; ob sie den
 * Lauf anhalten, entscheidet der Aufrufer — im Dry-Run wird nur berichtet.
 */
function meldeVorflug(vorflug, reviewerListe) {
  if (!vorflug.sessionStartbar) {
    log(`  ${t("vorflugNichtAuswertbar", { grund: vorflug.grund })}`);
  }
  for (const r of vorflug.reviewers) {
    const stand = r.verfuegbar ? t("reviewerVerfuegbar") : t("reviewerNichtVerfuegbar", { grund: r.grund });
    log(`  ${t("reviewerZeile", { name: r.name, art: r.kind, umgebung: r.umgebung, stand })}`);
  }
  // Gar kein Reviewer konfiguriert: eigener Text, weil die Abhilfe eine andere ist —
  // nicht "Werkzeug installieren", sondern "Block uebernehmen".
  const KEIN_REVIEWER = t("keinReviewerGrund");
  if (reviewerListe.length === 0) log(`  ${t("keinReviewer", { grund: KEIN_REVIEWER })}`);
  const getVermerk = vorflug.tracker.uebersprungen
    ? t("getUebersprungen", { grund: vorflug.tracker.uebersprungen })
    : "";
  const trackerStand = vorflug.tracker.erreichbar
    ? t("trackerErreichbar", { vermerk: getVermerk })
    : t("trackerNichtErreichbar", { grund: vorflug.tracker.grund });
  log(`  ${t("trackerZeile", { umgebung: vorflug.tracker.umgebung, stand: trackerStand })}`);

  // Drei getrennte Befunde, drei getrennte Meldungen.
  const probleme = [];
  if (!vorflug.sessionStartbar) probleme.push(t("problemSession", { grund: vorflug.grund }));
  if (reviewerListe.length === 0) {
    probleme.push(t("problemKeinReviewer", { grund: KEIN_REVIEWER }));
  } else if (vorflug.sessionStartbar) {
    const fehlen = vorflug.reviewers.filter((r) => r.verfuegbar !== true).map((r) => `${r.name} (${r.grund})`);
    if (fehlen.length > 0) probleme.push(t("problemReviewer", { liste: fehlen.join(", ") }));
  }
  if (vorflug.sessionStartbar && vorflug.tracker.erreichbar !== true) {
    probleme.push(t("problemTracker", { grund: vorflug.tracker.grund }));
  }
  return probleme;
}

// Woran der Runner einen voruebergehenden Engpass im Grund eines Reviewers erkennt (Issue
// #1766), und die Wartezeit davor: `VORFLUG_ENGPASS_MUSTER` und `VORFLUG_ENGPASS_WARTEZEIT_MS`
// stehen in kit/night/laufstand.mjs, weil der Veroeffentlichungslauf sie mit nutzt (Issue #2704).
export const VORFLUG_ENGPASS_VERSUCHE = 2;

/**
 * Die fehlenden Reviewer, wenn der Vorflug allein an voruebergehenden Engpaessen scheitert —
 * Session startbar, Tracker erreichbar, jeder fehlende Reviewer mit einem Grund aus
 * `VORFLUG_ENGPASS_MUSTER`. Sonst `null`: Ein gemischter Befund haelt sofort an, weil der
 * andere Fehler durch Warten nicht verschwindet.
 */
export function vorflugEngpaesse(vorflug) {
  if (!vorflug.sessionStartbar || vorflug.tracker?.erreichbar !== true) return null;
  const fehlen = vorflug.reviewers.filter((r) => r.verfuegbar !== true);
  if (fehlen.length === 0) return null;
  const engpass = (r) => VORFLUG_ENGPASS_MUSTER.some((m) => m.test(String(r.grund ?? "")));
  return fehlen.every(engpass) ? fehlen : null;
}

/**
 * Faehrt die Vorflug-Session und wiederholt sie bei einem voruebergehenden Engpass beim
 * Anbieter (Issue #1766): bis zu zweimal, je nach `NIGHT_VORFLUG_ENGPASS_MS` oder 5 Minuten
 * Wartezeit. Nicht im Dry-Run — der berichtet nur und haelt nie an, das Warten braechte ihm
 * keine neue Aussage. Liefert den Befund des letzten Versuchs.
 */
async function vorflugMitEngpassWiederholung(args, reviewerListe, trackerId) {
  let vorflug = await reviewerVorflug(args, reviewerListe, trackerId);
  const warteMs = Number(process.env.NIGHT_VORFLUG_ENGPASS_MS) || VORFLUG_ENGPASS_WARTEZEIT_MS;
  const dauer = warteMs % 60000 === 0
    ? t("engpassMinuten", { n: warteMs / 60000 })
    : t("engpassMs", { n: warteMs });
  for (let versuch = 1; versuch <= VORFLUG_ENGPASS_VERSUCHE && !args.dryRun; versuch++) {
    const engpaesse = vorflugEngpaesse(vorflug);
    if (!engpaesse) break;
    const liste = engpaesse.map((r) => `${r.name} (${r.grund})`).join(", ");
    log(`  ${t("vorflugEngpass", { liste, versuch, max: VORFLUG_ENGPASS_VERSUCHE, dauer })}`);
    await new Promise((weiter) => setTimeout(weiter, warteMs));  // eslint-disable-line no-await-in-loop -- NOSONAR S9382: Pause vor dem naechsten Versuch
    vorflug = await reviewerVorflug(args, reviewerListe, trackerId);  // eslint-disable-line no-await-in-loop -- NOSONAR S9382: ein Versuch wartet per Definition auf den vorigen
  }
  return vorflug;
}

/**
 * Faehrt den Vorflug und macht ihn zum Gate (Issue #233, Umgebung korrigiert in #269).
 *
 * Geteilt von Review- und Erzeugungsmodus (Issue #518): Beide starten spaeter dieselben
 * `/issue-review`-Sessions, also messen sie dieselbe Umgebung. Zwei Kopien wuerden
 * auseinanderlaufen, und ein Erzeugungslauf pruefte dann etwas anderes als ein
 * Review-Lauf, ohne dass es jemandem auffiele.
 *
 * `issue-review check` ist fuer sich eine Auskunft, kein Gate — der interaktive Skill
 * fragt den Menschen, wenn einer fehlt. Unbeaufsichtigt fragt niemand, und ein unterbesetzter Lauf
 * sieht am Board aus wie ein vollstaendiger. Deshalb hier ein harter Stopp, bewusst ohne
 * Opt-out: Wer wissen will, ob alles steht, faehrt vorher --dry-run.
 *
 * Im Dry-Run selbst wird nur berichtet, nicht abgebrochen — sonst zeigt ausgerechnet der
 * Lauf nichts an, der das Problem aufklaeren soll. Die eine Vorflug-Session laeuft auch
 * dort, sonst pruefte der Trockenlauf etwas anderes als der Ernstfall.
 *
 * `dryRunHinweis` traegt den Aufruf, mit dem der Mensch den Befund selbst sieht — er
 * unterscheidet sich je Modus und gehoert deshalb an den Aufrufer.
 */
export async function fuehreVorflug(args, kandidaten, dryRunHinweis, beiStopp = null) {
  // Die Reviewer-Liste kommt direkt aus der Config statt aus `issue-review check`: Der
  // Runner braucht hier nur die Kommandozeilen fuer den Auftrag der Vorflug-Session,
  // und die Verfuegbarkeit misst ohnehin nur noch die Session.
  const reviewerListe = (ZUSTAND.config.issueReview?.reviewers || [])
    .filter((r) => r && typeof r.name === "string")
    .map((r) => ({ name: r.name, kind: r.kind === "command" ? "command" : "claude", command: r.command }));
  const trackerId = trackerProbeId(kandidaten, kandidaten.length > 0 ? null : board("issue", "list"));

  const probeAngabe = trackerId ? t("probeIssue", { id: trackerId }) : t("probeListe");
  log(`  ${t("vorflugStart", { modell: VORFLUG_MODEL, probe: probeAngabe })}`);
  const vorflug = await vorflugMitEngpassWiederholung(args, reviewerListe, trackerId);

  // Eine Vorflug-Session darf so wenig am Repository anfassen wie eine Review-Session.
  // Tut sie es doch, ist die Lage unklar und der Lauf endet hier — dieselbe Leitplanke
  // wie nach einer Review-Session (Issue #152), und sie gilt auch im Dry-Run: Ein
  // veraenderter Working Tree ist kein Befund, sondern ein Unfall.
  //
  // Ausgenommen ist die Kette (Issue #878): Sie misst hier nicht, ob der Vorflug etwas
  // veraendert hat, sondern nur, ob die Hauptkopie ueberhaupt Reste traegt — und die
  // traegt sie erwartbar, weil die Kette neben einem Umsetzungslauf laeuft (Plan #638,
  // A3; aus demselben Grund laesst sie `zustandsVorflug()` aus). Ein Vorher-nachher-
  // Vergleich waere kein Ausweg: Ein parallel schreibender Lauf haelt ihn nicht an. Der
  // Zustand der Hauptkopie ist der Kette darum ganz egal; nur ihre Stufe `umsetzung`
  // prueft ihn, weil erst sie dort baut.
  //
  // Der Prueflauf ist aus demselben Grund ausgenommen (Issue #909), und bei ihm waere die
  // Messung noch sicherer falsch: Er laeuft am Tag neben dem arbeitenden Menschen, dessen
  // Reste hier erwartbar liegen. Er baut in keiner Stufe, also prueft er den Baum nie.
  const reste = args.kette || args.pruefen ? [] : gitReste();
  if (reste.length > 0) {
    const satz = t("vorflugVeraendert");
    log(`  ${satz}`);
    if (beiStopp) beiStopp(satz);
    merkeHartenStopp("harterStopp", `${satz} ${resteText(reste)}`);
    // Der einzige der sieben Wege ohne Karte (Issue #558): Der Vorflug laeuft, bevor
    // ein Kandidat gezogen ist, und `fehlerEinheit` bleibt darum leer.
    hefteStoppGrundAnLauf();
    laufAbschliessen("harterStopp");
    process.exit(1);
  }

  const probleme = meldeVorflug(vorflug, reviewerListe);
  if (probleme.length > 0 && !args.dryRun) {
    // Erst die Kandidaten benachrichtigen (Issue #645): Ohne diesen Kommentar bliebe ein
    // Kennzeichen, dessen Kette nie begann, ohne Spur am Board.
    if (beiStopp) beiStopp(probleme.join(" | "));
    // Die Klasse des Abbruchs aus dem Vorflug (Issue #2973): Ein fehlendes claude ist `umgebung`.
    fail(t("vorflugUnterbesetzt", { probleme: probleme.join(" | "), hinweis: dryRunHinweis }), vorflug.sessionStartbar ? undefined : vorflug.klasse);
  }
}

/**
 * Was der Dry-Run zu einem Ready-Issue melden wuerde (Issue #404).
 *
 * Rueckgabe: `{ grund, vermerk }`. Ist `grund` null, liefe das Issue — `vermerk`
 * traegt dann den Zusatz, der an die Session-Zeile gehoert.
 *
 * Dieselben Gruende wie im echten Lauf (pruefeIssueGates), aber im Konjunktiv und
 * ohne jede Wirkung am Board: Der Dry-Run kommentiert nichts und verschiebt nichts.
 * Getrennt gehalten statt geteilt, weil die Texte verschieden sein muessen — "wuerde
 * ins Backlog" ist eine andere Aussage als "ins Backlog verschoben".
 */
/**
 * Der Zusatz an die Session-Zeile des Dry-Runs, wenn `night.stufen` aktiv ist (Issue #712).
 *
 * Dieselbe `paketWahl` wie im echten Lauf, nur im Konjunktiv: Stufe und Modell, die
 * eingesetzt wuerden, samt Herkunft — inklusive einer nicht belegten eigenen Stufe, die
 * nach oben ausweicht (Kriterium siehe Aufgabe: `, Stufe leicht, Modell <x> (Stufe leicht)`
 * bzw. `, Stufe leicht nicht belegt, Modell <x> (Stufe mittel)`). Herkunft "karte" und
 * "lauf" bleiben wortgleich mit der Zeile von vor der Stufen-Einstellung.
 */
function dryRunStufenVermerk({ modell, herkunft, stufe, stufeVerwendet, grund, effort }) {
  if (herkunft === "karte") return t("dryModellKarte", { modell });
  if (herkunft === "lauf") {
    const nachsatz = grund ? ` — ${grund}` : "";
    return t("dryModellLauf", { modell, nachsatz });
  }
  const stufeText = t(stufeVerwendet === stufe ? "dryStufe" : "dryStufeNichtBelegt", { stufe });
  // Die Gruendlichkeit steht hinten und nur, wenn sie gesetzt ist (Issue #846): Wer vor
  // dem Lauf prueft, WOMIT ein Paket liefe, prueft auch, wie gruendlich — ohne sie bleibt
  // die Zeile zeichengleich mit der von vor dieser Aenderung.
  const effortText = effort ? t("dryGruendlichkeit", { effort }) : "";
  return t("dryStufenVermerk", { stufe: stufeText, modell, verwendet: stufeVerwendet, effort: effortText });
}

// Die fuenf Titel-Praefixe, deren Karte keine Session umsetzt, mit dem Wort, das der Dry-Run
// dafuer nennt. Als Tabelle und nicht als fuenf `if`-Zeilen: Der Dry-Run muss dieselbe Auskunft
// geben wie `pruefeIssueGates` im echten Lauf, und eine Liste an einer Stelle laeuft mit der
// Reihenfolge dort nicht auseinander (Issue #984).
const DRY_RUN_PRAEFIXE = [
  [isFachlich, "artFachlich"],
  [isIdee, "artIdee"],
  [isPlan, "artPlan"],
  [isMensch, "artMensch"],
  [isStapel, "artStapel"],
];

/** Der Befund des Body-Gates aus `geschuetztGate` im Konjunktiv, `null` ohne Halt (Issue #1047). */
function dryRunGeschuetzt(issue, full) {
  const treffer = geschuetzteTreffer(full.body || "", issue.title || full.title || "", hauptWurzel());
  if (treffer.length === 0) return null;
  const kommentare = kommentareVon(full).map((k) => ({ body: k }));
  if (geschuetztFreigabe(treffer, kommentare, full.labels || issue.labels || [])) return null;
  return t("dryGeschuetzt", { pfade: treffer.map((tr) => tr.pfad).join(", ") });
}

function dryRunBefund(issue, ctx, assumedDone) {
  let befund = null;
  const aus = (grund) => ({ grund, vermerk: "", befund });
  if (!ctx.hasLabel(issue)) return aus(t("dryOhneLabel", { label: ctx.labelFilter }));
  const praefix = DRY_RUN_PRAEFIXE.find(([passt]) => passt(issue.title));
  if (praefix) return aus(t("dryPraefix", { art: t(praefix[1]) }));
  if (hatKlaerenLabel(issue)) return aus(t("dryKlaeren", { label: kitLabel("klaeren") }));
  // Beide Gates fuer geschuetzte Dateien in der Reihenfolge von `pruefeIssueGates` (Issue
  // #1047, Plan #987, E19): erst das Label, das auch eine Karte ohne Pfad im Body traegt,
  // dann der Treffer, sofern der Mensch ihn nicht nach E5 freigegeben hat.
  if (hatGeschuetztLabel(issue)) return aus(t("dryGeschuetztLabel", { label: kitLabel("geschuetzt") }));

  const full = board("issue", "get", String(issue.id));
  const geschuetzt = dryRunGeschuetzt(issue, full);
  if (geschuetzt) return aus(geschuetzt);
  // Der Befund wie im Rueckstell-Kommentar, auch fuer ein Paket, das startet (Issue #1064):
  // Gerade eine versehentliche, zufaellig erfuellte Abhaengigkeit fiele sonst nicht auf.
  befund = abhaengigkeitsBefund(issue, full.body, assumedDone);
  // Dasselbe Review-Gate wie im echten Lauf (Issue #304). Bis dahin lief es hier
  // NICHT mit: Der Dry-Run bildete nur Praefixe, Abhaengigkeiten und --max ab und
  // wies Tickets als Session aus, die der echte Lauf zurueckstellt. Wer damit
  // prueft, ob der Lauf laeuft, bekaeme eine Antwort ueber einen anderen Lauf.
  if (ZUSTAND.config.issueReview?.requiredBeforeReady) {
    const freigabe = reviewFreigabe(full.body);
    if (!freigabe.frei) return aus(t("dryGate", { grund: GATE_ABLEHNUNG[freigabe.art].kurz() }));
  }
  const unmet = parseDeps(full.body).filter((d) => !assumedDone.has(d));
  if (unmet.length > 0) {
    return aus(t("dryAbhaengigkeit", { ids: unmet.map((d) => "#" + d).join(", ") }));
  }

  // Ohne aktive Einstellung bleibt die Zeile zeichengleich mit der von vor #712 (Kriterium
  // 1 des Issues) — dieselben zwei Zweige wie bisher, unveraendert.
  const einstellung = stufenEinstellung(ZUSTAND.config);
  if (!einstellung.aktiv) {
    // Das Modell gehoert in den Dry-Run (Issue #665): Wer vor dem Lauf prueft, was
    // laufen wuerde, prueft auch, WOMIT. Herkunft dazu, sonst liesse sich ein Rueckfall
    // auf das Lauf-Modell nicht von einer Karte unterscheiden, die es selbst empfiehlt.
    const { modell, grund } = empfohlenesModell(full.body, KIT_MODELLE);
    if (modell) return { grund: null, vermerk: t("dryModellKarte", { modell }), befund };
    const nachsatz = grund ? ` — ${grund}` : "";
    return { grund: null, vermerk: t("dryModellLauf", { modell: ctx.laufModell, nachsatz }), befund };
  }

  // Bei aktiver Einstellung entscheidet dieselbe Funktion wie im echten Lauf, samt Stufe
  // und Ausweichen nach oben (Issue #712).
  const modellStand = paketWahl({
    body: full.body,
    einstellung,
    erlaubteModelle: KIT_MODELLE,
    laufModell: ctx.laufModell,
  });
  if (!modellStand.startbar) {
    return aus(t("dryKeineStufe", { stufe: modellStand.stufe, grund: modellStand.grund }));
  }
  return { grund: null, vermerk: dryRunStufenVermerk(modellStand), befund };
}

/**
 * Programm 2 — der Dry-Run (Phase 8 aus Issue #398).
 *
 * Zeigt Reihenfolge und Abhaengigkeits-Bewertung an, bewegt nichts und startet
 * nichts. Beendet den Prozess selbst; deshalb bleibt die Testbarkeit auf
 * Subprozess-Tests beschraenkt.
 */
export function laufeDryRun(args, ctx) {
  // Das Modell des Laufs wandert in den ctx, damit `dryRunBefund` es fuer den Rueckfall
  // nennen kann, ohne `args` zu kennen (Issue #665).
  ctx = { ...ctx, laufModell: args.model };
  const ready = board("issue", "list", "--status", "ready");
  if (ready.length === 0) {
    vermerkeOhneArbeit("readyLeer", {});
    process.exit(0);
  }
  warnWennLabelNirgendsVorkommt(ctx, ready);
  const assumedDone = satisfiedIds(); // Annahme: frühere Runden gelingen
  let planned = 0;
  for (const issue of ready) {
    const { grund, vermerk, befund } = dryRunBefund(issue, ctx, assumedDone);
    const befundZeilen = abhaengigkeitsZeilen(befund);
    if (grund !== null) {
      log(`  #${issue.id} ${issue.title} -> ${grund}`);
      befundZeilen.forEach((zeile) => log(zeile));
      continue;
    }
    if (planned >= args.max) {
      log(`  #${issue.id} ${issue.title} -> ${t("dryUeberMax", { max: args.max })}`);
      befundZeilen.forEach((zeile) => log(zeile));
      continue;
    }
    planned++;
    assumedDone.add(Number(issue.id));
    log(`  #${issue.id} ${issue.title} -> ${t("drySession", { nr: planned, vermerk })}`);
    befundZeilen.forEach((zeile) => log(zeile));
  }
  log(t("dryEnde", { anzahl: planned }));
  process.exit(0);
}

// Die Gates eines Ready-Issues, der Salvage-Versuch, die Gruende einer Runde ohne Ergebnis,
// die wartende Sitzung, die Auswertung der Runde und die Implementierungsschleife stehen seit
// Issue #1231 im Teil kit/night/wartend.mjs (Plan #1199, E17); der Einstieg laedt ihn oben
// und exportiert seine Namen weiter.

/**
 * `--card-check` (Issue #2149, Plan #2145, E2): laedt den Pro-Teil `card-check` ueber `proLaden`;
 * in Community oder ohne den Teil bleibt die Option wirkungslos und nennt das. Liefert den Exit-Code.
 */
async function laufeKartenpruefung(args) {
  const pro = await import("./board/pro.mjs").catch(() => null);
  const teil = pro ? await pro.proLaden("card-check") : null;
  if (!teil) {
    const { proSeite } = await import("./board/ausgabe.mjs");
    process.stdout.write(`${t("kartenpruefungCommunity", { url: proSeite(namen?.prozessSprache() ?? "de") })}\n`);
    return 0;
  }
  // Aus dem Kit-Stand gestartet, liest auch sie dessen gemeinsame Einstellungen (Issue #2988, A8).
  if (!existsSync(laufConfigQuelle().haupt)) fail(t("configFehlt"));
  // Ohne passende Einstellungen beginnt sie nicht und steht als nicht geprueft an den eigenen Karten,
  // wenn das Board mit irgendeiner lesbaren Datei erreichbar ist (Issue #2989, Plan #2669, A9).
  const unpassend = einstellungenPruefen();
  if (unpassend) {
    if (unpassend.config) await teil.einstellungenNichtPassend({ repoRoot: process.cwd(), config: unpassend.config, grund: unpassend.text });
    fail(unpassend.text, "zustand");
  }
  const config = ladeLaufConfig();
  // Die Pruefung je Karte wartet auf einen ausgefallenen Dienst bis `checkRun.checkMin` (Issue #2889, E13).
  ausfallFristSetzen(args, config);
  // Aus dem Hook in Pro mit Build-Dienst die Uebertragung statt der Pruefung (Issue #3244, Plan #3219, E2);
  // von Hand und sonst die Pruefung je Karte wie bisher.
  const start = await teil.startDerKartenpruefung({ repoRoot: process.cwd(), config, again: args.nochmal, voll: args.voll, ausHook: args.ausHook });
  // Eine waehrend der Uebertragung angeforderte Pruefung je Karte faehrt dieser Prozess wie bei --card-transfer.
  if (start.art === "uebertragung" && start.nachlauf) await teil.kartenpruefung({ repoRoot: process.cwd(), config });
  // Nach der Pruefung je Karte ist der Taktgeber an der Reihe (Issue #2442, A8). Ihre Sperre ueber
  // .claude/kartenpruefung.json haelt nur eine zweite Pruefung je Karte auf, den Taktgeber nach
  // Regel R-card-check nicht (Plan #2503, E10).
  taktgeberStarten(process.cwd());
  return 0;
}

/**
 * `--card-transfer` (Issue #3242, Plan #3219, E2, E3, E17): die Uebertragung ohne Pruefung aus dem
 * Pro-Teil `card-check`, mit denselben Einstellungen wie die Pruefung je Karte. Wurde waehrend der
 * Uebertragung eine Pruefung je Karte angefordert, faehrt dieser Prozess sie danach. Ohne den
 * Pro-Teil wirkungslos wie `--card-check`. Liefert den Exit-Code.
 */
async function laufeUebertragung() {
  const pro = await import("./board/pro.mjs").catch(() => null);
  const teil = pro ? await pro.proLaden("card-check") : null;
  if (!teil) {
    const { proSeite } = await import("./board/ausgabe.mjs");
    process.stdout.write(`${t("kartenpruefungCommunity", { url: proSeite(namen?.prozessSprache() ?? "de") })}\n`);
    return 0;
  }
  if (!existsSync(laufConfigQuelle().haupt)) fail(t("configFehlt"));
  const unpassend = einstellungenPruefen();
  if (unpassend) fail(unpassend.text, "zustand");
  const config = ladeLaufConfig();
  const ergebnis = await teil.uebertragung({ repoRoot: process.cwd(), config });
  // Eine waehrend der Uebertragung angeforderte Pruefung je Karte faehrt dieser Prozess (ihr Nachlauf).
  if (ergebnis.nachlauf) await teil.kartenpruefung({ repoRoot: process.cwd(), config });
  return teil.uebertragungExit(ergebnis);
}

/**
 * `--card-check --abort` (Issue #2517, Plan #2503, E4, E9): bricht die laufende Pruefung je Karte im
 * Vordergrund ab und gibt das Ergebnis aus. Exit 0, wenn der Abbruch bestaetigt ist oder keine
 * Pruefung lief, sonst 1. Ohne den Pro-Teil wie `--card-check` wirkungslos.
 */
async function laufeKartenpruefungAbbruch() {
  const pro = await import("./board/pro.mjs").catch(() => null);
  const teil = pro ? await pro.proLaden("card-check") : null;
  if (!teil) {
    const { proSeite } = await import("./board/ausgabe.mjs");
    process.stdout.write(`${t("kartenpruefungCommunity", { url: proSeite(namen?.prozessSprache() ?? "de") })}\n`);
    return 0;
  }
  if (!existsSync(laufConfigQuelle().haupt)) fail(t("configFehlt"));
  const ergebnis = await teil.kartenpruefungAbbrechen({ repoRoot: process.cwd(), config: ladeLaufConfig() });
  return ergebnis.ok ? 0 : 1;
}

/**
 * `--publish-run` (Issue #2702, Plan #2642, E13, E14): Auftrag anlegen, uebernehmen oder abbrechen
 * ueber kit/night/veroeffentlichungslauf.mjs, mit dem Kit dieser Kopie und ohne Vorflug. Liefert den
 * Exit-Code.
 */
async function laufeVeroeffentlichung(args) {
  const configPath = join(process.cwd(), ".claude", "workflow.config.json");
  if (!existsSync(configPath)) fail(t("configFehlt"));
  const { veroeffentlichungslauf, ZEITPLAN_ECHT } = await import("./night/veroeffentlichungslauf.mjs");
  // Ohne pacer.machine pflegt der Lauf seinen Eintrag im Zeitplan selbst (Issue #2711, E9).
  return veroeffentlichungslauf(args, { repoRoot: process.cwd(), config: ladeConfigMitOverrides(configPath), zeitplan: ZEITPLAN_ECHT });
}

/**
 * Aus der Sandbox einer Sitzung ohne Runner nennt der Start aus dem Hook den naechsten Schritt
 * selbst (Issue #3244, Plan #3219, E2): in Pro mit Build-Dienst die Uebertragung, sonst die Pruefung
 * je Karte. Der Hook gibt die Zeile weiter und verweist auf sie. Ohne den Pro-Teil oder ohne lesbare
 * Einstellungen bleibt es still; der losgeloeste Start meldet das selbst.
 */
async function hookSandboxHinweisAusgeben() {
  if (process.env.SANDBOX_RUNTIME !== "1" || process.env.KIT_AGENT_MODEL) return;
  const pro = await import("./board/pro.mjs").catch(() => null);
  const teil = pro ? await pro.proLaden("card-check") : null;
  if (typeof teil?.hookSandboxHinweis !== "function") return;
  let config = null;
  try {
    config = ladeLaufConfig();
  } catch {
    // Ohne lesbare Einstellungen nennt der Hinweis die Pruefung je Karte wie bisher.
  }
  const zeile = teil.hookSandboxHinweis(config);
  if (zeile) process.stderr.write(`${zeile}\n`);
}

/**
 * `--detach` (Issue #2139): startet denselben Aufruf losgeloest und liefert den Exit-Code. In Pro
 * setzt `--prepare` keine Markierung „laeuft“ (Issue #2155, Plan #2145, E14): Es gibt dort keine
 * Vorbereitung.
 */
async function losloesen(args) {
  if (args.kartenpruefung && args.ausHook) await hookSandboxHinweisAusgeben();
  const vorbereitung = args.vorbereiten && !(await kartenpruefungAktiv(process.cwd()));
  return losgeloestStarten(process.cwd(), process.argv.slice(2), { vorbereitung });
}

/**
 * `--pacer` (Issue #2440, Plan #2427, A1, A10): ein Durchgang des Taktgebers aus dem Pro-Teil
 * `pacer`. Ohne den Teil endet er mit dem Tor wie `edition gate pacer`: Pro-Meldung und Exit 3.
 * Mit `--retry <N>` (Issue #2441, E3) loescht er statt eines Durchgangs den Fehlschlag der Karte.
 */
async function laufeTaktgeber(args) {
  const pro = await import("./board/pro.mjs");
  const teil = await pro.proLaden("pacer");
  if (!teil) {
    process.stdout.write(`${pro.proMeldungText("pacer")}\n`);
    return 3;
  }
  // Der Taktgeber wartet nicht auf einen ausgefallenen Dienst (Issue #2889, E13): Sein naechster Durchgang versucht es erneut.
  ausfallFristSetzen(args);
  if (args.taktgeberNochmal !== null) return teil.nochmal({ repoRoot: process.cwd(), karte: args.taktgeberNochmal });
  // Mit --dialog der Dialog-Durchgang, der zweite Eintrag im Zeitplan (Issue #2529, E5).
  return teil.durchgang({ repoRoot: process.cwd(), art: args.dialog ? "dialog" : null });
}

/**
 * `--dialog --card <N> --part <1|2|weg|gespraech>` (Issue #2529, #2530, #3601, Plan #2521 E4, E5): die Dialog-Sitzung, die ein
 * Dialog-Durchgang losgeloest startet, mit `KIT_DIALOG=board`. Sie braucht weder Kit-Stand noch
 * Arbeitskopie: Triage und Grooming schreiben nur das Board. Ohne den Pro-Teil `hosting` endet sie
 * mit dem Tor wie `edition gate hosting`: Pro-Meldung und Exit 3.
 */
async function laufeDialog(args) {
  const pro = await import("./board/pro.mjs");
  if (!(await pro.proLaden("hosting"))) {
    process.stdout.write(`${pro.proMeldungText("hosting")}\n`);
    return 3;
  }
  // Die Sitzung liegt im Teil hosting neben dem Lader; fehlt sie, gilt das Tor wie oben.
  const sitzung = await import("./night/dialog.mjs").catch(() => null);
  if (!sitzung) {
    process.stdout.write(`${pro.proMeldungText("hosting")}\n`);
    return 3;
  }
  return sitzung.dialogSitzung({ repoRoot: process.cwd(), karte: args.karte, teil: args.dialogTeil, pacer: args.pacer, args });
}

/**
 * `--direct <N>` (Issue #3603, Plan #3581 E10): „Gleich erledigen“ an einer Idee aus dem Pro-Teil
 * `pacer`, im Kind des festen Kit-Stands wie jeder Lauf, der eine Sitzung startet. Ohne den Teil
 * endet er mit dem Tor wie `edition gate pacer`: Pro-Meldung und Exit 3. Exit 0, wenn die Aenderung
 * uebernommen ist oder fertig an offenen Dateien wartet, sonst 1.
 */
async function laufeDirekt(args) {
  const pro = await import("./board/pro.mjs");
  // Der Lauf liegt im Teil pacer neben dem Lader; fehlt er, gilt dasselbe Tor. Ein Fehler darin geht weiter.
  const nurFehlend = (err) => {
    if (err?.code === "ERR_MODULE_NOT_FOUND") return null;
    throw err;
  };
  const teil = pro.proVerfuegbar("pacer") ? await import("./night/sofort.mjs").catch(nurFehlend) : null;
  if (!teil) {
    process.stdout.write(`${pro.proMeldungText("pacer")}\n`);
    return 3;
  }
  const kind = await kitStandSchritt(args, process.argv.slice(2));
  if (kind !== null) return kind;
  kitStaendeAufraeumen(args);
  const unpassend = einstellungenPruefen();
  if (unpassend) fail(unpassend.text, "zustand");
  mkdirSync(join(process.cwd(), ".claude"), { recursive: true });
  ZUSTAND.LOG_FILE = join(process.cwd(), ".claude", `night-run-${new Date().toISOString().slice(0, 10)}.log`);
  const { ausgang } = await teil.direktLauf({ repoRoot: process.cwd(), karte: args.direkt, args });
  return ["uebernommen", "wartet"].includes(ausgang) ? 0 : 1;
}

/**
 * Die Programme, die ohne Kit-Stand und Vorflug enden: `--detach` startet denselben Aufruf
 * losgeloest (Issue #2139), ein Durchgang des Taktgebers (Issue #2440) waehlt eine Karte und
 * startet fuer sie losgeloest Prueflauf oder Kette, die beides selbst tun; die Dialog-Sitzung
 * (Issue #2529) schreibt nur das Board, „Gleich erledigen“ (Issue #3603) nimmt seinen Kit-Stand selbst,
 * der Veroeffentlichungslauf (Issue #2702) nur seinen Auftragszweig
 * und seinen Zustand. Der Exit-Code oder `null`.
 */
async function sofortProgramm(args) {
  if (args.losloesen) return losloesen(args);
  if (args.taktgeber) return laufeTaktgeber(args);
  if (args.dialog) return laufeDialog(args);
  if (args.direkt !== null) return laufeDirekt(args);
  // Der Veroeffentlichungslauf (Issue #2702): Anlegen und Abbrechen sollen sofort wirken; das Paket der
  // Schleife entscheidet, ob das Uebernehmen einen festen Kit-Stand braucht.
  if (args.veroeffentlichung) return laufeVeroeffentlichung(args);
  // Der Abbruch arbeitet mit dem Kit dieser Kopie und ohne Kind aus dem festen Kit-Stand: Er soll
  // sofort wirken, auch wenn der Stand erst bereitgestellt werden muesste (Issue #2517).
  if (args.kartenpruefung && args.abbrechen) return laufeKartenpruefungAbbruch();
  return null;
}

/**
 * Pruefung je Karte oder Uebertragung (Issue #3242) aus dem Kit-Stand des lokalen Hauptzweigs:
 * Gibt es einen, arbeitet ein Kind aus ihm, sonst dieser Prozess. Liefert den Exit-Code.
 */
async function laufeKartenpruefungImStand(args) {
  const kartenKind = await kitStandSchritt(args, process.argv.slice(2));
  if (kartenKind !== null) return kartenKind;
  return args.uebertragung ? laufeUebertragung() : laufeKartenpruefung(args);
}

async function main() {
  // Der Waechter eines Laufs (Issue #1085) ist kein Lauf: keine Handler, kein Lauf-Kopf.
  if (process.argv[2] === "--watcher") {
    // Aus dem Kit-Stand gestartet, liest auch der Waechter dessen Einstellungen (Issue #2988, A8).
    standConfigQuelleSetzen();
    await waechterLaufen(process.argv[3]);
    process.exit(0);
  }
  const args = parseArgs(process.argv.slice(2));
  // Losgeloest (Issue #2139): Derselbe Aufruf ohne --detach laeuft als eigene Prozessgruppe weiter,
  // dieser Prozess endet sofort — die aufrufende Session tippt kein `nohup` und kein `&`.
  const sofort = await sofortProgramm(args);
  if (sofort !== null) process.exit(sofort);
  // Die Pruefung je Karte (Issue #2149) braucht weder Board-Vorflug noch Sessions. Im Kit-Repo
  // arbeitet sie mit dem Kit des lokalen Hauptzweigs (Issue #2150, Plan #2145, E16): ein Kind aus
  // dessen Stand, das `Kit-Stand: <commit>` meldet; die Hauptkopie bleibt unberuehrt.
  if (args.kartenpruefung || args.uebertragung) process.exit(await laufeKartenpruefungImStand(args));
  // Der feste Kit-Stand (Issue #1102, A2): Hat der Lauf einen, arbeitet ein Kind aus ihm, und
  // dieser Prozess reicht nur noch Signale weiter und endet mit dessen Exit-Code. `--version`
  // und `--help` enden schon in parseArgs, `--dry-run` und `--watcher` brauchen keinen Stand.
  // Vor den Abbruch-Handlern: Ein Signal soll hier das Kind erreichen, nicht diesen Prozess beenden.
  const kindExit = await kitStandSchritt(args, process.argv.slice(2));
  if (kindExit !== null) process.exit(kindExit);
  // Jeder Abbruch endet in process.exit und erreicht kein finally mehr: Die Markierung des
  // festen Kit-Stands (Issue #1102, A4) faellt deshalb beim Ende, synchron.
  abbruchHandlerSetzen({ beimEnde: () => {
    for (const baum of KIT_STAND_BAEUME) kitStandFreigeben(baum);
  } });

  const ctx = vorbereiten(args);
  // Erst nach den Vorpruefungen (Issue #1200): Ein Start, der nicht laufen darf, raeumt nichts ab.
  kitStaendeAufraeumen(args);
  // Wartende Berichte des Laufs gehen vor jeder Betriebsart nach (Issue #645) — nicht im
  // Dry-Run, der nichts am Board veraendert. Offene Laufstaende aus dem Journal ebenso
  // (Issue #1084, E5) — nicht in vorbereiten(), das auch im Dry-Run laeuft.
  // Verwaiste Laeufe zuerst (Issue #1085, E7): Ihr `abgebrochen` geht vor den Nachtrag.
  if (!args.dryRun) {
    berichteNachtragen();
    verwaisteLaeufeAbschliessen();
    staendeNachtragen();
  }

  // Sechs einander ausschliessende Programme. Kette, Prueflauf, Vorbereitung, Reparatur und Dry-Run beenden den Prozess
  // selbst; nur die Implementierung kehrt zurueck und laesst main() den Exit-Code bilden.
  // Die Kette steht vor dem Dry-Run: --chain --dry-run ist ein Trockenlauf DER KETTE.
  if (args.kette) {
    await laufeKette(args);
    return;
  }
  // Der Prueflauf ebenso vor dem Dry-Run (Plan #904, E17): `--check --dry-run` weist
  // `pruefeArgs` ab, und dieser Zweig haelt den Aufruf auch dann bei seinem Lauf, wenn dort
  // je einmal eine Vorschau entstehen sollte.
  if (args.pruefen) {
    await laufePrueflauf(args);
    return;
  }
  // Nur die Vorbereitung der Veroeffentlichung (Issue #2139): ohne Umsetzung aus Ready.
  if (args.vorbereiten) {
    await laufeVorbereitungAllein(args);
    return;
  }
  // Der Reparaturlauf des Kreislaufs (Issue #2153): genau die genannte Karte, im Worktree.
  if (args.reparatur) {
    await laufeReparatur(args);
    return;
  }
  if (args.dryRun) {
    laufeDryRun(args, ctx);
    return;
  }

  const ergebnis = await laufeImplementierung(args, ctx);
  // `angehalten` steht NACH `Session(s) gestartet` (Issue #572): Die bestehenden
  // Label-Tests matchen die Zeile bis dorthin, und ein Einschub davor haette sie
  // gebrochen, ohne dass sich an ihrer Aussage etwas geaendert haette.
  // Nur wenn es sie gab (Issue #1089): Die Label-Tests matchen die Zeile bis `angehalten.`.
  const abgebrochen = ergebnis.abgebrochen ? t("endeAbgebrochen", { anzahl: ergebnis.abgebrochen }) : "";
  // Ebenso nur, wenn es sie gab (Issue #1391, Plan #1386, E13): die von der Bremse beendeten Runden.
  const festgefahren = ergebnis.festgefahren ? t("endeFestgefahren", { anzahl: ergebnis.festgefahren }) : "";
  log(t("ende", { erfolgreich: ergebnis.succeeded, zurueckgestellt: ergebnis.deferred, ohneNachweis: ergebnis.ohneNachweis ?? 0,
    sessions: ergebnis.sessions, angehalten: ergebnis.angehalten ?? 0, abgebrochen, festgefahren,
    harterStopp: ergebnis.hardStop ? t("endeHarterStopp") : "" }));
  // Mit dem Lauf-Kopf (Issue #1792): Gleichzeitigkeit, Uebernahmepruefungen und Belegung des Laufs.
  for (const zeile of pruefBericht(ergebnis.pruefungen, ZUSTAND.LAUF?.einheiten ?? [], ZUSTAND.config?.night?.zielUmsetzungMin,
    ZUSTAND.LAUF)) log(zeile);
  log(t("morgenRitual", { pfad: ZUSTAND.LOG_FILE }));
  process.exit(ergebnis.hardStop ? 1 : 0);
}

// Nur als CLI ausfuehren, nicht beim Import (z. B. durch die node:test-Suite).
// realpathSync statt resolve: Node loest fuer import.meta.url Symlinks auf (macOS:
// /var -> /private/var), ein nur normalisierter argv[1] wuerde dann nie matchen.
// Eine Funktion, weil die Antwort schon am Dateianfang gebraucht wird (auskunftOhneTeile).
function alsCliGestartet() {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(process.argv[1]) === fileURLToPath(import.meta.url);
  } catch {
    return false; // argv[1] nicht aufloesbar -> kein CLI-Start
  }
}

/** Beantwortet --help, -h und --version und beendet den Prozess; sonst geschieht nichts. */
function auskunftOhneTeile(argv) {
  const flag = argv.find((a) => a === "--help" || a === "-h" || a === "--version");
  if (flag === undefined) return;
  process.stdout.write(flag === "--version" ? `night.mjs (claude-workflow-kit v${KIT_VERSION})\n` : HILFE);
  process.exit(0);
}

// Die Grundlagen rufen Puls, Abbruch und zweiten Versuch des Laufstands, ohne ihn zu
// importieren (Plan #1199, E16): Der Einstieg bindet sie hier an.
grundlagenAnbinden({
  pulsSchreiben,
  laufAbbrechen: laufAbbrechenMitMeldung,
  anhaltenLaeuft,
  zweiterVersuch,
  vermerkAnDieKarte,
  laufAnhalten,
});

// Die Implementierungsschleife im Teil wartend schliesst den Lauf ab, ohne den Einstieg zu
// importieren (Plan #1199, E16): Der Abschluss steht noch hier und wird hier angebunden. Ebenso die
// Vorbereitung am Ende des Laufs aus dem Teil kette (Issue #2136), der wartend selbst importiert.
wartendAnbinden({ laufAbschliessen, vorbereitungLaufen, reparaturSchleife });

// Ebenso die Kette: Sie schliesst den Lauf ab und faehrt den Reviewer-Vorflug, ohne den
// Einstieg zu importieren (Plan #1199, E16).
ketteAnbinden({ laufAbschliessen, fuehreVorflug });

// Ebenso der Prueflauf am Tag (Issue #1234, Plan #1199, E16).
tagAnbinden({ laufAbschliessen, fuehreVorflug });

if (runAsCli) await main();
