<!-- SPDX-License-Identifier: MIT -->

## Rückkehrpunkt

**Zu Schritt 3.**

**Pro.** **Kein Release ohne Rückkehrpunkt** (Plan #2038, A4, E8; Kriterium 2 der fachlichen
Quelle #2004). In Community entfällt dieser Absatz. Ebenfalls vor dem Worktree:

```bash
node .claude/kit/board.mjs release check-return-point
```

Das Kommando prüft die laufende Version: Ihr Tag `v<version>` liegt auf dem Server, und die
`RELEASING.md` des ausgelieferten Stands trägt den Abschnitt `## rollback production`. Gehandelt
wird nach dem Feld `halt`:

- **`halt: true`** — der Skill endet hier: kein Worktree, kein Prüflauf, kein PR. Er gibt das Feld
  `meldung` wörtlich aus: oben der Teil für den PO, darunter unter „Einzelheiten für den
  Support“ je Eintrag in `fehlt` dessen `text`. Bei `grund` `tag` ist das das Tag-Kommando aus
  Schritt 9 für die laufende Version; `<commit>` ist ihr Commit `chore: v<version>` auf
  `origin/<productionBranch>`. Bei `grund` `abschnitt` nennt der Text den fehlenden Abschnitt
  `## rollback production` in `RELEASING.md`, der ausgeliefert sein muss. Ist alles
  nachgeholt, startet der Mensch `merge production` neu.
- **`halt: false`** — der Lauf fährt fort. Das gilt auch, wenn `runsInstance` in
  `.claude/workflow.config.json` auf `false` steht: Das Projekt betreibt keine laufende
  Instanz, es gibt nichts, wohin es zurückkehren müsste, und das Kommando meldet keinen Halt.

Exit-Code 1 des Kommandos wird wie `halt: true` behandelt und mit seiner Ausgabe gemeldet;
ein Fehler beim Prüfen ist kein Rückkehrpunkt.
