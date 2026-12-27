<!-- SPDX-License-Identifier: MIT -->

## Der geprüfte Stand (`publish-state`)

**Pro.** Gilt, wenn Schritt 1 im Feld `"pushPruefung"` ein Objekt mit `"ort": "buildDienst"`
meldet, ohne das Argument `full` und außerhalb des Notfallwegs (Plan #2145, E12; Kriterium 3 der
fachlichen Quelle #2142). Die Prüfung je Karte hat jeden fertigen Stand schon im Build-Dienst
geprüft, samt Sicherheitsprüfung; `push main` prüft hier nichts mehr selbst und startet nichts,
außer in den Zweigen für `grund: "volle-pruefung-steht-aus"` und `grund: "ohne-karte"` unten — kein Worktree, kein Prüflauf, kein Commit. Es schiebt genau den Commit, den der Build-Dienst grün
geprüft hat, oder nennt, warum es das nicht kann. Die Schritte 1 und 2 oben laufen vorher, die
Schritte 3 bis 9 entfallen; dieser Weg zählt seine eigenen, `Schritt k von 4`.

**Offene Hotfixes.** Hat Schritt 2 übernommene Hotfixes gemeldet (`uebernommen` nicht leer),
endet der Lauf vor Schritt 1 mit diesem Grund: Den Auslieferungszweig zum Vorfahren machen und das
Review nachholen (Schritt 3 und 5) veränderte den geprüften Stand. Der Weg nach vorn ist
`/push-main full`. Den Halt meldet er wie unten für ein anderes `ergebnis` als `gruen`, mit dem
lokalen `<mainBranch>` als `--commit`.

> `Schritt 1 von 4 — Stand lesen (laeuft)`

In der Hauptkopie:

```bash
node .claude/kit/worktree.mjs publish-state
```

Das Kommando holt `origin` selbst und meldet als JSON `ergebnis`, `commit`, `zweig` (der eigene
Prüfzweig dieses Rechners), `karten`, `jobs`, `adresse`, `sicherheit`, `codeReview`, `kitStand`, `handgriff`,
`ursache`, `grund`, `wartend`, `ungeprueftOhneKarte`, `herkunft`, `abdeckung`, `einrichtungsfehler`, `wiederholung`,
`entscheidung`, `pruefstandZeilen`, `naechsterSchritt` und `meldung`. Im Kit-Repo steht davor eine Zeile `Kit-Stand:` mit Commit und
Herkunft; der Skill gibt sie unverändert weiter, denn mit diesem Stand des Kits arbeitet der Lauf
(Plan #2145, E16). Dann nennt er in einer Zeile das `ergebnis` mit den Karten aus `karten` und
darunter die Zeile zum Code-Review: das `ergebnis` aus `codeReview` mit seinem `grund`, danach
die Zusammenfassung `zeile` unverändert (Plan #2533, E9, E10). Ist `codeReview` `null`, entfällt
sie; `vor-push` heißt, das Code-Review läuft erst in Schritt 2 (Plan #2837, E11). Trägt `sicherheit` ein
Feld `kitBefunde`, nennt er die Befunde daraus als „Befunde zum Kit, halten nichts an“: Sie betreffen
unveränderte Teile des Kits, ändern das `ergebnis` nicht und lösen keine Frage aus (Issue #3658). Darunter folgen die
Zeilen aus `pruefstandZeilen` unverändert, je Zeile eine (Plan #3056, E6 bis E9; Kriterien 4, 5, 6 und 9
der fachlichen Quelle #2787): je Prüfung der Lauf der Herkunft (`Herkunft:`, ein behaltenes Ergebnis mit
`(behalten)`), setzt sich die Testabdeckung aus mehreren Läufen zusammen, die Zahl der Läufe und ihre
Prüfungen (`Testabdeckung zusammengesetzt aus …`), ein Fehler an der Einrichtung einer Prüfung
(`Einrichtungsfehler:`, mit der Reparaturkarte, wenn das Kit ihn selbst korrigiert) und eine Wiederholung
ohne Urteil (`Wiederholung:`); bei `laeuft` stattdessen, was neu läuft, was behält und die erwartete
Dauer, die Gesamtdauer als `(unvollständig)` gekennzeichnet, wenn einer Prüfung die Dauer fehlt. Ist die
Liste leer, entfällt der Block. Die Zeilen stehen bei den Angaben, nicht im Teil für den PO: Den
Einrichtungsfehler sagt dort `meldung` in Alltagssprache, ohne Verweis an den Support (Regel `R-wording`).
Gehandelt wird allein nach `ergebnis`:

- **`gruen`** — der Build-Dienst hat `commit` grün geprüft, `commit` enthält jeden lokalen Commit
  und den Kopf jedes fremden Prüfzweigs und folgt als Fast-Forward auf `origin/<mainBranch>`.
  Weiter mit Schritt 2.
- **`rot`** — der Skill nennt die roten Prüfungen aus `ursache`, je rotem Job den Namen aus
  `jobs` und die `adresse` (fehlt sie: „keine Adresse“).
- **`laeuft`** — der Skill meldet, dass die Prüfung noch läuft, mit `ursache`, und gibt nichts
  frei; er wartet nicht, außer in den Zweigen für `grund: "volle-pruefung-steht-aus"` und `grund: "ohne-karte"` unten.
- **`nicht-geprueft`**, **`konflikt`** und **`unvollstaendig`** — der Skill nennt `ursache`, bei
  einem Fund an der Umgebung dazu `handgriff`.
- **`nicht-lesbar`** — das Ergebnis der Prüfung ließ sich gerade nicht abrufen, weil `git fetch`
  oder die Abfrage des Build-Diensts scheiterte oder der Aufruf aus einer Sandbox kam; am Stand ist
  nichts falsch. Der Lauf endet ohne Push und ohne `attempt`, `meldung` wird wörtlich ausgegeben.
  Eine interaktive Sitzung darf den Aufruf einmal wiederholen, als eigenen Aufruf allein in der
  Zeile; eine Sitzung des Runners (gesetztes `KIT_AGENT_MODEL`) tut es nicht.
- **`nichts`** — es gibt nichts zu veröffentlichen.

**Rückfall bei einem Hook des Projekts** (Plan #2579, E9). Ist `ergebnis` `nicht-lesbar` und nennt
`ursache` einen Hook des Projekts, holt der Skill in der Hauptkopie mit dem bisherigen `git`-Aufruf,
der in der Sandbox läuft und wie bisher eine Freigabe braucht, und fragt `publish-state` danach ohne
eigenen Abruf ab, je Zeile ein Aufruf; für die übrigen Netz-Schritte dieses Laufs gilt der Rückfall
aus `worktree.md`:

```bash
git fetch --prune origin
node .claude/kit/worktree.mjs publish-state --no-fetch
```

Gehandelt wird dann nach dem `ergebnis` dieses zweiten Aufrufs.

**Freigabe im Fernbetrieb** (Pro, Issue #2528, Plan #2521 E19, Regel `R-remote-approval`). Fehlt die
getippte Phrase, geht es nach `gruen` nur mit der Freigabe des Kunden am Board weiter. `<commit>` ist
der volle Wert aus `publish-state`, `<karten>` sind die Nummern aus `karten`, mit Komma getrennt; der
Aufruf steht allein in der Zeile:
`node .claude/kit/board.mjs issue dialog approval --commit <commit> --cards <karten>`.
Nur mit `freigegeben: true` geht es weiter mit Schritt 2; der Skill nennt `karte` und `kommentar`
der Freigabe im Bericht. Sonst endet der Lauf ohne Push, ohne `attempt`, und nennt den `grund`:
`anderer-commit` — die Freigabe nennt einen anderen Stand, für den neueren Commit ersetzt eine neue
Rückfrage die ältere; `keine-freigabe` — an keiner der Karten steht eine; `kein-fernbetrieb` — es
gilt die getippte Phrase. Scheitert der Aufruf, gilt das wie `keine-freigabe`. Den vollen Weg und
den Notfallweg gibt es ohne getippte Phrase nicht.

Trägt die Ausgabe `meldung`, gibt der Skill sie wörtlich aus, bevor er anhält oder fragt: oben der
Teil für den PO, darunter die Einzelheiten für den Support mit `ursache`, den roten Jobs, der
`adresse` und `naechsterSchritt`; was die Punkte oben nennen, steht damit schon dort und wird nicht
wiederholt (Plan #2238, A9).

**Volle Prüfung steht aus (`grund: "volle-pruefung-steht-aus"`).** Trägt ein `nicht-geprueft` oder
`unvollstaendig` diesen Grund, warten fertige Karten auf die volle Prüfung (Plan #3219, E6, E7;
Kriterien 5 und 12 der fachlichen Quelle #3217). Das ist kein Fehler und keine Warnung: Der Skill
nennt den Stand „noch nicht voll geprüft“ mit den Karten aus `wartend.karten` und startet die volle
Prüfung ohne Rückfrage, in der Hauptkopie `node .claude/kit/night.mjs --card-check --again` als
eigenen Aufruf allein in der Zeile, mit großzügigem Zeitrahmen. Dazu sagt er: „Die volle Prüfung
läuft jetzt, voraussichtliche Dauer: <dauer>.“ `<dauer>` ist `wartend.dauer` aus `publish-state`,
dieselbe Schätzung, die er bei `laeuft` zeigt; ohne Wert steht dort „Dauer noch unbekannt“. Danach
fragt er `node .claude/kit/worktree.mjs publish-state` ab, je Abfrage ein eigener Aufruf allein in
der Zeile, bis `ergebnis` nicht mehr `laeuft` ist; er endet nicht, solange die Prüfung läuft. Ist es
dann `gruen`, geht es weiter wie bei `gruen` mit Schritt 2 und veröffentlicht. Bei `rot` nennt er die
roten Prüfungen wie oben und endet mit `naechsterSchritt`; die Reparaturkarten legt die Prüfung je
Karte wie heute an. Bei jedem anderen Ergebnis handelt er nach dessen Punkt oben und endet.
`delivery end` läuft in diesem Zweig erst mit dem neuen Ergebnis; der Start zählt nicht als eigener
Anlauf. Die Frist des Code-Reviews zählt dann ab dem grünen Urteil, nicht ab `code delivery begin`;
ein zweiter Aufruf von `code delivery begin` entfällt. Im Fernbetrieb startet der Skill ebenso wie von Hand; die Freigabe am Board holt er danach bei
`gruen` wie oben. Mit gesetztem `KIT_AGENT_MODEL` außerhalb des Fernbetriebs startet er nichts und
endet wie heute; der Weg ohne Menschen ist der Veröffentlichungslauf (`push main unattended`).

**Wartende Änderung ohne Karte (`grund: "ohne-karte"`).** Trägt ein `nicht-geprueft` oder
`unvollstaendig` dazu `grund: "ohne-karte"`, ist jeder ungeprüfte Commit ohne Karte (Plan #2503,
E12; Kriterium 3 der fachlichen Quelle #2473). Der Skill nennt je Commit aus `ungeprueftOhneKarte`
den kurzen Hash und den Betreff, veröffentlicht den ungeprüften Stand nicht und bietet an, die
Prüfung jetzt zu starten: „Prüfung für diese Änderungen jetzt starten und danach veröffentlichen?“
Mit Zustimmung (`ja`, im englischen Projekt `yes`) startet er in der Hauptkopie
`node .claude/kit/night.mjs --card-check --again` als eigenen Aufruf allein in der Zeile, mit
großzügigem Zeitrahmen, denn die Prüfung kann lange dauern. Danach fragt er
`node .claude/kit/worktree.mjs publish-state` ab, je Abfrage ein eigener Aufruf allein in der Zeile,
bis `ergebnis` nicht mehr `laeuft` ist; er endet nicht, solange die Prüfung läuft. Ist es dann `gruen`, geht es weiter wie bei `gruen` mit
Schritt 2; bei jedem anderen Ergebnis handelt er nach dessen Punkt oben und endet. Ohne Zustimmung
endet der Lauf wie heute mit `delivery end` und `--outcome nicht-uebertragen` (unten). `delivery end`
läuft in diesem Zweig erst nach der Antwort, nach einer Zustimmung erst mit dem neuen Ergebnis; das
Angebot zählt nicht als eigener Anlauf. Unbeaufsichtigt (gesetztes `KIT_AGENT_MODEL`) fragt der Skill
nicht und startet nichts, er endet wie heute.

Endet der Lauf hier, meldet der Skill das zuerst an die Karten, in der Hauptkopie und bei
`nicht-lesbar` erst nach einer Wiederholung. `<commit>` ist der Wert aus `publish-state`, fehlt er,
das lokale `<mainBranch>`; bei `rot` kommt `--build rot` hinzu:

```bash
node .claude/kit/board.mjs code delivery end --base origin/<mainBranch> --commit <commit> --way build-dienst --outcome nicht-uebertragen --model "<Modell der Sitzung>"
```

Bei jedem anderen `ergebnis` als `gruen` endet der Lauf mit `naechsterSchritt` als letzter
Zeile — ohne Push, ohne `attempt`, ohne eigene Prüfung und ohne Start, außer in den Zweigen für `grund: "volle-pruefung-steht-aus"` und `grund: "ohne-karte"` oben. Ein solches `push main`
zählt nicht als Anlauf (Kriterium 6 der fachlichen Quelle #2130). Eine erneute Prüfung desselben
Stands löst der Mensch aus; `naechsterSchritt` nennt dann
`node .claude/kit/night.mjs --card-check --again`, bei `nicht-lesbar` dagegen
`node .claude/kit/worktree.mjs publish-state`, denn dort gibt es nichts neu zu prüfen. Fällt der Build-Dienst aus, bleibt dem
Inhaber der Notfallweg `/push-main emergency`; den vollen Weg mit eigenem Prüflauf gibt es nur
mit `/push-main full`.

> `Schritt 2 von 4 — Push (laeuft)`

Ohne grünes Urteil der Sicherheitsprüfung gibt nur das ausdrückliche `ja` des Menschen frei
(#1978, Kriterium 9). Ein `ergebnis` `entfallen` gibt ohne Frage frei: Die Strenge legt die
Sicherheitsprüfung vor die Auslieferung, `publish-state` meldet es nur, solange sie das tut, und die
Bestätigung trägt die Zeile aus `naechsterSchritt` (Issue #2534). Trägt `sicherheit` sonst kein `ergebnis` `gruen` oder ist es `null`, fragt der
Skill wörtlich: „Sicherheitsprüfung für <commit> nicht grün: <ergebnis oder keine>. Ohne sie
veröffentlichen?“ Alles außer `ja` (im englischen Projekt `yes`) endet ohne Push; den Anlauf hält dann `attempt` mit
`--result red` (Sicherheitsprüfung `rot`) oder `--result aborted` (sonst) fest, beide mit
`--reason`. Nach einem `ja` vermerkt die Bestätigung „ohne Sicherheitsprüfung veröffentlicht“.

**Pro.** Danach das Code-Review, unmittelbar vor dem Push (Plan #2837, E2, E3, E11). In der
Hauptkopie, als eigener Aufruf allein in der Zeile, `<commit>` ist der volle Wert aus `publish-state`:

```bash
node .claude/kit/worktree.mjs code-review-run --commit <commit>
```

Seine Frist ist die Restzeit bis `checkLimits.codeReviewMin` (Vorgabe 30 Minuten) nach
`code delivery begin`, nach einer hier gestarteten vollen Prüfung nach deren grünem Urteil für den
Commit, abzüglich einer Minute für den Push; das rechnet das Kommando. Zeile, Einträge, Halt bei `rot`, das Ende ohne Push ohne
Menschen und der Vermerk gelten wie in `code-review.md` (Plan #2858, E10): Kein `ja` bei `gemeldet`
oder einem Ausfall des Code-Reviews; beides geht als Eintrag in die Sammelmeldung, und der Push
geht weiter. Nur bei `rot`, einem Fund KRITISCH der Art Sicherheit oder ohne erkennbare Art, fragt
der Skill wörtlich: „Code-Review für <commit> nicht grün: rot. Ohne grünes Code-Review
veröffentlichen?“ Nur `ja` gibt frei; ein Nein endet ohne Push, `attempt` hält den Anlauf mit
`--result red` und `--reason` fest. Nach einem `ja` vermerkt die Bestätigung „ohne grünes
Code-Review veröffentlicht“. Die Frage zur Sicherheitsprüfung steht davor und für sich, eine
gemeinsame Frage gibt es nicht mehr.

Dann der veröffentlichte Stand vor dem Push, in der Hauptkopie; seine Ausgabe ist `<basis>`, und
Anläufe mit derselben Basis zählen zu einer Veröffentlichung:

```bash
git rev-parse origin/<mainBranch>
```

Dann der Push, `<commit>` ist der volle Wert aus `publish-state`:

```bash
node .claude/kit/worktree.mjs push --commit <commit> --to main
```

**Das Wort des Menschen** (Issue #3661), auf jedem Weg von `push main`: Der Push nach `main` überträgt
nur mit Nachweis für genau diesen Stand. Hat der Mensch in diesem Lauf auf die Frage zur ausgefallenen
oder nicht grünen Sicherheitsprüfung oder zum roten Code-Review mit `ja` geantwortet, hängt der Skill
`--with-human-word` an dasselbe Kommando, sonst nie: nicht nach der Phrase `push main` allein, nicht
ohne Menschen und nicht, um eine Abweisung zu umgehen. Fehlt der Nachweis, endet der Lauf wie bei
einem abgewiesenen Push mit der Meldung, die das Fehlende nennt. Den Weg aus `grund` nennt der Bericht.

Der Push geht ohne Worktree, ohne Prüflauf und ohne Commit: Hinaus geht genau der Commit, den der
Build-Dienst geprüft hat, bei erreichbarem Code-Host innerhalb der Frist `checkLimits.codeReviewMin`
(Vorgabe 30 Minuten) und im ersten Anlauf.
Den Schutz des Hauptzweigs prüft der Code-Host am Commit selbst (#1346). **Kein `--force`.** Wird
der Push abgewiesen, ist `origin` seit `publish-state` weitergelaufen: Der Skill hält den Anlauf mit
`--result aborted --reason "<Meldung>"` fest und endet; ein neues `push main` liest den Stand neu.
Endet der Lauf hier ohne Push, nach einem Nein zur Sicherheitsprüfung oder zum Code-Review, ohne Menschen nach Rot
oder Ausfall des Code-Reviews oder nach einem abgewiesenen Push,
meldet er das wie oben, mit `--build gruen`.

> `Schritt 3 von 4 — Anlauf und Nullpunkt (laeuft)`

Nach dem gelungenen Push, in der Hauptkopie, je ein Aufruf:

```bash
node .claude/kit/worktree.mjs attempt --base <basis> --commit <commit> --result pushed
```

```bash
node .claude/kit/checks.mjs integration --pushed <commit>
```

Der erste hält den einen Anlauf dieser Veröffentlichung fest (wie in Schritt 8), der zweite setzt
den Nullpunkt des Integrationslaufs (wie in Schritt 7). Scheitert einer, steht das als eine Zeile
im Bericht; der Push ist schon geschehen.

Dazu die Meldung an die Karten (Plan #1831, E6), ebenfalls in der Hauptkopie:

```bash
node .claude/kit/board.mjs code delivery end --base <basis> --commit <commit> --way build-dienst --build gruen --outcome uebertragen --model "<Modell der Sitzung>"
```

> `Schritt 4 von 4 — Nachziehen und Prüfzweig (laeuft)`

```bash
node .claude/kit/worktree.mjs catch-up-check
```

Bei `nachziehen: true` zieht die Hauptkopie nach, je Zeile ein Aufruf:

```bash
node .claude/kit/worktree.mjs fetch
git rebase origin/<mainBranch>
```

Das Rebase überspringt die lokalen Commits, deren Patch der geprüfte Commit schon trägt, und
bringt so den Release-Commit und die Reparatur-Commits der Prüfung je Karte in den lokalen Zweig
(Plan #2145, E11). Danach fährt der Skill den Nach-Push-Schritt aus `RELEASING.md` wie in
Schritt 8. Bei `nachziehen: false` gilt Schritt 8: `grund` nennen, die Kommandos als kopierbare
Zeile, kein Nach-Push-Schritt.

Zuletzt der eigene Prüfzweig, `<zweig>` ist der Wert aus `publish-state`; das Kommando löscht genau
ihn:

```bash
node .claude/kit/worktree.mjs push --delete check-branch --lease <commit>
```

Gelöscht wird nur der eigene Prüfzweig und nur, solange er auf `<commit>` steht; die Lease
schützt einen Stand, den die Prüfung je Karte inzwischen neu übertragen hat. Fremde Prüfzweige
löscht der Skill nie: Sie räumt der andere Rechner bei seiner nächsten Prüfung selbst, sobald
`origin/<mainBranch>` seine Commits als Patch enthält, damit seine Statusdatei nie auf einen fremd
gelöschten Zweig zeigt. Scheitert das Löschen, steht es als eine Zeile im Bericht.

**Bestätigung.** Sie beginnt mit dem Satz für den PO aus Schritt 9. Der Bericht nennt den neuen Stand von `origin/<mainBranch>` mit dem Hash, die
Zeile `Kit-Stand:`, falls `publish-state` sie ausgab, die Karten aus `karten` und die
Nachweiszeile:

```
<commit> — gedeckt von: Build-Dienst, Prüfzweig <zweig> (gruen, <adresse>)
```

Dazu das Ergebnis der Sicherheitsprüfung aus `sicherheit` mit ihren Befunden und denen aus `kitBefunde`, nach einem `ja`
„ohne Sicherheitsprüfung veröffentlicht“, die Zeile zum Code-Review aus der Ausgabe von `code-review-run` nach `code-review.md` samt den
Einträgen in die Sammelmeldung, nach einem `ja` auf `rot` dazu „ohne grünes Code-Review veröffentlicht“, ob das lokale `<mainBranch>` nachgezogen wurde oder mit
welchem Grund nicht und ob der Prüfzweig gelöscht ist. Hat das Projekt einen Mutationstest
eingerichtet, steht `Mutationstest: im Build-Dienst gelaufen, Ergebnis im Build-Log` dort. Der
CI-Hinweis entfällt: Der Build-Dienst hat vor dem Push geprüft. Den Hinweis auf den nächsten Schritt,
die Sammelmeldung (`notice flush`) und die Schlusszeile zu `nichtGemeldet` gibt der Skill wie in Schritt 9.
Nur nach gelungener Übertragung räumt er zuletzt das Backlog nach `consolidate.md` auf; der Bericht
davon steht vor der Schlusszeile.

**Im Veröffentlichungslauf** (Pro, Plan #2642, A4, E15). Denselben Weg ohne Rückfrage fährt der
Veröffentlichungslauf mit `node .claude/kit/worktree.mjs publish-run --run <id>`, ohne Sitzung und
ohne diesen Skill. Er weicht dreifach ab: Geprüft wird gegen den Zustand des Laufs statt gegen
`publish-state` — veröffentlicht wird der grün geprüfte Kopf des Laufstands, wenn Sicherheitsprüfung
und Code-Review an ihm `gruen` sind (`entfallen` genügt dort nicht); das Code-Review läuft dort
einmal je Anlauf in der Phase `veroeffentlichen` am Endstand, bei Rot veröffentlicht der Lauf nicht und er als Fast-Forward auf
`origin/<mainBranch>` folgt; später fertige Karten und fremde Prüfzweige halten ihn nicht an. Den
Nach-Push-Schritt aus `RELEASING.md` fährt er nicht, denn auf dem Rechner des Taktgebers ist die
Hauptkopie nicht die des Menschen; die Hauptkopie des laufenden Rechners zieht er nur nach
`catch-up-check` mit `nachziehen: true` nach. `code delivery end` trägt das Modell des Laufs statt
des Modells einer Sitzung. Frei wird wie hier nur der Prüfzweig des laufenden Rechners, mit Lease auf
den geprüften Commit.
