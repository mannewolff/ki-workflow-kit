// SPDX-License-Identifier: MIT
/**
 * board/pruefer-erlaubnis.mjs — welche Pruefprogramme der Mensch auf diesem Rechner erlaubt hat und ob
 * genau dieser Aufruf dazugehoert (Issue #3690, #3692, #3693, Plan #3687 E1 bis E10, E12; Fachplan #3686,
 * Kriterien 2, 3, 4, 6 und 10).
 *
 * `prueferStand` sagt je Pruefer, ob sein Aufruf erlaubt ist, samt Meldung; `pruefprogramme` nennt die
 * Pruefer eines Projekts. Wer ein Pruefprogramm startet oder nach ihm fragt, nutzt allein diese
 * Auskunft. Dieser Teil startet keines. Er importiert nie aus board/issue-review.mjs, das von hier
 * Lesegrenze und Programmsuche nimmt.
 *
 * Die Ablage liegt ausserhalb des Projekts in `.config/claude-workflow-kit/pruefprogramme.json` unter dem
 * Heimatordner, den das Betriebssystem fuer den Benutzer nennt. Keine Umgebungsvariable lenkt den Ort
 * um: Sonst legte eine Sitzung der KI eine eigene Ablage hin. `ordner` reicht nur ein Test im selben
 * Prozess herein.
 *
 * Form: `{ version: 1, erlaubt: [{ programm, argumente, variablen?, familie?, fassung?, zuordnungen: [{ projekt, pruefer }] }] }`.
 * Erlaubt ist genau dieser Aufruf: der absolute Programmpfad und die ganze Argumentliste, verglichen
 * Wort fuer Wort, dazu seine Weitergabe (Issue #3729): die Namen der Variablen, die er zusaetzlich
 * bekommt, und die Modellfamilie, deren Anmeldedaten er bekommt. Fehlen beide Felder, hat der Mensch
 * keine Weitergabe bestaetigt. Eine Zuordnung sagt, welcher Pruefer welches Projekts ihn zuletzt
 * nutzte; erlaubt ist der Aufruf auf diesem Rechner in jedem Projekt. `fassung` sagt, mit welcher Fassung
 * der Erlaubnis ein Stand des Kits den Eintrag geschrieben hat (Issue #3758, `ERLAUBNIS_FASSUNG`): Ein
 * aelterer Stand kennt nicht jede Angabe, die ein neuerer verlangt. Das Feld liest ein aelterer Stand
 * nicht und laesst es stehen; die Fassung der Datei (`version`) bleibt darum 1.
 *
 * Im Zweifel ist nichts erlaubt: Eine kaputte oder unlesbare Datei und eine Ablage im Projekt ergeben
 * den Stand `ablage-unlesbar`, und geschrieben wird dann nichts.
 *
 * Gefragt wird allein ueber `fragePruefer` und `reviewerBefehl` (Achse `reviewer`), und nur am Terminal
 * des Menschen (`nurMensch`, E9). Die App fragt in ihrem eigenen Dialog und nutzt `erlaubnisFuerApp`
 * (Issue #3697, E16). Wer `erlaubnisFesthalten` oder `erlaubnisZuruecknehmen` direkt ruft,
 * hat den Menschen vorher selbst gefragt; diese beiden fragen nicht.
 */

import { spawnSync } from "node:child_process";
import { accessSync, constants, existsSync, lstatSync, readFileSync, readlinkSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { hostname, userInfo } from "node:os";
import { basename, dirname, isAbsolute, join, parse, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";

import { LESESCHUTZ, familieVon } from "./config-arten.mjs";
import { normalisiereConfig } from "./config-namen.mjs";
import { hauptkopieDesWorktrees, projektKennung } from "./fester-ort.mjs";
import { PLATZHALTER, schwaerzen } from "./geheimnisse.mjs";
import { BoardError, findeImPath, istBeimAnbieter, mergeWorkflowConfig, umgebungsWert } from "./grundlagen.mjs";
import { text } from "./namen.mjs";
import { frageAmTerminal, istJa, ordnerAbschirmen, schreibeAbgeschirmt, terminalDa } from "./tafel-bestaetigung.mjs";
import { TEXTE } from "../texte/board-pruefer-erlaubnis.mjs";

export { TEXTE };

const t = (schluessel, werte) => text(TEXTE, schluessel, werte);

/** Der Stand einer Ablage, die nichts erlaubt, weil sie sich nicht sicher lesen laesst. */
export const ABLAGE_UNLESBAR = "ablage-unlesbar";

const DATEINAME = "pruefprogramme.json";
const FASSUNG = 1;

/** Der Ordner der Ablage, aus dem Heimatordner des Betriebssystems. Wirft, wenn es keinen nennt. */
function ablageOrdner() {
  return join(userInfo().homedir, ".config", "claude-workflow-kit");
}

/** Der Pfad der Ablage, nicht angelegt. */
export function ablageDatei({ ordner = ablageOrdner() } = {}) {
  return join(ordner, DATEINAME);
}

// --- Lage im Projekt ------------------------------------------------------------------

/** Hoechstens so viele Verweise folgen aufeinander; mehr gilt als Kreis, wie im Betriebssystem. */
const VERWEISE_HOECHSTENS = 40;

/** Das Ziel des Verweises `pfad`, wie er es nennt; null, wenn dort kein Verweis liegt. */
function verweisZiel(pfad) {
  let art;
  try {
    art = lstatSync(pfad);
  } catch (e) {
    if (e.code === "ENOENT" || e.code === "ENOTDIR") return null;
    throw e;
  }
  return art.isSymbolicLink() ? readlinkSync(pfad) : null;
}

const TRENNER = sep === "/" ? /\// : /[\\/]/;

/**
 * Jeder Pfad, ueber den `pfad` zu seinem Ziel fuehrt: er selbst, jeder Verweis auf dem Weg und das
 * Ziel, auch wenn es das nicht gibt. Nur Anfang und Ende genuegten nicht: Einen Verweis im Projekt, der
 * wieder hinausfuehrt, koennte die KI umhaengen. Gegangen wird Teil fuer Teil wie im Betriebssystem:
 * `..` hinter einem Verweis meint den Ordner ueber dessen Ziel, `resolve` striche beides vorher weg.
 */
function stationen(pfad) {
  const gefunden = [resolve(pfad)];
  const voll = isAbsolute(pfad) ? pfad : gefunden[0];
  let bisher = parse(voll).root;
  let offen = voll.slice(bisher.length).split(TRENNER);
  let verweise = 0;
  while (offen.length > 0) {
    const [teil, ...rest] = offen;
    offen = rest;
    if (teil === "" || teil === ".") continue;
    if (teil === "..") {
      bisher = dirname(bisher);
      continue;
    }
    const hier = join(bisher, teil);
    const ziel = verweisZiel(hier);
    if (ziel === null) {
      bisher = hier;
      continue;
    }
    verweise += 1;
    if (verweise > VERWEISE_HOECHSTENS) throw Object.assign(new Error("ELOOP"), { code: "ELOOP" });
    gefunden.push(hier);
    const wurzel = isAbsolute(ziel) ? parse(ziel).root : "";
    if (wurzel !== "") bisher = wurzel;
    offen = [...ziel.slice(wurzel.length).split(TRENNER), ...rest];
  }
  // `native` nennt die Schreibung auf der Platte; ohne sie entginge auf einem Dateisystem ohne
  // Gross- und Kleinschreibung ein anders geschriebener Pfad ins Projekt.
  return [...gefunden, bisher, ...(existsSync(bisher) ? [realpathSync.native(bisher)] : [])];
}

/** Der oberste Ordner der Arbeitskopie um `wurzel`: der naechste mit `.git`, sonst null. */
function arbeitskopieUm(wurzel) {
  for (let ordner = resolve(wurzel); ; ordner = dirname(ordner)) {
    if (existsSync(join(ordner, ".git"))) return ordner;
    if (ordner === dirname(ordner)) return null;
  }
}

/** Die Variablen, mit denen git ein anderes Repo naehme als das im Arbeitsverzeichnis. */
const GIT_UMLENKUNG = new Set(["GIT_DIR", "GIT_WORK_TREE", "GIT_COMMON_DIR", "GIT_CEILING_DIRECTORIES"]);

/**
 * Die Ordner, die als Projekt gelten: `wurzel`, ihre Arbeitskopie, die Hauptkopie und jeder
 * verknuepfte Worktree, je als Pfad und aufgeloest. Ein Projekt ohne git ist nur `wurzel`. Wirft einen
 * BoardError, wenn git die Arbeitskopien eines Repos nicht nennt.
 */
function projektOrte(wurzel) {
  const orte = [resolve(wurzel)];
  const kopie = arbeitskopieUm(wurzel);
  if (kopie !== null) {
    const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !GIT_UMLENKUNG.has(name)));
    const res = spawnSync("git", ["worktree", "list", "--porcelain"], { cwd: kopie, env, encoding: "utf-8" });
    if (res.status !== 0) throw new BoardError(t("grundArbeitskopien", { ort: kopie }));
    const genannt = res.stdout.split("\n").filter((z) => z.startsWith("worktree ")).map((z) => resolve(z.slice("worktree ".length)));
    orte.push(kopie, ...genannt);
  }
  const aufgeloest = orte.filter((ort) => existsSync(ort)).map((ort) => realpathSync.native(ort));
  return [...new Set([...orte, ...aufgeloest])];
}

/** Ob `pfad` der Ordner `ort` ist oder darin liegt. */
function liegtIn(pfad, ort) {
  const rest = relative(ort, pfad);
  return rest !== ".." && !rest.startsWith(`..${sep}`) && !isAbsolute(rest);
}

/** Der Ort aus `orte`, in dem `pfad` oder eine Station auf dem Weg zu seinem Ziel liegt, sonst null. */
function ortUnter(pfad, orte) {
  const wege = stationen(pfad);
  return orte.find((ort) => wege.some((weg) => liegtIn(weg, ort))) ?? null;
}

const ortImProjekt = (pfad, wurzel) => ortUnter(pfad, projektOrte(wurzel));

// --- Lesen ----------------------------------------------------------------------------

const istText = (wert) => typeof wert === "string" && wert.trim() !== "";

/** Ob `aufruf` ein absoluter Programmpfad mit einer Liste von Texten ist. */
function istAufruf(aufruf) {
  return istText(aufruf?.programm) && isAbsolute(aufruf.programm)
    && Array.isArray(aufruf.argumente) && aufruf.argumente.every((a) => typeof a === "string");
}

const istZuordnung = (z) => istText(z?.projekt) && istText(z?.pruefer);

/** Ob die Felder der Weitergabe eines Eintrags fehlen oder die Form haben (Issue #3729). */
const istWeitergabe = (e) => (e.variablen === undefined || (Array.isArray(e.variablen) && e.variablen.every((v) => typeof v === "string")))
  && (e.familie === undefined || e.familie === null || typeof e.familie === "string");

const istEintrag = (e) => istAufruf(e) && istWeitergabe(e) && Array.isArray(e.zuordnungen) && e.zuordnungen.every(istZuordnung);

/** Die Eintraege aus dem Text der Datei; null, wenn er nicht ganz der Form entspricht. */
function eintraegeAus(roh) {
  let daten;
  try {
    daten = JSON.parse(roh);
  } catch {
    return null;
  }
  if (daten?.version !== FASSUNG || !Array.isArray(daten.erlaubt)) return null;
  return daten.erlaubt.every(istEintrag) ? daten.erlaubt : null;
}

const unlesbar = (datei, grund) => ({ zustand: ABLAGE_UNLESBAR, datei, erlaubt: [], zeile: t("ablageUnlesbar", { datei, grund }) });

/** Der Stand der Ablage in `datei`, ohne nach ihrer Lage zu sehen. */
function leseDatei(datei) {
  let roh;
  try {
    roh = readFileSync(datei, "utf-8");
  } catch (e) {
    if (e.code === "ENOENT") return { zustand: "lesbar", datei, erlaubt: [], zeile: "" };
    return unlesbar(datei, t("grundNichtLesbar", { fehler: e.code ?? e.name }));
  }
  const erlaubt = eintraegeAus(roh);
  return erlaubt === null ? unlesbar(datei, t("grundKaputt")) : { zustand: "lesbar", datei, erlaubt, zeile: "" };
}

/**
 * Der Stand der Ablage aus Sicht des Projekts `wurzel`: `{ zustand, datei, erlaubt, zeile }`. `zustand`
 * ist `lesbar` oder `ablage-unlesbar`; dann ist `erlaubt` leer und `zeile` die Meldung mit Datei und
 * Grund. Eine fehlende Datei ist eine leere Ablage. Schreibt nichts und wirft nicht.
 */
export function leseAblage({ wurzel = process.cwd(), ordner } = {}) {
  let datei;
  try {
    datei = ablageDatei({ ordner });
  } catch (e) {
    return unlesbar(DATEINAME, t("grundHeimatordner", { fehler: e.code ?? e.name }));
  }
  let ort;
  try {
    ort = ortImProjekt(datei, wurzel);
  } catch (e) {
    return unlesbar(datei, e instanceof BoardError ? e.message : t("grundNichtLesbar", { fehler: e.code ?? e.name }));
  }
  return ort === null ? leseDatei(datei) : unlesbar(datei, t("grundImProjekt", { ort }));
}

/** Ob zwei Aufrufe Wort fuer Wort gleich sind, Reihenfolge eingeschlossen (E3). */
function gleicherAufruf(a, b) {
  return a.programm === b.programm && a.argumente.length === b.argumente.length
    && a.argumente.every((wort, i) => wort === b.argumente[i]);
}

// --- Weitergabe (Issue #3729) ------------------------------------------------------------
//
// Welche Zugangsdaten ein Pruefprogramm bekommt, bestimmen neben dem Aufruf zwei Angaben der
// Einstellungen: die Variablen aus `env` (bei reviewCommand `reviewEnv`) und die Modellfamilie, deren
// Anmeldedaten `prueferUmgebung` in board/issue-review.mjs weiterreicht. Beide gehoeren zur Erlaubnis:
// Wer die gemeinsamen Einstellungen aendern kann, reichte sonst einem erlaubten Programm weitere
// Schluessel, ohne dass der Mensch es bestaetigt.

/** Die Weitergabe ohne Variablen und Familie: das, was ein Eintrag ohne diese Felder bestaetigt. */
const KEINE_WEITERGABE = Object.freeze({ variablen: Object.freeze([]), familie: null });

const familieAus = (wert) => (istText(wert) ? wert.trim().toLowerCase() : null);

/** Die Namen der Variablen, wie `prueferUmgebung` sie vergleicht: gross, je einmal, sortiert. */
const variablenAus = (env) => [...new Set((Array.isArray(env) ? env : []).filter((n) => typeof n === "string").map((n) => n.toUpperCase()))]
  .sort((a, b) => (a < b ? -1 : Number(a > b)));

/**
 * Die Weitergabe des Pruefers `pruefer` (`{ command, env, family, model }`): `{ variablen, familie }`.
 * Die Familie bestimmt dieselbe Regel wie `eintragFamilie` und `prueferFamilie` in issue-review:
 * `family`, sonst `model`, sonst das Programm des Aufrufs.
 */
export function weitergabeDes(pruefer) {
  const familie = familieAus(pruefer?.family)
    ?? familieVon(pruefer?.model)
    ?? familieVon(basename(woerter(typeof pruefer?.command === "string" ? pruefer.command : "")[0] ?? ""));
  return { variablen: variablenAus(pruefer?.env), familie };
}

/**
 * Die Fassung der Erlaubnis, die dieser Stand des Kits schreibt (Issue #3758). 1: nur der Aufruf;
 * 2: dazu die Weitergabe (Issue #3729). Wer eine weitere Angabe zur Erlaubnis nimmt, zaehlt hoch.
 */
export const ERLAUBNIS_FASSUNG = 2;

/**
 * Die Fassung, mit der ein Eintrag geschrieben wurde: sein Feld `fassung`, sonst 2, wenn er eine
 * Weitergabe traegt, und 1 ohne. Ohne beides stammt er von einem Stand vor Issue #3729.
 */
const fassungVon = (eintrag) => {
  if (Number.isInteger(eintrag?.fassung) && eintrag.fassung > 0) return eintrag.fassung;
  return eintrag?.variablen !== undefined || typeof eintrag?.familie === "string" ? 2 : 1;
};

/** Die bestaetigte Weitergabe eines Eintrags der Ablage; ohne die Felder keine. */
const weitergabeVon = (eintrag) => ({
  variablen: variablenAus(eintrag?.variablen),
  familie: typeof eintrag?.familie === "string" ? eintrag.familie : null,
});

const gleicheWeitergabe = (a, b) => isDeepStrictEqual(weitergabeVon(a), weitergabeVon(b));

/** Ob zwei Eintraege dieselbe Erlaubnis sind: derselbe Aufruf mit derselben Weitergabe. */
const gleicheErlaubnis = (a, b) => gleicherAufruf(a, b) && gleicheWeitergabe(a, b);

/** Die Felder eines Eintrags fuer `weitergabe`; leere bleiben weg, damit alte Eintraege gleich aussehen. */
const weitergabeFelder = (weitergabe) => {
  const { variablen, familie } = weitergabeVon(weitergabe);
  return { ...(variablen.length > 0 ? { variablen } : {}), ...(familie === null ? {} : { familie }) };
};

/**
 * Der Eintrag zu genau diesem `aufruf` (`{ programm, argumente }`) mit genau dieser `weitergabe`
 * (`{ variablen, familie }`, ohne Angabe keine) aus `leseAblage`, sonst null.
 */
export function erlaubterEintrag(stand, aufruf, weitergabe = KEINE_WEITERGABE) {
  if (stand?.zustand !== "lesbar" || !istAufruf(aufruf)) return null;
  const gesucht = { ...aufruf, ...weitergabeVon(weitergabe) };
  return stand.erlaubt.find((e) => gleicheErlaubnis(e, gesucht)) ?? null;
}

// --- Schreiben ------------------------------------------------------------------------

const SPERRE_TAKT_MS = 50;
const SPERRE_VERSUCHE = 200;
/** So alt muss die Sperre eines beendeten Prozesses sein, bevor sie geraeumt wird. */
const SPERRE_VERWAIST_MS = 5_000;

const schlafen = () => { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, SPERRE_TAKT_MS); };

/** Legt `sperre` an, wenn es sie noch nicht gibt, und sagt, ob es gelang. */
function sperreAnlegen(sperre) {
  try {
    writeFileSync(sperre, `${process.pid} ${hostname()}\n`, { flag: "wx", mode: 0o600 });
    return true;
  } catch (e) {
    if (e.code === "EEXIST") return false;
    throw e;
  }
}

/** Ob die Sperre einem beendeten Prozess dieses Rechners gehoert. Im Zweifel nein. */
function istVerwaist(sperre) {
  let inhalt;
  let alter;
  try {
    inhalt = readFileSync(sperre, "utf-8");
    alter = Date.now() - statSync(sperre).mtimeMs;
  } catch {
    return false; // inzwischen freigegeben
  }
  const [pid, rechner] = inhalt.trim().split(" ");
  if (!/^[1-9]\d*$/.test(pid) || rechner !== hostname() || alter < SPERRE_VERWAIST_MS) return false;
  try {
    process.kill(Number(pid), 0);
    return false;
  } catch (e) {
    return e.code === "ESRCH";
  }
}

/**
 * Raeumt eine verwaiste Sperre. Geloescht wird nur unter einer zweiten Sperre und nach einem neuen
 * Blick: Zwei Wartende koennten sonst dieselbe alte sehen, und der zweite loeschte die frische des
 * ersten. Bleibt die zweite nach einem Absturz liegen, raeumt niemand mehr, und die Meldung nennt den Weg.
 */
function verwaisteRaeumen(sperre) {
  if (!istVerwaist(sperre)) return;
  const raeumer = `${sperre}.raeumen`;
  if (!sperreAnlegen(raeumer)) return;
  try {
    if (istVerwaist(sperre)) rmSync(sperre, { force: true });
  } finally {
    rmSync(raeumer, { force: true });
  }
}

/** Nimmt `sperre`, notfalls nach Warten; nach zu langem Warten ein BoardError. */
function sperreNehmen(sperre, warten) {
  for (let versuch = 0; versuch < SPERRE_VERSUCHE; versuch++) {
    verwaisteRaeumen(sperre);
    if (sperreAnlegen(sperre)) return;
    warten();
  }
  throw new BoardError(t("ablageGesperrt", { sperre }));
}

/** Fuehrt `arbeit` unter der Sperre neben `datei` aus. */
function unterSperre(datei, warten, arbeit) {
  const sperre = `${datei}.sperre`;
  sperreNehmen(sperre, warten);
  try {
    return arbeit();
  } finally {
    rmSync(sperre, { force: true });
  }
}

/** Die Ablage, oder ein BoardError mit ihrer Meldung, wenn sie unlesbar ist. */
function lesbareAblage(ort) {
  const stand = leseAblage(ort);
  if (stand.zustand !== "lesbar") throw new BoardError(stand.zeile);
  return stand;
}

/**
 * Aendert die Eintraege mit `aendern(erlaubt)`; gibt es null zurueck, bleibt die Datei, wie sie ist.
 * Vor der Sperre steht ein erster Blick, damit in einer Ablage im Projekt auch keine Sperre entsteht;
 * massgeblich ist der zweite unter der Sperre.
 */
function aendereAblage({ wurzel, ordner, warten = schlafen }, aendern) {
  const { datei } = lesbareAblage({ wurzel, ordner });
  const ziel = dirname(datei);
  ordnerAbschirmen(ziel);
  return unterSperre(datei, warten, () => {
    const erlaubt = aendern(lesbareAblage({ wurzel, ordner }).erlaubt);
    if (erlaubt !== null) schreibeAbgeschirmt({ ordner: ziel, dateiname: DATEINAME, daten: { version: FASSUNG, erlaubt } });
    return datei;
  });
}

/** Die Kennung des Projekts um `wurzel`; ein verknuepfter Worktree traegt die seiner Hauptkopie. */
function kennungVon(wurzel) {
  const kopie = arbeitskopieUm(wurzel) ?? resolve(wurzel);
  return projektKennung(hauptkopieDesWorktrees(kopie) ?? kopie);
}

/**
 * Haelt `aufruf` (`{ programm, argumente }`) mit `weitergabe` (`{ variablen, familie }` aus
 * `prueferStand`, ohne Angabe keine) als erlaubt fest und ordnet ihm den Pruefer `pruefer` des
 * Projekts `wurzel` zu (E7, Issue #3729). Ist genau das schon erlaubt, kommt nur die Zuordnung dazu. Je Projekt und
 * Pruefer gibt es eine: Zeigte sie auf einen anderen Aufruf, wandert sie; der andere bleibt erlaubt, bis
 * der Mensch ihn zuruecknimmt. Mit `nurZuordnung` entsteht keine Erlaubnis: Ist der Aufruf unter der
 * Sperre nicht (mehr) erlaubt, bleibt die Datei, wie sie ist. Gibt `{ datei, neu }` zurueck; wirft einen
 * BoardError, wenn die Ablage unlesbar oder gesperrt ist. `warten` ersetzt nur ein Test.
 */
export function erlaubnisFesthalten({ aufruf, weitergabe = KEINE_WEITERGABE, pruefer, wurzel = process.cwd(), ordner, warten, nurZuordnung = false }) {
  if (!istAufruf(aufruf)) throw new BoardError(t("aufrufUngueltig"));
  if (!istText(pruefer)) throw new BoardError(t("prueferFehlt"));
  const projekt = kennungVon(wurzel);
  const gesucht = { ...aufruf, ...weitergabeVon(weitergabe) };
  let neu = false;
  const datei = aendereAblage({ wurzel, ordner, warten }, (bisher) => {
    const erlaubt = bisher.map((e) => ({ ...e, zuordnungen: e.zuordnungen.filter((z) => z.projekt !== projekt || z.pruefer !== pruefer) }));
    let eintrag = erlaubt.find((e) => gleicheErlaubnis(e, gesucht));
    if (!eintrag) {
      if (nurZuordnung) return null;
      neu = true;
      eintrag = { programm: aufruf.programm, argumente: [...aufruf.argumente], ...weitergabeFelder(weitergabe), fassung: ERLAUBNIS_FASSUNG, zuordnungen: [] };
      erlaubt.push(eintrag);
    }
    eintrag.zuordnungen.push({ projekt, pruefer });
    return erlaubt;
  });
  return { datei, neu };
}

/**
 * Nimmt `aufruf` samt seinen Zuordnungen zurueck (Fachplan #3686, Kriterium 10); `aufruf` ist ein
 * Eintrag der Ablage, seine Weitergabe zaehlt mit (Issue #3729). Gibt `{ datei, zurueckgenommen }`
 * zurueck; war er nicht erlaubt, bleibt die Datei, wie sie ist.
 */
export function erlaubnisZuruecknehmen({ aufruf, wurzel = process.cwd(), ordner, warten }) {
  if (!istAufruf(aufruf)) throw new BoardError(t("aufrufUngueltig"));
  let zurueckgenommen = false;
  const datei = aendereAblage({ wurzel, ordner, warten }, (bisher) => {
    const rest = bisher.filter((e) => !gleicheErlaubnis(e, aufruf));
    zurueckgenommen = rest.length < bisher.length;
    return zurueckgenommen ? rest : null;
  });
  return { datei, zurueckgenommen };
}

// --- Aufruf (E3) ----------------------------------------------------------------------

/** Die Woerter einer Kommandozeile: am Leerraum zerlegt, ohne Shell. */
export const woerter = (zeile) => zeile.trim().split(/\s+/).filter(Boolean);

/** Argumente der Lesegrenze, `null` heisst: keine bekannt. Ein leeres Feld ist keine Grenze. */
export function lesegrenzeVon({ command, lesegrenze }) {
  if (typeof lesegrenze === "string" && lesegrenze.trim()) return woerter(lesegrenze);
  // Die Tabelle steht im Katalog, damit der Installer dieselbe liest (Issue #2607, Plan #2593 E7).
  return LESESCHUTZ[basename(woerter(command)[0] ?? "")] ?? null;
}

// Verfuegbarkeit eines Kommandos: Das erste Wort muss als startbare Datei auffindbar
// sein — eine Dateisystem-Pruefung statt `command -v`, das eine Shell braucht (Issue #196).
// Liefert zusaetzlich den aufgeloesten Pfad — der Probelauf startet damit, statt
// noch einmal zu suchen. Umgebung und Dateisystem sind injizierbar wie bei `findeImPath`.
export function kommandoVerfuegbar(kommandozeile, { env = process.env, existiert, ausfuehrbar } = {}) {
  const datei = kommandozeile.trim().split(/\s+/)[0];
  const pfad = findeImPath(datei, { path: umgebungsWert(env, "PATH"), existiert, ausfuehrbar });
  return { datei, ok: pfad !== null, pfad };
}

/**
 * `pfad` absolut, vom Ordner `von` aus. Mit `..` bleibt er, wie er dasteht: Hinter einem Verweis fuehrte
 * der gekuerzte Pfad zu einer anderen Datei als der, die das Betriebssystem oeffnet.
 */
function absolutVon(von, pfad) {
  const voll = isAbsolute(pfad) ? pfad : `${von}${sep}${pfad}`;
  return voll.split(TRENNER).includes("..") ? voll : resolve(voll);
}

function istAusfuehrbar(pfad) {
  try {
    accessSync(pfad, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

/** `pfad`, wenn dort eine startbare Datei liegt, sonst null. */
const startbar = (pfad) => (existsSync(pfad) && statSync(pfad).isFile() && istAusfuehrbar(pfad) ? pfad : null);

/** Der absolute Pfad des Programms, das ein Start von `command` im Ordner `von` naehme, sonst null. */
function programmPfad(command, { env, von }) {
  const { pfad } = kommandoVerfuegbar(command, {
    env,
    existiert: (p) => existsSync(absolutVon(von, p)),
    ausfuehrbar: (p) => istAusfuehrbar(absolutVon(von, p)),
  });
  return pfad === null ? null : absolutVon(von, pfad);
}

// --- Was sich nicht erlauben laesst (E4, E5, E6) ----------------------------------------

/**
 * Starter, die ihr Ziel selbst im Projekt suchen (E6), dazu Programme, die schon beim Start Code oder
 * Einstellungen aus dem Arbeitsverzeichnis laden (bunfig.toml, deno.json, tsconfig, Klassenpfad `.`),
 * und Huellen, hinter denen ein weiteres Programm samt seinen Schaltern stuende (Issue #3730).
 */
const STARTER = new Set([
  "npx", "npm", "pnpm", "yarn", "bunx",
  "bun", "deno", "corepack", "tsx", "ts-node", "uv", "uvx", "pipx", "pipenv", "poetry", "pdm", "hatch", "conda",
  "java", "go", "cargo", "dotnet", "gradle", "gradlew", "mvn", "mvnw", "make", "rake", "bundle", "bundler", "composer",
  "env", "sudo", "doas", "nice", "nohup", "timeout", "stdbuf", "setsid", "xargs", "time", "exec", "command",
]);

/**
 * Interpreter: Sie laden ueber Schalter wie `-m`, `-r`, `--require`, `--import` oder `-c` Code, den sie ueber
 * einen Namen im Arbeitsverzeichnis finden, ohne dass Programmpfad oder Argumentliste sich aendern
 * (Issue #3730). Erlaubbar ist nur die enge Startform `startformOk`.
 */
const INTERPRETER = new Set([
  "node", "nodejs", "python", "pythonw", "pypy", "ruby", "perl", "php", "lua", "luajit", "rscript", "tclsh",
  "sh", "bash", "dash", "zsh", "ksh", "mksh", "fish", "pwsh", "powershell", "osascript",
]);

/** Ob `name` ein Interpreter ist, auch mit Versionsnummer dahinter (`python3.12`, `perl5.36`). */
function istInterpreter(name) {
  if (INTERPRETER.has(name)) return true;
  const stamm = /^[a-z]+/.exec(name)?.[0] ?? "";
  return INTERPRETER.has(stamm) && /^[\d.]*w?$/.test(name.slice(stamm.length));
}

/** Variablen, ueber die ein Programm fremden Code nachlaedt (E4), dazu alles mit `DYLD_` am Anfang. */
const NACHLADENDE_VARIABLEN = new Set([
  "NODE_OPTIONS", "NODE_PATH", "LD_PRELOAD", "LD_LIBRARY_PATH", "LD_AUDIT", "PYTHONPATH", "PYTHONHOME", "PYTHONSTARTUP",
  "BASH_ENV", "ENV", "PERL5OPT", "PERL5LIB", "RUBYOPT", "RUBYLIB",
]);

function laedtNach(name) {
  const gross = String(name).trim().toUpperCase();
  return NACHLADENDE_VARIABLEN.has(gross) || gross.startsWith("DYLD_");
}

/** Die Programmnamen der Pfade, klein und ohne Endung fuer Windows. */
const programmNamen = (pfade) => pfade.map((p) => basename(p).toLowerCase().replace(/\.(?:cmd|exe|bat|ps1)$/, ""));

/** Der Starter, auf den `pfad` selbst oder ueber einen Verweis fuehrt, sonst null. */
function starterIn(pfade) {
  return programmNamen(pfade).find((name) => STARTER.has(name)) ?? null;
}

/** Der Interpreter, auf den `pfad` selbst oder ueber einen Verweis fuehrt, sonst null. */
function interpreterIn(pfade) {
  return programmNamen(pfade).find(istInterpreter) ?? null;
}

/**
 * Die einzige Startform eines Interpreters, die sich erlauben laesst: als erste Angabe der absolute Pfad
 * einer vorhandenen Datei, ohne Schalter davor. Dann sucht er Code beim Skript, nicht im
 * Arbeitsverzeichnis; ob das Skript ausserhalb des Projekts liegt, prueft `dateiImProjekt`.
 */
function startformOk(angaben) {
  const skript = angaben[0];
  return typeof skript === "string" && isAbsolute(skript) && existsSync(skript) && statSync(skript).isFile();
}

/**
 * Was in `wort` eine Datei nennen kann (E5): das ganze Wort, der Teil nach jedem `=`, auch ohne
 * Anfuehrungszeichen darum, der angehaengte Wert einer Kurzoption, und jedes davon ohne `@`.
 */
function dateiangaben(wort) {
  const angaben = [wort];
  for (let i = wort.indexOf("="); i !== -1; i = wort.indexOf("=", i + 1)) {
    const wert = wort.slice(i + 1);
    angaben.push(wert, wert.replace(/^(["'])(.*)\1$/, "$2"));
  }
  if (/^-[^-]./.test(wort)) angaben.push(wort.slice(2));
  return [...angaben, ...angaben.filter((a) => a.startsWith("@")).map((a) => a.slice(1))].filter((a) => a !== "");
}

/** Ob `angabe` unter dem Pfad `voll` zaehlt: eine Datei immer, ein Ordner nur als erkennbarer Pfad. */
function zaehltAlsDatei(angabe, voll) {
  if (!existsSync(voll)) return false;
  return !statSync(voll).isDirectory() || TRENNER.test(angabe) || angabe === "." || angabe === "..";
}

/** Die Datei, zu der `wort` ins Projekt fuehrt, sonst null. */
function dateiImProjekt(wort, { orte, von }) {
  for (const angabe of dateiangaben(wort)) {
    const voll = absolutVon(von, angabe);
    if (zaehltAlsDatei(angabe, voll) && ortUnter(voll, orte) !== null) return realpathSync.native(voll);
  }
  return null;
}

/**
 * Warum sich der Aufruf nicht erlauben laesst: `{ grund, text }` oder null. `worte` sind das erste Wort
 * der Einstellung und alle Angaben, `pfad` das gefundene Programm oder null.
 */
function hindernis({ worte, pfad, env, wurzel, von }) {
  const variablen = (Array.isArray(env) ? env : []).filter(laedtNach);
  if (variablen.length > 0) return { grund: "variable", text: t("poGrundVariable", { variablen: anzeige(variablen.join(", ")) }) };
  try {
    const wege = [worte[0], ...(pfad === null ? [] : stationen(pfad))];
    const starter = starterIn(wege);
    if (starter !== null) return { grund: "starter", text: t("poGrundStarter", { starter }) };
    const interpreter = interpreterIn(wege);
    if (interpreter !== null && !startformOk(worte.slice(1))) return { grund: "startform", text: t("poGrundStartform", { programm: interpreter }) };
    const orte = projektOrte(wurzel);
    const gezeigt = maskiert(worte, pfadGekuerzt);
    const gefunden = (i, datei) => ({ grund: "datei", text: t("poGrundDatei", { wort: sichtbar(gezeigt[i]), datei: sichtbar(pfadGekuerzt(datei)) }) });
    if (pfad !== null && ortUnter(pfad, orte) !== null) return gefunden(0, realpathSync.native(pfad));
    for (let i = 1; i < worte.length; i++) {
      const datei = dateiImProjekt(worte[i], { orte, von });
      if (datei !== null) return gefunden(i, datei);
    }
    return null;
  } catch (e) {
    // Im Zweifel nicht erlaubbar: Wo der Aufruf liegt, muss feststehen.
    return { grund: "lage", text: t("poGrundLage", { fehler: e instanceof BoardError ? e.message : e.code ?? e.name }) };
  }
}

// --- Anzeige (E10, E12) -----------------------------------------------------------------

/** `text` mit sichtbaren Steuer- und Formatzeichen: Sie koennten sonst die Anzeige faelschen. */
const sichtbar = (text) => text.replaceAll(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, (z) => String.raw`\u${z.codePointAt(0).toString(16).padStart(4, "0")}`);

const anzeige = (text) => sichtbar(schwaerzen(text));

/**
 * Ein Pfad ohne Schluessel, je Ordnername geschwaerzt: Am Stueck hielte `schwaerzen` einen langen Pfad
 * mit Ziffern fuer eine Zufallsfolge, und der Mensch saehe nicht, um welche Datei es geht.
 */
const pfadGekuerzt = (pfad) => pfad.split("/").map((teil) => schwaerzen(teil)).join("/");

/** Ob ein Wert hinter diesem Namen geheim ist, nach der Musterliste von `schwaerzen`. */
const istGeheimerName = (name) => schwaerzen(`${name}="x"`) !== `${name}="x"`;

/** `wort` ohne den Wert hinter dem ersten `=`, dessen Name geheim ist. */
function ohneGeheimenWert(wort, kuerze) {
  for (let i = wort.indexOf("="); i !== -1; i = wort.indexOf("=", i + 1)) {
    if (istGeheimerName(wort.slice(0, i))) return `${wort.slice(0, i)}=${PLATZHALTER}`;
  }
  return kuerze(wort);
}

/**
 * Die Worte eines Aufrufs ohne Schluessel. `schwaerzen` allein kennt nur die Zuweisung; in einem Aufruf
 * steht der Wert oft als eigenes Wort hinter seiner Option (`--api-key wert`).
 * `kuerze` schwaerzt, was dann uebrig ist; `pfadGekuerzt` gilt nur fuer ein Wort, das eine Datei nennt.
 */
function maskiert(worte, kuerze = schwaerzen) {
  return worte.map((wort, i) => {
    const davor = worte[i - 1] ?? "";
    const istWert = davor.startsWith("-") && !davor.includes("=") && !wort.startsWith("-") && istGeheimerName(davor);
    return istWert ? PLATZHALTER : ohneGeheimenWert(wort, kuerze);
  });
}

const zeileAus = (worte) => worte.map((w) => (/\s/.test(w) ? `"${w}"` : w)).join(" ");

/** Der Aufruf fuer eine Meldung, auch auf einer Karte: ohne Schluessel und Steuerzeichen. */
const aufrufGekuerzt = ({ programm, argumente }) =>
  sichtbar([zeileAus([pfadGekuerzt(programm)]), schwaerzen(zeileAus(maskiert(argumente)))].filter(Boolean).join(" "));

/** Der Aufruf im vollen Wortlaut, nur fuer die Frage an den Menschen und `status`. */
const aufrufWortlaut = (aufruf) => (aufruf === null ? null : sichtbar(zeileAus([aufruf.programm, ...aufruf.argumente])));

/** Die Weitergabe in Alltagssprache: Namen der Variablen und Familie, nie ein Inhalt. */
function weitergabeText(weitergabe) {
  const { variablen, familie } = weitergabeVon(weitergabe);
  return t("weitergabe", {
    variablen: variablen.length > 0 ? variablen.map(sichtbar).join(", ") : t("keine"),
    familie: familie === null ? t("keine") : anzeige(familie),
  });
}

// --- Stand je Pruefer -------------------------------------------------------------------

/** Der Schritt, mit dem der Mensch erlaubt, aus der installierten Kopie; die Meldungen nennen ihn nur. */
export const SCHRITT_ERLAUBEN = "node .claude/kit/board.mjs reviewer confirm";

/** Der Ordner des Kits, aus dem dieser Baustein laeuft (`…/.claude/kit` oder `…/kit`). */
const KIT_ORDNER = dirname(dirname(fileURLToPath(import.meta.url)));

/** Ob `text` einen Schritt zum Erlauben nennt, gleich aus welchem Stand des Kits (Issue #3758). */
export const nenntSchrittErlauben = (text) => /board\.mjs"? reviewer confirm\b/.test(String(text ?? ""));

const echt = (pfad) => (existsSync(pfad) ? realpathSync.native(pfad) : resolve(pfad));

/**
 * Der Schritt zum Erlauben, der zum Stand des Kits passt, mit dem diese Pruefung laeuft (Issue #3758).
 * Laeuft sie aus einem eigenen Kit-Stand (`KIT_STAND_PFAD`, etwa die Pruefung je Karte), kennt die
 * installierte Kopie des Projekts vielleicht nicht jede Angabe, die dieser Stand zur Erlaubnis verlangt:
 * Eine mit ihr erteilte Erlaubnis wiese dieselbe Pruefung wieder ab. Dann nennt der Schritt das
 * `board.mjs` des Stands mit vollem Pfad, nie die Quelle der Projektkopie: Was der Mensch dort startet,
 * kann jeder aendern, der Dateien im Projekt aendern kann, auch nach dieser Meldung (Issue #3778).
 * Sonst bleibt `SCHRITT_ERLAUBEN`. `kit` ersetzt nur ein Test.
 */
export function schrittErlauben({ env = process.env, kit = KIT_ORDNER } = {}) {
  const stand = env?.KIT_STAND_PFAD;
  if (!istText(stand) || !liegtIn(echt(kit), echt(stand))) return SCHRITT_ERLAUBEN;
  return sichtbar(`node ${zeileAus([join(kit, "board.mjs")])} reviewer confirm`);
}

/** Der Name, unter dem der eingestellte Pruefer `reviewCommand` gefuehrt wird. */
const EINGESTELLT = "reviewCommand";

/**
 * Der Name, unter dem die Zuordnung steht. Der gemeinsame `reviewCommand`, den die persoenliche Datei
 * verdraengt, fuehrt einen eigenen: Unter demselben saehen zwei Aufrufe wie eine Aenderung aus (E7).
 */
const zuordnungsName = ({ name, verdraengt }) => (verdraengt === true ? `${name} (workflow.config.json)` : name);

/** Der Name des Pruefers fuer eine Meldung, wie ihn `reviewer status` nennt. */
export const prueferAnzeige = (pruefer) => anzeige(zuordnungsName(pruefer));

/** Die Staende aus `prueferStand`. */
export const STAENDE = Object.freeze({
  ERLAUBT: "erlaubt",
  NICHT_ERLAUBT: "nicht-erlaubt",
  ABWEICHEND: "abweichend",
  IM_PROJEKT: "im-projekt",
  ABLAGE_UNLESBAR,
});

/**
 * Der Aufruf, dem der Pruefer `name` des Projekts um `wurzel` zugeordnet ist, samt seiner Weitergabe
 * (`{ programm, argumente, variablen, familie }`), sonst null (E7, Issue #3729).
 */
function zugeordneterAufruf(ablage, name, wurzel) {
  const projekt = kennungVon(wurzel);
  const eintrag = ablage.erlaubt.find((e) => e.zuordnungen.some((z) => z.projekt === projekt && z.pruefer === name));
  return eintrag ? { programm: eintrag.programm, argumente: [...eintrag.argumente], ...weitergabeVon(eintrag), fassung: fassungVon(eintrag) } : null;
}

/**
 * Der erlaubte Aufruf dieses Pruefers, wenn `aufruf` ein anderer ist, sonst null: Auch ein Programm, das
 * sich nicht erlauben laesst, kann einen erlaubten Aufruf ersetzt haben (Issue #3695, Kriterium 6).
 */
function ersetzterAufruf({ pruefer, aufruf, wurzel, ordner }) {
  const bisher = zugeordneterAufruf(leseAblage({ wurzel, ordner }), zuordnungsName(pruefer), wurzel);
  return bisher !== null && aufruf !== null && gleicherAufruf(bisher, aufruf) ? null : bisher;
}

/**
 * Ob genau der Aufruf dieses Pruefers auf diesem Rechner erlaubt ist. `pruefer` ist
 * `{ name, command, lesegrenze, env }`, wie `pruefprogramme` ihn nennt. `wurzel` bestimmt das Projekt,
 * `arbeitsverzeichnis` den Ordner, in dem gestartet wird; gegen ihn werden Dateiangaben aufgeloest, und
 * in `env` steht der Suchpfad. `programm` nennt statt der Suche den absoluten Pfad des Programms. Antwort:
 *
 * - `stand`: einer aus `STAENDE`; nur bei `erlaubt` darf gestartet werden, und zwar `aufruf`.
 * - `grund`: bei `im-projekt` `variable`, `starter`, `startform` (Issue #3730), `datei` oder `lage`; bei `nicht-erlaubt`
 *   `nicht-gefunden` oder `ohne-lesegrenze`, wenn es keinen Aufruf gibt, der zu erlauben waere; sonst null.
 * - `aufruf`, `bisher`: der Aufruf (`{ programm, argumente }`) oder null, und der bisher erlaubte, wenn die
 *   Einstellungen ihn durch einen anderen ersetzt haben (`abweichend`, auch `im-projekt`).
 * - `weitergabe`, `weitergabeBisher`: `{ variablen, familie }` aus `weitergabeDes` und die bisher
 *   erlaubte, wenn es `bisher` gibt (Issue #3729). Erlaubt ist nur der Aufruf mit genau dieser Weitergabe.
 * - `meldung`: in Alltagssprache mit dem Schritt, ohne Schluessel; sie darf auf eine Karte. Der Schritt
 *   passt zum Stand des Kits, mit dem geprueft wird (`schrittErlauben`). Stammt die bisherige Erlaubnis aus
 *   einer aelteren Fassung (`ERLAUBNIS_FASSUNG`), sagt die Meldung das (Issue #3758).
 * - `schritt`: dieser Schritt allein.
 * - `wortlaut`, `wortlautBisher`: beide Aufrufe ungekuerzt, nur fuer die Frage und `status` (E12).
 *
 * Startet kein Pruefprogramm und schreibt nichts.
 */
export function prueferStand({ pruefer, wurzel = process.cwd(), arbeitsverzeichnis = wurzel, env = process.env, ordner, programm = null }) {
  const { name, command } = pruefer;
  const von = resolve(arbeitsverzeichnis);
  const [erstes = "", ...angaben] = woerter(command);
  const grenze = lesegrenzeVon(pruefer);
  const argumente = [...angaben, ...(grenze ?? [])];
  const pfad = programm === null ? programmPfad(command, { env, von }) : startbar(absolutVon(von, programm));
  const aufruf = pfad === null || grenze === null ? null : { programm: pfad, argumente };
  const schritt = schrittErlauben({ env });
  const werte = { pruefer: anzeige(name), schritt, aufruf: aufrufGekuerzt({ programm: pfad ?? erstes, argumente }) };
  const weitergabe = weitergabeDes(pruefer);
  const ergebnis = (stand, meldung, { grund = null, bisher = null } = {}) => ({
    pruefer: name, stand, grund, aufruf,
    bisher: bisher === null ? null : { programm: bisher.programm, argumente: bisher.argumente },
    weitergabe, weitergabeBisher: bisher === null ? null : weitergabeVon(bisher),
    meldung, schritt, wortlaut: aufrufWortlaut(aufruf), wortlautBisher: aufrufWortlaut(bisher),
  });

  const sperre = hindernis({ worte: [erstes, ...argumente], pfad, env: pruefer.env, wurzel, von });
  if (sperre !== null) {
    const bisher = sperre.grund === "lage" ? null : ersetzterAufruf({ pruefer, aufruf, wurzel, ordner });
    const meldung = bisher === null
      ? t("poImProjekt", { ...werte, grund: sperre.text })
      : t("poImProjektAbweichend", { ...werte, grund: sperre.text, bisher: aufrufGekuerzt(bisher) });
    return ergebnis(STAENDE.IM_PROJEKT, meldung, { grund: sperre.grund, bisher });
  }
  if (pfad === null) return ergebnis(STAENDE.NICHT_ERLAUBT, t("poNichtGefunden", { ...werte, programm: anzeige(erstes) }), { grund: "nicht-gefunden" });
  if (grenze === null) {
    const feld = name === EINGESTELLT ? "reviewReadLimit" : "readLimit";
    return ergebnis(STAENDE.NICHT_ERLAUBT, t("poOhneLesegrenze", { ...werte, feld }), { grund: "ohne-lesegrenze" });
  }

  const ablage = leseAblage({ wurzel, ordner });
  if (ablage.zustand !== "lesbar") return ergebnis(STAENDE.ABLAGE_UNLESBAR, `${t("poAblageUnlesbar", werte)}\n${ablage.zeile}`);
  if (erlaubterEintrag(ablage, aufruf, weitergabe) !== null) return ergebnis(STAENDE.ERLAUBT, t("poErlaubt", werte));
  const bisher = zugeordneterAufruf(ablage, zuordnungsName(pruefer), wurzel);
  if (bisher === null) return ergebnis(STAENDE.NICHT_ERLAUBT, t("poNichtErlaubt", werte));
  return ergebnis(STAENDE.ABWEICHEND, abweichendMeldung({ werte, bisher, aufruf, weitergabe }), { bisher });
}

/**
 * Die Meldung, wenn dem Pruefer ein anderer Aufruf oder eine andere Weitergabe zugeordnet ist. Stammt
 * die bisherige Erlaubnis aus einer aelteren Fassung, sagt sie das (Issue #3758).
 */
function abweichendMeldung({ werte, bisher, aufruf, weitergabe }) {
  if (!gleicherAufruf(bisher, aufruf)) return t("poAbweichend", { ...werte, bisher: aufrufGekuerzt(bisher) });
  const anders = { ...werte, weitergabeBisher: weitergabeText(bisher), weitergabe: weitergabeText(weitergabe) };
  return t(bisher.fassung < ERLAUBNIS_FASSUNG ? "poWeitergabeAelter" : "poWeitergabeAbweichend", anders);
}

// --- Eintrag der Sammelmeldung (Issue #3698, E11) -------------------------------------------

/** Die Regel des Eintrags, der einen mangels Erlaubnis ausgefallenen Pruefer nennt. */
export const AUSFALL_REGEL = "pruefprogramm-nicht-erlaubt";

/** Eine Meldung als eine Zeile, fuer die Sammelmeldung und die Pruefung der Einrichtung. */
export const einzeilig = (wert) => String(wert ?? "").split(/\r?\n/).map((z) => z.trim()).filter(Boolean).join(" ");

/**
 * Der Eintrag `{ regel, gegenstand, text }` der Sammelmeldung zum Ausfall des Pruefers `pruefer`.
 * `grund` ist die `meldung` aus `prueferStand`, schon ohne Schluessel und mit dem Schritt. Der
 * Gegenstand nennt Pruefer und Rechner ohne die Trenner der Eintragszeile: Er ist an jeder Stelle,
 * die den Ausfall meldet, derselbe, darum steht derselbe Pruefer je Lauf einmal da.
 */
export function ausfallEintrag({ pruefer, grund, rechner = hostname() }) {
  const name = einzeilig(anzeige(String(pruefer)));
  const gegenstand = `${name} (${rechner})`.replaceAll(" — ", " - ").replaceAll(" | ", " / ");
  return { regel: AUSFALL_REGEL, gegenstand, text: einzeilig(t("ausfall", { pruefer: name, rechner, grund: einzeilig(grund) })) };
}

/** Die Protokollzeile, wenn der Eintrag nicht zustande kam: Der Ausfall bleibt einer, nichts haelt an. */
export const ausfallNichtGemeldet = (pruefer, fehler) =>
  t("ausfallNichtGemeldet", { pruefer: anzeige(String(pruefer)), fehler: einzeilig(fehler?.message ?? fehler) });

// --- Liste der Pruefprogramme -------------------------------------------------------------

const istObjekt = (wert) => wert !== null && typeof wert === "object" && !Array.isArray(wert);

/** Der Inhalt der Einstellungsdatei `datei`; null, wenn es sie nicht gibt. Wirft bei kaputtem Inhalt. */
function leseEinstellungen(datei) {
  if (!existsSync(datei)) return null;
  const inhalt = JSON.parse(readFileSync(datei, "utf-8"));
  if (!istObjekt(inhalt)) throw new SyntaxError(datei);
  return inhalt;
}

/** Die persoenlichen Einstellungen; eine kaputte Datei gilt als keine, wie beim Laden der Einstellungen. */
function lesePersoenliche(datei) {
  try {
    return leseEinstellungen(datei);
  } catch {
    return null;
  }
}

/** Der eingestellte Pruefer aus `config`, oder null ohne `reviewCommand`. */
export function eingestellter(config, quelle = "gemeinsam", verdraengt = false) {
  if (!istText(config.reviewCommand)) return null;
  return { name: EINGESTELLT, command: config.reviewCommand, lesegrenze: config.reviewLesegrenze, env: config.reviewEnv,
    family: config.reviewFamily, model: config.reviewModel, quelle, verdraengt };
}

const gleicheAngaben = (a, b) => JSON.stringify([woerter(a.command), lesegrenzeVon(a)]) === JSON.stringify([woerter(b.command), lesegrenzeVon(b)]);

/**
 * Alle Pruefprogramme, die die Einstellungen des Projekts `wurzel` nennen, je
 * `{ name, command, lesegrenze, env, family, model, quelle, verdraengt }`: der geltende `reviewCommand`, der
 * gemeinsame, den die persoenliche Datei verdraengt (`verdraengt: true`), und jeder Eintrag aus
 * `issueReview.reviewers` mit `kind: command`. Pruefer, die das Kit selbst als Modell startet, fehlen:
 * Sie brauchen keine Erlaubnis. Wirft einen BoardError, wenn die gemeinsame Datei kaputt ist.
 */
export function pruefprogramme({ wurzel = process.cwd() } = {}) {
  return programmeAus(einstellungenVon(wurzel));
}

/** Die gemeinsamen, die persoenlichen und die daraus geltenden Einstellungen; wirft wie `pruefprogramme`. */
function einstellungenVon(wurzel) {
  const datei = join(wurzel, ".claude", "workflow.config.json");
  let gemeinsam;
  try {
    gemeinsam = leseEinstellungen(datei) ?? {};
  } catch {
    throw new BoardError(t("einstellungenKaputt", { datei }));
  }
  const persoenlich = lesePersoenliche(join(wurzel, ".claude", "workflow.config.local.json"));
  return { gemeinsam, persoenlich, config: mergeWorkflowConfig(gemeinsam, persoenlich).config };
}

function programmeAus({ gemeinsam, persoenlich, config }) {
  const geltend = eingestellter(config, istText(persoenlich?.reviewCommand) ? "persoenlich" : "gemeinsam", false);
  const geteilt = eingestellter(normalisiereConfig(gemeinsam).config, "gemeinsam", true);
  const verdraengt = geteilt !== null && (geltend === null || !gleicheAngaben(geltend, geteilt)) ? geteilt : null;
  const eintraege = Array.isArray(config.issueReview?.reviewers) ? config.issueReview.reviewers : [];
  return [
    ...[geltend, verdraengt].filter((p) => p !== null),
    ...eintraege
      .filter((r) => r?.kind === "command" && istText(r.name) && istText(r.command))
      .map((r) => ({ name: r.name, command: r.command, lesegrenze: r.lesegrenze, env: r.env, family: r.family, model: r.model, quelle: "gemeinsam", verdraengt: false })),
  ];
}

/**
 * Die Pruefprogramme des Projekts `wurzel`, die auf diesem Rechner nicht erlaubt sind, fuer die App
 * (Issue #3694, E16): je `{ pruefer, stand, aufruf }`, bei `abweichend` dazu `bisher`, bei `im-projekt`
 * dazu `grund` und `meldung` aus `prueferStand` (Issue #3733): Der Stand steht auch fuer eine gesperrte
 * Variable, einen Starter oder eine nicht ermittelbare Lage, nicht nur fuer ein Programm im Projekt.
 * Aufrufe sind gekuerzt wie auf einer Karte (E12); `aufruf` ist null, wenn es keinen gibt, der zu
 * erlauben waere. Wirft wie `pruefprogramme`.
 */
export function nichtErlaubtePruefprogramme({ wurzel = process.cwd(), env = process.env, ordner } = {}) {
  return pruefprogramme({ wurzel })
    .map((pruefer) => ({ name: prueferAnzeige(pruefer), ...prueferStand({ pruefer, wurzel, env, ordner }) }))
    .filter(({ stand }) => stand !== STAENDE.ERLAUBT)
    .map(({ name, stand, grund, aufruf, bisher, meldung }) => ({
      pruefer: name,
      stand,
      aufruf: aufruf === null ? null : aufrufGekuerzt(aufruf),
      ...(stand === STAENDE.ABWEICHEND ? { bisher: aufrufGekuerzt(bisher) } : {}),
      ...(stand === STAENDE.IM_PROJEKT ? { grund, meldung } : {}),
    }));
}

// --- Frage an den Menschen (E7, E8, E9) ---------------------------------------------------

/** Die Kennzeichen einer Sitzung der KI, der App oder eines automatischen Laufs (E9). */
const SITZUNG = ["KIT_AGENT_MODEL", "KIT_APP_SESSION", "CLAUDECODE"];

/**
 * Ob eine Antwort die des Menschen ist: Ein- und Ausgabe sind ein Terminal, und keines der Kennzeichen
 * aus `SITZUNG` ist gesetzt. `istTerminal` ersetzt nur ein Test im selben Prozess.
 */
function nurMensch({ env = process.env, istTerminal = terminalDa }) {
  return SITZUNG.every((name) => !istText(env?.[name])) && istTerminal();
}

/** Die Namen der Variablen, die der Pruefer weitergereicht bekommt, ohne ihren Inhalt. */
const variablenNamen = ({ env }) => (Array.isArray(env) ? env : []).map((name) => sichtbar(String(name).split("=")[0]));

/** Die erste Zeile der Frage: neu, anderer Aufruf oder nur andere Weitergabe (Issue #3729). */
function frageKopf(stand, werte) {
  if (stand.stand !== STAENDE.ABWEICHEND) return t("frageNeu", werte);
  if (!gleicherAufruf(stand.bisher, stand.aufruf)) return t("frageAbweichend", werte);
  return t("frageWeitergabeAbweichend", { ...werte, weitergabeBisher: weitergabeText(stand.weitergabeBisher), weitergabe: weitergabeText(stand.weitergabe) });
}

/** Der Wortlaut der Frage zu `stand`, dem Ergebnis von `prueferStand`. */
function frageText(stand, pruefer) {
  const werte = { pruefer: prueferAnzeige(pruefer), aufruf: stand.wortlaut, bisher: stand.wortlautBisher };
  const namen = variablenNamen(pruefer);
  const { familie } = stand.weitergabe;
  return [
    frageKopf(stand, werte),
    ...(namen.length > 0 ? [t("frageVariablen", { variablen: namen.join(", ") })] : []),
    ...(familie === null ? [] : [t("frageFamilie", { familie: anzeige(familie) })]),
    t("frageSchluss"),
  ].join("\n");
}

/** Ob es zu diesem Stand einen Aufruf gibt, nach dem zu fragen ist. */
const istFragbar = ({ stand, grund }) => stand === STAENDE.ABWEICHEND || (stand === STAENDE.NICHT_ERLAUBT && grund === null);

/**
 * Fragt den Menschen nach dem Aufruf dieses Pruefers und haelt ihn bei Ja fest. Die Angaben sind die von
 * `prueferStand`, dazu `istTerminal` und `frage`, die nur ein Test ersetzt. Ist der Aufruf schon erlaubt,
 * kommt ohne Frage nur die Zuordnung dazu (E7). Wer nicht am Terminal des Menschen sitzt, wird nicht
 * gefragt, und es entsteht auch keine Zuordnung (E9). Nach dem Ja wird die Lage erneut geprueft;
 * festgehalten wird nur genau der gezeigte Aufruf.
 *
 * Gibt den Stand aus `prueferStand` zurueck, dazu `gefragt`, `erlaubt` (danach) und `meldung`.
 */
export async function fragePruefer({ istTerminal, frage = frageAmTerminal, ...angaben }) {
  const { pruefer, wurzel = process.cwd(), env = process.env, ordner } = angaben;
  const stand = prueferStand(angaben);
  const erlaubt = stand.stand === STAENDE.ERLAUBT;
  const name = zuordnungsName(pruefer);
  if (!nurMensch({ env, istTerminal })) return { ...stand, gefragt: false, erlaubt };
  const jetzt = { ...stand.aufruf, ...stand.weitergabe };
  if (erlaubt) {
    const zugeordnet = zugeordneterAufruf(leseAblage({ wurzel, ordner }), name, wurzel);
    if (zugeordnet === null || !gleicheErlaubnis(zugeordnet, jetzt)) {
      erlaubnisFesthalten({ aufruf: stand.aufruf, weitergabe: stand.weitergabe, pruefer: name, wurzel, ordner, nurZuordnung: true });
    }
    return { ...stand, gefragt: false, erlaubt };
  }
  if (!istFragbar(stand)) return { ...stand, gefragt: false, erlaubt };
  if (!istJa(await frage(frageText(stand, pruefer)))) return { ...stand, gefragt: true, erlaubt: false, meldung: t("nichtsFestgehalten") };
  const danach = prueferStand(angaben);
  const unveraendert = danach.aufruf !== null && gleicheErlaubnis({ ...danach.aufruf, ...danach.weitergabe }, jetzt)
    && (danach.stand === STAENDE.ERLAUBT || istFragbar(danach));
  if (!unveraendert) return { ...danach, gefragt: true, erlaubt: false, meldung: `${t("lageGeaendert")}\n${danach.meldung}` };
  const { datei } = erlaubnisFesthalten({ aufruf: stand.aufruf, weitergabe: stand.weitergabe, pruefer: name, wurzel, ordner });
  return { ...stand, stand: STAENDE.ERLAUBT, gefragt: true, erlaubt: true, meldung: t("festgehalten", { datei }) };
}

// --- Frage der App (E16) --------------------------------------------------------------------

/**
 * Der Pruefer, den die App `name` nennt (wie `nichtErlaubtePruefprogramme`), mit seinem Stand. Tragen ihn
 * mehrere, gilt der erste, nach dem zu fragen ist, sonst der erste nicht erlaubte.
 */
function prueferDerApp(name, { config, wurzel, env, ordner }) {
  const genannt = programmeAus(config)
    .filter((pruefer) => prueferAnzeige(pruefer) === name)
    .map((pruefer) => ({ pruefer, stand: prueferStand({ pruefer, wurzel, env, ordner }) }));
  return genannt.find(({ stand }) => istFragbar(stand)) ?? genannt.find(({ stand }) => stand.stand !== STAENDE.ERLAUBT) ?? genannt[0] ?? null;
}

/**
 * Die Auskunft fuer den Dialog der App und das Festhalten danach (Issue #3697, Plan #3687 E16). Die App
 * ruft zweimal: ohne `gezeigt` vor der Frage, nach dem Ja mit dem `gezeigt` aus der ersten Antwort.
 * Festgehalten wird nur, wenn Aufruf, bisheriger Aufruf, Variablen und Familie noch genau die gezeigten sind und
 * sich der Aufruf weiter erlauben laesst. Diese Funktion fragt nicht; das Ja holt die App vom Menschen.
 *
 * Antwort `{ art }`: `frage` (mit `gezeigt`, dem vollen Wortlaut nur fuer den Dialog), `festgehalten`,
 * `erlaubt`, `geaendert`, `unbekannt`, `nicht-erlaubbar` (mit `grund` und `meldung`), `beim-anbieter`
 * oder `fehler` (mit `meldung`).
 */
export function erlaubnisFuerApp({ wurzel, pruefer: name, gezeigt = null, env = process.env, ordner }) {
  try {
    const config = einstellungenVon(wurzel);
    if (istBeimAnbieter(config.config)) return { art: "beim-anbieter" };
    const gefunden = prueferDerApp(name, { config, wurzel, env, ordner });
    if (gefunden?.stand.stand === STAENDE.ERLAUBT) return { art: "erlaubt" };
    const fragbar = gefunden !== null && istFragbar(gefunden.stand);
    if (!fragbar && gezeigt !== null) return { art: "geaendert" };
    if (gefunden === null) return { art: "unbekannt" };
    const { pruefer, stand } = gefunden;
    if (!fragbar) return { art: "nicht-erlaubbar", grund: stand.grund ?? stand.stand, meldung: stand.meldung };
    const jetzt = { aufruf: stand.aufruf, wortlaut: stand.wortlaut, wortlautBisher: stand.wortlautBisher, variablen: variablenNamen(pruefer),
      weitergabe: stand.weitergabe, weitergabeBisher: stand.weitergabeBisher };
    if (gezeigt === null) return { art: "frage", gezeigt: jetzt };
    if (!isDeepStrictEqual(jetzt, gezeigt)) return { art: "geaendert" };
    erlaubnisFesthalten({ aufruf: stand.aufruf, weitergabe: stand.weitergabe, pruefer: zuordnungsName(pruefer), wurzel, ordner });
    return { art: "festgehalten" };
  } catch (e) {
    if (e instanceof BoardError) return { art: "fehler", meldung: e.message };
    throw e;
  }
}

// --- Achse reviewer (E8) --------------------------------------------------------------------

/** Die erlaubten Aufrufe als nummerierte Zeilen im vollen Wortlaut, je mit ihrer Weitergabe (Issue #3729). */
const nummeriert = (erlaubt) => erlaubt.map((e, i) => `${i + 1}. ${aufrufWortlaut(e)} (${weitergabeText(e)})`).join("\n");

/**
 * Laesst den Menschen einen der erlaubten Aufrufe waehlen und nimmt ihn zurueck (Kriterium 10).
 * Antwort: `{ exit, text }`; Exit 1 nur bei einer Nummer, die es nicht gibt.
 */
async function zuruecknehmen({ wurzel, ordner, frage, ausgabe }) {
  const { erlaubt } = lesbareAblage({ wurzel, ordner });
  if (erlaubt.length === 0) return { exit: 0, text: t("nichtsErlaubt") };
  ausgabe(`${t("listeErlaubt")}\n${nummeriert(erlaubt)}`);
  const antwort = String(await frage(t("frageZuruecknehmen")) ?? "").trim();
  if (antwort === "") return { exit: 0, text: t("nichtsZurueckgenommen") };
  const aufruf = /^[1-9]\d*$/.test(antwort) ? erlaubt[Number(antwort) - 1] : undefined;
  if (aufruf === undefined) return { exit: 1, text: `${t("nummerUnbekannt")} ${t("nichtsZurueckgenommen")}` };
  erlaubnisZuruecknehmen({ aufruf, wurzel, ordner });
  return { exit: 0, text: t("zurueckgenommen", { aufruf: aufrufWortlaut(aufruf) }) };
}

/**
 * Die Pruefprogramme, nach denen `confirm` fragt. Mit `programm` nur die, deren Einstellung das Programm
 * allein beim Namen nennt: Nur die findet ein Lauf mit anderem Suchpfad an einem anderen Ort.
 */
function zuFragen(wurzel, programm) {
  const alle = pruefprogramme({ wurzel });
  return programm === null ? alle : alle.filter((p) => woerter(p.command)[0] === basename(programm));
}

/**
 * Fragt je Aufruf hoechstens einmal und gibt die Meldungen aus. Nennt ein zweiter Pruefer einen Aufruf,
 * den der Mensch eben abgelehnt hat, gilt dieselbe Antwort.
 */
async function frageDerReihe(liste, { ausgabe, ...angaben }) {
  const abgelehnt = [];
  for (const pruefer of liste) {
    const { aufruf, weitergabe } = prueferStand({ ...angaben, pruefer });
    const gefragt = aufruf === null ? null : { ...aufruf, ...weitergabe };
    if (gefragt !== null && abgelehnt.some((a) => gleicheErlaubnis(a, gefragt))) {
      ausgabe(t("schonAbgelehnt", { pruefer: prueferAnzeige(pruefer) }));
      continue;
    }
    const ergebnis = await fragePruefer({ ...angaben, pruefer }); // eslint-disable-line no-await-in-loop -- NOSONAR S9382: eine Frage nach der anderen
    ausgabe(ergebnis.meldung);
    if (ergebnis.gefragt && !ergebnis.erlaubt) abgelehnt.push(gefragt);
  }
}

/** `reviewer confirm`: zeigen, fragen, Zuruecknehmen anbieten. Exit 0, wenn danach alle Aufrufe erlaubt sind. */
async function bestaetigen({ ausgabe, frage, istTerminal, ...angaben }) {
  const { wurzel, ordner, programm } = angaben;
  const { erlaubt } = lesbareAblage({ wurzel, ordner });
  const liste = zuFragen(wurzel, programm);
  if (programm !== null && liste.length === 0) return { exit: 1, stderr: t("programmOhnePruefer", { programm: sichtbar(programm) }) };
  ausgabe(erlaubt.length === 0 ? t("nichtsErlaubt") : `${t("listeErlaubt")}\n${nummeriert(erlaubt)}`);
  if (erlaubt.some((e) => fassungVon(e) > ERLAUBNIS_FASSUNG)) ausgabe(t("ablageNeuer"));
  if (liste.length === 0) ausgabe(t("keinPruefprogramm"));
  await frageDerReihe(liste, { ...angaben, ausgabe, frage, istTerminal });
  if (lesbareAblage({ wurzel, ordner }).erlaubt.length > 0) ausgabe((await zuruecknehmen({ wurzel, ordner, frage, ausgabe })).text);
  const alle = liste.every((pruefer) => prueferStand({ ...angaben, pruefer }).stand === STAENDE.ERLAUBT);
  return alle ? { exit: 0 } : { exit: 1, stderr: t("nichtAlleErlaubt") };
}

/**
 * `reviewer status` als JSON. Der volle Wortlaut steht nur am Terminal des Menschen darin, sonst sind die
 * Aufrufe gekuerzt wie auf einer Karte (E12); `gekuerzt` sagt, welches von beiden gilt.
 */
function statusAntwort({ wurzel, ordner, env, istTerminal }) {
  const gekuerzt = !nurMensch({ env, istTerminal });
  const zeige = (aufruf) => {
    if (aufruf === null) return null;
    return gekuerzt ? aufrufGekuerzt(aufruf) : aufrufWortlaut(aufruf);
  };
  const { zustand, datei, erlaubt, zeile } = leseAblage({ wurzel, ordner });
  const programme = pruefprogramme({ wurzel }).map((pruefer) => {
    const s = prueferStand({ pruefer, wurzel, env, ordner });
    return { pruefer: prueferAnzeige(pruefer), quelle: pruefer.quelle, verdraengt: pruefer.verdraengt,
      stand: s.stand, grund: s.grund, aufruf: zeige(s.aufruf), bisher: zeige(s.bisher), meldung: s.meldung };
  });
  return {
    ablage: { zustand, datei, zeile },
    gekuerzt,
    pruefprogramme: programme,
    erlaubt: erlaubt.map((e) => ({ aufruf: zeige(e), weitergabe: weitergabeVon(e), pruefer: [...new Set(e.zuordnungen.map((z) => anzeige(z.pruefer)))] })),
  };
}

const BEFEHLE = new Set(["status", "confirm", "revoke"]);

/** Das Argument, das `befehl` nicht annimmt, oder null. Nur `confirm` kennt eines: `--program <pfad>`. */
function fremdesArgument(befehl, zusatz) {
  const rest = befehl === "confirm" && zusatz[0] === "--program" ? zusatz.slice(2) : zusatz;
  return rest[0] ?? null;
}

/**
 * Die Achse `reviewer` von board.mjs (Issue #3693, Plan #3687 E8, E9), ohne Netz und ohne Tafel.
 * `zusatz` sind die Argumente nach dem Befehl; ausser `--program <absoluter Pfad>` bei `confirm` wird
 * jedes abgewiesen, auch `--yes`. `ordner`, `istTerminal`, `frage` und `ausgabe` ersetzt nur ein Test im
 * selben Prozess. Gibt `{ exit, stdout?, stderr? }` zurueck, `null` bei einem unbekannten Befehl.
 */
export async function reviewerBefehl(befehl, zusatz, { wurzel = process.cwd(), env = process.env, ordner, istTerminal = terminalDa,
  frage = frageAmTerminal, ausgabe = (zeilen) => { process.stdout.write(`${zeilen}\n\n`); } } = {}) {
  if (!BEFEHLE.has(befehl)) return null;
  const fremd = fremdesArgument(befehl, zusatz);
  if (fremd !== null) return { exit: 1, stderr: t("argumentUnbekannt", { befehl, argument: sichtbar(fremd) }) };
  const programm = zusatz.length > 0 ? zusatz[1] ?? "" : null;
  if (programm !== null && !isAbsolute(programm)) return { exit: 1, stderr: t("programmNichtAbsolut") };
  if (befehl === "status") return { exit: 0, stdout: JSON.stringify(statusAntwort({ wurzel, ordner, env, istTerminal }), null, 2) };
  if (!nurMensch({ env, istTerminal })) return { exit: 1, stderr: t("nurMensch", { schritt: `node .claude/kit/board.mjs reviewer ${befehl}` }) };
  try {
    if (befehl === "confirm") return await bestaetigen({ wurzel, env, ordner, programm, istTerminal, frage, ausgabe });
    const { exit, text: zeile } = await zuruecknehmen({ wurzel, ordner, frage, ausgabe });
    return exit === 0 ? { exit, stdout: zeile } : { exit, stderr: zeile };
  } catch (e) {
    if (!(e instanceof BoardError)) throw e;
    return { exit: 1, stderr: e.message };
  }
}
