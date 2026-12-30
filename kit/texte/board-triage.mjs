// SPDX-License-Identifier: MIT
/**
 * texte/board-triage.mjs — die Texttabelle von board/triage.mjs (Issue #1628, #1629). Eigener
 * Teil, damit `sonar.cpd.exclusions` die gleich gebauten Haelften de und en ausnehmen kann, ohne
 * die Logik des Moduls aus der Duplikatsmessung zu nehmen. Das Modul importiert die Tabelle und
 * exportiert sie unter demselben Namen weiter.
 */

/**
 * Die Meldungen des Einstiegs, von `triageKoerperPruefen`, `ablageAbschliessen` und
 * `ablageFuellen` (je Grund eines nicht geladenen Anhangs, Issue #1681) und von
 * `anhaengeVermerken` (Issue #4141) je Sprache.
 * Vertragswerte bleiben ausserhalb: die Werte von `grund` (`keine-idee`, `unbeaufsichtigt`), die
 * Regeln von `triageKoerperPruefen` (`ideentext`, `antwort`, `anhang-ungelesen`) und von
 * `anhaengeVermerken` und die Werte von `bahn` und `ergebnis.art`.
 */
export const TEXTE = Object.freeze({
  de: Object.freeze({
    keineIdee: "#{id} ist keine Idee: /triage nimmt nur eine Karte mit dem Präfix {praefix}.",
    unbeaufsichtigt: "Unbeaufsichtigt (KIT_AGENT_MODEL gesetzt): Beim Durchsprechen antwortet ein Mensch, /triage beginnt nicht; Idee und Ablage bleiben unverändert.",
    ideentext: "Der Text der Idee oberhalb von „{ueberschrift}“ ist im neuen Body geändert; er bleibt unverändert stehen.",
    antwortVerloren: "Punkt „{punkt}“ war bestätigt und hat im neuen Body seine Antwortzeile „{antwort}“ verloren; sie bleibt stehen.",
    vorlageFehlt: "Vorlage „{datei}“ liegt nicht als Datei in {pfad}: nichts verschoben, nichts gelöscht. Den Dateinamen aus der Ablage nennen.",
    vorlageBleibt: "Vorlage „{datei}“ bleibt in {pfad}: nichts verschoben, nichts gelöscht. An ihren dauerhaften Ort legt sie das Kit.",
    anhangFehlt: "Anhang „{name}“ nicht geladen: Die Karte hat ihn nicht (mehr), oder sie ist nicht erreichbar (404).",
    gedrosselt: "Anhang „{name}“ nicht geladen: Das Board drosselt die Abrufe, auch der zweite Versuch scheiterte (429).",
    netz: "Anhang „{name}“ nicht geladen: Das Board war nicht erreichbar.",
    nameUngueltig: "Anhang „{name}“ nicht geladen: Der Dateiname ist leer, „.“ oder „..“ oder gehört dem Kit.",
    abgewiesen: "Anhang „{name}“ nicht geladen: Das Board hat den Abruf abgewiesen.",
    anhangUngelesen: "Der neue Body wählt die Bahn, aber diese Anhänge sind noch ungelesen: {namen}. Zuerst lesen und mit --attachments-read vermerken.",
    angabenForm: "--attachments-read erwartet eine Liste [{ name, gelesen, grund? }]: nichts geschrieben.",
    angabeUngueltig: "Eintrag {eintrag} ungültig, nichts geschrieben: Er braucht name und gelesen (true oder false), bei false einen grund aus {gruende}.",
    angabeDoppelt: "Anhang „{name}“ doppelt genannt: nichts geschrieben.",
    angabeUnbekannt: "Anhang „{name}“ gibt es an dieser Idee nicht: nichts geschrieben.",
    angabeFehlt: "Anhang „{name}“ fehlt in der Liste: nichts geschrieben. Liegt er nicht in der Ablage, zuerst issue triage <id> erneut aufrufen.",
  }),
  en: Object.freeze({
    keineIdee: "#{id} is not an idea: /triage only takes a card with the prefix {praefix}.",
    unbeaufsichtigt: "Unattended (KIT_AGENT_MODEL set): talking an idea through needs a human to answer, /triage does not start; idea and attachments stay unchanged.",
    ideentext: "The text of the idea above “{ueberschrift}” has changed in the new body; it stays unchanged.",
    antwortVerloren: "Point “{punkt}” was confirmed and has lost its answer line “{antwort}” in the new body; it stays.",
    vorlageFehlt: "Template “{datei}” not found as a file in {pfad}: nothing moved, nothing deleted. Name a file from the attachments folder.",
    vorlageBleibt: "Template “{datei}” stays in {pfad}: nothing moved, nothing deleted. The kit puts it in its permanent place.",
    anhangFehlt: "Attachment “{name}” not loaded: the card does not have it (any more), or the card is not reachable (404).",
    gedrosselt: "Attachment “{name}” not loaded: the board is throttling requests, the second attempt failed too (429).",
    netz: "Attachment “{name}” not loaded: the board was not reachable.",
    nameUngueltig: "Attachment “{name}” not loaded: the file name is empty, “.” or “..”, or belongs to the kit.",
    abgewiesen: "Attachment “{name}” not loaded: the board rejected the request.",
    anhangUngelesen: "The new body chooses the lane, but these attachments are still unread: {namen}. Read them first and note them with --attachments-read.",
    angabenForm: "--attachments-read expects a list [{ name, gelesen, grund? }]: nothing written.",
    angabeUngueltig: "Entry {eintrag} is invalid, nothing written: it needs name and gelesen (true or false), with false a grund out of {gruende}.",
    angabeDoppelt: "Attachment “{name}” named twice: nothing written.",
    angabeUnbekannt: "This idea has no attachment “{name}”: nothing written.",
    angabeFehlt: "Attachment “{name}” is missing from the list: nothing written. If it is not in the attachments folder, call issue triage <id> again first.",
  }),
});
