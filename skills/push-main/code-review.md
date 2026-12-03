<!-- SPDX-License-Identifier: MIT -->

# Das Code-Review vor dem Push

**Pro.** Das selbsttätige Code-Review samt Auftragstreue läuft einmal je Anlauf, unmittelbar vor
dem Push, und liest den Stand seit dem letzten Veröffentlichen (Plan #2837, E2 bis E4, E10, E11;
Regel `R-card-code-review`). Die Prüfung je Karte startet es nicht mehr. Es gilt auf beiden Wegen
gleich: im Weg über `publish-state` nach dem Ablesen des grünen Commits und nach der Frage zur
Sicherheitsprüfung, auf dem vollen Weg — Pro ohne Build-Dienst und `/push-main full` — in Schritt 7
nach dem Vor-Push-Schritt. In Community entfällt dieser Teil; dort nennt
`edition gate code-review-auto` die Pro-Funktion in einer Zeile.

**Das Code-Review starten.** In der Hauptkopie, als eigener Aufruf allein in der Zeile, mit einem
Zeitrahmen von mindestens 11 Minuten. `<sha>` ist der Stand, der gleich hinausgeht: im Weg über
`publish-state` der volle `commit` von dort, auf dem vollen Weg die Ausgabe von
`git -C <pfad> rev-parse HEAD`:

```bash
node .claude/kit/worktree.mjs code-review-run --commit <sha>
```

Das Kommando liest den Stand seit `origin/<mainBranch>`, wählt den Prüfer, setzt Frist und
Kostendeckel des Anlaufs und legt die Fundkarten an; das Ergebnis steht danach an den gelesenen
Karten im Kommentar `## Code-Review vor dem Veröffentlichen`. Das alles tut das Kit, der Skill
schreibt nichts davon selbst.
Seine Ausgabe trägt das Feld `codeReview`. Ist es `null`, ist die Prüfung je Karte nicht
installiert, und der Absatz entfällt ohne Zeile. Sonst nennt der Skill die Zeile zum Code-Review:
das `ergebnis` mit seinem `grund`, danach die Zusammenfassung `zeile` unverändert. Gehandelt wird
nach `ergebnis`:

- **`gruen`** — weiter mit dem Push. Trägt `codeReview` das Feld `gemeldet`, nennt der Skill
  jeden Eintrag mit seinem `text`: Ein Fund KRITISCH einer anderen Art als Sicherheit, ein Fund
  KRITISCH der Auftragstreue und ein Ausfall nach dem Start halten nicht an und fragen nicht
  (Plan #2858, E10; Regel `R-only-security-halts`). `code-review-run` hat sie selbst in die
  Sammelmeldung geschrieben; meldet seine Ausgabe dazu einen Fehler, nennt der Skill ihn, und
  der Push geht weiter.
- **`entfallen`** — die Strenge schaltet das Code-Review aus; weiter mit dem Push, ohne Frage.
- **`ausfall`**, kein `ergebnis` oder ein gescheiterter Aufruf — keine Frage, weiter mit dem Push.
  Der Skill schreibt einen Eintrag der Sammelmeldung, nach der Transportregel: Datei
  `<tmpdir>/code-review-ausfall.json` stückweise per Shell anlegen mit
  `{ "regel": "code-review-ausfall", "gegenstand": "<sha>", "text": "Code-Review ausgefallen: <grund oder Meldung des Aufrufs>" }`,
  dann

  ```bash
  node .claude/kit/board.mjs notice add --file <tmpdir>/code-review-ausfall.json
  ```

  Ein Fehlschlag dieses Aufrufs wird genannt und hält nicht an.
- **`rot`** — ein Fund KRITISCH der Art Sicherheit oder ohne erkennbare Art (Plan #2858,
  E10). Nur er hält an. Der Skill fragt wörtlich: „Code-Review für <commit>
  nicht grün: rot. Ohne grünes Code-Review veröffentlichen?“ `<commit>` ist `<sha>`. Nur `ja` (im
  englischen Projekt `yes`) fährt fort mit dem Push. Alles andere endet ohne Push; `attempt` hält
  den Anlauf mit `--result red` und `--reason "Code-Review nicht grün: rot"` fest, und der Halt
  wird an die Karten gemeldet, auf dem vollen Weg wie in `red-run.md`, im Weg über
  `publish-state` mit `code delivery end` wie dort.

**Ohne Menschen keine Frage.** Im Fernbetrieb und bei gesetztem `KIT_AGENT_MODEL` antwortet niemand:
Bei `rot` endet `push main` ohne Push, nennt die Funde aus `zeile` und hält den Anlauf fest wie
nach einem Nein (E11).

Funde WICHTIG und HINWEIS halten nicht an. Eine gemeinsame Frage mit der Sicherheitsprüfung gibt es
nicht mehr: Die Sicherheitsprüfung fragt vorher, das Code-Review danach, und nur bei `rot`.

**Bericht** (E10). Der Bericht nennt die Zeile zum Code-Review: Ergebnis, Funde je Stufe, Prüfer,
Autor-Modelle der gelesenen Karten, Dauer und Kosten des Laufs dieses Anlaufs, frühere Versuche als
Zahl und, wenn kein Code-Review lief, den Grund. Dazu nennt er jeden Eintrag aus `gemeldet` und den
Eintrag zum Ausfall als „in die Sammelmeldung“. Hat der Mensch auf `rot` mit `ja` geantwortet, steht
dort „ohne grünes Code-Review veröffentlicht“ mit dem `ergebnis`. Ohne Prüfung je Karte entfällt der
Absatz.

**Nach einem Push mit `ja`** hält ein eigener Aufruf, allein in der Zeile, das an den gelesenen
Karten und in `.claude/code-review.json` fest (`veroeffentlichtMitJa`); er startet kein Code-Review:

```bash
node .claude/kit/worktree.mjs code-review-run --commit <sha> --published-with-yes
```
