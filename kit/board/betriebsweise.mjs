// SPDX-License-Identifier: MIT
/**
 * board/betriebsweise.mjs — wie ein Projekt arbeitet: Anstoss und Ort (Issue #3838, Plan #3837 E1
 * bis E6, E10, Anforderung #3539).
 *
 * `betriebsweise` ist die eine Berechnung hinter `board.mjs operating-model` und der Auskunft in den
 * Einstellungen der App. Sie liest weder Datei noch Prozess: Config, Rechner, Fassung und Sprache
 * reicht der Aufrufer herein. Die Texte der Werte stehen in beiden Sprachen nur hier; die Listen
 * `ANSTOSS_TEXTE` und `ORT_TEXTE` nennen jeden moeglichen, damit die Doku-Seite sich daran abgleicht.
 *
 * Erwartet wird die Config mit deutschen Schluesseln (`normalisiereConfig` aus config-namen.mjs).
 *
 * Dieses Modul importiert nur `./strenge.mjs`, damit tools/sync-blobs.mjs es in kit/settings.mjs
 * einbetten kann.
 *
 * QUELLE DER WAHRHEIT: Diese Datei wird im Kit-Repo (claude-workflow-kit) gepflegt.
 * Aenderungen ausschliesslich hier vornehmen, danach `node tools/sync-blobs.mjs`.
 */

import { istBeimAnbieter, taktgeberVon, vorarbeitGilt } from "./strenge.mjs";

const paar = (de, en) => Object.freeze({ de, en });

/** Die Ueberschrift der Auskunft und die Beschriftungen ihrer Zeilen (E10). */
export const BESCHRIFTUNGEN = Object.freeze({
  ueberschrift: paar("So arbeitet dieses Projekt", "How this project works"),
  anstoss: paar("Anstoß", "Start"),
  ort: paar("Ort", "Location"),
});

const VON_HAND = paar("von Hand", "by hand");
const MIT_VORARBEIT = paar(", mit Vorarbeit", ", with preparation");

/** Die moeglichen Ausbaustufen: Die erste gilt immer, wenn der Taktgeber arbeitet (E3). */
const STUFEN = Object.freeze([
  Object.freeze({ stufen: Object.freeze([1]), text: paar("Taktgeber, Ausbaustufe 1", "Pacer, stage 1") }),
  Object.freeze({ stufen: Object.freeze([1, 2]), text: paar("Taktgeber, Ausbaustufen 1 und 2", "Pacer, stages 1 and 2") }),
  Object.freeze({ stufen: Object.freeze([1, 3]), text: paar("Taktgeber, Ausbaustufen 1 und 3", "Pacer, stages 1 and 3") }),
  Object.freeze({ stufen: Object.freeze([1, 2, 3]), text: paar("Taktgeber, Ausbaustufen 1, 2 und 3", "Pacer, stages 1, 2 and 3") }),
]);

/** Die Orte (E5). „Auf einem eigenen Server“ kommt erst mit #3437. */
const ORTE = Object.freeze({
  "dieser-rechner": paar("auf diesem Rechner", "on this computer"),
  "anderer-rechner": paar("auf einem anderen Rechner im Projekt", "on another computer in the project"),
  anbieter: paar("beim Anbieter", "at the provider"),
});

/** Warum ein eingeschalteter Taktgeber hier nichts anstoesst (E4). */
const HINWEISE = Object.freeze({
  "kein-rechner": paar(
    "Eingeschaltet, aber es ist kein Rechner bestimmt, der von selbst arbeitet.",
    "Switched on, but no computer has been chosen to work on its own."),
  community: paar(
    "Das selbsttätige Arbeiten gehört nicht zu dieser Ausgabe des Kits.",
    "Working on its own is not part of this edition of the kit."),
});

const jeSprache = (liste) => Object.freeze({ de: Object.freeze(liste("de")), en: Object.freeze(liste("en")) });

/** Alle moeglichen Texte des Anstosses je Sprache. */
export const ANSTOSS_TEXTE = jeSprache((s) => {
  const stufen = STUFEN.map(({ text }) => text[s]);
  return [VON_HAND[s], ...stufen, ...stufen.map((text) => text + MIT_VORARBEIT[s])];
});

/** Alle moeglichen Texte des Orts je Sprache. */
export const ORT_TEXTE = jeSprache((s) => Object.values(ORTE).map((text) => text[s]));

/**
 * Der Rechner aus `pacer.machine`: nur eine Zeichenkette zaehlt, ohne Leerraum am Rand; leer heisst
 * keiner (`null`).
 *
 * SYNC: taktgeberRechner in kit/board/taktgeber-zeitplan.mjs und vorpruefung in
 * kit/night/taktgeber.mjs lesen ihn ebenso; beide lassen sich nicht einbetten.
 */
function rechnerDesTaktgebers(taktgeber) {
  const name = typeof taktgeber.rechner === "string" ? taktgeber.rechner.trim() : "";
  return name === "" ? null : name;
}

/** Der Grund, aus dem der eingeschaltete Taktgeber nichts anstoesst, sonst `null` (E4). */
function hindernis(taktgeber, taktgeberRechner, fassung) {
  if (taktgeber.eingeschaltet !== true) return null;
  if (fassung === "community") return "community";
  return taktgeberRechner === null ? "kein-rechner" : null;
}

/** Der Anstoss eines arbeitenden Taktgebers: seine Ausbaustufen und die Vorarbeit (E3). */
function taktgeberAnstoss(taktgeber, vorarbeit, s) {
  const { stufen, text } = STUFEN.find((e) =>
    e.stufen.includes(2) === (taktgeber.stufe2 === true) && e.stufen.includes(3) === (taktgeber.stufe3 === true));
  return { art: "taktgeber", stufen: [...stufen], vorarbeit, text: text[s] + (vorarbeit ? MIT_VORARBEIT[s] : "") };
}

/** Der Schluessel des Orts aus ORTE; der Anbieter geht vor (E5). */
function ortArt(beimAnbieter, arbeitet, hier) {
  if (beimAnbieter) return "anbieter";
  return arbeitet && !hier ? "anderer-rechner" : "dieser-rechner";
}

/**
 * Die Betriebsweise eines Projekts, gelesen am Rechner `rechner` (Kennung aus `rechnerErmitteln`) in
 * der Ausgabe `fassung` (`community` oder `pro`). `sprache` ist `de` oder `en`, sonst gilt `de`.
 *
 * `hinweis` nennt, warum trotz eingeschaltetem Taktgeber „von Hand“ gilt, sonst `null`. `zeile` traegt,
 * was die App zeigt: Anstoss und Ort, beim Anbieter nur den Ort (E6); das Feld `anstoss` steht auch
 * dort. `rechner` und `taktgeberRechner` sind Kennungen und gehoeren nicht in die App (E8).
 */
export function betriebsweise({ config, rechner, fassung, sprache }) {
  const s = sprache === "en" ? "en" : "de";
  const taktgeber = taktgeberVon(config);
  const taktgeberRechner = rechnerDesTaktgebers(taktgeber);
  const grund = hindernis(taktgeber, taktgeberRechner, fassung);
  const arbeitet = taktgeber.eingeschaltet === true && grund === null;
  const beimAnbieter = istBeimAnbieter(config);

  const anstoss = arbeitet
    ? taktgeberAnstoss(taktgeber, vorarbeitGilt(config), s)
    : { art: "von-hand", stufen: [], vorarbeit: false, text: VON_HAND[s] };
  const art = ortArt(beimAnbieter, arbeitet, rechner === taktgeberRechner);
  const ort = { art, text: ORTE[art][s] };

  const ortZeile = `${BESCHRIFTUNGEN.ort[s]}: ${ort.text}`;
  return {
    anstoss,
    ort,
    beimAnbieter,
    rechner,
    taktgeberRechner,
    hinweis: grund === null ? null : { art: grund, text: HINWEISE[grund][s] },
    zeile: beimAnbieter ? ortZeile : `${BESCHRIFTUNGEN.anstoss[s]}: ${anstoss.text} · ${ortZeile}`,
  };
}
