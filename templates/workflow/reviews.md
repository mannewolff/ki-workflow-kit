<!-- SPDX-License-Identifier: MIT -->
# Kapitel reviews — Prüfung von Fachplan und Plan

Was nicht als Pro gekennzeichnet ist, gehört zu Community.

## Prüfung von Fachplan und Plan

<!-- rule: R-reviewed-documents -->

Geprueft werden die fachliche Anforderung und das Plandokument: `/issue-review` laesst sie von Modellen lesen, die sie nicht geschrieben haben; wie viele das sind, sagt `reviewStages`. Ein Arbeitspaket wird nicht standardmaessig geprueft — wer es will, ruft `/issue-review #N`. Der Schalter `issueReview.requiredBeforeReady` bleibt fuer Projekte, die das Gate wollen; ausgeschaltet ist der Regelfall. Bei gesetztem `issueReview.requiredBeforeReady` stellt in Pro der Runner ungepruefte Ready-Issues zurueck.

<!-- rule: R-issue-review-call -->

**Der Aufruf ist immer derselbe: `/issue-review #N`.** Welche Stufe greift — fachliche Anforderung, Plandokument oder Arbeitspaket —, liest der Skill am Titel-Praefix ab; es gibt bewusst kein eigenes Kommando je Stufe. Das gilt interaktiv genauso wie unbeaufsichtigt: Ein Plandokument laesst sich jederzeit interaktiv pruefen. Der Marker, den die Pruefung hinterlaesst, ist eine Spur und keine Freigabe. Daneben setzt die Pruefung das Label `review:done` als sichtbare Spur am Board; es muss je Board einmal angelegt sein (GitHub und GitLab als Repo-Label, kanban-kit ueber `POST /api/boards/{boardId}/labels`).
Das Label bleibt eine Spur der Pruefung und gibt den Inhalt nicht frei; die Kette verlangt diese Spur aber als Voraussetzung — eine gekennzeichnete Karte ohne `review:done` wird uebersprungen, auch wenn sie das Kettenlabel traegt; das gilt fuer die fachliche Anforderung wie fuer das Plandokument. Daneben zeigt das Label `kit:clarified` am Board, dass an einer fachlichen Anforderung keine Frage an den PO offen ist; `/issue-review` und `/groom` setzen es, sobald die erste Zeile unter `## Offene Fragen an den PO` mit `Keine` beginnt. Es ist eine Hilfe, kein Kriterium: Die Kette prueft weiter den Vermerk, nicht das Label. Abnehmen tut es nur der Mensch. Eine fachliche Anforderung kann ausserdem auf ein aeusseres Ereignis warten, etwa bis ein Tarif waehlbar ist. Massgeblich ist die Zeile `Wartet auf Ereignis: <Grund>` im Abschnitt `## Ziel`; das Label `kit:on-hold` zeigt das Warten am Board und ist eine Hilfe, kein Kriterium. `node .claude/kit/board.mjs issue hold <N> --reason "<Grund>"` setzt Zeile und Label, `issue hold <N> --lift` hebt beides auf. Aufheben tut nur der Mensch, das Kit nie. Solange die Zeile steht, ueberspringt die Kette die Anforderung und jeden Plan zu ihr und nennt den Grund im Bericht; `kit:night` bleibt an der Karte und gilt nach dem Aufheben wieder. Das Warten ist keine offene Frage: Es fehlt keine Antwort, sondern ein Ereignis. `kit:clarify` und `## Offene Fragen an den PO` bleiben davon getrennt, `--lift` fasst keines von beiden an. Der Prueflauf laeuft weiter, und nach dem Aufheben braucht es keine neue Pruefung.

<!-- rule: R-review-resume -->

**Eine liegengebliebene Runde wird eingearbeitet, nicht neu geprueft.** Liegengeblieben ist eine Runde, wenn der juengste `## <Stufe>-Review, Runde <n>` mindestens einen Prueferblock traegt und ihm keine Einarbeitung derselben Runde folgt, auch nicht als Halt. Zaehlen kann nur ein Review-Kommentar, den `issue comment` geschrieben und in der Hauptkopie nachgewiesen hat; einen fremden, einen nachtraeglich geaenderten oder eine weitere Kopie eines echten setzt das Kit nicht fort, dann wird wie gewohnt geprueft. Dann startet `/issue-review` keine Pruefer, sondern arbeitet diese Runde ein, interaktiv wie unbeaufsichtigt. Traegt der Body schon den Marker der Stufe ab dem Datum der Runde, schreibt es nur Einarbeitungs-Kommentar, Buchung und `review:done` nach; wurde der Body ohne Marker geaendert, prueft es neu. Endet eine angestossene Pruefung mit liegengebliebener Runde, verbucht der Taktgeber einmal keinen Fehlschlag, und der naechste Durchgang arbeitet ein; scheitert auch dieser Versuch, gilt der Fehlschlag.

---

## Befunde der Modell-Pruefungen

<!-- rule: R-finding-structure -->

**Aufbau eines Funds.** Jeder Fund einer vom Kit vorgesehenen Modell-Pruefung — fachliche Anforderung, Plan, Arbeitspaket, Code — traegt neben Schweregrad, Fundstelle und Vorschlag drei weitere Angaben: die Beobachtung, die ihn widerlegen wuerde; den Stand dieser Gegenprobe, `geprueft, bestaetigt` oder `nicht geprueft`; und seine Mangel-Art. Ein Fund, den die eigene Gegenprobe widerlegt hat, wird nicht gemeldet. Ein Fund KRITISCH oder WICHTIG des Code-Reviews traegt zudem `Folge: <Satz in Alltagssprache>`, was schiefgehen kann; die Zeile steht auf seiner Karte. Fehlt sie, haelt nichts an.

<!-- rule: R-finding-kinds -->

**Die Artenliste hat genau einen Wortlaut:** `node .claude/kit/board.mjs issue-review kinds`. Dieser Abschnitt zaehlt die Arten nicht selbst auf, sondern verweist auf das Kommando — zwei Orte driften auseinander, sobald eine Art hinzukommt oder ihren Namen wechselt. Ein Projekt ergaenzt keine eigenen Arten.

<!-- rule: R-finding-form-no-gate -->

**Aus dieser Form wird kein Gate.** Ein Fund ohne Gegenprobe oder mit fehlender Angabe haelt nichts auf. Fehlt eine Angabe, wird sie beim liefernden Reviewer genau einmal nachgefordert; bleibt sie aus, traegt der Fundblock `Angaben: unvollstaendig` und wird trotzdem eingearbeitet.

<!-- rule: R-finding-terms -->

Vier Begriffe tragen die Funde und in Pro ihre Auswertung: ein **Fund** ist eine gemeldete Beanstandung einer Modell-Pruefung; die **Gegenprobe** ist die Beobachtung, die den Fund widerlegen wuerde, samt ihrem Stand; die **Art** ist die Einordnung aus der festen Liste; ein **Vorkommen** ist ein uebernommener Fund mit bestaetigter Gegenprobe — nicht gepruefte, unvollstaendige und abgelehnte Funde sind keine Vorkommen.

<!-- rule: R-finding-measurement-limits -->

**Pro.** Zwei Messgrenzen gehoeren auch hier zum Bild: Vor der Einfuehrung dieser Form geschriebene Funde zaehlen nicht und werden nicht nachtraeglich eingeordnet. Und Buchungen, die im Worktree eines abgestuerzten Laufs entstanden sind, gehen verloren — `worktreesAufraeumen` in `kit/night.mjs` raeumt liegengebliebene Worktrees beim naechsten Start weg, samt allem, was darin noch ungesichert wartet.

<!-- rule: R-finding-question-program -->

Funde stehen in beiden Ausgaben vollstaendig an der Karte. **Pro.** **Nur das fertige Programm zaehlt fuer die Frage nach einer Pruefung.** Fuer die Arten `sicherheit` und `konvention` (Feld `nurProgramm` in `node .claude/kit/board.mjs issue-review kinds`) zaehlen fuer die Frage nach einer maschinellen Pruefung nur Funde im fertigen Programm: aus Sicherheitspruefung, Code-Review und Pruefung auf Auftragstreue vor dem Veroeffentlichen, bei `push main` von Hand und im Veroeffentlichungslauf, sowie aus dem von Hand gestarteten Code-Review. Sicherheit zaehlt je Angriffsart; ein Fund zaehlt einmal je neuer oder erstmals erneut gemeldeter Aufgabe. Je Angriffsart ist hoechstens eine Idee mit dieser Frage offen; beantwortet ist sie in Done oder mit einem Kommentar des Kits `Fortsetzung:` oder `Abgewiesen:`. Funde aus Anforderung, Plan und Aufgabe stehen weiter in der Auswertung. Das Zaehlen haelt nichts auf; scheitert es, steht ein Satz im Bericht.

---

## Messung der Funde

<!-- rule: R-finding-measurement -->

**Pro.** **Ein Fund wird an Tatsachen gemessen, bevor daraus eine Karte wird.** Gemessen wird jeder Fund KRITISCH und WICHTIG aus Code-Review und Prüfung auf Auftragstreue (Regel `R-card-order-fidelity`), zwischen Auswertung und Buchung und nur auf dem selbsttätigen Weg: im Veröffentlichungslauf und bei `push main` von Hand. `/kit-review` von Hand bleibt ohne Messung und ohne Karten. Die Einschätzung eines Modells ist keine Messung, weder die des Prüfers noch die eines anderen. **Belege:** Der Prüfer belegt jeden Fund mit einer Zeile `Beleg:` in einer von drei Formen.

- `Beleg: Urteil` gilt nur für einen Fund, der ein Ergebnis der Prüfung beanstandet: Das Kit vergleicht mit dem Urteil der Prüfung für genau den gelesenen Commit; grün widerlegt den Fund, rot bestätigt ihn, ohne Urteil bleibt er ungeklärt. An jedem anderen Fund ist diese Form ungeklärt.
- `Beleg: Stelle <datei>:<zeile> „<Wortlaut>“` — das Kit liest die Datei im gelesenen Commit; steht der Wortlaut dort, ist der Fund bestätigt, sonst durchgefallen.
- `Beleg: Test` mit einem Codeblock — bestätigt ist der Fund nur, wenn der Test lädt und an einer Zusicherung scheitert; ist der Test grün, ist der Fund durchgefallen; Ladefehler, Absturz, Fristablauf, fehlende Einstellung oder ein Ladefehler, der sich von einer gescheiterten Zusicherung nicht unterscheiden lässt, lassen ihn ungeklärt.

Ohne Zeile `Beleg:` ist der Fund ungeklärt. **Vier Ausgänge:** bestätigt, durchgefallen, ungeklärt und ungemessen. Nur ein bestätigter Fund wird eine Karte; ein durchgefallener oder ungeklärter Fund wird keine und steht mit Fund und Grund in der Abschlussmeldung des Veröffentlichungslaufs bzw. im Ergebnis von `push main`, und der Mensch entscheidet. **Ausnahme Sicherheit:** Funde der Rolle `sicherheit` werden nie gemessen. Funde des Code-Reviews und der Auftragstreue der Art `sicherheit`, gleich welcher Stufe, und Funde des Code-Reviews KRITISCH ohne erkennbare Art der festen Artenliste sind ungemessen: Sie werden wie heute Karten im Backlog, halten an, wo sie heute anhalten, zählen nie als bestätigt und werden nie im Lauf behoben. Ein Fund WICHTIG ohne erkennbare Art wird gemessen. **Grenze des Belegs „Stelle“:** Das Kit misst nur, dass der zitierte Wortlaut an der genannten Stelle steht; ob er den Fund trägt, liest danach die umsetzende Sitzung oder der Mensch an der Karte, die Zitat und Stelle nennt. Für `fehlt` und `unbelegt` der Auftragstreue zählt eine Stelle nicht, weil sich Fehlendes nicht zitieren lässt: `fehlt` braucht einen roten Test oder das Urteil, `unbelegt` bleibt ohne solchen Beleg ungeklärt. **Ort des Tests:** Der Test eines Belegs läuft nie im Prozess von `board.mjs`, `night.mjs` oder `worktree.mjs code-review-run`, denn diese sind von der Abschirmung ausgenommen. Das Kit legt jeden Test unter einem eigenen Dateinamen in einen eigenen Wegwerf-Worktree des gelesenen Commits außerhalb des Temp-Verzeichnisses und startet dort je Test eine Sitzung, die `node .claude/kit/checks.mjs finding-test --file <datei>` aufruft; den Nachweis liest es nach dem Ende dieser Sitzung und entfernt den Worktree, bevor der nächste Test beginnt, damit kein Test den Nachweis oder die Datei eines anderen erreicht. **Die Abschirmung ist Voraussetzung:** Das Kit schreibt die Einstellungen der Sitzung selbst (Sandbox an, kein Befehl außerhalb von ihr) und gibt sie ihr beim Start mit. Läuft die Plattform ohne Sandbox, schaltet eine verwaltete Einstellung sie ab, oder nennt eine Einstellungsdatei, die die Sitzung liest, eine Ausnahme von der Sandbox oder eine erweiterte Schreibliste, startet keine Sitzung, und der Fund ist ungeklärt; `checks.mjs` fährt den Test mit der freiwilligen Einstellung `findingMeasurement.testCommand` (Platzhalter `{file}`) und eigener Frist und schreibt je Datei einen Nachweis. Das Kit liest allein diesen Nachweis; was die Sitzung sagt, zählt nicht, und ein fehlender Nachweis ist ungeklärt. Ohne die Einstellung gibt es den Beleg „Test“ nicht.

---

## Audit über den Bestand

<!-- rule: R-audit -->

**Pro.** **Ein Audit über den Bestand liest ein ganzes System nach einem Ja und liefert eine belegte Fundliste.** Es gilt, in dieser Reihenfolge:

- **Vorschlag und Ja.** Vor dem Lesen nennt das Audit einen Vorschlag: die Bereiche des Systems mit Zahl und Größe, die Blickwinkel Sicherheit, Wartbarkeit und Testabdeckung, den geschätzten Rahmen und eine Obergrenze in US-Dollar, die geschätzte Dauer als Angabe daneben sowie Modell und Anbieter des Gegenlesens; gehen dabei Ausschnitte des Systems an einen anderen Anbieter, sagt er das. Der Mensch wählt Bereiche und Blickwinkel und bestätigt Rahmen und Obergrenze mit einem Ja. Vor dem Ja ermittelt das Audit nur Bereiche und Größen, und im Projekt entsteht keine Datei; ein Nein beendet es.
- **Nur lesen.** Das Audit ändert nichts am System, führt nichts aus ihm aus, auch nicht seine Tests, und legt keine Aufgabe und keine Idee an. Seine Sitzungen lesen abgeschirmt: Sandbox an, kein Befehl außerhalb, nur Werkzeuge zum Lesen und Suchen, weder Hooks noch Werkzeug-Anbindungen des geprüften Stands, keine Zugänge des Aufrufers. Lässt sich die Abschirmung nicht herstellen, startet das Audit nicht und nennt die fehlende Grenze.
- **Stand.** Ein Audit liest genau einen Commit, den des Vorschlags, in einer eigenen Arbeitskopie; nicht festgeschriebene Änderungen gehören nicht dazu. Erstes Lesen, Gegenprobe und Gegenlesen beurteilen denselben Stand, und Fundliste und Zusammenfassung nennen den Commit.
- **Form eines Funds.** Jeder Fund nennt Bereich, Stelle, Beleg, Schwere (KRITISCH, WICHTIG oder HINWEIS), Blickwinkel und die Gegenprobe mit ihrem Ergebnis: die Annahme, die ihn widerlegen würde, wo nachgesehen wurde und was dort stand. Ein Fund KRITISCH oder WICHTIG nennt den Anlass, bei dem der Mangel wirkt, und die Folge, bei Sicherheit Angreifer, überschrittene Grenze und Folge. Die Schwere bemisst sich an der Folge: Wartbarkeit KRITISCH, wenn eine naheliegende Änderung an einem zentralen Teil mit hoher Wahrscheinlichkeit unbemerkt etwas anderes beschädigt, WICHTIG, wenn Änderungen im Bereich deutlich teurer oder fehleranfälliger werden; Testabdeckung KRITISCH, wenn ein Fall ohne Test ist, dessen Fehler Daten verliert, eine Sicherheitsgrenze überschreitet oder Geld betrifft, WICHTIG, wenn ein fachlich zentraler Ablauf ohne aussagekräftigen Test ist; sonst HINWEIS.
- **Belegprobe und Gegenlesen.** Das Kit prüft je Fund, dass die genannte Stelle im Stand existiert und der zitierte Wortlaut dort steht (Beleg „Stelle“ wie in Regel `R-finding-measurement`). Jeden Fund KRITISCH oder WICHTIG, der diese Probe besteht, liest ein zweites Modell gegen; es prüft den Beleg an der Stelle, und seine Zustimmung allein ersetzt die Gegenprobe nicht. Was Gegenprobe, Belegprobe oder Gegenlesen nicht bestätigt, steht nicht in der Fundliste, sondern im Teil „nicht bestätigt“ mit dem Grund, nach dem Gegenlesen mit der Begründung beider. Ein HINWEIS ist nicht gegengelesen und trägt diesen Vermerk.
- **Obergrenze.** Gegenprobe und Gegenlesen zählen zur Obergrenze; eine Sitzung beginnt nur, wenn ihre Schätzung in den Rest passt. Ist die Obergrenze erreicht, endet das Audit: Die Fundliste enthält die Funde der fertig gelesenen Bereiche, was an Prüfung aussteht, steht unter „nicht bestätigt“ mit dem Grund „nicht fertig geprüft, Obergrenze erreicht“ und gilt nicht als widerlegt, und Meldung und Zusammenfassung nennen je Bereich und Blickwinkel, ob er vollständig, teilweise oder nicht gelesen ist.
- **Abbruch und Fortsetzen.** Bricht das Audit ab, bleibt erhalten, was je Bereich und Blickwinkel fertig gelesen ist. Ein neuer Anlauf auf demselben Stand nennt das Erhaltene, die bisherigen Kosten und den restlichen Rahmen und setzt erst nach einem neuen Ja fort; die bisherigen Kosten zählen zur Obergrenze, ein angefangener Bereich wird neu gelesen. Endet es ohne Abbruch, aber mit einem nur teilweise gelesenen Bereich oder einem schweren Fund, dessen Gegenlesen ausfiel oder noch aussteht, endet es als unvollständig und lässt sich ebenso fortsetzen; das Gegenlesen eines solchen Funds zählt zum restlichen Rahmen. Auf einem anderen Stand setzt es nicht fort.
- **Ablage.** Zustand, Fundliste, Zusammenfassung und Protokolle liegen unter `.claude/audit/<kennung>/`, nicht versioniert. Die Fundliste wird nicht weitergegeben; die Meldung am Ende nennt ihren Ort und sagt das.
- **Zugangsschlüssel.** Findet das Audit einen Zugangsschlüssel oder ein Kennwort, nennt es die Stelle; den Wert schreibt es in keine Ausgabe, weder in Fundliste, „nicht bestätigt“, Zusammenfassung und Meldung noch ins Protokoll.

---

## Vorgeschichte

<!-- rule: R-history -->

Gilt, außer `.claude/workflow.config.json` setzt `history` auf `false`; dann entsteht das Dokument ohne Abschnitt und ohne Vermerk. Sonst liest der Autor eines Fachplans (`/requirement`) und eines Plans (`/techplan`) vor dem Schreiben die frueheren Fachplaene zum selben Gegenstand, archivierte eingeschlossen. Eine fruehere Entscheidung sperrt dabei nichts, sie wird nur sichtbar.

<!-- rule: R-history-search -->

**Suchen.** Ein Kommando sucht, nicht der Autor:
```bash
node .claude/kit/board.mjs issue history --terms <begriff> [--terms <begriff>]... [--files <pfad>]... [--without <N>]...
```

<!-- rule: R-history-search-terms -->

Die Suchbegriffe waehlt der Autor aus Titel und Ziel der neuen Anforderung, je Begriff ein `--terms`. Der Plan gibt zusaetzlich je Datei aus `## Betroffene Bereiche` ein `--files` mit und nimmt seine Fachliche Quelle mit `--without <N>` aus den Treffern — sie ist die Anforderung selbst, keine Vorgeschichte. Das Dokument nennt, wonach gesucht wurde, in der Zeile `Suchbegriffe: <a>; <b>; …`, der Plan zusaetzlich in der Zeile `Dateien: <pfad>; …`. Aus diesen Zeilen wiederholt der Pruefauftrag von `/issue-review` dieselbe Suche und legt den Pruefern die gefundenen Fachplaene vollstaendig bei.

<!-- rule: R-history-location -->

**Ort.** Beim Fachplan steht der Abschnitt `## Vorgeschichte` zwischen `## Nicht-Ziele` und `## Offene Fragen an den PO`. Beim Plan steht der Unterabschnitt `### Vorgeschichte` am Ende von `## Betroffene Bereiche` — ein siebter `##`-Abschnitt waere ein Formverstoss.

<!-- rule: R-history-content -->

**Inhalt.** Hoechstens fuenf Fundstellen, je mit Nummer, Titel und einem Satz, der fuer die neue Anforderung zaehlt: eine PO-Antwort, ein Nicht-Ziel oder eine verworfene Moeglichkeit. Steht die neue Anforderung im Widerspruch zu einer frueheren PO-Antwort oder einem frueheren Nicht-Ziel, steht jeder Widerspruch vollstaendig als eigene Zeile `- Widerspruch: #N „<Zitat>“ — <Fundstelle>; <warum>`; Widersprueche zaehlen nicht in die fuenf. Dazu genau einer der drei festen Vermerke, wo er zutrifft:

- `Nichts Einschlägiges gefunden.` — gesucht, aber kein Treffer zaehlt.
- `Keine Vorgeschichte gelesen: <Grund>` — das Kommando meldet `ok: false` (etwa ohne Netz oder ohne erreichbares Archiv); das Dokument entsteht trotzdem.
- `Weitere Treffer: <Zahl>` — es gab mehr Treffer, als das Dokument nennt. Die Zahl = (Treffer des Kommandos − im Dokument genannte Fundstellen) + `weitere`, wobei `weitere` das gleichnamige Feld der Ausgabe ist.

<!-- rule: R-history-fixed-starts -->

Die Vermerke, `Suchbegriffe:`, `Dateien:` und `- Widerspruch:` sind feste Anfaenge, an denen der Bericht des Laufs und die Pruefer sie lesen; sie bleiben in jeder Projektsprache deutsch.

<!-- rule: R-history-contradiction-no-halt -->

**Ein Widerspruch haelt nichts an.** Kein Halt, auch unbeaufsichtigt nicht, keine Frage an den PO aus einem Widerspruch und kein Eintrag unter `## Offene Fragen an den PO` oder `## Offene Fragen` — der Widerspruch steht im Abschnitt zur Vorgeschichte, der Bericht des Laufs nennt ihn, und der Mensch sieht ihn beim naechsten Blick aufs Board. Der Plan uebernimmt die `- Widerspruch:`-Zeilen aus `## Vorgeschichte` seiner Fachlichen Quelle woertlich in `### Vorgeschichte`; nur so erreicht ein im Fachplan vermerkter Widerspruch den Bericht des Laufs. Fehlt der Abschnitt, obwohl `history` nicht `false` ist, meldet `issue check-form` das als Hinweis, nicht als Verstoss.
