<!-- SPDX-License-Identifier: MIT -->
# Kapitel remote-operation — Fernbetrieb, Dialog und Freigabe am Board

Was nicht als Pro gekennzeichnet ist, gehört zu Community.

## Fernbetrieb

<!-- rule: R-remote-operation -->

**Pro.** **Fernbetrieb** heißt: Das Kit läuft beim Anbieter, nicht beim Kunden. Gesetzt ist er mit `hosting.mode: "provider"` in der Config des Projekts; ohne diese Angabe gilt alles in diesem Kapitel nicht, und jede andere Regel bleibt, wie sie ist. Die Arbeit der KI — Klärung einer Idee, Grooming, Prüfung, Planung, Umsetzung, Prüfung je Karte und Veröffentlichen — läuft auf einem Rechner des Anbieters („Rechenzentrum“), der von außen nicht erreichbar ist. Der Kunde hat nur den Leitstand im Browser und die App. **Das Board ist die einzige Verbindung:** Das Rechenzentrum fragt den Leitstand mit dem Token des Projekts ab und schreibt dorthin zurück; App und Leitstand lesen und schreiben nur Karten, Labels und Kommentare. Jeder Dialog, der sonst in einer Sitzung am Rechner des Menschen läuft, ist im Fernbetrieb ein Dialog über Kommentare an der Karte (Regel `R-board-dialog`), und jede Freigabe gibt der Kunde per Knopf am Board (Regel `R-remote-approval`). Den Weg einer Idee, die Antworten auf Fragen und die Freigaben zum Umsetzen und Veröffentlichen gibt auch hier nur der Mensch.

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

**Pro.** **Betriebsart Board-Dialog.** `/triage`, `/groom` und `/resolve-halt` kennen neben dem Gespräch in einer Sitzung eine zweite Betriebsart, erkennbar an `KIT_DIALOG=board`. Teil 1 schreibt die Punktliste und legt die Rückfrage als Kommentar ab und endet — die Sitzung wartet nicht auf die Antwort. Teil 2 liest den Kommentar `## Antwort`, schreibt Antworten, Bahn und Vermerk und geht den gewählten Weg wie nach dem Ja im Gespräch; `/resolve-halt` schreibt die Entscheidung des Kunden über `app decide`. `app decide` und `app continue` schreiben im Board-Dialog selbst an die Tafel, unter der Anmeldung des Kits; eine App, die für sie schreibt, gibt es hier nicht. Nur mit `KIT_DIALOG=board` entfällt bei diesen Befehlen der Abweisungsgrund „unbeaufsichtigt“; ohne die Variable bleibt er. Eine Sitzung, die auf eine Antwort wartete, könnte der Runner nicht von einem Fehlschlag unterscheiden; im Board-Dialog wartet keine.

## Taktgeber im Fernbetrieb

<!-- rule: R-remote-pacer -->

**Pro.** **Drei Arten des Taktgebers.** Im Rechenzentrum stößt der Taktgeber die Arbeit an; beim Kunden läuft nichts. Neben dem bisherigen Takt kennt er drei Arten:

- `dialog` — eine neue Idee ohne Rückfrage startet Teil 1 der Triage; eine neue `## Antwort` startet Teil 2 von Triage oder Grooming; eine geprüfte Anforderung mit offenen Fragen startet Teil 1 des Groomings; ein neuer Zug im `## Gespräch` startet den Gesprächszug. Sie hat einen eigenen, kurzen Takt (`pacer.dialogMinutes`, Vorgabe 2), läuft wie Prüfen und Planen neben einem lebenden Lauf, startet je Durchgang höchstens eine Dialog-Sitzung je Projekt und zählt gegen `pacer.dailyCostUsd`.
- `umsetzen` — Pakete in Ready oder eine Karte mit `kit:night` starten den Umsetzungslauf bzw. die Kette wie bisher.
- `veroeffentlichen` — eine Freigabe nach Regel `R-remote-approval` liegt vor und startet das Veröffentlichen des freigegebenen Commits.

`umsetzen` und `veroeffentlichen` gibt es nur bei `hosting.mode: "provider"`; außerhalb des Fernbetriebs bleibt der Taktgeber, wie er ist.

**Neben einem Lauf des Menschen.** `umsetzen` und `veroeffentlichen` starten nicht, solange ein vom Menschen gestarteter Lauf lebt; der Durchgang nennt dann den Grund im Protokoll und wählt unter den übrigen Arten weiter, statt zu enden. Prüfen und Planen (Arten `pruefen` und `kette`) laufen neben einem Lauf des Menschen und lassen nur die Anforderung aus, die dieser Lauf belegt.

## Freigabe am Board

<!-- rule: R-remote-approval -->

**Pro.** **Eine Freigabe ersetzt Schritt 7 und 8.** Im Fernbetrieb tippt niemand `push main` oder `merge production`. An ihre Stelle tritt eine einzige Freigabe des Kunden am Board: ein Kommentar `## Antwort` auf die Rückfrage zum Veröffentlichen, dessen Block `kit-antwort` den freigegebenen Commit im Feld `commit` nennt. Sie gibt genau diesen Commit frei, für die Veröffentlichung (Schritt 7) und die Auslieferung (Schritt 8) in einem Zug, und keinen weiteren Stand. Weicht der Stand, der hinausginge, vom freigegebenen Commit ab, wird die Freigabe abgewiesen: Es wird nichts veröffentlicht, und für den neueren Commit ersetzt eine neue Rückfrage die ältere mit der Zeile `Ersetzt:`. Die Rückfrage zum Veröffentlichen nennt den Commit der Vorschau und ihre Adresse; bis es die Vorschau gibt, nennt sie den Commit, den die Prüfung je Karte grün geprüft hat. Jede Pflichtprüfung, die Sicherheitsprüfung und das Code-Review gelten unverändert (W3); die Freigabe ersetzt die getippte Phrase, nicht die Prüfung. Weil niemand auf die Frage nach dem Code-Review antwortet, endet `push main` hier bei einem roten Code-Review oder seinem Ausfall ohne Push und nennt den Fund (Regel `R-card-code-review`). Das GO und die übrigen Freigaben regelt Regel `R-remote-approval-label`.

<!-- rule: R-remote-approval-label -->

**Pro.** **Die übrigen Freigaben und das Label.** Die Umsetzung gibt der Kunde wie heute aus der App frei: das Label `kit:night` an der Karte oder, für ein Paket, der Zug nach Ready über das Token der App; das ist das GO aus Regel `R-stop-go`. Den Weg einer Idee wählt er in seiner `## Antwort` auf die Rückfrage der Triage. Steht eine Freigabe aus — Weg, Umsetzung oder Veröffentlichen —, setzt das Rechenzentrum an der Karte das Label `kit:approval` und nimmt es nach der Freigabe wieder ab. Der Leitstand zeigt jede Karte mit offener `## Rückfrage` oder mit `kit:approval` oben als „wartet auf dich“. Freigeben kann nur der Mensch: Das Rechenzentrum schreibt keine `## Antwort` und zieht keine Karte nach Ready, die der Kunde nicht freigegeben hat; die Ausnahmen aus Regel `R-stop-go` bleiben, wie sie sind.
