<!-- SPDX-License-Identifier: MIT -->

## Im Veröffentlichungslauf

**Pro.** Mit `push main unattended merge production` startet der Veröffentlichungslauf (Kapitel `publish-run`, Regel `R-publish-run-end`) nach dem Veröffentlichen eine Sitzung `/merge-production` mit gesetztem `KIT_PUBLISH_RUN` (Wert: die Lauf-ID), ohne getippte Phrase `merge production` und ohne Aufsicht. Für sie gilt der Ablauf aus `SKILL.md` mit diesen Abweichungen:

- **Keine Rückfrage.** `laeuft` in Schritt 3 wird abgewartet: `code ci-status` je Minute erneut, bis `gruen`, `rot` oder `keine`, höchstens 120 Minuten, danach Ergebnis `"fehler"`. Nach einem Wackler in Schritt 6 geht es ohne Frage weiter, denn erst rot, dann grün ist bestanden. Fällt die Sicherheitsprüfung aus, die nachgeholte oder die über den Release-Commit, endet die Sitzung mit `"fehler"`, ohne Auslieferung.
- **Kein Vorab-Halt, keine Freigabe am Board.** Der Lauf hat `origin/<mainBranch>` eben veröffentlicht, und die Phrase des Laufs gibt den Stand frei; Commits des lokalen `<mainBranch>` darüber sind später fertige Karten und gehen ohnehin nicht mit, weil Schritt 4 auf `origin/<mainBranch>` aufsetzt.
- **Rot endet ohne Pull Request.** Ist Schritt 3 oder der Prüflauf in Schritt 6 rot, auch durch einen Befund KRITISCH der nachgeholten Sicherheitsprüfung, entstehen kein Commit, kein Push und kein Pull Request; nach einem Befund KRITISCH der Prüfung über den Release-Commit (Schritt 7) ebenso kein Push und kein Pull Request. Repariert wird nicht in der Sitzung, sondern im Lauf.
- **Das Ergebnis steht in `.claude/publish-run-merge.json`** im Arbeitsverzeichnis der Sitzung, der Hauptkopie, geschrieben per Shell vor der Rückmeldung (Schritt 12), genau eine der drei Formen:

```json
{ "lauf": "<KIT_PUBLISH_RUN>", "ergebnis": "pull-request", "adresse": "<URL aus Schritt 10>" }
{ "lauf": "<KIT_PUBLISH_RUN>", "ergebnis": "rot", "ursachen": [{ "cmd": "<Kommando>", "text": "<seine Zeilen Verursacher (<cmd>): …>" }] }
{ "lauf": "<KIT_PUBLISH_RUN>", "ergebnis": "fehler", "grund": "<ein Satz>" }
```

  `"rot"` nennt je roter Prüfung ihr Kommando und ihre Zeilen `Verursacher (<cmd>): …` aus dem Block `Fuer den Abschlussbericht:`, bei rotem Schritt 3 je rotem Job seinen Namen als `cmd`. `"fehler"` gilt für jedes andere Ende ohne Pull Request. Der Lauf liest die Datei: Nach `"rot"` repariert er, prüft, veröffentlicht erneut und startet `/merge-production` noch einmal; ohne Datei zählt die Sitzung als Störung.
- **Der Pull Request wird nie zusammengeführt**, auch im Lauf nicht; das tut nur der Mensch.
