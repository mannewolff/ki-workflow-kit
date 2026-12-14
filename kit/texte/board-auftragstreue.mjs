// SPDX-License-Identifier: MIT
/**
 * texte/board-auftragstreue.mjs — die Texttabelle von board/auftragstreue.mjs (Issue #2584). Eigener
 * Teil, damit `sonar.cpd.exclusions` die gleich gebauten Haelften de und en ausnehmen kann.
 */

/**
 * Die Zeilen der Auftraege je Karte und der Grund eines Ausfalls, je Sprache. Vertragswerte bleiben
 * ausserhalb: Feldnamen und die Werte von `fehler`.
 */
export const TEXTE = Object.freeze({
  de: Object.freeze({
    kartenKopf: "=== Karte #{karte}: {titel} ===",
    // Die feste Zeile zum Ergebnis der Pruefung (Issue #3186). SYNC: kit/rollen/auftragstreue.md
    pruefungMitLauf: "Ergebnis der Prüfung für den gelesenen Stand: {urteil} — Commit {commit} — Lauf im Build-Dienst: {adresse}",
    pruefungLokal: "Ergebnis der Prüfung für den gelesenen Stand: {urteil} — Commit {commit} — auf diesem Rechner geprüft",
    pruefungOhne: "Ergebnis der Prüfung für den gelesenen Stand: kein Urteil",
    urteil_gruen: "grün",
    urteil_rot: "rot",
    kriteriumKopf: "Akzeptanzkriterium der Karte (Wortlaut):",
    reparaturen: "Die Änderung der Reparaturkarten {karten} zählt zu dieser Karte.",
    aenderungKopf: "Änderung der Karte ({anzahl} Commits):",
    commitKopf: "--- Commit {commit}: {betreff} ---",
    erzeugtWeggelassen: "Als erzeugte Dateien weggelassen (entstehen aus ihren Quellen): {pfade}",
    karteZuGross: "Karte #{karte}: Auftrag mit {zeichen} Zeichen über der Grenze von {grenze} Zeichen",
    antwortLeer: "Die Antwort zur Auftragstreue ist leer",
    antwortOhneKarte: "Die Antwort zur Auftragstreue nennt keine Karte mit Ergebnis: weder einen Fund noch die Zeile `Karte #N: keine Abweichung`",
    kartenOhneErgebnis: "Die Antwort zur Auftragstreue nennt kein Ergebnis für {karten}: weder einen Fund noch die Zeile `Karte #N: keine Abweichung`",
  }),
  en: Object.freeze({
    kartenKopf: "=== Card #{karte}: {titel} ===",
    pruefungMitLauf: "Result of the check for the state read: {urteil} — commit {commit} — run in the build service: {adresse}",
    pruefungLokal: "Result of the check for the state read: {urteil} — commit {commit} — checked on this machine",
    pruefungOhne: "Result of the check for the state read: no verdict",
    urteil_gruen: "green",
    urteil_rot: "red",
    kriteriumKopf: "Acceptance criteria of the card (verbatim):",
    reparaturen: "The change of the repair cards {karten} counts towards this card.",
    aenderungKopf: "Change of the card ({anzahl} commits):",
    commitKopf: "--- Commit {commit}: {betreff} ---",
    erzeugtWeggelassen: "Left out as generated files (built from their sources): {pfade}",
    karteZuGross: "Card #{karte}: brief with {zeichen} characters above the limit of {grenze} characters",
    antwortLeer: "The answer on order fidelity is empty",
    antwortOhneKarte: "The answer on order fidelity names no card with a result: neither a finding nor the line `Karte #N: keine Abweichung`",
    kartenOhneErgebnis: "The answer on order fidelity names no result for {karten}: neither a finding nor the line `Karte #N: keine Abweichung`",
  }),
});
