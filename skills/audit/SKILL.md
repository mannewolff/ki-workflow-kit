---
name: audit
description: Audits the existing system for security, maintainability and test coverage after a yes from the human. Shows the proposal (areas with size, perspectives, estimated frame and cap in US dollars, duration, model and provider of the counter-reading), takes the selection and the yes, starts the audit in the background and reports its summary with the location of the findings list. Changes nothing in the system and creates no card. Pro. Use this skill when the user invokes /audit or wants an audit of an existing system before working on it.
user-invocable: true
---
<!-- SPDX-License-Identifier: MIT -->

# Audit

Kapitel interaktiv: reviews
Kapitel unbeaufsichtigt: reviews

Vor dem ersten Schritt liest die Sitzung den Kern `.claude/CLAUDE-workflow.md` und genau die Kapitel ihrer Zeile unter `.claude/workflow/<name>.md`, unbeaufsichtigt (gesetztes `KIT_AGENT_MODEL`) die der zweiten, sonst die der ersten. Die erste Ausgabe ist die Zeile `Geladen: Kern, reviews`.

**Pro.** Das Audit über den Bestand liest ein ganzes System nach einem Ja und liefert eine belegte Fundliste und eine kurze Zusammenfassung (Regel `R-audit`, Plan #3348). Dieser Skill ist das Gespräch drumherum: Er zeigt den Vorschlag, holt Auswahl und Ja ein, startet das Audit und meldet das Ergebnis. Das Lesen selbst macht `node .claude/kit/audit.mjs` in eigenen, abgeschirmten Sitzungen; der Skill liest keine Datei des Systems selbst und beurteilt nichts.

Die Meldungen an den Menschen folgen Regel `R-po-messages`: zuerst der Teil für den Menschen in Alltagssprache, darunter nach der Zeile `### Einzelheiten für den Support` Commit, Modelle, Befehle und Pfade.

## Ablauf

### 1. Tor fragen

Erster Schritt, vor allem anderen, ist das Tor. Exit 3 heißt Community: Der Skill gibt die Ausgabe des Tors unverändert weiter, ein bis zwei Sätze mit dem Hinweis auf Pro, und endet; es entsteht weder ein Vorschlag noch eine Datei, und kein weiterer Befehl läuft. Exit 0 heißt weiter.

```bash
node .claude/kit/board.mjs edition gate audit
```

### 2. Nur mit einem Menschen

**Pro.** **Unbeaufsichtigt** (gesetztes `KIT_AGENT_MODEL`) beginnt der Skill nicht: Das Ja gibt nur ein Mensch. Er meldet das in einem Satz und endet, ohne Vorschlag, ohne Sitzung des Audits und ohne Datei. Der Runner startet kein Audit.

### 3. Letztes Ergebnis zeigen (nur ohne Argument)

Ohne Argument sieht der Skill zuerst nach dem letzten Audit:

```bash
node .claude/kit/audit.mjs status
```

Die Ausgabe ist JSON mit `laeuft`, `audit` (der Zustand des letzten Audits oder `null`) und, nach dem Ende, `zusammenfassung`.

- **Fertig** (`audit.zustand` ist `beendet`): Der Skill zeigt die `zusammenfassung` unverändert und fragt, ob ein neues Audit gewünscht ist. Ein Nein beendet den Skill; ein Ja führt zu Schritt 4.
- **Läuft** (`laeuft` ist `true`): Der Skill nennt die Kennung aus `audit.kennung` und bietet an, das Ende abzuwarten (Schritt 7). Einen neuen Vorschlag gibt es nicht, solange es läuft.
- **Sonst** (kein Audit, `abgebrochen`, `obergrenze`, `unvollständig`): weiter mit Schritt 4; ob sich ein unfertiges Audit fortsetzen lässt, sagt der Vorschlag.

Mit einem Argument (etwa `/audit neu`) entfällt dieser Schritt.

### 4. Vorschlag holen

```bash
node .claude/kit/audit.mjs propose > <tmpdir>/audit-vorschlag.json
```

`<tmpdir>` ist die Ausgabe von `printenv TMPDIR`; der Pfad steht wörtlich im Befehl (Regel `R-board-text-via-file`). Bleibt `printenv TMPDIR` leer, gilt die Ausgabe von `mktemp -d`, einmal je Sitzung, als `<tmpdir>`; nur dieses Verzeichnis löscht die Sitzung am Ende mit `rm -rf <tmpdir>`. Der Vorschlag lässt eine gemessene, nur lesende Sitzung die Bereiche benennen und braucht einige Minuten: Der Aufruf läuft im Vordergrund mit einem ausdrücklich gesetzten Zeitrahmen von mindestens 10 Minuten. Im Projekt entsteht dabei keine Datei. Endet er mit Exit 1, nennt der Skill den Fehler von der Fehlerausgabe in Alltagssprache und endet; ist ein Modell ohne Preis der Grund, nennt er das Modell.

Gelesen wird die Datei mit dem Werkzeug zum Lesen. Drei Formen:

- **Ein Audit läuft** (`laeuft` ist `true`): `hinweis` zeigen, das Abwarten anbieten (Schritt 7), sonst enden.
- **Fortsetzen** (`fortsetzen` ist `true`): Ein unfertiges Audit auf demselben Stand lässt sich fortsetzen. Der Skill zeigt `text` (Erhaltenes, was zu lesen bleibt, bisherige Kosten, restlicher Rahmen und Obergrenze für den Rest), dazu die Paare aus `zuLesen` mit Bereich und Blickwinkel und `hinweis`. Gefragt wird nur nach dem Ja und der Obergrenze; Bereiche und Blickwinkel bleiben die des Audits.
- **Neuer Vorschlag**: Der Skill zeigt ihn wie in Schritt 5. Trägt er `abgeschlossen`, steht dessen `text` zuerst: Ein altes, unfertiges Audit galt für einen anderen Stand und ist abgeschlossen.

### 5. Vorschlag zeigen

Der Teil für den Menschen nennt, aus den Feldern des Vorschlags:

1. **Bereiche** (`bereiche`): je Bereich die Nummer, der Name in Alltagssprache und `groesseKb`, darüber die Zahl `anzahlBereiche` und die Gesamtgröße `groesseKb`. Kein Bereich ist größer als `grenzeKb`.
2. **Blickwinkel** (`blickwinkel`): Sicherheit, Wartbarkeit und Testabdeckung.
3. **Rahmen und Obergrenze**: geschätzter Rahmen `rahmenUsd` und Obergrenze `obergrenzeUsd`, beide in US-Dollar, die geschätzte Dauer `dauerMin` als Angabe daneben. Ist die Obergrenze erreicht, endet das Audit mit dem, was gelesen ist, und nennt die nicht gelesenen Bereiche.
4. **Gegenlesen**: Modell und Anbieter aus `gegenlesen.modell` und `gegenlesen.anbieter` und der Satz `gegenlesen.weitergabe` wörtlich; trägt `gegenlesen.grund` einen Wert, steht er dabei. Geht der Ausschnitt an einen anderen Anbieter, sagt der Satz das, und das Ja deckt diese Weitergabe.
5. **Nicht gelesen** (`nichtGelesen`): je Datei Pfad und Grund; ist die Liste leer, entfällt der Punkt.
6. **Stand**: der Satz `hinweis` wörtlich — nicht festgeschriebene Änderungen gehören nicht zum Audit.
7. **Bisherige Kosten** (`kostenBisherUsd`, in US-Dollar): was der Vorschlag gekostet hat; mit `kostenBisherGeschaetzt` als Schätzung gekennzeichnet.

Ein gefundenes Messergebnis der Tests (`messergebnis`) nennt der Skill in einem Satz: Die Testabdeckung liest es mit. Unter `### Einzelheiten für den Support` stehen `commit`, `modell`, `sitzungen` und, wenn vorhanden, `korrekturen` des Schnitts.

### 6. Auswahl und Ja

Der Skill fragt in einer Nachricht:

- **Bereiche:** alle oder einzelne, nach Nummer oder Name.
- **Blickwinkel:** einer, zwei oder alle drei.
- **Obergrenze:** die vorgeschlagene oder ein anderer Betrag in US-Dollar; beim Fortsetzen muss er über den bisherigen Kosten liegen.
- **Ja:** Rahmen, Obergrenze und, beim Gegenlesen durch einen anderen Anbieter, die Weitergabe.

**Ohne Ja geschieht nichts.** Ein Nein beendet das Audit; entstanden sind nur die Kosten des Vorschlags, und der Skill nennt sie. Eine Antwort ohne Ja, etwa nur eine geänderte Auswahl, ist kein Ja: Der Skill zeigt die Auswahl noch einmal und fragt erneut. Ein Bereich oder Blickwinkel, den der Vorschlag nicht kennt, wird nicht geraten, sondern nachgefragt.

### 7. Starten und abwarten

Nach dem Ja schreibt der Skill die Auswahl nach der Transportregel (Regel `R-board-text-via-file`) per Shell in `<tmpdir>/audit-auswahl.json`, mit `cat >` und dem Pfad wörtlich:

- neu: `{ "bereiche": ["<Name>", …], "blickwinkel": ["sicherheit", "wartbarkeit", "testabdeckung"], "obergrenzeUsd": <Betrag> }` — die Blickwinkel mit diesen Schlüsseln;
- fortsetzen: `{ "obergrenzeUsd": <Betrag> }`.

Dann fügt er Vorschlag und Auswahl zu `<tmpdir>/audit-plan.json` zusammen, ohne den Vorschlag abzuschreiben:

```bash
node -e "const f=require('fs');const [v,a,p]=process.argv.slice(1);f.writeFileSync(p,JSON.stringify({vorschlag:JSON.parse(f.readFileSync(v,'utf-8')),auswahl:JSON.parse(f.readFileSync(a,'utf-8'))}))" <tmpdir>/audit-vorschlag.json <tmpdir>/audit-auswahl.json <tmpdir>/audit-plan.json
```

Neu startet:

```bash
node .claude/kit/audit.mjs start --plan <tmpdir>/audit-plan.json
```

Fortsetzen, mit der `kennung` aus dem Vorschlag:

```bash
node .claude/kit/audit.mjs resume <kennung> --plan <tmpdir>/audit-plan.json
```

Beide geben die Kennung als JSON aus (`{ "kennung": … }`) und lösen den Lauf ab; er läuft weiter, auch wenn das Gespräch endet. Exit 1 heißt, das Audit hat nicht begonnen: Der Skill nennt den Grund von der Fehlerausgabe, etwa einen inzwischen anderen Stand des Projekts, und endet. Ein neuer Aufruf von `/audit` macht dann einen neuen Vorschlag.

Danach startet der Skill `node .claude/kit/audit.mjs wait <kennung>` im Hintergrund (Bash mit `run_in_background`) und sagt dem Menschen in Alltagssprache: Das Audit läuft, er muss nicht dabeibleiben, die Meldung erscheint hier, sobald es fertig ist, und die App zeigt den Fortschritt mit den bisherigen Kosten und einen Knopf zum Abbrechen. Endet das Gespräch vorher, zeigt der nächste Aufruf von `/audit` das Ergebnis.

```bash
node .claude/kit/audit.mjs wait <kennung>
```

### 8. Ergebnis melden

Endet `wait` mit Exit 0, gibt es `kennung`, `zustand` und `zusammenfassung` aus. Der Skill zeigt die `zusammenfassung` unverändert: Sie nennt die Funde je Schwere und Bereich, die nicht bestätigten, was nicht oder nur teilweise gelesen ist, die tatsächlichen Kosten, den Ort der Fundliste unter `.claude/audit/<kennung>/` und dass sie nicht weitergegeben wird. Bei `zustand` `obergrenze`, `abgebrochen` oder `unvollständig` sagt der Skill zusätzlich, dass ein neuer Aufruf von `/audit` auf demselben Stand das Fortsetzen anbietet.

Endet `wait` mit Exit 1, lebt der Lauf nicht mehr, ohne abgeschlossen zu haben: Das ist ein Fehlschlag. Der Skill meldet ihn als solchen, nennt unter `### Einzelheiten für den Support` das Startprotokoll `.claude/audit/<kennung>/start.log` und dass ein neuer Aufruf von `/audit` das Fortsetzen anbietet.

Abbrechen darf nur der Mensch, in der App oder mit `node .claude/kit/audit.mjs abort <kennung>`; der Skill bricht nie von sich aus ab.

## Stop-Punkte

- **Keine Karte, keine Idee:** Der Skill legt am Board nichts an, schreibt keinen Kommentar und setzt kein Label, auch nicht aus einem Fund. Was aus der Fundliste folgt, entscheidet der Mensch.
- **Keine Änderung am System:** Der Skill ändert keine Datei des Projekts und führt nichts aus ihm aus; Vorschlag, Auswahl und Plan liegen außerhalb des Projekts, Fundliste und Zusammenfassung legt das Audit selbst unter `.claude/audit/<kennung>/` ab.
- **Kein Wert eines Zugangsschlüssels in der Meldung:** Nennt ein Fund einen Zugangsschlüssel oder ein Kennwort, nennt die Meldung nur die Stelle, nie den Wert — auch nicht aus einer Datei des Systems, die der Skill zur Erklärung zitieren möchte.
- **Kein Start ohne Ja** und keiner ohne Aufsicht.
