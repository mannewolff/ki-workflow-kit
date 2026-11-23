<!-- SPDX-License-Identifier: MIT -->

## Schritte aus `RELEASING.md`

**Zu Schritt 4.**

- **Ja:** Führe die dort unter dem Push-Trigger (`push main`) beschriebenen Schritte aus —
  **bis zum ersten festschreibenden Schritt**, also typischerweise Bump, Stempel und
  Changelog. Nicht committen, nicht pushen: Das kommt aus Schritt 5 und 6. Jeder Schritt
  läuft im Worktree über `node .claude/kit/worktree.mjs in <pfad> -- <kommando>`, etwa
  `node .claude/kit/worktree.mjs in <pfad> -- node tools/version.mjs --patch`.

**Fremde `RELEASING.md`.** Die Grenze ist der erste Schritt, der festschreibt oder
veröffentlicht (`git commit`, `git push`, `git tag`, ein Release-Kommando). Alles davor
fährt der Skill; ab dort übernimmt er mit Lauf, Commit und Push. Stehen **hinter** dem
ersten festschreibenden Schritt noch weitere Schritte, führt der Skill sie nach seinem
Commit aus und sagt das im Abschlussbericht.

**Reihenfolge der Schritte.** Der Skill fährt die Schritte in der Reihenfolge der
`RELEASING.md`. Im Kit-Repo heißt das: `changelog.mjs --marke` vor `sync-blobs.mjs`, weil
`sync-blobs.mjs` die fertige `CHANGELOG.md` als Blob in den Installer bettet.

Der Skill selbst kennt keine projektspezifische Versions- oder Release-Logik; diese lebt
ausschließlich in der `RELEASING.md` des jeweiligen Repos.

**Zu Schritt 6.**

**Betreff.** Hat Schritt 4 Release-Dateien erzeugt: `chore: vX.Y.Z` mit der Kennung aus
dem Bump.

**Nie ein Suffix `(Issue #N)` am Betreffende.** Daran und nur daran liest
`tools/changelog.mjs` die Paketnummer, und dieser Commit ist kein Arbeitspaket. Er
erscheint weiterhin im Changelog, dann ohne Paketreferenz; das ist gewollt. Aus demselben
Grund stehen in der Botschaft **keine** `#N`-Referenzen auf Nicht-Pakete.

**Zu Schritt 7.**

**Vor-Push-Schritt.** Nennt `RELEASING.md` einen Vor-Push-Schritt, fährt der Skill ihn
nach dem Commit (Schritt 6) und vor dem Push, im Worktree über
`node .claude/kit/worktree.mjs in <pfad> -- <kommando>`, **im Hintergrund**, und wartet
auf dessen Ende — er kann länger laufen, als ein Werkzeugaufruf im Vordergrund darf, und
endet nach seiner eigenen Frist von selbst. Seine Fortschrittszeilen und seine Schlusszeile
zeigt der Skill, bevor er pusht. Er ist kein eigener Schritt: Die Zählung bleibt `von 9`.
Nennt `RELEASING.md` keinen, oder gibt es keine `RELEASING.md`, entfällt er ersatzlos.

- Exit 0 — weiter zum Push.
- Exit 1 — die Prüfung ist rot. Der Skill zeigt das Ergebnis und fragt wörtlich:
  „Vor-Push-Prüfung rot. Trotzdem pushen? (ja/nein)“ Nur `ja` pusht;
  alles außer „ja“ heißt kein Push, weiter mit Schritt 8.
- Jeder andere Exit — Halt ohne Push, mit der Meldung des Werkzeugs; weiter mit Schritt 8.
