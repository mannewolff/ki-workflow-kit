<!-- SPDX-License-Identifier: MIT -->

Gilt in `/implement-next` und `/implement-ready` für die Schritte 4 bis 6: Prüfungen, Commit und Meldung.

### 4. Pruefungen vor dem Commit

```bash
node .claude/kit/checks.mjs run --finish <kartennummer>
```

Das Kommando waehlt die betroffenen `buildChecks` aus und fuehrt genau sie aus.
**Ohne `--since`** — den Anker bestimmt das Kommando (Default `HEAD`), der Skill
uebergibt nie selbst einen. Weil der Aufruf **vor** dem Commit steht, misst `HEAD`
genau dieses eine Arbeitspaket: Ein Fehlschlag gehoert dem Paket, das ihn ausgeloest
hat — in beiden Betriebsarten und auch dann, wenn eine Session mehrfach festschreibt.

**Gefahren wird die Paketstufe.** Auch `--stage` uebergibt der Skill nie: Die Paketstufe
ist die Vorgabe, und sie ist hier die richtige — gemessen wird ein Arbeitspaket. Traegt
eine Pruefung im Projekt die Stufe `push` oder `merge`, erscheint sie darum in der Liste
`ausgelassen`, mit ihrer Stufe als Grund. Das ist **kein Mangel**, sondern ihr Zeitpunkt:
Sie laeuft in `/push-main` beziehungsweise `/merge-production`. Im Bericht steht sie wie
jede andere Auslassung.

**`--finish <kartennummer>` — dies ist der Abschluss genau einer Karte.** Nur ein
solcher Lauf darf die Pruefungen auslassen, die mit `notAtCompletion` als
Zusammenspiel-Pruefung gekennzeichnet sind: Sie messen, was mehrere Pakete gemeinsam
ergeben, und laufen vollstaendig vor dem Veroeffentlichen in `/push-main`. Die
**Kartennummer** ist die des Issues, das dieser Lauf abschliesst — ohne sie koennte die
Wirksamkeit ihre Kennzahl je Karte nicht rechnen (Issue #951).

**Was `--finish` prueft und was wartet.** Beim Abschluss prueft der Lauf die eigene
Arbeit des Pakets: die Tests, die es neu schreibt oder aendert, die Tests, die eine
geaenderte Datei selbst laden oder nennen, Format und Stil ueber die geaenderten Dateien,
dazu Bauen, Typpruefung und Analyse wie bisher und jede Pruefung mit `always`. Was nur
ueber gemeinsame Grundlagen mit dem Paket verbunden ist, wartet auf den Integrationslauf:
`node .claude/kit/checks.mjs run --integration` faehrt am Ende einer Umsetzung jede
Pruefung der Stufe `paket` ohne Bereichsfilter, die Stufen `push` und `merge` behalten
ihren Zeitpunkt. Den Integrationslauf startet die Session nicht, ausser nach der letzten
offenen Reparaturkarte (Schritt 6): Unbeaufsichtigt faehrt ihn der Runner am Ende seines
Laufs, interaktiv sonst der Mensch. Im Block
`Fuer den Abschlussbericht:` steht das als `teilweise: <Kommando> → <n> von <m> Tests`,
`ausgelassen: <Kommando> → wartet auf den Integrationslauf` oder
`ausgelassen: <Kommando> → keine Datei des Pakets`; der Block geht weiter wortgetreu in
den Bericht.

Ein roter Lauf verhindert den Commit, wie bisher jeder rote Pflichtcheck.

Eine Hinweis-Pruefung haelt dagegen nie an: Sie endet gruen und schreibt ihre Funde als
`hinweis: <Datei und Grund>` in den Block `Fuer den Abschlussbericht:`. Die
`hinweis:`-Zeilen gehen wortgetreu in den Berichtsteil Tests und Checks mit und halten die Fertigmeldung nicht an —
kein Fix im selben Paket, keine Rueckfrage, kein Halt (Issue #1156).

Das Kommando nennt in seiner Ausgabe die **gelaufenen und die ausgelassenen**
Pruefungen, jeweils mit Grund. Beides gehoert in den Abschlussbericht (Schritt 6):
Nur die Laeufe zu nennen genuegt nicht — dann muesste man die Auslassungen indirekt
erschliessen, und ein verkuerzter Lauf saehe aus wie ein vollstaendiger. Die
Auslassungen werden **mit ihrem Grund** aus der Ausgabe uebernommen, wortgetreu und nicht
zu "ausgelassen" verkuerzt — erst der Grund sagt, ob eine Pruefung an ihrem Zeitpunkt
wartet oder ausfiel. Meldet das
Kommando `leeresPaket`, steht das ausdruecklich als "keine Pruefung, weil nichts
veraendert wurde" im Bericht, nicht als leere Liste.

**Wer eine Datei anlegt, ordnet sie zu.** Nennt der Block `Fuer den Abschlussbericht:`
`voller Umfang` wegen einer Datei, die dieses Paket angelegt hat, ergaenzt das Paket
`checkAreas` um ein passendes Muster (oder begruendet einen Eintrag in `noCheck`)
und faehrt den Lauf erneut. Weist Claude Code den Schreibzugriff auf die Config ab
(automatischer Lauf, geschuetzte Datei), steht die Datei unter `### Hinweise` im Bericht — kein
Anhalten, kein Umweg ueber die Shell.

### 5. Lokal committen (nicht pushen)

```bash
git add <geänderte Dateien>
git commit -m "Kurztitel (Issue #N)

Beschreibung der Änderungen und Begründung.

Refs #N

Co-Authored-By: Claude Sonnet 4.6 <noreply@anthropic.com>"
```

Nur explizit veränderte Dateien stagen — kein `git add -A` oder `git add .`. Nennt der Bericht `Format-Fix: … → ausgefuehrt`, gehören alle vom Fix geänderten Dateien (`git status`) in denselben Commit und in den Abschlussbericht.

**Kein `Closes`/`Fixes`/`Resolves #N` im Commit.** Diese Keywords schließen das Issue automatisch, sobald der Commit auf den Default-Branch gelangt (`push`/Merge), und die Board-Automation zieht geschlossene Issues sofort nach *Done* — noch bevor der Mensch testen konnte. `Refs #N` verlinkt das Issue, ohne es zu schließen. Das Schließen (→ Done) macht ausschließlich der Mensch nach seinem Test.

**Pro.** **Der Commit löst die Prüfung je Karte aus.** Ist das Commit-Gate eingehängt, startet der Git-Hook `post-commit` sie losgelöst, im Build-Dienst oder ohne ihn in einem frisch ausgecheckten Stand auf diesem Rechner, und niemand wartet auf ihr Ergebnis — weder diese Session noch der Mensch; es steht danach als Kommentar `## Kartenprüfung` an der Karte (Plan #2145, E1).

**Pro.** Erscheint nach dem Commit die Zeile mit „Kartenpruefung aus einer Sandbox gestartet“, führt die Sitzung den dort genannten Befehl als eigenen Aufruf allein in der Zeile aus, wartet nicht und fährt fort; scheitert er, nennt sie die Meldung, ein zweites Nachholen gibt es nicht. Eine Sitzung des Runners erhält die Zeile nicht, dort startet der Runner die Prüfung.

**Manuelle Pruefpunkte blockieren den Abschluss nicht.** Traegt das Issue einen Abschnitt `### Manuelle Pruefung (Mensch, nicht Teil des Session-Abschlusses)` (Konvention aus dem `issues`-Skill), wird das Issue abgeschlossen, sobald alle maschinellen Kriterien erfuellt sind. Die manuellen Punkte werden **unveraendert in den Abschlussbericht und den Board-Kommentar uebernommen**, damit der Mensch vor dem Done-Zug weiss, was noch aussteht. Sie sind kein Grund anzuhalten — headless antwortet niemand, und eine Session, die daran haengenbleibt, ist vom Runner nicht von einem Fehlschlag zu unterscheiden (Issue #215).

### 6. Melden: Abschlussbericht und In review

Bericht ablegen und Karte nach In review ziehen ist **ein** Aufruf. Der Bericht steht als Argument in einfachen Anführungszeichen, ohne Zwischendatei, ohne Heredoc, ohne Pipe:

```bash
node .claude/kit/board.mjs issue report <id> --author-model "<Modell der Sitzung>" --text '## Abschlussbericht Issue #N
…'
```

**Maskierung:** Ein `'` im Bericht wird als `'\''` geschrieben — das ist die einzige Regel, alles andere steht im Bericht, wie es ist.

**Über 6.000 Zeichen** geht der Bericht in nummerierten Stücken, jedes ein **eigener** Werkzeugaufruf, weil die Grenze je Aufruf gilt. Ein Stück berührt das Board nicht, und eine Wiederholung überschreibt es:

```bash
node .claude/kit/board.mjs issue report <id> --part <n> --text '<Stück n>'
```

Danach der abschließende Aufruf ohne `--text` (in `/implement-next` in einer Paket-Arbeitskopie mit `--no-move`, siehe dort Schritt 1) — er setzt die Stücke in Nummernfolge zusammen, legt ab, zieht nach In review und räumt die Stücke erst danach:

```bash
node .claude/kit/board.mjs issue report <id> --author-model "<Modell der Sitzung>"
```

Die letzte Zeile `Bericht-Lauf: <stempel>` setzt das Kit; die Session schreibt sie nicht. An ihr erkennt `issue report` den Bericht dieses Laufs: Eine Wiederholung legt keinen zweiten an, sondern lässt ihn bei gleichem Inhalt stehen und ersetzt ihn bei geändertem. **Scheitert die Meldung**, ist die Karte nicht bewegt, und die Ausgabe nennt den Grund. Die Wiederholung ist der Abschlussaufruf allein — bei der Stückform `issue report <id>` ohne `--text`, die Stücke liegen noch; bei der Einzelform derselbe Aufruf mit `--text`. Warum `issue report` von der Transportregel ausgenommen ist, steht in Regel `R-board-text-via-file`. `issue report` zieht nur, wenn ein Commit dieses Laufs `Issue #N` nennt, sonst weist es ab und lässt Karte, Bericht und Stücke unberührt; ausgenommen sind `[Human]`-Karten, und `--without-commit '<Begründung>'` ist allein für Arbeit ohne Änderung im Repo da — die Begründung steht dann im Bericht.

**Nach der letzten offenen Reparaturkarte: die Nachprüfung** (Plan #2087, A11). Trägt die Karte dieses Laufs im `## Kontext` eine Zeile `Reparatur: <cmd>` und meldet `issue report` danach `reparaturenOffen: 0`, ist keine Reparaturkarte desselben Laufs mehr offen. Dann startet die Sitzung den Integrationslauf, im Vordergrund und mit einem ausdrücklich gesetzten Timeout von 25 Minuten:

```bash
node .claude/kit/checks.mjs run --integration
```

Die Schlussmeldung nennt sein Ergebnis: grün, oder bei Rot jede rote Prüfung mit ihren Zeilen `Verursacher (<cmd>): …`. Meldet `issue report` eine Zahl über 0 oder kein Feld `reparaturenOffen`, entfällt der Lauf. Unbeaufsichtigt (gesetztes `KIT_AGENT_MODEL`) entfällt er ebenfalls: Dort fährt der Runner den Integrationslauf am Ende seines Laufs.

**Working Tree sauber hinterlassen (Leitplanke des unbeaufsichtigten Betriebs).** Gilt in `/implement-next`. Am Ende der Session enthält der Working Tree ausschließlich committete Änderungen. Lege für den Abschlussbericht keine Hilfsdateien **im Projektverzeichnis** an (kein `.tmp-report.md`, kein Node-Wrapper zum Posten). Der Bericht braucht keine Datei: Er geht als Argument von `issue report` ans Board, und die Stücke unter `.claude/berichte/` räumt der abschließende Aufruf selbst (Issue #270, #584, #1025). Waren ausnahmsweise Hilfsdateien nötig, lösche sie vor Session-Ende. Der Runner stoppt hart, wenn eine erfolgreiche Runde unkommittete Reste hinterlässt (siehe `kit/night.mjs`, Issue #152).

Format des Abschlussberichts:

```
## Abschlussbericht Issue #N

### Änderungen
- `Datei.java` — kurze Beschreibung der Wirkung
- `DateiTest.java` — was getestet wird

### Tests und Checks
<die Zeilen aus dem Block `Fuer den Abschlussbericht:` der Ausgabe von `checks.mjs run`, wortgetreu, nicht umformuliert oder gekuerzt:>
- Wartezeit: <s> s, zusammen <s> s in <n> Laeufen fuer Karte #<n>   (ohne Kartennummer: Wartezeit: <s> s)
- Teillauf: nur die zuletzt roten Pruefungen   (nur nach einem roten Teillauf)
- gelaufen: <Kommando> → <Ergebnis>, <Dauer> — <Grund>
- hinweis: <Datei und Grund>   (je Fund einer Hinweis-Pruefung, direkt unter ihrer Zeile)
- ausgelassen: <Kommando> → <Grund>
- teilweise: <Kommando> → <n> von <m> Tests   (ein Testkommando, das beim Abschluss nur die Tests des Pakets gefahren hat)
- ausgelassen: <Kommando> → wartet auf den Integrationslauf
- ausgelassen: <Kommando> → keine Datei des Pakets
- bei `leeresPaket`: keine Pruefung, weil nichts veraendert wurde
- Szenario „<Titel>“ → Test <Testname>   (je Szenario, das das Paket aus dem Fachplan uebernommen hat)

### Hinweise
- <verbleibende Risiken, offene Punkte, manuelle Folgeschritte>

### Entscheidungen
- E1: <Frage>. Gewählt: … Verworfen: … Grund: … Rückbau: …
```

`### Entscheidungen` entfaellt, wenn es nichts zu entscheiden gab; sonst traegt der Block die Eintraege im Format aus Regel `R-decision-format`.
