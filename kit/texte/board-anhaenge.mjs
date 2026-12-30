// SPDX-License-Identifier: MIT
/**
 * texte/board-anhaenge.mjs — die Texttabelle von board/anhaenge.mjs (Issue #4138). Eigener Teil wie jede
 * Tabelle unter kit/texte/ (Issue #1524), damit `sonar.cpd.exclusions` die gleich gebauten Haelften de und en
 * ausnehmen kann.
 */

/**
 * Die Zeilen je Anhang im Lesevermerk, je festem Grund ein Satz und die Fehlermeldungen. Vertragswerte bleiben
 * ausserhalb: Die Gruende selbst sind hier Schluessel und stehen im Block `kit-anhaenge` in jeder Sprache gleich.
 */
export const TEXTE = Object.freeze({
  de: Object.freeze({
    zeileGelesen: "- {name} — gelesen",
    zeileNichtGelesen: "- {name} — nicht gelesen: {grund}",
    "kennwort": "Die Datei ist mit einem Kennwort geschützt.",
    "art": "Diese Art von Datei lässt sich hier nicht lesen.",
    "fehlt": "Die Datei ist nicht mehr da.",
    "zu-gross": "Die Datei ist zu groß.",
    "nicht-ladbar": "Die Datei ließ sich nicht laden.",
    "teilweise": "Nur ein Teil der Datei war lesbar.",
    "unlesbar": "Der Inhalt der Datei ist nicht lesbar.",
    keinAnhang: "Kein Anhang genannt: nichts geschrieben.",
    eintragUngueltig: "Angabe zu einem Anhang ungültig, nichts geschrieben: {eintrag}",
    eintragDoppelt: "Anhang „{name}“ doppelt genannt: nichts geschrieben.",
    lesestandUnlesbar: "Der Lesestand {datei} ist nicht lesbar und bleibt unverändert: {fehler}",
  }),
  en: Object.freeze({
    zeileGelesen: "- {name} — read",
    zeileNichtGelesen: "- {name} — not read: {grund}",
    "kennwort": "The file is protected by a password.",
    "art": "This kind of file cannot be read here.",
    "fehlt": "The file is no longer there.",
    "zu-gross": "The file is too large.",
    "nicht-ladbar": "The file could not be loaded.",
    "teilweise": "Only part of the file was readable.",
    "unlesbar": "The content of the file is not readable.",
    keinAnhang: "No attachment named: nothing written.",
    eintragUngueltig: "Invalid entry for an attachment, nothing written: {eintrag}",
    eintragDoppelt: "Attachment “{name}” named twice: nothing written.",
    lesestandUnlesbar: "The reading state {datei} is not readable and stays unchanged: {fehler}",
  }),
});
