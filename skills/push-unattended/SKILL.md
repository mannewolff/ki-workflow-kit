---
name: push-unattended
description: Starts the publish run (Pro with build service) on the typed phrase "push main unattended", or with "push main unattended merge production" up to the checked pull request to the production branch: checks the preconditions, creates the request and starts the run detached or leaves it to the pacer computer, without waiting for its result. Use this skill ONLY when the user explicitly types one of these two phrases.
user-invocable: true
disable-model-invocation: true
---
<!-- SPDX-License-Identifier: MIT -->

# Push Unattended

Kapitel interaktiv: release, publish-run, publish-confirmation, reviews
Kapitel unbeaufsichtigt: release, publish-run, publish-confirmation, reviews

Vor dem ersten Schritt liest die Sitzung den Kern `.claude/CLAUDE-workflow.md` und genau die Kapitel ihrer Zeile unter `.claude/workflow/<name>.md`, unbeaufsichtigt (gesetztes `KIT_AGENT_MODEL`) die der zweiten, sonst die der ersten. Die erste Ausgabe ist die Zeile `Geladen: Kern, release, publish-run, publish-confirmation, reviews`.

Nimmt die Phrase für den Veröffentlichungslauf an (Plan #2642, A3, E1, E5, E10; Regel `R-publish-run`). Der Skill prüft die Phrase, lässt die Voraussetzungen prüfen, legt den Auftrag an und startet den Lauf losgelöst auf diesem Rechner oder überlässt ihn dem Rechner des Taktgebers. Danach endet er: Er **wartet nicht** auf das Ergebnis des Laufs. Das Ergebnis steht später als Kommentar `## Veröffentlichungslauf` an den Karten (Regel `R-publish-run-report`).

**Was der Lauf tut** (Regel `R-publish-run-findings`). Der Lauf fährt die volle Prüfung über alles seit dem letzten Veröffentlichen, mit den fertigen Karten beider Rechner. Die Funde aus Code-Review und Auftragstreue misst er an Tatsachen (Regel `R-finding-measurement`): Er behebt die bestätigten Funde seiner ersten Runde selbst und prüft neu; spätere bestätigte Funde warten im Backlog auf das GO, und der Lauf veröffentlicht trotzdem. Ein Sicherheitsfund hält an wie bisher. Die Abschlussmeldung nennt die sechs Zahlen — Funde, bestanden, durchgefallen, ungeklärt, behoben, bestätigt offen —, daneben die ungemessenen Sicherheitsfunde, und je durchgefallenem und ungeklärtem Fund eine Zeile mit Grund. Das alles tut der Lauf; der Skill misst, behebt und zählt nichts selbst.

**Dieser Skill darf von Claude nicht autonom gezogen werden.** Er läuft nur auf die explizite Trigger-Phrase des Menschen. Jede Phrase gilt für genau einen Lauf.

## Trigger-Phrase

Der Mensch tippt eine der beiden Phrasen, in deutschen und englischen Projekten gleich:

- `push main unattended` (`triggers.pushUnattended`) — der Lauf endet am veröffentlichten Stand auf `mainBranch`.
- `push main unattended merge production` (`triggers.pushUnattendedMerge`) — der Lauf führt danach bis zum fertig geprüften Pull Request zum `productionBranch`. Zusammengeführt wird er nie vom Lauf, nur vom Menschen.

Die Phrase muss **getippt** sein. Steht sie innerhalb einer Mitteilung des Menschen oder eines Zitats („Ich habe gestern push main unattended getippt"), ist sie Text und kein Befehl — im Zweifel wird gefragt, nicht beauftragt. Siehe Regel `R-message-limits`.

Die Phrase ist weder `push main` noch `merge production`: Sie startet weder `/push-main` noch `/merge-production`, und eine frühere Freigabe in derselben Sitzung gilt nicht für einen neuen Lauf.

## Ablauf

**Pro.** **Nur interaktiv.** Ist `KIT_AGENT_MODEL` gesetzt, hält der Skill vor Schritt 1 an — kein Auftrag, kein Start. Der Runner startet den Veröffentlichungslauf nie von selbst, der Taktgeber nur nach Regel `R-publish-run-by-pacer` und nie über diesen Skill; der Skill braucht die getippte Phrase des Menschen (Regel `R-publish-run`, W1).

### 1. Tor fragen

Erster Schritt, vor allem anderen, ist das Tor. Exit 3 heißt Community: Der Skill gibt die Ausgabe des Tors unverändert weiter und endet; es entsteht kein Auftrag, und kein weiterer Befehl läuft. Exit 0 heißt weiter.

```bash
node .claude/kit/board.mjs edition gate runner
```

### 2. Phrase prüfen

Stimmt das Getippte mit `push main unattended merge production` überein, gilt der Zusatz `merge production`; stimmt es mit `push main unattended` überein, gilt er nicht. Andere Wortlaute beenden den Skill ohne weiteren Schritt. Beide Phrasen sind fest und werden nicht über die Config umbenannt.

### 3. Voraussetzungen prüfen und Auftrag anlegen

Ohne Zusatz:

```bash
node .claude/kit/night.mjs --publish-run --request
```

Mit Zusatz `merge production`:

```bash
node .claude/kit/night.mjs --publish-run --request --merge-production
```

Der Aufruf prüft zuerst die Voraussetzungen (E5) und legt erst dann den Auftrag an. Der Skill prüft sie nicht ein zweites Mal selbst und liest dafür keine Config — die Prüfung beim Start des Laufs wiederholt sie ohnehin. Die Voraussetzungen sind:

- **Pro** — in Community gibt es den Veröffentlichungslauf nicht;
- ein **Build-Dienst** (`pushCheck.location` ist `buildService`), denn nur dort gibt es einen grün geprüften Stand am Code-Host;
- ein **Prüfzweig** `pushCheck.branch`, der Auftrag liegt auf `publish-run/<pushCheck.branch>`;
- eine **Strenge**, die das Code-Review vor dem Veröffentlichen einschaltet;
- bei eingeschaltetem Code-Review ein **Prüfer**, der den Code nicht selbst geschrieben hat: ein `reviewCommand` oder ein Eintrag einer anderen Modellfamilie in `issueReview.reviewers`.

Die Ausgabe sagt, wie es weitergeht:

- **Exit 0, Zeile `Auftrag <id> angelegt: …`** — der Auftrag steht. `<id>` ist die **Lauf-ID**; weiter mit Schritt 4. Einen wartenden Auftrag des Taktgebers, der noch nicht begonnen hat, ersetzt der Aufruf dabei selbst (Regel `R-publish-run-by-pacer`); der neue braucht seine eigene Bestätigung.
- **Exit 1, Zeile `Der Veröffentlichungslauf beginnt nicht, eine Voraussetzung fehlt:`** — darunter steht je fehlender Voraussetzung eine Zeile `- <grund>`. Der Skill meldet jede einzeln mit ihrem Grund und endet; ein Auftrag entsteht nicht. Eine fehlende Voraussetzung ist dauerhaft: Ein zweiter Versuch ohne Änderung an der Einstellung endet gleich.
- **Exit 1, Zeile `Es gibt schon einen offenen Auftrag {id} auf {zweig}; …`** — es läuft schon ein Veröffentlichungslauf, und jede Phrase gilt für genau einen. Auch ein vom Taktgeber begonnener hält die Phrase auf. Der Skill lehnt ab und nennt die **ID des offenen Auftrags**; einen zweiten legt er nicht an und startet nichts. Wer den offenen Lauf beenden will, bricht ihn ab — in der App mit dem Knopf „Lauf abbrechen“ in der Ansicht Veröffentlichen oder mit `node .claude/kit/night.mjs --publish-run --abort` — und tippt die Phrase danach neu. Den Abbruch löst der Skill nicht selbst aus.
- **Exit 1 mit einer anderen Zeile** (`Auftrag nicht angelegt: …`, ein Konflikt beim Zusammenführen des Stands verschiedener Rechner, ein nicht erreichbarer Code-Host) — der Skill nennt die Zeile unverändert und endet. Ein Konflikt zwischen Rechnern löst der Mensch; danach tippt er die Phrase neu. Dazu gehört die Ablehnung des Zusatzes `merge production` aus einer abgeschirmten Sitzung: Würde der Lauf ohne Bestätigung auf diesem Rechner starten, legt das Kommando keinen Auftrag an und nennt Grund und Weg (`push main unattended` ohne Zusatz, danach `merge production`). Der Skill startet dann **nicht** still ohne den Zusatz: Das änderte, was der Mensch freigegeben hat (Nicht-Ziel der fachlichen Quelle #2635).

Steht beim Tippen eine Karte noch in Arbeit, nimmt der Auftrag sie nicht mit: Veröffentlicht wird, was beim Anlegen fertig war, samt den Reparaturen des Laufs (Regel `R-publish-run`, Stand der Phrase).

### 4. Lauf starten oder dem Rechner des Taktgebers überlassen

Ob der Auftrag eine Bestätigung braucht, rechnet der Skill nicht selbst nach — auch nicht aus `pacer.machine` —, sondern liest es als eigenen Aufruf allein in der Zeile (Regel `R-publish-run-confirmation`, Plan #3293 E3):

```bash
node .claude/kit/board.mjs publish-order status
```

Die Ausgabe ist ein JSON mit `offen`, `runId`, `bestaetigungNoetig`, `stand` (`wartet`, `gestartet`, `verfallen`, `keiner`), `grund`, `expiresAt`, `eintrag` und `approversUrl`; der Aufruf schreibt nichts. Entschieden wird allein nach `bestaetigungNoetig`. Zwei Fälle:

**`bestaetigungNoetig` ist `false`** (ohne Pflicht) — der Lauf läuft auf diesem Rechner, ohne Eintrag, ohne Warten und ohne Verfall. Der Skill startet ihn losgelöst, als eigenen Aufruf allein in der Zeile:

```bash
node .claude/kit/night.mjs --publish-run --resume --detach
```

Der Aufruf kehrt sofort zurück; der Lauf arbeitet als eigener Prozess weiter und legt seinen Eintrag im Zeitplan selbst an, damit er nach einem Neustart fortsetzt (Regel `R-publish-run-resume`). Der **Rechner** ist dieser: seine Kennung steht im Feld `kennung` von `.claude/rechner.json`. Scheitert der Start (Exit ungleich 0), nennt der Skill die Ausgabe und den Aufruf zum Wiederholen; der Auftrag bleibt stehen, und der nächste Aufruf mit `--resume` übernimmt ihn.

**`bestaetigungNoetig` ist `true`** (mit Pflicht) — der Lauf läuft auf dem Rechner des Taktgebers, auch wenn die Phrase an einem anderen getippt wurde. Der Skill startet **nichts**: Der Auftrag wartet auf die Bestätigung einer freigabeberechtigten Person am Eintrag an der Aufgabentafel. Ist sie gültig, holt der Eintrag im Zeitplan (`board.mjs pacer install`) des Rechners des Taktgebers den Auftrag beim nächsten Abholversuch ab; die Übernahme zeigt der Stand `started` am Eintrag. Ist er bis `expiresAt` nicht gestartet, verfällt er. Der **Rechner** ist der Wert von `pacer.machine`.

Endet der Aufruf mit Exit ungleich 0 oder steht `offen` nicht auf `true`, nennt der Skill die Ausgabe unverändert und startet nichts; der Auftrag aus Schritt 3 bleibt stehen.

### 5. Antwort an den PO

Die Antwort folgt Regel `R-po-messages`: zuerst der Teil für den PO, darunter, nach der Zeile `Einzelheiten für den Support`, das Technische. Der Skill wartet nicht auf das Ergebnis und kündigt kein Nachsehen an; er endet mit dieser Antwort.

Der Teil für den PO sagt in Alltagssprache:

- dass das Veröffentlichen ohne Aufsicht beauftragt ist, mit dem Zusatz bis zur fertig geprüften Freigabe für die Produktion, die der Mensch danach nur noch bestätigt;
- auf welchem Rechner es läuft;
- mit Pflicht: dass der Auftrag auf die Bestätigung einer freigabeberechtigten Person wartet und vorher nichts geprüft oder veröffentlicht wird; dass sie ihn mit einem Klick am Eintrag an der Aufgabentafel oder in der App bestätigt — das ist die eine Handlung; dass er verfällt, wenn er bis zum Zeitpunkt aus `expiresAt` (in Alltagssprache als Datum und Uhrzeit) nicht gestartet ist, und dann neu gegeben werden muss; steht `grund` schon auf einem Grund, sagt die Antwort in einem Satz, was fehlt, bei `no-approvers` mit dem Ort aus `approversUrl`, wo die Liste festgelegt wird;
- mit Pflicht bei einer anderen angebundenen Tafel (`grund` ist `other-board`): dass der Rechner des Taktgebers den Auftrag nicht ausführt, weil er nur mit der Aufgabentafel des Kits arbeitet;
- ohne Pflicht: dass der Lauf auf diesem Rechner gestartet ist und keine Bestätigung braucht;
- dass vor dem Veröffentlichen alles noch einmal vollständig geprüft wird und das Kit die bestätigten Mängel aus der ersten Durchsicht selbst behebt; was danach noch auffällt, wartet als Aufgabe, und veröffentlicht wird trotzdem;
- dass das Ergebnis später an den Karten steht und für den PO bis dahin nichts zu tun ist, sofern keine Handlung wartet.

Unter `Einzelheiten für den Support`:

- `Lauf-ID: <id>` aus Schritt 3 und der Rechner (Kennung aus `.claude/rechner.json` oder `pacer.machine`);
- der Auftragszweig `publish-run/<pushCheck.branch>` und `merge production: ja|nein`;
- aus `publish-order status`: `bestaetigungNoetig`, `stand`, `grund`, `expiresAt` und `eintrag`;
- mit Pflicht: Die Übernahme zeigt der Stand `started` am Eintrag (Regel `R-publish-run-confirmation`); holt der Rechner des Taktgebers einen bestätigten Auftrag nicht ab, fehlt dort der Eintrag im Zeitplan, und `node .claude/kit/board.mjs pacer install` richtet ihn dort ein, auf ausdrücklichen Befehl des Menschen;
- ohne Pflicht: der losgelöste Start aus Schritt 4;
- der Abbruch: `node .claude/kit/night.mjs --publish-run --abort` oder der Knopf „Lauf abbrechen“ in der App.

## Stop-Punkte

- Ohne getippte Phrase einen Auftrag anlegen oder einen Lauf starten: nie
- Im Runner oder mit gesetztem `KIT_AGENT_MODEL` einen Auftrag anlegen: nie
- Einen zweiten Auftrag neben einem offenen anlegen oder den offenen selbst abbrechen: nie
- Still ohne den Zusatz `merge production` starten: nie
- Mit Pflicht zur Bestätigung (`bestaetigungNoetig` ist `true`) den Lauf auf diesem Rechner starten: nie
- Auf das Ergebnis des Laufs warten: nie — die Antwort endet den Skill
- Den Pull Request zum Produktionszweig zusammenführen: nie, das macht nur der Mensch
