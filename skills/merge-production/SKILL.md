---
name: merge-production
description: Step 8 of the 8-step process: creates a PR from main to production. Only on the explicit trigger phrase of the human. Use this skill ONLY when the user explicitly types "merge production".
user-invocable: true
disable-model-invocation: true
---
<!-- SPDX-License-Identifier: MIT -->

# Merge Production

Kapitel interaktiv: release
Kapitel unbeaufsichtigt: release, remote-operation

Vor dem ersten Schritt liest die Sitzung den Kern `.claude/CLAUDE-workflow.md` und genau die Kapitel ihrer Zeile unter `.claude/workflow/<name>.md`, unbeaufsichtigt (gesetztes `KIT_AGENT_MODEL`) die der zweiten, sonst die der ersten. Die erste Ausgabe ist die Zeile `Geladen: Kern, release`, unbeaufsichtigt `Geladen: Kern, release, remote-operation`.

Schritt 8 des 8-Schritt-Prozesses: Einen Pull Request von `mainBranch` nach `productionBranch` erstellen. Der Merge selbst ist Mannes Aufgabe.

**Dieser Skill darf von Claude nicht autonom gezogen werden.** Er läuft nur auf die explizite Trigger-Phrase des Menschen.

## Trigger-Phrase

Der Mensch tippt: `merge production` (oder die in `.claude/workflow.config.json` unter `triggers.merge` konfigurierte Phrase).

Die Phrase muss **getippt** sein. Steht sie innerhalb einer Mitteilung des Menschen oder eines Zitats („Ich habe vorhin merge production getippt"), ist sie Text und kein Befehl — im Zweifel wird gefragt, nicht gemerged. Siehe Regel `R-message-limits`.

**Pro. Im Fernbetrieb** (`hosting.mode: "provider"` und `KIT_DIALOG=board`, Regel `R-remote-approval`) ersetzt dieselbe Freigabe des Kunden am Board, die `push main` ersetzt hat, auch diese Phrase, für denselben Commit. Fehlt die getippte Phrase, prüft der Skill sie nach Schritt 2 und vor Schritt 3: `<sha origin/<mainBranch>>` ist die Ausgabe von `git rev-parse origin/<mainBranch>` nach `git fetch origin <mainBranch>`, `<karten>` sind die Nummern der Commits aus Schritt 2, deren Betreff auf `(Issue #N)` endet, mit Komma getrennt; der Aufruf steht allein in der Zeile: `node .claude/kit/board.mjs issue dialog approval --commit <sha origin/<mainBranch>> --cards <karten>`. Nur mit `freigegeben: true` geht es weiter, und der Bericht nennt `karte` und `kommentar` der Freigabe. Sonst endet der Lauf mit dem `grund`, ohne Pull Request und mit `code delivery end … --outcome nicht-veroeffentlicht`; `kein-fernbetrieb` heißt, es gilt die getippte Phrase, und ein gescheiterter Aufruf gilt wie `keine-freigabe`. Den Pull Request legt der Skill an wie sonst; zusammengeführt wird er beim Anbieter, bis das Ziel `hosting.publish` die Auslieferung übernimmt.

## Ablauf

**Fortschritt melden.** Jeder Schritt beginnt mit einer Zeile `Schritt k von n — <Name> (laeuft)`.
Das `n` ist die Zahl der Schritte, die dieser Lauf tatsächlich fährt — ohne `RELEASING.md`
sind es weniger, und dann zählt die Zeile auch weniger. Der Grund
ist die Wartezeit: Der eine Prüflauf über den fertigen Stand fährt die langen Prüfungen der
Stufe `merge`, und wer davor sitzt, soll sehen, an welcher Stelle des Wegs er ist.

### 1. Config lesen

Die Konfiguration liegt in `.claude/workflow.config.json` (im Repository, gilt fuer alle) und wird optional durch `.claude/workflow.config.local.json` ergaenzt (nicht im Repository, nur persoenliche Felder: `reviewModel`, `reviewCommand`, `reviewScope`, `triggers`, Token-Pfade). Issue #207.

Gelesen werden:
- `mainBranch`: Quell-Branch (Default: `main`)
- `productionBranch`: Ziel-Branch (Default: `production`)

### 2. Commits zusammenfassen

```bash
git log origin/<productionBranch>..origin/<mainBranch> --oneline
```

Diese Commits kommen in den PR-Body als Änderungsübersicht.

**Der Versuch beginnt hier** (Plan #1831, E3, E4, E7). Vor Schritt 3, in der Hauptkopie:

```bash
node .claude/kit/board.mjs code delivery begin --stage merge
```

Das Kommando hält Name und Zeitpunkt der Freigabe fest und trägt ein ausstehendes Ergebnis des
Build-Diensts an den Paketen früherer Läufe nach. Die Basis der Meldung holt der Skill gleich danach,
die Ausgabe des zweiten Aufrufs ist `<sha origin/<productionBranch>>`:

```bash
git fetch origin <productionBranch>
git rev-parse origin/<productionBranch>
```

**Jeder Halt danach meldet sich** an die Karten, in der Hauptkopie — auch auf dem kurzen Weg und
wenn der PR in Schritt 10 nicht entsteht:

```bash
node .claude/kit/board.mjs code delivery end --base <sha origin/<productionBranch>> --commit <sha origin/<mainBranch>> --outcome nicht-veroeffentlicht --model "<Modell der Sitzung>"
```

`<sha origin/<mainBranch>>` ist der Stand aus Schritt 3, der veröffentlicht werden sollte; ab dem
Release-Commit in Schritt 7 steht dort dessen Hash. `<Modell der Sitzung>` ist die Modellkennung der
laufenden Sitzung, etwa `claude-opus-5-5`. Scheitert einer dieser Aufrufe, steht das als eine Zeile
im Bericht und hält nichts auf.

### 3. CI-Status prüfen (Gate — vor dem Release)

Die `buildChecks` sind ein gutes Gate, aber sie messen nur, was diese Maschine messen
kann. Die CI prüft **mehr**. Am 2026-08-13 ging v1.38.0 nach production, während ein
CI-Job rot war — die Information lag vor, sie wurde nur nie abgerufen (Issue #316).

Geprüft wird der Stand, der gleich hinausgeht:

```bash
git fetch origin <mainBranch>
git rev-parse origin/<mainBranch>
```

Der **vollständige** SHA aus `git rev-parse` geht an die Achse:

```bash
node .claude/kit/board.mjs code ci-status --commit <sha>
```

**Pro.** **Mit Build-Dienst zählen nur die Läufe der Prüfzweige** (Plan #2242, A7). Meldet
`node .claude/kit/checks.mjs plan --stage push` im Feld `"pushPruefung"` ein Objekt mit
`"ort": "buildDienst"`, fragt der Skill stattdessen:

```bash
node .claude/kit/board.mjs code ci-status --commit <sha> --check-branches
```

Das Urteil über diesen Stand fiel auf dem Prüfzweig, bevor er auf `<mainBranch>` kam. Die
Messung der Codeanalyse auf `<mainBranch>` nach `push main` bleibt als Verlauf und hält nicht
an. Nach dem Vorab-Halt und dem Rückkehrpunkt unten entscheidet der Skill, noch vor dem
Worktree, ob er den Abschnitt „Der kurze Weg“ geht. In Community und ohne Build-Dienst
entfällt der Absatz.

**Gemessen wird `origin/<mainBranch>`, nicht der lokale Stand.** Bis Issue #929 stoppte der
Skill, wenn `git rev-parse HEAD` davon abwich. Die Regel ist entfallen, weil der Release
seit #929 in einem eigenen Worktree auf `origin/<mainBranch>` entsteht: Der Haupt-Tree wird
gar nicht mehr gemessen, und ein lokaler, noch nicht gepushter Commit geht darum auch nicht
mit hinaus. Die CI urteilt weiter über genau den Stand, der veröffentlicht wird.

Das Ergebnis entscheidet:

- **`rot`: kein PR.** Der Skill nennt die roten Jobs mit Namen und endet. Dieselbe Härte wie beim buildChecks-Gate — ein Release ist der teuerste Zeitpunkt für eine Warnung, die man überliest. **Exit-Code 1 der Achse wird wie `rot` behandelt**, denn ein Adapterfehler darf kein Freifahrtschein sein. Den Halt meldet er mit `--outcome nicht-veroeffentlicht` wie in Schritt 2.
- **`laeuft`:** Der Skill nennt die laufenden Jobs und fragt genau einmal: `CI läuft noch. PR trotzdem erstellen? (ja/nein)`. Nur die Antwort `ja` fährt fort; jede andere Antwort endet ohne PR. `merge production` läuft nur auf die getippte Phrase und damit nie unbeaufsichtigt, die Rückfrage ist hier also unproblematisch.
- **`keine`:** Der Lauf fährt unverändert weiter — ein Projekt ohne CI ist nicht releaseunfähig.

**Warum das Gate hier steht und nicht nach dem Release-Push:** Der Lauf zum eben
gepushten `chore: vX.Y.Z` ist Sekunden später nie fertig — das Gate lieferte dann im
Regelfall `laeuft` und fragte jedes Mal. Und ein Stopp bei `rot` ließe den Versionsbump
auf `origin/<mainBranch>` zurück, während das Bump-Kommando nicht idempotent ist und der
nächste Anlauf erneut bumpte. Der Stand von `push main` trägt zudem die eigentliche
Änderung; der Release-Commit nur Stempel und Changelog.

**Vorab-Halt: erst `push main` (Issue #1000).** Es gibt nie ein `merge production` ohne
vorheriges `push main`. Bevor der Worktree entsteht, prüft der Skill, ob das lokale
`<mainBranch>` Commits trägt, die nicht auf `origin/<mainBranch>` liegen:

```bash
git log origin/<mainBranch>..<mainBranch> --oneline
```

Ist die Ausgabe nicht leer, endet der Skill hier — kein Worktree, kein Prüflauf, kein PR —
mit der Meldung:

> Erst `push main` — dieser Stand ist noch nicht veröffentlicht und nicht geprüft.

Der Halt ist die Voraussetzung für den verkürzten Prüflauf in Schritt 6: Weil der Stand bis
`origin/<mainBranch>` beim `push main` vollständig geprüft wurde, prüft die Freigabe nur
noch, was dort nicht geprüft wurde. Nachgewiesen wird das am Git-Stand, nicht an einer
zweiten Buchführung.

**Pro.** **Kein Release ohne Rückkehrpunkt** (Plan #2038, A4, E8; Kriterium 2 der fachlichen
Quelle #2004). In Community entfällt dieser Absatz. Ebenfalls vor dem Worktree:

```bash
node .claude/kit/board.mjs release check-return-point
```

Das Kommando prüft die laufende Version: Ihr Tag `v<version>` liegt auf dem Server, und die
`RELEASING.md` des ausgelieferten Stands trägt den Abschnitt `## rollback production`. Gehandelt
wird nach dem Feld `halt`:

- **`halt: true`** — der Skill endet hier: kein Worktree, kein Prüflauf, kein PR. Er gibt das Feld
  `meldung` wörtlich aus: oben der Teil für den PO, darunter unter „Einzelheiten für den
  Support“ je Eintrag in `fehlt` dessen `text`. Bei `grund` `tag` ist das das Tag-Kommando aus
  Schritt 9 für die laufende Version; `<commit>` ist ihr Commit `chore: v<version>` auf
  `origin/<productionBranch>`. Bei `grund` `abschnitt` nennt der Text den fehlenden Abschnitt
  `## rollback production` in `RELEASING.md`, der ausgeliefert sein muss. Ist alles
  nachgeholt, startet der Mensch `merge production` neu.
- **`halt: false`** — der Lauf fährt fort. Das gilt auch, wenn `runsInstance` in
  `.claude/workflow.config.json` auf `false` steht: Das Projekt betreibt keine laufende
  Instanz, es gibt nichts, wohin es zurückkehren müsste, und das Kommando meldet keinen Halt.

Exit-Code 1 des Kommandos wird wie `halt: true` behandelt und mit seiner Ausgabe gemeldet;
ein Fehler beim Prüfen ist kein Rückkehrpunkt.

### 4. Worktree auf `origin/<mainBranch>` anlegen

> `Schritt 4 von 12 — Worktree (laeuft)`

**Alles, was dieser Lauf erzeugt, prüft, committet und pusht, entsteht in einem eigenen
Worktree — nicht im Haupt-Working-Tree.** Dort kann gleichzeitig die Umsetzungsstufe des
Runners bauen (Variante B). Am 2026-09-25 riss genau das in kanban-kit zweimal
dieselbe Kette ab: Der Runner fand die Release-Dateien als unkommittierte Reste und stoppte
hart. Dazu kommt, dass fremde, halbfertige Dateien im Haupt-Tree — etwa ein noch roter
TDD-Test — den Release-Prüflauf verfälschen würden.

```bash
node .claude/kit/worktree.mjs create --prefix release --ref origin/<mainBranch>
```

**Der Ref ist `origin/<mainBranch>`, nicht das lokale `HEAD`:** Veröffentlicht wird, was
gepusht ist. Ein lokaler Commit, den niemand gepusht hat, darf nicht über den Release-Push
mit hinausgehen. Deshalb entfällt in Schritt 3 auch die alte Stopp-Regel — es gibt nichts
mehr abzugleichen. Kein Rebase: Der Worktree steht schon auf dem veröffentlichten Stand.

Das Kommando räumt liegengebliebene Release-Worktrees ab, spiegelt `.claude/` hinein
(Kit-Kopie, Config, Token) und gibt den Pfad als JSON aus. Die Worktrees des Runners
(`kette`, `pruefung`) bleiben unberührt.

**Alle Kommandos der Schritte 5 bis 9 laufen in diesem Worktree — ohne `cd`.** Claude Code
setzt das Arbeitsverzeichnis außerhalb der erlaubten Verzeichnisse nach jedem Aufruf zurück,
und ein zusammengesetzter Aufruf mit vorangestelltem `cd` fällt nicht mehr unter
`sandbox.excludedCommands` — der Prüflauf liefe in der Sandbox (Issue #1372). Darum nennt
jeder Aufruf den Worktree selbst und steht allein: git als `git -C <pfad> …`, der Prüflauf
als `checks.mjs run --in <pfad> …`, jedes andere Kommando, etwa aus
`RELEASING.md`, als `node .claude/kit/worktree.mjs in <pfad> -- <kommando> [argumente]`.
Ein Commit im falschen Baum ist genau der Fehler, den dieser Schritt beseitigt; mit `-C`
und `--in` steht der Baum in jedem Aufruf.

**Abhängigkeiten im frischen Worktree.** Er trägt nur, was versioniert ist, plus das
gespiegelte `.claude/`. Braucht ein Pflichtcheck Abhängigkeiten **im Projektverzeichnis**
(`node_modules`, `.venv`, `vendor/`), fehlen sie dort. Ist `installCommand` in der Config
gesetzt, stellt `worktree.mjs create` sie bereits selbst her — das Feld nennt das
Installationskommando des Projekts (`npm ci`, `uv sync`, …), und ein roter Lauf baut den
Worktree wieder ab. Ohne gesetztes Feld bleibt es am Aufrufer: Dann werden sie vor dem
Prüflauf von Hand angelegt. **Nicht** aus der
Hauptkopie herüberkopieren oder verlinken: Ein geteiltes Bauverzeichnis ist genau die
Vermischung, die dieser Weg beendet — im Vorfall teilten sich zwei `mvn verify` dasselbe
`target/`. Caches **außerhalb** des Projektverzeichnisses (`~/.m2`, npm-Cache) gelten
weiter und brauchen nichts. Lässt sich die Installation nicht herstellen, endet der Lauf
**ohne Commit, ohne Push und ohne PR** mit diesem Grund: Ein Check, der an fehlenden
Abhängigkeiten scheitert, wird nie als grüner Lauf gemeldet und nie ausgelassen.

### 5. Release-Dateien erzeugen (falls `RELEASING.md` existiert)

> `Schritt 5 von 12 — Release-Dateien erzeugen (laeuft)`

Prüfe, ob im Repo-Root eine `RELEASING.md` liegt.
- **Ja:** Führe die dort unter dem Merge-Trigger (`merge production`) beschriebenen
  Schritte aus — **bis zum ersten festschreibenden Schritt**, also typischerweise Bump,
  Stempel und Changelog. Nicht committen: Das kommt aus Schritt 7. Jeder Schritt läuft im
  Worktree über `node .claude/kit/worktree.mjs in <pfad> -- <kommando>`.
- **Nein:** Nichts weiter tun — direkt weiter zu Schritt 6.

**Fremde `RELEASING.md`.** Die Grenze ist der erste Schritt, der festschreibt oder
veröffentlicht (`git commit`, `git push`, `git tag`, ein Release-Kommando). Alles davor
fährt der Skill; ab dort übernimmt er. Stehen **hinter** dem ersten festschreibenden
Schritt noch weitere Schritte, führt der Skill sie nach seinem Commit aus und sagt das im
Abschlussbericht.

**Reihenfolge der Schritte.** Der Skill fährt die Schritte in der Reihenfolge der
`RELEASING.md`. Im Kit-Repo heißt das: `changelog.mjs --marke` vor `sync-blobs.mjs`, weil
`sync-blobs.mjs` die fertige `CHANGELOG.md` als Blob in den Installer bettet.

Der Skill selbst kennt keine projektspezifische Versions- oder Changelog-Logik; diese
lebt ausschließlich in der `RELEASING.md` des jeweiligen Repos. Ein Tag entsteht hier
**nicht** — siehe Schritt 9.

**Das Nachholen vor der Auslieferung** (Issue #2116, Plan #2102, A7). Vor Schritt 6 fragt der
Skill die Strenge ab:

```bash
node .claude/kit/board.mjs config strictness
```

Steht im Feld `vorgaben` der Ausgabe `auslieferungNachholen` auf `true` (die Vorgabe von
`light`), hat `push main` weder den vollen Umfang noch die Sicherheitsprüfung gefahren, und der
Vorab-Halt vor Schritt 4 deckt das nicht. Dann holt der Skill beides hier nach, im Worktree und
gegen die letzte Auslieferung. Erst deren Stand, `<auslieferung>` ist die Ausgabe des zweiten
Aufrufs:

```bash
git fetch origin <productionBranch>
git -C <pfad> merge-base HEAD origin/<productionBranch>
```

Der volle Prüflauf mit Mutationstest:

```bash
node .claude/kit/checks.mjs run --in <pfad> --stage push --catch-up --since <auslieferung>
```

Ein roter Lauf hält an wie der Prüflauf in Schritt 6: kein Commit, kein Push, kein PR, weiter mit
Schritt 8. Die Zeilen `Verursacher (<cmd>): …` gehen unverändert in den Bericht. Der
Mutationstest berichtet wie in `normal` und hält nicht an.

Nach dem grünen Lauf die Sicherheitsprüfung nach `.claude/skills/push-main/sicherheit.md`, über
den Diff seit der letzten Auslieferung: Wo die Datei `<anker>` und
`git -C <pfad> merge-base HEAD origin/<mainBranch>` nennt, gilt hier `<auslieferung>`. Sie hält
wie in `normal`, die Schritte der Datei gelten hier so: „weiter mit Schritt 6“ heißt weiter mit
Schritt 6 dieses Skills; „kein Commit, kein Push, weiter mit Schritt 8“ heißt kein Commit, kein
Push, kein PR, weiter mit Schritt 8; was die Datei Schritt 9 zuweist, nennt Schritt 12. Das
Review je offenem Hotfix gehört zu `push main` und läuft hier nicht.

Steht `auslieferungNachholen` auf `false` oder scheitert die Abfrage, entfällt der Absatz. Ein
Hotfix (`/hotfix-production`) prüft davon unberührt wie bisher.

### 6. Der eine Prüflauf (Gate — vor Commit, Push und PR)

> `Schritt 6 von 12 — Prueflauf (laeuft)`

**Vor dem einen Commit dieses Wegs steht der eine Prüflauf.** Der Nachweis gehört zum
Commit: Bump, Stempel und Changelog erzeugen Dateien, die kein früherer Lauf gesehen haben
kann, und ohne Nachweis für genau diesen Stand weist das Commit-Gate sie ab. Bis v1.53
stand vor **jedem** Commit dieses Wegs ein eigener Lauf — es gab zwei. Jetzt gibt es einen
Commit und darum einen Lauf.

Der Lauf misst mit `--in` im Worktree (Issue #1372):

```bash
node .claude/kit/checks.mjs run --in <pfad> --stage merge --retry --since "$(git -C <pfad> merge-base HEAD origin/<mainBranch>)"
```

**Dieser Skill fährt die Freigabestufe, und sie prüft nur, was `push main` nicht geprüft
hat** (Issue #1000). Der Stand bis zum Anker ist beim unmittelbar vorangehenden `push main`
vollständig geprüft worden — dafür steht der Vorab-Halt vor Schritt 4. Neu sind nur die
Release-Dateien aus Schritt 5 (Bump, Stempel, Changelog). Darum laufen:

- die Prüfungen mit `stufe: "merge"` — immer, sie laufen nur hier;
- die Prüfungen der Paketstufe **nach Bereichen über die Dateien seit dem Anker**, wie beim
  Abschluss einer Karte: Eine Datei ohne Bereich fährt jede Prüfung der Paketstufe;
- die Prüfungen mit `stufe: "push"` **nicht** — sie stehen unter `ausgelassen` mit dem Grund
  `Stufe push, geprueft beim push main`.

Keine Pflichtprüfung entfällt dadurch aus dem Gesamtprozess: Jede läuft einmal vor der
Freigabe, Paket- und Push-Stufe beim `push main`, die Merge-Stufe hier.

**Der Anker ist der Batch, nicht `HEAD`.** Ohne `--since` nimmt `planen` in
`kit/checks.mjs` `HEAD` als Basis; ist seit `HEAD` nichts geändert, liefen nur noch die
Merge-Prüfungen, und die Release-Dateien bekämen keine Paketprüfung.

Ein roter Lauf hält an: kein Commit, kein Push, kein PR. Der Bump aus Schritt 5 bleibt im
Worktree stehen, und der Worktree wird trotzdem **abgebaut** (Schritt 8) — der Bump ist seit
Issue #656 idempotent, ein neuer Anlauf erzeugt ihn wieder.

**`--retry`: eine rote Prüfung einmal auf demselben Stand** (Plan #1395, E2). Ist sie
bei der Wiederholung grün, gilt sie als bestanden und hat gewackelt; der Berichtsblock
trägt unter ihrer Zeile `gelaufen:` die Zeile `Gewackelt: <cmd> → erst rot, dann gruen`.

**Nach einem Wackler hält der Skill vor dem Commit an** (Plan #1395, E13) — der Commit in
Schritt 7 pusht schon auf `<mainBranch>`, „vor dem Pull Request“ heißt hier also vor dem
Commit. Unmittelbar nach dem grünen Lauf liest er den Block `Fuer den Abschlussbericht:`
**dieses** Laufs. Auslöser ist allein eine Zeile `Gewackelt:` ohne den Zusatz
`(früherer Lauf vom …)` — sie steht für das Feld `gewackelt` an einem Eintrag in
`laufen[]` dieses Laufs. Nie ausgelöst wird der Halt durch `gewackeltKarte` oder eine
vorige Zusammenfassung. Dann, in dieser Reihenfolge:

1. Die gewackelten Prüfungen mit Namen nennen, die `Gewackelt:`-Zeilen unverändert.
2. Die Reparaturkandidaten holen und nennen (Plan #1395, E15):

   ```bash
   node .claude/kit/board.mjs pro run effectiveness -- candidates
   ```

   Es liest `.claude/wirksamkeit.json` der Hauptkopie und gibt je Kandidat eine Zeile
   `Reparaturkandidat: <cmd> — <n> Wackler im Zeitfenster` aus; leere Ausgabe heißt kein
   Kandidat.
3. Wörtlich fragen: „Trotzdem fortfahren? (ja/nein)“ Nur `ja` fährt fort mit Schritt 7.
   Alles andere endet wie ein roter Lauf: kein Commit, kein Push, kein PR, weiter mit
   Schritt 8, der Worktree wird abgebaut.

`checks.mjs run` endet in diesem Fall mit Exitcode 0.

**Ohne Wackler** ruft der Skill `pro run effectiveness -- candidates` ebenfalls, an
derselben Stelle: Reparaturkandidaten ohne Wackler werden genannt, halten aber nicht an.

**Wirksamkeit nicht installiert.** Der Skill ruft die Wirksamkeit nur über
`node .claude/kit/board.mjs pro run effectiveness -- …` (Plan #1853, E2; Plan #2008, E3).
Fehlt sie, gibt das Kommando allein die Zeile `<Auswertung>: nicht installiert` aus und endet
mit 0. Der Skill zeigt sie unverändert, und der Schritt läuft weiter, ohne Fehler — eine Zeile
je Schritt und Auswertung, Reparaturkandidaten gibt es dann keine, und die Rückfrage nach
einem Wackler steht ohne sie. Die weiteren Aufrufe derselben Auswertung in diesem Schritt
entfallen; ein Schritt ist hier der ganze Durchlauf von `/merge-production`.

### 7. Der eine Commit

> `Schritt 7 von 12 — Commit (laeuft)`

**Im Worktree** — jedes git-Kommando mit `-C <pfad>`, siehe Schritt 4.

```bash
git -C <pfad> add <die Dateien aus Schritt 5>
git -C <pfad> commit -m "chore: vX.Y.Z"
```

Der Commit geht auf den Stand von `origin/<mainBranch>`, damit die Dateien im PR nach
`production` enthalten sind, und entsteht nur bei tatsächlichem staged Diff. Hat Schritt 5
nichts erzeugt, gibt es keinen Release-Commit — das gehört in den Abschlussbericht und
bedeutet, dass Schritt 9 nichts zu taggen hat.

**Merke dir den Hash dieses Commits.** Schritt 9 braucht ihn, und er ist danach nicht mehr
sicher rekonstruierbar — vor allem nicht nach dem Abbau des Worktrees:

```bash
git -C <pfad> rev-parse --short HEAD
```

**Die Nachweiszeile.** Nenne im Abschlussbericht zu diesem Commit den Hash, das Ergebnis
des deckenden Laufs aus Schritt 6 und dessen `zeitpunkt` aus der Prüf-Zusammenfassung
(`.claude/checks-summary.json`, Issue #655) — der Zeitpunkt sagt, ob der Nachweis zu
diesem Stand gehört oder von einem früheren Lauf stammt. Gelesen wird die Zusammenfassung
des **Worktrees**; dort lief die Prüfung.

Danach pushen — der Worktree steht auf einem losgelösten `HEAD`:

```bash
git -C <pfad> push origin HEAD:<mainBranch>
```

**Kein `--force`.** Der Worktree setzte auf `origin/<mainBranch>` auf, der Push ist damit
ein Fast-Forward. Wird er abgewiesen, ist `origin` zwischenzeitlich weitergelaufen — dann
endet der Lauf ohne PR mit dieser Meldung, und der Mensch entscheidet.

**Bei `pushCheck` im Build-Dienst geht der Push nicht direkt auf `<mainBranch>`**
(Plan #1405, A11). Hat das Projekt den Schutz eingerichtet, weist der Code-Host einen
Commit ab, der die Pflichtprüfungen nicht trägt — und der Release-Commit trägt sie noch
nicht. Den Wert liest der Skill wie /push-main aus dem Feld `"pushPruefung"` der Ausgabe von
`node .claude/kit/checks.mjs plan --stage push`. Meldet es ein Objekt mit
`"ort": "buildDienst"`, pusht der Skill `HEAD` über den Prüfzweig-Ablauf aus /push-main,
Abschnitt „Weg über den Build-Dienst“, Schritt 7 auf diesem Weg: erst auf den Prüfzweig
`<zweig>`, warten auf den Build-Dienst, `<mainBranch>` nur bei Grün. Der Ablauf steht nur
dort und wird hier nicht wiederholt. Jedes Ende dieses Ablaufs ohne Push auf
`<mainBranch>` — Rot, Fristablauf, abgewiesener Push — endet hier ohne PR, weiter mit
Schritt 8. Ohne `pushCheck` im Build-Dienst bleibt es beim direkten Push oben.

**Keine eigene Meldung für diesen Push** (Plan #1831, E11).
Der Push des Release-Commits wird nicht zusätzlich als Übertragung gemeldet, auf keinem der beiden
Wege: Der Release-Commit trägt kein `(Issue #N)`, und mehr geht hier nicht hinaus. Die Meldung aus
dem Weg über den Build-Dienst von /push-main entfällt darum.

### 8. Rückweg, Nachziehen, Worktree abbauen

> `Schritt 8 von 12 — Rueckweg und Abbau (laeuft)`

Die drei Schritte laufen **immer**, auch nach einem roten Prüflauf oder einem abgewiesenen
Push — ein liegengebliebener Worktree ist genau der Rest, den dieser Weg beseitigt.

**Auf dem Weg über den Build-Dienst** löscht der Skill vorher den Prüfzweig, sobald er
gepusht wurde — auch nach Rot, Fristablauf oder abgewiesenem Push:

```bash
git -C <pfad> push origin --delete <zweig>
```

Scheitert das Löschen, steht es in einer Zeile im Bericht und hält den Abbau nicht auf.

```bash
node .claude/kit/worktree.mjs return <pfad>
node .claude/kit/worktree.mjs catch-up-check
node .claude/kit/worktree.mjs remove <pfad>
```

`return` ersetzt `.claude/checks-summary.json` der Hauptkopie durch die des Worktrees (sie
bezeugt den frisch gemessenen Stand) und hängt Ausführungsprotokoll
(`.claude/ausfuehrungen.tsv`) und Befunde (`.claude/befunde.tsv`) an.

`catch-up-check` entscheidet über das lokale `<mainBranch>`, das nach dem Push aus dem
Worktree hinter `origin` zurückliegt:

- **`nachziehen: true`** — in der Hauptkopie `git fetch origin <mainBranch>` und
  `git rebase origin/<mainBranch>`.
- **`nachziehen: false`** — **nicht** nachziehen. Der Skill nennt den `grund` und gibt die
  beiden Kommandos als kopierbare Zeile aus. Ein Rebase unter einer laufenden Umsetzung
  verschöbe ihr den Boden, und in einem schmutzigen Baum hielte er ohnehin an.

Der Pfad des Worktrees, sein Abbau und der Ausgang des Nachziehens gehören in den
Abschlussbericht — ebenso, dass der Haupt-Working-Tree unberührt geblieben ist.

### 9. Tag-Kommando ausgeben — der Tag wird nicht gesetzt

> `Schritt 9 von 12 — Tag-Kommando (laeuft)`

**Der Skill setzt und pusht keinen Tag.** Ein Tag markiert ein Release, und
Releases setzt der Mensch — dieselbe Linie wie bei den drei Stop-Punkten.

Was der Skill liefert, ist die **fertige, kopierbare Kommandozeile**, in einem
eigenen Code-Block am Ende des Laufs:

```
git tag -a vX.Y.Z <hash> -m "Release vX.Y.Z" && git push origin vX.Y.Z
```

`<hash>` ist der `chore: vX.Y.Z`-Commit aus Schritt 7 — der Skill kennt ihn, weil
er ihn selbst erzeugt hat. **Nicht `HEAD` einsetzen und nicht raten:** Nach dem
Release-Commit können weitere Commits folgen, und der Tag zeigt dann auf den
falschen Stand.

Der Tag zeigt auf den Release-Commit auf `mainBranch` — nicht auf den
Merge-Commit in `productionBranch`.

Der Grund für die Kommandozeile statt einer Bitte: Wer nach jedem Release Hash
und Syntax selbst zusammensuchen muss, lässt es irgendwann bleiben. Genau das ist
sechsmal in Folge passiert (Issue #244).

Hat Schritt 7 keinen Release-Commit erzeugt — keine `RELEASING.md`, kein Bump —,
gibt es nichts zu taggen. Das gehört **in den Abschlussbericht**, nicht in ein
stilles Überspringen.

**Beim `push main`-Trigger entsteht kein Tag.** Dort entstehen interne
Patch-Stände, die niemand veröffentlicht; ein Tag je Patch wäre Lärm.

### 10. PR bzw. MR erstellen

> `Schritt 10 von 12 — PR erstellen (laeuft)`

```bash
node .claude/kit/board.mjs code pr \
  --from <mainBranch> \
  --to <productionBranch> \
  --title "Release: <mainBranch> -> <productionBranch> (<DATUM>)"
```

Der Adapter erstellt den PR/MR provider-unabhaengig. Bei `codeHost: local` gibt er einen gefuehrten Merge-Dialog aus.

**Die Veröffentlichung an die Karten melden** (Plan #1831, E7). Sobald der PR steht, in der
Hauptkopie:

```bash
node .claude/kit/board.mjs code delivery end --base <sha origin/<productionBranch>> --commit <sha Release-Commit> --pr <url> --outcome pr-angelegt --model "<Modell der Sitzung>"
```

`<sha Release-Commit>` ist der Hash aus Schritt 7, ohne Release-Commit `<sha origin/<mainBranch>>`.
Liefert der Adapter keine URL (`codeHost: local`), entfällt `--pr`.

### 11. GitHub-Release-Kommando ausgeben — erst nach dem Tag ausführbar

Am Ende dieses Laufs existiert der Tag **noch nicht**: Schritt 9 hat nur die
Kommandozeile ausgegeben, gesetzt hat ihn niemand. Ein Release kann in diesem
Lauf deshalb nicht entstehen — das ist keine Ausnahme, sondern der Normalfall.

Bei `codeHost: github` gibt der Skill das zweite Kommando gleich mit aus, im
selben Block wie das Tag-Kommando, damit beides in einem Rutsch ausführbar ist:

```
gh release create vX.Y.Z --title vX.Y.Z --notes-file <pfad-zum-changelog-abschnitt>
```

Der Notes-Body ist der neue Abschnitt aus `CHANGELOG.md` (falls die
`RELEASING.md`-Schritte einen erzeugt haben), samt seinem Abschnitt
`### Was du noch tun musst` und, wenn vorhanden, `### Umbenannt`; ohne
Changelog-Datei die Commit-Liste aus Schritt 2 als Notes.

Bei `codeHost` ungleich `github` (z. B. `gitlab`, `local`) entfällt das
Release-Kommando. Das gehört **in den Abschlussbericht** — dass ein Schritt nicht
greift, muss man lesen können, sonst sieht ein Lauf ohne Release aus wie ein Lauf
mit Release.

### 12. PR/MR-URL und die beiden Kommandos zurückgeben

Die Rückmeldung beginnt mit einem Satz für den PO, in der Sprache des Projekts und ohne Entwicklerbegriffe: nach dem PR „Die neue Version ist vorbereitet, aber noch nicht veröffentlicht. Sie wird veröffentlicht, sobald die Übernahme unter der Adresse unten freigegeben ist.“; endet der Lauf ohne PR (rote Prüfung, Abbruch), „Es wurde nichts veröffentlicht.“ mit genau einer Aussage: Das Kit versucht es selbst, er muss entscheiden, oder er braucht den Support. Die Angaben unten folgen darunter.

Gib die URL aus dem Adapter-Output aus, gefolgt von den Kommandos aus Schritt 9
und 11 in **einem** Code-Block. Der Merge ist Mannes Aufgabe — Claude merged nicht,
und den Tag setzt er ebenfalls selbst.

Davor nennt die Rückmeldung jede `Gewackelt:`-Zeile des Prüflaufs unverändert samt der
Antwort des Menschen auf die Rückfrage. Ohne sie und ohne Reparaturkandidaten entfällt der
Absatz.

Dazu nennt sie jede Zeile `Reparaturkandidat:` aus
`pro run effectiveness -- candidates` (Schritt 6).

Sie nennt die Strenge in der Zeile `zeile` aus `config strictness` (vor Schritt 6). Lief das
Nachholen vor der Auslieferung, nennt sie den Block `Fuer den Abschlussbericht:` dieses Laufs
unverändert, das `ergebnis` der Sicherheitsprüfung mit ihren Karten und Befunden WICHTIG und
HINWEIS, und nach einem `ja` auf ihren Ausfall „ohne Sicherheitsprüfung ausgeliefert“ mit dem
Grund.

> "PR/MR erstellt: <URL>. Der Merge nach production liegt bei dir.
> Nach dem Merge der Tag:"
>
> ```
> git tag -a vX.Y.Z <hash> -m "Release vX.Y.Z" && git push origin vX.Y.Z
> gh release create vX.Y.Z --title vX.Y.Z --notes-file <pfad>
> ```

**Schlusszeile.** Ist `nichtGemeldet` in der Ausgabe von `code delivery begin` oder `end` nicht leer, endet die Rückmeldung mit der Zeile `Nicht gemeldet: #<a>, #<b>`. Diese Karten tragen die Meldung nicht; am Ausgang des Laufs ändert das nichts.

## Der kurze Weg

**Pro.** In Community entfällt dieser Abschnitt (Plan #2242, A11). Nach einem grünen
`push main` prüft der Build-Dienst denselben Stand nicht noch einmal, wenn nur die
Release-Änderungen dazukommen (Plan #2242, A8 bis A10). Der Skill entscheidet das nach den
Schritten 1 bis 3, vor dem Worktree, mit einem Aufruf:

```bash
node .claude/kit/checks.mjs release-only --decide --json
```

Das Kommando prüft die Bedingungen in fester Reihenfolge: Pro, `pushCheck.location` ist
`buildDienst`, `release.publishCommands` ist gesetzt, `origin/<mainBranch>` ist grün nach den
Läufen der Prüfzweige (`code ci-status --check-branches`, wie in Schritt 3), `auslieferungNachholen`
aus `config strictness` ist `false`, und der Merge-Stand von `origin/<productionBranch>` und
`origin/<mainBranch>` hat den Baum von `origin/<mainBranch>`.

- **`kurzweg: false`** — der Skill gibt den `grund` unverändert in einer Zeile aus und geht den
  Weg oben ab Schritt 4 (A9). Exit-Code 1 ohne lesbares JSON zählt ebenso; dann ist die
  Ausgabe des Kommandos der Grund.
- **`kurzweg: true`** — der Skill gibt aus `gestuetztAuf` diese Zeile aus (Kriterium 4 der
  fachlichen Quelle #2239):

```
Gestützt auf: <commit> (<zeitpunkt>) <adresse>
```

Danach fährt er diese Schritte statt der Schritte 4 bis 7 oben. Die Fortschrittszeile zählt
sie mit; `n` ist die Zahl der Schritte dieses Wegs.

1. **Worktree** wie in Schritt 4. Die Basis `<basis>` ist der volle SHA von
   `origin/<mainBranch>` aus Schritt 3; auf ihm steht der Worktree.
2. **Stufe.** Das Argument von `merge production` gibt sie an: `--major` heißt `major`,
   `--minor` oder kein Argument heißt `minor`. Jedes andere Argument endet ohne Worktree mit
   seinem Namen.
3. **Release-Schritte.** Jeder Befehl aus `release.publishCommands` in
   `.claude/workflow.config.json` läuft in seiner Reihenfolge über
   `node .claude/kit/worktree.mjs in <pfad> -- <befehl>`, mit `<stage>` gleich `<stufe>`.
   `<version>` ist die Ausgabe des ersten Befehls; sie ist `X.Y.Z` in den Schritten unten.
   Die Liste unter dem Merge-Trigger in `RELEASING.md` fährt dieser Weg nicht.
4. **Der Beleg.** Er wiederholt die Release-Schritte auf `<basis>` und vergleicht den Baum
   mit dem Worktree, danach laufen die Prüfungen mit `stage: merge`:

   ```bash
   node .claude/kit/checks.mjs run --in <pfad> --release-only --release-stage <stufe> --retry --since <basis>
   ```

   Ein roter Lauf hält an wie in Schritt 6: kein Commit, kein Push, kein PR, weiter mit
   Schritt 8; die abweichenden Dateien stehen im Grund. Nach einem Wackler gelten die
   Rückfrage und die Reparaturkandidaten aus Schritt 6 unverändert. Das Nachholen vor der
   Auslieferung entfällt, denn `auslieferungNachholen` ist hier `false`, und eine eigene
   Sicherheitsprüfung fährt der Weg nicht: Das Urteil des geprüften Stands gilt, weil
   Release-Änderungen keinen Code bringen, den sie beurteilt (A10).
5. **Der eine Commit.** Er trägt die beiden Zeilen, aus denen der Build-Dienst den Beleg
   wiederholt:

   ```bash
   git -C <pfad> add -A
   git -C <pfad> commit -m "chore: vX.Y.Z" -m "Release-Stufe: <stufe>" -m "Release-Version: X.Y.Z"
   ```

   `add -A` stellt genau den Baum bereit, den der Beleg verglichen hat. Den Hash merkt sich
   der Skill wie in Schritt 7, und die Nachweiszeile nennt diesen Lauf.
6. **Push** über den Prüfzweig wie in Schritt 7: Der Weg über den Build-Dienst gilt hier
   immer. Am Release-Commit fährt der Build-Dienst nur den Kurzweg, den Beleg über
   dem grünen Eltern-Commit, und am Änderungsvorschlag nur den Vergleich der Bäume.

Ab Schritt 8 geht der Lauf weiter wie oben: Rückweg und Abbau, Tag-Kommando, PR,
Release-Kommando, Rückmeldung. Die Rückmeldung nennt zusätzlich die Zeile `Gestützt auf:`.

## Was dieser Skill nicht tut

- Kein direkter Push auf `production`
- Kein Merge des PR — das macht der Mensch
- Kein automatischer PR nach Push oder nach grünem Review
- Kein Force-Merge oder Bypass von Branch-Protection-Regeln
- **Kein PR bei roter CI** — und ein Exit-Code 1 der Achse `code ci-status` zählt
  wie `rot` (Schritt 3)
- **Kein Commit, kein Push und kein PR bei rotem Prüflauf** (Schritt 6), bei rotem Nachholen
  oder einem Befund KRITISCH der nachgeholten Sicherheitsprüfung (vor Schritt 6)
- Kein Erzeugen, Prüfen oder Committen im Haupt-Working-Tree — das läuft ausschließlich im
  Worktree aus Schritt 4, und der setzt auf `origin/<mainBranch>` auf: Ein lokaler, nicht
  gepushter Commit geht mit diesem Release nicht hinaus
- **Kein Release über einen unveröffentlichten Stand** — trägt das lokale `<mainBranch>`
  Commits, die nicht auf `origin/<mainBranch>` liegen, endet der Skill vor dem Worktree
  (Vorab-Halt, Schritt 3)
- Kein zurückgelassener Worktree, auch nicht nach einem roten Lauf (Schritt 8)
- Kein Rebase des lokalen `<mainBranch>`, während eine Sperre des Runners liegt oder
  der Haupt-Tree schmutzig ist (Schritt 8)
- Kein zweiter Commit und kein `--amend` auf diesem Weg
- **Kein Setzen und kein Pushen von Tags** — der Skill gibt nur die Kommandozeile
  aus, den Tag setzt der Mensch (Schritt 9)
- Kein Force-Push von Tags, kein Überschreiben bestehender Tags
