<!-- SPDX-License-Identifier: MIT -->

## Sicherung nachziehen

**Zu Schritt 8.**

**Die Sicherung auf den gepushten Stand nachziehen** (Plan #2461, E11; Kriterium 4 der
fachlichen Quelle #1808). Nur nach einem gelungenen Push auf `<mainBranch>`, auf jedem Weg wie
der Nullpunkt des Integrationslaufs, und **nur bei `backup.automatic`** in der Config: in der
Hauptkopie, nach dem Festhalten des Anlaufs und vor dem Abbau,

```bash
node .claude/kit/board.mjs code backup --commit <sha>
```

`<sha>` ist der gepushte Hash — derselbe wie beim Nullpunkt des Integrationslaufs, nicht der
lokale `<mainBranch>`: Den zieht dieser Schritt nur nach, wenn `catch-up-check` es erlaubt, und
die Sicherung soll auf demselben Stand stehen wie der Hauptzweig. Das Kommando prüft vor dem
Sichern wie beim getippten Sichern die Workflows und den Schutz der Zweige und ersetzt nur die
Sicherung dieses Rechners; hat Schritt 3 die eigenen Commits auf den Stand eines anderen
Rechners umgestellt, ersetzt es sie ebenso, die Sicherung des anderen Rechners nie.

Scheitert der Aufruf oder lehnt er ab, ist das kein Halt: Der Push ist schon geschehen, der
Anlauf zählt weiter als `pushed`, und der Abbau läuft weiter.

Ohne `backup.automatic`, ohne Push, nach einem abgewiesenen Push und nach einem Halt entfällt
der Schritt ganz.

**Zu Schritt 9.**

**Sicherung.** Ist das Nachziehen gelungen, nennt die Bestätigung den Sicherungszweig aus der
Meldung von `code backup`. Ist es gescheitert, bleibt der Satz für den PO bei „veröffentlicht“
und wird ergänzt um: „Die Sicherung dieses Rechners ist zurückgeblieben; das nächste Sichern
holt sie nach.“ Darunter, bei den Angaben, steht die Meldung von `code backup` wörtlich. Ohne
`backup.automatic` entfällt der Absatz.
