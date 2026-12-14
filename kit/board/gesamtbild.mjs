// SPDX-License-Identifier: MIT
/**
 * board/gesamtbild.mjs — das Gesamtbild des Projekts fuer die Planung (Issue #3001, Plan #2999
 * E1, E3, E10, E13): Liegen die Grobspezifikation `CLAUDE-project.md` und das Architekturdokument
 * `CLAUDE-architecture.md` im Projektverzeichnis, welche ihrer Abschnitte sind da, stimmt die
 * Reihenfolge, wie viele Woerter tragen sie — und die eine Hinweiszeile je Planung, wenn eines
 * fehlt. Die Antwort von `node .claude/kit/board.mjs overview`.
 *
 * Liest nur Dateien: kein Netz, kein Board, kein Pro-Teil. Die Dokumente sind freiwillig, das
 * Modul meldet nur und wertet nichts als Fehler.
 *
 * Die beiden Dateien kommen aus dem Repository und damit von jedem, der dort etwas eincheckt
 * (Issue #3019): Gelesen wird nur eine gewoehnliche Datei, kein Link, und hoechstens
 * `LESEGRENZE` Bytes. Ein Link auf `/dev/zero` liesse das Lesen sonst nie zurueckkehren.
 *
 * QUELLE DER WAHRHEIT: Diese Datei wird im Kit-Repo (claude-workflow-kit) gepflegt.
 * Aenderungen ausschliesslich hier vornehmen, danach `node tools/sync-blobs.mjs`.
 */

import { closeSync, constants as fsKonstanten, fstatSync, lstatSync, openSync, readSync } from "node:fs";
import { join } from "node:path";

import { markerName, normUeberschrift, SPRACHEN } from "./namen.mjs";

// Die Texte an den Menschen liegen unter kit/texte/board-gesamtbild.mjs (Issue #1524).
import { TEXTE } from "../texte/board-gesamtbild.mjs";

export { TEXTE };

/** Hoechstzahl der Woerter der Grobspezifikation (Fachplan #2977, Antwort 1: zwei Seiten). */
export const WORTGRENZE = 800;

/** Hoechstzahl der Bytes, die von einem Dokument gelesen werden (Issue #3019); mehr traegt `gekuerzt`. */
export const LESEGRENZE = 1024 * 1024;

/** Die Abschnitte eines Dokuments in ihrer Reihenfolge, je Sache der deutsche und der englische Name (E10). */
const abschnitt = (sache, de, en) => Object.freeze({ sache, de, en });

/** Die beiden Dokumente des Gesamtbilds mit Dateiname und Abschnitten (E1, E10). */
export const DOKUMENTE = Object.freeze({
  grobspezifikation: Object.freeze({
    datei: "CLAUDE-project.md",
    abschnitte: Object.freeze([
      abschnitt("zweck", "Zweck", "Purpose"),
      abschnitt("zielgruppe", "Zielgruppe", "Audience"),
      abschnitt("mussListe", "Muss-Liste", "Must list"),
      abschnitt("nichtZiele", "Nicht-Ziele", "Non-goals"),
      abschnitt("abgrenzung", "Abgrenzung", "Positioning"),
    ]),
  }),
  architektur: Object.freeze({
    datei: "CLAUDE-architecture.md",
    abschnitte: Object.freeze([
      abschnitt("plattform", "Plattform", "Platform"),
      abschnitt("bausteine", "Bausteine", "Building blocks"),
      abschnitt("datenhaltung", "Datenhaltung", "Data storage"),
      abschnitt("schnittstellen", "Schnittstellen nach außen", "External interfaces"),
      abschnitt("leitentscheidungen", "Leitentscheidungen", "Guiding decisions"),
    ]),
  }),
});

const KOPF = /^ {0,3}#{1,6}\s(.*)$/;

/** Der Titel einer Kopfzeile ohne schliessende Rauten (`## Zweck ##`). */
function ohneSchlussRauten(titel) {
  let t = titel.trimEnd();
  while (t.endsWith("#")) t = t.slice(0, -1);
  return t;
}

/** Woerter wie `wc -w`: durch Leerraum getrennte, nicht leere Folgen. */
export function zaehleWoerter(inhalt) {
  return String(inhalt).split(/\s+/u).filter(Boolean).length;
}

/**
 * Die Abschnitte eines Dokuments: `erkannt` die Sachen in der Reihenfolge ihres ersten
 * Auftretens, `fehlend` die nicht gefundenen in der vorgesehenen Reihenfolge, `reihenfolge`
 * wahr, wenn die erkannten in der vorgesehenen Reihenfolge stehen. Erkannt wird eine
 * Ueberschrift jeder Ebene, die genau einen der beiden Namen traegt.
 */
export function leseAbschnitte(inhalt, vorgesehen) {
  const namen = new Map(vorgesehen.flatMap((a) => [[normUeberschrift(a.de), a.sache], [normUeberschrift(a.en), a.sache]]));
  const erkannt = [];
  for (const zeile of String(inhalt).split(/\r?\n/)) {
    const m = KOPF.exec(zeile);
    const sache = m ? namen.get(normUeberschrift(ohneSchlussRauten(m[1]))) : undefined;
    if (sache && !erkannt.includes(sache)) erkannt.push(sache);
  }
  const ordnung = vorgesehen.map((a) => a.sache);
  const fehlend = ordnung.filter((s) => !erkannt.includes(s));
  const reihenfolge = erkannt.every((s, i) => i === 0 || ordnung.indexOf(erkannt[i - 1]) < ordnung.indexOf(s));
  return { erkannt, fehlend, reihenfolge };
}

// Geoeffnet wird ohne Folgen eines Links und ohne zu warten: `O_NOFOLLOW` schliesst den Tausch der
// Datei gegen einen Link zwischen Pruefung und Oeffnen, `O_NONBLOCK` das Haengen an einer Pipe.
// Windows kennt beide nicht, dort bleibt die Pruefung per `lstat` davor.
const OEFFNEN = fsKonstanten.O_RDONLY | (fsKonstanten.O_NOFOLLOW ?? 0) | (fsKonstanten.O_NONBLOCK ?? 0);

/** Liest hoechstens `LESEGRENZE` Bytes vom Deskriptor: `{ inhalt, gekuerzt }`. */
function leseBegrenzt(fd, groesse) {
  const puffer = Buffer.alloc(Math.min(groesse, LESEGRENZE));
  let gelesen = 0;
  while (gelesen < puffer.length) {
    const n = readSync(fd, puffer, gelesen, puffer.length - gelesen, gelesen);
    if (n === 0) break;
    gelesen += n;
  }
  return { inhalt: puffer.toString("utf-8", 0, gelesen), gekuerzt: groesse > LESEGRENZE };
}

/**
 * Der Inhalt der Datei `pfad`, wenn sie eine gewoehnliche Datei ist: `{ inhalt, gekuerzt }`. Fehlt
 * sie, `null`; sonst `{ abgewiesen }` mit `link`, `keine-datei` oder `nicht-lesbar`.
 */
function leseGewoehnlicheDatei(pfad) {
  let fd;
  try {
    if (lstatSync(pfad).isSymbolicLink()) return { abgewiesen: "link" };
    fd = openSync(pfad, OEFFNEN);
    const stat = fstatSync(fd);
    return stat.isFile() ? leseBegrenzt(fd, stat.size) : { abgewiesen: "keine-datei" };
  } catch (e) {
    if (e.code === "ENOENT") return null;
    return { abgewiesen: e.code === "ELOOP" ? "link" : "nicht-lesbar" };
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

/**
 * Ein Dokument im Verzeichnis `wurzel`; fehlt es, tragen Abschnitte und Wortzahl `null`. Was keine
 * gewoehnliche Datei ist, gilt als nicht vorhanden und traegt den Grund unter `abgewiesen`; ein
 * Dokument ueber `LESEGRENZE` traegt `gekuerzt` (Issue #3019).
 */
function leseDokument(wurzel, { datei, abschnitte }) {
  const gelesen = leseGewoehnlicheDatei(join(wurzel, datei));
  const fehlt = { datei, vorhanden: false, abschnitte: null, woerter: null };
  if (!gelesen) return fehlt;
  if (gelesen.abgewiesen) return { ...fehlt, abgewiesen: gelesen.abgewiesen };
  const { inhalt, gekuerzt } = gelesen;
  return { datei, vorhanden: true, abschnitte: leseAbschnitte(inhalt, abschnitte), woerter: zaehleWoerter(inhalt), ...(gekuerzt ? { gekuerzt } : {}) };
}

/** Die eine Hinweiszeile in der Sprache, leer, wenn keines fehlt (E3). */
function hinweisZeile(grob, arch, sprache) {
  const schluessel = !grob.vorhanden && !arch.vorhanden ? "beideFehlen" : (!grob.vorhanden && "grobFehlt") || (!arch.vorhanden && "archFehlt");
  if (!schluessel) return "";
  const satz = TEXTE[sprache][schluessel].replaceAll("{grob}", grob.datei).replaceAll("{arch}", arch.datei);
  return `${markerName("gesamtbild", sprache)} ${satz}`;
}

/**
 * Das Gesamtbild im Projektverzeichnis `wurzel` in der Sprache `sprache` (`de` oder `en`, eine
 * andere gilt als `de`): `{ grobspezifikation, architektur, zeile }`. Die Grobspezifikation
 * traegt zusaetzlich `ueberGrenze`, wahr ab 801 Woertern und bei einem gekuerzten Dokument.
 */
export function gesamtbild(wurzel, sprache = "de") {
  const s = SPRACHEN.includes(sprache) ? sprache : SPRACHEN[0];
  const grob = leseDokument(wurzel, DOKUMENTE.grobspezifikation);
  const grobspezifikation = { ...grob, ueberGrenze: grob.gekuerzt === true || (grob.woerter ?? 0) > WORTGRENZE };
  const architektur = leseDokument(wurzel, DOKUMENTE.architektur);
  return { grobspezifikation, architektur, zeile: hinweisZeile(grob, architektur, s) };
}
