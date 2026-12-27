<!-- SPDX-License-Identifier: MIT -->

## Worktree anlegen und zusammenführen

**Zu Schritt 3.**

**Alles, was dieser Lauf erzeugt, prüft, committet und pusht, entsteht in einem eigenen
Worktree — nicht im Haupt-Working-Tree.** Dort kann gleichzeitig die Umsetzungsstufe des
Runners bauen (Variante B). Am 2026-09-25 riss genau das in kanban-kit zweimal
dieselbe Kette ab: Der Runner fand die Release-Dateien als unkommittierte Reste und stoppte
hart. Dazu kommt, dass fremde, halbfertige Dateien im Haupt-Tree — etwa ein noch roter
TDD-Test — den Release-Prüflauf verfälschen würden.

Zuerst holt die **Hauptkopie** den veröffentlichten Stand und fragt, ob eine Vorbereitung
des Runners übernommen werden darf — in dieser Reihenfolge:

```bash
node .claude/kit/worktree.mjs fetch
node .claude/kit/worktree.mjs check-preparation
```

Das Kommando holt selbst nichts; es vergleicht die Datei `.claude/push-vorbereitung.json`
mit dem eben geholten Stand (Plan #1243, E10). Die Vorbereitung gehört zu Pro; dort
tritt die Prüfung je Karte an ihre Stelle (Plan #3905, E10). In Pro übernimmt der volle Weg eine gültige
Vorbereitung (`uebernehmen: true`), mit Build-Dienst also `/push-main full`; der Weg über `publish-state`
erreicht diesen Schritt nicht. In Community meldet `check-preparation` keine Vorbereitung, und der
Worktree entsteht auf dem lokalen `<mainBranch>` wie bei `uebernehmen: false`.

**Die Netz-Schritte des Kits** (Plan #2579, E8). Holen und Übertragen gehen in `push main` über
eigene Schritte des Kits: `worktree.mjs fetch` holt `<mainBranch>` in die Hauptkopie,
`worktree.mjs push … --to main|check-branch|full-check-branch` überträgt nach `<mainBranch>`, auf den
eigenen Prüfzweig der Prüfung je Karte oder auf den Prüfzweig `pushCheck.branch` des vollen Laufs
(Issue #2754), `worktree.mjs push --delete check-branch|full-check-branch --lease <sha>` löscht ihn
nur, solange er auf `<sha>` steht. Die Einrichtung nimmt genau diese Schritte von der Sandbox aus: Sie nehmen kein freies
Argument, kennen kein `--force` und laufen darum ohne Rückfrage. `worktree.mjs in` bleibt in der
Sandbox, denn es führt einen beliebigen Befehl aus.

**Rückfall bei einem Hook des Projekts** (E9). Liegt im Projekt ein ausführbarer Hook `pre-push`
oder `reference-transaction`, auch über `core.hooksPath`, weist jeder dieser Schritte mit einer
Meldung ab, die den Hook nennt; `publish-state` meldet ihn als `ursache` von `nicht-lesbar`. Ein
Hook ist ein fremder Befehl und läuft nicht außerhalb der Sandbox. Dann nimmt der Skill den
bisherigen `git`-Aufruf, der in der Sandbox läuft und wie bisher eine Freigabe braucht, und für die
übrigen Netz-Schritte dieses Laufs gleich ihn:

- `worktree.mjs fetch` → `git fetch origin <mainBranch>`
- `worktree.mjs push --in <pfad> --to main` → `git -C <pfad> push origin HEAD:<mainBranch>`
- `worktree.mjs push --commit <commit> --to main` → `git push origin <commit>:<mainBranch>`
- `worktree.mjs push --in <pfad> --to full-check-branch` → `git -C <pfad> push origin HEAD:refs/heads/<zweig>`
- `worktree.mjs push --delete check-branch --lease <sha>` und
  `worktree.mjs push --delete full-check-branch --lease <sha>` →
  `git push --force-with-lease=refs/heads/<zweig>:<sha> origin --delete <zweig>`

Jede andere Abweisung ist kein Rückfall: Sie gilt an ihrer Stelle wie ein abgewiesener Push oder
ein gescheitertes Holen.

**Die Basis festhalten** (Plan #1831, E15). Direkt nach dem Fetch, in der Hauptkopie; die Ausgabe
ist `<basis>` in jedem `code delivery end` dieses Laufs:

```bash
git rev-parse origin/<mainBranch>
```

Gemerkt wird der Commit, nicht der Name: Nach dem Push zeigt `origin/<mainBranch>` auf den neuen
Stand, und zwischen ihm und dem gepushten Commit läge kein Paket mehr.

**Das Urteil zuerst** (Plan #2131, A9; Kriterium 4 der fachlichen Quelle #2130). Vor jedem
weiteren Schritt — vor Worktree, Prüflauf und Push — nennt der Skill in einer Zeile, ob für den
Stand ein grünes Urteil vorliegt. Grün ist es bei `uebernehmen: true`. Sonst nennt die Zeile den
Grund mit `detail`: `nie-geprueft` (nie geprüft), `stand-geaendert` (Stand seitdem geändert),
`rot` (Prüfung rot) oder `laeuft` (Prüfung läuft noch). In Community geht `push main` ohne
Übernahme den vollen Weg unten, mit dem Argument `full` ebenso, und nennt in einer Zeile die Prüfung
je Karte als Pro-Funktion — dort prüft der Build-Dienst jede fertige Karte, und `push main`
veröffentlicht den grün geprüften Stand, ohne selbst zu prüfen.

Der Worktree entsteht so:

- **`uebernehmen: true`** — auf dem vorbereiteten Commit:

  ```bash
  node .claude/kit/worktree.mjs create --prefix release --ref refs/kit/push-vorbereitet
  ```

- **`uebernehmen: false`** — wie bisher auf dem lokalen `<mainBranch>`:

  ```bash
  node .claude/kit/worktree.mjs create --prefix release --ref <mainBranch>
  ```

**Nach dem Push und bei jedem Nicht-Übernehmen** werden Datei und Referenz verworfen —
beim Nicht-Übernehmen sofort hier, sonst nach dem Push in Schritt 7:

```bash
node .claude/kit/worktree.mjs check-preparation --discard
```

Beim Nicht-Übernehmen nennt der Skill `grund` und `detail` in einer Zeile; fehlt die Datei,
entfällt die Zeile. `grund` ist einer von vier Werten: `nie-geprueft`, `stand-geaendert`,
`rot`, `laeuft` (Issue #2134). Übernommen wird nur, wenn `check-preparation` die Vorbereitung
nicht mit dem Detail `sicherheit` ablehnt: Es steht, wenn die Vorbereitung kein Ergebnis der
Sicherheitsprüfung trägt (eine ältere Kit-Fassung) oder keines mit `gruen`. Dann läuft `push main` voll, mit der
Sicherheitsprüfung in Schritt 5 (Plan #1988, E8). Das Ergebnis `entfallen` mit Vermerk trägt eine
Vorbereitung, deren Strenge die Prüfung vor die Auslieferung legt; `check-preparation` nimmt es
nur an, solange die Strenge das weiter tut (Issue #2116).

Beim Nicht-Übernehmen ruft der Skill hier kein `code delivery end`: Der Versuch läuft weiter, und
erst sein Ausgang meldet sich. Die Datei der Vorbereitung liest nur `--way vorbereitet`, und eine
übernommene Vorbereitung wird erst nach ihrer Meldung in Schritt 7 verworfen (Plan #1831, E15).

Das Kommando `create` räumt liegengebliebene Release-Worktrees ab, legt den neuen am festen Ort
`~/.cache/claude-workflow-kit/worktrees/<projekt>-<kennung>/` außerhalb des Projekts an (die Kennung aus dem
Pfad des Projekts trennt gleichnamige Projekte; geräumt wird nur, was zu diesem Repo gehört), spiegelt `.claude/`
hinein (Kit-Kopie, Config, Token) und gibt den Pfad als JSON aus. Den Ordner dieses Projekts gibt die
Einrichtung der Sandbox zum Schreiben frei, je Rechner in `.claude/settings.local.json` und nur ihn, nicht die
Ordner anderer Projekte (Issue #2940); mit und ohne Sandbox ist es derselbe, und der Mensch setzt dafür keinen
Ort für Zwischendateien von Hand (Plan #2579, E6). Die Worktrees des Runners (`kette`, `pruefung`) bleiben unberührt.

Der Worktree setzt auf dem **lokalen** `<mainBranch>` auf — dem Batch, der hinausgehen
soll — oder auf dem vorbereiteten Commit, und wird dort mit dem veröffentlichten Stand
zusammengeführt. Geholt hat ihn die Hauptkopie schon; der Worktree teilt ihre Referenzen:

```bash
git -C <pfad> rebase origin/<mainBranch>
```

Das Rebase ist nötig, weil ein früherer Worktree-Release seinen Commit nur auf `origin`
gelegt hat; ohne es liefe der Push ins `non-fast-forward`. Schon übernommene Commits
überspringt das Rebase von selbst. **Ein Konflikt hält an:** kein Prüflauf, kein Commit,
kein Push. Der Skill meldet die Konfliktdateien, entfernt den Worktree (Schritt 8) und
endet — das Zusammenführen ist Handarbeit des Menschen.

**Pro.** **Den Hotfix-Stand übernehmen** (Plan #2038, E6). Hat Schritt 2 einen übernommenen
Hotfix gemeldet, gilt nach dem Rebase und vor dem Prüflauf der Absatz „Zu Schritt 3.“ aus
`hotfix.md`.

**Alle Kommandos der Schritte 4 bis 7 laufen in diesem Worktree — ohne `cd`.** Claude Code
setzt das Arbeitsverzeichnis außerhalb der erlaubten Verzeichnisse nach jedem Aufruf zurück,
und ein zusammengesetzter Aufruf mit vorangestelltem `cd` fällt nicht mehr unter
`sandbox.excludedCommands` — der Prüflauf liefe in der Sandbox (Issue #1372). Darum nennt
jeder Aufruf den Worktree selbst und steht allein:

- **git:** `git -C <pfad> …`
- **der Prüflauf:** `checks.mjs run --in <pfad> …` (Schritt 5)
- **jedes andere Kommando**, etwa aus `RELEASING.md`:
  `node .claude/kit/worktree.mjs in <pfad> -- <kommando> [argumente]` — es startet das
  Kommando ohne Shell mit dem Worktree als Arbeitsverzeichnis und reicht Ausgabe und
  Exitcode durch.

Ein Commit im falschen Baum ist genau der Fehler, den dieser Schritt beseitigt; mit `-C`
und `--in` steht der Baum in jedem Aufruf.

**Bei Übernahme entfallen die Schritte 4 bis 6.** Der vorbereitete Commit trägt Bump und
Changelog schon, und sein Prüflauf war grün; ein zweiter Bump wäre eine weitere Version.
Statt der drei Schritte steht eine Zeile mit `zeitpunkt` und `commit` aus der Ausgabe von
`check-preparation`:

> `Übernimmt den vorbereiteten Stand vom <zeitpunkt> (<commit>)`

Schritt 7 fährt dann, was in der Vorbereitung offen blieb (das Feld `offen`): den Vor-Push-Schritt aus
`RELEASING.md` wie beschrieben. Auf dem Weg über den Build-Dienst ist das der Push auf den
Prüfzweig, das Warten auf den Build-Dienst und der Push auf `<mainBranch>` nur bei Grün,
wie im Abschnitt „Weg über den Build-Dienst" (Plan #1243, E17). Den Mutationstest hat der vorbereitende
Lauf über genau diesen Stand gefahren; sein Ergebnis nennt der Bericht in Schritt 9 aus dem
Feld `mutation` von `check-preparation` (Plan #1671, E4). Ein offener Punkt `Gewackelt: <cmd> …` (ein Wackler im Lauf der Vorbereitung) wird nicht
erfragt (Plan #2858, E9): Der Skill nennt die Prüfung, schreibt den Eintrag der Sammelmeldung
wie in `red-run.md` und pusht in Schritt 7 weiter. Die Fortschrittszeilen zählen die
entfallenen Schritte nicht mit.

**Pro.** Zu einem solchen Punkt nennt er auch die Reparaturkandidaten aus
`pro run effectiveness -- candidates`.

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
**ohne Commit und ohne Push** mit diesem Grund: Ein Check, der an fehlenden Abhängigkeiten
scheitert, wird nie als grüner Lauf gemeldet und nie ausgelassen. Die Meldung nennt dazu, was
`red-run.md` zur Sandbox sagt.

**Zu Schritt 7.**

Hat Schritt 3 eine Vorbereitung übernommen, zählt ihr Prüflauf, auch auf dem Weg über den
Build-Dienst:

```bash
node .claude/kit/board.mjs code delivery end --base <basis> --commit <sha> --way vorbereitet --outcome uebertragen --model "<Modell der Sitzung>"
```

Nach dem Push auf `<mainBranch>` — auch auf dem Weg über den Build-Dienst — verwirft der
Skill eine übernommene Vorbereitung mit `check-preparation --discard`, wie in
Schritt 3 beschrieben. Ohne Push bleibt sie für den nächsten Anlauf liegen.
