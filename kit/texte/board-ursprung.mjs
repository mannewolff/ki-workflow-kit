// SPDX-License-Identifier: MIT
/**
 * texte/board-ursprung.mjs — die Texttabelle von board/ursprung.mjs (Issue #1526). Eigener Teil, damit
 * `sonar.cpd.exclusions` die gleich gebauten Haelften de und en ausnehmen kann, ohne die
 * Logik des Moduls aus der Duplikatsmessung zu nehmen. Das Modul importiert die Tabelle und
 * exportiert sie unter demselben Namen weiter.
 */

// ============================================================
// Texte an den Menschen (Issue #1483, Plan #1420 E13/E14)
// ============================================================

/**
 * Die Gruende der Auswertung je Sprache. Vertragswerte bleiben ausserhalb (E14): die Werte
 * von `aktion` (`wandert`, `bleibt`, `lag bereits in <Spalte>`, kit/board/dokumente.mjs liest
 * sie zurueck), von `art` der Dokumente und die Spaltennamen. Die Texte mit `po` am Anfang
 * bilden den Kommentar an der Karte eines Stapels (Issue #3634).
 */
export const TEXTE = Object.freeze({
  de: Object.freeze({
    nichtFeststellbar: "nicht feststellbar: {grund}",
    spaltenNichtLesbar: "Spalten der Pakete nicht lesbar",
    keinePakete: "Plan #{plan} hat keine Pakete (noch nicht geschnitten)",
    nichtDurch: "Plan #{plan} nicht durch: {liste}",
    paketInSpalte: "#{id} in {spalte}",
    ohneVermerk: "Plan #{plan} ohne belegten Vermerk „{anker}…“ — {grund}",
    planNichtAufBoard: "Plan #{plan} steht in keiner Spalte des Boards",
    nichtAufBoard: "#{id} steht in keiner Spalte des Boards",
    keinUrsprung: "kein Ursprungsdokument: #{id} trägt kein Präfix {praefix}",
    keinPraefix: "#{id} trägt kein Präfix {praefix}",
    spalteNichtLesbar: "Spalte von #{id} nicht lesbar",
    kommentareNichtLesbar: "Kommentare von Plan #{plan} nicht lesbar ({fehler})",
    kartenNichtLesbar: "Karten nicht lesbar ({fehler})",
    allePlaeneDurch: "alle Pläne der Anforderung sind durch",
    allePaketeDurch: "alle Pakete liegen in In review oder Done",
    nichtBewegt: "Dokument nicht bewegt",
    stapelOhneAufgaben: "Stapel #{id} hat keine Aufgaben",
    stapelNichtDurch: "Stapel #{id} nicht umgesetzt: {liste}",
    alleAufgabenUmgesetzt: "alle Aufgaben des Stapels liegen in In review oder Done",
    stapelKommentarFehlt: "nach In review gewandert, aber Kommentar zu den offenen Ideen nicht geschrieben",
    poStapelUmgesetzt: "Alle Aufgaben aus dieser Fundliste sind umgesetzt. Die Karte liegt darum jetzt in In review.",
    poStapelIdeenOffen: "Diese Ideen aus der Fundliste sind noch offen und gehen ihren eigenen Weg:",
    poStapelKeineIdeeOffen: "Aus der Fundliste ist keine Idee mehr offen.",
    poStapelSchritt: "Prüfe die umgesetzten Aufgaben. Sind alle abgenommen, zieh auch diese Karte nach Done.",
  }),
  en: Object.freeze({
    nichtFeststellbar: "not determinable: {grund}",
    spaltenNichtLesbar: "columns of the packages not readable",
    keinePakete: "Plan #{plan} has no packages (not cut yet)",
    nichtDurch: "Plan #{plan} not done: {liste}",
    paketInSpalte: "#{id} in {spalte}",
    ohneVermerk: "Plan #{plan} without proven note “{anker}…” — {grund}",
    planNichtAufBoard: "plan #{plan} is in no column of the board",
    nichtAufBoard: "#{id} is in no column of the board",
    keinUrsprung: "not an origin document: #{id} does not carry the prefix {praefix}",
    keinPraefix: "#{id} does not carry the prefix {praefix}",
    spalteNichtLesbar: "column of #{id} not readable",
    kommentareNichtLesbar: "comments of plan #{plan} not readable ({fehler})",
    kartenNichtLesbar: "cards not readable ({fehler})",
    allePlaeneDurch: "all plans of the requirement are done",
    allePaketeDurch: "all packages are in In review or Done",
    nichtBewegt: "document not moved",
    stapelOhneAufgaben: "intake #{id} has no tasks",
    stapelNichtDurch: "intake #{id} not implemented: {liste}",
    alleAufgabenUmgesetzt: "all tasks of the intake are in In review or Done",
    stapelKommentarFehlt: "moved to In review, but comment on the open ideas not written",
    poStapelUmgesetzt: "All tasks from this findings list are implemented. That is why the card is now in In review.",
    poStapelIdeenOffen: "These ideas from the findings list are still open and go their own way:",
    poStapelKeineIdeeOffen: "No idea from the findings list is open any more.",
    poStapelSchritt: "Check the implemented tasks. Once all are accepted, move this card to Done as well.",
  }),
});
