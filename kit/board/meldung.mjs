// SPDX-License-Identifier: MIT
/**
 * board/meldung.mjs — die Form einer Meldung an den PO (Issue #2294, Plan #2238 A3, E5, E8;
 * Fachplan #1821, Kriterien 1 und 2): oben der Teil fuer ihn, darunter getrennt die Einzelheiten
 * fuer den Support. Die Form baut allein dieser Baustein, damit sie nicht in jedem Modul
 * nachgebaut wird (E8). Dazu die eine Form einer Halt-Frage (Issue #2334, Plan #2310 A1, E1, E3):
 * bauen, lesen und pruefen, damit am Board und in der App dieselbe Quelle steht.
 *
 * QUELLE DER WAHRHEIT: Diese Datei wird im Kit-Repo (claude-workflow-kit) gepflegt.
 * Aenderungen ausschliesslich hier vornehmen, danach `node tools/sync-blobs.mjs`.
 */

import { MARKER, leseMarker, markerName, prozessSprache, text } from "./namen.mjs";

// Die Texte an den Menschen liegen unter kit/texte/board-meldung.mjs (E8).
import { TEXTE } from "../texte/board-meldung.mjs";
import { BEGRIFFE } from "../texte/entwicklerbegriffe.mjs";

export { TEXTE };

// Trennt in der Halt-Frage Name und Folge einer Moeglichkeit und Nummer und Grund der Empfehlung (E1).
const TRENNER = " — ";
const MOEGLICHKEIT = /^(\d+)\. (.+?) — (.+)$/;
const EMPFEHLUNG = /^(\d+) — (.+)$/;
// Eine Frage ohne Auswahl ist keine Entscheidung (Fachplan #2224, Kriterium 1: nummerierte Moeglichkeiten).
const MINDEST_MOEGLICHKEITEN = 2;

const TRENNUNG = Object.freeze({
  board: (zeile) => `### ${zeile}\n\n`,
  konsole: (zeile) => `${zeile}:\n`,
});

/**
 * Die Meldung als Text. `kopf` bleibt erste Zeile, weil Kit und Leitstand einen Kommentar an ihr
 * erkennen (E5); ohne ihn beginnt die Meldung mit `was`. `handlungen` stehen nummeriert in ihrer
 * Folge, eine leere Liste ergibt den Satz, dass nichts zu tun ist, `null` laesst die Liste weg
 * (die Halt-Frage traegt ihre Moeglichkeiten selbst). `ziel` ist `board` oder
 * `konsole` und bestimmt die Form der Trennzeile; ohne `einzelheiten` entfaellt sie.
 */
export function meldungBauen({ kopf, was, handlungen = [], einzelheiten, ziel }) {
  const teile = [kopf, was, handlungsListe(handlungen)].filter(Boolean);
  if (einzelheiten) teile.push(TRENNUNG[ziel](markerName("einzelheiten", prozessSprache())) + einzelheiten);
  return teile.join("\n\n");
}

function handlungsListe(handlungen) {
  if (handlungen === null) return null;
  if (handlungen.length === 0) return text(TEXTE, "poNichtsZuTun");
  return handlungen.map((handlung, i) => `${i + 1}. ${handlung}`).join("\n");
}

function frageAlsText({ frage, moeglichkeiten, empfehlung, keineEmpfehlung }, sprache) {
  const liste = moeglichkeiten.map((m, i) => `${i + 1}. ${m.name}${TRENNER}${m.folge}`).join("\n");
  const schluss = empfehlung
    ? `${markerName("haltEmpfehlung", sprache)} ${empfehlung.nummer}${TRENNER}${empfehlung.grund}`
    : `${markerName("haltOhneEmpfehlung", sprache)} ${keineEmpfehlung}`;
  return [`${markerName("haltFrage", sprache)} ${frage}`, liste, schluss].join("\n\n");
}

/**
 * Die Meldung eines Halts an einer Entscheidung. Unter `kopf` steht `worum`, dann je Eintrag von
 * `fragen` die Frage, ihre nummerierten Moeglichkeiten und die Empfehlung; darunter getrennt die
 * `einzelheiten`. Eine Frage ist `{ frage, moeglichkeiten: [{ name, folge }], empfehlung: { nummer,
 * grund } }` oder traegt statt `empfehlung` den Satz `keineEmpfehlung`. Der `folgesatz` ist eine
 * Erkennungszeile des Durchlaufs und steht deshalb als letzte eigene Zeile im technischen Teil.
 */
export function haltMeldungBauen({ kopf, worum, fragen, folgesatz, einzelheiten, ziel }) {
  const sprache = prozessSprache();
  return meldungBauen({
    kopf,
    was: [worum, ...fragen.map((f) => frageAlsText(f, sprache))].join("\n\n"),
    handlungen: null,
    einzelheiten: [einzelheiten, folgesatz].filter(Boolean).join("\n\n"),
    ziel,
  });
}

const EINZELHEITEN_NAMEN = new Set(Object.values(MARKER.einzelheiten).map((n) => n.toLowerCase()));
/** Ob die Zeile den Teil fuer den PO von den Einzelheiten fuer den Support trennt, in beiden Sprachen und Formen. */
export const istTrennzeile = (zeile) => EINZELHEITEN_NAMEN.has(zeile.trim().replace(/^###\s+/, "").replace(/:$/, "").toLowerCase());

/** Die nichtleeren Zeilen des Teils fuer den PO, ohne Kopf: alles vor der Trennzeile. */
export function obereZeilen(meldung) {
  const zeilen = String(meldung ?? "").split(/\r\n|\r|\n/);
  const ende = zeilen.findIndex(istTrennzeile);
  const oben = zeilen.slice(0, ende === -1 ? zeilen.length : ende).map((z) => z.trim()).filter(Boolean);
  return oben[0]?.startsWith("## ") ? oben.slice(1) : oben;
}

/** Der Schluss einer Frage als Teil des Ergebnisses; `null`, wenn er nicht in der Form steht. */
function schlussLesen(zeile, anzahl) {
  const marker = leseMarker(zeile);
  if (marker?.sache === "haltOhneEmpfehlung") return marker.rest.trim() ? { keineEmpfehlung: marker.rest.trim() } : null;
  if (marker?.sache !== "haltEmpfehlung") return null;
  const treffer = EMPFEHLUNG.exec(marker.rest.trim());
  if (!treffer || Number(treffer[1]) < 1 || Number(treffer[1]) > anzahl) return null;
  return { empfehlung: { nummer: Number(treffer[1]), grund: treffer[2] } };
}

/** Die Frage ab `start` und die Zeile dahinter; `null`, wenn sie nicht in der Form steht. */
function frageLesen(zeilen, start) {
  const kopfzeile = leseMarker(zeilen[start]);
  if (kopfzeile?.sache !== "haltFrage" || !kopfzeile.rest.trim()) return null;
  const moeglichkeiten = [];
  let i = start + 1;
  for (; i < zeilen.length; i++) {
    const treffer = MOEGLICHKEIT.exec(zeilen[i]);
    if (Number(treffer?.[1]) !== moeglichkeiten.length + 1) break;
    moeglichkeiten.push({ name: treffer[2], folge: treffer[3] });
  }
  if (moeglichkeiten.length < MINDEST_MOEGLICHKEITEN) return null;
  const schluss = schlussLesen(zeilen[i], moeglichkeiten.length);
  return schluss && { frage: { frage: kopfzeile.rest.trim(), moeglichkeiten, ...schluss }, weiter: i + 1 };
}

/**
 * Worum es geht und die Fragen einer Meldung aus `haltMeldungBauen`, gelesen allein aus dem Teil
 * fuer den PO (E1); `null` fuer jeden Text, der nicht vollstaendig in der Form steht, denn alte
 * Kommentare bleiben bei ihren bisherigen Lesern (A3). Erkannt werden die festen Zeilen beider Sprachen.
 */
export function haltFragenLesen(meldung) {
  const zeilen = obereZeilen(meldung);
  if (leseMarker(zeilen[1])?.sache !== "haltFrage") return null;
  const fragen = [];
  let i = 1;
  while (i < zeilen.length) {
    const gelesen = frageLesen(zeilen, i);
    if (!gelesen) return null;
    fragen.push(gelesen.frage);
    i = gelesen.weiter;
  }
  return { worum: zeilen[0], fragen };
}

const istGefuellt = (wert) => typeof wert === "string" && wert.trim() !== "";
const maskiert = (s) => s.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);

/** Der Text ohne seine erste Stelle in Anfuehrungszeichen; eine nicht geschlossene zaehlt nicht. */
function ohneErsteAnfuehrung(wert) {
  const anfang = wert.search(/[„"]/);
  if (anfang === -1) return wert;
  const ende = wert.indexOf(wert[anfang] === "„" ? "“" : '"', anfang + 1);
  return ende === -1 ? wert : `${wert.slice(0, anfang)} ${wert.slice(ende + 1)}`;
}

/** Die Begriffe der Sprache, die als ganzes Wort im Text stehen; eine unbekannte Sprache gilt als `de`. */
export function begriffeIn(wert, sprache) {
  const rein = ohneErsteAnfuehrung(wert);
  return (BEGRIFFE[sprache] ?? BEGRIFFE.de)
    .filter((b) => new RegExp(String.raw`(?<![\p{L}\p{N}])${maskiert(b)}(?![\p{L}\p{N}])`, "iu").test(rein));
}

/** Die Verstoesse eines einzelnen Texts: fehlt, mehrzeilig oder mit Begriffen der Liste. */
function textFehler(wo, wert, sprache) {
  if (!istGefuellt(wert)) return [text(TEXTE, "haltFormPflicht", { wo })];
  if (/[\r\n]/.test(wert)) return [text(TEXTE, "haltFormEinzeilig", { wo })];
  return begriffeIn(wert, sprache).map((wort) => text(TEXTE, "haltFormBegriff", { wo, wort }));
}

function worumFehler(worum, sprache) {
  const wo = text(TEXTE, "haltStelleWorum");
  const fest = istGefuellt(worum) && (leseMarker(worum)?.sache === "haltFrage" || istTrennzeile(worum) || worum.startsWith("## "));
  return [...textFehler(wo, worum, sprache), ...(fest ? [text(TEXTE, "haltFormFesteZeile", { wo })] : [])];
}

function moeglichkeitFehler(m, frage, nummer, sprache) {
  const wo = text(TEXTE, "haltStelleMoeglichkeit", { frage, nummer });
  return [
    ...textFehler(wo, m?.name, sprache),
    ...(istGefuellt(m?.name) && m.name.includes(TRENNER) ? [text(TEXTE, "haltFormTrenner", { wo, trenner: TRENNER.trim() })] : []),
    ...textFehler(text(TEXTE, "haltStelleFolge", { frage, nummer }), m?.folge, sprache),
  ];
}

function schlussFehler({ moeglichkeiten, empfehlung, keineEmpfehlung }, frage, sprache) {
  const wo = text(TEXTE, "haltStelleFrage", { frage });
  if ((empfehlung == null) === (keineEmpfehlung == null)) return [text(TEXTE, "haltFormEntwederOder", { wo })];
  if (empfehlung == null) return textFehler(text(TEXTE, "haltStelleOhneEmpfehlung", { frage }), keineEmpfehlung, sprache);
  const stelle = text(TEXTE, "haltStelleEmpfehlung", { frage });
  const gueltig = Number.isInteger(empfehlung.nummer) && empfehlung.nummer >= 1 && empfehlung.nummer <= (moeglichkeiten?.length ?? 0);
  return [...(gueltig ? [] : [text(TEXTE, "haltFormNummer", { wo: stelle })]), ...textFehler(stelle, empfehlung.grund, sprache)];
}

function frageFehler(eintrag, frage, sprache) {
  const wo = text(TEXTE, "haltStelleFrage", { frage });
  const liste = Array.isArray(eintrag?.moeglichkeiten) ? eintrag.moeglichkeiten : [];
  return [
    ...textFehler(wo, eintrag?.frage, sprache),
    ...(liste.length < MINDEST_MOEGLICHKEITEN ? [text(TEXTE, "haltFormZuWenige", { wo })] : []),
    ...liste.flatMap((m, i) => moeglichkeitFehler(m, frage, i + 1, sprache)),
    ...schlussFehler(eintrag ?? {}, frage, sprache),
  ];
}

/** Die Verstoesse einer einzelnen Frage gegen dieselbe Form, ohne `worum` (Issue #3892). */
export const frageFormFehler = (frage, sprache = prozessSprache()) => frageFehler(frage, 1, sprache);

/**
 * Die Verstoesse von `{ worum, fragen }` gegen die Form der Halt-Frage, je einer ein Satz; leer
 * heisst: in der Form (E3). Geprueft wird auch jeder Text des oberen Teils gegen die Begriffe der
 * Sprache, je Text ohne die erste Stelle in Anfuehrungszeichen wie in test/kit-po-texte.test.mjs.
 */
export function haltFormFehler(daten, sprache = prozessSprache()) {
  if (daten === null || typeof daten !== "object") return [text(TEXTE, "haltFormKeineAngaben")];
  const fragen = Array.isArray(daten.fragen) ? daten.fragen : [];
  return [
    ...worumFehler(daten.worum, sprache),
    ...(fragen.length === 0 ? [text(TEXTE, "haltFormKeineFrage")] : []),
    ...fragen.flatMap((f, i) => frageFehler(f, i + 1, sprache)),
  ];
}

// Der Name des eingestellten Pruefers `reviewCommand`, wie ihn der Code-Review-Lauf fuehrt.
export const BEFEHL_PRUEFER = "reviewCommand";

/**
 * Der Pruefer, wie er in einem Text am Board steht (Issue #2853): eine Modellkennung oder ein
 * Pruefername, nie ein Aufruf. Ein Aufruf aus `reviewCommand` kann einen Zugangsschluessel als
 * Argument tragen, und den Kommentar liest ein groesserer Kreis als die persoenliche
 * Konfiguration. Ein Wert mit Leerraum oder `=` ist ein Aufruf (aeltere Eintraege der Ablage
 * trugen ihn so) und erscheint als `reviewCommand`; ohne Wert `null`.
 */
export function prueferFuerBoard(pruefer) {
  if (typeof pruefer !== "string" || pruefer.trim() === "") return null;
  const wert = pruefer.trim();
  return /[\s=]/.test(wert) ? BEFEHL_PRUEFER : wert;
}
