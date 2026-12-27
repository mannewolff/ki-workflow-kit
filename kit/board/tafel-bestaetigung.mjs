// SPDX-License-Identifier: MIT
/**
 * board/tafel-bestaetigung.mjs — der Stand der bestaetigten Aufgabentafel, die Frage nach ihr und
 * das Festhalten (Issue #3445, Plan #3442 E1 bis E6, E8, E10, E16; Fachplan #2763, Kriterien 1 bis 4).
 *
 * Bestaetigt ist eine Tafel, wenn ihre Adresse im Feld `host` von
 * `<TBX_CONFIG_DIR | ~/.config/toolbox-cli>/config.json` steht, ausserhalb des Projekts (E1). Diese
 * Datei schreiben zwei: das Kit hier und `tbx auth login`; das Kit aendert nur `host` (E5).
 * Verglichen wird allein ueber `URL.origin` (Schema, Rechner, Anschluss), ein Pfad oder ein
 * Schraegstrich am Ende aendert nichts (Kriterium 1).
 *
 * Adapter, Kommando, Hook, Pruefung der Einrichtung, Runner und App nutzen diesen einen Baustein,
 * damit kein zweiter Vergleich driftet (E6). Er liest ohne Netz und sendet nie einen Schluessel.
 */

import { readFileSync, writeFileSync, mkdirSync, chmodSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";
import { randomUUID } from "node:crypto";

import { BoardError } from "./grundlagen.mjs";
import { text } from "./namen.mjs";
import { TEXTE } from "../texte/board-tafel-bestaetigung.mjs";
import { TEXTE as ADAPTER_TEXTE } from "../texte/board-adapter.mjs";

export { TEXTE };

const t = (schluessel, werte) => text(TEXTE, schluessel, werte);

/**
 * Der feste Satz, mit dem `tafelUnbestaetigt` und `tafelAbweichend` beginnen (E10). Ein Vertragswert:
 * Der Runner erkennt die Meldung an ihm und haelt sofort an. Er steht in beiden Sprachen gleich,
 * damit der Runner ihn unabhaengig von der Sprache des Projekts findet, und wird nicht umformuliert.
 */
export const KENNSATZ = "Aufgabentafel nicht bestätigt (task board not confirmed).";

/** Die Zustaende aus `tafelStand` (E2). */
export const ZUSTAENDE = Object.freeze({
  BESTAETIGT: "bestaetigt",
  UNBESTAETIGT: "unbestaetigt",
  ABWEICHEND: "abweichend",
  OHNE_ADRESSE: "ohne-adresse",
  ENTFAELLT: "entfaellt",
});

/** Der Ordner der Anmeldung: `TBX_CONFIG_DIR`, sonst `~/.config/toolbox-cli` wie beim tbx-CLI. */
function anmeldeOrdner(env) {
  return env?.TBX_CONFIG_DIR || join(homedir(), ".config", "toolbox-cli");
}

/** Ein getrimmter, nicht leerer Text oder null. */
function adresseOderNull(wert) {
  return typeof wert === "string" && wert.trim() ? wert.trim() : null;
}

/** Der Ursprung einer Adresse (Schema, Rechner, Anschluss), bei einer unlesbaren Adresse null. */
function ursprungVon(adresse) {
  try {
    return new URL(String(adresse)).origin;
  } catch {
    return null;
  }
}

/** Die gespeicherte Adresse aus config.json; fehlt die Datei oder ist sie kaputt, null. */
function gespeicherteAdresse(readFile, datei) {
  try {
    return adresseOderNull(JSON.parse(readFile(datei))?.host);
  } catch {
    return null; // keine oder kaputte config.json — bestaetigt keine Tafel
  }
}

/**
 * Eine Adresse fuer die Anzeige (Issue #3469): der Ursprung einer lesbaren http- oder https-Adresse,
 * sonst ein fester Platzhalter. `toolbox.host` kommt aus den gemeinsamen Einstellungen, die jeder
 * Mitwirkende aendern kann; ein Pfad, weitere Zeilen oder Steuerzeichen gelangen so nicht in eine Meldung.
 */
export function anzeigeAdresse(adresse) {
  try {
    const url = new URL(String(adresse));
    if (url.protocol === "https:" || url.protocol === "http:") return url.origin;
  } catch {
    // unlesbar: Platzhalter
  }
  return t("tafelAdresseOhneAnzeige");
}

/** Die Meldung zu einem Zustand, mit `quelle` als Zugangsquelle; leer, wo es nichts zu melden gibt. */
function meldung(stand, quelle) {
  const ziel = anzeigeAdresse(stand.projekt);
  const werte = { kennsatz: KENNSATZ, ziel, datei: stand.datei, quelle };
  if (stand.zustand === ZUSTAENDE.UNBESTAETIGT) return t("tafelUnbestaetigt", werte);
  if (stand.zustand === ZUSTAENDE.ABWEICHEND) {
    const gespeichert = anzeigeAdresse(stand.bestaetigt);
    const warnung = t("tafelWarnung", { ziel, gespeichert });
    return t("tafelAbweichend", { ...werte, warnung, gespeichert });
  }
  if (stand.zustand === ZUSTAENDE.OHNE_ADRESSE) return text(ADAPTER_TEXTE, "keinHost");
  return "";
}

/**
 * Der Stand der Aufgabentafel, lokal und ohne Netz (E2): `{ zustand, projekt, bestaetigt, zeile, datei }`.
 * `projekt` ist `toolbox.host` der gemeinsamen Einstellungen, `bestaetigt` die gespeicherte Adresse,
 * beide getrimmt oder null; `zeile` die Meldung fuer den Menschen, leer bei `bestaetigt` und
 * `entfaellt`; `datei` der Pfad der config.json. Bei einem anderen `issueTracker` wird die Datei
 * nicht gelesen.
 */
export function tafelStand({ cfg, env = process.env, readFile = (p) => readFileSync(p, "utf-8") } = {}) {
  const datei = join(anmeldeOrdner(env), "config.json");
  if (cfg?.issueTracker !== "toolbox") {
    return { zustand: ZUSTAENDE.ENTFAELLT, projekt: null, bestaetigt: null, zeile: "", datei };
  }
  const projekt = adresseOderNull(cfg?.toolbox?.host);
  const bestaetigt = gespeicherteAdresse(readFile, datei);
  let zustand;
  if (projekt && bestaetigt) {
    const ziel = ursprungVon(projekt);
    zustand = ziel && ziel === ursprungVon(bestaetigt) ? ZUSTAENDE.BESTAETIGT : ZUSTAENDE.ABWEICHEND;
  } else if (projekt) {
    zustand = ZUSTAENDE.UNBESTAETIGT;
  } else {
    zustand = bestaetigt ? ZUSTAENDE.BESTAETIGT : ZUSTAENDE.OHNE_ADRESSE;
  }
  const stand = { zustand, projekt, bestaetigt, zeile: "", datei };
  stand.zeile = meldung(stand, t("tafelQuelleOhne"));
  return stand;
}

/**
 * Die Zeile zur Aufgabentafel fuer den Kontext des Sprachmodells (Issue #3469): je Zustand ein fester
 * Status mit festem Handlungshinweis, ohne jede Adresse — weder aus den gemeinsamen Einstellungen noch
 * aus der Anmeldung. Leer, wo `zeile` leer ist; bei `ohne-adresse` der feste Rat aus `keinHost`.
 */
export function kontextZeile(stand) {
  if (stand?.zustand === ZUSTAENDE.UNBESTAETIGT) return t("tafelKontextUnbestaetigt", { kennsatz: KENNSATZ });
  if (stand?.zustand === ZUSTAENDE.ABWEICHEND) return t("tafelKontextAbweichend", { kennsatz: KENNSATZ });
  if (stand?.zustand === ZUSTAENDE.OHNE_ADRESSE) return text(ADAPTER_TEXTE, "keinHost");
  return "";
}

/**
 * Der Grund, unter dem ein automatischer Lauf vor dem ersten Zugriff auf die Tafel anhaelt (Issue #3453,
 * Plan #3442 E11). Derselbe Wert, den der Runner nach einem gescheiterten Zugriff traegt (Issue #3452).
 */
export const GRUND_UNBESTAETIGT = "tafel-unbestaetigt";

/** Die Zustaende, in denen kein Schluessel an die Tafel geht. */
const SPERRENDE_ZUSTAENDE = new Set([ZUSTAENDE.UNBESTAETIGT, ZUSTAENDE.ABWEICHEND, ZUSTAENDE.OHNE_ADRESSE]);

/**
 * Die Vorpruefung eines automatischen Laufs (Issue #3453, Plan #3442 E11), lokal und ohne Netz: `null`,
 * wenn der Lauf die Tafel erreichen darf (`bestaetigt`, `entfaellt`), sonst `{ grund, zustand, zeile }`
 * mit `grund` `tafel-unbestaetigt` und der Meldung des Bausteins als `zeile`. Der Lauf endet dann, ohne
 * die Tafel zu fragen, und legt den Grund in seiner lokalen Ablage ab.
 */
export function tafelVorpruefung({ cfg, env = process.env, readFile } = {}) {
  const stand = tafelStand({ cfg, env, ...(readFile ? { readFile } : {}) });
  if (!SPERRENDE_ZUSTAENDE.has(stand.zustand)) return null;
  return { grund: GRUND_UNBESTAETIGT, zustand: stand.zustand, zeile: stand.zeile };
}

/**
 * Wirft, wenn der Stand keinen Schluessel an die Tafel erlaubt: `tafelUnbestaetigt` bzw.
 * `tafelAbweichend` mit `quelle` als Zugangsquelle, bei `ohne-adresse` den Rat aus `keinHost`.
 * `quelle` ist der Text der Zugangsquelle, nie der Schluessel.
 */
export function pruefeTafel(stand, quelle) {
  if (stand.zustand === ZUSTAENDE.BESTAETIGT || stand.zustand === ZUSTAENDE.ENTFAELLT) return;
  throw new BoardError(meldung(stand, quelle));
}

/** Ob der Rechnername auf diese Maschine zeigt: localhost, 127.0.0.0/8 oder [::1] (E4). */
function eigeneMaschine(rechner) {
  return rechner === "localhost" || rechner === "[::1]" || /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(rechner);
}

/**
 * Die Adresse, wie sie gespeichert wird (E4, E5): getrimmt, ohne Schraegstrich am Ende, nur
 * `https://` oder `http://` auf dieser Maschine. Wirft sonst.
 */
function zulaessigeAdresse(adresse) {
  let roh = typeof adresse === "string" ? adresse.trim() : "";
  while (roh.endsWith("/")) roh = roh.slice(0, -1);
  let url;
  try {
    url = new URL(roh);
  } catch {
    throw new BoardError(t("tafelAdresseUnlesbar", { adresse: roh }));
  }
  const gesichert = url.protocol === "https:";
  const lokal = url.protocol === "http:" && eigeneMaschine(url.hostname);
  if (!gesichert && !lokal) throw new BoardError(t("tafelAdresseUngesichert", { adresse: roh }));
  return roh;
}

/** Der Inhalt der config.json als Objekt; fehlt sie, ein leeres. Eine kaputte wirft und nennt die Datei. */
function bisherigeEinstellungen(datei) {
  let roh;
  try {
    roh = readFileSync(datei, "utf-8");
  } catch (e) {
    if (e.code === "ENOENT") return {};
    throw new BoardError(t("tafelDateiUnlesbar", { datei, grund: e.code || e.message }));
  }
  let daten;
  try {
    daten = JSON.parse(roh);
  } catch {
    daten = null;
  }
  if (daten === null || typeof daten !== "object" || Array.isArray(daten)) {
    throw new BoardError(t("tafelDateiKaputt", { datei }));
  }
  return daten;
}

/** Legt `ordner` an, wenn er fehlt, und gibt ihm die Rechte 0700. */
export function ordnerAbschirmen(ordner) {
  mkdirSync(ordner, { recursive: true, mode: 0o700 });
  chmodSync(ordner, 0o700);
}

/**
 * Schreibt `daten` als JSON nach `ordner/dateiname`, ueber eine Zwischendatei mit Umbenennen, Datei
 * 0600, Ordner 0700, und gibt den Pfad zurueck. Auch die Ablage der erlaubten Pruefprogramme
 * (board/pruefer-erlaubnis.mjs, Issue #3690) schreibt hierueber.
 */
export function schreibeAbgeschirmt({ ordner, dateiname, daten }) {
  ordnerAbschirmen(ordner);
  const datei = join(ordner, dateiname);
  const zwischen = join(ordner, `${dateiname}.${process.pid}.${randomUUID()}.tmp`);
  try {
    writeFileSync(zwischen, `${JSON.stringify(daten, null, 2)}\n`, { mode: 0o600 });
    chmodSync(zwischen, 0o600);
    renameSync(zwischen, datei);
  } catch (e) {
    rmSync(zwischen, { force: true });
    throw e;
  }
  return datei;
}

/**
 * Haelt `adresse` als bestaetigte Tafel fest (E4, E5): Die uebrigen Felder der config.json bleiben,
 * nur `host` wird gesetzt, ueber eine Zwischendatei mit Umbenennen, Datei 0600, Ordner 0700. Eine
 * kaputte Datei wird nicht ueberschrieben. Gibt `{ datei, host }` zurueck. Exportiert auch fuer die
 * Einrichtung in der App, die sie nach einem Klick des Menschen selbst ruft (E16).
 */
export function bestaetigeTafel({ adresse, env = process.env } = {}) {
  const host = zulaessigeAdresse(adresse);
  const ordner = anmeldeOrdner(env);
  ordnerAbschirmen(ordner);
  const daten = { ...bisherigeEinstellungen(join(ordner, "config.json")), host };
  const datei = schreibeAbgeschirmt({ ordner, dateiname: "config.json", daten });
  return { datei, host };
}

/** Ob die Antwort ein Ja ist: nur ja, j, yes oder y, ohne Ruecksicht auf Gross- und Kleinschreibung. */
export function istJa(antwort) {
  return ["ja", "j", "yes", "y"].includes(String(antwort ?? "").trim().toLowerCase());
}

const gesetzt = (wert) => typeof wert === "string" && wert.trim() !== "";

/** Terminal fuer Ein- und Ausgabe des Menschen. */
export function terminalDa() {
  return Boolean(process.stdin.isTTY && process.stdout.isTTY);
}

/** Liest eine Zeile vom Terminal; ein Ende der Eingabe gilt als leere Antwort. */
export async function frageAmTerminal(frage) {
  const { createInterface } = await import("node:readline/promises");
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return await rl.question(frage);
  } catch {
    return "";
  } finally {
    rl.close();
  }
}

/**
 * Fragt den Menschen, ob die Adresse der gemeinsamen Einstellungen die Tafel seines Teams ist (E3, E8).
 * Gefragt wird nur bei `unbestaetigt` und `abweichend`, nur wenn `istTerminal()` wahr ist und weder
 * `KIT_AGENT_MODEL` noch `KIT_APP_SESSION` gesetzt ist; `KIT_INSTALL_TTY` schaltet nichts frei.
 * `istTerminal` und `frage` ersetzt nur ein Test im selben Prozess — einen Weg ueber die Umgebung
 * gibt es nicht. Bei Ja haelt `bestaetigeTafel` die Adresse fest, sonst bleibt alles, wie es ist.
 * Gibt `{ gefragt, bestaetigt, datei? }` zurueck.
 */
export async function frageTafel(stand, { istTerminal = terminalDa, frage = frageAmTerminal, env = process.env } = {}) {
  const offen = stand?.zustand === ZUSTAENDE.UNBESTAETIGT || stand?.zustand === ZUSTAENDE.ABWEICHEND;
  if (!offen || gesetzt(env?.KIT_AGENT_MODEL) || gesetzt(env?.KIT_APP_SESSION) || !istTerminal()) {
    return { gefragt: false, bestaetigt: false };
  }
  const teile = [];
  if (stand.zustand === ZUSTAENDE.ABWEICHEND) {
    teile.push(t("tafelWarnung", { ziel: stand.projekt, gespeichert: stand.bestaetigt }), "");
  }
  teile.push(t("tafelFrage", { ziel: stand.projekt }));
  const antwort = await frage(teile.join("\n"));
  if (!istJa(antwort)) return { gefragt: true, bestaetigt: false };
  const { datei } = bestaetigeTafel({ adresse: stand.projekt, env });
  return { gefragt: true, bestaetigt: true, datei };
}

/** Die Zustaende, in denen `tracker confirm` fragt: Es gibt eine Adresse, die noch nicht bestaetigt ist. */
const OFFEN = Object.freeze([ZUSTAENDE.UNBESTAETIGT, ZUSTAENDE.ABWEICHEND]);

/**
 * Was vor der Frage feststehen muss (E4, E5): Die Adresse laesst sich bestaetigen, und die
 * config.json ist lesbar oder fehlt. Wirft sonst mit der Meldung des Bausteins — so nennt
 * `tracker confirm` auch ohne Terminal die kaputte Datei und die abgewiesene Adresse.
 */
function vorDerFrage(stand) {
  zulaessigeAdresse(stand.projekt);
  bisherigeEinstellungen(stand.datei);
}

/**
 * `tracker confirm` (Issue #3447, Plan #3442 E2 bis E5; Kriterium 4): fragt den Menschen am Terminal
 * und haelt die Adresse fest. Gefragt wird nur in `unbestaetigt` und `abweichend`, nur ueber
 * `frageTafel` mit deren Terminal-Erkennung; es gibt keine Option und keinen Weg ueber die Umgebung.
 * Gibt `{ exit, stdout, stderr }` zurueck: Exit 0, wenn die Tafel danach bestaetigt ist oder nichts
 * zu bestaetigen war, sonst Exit 1 mit der Meldung, und nichts ist geschrieben.
 */
async function trackerBestaetigen(stand, env) {
  if (stand.zustand === ZUSTAENDE.BESTAETIGT) {
    return { exit: 0, stdout: t("tafelSchonBestaetigt", { host: stand.projekt ?? stand.bestaetigt }) };
  }
  if (stand.zustand === ZUSTAENDE.ENTFAELLT) return { exit: 0, stdout: t("tafelEntfaelltHier") };
  if (!OFFEN.includes(stand.zustand)) return { exit: 1, stderr: stand.zeile };
  try {
    vorDerFrage(stand);
  } catch (e) {
    if (!(e instanceof BoardError)) throw e;
    return { exit: 1, stderr: e.message };
  }
  const ergebnis = await frageTafel(stand, { env });
  if (ergebnis.bestaetigt) return { exit: 0, stdout: t("tafelBestaetigt", { host: stand.projekt, datei: ergebnis.datei }) };
  if (ergebnis.gefragt) return { exit: 1, stderr: `${t("tafelNichtBestaetigt")}\n\n${stand.zeile}` };
  const grund = gesetzt(env?.KIT_AGENT_MODEL) || gesetzt(env?.KIT_APP_SESSION) ? "tafelNurMensch" : "tafelKeinTerminal";
  return { exit: 1, stderr: `${t(grund)}\n\n${stand.zeile}` };
}

/**
 * Die Achse `tracker` von board.mjs (Issue #3447, Plan #3442 E2): `status` gibt den Stand lokal und
 * ohne Netz als JSON aus (`zustand`, `projekt`, `bestaetigt`, `zeile`), `confirm` fragt nach der
 * Tafel. `zusatz` sind die Argumente nach dem Befehl; jedes wird abgewiesen, auch `--yes` (E3).
 * Gibt `{ exit, stdout?, stderr? }` zurueck, `null` bei einem unbekannten Befehl.
 */
export async function trackerBefehl(befehl, zusatz, { cfg, env = process.env } = {}) {
  if (befehl !== "status" && befehl !== "confirm") return null;
  if (zusatz.length > 0) return { exit: 1, stderr: t("trackerArgumentUnbekannt", { befehl, argument: zusatz[0] }) };
  const stand = tafelStand({ cfg, env });
  if (befehl === "status") {
    const { zustand, projekt, bestaetigt, zeile } = stand;
    return { exit: 0, stdout: JSON.stringify({ zustand, projekt, bestaetigt, zeile }, null, 2) };
  }
  return trackerBestaetigen(stand, env);
}
