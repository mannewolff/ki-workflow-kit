<!-- SPDX-License-Identifier: MIT -->

# Die Sicherheitsprüfung

Der Ablauf der Sicherheitsprüfung an einer Stelle (Issue #2116, Plan #2102, A7). `/push-main`
fährt ihn in Schritt 5, `/merge-production` vor Schritt 6, wenn die Strenge die Prüfung vor die
Auslieferung legt, und mit Build-Dienst in Schritt 7 über den Release-Commit. Die Schritte, die der Text nennt (Schritt 6, 8 und 9), sind die von
`/push-main`; wie `/merge-production` sie liest, steht dort.

**Die Sicherheitsprüfung vor jedem Push** (Plan #1988, E3 bis E6). Nach dem grünen Prüflauf
und dem Eintrag eines Wacklers, vor Schritt 6, prüft ein Modell die Änderungen, die
hinausgehen, auf Sicherheitslücken — von selbst, ohne dass jemand `/kit-review` gestartet
hat, in Community wie in Pro. Sie trägt keine eigene Nummer und zählt in keiner
Fortschrittszeile mit.

Material ist der Batch gegen den veröffentlichten Stand, auf jedem Weg derselbe Anker —
auch auf dem Weg über den Build-Dienst, dessen Nachweislauf `--since HEAD` fährt. Erst den
Anker, `<anker>` ist dessen Ausgabe:

```bash
git -C <pfad> merge-base HEAD origin/<mainBranch>
```

Dann den Stand festhalten, der hinausgeht, samt der noch nicht festgeschriebenen Dateien aus Schritt 4
(Issue #3713). `<stand>` ist das Feld `commit` der Ausgabe:

```bash
node .claude/kit/worktree.mjs in <pfad> -- node .claude/kit/board.mjs issue-review security-state
```

Material, Urteil und Nachweis nennen alle `<stand>`, nie `HEAD` und nie einen zweiten Stand. Ändert sich
im Worktree danach noch etwas, trägt der Release-Commit einen anderen Baum, und der Push auf
`<mainBranch>` weist ihn ab; dann beginnt die Prüfung hier von vorn. Scheitert der Aufruf, ist das ein
Ausfall mit seiner Meldung als Grund.

Dann das Material und den Auftrag, beide in `<tmpdir>` wie in `/kit-review`, Schritt 1,
auch für das Löschen am Ende.
Unveränderte Dateien des Kits gehören nicht zum Material (Regel `R-security-kit-parts`):
`code kit-parts` nennt sie unter `dateien`. Sie fallen aus der Liste der geänderten Pfade, und nur die
verbleibenden gehen als `:(literal)<pfad>` an den `git diff`, über eine Datei, weil die Liste für eine
Befehlszeile zu lang sein kann (Issue #3655). Ausschlüsse gehen nie an `xargs`: Es teilt eine lange Liste
auf mehrere `git diff` auf, und jeder Ausschluss gälte nur in seinem Teil (Issue #3721). Bleibt kein Pfad,
steht in der Datei `:(exclude)*`, und das Material ist leer:

```bash
node .claude/kit/worktree.mjs in <pfad> -- node .claude/kit/board.mjs code kit-parts --commit <stand> > <tmpdir>/sicherheit-kit-teile.json
```

```bash
git -C <pfad> diff --name-only -z --no-renames <anker>...<stand> > <tmpdir>/sicherheit-geaendert.txt
```

```bash
node -e "const f=require('fs');const [teile,geaendert,nach]=process.argv.slice(1);const kit=new Set(JSON.parse(f.readFileSync(teile,'utf-8')).dateien.map((p)=>Buffer.from(p).toString('latin1')));const rest=f.readFileSync(geaendert,'latin1').split('\0').filter((p)=>p&&kit.has(p)===false);f.writeFileSync(nach,(rest.length?rest.map((p)=>':(literal)'+p):[':(exclude)*']).join('\0'),'latin1')" <tmpdir>/sicherheit-kit-teile.json <tmpdir>/sicherheit-geaendert.txt <tmpdir>/sicherheit-pfade.txt
```

```bash
xargs -0 git -C <pfad> diff <anker>...<stand> -- < <tmpdir>/sicherheit-pfade.txt > <tmpdir>/sicherheit-material.txt
```

Steht in der Ausgabe von `code kit-parts` ein `grund`, ist der Lieferstand nicht feststellbar: Dann
bleibt jede Datei des Kits im Material, und das Ergebnis der Prüfung in Schritt 9 nennt die Zeile aus
`grund` wörtlich, mit dem Weg „Kit-Update ausführen“. Scheitert `code kit-parts` oder einer der
Aufrufe danach, entsteht das Material ohne Ausnahme mit `git -C <pfad> diff <anker>...<stand>`.

Der Auftrag, im Worktree: Das Kit kürzt eingebettete Blobs nur, wenn ihre Quelle im Projekt liegt, und
die neuen Quellen liegen nur dort, nicht in der Hauptkopie (Issue #3724):

```bash
node .claude/kit/worktree.mjs in <pfad> -- node .claude/kit/board.mjs issue-review review-brief --role sicherheit --material-file <tmpdir>/sicherheit-material.txt --file <tmpdir>/sicherheit-auftrag.md --grenze-pruefen
```

Mit `--grenze-pruefen` misst das Kit den fertigen Auftrag gegen die Grenze des Prüfers. Darüber endet
der Aufruf mit Exit ungleich 0 und `ursache` `zuVielMaterial` (Issue #3656). Dann startet kein Prüfer,
und es gilt der Ausfall unten mit dem Satz „Sicherheitsprüfung ausgefallen: zu viel Material für die
Sicherheitsprüfung. Ohne sie veröffentlichen?“ Dazu nennt der Skill den nächsten Schritt: in kleineren
Schritten veröffentlichen oder ausdrücklich ohne Sicherheitsprüfung veröffentlichen. `zeichen` und
`grenze` stehen unter „Einzelheiten für den Support“, nicht im Teil für den PO.

Eingebettete Blobs im Material — Base64-Literale ab 1000 Zeichen, etwa die Konstanten eines
Installers — kürzt das Kit selbst auf eine Platzhalterzeile und meldet ihre Zahl als
`blobsGekuerzt`; ihre Quellen stehen, sofern geändert, selbst im Diff (Issue #2081). Gekürzt
wird nur ein Blob, dessen Inhalt als versionierte Datei im Projekt liegt, oder einer in einer
entfernten Zeile; jeder andere bleibt im Wortlaut stehen und wird als `blobsErhalten` gezählt
(Issue #2083). Der Platzhalter nennt Länge, SHA-256 des Inhalts und den Quellpfad, damit ein
Blob nicht unbemerkt auf eine andere Projektdatei umgestellt wird (Issue #2127).

Geprüft wird mit der Rolle `sicherheit` für den ganzen Push, mit der Rolle `code-review` nur
je offenem Hotfix, ausgewertet mit `issue-review review-result` (`hotfix.md`, Absatz „Zu Schritt 5.“). Den Prüfer
wählt das Feldpaar aus `/kit-review`, genau einer, kein weiterer:

- **Bei gesetztem `reviewModel`** startet der Skill über das Agent-Tool einen Agenten mit
  `subagent_type: kit-pruefer` und dem Modell aus `reviewModel`, **im Hintergrund**, mit dem
  Auftrag `Lies <tmpdir>/sicherheit-auftrag.md`. Er wartet höchstens 10 Minuten auf die
  Abschlussnachricht, stoppt den Agenten danach und wertet das als Ausfall `zeitgrenze`.
  Die Abschlussnachricht schreibt er unverändert nach `<tmpdir>/sicherheit-antwort.md`.
- **Bei gesetztem `reviewCommand`** startet das Kit das Kommando und beendet es nach
  10 Minuten selbst; dann meldet es den Ausfall `zeitgrenze`:

  ```bash
  node .claude/kit/board.mjs issue-review start --code-review --timeout-min 10 --brief <tmpdir>/sicherheit-auftrag.md --output <tmpdir>/sicherheit-antwort.md
  ```

Endet `review-brief` oder `start` mit Exit ungleich 0, ist das ein Ausfall mit diesem Grund.

Antwortet `start` mit `nicht-erlaubt`, gibt die Sitzung `grund` wörtlich aus, ruft
`reviewer confirm` nicht selbst auf und startet das Programm nicht auf anderem Weg: Erlauben
kann nur der Mensch. Für das Veröffentlichen ist das der Ausfall unten; die Frage dort
nennt den Prüfer und den Schritt zum Erlauben, beides steht in `grund`.

Die Antwort wertet das Kit aus, nicht die Session — im Worktree, weil die Verursacher-Karten
aus seinen Commits seit dem Anker kommen:

```bash
node .claude/kit/worktree.mjs in <pfad> -- node .claude/kit/board.mjs issue-review security-result --file <tmpdir>/sicherheit-antwort.md --base <anker> --commit <stand> --cards
```

Das Kommando stuft einen Befund KRITISCH oder WICHTIG ohne Angreifer, Grenze oder Folge
selbst auf HINWEIS herab, legt mit `--cards` je Befund KRITISCH oder WICHTIG zum Projekt eine
`[Task]`-Karte im Backlog an oder kommentiert die offene Karte mit demselben Titel und gibt
im Feld `ergebnis` das Urteil aus. Keine Karte geht nach Ready. Eine Karte, die
`issue check-form` nicht besteht oder am Board scheitert, steht mit Titel und Grund im Feld
`nichtAngelegt`; sie ändert das Urteil nicht, hält nicht an, und der Bericht in Schritt 9
nennt sie mit ihrem Grund (Issue #2213).

`--commit <stand>` ist der geprüfte Stand: Seinen Baum bescheinigt der Nachweis, und an ihm ordnet das Kit jeden Befund KRITISCH oder WICHTIG dem
Projekt oder einem unveränderten Teil des Kits zu (Regel `R-security-kit-parts`, Issue #3658). Befunde
zum Kit stehen getrennt im Feld `kitBefunde` und halten nichts an, auch nicht KRITISCH; eine
`[Task]`-Karte bekommen sie nicht. Mit `--cards` entsteht dazu einmal eine `[Human]`-Karte mit einem Text
an den Anbieter; `karte` nennt sie je Befund, und `kitZeilen` trägt je schon gemeldetem Befund eine Zeile
mit der früheren Karte oder den Grund, warum keine entstand (Issue #3659). Gehandelt wird allein nach `ergebnis`:

- **`gruen`** — kein Befund KRITISCH zum Projekt. Weiter mit Schritt 6. `gruen` kann Befunde WICHTIG
  und HINWEIS tragen; sie halten nicht an, ihre Karten entstehen trotzdem, und Schritt 9
  nennt sie.
- **`kritisch`** — endet wie ein roter Prüflauf: kein Commit, kein Push, weiter mit
  Schritt 8, der Worktree wird abgebaut. Der Bericht nennt jeden Befund KRITISCH im Wortlaut
  und die Karte, die zu seiner Behebung im Backlog liegt.
- **`ausfall`** — keine auswertbare Antwort, die Zeitgrenze überschritten oder ein
  gescheiterter Aufruf. Der Skill fragt wörtlich: „Sicherheitsprüfung ausgefallen: <Grund>.
  Ohne sie veröffentlichen?“ Nur `ja` fährt fort mit Schritt 6, und Schritt 9 vermerkt
  „ohne Sicherheitsprüfung veröffentlicht“. Alles andere endet wie ein roter Lauf: kein
  Commit, kein Push, weiter mit Schritt 8.

Scheitert `security-result` selbst, ist das ein Ausfall mit seiner Meldung als Grund.

**Zu Schritt 9.**

**Sicherheitsprüfung.** Der Bericht nennt ihr `ergebnis` aus Schritt 5, jede angelegte und
jede kommentierte Karte mit Nummer und Titel und die Befunde WICHTIG und HINWEIS, dazu jeden Befund
aus `kitBefunde` mit Schweregrad, Titel und Fundstelle unter „Befunde zum Kit, halten nichts an“, dazu die
Nummer seiner Karte aus `karte` und die Zeilen aus `kitZeilen` wortgetreu, und
einmal die Zeile aus `grund` von `code kit-parts` oder `lieferstandGrund` von `security-result`, wenn
eine davon dasteht. Hat der
Mensch nach einem Ausfall mit `ja` geantwortet, steht dort „ohne Sicherheitsprüfung
veröffentlicht“ mit dem Grund des Ausfalls.

**Zählung der Funde.** `security-result --cards` zählt die Funde selbst für die Frage nach einer
maschinellen Prüfung und legt das Ergebnis in das Feld `fundzaehlung` (Plan #3768 E7). Steht dort
`fundzaehlung.ok === false`, trägt der Bericht einen Satz: „Das Zählen der Funde für die Frage nach
einer maschinellen Prüfung ist gescheitert: <grund>“ mit dem Wert aus `fundzaehlung.grund`; das
Urteil und der Push bleiben, wie sie sind. Je Eintrag in `fundzaehlung.ideen` mit `angelegt` oder
`ergaenzt` nennt der Bericht die Idee mit Nummer (`karte`) und Titel, geholt mit
`node .claude/kit/board.mjs issue get <karte>`, und dazu „neu angelegt“ bzw. „ergänzt“. Ohne
gescheitertes Zählen und ohne Idee entfällt der Absatz.
