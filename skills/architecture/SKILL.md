---
name: architecture
description: Talks the architecture of the project through with the human until platform, building blocks, data storage, external interfaces and guiding decisions with their rationale stand; in a running project it first describes what is built and has it confirmed. After the human's yes it writes CLAUDE-architecture.md into the project directory with its own commit. Use this skill when the user invokes /architecture or wants to write down the architecture of the project.
user-invocable: true
---
<!-- SPDX-License-Identifier: MIT -->

# Architecture

Kapitel interaktiv: big-picture
Kapitel unbeaufsichtigt: big-picture

Vor dem ersten Schritt liest die Sitzung den Kern `.claude/CLAUDE-workflow.md` und genau die Kapitel ihrer Zeile unter `.claude/workflow/<name>.md`, unbeaufsichtigt (gesetztes `KIT_AGENT_MODEL`) die der zweiten, sonst die der ersten. Die erste Ausgabe ist die Zeile `Geladen: Kern, big-picture`.

Das Architektur-Gespräch ist das zweite der beiden Gespräche zum Projektstart: Aus ihm entsteht das Architekturdokument `CLAUDE-architecture.md`, das Bild des Aufbaus, das jede Planung danach liest (Regel `R-big-picture`). Es läuft im Projekt, denn es liest den Bestand. Das Dokument nennt Plattform, Bausteine, Datenhaltung, Schnittstellen nach außen und Leitentscheidungen; Masken und Design stehen nicht darin.

## Ablauf

### 1. Einstieg

Unbeaufsichtigt (gesetztes `KIT_AGENT_MODEL`) endet der Skill mit einem Satz, ohne etwas zu schreiben: Das Architektur-Gespräch braucht einen Menschen, der bestätigt und antwortet. Keine Datei, kein Commit, kein Eintrag am Board.

### 2. Grobspezifikation lesen

```bash
node .claude/kit/board.mjs overview
```

- **Grobspezifikation vorhanden** (`grobspezifikation.vorhanden` ist wahr): Der Skill liest `CLAUDE-project.md` und nennt in einem Satz, worauf er sich stützt — welche Punkte der Muss-Liste und welche Nicht-Ziele den Aufbau prägen.
- **Grobspezifikation fehlt**: Der Skill zeigt die Hinweiszeile aus dem Feld `zeile` der Ausgabe, unverändert, und beginnt trotzdem. Das Gespräch hält dafür nicht an.
- **Architekturdokument vorhanden** (`architektur.vorhanden` ist wahr): Der Skill liest `CLAUDE-architecture.md`; das Gespräch prüft dann, was davon heute noch gilt, und ändert die Datei nur nach Schritt 5.

### 3. Bestand beschreiben und bestätigen lassen

Wurde im Projekt schon gebaut — es gibt Code, Konfiguration oder Commits über die Einrichtung des Kits hinaus —, beschreibt der Skill **zuerst den gebauten Aufbau aus dem Bestand**, bevor er eine Frage stellt: Er liest Verzeichnisaufbau, Build- und Paketdateien, Konfiguration, Datenbankschemata und Migrationen und die Stellen, an denen das Projekt nach außen spricht. Daraus legt er dem Menschen je Abschnitt die Einträge vor, die er gelesen hat, jeden mit der Fundstelle, und bittet um Bestätigung: Stimmt das, fehlt etwas, ist etwas überholt?

- Was der Mensch bestätigt, steht im Dokument als bestätigt.
- Was der Mensch korrigiert, steht im Dokument in seiner Fassung.
- Was nur aus dem Bestand gelesen und vom Menschen **nicht bestätigt** ist, steht im Dokument trotzdem, und der Eintrag endet mit `(offen)` — im englischen Dokument `(open)`. Der Skill erfindet keine Bestätigung und lässt keinen gelesenen Eintrag still weg.

In einem neuen Projekt ohne Bestand entfällt dieser Schritt, und das Gespräch beginnt mit Schritt 4.

### 4. Gespräch führen

Der Skill fragt nach, bis jeder der fünf Abschnitte steht:

1. **Plattform** — Sprache, Laufzeit, Betriebsort.
2. **Bausteine** — die großen Teile des Systems und wer mit wem spricht.
3. **Datenhaltung** — wo welche Daten liegen und wem sie gehören.
4. **Schnittstellen nach außen** — was das Projekt anbietet und was es nutzt.
5. **Leitentscheidungen** — die Entscheidungen, an die sich jede Planung hält. Jede Leitentscheidung trägt eine eigene Zeile `Begründung:` — im englischen Dokument `Rationale:`. Eine Leitentscheidung ohne Grund fragt der Skill nach, bis der Grund steht, oder sie bleibt mit `(offen)` gekennzeichnet.

Bleibt eine Antwort vage, fragt der Skill nach; „das sehen wir später" lässt er für keinen der fünf Abschnitte stehen. Masken, Seitenaufbau, Farben und Design gehören nicht ins Dokument: Kommen sie zur Sprache, sagt der Skill das und lässt sie draußen. Ein Widerspruch zur Grobspezifikation wird genannt, mit der Stelle; entscheiden tut der Mensch.

### 5. Architekturdokument ablegen

Am Ende steht das Architekturdokument als ein Block in genau diesen fünf Abschnitten in dieser Reihenfolge — die Überschriften in der Sprache des Gesprächs:

| Deutsch | Englisch |
|---------|----------|
| `## Plattform` | `## Platform` |
| `## Bausteine` | `## Building blocks` |
| `## Datenhaltung` | `## Data storage` |
| `## Schnittstellen nach außen` | `## External interfaces` |
| `## Leitentscheidungen` | `## Guiding decisions` |

Kein weiterer Abschnitt, kein Abschnitt zu Masken oder Design. Der Skill schreibt das Dokument erst nach dem Ja des Menschen zu genau diesem Text als `CLAUDE-architecture.md` ins Projektverzeichnis, neben die `CLAUDE.md` des Projekts, nie unter `.claude/`.

- **Neue Datei.** Nach dem Ja schreibt der Skill die Datei.
- **Vorhandene `CLAUDE-architecture.md`.** Der Skill zeigt dem Menschen die Änderung gegenüber der liegenden Fassung und überschreibt die Datei erst nach dem Ja zu genau dieser Änderung. Ohne Ja bleibt die Datei, wie sie ist.

Danach committet der Skill die Datei als eigenen Commit, getrennt von jeder anderen Arbeit, mit einem grünen `node .claude/kit/checks.mjs run` auf dem Stand davor (Regel `R-git-workflow`). Gepusht wird nicht.

### 6. Ende

Der Skill nennt den Commit, die Zahl der Einträge mit `(offen)` und den nächsten Schritt: eine Anforderung mit `/requirement`, deren Planung das Architekturdokument von nun an liest.

## Stop-Punkte

- Unbeaufsichtigt: nichts schreiben, nichts committen.
- Das Architekturdokument schreiben oder ändern: nie ohne das Ja des Menschen zum gezeigten Text.
- Einen gelesenen, nicht bestätigten Eintrag als bestätigt ausgeben: nie — er endet mit `(offen)`.
- Masken oder Design ins Dokument aufnehmen: nie.
- Pushen: nie.
