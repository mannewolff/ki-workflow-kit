// SPDX-License-Identifier: MIT
/**
 * texte/board-testhinweise.mjs — die Texttabelle von board/testhinweise.mjs (Issue #1526). Eigener Teil, damit
 * `sonar.cpd.exclusions` die gleich gebauten Haelften de und en ausnehmen kann, ohne die
 * Logik des Moduls aus der Duplikatsmessung zu nehmen. Das Modul importiert die Tabelle und
 * exportiert sie unter demselben Namen weiter.
 */

// ============================================================
// Texte an den Menschen (Issue #1483, Plan #1420 E13/E14)
// ============================================================

/** Der Testhinweis, der Hinweis auf die Vorgeschichte (Issue #1542) und der auf das Gesamtbild (Issue #3004) je Sprache. Die Feldnamen der Hinweise bleiben Vertrag (E14). */
export const TEXTE = Object.freeze({
  de: Object.freeze({
    testNichtGenannt: "Zu {baustein} gehört {test}, der Plan nennt ihn nicht. Bleibt er grün, oder fehlt er in der Liste der Änderungen?",
    vorgeschichteFachlich: "Der Fachplan hat keinen Abschnitt ## Vorgeschichte. Das Projekt sucht frühere Fachpläne: Was wurde gesucht, was ist einschlägig, oder steht ausdrücklich da, dass nichts gefunden wurde?",
    vorgeschichtePlan: "Der Plan hat keinen Abschnitt ### Vorgeschichte. Das Projekt sucht frühere Fachpläne: Was wurde gesucht, was ist einschlägig, oder steht ausdrücklich da, dass nichts gefunden wurde?",
    gesamtbildFehlt: "Im Projekt liegt die Grobspezifikation oder das Architekturdokument, aber das Dokument trägt keinen Block zum Gesamtbild (Regel R-big-picture): einen Unterabschnitt ### Gesamtbild oder Zeilen Gesamtbild:, die nennen, welche Punkte es berührt, oder dass es keinen berührt. Was vorliegt, zeigt node .claude/kit/board.mjs overview.",
  }),
  en: Object.freeze({
    testNichtGenannt: "{test} belongs to {baustein}, the plan does not name it. Does it stay green, or is it missing from the list of changes?",
    vorgeschichteFachlich: "The requirement has no section ## History. The project searches earlier requirements: what was searched, what is relevant, or does it say explicitly that nothing was found?",
    vorgeschichtePlan: "The plan has no section ### History. The project searches earlier requirements: what was searched, what is relevant, or does it say explicitly that nothing was found?",
    gesamtbildFehlt: "The project has the project brief or the architecture document, but this document carries no big-picture block (rule R-big-picture): a subsection ### Big picture or lines Big picture: that name the points it touches, or that it touches none. node .claude/kit/board.mjs overview shows what is there.",
  }),
});
