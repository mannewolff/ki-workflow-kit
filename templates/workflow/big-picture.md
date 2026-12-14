<!-- SPDX-License-Identifier: MIT -->
# Kapitel big-picture — Gesamtbild des Projekts in der Planung

Was nicht als Pro gekennzeichnet ist, gehört zu Community.

## Grobspezifikation und Architekturdokument

<!-- rule: R-big-picture -->

**Die Planung liest das Gesamtbild, bevor sie etwas vorschlägt.** Das Gesamtbild sind zwei freiwillige Dateien im Projektverzeichnis neben der `CLAUDE.md` des Projekts, nie unter `.claude/`: die Grobspezifikation `CLAUDE-project.md` und das Architekturdokument `CLAUDE-architecture.md`. Ein Update des Kits schreibt keine der beiden. Die Grobspezifikation trägt in dieser Reihenfolge die Abschnitte Zweck, Zielgruppe, Muss-Liste, Nicht-Ziele und Abgrenzung (was es schon gibt, wer dafür zahlt, warum gerade dieses Projekt), zusammen höchstens 800 Wörter. Das Architekturdokument trägt Plattform, Bausteine, Datenhaltung, Schnittstellen nach außen und Leitentscheidungen; jede Leitentscheidung hat eine Zeile `Begründung:`, und ein Eintrag, den der Mensch nicht bestätigt hat, endet mit `(offen)`. Masken und Design stehen nicht darin. Die Überschriften stehen in der Sprache des Gesprächs, deutsch oder englisch. Gelesen wird bei `/requirement`, `/techplan`, `/issues`, `/task` und `/triage`, jeweils vor dem ersten Vorschlag, über `node .claude/kit/board.mjs overview` — begleitet wie unbeaufsichtigt. Nicht gelesen wird beim Umsetzen eines Arbeitspakets und nicht beim Sitzungsstart; im Kern stehen die beiden Dateien nicht. Was gelesen wurde, zeigt ein fester Block im Ergebnis: In Fachplan und Plan steht am Ende von `## Ziel` der Unterabschnitt `### Gesamtbild`, in Arbeitspaket und `[Task]` stehen die Zeilen in `## Kontext`, in der Idee in `## Geklärter Stand`. Je berührtem Punkt eine Zeile `Gesamtbild: Muss-Liste | Nicht-Ziel | Leitentscheidung „<Wortlaut>"` — eine der drei Arten, dahinter der Wortlaut aus dem Dokument —, berührt das Ergebnis keinen Punkt, genau die Zeile `Gesamtbild: berührt keinen Punkt.` Bei `/triage` steht ein berührtes Nicht-Ziel in der Vorlage, bevor der Skill eine Bahn vorschlägt.

<!-- rule: R-big-picture-contradiction -->

**Ein Widerspruch wird genannt, entschieden wird er vom Menschen.** Widerspricht die Anforderung einem der beiden Dokumente, steht im Block je Widerspruch die Zeile `- Widerspruch: <Datei> „<Zitat>" — <Abschnitt>; <warum>`, mit dem Zitat der Stelle aus dem Dokument. Begleitet stellt die Sitzung dazu genau eine Frage: Passt sich die Anforderung an, oder ändert sich das Dokument? Sagt der Mensch Ja zur Änderung des Dokuments, ändert die Sitzung das Dokument an der genannten Stelle, zeigt dem Menschen die Änderung und committet sie als eigenen Commit mit grünem Prüflauf, getrennt vom Ergebnis der Planung. Unbeaufsichtigt gibt es keinen Halt, keine Frage und keine Änderung an den beiden Dateien: Die Sitzung plant nach der Anforderung weiter, schreibt die Widerspruchszeile in den Block, und der Bericht des Laufs nennt sie; der Mensch entscheidet danach. Kein Dokument ändert sich ohne das Ja des Menschen.

<!-- rule: R-big-picture-missing -->

**Fehlt ein Dokument, läuft die Planung wie bisher.** Fehlt eines der beiden Dokumente, liest die Planung das vorhandene; fehlen beide, liest sie keines. In beiden Fällen zeigt sie genau eine Zeile, und zwar die aus dem Feld `zeile` der Ausgabe von `overview`: dass es das Dokument nicht gibt und wie es entsteht. Dieselbe Zeile steht im Block des Ergebnisses. Keine Einstellung stellt den Hinweis ab, und es gibt keinen Halt.
