---
name: grill
description: Grills the human about their project until a rough specification stands - purpose, audience, must list, non-goals and positioning in at most 800 words - and, after the human's yes, writes it as CLAUDE-project.md into the project directory with its own commit. Use this skill when the user invokes /grill or wants to start or realign a project with a rough specification.
user-invocable: true
---
<!-- SPDX-License-Identifier: MIT -->

# Grill

Kapitel interaktiv: big-picture
Kapitel unbeaufsichtigt: big-picture

Vor dem ersten Schritt liest die Sitzung den Kern `.claude/CLAUDE-workflow.md` und genau die Kapitel ihrer Zeile unter `.claude/workflow/<name>.md`, unbeaufsichtigt (gesetztes `KIT_AGENT_MODEL`) die der zweiten, sonst die der ersten. Die erste Ausgabe ist die Zeile `Geladen: Kern, big-picture`.

Das Grill-Gespräch ist das erste der beiden Gespräche zum Projektstart: Der Skill fragt den Menschen so lange nach, bis die Grobspezifikation steht, die jede Planung danach liest (Regel `R-big-picture`). Es gilt dem ganzen Projekt, einmal zu Beginn und wieder, wenn sich das Projekt neu ausrichtet. Das Gespräch selbst steht nicht hier, sondern genau einmal je Sprache in einer eigenen Datei neben diesem Skill. Dieser Skill ist nur der Rahmen im Projekt: Datei lesen, Gespräch führen, Ergebnis ablegen.

## Ablauf

### 1. Tor fragen

Erster Schritt, vor allem anderen, ist das Tor. Exit 3 heißt Community: Der Skill gibt die Ausgabe des Tors unverändert weiter und endet; es entsteht keine Datei, und kein weiterer Befehl läuft. Exit 0 heißt weiter.

```bash
node .claude/kit/board.mjs edition gate grill
```

**Pro.** Unbeaufsichtigt (gesetztes `KIT_AGENT_MODEL`) endet der Skill mit einem Satz, ohne etwas zu schreiben: Das Grill-Gespräch braucht einen Menschen, der antwortet. Keine Datei, kein Commit, kein Eintrag am Board.

### 2. Gesprächsdatei lesen

Der Skill liest die Gesprächsdatei in der Sprache des Menschen — der Sprache, in der er den Aufruf oder seine erste Antwort schreibt:

- deutsch: `.claude/skills/grill/conversation.de.md`
- sonst: `.claude/skills/grill/conversation.en.md`

Wechselt der Mensch im Gespräch die Sprache, folgt der Skill ihm; der Aufbau des Dokuments bleibt derselbe, nur die Überschriften stehen in der Sprache des Gesprächs (Zweck/Purpose, Zielgruppe/Audience, Muss-Liste/Must list, Nicht-Ziele/Non-goals, Abgrenzung/Positioning).

### 3. Gespräch führen

Der Skill führt das Gespräch genau so, wie die Datei es beschreibt: hart nachfragen, nichts selbst recherchieren, keinen der fünf Punkte offen lassen. Liegt im Projektverzeichnis schon eine `CLAUDE-project.md`, liest der Skill sie vorher und fragt, was davon heute noch gilt; das Projekt läuft dann schon, und das Gespräch fragt danach, was es heute sein soll.

### 4. Grobspezifikation ablegen

Am Ende steht die Grobspezifikation als ein Block, wie die Datei ihn vorgibt. Der Skill schreibt sie erst nach dem Ja des Menschen zu genau diesem Text als `CLAUDE-project.md` ins Projektverzeichnis, neben die `CLAUDE.md` des Projekts, nie unter `.claude/`.

- **Neue Datei.** Nach dem Ja schreibt der Skill die Datei.
- **Vorhandene `CLAUDE-project.md`.** Der Skill zeigt dem Menschen die Änderung gegenüber der liegenden Fassung und überschreibt die Datei erst nach dem Ja zu genau dieser Änderung. Ohne Ja bleibt die Datei, wie sie ist.

Danach committet der Skill die Datei als eigenen Commit, getrennt von jeder anderen Arbeit, mit einem grünen `node .claude/kit/checks.mjs run` auf dem Stand davor (Regel `R-git-workflow`). Gepusht wird nicht.

### 5. Ende

Der Skill nennt den Commit und den nächsten Schritt: eine Anforderung mit `/requirement`, deren Planung die Grobspezifikation von nun an liest.

## Stop-Punkte

- **Pro.** Unbeaufsichtigt: nichts schreiben, nichts committen.
- Die Grobspezifikation schreiben oder ändern: nie ohne das Ja des Menschen zum gezeigten Text.
- Selbst recherchieren: nie — alles im Dokument kommt vom Menschen.
- Pushen: nie.
