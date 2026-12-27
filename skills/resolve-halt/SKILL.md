---
name: resolve-halt
description: Talks through a halt of the automatic run with the human when none of the offered choices fits or more explanation is wanted: reads the card, the halt with its measurement and the recommendation, discusses them in everyday language and ends with a kit-entscheidung block that the app shows as a proposal. Writes nothing to the card and sets no label; only the human's click decides. Use this skill when the user invokes /resolve-halt or wants to discuss a question at which an automatic run has stopped.
user-invocable: true
---
<!-- SPDX-License-Identifier: MIT -->

# Resolve Halt

Kapitel interaktiv: runner
Kapitel unbeaufsichtigt: runner, remote-operation

Vor dem ersten Schritt liest die Sitzung den Kern `.claude/CLAUDE-workflow.md` und genau die Kapitel ihrer Zeile unter `.claude/workflow/<name>.md`, unbeaufsichtigt (gesetztes `KIT_AGENT_MODEL`) die der zweiten, sonst die der ersten. Die erste Ausgabe ist die Zeile `Geladen: Kern, runner`, unbeaufsichtigt `Geladen: Kern, runner, remote-operation`.

Hat ein automatischer Durchlauf an einer Frage angehalten und passt keine der angebotenen Möglichkeiten, oder will der Mensch erst mehr wissen, bespricht dieser Skill den Halt mit ihm. Er kennt Karte, Halt, Messung und Empfehlung von Beginn an, niemand muss etwas zusammensuchen. Am Ende steht ein Block `kit-entscheidung`, den die App als Vorschlag mit einer Schaltfläche zeigt.

Der Skill entscheidet nichts und schreibt nichts: Erst der Klick des Menschen in der App ruft `app decide` auf und bringt die Entscheidung an die Karte. Nur im Board-Dialog ruft der Skill `app decide` selbst, mit der Entscheidung, die der Mensch an der Karte gegeben hat (Abschnitt „Board-Dialog“).

## Ablauf

### 1. Einstieg

Erster Schritt, vor allem anderen: **Unbeaufsichtigt** (gesetztes, nicht leeres `KIT_AGENT_MODEL`) beginnt der Skill nicht und meldet das — niemand kann antworten, und entscheiden kann nur der Mensch. Ausgenommen ist die Betriebsart Board-Dialog (`KIT_DIALOG=board`): Dort spricht der Mensch über die Karte, und der Skill folgt dem Abschnitt „Board-Dialog“.

`/resolve-halt #N` nimmt genau eine Karte: Aufgabe, Anforderung oder Umsetzungsplan, je nachdem, wo der Durchlauf angehalten hat. Ohne Nummer fragt der Skill nach ihr und tut sonst nichts.

### 2. Karte und Halt lesen

```bash
node .claude/kit/board.mjs issue get <N>
```

Die Ausgabe trägt Body, Labels und Kommentare. Maßgeblich ist der jüngste Kommentar, der den Halt trägt: mit den Zeilen `Frage:`, den nummerierten Möglichkeiten und `Empfehlung:` oder `Keine Empfehlung:` samt dem technischen Teil unter `### Einzelheiten für den Support`, bei einem älteren Halt ohne diese Form der jüngste Kommentar mit dem Satz `Daraus soll per /requirement eine fachliche Anforderung entstehen.` oder unter `## Kette angehalten`.

Trägt die Karte weder `kit:clarify` noch einen solchen Kommentar, meldet der Skill, dass an dieser Karte kein Halt zu besprechen ist, und endet. Hat ein Halt mehrere Fragen, gelten die Fragen als entschieden, zu denen schon ein Kommentar `## Halt entschieden: Frage <n>` steht; die übrigen sind offen.

Dateien und Messwerte, die der technische Teil nennt, liest der Skill selbst nach, wo es dem Gespräch dient. Der Mensch öffnet dafür keine Datei.

### 3. Besprechen

Der Skill beginnt mit dem Stand in eigenen Worten: worum es geht, die Frage, die Möglichkeiten mit ihrer Folge und die Empfehlung mit ihrem Grund. Gibt es keine Empfehlung, sagt er in einem Satz, warum; er erfindet keine.

Danach folgt er dem Menschen: Er erklärt, rechnet nach, wägt ab und entwickelt mit ihm auch eine Antwort, die unter den Möglichkeiten nicht steht. Eine Empfehlung darf er geben, sie bleibt ein Vorschlag.

Für Aufbau und Wortwahl gilt Regel `R-po-messages`: Mit dem Menschen spricht der Skill in Alltagssprache, Maßstab ist das Feld `begriffe` aus `node .claude/kit/board.mjs names`. Fragt der Mensch selbst nach der technischen Begründung, erklärt der Skill sie.

Hat der Halt mehrere offene Fragen, bespricht der Skill sie der Reihe nach, jede für sich.

### 4. Mit dem Block `kit-entscheidung` enden

Hat der Mensch gesagt, wie er die Frage entscheiden will, nennt der Skill die Entscheidung ausgeschrieben und endet seine Antwort mit einem maschinenlesbaren Codeblock der Sprache `json` mit der Kennung `kit-entscheidung`:

````markdown
```json kit-entscheidung
{ "karte": 2065, "frage": 1, "wahl": 2, "text": "…" }
```
````

- `karte`: die Nummer der Karte des Halts.
- `frage`: die Nummer der Frage im Halt; ein Halt mit einer einzigen Frage trägt `1`.
- `wahl`: die Nummer der gewählten Möglichkeit. Bei einer eigenen Antwort entfällt das Feld.
- `text`: die Entscheidung in Alltagssprache und in der Sprache des Projekts, so ausgeschrieben, dass sie ohne das Gespräch verständlich an der Karte stehen kann.
- `art`: nur mit dem Wert `"anforderung"`, wenn aus dem Halt eine fachliche Anforderung werden soll. Die Aufgabe bleibt dann angehalten, bis die Anforderung entschieden ist; `/requirement #<id>` startet die App, nicht der Skill.

```json kit-entscheidung
{ "karte": 2065, "frage": 1, "text": "Aus dem Halt wird eine fachliche Anforderung, weil die Grenze neu festgelegt werden muss.", "art": "anforderung" }
```

Je Antwort steht höchstens ein Block, und er entscheidet genau eine Frage. Bleibt danach eine weitere Frage offen, folgt sie im nächsten Zug des Gesprächs.

Ein Block entsteht nur aus dem, was der Mensch gesagt hat. Seine eigene Empfehlung bringt der Skill nicht als Block, solange der Mensch sich nicht zu ihr bekannt hat. Der Block ist Darstellung: Er entscheidet nichts, die Karte bleibt bis zum Klick, wie sie ist.

Verlässt der Mensch das Gespräch ohne Entscheidung, steht kein Block am Ende, und der Halt bleibt bestehen.

## Board-Dialog

**Pro.** Mit `KIT_DIALOG=board` (Regel `R-board-dialog-mode`) gibt es keine Sitzung, an deren Ende ein Block auf den Klick des Menschen wartet: Das Gespräch läuft als Faden `## Gespräch` an der Karte (Regel `R-board-conversation`), und die Schritte 2 und 3 lesen und antworten dort. Ohne die Variable gilt der Ablauf oben unverändert.

Statt mit dem Block `kit-entscheidung` zu enden, schreibt der Skill die Entscheidung selbst an die Karte, mit denselben Angaben, die der Block trüge. `app decide` schreibt dabei unter der Anmeldung des Kits, nicht unter der des Menschen (Regel `R-board-dialog-mode`). Bei einer gewählten Möglichkeit:

```bash
node .claude/kit/board.mjs app decide <N> --question <n> --choice <n>
```

Bei einer eigenen Antwort steht `text` als `<tmpdir>/<N>-entscheidung.md` nach der Transportregel (Regel `R-board-text-via-file`):

```bash
node .claude/kit/board.mjs app decide <N> --question <n> --text-file <tmpdir>/<N>-entscheidung.md
```

Soll aus dem Halt eine fachliche Anforderung werden (`art: "anforderung"`), trägt der Aufruf zusätzlich `--kind requirement`. Je Aufruf entscheidet er genau eine Frage; eine weitere offene Frage folgt in einem späteren Zug des Gesprächs.

Die Entscheidung entsteht nur aus dem, was der Mensch in seinem eigenen Zug als seine Entscheidung gesagt hat (Regel `R-only-human-decides`). Eine Empfehlung des Skills, der der Mensch nicht ausdrücklich zugestimmt hat, ruft `app decide` nicht auf; ohne Entscheidung schreibt der Skill seinen Zug ins Gespräch, und der Halt bleibt bestehen.

## Stop-Punkte

- Nichts an die Karte schreiben — weder Kommentar noch Body, auch nicht über `issue comment`, `issue update` oder `issue stop-question`. Im Board-Dialog ausgenommen: der eigene Zug im Gespräch und `app decide`.
- Kein Label setzen oder abnehmen — weder `kit:clarify` noch das Label, das einen Durchlauf fortsetzt.
- Keine Bewegung der Karte auf dem Board und keine Freigabe.
- `app decide` nie aufrufen — das tut allein der Klick des Menschen in der App. Ausgenommen ist der Board-Dialog, dort mit der Entscheidung des Menschen aus seinem Zug.
- `/requirement` nicht selbst starten — daraus wird `art: "anforderung"` im Block.
- Keinen Durchlauf starten oder fortsetzen und keine Datei im Projekt ändern.
- **Pro.** Unbeaufsichtigt (`KIT_AGENT_MODEL` gesetzt) ohne `KIT_DIALOG=board`: nicht beginnen.
