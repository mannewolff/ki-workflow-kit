<!-- SPDX-License-Identifier: MIT -->

# Das Code-Review auf dem vollen Weg

**Pro.** Das selbsttätige Code-Review läuft mit der Prüfung je Karte, nicht in `push main` (Plan
#2533, E13; Kriterien 1 und 4 der fachlichen Quelle #2329). Auf dem vollen Weg — Pro ohne
Build-Dienst und `/push-main full` — liest der Skill vor dem Push sein Ergebnis für den Stand, der
hinausgeht, und hält bei nicht grünem Ergebnis an wie bei der Sicherheitsprüfung. In Community
entfällt dieser Teil; dort nennt `edition gate code-review-auto` die Pro-Funktion in einer Zeile.

**Zu Schritt 7.**

**Pro.** **Das Code-Review vor dem Push.** Nach dem Vor-Push-Schritt, vor dem Push, in der
Hauptkopie. `<sha>` ist die Ausgabe von `git -C <pfad> rev-parse HEAD`, der Stand, der gleich
hinausgeht:

```bash
node .claude/kit/worktree.mjs code-review-state --commit <sha>
```

Die Ausgabe trägt das Feld `codeReview`, dasselbe wie in `publish-state`. Ist es `null`, ist die
Prüfung je Karte nicht installiert, und der Absatz entfällt ohne Zeile. Sonst nennt der Skill die
Zeile zum Code-Review: das `ergebnis` mit seinem `grund`, danach die Zusammenfassung `zeile`
unverändert. Gehandelt wird nach `ergebnis`:

- **`gruen`** — weiter mit dem Push.
- **`entfallen`** — die Strenge schaltet das Code-Review aus; weiter mit dem Push, ohne Frage.
- **jedes andere**, auch `null` für einen Stand ohne Code-Review — der Skill fragt wörtlich:
  „Code-Review für <commit> nicht grün: <ergebnis oder keines>. Ohne grünes Code-Review
  veröffentlichen?“ `<commit>` ist `<sha>`. Nur `ja` (im englischen Projekt `yes`) fährt fort mit
  dem Push, auch wenn die Reparatur nach drei Nachprüfungen nicht grün ist. Alles andere endet
  ohne Push, weiter mit Schritt 8; `attempt` hält den Anlauf dort mit `--result red`
  (Code-Review `rot`) oder `--result aborted` (sonst) fest, beide mit
  `--reason "Code-Review nicht grün: <ergebnis oder keines>"`, und der Halt wird wie in
  `red-run.md` an die Karten gemeldet.

Eine gemeinsame Frage mit der Sicherheitsprüfung gibt es auf diesem Weg nicht: Die
Sicherheitsprüfung läuft in Schritt 5 und fragt dort, das Code-Review liest erst den Stand nach
dem Commit aus Schritt 6. Scheitert der Aufruf selbst, gilt das als Code-Review ohne Ergebnis, und
der Skill fragt wie oben mit „keines“.

**Zu Schritt 9.**

**Code-Review.** Der Bericht nennt die Zeile zum Code-Review aus Schritt 7. Hat der Mensch mit
`ja` geantwortet, steht dort „ohne grünes Code-Review veröffentlicht“ mit dem `ergebnis`. Ohne
Prüfung je Karte entfällt der Absatz.
