<!-- SPDX-License-Identifier: MIT -->

## Roter oder wackelnder Prüflauf

**Zu Schritt 5.**

**`--retry`: eine rote Prüfung einmal auf demselben Stand** (Plan #1395, E2). Ist sie
bei der Wiederholung grün, gilt sie als bestanden und hat gewackelt; der Berichtsblock
trägt unter ihrer Zeile `gelaufen:` die Zeile `Gewackelt: <cmd> → erst rot, dann gruen`.
Bleibt sie rot, ist sie rot wie bisher.

- **Ein roter Lauf hält alles an:** kein Commit, kein Push. Klare Meldung, **welcher**
  Check mit welchem Fehler fehlschlug. Der Lauf nennt dazu je roter Prüfung die
  **Verursacher-Karten** in einer eigenen Zeile (`Verursacher (<cmd>): …`) — die Karten,
  deren Commits seit dem Anker die Dateien dieser Prüfung berührt haben. Übernimm die
  Zeilen unverändert in den Bericht. Die Reparatur ist eine **neue Karte**: Die
  verursachende Karte wandert **nicht aus „In review" zurück** — sie ist abgeschlossen
  und wartet auf den Test des Menschen, und ein Rückzug verlöre genau diesen Stand.
  Genannt wird sie, damit die neue Karte weiß, wo sie ansetzt. Der Worktree wird trotzdem **abgebaut** (Schritt 8),
  und der Bericht sagt das: Der Bump ist seit Issue #656 idempotent, ein neuer Anlauf
  erzeugt ihn wieder — ein stehengebliebener Worktree wäre genau der Rest, den dieser Weg
  beseitigt.

**Die Sandbox als mögliche Ursache** (Plan #2579, E10). Nach einem roten Prüflauf oder
gescheiterter Installation im Worktree (Schritt 3) liest der Skill, als eigenen Aufruf:

```bash
printenv SANDBOX_RUNTIME
```

Bei `1` nennt die Meldung die Sandbox als mögliche Ursache: Im Teil für den PO steht in
Alltagssprache, dass die Abschirmung der Sitzung die Prüfung verhindert haben kann; unter den
Einzelheiten für den Support der Weg, den Schritt freizugeben — den roten Befehl außerhalb der
Sandbox erneut ausführen oder den gesperrten Ort oder Host in den Einstellungen der Sandbox
(`/sandbox`) freigeben. Der Mensch entscheidet wie bisher; der Skill gibt nichts selbst frei. Ob das
Rot an der Sandbox liegt, lässt sich nicht sicher erkennen, darum „mögliche Ursache“. Bei leerer
Ausgabe oder einem anderen Wert entfällt der Satz.

**Nach einem Wackler fragt der Skill nicht, er meldet** (Plan #2858, E9; Regel
`R-only-security-halts`). Unmittelbar nach dem grünen Lauf, vor Schritt 6, liest er den Block
`Fuer den Abschlussbericht:` **dieses** Laufs. Auslöser ist allein eine Zeile `Gewackelt:` ohne den
Zusatz `(früherer Lauf vom …)` — sie steht für das Feld `gewackelt` an einem Eintrag in
`laufen[]` dieses Laufs. Nie ausgelöst wird der Eintrag durch `gewackeltKarte` oder eine
vorige Zusammenfassung. Dann, in dieser Reihenfolge:

1. Die gewackelten Prüfungen mit Namen nennen, die `Gewackelt:`-Zeilen unverändert.
2. **Pro.** Die Reparaturkandidaten holen und nennen (Plan #1395, E15):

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

   Ein Fehlschlag dieses Aufrufs wird gemeldet und hält nicht an. Weiter mit Schritt 6, ohne
   Frage; die Sammelmeldung schreibt Schritt 9.

`checks.mjs run` endet in diesem Fall mit Exitcode 0 — die Prüfung ist bestanden, erst rot,
dann grün auf demselben Stand ist ein schwankender Prüflauf und kein roter.

**Pro.** **Ohne Wackler** ruft der Skill `pro run effectiveness -- candidates` ebenfalls, an
derselben Stelle: Reparaturkandidaten ohne Wackler werden genannt, halten aber nicht an.

**Nach einem roten Prüflauf legt der Skill die Reparaturkarten an** (Plan #2087, A1, A4). Der
Lauf der Push-Stufe sammelt alle Funde: Eine rote Prüfung beendet ihn nicht, jede Prüfung
bekommt ein Ergebnis, bis die Obergrenze erreicht ist. Die Meldung nennt darum alle roten
Prüfungen auf einmal. Noch vor Schritt 8, solange der Worktree steht, legt der Skill aus
der Zusammenfassung dieses Laufs die Reparaturkarten an:

```bash
node .claude/kit/board.mjs issue repair --summary <pfad>/.claude/checks-summary.json
```

Der Befehl legt je Ursache eine Karte im Backlog an und kommentiert stattdessen eine
schon offene Karte derselben Ursache; ein Fund an der Umgebung wird keine Karte, sondern ein
Handgriff. Eine Ursache ist das rote Prüfkommando mit seiner roten Testdatei, sonst das Kommando
allein; die Karte nennt alle Verursacher, auch aus verschiedenen Plänen, und trägt je Plan eine
Zeile `Plan: Issue #N` (Regel `R-repair-cards`). Die Meldung nennt die angelegten und die kommentierten Karten mit Nummer und die
Handgriffe, jeden mit seinem einen Schritt. Nach Ready zieht der Skill keine Karte: Das GO
für die Reparatur gibt der Mensch. Scheitert der Aufruf, steht das mit seinem Grund in der
Meldung; der Halt bleibt, wie er ist.

**Zu Schritt 8.**

**Einen Halt an die Karten melden** (Plan #1831, E3, E15). Hat dieser Lauf nicht auf
`<mainBranch>` gepusht, steht zuerst diese Meldung, in der Hauptkopie und solange der Worktree
noch steht:

```bash
node .claude/kit/board.mjs code delivery end --base <basis> --commit <sha> --way lokal --in <pfad> --outcome nicht-uebertragen --model "<Modell der Sitzung>"
```

- `--commit`: bei einem Halt in Schritt 3 (Rebase-Konflikt, gescheiterter Merge,
  `create` ohne Worktree) das lokale `<mainBranch>`, und `--in <pfad>` entfällt, denn gelaufen ist
  noch nichts. Bei einem Halt in Schritt 5 und danach `HEAD` des Release-Worktrees, also die
  Ausgabe von `git -C <pfad> rev-parse HEAD`.
- `--way`: Das Beispiel ist der lokale Weg. Der Notfallweg nennt `--way notfall --in <pfad>`, eine
  übernommene Vorbereitung `--way vorbereitet`. Auf dem Weg über den Build-Dienst steht
  `--way build-dienst`, nach einem roten Urteil `--way build-dienst --build rot`, nach einem grünen
  Urteil und abgewiesenem Push `--way build-dienst --build gruen`, jeweils ohne `--in`.

Ausgang von `attempt` ohne Push:

- `red` — eine Prüfung war rot: der Prüflauf oder der Nachweislauf (Schritt 5), die
  Sicherheitsprüfung mit `kritisch`, die Vor-Push-Prüfung ohne `ja` oder das Urteil des
  Build-Diensts. `--reason` nennt die rote Prüfung.
- `green` — alles war grün, gepusht wurde trotzdem nicht, etwa nach einem `nein` auf eine
  Rückfrage. `--reason` nennt, warum nicht.
- `aborted` — der Lauf hielt an, bevor ein Urteil feststand: Rebase-Konflikt, fehlende
  Abhängigkeiten, abgewiesener Push, Ablauf der Frist, kein Lauf im Build-Dienst.
  `--reason` nennt den Halt.

**Zu Schritt 9.**

**Wackler und Reparaturkandidaten.** Der Bericht nennt jede `Gewackelt:`-Zeile des
Prüflaufs unverändert und dazu, dass sie als Eintrag in die Sammelmeldung ging. Ohne sie und
ohne Reparaturkandidaten entfällt der Absatz.

**Pro.** Dazu nennt er jede Zeile `Reparaturkandidat:` aus
`pro run effectiveness -- candidates` (Schritt 5).
