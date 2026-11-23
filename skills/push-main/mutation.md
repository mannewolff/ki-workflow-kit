<!-- SPDX-License-Identifier: MIT -->

## Mutationstest

**Zu Schritt 5.**

**Der Mutationstest verlängert den Vordergrundlauf.** Hat das Projekt `mutationCommand`
eingerichtet, fährt der Lauf ihn nach allen `buildChecks` genau einmal, auch mit `--retry`
kein zweites Mal; dieselbe Zeile `Stufe push:` kündigt ihn an. Er dauert oft länger als alle
übrigen Prüfungen zusammen, und der Lauf bleibt dabei im Vordergrund. Ein roter
Mutationstest hält nichts an: Der Berichtsblock trägt ihn als Zeile `Mutationstest: …` —
nur berichtet, ohne Einfluss auf Exitcode und Ergebnis. Ist eine Prüfung rot, entfällt er.

**Zu Schritt 9.**

**Mutationstest.** Der Bericht nennt das Ergebnis des Mutationstests: die Zeile
`Mutationstest: …` aus dem Berichtsblock des Prüflaufs in Schritt 5 unverändert, bei
Übernahme einer Vorbereitung das Feld `mutation` von `check-preparation` (Kommando,
Ergebnis, Exit, Dauer). Auf dem Weg über den Build-Dienst steht dort
`Mutationstest: im Build-Dienst gelaufen, Ergebnis im Build-Log` (Plan #1671, E5). Ohne
eingerichteten Mutationstest entfällt der Absatz.
