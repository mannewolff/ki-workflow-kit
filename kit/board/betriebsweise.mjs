// SPDX-License-Identifier: MIT
/**
 * board/betriebsweise.mjs — wie ein Projekt arbeitet: Anstoss und Ort (Issue #3838, Plan #3837 E1
 * bis E6, E10, Anforderung #3539), dazu das Veroeffentlichen von selbst (Issue #4012, Plan #4000 E15).
 *
 * `betriebsweise` ist die eine Berechnung hinter `board.mjs operating-model` und der Auskunft in den
 * Einstellungen der App. Sie liest weder Datei noch Prozess: Config, Rechner, Fassung und Sprache
 * reicht der Aufrufer herein, ebenso den letzten Befund zur dauerhaften Zustimmung. Die Texte der Werte stehen in beiden Sprachen nur hier; die Listen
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
  veroeffentlichen: paar("Veröffentlichen von selbst", "Publishing on its own"),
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

/** Der Stand der Einstellung zum Veroeffentlichen von selbst und der Zustimmung dazu. */
const VEROEFFENTLICHEN = Object.freeze({
  aus: paar("ausgeschaltet", "switched off"),
  an: paar("eingeschaltet", "switched on"),
  "wirkt-nicht": paar("eingeschaltet, wirkt aber nicht: {grund}", "switched on, but without effect: {grund}"),
  gilt: paar(
    "Zustimmung von {person}, erteilt am {seit}, zuletzt gelesen am {gelesen}",
    "consent by {person}, given on {seit}, last read on {gelesen}"),
  "gilt-nicht": paar("Zustimmung gilt nicht: {grund} (zuletzt gelesen am {gelesen})", "consent does not count: {grund} (last read on {gelesen})"),
  "ohne-befund": paar("Zustimmung nicht lesbar, siehe Aufgabentafel", "consent not readable, see the task board"),
});

/** Warum die eingeschaltete Einstellung nicht wirkt. */
const OHNE_WIRKUNG = Object.freeze({
  fernbetrieb: paar("im Fernbetrieb gibt der Kunde jedes Veröffentlichen selbst frei", "in remote operation the customer approves every publication"),
  community: paar("das selbsttätige Arbeiten gehört nicht zu dieser Ausgabe des Kits", "working on its own is not part of this edition of the kit"),
  "taktgeber-aus": paar("der Taktgeber ist ausgeschaltet", "the pacer is switched off"),
  "umsetzen-aus": paar("der Taktgeber setzt freigegebene Aufgaben nicht von selbst um", "the pacer does not implement approved tasks on its own"),
  "kein-rechner": paar("es ist kein Rechner bestimmt, der von selbst arbeitet", "no computer has been chosen to work on its own"),
});

/** Wo auch eine Zustimmung nichts aendert: Dort bleibt sie ungenannt. */
const OHNE_ZUSTIMMUNG = Object.freeze(["fernbetrieb", "community"]);

/** Warum die Zustimmung nicht gilt, je Grund aus `dauerzustimmungBewerten`; `sonst` steht fuer jeden anderen. */
const ZUSTIMMUNG_GRUENDE = Object.freeze({
  "shared-login": paar(
    "Es ist nicht belegt, dass sich das Kit an der Aufgabentafel mit einer eigenen Anmeldung meldet",
    "There is no proof that the kit uses a sign-in of its own on the task board"),
  "no-approvers": paar("Niemand steht auf der Liste der Freigabeberechtigten", "Nobody is on the list of approvers"),
  "confirmation-missing": paar(
    "An der Aufgabentafel liegt keine Zustimmung einer Person vor, die freigeben darf",
    "There is no consent on the task board from a person allowed to approve"),
  "confirmer-not-eligible": paar(
    "Wer zugestimmt hat, steht nicht mehr auf der Liste der Freigabeberechtigten",
    "Whoever consented is no longer on the list of approvers"),
  sonst: paar("Den Grund nennt die Aufgabentafel", "The task board gives the reason"),
});

const jeSprache = (liste) => Object.freeze({ de: Object.freeze(liste("de")), en: Object.freeze(liste("en")) });

/** Alle moeglichen Texte des Anstosses je Sprache. */
export const ANSTOSS_TEXTE = jeSprache((s) => {
  const stufen = STUFEN.map(({ text }) => text[s]);
  return [VON_HAND[s], ...stufen, ...stufen.map((text) => text + MIT_VORARBEIT[s])];
});

/** Alle moeglichen Texte des Orts je Sprache. */
export const ORT_TEXTE = jeSprache((s) => Object.values(ORTE).map((text) => text[s]));

/** Alle Texte zum Veroeffentlichen von selbst je Sprache, mit Platzhaltern. */
export const VEROEFFENTLICHEN_TEXTE = jeSprache((s) =>
  [VEROEFFENTLICHEN, OHNE_WIRKUNG, ZUSTIMMUNG_GRUENDE].flatMap((texte) => Object.values(texte).map((text) => text[s])));

/** Setzt `werte` in die Platzhalter von `text` ein. */
const einsetzen = (text, werte) => text.replaceAll(/\{(\w+)\}/g, (_, name) => werte[name]);

/** Der Zeitpunkt `iso` in der Ortszeit dieses Rechners. */
function zeitpunkt(iso, s) {
  const d = new Date(iso);
  const zwei = (zahl) => String(zahl).padStart(2, "0");
  const [tag, monat, uhrzeit] = [zwei(d.getDate()), zwei(d.getMonth() + 1), `${zwei(d.getHours())}:${zwei(d.getMinutes())}`];
  return s === "en" ? `${d.getFullYear()}-${monat}-${tag} at ${uhrzeit}` : `${tag}.${monat}.${d.getFullYear()} um ${uhrzeit} Uhr`;
}

const istText = (wert) => typeof wert === "string" && wert.trim() !== "";
const istZeit = (wert) => istText(wert) && !Number.isNaN(Date.parse(wert));

/**
 * Der letzte Befund zur dauerhaften Zustimmung `{ gilt, grund, person, seit, gelesenAm }` aus dem Inhalt der
 * Datei, in der der Taktgeber ihn festhaelt; `null`, wenn keiner darin steht oder er nicht lesbar ist.
 *
 * SYNC: die Form `zustimmung` in kit/night/selbstveroeffentlichung.mjs; ein Pro-Teil laesst sich nicht einbetten.
 */
export function dauerzustimmungAus(inhalt) {
  let befund;
  try {
    befund = JSON.parse(inhalt)?.zustimmung;
  } catch {
    return null;
  }
  if (typeof befund?.gilt !== "boolean" || !istZeit(befund.gelesenAm)) return null;
  return befund.gilt && !(istText(befund.person) && istZeit(befund.seit)) ? null : befund;
}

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

/** Der Schluessel aus OHNE_WIRKUNG, wenn die eingeschaltete Einstellung nicht wirkt, sonst `null`. */
function ohneWirkung(taktgeber, beimAnbieter, grund) {
  if (beimAnbieter) return "fernbetrieb";
  if (grund === "community") return grund;
  if (taktgeber.eingeschaltet !== true) return "taktgeber-aus";
  return taktgeber.stufe3 === true ? grund : "umsetzen-aus";
}

/** Der Befund zur Zustimmung als `{ art, text }`. */
function zustimmungStand(befund, s) {
  if (!befund) return { art: "ohne-befund", text: VEROEFFENTLICHEN["ohne-befund"][s] };
  const gelesen = zeitpunkt(befund.gelesenAm, s);
  if (befund.gilt) return { art: "gilt", text: einsetzen(VEROEFFENTLICHEN.gilt[s], { person: befund.person, seit: zeitpunkt(befund.seit, s), gelesen }) };
  const grund = Object.hasOwn(ZUSTIMMUNG_GRUENDE, String(befund.grund)) ? befund.grund : "sonst";
  return { art: "gilt-nicht", text: einsetzen(VEROEFFENTLICHEN["gilt-nicht"][s], { grund: ZUSTIMMUNG_GRUENDE[grund][s], gelesen }) };
}

/**
 * Das Veroeffentlichen von selbst als `{ art, text }`; `art` ist `aus`, `wirkt-nicht` oder der Stand der
 * Zustimmung (`gilt`, `gilt-nicht`, `ohne-befund`). `hindert` ist der Schluessel aus `ohneWirkung`.
 */
function selbstVeroeffentlichen(taktgeber, hindert, befund, s) {
  if (taktgeber.veroeffentlichen !== true) return { art: "aus", text: VEROEFFENTLICHEN.aus[s] };
  const zustimmung = zustimmungStand(befund, s);
  if (hindert === null) return { art: zustimmung.art, text: `${VEROEFFENTLICHEN.an[s]}; ${zustimmung.text}` };
  const text = einsetzen(VEROEFFENTLICHEN["wirkt-nicht"][s], { grund: OHNE_WIRKUNG[hindert][s] });
  return { art: "wirkt-nicht", text: OHNE_ZUSTIMMUNG.includes(hindert) ? text : `${text}; ${zustimmung.text}` };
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
 * was die App zeigt: Anstoss, Ort und das Veroeffentlichen von selbst, beim Anbieter ohne den Anstoss
 * (E6); das Feld `anstoss` steht auch dort. `dauerzustimmung` ist der Befund aus `dauerzustimmungAus`;
 * das Feld `veroeffentlichen` nennt ihn mit dem Stand der Einstellung. `rechner` und `taktgeberRechner` sind Kennungen und gehoeren nicht in die App (E8).
 */
export function betriebsweise({ config, rechner, fassung, sprache, dauerzustimmung = null }) {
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
  const veroeffentlichen = selbstVeroeffentlichen(taktgeber, ohneWirkung(taktgeber, beimAnbieter, grund), dauerzustimmung, s);

  const gezeigt = { ...(beimAnbieter ? {} : { anstoss }), ort, veroeffentlichen };
  return {
    anstoss,
    ort,
    beimAnbieter,
    rechner,
    taktgeberRechner,
    hinweis: grund === null ? null : { art: grund, text: HINWEISE[grund][s] },
    veroeffentlichen,
    zeile: Object.entries(gezeigt).map(([name, { text }]) => `${BESCHRIFTUNGEN[name][s]}: ${text}`).join(" · "),
  };
}
