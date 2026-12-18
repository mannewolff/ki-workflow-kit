<!-- SPDX-License-Identifier: MIT -->
# Kapitel remote-operation — Fernbetrieb, Dialog und Freigabe am Board

Was nicht als Pro gekennzeichnet ist, gehört zu Community.

## Fernbetrieb

<!-- rule: R-remote-operation -->

**Pro.** **Fernbetrieb** heißt: Das Kit läuft beim Anbieter, nicht beim Kunden. Gesetzt ist er mit `hosting.mode: "provider"` in der Config des Projekts; ohne diese Angabe gilt nichts in diesem Kapitel, und jede andere Regel bleibt, wie sie ist. Ausgenommen sind die Regeln `R-board-dialog`, `R-board-dialog-open`, `R-board-conversation`, `R-board-dialog-mode`, `R-app-board-dialog` und `R-pacer-preparation` sowie die Art `dialog` aus Regel `R-remote-pacer`: Sie gelten auch mit der Zustimmung zur Vorarbeit `pacer.preparation`, dann ohne Fernbetrieb, und an die Stelle des Rechenzentrums tritt der Taktgeber des Projekts, an die des Kunden der Mensch im Projekt. Regel `R-app-plan-approval` gilt in jedem Projekt, mit und ohne Fernbetrieb. Freigabe und Veröffentlichen über das Board (Regeln `R-remote-approval` und `R-remote-approval-label`) bleiben an den Fernbetrieb gebunden. Die Arbeit der KI — Klärung einer Idee, Grooming, Prüfung, Planung, Umsetzung, Prüfung je Karte und Veröffentlichen — läuft auf einem Rechner des Anbieters („Rechenzentrum“), der von außen nicht erreichbar ist. Der Kunde hat nur den Leitstand im Browser und die App. **Das Board ist die einzige Verbindung:** Das Rechenzentrum fragt den Leitstand mit dem Token des Projekts ab und schreibt dorthin zurück; App und Leitstand lesen und schreiben nur Karten, Labels und Kommentare. Jeder Dialog, der sonst in einer Sitzung am Rechner des Menschen läuft, ist im Fernbetrieb ein Dialog über Kommentare an der Karte (Regel `R-board-dialog`), und jede Freigabe gibt der Kunde per Knopf am Board (Regel `R-remote-approval`). Den Weg einer Idee, die Antworten auf Fragen und die Freigaben zum Umsetzen und Veröffentlichen gibt auch hier nur der Mensch.

## Dialog über das Board

<!-- rule: R-board-dialog -->

**Pro.** **Rückfrage und Antwort.** Jede Frage an den Kunden steht als Kommentar mit dem festen Kopf `## Rückfrage` und einem Block `kit-vorlage` an der Karte, in der Form, die `/triage` und `/groom` heute in ihrer Vorlage schreiben. Die Antwort des Kunden steht als Kommentar mit dem festen Kopf `## Antwort` und einem Block `kit-antwort` in genau dieser Form (Vertrag V1 aus Plan #2521):

```json
{ "vorlage": "<Kennung des Kommentars der Rückfrage>", "ja": true, "antworten": [{ "nr": 1, "wahl": 2 }, { "nr": 2, "text": "<eigene Antwort>" }, { "nr": 3, "zurueckstellen": true }], "weg": "<Nummer des gewählten Wegs, nur bei Triage>", "commit": "<freigegebener Commit, nur beim Veröffentlichen>" }
```

`ja: true` übernimmt alle Empfehlungen, `antworten` nennt dann nur die Abweichungen; `ja: false` heißt, es gilt nur, was `antworten` nennt. `wahl` zählt ab 1 in der Reihenfolge der `optionen` des Punkts. Die Kennung des Kommentars liefert der Leitstand. Eine Antwort ohne diesen Block oder in anderer Form ist keine Antwort.

<!-- rule: R-board-dialog-open -->

**Pro.** **Wann eine Rückfrage offen ist.** Eine Rückfrage ist offen, bis jeder ihrer Punkte in einem Kommentar `## Antwort` mit ihrer Kennung beantwortet ist. Ein zurückgestellter Punkt gilt als unbeantwortet; eine weitere Antwort auf dieselbe Rückfrage ergänzt die frühere, statt sie zu ersetzen. Ersetzt eine neue Rückfrage eine ältere, trägt sie unmittelbar unter dem Kopf die Zeile `Ersetzt: <Kennung>`; die ältere ist damit geschlossen, auch mit unbeantworteten Punkten, und eine spätere Antwort auf sie zählt nicht. Je Karte gilt die jüngste offene Rückfrage. Die Köpfe `## Rückfrage`, `## Antwort` und `## Gespräch` und die Zeile `Ersetzt:` stehen in der Projektsprache, wie `node .claude/kit/board.mjs names` sie nennt.

<!-- rule: R-board-conversation -->

**Pro.** **Gespräch.** Braucht ein Punkt ein Gespräch, ist es ein Faden aus Kommentaren `## Gespräch` an der Karte. Jeder Zug des Kunden ist ein Kommentar; das Rechenzentrum setzt die Sitzung der Karte mit `--resume <kennung>` fort und schreibt seinen Zug als Kommentar mit der Zeile `Von: KI`. Ein Zug gilt nur dann als Zug der KI, wenn ihn der Zugang des Rechenzentrums geschrieben hat. Die Sitzungskennung liegt im Rechenzentrum je Karte, nicht am Board. Ein Gespräch entscheidet nichts: Es endet mit einer Rückfrage oder einer Antwort, die der Kunde gibt.

<!-- rule: R-board-dialog-mode -->

**Pro.** **Betriebsart Board-Dialog.** `/triage`, `/groom` und `/resolve-halt` kennen neben dem Gespräch in einer Sitzung eine zweite Betriebsart, erkennbar an `KIT_DIALOG=board`. Sie gilt überall, wo die Vorarbeit nach Regel `R-pacer-preparation` gilt, im Fernbetrieb wie außerhalb des Fernbetriebs. Teil 1 schreibt die Punktliste und legt die Rückfrage als Kommentar ab und endet — die Sitzung wartet nicht auf die Antwort. Teil 2 liest den Kommentar `## Antwort`, schreibt Antworten, Bahn und Vermerk; den gewählten Weg geht danach eine eigene Sitzung wie nach dem Ja im Gespräch, und nur mit der Wahl des Menschen aus `## Antwort`. Diese Wahl ist auch die Bestätigung, die `/task` verlangt; die Aufgabe entsteht im Backlog. `/resolve-halt` schreibt die Entscheidung des Kunden über `app decide`. `app decide` und `app continue` schreiben im Board-Dialog selbst an die Tafel, unter der Anmeldung des Kits; eine App, die für sie schreibt, gibt es hier nicht. Nur mit `KIT_DIALOG=board` entfällt bei diesen Befehlen der Abweisungsgrund „unbeaufsichtigt“; ohne die Variable bleibt er. Eine Sitzung, die auf eine Antwort wartete, könnte der Runner nicht von einem Fehlschlag unterscheiden; im Board-Dialog wartet keine.

<!-- rule: R-app-board-dialog -->

**Pro.** **Dialog in der App.** Statt selbst mit der KI auf seinem Rechner zu sprechen, beantwortet der Mensch die Rückfragen in der App. Dieser Weg gilt je Projekt, wo die Vorarbeit nach Regel `R-pacer-preparation` gilt, und nur mit verfügbarem Pro-Teil `hosting`; das Kit berechnet das an einer Stelle und liefert es in `app inbox` als Feld `vorarbeit` (`gilt`, `grund`), eine eigene Einstellung in der App gibt es nicht. Ohne den Weg bleibt das heutige Gespräch, wie es ist. Die App liest die Lage je Karte — offene Rückfrage mit ihren Punkten, abgegebene und eingearbeitete Antwort, Gesprächsfaden, ob der Weg wählbar ist — über `app inbox` und parst keinen Kommentar selbst. Sie schreibt `## Antwort` und `## Gespräch` mit dem Zugang des Menschen über die Schreibliste, die `app answer` und `app talk` ausrechnen. `listePruefen` lässt eine `## Antwort` nur ohne Feld `commit`, mit der gezeigten `vorlage` und mit genau den eingegebenen Antworten und dem eingegebenen Weg zu, ein `## Gespräch` nur mit dem eingegebenen Text; beide nur an der angeklickten Karte, nie an ihrer Plankarte, und nur in den Kanälen `antwortAbgeben` und `wegWaehlen` bzw. `gespraechSchreiben`. Den Stand der Verarbeitung liest die App aus dem Kommentar `## Einarbeitung der Antwort` mit den Zeilen `Antworten: <Kennungen>` und `Stand: begonnen` bzw. `Stand: eingearbeitet`, geschrieben von `issue dialog answer --begin` und `--done`. Den Weg einer Idee wählt nur eine eigene Antwort mit `ja: false`, dem Punkt des Wegs in `antworten` und dem Feld `weg`; eine Antwort auf die Fragen nennt den Weg nie, und wählbar ist er erst, wenn alle Fragen der Idee beantwortet und eingearbeitet sind. Beiträge der KI im Gespräch und Rückfragen des Kits erkennt die App am Feld `vonKi` des Kommentars; eine Rückfrage ohne `vonKi: true` zeigt sie nicht. Ebenso gilt ein Kommentar `## Einarbeitung der Antwort` nur mit `vonKi: true`; ein fremder weist nichts als eingearbeitet aus, und `issue dialog answer` ersetzt ihn nie. Gilt der Weg und ist auf dem Rechner eine KI eingerichtet, bietet die App an jeder Sache zusätzlich „Selbst besprechen“ an, das das heutige Gespräch (`/triage #N`, `/groom #N`) unverändert startet; ohne KI auf dem Rechner fehlt der Knopf.

## Taktgeber im Fernbetrieb

<!-- rule: R-remote-pacer -->

**Pro.** **Drei Arten des Taktgebers.** Im Fernbetrieb stößt der Taktgeber die Arbeit im Rechenzentrum an; beim Kunden läuft nichts. Neben dem bisherigen Takt kennt er drei Arten, die Art `dialog` auch außerhalb des Fernbetriebs:

- `dialog` — die Vorarbeit, überall, wo sie nach Regel `R-pacer-preparation` gilt: Eine neue Idee ohne Rückfrage startet Teil 1 der Triage; eine neue `## Antwort` startet Teil 2 von Triage oder Grooming, ein gewählter Weg seine eigene Sitzung; eine geprüfte Anforderung oder ein geprüfter Umsetzungsplan mit offenen Fragen startet Teil 1 des Groomings; ein neuer Zug im `## Gespräch` startet den Gesprächszug. Sie hat einen eigenen, kurzen Takt (`pacer.dialogMinutes`, Vorgabe 2), läuft wie Prüfen und Planen neben einem lebenden Lauf, startet je Durchgang höchstens eine Dialog-Sitzung je Projekt und zählt gegen `pacer.dailyCostUsd`.
- `umsetzen` — Pakete in Ready oder eine Karte mit `kit:night` starten den Umsetzungslauf bzw. die Kette wie bisher.
- `veroeffentlichen` — eine Freigabe nach Regel `R-remote-approval` liegt vor und startet das Veröffentlichen des freigegebenen Commits.

`umsetzen` und `veroeffentlichen` gibt es nur bei `hosting.mode: "provider"`; mit `pacer.stage3` genügt für `umsetzen` die Freigabe allein, ohne `kit:nightrun`. Außerhalb des Fernbetriebs gilt für das Umsetzen Regel `R-pacer-implementation`.

**Neben einem Lauf des Menschen.** `umsetzen` und `veroeffentlichen` starten nicht, solange ein vom Menschen gestarteter Lauf lebt; der Durchgang nennt dann den Grund im Protokoll und wählt unter den übrigen Arten weiter, statt zu enden. Prüfen und Planen (Arten `pruefen` und `kette`) laufen neben einem Lauf des Menschen und lassen nur die Anforderung aus, die dieser Lauf belegt.

## Taktgeber: Vorarbeit

<!-- rule: R-pacer-preparation -->

**Pro.** **Vorarbeit.** Der Taktgeber klärt Ideen, bereitet offene Fragen an Anforderungen und Umsetzungsplänen mit Empfehlung auf, arbeitet Antworten ein, geht den gewählten Weg einer Idee und antwortet im Gespräch.

- **Geltung.** Im Fernbetrieb (`hosting.mode: "provider"`) gilt sie immer, sonst nur mit der Zustimmung `pacer.preparation` (Vorgabe aus), beides nur mit dem Tracker `toolbox` und unabhängig von `pacer.stage2` und `pacer.stage3`. Nur ein Mensch erteilt die Zustimmung: Das Einschalten behandeln Schreib-Hook, Commit-Sperre und Einstellungen wie das Absenken der Strenge. Ohne sie bespricht der Mensch außerhalb des Fernbetriebs Ideen und Fragen selbst mit der KI. Nach einem Widerruf beginnt nichts Neues, Begonnenes wird fertig. Abgegebene Antworten gelten weiter, und auch die eigene Besprechung des Menschen übernimmt sie.
- **Neue Ideen.** Von selbst klärt er nur Ideen, die nach der jüngsten Zustimmung eingestellt wurden. Eine ältere klärt er, wenn der Mensch an ihr den Kommentar `## Vorbereiten lassen` schreibt; einer der KI zählt nicht. Im Fernbetrieb klärt er alle.
- **Reihenfolge.** Je Projekt eine Sache zur Zeit: zuerst Antworten samt gewähltem Weg, dann Gespräche, dann neue und angestoßene Ideen, zuletzt offene Fragen. In jeder Gruppe kommt das Älteste zuerst, gerechnet ab der Antwort, dem Gesprächszug oder dem Anstoß, sonst ab dem Anlegen. Eine Sache mit `kit:manual` lässt er ganz liegen, eine, an der ein anderer Lauf arbeitet, so lange.
- **Versuche.** Gescheitert ist eine Sitzung ohne ihr Ergebnis am Board. Der Taktgeber versucht es von selbst ein zweites Mal; scheitert auch das, beginnt er erst wieder nach `## Vorbereiten lassen`. Ein geänderter Text allein löst keinen neuen Versuch aus.
- **Grund an der Sache.** Leistet er eine anstehende Vorarbeit nicht, stehen der Grund und, soweit bekannt, der Zeitpunkt, zu dem es weitergeht, einmal an der Sache, nicht bei jedem Durchgang erneut. Im Fernbetrieb steht dort kein technischer Grund, nur dass die Sache beim Anbieter in Arbeit ist; der Grund steht im Protokoll.
- **Eigener Zugang.** Vorarbeit gibt es nur mit einem eigenen Zugang des Kits zur Tafel. Schreibt der Taktgeber mit dem Zugang eines Menschen, bereitet er nichts vor und nennt das einmal in der Sammelmeldung und neben der Zustimmung.
- **Modell und Kosten.** Aufbereiten, Einarbeiten und Gespräch laufen mit dem Modell der Vorarbeit, ohne Angabe mit dem der übrigen Läufe; der gewählte Weg und „Gleich erledigen“ laufen immer mit dem der übrigen Läufe. Alles zählt zu `pacer.dailyCostUsd`; ist die Grenze erreicht, beginnt nichts Neues.
- **„Gleich erledigen“** zählt als Umsetzung, nicht als Vorarbeit: in einer eigenen Arbeitskopie, nie in den Dateien des Menschen, höchstens eine Umsetzung zur Zeit, im Rahmen aus `app.quickFix` und ohne zweiten Versuch. Nötig sind nur die Geltung der Vorarbeit und die Wahl des Menschen an der Idee. Nur ein grün geprüfter Stand steht danach unter „Veröffentlichen“. Die Vorarbeit läuft daneben weiter.
- **Grenzen.** Der Taktgeber beantwortet keine Frage, wählt keinen Weg, gibt keine Aufgabe frei und veröffentlicht nichts. Im Fernbetrieb veröffentlicht er allein, was der Kunde nach Regel `R-remote-approval` freigegeben hat.

## Taktgeber: Umsetzen von selbst

<!-- rule: R-pacer-implementation -->

**Pro.** **Dritte Ausbaustufe.** Nur mit der Zustimmung `pacer.stage3` startet der Taktgeber die Umsetzung freigegebener Aufgaben von selbst, im Fernbetrieb wie außerhalb. Er nimmt jede Aufgabe in Ready in der Reihenfolge des Boards, auch ohne `kit:nightrun`, und nie eine, die der Mensch ausgenommen hat. Je Umsetzung nimmt er höchstens `pacer.maxTasks` Aufgaben, ohne Angabe die Grenze des Starts von Hand. Es läuft höchstens eine Umsetzung zur Zeit, gleich wer sie gestartet hat; Prüfen und Planen laufen daneben, und liegt im Durchgang mehreres bereit, startet er zuerst das Umsetzen, dann das Prüfen, dann das Planen. Vor jeder weiteren Aufgabe gelten Schalter, Zustimmung und Tagesgrenze; Begonnenes wird fertig umgesetzt und geprüft. Eine gescheiterte Aufgabe setzt er erst nach erneuter Freigabe durch den Menschen wieder um. Er veröffentlicht nichts und gibt nichts frei: Das GO bleibt der Zug nach Ready (W1). Ohne `pacer.stage3` bleibt alles, wie es ist. Die Zustimmung gibt nur ein Mensch: Das Einschalten von `pacer.stage3` behandeln Schreib-Hook, Commit-Sperre und Einstellungen wie das Absenken der Strenge.

<!-- rule: R-app-plan-approval -->

**Pro.** **Sammelfreigabe aus der App.** Die Sammelfreigabe in der Desktop-App gibt mit einer Bestätigung die Aufgaben eines Plans frei, die die Bestätigung zur Freigabe nennt. Die Bestätigung ist das GO je genannter Aufgabe (W1); ausgenommene Aufgaben bleiben, wie sie sind, und eine Aufgabe, die erst nach der Bestätigung entsteht, ist nicht freigegeben. „Jetzt starten“ startet den Runner mit `--tasks <Nummern> --max-tasks <Zahl>`. `--tasks` nimmt genau die genannten Karten, soweit sie in Ready liegen, auch ohne `kit:nightrun`, und tritt an die Stelle des Filters nach diesem Label; mit `--label` oder gesetztem `KIT_PACER_TASKS` wird es abgewiesen. „Nur freigeben“ startet nichts; die Umsetzung beginnt von Hand oder nach Regel `R-pacer-implementation`.

## Freigabe am Board

<!-- rule: R-remote-approval -->

**Pro.** **Eine Freigabe ersetzt Schritt 7 und 8.** Im Fernbetrieb tippt niemand `push main` oder `merge production`. An ihre Stelle tritt eine einzige Freigabe des Kunden am Board: ein Kommentar `## Antwort` auf die Rückfrage zum Veröffentlichen, dessen Block `kit-antwort` den freigegebenen Commit im Feld `commit` nennt. Sie gibt genau diesen Commit frei, für die Veröffentlichung (Schritt 7) und die Auslieferung (Schritt 8) in einem Zug, und keinen weiteren Stand. Weicht der Stand, der hinausginge, vom freigegebenen Commit ab, wird die Freigabe abgewiesen: Es wird nichts veröffentlicht, und für den neueren Commit ersetzt eine neue Rückfrage die ältere mit der Zeile `Ersetzt:`. Die Rückfrage zum Veröffentlichen nennt den Commit der Vorschau und ihre Adresse; bis es die Vorschau gibt, nennt sie den Commit, den die Prüfung je Karte grün geprüft hat. Jede Pflichtprüfung, die Sicherheitsprüfung und das Code-Review gelten unverändert (W3); die Freigabe ersetzt die getippte Phrase, nicht die Prüfung. Weil niemand auf die Frage nach dem Code-Review antwortet, endet `push main` hier bei einem roten Code-Review oder seinem Ausfall ohne Push und nennt den Fund (Regel `R-card-code-review`). Das GO und die übrigen Freigaben regelt Regel `R-remote-approval-label`.

<!-- rule: R-remote-approval-label -->

**Pro.** **Die übrigen Freigaben und das Label.** Die Umsetzung gibt der Kunde wie heute aus der App frei: das Label `kit:night` an der Karte oder, für ein Paket, der Zug nach Ready über das Token der App; das ist das GO aus Regel `R-stop-go`. Den Weg einer Idee wählt er in seiner `## Antwort` auf die Rückfrage der Triage. Steht eine Freigabe aus — Weg, Umsetzung oder Veröffentlichen —, setzt das Rechenzentrum an der Karte das Label `kit:approval` und nimmt es nach der Freigabe wieder ab. Der Leitstand zeigt jede Karte mit offener `## Rückfrage` oder mit `kit:approval` oben als „wartet auf dich“. Freigeben kann nur der Mensch: Das Rechenzentrum schreibt keine `## Antwort` und zieht keine Karte nach Ready, die der Kunde nicht freigegeben hat; die Ausnahmen aus Regel `R-stop-go` bleiben, wie sie sind.
