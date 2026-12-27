<!-- SPDX-License-Identifier: MIT -->
# Kapitel implementation — Umsetzung eines Arbeitspakets

Was nicht als Pro gekennzeichnet ist, gehört zu Community.

## Abschluss eines Arbeitspakets

<!-- rule: R-completion-checks-own-work -->

**Der Abschluss eines Arbeitspakets prueft die eigene Arbeit des Pakets, der Integrationslauf den vollen Umfang.** `checks.mjs run --finish <kartennummer>` faehrt beim Abschluss die neuen und geaenderten Tests, die Tests, die eine geaenderte Datei selbst laden oder nennen, Format und Stil ueber die geaenderten Dateien, Bauen, Typpruefung und Analyse wie bisher und jede Pruefung mit `always`; was nur ueber gemeinsame Grundlagen mit dem Paket verbunden ist, wartet. Ein Testkommando, das nur einen Teil seiner Tests faehrt, steht im Bericht als `teilweise`, eine wartende Pruefung als Auslassung mit Grund. Kann ein Projekt seine Tests den geaenderten Dateien nicht zuordnen, behaelt der Abschluss den bisherigen Umfang. `checks.mjs run --integration` faehrt am Ende einer Umsetzung jede Pruefung der Stufe `paket` ohne Bereichsfilter, auch die mit `notAtCompletion`; Pruefungen der Stufen `push` und `merge` behalten ihren Zeitpunkt. Unbeaufsichtigt faehrt der Runner den Integrationslauf am Ende seines Laufs. Interaktiv loest ihn der Mensch aus, oder die Sitzung von `/implement-next` und `/implement-ready`, wenn sie die letzte offene Reparaturkarte desselben Laufs nach In review gebracht hat: Meldet `issue report` danach `reparaturenOffen: 0`, startet sie `checks.mjs run --integration` als Nachpruefung der Reparaturen und nennt das Ergebnis; jede andere Umsetzung eines Pakets startet ihn nicht. In Pro mit Build-Dienst ist er keine Pflicht mehr: Die Pruefung je Karte prueft jeden fertigen Stand im vollen Umfang, der Runner faehrt ihn nicht am Laufende, und der Mensch loest ihn mit `/integration-test` auf Wunsch aus.

<!-- rule: R-no-check-dropped-at-completion -->

**Keine Pruefung entfaellt:** Jede laeuft spaetestens im Integrationslauf oder in der Pruefung vor `push main`.

<!-- rule: R-not-at-completion -->

**Der Abschluss eines Arbeitspakets muss nicht jede Pruefung tragen.** Neben Zuordnung (`areas`/`always`), Zeitpunkt (`stage`) und Guetemessung (`quality`) steht `notAtCompletion` als vierte Achse an einem Eintrag: Sie sagt, **warum** eine Pruefung den Abschluss einer einzelnen Karte nicht tragen muss — `zusammenspiel`, weil sie das Zusammenspiel mehrerer Teile prueft, oder `volleTestmenge`, weil sie ihren Befund nur aus der vollstaendigen Testmenge gewinnt. Sie wirkt **allein beim Lauf mit `--finish <kartennummer>`**, den die implement-Skills beim Abschluss genau einer Karte fahren, und nur an der Stufe `paket`; nennt der Eintrag in `completionAreas` einen Bereich, den das Paket direkt beruehrt, laeuft er auch beim Abschluss.

<!-- rule: R-not-at-completion-postponed -->

**Verschoben, nicht erlassen:** Jede so ausgelassene Pruefung laeuft **vor dem Veroeffentlichen** in `/push-main` — dort faehrt der Lauf unveraendert den vollen Umfang, und im Bericht des Abschlusslaufs steht sie als Auslassung mit ihrem Grund.

<!-- rule: R-without-finish-full-scope -->

**Ohne `--finish` faehrt jeder Lauf den heutigen Umfang** — ein Prueflauf von Hand, das Commit-Gate, die Nachpruefung des Runners; wer die Achse nicht setzt, merkt von ihr ebenso nichts. Haelt der Lauf vor dem Veroeffentlichen an, nennt er von sich aus die Karten, deren Aenderung die rote Pruefung beruehrt; die Reparatur ist eine **neue Karte** — die genannte Karte wandert nicht aus „In review" zurueck.

<!-- rule: R-completion-keeps-green -->

**Nach einer Korrektur behaelt der Abschluss gruene Ergebnisse.** Mit `--finish` laufen nach einer Korrektur die Pruefungen erneut, die rot waren oder nicht gestartet sind, und die, deren Bereich sich seit ihrem letzten gruenen Ergebnis geaendert hat; jede andere behaelt ihr gruenes Ergebnis. Eine Pruefung mit `always` oder ohne Bereich laeuft nach jeder Korrektur erneut. Alles laeuft, wenn die Korrektur selbst eine Datei ohne Muster beruehrt, der Anker nicht aufloesbar ist oder die Importe nicht erhebbar sind; die Regel ist nicht abschaltbar. Der Aufruf nach einer Korrektur ist ein einziger Durchgang, danach folgt kein voller Lauf; `--fresh` behaelt nichts und faehrt alles. Der Nachweis nennt je Pruefung den Lauf, aus dem ihr Ergebnis stammt; ein Rot wird nie behalten. `Wartezeit` zaehlt jeden Aufruf, auch Uebernahmen; `Laeufe` zaehlt nur Aufrufe, die Pruefungen gefahren haben. Ohne `--finish` faehrt ein Lauf nach Rot weiter zuerst die zuletzt roten Pruefungen und dann alles.


<!-- rule: R-completion-self-fix -->

**Der Abschluss stellt richtig, was ein Werkzeug richtigstellen kann.** Traegt ein Eintrag von `buildChecks` ein `fixCommand` und ist seine Pruefung beim Abschluss einer Karte rot, laeuft das Kommando einmal, der gepruefte Stand wird neu aufgenommen wie nach dem Format-Fix (`formatFixCommand`), und die Pruefung laeuft erneut. Wird sie gruen, steht im Block `Fuer den Abschlussbericht:` die Zeile `Richtiggestellt: <Pruefung> — <Dateien>`, und die geaenderten Dateien gehoeren in den Commit der Karte; bleibt sie rot, bleibt der Abschluss rot. Im Build-Dienst laeuft ein `fixCommand` nie, dort steht der Stand fest. Einen veralteten Stempel der englischen Fassung setzt das Kit nie selbst.

<!-- rule: R-completion-environment -->

**Der Abschluss gleicht die Hauptversion von Node ab, wo das eingeschaltet ist.** Ist `nodeVersionMatch` eingeschaltet und weicht die Hauptversion von Node auf diesem Rechner von der einer Pruefmaschine ab, wird der Abschluss einer Karte nicht gruen: Er nennt beide Versionen und die Handlung, Node auf die Hauptversion der Pruefmaschine zu bringen. Ist die Version einer Pruefmaschine nicht zu ermitteln, nennt der Abschluss das und wird deshalb nicht rot. Ausgeschaltet (Vorgabe) aendert sich nichts. Den Lauf des Runners beendet dieselbe Abweichung vor der ersten Karte (Regel `R-halt-groups`, Gruppe 6).

<!-- rule: R-repair-test-cause -->

**Ein Test, der erst bei der Wiederholung gruen wird, bekommt eine Karte, und eine Reparatur am Test belegt ihre Suche.** Wird ein Test erst bei der Wiederholung auf unveraendertem Stand gruen, entsteht ueber `issue repair` eine Karte der Art `wackler` im Backlog; das GO gibt der Mensch, und ein spaeteres gruenes Ergebnis legt sie nicht beiseite. Eine Reparaturkarte dieser Art oder eine, deren Commit nur Dateien unter `test/` aendert, behebt die Ursache an jeder Stelle der Tests, nicht nur an der roten, und ist erst fertig, wenn ihr Abschlussbericht den Unterabschnitt `### Ursache im Test` mit den Zeilen `Gesucht nach:` und `Gefunden:` traegt; `issue report` weist den Bericht sonst ab.

---

## Abschlussbericht-Format

<!-- rule: R-report-format -->

```
### Aenderungen
- `Datei` — kurze Beschreibung der Wirkung

### Tests und Checks
- <Zeilen aus dem Block `Fuer den Abschlussbericht:` von `checks.mjs run`, wortgetreu: zuerst `Wartezeit: <s> s, zusammen <s> s in <n> Laeufen fuer Karte #<n>` (ohne Kartennummer `Wartezeit: <s> s`), mit Kartennummer darunter `Laeufe: <v> voll (<s> s), <t> teilweise (<s> s), <k> vorab; vorab gelaufen: <Kommandos>; behalten: <m>`, nach einem roten Teillauf ohne `--finish` `Teillauf: nur die zuletzt roten Pruefungen`, nach einer Korrektur mit `--finish` `Teillauf: <n> gelaufen, <m> behalten`, dann `gelaufen: <Kommando> → <Ergebnis>, <Dauer> — <Grund>`, je behaltener Pruefung `behalten: <Kommando> → gruen aus Lauf <Zeitpunkt>, <Dauer> — <Grund>`, nach einer gewackelten Pruefung direkt darunter `Gewackelt: <Kommando> → erst rot, dann gruen`, bzw. `ausgelassen: <Kommando> → <Grund>`, darunter `ausgelassen: <Kommando> → wartet auf den Integrationslauf` und `ausgelassen: <Kommando> → keine Datei des Pakets`, nach einem Testkommando, das beim Abschluss nur die Tests des Pakets gefahren hat, `teilweise: <Kommando> → <n> von <m> Tests`; danach je Szenario, das das Paket aus dem Fachplan uebernommen hat, `- Szenario „<Titel>“ → Test <Testname>`>

### Hinweise
- <Restrisiken, offene Punkte, manuelle Folgeschritte>

### Entscheidungen
- E1: <Frage>. Gewählt: … Verworfen: … Grund: … Rückbau: …
```

<!-- rule: R-report-decisions -->

`### Entscheidungen` entfaellt, wenn es nichts zu entscheiden gab; sonst traegt der Block die Eintraege im Format aus „Entscheiden statt fragen". Die letzte Zeile `Bericht-Lauf: <stempel>` setzt das Kit (`issue report`), nicht die Session: Sie kennzeichnet den Bericht eines Laufs, damit eine Wiederholung ihn ersetzt statt einen zweiten anzulegen (Regel `R-own-comment`). `issue report` zieht nur, wenn ein Commit dieses Laufs `Issue #N` nennt, sonst weist es ab und laesst Karte, Bericht und Stuecke unberuehrt; ausgenommen sind `[Human]`-Karten, und `--without-commit '<Begruendung>'` ist allein fuer Arbeit ohne Aenderung im Repo da — die Begruendung steht dann im Bericht.

<!-- rule: R-own-comment -->

**Als eigenen Kommentar erkennt das Kit nur einen, den die Tafel ihm zuschreibt (`vonKi`).** Nur ihn ersetzt oder ergänzt es, und nur seinetwegen schreibt es keinen weiteren; ein gleichlautender fremder zählt nicht und bleibt unberührt. GitHub, GitLab und lokale Karten nennen die Herkunft nicht: Dort legt jede Wiederholung einen neuen Kommentar an, und der jüngste gilt. Ausgenommen ist „ausgelassen“ des Taktgebers: Denselben Grund nennt er dort nur einmal. Ein Vermerk `## Freigegebene Fassung` bindet nur vom Kit oder von einem Berechtigten (Regel `R-board-dialog`); ein fremder hält weder die Freigabe noch den Beginn an. Belegt wird er wie in Regel `R-server-start-request`, bei lokalen Karten gilt jeder. Ohne geltenden eigenen Vermerk hält bei GitHub und GitLab jeder zu einer anderen Fassung den Beginn an, denn er kann von einem anderen Rechner stammen; lässt sich das eigene Konto nicht lesen, weist das Kit auch die Freigabe ab, bis ein Mensch ihn gelöscht hat.

Auch einen `## Laufstand` werten Runner und Taktgeber nur, wenn die Tafel ihn dem Kit zuschreibt: Ein fremder belegt keine Karte, gibt keine frei und lässt keine Stufe überspringen. Ohne genannte Herkunft zählt allein das Journal unter `.claude/lauf/` auf diesem Rechner; zwei Rechner erkennen dort den Lauf des anderen nicht.

Ebenso zählen Abschlussbericht, Rückstellung und fehlender Nachweis eines Pakets im Runner nur, wenn die Tafel den Kommentar dem Kit zuschreibt. Ohne genannte Herkunft belegt eine Datei in der Arbeitskopie den Bericht, jede Rückstellung zählt als erste, und ein Vermerk zum fehlenden Nachweis zählt nicht.

Auch den Prüfstand eines Plans (`## Pruefstand der Kette`) wertet die Kette nur, wenn die Tafel ihn dem Kit zuschreibt. Ohne genannte Herkunft zählt allein, was das Journal unter `.claude/lauf/` auf diesem Rechner festhielt.

Bericht der Kette, Sammelmeldung, Vermerke zu liegengebliebenen Befunden und die Zahlen zu Prüfern und vermeidbarer Nacharbeit übernehmen nur, was in einem Kommentar steht, den die Tafel dem Kit zuschreibt. Ohne genannte Herkunft fehlt dieser Inhalt; zu Entscheidungen verweisen Bericht und Sammelmeldung mit einem festen Satz auf die Karte.

Eine Herausnahme (`Herausgenommen:`, Regel `R-publish-run-withdraw`) lässt Commits nur aus, wenn die Tafel den Kommentar dem Kit zuschreibt oder dieser Rechner sie beim Herausnehmen selbst festgehalten hat (Lauf-ID, Karte und Patch-Kennung). Ohne genannte Herkunft gilt sie damit nur auf dem Rechner, der sie vornahm.

Auch die Freigabe technischer Nacharbeiten (Regel `R-pacer-follow-ups`) folgt `Herausgenommen:`, `## Nacharbeit freigegeben`, `## Braucht den Support` und `## Nacharbeiten angehalten` nur aus einem belegten Kommentar des Kits; im Text der Karte gilt `Herausgenommen:` weiter. Belegt wird wie in Regel `R-server-start-request`, bei GitHub und GitLab also über das eigene Konto; bei lokalen Karten gilt jeder Kommentar. Lässt sich das Konto nicht lesen, gibt das Kit eine Karte mit einem solchen Vermerk nicht frei.

---

## Leitplanken der Pruefungen

<!-- rule: R-check-guardrails -->

Drei Leitplanken gelten fuer jede Sitzung, die Pruefkommandos startet oder ihr Ergebnis liest — beim Abschluss eines Arbeitspakets, vor `push main` und bei einem Prueflauf von Hand. Die Umsetzungs-Skills verweisen hierher.

<!-- rule: R-guardrail-coverage-floor -->

**Leitplanke: Ein Coverage-/Qualitäts-Gate ist ein Floor, kein Beweis voller Abdeckung.** Grün heißt „über der vereinbarten Schwelle", nicht „vollständig getestet". Als Vertrauenssignal trägt eine Metrik nur, wenn sie ehrlich bleibt: Eine Lücke muss echt ungetestete Logik bedeuten, nie stillschweigend ausgeschlossenes Rauschen. Liegt der Coverage-Report unter dem im Projekt vereinbarten Ziel (siehe Projekt-Guide bzw. `workflow.config.json`), das explizit als Signal ausweisen statt es still durchzuwinken — der Mensch entscheidet, ob reingeschaut oder Tests nachgezogen werden.

<!-- rule: R-guardrail-model-errors-in-gate -->

**Leitplanke: Wiederkehrende, klassenweite Modell-Fehler gehören ins Gate, nicht in Prompts.** Ein KI-Modell reproduziert das häufigste, nicht das aktuellste Muster seines Trainingskorpus — abgekündigte APIs und veraltete Idiome tauchen deshalb wiederholt und flächendeckend auf. Solche Fehlerklassen gehören als harte Lint-/Compiler-Leitplanke in die `buildChecks` der Pflichtchecks, nicht als Bitte in eine CLAUDE-`*`.md: Ein Prompt an die Disziplin wird unter Zeitdruck übersprungen, eine Leitplanke im Gate kann gar nicht erst grün committen. Die Leitplanke leitet aus den vorhandenen Annotationen ab, statt eine handgepflegte Verbotsliste zu führen (die selbst veraltet) — z. B. `@typescript-eslint/no-deprecated` (liest JSDoc-`@deprecated`), Java `-Xlint:deprecation` mit `-Werror`. SonarQube o. Ä. bleibt Sicherheitsnetz, nicht Hauptfang: Der Round-Trip über `main` fängt sicher, aber spät — der Check gehört nach vorn, in die Pflichtchecks.

<!-- rule: R-guardrail-generous-timeout -->

**Leitplanke: Lang laufende Checks brauchen einen großzügigen Zeitrahmen.** Das Bash-Tool killt Kommandos nach einem generischen Default von rund zwei Minuten, wenn kein größerer Wert übergeben wird. Ein `mvn verify` mit vollem Testcontainers-IT-Lauf, ein Mutationstest oder ein Multi-Modul-Build überschreiten das unter Last regelmäßig — der Check stirbt dann nicht an einem echten Fehler, sondern an der Uhr. Deshalb für solche Kommandos immer einen großzügigen Zeitrahmen explizit setzen: Richtwert mindestens 5 Minuten, bei IT-lastigen Multi-Modul-Builds 15 Minuten und mehr. Das bleibt eine Bitte an den Aufrufer, weil ein Werkzeug sich **nicht mehr Zeit geben kann, als sein Aufrufer** ihm einräumt. Läuft ein Check trotzdem in den Timeout, ihn **nicht** stillschweigend mit demselben Wert erneut starten — entweder den Timeout erhöhen und das benennen, oder den Check eindeutig als Fehlschlag zurückmelden. Ein zweiter Lauf ins gleiche Limit kostet die doppelte Zeit und liefert dieselbe Nicht-Antwort. Unsichtbar bleibt ein Abbruch an der Uhr dabei nicht: `checks.mjs run` schreibt seine Zusammenfassung begleitend, und nur die letzte Fassung ist abgeschlossen — stirbt der Lauf an der Uhr, bleibt sie **unabgeschlossen und ungrün**.

<!-- rule: R-guardrail-waiting -->

Die vierte, das Abwarten laufender eigener Arbeit, steht in Regel `R-no-session-ends-with-running-work` und gilt auch interaktiv.

---

## Laufende eigene Arbeit

<!-- rule: R-no-session-ends-with-running-work -->

**Keine Session endet mit laufender eigener Arbeit.** Eine Sitzung, beaufsichtigt oder nicht, beendet ihre Arbeit nicht, solange eine von ihr angestossene lange Arbeit laeuft — sie wartet auf das Ergebnis oder bricht die lange Arbeit ab und meldet den Abbruch als Fehlschlag. Hintergrundarbeit bleibt dabei interaktiv ausdruecklich erlaubt; unzulaessig ist allein das Aufhoeren, waehrend sie noch laeuft. Wer wartet, prueft zweierlei: ob das Ergebnis da ist und ob der Lauf **noch existiert**. Eine Warteschleife, die nur die Ausgabe abfragt, wartet im Fehlerfall ihre volle Laenge ab — und der haeufigste Fehlerfall ist, dass der Lauf nie begonnen hat. Ein Lauf, den es nicht mehr gibt, ist ein Fehlschlag und wird als solcher gemeldet, nicht als Zeitablauf (Issue #983). Ohne Aufsicht (gesetztes `KIT_AGENT_MODEL`) gibt es keine Hintergrundarbeit: Der Hook `bash-check` weist einen Bash-Aufruf mit `run_in_background` ab (Issue #1081) — den Befehl im Vordergrund aufrufen und auf ihn warten. Dasselbe gilt fuer Helfer-Agenten: Der Hook `agent-check` weist einen Helfer mit `run_in_background` und jeden Fork ab, der immer im Hintergrund laeuft (Issue #3832) — die Arbeit selbst erledigen oder den Helfer im Vordergrund aufrufen, das bleibt erlaubt. Endet eine unbeaufsichtigte Sitzung dennoch mit laufender Arbeit, benennt der Runner den Fall mit eigenem Grund, zaehlt ihn als eigene Groesse und haengt einen Vermerk `## Nachtlauf: wartende Sitzung` an das Arbeitspaket; erledigt ist das Paket damit nicht.
