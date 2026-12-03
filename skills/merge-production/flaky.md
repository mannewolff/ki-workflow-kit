<!-- SPDX-License-Identifier: MIT -->

## Wackler im Prüflauf

**Zu Schritt 6.**

**Nach einem Wackler fragt der Skill nicht, er meldet** (Plan #2858, E9; Regel
`R-only-security-halts`). Unmittelbar nach dem grünen Lauf, vor dem Commit in Schritt 7, liest er den Block
`Fuer den Abschlussbericht:` **dieses** Laufs. Auslöser ist allein eine Zeile `Gewackelt:` ohne den
Zusatz `(früherer Lauf vom …)` — sie steht für das Feld `gewackelt` an einem Eintrag in
`laufen[]` dieses Laufs. Nie ausgelöst wird der Eintrag durch `gewackeltKarte` oder eine
vorige Zusammenfassung. Dann, in dieser Reihenfolge:

1. Die gewackelten Prüfungen mit Namen nennen, die `Gewackelt:`-Zeilen unverändert.
2. Die Reparaturkandidaten holen und nennen (Plan #1395, E15):

   ```bash
   node .claude/kit/board.mjs pro run effectiveness -- candidates
   ```

   Es liest `.claude/wirksamkeit.json` der Hauptkopie und gibt je Kandidat eine Zeile
   `Reparaturkandidat: <cmd> — <n> Wackler im Zeitfenster` aus; leere Ausgabe heißt kein
   Kandidat.
3. Je gewackelter Prüfung ein Eintrag der Sammelmeldung, nach der
   Transportregel: Datei `<tmpdir>/wackler.json` stückweise per Shell anlegen, eine Liste mit je
   Prüfung `{ "regel": "pruefung-gewackelt", "gegenstand": "<cmd>", "text": "<Gewackelt:-Zeile> — beheben oder als schwankend hinnehmen" }`,
   dann

   ```bash
   node .claude/kit/board.mjs notice add --file <tmpdir>/wackler.json
   ```

   Ein Fehlschlag dieses Aufrufs wird gemeldet und hält nicht an. Weiter mit Schritt 7, ohne
   Frage. Vor der Rückmeldung schreibt der Skill die Sammelmeldung, als eigener Aufruf allein in
   der Zeile, und nennt die Karte aus `karte` seiner Ausgabe:

   ```bash
   node .claude/kit/board.mjs notice flush
   ```

`checks.mjs run` endet in diesem Fall mit Exitcode 0.

**Ohne Wackler** ruft der Skill `pro run effectiveness -- candidates` ebenfalls, an
derselben Stelle: Reparaturkandidaten ohne Wackler werden genannt, halten aber nicht an.

**Wirksamkeit nicht installiert.** Der Skill ruft die Wirksamkeit nur über
`node .claude/kit/board.mjs pro run effectiveness -- …` (Plan #1853, E2; Plan #2008, E3).
Fehlt sie, gibt das Kommando allein die Zeile `<Auswertung>: nicht installiert` aus und endet
mit 0. Der Skill zeigt sie unverändert, und der Schritt läuft weiter, ohne Fehler — eine Zeile
je Schritt und Auswertung, Reparaturkandidaten gibt es dann keine, und der Eintrag nach
einem Wackler steht ohne sie. Die weiteren Aufrufe derselben Auswertung in diesem Schritt
entfallen; ein Schritt ist hier der ganze Durchlauf von `/merge-production`.
