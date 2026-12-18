<!-- SPDX-License-Identifier: MIT -->

## Notfallweg (`emergency`)

`/push-main emergency` veröffentlicht, wenn der Build-Dienst ausfällt (Plan #1405, A6):
Trägt der Hauptzweig ein Ruleset, wird es für genau diesen Push ausgesetzt; trägt er kein
Ruleset, gibt es nichts auszusetzen, und der Weg pusht nach grünem Lauf ohne Aussetzen und
Wiederherstellen (Issue #3531). Am Schutz vorbei kommt nur der Inhaber des
Repositories: Aussetzen kann bei GitHub nur, wer Admin-Rechte hat — das setzt der Code-Host
durch, nicht das Kit. Die Rulesets tragen keine dauerhafte Umgehung; der Schutz fällt nur
für diesen einen Push weg.

**Nur interaktiv.** Ist `KIT_AGENT_MODEL` gesetzt, hält der Skill vor Schritt 1 an — kein
Worktree, kein Lauf, kein Push. `code protection suspend` bricht ohne Aufsicht ohnehin ab
(E8); der Halt im Skill kommt dem zuvor. Auch hier braucht es die getippte Trigger-Phrase
des Menschen.

**Vor Schritt 1: Gibt es etwas auszusetzen?** Der Skill liest

```bash
node .claude/kit/board.mjs code protection status
```

und sagt das Feld `hauptRuleset` gleich zu Beginn: Bei `aktiv` oder `ausgesetzt` setzt der
Weg das Ruleset des Hauptzweigs aus wie unten beschrieben, bei `null` (Code-Host ohne
Schutzfunktion) läuft er ebenso unverändert. Bei `fehlt` sagt er, dass der Hauptzweig kein
Ruleset trägt und er nichts aussetzen wird; dann gilt der Absatz „Ohne Ruleset auf dem
Hauptzweig“ statt der Schritte unter „Statt Schritt 7“.

**Schritte 1 bis 6 wie auf dem lokalen Weg**, auch wenn `pushCheck` den Build-Dienst
nennt: Schritt 5 ist der volle lokale Lauf der Stufe `push` mit `--retry` im
Worktree, die Ersatzprüfung für den ausgefallenen Build-Dienst. Ein roter Lauf hält an wie
dort. Ein Wackler wird ohne Frage gemeldet wie dort. Die Sicherheitsprüfung
läuft wie in Schritt 5; `kritisch` hält an, `ausfall` wird erfragt wie dort.

**Statt Schritt 7**, aus dem Worktree, in dieser Reihenfolge:

1. Der Vor-Push-Schritt aus `RELEASING.md` wie in Schritt 7, aber **kein „Trotzdem pushen?“**: Jedes Ergebnis außer Exit 0 hält ohne Push an,
   weiter mit Schritt 8. Der Notfallweg läuft nur nach grünem Lauf, ohne Ausnahme.
2. Den Schutz aussetzen:

   ```bash
   node .claude/kit/board.mjs code protection suspend --in <pfad>
   ```

   Das Kommando setzt das Ruleset des Hauptzweigs nur aus, wenn die Prüf-Zusammenfassung
   des Worktrees einen grünen Lauf der Stufe `push` für genau diesen Stand bezeugt.
   Verweigert es, endet der Lauf ohne Push mit seiner Meldung, weiter mit Schritt 8.
3. Pushen — mit demselben Kommando wie in Schritt 7, kein `--force`:

   ```bash
   node .claude/kit/worktree.mjs push --in <pfad> --to main
   ```

   `--with-human-word` hängt der Skill nur nach dem ausdrücklichen Wort des Menschen an
   (`publish-state.md`), nie als Ersatz für den grünen Lauf.

4. **Sofort** den Schutz wiederherstellen, auch nach abgewiesenem Push — gleich, wie der
   Push ausging:

   ```bash
   node .claude/kit/board.mjs code protection restore
   ```

   Scheitert `restore`, ist der Lauf ein Fehlschlag, auch wenn der Push gelang
   (E10): Der Skill meldet es so und nennt das Kommando zum Wiederholen
   (`node .claude/kit/board.mjs code protection restore`). Bis es gelingt, steht der
   Hauptzweig ungeschützt, und `code protection status` nennt das unter `fehlt`.
5. Nur wenn der Push gelang: den Nullpunkt des Integrationslaufs eintragen wie in
   Schritt 7, in der Hauptkopie, nach dem Wiederherstellen:

   ```bash
   node .claude/kit/checks.mjs integration --pushed <sha>
   ```

6. Nur wenn der Push gelang: die Meldung an die Karten, in der Hauptkopie und vor Schritt 8:

   ```bash
   node .claude/kit/board.mjs code delivery end --base <basis> --commit <sha> --way notfall --in <pfad> --outcome uebertragen --model "<Modell der Sitzung>"
   ```

**Ohne Ruleset auf dem Hauptzweig** (`hauptRuleset: fehlt`) gilt statt Schritt 7, aus dem
Worktree, in dieser Reihenfolge:

1. Der Vor-Push-Schritt wie oben in Schritt 1, ohne „Trotzdem pushen?“.
2. Den Nachweis prüfen, ohne etwas am Code-Host zu ändern:

   ```bash
   node .claude/kit/board.mjs code protection gate --in <pfad>
   ```

   Es ist dieselbe Prüfung wie beim Aussetzen. Verweigert es, endet der Lauf ohne Push mit
   seiner Meldung, kein Push, weiter mit Schritt 8.
3. Pushen — mit demselben Kommando, kein `--force`:

   ```bash
   node .claude/kit/worktree.mjs push --in <pfad> --to main
   ```

   Für `--with-human-word` gilt dasselbe wie oben in Schritt 3.

4. **Kein** `restore`: Es wurde nichts ausgesetzt.
5. Nur wenn der Push gelang: in der Hauptkopie den Nullpunkt eintragen
   (`checks.mjs integration --pushed <sha>`) und an die Karten melden
   (`code delivery end … --way notfall`), beides wie oben in Schritt 5 und 6.

Die Abschlussmeldung sagt zusätzlich, dass der Hauptzweig keinen Schutz zum Aussetzen trug.

Danach Schritt 8 wie oben, auch nach einem Halt.

**Schritt 9 auf diesem Weg** nennt in der Nachweiszeile den lokalen Lauf wie auf dem
lokalen Weg und dazu, dass der Stand über den Notfallweg kam. In die Abschlussmeldung gehört
die Ausgabe von:

```bash
node .claude/kit/board.mjs code protection status
```

Nennt sie unter `ungeprueft` den eben gepushten Commit, sagt die Meldung dazu, dass der
Build-Dienst ihn nachträglich prüfen kann, sobald er wieder läuft, mit dem Kommando
`node .claude/kit/board.mjs code protection verify`. Bis dahin bleibt der Stand als
Ausnahme sichtbar.
