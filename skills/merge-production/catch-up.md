<!-- SPDX-License-Identifier: MIT -->

## Nachholen vor der Auslieferung

**Zu Schritt 5.**

**Das Nachholen vor der Auslieferung** (Issue #2116, Plan #2102, A7). Vor Schritt 6 fragt der
Skill die Strenge ab:

```bash
node .claude/kit/board.mjs config strictness
```

Steht im Feld `vorgaben` der Ausgabe `auslieferungNachholen` auf `true` (die Vorgabe von
`light`), hat `push main` weder den vollen Umfang noch die Sicherheitsprüfung gefahren, und der
Vorab-Halt vor Schritt 4 deckt das nicht. Dann holt der Skill beides hier nach, im Worktree und
gegen die letzte Auslieferung. Erst deren Stand, `<auslieferung>` ist die Ausgabe des zweiten
Aufrufs:

```bash
git fetch origin <productionBranch>
git -C <pfad> merge-base HEAD origin/<productionBranch>
```

Der volle Prüflauf mit Mutationstest:

```bash
node .claude/kit/checks.mjs run --in <pfad> --stage push --catch-up --since <auslieferung>
```

Ein roter Lauf hält an wie der Prüflauf in Schritt 6: kein Commit, kein Push, kein PR, weiter mit
Schritt 8. Die Zeilen `Verursacher (<cmd>): …` gehen unverändert in den Bericht. Der
Mutationstest berichtet wie in `normal` und hält nicht an.

Nach dem grünen Lauf die Sicherheitsprüfung nach `.claude/skills/push-main/sicherheit.md`, über
den Diff seit der letzten Auslieferung: Wo die Datei `<anker>` und
`git -C <pfad> merge-base HEAD origin/<mainBranch>` nennt, gilt hier `<auslieferung>`. Sie hält
wie in `normal`, die Schritte der Datei gelten hier so: „weiter mit Schritt 6“ heißt weiter mit
Schritt 6 dieses Skills; „kein Commit, kein Push, weiter mit Schritt 8“ heißt kein Commit, kein
Push, kein PR, weiter mit Schritt 8; was die Datei Schritt 9 zuweist, nennt Schritt 12. Das
Review je offenem Hotfix gehört zu `push main` und läuft hier nicht.

Steht `auslieferungNachholen` auf `false` oder scheitert die Abfrage, entfällt der Absatz. Ein
Hotfix (`/hotfix-production`) prüft davon unberührt wie bisher.

**Zu Schritt 7.**

**Die Sicherheitsprüfung über den Release-Commit** (Issue #3724). Nur mit Build-Dienst, auf beiden
Wegen. Hat das Nachholen schon ein Urteil für denselben Baum geliefert, entfällt der zweite Lauf,
und ein `ja` auf dessen Ausfall gilt weiter. Derselbe Baum ist es, wenn `baum` in
`<pfad>/.claude/sicherheit-nachweis.json` gleich der Ausgabe ist von:

```bash
git -C <pfad> rev-parse HEAD^{tree}
```

Die Schritte von `sicherheit.md` gelten hier so: „weiter mit Schritt 6“ heißt weiter mit dem Push auf
den Prüfzweig; „kein Commit, kein Push, weiter mit Schritt 8“ heißt kein Push, kein PR, weiter mit
Schritt 8, der Release-Commit geht mit dem Worktree; was die Datei Schritt 9 zuweist, nennt
Schritt 12, nach einem `ja` auf den Ausfall „ohne Sicherheitsprüfung ausgeliefert“ mit dem Grund. Das
Review je offenem Hotfix läuft auch hier nicht.
