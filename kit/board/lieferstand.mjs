// SPDX-License-Identifier: MIT
/**
 * board/lieferstand.mjs — der ausgelieferte Stand des Kits je Projekt (Issue #3653, Plan #3649 E1, E2, E4)
 * und die Herkunft einer Fundstelle, Kit oder Projekt (Issue #3654, E3).
 *
 * Installer und `update run` halten je Projekt fest, was sie ausgeliefert haben: Fassung, Ausgabe,
 * je eingerichteter Datei den SHA-256 ihres Inhalts und je Einstellungsdatei die Eintraege des Kits.
 * Die Datei liegt ausserhalb des Projekts und ausserhalb der Schreibliste der Sandbox, damit eine
 * Aenderung am Projekt sie nicht mitaendern kann: `<festeBasis>/lieferstand/<projektname>-<kennung>.json`.
 * Anders als `.claude/kit-dateien.json` (die Schreibschranke des Installers) taugt sie darum als
 * Massstab der Sicherheitspruefung.
 *
 * Im Zweifel gilt der strengere Weg (E2): Fehlt der Lieferstand, ist er unlesbar oder gehoert er zu
 * einer anderen Fassung als der eingerichteten, ist alles Projekt.
 *
 * Der Schluessel kommt immer aus dem Pfad der Hauptkopie, auch wenn die Pruefung in einem Worktree laeuft.
 *
 * Dieser Teil importiert nur `node:*` und Nachbarn, fuer die dasselbe gilt: Der Installer laedt ihn
 * ueber `ladeTeil` als `data:`-URL.
 *
 * QUELLE DER WAHRHEIT: Diese Datei wird im Kit-Repo (claude-workflow-kit) gepflegt.
 * Aenderungen ausschliesslich hier vornehmen, danach `node tools/sync-blobs.mjs`.
 */

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { isDeepStrictEqual } from "node:util";

import { festeBasis, hauptkopieDesWorktrees, projektKennung } from "./fester-ort.mjs";
import { installierteVersion } from "./fassung.mjs";

/** Der SHA-256 eines Inhalts als Hex, so wie er im Lieferstand steht. */
export const inhaltHash = (inhalt) => createHash("sha256").update(inhalt).digest("hex");

/** Die Hauptkopie des Projekts: `wurzel` selbst oder, in einem Worktree, das Repo dahinter. */
const hauptkopie = (wurzel) => hauptkopieDesWorktrees(wurzel) ?? wurzel;

/** Die Datei mit dem Lieferstand des Projekts `wurzel`, nicht angelegt. */
export function lieferstandDatei(wurzel, env = process.env) {
  return join(festeBasis(env), "lieferstand", `${projektKennung(hauptkopie(wurzel))}.json`);
}

/**
 * Schreibt den Lieferstand des Projekts `wurzel`. `dateien` ist `{ <pfad im Projekt>: <sha256> }`,
 * `einstellungen` ist `{ <einstellungsdatei>: [{ pfad, wert }] }`; `pfad` ist die Liste der
 * Schluessel im JSON ohne Listenindex. Liefert `{ ok: true, datei }` oder `{ ok: false, datei, fehler }`
 * und wirft nie: Ohne Lieferstand gilt der strengere Weg, das haelt keine Einrichtung auf.
 */
export function lieferstandSchreiben({ wurzel, fassung, ausgabe, dateien, einstellungen, env = process.env }) {
  const datei = lieferstandDatei(wurzel, env);
  const entwurf = `${datei}.${process.pid}.neu`;
  try {
    mkdirSync(dirname(datei), { recursive: true });
    // Erst daneben, dann umbenennen: Ein Leser sieht nie einen halben Stand.
    writeFileSync(entwurf, JSON.stringify({ fassung, ausgabe, dateien, einstellungen }, null, 2) + "\n", { encoding: "utf-8", mode: 0o600 });
    renameSync(entwurf, datei);
    return { ok: true, datei };
  } catch (e) {
    try {
      rmSync(entwurf, { force: true });
    } catch {
      // Liegt der Ort selbst nicht richtig (ENOTDIR), gibt es auch keinen Entwurf.
    }
    return { ok: false, datei, fehler: e.message };
  }
}

const istObjekt = (wert) => wert !== null && typeof wert === "object" && !Array.isArray(wert);

/** Hat `stand` die Form, die `lieferstandSchreiben` ablegt? */
function istLieferstand(stand) {
  return istObjekt(stand) && typeof stand.fassung === "string" && istObjekt(stand.dateien) && istObjekt(stand.einstellungen)
    && Object.values(stand.dateien).every((hash) => typeof hash === "string")
    && Object.values(stand.einstellungen).every((eintraege) => Array.isArray(eintraege));
}

/**
 * Der Lieferstand des Projekts `wurzel`: `{ ok: true, datei, lieferstand }` oder, nicht feststellbar,
 * `{ ok: false, datei, grund }` mit `grund` "fehlt", "unlesbar" oder "fassung" (er gehoert nicht zur
 * `KIT_VERSION` des in der Hauptkopie installierten Kits). Wirft nie.
 */
export function lieferstandLesen(wurzel, { env = process.env } = {}) {
  const datei = lieferstandDatei(wurzel, env);
  let lieferstand;
  try {
    lieferstand = JSON.parse(readFileSync(datei, "utf-8"));
  } catch (e) {
    return { ok: false, datei, grund: e.code === "ENOENT" ? "fehlt" : "unlesbar" };
  }
  if (!istLieferstand(lieferstand)) return { ok: false, datei, grund: "unlesbar" };
  if (lieferstand.fassung !== installierteVersion(hauptkopie(wurzel))) return { ok: false, datei, grund: "fassung" };
  return { ok: true, datei, lieferstand };
}

/** `git` in `wurzel`, ohne Ersatzobjekte: `refs/replace` koennte einen anderen Inhalt vortaeuschen. */
function git(wurzel, args, input) {
  const res = spawnSync("git", args, { cwd: wurzel, input, maxBuffer: Infinity, env: { ...process.env, GIT_NO_REPLACE_OBJECTS: "1" } });
  return res.status === 0 ? res.stdout : null;
}

/** Die volle Kennung des Commits `commit`, oder null. */
const commitKennung = (wurzel, commit) => git(wurzel, ["rev-parse", "--verify", "--quiet", `${commit}^{commit}`])?.toString("utf-8").trim() || null;

/** Die gewoehnlichen Dateien im Commit als `[{ pfad, objekt }]`, Pfade relativ zu `wurzel`; kein Link, kein Submodul. */
function dateienImCommit(wurzel, commit) {
  const voll = commitKennung(wurzel, commit);
  if (!voll) return [];
  const liste = git(wurzel, ["ls-tree", "-r", "-z", voll])?.toString("utf-8") ?? "";
  return liste.split("\0").flatMap((zeile) => {
    const treffer = /^100\d{3} blob ([0-9a-f]+)\t(.+)$/s.exec(zeile);
    return treffer ? [{ objekt: treffer[1], pfad: treffer[2] }] : [];
  });
}

/** Die SHA-256 der Inhalte zu den Blobs `objekte`, in deren Reihenfolge; `null`, wenn git scheitert. */
function inhaltHashes(wurzel, objekte) {
  const ausgabe = git(wurzel, ["cat-file", "--batch"], objekte.map((o) => `${o}\n`).join(""));
  if (ausgabe === null) return null;
  const hashes = [];
  let ab = 0;
  // Je Objekt: `<objekt> blob <laenge>\n<inhalt>\n`.
  while (ab < ausgabe.length) {
    const kopfEnde = ausgabe.indexOf(0x0a, ab);
    const laenge = Number(/^[0-9a-f]+ blob (\d+)$/.exec(ausgabe.toString("utf-8", ab, kopfEnde))?.[1] ?? Number.NaN);
    if (Number.isNaN(laenge)) return null;
    hashes.push(inhaltHash(ausgabe.subarray(kopfEnde + 1, kopfEnde + 1 + laenge)));
    ab = kopfEnde + 1 + laenge + 1;
  }
  return hashes.length === objekte.length ? hashes : null;
}

/**
 * Die Dateien, deren Inhalt im Commit `commit` dem Lieferstand gleicht, in der Reihenfolge des
 * Baums. Einstellungsdateien stehen nicht darin: Das Projekt ergaenzt sie, der Lieferstand fuehrt
 * sie nur mit ihren Eintraegen. Ohne feststellbaren Lieferstand oder Commit leer (E2).
 */
export function kitTeile(commit, { wurzel = process.cwd(), env = process.env } = {}) {
  const stand = lieferstandLesen(wurzel, { env });
  if (!stand.ok) return [];
  const { dateien } = stand.lieferstand;
  const kandidaten = dateienImCommit(wurzel, commit).filter(({ pfad }) => Object.hasOwn(dateien, pfad));
  if (kandidaten.length === 0) return [];
  const hashes = inhaltHashes(wurzel, kandidaten.map(({ objekt }) => objekt));
  if (hashes === null) return [];
  return kandidaten.filter(({ pfad }, i) => hashes[i] === dateien[pfad]).map(({ pfad }) => pfad);
}

/** Gleicht der Inhalt der Datei `pfad` im Commit `commit` dem Lieferstand? Im Zweifel nein (E2). */
export function istKitDatei(commit, pfad, optionen = {}) {
  return kitTeile(commit, optionen).includes(pfad);
}

/** Die Einstellungsdatei der Sitzung: je Rechner, in der Regel nicht versioniert. */
const LOKALE_EINSTELLUNGEN = ".claude/settings.local.json";

/**
 * Der Text der Einstellungsdatei `datei` im Commit. Nur die lokale Einstellungsdatei kommt, wenn der
 * Commit sie nicht fuehrt, aus dem Arbeitsbaum der Hauptkopie. Sonst `null`; wirft, wenn sie sich
 * nicht lesen laesst.
 */
function einstellungsText(wurzel, commit, datei) {
  const voll = commitKennung(wurzel, commit);
  const eintrag = voll && git(wurzel, ["ls-tree", "-z", voll, "--", datei])?.toString("utf-8");
  if (typeof eintrag !== "string") return null;
  if (eintrag === "") return datei === LOKALE_EINSTELLUNGEN ? readFileSync(join(hauptkopie(wurzel), datei), "utf-8") : null;
  const objekt = /^100\d{3} blob ([0-9a-f]+)\t/.exec(eintrag)?.[1];
  return (objekt && git(wurzel, ["cat-file", "blob", objekt])?.toString("utf-8")) ?? null;
}

// Zeichenketten, Klammern und Trenner, sonst Zahlen und Woerter; Leerraum faellt heraus.
const JSON_MARKE = /"[^"\\]*(?:\\.[^"\\]*)*"|[{}[\],:]|[^\s{}[\],:"]+/g;

/**
 * Alle Knoten des JSON-Texts als `[{ pfad, start, ende }]`: `pfad` sind die Schluessel ohne
 * Listenindex, `start` und `ende` die Zeichen im Text. Wirft bei kaputtem JSON und bei einem
 * doppelten Schluessel: Welcher Wert dann gilt, haengt vom Leser ab.
 */
function jsonKnoten(text) {
  JSON.parse(text);
  const marken = [...text.matchAll(JSON_MARKE)];
  const knoten = [];
  let i = 0;
  const schluessel = (namen) => {
    const name = JSON.parse(marken[i][0]);
    if (namen.has(name)) throw new SyntaxError(`doppelter Schluessel ${name}`);
    namen.add(name);
    i += 2; // der Name und der Doppelpunkt
    return name;
  };
  const wert = (pfad) => {
    const [kopf] = marken[i];
    const start = marken[i].index;
    if (kopf === "{" || kopf === "[") {
      const namen = new Set();
      i++;
      while (marken[i][0] !== "}" && marken[i][0] !== "]") {
        if (marken[i][0] === ",") i++;
        wert(kopf === "{" ? [...pfad, schluessel(namen)] : pfad);
      }
    }
    knoten.push({ pfad, start, ende: marken[i].index + marken[i][0].length });
    i++;
  };
  wert([]);
  return knoten;
}

/**
 * Der Bereich `{ start, ende }`, den die Zeilen `von` bis `bis` (ab 1) im Text belegen, ohne
 * Leerraum am Rand und ohne das Komma hinter dem letzten Wert; `null`, wenn es sie nicht gibt oder
 * nichts darin steht.
 */
function zeilenBereich(text, { von, bis }) {
  const zeilen = text.split("\n");
  if (!(von >= 1 && von <= bis && bis <= zeilen.length)) return null;
  const davor = zeilen.slice(0, von - 1).reduce((summe, zeile) => summe + zeile.length + 1, 0);
  const inhalt = zeilen.slice(von - 1, bis).join("\n").trimEnd().replace(/,$/, "").trimEnd();
  const kern = inhalt.trimStart();
  if (kern === "") return null;
  const start = davor + inhalt.length - kern.length;
  return { start, ende: start + kern.length };
}

/**
 * Die unveraenderten Eintraege des Kits aus dem Lieferstand, in denen die Zeilen `{ von, bis }` der
 * Einstellungsdatei `datei` ganz liegen. Der Knoten muss denselben Pfad ohne Listenindex und denselben
 * Wert tragen wie ein Eintrag im Lieferstand; steht auf den Zeilen mehr als er, gehoeren sie zum
 * Projekt. Im Zweifel leer (E2, E3). Wirft nie.
 */
function kitEintraegeAn(commit, datei, zeilen, { wurzel = process.cwd(), env = process.env } = {}) {
  const stand = lieferstandLesen(wurzel, { env });
  if (!stand.ok || !zeilen || !Object.hasOwn(stand.lieferstand.einstellungen, datei)) return [];
  const eintraege = stand.lieferstand.einstellungen[datei];
  try {
    const text = einstellungsText(wurzel, commit, datei);
    const bereich = text === null ? null : zeilenBereich(text, zeilen);
    if (bereich === null) return [];
    const knoten = jsonKnoten(text)
      .filter(({ start, ende }) => start <= bereich.start && ende >= bereich.ende)
      .map(({ pfad, start, ende }) => ({ pfad, wert: JSON.parse(text.slice(start, ende)) }));
    return eintraege.filter((eintrag) => knoten.some((k) => isDeepStrictEqual(eintrag, k)));
  } catch {
    return []; // Datei fehlt, ist nicht lesbar oder kein eindeutiges JSON
  }
}

/** Liegen die Zeilen `{ von, bis }` der Einstellungsdatei `datei` ganz in einem unveraenderten Eintrag des Kits? */
export function istKitZeile(commit, datei, zeilen, optionen = {}) {
  return kitEintraegeAn(commit, datei, zeilen, optionen).length > 0;
}

/** Die Fundstelle `<datei>[:<zeile>[-<zeile>]]` als `{ datei, zeilen }`, `zeilen` null ohne Zeile. */
function fundstelleTeilen(fundstelle) {
  const [, datei = null, von, bis = von] = /^(.+?)(?::(\d+)(?:-(\d+))?)?$/s.exec(fundstelle ?? "") ?? [];
  return { datei, zeilen: von === undefined ? null : { von: Number(von), bis: Number(bis) } };
}

/**
 * Die Herkunft der Fundstelle `<datei>[:<zeile>[-<zeile>]]` im Commit `commit`: "kit" fuer eine
 * unveraenderte Datei des Kits und fuer die Zeilen eines unveraenderten Eintrags des Kits in einer
 * Einstellungsdatei, sonst "projekt". Einzige Stelle, die diese Frage beantwortet (Issue #3654).
 */
export function herkunft(commit, fundstelle, optionen = {}) {
  const { datei, zeilen } = fundstelleTeilen(fundstelle);
  if (!datei) return "projekt";
  return istKitDatei(commit, datei, optionen) || istKitZeile(commit, datei, zeilen, optionen) ? "kit" : "projekt";
}

// Die Zeile mit der Fassung in einer Kit-Datei: Sie wechselt mit jeder Fassung, ohne dass sich sonst etwas aendert.
const FASSUNGS_ZEILE = /^(?:export )?const KIT_VERSION = "[^"]*";\s*$/;

/**
 * Die genannten Zeilen einer Kit-Datei als `{ zeilen, inhalt }`, ohne die Zeile `KIT_VERSION`. Ohne
 * Zeilenangabe, bei Zeilen ausserhalb der Datei und ohne Inhalt darauf gilt die ganze Datei.
 */
function dateiStelle(text, zeilen) {
  const alle = text.split("\n");
  const ohneFassung = (teil) => teil.filter((zeile) => !FASSUNGS_ZEILE.test(zeile)).join("\n");
  const bis = Math.min(zeilen?.bis ?? 0, alle.length);
  const genannt = zeilen && zeilen.von >= 1 && zeilen.von <= bis ? { von: zeilen.von, bis } : null;
  const inhalt = genannt ? ohneFassung(alle.slice(genannt.von - 1, genannt.bis)) : "";
  return { zeilen: genannt, inhalt: inhalt.trim() === "" ? ohneFassung(alle) : inhalt };
}

/**
 * Der Wert eines Eintrags ohne Angaben zu Projekt und Rechner: Der Schreibort in den lokalen
 * Einstellungen traegt Projektnamen und Heimatverzeichnis, und beides verlaesst das Projekt nicht.
 */
function neutralerWert(wert, wurzel, env) {
  const ersetzungen = [[projektKennung(hauptkopie(wurzel)), "<projekt>"], [festeBasis(env), "<ablage>"], [homedir(), "~"]];
  const neutral = (teil) => {
    if (typeof teil === "string") return ersetzungen.reduce((text, [von, zu]) => text.replaceAll(von, zu), teil);
    if (Array.isArray(teil)) return teil.map(neutral);
    return istObjekt(teil) ? Object.fromEntries(Object.entries(teil).map(([name, w]) => [name, neutral(w)])) : teil;
  };
  return neutral(wert);
}

/**
 * Was das Kit zu einer Fundstelle an einem unveraenderten Teil von sich selbst sagen kann (Issue #3659,
 * Plan #3649 E6), nur aus dem Lieferstand und der ihm gleichen Datei: `{ fassung, ausgabe, datei, zeilen,
 * eintraege, inhalt }`. `eintraege` sind die ueberspannten Eintraege einer Einstellungsdatei, sonst null.
 * `inhalt` ist der Text, an dem die Stelle ueber Fassungen wiederzuerkennen ist. Gehoert die Stelle zum
 * Projekt, `null`.
 */
export function kitStelle(commit, fundstelle, { wurzel = process.cwd(), env = process.env } = {}) {
  const { datei, zeilen } = fundstelleTeilen(fundstelle);
  const stand = lieferstandLesen(wurzel, { env });
  if (!datei || !stand.ok) return null;
  const { fassung, ausgabe } = stand.lieferstand;
  if (istKitDatei(commit, datei, { wurzel, env })) {
    const objekt = dateienImCommit(wurzel, commit).find(({ pfad }) => pfad === datei)?.objekt;
    const text = objekt ? git(wurzel, ["cat-file", "blob", objekt]) : null;
    return text === null ? null : { fassung, ausgabe, datei, eintraege: null, ...dateiStelle(text.toString("utf-8"), zeilen) };
  }
  const eintraege = kitEintraegeAn(commit, datei, zeilen, { wurzel, env }).map(({ pfad, wert }) => ({ pfad, wert: neutralerWert(wert, wurzel, env) }));
  return eintraege.length === 0 ? null : { fassung, ausgabe, datei, zeilen: null, eintraege, inhalt: JSON.stringify(eintraege.map(({ wert }) => wert)) };
}
