<!-- SPDX-License-Identifier: MIT -->
# Kapitel server — der Server als Rechner des Projekts

Was nicht als Pro gekennzeichnet ist, gehört zu Community.

## Rechner des Projekts

<!-- rule: R-server-project-machine -->

**Pro.** **Ein Rechner setzt um.** Mit der Einstellung `pacer.projectMachine` (Vorgabe aus) ist der Rechner des Taktgebers aus `pacer.machine` der Rechner des Projekts; nur er setzt Aufgaben um. Am eigenen Rechner beginnt keine Umsetzung: Ein Start von Hand wird dort zum Startauftrag (Regel `R-server-start-request`), und das Gate lehnt einen Commit in der Hauptkopie auf `mainBranch` ab, ausgenommen ein Commit allein an `.claude/workflow.config.json`. Ausnahmen: `hotfix production`, `push main` und `rollback production` bleiben am eigenen Rechner; der Hotfix arbeitet in einem eigenen Arbeitsbereich, den das Gate nicht sperrt. Der Veröffentlichungslauf läuft wie bisher auf dem Rechner des Taktgebers, am eigenen Rechner wird nur die Phrase getippt. Eine Kleinigkeit nach Bahn 1 wird nicht am eigenen Rechner geändert, sondern als `/task` über den Server angeboten. Ausgeschaltet ändert sich nichts.

## Startauftrag

<!-- rule: R-server-start-request -->

**Pro.** **Ein Start von Hand beginnt auf dem Server.** Ein Start von Hand am eigenen Rechner oder in der App schreibt einen Kommentar `## Startauftrag` mit dem Abdruck der freigegebenen Fassung, der Art des Starts und dem Rechner, der ihn schrieb, an jede gewählte Karte in Ready und startet selbst nichts. Der Server nimmt ihn im kurzen Durchgang (`pacer.dialogMinutes`) und setzt nur die abgedruckte Fassung um. Ein Startauftrag ist ein Start von Hand und braucht keine Ausbaustufe 3, unterliegt aber denselben Sperren wie ein Start des Taktgebers: Tagesgrenze, Kontingent, einer Umsetzung zur Zeit, `kit:manual`, Abhängigkeiten und Höchstzahl; ist der Taktgeber abgeschaltet, nimmt der Server keinen. Ein Lauf enthält nur technische Nacharbeiten oder nur andere Aufgaben, je nach der ersten offenen; die übrigen Aufträge bleiben für einen späteren Durchgang offen. Seine Kosten zählen zur Tagesgrenze, aber nicht zum Anteil `pacer.followUpsCostShare`. **Auftrag und Antwort zählen nur mit belegter Herkunft,** denn kommentieren darf jeder am Board: an der Aufgabentafel mit dem Zugang des Kits geschrieben (`vonKi`), bei GitHub und GitLab unter dem Konto, mit dem der Server angemeldet ist. Ein anderer Kommentar startet nichts und erledigt keinen Auftrag; kann ein Rechner die Herkunft nicht belegen, schreibt er keinen Startauftrag, und der Server beginnt und beantwortet keinen. Eine Kette mit Ziel ab `umsetzung` schreibt den Startauftrag an die gekennzeichnete Karte. Reparaturkarten beginnen ebenso auf dem Server; der eigene Rechner setzt sie nicht um.

## Eine Umsetzung je Server

<!-- rule: R-server-one-implementation -->

**Pro.** **Eine Umsetzung zur Zeit.** Auf dem Rechner des Projekts setzt über alle seine Projekte hinweg nur ein Lauf zur Zeit um (rechnerweite Sperre neben der Sperre des Projekts). Sie nehmen der Umsetzungslauf, die Kettenstufe `umsetzung`, „Gleich erledigen“ und das Fortsetzen einer wartenden Sitzung; ist sie belegt, lässt der Taktgeber die Umsetzung aus und nennt das Projekt, das sie hält. Prüfen und Planen nehmen sie nicht.

## Warten auf Kontingent

<!-- rule: R-server-quota-wait -->

**Pro.** **Ein erschöpftes Kontingent ist kein Fehlschlag.** Meldet der Anbieter ein erschöpftes Kontingent oder eine erschöpfte Ausgabengrenze, wartet der Lauf bis zum gemeldeten Zeitpunkt, sonst steht dort „Zeitpunkt unbekannt“ mit dem nächsten Versuch nach dem Takt. Bis dahin beginnt auf dem Rechner keine Sitzung, in keinem seiner Projekte, weder Umsetzung noch Prüfen, Planen oder Vorarbeit; auch ein laufender oder von Hand gestarteter Lauf wartet vor jeder Sitzung. Die Karte bleibt in In progress, ihr Laufstand nennt den Zeitpunkt. Danach setzt er die begonnene Aufgabe im selben Arbeitsbereich ohne neue Freigabe fort; erst ein Scheitern danach zählt. Eine Prüfung oder ein Plan, die am Kontingent abbricht, ist ein Hindernis des Rechners und kein Fehlschlag. Das gilt auf jedem Rechner mit Taktgeber, auch ohne `pacer.projectMachine`. Als Meldung des Anbieters gilt nur sein strukturierter Fehler im Strom der Sitzung, nie ihr freier Text: Was eine Sitzung schreibt oder zitiert, hält keinen Rechner an. Der Lauf setzt dieselbe Aufgabe höchstens 24-mal fort. Vor jedem Fortsetzen prüft er die Stopps erneut: Hält der Lauf an, ist der Taktgeber oder seine Umsetzung abgeschaltet, trägt die Karte `kit:clarify` oder `kit:protected`, liegt sie nicht mehr in Ready oder In progress oder ist sie nicht lesbar, setzt er nicht fort. Beides zählt als gescheiterter Anlauf. Wartet schon die erste Sitzung einer Umsetzung, gelten danach dieselben Stopps.

## Stand des Servers

<!-- rule: R-server-status -->

**Pro.** **Was der Server tut, steht im Repository.** Der Server schreibt seinen Stand auf eigene Kennungen `refs/kit/server/<rechner>/status` und daneben den Kopf seines `mainBranch` auf `refs/kit/server/<rechner>/stand`, nur auf diese Kennungen und mit Ersetzen; ein Workflow springt darauf nicht an. Der Stand nennt Zeit, Takt, Zustand (arbeitet, wartet, bereit, steht), die Karte in Arbeit, die zuletzt abgeschlossene mit Ergebnis, das letzte Ergebnis der Prüfung je Karte und beim Warten Grund, Zeitpunkt und nächsten Versuch. Er gilt als stumm, wenn der jüngste Stand älter ist als zweimal der Takt plus 10 Minuten; die App meldet das mit einer Mitteilung, auch beim nächsten Start, wenn sie beendet war.

## Kopie am eigenen Rechner

<!-- rule: R-server-local-copy -->

**Pro.** **Die Kopie folgt dem Server.** Zu Sitzungsbeginn und vor jedem Gespräch der App holt der eigene Rechner den Stand des Servers und zieht `mainBranch` nur vor (fast-forward), wenn die Hauptkopie sauber auf `mainBranch` steht und keine Umsetzungssperre liegt; sonst nennt eine Zeile den Grund. Ein Vorziehen überschreibt nichts und startet keine Projekthooks. Übernommen wird nur ein Stand mit belegter Herkunft, denn die Kennungen beschreibt jeder mit Schreibrecht am Repository: Der Server hat ihn mit dem Schlüssel unterschrieben, den der eigene Rechner kennt (`kit.serverSigningKey` auf dem Server, `kit.serverSigner` am eigenen Rechner, beide nur in der git-Config), oder er liegt auf `mainBranch` von `origin`. Commits des eigenen Rechners, die erlaubt bleiben, gehen über `push main` an den Server: Er holt `origin` vor jeder Umsetzung. Trägt die Kopie Commits, die der Server noch nicht hat, nennt die Zeile ihre Zahl und den Handgriff `push main`.
