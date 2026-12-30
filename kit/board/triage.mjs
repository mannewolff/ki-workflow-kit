// SPDX-License-Identifier: MIT
/**
 * board/triage.mjs — das Mechanische von /triage (Issue #1628, Plan #1623 A2–A6, A10–A12, E1,
 * E5): ob `/triage` an einer Karte beginnen darf, was in der Ablage `.claude/ideas/<N>/` einer
 * Idee liegt, wie weit der geklaerte Stand im Body der Idee ist und ob ein neuer Body den Text
 * der Idee und die bestaetigten Punkte behaelt.
 *
 * Ohne eigenen Board-Zugriff; den Zugriff traegt der Einstieg in kit/board.mjs, `issue triage`,
 * und reicht ihn fuer die Anhaenge als Tracker herein. Gespraechsfuehrung, Empfehlung und Bahnvorschlag sind Urteil
 * der Session und stehen im Skill, nicht hier (A2). `ablageAbschliessen` raeumt die Ablage,
 * sobald der gewaehlte Weg begonnen hat (`--finish`, Issue #1629, A13, E2). `ablageFuellen`
 * und `anhaengeHolen` laden die Anhaenge einer kanban-kit-Karte in die Ablage (Issue #1681);
 * den Abruf reicht der Einstieg als Tracker bzw. Funktion herein. `anhaengeVermerken` haelt fest, was die
 * Sitzung davon gelesen hat, und `triageKoerperPruefen` sperrt die Bahn, solange ein Anhang ungelesen ist
 * (Issue #4141, Plan #4134 A7 bis A9).
 *
 * QUELLE DER WAHRHEIT: Diese Datei wird im Kit-Repo (claude-workflow-kit) gepflegt.
 * Aenderungen ausschliesslich hier vornehmen, danach `node tools/sync-blobs.mjs`.
 */

import { existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, extname, join } from "node:path";

import { BoardError, ohneAufsichtGesperrt } from "./grundlagen.mjs";
import {
  angabeLesen, ANHANG_ARTEN, ANHANG_GRUENDE, LESESTAND_DATEI, lesestandErgaenzen, lesestandLesen, lesevermerkeLesen, lesevermerkText, ungeleseneAnhaenge,
} from "./anhaenge.mjs";
import { autorModellVon, fenceLauf, istIdee, kitStandZeileFuer, normalisiereZeilenenden, zerlegeAbschnitte } from "./dokumente.mjs";
import { fragenLesen } from "./grooming.mjs";
import { nurVomKit } from "./herkunft.mjs";
import { kanonischeUeberschrift, leseMarker, praefix, prozessSprache, text, ueberschriftName,
  ueberschriftZeile } from "./namen.mjs";

// Die Texte an den Menschen liegen unter kit/texte/board-triage.mjs.
import { TEXTE } from "../texte/board-triage.mjs";

export { TEXTE };

const t = (schluessel, werte) => text(TEXTE, schluessel, werte);

// Die Ablage je Idee relativ zur Projektwurzel (A11) und der dauerhafte Ort einer Vorlage (E2).
export const ABLAGE = ".claude/ideas";
export const VORLAGE_ORT = "design/ideas";

// Die Endungen, die die Session liest (A12); gross/klein gleichgueltig.
const GELESEN = new Set(ANHANG_ARTEN);

const nummer = (id) => String(id ?? "").trim().replace(/^#/, "");

/**
 * Darf `/triage` an dieser Karte beginnen? `{ start, grund, meldung }`. Die Gruende in dieser
 * Reihenfolge (A3): `keine-idee` (Titel ohne `[Idea]`, auch ohne den frueheren deutschen
 * Namen `[Idee]`), `unbeaufsichtigt` (gesetztes, nicht leeres `KIT_AGENT_MODEL`, ausser mit
 * `KIT_DIALOG=board`, Plan #2521 E4). `env` ist die Umgebung des Aufrufs, in der Regel
 * `process.env`.
 */
export function triageEinstieg(issue, env = {}) {
  const id = issue?.id ?? "?";
  if (!istIdee(issue?.title ?? "")) {
    return { start: false, grund: "keine-idee", meldung: t("keineIdee", { id, praefix: praefix("idee", prozessSprache()) }) };
  }
  if (ohneAufsichtGesperrt(env)) {
    return { start: false, grund: "unbeaufsichtigt", meldung: t("unbeaufsichtigt") };
  }
  return { start: true, grund: null, meldung: null };
}

/** Stammt die Idee aus der App (Plan #4134 E4)? Dort traegt sie als Autor-Modell `mensch`. */
export const ausDerApp = (body) => autorModellVon(body ?? "")?.toLowerCase() === "mensch";

/**
 * Die Ablage `.claude/ideas/<id>/` unter `wurzel` (A11, A12): `{ pfad, vorhanden, dateien:
 * [{ name, gelesen, vorlageZiel, herkunft }] }`, nach Namen geordnet. `pfad` ist relativ zur Wurzel.
 * Gelesen sind Dateien der Endungen aus A12 direkt in der Ablage; jede andere Datei und jedes
 * Unterverzeichnis ist `gelesen: false`. `vorlageZiel` ist der dauerhafte Ort einer Datei als
 * Vorlage (`design/ideas/<id>/<datei>`), bei einem Unterverzeichnis null. `herkunft` ist
 * `karte` fuer einen Namen aus `vonKarte` (gerade von der Karte geladen, Issue #1681), sonst
 * `ablage`. Der Lesestand `.lesestand.json` ist kein Anhang und fehlt. Liest nur; anlegen kann allein `ablageFuellen`.
 */
export function ablageLesen(wurzel, id, vonKarte = new Set()) {
  const n = nummer(id);
  const pfad = `${ABLAGE}/${n}`;
  const verzeichnis = join(wurzel, ABLAGE, n);
  if (!existsSync(verzeichnis)) return { pfad, vorhanden: false, dateien: [] };
  const herkunft = (name) => (vonKarte.has(name) ? "karte" : "ablage");
  const dateien = readdirSync(verzeichnis, { withFileTypes: true })
    .filter((e) => e.name !== LESESTAND_DATEI)
    .map((e) => (e.isDirectory()
      ? { name: e.name, gelesen: false, vorlageZiel: null, herkunft: herkunft(e.name) }
      : { name: e.name, gelesen: GELESEN.has(extname(e.name).toLowerCase()), vorlageZiel: `${VORLAGE_ORT}/${n}/${e.name}`, herkunft: herkunft(e.name) }))
    .sort((a, b) => (a.name < b.name ? -1 : Number(a.name > b.name)));
  return { pfad, vorhanden: true, dateien };
}

/**
 * Laedt `issue triage` die Anhaenge der Karte (Issue #1681)? Nur beim Einstieg mit `start`, ohne
 * `--body-file` (der Skill ruft es nach jeder Bestaetigung) und ohne `--finish` (das loescht die
 * Ablage), und nur an einem Tracker mit `listAttachments` — die anderen kennen keine Anhaenge.
 */
export function anhaengeLaden({ einstieg, bodyFile, finish, tracker }) {
  return einstieg?.start === true && (bodyFile === null || bodyFile === undefined)
    && finish === undefined && typeof tracker?.listAttachments === "function";
}

/**
 * Der Grund eines gescheiterten Abrufs aus seinem `BoardError` (Issue #1681): 404 `anhangFehlt`,
 * 429 `gedrosselt`, ohne Status `netz`, jeder andere Status `abgewiesen`.
 */
export function anhangGrund(fehler) {
  const status = fehler?.status ?? null;
  if (status === 404) return "anhangFehlt";
  if (status === 429) return "gedrosselt";
  if (status === null) return "netz";
  return "abgewiesen";
}

/**
 * Der Name eines Anhangs in der Ablage: der letzte Teil von `filename`, null wenn ungueltig. Den Namen des
 * Lesestands traegt kein Anhang, auch nicht in anderer Schreibweise: Er gaebe sonst andere als gelesen aus.
 */
function anhangName(filename) {
  const name = basename(String(filename ?? ""));
  const ungueltig = ["", ".", "..", LESESTAND_DATEI].includes(name.toLowerCase()) || name.includes("\0");
  return ungueltig ? null : name;
}

/**
 * Schreibt die Anhaenge einer Karte in die Ablage `.claude/ideas/<id>/` unter `wurzel` (Issue
 * #1681): `{ geladen, vorhanden, fehlgeschlagen: [{ name, grund, meldung }] }`. `laden(anhang)`
 * liefert die Bytes eines Anhangs `{ id, filename }`. Ein Name, der in der Ablage schon liegt —
 * auch durch einen frueheren Anhang derselben Karte —, bleibt unveraendert und wird nicht
 * abgerufen (`vorhanden`); Gross und Klein entscheidet das Dateisystem. Das Verzeichnis entsteht
 * erst vor dem ersten Schreiben, ohne Anhaenge also nie. Zu jeder geladenen Datei haelt der Lesestand der Ablage die
 * Kennung ihres Anhangs fest (Issue #4181); ein leerer Name laesst sich nicht vermerken und braucht sie nicht.
 */
export async function ablageFuellen(wurzel, id, anhaenge, laden) {
  const verzeichnis = join(wurzel, ABLAGE, nummer(id));
  const ergebnis = { geladen: [], vorhanden: [], fehlgeschlagen: [] };
  const fehlschlag = (name, grund) => ergebnis.fehlgeschlagen.push({ name, grund, meldung: t(grund, { name }) });
  for (const anhang of anhaenge ?? []) {
    const name = anhangName(anhang?.filename);
    if (name === null) {
      fehlschlag(String(anhang?.filename ?? ""), "nameUngueltig");
      continue;
    }
    if (existsSync(join(verzeichnis, name))) {
      ergebnis.vorhanden.push(name);
      continue;
    }
    let bytes;
    try {
      bytes = await laden(anhang);  // eslint-disable-line no-await-in-loop -- NOSONAR S9382: ein Anhang nach dem anderen, die API drosselt
    } catch (e) {
      if (!(e instanceof BoardError)) throw e;
      fehlschlag(name, anhangGrund(e));
      continue;
    }
    mkdirSync(verzeichnis, { recursive: true });
    writeFileSync(join(verzeichnis, name), bytes, { flag: "wx" });
    if (name.trim() !== "") lesestandErgaenzen(verzeichnis, { geladen: [{ id: anhang.id, name }] });
    ergebnis.geladen.push(name);
  }
  return ergebnis;
}

/**
 * Holt die Anhaenge der Karte `id` ueber `tracker` in die Ablage (Issue #1681): das Ergebnis von
 * `ablageFuellen` und dazu `fehler` — der Grund, wenn schon die Liste nicht abrufbar war (dann
 * sind die drei Listen leer), sonst null.
 */
export async function anhaengeHolen(wurzel, id, tracker) {
  let liste;
  try {
    liste = await tracker.listAttachments(nummer(id));
  } catch (e) {
    if (!(e instanceof BoardError)) throw e;
    return { geladen: [], vorhanden: [], fehlgeschlagen: [], fehler: anhangGrund(e) };
  }
  const ergebnis = await ablageFuellen(wurzel, id, Array.isArray(liste) ? liste : [],
    (anhang) => tracker.downloadAttachment(nummer(id), anhang.id));
  return { ...ergebnis, fehler: null };
}

/**
 * Die ungelesenen Anhaenge der Idee `id` (`ungeleseneAnhaenge`) aus ihren Kommentaren und dem Lesestand der Ablage
 * unter `wurzel`. `selbstBesprechen()` sagt, ob hier dieser Weg gilt, und wird nur gefragt, wenn es darauf ankommt.
 */
export async function ungeleseneVon(wurzel, id, { kommentare, selbstBesprechen }) {
  const lesestand = lesestandLesen(join(wurzel, ABLAGE, nummer(id)));
  const selbst = lesestand.tafel.length > 0 && await selbstBesprechen();
  return ungeleseneAnhaenge({ kommentare, lesestand, selbstBesprechen: selbst });
}

/** Zwei Namen gelten als gleich, auch wenn ein Umlaut anders zusammengesetzt ist: macOS zerlegt ihn, die Sitzung nicht. */
const namensform = (name) => name.normalize("NFC");

/** Unter welchem Namen die Sitzung einen Anhang der Tafel kennt: dem in der Ablage, sonst seinem eigenen. */
const nameInAblage = (name) => anhangName(name) ?? name;

/**
 * Die Anhaenge der Tafel fuer den Lesevermerk `[{ id, name, anDerKarte }]`: die an der Karte liegen, auch ohne
 * Ankuendigung (E3), danach die ungelesenen, die sie nicht mehr traegt. Ein leerer Name laesst sich nicht vermerken.
 */
async function anhaengeDerTafel(tracker, id, ungelesen) {
  const liste = typeof tracker.listAttachments === "function" ? await tracker.listAttachments(id) : [];
  const anDerKarte = liste.map((a) => ({ id: String(a.id), name: String(a.filename ?? ""), anDerKarte: true }));
  const kennungen = new Set(anDerKarte.map((a) => a.id));
  const entfernt = ungelesen.filter((a) => a.ort === "tafel" && !kennungen.has(a.id)).map((a) => ({ id: a.id, name: a.name, anDerKarte: false }));
  return [...anDerKarte, ...entfernt].filter((a) => a.name.trim() !== "");
}

/** Prueft die Angaben der Sitzung gegen die Namen `erwartet`: `{ verstoesse, jeName }`, `jeName` nach `namensform`. */
function angabenPruefen(angaben, erwartet) {
  if (!Array.isArray(angaben)) return { verstoesse: [{ regel: "form", meldung: t("angabenForm") }], jeName: new Map() };
  const namen = new Map(erwartet.map((name) => [namensform(name), name]));
  const verstoesse = [];
  const genannt = new Set();
  const jeName = new Map();
  for (const roh of angaben) {
    const angabe = angabeLesen(roh);
    const name = typeof roh?.name === "string" ? roh.name : "";
    const form = namensform(name);
    if (angabe === null) {
      verstoesse.push({ regel: "eintrag", meldung: t("angabeUngueltig", { eintrag: JSON.stringify(roh), gruende: ANHANG_GRUENDE.join(", ") }) });
    } else if (genannt.has(form)) {
      verstoesse.push({ regel: "doppelt", meldung: t("angabeDoppelt", { name }) });
    } else if (!namen.has(form)) {
      verstoesse.push({ regel: "unbekannt", meldung: t("angabeUnbekannt", { name }) });
    }
    genannt.add(form);
    jeName.set(form, angabe);
  }
  for (const [form, name] of namen) {
    if (!genannt.has(form)) verstoesse.push({ regel: "fehlt", meldung: t("angabeFehlt", { name }) });
  }
  return { verstoesse, jeName };
}

/**
 * Die Eintraege des Lesevermerks zu den Anhaengen der Tafel. Von mehreren mit demselben Namen liegt nur einer in der
 * Ablage; `geladen` aus dem Lesestand sagt, welcher (Issue #4181). Die uebrigen hat niemand gelesen, was immer die
 * Sitzung zu dem Namen sagt. Ist zu einem Namen nichts festgehalten, gilt ihre Angabe nur, wenn ihn ein einziger traegt.
 */
function vermerkEintraege(tafel, jeName, geladen) {
  const formVon = (name) => namensform(nameInAblage(name));
  const kennungJeForm = new Map(geladen.map((g) => [namensform(g.name), g.id]));
  const anzahl = new Map();
  for (const { name } of tafel) anzahl.set(formVon(name), (anzahl.get(formVon(name)) ?? 0) + 1);
  return tafel.map(({ id, name, anDerKarte }) => {
    const form = formVon(name);
    const gemeint = kennungJeForm.has(form) ? kennungJeForm.get(form) === id : anzahl.get(form) === 1;
    if (!gemeint) return { id, name, gelesen: false, grund: anDerKarte ? "nicht-ladbar" : "fehlt" };
    const { gelesen, grund } = jeName.get(form);
    return { id, name, gelesen, grund };
  });
}

/** Schreibt den Lesevermerk und liest die Kommentare neu: `{ kommentare, belegt }`, `belegt`, wenn die Tafel ihn dem Kit zuschreibt. */
async function vermerkSchreiben(tracker, id, eintraege) {
  const koerper = lesevermerkText(eintraege);
  const kitZeile = kitStandZeileFuer(koerper);
  await tracker.commentIssue(id, kitZeile ? `${koerper.trimEnd()}\n\n${kitZeile}` : koerper);
  // Kommentar-Herkunft: geprueft in lesevermerkeLesen -- es zaehlen nur Vermerke, die die Tafel dem Kit zuschreibt
  const kommentare = await tracker.kommentareStreng(id);
  const vermerkt = new Map(lesevermerkeLesen(kommentare).map((e) => [e.id, e]));
  const belegt = eintraege.every((e) => vermerkt.get(e.id)?.gelesen === e.gelesen && vermerkt.get(e.id).grund === e.grund);
  return { kommentare, belegt };
}

/**
 * Haelt fest, was die Sitzung gelesen hat (Issue #4141, Plan #4134 A7, E2, E8): `{ ok, verstoesse: [{ regel, meldung
 * }], kommentar, kommentare }`. `angaben` ist `[{ name, gelesen, grund? }]` mit genau einem Eintrag je Eintrag der
 * Ablage (`ablageLesen`), je Anhang der Karte, der dort fehlt, und je sonst noch ungelesenem Anhang. Regeln: `form`,
 * `eintrag` (auch ein unbekannter Grund), `doppelt`, `unbekannt` und `fehlt`; bei einem Verstoss ist nichts geschrieben.
 *
 * Anhaenge der Tafel stehen danach im Kommentar `## Anhänge gelesen`, Dateien aus der App im Lesestand der Ablage.
 * Schreibt die Tafel den Kommentar nicht dem Kit zu, stehen auch die der Tafel dort. `kommentar` sagt, ob einer
 * geschrieben ist, `kommentare` sind die der Karte danach.
 */
export async function anhaengeVermerken(wurzel, id, { angaben, tracker, kommentare, selbstBesprechen }) {
  const n = nummer(id);
  const verzeichnis = join(wurzel, ABLAGE, n);
  const ungelesen = await ungeleseneVon(wurzel, n, { kommentare, selbstBesprechen });
  const tafel = await anhaengeDerTafel(tracker, n, ungelesen);
  const { verstoesse, jeName } = angabenPruefen(angaben, [
    ...ablageLesen(wurzel, n).dateien.map((d) => d.name),
    ...tafel.map((a) => nameInAblage(a.name)),
    ...ungelesen.filter((a) => a.ort === "ablage").map((a) => a.name),
  ]);
  if (verstoesse.length > 0) return { ok: false, verstoesse, kommentar: false, kommentare };

  const lesestand = lesestandLesen(verzeichnis);
  const eintraege = vermerkEintraege(tafel, jeName, lesestand.geladen);
  const geschrieben = eintraege.length > 0 ? await vermerkSchreiben(tracker, n, eintraege) : { kommentare, belegt: true };
  const ausApp = lesestand.ablage.flatMap(({ name }) => {
    const angabe = jeName.get(namensform(name));
    return angabe ? [{ ...angabe, name }] : [];
  });
  const neu = { ablage: ausApp, tafel: geschrieben.belegt ? [] : eintraege };
  if (neu.ablage.length + neu.tafel.length > 0) lesestandErgaenzen(verzeichnis, neu);
  return { ok: true, verstoesse: [], kommentar: eintraege.length > 0, kommentare: geschrieben.kommentare };
}

/** Der Dateiname aus dem Wert der Vorlage-Zeile, `design/ideas/<n>/<datei> — verbindlich | Anregung`; ohne sie null. */
function vorlageDatei(wert, n) {
  if (!wert) return null;
  const ohneTicks = wert.replaceAll("`", "");
  const trenner = [...ohneTicks.matchAll(/\s[—–-]\s/g)].at(-1);
  const ziel = ohneTicks.slice(0, trenner?.index).trim();
  const ort = `${VORLAGE_ORT}/${n}/`;
  return ziel.startsWith(ort) ? ziel.slice(ort.length) : ziel;
}

/** Liegt `name` als Datei direkt in der Ablage `verzeichnis`? */
function liegtInAblage(verzeichnis, name) {
  if (name === "" || basename(name) !== name || name === "." || name === "..") return false;
  const pfad = join(verzeichnis, name);
  return existsSync(pfad) && statSync(pfad).isFile();
}

/**
 * Der Dateiname der Vorlage aus der Vorlage-Zeile `standVorlage` (`standLesen`), solange sie noch in der
 * Ablage der Idee liegt, sonst `null` (Issue #3605): Dann fehlt sie am dauerhaften Ort, den das Dokument nennt.
 */
export function vorlageInAblage(wurzel, id, standVorlage) {
  const n = nummer(id);
  const name = vorlageDatei(standVorlage, n);
  return name !== null && liegtInAblage(join(wurzel, ABLAGE, n), name) ? name : null;
}

/**
 * Schliesst die Ablage `.claude/ideas/<id>/` unter `wurzel` ab (A13, E2): Mit `vorlage` wandert
 * genau diese Datei zuerst nach `design/ideas/<id>/<datei>`, danach wird die Ablage vollstaendig
 * geloescht. `{ ok, pfad, geloescht, vorlage, meldung }`, `pfad` und `vorlage` relativ zur
 * Wurzel. Liegt die genannte Vorlage nicht als Datei direkt in der Ablage, bleibt alles stehen
 * (`ok: false` mit Meldung). Eine fehlende Ablage ohne Vorlage ist kein Fehler.
 *
 * Mit `boardDialog` bleibt die Ablage einer Idee mit Vorlage ganz stehen (Issue #3601, Plan #3581
 * E7): Die Sitzung laeuft in der Hauptkopie des Menschen und aendert dort nichts; an ihren Ort legt die
 * Vorlage danach `night.mjs --direct <N>` in einer Arbeitskopie (Issue #3605). Als genannt gilt auch die aus der Vorlage-Zeile `standVorlage` (`standLesen`),
 * damit ein Aufruf ohne `--template` sie nicht loescht.
 */
export function ablageAbschliessen(wurzel, id, vorlageImAufruf = null, { boardDialog = false, standVorlage = null } = {}) {
  const n = nummer(id);
  const pfad = `${ABLAGE}/${n}`;
  const verzeichnis = join(wurzel, ABLAGE, n);
  const ergebnis = { ok: true, pfad, geloescht: false, vorlage: null, meldung: null };
  const vorlage = vorlageImAufruf ?? (boardDialog ? vorlageDatei(standVorlage, n) : null);
  if (vorlage !== null && vorlage !== undefined) {
    const name = String(vorlage);
    if (!liegtInAblage(verzeichnis, name)) {
      return { ...ergebnis, ok: false, meldung: t("vorlageFehlt", { datei: name, pfad }) };
    }
    if (boardDialog) return { ...ergebnis, meldung: t("vorlageBleibt", { datei: name, pfad }) };
    mkdirSync(join(wurzel, VORLAGE_ORT, n), { recursive: true });
    renameSync(join(verzeichnis, name), join(wurzel, VORLAGE_ORT, n, name));
    ergebnis.vorlage = `${VORLAGE_ORT}/${n}/${name}`;
  }
  if (!existsSync(verzeichnis)) return ergebnis;
  rmSync(verzeichnis, { recursive: true, force: true });
  return { ...ergebnis, geloescht: true };
}

/** Die Zeilen des Abschnitts `## Geklärter Stand` (beide Sprachen) ohne Codezeilen. */
function standZeilen(body) {
  const titel = kanonischeUeberschrift(ueberschriftName("geklaerterStand", "de"));
  return zerlegeAbschnitte(body ?? "").abschnitte.find((a) => a.titel === titel)?.zeilen ?? [];
}

/** Die Werte des Markers `sache` im Abschnitt, in der Reihenfolge des Body. */
const werteIm = (zeilen, sache) => zeilen.map(leseMarker).filter((m) => m?.sache === sache).map((m) => m.rest.trim());

// Der gewaehlte Wert der Bahn-Zeile (A6, E1) steht vor dem Gedankenstrich; der vorgeschlagene dahinter.
const BAHN = /^(?:([13])|2\s*,\s*(fachlich|business|technisch|technical))(?:\s+[—–-]\s|\s*$)/i;
const BAHN_ZWEI = { fachlich: "2, fachlich", business: "2, fachlich", technisch: "2, technisch", technical: "2, technisch" };

/** Die gewaehlte Bahn kanonisch (`1`, `2, fachlich`, `2, technisch`, `3`), sonst null. */
function bahnWert(rest) {
  const m = BAHN.exec(rest);
  if (!m) return null;
  return m[1] ?? BAHN_ZWEI[m[2].toLowerCase()];
}

/** Die gewaehlte Bahn aus der letzten Bahn-Zeile im geklaerten Stand von `body`, sonst null. */
const bahnIm = (body) => bahnWert(werteIm(standZeilen(body), "bahn").at(-1) ?? "");

// Der Wert der Ergebnis-Zeile (A10): `Issue #M`, `Idee <ideaId>` bzw. `Idea <ideaId>`, `Commit <sha>`.
const ERGEBNIS = /^(?:Issue\s+#(\d+)|(?:Idee|Idea)\s+(\S+)|Commit\s+([0-9a-f]{7,40}))(?:\s|$)/i;
// Der Spur-Kommentar der Zielskills als erste nichtleere Zeile: `Fortsetzung: Issue #M` bzw. `Fortsetzung: Idee <ideaId> …`.
export const FORTSETZUNG = /^Fortsetzung:\s*(?:Issue\s+#(\d+)|Idee\s+(\S+))(?:\s|$)/;

function ergebnisAus(m, quelle) {
  if (!m) return null;
  if (m[1] !== undefined) return { art: "issue", wert: m[1], quelle };
  if (m[2] !== undefined) return { art: "idee", wert: m[2], quelle };
  return { art: "commit", wert: m[3], quelle };
}

/**
 * Das Ergebnis aus dem juengsten Spur-Kommentar; die Kommentare kommen juengster zuletzt. Es zaehlt nur einer,
 * den die Tafel dem Kit zuschreibt (Issue #3942): Sonst gaelte eine Idee durch einen fremden Kommentar als
 * schon auf dem Weg. Nennt die Tafel keine Herkunft, bleibt allein die Ergebnis-Zeile.
 */
function ergebnisAusKommentaren(comments) {
  for (const { body } of nurVomKit(comments).reverse()) {
    const erste = String(body ?? "").split(/\r\n|\r|\n/).find((z) => z.trim() !== "") ?? "";
    const ergebnis = ergebnisAus(FORTSETZUNG.exec(erste.trim()), "kommentar");
    if (ergebnis) return ergebnis;
  }
  return null;
}

/**
 * Der geklaerte Stand einer Idee (A4, A6, A10): `{ punkte, offen, bahn, vorlage, ergebnis }`.
 * `punkte` liest der Leser von /groom unter `## Geklärter Stand` (A5), je Punkt `{ nr, text,
 * entschieden, antwortZeile }`; `offen` zaehlt die ohne Antwortzeile. `bahn` ist der gewaehlte
 * Wert der letzten Bahn-Zeile im Abschnitt, kanonisch deutsch, sonst null. `vorlage` ist der
 * Wert der letzten Vorlage-Zeile im Abschnitt. `ergebnis` ist `{ art, wert, quelle }` mit `art`
 * `issue`, `idee` oder `commit`: aus der Ergebnis-Zeile (`quelle: "zeile"`), fehlt sie oder ist
 * sie unlesbar, aus dem juengsten Kommentar `Fortsetzung: …` des Kits (`vonKi: true`, `quelle: "kommentar"`), sonst null.
 */
export function standLesen(body, comments) {
  const r = fragenLesen(body ?? "", "geklaerterStand");
  const zeilen = standZeilen(body);
  const ergebnisZeile = werteIm(zeilen, "ergebnis").at(-1);
  return {
    punkte: r.fragen,
    offen: r.offen,
    bahn: bahnIm(body),
    vorlage: werteIm(zeilen, "vorlage").at(-1) ?? null,
    ergebnis: ergebnisAus(ERGEBNIS.exec(ergebnisZeile ?? ""), "zeile") ?? ergebnisAusKommentaren(comments),
  };
}

/** Der Text der Idee oberhalb von `## Geklärter Stand`, ohne Leerraum am Ende. */
function ideentext(body) {
  const kopf = ueberschriftZeile("geklaerterStand");
  const imFence = fenceLauf();
  const zeilen = [];
  for (const zeile of normalisiereZeilenenden(body ?? "").split("\n")) {
    if (!imFence(zeile) && kopf.test(zeile)) break;
    zeilen.push(zeile);
  }
  return zeilen.join("\n").trimEnd();
}

/**
 * Prueft einen neuen Idee-Body gegen den alten nach E5: `{ ok, verstoesse: [{ regel, meldung
 * }] }`. Regeln: `ideentext` (der Text oberhalb von `## Geklärter Stand` hat sich geaendert)
 * und `antwort` (ein bestaetigter Punkt hat seine Antwortzeile verloren oder traegt eine
 * andere). Ein bestaetigter Punkt findet sich im neuen Body ueber seinen Text, sonst ueber
 * seine Nummer. Angehaengte Punkte und neue Antwortzeilen sind erlaubt. Dazu `anhang-ungelesen`
 * (Plan #4134 A9): Der neue Body setzt die Bahn neu, waehrend die Anhaenge `ungelesen` noch warten;
 * der Weg beruhte sonst auf einem Stand, der sie nicht kennt.
 */
export function triageKoerperPruefen(alt, neu, ungelesen = []) {
  const verstoesse = [];
  if (ideentext(alt) !== ideentext(neu)) {
    const ueberschrift = `## ${ueberschriftName("geklaerterStand", prozessSprache())}`;
    verstoesse.push({ regel: "ideentext", meldung: t("ideentext", { ueberschrift }) });
  }
  const nachher = fragenLesen(neu ?? "", "geklaerterStand").fragen;
  for (const punkt of fragenLesen(alt ?? "", "geklaerterStand").fragen.filter((p) => p.entschieden)) {
    const gegenstueck = nachher.find((p) => p.text === punkt.text) ?? nachher.find((p) => p.nr === punkt.nr);
    if (gegenstueck?.antwortZeile === punkt.antwortZeile) continue;
    verstoesse.push({ regel: "antwort", meldung: t("antwortVerloren", { punkt: punkt.text.split("\n")[0], antwort: punkt.antwortZeile }) });
  }
  const bahn = bahnIm(neu);
  if (ungelesen.length > 0 && bahn !== null && bahn !== bahnIm(alt)) {
    verstoesse.push({ regel: "anhang-ungelesen", meldung: t("anhangUngelesen", { namen: ungelesen.map((a) => a.name).join(", ") }) });
  }
  return { ok: verstoesse.length === 0, verstoesse };
}
