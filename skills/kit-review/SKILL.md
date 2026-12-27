---
name: kit-review
description: Starts a review by an Opus subagent in a fresh session without implementation context. Use this skill when the user invokes /kit-review or starts step 6 of the process (code review by a second model).
user-invocable: true
---
<!-- SPDX-License-Identifier: MIT -->

# Review

Kapitel interaktiv: implementation
Kapitel unbeaufsichtigt: implementation

Vor dem ersten Schritt liest die Sitzung den Kern `.claude/CLAUDE-workflow.md` und genau die Kapitel ihrer Zeile unter `.claude/workflow/<name>.md`, unbeaufsichtigt (gesetztes `KIT_AGENT_MODEL`) die der zweiten, sonst die der ersten. Die erste Ausgabe ist die Zeile `Geladen: Kern, implementation`.

Startet Schritt 6 des 8-Schritt-Prozesses: Code-Review durch ein zweites Modell in frischer Session, ohne Kenntnis der Implementierungs-Session.

## Vorbedingung

Die Konfiguration liegt in `.claude/workflow.config.json` (im Repository, gilt fuer alle) und wird optional durch `.claude/workflow.config.local.json` ergaenzt (nicht im Repository, nur persoenliche Felder: `reviewModel`, `reviewCommand`, `reviewScope`, `triggers`, Token-Pfade). Issue #207.

`reviewModel`, `reviewCommand` und `reviewScope` sind die klassischen persönlichen Felder: Wer lieber mit einem anderen Modell, mit einer fremden CLI oder immer über den vollen Quelltext reviewt, setzt das in `.claude/workflow.config.local.json` — ohne das Team zu beeinflussen.

Die relevanten Felder:

- `reviewScope`: `"diff"` (nur git diff seit letztem Push) oder `"full"` (gesamter Quelltext)
- `reviewModel`: Modell-ID für den Reviewer-Subagent (Default: die Modellvorgabe des Kits, heute `claude-opus-5-6`)
- `reviewCommand`: Kommandozeile einer fremden CLI (z. B. `codex exec --model gpt-5`), die den Review-Prompt über stdin bekommt
- `mainBranch`: Basis-Branch für den Diff (Default: `main`)

**`reviewModel` und `reviewCommand` sind ein Paar: genau eines von beiden ist gesetzt** (Issue #432). Sie beschreiben dieselbe Rolle auf zwei Wegen — ein Claude-Subagent oder ein fremdes Werkzeug —, und der Skill startet je nach gesetztem Feld den einen oder den anderen (Schritt 2).

Zwei Lagen entstehen zur Laufzeit trotzdem:

- **Fehlen beide Felder**, gilt der Default `reviewModel: "claude-opus-5-6"`, die Modellvorgabe des Kits — mit Hinweis. Das Update nimmt eine frühere Vorgabe wie `claude-opus-4-8` aus der Datei, damit die neuere gilt. Configs aus der Zeit vor dem Paar kennen keines von beiden, und `/kit-review` darf für sie nicht brechen.
- **Sind beide gesetzt**, bricht `/kit-review` mit Verweis auf die Oder-Regel ab, statt still eines zu bevorzugen. Der Installer lässt diese Lage nicht zu (Issue #433), ein Handedit an der Config schon — und welches der beiden dann gemeint war, weiß nur der Mensch.

Fehlt `reviewScope`, nutze `"diff"` als Default und weise darauf hin.

**Feste Zeilen.** Überschriften, Marker, Review- und Einarbeitungs-Köpfe und Fundblock-Zeilen, die dieser Skill in Dokumente, Kommentare oder Markerzeilen schreibt, stehen hier deutsch. Vor dem ersten Schreiben `node .claude/kit/board.mjs names` aufrufen: Das Feld `lines` nennt je deutscher Zeile die Fassung der Projektsprache, und der Skill schreibt die ausgegebene Fassung. Eine Zeile mit veränderlichem Rest (`## Einarbeitung, Runde 2`) steht dort mit ihrem festen Anfang, eine Überschrift mit `## ` davor gilt auf jeder Ebene, und was `names` nicht nennt, bleibt, wie es hier steht.

## Ablauf

### 1. Review-Material zusammenstellen

Das Material geht in eine Datei außerhalb des Projektverzeichnisses:

```bash
printenv TMPDIR
```

Bleibt `printenv TMPDIR` leer, gilt die Ausgabe von `mktemp -d`, einmal je Sitzung, als `<tmpdir>`; nur dieses Verzeichnis löscht die Sitzung am Ende mit `rm -rf <tmpdir>`. Scheitert ein Board-Aufruf, bleibt es stehen. Der Pfad steht in jedem Aufruf wörtlich.

**Bei `reviewScope: "diff"`:**
```bash
git diff origin/<mainBranch>...HEAD > <tmpdir>/review-material.txt
```
`<mainBranch>` ist der Wert aus der Config (Default: `main`). Der Basis-Commit `<basis>` ist `origin/<mainBranch>`. Falls kein Remote-Commit existiert, ist `<basis>` stattdessen `HEAD~1` (letzter Commit), und das Material entsteht so:
```bash
git diff HEAD~1 HEAD > <tmpdir>/review-material.txt
```

**Bei `reviewScope: "full"`:**
Alle relevanten Quelltext-Dateien (keine Build-Artefakte, keine `node_modules`, keine `.git`-Inhalte) nacheinander in `<tmpdir>/review-material.txt`, jede mit einer Kopfzeile `=== <pfad> ===` davor.

### 2. Reviewer starten

Den Prüfauftrag montiert das Kit aus den Rollen `kit/rollen/code-review.md`, `kit/rollen/sicherheit.md` und `kit/rollen/auftragstreue.md`, der Artenliste (`node .claude/kit/board.mjs issue-review kinds`) und dem Material aus Schritt 1; die Session schreibt keinen Prompt und füllt nichts selbst ein. Die Karten der Auftragstreue ermittelt `--cards-from` aus den Commits von `<basis>` bis `HEAD`, samt ihrem Abschnitt `## Akzeptanzkriterium` (Plan #2581, E12):

```bash
node .claude/kit/board.mjs issue-review review-brief --role code-review --role sicherheit --role auftragstreue --material-file <tmpdir>/review-material.txt --cards-from <basis> --open-cards <plan>[,<plan>…] --file <tmpdir>/review-auftrag.md
```

**Offene Karten derselben Pläne.** `--open-cards` nennt die Pläne der gelesenen Karten — die Nummern aus ihren Zeilen `Plan: Issue #N`, durch Komma getrennt; die Karten sind die der Commits von `<basis>` bis `HEAD`. Das Kit gibt dem Auftrag dann je offener Karte dieser Pläne (Backlog, Ready, In progress) Nummer, Titel und Aufgabe mit. Baut eine davon einen Fund WICHTIG des Code-Reviews oder der Auftragstreue ausdrücklich laut ihrer Aufgabe, schreibt der Prüfer unter den Fund `Baut: #N`. Trägt keine gelesene Karte eine Zeile `Plan:`, entfällt die Option.

`<basis>` ist der Basis-Commit aus Schritt 1: `origin/<mainBranch>`, ohne Remote-Commit `HEAD~1`. Material und Karten gehen so vom selben Stand aus; ein Remote-Anker, den es nicht gibt, endete mit `commit-unbekannt` (Issue #2722).

Eingebettete Blobs im Material (Base64-Literale ab 1000 Zeichen) kürzt das Kit selbst und meldet ihre Zahl als `blobsGekuerzt`; ihre Quellen stehen, sofern geändert, selbst im Diff. Gekürzt wird nur ein Blob, dessen Inhalt als versionierte Datei im Projekt liegt, oder einer in einer entfernten Zeile; jeder andere bleibt stehen und zählt als `blobsErhalten` (Issue #2083). Der Platzhalter nennt Länge, SHA-256 des Inhalts und den Quellpfad (Issue #2127).

Alle drei Teile stehen in derselben Datei, jeder hinter `--- ROLLE <name> ---`, und derselbe Prüfer liest sie in einem Lauf. Die Antwort von `review-brief` nennt `karten`, `ohneKriterium` und `ohneKarte`; Schritt 3 braucht sie. Der Sicherheitsteil steht nur in der Rolle `sicherheit`; die Prüfung vor jedem `push main` nutzt ihn allein (`/push-main`, Schritt 5).

Welcher der beiden Wege gilt, entscheidet das gesetzte Feld aus der Vorbedingung:

**Bei gesetztem `reviewModel` — Subagent über das Agent-Tool** mit `subagent_type: kit-pruefer` und dem Modell aus `reviewModel` (Opus-Pin), in frischer Session ohne Implementierungs-Kontext. Der Auftrag lautet nur `Lies <tmpdir>/review-auftrag.md`, mit wörtlichem Pfad. Der Agent darf nur lesen, seine Abschlussnachricht ist der Befund.

**Bei gesetztem `reviewCommand` — das Kit startet das konfigurierte Kommando** an seiner Lesegrenze (`reviewReadLimit`), den Auftrag über stdin, die Antwort von stdout in die Ausgabedatei:

```bash
node .claude/kit/board.mjs issue-review start --code-review --brief <tmpdir>/review-auftrag.md --output <tmpdir>/review-antwort.md
```

Das Agent-Tool kommt hier nicht zum Einsatz: Es kennt nur Claude-Modelle, und ein `reviewCommand` durch dieses Werkzeug zu reichen wäre ein stiller Ausfall.

**Ausfallpfad: Endet `review-brief` oder `start` mit Exit ungleich 0, bricht `/kit-review` ab** — mit sichtbarer Fehlermeldung einschließlich des Fehlers aus der Ausgabe, bei `start` samt stderr-Ausschnitt. Das Issue wechselt dabei **nicht** nach In review, und es entsteht **kein Board-Kommentar**. Ein Review, der nicht lief, darf keine Spur hinterlassen, die wie eine Prüfung aussieht: Ein Kommentar unter „Code-Review (Schritt 6)" ohne Befunde liest sich wie ein sauberer Durchlauf, und ein Issue in *In review* behauptet, die Prüfung sei erledigt. Beides wäre schlechter als der sichtbare Abbruch.

**Nicht erlaubtes Prüfprogramm.** Antwortet `start` mit `nicht-erlaubt`, gibt die Sitzung `grund` wörtlich aus, ruft `reviewer confirm` nicht selbst auf und startet das Programm nicht auf anderem Weg: Erlauben kann nur der Mensch. Auch hier gilt der Ausfallpfad: `/kit-review` bricht ab.

### 3. Ergebnis dokumentieren

Schreibe die Befunde als Kommentar ans aktuelle Issue:

```bash
cat  > <tmpdir>/id-review.md <<'TEIL1'
## Code-Review (Schritt 6)

<BEFUNDE>
TEIL1
```

```bash
cat >> <tmpdir>/id-review.md <<'TEIL2'
… weitere Stuecke, je hoechstens 6.000 Zeichen …
TEIL2
```

**Pro.** Dann die Form der Funde prüfen:

```bash
node .claude/kit/board.mjs pro run findings -- check --file <tmpdir>/id-review.md
```

**Auftragstreue.** Die Funde aus dem Teil `--- ROLLE auftragstreue ---` stehen im selben Kommentar unter der Zwischenüberschrift `### Auftragstreue`, in derselben Fundblock-Form wie die Funde des Code-Reviews, jeder mit der Karte, auf die er sich bezieht. Darunter nennt der Abschnitt jede Karte aus `ohneKriterium` mit dem Grund „ohne Akzeptanzkriterium, nicht geprüft“ und jede Änderung aus `ohneKarte` als „keiner Karte zugeordnet“. Von Hand entstehen keine Karten, und nichts hält an: Ein Fund KRITISCH der Auftragstreue steht im Ergebnis wie einer des Code-Reviews (Plan #2581, E13).

**Funde, die eine offene Karte baut.** Trägt ein Fund des Code-Reviews oder der Auftragstreue die Zeile `Baut: #N`, steht sie im Ergebnis unverändert unter dem Fund, damit sichtbar ist, welche Karte ihn baut. `/kit-review` legt dafür keine Karte an und schreibt keinen Vermerk `## Vermerkter Fund` an #N — Karten und Vermerke entstehen nur im selbsttätigen Code-Review vor dem Veröffentlichen.

**Pro.** Meldet die Formprüfung fehlende Angaben, fordert die Session sie beim Reviewer genau **einmal** nach und schreibt die Datei neu. Bleibt eine Angabe danach aus, trägt der betroffene Fundblock die Zeile `Angaben: unvollstaendig`. **Kein Gate:** Weder eine fehlende Angabe noch eine ausgebliebene Nachlieferung hält den Lauf auf; scheitert das Kommando selbst, steht das als eine Zeile im Kommentar. Der Kommentar geht in jedem dieser Fälle ans Board — der Ausfallpfad aus Schritt 2 bleibt davon unberührt, denn ein Review, der nicht lief, liefert nichts.

**Befunde in Community.** Die Formprüfung gibt dort allein die Zeile zu Pro aus und endet mit 0. Der Skill gibt sie unverändert aus, und der Lauf läuft weiter — eine Zeile je Schritt und Auswertung. Die Session liest die Funde selbst weiter, fordert nichts nach und schreibt sie vollständig an die Karte. Die weiteren Aufrufe derselben Auswertung in diesem Schritt entfallen; ein Schritt ist hier der ganze Durchlauf von `/kit-review`. Das Label `review:done` setzt `/kit-review` in keiner Ausgabe; es gehört zu `/issue-review`, das es setzt, wenn mindestens ein Reviewer gelaufen ist. Dasselbe gilt in Pro bei der Zeile `<Auswertung>: nicht installiert`, wenn die Datei fehlt; sie steht dort in Zeile 2 des Kommentars, unter `## Code-Review (Schritt 6)`.

Den Kommentar ans Board bringt:

```bash
node .claude/kit/board.mjs issue comment <ISSUE-NUMMER> --text-file <tmpdir>/id-review.md
```

Jeder Block ist ein **eigener** Werkzeugaufruf, und der Pfad steht woertlich — die Grenze von 6.000 Zeichen gilt je Aufruf, und eine Variable im Redirect-Ziel wird unbeaufsichtigt abgewiesen. Warum, steht in Regel `R-board-text-via-file`. **Scheitert ein Dateischritt**, wird die unvollstaendige Datei nicht uebertragen; scheitert der Board-Aufruf, meldet der Skill den Fehler mit dem Pfad der Datei und endet ohne weitere Mutation.

Falls kein Issue ermittelbar: Gib die Befunde direkt aus.

## Stop-Punkt

Nach dem Review wartet der Prozess auf den Menschen. Claude setzt das Issue auf **In review** — der Commit-Push (Schritt 7) erfolgt nur auf explizite Trigger-Phrase `push main`.
