<!-- SPDX-License-Identifier: MIT -->

## Ausgelieferte Hotfixes

**Zu Schritt 2.**

**Pro.** **Ausgelieferte Hotfixes im Bereich** (Plan #2038, E6; Kriterium 6 der fachlichen
Quelle #2004). In Community entfällt dieser Absatz. Danach, ebenfalls in der Hauptkopie:

```bash
node .claude/kit/board.mjs release pending
```

Das Kommando vergleicht die ausgelieferten, noch nicht übernommenen Hotfixes mit den Zeilen
`Hotfix: v<version>` in den Commits von `origin/<mainBranch>..HEAD`. Gehandelt wird nach
seinen Feldern:

- **`fehlen` nicht leer** — ein ausgelieferter Fix fehlt im Bereich. Der Skill hält an, vor
  dem Worktree: kein Prüflauf, kein Commit, kein Push. Je Eintrag nennt er eine Zeile
  `Hotfix v<version> fehlt im Hauptzweig — Karte #<karte>` (bei `karte: null`: `ohne Karte`)
  und den Weg: ein Commit im Bereich mit der Zeile `Hotfix: v<version>` im Body, wie ihn die
  Karte „Hotfix v<version> in den Hauptzweig übernehmen“ aus `/hotfix-production`, Schritt 12,
  beschreibt. Den Halt meldet er wie in Schritt 8 mit `--outcome nicht-uebertragen`,
  `--base origin/<mainBranch>` und `--commit <mainBranch>`, ohne `--way`. Danach endet er; ein
  neuer Anlauf gibt frei, sobald die Zeile im Bereich liegt.
- **`uebernommen` nicht leer** — der Fix steckt im Bereich. Der Lauf merkt sich je Eintrag
  `version` und `commit`: Schritt 3 macht den Auslieferungszweig zum Vorfahren, Schritt 5 holt
  das Review nach, Schritt 7 schließt den Hotfix ab.
- **beide leer** — kein Hotfix offen, die drei Absätze dazu entfallen ohne Vermerk.

Steht `veraltet` auf `true`, nennt der Skill in einer Zeile, dass der Produktionsstand nicht
frisch geholt werden konnte, und läuft weiter. Endet der Aufruf mit einem Fehler, hält der
Skill mit dessen Meldung an wie bei `fehlen` — ohne den Stand der Hotfixes geht nichts hinaus.

**Zu Schritt 3.**

**Pro.** **Den Hotfix-Stand übernehmen** (Plan #2038, E6). Hat Schritt 2 einen übernommenen
Hotfix gemeldet, macht der Skill nach dem Rebase und vor dem Prüflauf den Auslieferungszweig
zum Vorfahren des Batches. `<productionBranch>` ist der Wert aus der Config (Default:
`production`):

```bash
git -C <pfad> fetch origin <productionBranch>
git -C <pfad> merge-base --is-ancestor origin/<productionBranch> HEAD
```

Endet die zweite Zeile mit Exit 0, ist er schon Vorfahr, und der Merge entfällt. Sonst:

```bash
git -C <pfad> merge -s ours origin/<productionBranch> -m "chore: Hotfix-Stand von <productionBranch> übernommen"
```

Der Fix steckt über die Zeile `Hotfix:` bereits im Batch; `-s ours` behält dessen Stand und
verwirft nur die Versions- und Changelog-Zeilen des Hotfix, die allein auf
`<productionBranch>` liegen. Ohne diesen Merge träfe der nächste `merge production` in
Versions- und Änderungsprotokolldateien einen Konflikt, den `code pr` nicht löst. Scheitert
der Merge, hält der Skill an wie bei einem Rebase-Konflikt.

**Zu Schritt 5.**

**Pro.** **Das nachgeholte Review je offenem Hotfix** (Plan #2038, E3; Kriterium 5 und 10 der
fachlichen Quelle #2004). Nach der Sicherheitsprüfung, vor Schritt 6, für jeden Eintrag aus
`uebernommen` (Schritt 2). Geprüft wird der Commit mit der Zeile `Hotfix:` — er ist der
reguläre Stand, der den Fix enthält, samt einer Konfliktlösung bei der Übernahme:

```bash
git -C <pfad> show <commit> > <tmpdir>/hotfix-<version>-material.txt
```

```bash
node .claude/kit/board.mjs issue-review review-brief --role code-review --role auftragstreue --material-file <tmpdir>/hotfix-<version>-material.txt --cards-from <commit>^ --source-ref <commit> --file <tmpdir>/hotfix-<version>-auftrag.md
```

Den Prüfer wählt dasselbe Feldpaar wie bei der Sicherheitsprüfung, mit derselben Grenze von
10 Minuten; die Antwort steht danach unverändert in `<tmpdir>/hotfix-<version>-antwort.md`.
Ausgewertet wird sie vom Kit:

```bash
node .claude/kit/board.mjs issue-review review-result --file <tmpdir>/hotfix-<version>-antwort.md
```

Gehandelt wird allein nach `ergebnis`:

- **`ok`** — kein Fund KRITISCH. Weiter; die übrigen Befunde nennt Schritt 9 und der
  Kommentar an die Hotfix-Karte in Schritt 7.
- **`kritisch`** — endet wie ein roter Prüflauf: kein Commit, kein Push, weiter mit
  Schritt 8. Der Bericht nennt jeden Fund KRITISCH im Wortlaut; die Reparatur ist eine neue
  Karte, und der Hotfix bleibt offen.
- **`ausfall`** — keine auswertbare Antwort, die Zeitgrenze überschritten oder ein
  gescheiterter Aufruf, auch von `review-brief` oder `review-result` selbst. Der Skill fragt
  wörtlich: „Review des Hotfix v<version> ausgefallen: <Grund>. Ohne es veröffentlichen?“ Nur
  `ja` fährt fort, und Schritt 7 vermerkt an der Karte „ohne Review abgeschlossen“ mit dem
  Grund. Alles andere endet wie ein roter Lauf: kein Commit, kein Push, weiter mit Schritt 8.

Die Auftragstreue wertet das Kit getrennt aus; `review-result` urteilt allein über den Teil
`code-review` (Plan #2581, E13):

```bash
node .claude/kit/board.mjs issue-review fidelity-result --file <tmpdir>/hotfix-<version>-antwort.md
```

Ohne `--cards`: Es entstehen keine Karten, und ihre Funde halten nichts an. Sie stehen im
Kommentar an die Hotfix-Karte in Schritt 7 und im Bericht, jeder mit seiner Karte. Trägt der
Commit keine Kartennummer, steht er dort unter „keiner Karte zugeordnet“.

**Pro.** **Rote Nachprüfung eines Hotfix** (Kriterium 10). Ist der Prüflauf dieses Schritts
bei offenem Hotfix rot, gilt dasselbe wie ohne Hotfix: Der
Lauf nennt die Reparatur als neue Karte, nichts geht hinaus, und der Hotfix bleibt offen. Die
Zeile `Hotfix:` liegt dann weiter im Bereich, und der nächste Anlauf prüft ihn wieder nach.

**Zu Schritt 7.**

**Pro.** **Den Hotfix abschließen** (Plan #2038, E9; Kriterium 10). Nur nach einem gelungenen
Push auf `<mainBranch>`, auf jedem Weg wie der Nullpunkt, für jeden Eintrag aus `uebernommen`
(Schritt 2), in der Hauptkopie. Zuerst die Karte und die nachgeholten Prüfungen: Das Feld
`offen` von

```bash
node .claude/kit/board.mjs release state
```

nennt je Version `karte` und `nachzuholen`. Dann gilt der Hotfix als nachgeprüft:

```bash
node .claude/kit/board.mjs release verified --version <version>
```

Steht die Karte am Board (`karte` nicht `null`), geht ein Kommentar an sie — Hotfix
v<version> abgeschlossen, der gepushte Commit, je Prüfung aus `nachzuholen` ihr Ergebnis aus
Schritt 5, das Ergebnis des Reviews samt Befunden, die Funde der Auftragstreue und bei einem Ausfall „ohne Review
abgeschlossen“ mit Grund. Er geht nach der Transportregel: Datei
`<tmpdir>/<karte>-hotfix-abgeschlossen.md` stückweise per Shell anlegen, dann

```bash
node .claude/kit/board.mjs issue comment <karte> --text-file <tmpdir>/<karte>-hotfix-abgeschlossen.md
```

Danach nimmt der Skill das Label ab:

```bash
node .claude/kit/board.mjs issue label remove <karte> kit:hotfix
```

Ohne Karte (`karte: null`, ein Hotfix ohne Board) entfallen Kommentar und Label; die Karte
entsteht später mit `release attach-card`, und der Hotfix steht bis dahin in `ohneKarte`.
Ein Fehlschlag eines dieser Aufrufe steht als eine Zeile im Bericht und hält nichts auf, der
Push ist schon geschehen. Ohne Push, nach einem abgewiesenen Push und nach einem Halt entfällt
der Absatz, und der Hotfix bleibt offen.
