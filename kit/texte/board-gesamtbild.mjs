// SPDX-License-Identifier: MIT
/**
 * texte/board-gesamtbild.mjs — die Texttabelle von board/gesamtbild.mjs (Issue #3001, Plan #2999
 * E3). Eigener Teil wie jede Tabelle unter kit/texte/ (Issue #1524), damit
 * `sonar.cpd.exclusions` die gleich gebauten Haelften de und en ausnehmen kann.
 */

/**
 * Die eine Hinweiszeile je Planung, wenn ein Dokument des Gesamtbilds fehlt. Der Zeilenanfang
 * (`Gesamtbild:` bzw. `Big picture:`) kommt aus MARKER und steht nicht hier.
 */
export const TEXTE = Object.freeze({
  de: Object.freeze({
    beideFehlen: "Es gibt keine Grobspezifikation ({grob}) und kein Architekturdokument ({arch}) — sie entstehen im Gespräch /grill und im Gespräch /architecture.",
    grobFehlt: "Es gibt keine Grobspezifikation ({grob}) — sie entsteht im Gespräch /grill.",
    archFehlt: "Es gibt kein Architekturdokument ({arch}) — es entsteht im Gespräch /architecture.",
  }),
  en: Object.freeze({
    beideFehlen: "There is no project brief ({grob}) and no architecture document ({arch}) — they come from the /grill conversation and the /architecture conversation.",
    grobFehlt: "There is no project brief ({grob}) — it comes from the /grill conversation.",
    archFehlt: "There is no architecture document ({arch}) — it comes from the /architecture conversation.",
  }),
});
