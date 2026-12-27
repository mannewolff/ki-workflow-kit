<!-- SPDX-License-Identifier: MIT -->

## Befunde buchen

**Zu Schritt 5.**

**Befunde buchen, wenn Code-Review-Befunde eingearbeitet wurden.** Sind vor diesem Push
Funde aus einem `/kit-review` eingearbeitet worden, hält die Session das in einem
Einarbeitungs-Kommentar am Issue fest — übernommen / abgelehnt mit Grund je Fund, im Muster
von `/issue-review`. In Community endet der Block mit dem Einarbeitungs-Kommentar.

**Pro.** Dann die Buchung: Die Session ergänzt den Befunde-Text je Fundblock um die Zeile
`Uebernahme: uebernommen` beziehungsweise `Uebernahme: abgelehnt` und schreibt ihn nach der
Transportregel als eigene Datei außerhalb des Projektverzeichnisses:

```bash
node .claude/kit/worktree.mjs in <pfad> -- node .claude/kit/board.mjs pro run findings -- record --file <tmpdir>/<id>-buchung.md --stage code --card <id>
```

**Gebucht wird im Worktree**, weil der Vergleichsstand die Zusammenfassung des Prüflaufs
liest — und die liegt dort. Die Buchung kommt in Schritt 8 in die Hauptkopie zurück, und
**erst dort** entsteht je Art ein Vorschlag: Die Schwelle zählt den Gesamtstand des
Projekts, und der steht in der Hauptkopie.

**Hier und nicht früher.** Der Vergleichsstand der Code-Stufe fragt, ob jede heute geänderte
Datei von `.claude/checks-summary.json` gedeckt ist. Vor Schritt 5 trüge die Zusammenfassung
den Stand **vor** der Einarbeitung, und jede dabei geänderte Datei machte den Stand
`nicht-vergleichbar`, obwohl die Pflichtprüfungen gleich darauf grün laufen. Nach dem
Prüflauf liegt eine Zusammenfassung über genau den Stand vor, auf dem gebucht wird.

Die Funde der automatischen Prüfungen — Sicherheitsprüfung, Code-Review und Prüfung auf
Auftragstreue — zählt das Kit selbst, ohne diesen Block: Ihre Auswertung zählt sie für die Frage
nach einer maschinellen Prüfung und meldet das im Feld `fundzaehlung` (Plan #3768 E7). Dieser Block
bucht nur die Funde aus einem `/kit-review`, die von Hand eingearbeitet wurden.

Liegen keine Code-Review-Befunde vor, entfällt dieser Block **ohne Vermerk**. **Kein Gate:**
Ein Fehlschlag von `buchen` oder `vorschlag` wird in **einer Zeile** vermerkt und hält
Commit und Push nicht auf. Wie der Befund-Block vor Schritt 1 trägt dieser Block **keine
Nummer** und zählt in keiner Fortschrittszeile mit.

**Zu Schritt 8.**

**Pro.** Für **jede** davon ein Aufruf:

```bash
node .claude/kit/board.mjs pro run findings -- suggest --kind <a>
```
