---
name: implement-next
description: Replaces step 5 with a finer gait: works off exactly one Ready issue (the given #N, otherwise the top one in board order), commits locally, does not push, and ends afterwards. Use this skill when the user invokes /implement-next or exactly one Ready issue is to be implemented (e.g. one per session in an unattended run).
user-invocable: true
---
<!-- SPDX-License-Identifier: MIT -->

# Implement Next

Kapitel interaktiv: documents, implementation, server
Kapitel unbeaufsichtigt: documents, implementation, runner

Vor dem ersten Schritt liest die Sitzung den Kern `.claude/CLAUDE-workflow.md` und genau die Kapitel ihrer Zeile unter `.claude/workflow/<name>.md`, unbeaufsichtigt (gesetztes `KIT_AGENT_MODEL`) die der zweiten, sonst die der ersten. Die erste Ausgabe ist die Zeile `Geladen: Kern, documents, implementation, server`, unbeaufsichtigt `Geladen: Kern, documents, implementation, runner`.

Ersetzt Schritt 5 durch eine feinere Gangart: **Genau ein** Ready-Issue wird vollständig umgesetzt, lokal committet und nach In review verschoben — danach endet der Skill. Welches Issue, entscheidet das Argument: mit `#N` ist es verbindlich vorgegeben, ohne Argument ist es das oberste in Ready. Kernbaustein des unbeaufsichtigten Betriebs (der Runner startet pro Issue eine frische Session mit `/implement-next #N`), interaktiv genauso nutzbar („mach genau eins").

## Vorbedingung

Die Konfiguration liegt in `.claude/workflow.config.json` (im Repository, gilt fuer alle) und wird optional durch `.claude/workflow.config.local.json` ergaenzt (nicht im Repository, nur persoenliche Felder: `reviewModel`, `reviewCommand`, `reviewScope`, `triggers`, Token-Pfade). Issue #207.

Relevantes Feld:
- `mainBranch`: Branch für lokale Commits (Default: `main`)

**Feste Zeilen.** Überschriften, Marker, Review- und Einarbeitungs-Köpfe und Fundblock-Zeilen, die dieser Skill in Dokumente, Kommentare oder Markerzeilen schreibt, stehen hier deutsch. Vor dem ersten Schreiben `node .claude/kit/board.mjs names` aufrufen: Das Feld `lines` nennt je deutscher Zeile die Fassung der Projektsprache, und der Skill schreibt die ausgegebene Fassung. Eine Zeile mit veränderlichem Rest (`## Einarbeitung, Runde 2`) steht dort mit ihrem festen Anfang, eine Überschrift mit `## ` davor gilt auf jeder Ebene, und was `names` nicht nennt, bleibt, wie es hier steht.

## Ablauf (genau ein Issue)

### 0. Issue dieses Laufs bestimmen

```bash
node .claude/kit/board.mjs issue list --status ready
```

Gibt die Issues in der Reihenfolge der Ready-Spalte des Boards (oben zuerst; nur der lokale Datei-Tracker liefert numerisch nach ID). Welches davon dran ist, hängt am Aufruf:

**Mit Argument (`/implement-next #N`, auch `/implement-next N`) — verbindlicher Auftrag.** Das Issue ist vorgegeben und wird **nicht** neu gewählt, unabhängig davon, an welcher Position es in Ready liegt. Ob es begonnen werden darf, sagt der Auftrag (unten). Liegt es nicht (mehr) in Ready, endet der Skill ergebnislos mit dieser Meldung, ohne ein Ersatz-Issue zu nehmen:

> "Issue #N liegt nicht (mehr) in Ready — kein Ersatz-Issue, Ende."

Nie auf das oberste Ready-Issue ausweichen. Der Auftraggeber (unbeaufsichtigt der Runner) hat bereits gefiltert — nach Routing-Label, Abhängigkeiten und Board-Reihenfolge — und misst den Erfolg an genau diesem Issue. Eine eigene Auswahl erzeugt eine zweite Wahrheit darüber, was dran ist: Sie umgeht die Freigabe des Menschen (ungelabelte Issues) und lässt den beauftragten Vorgang fälschlich als Fehlschlag ins Backlog wandern.

**Ohne Argument (interaktiv).** Das **erste** Element der Liste ist das Issue dieses Laufs — nicht numerisch umsortieren, keine eigene Auswahl treffen.

Wenn Ready leer ist:

> "Ready ist leer. Nichts zu tun."

Ohne Fehler enden.

**Auftrag holen — ein Aufruf, vor jedem Zug:**

```bash
node .claude/kit/board.mjs issue brief <id>
```

Der Auftrag liefert in einem Zug das **Urteil** (`darf beginnen` oder `darf nicht beginnen` samt Grund) mit seiner **Folge**, dazu die Aufgabe mit Kommentaren, die Plan-Entscheidungen im Wortlaut, den fachlichen Anlass, die Geschwister mit Spalte, die Voraussetzungen und die Lücken. Er läuft **vor** Schritt 1: Er erwartet die Karte in Ready, nach dem Zug nach In progress lautete seine Folge `bleibt`. Gehandelt wird allein nach der Folge. Die Prüfungen dahinter — die Titel-Präfixe `[Requirement]`, `[Idea]`, `[Plan]` und `[Human]`, das Label `kit:clarify`, das Label `kit:protected` und die geschützten Dateien, die das Paket nennt, die Spalte, die Voraussetzungen — und die Wortlaute der Backlog-Kommentare stehen in `kit/board.mjs`, nicht in diesem Skill:

- **`beginnen`** — weiter mit Schritt 1.
- **`bleibt`** — die Karte wird nicht bewegt und nicht kommentiert. Der Skill meldet den Grund aus dem Urteil; liegt die Karte nicht (mehr) in Ready, mit der Meldung oben. Mit Argument endet er damit ergebnislos, ohne Argument geht er zum nächsten Ready-Issue.
- **`aufDemServer`** (Pro) — der Server ist der Rechner des Projekts, hier beginnt keine Umsetzung (Regel `R-server-start-request`). Für die Karte in Ready schreibt der Skill den Startauftrag; sie wird nicht bewegt und sonst nicht kommentiert:

  ```bash
  node .claude/kit/board.mjs issue start-request <id>
  ```

  Er nennt das Urteil mit dem Namen des Servers und endet, mit und ohne Argument. Scheitert der Aufruf, nennt er dessen Grund dazu.
- **`backlog`** — die Karte ist keine Umsetzungsaufgabe oder trägt eine offene Frage an einen Menschen. Der Kommentar, den der Auftrag unter „Kommentar fuer die Karte (woertlich)" liefert, geht unverändert ans Issue, danach zieht die Karte nach Backlog:

  ```bash
  node .claude/kit/board.mjs issue comment <id> --text '<Kommentar aus dem Auftrag, woertlich>'
  ```

  ```bash
  node .claude/kit/board.mjs issue move <id> backlog
  ```

  Mit Argument endet der Skill danach ergebnislos — der Auftrag lautete auf genau dieses Issue. Ohne Argument geht er zum nächsten Ready-Issue (bzw. endet ohne Fehler, wenn keines bleibt).

- **`geschuetzt`** — das Paket nennt eine geschützte Datei, die nur ein Mensch schreiben darf, und ist nicht freigegeben. Es wird nicht begonnen, keine Datei wird angefasst. Die Schritte nennt auch der Grund im Urteil, in dieser Reihenfolge — zuerst nach Backlog:

  ```bash
  node .claude/kit/board.mjs issue move <id> backlog
  ```

  Dann das Label:

  ```bash
  node .claude/kit/board.mjs issue label add <id> kit:protected
  ```

  Ein Fehlschlag dieses Aufrufs wird gemeldet und hält nicht auf. Danach geht der Kommentar ans Issue, den der Auftrag unter „Kommentar fuer die Karte (woertlich)" liefert, als letzte Zeile ergänzt um die Label-Zeile, die den Ausgang vermerkt: `Label kit:protected gesetzt`, oder `Label kit:protected nicht gesetzt`, wenn der Aufruf davor scheiterte. Nur die erste gibt das Paket später frei. Der Kommentar geht nach der Transportregel (Regel `R-board-text-via-file`): Datei `<tmpdir>/<id>-geschuetzt.md` stückweise per Shell anlegen, dann

  ```bash
  node .claude/kit/board.mjs issue comment <id> --text-file <tmpdir>/<id>-geschuetzt.md
  ```

  Mit Argument endet der Skill danach ergebnislos — der Auftrag lautete auf genau dieses Issue. Ohne Argument geht er zum nächsten Ready-Issue (bzw. endet ohne Fehler, wenn keines bleibt).

**Das Label `kit:clarify` wird dabei nie entfernt.** Die Maschine darf es setzen, abnehmen darf es nur der Mensch (Plan #368, A4) — ein Lauf, der sein eigenes `kit:clarify` abraeumen duerfte, koennte sich selbst freigeben.

**Auch `kit:protected` wird nie entfernt.** Die Maschine setzt es, abnehmen darf es allein der Mensch, nachdem er die geschützte Änderung selbst vorgenommen hat — erst damit gilt das Paket beim nächsten Anlauf als freigegeben.

Ob ein Ready-Issue geprueft wurde, ist keine Frage dieses Skills — Ready ist das GO.

### 1. Issue nach In progress verschieben

```bash
node .claude/kit/board.mjs issue move <id> in_progress
```

**Pro.** **In einer Paket-Arbeitskopie.** Ist `KIT_PACKAGE_WORKTREE=1` gesetzt, setzt der Runner das Paket gleichzeitig mit anderen in einer eigenen Arbeitskopie um, und die Karte bleibt bis zur Übernahme in Ready (Plan #1404, E5, E18). Dann gilt dreierlei anders: Der Skill zieht die Karte **nicht** nach In progress (dieser Schritt entfällt), er committet in Schritt 5 auf den losgelösten Kopf der Arbeitskopie, ohne einen Branch anzulegen oder zu wechseln, und er meldet in Schritt 6 mit `issue report <id> … --no-move`. `--no-move` legt den Bericht ab, ohne die Karte zu ziehen, und nimmt den Start der Arbeitskopie aus `KIT_PACKAGE_BASE` als Bezugspunkt für Laufzeile und Commit-Suche; beide Variablen setzt der Runner, die Session nie.

**Pro.** **Behebung einer Fundkarte.** Ist `KIT_FINDING_FIX=1` gesetzt, behebt der Veröffentlichungslauf eine Karte mit `kit:review-finding` aus seiner ersten Runde; auf diesem Weg zieht das Kit sie nie nach Ready (anders als eine technische Nacharbeit, die das Kit nach Zustimmung selbst freigibt: Regel `R-stop-go`, ausgeführt als R-pacer-follow-ups im Kapitel `remote-operation`), der Runner hat sie aus dem Backlog nach In progress gezogen. Dann erwartet `issue brief <id>` die Karte in In progress, die Meldung „liegt nicht (mehr) in Ready“ aus Schritt 0 gilt nicht, und Schritt 1 entfällt. Die Variable setzt der Runner, die Session nie.

**Pro.** **Fortsetzung am erschöpften Kontingent.** Ist `KIT_SESSION_RESUME=1` gesetzt, endete die vorige Sitzung zu dieser Karte am erschöpften Kontingent, und der Runner setzt die begonnene Aufgabe nach dem Warten fort (Kapitel `server`, „Warten auf Kontingent“). Der Auftrag nennt das in einer Zeile `Fortsetzung:`. Die Session setzt auf dem Stand der Arbeitskopie fort, den die vorige hinterließ, statt neu zu beginnen. Außerhalb einer Paket-Arbeitskopie erwartet `issue brief <id>` die Karte dann in In progress, und Schritt 1 entfällt; nennt der Auftrag `Spalte: ready`, endete die vorige Sitzung vor dem Zug, und Schritt 1 läuft wie sonst. In einer Paket-Arbeitskopie bleibt die Karte in Ready, und Schritt 1 entfällt. Die Variable setzt der Runner, die Session nie.

### 2. Issue vollständig lesen

Gelesen wird der Auftrag aus Schritt 0. Er trägt Aufgabe, Kommentare und Zusammenhang schon: Ein weiteres `issue get` für die Karte, den Plan oder die fachliche Quelle braucht es nicht, und seine Ausgabe wird nicht per `node -e` oder `jq` zerlegt. Was er unter „Lücken" nennt, fehlt wirklich und wird nicht still ergänzt. Lies alle Abschnitte der Aufgabe. Implementiere **gegen das Issue**, nicht gegen den Chat. Was im Issue steht, wird gebaut. Was nicht drinsteht, bleibt draußen.

**Trägt das Issue eine Zeile `Empfohlenes Modell: <name>` oder `Aufgabenstufe: <schwer|mittel|leicht>`, nenne sie** — zusammen mit dem Hinweis, dass die laufende Sitzung ihr Modell nicht wechselt. Beide sind eine Angabe, keine Anweisung: Unbeaufsichtigt wirkt sie von selbst (der Runner startet die Session der Karte damit), interaktiv wählt der Mensch sein Modell selbst und sitzt ohnehin daneben. **Kein Halt, keine Rückfrage, keine Änderung am Ablauf** — wer eine laufende Sitzung für eine Empfehlung zum Neustart auffordert, kostet mehr, als die Empfehlung wert ist.

**Trägt das Paket einen Vermerk mit dem Anker `## Nachtlauf: wartende Sitzung`, `## Nachtlauf: Zeitgrenze erreicht` oder `## Nachtlauf: an einer Pruefung festgefahren`, nenne ihn** — dann wurde es schon einmal angefangen, und der zuletzt bekannte Stand steht im Vermerk. Der zweite Anker sagt zusaetzlich, dass der vorige Lauf an der Sitzungszeitgrenze endete, der dritte, dass die Bremse ihn an einer immer gleich gescheiterten Pruefung beendete; der Vermerk nennt Pruefung und Fehler. **Kein Halt, keine Ruecksprache**, nur die Meldung: Wer den Vermerk verschweigt, macht stillschweigend auf halbem Weg weiter.

### 3. Implementieren

- TDD: Tests zuerst schreiben und rot laufen lassen, dann gegen die Tests implementieren, bis grün
- Bestehende Muster und Funktionen wiederverwenden
- Kein Feature, keine Refactoring, keine Abstraktion die das Issue nicht verlangt
- Bei UI-Änderungen: Dev-Server starten, Golden Path und Edge Cases durchklicken
- Bei neuer oder geänderter Logik: abgedeckt oder begründet ausgeschlossen gemäß der Coverage-/Qualitäts-Policy des Projekts (siehe Projekt-Guide bzw. `workflow.config.json`). Untestete Logik nie stillschweigend ausschließen, Schwellen nie senken, nur damit ein Gate grün wird.
- Wiederkehrende, klassenweite Modell-Fehler (veraltete Idiome, abgekündigte APIs) nicht nur an den Fundstellen fixen: als harte Lint-/Compiler-Leitplanke für die `buildChecks` vorschlagen, aus vorhandenen Annotationen abgeleitet (z. B. `@typescript-eslint/no-deprecated`, Java `-Xlint:deprecation` mit `-Werror`) statt als handgepflegte Verbotsliste oder Bitte in einer CLAUDE-`*`.md — siehe das Leitplanken-Prinzip in Regel `R-guardrail-model-errors-in-gate`.
- Lang laufende Build-, Test- und Mutationstest-Kommandos (`mvn verify`, PIT, Testcontainers-ITs) mit explizit gesetztem, großzügigem Timeout aufrufen statt mit dem generischen Default — siehe die Timeout-Leitplanke in Regel `R-guardrail-generous-timeout`.
- Einen im Hintergrund gestarteten Pflichtcheck vor Abschluss des Berichts immer aktiv abwarten — nie mit einer bloßen Ankündigung wie "ich melde mich, sobald der Lauf durch ist" enden, siehe die Leitplanke zum Hintergrund-Check in Regel `R-guardrail-waiting`.
- Allgemeiner, und darum die Regel hinter der Zeile davor: **Keine Session endet mit laufender eigener Arbeit** — gleich welcher, nicht nur bei einem Pflichtcheck. Wer einen langen Lauf angestossen hat, wartet auf sein Ergebnis oder bricht ihn ab und meldet den Abbruch als Fehlschlag; eine Schlussmeldung, die nur sagt, dass noch gewartet wird, ist kein Abschluss, sondern der Fehlschlag selbst (Issue #754). Wer wartet, prueft dabei zweierlei: ob das Ergebnis da ist und ob der Lauf **noch existiert** — eine Warteschleife ohne die zweite Pruefung wartet im Fehlerfall ihre volle Laenge ab, und ein Lauf, den es nicht mehr gibt, ist ein Fehlschlag und wird als solcher gemeldet, nicht als Zeitablauf (Issue #983).
- **Pro.** Ohne Aufsicht (gesetztes `KIT_AGENT_MODEL`) gibt es keine Hintergrundarbeit: Der Hook `bash-check` weist einen Bash-Aufruf mit `run_in_background` ab (Issue #1081) — den Befehl im Vordergrund aufrufen und auf ihn warten. Interaktiv bleibt Hintergrundarbeit erlaubt.
- **Pro.** Meldet `checks.mjs run` `Pruefung festgefahren:` (Exitcode 3), endet die Sitzung ohne weitere Änderung: kein Fix, kein weiterer Lauf, kein Commit, kein Bericht. Die Bremse greift nur unbeaufsichtigt; den Rest — Stash, Vermerk `## Nachtlauf: an einer Pruefung festgefahren`, Backlog — übernimmt der Runner. Interaktiv meldet derselbe Lauf nur `Hinweis: festgefahren an …`, und der Mensch entscheidet.
- Nach jedem erledigten Punkt des Akzeptanzkriteriums eine eigene Ausgabezeile `FORTSCHRITT: AK<n> — <halber Satz>` schreiben, in laufendem Text waehrend der Arbeit und nicht am Ende gesammelt. `<n>` ist die Position des Punkts in der Aufzaehlung unter `## Akzeptanzkriterium`, ohne den Block `### Manuelle Pruefung` — die Kriterien sind im Vier-Abschnitt-Format unnummeriert. Grund: Am Zeitlimit wird die Sitzung gekillt, und nur was sie unterwegs gesagt hat, steht nach dem Ende des Laufs im Protokoll.

**Nur die Tests des Pakets laufen lassen.** Die volle Suite ist der teuerste Einzelposten einer Session — sie mehrfach zu starten, kostet Minuten und bringt nichts dazu:

1. Während der Arbeit laufen nur die Tests, die das Paket berührt — gezielt per Datei oder Filter des Test-Runners, zum Beispiel `node --test test/<datei>.test.mjs`. Dazu gehören auch die Tests dessen, was von der geänderten Datei abhängt — nicht nur die der Datei selbst. Gibt es die dafür nur als vollständige Gruppe, fährt die Session sie über `node .claude/kit/checks.mjs run --area <name>`; das ist dann kein Verstoß gegen die Zehn-Minuten-Marke, sondern der vorgesehene Weg.
2. Die volle Suite startet die Session nicht selbst. Der eine volle Lauf ist `node .claude/kit/checks.mjs run --finish <kartennummer>` vor dem Commit. Sein Block `Fuer den Abschlussbericht:` beginnt mit der Zeile `Wartezeit:`, die wie der Rest wortgetreu in den Bericht geht. Die Abschlussprüfung wiederholt eine rote Prüfung selbst einmal auf demselben Stand, außer einer mit `"retry": false` in `buildChecks` — die Session wiederholt sie nicht zusätzlich; eine `Gewackelt:`-Zeile geht wortgetreu in den Bericht, und das Paket geht wie gewohnt nach In review.
3. Ein zweiter `checks.mjs run` auf **unverändertem Stand** fährt kein Kommando mehr: Das Kommando übernimmt das Ergebnis des vorigen Laufs samt Exitcode und meldet das — nur ein grünes; ein rotes misst es neu, weil seine Ursache außerhalb der versionierten Dateien liegen kann. `--fresh` erzwingt den echten Lauf.
4. Hinweis dazu: Wer die Ausgabe eines langen Laufs mehrfach auswerten will, schreibt sie am einfachsten einmal in eine Datei außerhalb des Projektverzeichnisses (`<tmpdir>/…`, den Pfad wörtlich wie in der Transportregel) und liest sie daraus.
5. Die vorab laufenden Prüfungen (`upfront`) zeigen alle ihre Funde in einem Anlauf; die Sitzung korrigiert alle, bevor sie den Abschlusslauf erneut startet. Ist `checks.mjs run` rot, genügt nach der Korrektur derselbe Aufruf `checks.mjs run --finish <kartennummer>`. Er fährt die Prüfungen, die rot waren, und die, deren Bereich die Korrektur berührt; jede andere behält ihr grünes Ergebnis, und ein voller Lauf folgt nicht mehr. `--fresh` fährt alles. Gezielte Einzeltests während der Korrektur bleiben erlaubt.

Den Abschnitt „Entscheiden statt fragen“ samt dem Halt an einer Stopp-Frage und dem Rückfall bei einer abgewiesenen geschützten Datei beschreibt `fallbacks.md` neben diesem Skill (`.claude/skills/implement-next/fallbacks.md`); vor dem Umsetzen liest der Skill die Datei und handelt, wie sie es sagt.

Die Schritte 4 bis 6 — Prüfungen vor dem Commit, lokal committen, Abschlussbericht und In review — beschreibt `finish.md` neben diesem Skill (`.claude/skills/implement-next/finish.md`); vor Schritt 4 liest der Skill die Datei und fährt die Schritte, wie sie dort stehen.

### 7. Ende

Nach dem Abschlussbericht endet der Skill — **kein weiteres Issue**, auch wenn Ready noch gefüllt ist. Die nächste Runde startet der Mensch (erneut `/implement-next` oder `/implement-ready` für den Rest) bzw. unbeaufsichtigt der Runner mit einer frischen Session.

### Stand des Vorhabens

Hat dieser Lauf das letzte offene Paket eines Vorhabens nach In review gebracht — ein Paket mit `Plan: Issue #M`, und keine andere Karte mit derselben Zeile steht laut `node .claude/kit/board.mjs issue list` noch in Backlog, Ready oder In progress —, beginnt die Schlussmeldung mit dem Abschnitt `## Stand des Vorhabens`:

1. **Was der Mensch jetzt sieht** — was sich für jemanden, der die Software benutzt, sichtbar geändert hat, in wenigen Sätzen.
2. **Was vom Anlass nicht enthalten ist** — jedes Ziel und jedes fachliche Akzeptanzkriterium der fachlichen Quelle, das kein Paket hergestellt hat, und bei einer `Vorlage:`-Zeile jede Abweichung von der Vorlage. „Nichts" steht dort nur nach einem Abgleich Punkt für Punkt.
3. Erst danach Commits, Checks und Hinweise.

Die fachliche Quelle kommt aus der Zeile `Fachliche Quelle: Issue #N` des Plans `#M`, geholt mit `node .claude/kit/board.mjs issue get <N>` — nie aus dem Gespräch. Grün heißt „erfüllt, was aufgeschrieben wurde", nicht „erfüllt, was gemeint war"; wer das Fehlende weiter unten liest, hält das Vorhaben für fertig. Ein Paket ohne `Plan:`-Zeile gehört zu keinem Vorhaben, der Abschnitt entfällt. Hat der Plan `#M` keine Zeile `Fachliche Quelle:`, gilt Punkt 2 gegen `## Ziel` und `## Geplante Aenderungen` des Plans selbst, und der Abschnitt sagt, dass gegen den Plan abgeglichen wurde. Unbeaufsichtigt steht derselbe Abschnitt am Anfang des Abschlussberichts des letzten Pakets.

Die Ursprungsdokumente zieht `issue report` selbst nach: Die Abschlussmeldung nennt die Zeilen aus dem Feld `ursprung` seiner Ausgabe (gewandert, lag bereits, nicht nachgezogen samt Kommando), und die Session bewegt Plan und fachliche Anforderung nie selbst. Das Urteil der Session gilt für den Abschnitt `## Stand des Vorhabens`, das des Kits für die Bewegung; beide folgen derselben Spaltenregel, und weichen sie ab (`ursprung.durch` ist false, obwohl der Abschnitt steht), nennt die Abschlussmeldung das.

## Stop-Punkte

- Fachliche Issues (`[Requirement]`-Titel), Ideen (`[Idea]`-Titel), Plandokumente (`[Plan]`-Titel) und Menschenschritte (`[Human]`-Titel) implementieren: nie — kommentiert zurück nach Backlog
- Pushen: nie ohne getippte Phrase (`push main` oder `push sicherung`, Regel `R-stop-backup`)
- Backlog nach Ready ziehen: nie — das ist Mannes GO. Ausnahme, ausschliesslich in der Umsetzungsstufe der Kette unter Variante B: Dort zieht der Runner die Arbeitspakete der gekennzeichneten Karte selbst nach Ready und beginnt ihre Umsetzung ohne Freigabe je Paket. Das GO hat der Mensch an der gekennzeichneten Karte gegeben — an der fachlichen Anforderung oder am Plandokument —, als er sie fuer Variante B kennzeichnete. Ausserhalb dieser Stufe gilt der Satz davor ohne Einschraenkung — auch fuer Pakete einer Karte, die frueher unter Variante B lief. Eine zweite Ausnahme gilt in Pro-Projekten: Eine Reparaturkarte mit dem Label `kit:repair`, die der Reparatur-Kreislauf aus einem roten Ergebnis der Pruefung je Karte angelegt hat, zieht der Runner selbst nach Ready und setzt sie ohne GO um, auch wenn gerade niemand einen Lauf gestartet hat; sie behebt nur einen Fund dieser Pruefung, jede andere Karte desselben Plans bleibt gesperrt, und nach gruener Nachpruefung steht sie in In review (Kreislauf: „Unbeaufsichtigter Betrieb (optional)“, Absatz zur Pruefung je Karte).
- Issues auf Done setzen: nie — das macht der Mensch nach seinem Test
- Issue-schließende Commit-Keywords (`Closes`/`Fixes`/`Resolves #N`): nie — sie schließen das Issue beim Push/Merge und die Board-Automation zieht es nach Done, bevor getestet wurde. Nur `Refs #N` verwenden.
- Mehr als ein Issue abarbeiten: nie — dafür ist `/implement-ready` da.
- Bei einem übergebenen `#N` ein anderes Issue bearbeiten: nie — liegt es nicht mehr in Ready, endet der Lauf ergebnislos.
