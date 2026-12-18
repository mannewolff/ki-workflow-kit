// SPDX-License-Identifier: MIT
/**
 * night/laufstand.mjs — der Laufstand des Runners (Issue #1225, Plan #1199, E17):
 * Journal, Puls und Abbruch, der eine Versuch nach einem Umgebungsfehler samt Anhalten und
 * der Waechter, der einen verstummten Lauf abschliesst.
 *
 * Ein Teil von kit/night.mjs. Der Einstieg laedt ihn erst nach der Auskunft ueber
 * --version und --help und exportiert seine Namen unveraendert weiter. Dieser Teil
 * importiert nur aus den Grundlagen, nie aus dem Einstieg: Der Einstieg laedt die Teile,
 * ein Rueckimport waere ein Zyklus. Was ein spaeterer Teil beim Ende des Prozesses
 * freigeben muss — die Markierung des festen Kit-Stands —, reicht der Einstieg an
 * `abbruchHandlerSetzen` herein.
 *
 * Nicht hier, obwohl es im Abschnitt „Laufstand“ stand: `wurzelBelegt` mit
 * `laufstandKopf`. Es fragt Plan-Praefix, fachliche Quelle, Prozess-Probe und die Budgets
 * von Kette und Prueflauf und steht seit Issue #1232 im Teil seines Hauptaufrufers,
 * kit/night/kette.mjs.
 *
 * Die Abhaengigkeiten nach aussen — Board-Aufruf, Uhr, die beiden Arten zu warten, der
 * Start des Waechters, die Prozess-Probe und das Ende des Prozesses — stehen an einer
 * Stelle und lassen sich ueber `laufstandAbhaengigkeiten` einsetzen (Plan #1199, E6):
 * So pruefen die Tests den Teil im selben Prozess, ohne Kindprozess und ohne feste Pause.
 *
 * Bewusst ohne eigene KIT_VERSION (Plan #1199, E19): Die Teile kommen im selben
 * Verzeichnis-Blob wie der Einstieg und werden nie einzeln verteilt.
 *
 * QUELLE DER WAHRHEIT: Diese Datei wird im Kit-Repo (claude-workflow-kit) gepflegt.
 * Aenderungen ausschliesslich hier vornehmen, danach `node tools/sync-blobs.mjs`.
 */

import { spawn as kindStarten, spawnSync } from "node:child_process";
import { existsSync, readFileSync, appendFileSync, writeFileSync, mkdirSync, rmSync, readdirSync, renameSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { nodeBinaer } from "./node-pfad.mjs";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";

import {
  ZUSTAND, LETZTES_PROTOKOLL, log, fail, boardRoh, laufMelden, schreibeErgebnisstand, ersteZeile,
  ladeLaufConfig, laufConfigQuelle, vergleicheText,
} from "./grundlagen.mjs";
import { RECHNER_DATEI, rechnerErmitteln } from "../board/rechner.mjs";
import { GRUND_UNBESTAETIGT, KENNSATZ as TAFEL_KENNSATZ, tafelVorpruefung } from "../board/tafel-bestaetigung.mjs";
import { eintragen as meldungEintragen } from "./meldungen.mjs";

// Die Texte an den Menschen liegen unter kit/texte/night-laufstand.mjs (Issue #1525).
import { TEXTE } from "../texte/night-laufstand.mjs";

export { TEXTE };

// Das Register mit literalem Pfad und abgefangen, wie in den Grundlagen (Issue #1485): Fehlt
// board/namen.mjs neben night.mjs, bleiben die Texte deutsch.
const namen = await import("../board/namen.mjs").catch(() => null);

function t(schluessel, werte = {}) {
  if (namen) return namen.text(TEXTE, schluessel, werte);
  return TEXTE.de[schluessel].replaceAll(/\{([A-Za-z_]\w*)\}/g, (_, name) => String(werte[name]));
}

// Ohne Register die deutschen Namen, wie es sie bis Issue #1440 allein gab.
const MARKER_OHNE_REGISTER = Object.freeze({ laufId: "Lauf-ID:", stand: "Stand:", position: "Position:", protokoll: "Protokoll:" });

// Der Baustein der Meldung an den PO, abgefangen wie das Register: Fehlt board/meldung.mjs neben
// night.mjs, bleibt es beim bisherigen Text (Issue #2297, Plan #2238 A6, E5).
const meldung = await import("../board/meldung.mjs").catch(() => null);

/** Der Name eines Laufstand-Markers in der Sprache des Prozesses. */
function marker(sache) {
  return namen ? namen.markerName(sache, namen.prozessSprache()) : MARKER_OHNE_REGISTER[sache];
}

// Der Einstieg, den der Waechter als eigenen Prozess startet — er liegt eine Ebene hoeher.
const EINSTIEG = resolve(dirname(fileURLToPath(import.meta.url)), "..", "night.mjs");

// --- Abhaengigkeiten nach aussen (Plan #1199, E6) ---

const VORGABEN = Object.freeze({
  board: (...cliArgs) => boardRoh(...cliArgs),
  jetzt: () => new Date(),
  // Synchron ueber `Atomics.wait` wie in kit/checks.mjs: `board()` ist synchron, und ein
  // asynchroner Umbau beruehrte jede Aufrufstelle (E13).
  schlaf: (ms) => { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); },
  warten: (ms) => new Promise((r) => setTimeout(r, ms)),
  spawn: kindStarten,
  kill: (pid, signal) => process.kill(pid, signal),
  beenden: (code) => process.exit(code),
  // Das Umbenennen, mit dem der Puls die alte Fassung ersetzt (Issue #1262).
  umbenennen: renameSync,
});
const abh = { ...VORGABEN };

/**
 * Setzt Abhaengigkeiten des Teils ein; nicht genannte behalten ihren Wert, ohne Argument
 * gelten wieder alle Vorgaben. Nur fuer Tests — der Runner arbeitet mit den Vorgaben.
 */
export function laufstandAbhaengigkeiten(neu) {
  if (neu === undefined) {
    Object.assign(abh, VORGABEN);
    return;
  }
  for (const [name, fn] of Object.entries(neu)) {
    if (!Object.hasOwn(VORGABEN, name)) throw new Error(t("abhaengigkeitUnbekannt", { name }));
    abh[name] = fn;
  }
}

const isoJetzt = () => abh.jetzt().toISOString();

// --- Laufstand: Journal, Puls, Abbruch (Issue #1084, Plan #1079 E5, E6, E8) ---

// SYNC: dieselben Vorgaben stehen in templates/workflow.config.schema.json unter
// `night.stand` (fristMin, pauseMin).
export const STAND_VORGABEN = Object.freeze({ fristMin: 10, pauseMin: 5 });
// Journal und Puls eines Laufs liegen unter `.claude/lauf/<lauf>.jsonl` und
// `.claude/lauf/<lauf>.puls`; `<lauf>` ist der Stempel des Laufberichts.
export const LAUF_ORDNER = join(".claude", "lauf");
const PULS_TAKT_MS = 60_000;
// Das kurze Budget der Board-Aufrufe im Abbruch (E8): Ein Ctrl-C soll binnen Sekunden am
// Board stehen und nicht zwei Minuten auf ein langsames Board warten.
export const ABBRUCH_BUDGET_MS = 5_000;
let PULS_DATEI = null;
let PULS_TIMER = null;
// `art` und `phase` des Pulses (Plan #1243, E8): Zustand des Teils, nicht Argumente, weil der
// Takt `pulsSchreiben()` ohne Angabe ruft und die Datei jedes Mal neu schreibt.
const PULS_ZUSTAND = {};
// Laeuft gerade ein Abbruch (Issue #1084, E8)? Ein zweites Signal oder ein fail() aus dem
// Abbruch heraus beginnt keinen zweiten.
let ABBRUCH_LAEUFT = false;

/**
 * Laedt `night.stand` mit Vorgaben und prueft ihn (E6). Rueckgabe `{ fristMin, pauseMin }`
 * oder `{ fehler }` mit dem Feldnamen. `pauseMin` muss unter `fristMin` liegen: Waehrend
 * der Pause vor dem einen Versuch schweigt der Puls, und ein lebender Lauf gaelte sonst
 * schon als verstummt. Die Labelnamen prueft `issue run-state` in kit/board.mjs selbst.
 * `vorgaben` reicht einem Test Frist und Pause am Leser vorbei (Plan #2593, E13).
 */
export function nightStandLaden(cfg, vorgaben = STAND_VORGABEN) {
  const block = cfg?.night?.stand ?? {};
  const stand = { ...STAND_VORGABEN, ...vorgaben };
  for (const feld of Object.keys(STAND_VORGABEN)) {
    const wert = block[feld];
    if (wert === undefined) continue;
    if (typeof wert !== "number" || !Number.isFinite(wert) || wert <= 0) {
      return { fehler: t("standZahl", { feld, wert: JSON.stringify(wert) }) };
    }
    stand[feld] = wert;
  }
  if (stand.pauseMin >= stand.fristMin) {
    return { fehler: t("standPause", { pause: stand.pauseMin, frist: stand.fristMin }) };
  }
  return stand;
}

/** Haelt den Lauf mit dem Befund von `nightStandLaden` an, bevor er etwas veraendert. */
export function nightStandPruefen(cfg) {
  const stand = nightStandLaden(cfg);
  if (stand.fehler) fail(stand.fehler, "zustand");
}

const laufPfad = (repoRoot, lauf, endung) => join(repoRoot, LAUF_ORDNER, `${lauf}.${endung}`);

/**
 * Haengt eine Zeile ans Journal, synchron. Ein Schreibfehler bricht nichts ab — wie beim
 * Ergebnisstand ist das Journal Protokoll, und der Board-Aufruf danach soll trotzdem
 * versucht werden.
 */
function journalZeile(pfad, objekt) {
  try {
    mkdirSync(dirname(pfad), { recursive: true });
    appendFileSync(pfad, JSON.stringify(objekt) + "\n", "utf-8");
  } catch (err) {
    log(t("journalFehler", { pfad, fehler: err.message }));
  }
}

/**
 * Liest ein Journal (E5). Drei Zeilenarten: `lauf` (Beginn und Abbruch des Laufs), `stand`
 * (ein Standwechsel, angelegt als "offen") und `quittung` (das Board hat den Stand mit
 * dieser Nummer angenommen). Nur angehaengt, nie umgeschrieben: Eine Zeile, die vor einem
 * Absturz stand, steht danach noch. Eine unlesbare Zeile — die halbe letzte nach einem
 * Absturz — wird uebergangen.
 *
 * Der Status eines Stands ist `geschrieben` mit Quittung, `ueberholt`, wenn ein spaeterer
 * Stand derselben Karte quittiert ist (`issue run-state` ersetzt, ein Nachtrag des aelteren
 * ueberschriebe den neueren), sonst `offen`.
 */
export function journalLesen(pfad) {
  const lauf = [];
  const staende = [];
  const quittiert = new Set();
  const zeilen = existsSync(pfad) ? readFileSync(pfad, "utf-8").split(/\r?\n/) : [];
  for (const roh of zeilen) {
    if (!roh.trim()) continue;
    let zeile;
    try {
      zeile = JSON.parse(roh);
    } catch {
      continue;
    }
    if (zeile.art === "stand") staende.push(zeile);
    else if (zeile.art === "quittung") quittiert.add(zeile.nr);
    else if (zeile.art === "lauf") lauf.push(zeile);
  }
  const mitStatus = staende.map((z) => ({ ...z, status: quittiert.has(z.nr) ? "geschrieben" : "offen" }));
  mitStatus.forEach((z, i) => {
    if (z.status === "offen" && mitStatus.slice(i + 1).some((s) => s.karte === z.karte && s.status === "geschrieben")) {
      z.status = "ueberholt";
    }
  });
  return { lauf, staende: mitStatus };
}

/** Der letzte Journalstand je Karte. */
function letzteZustaende(staende) {
  const letzter = new Map();
  for (const s of staende) letzter.set(s.karte, s.zustand);
  return letzter;
}

/**
 * Die Karten, deren letzter Stand im Journal `laeuft` ist — sie zeigen einen Abbruch. Eine
 * abgegebene Karte (E3) faellt schon dadurch heraus: Ihr letzter Stand ist `abgegeben`.
 */
export function laufendeKarten(staende) {
  return [...letzteZustaende(staende)].filter(([, zustand]) => zustand === "laeuft").map(([karte]) => karte);
}

// `RECHNER_DATEI` und `rechnerErmitteln` liegen seit Issue #2465 in kit/board/rechner.mjs.
export { RECHNER_DATEI, rechnerErmitteln };

/** Der Rechner in der Lauf-ID (Plan #1113 E15), fest ueber `.claude/rechner.json` (Issue #2168). */
export const RECHNER = rechnerErmitteln();

/** Die Lauf-ID `<rechner>/<pid>/<lauf>` (Plan #1113 E15). */
export const laufIdAus = (lauf, pid = process.pid) => `${RECHNER}/${pid}/${lauf}`;

/**
 * Position der Karten im Lauf (E5): `{ k, n }` je Karte, gesetzt, sobald der Lauf seine
 * Auftraege kennt. Ein anderer Rechner schaetzt daraus, wie lange der Laufstand frisch bleibt.
 */
const LAUF_POSITIONEN = new Map();

/** Merkt die Position `{ k, n }` einer Karte im Lauf; jeder spaetere Stand der Karte traegt sie. */
export function laufPositionSetzen(karte, position) {
  LAUF_POSITIONEN.set(String(karte), position);
}

/**
 * Die Kopfzeilen des Laufstands (E3, E5, E15): welcher Runner ihn haelt, wann er ihn
 * schrieb und an welcher Stelle seines Laufs die Karte steht. Aus der Journalzeile, damit
 * ein Nachtrag den Stand des Laufs traegt, der ihn schrieb. Eine Zeile aus einem Journal
 * vor #1186 hat keine Lauf-ID und bleibt ohne Kopf. Oben steht der Teil fuer den PO, die
 * Feldzeilen und der bisherige Text folgen unveraendert darunter (Issue #2297, E5).
 */
function laufstandText(zeile) {
  if (!zeile.laufId) return zeile.text;
  const kopf = [`${marker("laufId")} ${zeile.laufId}`, `${marker("stand")} ${zeile.zeit}`];
  if (zeile.position) kopf.push(`${marker("position")} ${t("positionWert", zeile.position)}`);
  return `${mitTeilFuerPo(zeile.zustand, [zeile.text, kopf.join("\n")].filter(Boolean).join("\n\n"), zeile.po)}\n`;
}

// Je Zustand der Satz fuer den PO und die eine Handlung; ohne Handlung sagt die Meldung, dass nichts
// zu tun ist. Der Wortlaut bleibt allgemein, denn der Text eines Stands ist Text fuer den Support.
const PO_STAND = Object.freeze({
  laeuft: { was: "poLaeuft", handlungen: [] },
  wartet: { was: "poWartet", handlungen: ["poWartetHandlung"] },
  abgebrochen: { was: "poAbgebrochen", handlungen: ["poAbgebrochenHandlung"] },
  fertig: { was: "poFertig", handlungen: ["poFertigHandlung"] },
});

/**
 * Die Einzelheiten eines Stands unter dem Teil fuer den PO; ein unbekannter Zustand bleibt ohne.
 * `eigen` ersetzt den allgemeinen Teil durch fertige Saetze `{ was, handlungen }` — der Stand
 * `wartet` eines Menschenschritts nennt Karte, Handgriff und was daran haengt (Issue #3335, E2).
 */
function mitTeilFuerPo(zustand, einzelheiten, eigen = null) {
  const po = PO_STAND[zustand];
  if (!meldung || (!po && !eigen)) return einzelheiten;
  const { was, handlungen } = eigen ?? { was: t(po.was), handlungen: po.handlungen.map((h) => t(h)) };
  return meldung.meldungBauen({ was, handlungen, einzelheiten, ziel: "board" });
}

// --- Der Stand `wartet` eines Menschenschritts (Issue #3335, Plan #3331, E2, E15) ---

/** Der Handgriff ist hoechstens so lang (E2); laenger wird er mit „…“ gekuerzt. */
export const HANDGRIFF_MAX = 300;

/** Der Handgriff, auf `HANDGRIFF_MAX` Zeichen gekuerzt; leer der Satz, dass er auf der Karte steht. */
function handgriffText(handgriff) {
  const rein = String(handgriff ?? "").replaceAll(/\s+/g, " ").trim();
  if (rein === "") return t("poMenschOhneHandgriff");
  return rein.length > HANDGRIFF_MAX ? `${rein.slice(0, HANDGRIFF_MAX - 1).trimEnd()}…` : rein;
}

/**
 * Die Meldung eines Menschenschritts: `po` fuer `standSetzen` (Karte mit Nummer und Titel, der
 * Handgriff, Zahl und Nummern der Pakete, die daran haengen, oder dass nichts daran haengt, und
 * wie es weitergeht), `einzelheiten` mit der Erkennungszeile `menschGemeldet` und `text`, den Teil
 * fuer den PO allein — den Auszug der Einheit `menschenschritt` in der Laufmeldung (E1).
 */
export function menschenschrittMeldung({ id, titel, handgriff, haengen = [] }) {
  const liste = haengen.map((n) => `#${n}`).join(", ");
  const daranText = haengen.length === 1 ? "poMenschDaranEine" : "poMenschDaran";
  const daran = haengen.length === 0 ? t("poMenschNichtsDaran") : t(daranText, { anzahl: haengen.length, liste });
  const po = {
    was: t("poMenschWas", { id, titel: String(titel ?? "").trim(), handgriff: handgriffText(handgriff), daran }),
    handlungen: [t("poMenschHandlung")],
  };
  const einzelheiten = t("menschGemeldet", { id, anzahl: haengen.length, liste: liste || t("menschKeine") });
  const text = meldung ? meldung.meldungBauen({ ...po, ziel: "board" }) : [po.was, ...po.handlungen].join("\n\n");
  return { po, einzelheiten, text };
}

/** Traegt ein Laufstand-Text die Erkennungszeile des gemeldeten Menschenschritts `id`, in einer der Sprachen? */
export function menschenschrittGemeldetIn(text, id) {
  return Object.values(TEXTE).some((tabelle) => {
    const kopf = tabelle.menschGemeldet.split("{id}")[0];
    return String(text ?? "").split(/\r?\n/).some((z) => z.trim().startsWith(`${kopf}${id},`));
  });
}

/** Der englische Wert eines Zustands fuer `issue run-state --state` (Issue #1556, Plan #1548 E5). */
const zustandWert = (zustand) => namen?.EINGABEWERTE.state[zustand] ?? zustand;

/** Schreibt einen Journal-Stand ans Board und quittiert ihn; `true`, wenn das Board ihn annahm. */
function standAnsBoard(pfad, zeile, { repoRoot, budgetMs }) {
  // Mit Prozess-Id und Nummer: Zwei Runner teilen sich sonst die Zwischendatei.
  const datei = join(tmpdir(), `${process.pid}-laufstand-${zeile.karte}-${zeile.nr}.md`);
  writeFileSync(datei, laufstandText(zeile), "utf-8");
  try {
    const res = abh.board("issue", "run-state", zeile.karte, "--state", zustandWert(zeile.zustand), "--text-file", datei, { cwd: repoRoot, budgetMs });
    if (res.status !== 0) {
      log(t("standFehler", { karte: zeile.karte, zustand: zeile.zustand, antwort: res.text.slice(0, 200) }));
      return false;
    }
    journalZeile(pfad, { art: "quittung", nr: zeile.nr, zeit: isoJetzt() });
    return true;
  } finally {
    rmSync(datei, { force: true });
  }
}

/**
 * Der Laufstand nennt das Protokoll des Schritts, der gerade an dieser Karte laeuft oder
 * zuletzt lief (Issue #1090, E16). Hier und nicht an jeder Aufrufstelle: So traegt auch der
 * Stand des Anhaltens den Pfad, und keiner der Wege vergisst ihn.
 */
/**
 * Der Satz, mit dem `update check` beim Start vor einer veralteten Kopie warnte (Issue #1846,
 * Plan #1830 E17), oder null. Jeder Laufstand dieses Laufs traegt ihn.
 */
let KIT_FASSUNG_WARNUNG = null;

/** Das Budget der Abfrage beim Start (E17); `update check` selbst wartet hoechstens 5 s (E3). */
export const KIT_FASSUNG_BUDGET_MS = 8_000;

/**
 * Fragt beim Start `board.mjs update check` ab (Issue #1846, Plan #1830 E17). Traegt die Antwort
 * `veraltet` und `hinweis`, geht der Satz ins Laufprotokoll und in jeden Laufstand dieses Laufs.
 * Exit ungleich 0 (auch ein board.mjs ohne die Achse), `ok: false` und eine Zeitueberschreitung
 * bleiben still. Kein Halt: Ein neues Release soll keinen Lauf stoppen, der mit dem alten Stand
 * sauber arbeitet (PO-Antwort 3).
 */
export function kitFassungPruefen() {
  const spawn = (befehl, argumente, optionen) => spawnSync(befehl, argumente, { ...optionen, timeout: KIT_FASSUNG_BUDGET_MS });
  const res = abh.board("update", "check", { budgetMs: KIT_FASSUNG_BUDGET_MS, spawn });
  const antwort = res.status === 0 ? res.json : null;
  if (antwort?.ok !== true || antwort.veraltet !== true || !antwort.hinweis) return;
  KIT_FASSUNG_WARNUNG = t("kitVeraltet", { hinweis: antwort.hinweis });
  log(KIT_FASSUNG_WARNUNG);
}

/** Haengt die Warnung vor einer veralteten Kopie an den Eintrag, vor die Zeile `Protokoll:` (E17). */
function mitKitFassungWarnung(eintrag) {
  if (!KIT_FASSUNG_WARNUNG) return eintrag;
  return eintrag ? `${eintrag}\n\n${KIT_FASSUNG_WARNUNG}` : KIT_FASSUNG_WARNUNG;
}

function mitProtokollZeile(karte, eintrag) {
  const rel = LETZTES_PROTOKOLL.get(karte);
  if (!rel) return eintrag;
  const zeile = `${marker("protokoll")} ${rel}`;
  return eintrag ? `${eintrag}\n\n${zeile}` : zeile;
}

/**
 * Der gemeinsame Schreibweg jedes Standwechsels (E5): erst die Journalzeile, dann
 * `issue run-state`. Scheitert der Board-Aufruf, bleibt die Zeile offen und wird beim
 * naechsten Start nachgetragen. Rueckgabe `geschrieben`, `offen` oder `null` ohne Lauf
 * (der Trockenlauf hat keinen Stempel und schreibt keinen Stand).
 *
 * Jeder Aufruf traegt eine neue Zeit, und mit ihr erneuert der Laufstand seine Zeile
 * `Stand:` (Plan #1113 E5) — jeder Stufenwechsel geht hier durch.
 *
 * `po` ersetzt den allgemeinen Teil fuer den PO (`menschenschrittMeldung`, Issue #3335) und steht
 * in der Journalzeile, damit auch ein Nachtrag ihn traegt.
 */
export function standSetzen(karte, zustand, eintrag, { lauf = ZUSTAND.LAUF_STEMPEL, repoRoot = process.cwd(), budgetMs, position = LAUF_POSITIONEN.get(String(karte)), po = null } = {}) {
  if (!lauf) return null;
  const pfad = laufPfad(repoRoot, lauf, "jsonl");
  const text = mitProtokollZeile(String(karte), mitKitFassungWarnung(mitVersuchVermerk(String(karte), eintrag)));
  const zeile = {
    art: "stand", nr: naechsteNr(pfad), zeit: isoJetzt(), karte: String(karte), zustand, text, status: "offen",
    laufId: laufIdAus(lauf), ...(position ? { position } : {}), ...(po ? { po } : {}),
  };
  journalZeile(pfad, zeile);
  return standAnsBoard(pfad, zeile, { repoRoot, budgetMs }) ? "geschrieben" : "offen";
}

const naechsteNr = (pfad) => journalLesen(pfad).staende.reduce((max, s) => Math.max(max, Number(s.nr) || 0), 0) + 1;

/**
 * Traegt eine Karte im Journal als `abgegeben` aus (Plan #1113 E3), ohne Board-Aufruf: Ein
 * anderer Runner haelt ihre Wurzel. Danach schreibt dieser Lauf nichts mehr an die Karte —
 * `laufendeKarten` und `staendeNachtragen` uebergehen sie, damit ein spaeterer Abbruch oder
 * Nachtrag den Laufstand des Gewinners nicht ueberschreibt.
 */
export function abgeben(karte, { lauf = ZUSTAND.LAUF_STEMPEL, repoRoot = process.cwd() } = {}) {
  if (!lauf) return;
  const pfad = laufPfad(repoRoot, lauf, "jsonl");
  journalZeile(pfad, { art: "stand", nr: naechsteNr(pfad), zeit: isoJetzt(), karte: String(karte), zustand: "abgegeben", text: "", status: "offen" });
}

/**
 * Lebt der Lauf, dessen Puls hier liegt? Ein Puls ohne lesbare PID gilt als tot; EPERM
 * heisst, den Prozess gibt es, er gehoert nur einem anderen Benutzer. Traegt der Laufbericht
 * einen Abschluss, ist der Lauf beendet, was die PID auch sagt: Pulse bleiben liegen, und das
 * System vergibt ihre PID neu (Issue #2163).
 */
export function laufLebt(repoRoot, lauf) {
  if (laufberichtLesen(repoRoot, lauf)?.abschluss != null) return false;
  let pid;
  try {
    pid = JSON.parse(readFileSync(laufPfad(repoRoot, lauf, "puls"), "utf-8")).pid;
  } catch {
    return false;
  }
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    abh.kill(pid, 0);
    return true;
  } catch (err) {
    return err.code === "EPERM";
  }
}

/**
 * Lebt der Lauf mit der Kennung `laufId`, seinem Start (`ZUSTAND.LAUF.start`, wie ihn das
 * Urteil des Build-Diensts traegt)? Den Puls benennt der Stempel; gefunden wird er ueber den
 * Laufbericht mit diesem Start (Plan #1965, E9; Issue #1976). Ohne solchen Bericht: nein.
 */
export function laufIdLebt(repoRoot, laufId) {
  if (!laufId) return false;
  const ordner = join(repoRoot, ".claude");
  let namen;
  try {
    namen = readdirSync(ordner);
  } catch {
    return false;
  }
  for (const name of namen) {
    const lauf = /^night-run-(.+)\.json$/.exec(name)?.[1];
    if (!lauf) continue;
    let start;
    try {
      start = JSON.parse(readFileSync(join(ordner, name), "utf-8")).start;
    } catch {
      continue;
    }
    if (start === laufId && laufLebt(repoRoot, lauf)) return true;
  }
  return false;
}

/**
 * Traegt offene Journalzeilen nach (E5) — beim Start jeder Betriebsart ausser dem
 * Trockenlauf, neben `berichteNachtragen`. Journale aufsteigend nach Name (der Stempel ist
 * die Zeit), darin in Zeilenfolge. Das Journal eines noch lebenden Laufs bleibt liegen:
 * Er schreibt selbst weiter, und ein Nachtrag von aussen koennte seinen neueren Stand mit
 * einem aelteren ueberschreiben. Idempotent, weil `issue run-state` ersetzt.
 */
export function staendeNachtragen(repoRoot = process.cwd()) {
  const ordner = join(repoRoot, LAUF_ORDNER);
  if (!existsSync(ordner)) return [];
  const journale = readdirSync(ordner).filter((n) => n.endsWith(".jsonl")).sort(vergleicheText);
  const nachgetragen = [];
  for (const name of journale) {
    const lauf = name.slice(0, -".jsonl".length);
    if (laufLebt(repoRoot, lauf)) continue;
    nachgetragen.push(...journalNachtragen(repoRoot, lauf));
  }
  return nachgetragen;
}

/** Traegt die offenen Zeilen EINES Journals nach, in Zeilenfolge — fuer Start und Waechter. */
function journalNachtragen(repoRoot, lauf) {
  const pfad = laufPfad(repoRoot, lauf, "jsonl");
  const nachgetragen = [];
  const staende = journalLesen(pfad).staende;
  const letzter = letzteZustaende(staende);
  // Eine abgegebene Karte gehoert einem anderen Runner (E3): keine ihrer Zeilen geht ans Board.
  for (const zeile of staende.filter((s) => s.status === "offen" && letzter.get(s.karte) !== "abgegeben")) {
    if (!standAnsBoard(pfad, zeile, { repoRoot })) continue;
    nachgetragen.push({ lauf, nr: zeile.nr, karte: zeile.karte, zustand: zeile.zustand });
    log(t("nachgetragen", { karte: zeile.karte, zustand: zeile.zustand, lauf }));
  }
  return nachgetragen;
}

// Woran ein Lauf einen voruebergehenden Engpass beim Anbieter eines Modells erkennt (Issue
// #1766), und wie lange er davor wartet. Ein fehlendes Werkzeug oder eine fehlende Freigabe steht
// bewusst nicht darin: Das heilt nicht durch Warten. Der Vorflug in kit/night.mjs und der
// Veroeffentlichungslauf (Issue #2704, Plan #2642, E4: das Kontingent) lesen beide von hier.
export const VORFLUG_ENGPASS_MUSTER = Object.freeze([
  /at capacity/i, /overloaded/i, /rate limit/i, /\b429\b/, /\b529\b/, /temporarily unavailable/i,
]);
export const VORFLUG_ENGPASS_WARTEZEIT_MS = 5 * 60 * 1000;

/**
 * Der Puls neben einer langen Arbeit (Issue #2704, Plan #2642, E13): Solange `arbeit` laeuft, ruft
 * `schlag` im Takt `taktMs` ueber `schlafe`; danach nicht mehr. Der Schlag schreibt das Lebenszeichen
 * und erkennt einen Abbruch, der von einem anderen Rechner kommen kann. Ein Fehler im Schlag haelt
 * die Arbeit nicht auf. Rueckgabe das Ergebnis der Arbeit.
 */
export async function mitPuls(arbeit, { schlag, taktMs, schlafe }) {
  let fertig = false;
  const takt = async () => {
    while (!fertig) {
      try {
        await schlafe(taktMs);  // eslint-disable-line no-await-in-loop -- NOSONAR S9382: der Takt wartet per Definition
      } catch {
        // Ohne Uhr gibt es keinen Takt mehr; die Arbeit laeuft ohne Puls weiter (Issue #2854).
        return;
      }
      if (fertig) return;
      try {
        await schlag();  // eslint-disable-line no-await-in-loop -- NOSONAR S9382: ein Schlag nach dem anderen
      } catch {
        // Ein verfehlter Schlag ist kein Ende der Arbeit; der naechste versucht es wieder.
      }
    }
  };
  // Der Takt laeuft bewusst neben der Arbeit und wird nicht abgewartet; er faengt seine Fehler
  // selbst ab, das Promise kann also nicht unbehandelt scheitern (Issue #2854, Sonar S9383).
  void takt();
  try {
    return await arbeit;
  } finally {
    fertig = true;
  }
}

/**
 * Der Puls des Veroeffentlichungslaufs (Issue #2707, Plan #2642, E9): ein Lauf gilt als lebend,
 * solange sein Puls (`puls` im Zustand `.claude/publish-run.json`) juenger ist als diese Frist.
 * Nicht die Prozessnummer: `ps` ist in der Sandbox gesperrt, und die Nummer ueberlebt keinen Neustart.
 */
export const VEROEFFENTLICHUNG_PULS_FRIST_MS = 3 * 60_000;

/** Ob der Puls `puls` (ISO-Zeit) zur Zeit `jetzt` (ms) juenger als `fristMs` ist; ohne lesbaren Puls nein. */
export function veroeffentlichungsPulsLebt(puls, jetzt = Date.now(), fristMs = VEROEFFENTLICHUNG_PULS_FRIST_MS) {
  const zeit = Date.parse(puls ?? "");
  return Number.isFinite(zeit) && Math.abs(jetzt - zeit) < fristMs;
}

/**
 * Schlaegt den Puls des Veroeffentlichungslaufs fuer seine ganze Lebenszeit: `schreiben()` sofort und
 * danach im Takt `taktMs`, auch zwischen den Schritten, in denen kein `mitPuls` laeuft. `unref`: Der
 * Takt haelt den Prozess nicht am Leben. `takt` und `stopp` sind fuer Tests ersetzbar. Rueckgabe die
 * Funktion, die den Takt beendet.
 */
export function veroeffentlichungsPulsStarten(schreiben, { taktMs = PULS_TAKT_MS, takt = setInterval, stopp = clearInterval } = {}) {
  const schlag = () => {
    try {
      schreiben();
    } catch {
      // Ein verfehlter Schlag ist kein Ende des Laufs; der naechste versucht es wieder.
    }
  };
  schlag();
  const timer = takt(schlag, taktMs);
  timer?.unref?.();
  return () => stopp(timer);
}

/**
 * Erneuert die Puls-Datei: Zeitstempel und PID (E6), dazu `art` und `phase`, soweit gesetzt
 * (Plan #1243, E8). Ohne Lauf ein Leerlauf.
 *
 * Atomar (Issue #1262): erst eine temporaere Datei daneben, dann das Umbenennen. Ein
 * `writeFileSync` auf den Puls leerte ihn zuerst; stirbt der Runner dazwischen oder liest der
 * Waechter genau dann, stuende kein Lebenszeichen da, und ein lebender Lauf koennte als
 * verstummt gelten. Scheitert ein Schritt, bleibt der alte Puls stehen und die temporaere
 * Datei wird entfernt.
 */
export function pulsSchreiben() {
  if (!PULS_DATEI) return;
  const temporaer = `${PULS_DATEI}.${process.pid}.tmp`;
  try {
    writeFileSync(temporaer, JSON.stringify({ zeit: isoJetzt(), pid: process.pid, ...PULS_ZUSTAND }) + "\n", "utf-8");
    abh.umbenennen(temporaer, PULS_DATEI);
  } catch (err) {
    try { rmSync(temporaer, { force: true }); } catch { /* bleibt liegen, der Puls zaehlt nur .puls */ }
    log(t("pulsFehler", { pfad: PULS_DATEI, fehler: err.message }));
  }
}

/**
 * Setzt `art` und `phase` des Pulses (Plan #1243, E8) und schreibt ihn sofort. Geaendert
 * wird nur, was genannt ist; ein genanntes `undefined` nimmt das Feld zurueck. `art` ist die
 * Laufart (`pruefung` beim Prueflauf), `phase` ist `vorbereitung-wartet`, solange der Lauf
 * in seiner Vorbereitung auf das Ende der anderen wartet. Beides lesen fremde Laeufe.
 */
export function pulsZustandSetzen(neu) {
  for (const feld of ["art", "phase"]) {
    if (!Object.hasOwn(neu, feld)) continue;
    if (neu[feld] === undefined) delete PULS_ZUSTAND[feld];
    else PULS_ZUSTAND[feld] = neu[feld];
  }
  pulsSchreiben();
}

/**
 * Legt Journal und Puls dieses Laufs an und startet den Takt (E6). Nur mit Stempel, also
 * nie im Trockenlauf. `unref`: Der Takt haelt den Prozess nicht am Leben.
 */
export function laufstandStarten() {
  if (!ZUSTAND.LAUF_STEMPEL) return;
  PULS_DATEI = laufPfad(process.cwd(), ZUSTAND.LAUF_STEMPEL, "puls");
  // Die Laufart steht im Laufbericht, den der Einstieg davor anlegt (`laufArt`, E8).
  if (ZUSTAND.LAUF?.art) PULS_ZUSTAND.art = ZUSTAND.LAUF.art;
  journalZeile(laufPfad(process.cwd(), ZUSTAND.LAUF_STEMPEL, "jsonl"), { art: "lauf", zeit: isoJetzt(), pid: process.pid, text: t("laufBegonnen") });
  pulsSchreiben();
  PULS_TIMER = setInterval(pulsSchreiben, Number(process.env.NIGHT_PULS_MS) || PULS_TAKT_MS);
  PULS_TIMER.unref();
}

/**
 * Haengt eine Zeile des Laufs selbst ans Journal (`art: "lauf"`), neben Beginn und Abbruch —
 * fuer Ergebnisse, die keiner einzelnen Karte gehoeren, wie den Integrationslauf (Issue #1984).
 * Ohne Lauf ein Leerlauf.
 */
export function laufVermerken(text) {
  if (!ZUSTAND.LAUF_STEMPEL) return;
  journalZeile(laufPfad(process.cwd(), ZUSTAND.LAUF_STEMPEL, "jsonl"), { art: "lauf", zeit: isoJetzt(), pid: process.pid, text });
}

/**
 * Der eine Weg jedes Abbruchs, den der Prozess noch bemerkt (E8): Signal, Exception und
 * fail(). Erst synchron die Journalzeile "abgebrochen, <Grund>", dann jede Karte, die im
 * Journal laeuft, auf `abgebrochen` — mit dem Budget des Aufrufers —, dann der Laufbericht
 * mit seinem Abschluss, dann das Ende. Was das Board nicht annimmt, bleibt offen im
 * Journal und wird nachgetragen.
 */
export function laufAbbrechen(grund, { abschluss = "abgebrochen", budgetMs, exitCode = 1 } = {}) {
  if (ABBRUCH_LAEUFT) return abh.beenden(exitCode);
  ABBRUCH_LAEUFT = true;
  if (PULS_TIMER) clearInterval(PULS_TIMER);
  const text = t("abgebrochen", { grund });
  if (abschluss === "abgebrochen") log(t("laufAbgebrochen", { text }));
  if (ZUSTAND.LAUF_STEMPEL) {
    const pfad = laufPfad(process.cwd(), ZUSTAND.LAUF_STEMPEL, "jsonl");
    const zeit = isoJetzt();
    journalZeile(pfad, { art: "lauf", zeit, pid: process.pid, text });
    for (const karte of laufendeKarten(journalLesen(pfad).staende)) {
      standSetzen(karte, "abgebrochen", t("abgebrochenUm", { text, zeit }), { budgetMs });
    }
  }
  if (ZUSTAND.LAUF) {
    ZUSTAND.LAUF.abschluss = abschluss;
    if (abschluss === "abgebrochen") ZUSTAND.LAUF.fehlerText = text;
    schreibeErgebnisstand();
    laufMelden({ budgetMs });
  }
  waechterBeenden();
  return abh.beenden(exitCode);
}

/** Ein Abbruch durch einen Fehler, den niemand gefangen hat: Stack nach stderr, dann E8. */
function abbruchDurchFehler(art, err) {
  process.stderr.write(`${err?.stack ?? String(err)}\n`);
  laufAbbrechen(`${art}: ${ersteZeile(err?.message ?? String(err))}`, { budgetMs: ABBRUCH_BUDGET_MS, exitCode: 1 });
}

/**
 * Die vier Handler (E8) — nur im CLI-Start gesetzt, nie beim Import durch die Tests.
 *
 * Jeder Abbruch endet in process.exit und erreicht kein finally mehr: Was beim Ende
 * synchron freizugeben ist — die Markierung des festen Kit-Stands (Issue #1102, A4) —,
 * reicht der Einstieg als `beimEnde` herein; der Teil, der sie fuehrt, ist nicht dieser.
 * `prozess` ist der Prozess, an dem die Handler haengen, im Test ein Ersatz.
 */
export function abbruchHandlerSetzen({ beimEnde = () => {}, prozess = process } = {}) {
  prozess.on("SIGINT", () => laufAbbrechen("SIGINT", { budgetMs: ABBRUCH_BUDGET_MS, exitCode: 130 }));
  prozess.on("SIGTERM", () => laufAbbrechen("SIGTERM", { budgetMs: ABBRUCH_BUDGET_MS, exitCode: 143 }));
  prozess.on("uncaughtException", (err) => abbruchDurchFehler("uncaughtException", err));
  prozess.on("unhandledRejection", (err) => abbruchDurchFehler("unhandledRejection", err));
  prozess.on("exit", beimEnde);
}

// --- Umgebung oder Paket: ein Versuch (Issue #1088, Plan #1079 E13, E15) ---

/**
 * Was der Lauf gerade bearbeitet: die Karte, an der ein Umgebungsfehler vermerkt wird, und
 * die Karten, die er als naechste aufnaehme. Kette und Umsetzungslauf setzen beides
 * (`Object.assign` oder `.karte =` — das Objekt bleibt dasselbe, weil der Einstieg es ueber
 * den Import haelt); beim Anhalten bekommen die naechsten "nicht begonnen" (E15).
 */
export const LAUF_KONTEXT = { karte: null, kandidaten: () => [] };
// Gesetzt, sobald der Lauf anhaelt: Ein Board-Aufruf, der dann scheitert, wirft, statt einen
// zweiten Versuch und ein zweites Anhalten zu beginnen.
let ANHALTEN_LAEUFT = false;
// Je Karte der Vermerk "2. Versuch" — er steht in jedem weiteren Laufstand dieser Karte, bis
// der Lauf endet, und wird nicht von der naechsten Stufe ueberschrieben.
const VERSUCH_VERMERKE = new Map();

/** Haelt der Lauf gerade an? Eine Funktion, weil der Wert sich nach dem Import aendert. */
export function anhaltenLaeuft() {
  return ANHALTEN_LAEUFT;
}

/** Haengt den Vermerk "2. Versuch" der Karte an einen Laufstand-Text, hoechstens einmal. */
function mitVersuchVermerk(karte, eintrag) {
  const vermerk = VERSUCH_VERMERKE.get(karte);
  if (!vermerk || eintrag.includes(vermerk)) return eintrag;
  return eintrag ? `${eintrag}\n\n${vermerk}` : vermerk;
}

// Bis wann der Lauf auf einen ausgefallenen Dienst wartet (Issue #2889, Plan #2858, E13): eine
// feste Endzeit (`endzeitMs`) oder eine Spanne ab dem ersten Fehlschlag (`ersatzMs`); `warten`
// false heisst kein weiterer Versuch. Ohne Angabe — Import durch Tests, ein Lauf, der sie nicht
// setzt — gilt eine Pause ab dem ersten Fehlschlag, wie bis Issue #2889 der eine zweite Versuch.
const AUSFALL = { endzeitMs: null, ersatzMs: null, warten: true };

/** Setzt die Frist des Wartens auf einen ausgefallenen Dienst; ohne Argument gilt wieder die Vorgabe. */
export function ausfallEndzeitSetzen({ endzeitMs = null, ersatzMs = null, warten = true } = {}) {
  Object.assign(AUSFALL, { endzeitMs, ersatzMs, warten });
}

// Woran eine abgelaufene Anmeldung zu erkennen ist: Board und Schnittstelle antworten mit 401,
// `gh` empfiehlt `auth login`, die Sitzung meldet `Failed to authenticate` (Issue #2373). Die
// Anmeldung erneuert nur der Mensch — ein weiterer Versuch hilft nicht.
const ANMELDUNG_ABGELAUFEN = /\bHTTP 401\b|\b401 Unauthorized\b|Bad credentials|auth login|Failed to authenticate/i;

// Die Meldung zur Aufgabentafel (Issue #3452, Plan #3442, E10) beginnt mit dem Kennsatz des
// Bausteins; bestaetigen kann nur der Mensch. Erkannt wird sie vor der abgelaufenen Anmeldung,
// denn ihr Text kann „auth login“ enthalten. Der Grund des Anhaltens heisst `tafel-unbestaetigt`.
export const GRUND_TAFEL = GRUND_UNBESTAETIGT;

/** Ist der Fehlertext die Meldung zur Aufgabentafel? */
export function tafelUnbestaetigt(grund) {
  return String(grund ?? "").includes(TAFEL_KENNSATZ);
}

/**
 * Die Vorpruefung der Aufgabentafel (Issue #3453, Plan #3442 E11): nach dem Anlegen des lokalen
 * Ergebnisstands und vor der ersten Einlieferung. Ist die Tafel auf diesem Rechner nicht bestaetigt,
 * gilt `ZUSTAND.TAFEL_GESPERRT` — Einlieferung und Sammelmeldung fragen die Tafel dann nicht —, der
 * Ergebnisstand traegt `tafel: { grund, zeile }`, und der Lauf endet ueber fail(): Grund im Log, im
 * Journal und im Ergebnisstand, ohne Anfrage an die Tafel. Sonst geschieht nichts.
 */
export function tafelVorpruefen({ cfg = ZUSTAND.config, env = process.env } = {}) {
  const sperre = tafelVorpruefung({ cfg, env });
  if (!sperre) return;
  ZUSTAND.TAFEL_GESPERRT = true;
  if (ZUSTAND.LAUF) ZUSTAND.LAUF.tafel = { grund: sperre.grund, zeile: sperre.zeile };
  fail(t("tafelGesperrt", { kennung: sperre.grund, zeile: sperre.zeile }), "zustand");
}

/** Ist der Fehlertext der einer abgelaufenen Anmeldung? */
export function anmeldungAbgelaufen(grund) {
  return ANMELDUNG_ABGELAUFEN.test(String(grund ?? ""));
}

/** Die Pause zwischen zwei Versuchen: `night.stand.pauseMin`, ein unbrauchbarer Block faellt auf die Vorgabe. */
function pauseMs() {
  const stand = nightStandLaden(ZUSTAND.config);
  return (stand.fehler ? STAND_VORGABEN.pauseMin : stand.pauseMin) * 60_000;
}

/** Die Endzeit dieses Ausfalls: die des Laufs oder die Spanne ab seinem ersten Fehlschlag. */
function ausfallEnde(ausfall, jetztMs) {
  if (AUSFALL.endzeitMs !== null) return AUSFALL.endzeitMs;
  ausfall.ersterMs ??= jetztMs;
  return ausfall.ersterMs + (AUSFALL.ersatzMs ?? pauseMs());
}

/**
 * Ein Umgebungsfehler: Folgt noch ein Versuch? Wiederholt wird nach der Pause
 * `night.stand.pauseMin`, bis die Endzeit erreicht ist; die letzte Pause endet genau an ihr
 * (Issue #2889, Plan #2858, E13). `ausfall` ist ein Objekt je Ausfall, das der Aufrufer anlegt
 * und bei jedem Versuch desselben Ausfalls wieder uebergibt: Darin zaehlt der Teil die Versuche
 * und haelt den ersten Fehlschlag fest. Rueckgabe `{ weiter, grund }`: `weiter` true nach der
 * Pause, sonst false mit dem Grund des Anhaltens.
 *
 * Synchron (`schlaf`): `board()` ist synchron, und ein asynchroner Umbau beruehrte jede
 * Aufrufstelle. Der Puls davor und danach — waehrend der Pause schweigt der Takt, und
 * `pauseMin < fristMin` haelt den Waechter still.
 */
export function zweiterVersuch(grund, ausfall = {}) {
  ausfall.versuche ??= 1;
  if (tafelUnbestaetigt(grund)) return { weiter: false, grund: t("tafelGrund", { grund, kennung: GRUND_TAFEL }) };
  if (anmeldungAbgelaufen(grund)) return { weiter: false, grund: t("anmeldungGrund", { grund }) };
  if (!AUSFALL.warten) return { weiter: false, grund: t("ausfallOhneWarten", { grund }) };
  const jetztMs = abh.jetzt().getTime();
  const ende = ausfallEnde(ausfall, jetztMs);
  if (jetztMs >= ende) {
    return { weiter: false, grund: t("ausfallEndzeit", { grund, endzeit: new Date(ende).toISOString(), versuche: ausfall.versuche }) };
  }
  const ms = Math.min(pauseMs(), ende - jetztMs);
  const zeit = isoJetzt();
  ausfall.versuche += 1;
  log(t("umgebungsfehlerWeiter", { grund, nr: ausfall.versuche, sekunden: ms / 1000 }));
  // Journal und Vermerk an der Karte einmal je Ausfall, beim ersten weiteren Versuch.
  if (ausfall.versuche === 2) {
    if (ZUSTAND.LAUF_STEMPEL) journalZeile(laufPfad(process.cwd(), ZUSTAND.LAUF_STEMPEL, "jsonl"), { art: "lauf", zeit, pid: process.pid, text: t("zweiterVersuch", { grund: ersteZeile(grund) }) });
    if (LAUF_KONTEXT.karte) VERSUCH_VERMERKE.set(String(LAUF_KONTEXT.karte), t("versuchVermerk", { zeit, grund: ersteZeile(grund) }));
  }
  pulsSchreiben();
  abh.schlaf(ms);
  pulsSchreiben();
  return { weiter: true, grund };
}

/**
 * Schreibt den letzten Stand der laufenden Karte erneut, jetzt mit dem Vermerk — nach einem
 * gelungenen zweiten Board-Versuch, denn waehrend des Ausfalls nahm das Board nichts an.
 * Eine Karte ohne Stand im Journal bekommt ihn mit dem naechsten Stand ihrer Runde.
 */
export function vermerkAnDieKarte() {
  const karte = LAUF_KONTEXT.karte;
  if (!karte || !ZUSTAND.LAUF_STEMPEL) return;
  const letzter = journalLesen(laufPfad(process.cwd(), ZUSTAND.LAUF_STEMPEL, "jsonl")).staende.findLast((s) => s.karte === String(karte));
  if (letzter && letzter.zustand !== "abgegeben") standSetzen(karte, letzter.zustand, letzter.text);
}

// Die Regeln der Eintraege eines Ausfalls (Issue #2889, E13): Der Gegenstand ist der Lauf, nicht
// die Karte — ein Ausfall betrifft jede Karte gleich, und der Schluessel `<regel> | <gegenstand>`
// haelt es bei einem Eintrag, wie oft der Lauf auch anhaelt.
export const REGEL_AUSFALL = "ausfall-umgebung";
export const REGEL_ANMELDUNG = "anmeldung-abgelaufen";

/** Der eine Eintrag des Ausfalls in der Sammelmeldung des Laufs; ein Fehlschlag geht nur ins Protokoll. */
export function ausfallMelden(grund, regel) {
  const id = ZUSTAND.LAUF?.start ?? null;
  if (!id) return;
  const text = t(regel === REGEL_ANMELDUNG ? "meldungAnmeldung" : "meldungAusfall");
  try {
    meldungEintragen({ id, root: process.cwd() }, { regel, gegenstand: t("meldungGegenstand", { lauf: id }), text, wert: ersteZeile(grund).slice(0, 200) });
  } catch (e) {
    log(t("meldungFehlgeschlagen", { regel, fehler: e.message }));
  }
}

/**
 * Setzt die Staende des Anhaltens (E15): die laufende Karte auf `abgebrochen`, jede Karte,
 * die der Lauf als naechste aufgenommen haette, auf `wartet` mit "nicht begonnen", Grund und
 * Zeitpunkt. Was das Board nicht annimmt, bleibt offen im Journal. Lassen sich die naechsten
 * Karten nicht bestimmen, weil das Board schweigt, gilt dort ihr zuletzt sichtbarer Stand.
 */
export function anhaltenVermerken(grund, { regel = null } = {}) {
  ANHALTEN_LAEUFT = true;
  const zeit = isoJetzt();
  const karte = LAUF_KONTEXT.karte ? String(LAUF_KONTEXT.karte) : null;
  log(t("laufHaeltAn", { grund }));
  ausfallMelden(grund, regel ?? (anmeldungAbgelaufen(grund) ? REGEL_ANMELDUNG : REGEL_AUSFALL));
  if (karte) standSetzen(karte, "abgebrochen", t("abgebrochenUmgebung", { zeit, grund }), { budgetMs: ABBRUCH_BUDGET_MS });
  let ids;
  try {
    ids = LAUF_KONTEXT.kandidaten().map(String);
  } catch (err) {
    log(t("naechsteUnbestimmt", { fehler: ersteZeile(err.message) }));
    return;
  }
  for (const id of ids.filter((i) => i !== karte)) {
    log(t("nichtBegonnenLog", { id }));
    standSetzen(id, "wartet", t("nichtBegonnen", { zeit, grund }), { budgetMs: ABBRUCH_BUDGET_MS });
  }
}

/**
 * Haelt den Lauf wegen der Umgebung an (E13, E15): Staende setzen, dann der Weg von fail().
 * Die Klasse bleibt die des Ausfalls — ein schweigendes Board ist `tracker`, ein
 * gescheiterter Sitzungsstart `umgebung`.
 */
export function laufAnhalten(grund, klasse = "umgebung") {
  anhaltenVermerken(grund);
  fail(t("laufAngehalten", { grund }), klasse);
}

/** Hat die Sitzung ein Ereignis in ihren Strom geschrieben, kam sie zustande (E13). */
export function hatSitzungsereignis(stdout) {
  return String(stdout ?? "").split("\n").some((zeile) => {
    if (!zeile.trim().startsWith("{")) return false;
    try {
      return typeof JSON.parse(zeile)?.type === "string";
    } catch {
      return false;
    }
  });
}

/**
 * Ist dieser Sitzungsstart an der Umgebung gescheitert? Exit ungleich 0 ohne Zeitlimit und
 * ohne ein einziges Sitzungsereignis (E13). Die Kommando-Stufe meldet keine Ereignisse; dort
 * laesst sich Umgebung nicht von Paket trennen, und es bleibt beim harten Stopp ohne Versuch.
 */
export function sitzungsStartGescheitert(res, kommando) {
  const timedOut = res.error?.code === "ETIMEDOUT" || res.signal === "SIGTERM" || Boolean(res.haengend);
  if (timedOut || !(res.error || res.status !== 0)) return false;
  return !kommando && !hatSitzungsereignis(res.stdout);
}

export const exitText = (res) => (res.error ? `${res.error.code || res.error.message}` : `Exit ${res.status ?? res.signal}`);

// --- Waechter: der verstummte Lauf (Issue #1085, Plan #1079 E7) ---

// Der Takt, in dem der Waechter nachsieht; bei einer kuerzeren Frist (nur in Tests) die
// Frist selbst, damit "Frist plus ein Pruefakt" eine kurze Zeit bleibt.
const WAECHTER_TAKT_MS = 60_000;
// Die PID des Waechters dieses Laufs; `laufAbschliessen` und `laufAbbrechen` beenden ihn.
let WAECHTER_PID = null;

/**
 * Die Frist in Millisekunden: `night.stand.fristMin`, im Test `KIT_NIGHT_WAECHTER_FRIST_S`
 * in Sekunden. Ein unbrauchbarer Block faellt auf die Vorgabe zurueck — der Runner hat ihn
 * vor dem Start schon abgewiesen, und der Waechter soll an ihm nicht scheitern.
 */
function waechterFristMs(cfg, env = process.env) {
  const sekunden = Number(env.KIT_NIGHT_WAECHTER_FRIST_S);
  if (String(env.KIT_NIGHT_WAECHTER_FRIST_S ?? "").trim() && Number.isFinite(sekunden) && sekunden > 0) return sekunden * 1000;
  const stand = nightStandLaden(cfg);
  return (stand.fehler ? STAND_VORGABEN.fristMin : stand.fristMin) * 60_000;
}

const fristText = (ms) => (ms % 60_000 === 0 ? `${ms / 60_000} min` : `${ms / 1000} s`);

/** Die Puls-Datei eines Laufs (`{ zeit, pid }`) oder `null`, wenn sie fehlt oder unlesbar ist. */
function pulsLesen(repoRoot, lauf) {
  try {
    return JSON.parse(readFileSync(laufPfad(repoRoot, lauf, "puls"), "utf-8"));
  } catch {
    return null;
  }
}

const laufberichtPfad = (repoRoot, lauf) => join(repoRoot, ".claude", `night-run-${lauf}.json`);

/** Der Laufbericht eines Laufs oder `null`. */
function laufberichtLesen(repoRoot, lauf) {
  try {
    return JSON.parse(readFileSync(laufberichtPfad(repoRoot, lauf), "utf-8"));
  } catch {
    return null;
  }
}

/**
 * Was der Waechter vorfindet: `beendet` (Journal weg oder Laufbericht mit Abschluss),
 * `lebt` oder `verstummt`. Verstummt nur, wenn der Puls aelter als die Frist ist UND die
 * PID des Runners nicht mehr lebt: Ein Lauf, der wegen synchroner Pruefungen lange
 * schweigt, aber lebt, gilt nie als verstummt (E7).
 */
function waechterLage(repoRoot, lauf, fristMs) {
  if (!existsSync(laufPfad(repoRoot, lauf, "jsonl"))) return "beendet";
  const bericht = laufberichtLesen(repoRoot, lauf);
  if (bericht?.abschluss != null) return "beendet";
  const alterMs = abh.jetzt().getTime() - Date.parse(pulsLesen(repoRoot, lauf)?.zeit ?? "");
  if (Number.isFinite(alterMs) && alterMs <= fristMs) return "lebt";
  return laufLebt(repoRoot, lauf) ? "lebt" : "verstummt";
}

/**
 * Die Lauf-ID im juengsten Laufstand der Karte am Board (Issue #2662, E11): `null`, wenn er keine
 * Zeile `Lauf-ID:` traegt, `undefined`, wenn das Board keinen lesbaren Laufstand liefert oder das
 * Register fehlt — dann laesst sich nichts vergleichen.
 */
function juengsteLaufIdAmBoard(karte, repoRoot) {
  if (!namen) return undefined;
  const res = abh.board("issue", "get", String(karte), { cwd: repoRoot, budgetMs: ABBRUCH_BUDGET_MS });
  const kommentare = res.status === 0 ? res.json?.comments : undefined;
  if (!Array.isArray(kommentare)) return undefined;
  const juengster = kommentare.map((k) => String(k?.body ?? "")).findLast((b) => namen.erkenneMarker(b) === "laufstand");
  if (juengster === undefined) return undefined;
  return namen.markerWerte(juengster, "laufId", { eingerueckt: false }).map((rest) => rest.trim().split(/\s+/)[0]).find(Boolean) ?? null;
}

/**
 * Gehoert die Karte am Board noch dem verstummten Lauf (E11)? Ja, wenn ihr juengster Laufstand die
 * Lauf-ID traegt, mit der der Lauf sie zuletzt schrieb, oder wenn sich das nicht vergleichen laesst
 * (Journal ohne Lauf-ID, Board ohne lesbaren Laufstand) — dann bleibt es beim bisherigen Abschluss.
 */
function gehoertNochDemLauf(karte, staende, repoRoot) {
  const eigene = staende.findLast((s) => s.karte === karte && s.laufId)?.laufId;
  if (!eigene) return true;
  const amBoard = juengsteLaufIdAmBoard(karte, repoRoot);
  return amBoard === undefined || amBoard === eigene;
}

/**
 * Schliesst einen verstummten Lauf ab (E7): Journalzeile, jede Karte mit Journalstand
 * `laeuft` auf `abgebrochen`, offene Zeilen nachtragen, Laufbericht `abschluss:
 * "verstummt"` samt Einlieferung. Einen Neustart gibt es nicht — ein Neustart von aussen
 * waere ein Lauf ohne Geste (Kriterium 12 aus #1075).
 *
 * Eine Karte, deren juengster Laufstand eine andere Lauf-ID traegt, hat inzwischen jemand anderes
 * abgeschlossen oder neu begonnen — der Taktgeber oder ein Lauf nach `--retry` (Issue #2662, E11).
 * Sie bekommt nichts und wird im Journal ausgetragen, damit auch der Nachtrag sie nicht ueberschreibt.
 */
function verstummtAbschliessen(repoRoot, lauf, fristMs) {
  const text = t("verstummtText", { zeit: pulsLesen(repoRoot, lauf)?.zeit ?? t("lebenszeichenUnbekannt"), frist: fristText(fristMs) });
  log(t("verstummtLog", { lauf, text }));
  const pfad = laufPfad(repoRoot, lauf, "jsonl");
  journalZeile(pfad, { art: "lauf", zeit: isoJetzt(), pid: process.pid, text: t("verstummtJournal", { text }) });
  const staende = journalLesen(pfad).staende;
  for (const karte of laufendeKarten(staende)) {
    if (!gehoertNochDemLauf(karte, staende, repoRoot)) {
      log(t("verstummtFremd", { karte, lauf }));
      abgeben(karte, { lauf, repoRoot });
      continue;
    }
    standSetzen(karte, "abgebrochen", text, { lauf, repoRoot, budgetMs: ABBRUCH_BUDGET_MS });
  }
  journalNachtragen(repoRoot, lauf);
  const bericht = laufberichtLesen(repoRoot, lauf);
  if (!bericht || bericht.abschluss != null) return;
  bericht.abschluss = "verstummt";
  bericht.fehlerText = text;
  for (const einheit of Array.isArray(bericht.einheiten) ? bericht.einheiten : []) {
    if (einheit.ausgang == null || einheit.ausgang === "unbekannt") {
      einheit.ausgang = "verstummt";
      einheit.grund = text;
    }
  }
  try {
    writeFileSync(laufberichtPfad(repoRoot, lauf), JSON.stringify(bericht, null, 2) + "\n", "utf-8");
  } catch (err) {
    log(t("laufberichtFehler", { lauf, fehler: err.message }));
    return;
  }
  laufMelden({ budgetMs: ABBRUCH_BUDGET_MS, datei: laufberichtPfad(repoRoot, lauf), stand: bericht });
}

/**
 * Rueckfall beim Start (E7): Ein Journal, dessen Runner nicht mehr lebt und dessen
 * Laufbericht noch keinen Abschluss traegt, wird wie verstummt abgeschlossen — fuer den
 * Waechter, der mit dem Rechner gestorben ist. Ein Journal ohne Laufbericht bleibt dem
 * Nachtrag ueberlassen.
 */
export function verwaisteLaeufeAbschliessen(repoRoot = process.cwd()) {
  const ordner = join(repoRoot, LAUF_ORDNER);
  if (!existsSync(ordner)) return [];
  const fristMs = waechterFristMs(ZUSTAND.config);
  const abgeschlossen = [];
  for (const name of readdirSync(ordner).filter((n) => n.endsWith(".jsonl")).sort(vergleicheText)) {
    const lauf = name.slice(0, -".jsonl".length);
    if (laufLebt(repoRoot, lauf) || laufberichtLesen(repoRoot, lauf)?.abschluss !== null) continue;
    verstummtAbschliessen(repoRoot, lauf, fristMs);
    abgeschlossen.push(lauf);
  }
  return abgeschlossen;
}

/** Der Modus `--watcher <lauf>`: prueft im Takt, bis der Lauf beendet oder verstummt ist. */
export async function waechterLaufen(lauf, repoRoot = process.cwd()) {
  if (!lauf) return;
  // Die Einstellungen des Laufs, im Kind des Kit-Stands aus dem Stand (Issue #2988, Plan #2669, A8).
  if (existsSync(laufConfigQuelle(repoRoot).pfad)) ZUSTAND.config = ladeLaufConfig(repoRoot);
  ZUSTAND.LOG_FILE = join(repoRoot, ".claude", `night-run-${lauf.slice(0, 10)}.log`);
  ZUSTAND.LOG_KENNUNG = `${lauf}-waechter`;
  const fristMs = waechterFristMs(ZUSTAND.config);
  const taktMs = Math.min(WAECHTER_TAKT_MS, fristMs);
  for (;;) {
    await abh.warten(taktMs);  // eslint-disable-line no-await-in-loop -- NOSONAR S9382: Takt des Waechters
    const lage = waechterLage(repoRoot, lauf, fristMs);
    if (lage === "lebt") continue;
    if (lage === "verstummt") verstummtAbschliessen(repoRoot, lauf, fristMs);
    return;
  }
}

/**
 * Die `spawn`-Optionen des Waechters (Issue #1132, Plan #1128 E10). `detached` loest ihn vom
 * Runner, damit er nicht mit genau dem Lauf endet, den er ueberwachen soll. `stdio: "ignore"`,
 * weil der Waechter keine Ausgabe hat, die verloren gehen koennte.
 */
export function waechterStartOptionen(cwd) {
  return { cwd, detached: true, stdio: "ignore" };
}

/**
 * Startet den Waechter dieses Laufs als abgekoppelten Kindprozess des Einstiegs und merkt
 * seine PID im Journal (E7). Nur mit Stempel, also nie im Trockenlauf;
 * `KIT_NIGHT_WAECHTER=0` unterdrueckt ihn (nur fuer Tests).
 */
export function waechterStarten() {
  if (!ZUSTAND.LAUF_STEMPEL || process.env.KIT_NIGHT_WAECHTER === "0") return;
  try {
    const kind = abh.spawn(nodeBinaer(), [EINSTIEG, "--watcher", ZUSTAND.LAUF_STEMPEL], waechterStartOptionen(process.cwd()));
    kind.on("error", (err) => log(t("waechterFehler", { fehler: err.message })));
    kind.unref();
    WAECHTER_PID = kind.pid ?? null;
  } catch (err) {
    log(t("waechterFehler", { fehler: err.message }));
    return;
  }
  journalZeile(laufPfad(process.cwd(), ZUSTAND.LAUF_STEMPEL, "jsonl"), { art: "lauf", zeit: isoJetzt(), pid: process.pid, waechterPid: WAECHTER_PID, text: t("waechterGestartet") });
}

/** Beendet den Waechter dieses Laufs mit SIGTERM; ohne Waechter ein Leerlauf. */
export function waechterBeenden() {
  if (!WAECHTER_PID) return;
  try {
    abh.kill(WAECHTER_PID, "SIGTERM");
  } catch { /* schon beendet */ }
  WAECHTER_PID = null;
}

/**
 * Setzt den Zustand des Teils zurueck: Puls, Abbruch, Anhalten, Vermerke, Kontext und
 * Waechter. Nur fuer Tests, die mehrere Laeufe im selben Prozess nachstellen.
 */
export function laufstandZuruecksetzen() {
  if (PULS_TIMER) clearInterval(PULS_TIMER);
  PULS_TIMER = null;
  PULS_DATEI = null;
  for (const feld of Object.keys(PULS_ZUSTAND)) delete PULS_ZUSTAND[feld];
  ABBRUCH_LAEUFT = false;
  ANHALTEN_LAEUFT = false;
  WAECHTER_PID = null;
  VERSUCH_VERMERKE.clear();
  ausfallEndzeitSetzen();
  LAUF_POSITIONEN.clear();
  KIT_FASSUNG_WARNUNG = null;
  Object.assign(LAUF_KONTEXT, { karte: null, kandidaten: () => [] });
}
