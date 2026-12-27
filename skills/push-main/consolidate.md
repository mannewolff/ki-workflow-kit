<!-- SPDX-License-Identifier: MIT -->

## Backlog aufräumen

**Zu Schritt 9.**

**Das Backlog aufräumen** (Plan #3737, E16, E17). Das gilt nur nach gelungener Übertragung auf
`<mainBranch>`, auf jedem Weg dorthin: lokal, über den Build-Dienst, über `publish-state` und auf dem
Notfallweg. Es beginnt erst, wenn alle Folgeschritte durch sind, also Anlauf, Nullpunkt, Meldung
an die Karten, Nachziehen, Abbau und Sammelmeldung. Ohne Übertragung entfällt es ohne Vermerk,
ebenso im Modus `prepare` und bei der Auslieferung mit `merge production`.

Die Sitzung liest in der Hauptkopie `.claude/skills/consolidate/SKILL.md`, die installierte Kopie,
und die Kapitel, die dort stehen, und führt den Skill in derselben Sitzung aus. Sie fragt vorher
nicht nach. Die Zeile `Geladen: …` gibt sie dabei nicht noch einmal aus.

**Die Berichte.** Der Skill räumt erst die Aufgaben auf, dann die Karten für einen Menschen
(Plan #3884, E10), und jeder Teil hat seinen eigenen Bericht. Jede Ausgabe von
`consolidate apply` steht unverändert und ganz in der Bestätigung, nach allen anderen Angaben und
vor der Schlusszeile `Nicht gemeldet: …`: erst der Bericht der Aufgaben, dann der der
Menschenkarten. Gibt es keine Schlusszeile, endet die Bestätigung mit den Berichten.

**Ein Fehler ändert den Ausgang nicht.** Fehlt die installierte Kopie oder scheitert ein Aufruf,
steht das mit dem Grund als eine Zeile im Bericht des Teils; was `consolidate apply` bis dahin
ausgegeben hat, steht unverändert darunter. Ein Fehler in einem Teil ändert weder den Ausgang noch
den Bericht des anderen, der trotzdem läuft. Der Push ist schon geschehen: Er bleibt, der Anlauf
zählt weiter als `pushed`, und der Satz für den PO bleibt bei „veröffentlicht“. Die Schlusszeile
folgt wie sonst, und das nächste Aufräumen holt den Rest nach.
