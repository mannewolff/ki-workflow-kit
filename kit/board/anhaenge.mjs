// SPDX-License-Identifier: MIT
/**
 * board/anhaenge.mjs — wohin die Anhaenge einer Idee gehen und welche Grenzen gelten (Issue #4139, Plan #4134
 * A1, A2, A10) und ob ein Anhang angekuendigt und gelesen ist (Issue #4138, A7, A8, E2, E3, E8, Regel
 * `R-idea-attachments`). Die eine Stelle, die das auswertet.
 *
 * Fuer Anhaenge der Tafel steht es in zwei Kommentaren, damit jeder Rechner dasselbe sieht:
 *
 * - `## Neue Anhänge` (en `## New attachments`) kuendigt nach dem Hochladen an. Er zaehlt nur von einer
 *   berechtigten Person (`berechtigtBelegt`): Sonst oeffnete ein Fremder die Klaerung immer wieder.
 * - `## Anhänge gelesen` (en `## Attachments read`) vermerkt nach dem Klaeren je Anhang „gelesen“ oder „nicht
 *   gelesen“ mit einem Grund aus `ANHANG_GRUENDE`. Er zaehlt nur mit `vonKi: true`: Sonst gaebe ein Fremder
 *   einen Anhang als gelesen aus.
 *
 * Beide tragen lesbare Zeilen und darunter einen Block `json kit-anhaenge` mit `[{ "id", "name" }]`, im
 * Lesevermerk dazu `gelesen` und `grund`. Gelesen wird nur der Block: Ein Name darf jedes Zeichen enthalten.
 *
 * Fuer Dateien, die die App in die Ablage gelegt hat, steht es in `.lesestand.json` in dieser Ablage: unter
 * `ablage` je Datei nach Name, ohne `gelesen` noch ungelesen. Eine Datei, die dort fehlt, stammt nicht aus der
 * App und oeffnet nichts. Unter `tafel` stehen nach Kennung Anhaenge der Tafel, deren Vermerk die Tafel nicht dem
 * Kit zuschreibt (E8). Unter `geladen` steht je Datei, die das Kit von der Karte geladen hat, die Kennung ihres
 * Anhangs: Der Name allein sagt es nicht, zwei Anhaenge duerfen gleich heissen (Issue #4181).
 *
 * Dieses Modul fragt die Tafel nie selbst und importiert board/triage.mjs nicht, das auf ihm aufbaut; den Pfad der
 * Ablage, die Grenzen der Tafel, den Weg im Projekt und die Wahl des Wegs aus dem Pro-Teil nennt der Aufrufer.
 *
 * QUELLE DER WAHRHEIT: Diese Datei wird im Kit-Repo (claude-workflow-kit) gepflegt.
 * Aenderungen ausschliesslich hier vornehmen, danach `node tools/sync-blobs.mjs`.
 */

import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { extname, join } from "node:path";

import { BoardError } from "./grundlagen.mjs";
import { nurVomBerechtigten, nurVomKit } from "./herkunft.mjs";
import { leseMarker, markerName, prozessSprache, text } from "./namen.mjs";
import { TEXTE } from "../texte/board-anhaenge.mjs";

const t = (schluessel, werte = {}) => text(TEXTE, schluessel, werte);

/** Die festen Gruende fuer „nicht gelesen“ (A7); die App zeigt zu jedem ihren eigenen Satz. */
export const ANHANG_GRUENDE = Object.freeze(["kennwort", "art", "fehlt", "zu-gross", "nicht-ladbar", "teilweise", "unlesbar"]);

/** Der Lesestand in der Ablage einer Idee, nicht versioniert (E2). */
export const LESESTAND_DATEI = ".lesestand.json";

const istObjekt = (wert) => wert !== null && typeof wert === "object" && !Array.isArray(wert);
const istText = (wert) => typeof wert === "string" && wert.trim() !== "";

/**
 * Was ein Eintrag ueber das Lesen sagt: `{ gelesen, grund }`, sonst `null`. „Gelesen“ heisst ganz gelesen und
 * traegt darum keinen Grund, „nicht gelesen“ traegt einen festen. Ohne Angabe ist `gelesen` `null`.
 */
function leseAngabe({ gelesen = null, grund = null }) {
  if (gelesen === false) return ANHANG_GRUENDE.includes(grund) ? { gelesen, grund } : null;
  return (gelesen === null || gelesen === true) && grund === null ? { gelesen, grund } : null;
}

/** Ein Anhang der Tafel `{ id, name }`, sonst `null`; die Kennung immer als Text. */
function tafelAnhang(roh) {
  if (!istObjekt(roh) || !istText(roh.name) || !(istText(roh.id) || Number.isInteger(roh.id))) return null;
  return { id: String(roh.id), name: roh.name };
}

/** Ein Anhang der Tafel mit seinem Lesestand, sonst `null`; ohne Angabe zum Lesen sagt er nichts. */
function tafelGelesen(roh) {
  const anhang = tafelAnhang(roh);
  const angabe = anhang && leseAngabe(roh);
  return angabe && angabe.gelesen !== null ? { ...anhang, ...angabe } : null;
}

/** Eine Datei aus der App in der Ablage, sonst `null`; ohne Angabe zum Lesen ist sie noch ungelesen. */
function ablageDatei(roh) {
  const angabe = istObjekt(roh) && istText(roh.name) ? leseAngabe(roh) : null;
  return angabe && { name: roh.name, ...angabe };
}

/** Die Angabe der Sitzung zu einem Anhang `{ name, gelesen, grund }` (Issue #4141); `null`, wenn sie nicht sagt, ob er gelesen ist. */
export function angabeLesen(roh) {
  const angabe = ablageDatei(roh);
  return angabe === null || angabe.gelesen === null ? null : angabe;
}

/** Die Eintraege zum Schreiben in der Form von `form`, je `schluessel` hoechstens einer; sonst ein Fehler. */
function gepruefte(eintraege, form, schluessel) {
  const gesehen = new Set();
  return eintraege.map((roh) => {
    const eintrag = form(roh);
    if (eintrag === null) throw new BoardError(t("eintragUngueltig", { eintrag: JSON.stringify(roh) }));
    if (gesehen.has(eintrag[schluessel])) throw new BoardError(t("eintragDoppelt", { name: eintrag.name }));
    gesehen.add(eintrag[schluessel]);
    return eintrag;
  });
}

// ============================================================
// Der Rahmen
// ============================================================

/** Hoechstens so gross ist ein Anhang (10 MB), hoechstens so viele traegt eine Idee; die Tafel kann beides nur senken. */
export const ANHANG_MAX_BYTES = 10 * 1024 * 1024;
export const ANHANG_MAX_ANZAHL = 20;

// Je Art mit Kennung am Anfang ihre Endungen und die Probe an den ersten Bytes, als latin1 gelesen.
const KENNUNGEN = [
  { endungen: [".png"], passt: (kopf) => kopf.startsWith("\u0089PNG\r\n\u001a\n") },
  { endungen: [".jpg", ".jpeg"], passt: (kopf) => kopf.startsWith("\u00ff\u00d8\u00ff") },
  { endungen: [".gif"], passt: (kopf) => kopf.startsWith("GIF87a") || kopf.startsWith("GIF89a") },
  { endungen: [".webp"], passt: (kopf) => kopf.startsWith("RIFF") && kopf.startsWith("WEBP", 8) },
  { endungen: [".pdf"], passt: (kopf) => kopf.startsWith("%PDF-") },
];
const TEXT_ENDUNGEN = new Set([".txt", ".md"]);

/** Die erlaubten Endungen, klein geschrieben mit Punkt. */
export const ANHANG_ARTEN = Object.freeze([...KENNUNGEN.flatMap((k) => k.endungen), ...TEXT_ENDUNGEN]);

/** Der Ort `{ ort, grund }` ohne Hochladen an die Tafel (A2). */
function ortOhneTafel({ vorarbeit, taktgeberRechner, rechner, beimAnbieter }) {
  if (beimAnbieter) return { ort: "keine", grund: "anbieter" };
  if (!vorarbeit.gilt) return { ort: "ablage", grund: null };
  const bestimmt = (taktgeberRechner ?? "").trim();
  if (bestimmt === "") return { ort: "keine", grund: "kein-rechner" };
  return bestimmt === rechner ? { ort: "ablage", grund: null } : { ort: "keine", grund: "anderer-rechner" };
}

/**
 * Der Rahmen fuer Anhaenge einer Idee: `{ ort, grund, arten, maxBytes, maxAnzahl, nachgebbar }`.
 *
 * `ort` ist `tafel`, sobald die Tafel ihre Grenzen nennt; sonst `ablage`, wenn das Projekt seine Ideen auf diesem
 * Rechner klaert, sonst `keine` mit `grund`: `anbieter`, `kein-rechner` (noch keiner bestimmt) oder
 * `anderer-rechner`. `nachgebbar` sagt allein, ob der Weg der Idee noch offen ist, nicht, ob es einen Ort gibt.
 *
 * @param {object} angaben
 * @param {?{ maxBytes: number, maxAnzahl: number }} [angaben.grenzen] aus `anhangGrenzen()` am Tracker; `null` ohne
 *   Hochladen. Ein gescheiterter Abruf ist nicht `null`, der Aufrufer meldet ihn als Fehler.
 * @param {{ gilt: boolean }} angaben.vorarbeit aus `vorarbeitAus`; gilt sie nicht, gilt „Selbst besprechen“
 * @param {string} [angaben.taktgeberRechner] der Rechner aus `pacer.machine`
 * @param {string} angaben.rechner dieser Rechner (`rechnerErmitteln`)
 * @param {boolean} [angaben.beimAnbieter]
 * @param {?object} [angaben.stand] aus `standLesen`; ohne bei einer neuen Idee
 * @param {?object} [angaben.wahl] aus `gewaehlterWeg`
 */
export function anhangRahmen({ grenzen = null, vorarbeit, taktgeberRechner = "", rechner, beimAnbieter = false, stand = null, wahl = null }) {
  return {
    ...(grenzen === null ? ortOhneTafel({ vorarbeit, taktgeberRechner, rechner, beimAnbieter }) : { ort: "tafel", grund: null }),
    arten: ANHANG_ARTEN,
    maxBytes: Math.min(ANHANG_MAX_BYTES, grenzen?.maxBytes ?? ANHANG_MAX_BYTES),
    maxAnzahl: Math.min(ANHANG_MAX_ANZAHL, grenzen?.maxAnzahl ?? ANHANG_MAX_ANZAHL),
    nachgebbar: !stand?.bahn && !stand?.ergebnis && !wahl,
  };
}

/** Passt der Inhalt zur Endung? Text traegt keine der Kennungen und kein Nullbyte. */
function inhaltPasst(endung, bytes) {
  const kopf = Buffer.from(bytes.subarray(0, 12)).toString("latin1");
  const art = KENNUNGEN.find((k) => k.passt(kopf));
  return TEXT_ENDUNGEN.has(endung) ? art === undefined && !bytes.includes(0) : art?.endungen.includes(endung) === true;
}

/**
 * Warum die Datei `{ name, bytes }` kein Anhang sein darf: `art` (Endung nicht erlaubt), `zu-gross` oder `inhalt`
 * (die ersten Bytes passen nicht zur Endung, A4), sonst `null`. Die Anzahl prueft der Aufrufer, er kennt die uebrigen.
 */
export function anhangMangel({ name, bytes }, { arten, maxBytes }) {
  const endung = extname(name).toLowerCase();
  if (!arten.includes(endung)) return "art";
  if (bytes.length > maxBytes) return "zu-gross";
  return inhaltPasst(endung, bytes) ? null : "inhalt";
}

// ============================================================
// Die beiden Kommentare
// ============================================================

/** Ein Name in einer lesbaren Zeile: Steuerzeichen und Zeilenumbrueche braechen sonst die Form des Kommentars. */
const einzeilig = (name) => name.replaceAll(/[\p{Cc}\u2028\u2029]+/gu, " ");

/** JSON in einer Zeile; U+2028 und U+2029 trennen fuer die Leser des Kits Zeilen und stehen darum maskiert. */
const jsonZeile = (daten) => JSON.stringify(daten).replaceAll("\u2028", String.raw`\u2028`).replaceAll("\u2029", String.raw`\u2029`);

function kommentarText(sache, anhaenge, zeile) {
  if (anhaenge.length === 0) throw new BoardError(t("keinAnhang"));
  return `${markerName(sache, prozessSprache())}\n\n${anhaenge.map(zeile).join("\n")}\n\n\`\`\`json kit-anhaenge\n${jsonZeile(anhaenge)}\n\`\`\`\n`;
}

const BLOCK = /^```json kit-anhaenge[ \t]*\r?\n([\s\S]*?)\r?\n```[ \t]*$/m;

/** Die Eintraege des Kommentars `sache` in der Form von `form`; ein anderer Kommentar und was nicht passt, liefern keine. */
function eintraegeAus(kommentar, sache, form) {
  const koerper = String(kommentar.body ?? "");
  const kopf = leseMarker(koerper.split(/\r\n|\r|\n/).find((z) => z.trim() !== ""));
  if (kopf?.sache !== sache || kopf.rest.trim() !== "") return [];
  try {
    const daten = JSON.parse(BLOCK.exec(koerper)?.[1] ?? "[]");
    return Array.isArray(daten) ? daten.map((roh) => form(roh)).filter((e) => e !== null) : [];
  } catch {
    return [];
  }
}

/** Der Kommentar `## Neue Anhänge` zu `[{ id, name }]` in der Projektsprache. */
export function ankuendigungText(anhaenge) {
  return kommentarText("neueAnhaenge", gepruefte(anhaenge, tafelAnhang, "id"), ({ name }) => `- ${einzeilig(name)}`);
}

/** Der Kommentar `## Anhänge gelesen` zu `[{ id, name, gelesen, grund? }]` in der Projektsprache. */
export function lesevermerkText(anhaenge) {
  const eintraege = gepruefte(anhaenge, tafelGelesen, "id")
    .map(({ grund, ...rest }) => (grund === null ? rest : { ...rest, grund }));
  return kommentarText("anhaengeGelesen", eintraege, ({ name, gelesen, grund }) => (gelesen
    ? t("zeileGelesen", { name: einzeilig(name) })
    : t("zeileNichtGelesen", { name: einzeilig(name), grund: t(grund) })));
}

/** Die angekuendigten Anhaenge `[{ id, name }]` in Zeitfolge; nur Ankuendigungen einer berechtigten Person zaehlen. */
export const ankuendigungenLesen = (kommentare) => nurVomBerechtigten(kommentare)
  .flatMap((k) => eintraegeAus(k, "neueAnhaenge", tafelAnhang));

/** Die Angaben der Lesevermerke `[{ id, name, gelesen, grund }]` in Zeitfolge; nur Vermerke des Kits zaehlen. */
export const lesevermerkeLesen = (kommentare) => nurVomKit(kommentare)
  .flatMap((k) => eintraegeAus(k, "anhaengeGelesen", tafelGelesen));

// ============================================================
// Der Lesestand in der Ablage
// ============================================================

/** Die Liste `feld` der Datei; ein Eintrag, der nicht passt, macht sie unlesbar, sonst ginge er beim Schreiben verloren. */
function listeAus(daten, feld, form) {
  const liste = daten[feld] ?? [];
  const eintraege = Array.isArray(liste) ? liste.map((roh) => form(roh)) : [null];
  if (eintraege.includes(null)) throw new Error(feld);
  return eintraege;
}

/**
 * Der Lesestand der Ablage `verzeichnis`: `{ ablage: [{ name, gelesen, grund }], tafel: [{ id, name, gelesen,
 * grund }], geladen: [{ id, name }] }`. Fehlt die Datei, sind alle leer: Dann stammt keine Datei der Ablage aus der
 * App. Eine unlesbare ist ein Fehler, der sie nennt.
 */
export function lesestandLesen(verzeichnis) {
  const datei = join(verzeichnis, LESESTAND_DATEI);
  try {
    const daten = JSON.parse(readFileSync(datei, "utf-8"));
    if (!istObjekt(daten)) throw new Error("JSON");
    return {
      ablage: listeAus(daten, "ablage", ablageDatei),
      tafel: listeAus(daten, "tafel", tafelGelesen),
      geladen: listeAus(daten, "geladen", tafelAnhang),
    };
  } catch (e) {
    if (e.code === "ENOENT") return { ablage: [], tafel: [], geladen: [] };
    throw new BoardError(t("lesestandUnlesbar", { datei, fehler: e.message }));
  }
}

/** `alt` mit den Eintraegen aus `neu`; je `schluessel` gilt der neue, an der Stelle des alten. */
const ergaenzt = (alt, neu, schluessel) => [...new Map([...alt, ...neu].map((e) => [e[schluessel], e])).values()];

/**
 * Traegt Eintraege in den Lesestand der Ablage `verzeichnis` ein und liefert ihn; die uebrigen bleiben. Eine Datei
 * ohne `gelesen` kommt neu aus der App und gilt als ungelesen, auch wenn ihr Name schon dort steht. `geladen` nennt
 * je Dateiname in der Ablage die Kennung des Anhangs, aus dem sie stammt. Ein ungueltiger Eintrag und eine
 * unlesbare Datei sind ein Fehler, dann bleibt alles, wie es ist.
 */
export function lesestandErgaenzen(verzeichnis, { ablage = [], tafel = [], geladen = [] }) {
  const neu = {
    ablage: gepruefte(ablage, ablageDatei, "name"),
    tafel: gepruefte(tafel, tafelGelesen, "id"),
    geladen: gepruefte(geladen, tafelAnhang, "name"),
  };
  const alt = lesestandLesen(verzeichnis);
  const stand = {
    ablage: ergaenzt(alt.ablage, neu.ablage, "name"),
    tafel: ergaenzt(alt.tafel, neu.tafel, "id"),
    geladen: ergaenzt(alt.geladen, neu.geladen, "name"),
  };
  const datei = join(verzeichnis, LESESTAND_DATEI);
  const zwischen = `${datei}.${process.pid}.tmp`;
  mkdirSync(verzeichnis, { recursive: true });
  try {
    writeFileSync(zwischen, `${JSON.stringify(stand, null, 2)}\n`, "utf-8");
    renameSync(zwischen, datei);
  } finally {
    rmSync(zwischen, { force: true });
  }
  return stand;
}

// ============================================================
// Angekuendigt und gelesen
// ============================================================

/**
 * Je bekanntem Anhang einer Idee `{ ort, id, name, angekuendigt, gelesen, grund }`: zuerst die der Tafel (`ort:
 * "tafel"`, nach Kennung), dann die Dateien aus der App in der Ablage (`ort: "ablage"`, `id: null`). `gelesen` ist
 * `null`, solange nichts Geltendes ihn nennt. `angekuendigt: false` traegt ein Anhang, den nur ein Lesevermerk oder
 * der Lesestand nennt, etwa einer aus dem Leitstand (E3).
 *
 * @param {object[]} kommentare die der Karte in Zeitfolge, mit den Angaben der Tafel zur Herkunft
 * @param {object} [lesestand] aus `lesestandLesen`
 * @param {boolean} [selbstBesprechen] gilt auf diesem Rechner der Weg „Selbst besprechen“? Nur dann zaehlt der
 *   Lesestand fuer Anhaenge der Tafel (E8).
 */
export function anhaengeStand({ kommentare, lesestand = { ablage: [], tafel: [] }, selbstBesprechen = false }) {
  const tafel = new Map(ankuendigungenLesen(kommentare)
    .map(({ id, name }) => [id, { ort: "tafel", id, name, angekuendigt: true, gelesen: null, grund: null }]));
  const vermerke = [...(selbstBesprechen === true ? lesestand.tafel : []), ...lesevermerkeLesen(kommentare)];
  for (const { id, name, gelesen, grund } of vermerke) {
    tafel.set(id, { ort: "tafel", id, name, angekuendigt: false, ...tafel.get(id), gelesen, grund });
  }
  return [...tafel.values(), ...lesestand.ablage.map((datei) => ({ ort: "ablage", id: null, angekuendigt: true, ...datei }))];
}

/** Die ungelesenen Anhaenge aus `anhaengeStand`: angekuendigt und nirgends geltend vermerkt. „Nicht gelesen“ mit Grund gilt als bearbeitet. */
export const ungeleseneAnhaenge = (angaben) => anhaengeStand(angaben).filter((a) => a.angekuendigt && a.gelesen === null);
