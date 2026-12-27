<!-- SPDX-License-Identifier: MIT -->

## Modus `prepare` (unbeaufsichtigt)

**Pro.** Erster Schritt, vor allem anderen, ist das Tor. Exit 3 heißt Community: Die Session gibt die
Ausgabe des Tors unverändert weiter und endet; kein weiterer Befehl läuft. Exit 0 heißt weiter.

```bash
node .claude/kit/board.mjs edition gate runner
```

`/push-main prepare` startet der Runner am Ende eines Laufs, wenn eine Kette das
Ziel „Veröffentlichung vorbereitet" erreicht hat (Plan #1243, A5). Die Session läuft in der
Hauptkopie, während der Runner die Umsetzungssperre hält: Nichts baut mehr. Sie fährt alles,
was vor dem Veröffentlichen ohne Menschen und ohne Push geht, und hält das Ergebnis fest.
Der nächste volle Weg von `push main` übernimmt den Stand, wenn er sich nicht geändert hat
(Schritt 3); mit Build-Dienst ist das `/push-main full`, ohne ihn jedes `push main`. Der Modus
gehört zu Pro; dort tritt die Prüfung je Karte an ihre Stelle (Plan #3905, E10).

**Schritte 1 bis 6** wie oben, mit diesen Abweichungen:

- **An die Karten geht nichts** (Plan #1831, E12): Der Modus überträgt nichts, den vorbereiteten
  Stand meldet erst das nächste `push main`.
- **Schritt 3:** Der Fetch in der Hauptkopie (`git fetch origin <mainBranch>`) ist erlaubt,
  weil der Runner die Umsetzungssperre hält — kein Bau verliert dabei den Boden.
  `check-preparation` entfällt. Der Worktree entsteht mit eigenem Präfix:

  ```bash
  node .claude/kit/worktree.mjs create --prefix vorbereitung --ref <mainBranch>
  ```

  Danach `git -C <pfad> rebase origin/<mainBranch>` wie oben. **Scheitert der
  Fetch**, ist das kein Abbruch: Gerebased wird auf die vorhandene Referenz
  `origin/<mainBranch>`, der Lauf geht weiter und übergibt beim Festhalten
  `--fetch failed`. Ein Rebase-Konflikt endet wie oben ohne Festhalten; der Runner
  liest dann keine Vorbereitung dieses Laufs.
- **Schritt 4:** Ohne `RELEASING.md` entfällt er wie oben (E15).
- **Schritt 5:** der volle Prüflauf der Push-Stufe. Auf dem Weg über den Build-Dienst ist
  Schritt 5 der Nachweislauf der Paketstufe aus dem Abschnitt „Weg über den Build-Dienst"
  (`checks.mjs run --in <pfad> --since HEAD --finish --retry`), danach der Commit (E17). Der volle Lauf im Build-Dienst
  bleibt offen; ihn fährt das nächste `/push-main full` in Schritt 7 über den Prüfzweig. Ein Wackler hält hier nicht an und wird
  nicht erfragt: Er wird ein Eintrag der Sammelmeldung wie in `red-run.md`, Schritt 3 des
  Absatzes zum Wackler (Plan #2858, E9).
  Danach die Sicherheitsprüfung wie in Schritt 5, mit Karten wie dort, aber ohne Frage:
  `kritisch` und `ausfall` halten hier nicht an und werden nicht erfragt, sie gehen als
  `--security` ins Festhalten. Ein solcher Stand wird beim nächsten `push main` nicht übernommen, und
  `push main` prüft dann selbst (Plan #1988, E8). Entfällt sie wegen der Strenge
  (`sicherheit vor-auslieferung`), läuft sie nicht, und `--security` entfällt: Das Festhalten
  schreibt dann selbst den Vermerk ins Feld `sicherheit` (Issue #2116).
  Nach einem roten Prüflauf ruft die Session `issue repair` nicht: Die Reparaturkarten legt
  der Runner an, wenn er das Ergebnis der Vorbereitung liest (Plan #2087, A4, A5).
- **Schritt 6:** der Commit `chore: vX.Y.Z` im Worktree, wie oben.

**Statt Schritt 7** hält die Session das Ergebnis fest, auch nach einem roten Prüflauf:

```bash
node .claude/kit/worktree.mjs record-preparation <pfad> --result <green|green-open|red> --security <gruen|kritisch|ausfall>
```

- `--security` trägt das `ergebnis` der Sicherheitsprüfung; das Kommando schreibt es mit dem
  Commit der Vorbereitung als Feld `sicherheit` nach `.claude/push-vorbereitung.json`. Nach
  einem roten Prüflauf lief keine Sicherheitsprüfung, und `--security` entfällt.
- Nach einem gescheiterten Fetch zusätzlich `--fetch failed`.
- Der Vor-Push-Schritt aus `RELEASING.md` geht als `--open "<Text>"` mit. **Gestartet
  wird er nicht** (E9): Ob ein Vor-Push-Schritt pusht, ist unbeaufsichtigt nicht prüfbar. Mit einem
  offenen Punkt heißt das Ergebnis `green-open`.
- Den Build-Dienst-Punkt setzt das Kommando selbst — die Session übergibt ihn nicht.

**Danach Schritt 8 ohne Nachziehen und ohne Meldung an die Karten:** `return` und `remove` wie oben,
`catch-up-check` und das Rebase des lokalen `<mainBranch>` entfallen. Schritt 9 meldet
das Ergebnis von `record-preparation`.

**Die Session selbst pusht nie** — weder auf `<mainBranch>`, noch auf den Prüfzweig, noch
auf einen Vorab-Zweig: kein Prüfzweig, kein Vorab-Zweig, kein Tag. Die Session endet beim
lokalen Commit im Worktree; was nur mit einem Push ginge, ist offen.

**Nach der Session bringt der Runner nichts auf den Prüfzweig** (Plan #2145, E14). Der volle
Lauf im Build-Dienst bleibt offen, und das nächste `/push-main full` fährt ihn auf dem Weg
über den Build-Dienst.
