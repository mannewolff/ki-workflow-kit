<!-- SPDX-License-Identifier: MIT -->

## Weg über den Build-Dienst (`pushCheck`)

Gilt nur, wenn `checks.mjs plan --stage push` in Schritt 1 im Feld `"pushPruefung"` ein Objekt mit
`"ort": "buildDienst"` meldet (Issue #1216, Plan #1199 E14). Der volle Lauf findet dann im
Build-Dienst des Projekts statt statt auf diesem Rechner. **Die Pflicht ist dieselbe:**
Grün vor dem Push auf `<mainBranch>`, ein Rot hält an, `productionBranch` bleibt
unberührt. `<zweig>` ist der Wert aus `"zweig"` dieses Objekts, in der Config `pushCheck.branch`. Schritte, Zählung `von 9` und
Fortschrittszeilen bleiben; anders sind nur Schritt 5 und Schritt 7.

**Was der Build-Dienst fahren muss.** Ein Push auf `<zweig>` startet dort den Lauf der
Stufe `push` über den Batch:

```bash
node .claude/kit/checks.mjs run --stage push --since "$(git merge-base HEAD origin/<mainBranch>)"
```

Diesen Job richtet das Projekt in seinem Build-Dienst ein — dieser Skill legt ihn nicht an.
Weil der Lauf dort `checks.mjs` fährt, steht im Build-Log bei Rot dieselbe Zeile
`Verursacher (<cmd>): …` wie beim lokalen Lauf.

**Schritt 5 auf diesem Weg — Nachweis für den Commit.** Der volle Lauf fällt hier weg. Das
Commit-Gate verlangt für die Release-Dateien aus Schritt 4 trotzdem einen grünen Lauf, der
sie gesehen hat. Ihn liefert ein Lauf der Paketstufe über genau diese Dateien, im Worktree:

```bash
node .claude/kit/checks.mjs run --in <pfad> --since HEAD --finish --retry
```

Mit `--finish` wählt der Lauf wie beim Abschluss eines Pakets nach Tests (Plan #1969, E15):
Er fährt die Tests, die Version, Änderungsprotokoll und Installer selbst laden oder nennen,
und lässt den übrigen Katalog dem Build-Dienst. Mit `--retry` wie in Schritt 5
(Plan #1395, E3), und ein Wackler wird ohne Frage gemeldet wie dort. Der Job des
Build-Dienstes oben bleibt ohne den Schalter (E18). Auf dem lokalen Weg bleibt Schritt 5
der volle Lauf der Stufe `push`.

Rot hält an wie in Schritt 5: kein Commit, kein Push, weiter mit Schritt 8. Hat Schritt 4
nichts erzeugt, meldet er `leeresPaket`, und Schritt 6 entfällt wie beschrieben.

Nach dem grünen Nachweislauf, vor dem Commit, folgt die Sicherheitsprüfung aus Schritt 5 —
mit demselben Anker `merge-base HEAD origin/<mainBranch>`, nicht mit `HEAD`, denn geprüft
wird der Batch, der hinausgeht. `kritisch` und `ausfall` halten an wie dort.

**Schritt 7 auf diesem Weg — Push über den Prüfzweig.** Der Vor-Push-Schritt aus
`RELEASING.md` läuft wie beschrieben davor. Dann, aus dem Worktree:

1. Den Stand auf den Prüfzweig pushen. Vor jedem Push auf den Prüfzweig holt der Skill in
   der Hauptkopie eine offen gebliebene Freigabe des Runners nach (Plan #1965, E8); das
   Kommando löscht nur mit Lease auf den Commit des Runners und lässt einen fremden Stand
   stehen. Sein `grund` steht als eine Zeile im Bericht, ein `bereinigt: false` hält nicht
   an — ein belegter Zweig weist den Push danach ab:

   ```bash
   node .claude/kit/worktree.mjs clean-check-branch
   node .claude/kit/worktree.mjs push --in <pfad> --to full-check-branch
   ```

   Beide sind Netz-Schritte des Kits aus `worktree.md`, von der Sandbox ausgenommen; meldet
   `clean-check-branch` einen Hook, gilt das wie `bereinigt: false`. Ab hier ist `<zweig>` das Feld
   `zweig` der Ausgabe von `push` und `<sha>` ihr Feld `commit`. `full-check-branch` ist
   `pushCheck.branch` selbst, getrennt von den Prüfzweigen je Rechner
   `<pushCheck.branch>-<rechner>` der Prüfung je Karte (Issue #2754): Auf dem eigenen liegt nach ihr
   ihr geprüfter Stand mit eigenem Release-Commit, und der Release-Commit dieses Laufs entsteht auf
   dem lokalen `<mainBranch>` — beide folgen auf denselben Ausgangsstand, und der Push dorthin
   scheiterte als Non-Fast-Forward. Der Rückfall aus `worktree.md` nennt den vollen Namen
   `refs/heads/<zweig>`: Der Worktree steht auf einem losgelösten `HEAD`, und den Prüfzweig gibt es
   vor dem Push nicht, weil Schritt 8 ihn nach jedem Lauf löscht (Issue #1518). Wird der Push
   abgewiesen, liegt auf `<zweig>` noch ein fremder Stand, etwa der volle Lauf eines anderen
   Rechners — der Lauf endet mit dieser Meldung, weiter mit Schritt 8. Kein `--force`.
2. Warten, bis der Build-Dienst fertig ist. `<sha>` ist die volle Ausgabe von
   `git -C <pfad> rev-parse HEAD`, nie ein gekürzter Hash:

   ```bash
   node .claude/kit/board.mjs code ci-wait --commit <sha> --timeout-min 120
   ```

   Das Kommando wartet selbst (Plan #2131, A10; Kriterium 5 der fachlichen Quelle #2130); der
   Skill wiederholt nichts. Es läuft im Hintergrund, weil es länger dauern kann, als ein
   Werkzeugaufruf im Vordergrund darf, und der Skill wartet auf sein Ende. Die **Frist ist
   120 Minuten**; findet es nach 5 Minuten keinen Lauf zu `<sha>`, endet es vorher. Gehandelt
   wird nach dem Feld `ergebnis`:

   - `gruen` — weiter mit 3.
   - `rot` — Halt, wie unten beschrieben.
   - `kein Lauf` — der Build-Dienst hat zu `<sha>` keinen Lauf gestartet. Fehlschlag: kein
     Push auf `<mainBranch>`, weiter mit Schritt 8.
   - `frist` — die 120 Minuten sind abgelaufen; das Feld `schritt` nennt den erreichten
     Schritt. Fehlschlag wie bei `kein Lauf`.
   - `keine` — siehe unten.

   Ein Fehlschlag des Aufrufs selbst (Netz, Anmeldung) zählt wie `frist`. Bei `kein Lauf`,
   `frist` und einem Fehlschlag nennt der Skill dem Inhaber den Notfallweg
   `/push-main emergency` als Möglichkeit, falls der Build-Dienst ausgefallen ist (Abschnitt
   „Notfallweg“), und startet ihn nicht selbst.
3. `<mainBranch>` nur bei `gruen` pushen — mit demselben Kommando wie in Schritt 7:

   ```bash
   node .claude/kit/worktree.mjs push --in <pfad> --to main
   ```

   Das grüne Urteil für `<sha>` ist hier der Nachweis, dazu die Sicherheitsprüfung.
   `--with-human-word` hängt der Skill nur nach dem ausdrücklichen Wort des Menschen an
   (`publish-state.md`), nie nach `rot`, `kein Lauf` oder `frist`.
   Für ihn gilt der Absatz zu `--force` und zum abgewiesenen Push aus Schritt 7. Unmittelbar
   danach, in der Hauptkopie und vor dem Verwerfen der Vorbereitung, die Meldung an die Karten;
   auf einem übernommenen Stand gilt `--way vorbereitet` wie in Schritt 7:

   ```bash
   node .claude/kit/board.mjs code delivery end --base <basis> --commit <sha> --way build-dienst --build gruen --outcome uebertragen --model "<Modell der Sitzung>"
   ```

**Bei `rot` hält der Skill an wie bei einem roten Lauf in Schritt 5:** kein Push auf
`<mainBranch>`, Meldung, welcher Job rot ist (die Liste `jobs` des Aufrufs), und die
**Adresse des Build-Logs** zum Commit `<sha>` — dort stehen die rote Prüfung und die Zeile
`Verursacher (<cmd>): …`. Bei `codeHost` `github` ist das
`https://github.com/<repo>/commit/<sha>/checks`, bei `gitlab` die Pipeline-Seite des
Projekts zum Commit (`<projekt-url>/-/pipelines?sha=<sha>`); `<repo>` nennt
`node .claude/kit/board.mjs code repo-name`. Die Reparatur ist eine neue Karte, wie in
Schritt 5. Der Build-Job legt sie nicht an; wer sein Urteil liest, tut es (Plan #2087, A5).
Der Skill liest die Funde aus dem Protokoll der roten Jobs zum Commit `<sha>`:

```bash
node .claude/kit/board.mjs issue repair --ci <sha>
```

Die Meldung nennt danach die angelegten und die kommentierten Karten und die Handgriffe, wie
nach dem roten Lauf in Schritt 5.

**Meldet der Aufruf `keine`**, hat das Projekt keinen Build-Dienst (`codeHost` `local`).
Das ist ein Widerspruch in der Config: kein Push auf `<mainBranch>`, Meldung mit diesem
Grund, weiter mit Schritt 8.

**Schritt 8 auf diesem Weg** löscht zusätzlich den Prüfzweig, sobald er gepusht wurde — vor
dem Rückweg, auch nach Rot, Fristablauf oder abgewiesenem Push. `<sha>` ist der Commit, den
Schritt 7 auf den Prüfzweig gepusht hat:

```bash
node .claude/kit/worktree.mjs push --delete full-check-branch --lease <sha>
```

Gelöscht wird nur mit Lease, neu gegenüber dem früheren Löschen ohne (Plan #2579, E8): Steht auf
dem Prüfzweig inzwischen ein anderer Stand, bleibt er stehen. So beginnt der nächste Lauf auf einem leeren Prüfzweig und braucht nie `--force`. Scheitert
das Löschen, steht es in einer Zeile im Bericht und hält den Abbau nicht auf.

**Schritt 9 auf diesem Weg** nennt in der Nachweiszeile statt der lokalen Prüfungen den
Build-Dienst: `<hash> — gedeckt von: Build-Dienst, Prüfzweig <zweig> (gruen, <Zeitpunkt>)`.
Der CI-Hinweis entfällt — die CI hat vor dem Push gegatet.
