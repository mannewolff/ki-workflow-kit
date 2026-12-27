// SPDX-License-Identifier: MIT
/**
 * board/pruefblock.mjs — die Datei `.claude/berichte/<karte>.checks.md`, ueber die der
 * Abschlusslauf `checks.mjs run --finish <karte>` den Block `Fuer den Abschlussbericht:` an
 * `issue report` uebergibt (Issue #3401). Schreiben, Lesen und die Bindung an den Lauf an einer
 * Stelle (Issue #3408), damit beide Seiten dieselben Regeln haben:
 *
 *  - Kein Zugriff folgt einem symbolischen Link. Die Ablage `.claude/berichte` und `.claude` muessen
 *    gewoehnliche Ordner innerhalb der Wurzel sein; die Datei selbst wird beim Lesen ohne Folgen
 *    eines Links geoeffnet und nur als gewoehnliche Datei angenommen. Ein eingebrachter Link lenkte
 *    sonst das Schreiben auf eine fremde Datei und brachte beim Lesen deren Inhalt in einen
 *    Kommentar am Board.
 *  - Geschrieben wird atomar: in eine frisch und exklusiv angelegte Nachbardatei, dann per
 *    `rename` an ihren Platz. `rename` ersetzt einen Link an der Zielstelle, statt ihm zu folgen.
 *  - Geoeffnet und umbenannt wird relativ zur festgehaltenen Ablage, nie ueber ihren vollen Pfad
 *    (Issue #3465): Nach der Pruefung wird die Ablage zum Arbeitsverzeichnis, das der Kern als
 *    Verweis auf den Ordner selbst haelt — ein Deskriptor, den Node fuer `openat` und `renameat`
 *    nicht anbietet. Tauscht ein nebenlaeufiger Prozess danach einen Elternordner gegen einen Link,
 *    bleibt jeder Zugriff im geprueften Ordner; geschah der Tausch schon vor dem Festhalten, liegt
 *    das Arbeitsverzeichnis nicht unter der Wurzel, und der Zugriff wird abgewiesen. Alles laeuft
 *    synchron, dazwischen kann kein anderer Code des Prozesses das Arbeitsverzeichnis sehen; danach
 *    gilt wieder das vorige.
 *  - Die erste Zeile traegt die Kennung des Laufs (`<!-- pruefblock-lauf: <kennung> -->`), die
 *    `checks.mjs` vorher in seine Zusammenfassung schreibt. Gilt dort eine andere Kennung, ist der
 *    Block veraltet — etwa weil der letzte Lauf die Datei nicht ersetzen konnte.
 *
 * `gesichertSchreiben` gibt denselben Schreibweg an andere Dateien des Kits unter der Wurzel weiter
 * (Issue #4021), etwa an die vermerkten Entscheidungen der App.
 *
 * Windows kennt `O_NOFOLLOW` nicht; dort bleibt die Pruefung per `lstat` davor.
 */

import { closeSync, constants as fsKonstanten, fstatSync, lstatSync, mkdirSync, openSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { randomBytes } from "node:crypto";

/** Die Ablage relativ zur Wurzel, Teil fuer Teil. */
export const PRUEFBLOCK_ABLAGE = [".claude", "berichte"];

const KOPF = /^<!-- pruefblock-lauf: (\S+) -->$/;
const NICHT_FOLGEN = fsKonstanten.O_NOFOLLOW ?? 0;
const OHNE_WARTEN = fsKonstanten.O_NONBLOCK ?? 0;

const GRUENDE = {
  ordner: "kein gewoehnlicher Ordner in der Arbeitskopie",
  datei: "keine gewoehnliche Datei",
  karte: "Kartennummer mit Pfadanteil",
};

/** Ein Zugriff, den die Ablage abweist: `grund` ist `ordner`, `datei` oder `karte`. */
export class PruefblockAbgewiesen extends Error {
  constructor(grund, pfad) {
    super(`${pfad}: ${GRUENDE[grund]}`);
    this.grund = grund;
    this.pfad = pfad;
  }
}

/** Die Kartennummer ohne `#` und fuehrende Nullen, wie `issue report` sie schreibt. */
export function pruefblockSchluessel(karte) {
  const s = String(karte).trim().replace(/^#/, "");
  return /^\d+$/.test(s) ? String(Number(s)) : s;
}

/** Eine frische Kennung fuer einen Lauf: Zeitpunkt und Zufall, damit zwei Laeufe nie dieselbe tragen. */
export function pruefblockKennung(zeitpunkt = new Date().toISOString()) {
  return `${zeitpunkt}-${randomBytes(4).toString("hex")}`;
}

function dateiname(karte, endung = "checks.md") {
  const schluessel = pruefblockSchluessel(karte);
  if (schluessel === "" || /[\\/]/.test(schluessel) || schluessel.startsWith(".")) throw new PruefblockAbgewiesen("karte", schluessel);
  return `${schluessel}.${endung}`;
}

/** Die Art des Eintrags `pfad` per `lstat`; fehlt er und ist `anlegen` gesetzt, erst als Ordner angelegt. */
function stufe(pfad, anlegen) {
  const art = lstatSync(pfad, { throwIfNoEntry: false });
  if (art || !anlegen) return art;
  try {
    mkdirSync(pfad);
  } catch (e) {
    if (e.code !== "EEXIST") throw e;
  }
  return lstatSync(pfad);
}

/**
 * Die Ablage aus den Ordnern `teile` unter `wurzel`, nachdem jede Stufe als gewoehnlicher Ordner
 * bestaetigt ist: `{ pfad, erwartet, art }` mit dem aufgeloesten Soll-Pfad und dem `lstat` der letzten Stufe, oder null, wenn sie fehlt und
 * `anlegen` nicht gesetzt ist. Ein Link oder etwas anderes als ein Ordner wirft
 * `PruefblockAbgewiesen`; zuletzt muss der aufgeloeste Pfad unter der aufgeloesten Wurzel liegen.
 */
function ablage(wurzel, teile, anlegen) {
  let pfad = wurzel;
  let art;
  for (const teil of teile) {
    pfad = join(pfad, teil);
    art = stufe(pfad, anlegen);
    if (!art) return null;
    if (art.isSymbolicLink() || !art.isDirectory()) throw new PruefblockAbgewiesen("ordner", pfad);
  }
  const erwartet = join(realpathSync(wurzel), ...teile);
  if (realpathSync(pfad) !== erwartet) throw new PruefblockAbgewiesen("ordner", pfad);
  return { pfad, erwartet, art };
}

/** Gleicher Pfad; Windows unterscheidet Gross- und Kleinschreibung nicht. */
function gleicherPfad(a, b) {
  return process.platform === "win32" ? a.toLowerCase() === b.toLowerCase() : a === b;
}

/**
 * Fuehrt `arbeit(pfad)` mit der festgehaltenen Ablage als Arbeitsverzeichnis aus (Issue #3465);
 * `arbeit` greift nur ueber Namen relativ dazu zu. Null, wenn die Ablage fehlt und `anlegen` nicht
 * gesetzt ist. Liegt der festgehaltene Ordner nicht dort, wo die Pruefung ihn sah — Pfad oder
 * Kennung (Geraet, Inode) weichen ab —, wirft das `PruefblockAbgewiesen`, bevor etwas geoeffnet ist.
 * Das vorige Arbeitsverzeichnis gilt danach in jedem Fall wieder.
 */
function inAblage(wurzel, teile, anlegen, arbeit) {
  const geprueft = ablage(wurzel, teile, anlegen);
  if (geprueft === null) return null;
  const vorher = process.cwd();
  process.chdir(geprueft.pfad);
  try {
    const hier = statSync(".");
    if (!gleicherPfad(process.cwd(), geprueft.erwartet) || hier.dev !== geprueft.art.dev || hier.ino !== geprueft.art.ino) {
      throw new PruefblockAbgewiesen("ordner", geprueft.pfad);
    }
    return arbeit(geprueft.pfad);
  } finally {
    process.chdir(vorher);
  }
}

/** Der Pfad der Datei zur Karte, ohne Pruefung — fuer Meldungen. */
export function pruefblockPfad(wurzel, karte) {
  return join(wurzel, ...PRUEFBLOCK_ABLAGE, `${pruefblockSchluessel(karte)}.checks.md`);
}

/**
 * Schreibt `block` (Zeilen ohne Kopf) mit der Kennung `kennung` fuer die Karte `karte`. Wirft bei
 * jedem Fehler; eine liegengebliebene Nachbardatei wird geraeumt.
 */
export function pruefblockSchreiben(wurzel, karte, block, kennung) {
  dateiSchreiben(wurzel, dateiname(karte), `<!-- pruefblock-lauf: ${kennung} -->\n${block}`);
}

/** Schreibt `text` atomar als `name` in die Ablage des Pruefblocks. */
const dateiSchreiben = (wurzel, name, text) => gesichertSchreiben(wurzel, PRUEFBLOCK_ABLAGE, name, text);

/**
 * Schreibt `text` atomar als `name` in den Ordner aus `teile` unter `wurzel`, ohne einem Link zu
 * folgen; fehlende Ordner legt es an. `name` ist ein blosser Dateiname, den das Kit bestimmt. Wirft
 * bei jedem Fehler und raeumt dann die Nachbardatei.
 */
export function gesichertSchreiben(wurzel, teile, name, text) {
  const zwischen = `.${name}.${process.pid}.${randomBytes(4).toString("hex")}`;
  inAblage(wurzel, teile, true, () => {
    try {
      const fd = openSync(zwischen, fsKonstanten.O_WRONLY | fsKonstanten.O_CREAT | fsKonstanten.O_EXCL | NICHT_FOLGEN, 0o600);
      try {
        writeFileSync(fd, text, "utf-8");
      } finally {
        closeSync(fd);
      }
      renameSync(zwischen, name);
    } catch (e) {
      rmSync(zwischen, { force: true });
      throw e;
    }
  });
}

/**
 * Liest die Datei zur Karte: `{ kennung, block }` mit `kennung` null, wenn die Kopfzeile fehlt, und
 * dem Block ohne Kopf; null, wenn Ablage oder Datei fehlen. Ein Link oder etwas anderes als eine
 * gewoehnliche Datei wirft `PruefblockAbgewiesen`.
 */
export function pruefblockLesen(wurzel, karte) {
  const name = dateiname(karte);
  return inAblage(wurzel, PRUEFBLOCK_ABLAGE, false, (ordner) => dateiLesen(name, join(ordner, name)));
}

/**
 * Der Beleg, dass `issue report --no-move` den Bericht der Karte in dieser Arbeitskopie abgelegt hat (Issue
 * #3949): `<karte>.abgelegt` mit dem Start der Arbeitskopie. Der Runner braucht ihn, wo die Tafel die Herkunft
 * eines Kommentars nicht nennt; an diese Datei kommt niemand, der nur an der Tafel schreibt.
 */
export function berichtBelegSchreiben(wurzel, karte, stempel) {
  dateiSchreiben(wurzel, dateiname(karte, "abgelegt"), `${stempel}\n`);
}

/** Der Start aus dem Beleg zur Karte; `null`, wenn er fehlt oder die Ablage ihn abweist. */
export function berichtBelegLesen(wurzel, karte) {
  try {
    const name = dateiname(karte, "abgelegt");
    return inAblage(wurzel, PRUEFBLOCK_ABLAGE, false, (ordner) => dateiLesen(name, join(ordner, name)))?.block.trim() || null;
  } catch (e) {
    if (e instanceof PruefblockAbgewiesen) return null;
    throw e;
  }
}

/** Liest `name` im Arbeitsverzeichnis (der festgehaltenen Ablage); `ziel` steht nur in Meldungen. */
function dateiLesen(name, ziel) {
  const art = lstatSync(name, { throwIfNoEntry: false });
  if (!art) return null;
  if (!art.isFile()) throw new PruefblockAbgewiesen("datei", ziel);
  let fd;
  try {
    fd = openSync(name, fsKonstanten.O_RDONLY | NICHT_FOLGEN | OHNE_WARTEN);
  } catch (e) {
    if (e.code === "ELOOP") throw new PruefblockAbgewiesen("datei", ziel);
    if (e.code === "ENOENT") return null;
    throw e;
  }
  try {
    if (!fstatSync(fd).isFile()) throw new PruefblockAbgewiesen("datei", ziel);
    const text = readFileSync(fd, "utf-8").replaceAll("\r\n", "\n");
    const umbruch = text.indexOf("\n");
    const erste = umbruch === -1 ? text : text.slice(0, umbruch);
    const m = KOPF.exec(erste);
    return m ? { kennung: m[1], block: text.slice(umbruch + 1) } : { kennung: null, block: text };
  } finally {
    closeSync(fd);
  }
}
