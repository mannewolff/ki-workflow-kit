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
Kostendeckel des Anlaufs, misst die Funde KRITISCH und WICHTIG und legt nur für die bestätigten Fundkarten an
(Regel `R-finding-measurement`); das Ergebnis steht danach an den gelesenen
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

**Gemessene Funde** (Regel `R-finding-measurement`). Auch bei `push main` von Hand misst
`code-review-run` jeden Fund KRITISCH und WICHTIG aus Code-Review und Auftragstreue an Tatsachen,
bevor daraus eine Karte wird; das Kit misst, der Skill nicht. Trägt `codeReview` das Feld
`messungZeilen`, nennt der Skill jede Zeile unverändert: zuerst die Zahlenzeile — Funde,
bestanden, durchgefallen, ungeklärt, bestätigt offen, daneben die Zahl der ungemessenen Sicherheitsfunde —,
darunter je durchgefallenem und je ungeklärtem Fund eine Zeile mit Kennung und Grund und je
offener Karte ihre Nummer. Ein durchgefallener oder ungeklärter Fund wird keine Karte; über ihn
entscheidet der Mensch. Ein bestätigter Fund wird eine Karte im Backlog und wartet auf das GO:
Selbst behoben wird nichts, es gibt keine Frage dazu, und veröffentlicht wird wie bisher. Ein
Sicherheitsfund wird nicht gemessen und hält an wie bisher (Zweig `rot` oben). Im Teil für den
PO steht dazu ein Satz in Alltagssprache: wie viele Hinweise der Prüfung sich bestätigt haben und
als Aufgabe im Backlog warten und wie viele er selbst beurteilen soll; die Zeilen selbst stehen
unter `Einzelheiten für den Support`.

**Vermerkte Funde** (Regel `R-card-code-review`). `code-review-run` gibt dem Auftrag die offenen
Karten der Pläne der gelesenen Karten mit (`--open-cards`). Baut eine davon einen Fund WICHTIG
ausdrücklich laut ihrer Aufgabe, entsteht keine Fundkarte, sondern ein Kommentar
`## Vermerkter Fund` an ihr, und die Zusammenfassung `zeile` nennt den Fund mit „vermerkt, baut #N“.
Ein Fund KRITISCH wird nie vermerkt. Ist die bauende Karte im gelesenen Stand fertig, prüft das
Code-Review ihre offenen Vermerke ausdrücklich nach; je Vermerk nennt das Ergebnis einen Ausgang:

- `besteht` — der Fund wird eine Fundkarte mit Verweis auf die bauende Karte;
- `behoben` — ein Kommentar „erledigt“ mit dem Commit des Anlaufs schließt den Vermerk;
- `offen` — keine Antwort, kein Code-Review oder Ausfall; der nächste Anlauf nimmt ihn wieder auf;
- `verworfen` — die bauende Karte ist archiviert oder ohne Commit in Done, und aus dem Vermerk wird
  die Fundkarte.

Das alles tut das Kit; der Skill legt keine Karte an, schreibt keinen Vermerk und nennt die
Ausgänge aus `zeile` unverändert im Bericht. Kein Ausgang hält an.

Funde WICHTIG und HINWEIS halten nicht an. Eine gemeinsame Frage mit der Sicherheitsprüfung gibt es
nicht mehr: Die Sicherheitsprüfung fragt vorher, das Code-Review danach, und nur bei `rot`.

**Bericht** (E10). Der Bericht nennt die Zeile zum Code-Review: Ergebnis, Funde je Stufe, Prüfer,
Autor-Modelle der gelesenen Karten, Dauer und Kosten des Laufs dieses Anlaufs, frühere Versuche als
Zahl und, wenn kein Code-Review lief, den Grund. Darunter stehen die Zeilen aus `messungZeilen`. Je vermerktem Fund nennt er „vermerkt, baut #N“
bzw. den Ausgang der Nachprüfung. Dazu nennt er jeden Eintrag aus `gemeldet` und den
Eintrag zum Ausfall als „in die Sammelmeldung“. Hat der Mensch auf `rot` mit `ja` geantwortet, steht
dort „ohne grünes Code-Review veröffentlicht“ mit dem `ergebnis`. Das Feld `codeReview` trägt die
Zählung der Funde von Code-Review und Auftragstreue als `fundzaehlung` (Plan #3768 E7): Bei
`fundzaehlung.ok === false` nennt der Bericht in einem Satz, dass das Zählen der Funde für die Frage
nach einer maschinellen Prüfung gescheitert ist, mit dem Grund aus `fundzaehlung.grund`; nichts hält
deshalb an. Je Eintrag in `fundzaehlung.ideen` mit `angelegt` oder `ergaenzt` nennt er die Idee mit
Nummer (`karte`) und Titel (`node .claude/kit/board.mjs issue get <karte>`), als neu angelegt oder
ergänzt. Ohne Prüfung je Karte entfällt der Absatz.

**Nach einem Push mit `ja`** hält ein eigener Aufruf, allein in der Zeile, das an den gelesenen
Karten und in `.claude/code-review.json` fest (`veroeffentlichtMitJa`); er startet kein Code-Review:

```bash
node .claude/kit/worktree.mjs code-review-run --commit <sha> --published-with-yes
```
