// SPDX-License-Identifier: MIT
/**
 * texte/board-menschenkarten.mjs — die Texttabelle von board/menschenkarten.mjs (Issue #3886). Eigener
 * Teil, damit `sonar.cpd.exclusions` die gleich gebauten Haelften de und en ausnehmen kann.
 *
 * `folgezeile` ist eine Erkennungszeile: Das Modul liest sie in beiden Sprachen zurueck. Wer sie
 * aendert, macht jede bestehende Entscheidung an einer Karte unlesbar.
 */

export const TEXTE = Object.freeze({
  de: Object.freeze({
    folgezeile: "KI hat entschieden (Aufräumen {zeitpunkt}): {satz}",
    schluesselFehlt: "Die Karte hat keinen Eintrag „{schluessel}“.",
    schluesselDoppelt: "Der Eintrag „{schluessel}“ steht {anzahl}-mal an der Karte; welcher gemeint ist, bleibt offen.",
    ohneSchluessel: "Eine Sammelmeldung braucht den Schlüssel des Eintrags, der Aufruf kam ohne.",
    einzelkarteSchluessel: "Die Karte ist keine Sammelmeldung und hat keinen Eintrag „{schluessel}“.",
    einzelkarteKaestchen: "Die Karte ist keine Sammelmeldung und hat kein Kästchen, das sich setzen ließe.",
    ohneAufgabe: "Die Karte hat keinen Abschnitt „## Aufgabe“ für die Folgezeile.",
    folgezeileForm: "Die Folgezeile braucht einen Satz in einer Zeile und einen Zeitpunkt ohne Klammern.",
  }),
  en: Object.freeze({
    folgezeile: "AI has decided (clean-up {zeitpunkt}): {satz}",
    schluesselFehlt: "The card has no entry \"{schluessel}\".",
    schluesselDoppelt: "The entry \"{schluessel}\" stands on the card {anzahl} times; which one is meant stays open.",
    ohneSchluessel: "A collective report needs the key of the entry, the call came without one.",
    einzelkarteSchluessel: "The card is not a collective report and has no entry \"{schluessel}\".",
    einzelkarteKaestchen: "The card is not a collective report and has no checkbox to set.",
    ohneAufgabe: "The card has no section \"## Task\" for the line below.",
    folgezeileForm: "The line below needs a sentence on one line and a time without brackets.",
  }),
});
