<!-- SPDX-License-Identifier: MIT -->
# Kapitel maintenance — Pflege des Prozesses

Was nicht als Pro gekennzeichnet ist, gehört zu Community.

## Regel im Text oder Regel im Werkzeug

<!-- rule: R-rule-kinds -->

Jede Regel einer mitgelieferten Anweisung ist von einer von zwei Arten. Die Art entscheidet, wo sie hingehoert.

<!-- rule: R-operating-instruction -->

**Bedienvorgabe.** Sie sagt, wie ein Werkzeug zu bedienen ist. Ihre Befolgung ist an Ausgabe oder Ergebnis ablesbar, und ein Werkzeug koennte sie an der Stelle des Lesers ausfuehren. Beispiel: den echten Rueckgabewert des Pruefkommandos lesen, nicht den einer Kette, die der Leser um den Aufruf baut. Eine Bedienvorgabe gehoert ins Werkzeug — im Text ist sie eine Bitte, die jede Session neu befolgen muss.

<!-- rule: R-judgment-rule -->

**Urteilsregel.** Sie verlangt eine Entscheidung oder Haltung im Einzelfall. Beispiel: liegt der Coverage-Report unter dem vereinbarten Ziel, das als Signal ausweisen statt es still durchzuwinken. Eine Urteilsregel bleibt im Text — ein Werkzeug koennte sie nur erraten.

<!-- rule: R-mixed-rules-split -->

**Gemischte Regeln werden zerlegt, nicht gerundet.** Die Zeitrahmen-Regel fuer lange Pruefkommandos traegt beides: „ein Abbruch an der Uhr erscheint als Fehlschlag" ist eine Bedienvorgabe und erzwingbar — das Werkzeug hinterlaesst dann eine unabgeschlossene, ungruene Zusammenfassung. „Setze einen grosszuegigen Zeitrahmen" ist eine Urteilsregel und bleibt im Text, weil ein Werkzeug sich nicht mehr Zeit geben kann, als sein Aufrufer einraeumt.

<!-- rule: R-kind-not-transferability -->

**Die Art sagt nichts ueber die Ueberfuehrbarkeit.** Eine Bedienvorgabe wird nicht zur Urteilsregel, nur weil ein Werkzeug sie nur teilweise sicherstellen kann. Der ueberfuehrbare Teil wandert, der Rest bleibt benannt im Text — und bleibt eine Bedienvorgabe.

<!-- rule: R-yardstick-scope -->

Der Massstab gilt fuer alle mitgelieferten Anweisungen, auch fuer die, die heute unveraendert bleiben: Er ist die Quelle, gegen die eine Anweisung gelesen wird, nicht nur eine Notiz zu der einen, die gerade umgestellt wird.

<!-- rule: R-lint-config-justifies-itself -->

**Die Lint-Konfiguration begruendet sich selbst.** Wann eine wiederkehrende Fundklasse zur Leitplanke wird, wie ihre Aufnahme laeuft und wie ueber ganze `recommended`-Sets entschieden ist, gehoert in den Kopf der Lint-Konfiguration des Projekts, neben die Regeln selbst — nicht hierher.

---

## Werkzeuge neben dem Prozess

<!-- rule: R-tools-beside-process -->

Die acht Schritte oben sind der Prozess aus dem Whitepaper. Was hier steht, ist Werkzeug des Kits: hilfreich, oft benutzt — aber **ohne diese Skills laeuft der Prozess auch**. Sie tragen deshalb keine Nummer; eine Nummer wuerde eine Reihenfolge und eine Pflicht behaupten, die es nicht gibt.

<!-- rule: R-tools-supplementing -->

**Ergaenzen den Prozess**

| Skill | Wofuer |
|-------|--------|
| `/session-start` | Session-Start: Memory-Vault laden, Projektstand holen |
| `/triage` | Idee mit dem Menschen durchsprechen und auf die gewaehlte Bahn bringen |
| `/requirement` | Anforderung als fachliches Issue zum Groomen mit dem PO |
| `/issue-review` | fachliche Anforderung, Plandokument **oder** Arbeitspaket pruefen lassen — ein Kommando, drei Stufen |
| `/groom` | offene Fragen eines geprüften Fachplans mit dem PO entscheiden: alle auf einmal mit Empfehlung, der Mensch widerspricht nur, wo nötig |
| `/resolve-halt` | einen Halt mit dem Menschen besprechen, in Pro auch einen des automatischen Durchlaufs; schreibt nichts an die Karte |
| `/retro` | KI-Retrospektive, Memory konsolidieren |
| `/document` | Session-Ende: Tageslog und Projektnotiz schreiben |

<!-- rule: R-tools-replacing-steps-2-3 -->

**Ersetzt Schritt 2 und 3**

| Skill | Wofuer |
|-------|--------|
| `/task` | Anforderung ohne Abwaegungsbedarf als einzelnes Arbeitspaket `[Task]` |

<!-- rule: R-tools-replacing-step-5 -->

**Ersetzen Schritt 5 durch eine feinere Gangart**

| Skill | Wofuer |
|-------|--------|
| `/implement-next` | genau ein Ready-Issue statt der ganzen Spalte |
| `/implement-test` | nur die roten Tests, Stopp vor der Implementierung |
| `/implement-done` | Implementierung gegen die vorbereiteten roten Tests |

---

## Aufwand des Prozesses

<!-- rule: R-effort-report -->

**Pro.** Jeder unbeaufsichtigte Lauf schreibt seine Auswertung nach `.claude/aufwand.md`; sie liegt dort vollstaendig, auch wenn nichts auffaellt. Ein Befund erscheint unaufgefordert an genau zwei Stellen: im Abschlussblock des Laufprotokolls `.claude/night-run-<datum>.log` und zu Beginn von `/push-main`. Der Befund haelt nirgends etwas auf und ist kein Gate. Zu Beginn jedes Laufs loescht der Runner die Tagesprotokolle `.claude/night-run-<datum>.log` und die Laufordner unter `.claude/protokolle/`, die aelter sind als `night.logRetentionDays` Tage (Vorgabe 14); `night-run-*.json` und die `.tsv`-Dateien mit den Kennzahlen bleiben.

<!-- rule: R-effort-terms -->

**Pro.** Drei Begriffe tragen die Auswertung: **Nachdenken** ist die Zeit, in der das Modell arbeitet; **Werkzeugarbeit** ist die Zeit, in der etwas anderes fuer den Lauf arbeitet; eine **Pruefung** ist ein Eintrag aus `buildChecks`, mehrfache Ausfuehrungen desselben Eintrags werden zusammengefasst. Zeit, die sich keiner Seite zuordnen laesst, ist ein dritter, eigener Posten.

<!-- rule: R-implementation-target-mark -->

**Pro.** Ein eigener Block weist die **Zielmarke der Umsetzung** aus: wie viele Umsetzungen ueber der Marke des jeweiligen Laufs liegen und um wie viel, gemittelt ueber die Ueberschreitungen. Zeitabbrueche stehen darin getrennt und gehen in kein Mittel ein — ihre Fertigstellungsdauer ist unbekannt.

<!-- rule: R-effort-config -->

**Pro.** Laufzahl und Schwellen stehen optional im Config-Block `workload`; fehlt er, gelten die eingebauten Vorgaben.

---

## Wirksamkeit der Pruefungen

<!-- rule: R-effectiveness-report -->

**Pro.** Was die Pflichtpruefungen einbringen, steht in `.claude/wirksamkeit.md` fuer Menschen und in `.claude/wirksamkeit.json` fuer die Ausgabestellen; beide liegen dort vollstaendig, auch wenn nichts auffaellt. Je Pruefung steht dort, wie oft sie lief, wie oft sie beanstandete und wie viel Zeit sie kostete, dazu die Ruecklaeuferquote aus „In review". Ein Befund erscheint unaufgefordert an denselben zwei Stellen wie der Aufwands-Befund: im Abschlussblock des Laufprotokolls und zu Beginn von `/push-main`. Der Befund haelt nirgends etwas auf und ist kein Gate.

<!-- rule: R-effectiveness-terms -->

**Pro.** Vier Begriffe tragen die Auswertung: eine **Ausfuehrung** ist ein Lauf einer Pruefung fuer ein Arbeitspaket — eine Zeile im Ausfuehrungsprotokoll; ein **Lauf** ist ein unbeaufsichtigter Lauf; **beanstandet** heisst, dass eine Ausfuehrung nicht gruen endete — eine Pruefung, die gar nicht erst startete, ist keine Ausfuehrung; ein **Ruecklaeufer** ist jede Bewegung aus „In review" zurueck, gleich wer sie ausloest. Daraus folgt der Unterschied, auf den es ankommt: „nie beanstandet" ist ein Ergebnis vieler Ausfuehrungen, „nicht gelaufen" ist gar keines — nur das erste sagt etwas ueber die Pruefung. Ein **Wackler** ist eine Pruefung, die bei der einmaligen Wiederholung erst rot und dann gruen war: Ein solches Paar zaehlt als ein Wackler und nicht als Beanstandung; Rot, das bei der Wiederholung rot blieb, zaehlt als eine Beanstandung, Rot ohne Wiederholung wie bisher, und uebernommene Ergebnisse erzeugen keine Faelle. Ab drei Wacklern im Zeitfenster ist eine Pruefung als **Reparaturkandidat** gekennzeichnet — eine Auskunft, kein Gate.

<!-- rule: R-completion-scope-metrics -->

**Pro.** Was die Verkleinerung des Abschlussumfangs einbringt, steht dort als eigener Kennzahlblock: die **mittlere Pruefzeit je Karte** — gerechnet ueber die **Abschlusslaeufe** dieser Karte —, daneben der Vergleichswert, den dieselben Laeufe ohne die Auslassungen des Abschlusses gekostet haetten, und je ausgelassener Pruefung, was sie beim Veroeffentlichen kostete. Bezugsgroesse ist die Karte, nicht der Lauf; ein Mittel je Lauf waere eine andere Zahl. Gezaehlt werden allein Abschlusslaeufe — Pruefzeiten waehrend der Arbeit und beim Veroeffentlichen bleiben draussen. Fehlt die Grundlage, steht dort „nicht gemessen" und keine 0. Wie der uebrige Bericht ist der Block eine Auskunft und kein Gate.

<!-- rule: R-effectiveness-config -->

**Pro.** Fenster, Quote und Mindestmengen stehen optional im Config-Block `effectiveness`; fehlt er, gelten die eingebauten Vorgaben.

<!-- rule: R-effectiveness-measurement-limits -->

**Pro.** Zwei Messgrenzen gehoeren zum Bild: Die Nachpruefung des Runners laeuft an `checks.mjs` vorbei und zaehlt darum nicht mit; die Salvage-Vorpruefung faehrt dagegen `checks.mjs` und zaehlt mit (seit Issue #919). Und eine Karte, die das Kit nie bewegt hat, steht nicht im Nenner der Ruecklaeuferquote — was ohne den Prozess entstand, misst er auch nicht.

---

## Befunddichte der Codeanalyse

<!-- rule: R-finding-density -->

**Pro.** **Befunddichte der Codeanalyse.** Die Regel gilt in Pro mit Prüfung je Karte im Build-Dienst (`pushCheck.location` `buildService`); in Community und in Pro ohne Build-Dienst ändert sich nichts. Bei jedem Urteil der Codeanalyse, grün wie rot, läuft der Messschritt „Funde der Codeanalyse messen“ (englisch „Measure code analysis findings“): Er schreibt die Funde des neuen Codes in der festen Form aus Regel `R-card-code-analysis` (`Befund:`, `Befunde unvollständig:`) und die Zeile `Geänderte Zeilen: <n>` (englisch `Changed lines: <n>`) — gezählt nur in Dateien, die die Codeanalyse beurteilt, ohne Tests — und endet grün; bei GitLab ist er ein eigener Job dieses Namens. Es zählen Funde der Arten `BUG`, `VULNERABILITY` und `CODE_SMELL`; `SECURITY_HOTSPOT` zählt nicht. Unvollständig ist ein Urteil bei `Befunde unvollständig:`, bei einem Fund ohne Art oder ohne Zeile `Geänderte Zeilen:`. Jeder Rechner hält seine Urteile seit der letzten Veröffentlichung in `.claude/befunddichte.json` fest. Als erstes Urteil einer Karte zählt das der ersten vollen Prüfung, die die Karte enthält, gleich auf welchem Rechner die Karte entstand und ob die Prüfung im Veröffentlichungslauf, bei `push main` oder von Hand lief. Enthält diese Prüfung mehrere Karten und lässt sich ein Fund keiner zuordnen, gilt der Grund `not-attributable` unten; die Herausnahme des Commits einer Fundkarte zählt wie jede Herausnahme (`cards-removed`). `worktree.mjs attempt` schließt beim Ausgang `pushed` die Messung ab, genau eine je Veröffentlichung, und schickt sie als Rohzahlen an den eingerichteten Toolbox-Tracker; ein gescheitertes Senden bleibt in der Warteliste und wird beim nächsten Durchgang wiederholt. Eine Messung zählt nicht und nennt dann ihren Grund: `no-measurement` (das Urteil trägt keine Messzeilen), `missing-before` (kein Urteil vor der ersten Ausbesserung), `missing-final` (kein Urteil über den veröffentlichten Stand), `cards-removed` (Karten vor dem Veröffentlichen herausgenommen), `incomplete` (ein Urteil ist unvollständig), `not-attributable` (die Funde lassen sich den Karten nicht zuordnen). Hat die eigene Analyse des Projekts geurteilt (Zeile `Analyse:` aus Regel `R-card-code-analysis`), trägt die Meldung `analysis` mit `own` und `analysisSince` mit dem Tag des Wechsels als `JJJJ-MM-TT`; fehlen beide, stammt die Messung aus SonarQube. Stammen erstes Urteil und veröffentlichter Stand aus verschiedenen Analysen, zählt die Messung nicht (`missing-before`) und trägt `analysis` mit `mixed`, dazu `analysisSince`. Die Messung ist eine Auskunft: Sie hält nichts an und gibt nichts frei.

---

## Config (.claude/workflow.config.json)

<!-- rule: R-config -->

Die Datei ist die einzige projektlokale Stelle, aus der die Skills lesen. Felder: `codeHost` (github | gitlab | local) und `issueTracker` (github | gitlab | local | toolbox); `buildChecks` mit optionalem `checkAreas` fuer bereichsbezogene Pruefungen, optionaler Stufenangabe `stage`, optionaler Guetemessung `quality` und optionalem `notAtCompletion` fuer Pruefungen, die der Abschluss eines einzelnen Arbeitspakets nicht tragen muss; `mutationCommand` (oder leer); `strictness` (`light` | `normal` | `strict`, Vorgabe `normal`) mit `strictnessOverrides` und `mutationQuality`, siehe „Strenge (strictness)"; `mainBranch` und `productionBranch`; `reviewScope` (`diff` oder `all`) und genau eines von `reviewCommand` (fremde CLI) oder `reviewModel`; `triggers` fuer GO, Push und Merge, dazu `triggers.hotfix` (Vorgabe `hotfix production`) und `triggers.rollback` (Vorgabe `rollback production`); `local.issuesDir`; **Pro:** `hotfixMinutes` (Zielmarke des Hotfix in Minuten, Vorgabe 20), `runsInstance` (`false` fuer ein Projekt ohne laufende Instanz, dann entfallen Rueckkehrpunkt-Halt und Zurueckkehren; Vorgabe `true`) und je `buildChecks`-Eintrag `deferOnHotfix` (die Pruefung laeuft beim Hotfix erst nach der Auslieferung; Vorgabe `false`); optional `issueReview` mit `reviewers`, `pairs` und `reviewStages`. Persoenliche Abweichungen gehoeren in `.claude/workflow.config.local.json`. Ein Beispiel je Stack und die Feldbeschreibung stehen in der Kit-Dokumentation, Abschnitt „Die Config-Datei". Eine Datei, die noch die deutschen Feldnamen traegt, wirkt weiter; das Kit schreibt nur die englischen.

**Was eine Einstellung ist.** Eine Einstellung gibt es nur, wo ein Projekt etwas entscheidet. Es gibt zwei Arten: „Beim Einrichten nötig“ — was das Kit nicht erraten kann und jedes Projekt selbst angibt — und „Vorgabe genügt“ — das Kit bringt eine passende Vorgabe mit, ein Projekt ändert sie, wenn es einen Grund hat. Keine Einstellung sind feste Vorgaben (Zeitgrenzen und Wiederholungen, Schwellen der Auswertungen, Kennzeichen am Board, getippte Phrasen), Werte, die das Kit aus einer anderen Einstellung ableitet, und Werte, die das Kit selbst verwaltet. Ein fester Wert gilt immer mit seinem Vorgabewert und lässt sich nicht setzen; steht er in der Datei, streicht das Kit ihn beim Laden. Welche Art eine Einstellung hat, legt allein der Katalog `kit/board/config-arten.mjs` fest, je Einstellung ein Eintrag; eine neue Einstellung bekommt dort ihre Art, bevor ein Leser sie nutzt. Das Update nimmt gesetzte feste Einträge aus der Datei und meldet je Eintrag den Namen, den bisherigen und den künftig geltenden Wert.

---

## Bestätigte Aufgabentafel

<!-- rule: R-confirmed-board -->

Das Kit sendet einen Zugangsschlüssel zur Aufgabentafel nur an die Adresse, die auf dem Rechner außerhalb des Projekts als bestätigt festgehalten ist: das Feld `host` in `<TBX_CONFIG_DIR | ~/.config/toolbox-cli>/config.json`, gleich aus welcher Zugangsquelle der Schlüssel stammt. Die Adresse in den gemeinsamen Einstellungen allein genügt nie. Dorthin führen das Einrichten, das Update, der Schritt `tracker confirm` des Board-Kommandos (`node .claude/kit/board.mjs tracker confirm`) und die Anmeldung mit `tbx auth login`, die denselben Ort schreibt. **Kein stilles Merken:** Bestätigen kann nur ein Mensch am Terminal, nie eine Sitzung (gesetztes `KIT_AGENT_MODEL` oder `KIT_APP_SESSION`); es gibt keine Option dafür, weitergeleitete Eingabe zählt nicht als Antwort, und die Vorgabe ist Nein. Bestätigen lassen sich nur `https://…` oder `http://` auf der eigenen Maschine (localhost, 127.0.0.0/8, [::1]). Fehlt die Bestätigung oder passt sie nicht zur Adresse der gemeinsamen Einstellungen, zeigen Sitzungsbeginn und Festschreiben die Meldung und laufen weiter; in Pro brechen automatische Läufe vor dem ersten Zugriff auf die Tafel ab und nennen den Grund auf dem Rechner und in der Desktop-App, nicht an der Tafel. Der Abschluss eines Pakets, dessen festgeschriebene Stellen weder bestätigt von der Tafel noch aus der Ablage `.claude/berichte/<n>.festgeschrieben.json` zu lesen sind, bleibt rot, und sein Commit gelingt nicht; jeder andere Commit gelingt. **Pro.** Die Prüfung der Einrichtung, `update run` und `update all` (höchstens eine Frage je Aufruf), der Taktgeber, der Veröffentlichungslauf und die Prüfung je Karte nennen dieselbe fehlende oder unpassende Bestätigung; die drei Läufe brechen vor dem ersten Zugriff auf die Tafel ab.

---

## Erlaubte Prüfprogramme

<!-- rule: R-allowed-reviewer-program -->

Ein fremdes Prüfprogramm aus `reviewCommand` oder `issueReview.reviewers`, gleich ob aus den gemeinsamen oder den persönlichen Einstellungen, startet nur, wenn der Mensch auf diesem Rechner genau diesen Aufruf erlaubt hat: das Programm an dem Ort, an dem es gefunden wird, und alle Angaben dahinter samt Lesegrenze. Ändert sich daran etwas, gilt die Erlaubnis nicht mehr; ändert sich nur das Programm selbst, gilt sie weiter. Prüfer mit `kind: claude` brauchen keine Erlaubnis. Die Erlaubnis liegt außerhalb des Projekts in `~/.config/claude-workflow-kit/pruefprogramme.json` und gilt auf dem Rechner für jedes Projekt; eine Änderung an den Einstellungen erlaubt nie etwas. **Nur ein Mensch erlaubt und nimmt zurück:** am Terminal mit `node .claude/kit/board.mjs reviewer confirm` und `reviewer revoke`, beim Einrichten und beim Update, nie eine Sitzung (gesetztes `KIT_AGENT_MODEL`, `KIT_APP_SESSION` oder `CLAUDECODE`). Die Vorgabe ist Nein, eine Option ohne Frage gibt es nicht. Nicht erlauben lassen sich ein Aufruf, dessen Programm oder genannte Datei im Projekt liegt, Starter wie `npx`, ein Interpreter wie `node` oder `python3`, der nicht als erste Angabe den absoluten Pfad eines Skripts außerhalb des Projekts trägt (sonst lädt er über `-m` oder `--require` Code aus dem Projekt nach), und Einträge mit Variablen, über die ein Programm fremden Code nachlädt. Ohne Erlaubnis fällt der Prüfer aus, und der Lauf geht weiter; Meldung und Sammelmeldung nennen Grund und Schritt. Läuft für eine Prüfung kein Prüfer, gilt sie nicht als erledigt. **Pro.** Erlauben und zurücknehmen kann der Mensch auch im Dialog der App, nur für den Rechner, auf dem sie läuft. Die Prüfung der Einrichtung nennt ein nicht erlaubtes Prüfprogramm mit dem Schritt; `update run` und `update all` fragen nach jedem noch nicht erlaubten Aufruf, je Aufruf des Updates höchstens einmal nach demselben.

---

## KI-Retro (alle 1-2 Wochen)

<!-- rule: R-retro -->

`/retro` startet die KI-Retrospektive. Vier Fragen:
- Wo hat die Mensch-KI-Zusammenarbeit gehakt?
- Welche Memory-Eintraege sind veraltet?
- Welche Workflow-Regel braucht eine Schaerfung?
- Was sagen die Zahlen? (gekippte Entscheidungen unbeaufsichtigter Laeufe, Stopp-Fragen, Anforderung bis GO, GO bis Push)

<!-- rule: R-retro-output -->

Output: konkrete Aenderungen an Memory-Dateien und CLAUDE*.md-Dateien, dazu die Kennzahlen als Tabelle.
