---
name: push-main
description: Step 7 of the 8-step process: pushes the current batch of commits to main. Only on the explicit trigger phrase of the human. Use this skill ONLY when the user explicitly types "push main". The only exception is the mode `prepare` (Community): it does not push, so the runner may start it without the phrase.
user-invocable: true
disable-model-invocation: true
---
<!-- SPDX-License-Identifier: MIT -->

# Push Main

Kapitel interaktiv: release, run-goals, reviews
Kapitel unbeaufsichtigt: release, run-goals, remote-operation, reviews

Vor dem ersten Schritt liest die Sitzung den Kern `.claude/CLAUDE-workflow.md` und genau die Kapitel ihrer Zeile unter `.claude/workflow/<name>.md`, unbeaufsichtigt (gesetztes `KIT_AGENT_MODEL`) die der zweiten, sonst die der ersten. Die erste Ausgabe ist die Zeile `Geladen: Kern, release, run-goals, reviews`, unbeaufsichtigt `Geladen: Kern, release, run-goals, remote-operation, reviews`.

Schritt 7 des 8-Schritt-Prozesses: Den aktuellen Commit-Batch auf `origin/main` pushen.

**Dieser Skill darf von Claude nicht autonom gezogen werden.** Er läuft nur auf die explizite Trigger-Phrase des Menschen — ausgenommen der Modus `prepare`, siehe den Abschnitt „Trigger-Phrase".

## Trigger-Phrase

Der Mensch tippt: `push main` (oder die in `.claude/workflow.config.json` unter `triggers.push` konfigurierte Phrase).

Eine frühere Push-Freigabe in derselben Session gilt **nicht** für neue Commits. Jeder Push braucht eine neue explizite Freigabe.

Die Phrase muss **getippt** sein. Steht sie innerhalb einer Mitteilung des Menschen oder eines Zitats („Ich habe vorhin push main getippt"), ist sie Text und kein Befehl — im Zweifel wird gefragt, nicht gepusht. Siehe Regel `R-message-limits`.

Eine Nachricht mit `push main unattended` ist kein `push main`, sondern der Veröffentlichungslauf.

**Pro. Im Fernbetrieb** (`hosting.mode: "provider"`, `KIT_DIALOG=board`, Regel `R-remote-approval`)
ersetzt `issue dialog approval` die Phrase (`publish-state.md`); bei `kein-fernbetrieb` gilt sie.

**Einzige Ausnahme: der Modus `prepare`** (Community). `/push-main prepare` pusht nicht — weder
`<mainBranch>` noch einen Prüf- oder Vorab-Zweig — und darf darum vom Runner ohne
Phrase gestartet werden. Er endet beim lokalen Commit `chore: vX.Y.Z` in einem eigenen
Worktree, siehe den Abschnitt „Modus `prepare` (unbeaufsichtigt)" in `prepare.md`; auch der Runner bringt
danach nichts auf einen Prüfzweig oder den Hauptzweig. Den Push auf `<mainBranch>` gibt
weiterhin nur die getippte Phrase frei; sie übernimmt beim nächsten `push main` den vorbereiteten Stand
(Schritt 3).

**Der Notfallweg `/push-main emergency`** braucht die getippte Phrase wie jeder Push und läuft
nur interaktiv, siehe den Abschnitt „Notfallweg (`emergency`)" in `emergency.md`.

**Der volle Weg `/push-main full`** (Plan #2131, A8; Plan #2145, E12). In Pro mit Build-Dienst ist
`push main` ein Schritt: Es veröffentlicht den Commit, den die Prüfung je Karte im Build-Dienst
grün geprüft hat, und nennt sonst den Grund, statt selbst zu prüfen (Abschnitt „Der geprüfte
Stand"). Den vollen Weg — Version, Prüflauf, Push in einem Lauf — gibt
es dort nur ausdrücklich, mit dem Argument `full` und der getippten Phrase. In Community und in Pro
ohne Build-Dienst ist er der Regelfall, auch ohne Argument.

**Feste Zeilen.** Überschriften, Marker, Review- und Einarbeitungs-Köpfe und Fundblock-Zeilen, die dieser Skill in Dokumente, Kommentare oder Markerzeilen schreibt, stehen hier deutsch. Vor dem ersten Schreiben `node .claude/kit/board.mjs names` aufrufen: Das Feld `lines` nennt je deutscher Zeile die Fassung der Projektsprache, und der Skill schreibt die ausgegebene Fassung. Eine Zeile mit veränderlichem Rest (`## Einarbeitung, Runde 2`) steht dort mit ihrem festen Anfang, eine Überschrift mit `## ` davor gilt auf jeder Ebene, und was `names` nicht nennt, bleibt, wie es hier steht.

**Teile neben diesem Skill** (Plan #2409, E11), unter `.claude/skills/push-main/`. Der Skill liest
einen Teil erst, wenn sein Fall eintritt, und fährt ihn, wie er dort steht; „Zu Schritt <n>.“ ist
der Absatz zu seinem Schritt.

- `prepare.md` — bei `/push-main prepare`.
- `emergency.md` — bei `/push-main emergency`.
- `publish-state.md` — in Pro mit Build-Dienst ohne `full` und `emergency`, nach Schritt 2, auch der Start bei „noch nicht voll geprüft“.
- `build-service.md` — wenn Schritt 1 `buildDienst` meldet.
- `hotfix.md` — in Pro, ab Schritt 2.
- `worktree.md` — in Schritt 3, bei jedem Lauf mit eigenem Worktree.
- `releasing.md` — ab Schritt 4, wenn im Repo-Root eine `RELEASING.md` liegt.
- `red-run.md` — wenn der Prüflauf in Schritt 5 rot ist oder wackelt, oder der Lauf nicht pusht.
- `findings-booking.md` — in Schritt 5, wenn Code-Review-Befunde eingearbeitet wurden, und in
  Schritt 8, wenn `befundeArten` nicht leer ist.
- `sicherheit.md` — ab Schritt 5, wenn die Sicherheitsprüfung vor dem Push läuft.
- `code-review.md` — in Pro vor dem Push, in Schritt 7 und 9.
- `mutation.md` — ab Schritt 5, wenn `mutationCommand` eingerichtet ist.

## Ablauf

**Fortschritt melden.** Jeder Schritt beginnt mit einer Zeile `Schritt k von n — <Name> (laeuft)`.
Der volle Lauf fährt **neun** Schritte, die Zeilen lauten dann `Schritt k von 9`. Das `n`
ist die Zahl der Schritte, die dieser Lauf tatsächlich fährt, ohne `RELEASING.md` weniger.
Der Weg über `publish-state` zählt vier: `Schritt k von 4`.

**Ausgabe der Installation.** Noch vor den Befunden:

```bash
node .claude/kit/board.mjs edition show
```

Das Feld `ausgabe` sagt, ob die Installation Community oder Pro ist. In Community gibt der
Skill das Feld `zeile` unverändert in einer Zeile aus, wenn es nicht leer ist — es nennt die
Pro-Einstellungen, die dieser Lauf übergeht; in Pro ist es leer. Die Absätze unten, die mit
**Pro.** beginnen, beschreiben Schritte, die in Community ohne weitere Zeile entfallen.

In Community danach das Tor zum selbsttätigen Code-Review (E11 aus #2533):

```bash
node .claude/kit/board.mjs edition gate code-review-auto
```

Seine Zeile geht unverändert hinaus; sein Exit 3 hält nichts an.

**Aufwand melden.** Noch vor dem ersten Schritt:

```bash
node .claude/kit/board.mjs pro run effort -- finding
```

Zeige die Ausgabe **unverändert**; dieselbe Form steht als Abschlussblock im Laufprotokoll eines
unbeaufsichtigten Laufs.

Unmittelbar danach der zweite Befund:

```bash
node .claude/kit/board.mjs pro run effectiveness -- finding
```

Für ihn gelten **dieselben Regeln**: Ausgabe unverändert zeigen, und er liest allein
`.claude/wirksamkeit.json`, die der letzte unbeaufsichtigte Lauf hinterlassen hat. Er sagt,
welche Pflichtprüfung sich verdient hat, was sie kostet — und welche in ihrem Fenster nie
beanstandet hat. Auch er ist kein Gate.

Unmittelbar danach der dritte Befund:

```bash
node .claude/kit/board.mjs pro run findings -- finding
```

Auch für ihn gelten **dieselben Regeln**, und er liest allein `.claude/befunde.json`. Er
sagt, welche Mangel-Art die Modell-Prüfungen wie oft gefunden haben und ob daraus schon
ein Vorschlag entstanden ist; `/retro` liefe dafür zu selten. In einem Projekt **ohne Modell-Prüfungen** gibt es
kein Protokoll, der Befund bleibt leer, und das wird nicht kommentiert.

Eine **leere Ausgabe** heißt: kein Befund. Sie wird nicht kommentiert — kein „alles
unauffällig", keine leere Überschrift. Ein **Fehlschlag** des Kommandos wird in **einer
Zeile** vermerkt, und er hält nichts auf. Beides gilt **je Befund**: Ein leerer oder
gescheiterter Aufwands-Befund sagt nichts über die beiden anderen, und umgekehrt genauso.
Alle drei brauchen die Config nicht; fehlt ihre Datei (`.claude/aufwand.json`), ist die
Ausgabe leer.

**Auswertung nicht installiert.** Der Skill ruft Aufwand, Wirksamkeit und Befunde nur über
`node .claude/kit/board.mjs pro run <teil> -- …` (Plan #1853, E2; Plan #2008, E3).
Fehlt ein Teil, gibt das Kommando allein die Zeile `<Auswertung>: nicht installiert` aus und
endet mit 0. Der Skill zeigt sie unverändert, und der Schritt läuft weiter, ohne Fehler — eine
Zeile je Schritt und Auswertung. Die weiteren Aufrufe derselben Auswertung in diesem Schritt
entfallen; ein Schritt ist hier der ganze Durchlauf von `/push-main`. Also entfallen nach
`pro run findings -- finding` mit dieser Zeile die Buchung `record` (Schritt 5) und der
Vorschlag `suggest` (Schritt 8), nach `pro run effectiveness -- finding` mit dieser Zeile der
Aufruf `candidates` (Schritt 5). Dann gibt es keine Reparaturkandidaten, und der Eintrag nach
einem Wackler steht ohne sie.

Dieser Block trägt bewusst **keine Nummer** und zählt in keiner Fortschrittszeile mit.

### 1. Config lesen

Die Konfiguration liegt in `.claude/workflow.config.json` (im Repository, gilt fuer alle) und wird optional durch `.claude/workflow.config.local.json` ergaenzt (nicht im Repository, nur persoenliche Felder: `reviewModel`, `reviewCommand`, `reviewScope`, `triggers`, Token-Pfade). Issue #207.

Gelesen werden:
- `mainBranch`: Ziel-Branch (Default: `main`)
- `buildChecks`: Liste der Pflicht-Checks
- `pushCheck`: wo der volle Lauf stattfindet — `"lokal"` ist die Vorgabe, ein Objekt
  `{ "location": "buildDienst", "branch": "<name>" }` verlegt ihn in den Build-Dienst. Der Skill
  liest den Wert nicht selbst aus der Config, sondern aus der Ausgabe von:

  ```bash
  node .claude/kit/checks.mjs plan --stage push
  ```

  Die Ausgabe nennt ihn im Feld `"pushPruefung"` mit den internen Namen: `"lokal"` oder
  `{ "ort": "buildDienst", "zweig": "<name>" }`, gleich, mit welchen Namen die Datei ihn schreibt.
  Bei `"lokal"` gelten die Schritte unten unverändert. Bei `buildDienst` ersetzt der
  Abschnitt „Weg über den Build-Dienst" den Prüflauf in Schritt 5 und den Push in
  Schritt 7; alle anderen Schritte bleiben. Endet der Aufruf mit einem Fehler (ungültiger
  Wert), hält der Skill an — kein Rückfall auf den lokalen Weg. Den Abschnitt beschreibt `build-service.md`.

**Der Versuch beginnt hier** (Plan #1831, E3, E4). Nach dem Lesen der Config, in der Hauptkopie:

```bash
node .claude/kit/board.mjs code delivery begin --stage push
```

Das Kommando hält Name und Zeitpunkt der Freigabe fest und trägt ein ausstehendes Ergebnis des
Build-Diensts an den Paketen früherer Läufe nach. Ab hier ruft jeder Ausgang dieses Laufs einmal
`code delivery end`, immer aus der Hauptkopie, denn dort liegt die Versuchsdatei.
`<Modell der Sitzung>` ist die Modellkennung der laufenden Sitzung, etwa `claude-opus-5-5`.
Scheitert einer dieser Aufrufe, steht das als eine Zeile im Bericht und hält nichts auf.
Im Modus `prepare` entfällt der Aufruf, denn er überträgt nichts (E12).

### 2. Stand prüfen

```bash
git status
git log origin/<mainBranch>..HEAD --oneline
```

Zeige, welche Commits gepusht werden.

**Fehlender Integrationslauf** (nur in Community und in Pro ohne Build-Dienst). Danach, ebenfalls
in der Hauptkopie (Plan #1969, E6; Kriterium 7 der fachlichen Quelle #1964). In Pro mit
Build-Dienst entfällt der Absatz: Die Prüfung je Karte deckt den vollen Umfang im Build-Dienst,
und der Integrationslauf ist dort keine Pflicht mehr (Plan #2145, E15).

```bash
node .claude/kit/checks.mjs integration
```

Ist `pakete` nicht leer, gibt es seit dem letzten abgeschlossenen Paket keinen grünen
Integrationslauf. Der Skill nennt das in einer Zeile
`Integrationslauf fehlt seit Issue #<jüngstes Paket>: Issue #<a>, Issue #<b>, …` und läuft
weiter. Er hält nicht an und fragt nicht nach: Der volle Umfang läuft in Schritt 5 oder im
Build-Dienst ohnehin.
Ist `pakete` leer, entfällt die Zeile. Ein Fehlschlag des Aufrufs steht als eine Zeile im
Bericht und hält nichts auf.

**Pro.** **Ausgelieferte Hotfixes im Bereich** (Plan #2038, E6). In Community entfällt dieser
Absatz. Die Hotfix-Absätze der Schritte 2, 3, 5 und 7 beschreibt `hotfix.md` neben diesem Skill
(`.claude/skills/push-main/hotfix.md`); in Pro liest der Skill die Datei hier und fährt den Absatz
„Zu Schritt 2.“, wie er dort steht.

**Pro.** **Mit Build-Dienst prüft `push main` nichts mehr selbst** (Plan #2145, E12; Kriterium 3
der fachlichen Quelle #2142). Meldet `edition show` im Feld `ausgabe` Pro und Schritt 1 im Feld
`"pushPruefung"` ein Objekt mit `"ort": "buildDienst"`, gilt nach diesem Schritt der Abschnitt
„Der geprüfte Stand“ statt der Schritte 3 bis 9 — ausgenommen
`/push-main full` und `/push-main emergency`, die den Weg unten gehen. Pro ohne Build-Dienst geht
die Schritte 3 bis 9 wie in Community, und `push main` prüft selbst (E17). Den Abschnitt beschreibt `publish-state.md`.

### 3. Worktree anlegen und mit `origin` zusammenführen

> `Schritt 3 von 9 — Worktree (laeuft)`

Es gilt `worktree.md`; alle Kommandos der Schritte 4 bis 7 laufen in diesem Worktree, ohne `cd`.

### 4. Release-Dateien erzeugen (falls `RELEASING.md` existiert)

> `Schritt 4 von 9 — Release-Dateien erzeugen (laeuft)`

Prüfe, ob im Repo-Root eine `RELEASING.md` liegt.
- **Ja:** Es gilt `releasing.md`.
- **Nein:** Nichts weiter tun — direkt weiter zu Schritt 5.

**Nach-Push-Schritt.** Nennt `RELEASING.md` einen Nach-Push-Schritt, gehört er nicht in
diesen Schritt: Der Skill fährt ihn in Schritt 8, in der Hauptkopie nach dem Nachziehen.

### 5. Der eine Prüflauf (Gate — vor Commit und Push)

> `Schritt 5 von 9 — Prueflauf (laeuft)`

Jetzt liegen alle Dateien des Wegs auf der Platte: die Release-Dateien aus Schritt 4 — **im
Worktree**, und dort misst der Lauf sie. Genau diesen Stand misst **ein** Lauf:

Der Lauf misst mit `--in` im Worktree (Issue #1372):

```bash
node .claude/kit/checks.mjs run --in <pfad> --stage push --retry --since "$(git -C <pfad> merge-base HEAD origin/<mainBranch>)"
```

`<mainBranch>` ist der Wert aus der Config (Default: `main`).

**Pro.** Ohne Build-Dienst dazu `--baseline <g> --baseline-out <g>`, `<g>` der volle Pfad von
`.claude/push-grundlage.json` der Hauptkopie: Grüne Ergebnisse bleiben.

Was `--retry` tut, steht in `red-run.md`.

**Dieser Skill fährt die Push-Stufe, und die fährt den vollen Umfang.** Es laufen
zusätzlich zu den Prüfungen der Paketstufe alle, die ihr Projekt für den Zeitpunkt des
Veröffentlichens vorgesehen hat — und zwar **jede von ihnen**, auch bei unberührten
Bereichen und auch dann, wenn seit dem Anker nichts geändert wurde. Vor dem Push wird der
Stand gemessen, der hinausgeht, und der besteht aus mehr als dem letzten Arbeitspaket. Der
Lauf nennt die **zusätzlichen Prüfungen vorab** in einer eigenen Zeile (`Stufe push:
zusaetzlich zur Paketstufe laeuft …`) — er wird darum spürbar **länger dauern** als der
Lauf je Arbeitspaket in `/implement-next`. Das ist der vorgesehene Zeitpunkt und kein
Grund, ihn abzukürzen.

**Der Mutationstest.** Hat das Projekt `mutationCommand` eingerichtet, gilt `mutation.md`.

**Der Anker ist der Batch, nicht `HEAD`.** Er entscheidet nicht mehr, **was** läuft — an
dieser Stufe läuft ohnehin alles —, sondern welchen Stand die Zusammenfassung **bezeugt**:
`basis`, `geaendert` und die Blob-Hashes, gegen die das Commit-Gate den Index prüft. Ohne
`--since` nimmt `planen` in `kit/checks.mjs` `HEAD` als Basis, und der Nachweis spräche
dann über das letzte Stück statt über den Batch, der gleich hinausgeht.

- **Im Vordergrund ausführen** und die Exit-Codes ehrlich auswerten — niemals den
  Exit-Code durch ein nachgestelltes `echo` oder eine Umleitung maskieren. Den
  Rückgabewert jedes Prüfkommandos und die allgemeinen Fehlermerkmale in seiner
  Ausgabe liest `checks.mjs run` selbst; ein Treffer färbt die Prüfung rot.
- **Ein roter Lauf hält alles an:** kein Commit, kein Push; dann gilt `red-run.md`.
- **Hinweise werden gezeigt, nicht gewertet.** Eine Hinweis-Prüfung endet grün und
  schreibt ihre Funde als `hinweis: <Datei und Grund>` in den Block `Fuer den
  Abschlussbericht:`. Die `hinweis:`-Zeilen gehen unverändert in den Bericht an den
  Menschen und halten weder Commit noch Push an — sie verlangen keine Freigabe
  (Issue #1156).
- Ist `buildChecks` leer: Hinweis „Keine buildChecks konfiguriert." und weiter zu
  Schritt 6 (kein Abbruch).

**Nach einem Wackler meldet der Skill, ohne Frage** (Plan #2858, E9). Trägt der Block
`Fuer den Abschlussbericht:` **dieses** Laufs eine Zeile `Gewackelt:` ohne den Zusatz
`(früherer Lauf vom …)`, gilt unmittelbar nach dem grünen Lauf, vor Schritt 6, `red-run.md`.

Warum überhaupt noch ein Lauf, wenn `/implement-ready` je Issue schon prüfte: Der
Nachweis gehört zum **Commit**, und die Dateien aus Schritt 4 hat kein früherer Lauf
gesehen. Ohne Nachweis für genau diesen Stand weist das Commit-Gate den
Commit ab.

**Befunde buchen, wenn Code-Review-Befunde eingearbeitet wurden.** Dann gilt hier
`findings-booking.md`. Liegen keine Code-Review-Befunde vor, entfällt dieser Block **ohne Vermerk**.

**Die Sicherheitsprüfung vor jedem Push** (Plan #1988, E3 bis E6). Nach dem grünen Prüflauf
und dem Eintrag eines Wacklers, vor Schritt 6. Den Ablauf beschreibt `sicherheit.md`,
samt Ausfall „zu viel Material für die Sicherheitsprüfung“.

Vorher fragt er die Strenge ab:

```bash
node .claude/kit/board.mjs config strictness
```

Steht im Feld `vorgaben` der Ausgabe `sicherheit` auf `vor-auslieferung` (die Vorgabe von
`light`), entfällt die Sicherheitsprüfung hier: weiter mit Schritt 6, und Schritt 9 trägt die
Zeile `Sicherheitsprüfung: entfällt (Strenge <strenge>, sicherheit vor-auslieferung) — nachgeholt
vor der Auslieferung in merge production`. Bei `vor-push` läuft sie nach `sicherheit.md`. Scheitert
die Abfrage, läuft sie ebenfalls, wie in `normal`.

**Pro.** **Das nachgeholte Review je offenem Hotfix** (Plan #2038, E3). Hat Schritt 2 einen
übernommenen Hotfix gemeldet, gilt nach der Sicherheitsprüfung, vor Schritt 6, der Absatz
„Zu Schritt 5.“ aus `hotfix.md`; er sagt auch, was bei einer roten Nachprüfung gilt. Das
nachgeholte Review bleibt neben dem selbsttätigen Code-Review und gilt dem Hotfix allein (E12).

### 6. Der eine Commit

> `Schritt 6 von 9 — Commit (laeuft)`

**Im Worktree** — jedes git-Kommando mit `-C <pfad>`, siehe Schritt 3.

```bash
git -C <pfad> add <die Dateien aus Schritt 4>
git -C <pfad> commit -m "<Betreff nach der Regel unten>"
```

**Betreff.** Es gilt `releasing.md`.

Committet wird nur bei tatsächlichem staged Diff. Ist aus Schritt 4 nichts entstanden,
gibt es nichts festzuschreiben; der Ablauf geht ohne Commit weiter zu Schritt 7, und der
Push fährt allein die Commits aus Schritt 2.

### 7. Pushen

> `Schritt 7 von 9 — Push (laeuft)`

**Vor-Push-Schritt:** nach Schritt 6 gilt `releasing.md`, falls `RELEASING.md` einen nennt.

**Pro.** **Code-Review vor dem Push**, in der Hauptkopie, `<sha>` aus
`git -C <pfad> rev-parse HEAD`:

```bash
node .claude/kit/worktree.mjs code-review-run --commit <sha>
```

Nur `rot` (Fund KRITISCH der Sicherheit oder ohne Art) hält vor dem Push an; sonst geht es
gemeldet weiter, ohne Frage. Zeile, Messung, Halt und Einträge: `code-review.md`.

Aus dem Worktree, der auf einem losgelösten `HEAD` steht:

```bash
node .claude/kit/worktree.mjs push --in <pfad> --to main
```

**Kein `--force`, auch nicht nach dem Rebase.** Der Push ist nach Schritt 3 ein
Fast-Forward; wird er abgewiesen, ist `origin` zwischenzeitlich weitergelaufen — dann endet
der Lauf mit dieser Meldung, und der Mensch entscheidet.

Er braucht einen Nachweis; `--with-human-word` nur nach dem ausdrücklichen Wort des
Menschen (`publish-state.md`).

**Die Übertragung an die Karten melden** (Plan #1831, E6, E15). Nur nach dem gelungenen Push,
unmittelbar danach und in der Hauptkopie; `<sha>` ist die Ausgabe von
`git -C <pfad> rev-parse HEAD`. Auf dem lokalen Weg:

```bash
node .claude/kit/board.mjs code delivery end --base <basis> --commit <sha> --way lokal --in <pfad> --outcome uebertragen --model "<Modell der Sitzung>"
```

Hat Schritt 3 eine Vorbereitung übernommen, gilt statt dessen `worktree.md`.

**Nullpunkt des Integrationslaufs.** Nur nach einem gelungenen Push auf `<mainBranch>` —
auf jedem Weg: lokal, über den Build-Dienst, auf dem Notfallweg und über `publish-state`
(Abschnitt „Der geprüfte Stand“) — trägt der Skill den gepushten Commit mit dem Ergebnis `gruen` in
`.claude/integration.json` der Hauptkopie ein (Plan #1969, E6). Der Stand ist dann im
vollen Umfang geprüft, und der nächste Integrationslauf zählt seine Pakete ab hier.
`<sha>` ist die Ausgabe von `git -C <pfad> rev-parse HEAD`, der Aufruf läuft in der
Hauptkopie:

```bash
node .claude/kit/checks.mjs integration --pushed <sha>
```

Ohne Push, nach einem abgewiesenen Push und nach einem Halt entfällt er. Scheitert er,
steht das als eine Zeile im Bericht; der Push ist schon geschehen.

**Pro.** **Den Hotfix abschließen** (Plan #2038, E9). Hat Schritt 2 einen übernommenen Hotfix
gemeldet, gilt nach einem gelungenen Push auf `<mainBranch>`, auf jedem Weg wie der Nullpunkt, der
Absatz „Zu Schritt 7.“ aus `hotfix.md`.

### 8. Rückweg, Nachziehen, Worktree abbauen

> `Schritt 8 von 9 — Rueckweg und Abbau (laeuft)`

Die drei Schritte laufen **immer**, auch nach einem roten Prüflauf, einem Rebase-Konflikt,
einem Halt im Vor-Push-Schritt oder einem abgewiesenen Push — ein liegengebliebener Worktree ist genau der Rest, den
dieser Weg beseitigt.

**Einen Halt an die Karten melden** (Plan #1831, E3, E15). Hat dieser Lauf nicht auf
`<mainBranch>` gepusht, gilt zuerst
`red-run.md`.

**Den Anlauf festhalten** (Plan #2131, A12; Kriterium 6 der fachlichen Quelle #2130). Zuerst,
in der Hauptkopie, eine Zeile für diesen Anlauf in `.claude/veroeffentlichungen.tsv`:

```bash
node .claude/kit/worktree.mjs attempt --base <sha> --commit <sha> --result <green|red|aborted|pushed> --reason "<grund>"
```

Das erste `<sha>` ist die Basis, `git rev-parse origin/<mainBranch>` in der Hauptkopie nach dem
Fetch aus Schritt 3 und vor dem Push: Anläufe mit derselben Basis zählen zu einer
Veröffentlichung. Das zweite ist `git -C <pfad> rev-parse HEAD`. Der Ausgang:

- `pushed` — der Push auf `<mainBranch>` ist gelungen, auf jedem Weg; `--reason` entfällt.
- `red`, `green`, `aborted` — ohne Push; welcher Ausgang gilt und was `--reason` nennt, steht im
  Absatz „Zu Schritt 8.“ aus `red-run.md`.

Scheitert der Aufruf, steht das als eine Zeile im Bericht; der Abbau läuft weiter.
Nach einem gelungenen Push gilt danach, bei `backup.automatic`, `backup.md`.

Erst das, was in der Hauptkopie weiterzählt:

```bash
node .claude/kit/worktree.mjs return <pfad>
```

Das Kommando ersetzt `.claude/checks-summary.json` der Hauptkopie durch die des Worktrees
(sie bezeugt den frisch gemessenen Stand), hängt das Ausführungsprotokoll
(`.claude/ausfuehrungen.tsv`) und die Befunde (`.claude/befunde.tsv`) an und nennt in
`befundeArten` die Arten, die damit die Schwelle erreichen.

Für **jede** davon ein Aufruf nach `findings-booking.md`.

Dann das lokale `<mainBranch>`, das nach dem Push aus dem Worktree hinter `origin`
zurückliegt:

```bash
node .claude/kit/worktree.mjs catch-up-check
```

- **`nachziehen: true`** — in der Hauptkopie `node .claude/kit/worktree.mjs fetch` und
  `git rebase origin/<mainBranch>`. Ist das Rebase durch, fährt der Skill den
  **Nach-Push-Schritt** aus `RELEASING.md`, falls sie einen nennt — in der Hauptkopie, als
  eigener Aufruf ohne Verkettung. Die Hauptkopie steht dann auf dem eben veröffentlichten
  Stand, an den sich auch jeder unbeaufsichtigte Lauf bindet. Scheitert er, steht das als
  eine Zeile im Bericht, mit seiner Meldung — kein Halt, der Push ist schon geschehen.
- **`nachziehen: false`** — **nicht** nachziehen. Der Skill nennt den `grund` und gibt die
  beiden Kommandos als kopierbare Zeile aus, dahinter das Kommando des Nach-Push-Schritts,
  falls `RELEASING.md` einen nennt: Er entfällt dann, denn er soll dem veröffentlichten
  Stand folgen, nicht einem älteren.

Nennt `RELEASING.md` keinen Nach-Push-Schritt, oder gibt es keine `RELEASING.md`, entfällt
er ersatzlos.

Zuletzt der Abbau:

```bash
node .claude/kit/worktree.mjs remove <pfad>
```

### 9. Bestätigung

Die Bestätigung beginnt mit einem Satz für den PO, in der Sprache des Projekts und ohne Entwicklerbegriffe: nach einem gelungenen Push „Deine Änderungen sind veröffentlicht. Du kannst sie jetzt testen.“; ohne Veröffentlichung (rote Prüfung, Abbruch, abgewiesener Push) zuerst das Feld `meldung` aus `attempt`, `create` oder `publish-state` wörtlich, und fehlt es, „Es wurde nichts veröffentlicht.“ mit dem, was er jetzt tun kann. Die Angaben unten folgen darunter, über `publish-state` zuerst `pruefstandZeilen` unverändert und bei wartenden Karten „noch nicht voll geprüft“ mit ihnen (`publish-state.md`).

Melde den neuen Stand auf `origin/<mainBranch>` mit dem letzten Commit-Hash.

**Die Nachweiszeile, je erzeugtem Commit.** Nenne den Hash, das Ergebnis des deckenden
Laufs und dessen `zeitpunkt` aus der Prüf-Zusammenfassung (`.claude/checks-summary.json`,
Issue #655):

```
<hash> — gedeckt von: node --test, node tools/sync-blobs.mjs --check (gruen, 2026-09-16 08:14)
```

Gelesen wird die Zusammenfassung des **Worktrees** — dort lief die Prüfung. Der Zeitpunkt
sagt, ob der Nachweis zu diesem Stand gehört oder von einem früheren Lauf stammt. Hat Schritt 6 keinen Commit erzeugt, gehört auch **das** in
den Bericht — ein Lauf ohne Commit sieht sonst aus wie ein Lauf mit Commit.

**Wackler und Reparaturkandidaten.** Der Bericht nennt jede Zeile `Reparaturkandidat:` aus
`pro run effectiveness -- candidates` (Schritt 5); nach einem Wackler gilt dazu `red-run.md`.

**Strenge.** Der Bericht nennt die Strenge in der Zeile `zeile` aus `config strictness`
(Schritt 5).

**Sicherheitsprüfung.** Ist sie gelaufen, gilt `sicherheit.md`. Hat Schritt 3 eine Vorbereitung übernommen,
nennt der Bericht das Ergebnis der Vorbereitung aus dem Feld `sicherheit` von
`check-preparation`. Ist sie wegen der Strenge entfallen, steht dort die Zeile
`Sicherheitsprüfung: entfällt …` aus Schritt 5, bei übernommener Vorbereitung der `vermerk` aus
dem Feld `sicherheit`.

**Mutationstest.** Ist er eingerichtet, gilt `mutation.md`.

**Code-Review.** In Pro gilt `code-review.md`.

**In den Bericht gehören außerdem:** der Pfad des Worktrees und sein Abbau, ob das lokale
`<mainBranch>` nachgezogen wurde oder warum nicht, und dass der
Haupt-Working-Tree unberührt geblieben ist.

**CI-Hinweis, abhängig vom `codeHost`.** Bei `github` und `gitlab` gehört in den Abschlussbericht: „Falls der Push einen CI-Lauf auslöst, wird er hier nicht gegatet; `merge production` prüft den Commit." Einzige Ausnahme ist die Vor-Push-Prüfung aus Schritt 7, wenn `RELEASING.md` eine nennt: Ihr Ergebnis lag vor dem Push vor, und der Bericht nennt es. Bei `local` entfällt der Hinweis ersatzlos. Der Zustand der CI wird hier **nicht abgefragt** — der Lauf zum eben gepushten Commit ist nie sofort fertig, ein Gate müsste warten. Geprüft wird die CI am Release, in `/merge-production` (Issue #316).

Hinweis auf nächsten Schritt:
> "Commit-Batch gepusht. Wenn der Test-Server automatisch zieht: dort prüfen. Dann auf Wunsch \`merge production\` für den PR nach production."

**Sammelmeldung.** Hat der Lauf Einträge (Wackler, Code-Review), zuletzt, auch ohne Push:

```bash
node .claude/kit/board.mjs notice flush
```

Die Bestätigung nennt `karte`.

**Schlusszeile.** Ist `nichtGemeldet` in der Ausgabe von `code delivery begin` oder `end` nicht leer, endet die Bestätigung mit der Zeile `Nicht gemeldet: #<a>, #<b>`. Diese Karten tragen die Meldung nicht; am Ausgang des Laufs ändert das nichts.

## Was dieser Skill nicht tut

- Kein Commit und kein Push bei einem roten Prüflauf (Schritt 5)
- Kein Commit und kein Push bei einem Befund KRITISCH der Sicherheitsprüfung, und nach ihrem
  Ausfall nur auf das ausdrückliche `ja` des Menschen (Schritt 5)
- Kein Erzeugen, Prüfen oder Committen im Haupt-Working-Tree — das läuft ausschließlich im
  Worktree aus Schritt 3
- Kein zurückgelassener Worktree, auch nicht nach einem roten Lauf (Schritt 8)
- Kein Rebase des lokalen `<mainBranch>`, während eine Sperre des Runners liegt oder
  der Haupt-Tree schmutzig ist (Schritt 8)
- Kein zweiter Commit und kein `--amend` auf diesem Weg
- Keine Force-Pushes
- Kein Push auf `production` oder andere Branches — ausgenommen der Vorab-Zweig, den ein Vor-Push-Schritt selbst anlegt und löscht
- Kein Push auf den Prüfzweig außerhalb des Wegs über den Build-Dienst — ausgenommen das
  Löschen des eigenen Prüfzweigs über `publish-state` —, und auf ihm kein Push auf
  `<mainBranch>` ohne grünes Ergebnis des Build-Dienstes
- Keine eigene Prüfung und kein Start einer Prüfung oder Vorbereitung auf dem Weg über
  `publish-state` außer in seinen Zweigen: Hinaus geht dort nur der Commit, den der Build-Dienst grün geprüft hat
- Kein Push ohne vorherige Bestätigung durch den Menschen (Trigger-Phrase)
- Kein Push durch die Session im Modus `prepare`, auch nicht auf den Prüfzweig oder einen
  Vorab-Zweig; auch der Runner bringt den vorbereiteten Stand nicht dorthin (Abschnitt
  „Modus `prepare`")
- Kein Push des Runners auf `<mainBranch>` oder `productionBranch` — den Hauptzweig schiebt
  nur der getippte `push main` vor
- Kein automatischer Push nach Commit, nach grünem Check oder nach Review, ausgenommen das Sichern nach Regel `R-stop-backup`
- Kein Halt wegen des Aufwands-, des Wirksamkeits- oder des Befunds zu den
  Modell-Prüfungen: Alle drei sind **kein Gate**, weder ihr Inhalt noch ihr Fehlschlag
  hält das Veröffentlichen auf. Sie sagen, was auffällt — was daraus folgt, entscheidet
  der Mensch.
- Kein Halt wegen der Buchung der Code-Review-Befunde: Auch sie ist kein Gate, und sie
  bucht nichts ohne Übernahmevermerk — entschieden hat der Mensch, bevor eingearbeitet
  wurde.
