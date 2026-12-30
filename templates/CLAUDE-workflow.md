<!-- SPDX-License-Identifier: MIT -->
# CLAUDE-workflow.md — claude-workflow-kit-Prozess

Was nicht als Pro gekennzeichnet ist, gehört zu Community.

<!-- rule: R-binding-process -->

Verbindlicher Prozess fuer KI-gestuetzte Softwareentwicklung in diesem Projekt. Basiert auf dem 8-Schritt-Prozess (Whitepaper "Ein Prozess zur KI-gestuetzten Softwareentwicklung", Manne Wolff, 2026).

---

## Die acht Schritte

<!-- rule: R-eight-steps -->

| Schritt | Aktor | Was passiert | Skill |
|---------|-------|-------------|-------|
| 1. Anforderung | Mensch | Formuliert oder diktiert die Anforderung | — |
| 2. Plan | KI | Erstellt Plan, stellt zur Diskussion, implementiert nichts | `/techplan` |
| 3. Plan zu Issues | KI | Uebertraegt Plan in Issues (Vier-Abschnitt-Format) | `/issues` |
| 4. GO | Mensch | Zieht Issues nach Ready — das ist das GO | — |
| 5. Implementierung | KI | Arbeitet Ready-Issues sequenziell ab, committet lokal | `/implement-ready` |
| 6. Code-Review | KI | Startet ein fremdes Modell aus `reviewCommand` bzw. `reviewModel` in frischer Session | `/kit-review` |
| 7. Push | Mensch | Tippt `push main` — Claude pusht den Batch | `/push-main` |
| 8. Merge | Mensch | Tippt `merge production` — Claude erstellt PR | `/merge-production` |
| Hotfix (Pro, ersetzt 7 und 8 für einen Fix) | Mensch | Tippt `hotfix production #N` — Claude setzt die Karte auf dem Produktionsstand um und liefert sie verkürzt geprüft aus | `/hotfix-production` |
| Zurückkehren (Pro) | Mensch | Tippt `rollback production` — Claude nennt die Vorversion, fragt einmal nach und startet sie | `/rollback-production` |

---

## Aufgabe ohne Skill → Kapitel

<!-- rule: R-chapter-by-task -->

Dies ist der Kern des Regeltexts, jede Sitzung liest ihn. Die Kapitel liegen unter `.claude/workflow/<name>.md`. Ein Skill nennt die Kapitel, die er braucht; eine Sitzung ohne Skill-Aufruf liest das Kapitel ihrer Aufgabe nach dieser Tabelle und nennt zu Beginn, welche Kapitel sie geladen hat. Bahn 1 liest nur den Kern.

| Aufgabe | Kapitel | Bahn |
|---------|---------|------|
| Ein Arbeitspaket umsetzen und abschließen, Prüfkommandos starten oder ihr Ergebnis lesen, den Abschlussbericht schreiben | `implementation` | 2, 3 |
| Ein Issue oder Dokument anlegen oder in seiner Form lesen, Titel-Präfixe | `documents` | 2, 3 |
| Anforderung, Plan, Pakete, `[Task]` oder Idee ausarbeiten: Grobspezifikation und Architekturdokument lesen (Pro) | `big-picture` | 2, 3 |
| Veröffentlichen oder ausliefern: Pflichtchecks und ihre Stufen, Strenge, Worktree der Schritte 7 und 8 | `release` | 2 |
| Einen unbeaufsichtigten Lauf starten oder seinen Stand lesen: Betriebsarten, Kette, Zeitabbruch, festgefahrene Prüfung, Laufstand (Pro) | `runner` | 2 |
| Ziel einer Kette, Vorbereitung der Veröffentlichung, Prüfung je Karte, Prüflauf (Pro) | `run-goals` | 2 |
| Fachplan oder Plan prüfen lassen, Befunde der Modell-Prüfungen, Vorgeschichte | `reviews` | 2 |
| Regeltext, Werkzeuge oder Config pflegen, Aufwand und Wirksamkeit (Pro) lesen, KI-Retro | `maintenance` | 2 |
| Dialog über das Board, auch ohne Fernbetrieb; Fernbetrieb: Taktgeber im Rechenzentrum, Freigabe am Board | `remote-operation` | 2 |
| Server als Rechner des Projekts | `server` | 2 |

---

## Die drei Stop-Punkte (nie automatisiert)

<!-- rule: R-stop-go -->

1. **GO (Schritt 4):** Issue nach Ready ziehen. Claude wartet. Die Ausnahmen gehören zu Pro. Ausnahme, ausschliesslich in der Umsetzungsstufe der Kette unter Variante B: Dort zieht der Runner die Arbeitspakete der gekennzeichneten Karte selbst nach Ready und beginnt ihre Umsetzung ohne Freigabe je Paket. Das GO hat der Mensch an der gekennzeichneten Karte gegeben — an der fachlichen Anforderung oder am Plandokument —, als er sie fuer Variante B kennzeichnete. Ausserhalb dieser Stufe gilt der Satz davor ohne Einschraenkung — auch fuer Pakete einer Karte, die frueher unter Variante B lief. Zweitens: Eine Reparaturkarte mit dem Label `kit:repair`, die der Reparatur-Kreislauf aus einem roten Ergebnis der Pruefung je Karte angelegt hat, zieht der Runner selbst nach Ready und setzt sie ohne GO um, auch wenn gerade niemand einen Lauf gestartet hat; sie behebt nur einen Fund dieser Pruefung, jede andere Karte desselben Plans bleibt gesperrt (Regel `R-repair-loop`). Drittens behebt der Veröffentlichungslauf die bestätigten Funde seiner ersten Runde ohne GO (Regel `R-publish-run-findings`), viertens gibt das Kit nach Zustimmung technische Nacharbeiten selbst frei (Regel `R-pacer-follow-ups`). Das GO an der gekennzeichneten Karte geben `kit:carry-through` oder ein Ziel ab `umsetzung` (`goal:implementation`, `goal:push-prepared`); beide wirken nur zusammen mit `kit:night`. Der naechste Push (Schritt 7) nimmt die Entscheidungen des Laufs mit an. Im Fernbetrieb gibt der Kunde das GO per Knopf am Board (Regel `R-remote-approval`).

<!-- rule: R-stop-push -->

2. **Push (Schritt 7):** Trigger-Phrase `push main`. Claude pusht nicht autonom. Im Fernbetrieb tritt die Freigabe am Board nach Regel `R-remote-approval` an die Stelle der Phrase. **Pro.** Die getippte Phrase `push main unattended` gibt den Stand, der am Ende des Laufs grün geprüft ist, samt Reparaturen frei, auf dem Rechner des Taktgebers mit Bestätigung an der Tafel (Kapitel `publish-confirmation`). Ohne Phrase geben `pacer.publish` und dauerhafte Zustimmung ihn ebenso frei (Regel `R-publish-run-by-pacer`). Kein vierter Stop-Punkt (Kapitel `publish-run`).

<!-- rule: R-stop-merge -->

3. **Merge (Schritt 8):** Trigger-Phrase `merge production`. Claude merged nicht. Im Fernbetrieb tritt die Freigabe am Board nach Regel `R-remote-approval` an die Stelle der Phrase. **Pro.** Mit `push main unattended merge production` startet der Veröffentlichungslauf `/merge-production` ohne getippte Phrase `merge production`; den Pull Request führt weiterhin nur der Mensch zusammen.

<!-- rule: R-stop-hotfix-rollback -->

**Pro.** **Hotfix und Zurückkehren.** Neben `push main` und `merge production` gibt es zwei weitere getippte Phrasen für einen Fehler in Produktion: `hotfix production` für genau eine freigegebene Karte und `rollback production` ohne Karte. Die Hotfix-Phrase ersetzt für genau einen Fix beide Stop-Punkte, die Veröffentlichung (Schritt 7) und die Freigabe zur Auslieferung (Schritt 8); sie führt in einem Zug von der Umsetzung der Karte bis zum markierten Stand auf `productionBranch`. Für jeden anderen Stand gelten Schritt 7 und 8 unverändert. `rollback production` bringt die Vorversion wieder in Betrieb, nach einmaligem Nachfragen. Beide gibt es nur interaktiv; der Runner startet keine von beiden (siehe W1).

<!-- rule: R-stop-backup -->

Kein Stop-Punkt: **Sichern.** Die getippte Phrase aus `triggers.backup` (Vorgabe `push sicherung`, im englischen Projekt `push backup`) ruft `node .claude/kit/board.mjs code backup` auf. Es bringt den Kopf des lokalen `mainBranch` ohne Prüflauf auf `sicherung/<rechner>` (englisch `backup/<rechner>`) und ersetzt nur diesen eigenen Zweig. Gesichert wird nur bei GitHub, mit Build-Dienst nur bei geschütztem Haupt- und Veröffentlichungszweig; springt ein Workflow auf den Zweig an, lehnt es mit Datei und Auslöser ab. Mit `backup.automatic` sichert in Pro der Runner nach jedem Paket; scheitert das Sichern, hält nichts an.

---

## Entscheiden statt fragen

<!-- rule: R-only-security-halts -->

**Nur Sicherheit hält an.** Innerhalb eines Laufs hält nur an, was Sicherheit oder Datenverlust berührt. Jede andere Grenze läuft durch und wird als Eintrag der Sammelmeldung gemeldet. Einzelheiten: Kapitel `runner`, Regel `R-halt-groups`.

<!-- rule: R-decide-instead-of-asking -->

Eine Session, die ein Dokument schreibt oder unbeaufsichtigt laeuft, entscheidet jede Unklarheit ausserhalb der Stopp-Klasse selbst und protokolliert die Entscheidung. Interaktiv darf gefragt werden; was der Mensch entscheidet, wird im selben Format festgehalten.

<!-- rule: R-decision-format -->

**Das Entscheidungsformat**, je Eintrag, die Nummern laufen je Dokument fortlaufend:

```
- E1: <Frage in einem Satz>
  Gewählt: <Weg>. Verworfen: <Alternative>. Grund: <ein Satz, Bezug auf Fachplan, Bestand oder Prioritätenordnung>. Rückbau: <trivial | eine Datei | Migration>.
  Gemeldet: <frühere Klasse>
```

Die Zeile `Gemeldet:` steht nur, wo früher eine Stopp-Frage stand.

<!-- rule: R-decision-location -->

| Wo | Ort der Eintraege |
|----|-------------------|
| Plandokument | `## Architektonische Entscheidungen` |
| Arbeitspaket | `## Kontext`, je Eintrag eine Zeile beginnend mit `Entscheidung:` |
| Implementierung | Abschlussbericht, Unterabschnitt `### Entscheidungen` |

<!-- rule: R-stop-class -->

**Die Stopp-Klasse.** Nur diese Fragen halten an:

1. Datenverlust oder eine Migration ohne Rueckweg.
2. Sicherheit: Rechte, Authentifizierung, Geheimnisse, Netzzugriff, auch das Abschwaechen einer Sicherheitspruefung oder das Senken der eingestellten Strenge.

Eine Umfangs- oder Guetegrenze zu verschieben (Budget, Wortgrenze, Marke, Zeitrahmen) ist keine Stopp-Frage: Die Sitzung nimmt den kleinsten rueckbaubaren Eingriff und meldet Grenze, alten und neuen Wert und die Wege zurueck nach Regel `R-collective-report`.

<!-- rule: R-only-stop-class-halts -->

Nur eine Frage aus dieser Klasse haelt an, und jeder Halt traegt genau eine Frage. Alles andere — ausdruecklich auch Randfaelle, Namensfragen, Fehlerpfade, Reihenfolgen und die Frage, welcher Test gemeint ist — wird entschieden. Die frueheren Klassen Vertrag nach aussen, Widerspruch im Fachplan, Aenderung am Prozess und Abweichung vom fachlichen Anlass werden entschieden und mit `Gemeldet:` vermerkt; bei einem Vertrag mit dem anderen Projekt (Form in `CLAUDE-Plan.md`, P14) entscheidet die Sitzung nur die eigene Seite. Schiedsrichter ist die Ordnung aus „Prioritaeten bei Zielkonflikten"; im Zweifel gewinnt der kleinste rueckbaubare Eingriff. **Eine geschuetzte Datei ist keine Frage, sondern eine Handlung.** Muss ein Paket eine Datei aendern, die nur ein Mensch schreiben darf (die Einstellungen unter `.claude/`), haelt es mit dem Label `kit:protected` statt `kit:clarify`: Bei `kit:clarify` wartet eine Entscheidung, bei `kit:protected` eine Handlung. Das Label ist wie das Spur-Label der Pruefung je Board einmal anzulegen; abnehmen darf es nur der Mensch, nachdem er die Aenderung selbst vorgenommen hat. Der Halt-Kommentar beginnt mit `## Geschuetzte Datei`, darunter der Teil für den PO, nennt nach der Trennzeile `### Einzelheiten für den Support` jede Datei mit der zitierten Zeile und vermerkt als letzte Zeile `Label kit:protected gesetzt` oder, wenn das Label am Board fehlt, `Label kit:protected nicht gesetzt` — frei wird die Karte erst nach einem Halt mit gesetztem Label, den der Mensch durch Abnehmen des Labels beantwortet. Erkannt wird der Fall vor dem Start (Gate im Runner, `issue brief`, `issue check-form` I8) und, wenn erst das Schreiben scheitert, im Rueckfall der Session oder im Auffang des Runners.

<!-- rule: R-reviews-are-input -->

**Reviews sind Zuarbeit.** Ein Modell-Review eines Fachplans, Plans oder Arbeitspakets liefert Befunde an den Autor der Stufe; jeder Fund kommt dabei mit den drei zusaetzlichen Angaben aus „Befunde der Modell-Pruefungen" — Gegenprobe, ihr Stand und die Mangel-Art —, und der Autor liest sie mit, bevor er uebernimmt oder mit einem Satz ablehnt. Ob eine Stufe fertig ist, sagt ein Kommando oder ein Mensch, nie ein Modell-Marker.

---

## Meldungen an den PO

<!-- rule: R-po-messages -->

Der PO kommt aus dem Fachbereich: Er gibt das GO, testet und beantwortet Stopp-Fragen. Was für die festen Texte des Kits gilt, gilt auch für alles, was eine Sitzung dem PO frei formuliert schreibt; geprüft wird das nicht maschinell.

<!-- rule: R-po-message-structure -->

**Aufbau.** Eine Meldung der Sitzung an den PO beginnt mit dem Teil für den PO: was passiert ist, ob etwas nicht stimmt und je wartende Sache genau eine Handlung, in der Reihenfolge, in der sie zu tun ist; wartet nichts, steht dort der Satz, dass für den PO nichts zu tun ist. Darunter stehen, getrennt und unter der Zeile „Einzelheiten für den Support“, Pfade, Befehle, Protokolle und Zweige. Eine Kurzmeldung wie der Hinweis auf eine Pro-Funktion bleibt bei ein bis zwei Sätzen und wird nicht zweigeteilt.

<!-- rule: R-stop-question -->

**Stopp-Frage.** Eine Stopp-Frage nennt, worum es geht, nummerierte Möglichkeiten mit je einem Satz zur Folge und die Empfehlung mit Grund oder einen Satz, warum es keine gibt. Eine Nummer, die Empfehlung allein oder eine Antwort in eigenen Worten gilt als Antwort.

<!-- rule: R-halt-at-decision -->

**Halt an einer Entscheidung.** Jeder Halt, an dem ein Mensch entscheidet, behält seine feste Überschrift. Unmittelbar darunter steht in Alltagssprache, worum es geht, gefolgt von diesen festen Zeilen:

```
Frage: <die eine Frage>

1. <Möglichkeit> — <Folge in einem Satz>
2. <Möglichkeit> — <Folge in einem Satz>

Empfehlung: <Nummer der Möglichkeit und Grund>
```

<!-- rule: R-halt-without-recommendation -->

Kann die Sitzung nichts empfehlen, steht statt `Empfehlung:` die Zeile `Keine Empfehlung: <ein Satz, warum es keine gibt>`. Die technische Begründung — was gemessen wurde, welche Grenze, welche Stelle — steht getrennt darunter nach der Trennzeile `### Einzelheiten für den Support`. Eine Sitzung schreibt den Halt nicht von Hand, sondern mit `node .claude/kit/board.mjs issue stop-question <id> --file <json>`: Das Kommando prüft Form und Wortwahl und schreibt den Kommentar.

<!-- rule: R-follow-up-sentence -->

**Der Folgesatz.** Bei einer Aufgabe steht im technischen Teil als eigene Zeile `Daraus soll per /requirement eine fachliche Anforderung entstehen.` Dieser Satz ist das Kennzeichen eines Halts, an ihm erkennt der Runner den Kommentar. Er kündigt keine Anforderung an: Ob aus dem Halt eine wird, entscheidet der Mensch.

<!-- rule: R-only-human-decides -->

**Entscheiden kann nur der Mensch.** Der automatische Durchlauf entscheidet einen Halt nie selbst und gibt keine Karte frei. Eine Entscheidung bestätigt nur der Mensch, ausdrücklich als seine; ein Vorschlag der KI genügt nicht, auch nicht aus dem Gespräch mit `/resolve-halt`, das selbst nichts an die Karte schreibt.

<!-- rule: R-wording -->

**Wortwahl.** Die Liste aus `node .claude/kit/board.mjs names` (Feld `begriffe`) ist Vorgabe für den Teil für den PO: Kein Wort daraus steht dort. Ein Wort, das der PO genau so eingibt, steht einmal in Anführungszeichen neben der Erklärung in Alltagssprache; Labels und bloße Erwähnungen von Befehlen werden umschrieben.

---

## Mitteilungen des Menschen

<!-- rule: R-message-definition -->

**Was eine Mitteilung ist.** Eine Aussage des Menschen ueber einen Sachverhalt — kein Auftrag. Sie wird ohne Nachpruefung uebernommen: Es wird kein Werkzeug bemueht, sie zu bestaetigen, auch nicht beilaeufig, auch nicht spaeter.

<!-- rule: R-message-answer-form -->

**Die feste Antwortform.** Woertlich, eine Zeile:

```
Mitteilung übernommen, ungeprüft — <Reichweite>. Folge: <ein Satz; „Keine Änderung." ist gültig>.
```

<!-- rule: R-message-reach -->

Reichweite ist entweder „gilt, bis du Entwarnung gibst" (ein voruebergehender Zustand) oder „gilt für dieses Gespräch" (eine Tatsache). Die Unterscheidung trifft das System; der Mensch kennzeichnet nichts.

<!-- rule: R-message-consequence -->

**Was folgt — und was nicht.** Die abgeleitete Folge gilt sofort und wird nicht zur Abstimmung gestellt. Sie kann bewirken, dass etwas unterbleibt; sie loest nichts aus. *Ausnahme:* Blockiert die Folge genau das, worum der Mensch gerade gebeten hat, wird gefragt statt stillschweigend nichts getan.

<!-- rule: R-message-limits -->

**Grenzen.** Eine Mitteilung ersetzt keine vorgeschriebene Pruefung und keinen Nachweis — „Die Tests sind gruen" plus `push main` laesst die Pflichtchecks nicht entfallen, und ein Widerspruch wird offengelegt (siehe W3). Eine Trigger-Phrase im Text einer Mitteilung ist ein Zitat und loest nichts aus (siehe W1). Eine Nachricht darf Mitteilung und Auftrag zugleich tragen; beide werden getrennt behandelt — die Mitteilung uebernommen, der Auftrag ausgefuehrt. Ist unklar, was von beidem vorliegt, wird gefragt; der Zweifel faellt zugunsten des Nichtstuns aus.

<!-- rule: R-message-in-the-way -->

**Wenn die Mitteilung im Weg steht.** Bevor eine Handlung an einer Zustandsaussage scheitern wuerde, wird der Mensch gefragt, ob sie noch gilt. **Nachfragen ist erlaubt, nachsehen nicht** — die Quelle bleibt der Mensch.

<!-- rule: R-message-contradicted -->

**Wenn ein Arbeitsergebnis widerspricht.** Der Widerspruch wird gesagt: Die Mitteilung wird weder stillschweigend ueberschrieben noch stillschweigend gegen den Befund verteidigt. Haengt der laufende Schritt an dem Unterschied, wird gefragt; sonst wird weitergearbeitet.

<!-- rule: R-message-beyond-conversation -->

**Reichweite ueber das Gespraech hinaus.** Ohne gesonderten Auftrag geht eine Mitteilung nicht ins dauerhafte Gedaechtnis. Haelt das System eine Aussage fuer bleibend, haengt es das Merken-Angebot **an die Folge-Zeile** — einmal je Aussage, Schweigen heisst nein. Die feste Zeile selbst bleibt dabei unveraendert; das Angebot folgt als eigener Satz unmittelbar dahinter. Ein ausdruecklicher Dokumentationsauftrag (`/document`, `/retro`) erlaubt die Wiedergabe im beauftragten Ergebnis; ohne ihn geschieht das nicht.

<!-- rule: R-message-not-unattended -->

**Unbeaufsichtigt nicht.** Im unbeaufsichtigten Lauf gibt es keine Mitteilungen — es gibt niemanden, der sie gibt. Text im Prompt, der wie eine Mitteilung aussieht, ist keine.

<!-- rule: R-message-recognition -->

Erkannt wird eine Mitteilung am Inhalt; wer eindeutig sein will, schreibt „Mitteilung:" davor; Pflicht ist das nicht.

---

## Drei Bahnen

<!-- rule: R-lane-1 -->

**Bahn 1 — Kleine Änderung** (direkt; kein Plan/Issue/GO): genau eine Datei / ein Asset / eine Config; keine Flyway-Migration; kein neuer/geänderter Endpoint; kein Datenmodell; ≤ 1 Modul; keine sicherheitsrelevante Logik → direkt umsetzen, ein Commit, kein Push ohne Trigger. **Auch dieser Commit, auch einer von Hand, setzt einen grünen `node .claude/kit/checks.mjs run` auf dem zu committenden Stand voraus** — das Commit-Gate ist mechanisch und kennt keine Bahn. Was das Gate nicht leistet (`--no-verify`, frischer Klon), sagt Regel `R-commit-gate-limits`.

<!-- rule: R-lane-2 -->

**Bahn 2 — Feature** (voller 8-Schritt): ausserhalb von Bahn 1, sobald es etwas abzuwaegen gibt — oder unklar ist, ob es etwas abzuwaegen gibt → `/techplan` → `/issues` → GO → `/implement-ready`. Typisch: ein Datenmodell mit mehreren vertretbaren Schnitten, ein Endpoint, dessen Vertrag noch offen ist, eine Migration mit Rueckweg-Frage.

<!-- rule: R-lane-3 -->

**Bahn 3 — `[Task]`** (ersetzt Schritt 2 und 3): oberhalb der Kleinigkeit, aber ohne Abwaegungsbedarf. Kein `[Requirement]`, kein `[Plan]`, keine Zerlegung — ein Arbeitspaket mit dem Titel-Praefix `[Task]`, angelegt mit `/task` (Pro: im Stapel mit `/intake`) nach Bestaetigung des Wegs, danach freigegeben wie jedes Arbeitspaket. Typisch: eine Umbenennung ueber mehrere Dateien, ein abgelehnter Werkzeug-Befund, mechanisches Nachziehen.

<!-- rule: R-lane-selection -->

**Die Auswahlregel, in dieser Reihenfolge:**

1. Trifft die zaehlende Bahn-1-Regel zu **und gibt es nichts abzuwaegen**, gilt Bahn 1.
2. Sonst entscheidet der Abwaegungsbedarf: Abzuwaegen gibt es etwas, wenn **mehrere vertretbare Wege** offenstehen. Eine Feststellung mit genau einem richtigen Ausgang ist keine Abwaegung. Mit Abwaegungsbedarf gilt Bahn 2, ohne ihn Bahn 3.
3. Ist **unklar**, ob es etwas abzuwaegen gibt, gilt Bahn 2.

<!-- rule: R-lane-scope-not-decisive -->

Der Umfang allein entscheidet nicht: Eine Aenderung an zwoelf Dateien ohne Abwaegung ist Bahn 3, eine Architekturaenderung an einer einzigen Datei mit mehreren vertretbaren Schnitten ist Bahn 2.

<!-- rule: R-lane-meta-rule -->

**Meta-Regel:** Vor Beginn jeder neuen Aufgabe die Bahn laut benennen ("Das ist Bahn 1/2/3, ich …"); im Zweifel Bahn 2.

---

## Kanban-Board (5 Spalten)

<!-- rule: R-board-columns -->

| Spalte | Bedeutung | Wer bewegt |
|--------|-----------|-----------|
| Backlog | Idee oder Issue mit offenen Fragen | Beide |
| Ready | Freigegeben, gilt als GO | Nur Mensch (Ausnahmen in Pro: Umsetzungsstufe der Kette unter Variante B, Reparaturkarten mit `kit:repair` und Nacharbeiten nach Zustimmung) |
| In progress | Aktuelle Arbeit, ein Issue zur Zeit | KI beim Start |
| In review | Lokal fertig, nicht gepusht | KI beim Abschluss; Ursprungsdokumente: Kit, wenn der Plan durch ist |
| Done | Mensch hat getestet, Push erfolgt | Nur Mensch (Ausnahmen: `R-consolidate`, `R-consolidate-human`) |

---

## Git-Workflow (strikt bindend)

<!-- rule: R-git-workflow -->

1. Claude committet lokal, pusht NICHT automatisch, ausgenommen das Sichern nach Regel `R-stop-backup`. Jeder Commit — auch Bahn 1, auch von Hand, auch aus einem GUI-Client — setzt einen grünen `node .claude/kit/checks.mjs run` auf dem zu committenden Stand voraus; ein Werkzeug ohne `node` im PATH wird abgewiesen, nicht durchgelassen.
2. Mensch testet lokal (Dev-Server starten, Golden Path durchklicken).
3. Mensch tippt `push main` — Claude pusht auf `mainBranch`.
4. Mensch testet auf Testserver.
5. Mensch tippt `merge production` — Claude erstellt PR `mainBranch -> productionBranch`.
6. Mensch merget den PR.

<!-- rule: R-git-absolute -->

Absolut bindend:
- Kein Force-Push auf `mainBranch` oder `productionBranch` ohne explizite Einzelanweisung.
- Hooks (Pre-Commit / Pre-Push) werden nicht ohne explizite Einzelanweisung mit `--no-verify` umgangen; unbeaufsichtigt gibt es keine Einzelanweisung.
- `productionBranch` wird nie direkt gepusht.

<!-- rule: R-commit-gate-limits -->

**Was das Commit-Gate nicht leistet.** `--no-verify` umgeht es (die Zeile darüber verbietet das, mechanisch verhindert es nichts), und ein frischer Klon hat es erst nach einem Installer-Lauf oder `git config core.hooksPath .githooks` — die Dateien wandern mit, die Aktivierung ist lokale git-Config. In beiden Fällen greift **unbeaufsichtigt** (Pro) die Wertung des Runners, die einen fehlenden oder roten Nachweis zum Fehlschlag macht — **interaktiv greift niemand**. Dort bleibt die Zeile oben die einzige Regel.

---

## Lange Texte ans Board

<!-- rule: R-board-text-via-file -->

**Jeder Text, den eine Sitzung ans Board schreibt, geht ueber eine Datei ausserhalb des Projektverzeichnisses — nie im Befehl selbst.** Erst `printenv TMPDIR` — leer: einmal je Sitzung `mktemp -d`, am Ende `rm -rf <tmpdir>` —, dann stueckweise `cat >` und `cat >>` in `<tmpdir>/<name>.md`, dann ein Aufruf mit `--text-file` bzw. `--body-file`. Vier Regeln:

<!-- rule: R-board-text-6000-chars -->

1. **Hoechstens 6.000 Zeichen je Werkzeugaufruf**, nicht je Datei. **Beobachtung** vom 2026-09-10: Aufrufe bis 9.722 Zeichen gingen durch, ab 10.154 wies der Befehls-Parser sie ab — auch `cat >>`, nicht nur der Board-Aufruf.

<!-- rule: R-board-text-literal-path -->

2. **Der Zielpfad steht woertlich im Befehl, nie als Variable.** Ein Variablen-Redirect wird unbeaufsichtigt als „path is runtime-determined" abgewiesen.

<!-- rule: R-board-text-shell-only -->

3. **Nur die Shell, kein Dateischreib-Werkzeug.** Unbeaufsichtigt sind Schreibzugriffe ausserhalb des Projektverzeichnisses damit abgewiesen, innerhalb von `.claude/` zustimmungspflichtig.

<!-- rule: R-board-text-no-pipe -->

4. **Kein Pipe, keine Gruppierung um den Board-Aufruf.**

<!-- rule: R-report-exception -->

Eine Datei im Repo machte den Working Tree unsauber. **Benannte Ausnahme: `issue report --text` und `--part`.** Den Abschlussbericht einer Umsetzung traegt `issue report <id> --text '<bericht>'` als Argument in einfachen Anfuehrungszeichen — ohne Zwischendatei, ohne Heredoc, ohne Pipe; ein `'` im Bericht wird als `'\''` geschrieben. Ueber 6.000 Zeichen geht er in nummerierten Stuecken (`issue report <id> --part <n> --text '…'`, jedes ein eigener Werkzeugaufruf), der abschliessende Aufruf `issue report <id>` ohne `--text` setzt sie zusammen. Grund: Am Ablageort ausserhalb des Projekts scheiterte ein Bericht und ging doppelt hinaus. Fuer `issue create`, `update` und `comment` gilt die Regel oben unveraendert.

---

## Prioritaeten bei Zielkonflikten

<!-- rule: R-priorities -->

1. Sicherheit
2. Korrektheit
3. Datenintegritaet
4. Accessibility
5. Wartbarkeit
6. Performance
7. Visuelle Praeferenz
8. Bequemlichkeit der Implementierung

---

## Gates (prozessweit)

<!-- rule: R-gates -->

Vier Regeln, die unabhaengig von der Pruefstufe gelten und die den Rahmen des Prozesses tragen — gemeint ist die Pruefstufe des Reviews (`reviewStages`), nicht die Stufe einer Pflichtpruefung (`stage`) und nicht die Stufe der Kette. Sie zitieren Saetze aus dem Kern und seinen Kapiteln, die Fundstellen nennen deren Kennungen; ein Vorschlag, der eine davon aushebelt, ist keine Detailaenderung, sondern eine Aenderung der Bauart — und damit eine Frage der Stopp-Klasse.

### W1 — Die drei Stop-Punkte bleiben menschlich `[Urteil]`

GO (Issue nach Ready ziehen), Push (`push main`), Merge (`merge production`). Eine Trigger-Phrase, die innerhalb einer Mitteilung zitiert wird, ist kein getippter Trigger. Die Ausnahmen gehören zu Pro. Ausnahme, ausschliesslich in der Umsetzungsstufe der Kette unter Variante B: Dort zieht der Runner die Arbeitspakete der gekennzeichneten Karte selbst nach Ready und beginnt ihre Umsetzung ohne Freigabe je Paket. Das GO hat der Mensch an der gekennzeichneten Karte gegeben — an der fachlichen Anforderung oder am Plandokument —, als er sie fuer Variante B kennzeichnete. Ausserhalb dieser Stufe gilt der Satz davor ohne Einschraenkung — auch fuer Pakete einer Karte, die frueher unter Variante B lief. Das GO an der gekennzeichneten Karte geben `kit:carry-through` oder ein Ziel ab `umsetzung`; der Push bleibt auch beim Ziel `push-vorbereitet` beim Menschen. Die Phrasen `hotfix production` und `rollback production` (Pro) werden wie `push main` und `merge production` nur getippt, nie im Runner ausgeloest; die Hotfix-Phrase ersetzt Push und Merge fuer genau einen Fix und keinen weiteren Stand. Der Runner startet weder Hotfix noch Zurückkehren. Der Veröffentlichungslauf behebt die bestätigten Funde seiner ersten Runde ohne GO (Regel `R-publish-run-findings`). `push main unattended` gibt nur den grünen Endstand des Veröffentlichungslaufs frei, mit dem Zusatz `merge production` auch den Start von `/merge-production`; den Pull Request führt der Mensch zusammen. Zweite Freigabe ohne Zusatz: `pacer.publish` mit dauerhafter Zustimmung (Regel `R-publish-run-by-pacer`). `push sicherung` ist kein Stop-Punkt. Der Runner pusht nie auf Haupt- oder Veröffentlichungszweig: In Pro bringt die Prüfung je Karte jede fertige Karte auf `<pushCheck.branch>-<rechner>`, bei eingeschaltetem Sichern zusätzlich auf `sicherung/<rechner>`. Fundstellen: Regel `R-stop-go`, Regel `R-stop-push`, Regel `R-stop-merge`, Regel `R-stop-hotfix-rollback`, Regel `R-stop-backup`, Regel `R-message-limits`, Regel `R-chain`, Regel `R-chain-goal`, Regel `R-publish-run`, Regel `R-publish-run-findings`, Regel `R-pacer-follow-ups`.

### W2 — Der Git-Workflow ist strikt bindend `[Urteil]`

Kein Force-Push auf `mainBranch` oder `productionBranch` ohne explizite Einzelanweisung; Hooks werden nicht ohne explizite Einzelanweisung mit `--no-verify` umgangen; `productionBranch` wird nie direkt gepusht. Fundstelle: Regel `R-git-absolute`.

### W3 — Rote Pflichtchecks blockieren den Push mechanisch `[Urteil]`

Alle **betroffenen** `buildChecks` der **faelligen Stufe** laufen gruen, bevor gepusht wird; unberuehrte Bereiche werden mit Nachweis ausgelassen, und ein nicht lokal ausfuehrbarer Check wird im Abschlussbericht vermerkt, nicht verschwiegen. Die Mechanik bleibt unveraendert hart, nur ihr Umfang haengt am Zeitpunkt: **Keine Pflichtpruefung entfaellt aus dem Gesamtprozess**: Jede Pruefung jeder Stufe laeuft **einmal** vor der Freigabe — Paket- und Push-Stufe beim `push main` oder in der Vorbereitung der Kette für genau den Commit, den `push main` unverändert übernimmt; in Pro mit Build-Dienst läuft sie in der Prüfung je Karte, deren grün geprüften Commit `push main` unverändert veröffentlicht, sonst im Build-Dienst beim `push main` auf dem Prüfzweig; die Merge-Stufe laeuft beim `merge production`. Die Vorbereitung gehört zu Pro. Kein Commit ohne gruenen Nachweis, keine Uebernahme eines roten oder geaenderten Stands. Eine Pruefung, die bei der einmaligen Wiederholung erst rot und dann gruen war, ist bestanden; Rot und Rot blockiert. Ein Vorschlag, der einen Check zur Empfehlung macht oder eine Schwelle senkt, hebt die Mechanik auf. **Eine Guetemessung unter ihrer Marke wird gemeldet und haelt nicht an** — **kein vierter Stop-Punkt**, keine eigene Entscheidungsstelle; die Marke zu senken bleibt ein Absenken der Strenge. **Die einzige Ausnahme vom Zeitpunkt ist der Hotfix** (`hotfix production`, Pro): Die Pruefungen mit `deferOnHotfix`, die statische Analyse und das Review laufen erst nach der Auslieferung, und der nächste `push main` holt sie nach; alle uebrigen laufen vorher, und ein roter Lauf blockiert auch dort. Fundstellen: Regel `R-affected-checks-green`, Regel `R-checks-staged`, Regel `R-no-mandatory-check-dropped`, Regel `R-quality-measurement`, Regel `R-push-stage-commit`, Regel `R-red-check-retried-once`, Regel `R-hotfix-checks-after-delivery`.

### W4 — Die Prioritaetenordnung bei Zielkonflikten `[Urteil]`

Sicherheit, Korrektheit, Datenintegritaet, Accessibility, Wartbarkeit, Performance, visuelle Praeferenz, Bequemlichkeit — in dieser Reihenfolge; sie ist der Schiedsspruch fuer jeden Konflikt, den ein Dokument nicht selbst entscheidet. Fundstelle: Regel `R-priorities`.
