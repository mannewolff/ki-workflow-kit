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

### 1. Tor fragen

Erster Schritt, vor allem anderen, ist das Tor. Exit 3 heißt Community: Der Skill gibt die Ausgabe des Tors unverändert weiter und endet; es entsteht keine Datei, und kein weiterer Befehl läuft. Exit 0 heißt weiter.

```bash
node .claude/kit/board.mjs edition gate architecture
```

**Pro.** Unbeaufsichtigt (gesetztes `KIT_AGENT_MODEL`) endet der Skill mit einem Satz, ohne etwas zu schreiben: Das Architektur-Gespräch braucht einen Menschen, der bestätigt und antwortet. Keine Datei, kein Commit, kein Eintrag am Board.

### 2. Gespräch führen und ablegen

Der Skill liest `.claude/skills/architecture/conversation.md` und fährt die Schritte 2 bis 6, wie sie dort stehen.

## Stop-Punkte

- **Pro.** Unbeaufsichtigt: nichts schreiben, nichts committen.
- Das Architekturdokument schreiben oder ändern: nie ohne das Ja des Menschen zum gezeigten Text.
- Einen gelesenen, nicht bestätigten Eintrag als bestätigt ausgeben: nie — er endet mit `(offen)`.
- Masken oder Design ins Dokument aufnehmen: nie.
- Pushen: nie.
