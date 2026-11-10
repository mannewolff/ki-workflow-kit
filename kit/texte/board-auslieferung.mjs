// SPDX-License-Identifier: MIT
/**
 * texte/board-auslieferung.mjs — die Texttabelle von board/auslieferung.mjs (Issue #1836). Eigener
 * Teil, damit `sonar.cpd.exclusions` die gleich gebauten Haelften de und en ausnehmen kann, ohne
 * die Logik des Moduls aus der Duplikatsmessung zu nehmen. Das Modul importiert die Tabelle und
 * exportiert sie unter demselben Namen weiter.
 *
 * Der Wortlaut der Kommentare an den Karten steht nicht hier, sondern in MARKER und MELDUNG_WERTE
 * (kit/board/namen.mjs): kanban-kit liest ihn je Zeilenanfang.
 */

export const TEXTE = Object.freeze({
  de: Object.freeze({
    stufeUnbekannt: "Unbekannte Stufe: '{wert}'. Erwartet: {erwartet}",
    ausgangUnbekannt: "Unbekannter Ausgang: '{wert}'. Erwartet: {erwartet}",
    ausgangPasstNicht: "Der Ausgang '{wert}' passt nicht zur Stufe {stufe} dieses Versuchs",
    wegUnbekannt: "Unbekannter Weg: '{wert}'. Erwartet: {erwartet}",
    buildUnbekannt: "Unbekanntes Ergebnis des Build-Diensts: '{wert}'. Erwartet: {erwartet}",
  }),
  en: Object.freeze({
    stufeUnbekannt: "Unknown stage: '{wert}'. Expected: {erwartet}",
    ausgangUnbekannt: "Unknown outcome: '{wert}'. Expected: {erwartet}",
    ausgangPasstNicht: "The outcome '{wert}' does not fit stage {stufe} of this attempt",
    wegUnbekannt: "Unknown way: '{wert}'. Expected: {erwartet}",
    buildUnbekannt: "Unknown result of the build service: '{wert}'. Expected: {erwartet}",
  }),
});
