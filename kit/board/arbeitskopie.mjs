// SPDX-License-Identifier: MIT
/**
 * board/arbeitskopie.mjs — die Arbeitskopie neben der Hauptkopie (Issue #1858, Plan #1853,
 * E3, E15): Worktree anlegen, abbauen und aufraeumen, die Befunde aus ihm zurueckholen und
 * pruefen, ob das lokale `<mainBranch>` nachgezogen werden darf — dazu die Helfer, an denen
 * das haengt: die Reste des Arbeitsbaums (`gitReste` und seine Ausnahmen), die Prozess-Id
 * einer Lock-Datei und die Laufzeitpfade `UMSETZUNG_LOCK`, `KIT_STAND_MARKIERUNG`,
 * `VORBEREITUNG_DATEI`, `PRUEFZWEIG_OFFEN_DATEI` und `KARTENPRUEFUNG_DATEI`.
 *
 * Ein Community-Teil. Die Release-Skills (`push main`, `merge production`) arbeiten ueber
 * kit/worktree.mjs in einer solchen Arbeitskopie, auch ohne den Runner. Bis #1858 standen die
 * Funktionen in kit/night/kitstand.mjs und kit/night/grundlagen.mjs; dort werden sie seither
 * nur weiterexportiert. KEIN ZWEITER WEG: Runner und Release-Skills benutzen dieselben
 * Funktionen — sie wurden verschoben, nicht kopiert (E15).
 *
 * Dieser Teil importiert nie aus kit/night/ (test/kit-importrichtung.test.mjs). Was der
 * Runner fuehrt — die geladene Config, sein Protokoll, seine Sperren —, kommt als Parameter
 * herein. Die Abhaengigkeiten nach aussen (git, ein Programm mit Warten, Uhr, Prozess-Probe)
 * lassen sich ueber `kitstandAbhaengigkeiten` einsetzen; der Runner reicht den Haken unter
 * demselben Namen weiter und ergaenzt seine eigenen Abhaengigkeiten.
 *
 * QUELLE DER WAHRHEIT: Diese Datei wird im Kit-Repo (claude-workflow-kit) gepflegt.
 * Aenderungen ausschliesslich hier vornehmen, danach `node tools/sync-blobs.mjs`.
 */

import { spawn, spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync, appendFileSync, mkdirSync, rmSync, readdirSync, cpSync, realpathSync, lstatSync } from "node:fs";
import { join, dirname, basename, resolve, relative, isAbsolute } from "node:path";
import { tmpdir, hostname } from "node:os";

import { normalisiereConfig } from "./config-namen.mjs";
// Die Arten mit `nurProgramm` fuer die SYNC-Kopie der Zaehlung (Issue #3770, Plan #3768 E9).
import { ARTEN } from "./arten.mjs";
import { festeBasis, festerOrtFuer, projektKennung } from "./fester-ort.mjs";
import { text } from "./namen.mjs";

// Die Texte an den Menschen liegen unter kit/texte/board-arbeitskopie.mjs.
import { TEXTE } from "../texte/board-arbeitskopie.mjs";

export { TEXTE };

/** Ein Text dieses Teils in der Projektsprache. */
const t = (schluessel, werte) => text(TEXTE, schluessel, werte);

/**
 * Sortiert nach Codepunkten statt nach Locale.
 *
 * SYNC: dieselbe Funktion steckt in kit/checks.mjs — Aenderungen dort nachziehen. Bis Issue #2660
 * kam sie von dort; seither laedt kit/checks.mjs diesen Teil (`hauptkopieVonWorktree`), und ein
 * Rueckimport waere ein Zyklus, an dem das Laden beider Module haengen bliebe.
 */
function vergleicheText(a, b) {
  if (a < b) return -1;
  return a > b ? 1 : 0;
}

/** Der Pfad der Lock-Datei der Umsetzung (Issue #696), relativ zur Hauptkopie. */
export const UMSETZUNG_LOCK = ".claude/night-umsetzung.lock";

/** Die Markierung eines eingesetzten Baums (Issue #1102, A4), relativ zu seiner Wurzel — mit `/` wie UMSETZUNG_LOCK. */
export const KIT_STAND_MARKIERUNG = ".claude/kit-stand.json";

/**
 * Die Statusdatei der Pruefung je Karte (Issue #2149, Plan #2145, E2), relativ zur Hauptkopie: Sperre
 * mit PID, Nachlauf und der zuletzt gepruefte Stand. Sie bleibt beim Spiegeln in der Hauptkopie.
 */
export const KARTENPRUEFUNG_DATEI = ".claude/kartenpruefung.json";

/** Der Worktree-Praefix der Pruefung je Karte (Issue #2149, Plan #2145, E4, E22). */
export const KARTENPRUEFUNG_PRAEFIX = "kartenpruefung";

/** Der Worktree-Praefix des Reparatur-Kreislaufs (Plan #2145, E10, E22). */
export const REPARATUR_PRAEFIX = "reparatur";

/** Die feste, kartenuebergreifende Stelle der vorbereiteten Veroeffentlichung in der Hauptkopie (Plan #1243, A6). */
export const VORBEREITUNG_DATEI = ".claude/push-vorbereitung.json";

/**
 * Die offen gebliebene Freigabe des Pruefzweigs (Plan #1965, E8; Issue #1973), relativ zur
 * Hauptkopie: Gelingt dem Runner das Loeschen nach dem Urteil nicht (ohne Netz, hartes Ende,
 * fremder Stand), haelt er hier `zweig`, `commit`, `laufId` und `grund` fest.
 * `worktree.mjs clean-check-branch` holt die Freigabe mit derselben Lease nach.
 */
export const PRUEFZWEIG_OFFEN_DATEI = ".claude/pruefzweig-offen.json";

/** Haelt die offene Freigabe des Pruefzweigs fest; eine fruehere wird ersetzt. */
export function pruefzweigOffenSchreiben(repoRoot, { zweig, commit, laufId = null, grund = null }) {
  const pfad = join(repoRoot, ...PRUEFZWEIG_OFFEN_DATEI.split("/"));
  mkdirSync(dirname(pfad), { recursive: true });
  writeFileSync(pfad, `${JSON.stringify({ zweig, commit, laufId, grund }, null, 2)}\n`);
}

/**
 * Die offene Freigabe des Pruefzweigs oder null, wenn nichts offen ist. Eine unlesbare Datei
 * oder eine ohne `zweig` und `commit` ist ein Fehler: Still als „nichts offen" gelesen, bliebe
 * der Zweig liegen, ohne dass es jemand erfaehrt.
 */
export function pruefzweigOffenLesen(repoRoot) {
  const pfad = join(repoRoot, ...PRUEFZWEIG_OFFEN_DATEI.split("/"));
  if (!existsSync(pfad)) return null;
  let daten;
  try {
    daten = JSON.parse(readFileSync(pfad, "utf-8"));
  } catch (err) {
    throw new Error(t("pruefzweigOffenUnlesbar", { datei: PRUEFZWEIG_OFFEN_DATEI, grund: err.message }), { cause: err });
  }
  if (typeof daten?.zweig !== "string" || !daten.zweig || typeof daten.commit !== "string" || !daten.commit) {
    throw new Error(t("pruefzweigOffenUnvollstaendig", { datei: PRUEFZWEIG_OFFEN_DATEI }));
  }
  return { zweig: daten.zweig, commit: daten.commit, laufId: daten.laufId ?? null, grund: daten.grund ?? null };
}

/**
 * Das Urteil ohne vorbereitete Veroeffentlichung (Plan #1243, E10): Die Datei fehlt oder ist
 * unlesbar. Der Runner urteilt so, wenn er sie nicht lesen kann, und `worktree.mjs`, wenn es
 * den Runner gar nicht gibt (Issue #1858) — dann hat ihn auch niemand vorbereitet. Der Grund
 * ist `nie-geprueft`, der Satz dazu steht in `detail` (Issue #2134).
 */
export function ohneVorbereitung() {
  return { uebernehmen: false, grund: "nie-geprueft", detail: t("keineVorbereitung", { datei: VORBEREITUNG_DATEI }), commit: null, offen: [], zeitpunkt: null, mutation: null, sicherheit: null };
}

/**
 * Die Obergrenze des Wartens auf das Urteil des Build-Diensts, ab dem Push (Plan #1965, E5, E9),
 * seit Issue #2132 die 90 Minuten des Runners aus Kriterium 5 von #2130.
 * Das Urteil selbst liest seit Issue #2017 der Pro-Teil kit/board/build-dienst.mjs.
 */
export const BUILD_DIENST_FRIST_MS = 90 * 60_000;

/**
 * Die feste Frist eines Installationskommandos (Issue #2870): Ein Skript, das nicht endet, haelt
 * sonst den Runner an. Zwanzig Minuten tragen auch ein `npm ci` mit kaltem Cache.
 */
export const INSTALL_FRIST_MS = 20 * 60_000;

// --- Abhaengigkeiten nach aussen (Plan #1199, E6) ---

const VORGABEN = Object.freeze({
  // PATH-Aufloesung bewusst, siehe die Begruendung zu den Git-Helfern in kit/night/grundlagen.mjs (S4036, Issue #183).
  // `optionen.timeout` setzt nur der Abbau einer Arbeitskopie (Issue #2936); jeder andere Aufruf bleibt ohne Frist.
  // `optionen.maxBuffer` setzt, wer eine Ausgabe ueber der Node-Vorgabe von 1 MB erwartet, etwa den
  // Unterschied einer Reparatur mit vollem Kontext (Issue #2966); ohne sie bricht der Aufruf mit ENOBUFS ab.
  git: (repoRoot, gitArgs, optionen = {}) => spawnSync("git", gitArgs, {
    encoding: "utf-8", cwd: repoRoot, ...(optionen.timeout ? { timeout: optionen.timeout } : {}),
    ...(optionen.maxBuffer ? { maxBuffer: optionen.maxBuffer } : {}),
  }),
  // Ein Programm, auf dessen Ende gewartet wird; der Runner startet so sync-blobs und findings.mjs.
  spawnSync: (befehl, argumente, optionen) => spawnSync(befehl, argumente, optionen),
  // Das Loeschen des Ordners einer Arbeitskopie unter POSIX, mit Frist (Issue #2936). Ein eigener
  // Haken (Issue #2942): Attrappen fuer `spawnSync`, die nur einen Start nachstellen, treffen ihn nicht.
  // PATH-Aufloesung bewusst wie bei git, siehe die Begruendung in kit/night/grundlagen.mjs (S4036, Issue #183).
  loeschen: (pfad, frist) => spawnSync("rm", ["-rf", pfad], { encoding: "utf-8", timeout: frist }),
  jetzt: () => new Date(),
  kill: (pid, signal) => process.kill(pid, signal),
  // Die Frist eines Installationskommandos in Millisekunden (Issue #2870).
  installFrist: () => INSTALL_FRIST_MS,
  // Die Uhr dieser Frist (Issue #3174): ruft `ablauf` nach `ms` und liefert, was `clearTimeout` nimmt.
  // Ein Test setzt sie ein, um die Frist als Ereignis ablaufen zu lassen statt an der Wanduhr.
  installUhr: (ablauf, ms) => setTimeout(ablauf, ms),
  // Die Prozesstabelle fuer die Bereinigung einer Installation, `null`, wenn sie nicht lesbar ist (Issue #2917).
  prozesse: () => prozessTabelle(),
});

/** Die eingesetzten Abhaengigkeiten; der Runner liest sie hier, statt eigene zu fuehren. */
export const abh = { ...VORGABEN };

/**
 * Setzt Abhaengigkeiten des Teils ein; nicht genannte behalten ihren Wert, ohne Argument
 * gelten wieder alle Vorgaben. Nur fuer Tests.
 */
export function kitstandAbhaengigkeiten(neu) {
  if (neu === undefined) {
    Object.assign(abh, VORGABEN);
    return;
  }
  for (const [name, fn] of Object.entries(neu)) {
    if (!Object.hasOwn(VORGABEN, name)) throw new Error(t("abhaengigkeitUnbekannt", { name }));
    abh[name] = fn;
  }
}

/** Die Vorgabe fuer `melden`: eine Zeile auf stdout. */
function zeileAusgeben(zeile) {
  process.stdout.write(`${zeile}\n`);
}

/** Dieselbe Zeile auf stderr: `kit/worktree.mjs` gibt auf stdout JSON aus, das sie zerbraeche. */
function zeileAufStderr(zeile) {
  process.stderr.write(`${zeile}\n`);
}

// --- Die Prozess-Id einer Lock-Datei (Plan #691, E10; Issue #696) ---
//
// Den Umsetzungs-Lock nimmt und gibt der Runner (kit/night/kitstand.mjs). Hier steht, woran
// jeder Leser erkennt, ob ihn ein laufender Prozess haelt.

/**
 * Die Prozess-Id aus einer Lock-Datei — null, wenn es sie nicht gibt, sie nicht lesbar ist
 * oder nicht als positive ganze Zahl dasteht. Alle drei zaehlen als verwaist: Ein Lock,
 * dessen Halter nicht benennbar ist, kann niemanden abhalten.
 *
 * `0` ist ausdruecklich keine gueltige Id — `process.kill(0, 0)` zielte auf die eigene
 * Prozessgruppe und meldete damit fuer jede kaputte Datei einen lebenden Halter.
 */
export function lockPid(pfad) {
  try {
    return pidAusInhalt(readFileSync(pfad, "utf-8"));
  } catch {
    return null;
  }
}

/** Die Prozess-Id aus dem Inhalt einer Lock-Datei, nach denselben Regeln wie `lockPid`. */
export function pidAusInhalt(inhalt) {
  const pid = Number(inhalt.trim());
  return Number.isInteger(pid) && pid > 0 ? pid : null;
}

/**
 * Laeuft der Prozess mit dieser Id noch? `ESRCH` heisst nein; `EPERM` heisst, es gibt ihn
 * und er gehoert einem anderen Nutzer — das ist kein verwaister Lock.
 */
export function prozessLaeuft(pid) {
  try {
    abh.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code !== "ESRCH";
  }
}

// --- Nachziehen der Hauptkopie (Issue #929) ---

/** Die Config der Hauptkopie, so weit sie ohne Lauf-Kontext lesbar ist (Muster #800). */
export function configVonPlatte(repoRoot) {
  try {
    return normalisiereConfig(JSON.parse(readFileSync(join(repoRoot, ".claude", "workflow.config.json"), "utf-8"))).config;
  } catch {
    return null; // keine oder unlesbare Config ist ein normaler Zustand
  }
}

/**
 * Darf das lokale `<mainBranch>` der Hauptkopie jetzt nachgezogen werden (Issue #929)?
 *
 * Die Release-Skills arbeiten seit #929 in einem eigenen Worktree und pushen von dort;
 * das lokale `<mainBranch>` bleibt dabei zurueck. Nachgezogen wird es nur, wenn niemand
 * sonst in der Hauptkopie arbeitet: Ein `git rebase` unter einer laufenden Umsetzung
 * verschoebe ihr den Boden, und ein schmutziger Baum bringt den Rebase zum Halten.
 *
 * Gemessen wird mit den Mitteln, die es schon gibt — die Prozess-Id-Logik des
 * Umsetzungs-Locks und `gitReste()` mit denselben Ausnahmen wie der Rest-Guard. Zwei
 * eigene Messungen desselben Zustands liefen auseinander (dieselbe Begruendung wie #818).
 *
 * `sperren` sind die Sperren, an denen ein Lauf des Runners erkennbar ist (Issue #1858, Plan
 * #1853, E3). Die Vorgabe ist der Umsetzungs-Lock — dieselbe Liste, die der Runner als
 * `RUNNER_SPERREN` fuehrt. Ohne Runner liegt keine Sperre, und die Pruefung findet keine.
 *
 * Rueckgabe: `{ nachziehen, grund }`. `grund` ist bei `true` null, sonst der Satz, den
 * der Skill in seinen Bericht uebernimmt. `spawn` ersetzt den git-Aufruf von `gitReste` im Test.
 */
export function nachziehenPruefen(repoRoot = process.cwd(), sperren = [UMSETZUNG_LOCK], { spawn = spawnSync } = {}) {
  for (const sperre of sperren) {
    const pid = lockPid(join(repoRoot, sperre));
    if (pid !== null && prozessLaeuft(pid)) {
      return { nachziehen: false, grund: t("sperreGehalten", { sperre, pid }) };
    }
  }
  const reste = gitReste(repoRoot, configVonPlatte(repoRoot), { spawn });
  if (reste.length > 0) {
    return { nachziehen: false, grund: t("hauptkopieReste", { reste: reste.join(", ") }) };
  }
  return { nachziehen: true, grund: null };
}

// --- Worktree je Kette (Plan #638, A3) ---
//
// Die Kette arbeitet in einem eigenen Worktree ausserhalb des Repos: Im Repo laege
// er als untracked Verzeichnis im `git status` des Umsetzungslaufs. `.claude/` ist bis
// auf `workflow.config.json`, `launch.json`, `settings.json` und
// `settings.local.vorlage.json` (Issue #2269) nicht versioniert; ein frischer Worktree
// traegt damit Config und gemeinsame Einstellungen, aber weder Kit-Kopie noch Skills,
// persoenliche Settings oder Token. Der Runner spiegelt deshalb `.claude/` der Hauptkopie
// hinein — ohne `night-run-*`, denn Log und Ergebnisstand bleiben in der Hauptkopie. Die
// `settings.json` der Hauptkopie geht dabei ueber die versionierte, wie die Config (Plan
// #2268 E13).

/**
 * Der Ordnername eines Worktrees; der Praefix dient dem Aufraeumen beim Start.
 *
 * `praefix` trennt die Laeufe, die nebeneinander stehen koennen: die Kette
 * (`kette`, der Vorgabewert) und der Prueflauf am Tag (`pruefung`). Ohne diese
 * Trennung entfernte ein Prueflauf beim Start den Worktree einer laufenden Kette.
 */
function worktreePraefix(repoRoot, praefix = "kette") {
  return `${praefix}-${basename(resolve(repoRoot))}-`;
}

export function gitIm(repoRoot, gitArgs, optionen) {
  return abh.git(repoRoot, gitArgs, optionen);
}

/**
 * Die Hauptkopie, wenn `basis` ein verknuepfter Worktree ist, sonst `null` (Issue #2183): der
 * Elternordner von `--git-common-dir`. Ohne Git, ausserhalb eines Worktrees oder wenn git scheitert,
 * ebenfalls `null`. Bis Issue #2660 (Plan #2658, E1) stand sie in kit/checks.mjs; seither nutzen sie
 * dort die Einstellungen und im Runner der Anstoss des Taktgebers. `git(cwd, args)` ersetzt den
 * git-Aufruf; kit/checks.mjs reicht seinen eigenen herein.
 */
export function hauptkopieVonWorktree(basis, git = (cwd, gitArgs) => abh.git(cwd, gitArgs)) {
  const res = git(basis, ["rev-parse", "--git-dir", "--git-common-dir"]);
  if (res.status !== 0 || typeof res.stdout !== "string") return null;
  const [gitDir, commonDir] = res.stdout.split("\n").map((zeile) => zeile.trim());
  if (!gitDir || !commonDir) return null;
  const common = resolve(basis, commonDir);
  return resolve(basis, gitDir) === common ? null : dirname(common);
}

/**
 * Die Datei mit dem Zugang des Kits fuer das Projekt `basis` in `ordner`, dem Ordner des globalen
 * Logins (Issue #3563): `kit-token.<ordnername>-<kennung>.json`. Ein verknuepfter Worktree nutzt die
 * Datei seiner Hauptkopie. Der Name folgt allein aus dem Ablageort des Projekts, keine Einstellung im
 * Repo kann ihn umlenken. Adapter und `doctor` rechnen ihn beide hier.
 */
export function kitTokenDateiFuer(ordner, basis) {
  return join(ordner, `kit-token.${projektKennung(hauptkopieVonWorktree(basis) ?? basis)}.json`);
}

/**
 * Die volle Kennung des Commits `commit` im Repo `repoRoot` (Issue #2132). Der Build-Dienst kennt
 * Laeufe nur unter der vollen Kennung; eine verkuerzte fand keinen Lauf und meldete darum ohne
 * Ende `laeuft`. Eine unbekannte Kennung wirft mit der Kennung im Text.
 */
export function volleKennung(repoRoot, commit) {
  const res = gitIm(repoRoot, ["rev-parse", "--verify", "--quiet", `${commit}^{commit}`]);
  if (res.status !== 0) throw new Error(t("kennungUnbekannt", { commit }));
  return res.stdout.trim();
}

/** Die Kartennummern aller `(Issue #N)`-Betreffe zwischen `origin` und `commit`, aelteste zuerst (E11). */
export function paketeZwischen(repoRoot, origin, commit) {
  const res = gitIm(repoRoot, ["log", "--reverse", "--format=%s", origin ? `${origin}..${commit}` : commit]);
  if (res.status !== 0) throw new Error(t("paketeLogFehlgeschlagen", { meldung: (res.stderr || "").trim().split(/\r?\n/)[0] }));
  const pakete = [];
  for (const betreff of res.stdout.split(/\r?\n/)) {
    const treffer = /\(Issue #(\d+)\)/.exec(betreff);
    if (treffer && !pakete.includes(treffer[1])) pakete.push(treffer[1]);
  }
  return pakete;
}

/**
 * Spiegelt `.claude/` der Hauptkopie in den Worktree, ohne Protokolle und Ergebnisstaende.
 *
 * `force`, weil der Worktree `workflow.config.json` schon traegt — dieselbe Datei, sie
 * wird ueberschrieben, nicht gedoppelt.
 *
 * Die Aufwands-Auswertung (`aufwand.md`, `aufwand.json`, Issue #752) bleibt aus demselben
 * Grund zurueck wie `night-run-*`: Sie gehoert dem Lauf, der sie geschrieben hat, und
 * liegt in der Hauptkopie. Im Worktree waere sie ein fremder Stand, der mit ihm verginge.
 *
 * Dasselbe gilt fuer die vier Dateien der Wirksamkeits-Auswertung (Plan #782, E12):
 * `bewegungen.tsv`, `ausfuehrungen.tsv`, `wirksamkeit.md` und `wirksamkeit.json` bleiben
 * in der Hauptkopie.
 *
 * Auch die vier Dateien der Befunde (Plan #797; Issue #803) bleiben zurueck —
 * `befunde.tsv`, `befunde-vorschlaege.json`, `befunde.md` und `befunde.json`. Fuer
 * `befunde.tsv` kommt zum Grund der anderen ein zweiter dazu: Der Rueckweg
 * `befundeZurueck` HAENGT die im Worktree gebuchten Zeilen an die Hauptkopie AN.
 * Truege der Spiegel die Hauptkopie hinein, kaeme beim Abbau jede alte Zeile doppelt
 * zurueck; so enthaelt die Datei im Worktree ausschliesslich die Buchungen dieser Kette.
 *
 * ANNAHME (E12): Bewegungen und Ausfuehrungen, die IM Worktree entstuenden, gingen mit
 * ihm verloren — der Spiegel geht nur in eine Richtung, und nichts holt sie zurueck.
 * Heute trifft das nichts: Die Umsetzungsstufe baut den Worktree
 * zuerst ab und arbeitet in der Hauptkopie, und die erzeugenden Stufen bewegen nichts
 * nach In review und fahren keine Pruefungen — im Worktree entsteht also gar nichts,
 * was zu protokollieren waere. Bricht diese Annahme (arbeitet eine Stufe kuenftig am
 * Board oder faehrt Pruefungen im Worktree), bricht die Erhebung still: Die Auswertung
 * saehe die Bewegungen und Ausfuehrungen jener Stufe nie und meldete darum zu wenig,
 * ohne dass etwas rot wird. Dann muessen die beiden Protokolle aus dem Worktree
 * zurueckgeholt werden. Fuer die Befunde gilt das seit Issue #803 nicht mehr:
 * `befundeZurueck` holt `befunde.tsv` an beiden Abbaustellen der Kette zurueck — dort
 * fallen die meisten Buchungen an, denn /issue-review laeuft im Worktree —, seit Issue
 * #1028 auch beim Abbau des Prueflaufs.
 */
/**
 * Ob ein Eintrag direkt unter `.claude/` in der Hauptkopie zurueckbleibt: die Protokolle
 * und Auswertungen des Laufs, nicht die Werkzeuge. Entschieden wird am Namen des Eintrags
 * auf der obersten Ebene (Issue #824, night-68) — `.claude/kit/effort.mjs` und
 * `.claude/kit/effectiveness.mjs` kommen darum mit, `.claude/aufwand.json` nicht.
 * Die Markierung des Runners `kit-stand.json` und das Register `veroeffentlichungen.tsv` bleiben
 * ebenfalls zurueck (Issue #2132): Im Release-Worktree hielt die gespiegelte Markierung
 * `sync-blobs` an. Ebenso die Statusdatei der Pruefung je Karte `kartenpruefung.json` (Issue #2149):
 * Sperre und Nachlauf gehoeren dem Prozess der Hauptkopie. Auch die Liste der eigenen Reparaturkarten
 * `reparaturkarten.json` (Issue #2321): Gelesen und geschrieben wird sie nur in der Hauptkopie, eine
 * Kopie im Worktree waere ein veralteter zweiter Stand. Auch die abgelegten Ausgaben `checks-protokolle`
 * (Issue #2389): Der Worktree traegt nur seine eigenen, und nur die holt `ausgabenZurueck`. Auch die
 * Grundlage des Prueflaufs von `push main` `push-grundlage.json` (Issue #3071): Der Lauf liest und
 * schreibt sie mit vollem Pfad in der Hauptkopie, eine Kopie im Worktree waere ein zweiter Stand.
 * Auch Stand und Sperre des Aufraeumens `konsolidierung.*` (Issue #3741, #3742, Plan #3737 E10): Ein
 * abgebrochenes Aufraeumen fuehrt allein die Hauptkopie zu Ende. Ebenso der Stand seines Teils fuer die Karten
 * eines Menschen `konsolidierung-mensch.json` (Issue #3887).
 * Auch der Ordner des Audits `audit` (Issue #3358, Plan #3348 E9): Zustand, Ergebnisse und Protokolle
 * eines Audits gehoeren der Hauptkopie und keiner Arbeitskopie des Runners.
 */
function bleibtInHauptkopie(name) {
  return name === "checks-protokolle"
    || name === "audit"
    || name.startsWith("night-run-")
    || name.startsWith("aufwand.")
    || name.startsWith("wirksamkeit.")
    || name.startsWith("befunde.")
    || name === "befunde-vorschlaege.json"
    || name === "bewegungen.tsv"
    || name === "ausfuehrungen.tsv"
    || name === "kit-stand.json"
    || name === "kartenpruefung.json"
    || name === "push-grundlage.json"
    || name.startsWith("konsolidierung.")
    || name === "konsolidierung-mensch.json"
    || name === "reparaturkarten.json"
    || name === "veroeffentlichungen.tsv";
}

/**
 * Der Worktree kommt beim Nachholen aus einem noch nicht uebernommenen Paket-Commit, und gespiegelt
 * wird ausserhalb der Sitzungssandbox (Issue #2916). Checkt das Paket `.claude` als Verweis ein,
 * landete der Spiegel im Ziel des Verweises. Darum wird nur in ein echtes Verzeichnis `.claude`
 * direkt unter dem Worktree gespiegelt, sonst wirft die Funktion; ein Verweis an einem
 * untergeordneten Kopierziel wird vor dem Kopieren selbst entfernt (`verweiseRaeumen`), sein Ziel
 * bleibt unberuehrt. Dieselbe Pruefung wie `trackerImWorktreeUmleiten` in kit/night/kitstand.mjs
 * (Issue #2791), die erst nach dem Spiegeln laeuft.
 */
function claudeSpiegeln(repoRoot, pfad) {
  const quelle = join(repoRoot, ".claude");
  if (!existsSync(quelle)) return;
  const ziel = join(pfad, ".claude");
  if (!vorhanden(ziel)) mkdirSync(ziel, { recursive: true });
  if (!echtesUnterverzeichnis(ziel, pfad)) throw new Error(t("spiegelZielVerweis", { pfad: ziel }));
  // Die oberste Ebene geht der Runner selbst durch und kopiert jeden uebrigen Eintrag ohne
  // Filter (Issue #832). Bis dahin entschied ein `cpSync`-Filter ueber den Pfad von `src`
  // relativ zu `.claude/` — und das hing daran, dass `cpSync` ihn in derselben Schreibweise
  // uebergibt wie die Quelle. Tat es das nicht (etwa ein Kurzname des Temp-Verzeichnisses),
  // liess der Filter alles durch, und die Protokolle landeten im Worktree. Ohne
  // Pfadvergleich gibt es keine Schreibweise, die abweichen kann.
  for (const eintrag of readdirSync(quelle, { withFileTypes: true })) {
    if (bleibtInHauptkopie(eintrag.name)) continue;
    verweiseRaeumen(join(quelle, eintrag.name), join(ziel, eintrag.name));
    cpSync(join(quelle, eintrag.name), join(ziel, eintrag.name), { recursive: true, force: true });
  }
  spiegelMerken(pfad);
}

/** Ist `pfad` eine echte Datei — kein Verweis, kein Verzeichnis? */
function istDatei(pfad) {
  try {
    return lstatSync(pfad).isFile();
  } catch {
    return false;
  }
}

/** Gibt es an `pfad` einen Eintrag — auch einen Verweis, dessen Ziel fehlt? */
function vorhanden(pfad) {
  try {
    lstatSync(pfad);
    return true;
  } catch {
    return false;
  }
}

/** Ist `ordner` ein echtes Verzeichnis direkt unter `wurzel` — kein Verweis, auch nach Aufloesen nicht hinaus? */
function echtesUnterverzeichnis(ordner, wurzel) {
  try {
    return lstatSync(ordner).isDirectory() && realpathSync(ordner) === join(realpathSync(wurzel), relative(wurzel, ordner));
  } catch {
    return false;
  }
}

/**
 * Entfernt jeden Verweis im Worktree, auf den das Kopieren von `quelle` nach `ziel` schreiben
 * wuerde (Issue #2916) — den Verweis selbst, nie sein Ziel. `quelle` liegt in der Hauptkopie und
 * bestimmt, welche Pfade das Kopieren beruehrt; ein Verweis des Pakets an einem dieser Pfade lenkte
 * es sonst hinaus.
 */
function verweiseRaeumen(quelle, ziel) {
  let art;
  try {
    art = lstatSync(ziel);
  } catch {
    return;
  }
  if (art.isSymbolicLink()) {
    rmSync(ziel, { force: true });
    return;
  }
  if (!art.isDirectory() || !lstatSync(quelle).isDirectory()) return;
  for (const name of readdirSync(quelle)) verweiseRaeumen(join(quelle, name), join(ziel, name));
}

/**
 * Die Merkdatei des Spiegels im Worktree (Issue #2504). Sie entsteht nur dort, nie in der
 * Hauptkopie, und liegt unter `.claude/`, ist also nicht versioniert.
 */
export const SPIEGEL_DATEI = ".claude/spiegel.json";

const inhaltsHash = (datei) => createHash("sha256").update(readFileSync(datei)).digest("hex");

/**
 * Haelt nach dem Spiegeln fest, welche versionierten Dateien unter `.claude/` der Spiegel
 * veraendert hat, mit dem SHA-256 ihres Inhalts (Issue #2504). Traegt die Hauptkopie eine
 * uncommittete Aenderung an `workflow.config.json`, `launch.json` oder `settings.json`, steht
 * sie sonst im Worktree als geaenderte Datei, und `gitReste()` hielte den Runner nach der
 * Runde hart an, obwohl die Sitzung sie nie angefasst hat. Gespiegelt bleibt sie bewusst
 * (Plan #2268, E13); `assume-unchanged` verbarg auch eine echte Aenderung der Sitzung.
 */
function spiegelMerken(pfad) {
  const res = gitIm(pfad, ["status", "--porcelain", "-z", "--untracked-files=no", "--", ".claude"]);
  if (res.status !== 0) return;
  const merk = {};
  for (const eintrag of res.stdout.split("\0")) {
    const datei = eintrag.slice(3);
    // Nur echte Dateien: An Stelle eines entfernten Verweises steht ein Verzeichnis (Issue #2916).
    if (eintrag.length < 4 || !istDatei(join(pfad, datei))) continue;
    merk[datei] = inhaltsHash(join(pfad, datei));
  }
  if (Object.keys(merk).length === 0) return;
  // Nie durch einen eingecheckten Verweis hindurch (Issue #2916): erst entfernen, dann exklusiv anlegen.
  const datei = join(pfad, SPIEGEL_DATEI);
  rmSync(datei, { force: true });
  writeFileSync(datei, JSON.stringify(merk, null, 2) + "\n", { encoding: "utf-8", flag: "wx" });
}

/**
 * Die Umleitung des lokalen Boards im Worktree (Issue #2788): `{ issuesDir }` mit dem absoluten
 * Pfad zum Board der Hauptkopie. Sie liegt neben der Config, ist aber nicht versioniert — so
 * bleibt die Config des Worktrees unveraendert, und ein Rebase auf einen weitergezogenen Stand
 * scheitert nicht an ihr (frueher, Issue #2777, stand die Umleitung in der Config selbst).
 * SYNC: derselbe Name steckt als BOARD_UMLEITUNG in kit/board/grundlagen.mjs, das sie liest.
 */
export const BOARD_UMLEITUNG_DATEI = ".claude/board-umleitung.json";

/**
 * Ob `zeile` aus `git status --porcelain` eine gespiegelte Datei nennt, deren Inhalt noch dem
 * gemerkten Hash entspricht (Issue #2504). Ein Pfad in Anfuehrungszeichen oder mit Umbenennung
 * passt nie und bleibt damit ein Rest.
 */
function nochGespiegelt(cwd, merk, zeile) {
  const datei = zeile.slice(3);
  if (!Object.hasOwn(merk, datei) || !existsSync(join(cwd, datei))) return false;
  return inhaltsHash(join(cwd, datei)) === merk[datei];
}

function spiegelLesen(cwd) {
  try {
    const merk = JSON.parse(readFileSync(join(cwd, SPIEGEL_DATEI), "utf-8"));
    return merk && typeof merk === "object" && !Array.isArray(merk) ? merk : {};
  } catch {
    return {};
  }
}

/**
 * Die Optionen, mit denen git keinen Hook startet (Issue #3272): Ein Worktree erbt `core.hooksPath`
 * der Hauptkopie, und bei einem relativen Pfad wie `.githooks` liegen die Hooks im ausgecheckten
 * Stand. SYNC: OHNE_HOOKS in kit/night/kartenpruefung.mjs.
 */
export const GIT_OHNE_HOOKS = Object.freeze(["-c", "core.hooksPath=/dev/null"]);

/**
 * Wechselt den Worktree `pfad` ohne Hooks auf `ref` und spiegelt danach `.claude/` der Hauptkopie
 * hinein (Issue #3272): der zweite Teil einer Arbeitskopie, deren Installation auf einem
 * vertrauenswuerdigen Stand lief. Der Wechsel erzwingt den Stand (`--force`) wie in
 * `paketKopieAnlegen`. Scheitert er, wirft die Funktion; den Worktree raeumt der Aufrufer ab.
 */
export function standWechselnOhneHooks(pfad, repoRoot, ref) {
  const res = gitIm(pfad, [...GIT_OHNE_HOOKS, "checkout", "--quiet", "--force", "--detach", ref]);
  if (res.status !== 0) throw new Error(t("paketstandWechselRot", { ref, meldung: (res.stderr || res.stdout || "").trim() }));
  claudeSpiegeln(repoRoot, pfad);
}

/**
 * Legt den Worktree einer Kette an und liefert seinen Pfad.
 *
 * Scheitert `git worktree add`, wirft die Funktion mit der git-Meldung; ob daraus ein
 * `abgebrochen` wird, entscheidet der Aufrufer — ein stiller Rueckfall auf die Hauptkopie
 * hiesse, dass die Kette manchmal neben der Umsetzung im selben Baum liefe.
 *
 * `ref` ist der Stand, auf dem der Worktree aufsetzt (Issue #929). Die Kette und der
 * Prueflauf nehmen den Vorgabewert `HEAD` — sie messen die Arbeit dieser Maschine. Die
 * Release-Skills setzen ihn ausdruecklich: `/merge-production` auf `origin/<mainBranch>`,
 * weil veroeffentlicht wird, was gepusht ist. Immer `--detach`: Ein Branch, der in der
 * Hauptkopie ausgecheckt ist, liesse sich in einem zweiten Worktree gar nicht auschecken.
 *
 * `spiegeln: false` laesst `.claude/` ungespiegelt: Der Worktree ist dann ein frischer
 * Checkout mit nur versionierten Dateien, wie ihn die Pruefung der Push-Stufe braucht
 * (Plan #1035).
 *
 * Der Pfad ist der realpath (Issue #1372): Ueber den macOS-Symlink des Temp-Verzeichnisses
 * scheitert `npm ci --prefix <pfad>`.
 *
 * `hooks: false` (Issue #3272) legt den Worktree ohne Hooks an: `git worktree add` startet sonst
 * `post-checkout`, und bei relativem `core.hooksPath` liegt dieser Hook im ausgecheckten Stand
 * selbst. Wer einen Stand auscheckt, dem er nicht vertraut, setzt es.
 */
export function worktreeAnlegen({ repoRoot, issueId = null, stempel, praefix = "kette", ref = "HEAD", spiegeln = true, hooks = true }) {
  // Ohne Kartennummer bleibt das Segment ganz weg (Plan #904, E11): Der Prueflauf legt
  // EINEN Worktree je Lauf an, und ein leeres Segment behauptete eine fehlende Nummer.
  const nummer = issueId === null ? "" : `${issueId}-`;
  const pfad = join(wurzelFuer(repoRoot, praefix), `${worktreePraefix(repoRoot, praefix)}${nummer}${stempel}`);
  // Der Halter steht vor dem Ordner: Ein zweiter Start dazwischen saehe sonst einen Ordner
  // ohne Halter und raeumte ihn als verwaist ab (Plan #1113, E1).
  writeFileSync(halterPfad(pfad), JSON.stringify({ host: hostname(), pid: process.pid, seit: abh.jetzt().toISOString() }) + "\n", "utf-8");
  const res = gitIm(repoRoot, [...(hooks ? [] : GIT_OHNE_HOOKS), "worktree", "add", "--detach", pfad, ref]);
  if (res.status !== 0) {
    rmSync(halterPfad(pfad), { force: true });
    throw new Error(t("worktreeAddFehlgeschlagen", { meldung: (res.stderr || res.stdout || "").trim() }));
  }
  if (!spiegeln) return pfad;
  try {
    claudeSpiegeln(repoRoot, pfad);
  } catch (err) {
    worktreeEntfernen(pfad, repoRoot);
    throw err;
  }
  return pfad;
}

/**
 * Das Installationskommando der Hauptkopie — der Weg zu den Abhaengigkeiten (Issue #964).
 *
 * Gelesen wird NUR die geteilte `workflow.config.json`: Das Feld gilt teamweit, genau wie
 * `formatFixCommand`, und eine persoenliche Datei darf es nicht abweichend setzen. Keine
 * oder unlesbare Config ist ein normaler Zustand und heisst "nichts tun" — dieselbe Regel
 * wie in `configVonPlatte`.
 */
export function installKommando(repoRoot) {
  try {
    const { config: cfg } = normalisiereConfig(JSON.parse(readFileSync(join(repoRoot, ".claude", "workflow.config.json"), "utf-8")));
    return (cfg.installCommand || "").trim();
  } catch {
    return "";
  }
}

/**
 * Was ein Installationskommando von der Umgebung braucht (Issue #2869): Suchpfad, Benutzer und
 * Heimatverzeichnis (dort liegen Cache und `.npmrc`), Sprache, Temp-Verzeichnis, die
 * Systemvariablen von Windows, Proxy und Zertifikate. Alles andere — Board- und Git-Token,
 * Modell-Schluessel, `npm_config_*` aus dem Runner — bleibt draussen. Gross- und Kleinschreibung
 * zaehlen nicht, wie unter Windows; die Namen stehen gross.
 */
const INSTALL_UMGEBUNG = new Set([
  "PATH", "PATHEXT", "HOME", "USER", "USERNAME", "LOGNAME", "SHELL", "LANG", "LANGUAGE", "TZ", "TERM",
  "TMPDIR", "TMP", "TEMP", "XDG_CACHE_HOME", "XDG_CONFIG_HOME", "XDG_DATA_HOME",
  "SYSTEMROOT", "SYSTEMDRIVE", "WINDIR", "COMSPEC", "OS", "USERPROFILE", "HOMEDRIVE", "HOMEPATH",
  "APPDATA", "LOCALAPPDATA", "PROGRAMDATA", "PROGRAMFILES", "PROGRAMFILES(X86)", "PROGRAMW6432",
  "COMMONPROGRAMFILES", "COMMONPROGRAMFILES(X86)", "NUMBER_OF_PROCESSORS", "PROCESSOR_ARCHITECTURE",
  "HTTP_PROXY", "HTTPS_PROXY", "NO_PROXY", "NODE_EXTRA_CA_CERTS", "SSL_CERT_FILE", "SSL_CERT_DIR",
]);

/** Gehoert die Variable `name` zur Umgebung eines Installationskommandos? `LC_*` zaehlt mit. */
function installVariable(name) {
  const gross = name.toUpperCase();
  return INSTALL_UMGEBUNG.has(gross) || gross.startsWith("LC_");
}

/**
 * Die eingeschraenkte Umgebung fuer ein Installationskommando auf noch nicht uebernommenem
 * Paketcode (Issue #2869). Der Runner laeuft ausserhalb der Sitzungssandbox; ein `preinstall`
 * im Paketstand oder das Installationsskript einer eingebundenen Abhaengigkeit liefe sonst mit
 * seinen Rechten und laese seine Umgebung.
 *
 * Zwei Riegel: Nur die Variablen aus `INSTALL_UMGEBUNG` gehen mit, und die Installationsskripte
 * sind abgeschaltet — fuer npm und pnpm ueber `npm_config_ignore_scripts`, fuer Yarn ab Version 2
 * ueber `YARN_ENABLE_SCRIPTS`. Ein Skript, das das Projekt braucht, gibt es ausdruecklich frei,
 * indem es im `installCommand` der Hauptkopie steht, etwa `npm ci && npm rebuild --ignore-scripts=false <paket>`:
 * Ein Schalter auf der Kommandozeile geht der Umgebung vor.
 */
export function installUmgebung(env = process.env) {
  const erlaubt = Object.fromEntries(Object.entries(env).filter(([name, wert]) => wert !== undefined && installVariable(name)));
  return { ...erlaubt, npm_config_ignore_scripts: "true", YARN_ENABLE_SCRIPTS: "false" };
}

/**
 * Der Name der Lauf-Marke in der Umgebung eines Installationskommandos (Issue #2917). Jeder
 * Prozess, den das Kommando startet, erbt sie — auch einer, der sich mit `detached: true` in eine
 * eigene Gruppe und Sitzung abspaltet, und ein Daemon, dessen Zwischenprozess sofort endet.
 */
const INSTALL_MARKE = "KIT_INSTALL_LAUF";

/**
 * Liest die Ausgabe von `ps -A -E -ww -o pid=,ppid=,pgid=,command=` (Issue #2917): je Zeile PID,
 * Elternprozess, Gruppe und der Rest — Befehl samt Umgebung. Zeilen in anderer Form zaehlen nicht.
 */
export function psZeilenLesen(text) {
  const liste = [];
  for (const zeile of text.split("\n")) {
    const treffer = /^\s*(\d+)\s+(\d+)\s+(\d+)\s(.*)$/.exec(zeile);
    if (treffer) liste.push({ pid: Number(treffer[1]), ppid: Number(treffer[2]), pgid: Number(treffer[3]), umgebung: treffer[4] });
  }
  return liste;
}

/** Ein Prozess aus `/proc/<pid>`, `null`, wenn er schon fort ist. */
function procProzess(pid) {
  let stat;
  try {
    stat = readFileSync(`/proc/${pid}/stat`, "utf-8");
  } catch {
    return null;
  }
  // Nach dem Befehlsnamen in Klammern: Zustand, Elternprozess, Gruppe.
  const felder = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
  let umgebung = "";
  try {
    umgebung = readFileSync(`/proc/${pid}/environ`, "latin1");
  } catch {
    // Die Umgebung eines fremden Prozesses ist nicht lesbar; er traegt dann keine Marke.
  }
  return { pid: Number(pid), ppid: Number(felder[1]), pgid: Number(felder[2]), umgebung };
}

/**
 * Die Prozesstabelle mit Umgebung (Issue #2917): unter Linux aus `/proc`, sonst aus `ps`. Ist sie
 * nicht lesbar — Windows, `ps` gesperrt wie in der Sandbox einer Sitzung —, `null`.
 */
function prozessTabelle() {
  if (process.platform === "win32") return null;
  if (process.platform === "linux" && existsSync("/proc/self/stat")) {
    return readdirSync("/proc").filter((name) => /^\d+$/.test(name)).map(procProzess).filter(Boolean);
  }
  const res = spawnSync("ps", ["-A", "-E", "-ww", "-o", "pid=,ppid=,pgid=,command="], { encoding: "utf-8", maxBuffer: 64 * 1024 * 1024 });
  if (res.status !== 0 || !res.stdout) return null;
  return psZeilenLesen(res.stdout);
}

/**
 * Die Prozesse einer Installation in `tabelle` (Issue #2917): solange ihre `wurzel` lebt, die Wurzel
 * und ihre Gruppe, dazu jeder Prozess mit der Lauf-Marke `marke` in der Umgebung — und von allen
 * diesen jeder Nachkomme ueber die Elternkette, auch einer mit eigener Gruppe oder geleerter
 * Umgebung. `selbst`, der Runner, ist nie dabei.
 */
export function installZiele(tabelle, { wurzel, marke, selbst = process.pid }) {
  const kennung = `${INSTALL_MARKE}=${marke}`;
  const ziele = new Set();
  for (const p of tabelle) {
    const inGruppe = wurzel !== null && (p.pid === wurzel || p.pgid === wurzel);
    if (inGruppe || p.umgebung.includes(kennung)) ziele.add(p.pid);
  }
  let gewachsen = true;
  while (gewachsen) {
    gewachsen = false;
    for (const p of tabelle) {
      if (ziele.has(p.pid) || !ziele.has(p.ppid)) continue;
      ziele.add(p.pid);
      gewachsen = true;
    }
  }
  ziele.delete(selbst);
  return ziele;
}

function signalSenden(pid, signal) {
  try {
    abh.kill(pid, signal);
  } catch {
    // Der Prozess ist schon fort.
  }
}

/** Hoechstens so viele Lesungen der Tabelle, bis keine neuen Prozesse mehr auftauchen. */
const BEREINIGUNG_RUNDEN = 20;

/**
 * Beendet jeden Prozess einer Installation unter POSIX, synchron (Issue #2917). Bis dahin traf
 * `SIGKILL` nur die Gruppe des Kommandos; ein mit `detached: true` abgespaltener Enkel hat eine
 * eigene und lief mit den Rechten des Runners weiter. Jetzt haelt die Bereinigung zuerst jeden
 * Prozess aus `installZiele` mit `SIGSTOP` an und liest die Tabelle erneut, bis keiner mehr
 * dazukommt — ein angehaltener Prozess startet nichts mehr, und seine Kinder bleiben ueber die
 * Elternkette auffindbar. Erst dann beendet `SIGKILL` alle. Ohne lesbare Tabelle bleibt es beim
 * Signal an die Gruppe.
 */
export function installMengeBeenden(wurzel, marke, { wurzelLebt = true, selbst = process.pid } = {}) {
  const gestoppt = new Set();
  for (let runde = 0; runde < BEREINIGUNG_RUNDEN; runde++) {
    const tabelle = abh.prozesse();
    if (!tabelle) break;
    const neu = [...installZiele(tabelle, { wurzel: wurzelLebt ? wurzel : null, marke, selbst })].filter((pid) => !gestoppt.has(pid));
    if (neu.length === 0) break;
    for (const pid of neu) {
      signalSenden(pid, "SIGSTOP");
      gestoppt.add(pid);
    }
  }
  if (wurzelLebt) signalSenden(-wurzel, "SIGKILL");
  for (const pid of gestoppt) signalSenden(pid, "SIGKILL");
}

/**
 * Beendet den Prozessbaum eines Installationskommandos (Issue #2870, #2917). Unter POSIX laeuft das
 * Kommando in einer eigenen Prozessgruppe; `installMengeBeenden` trifft die Gruppe und jeden
 * Prozess, der sich daraus abgespalten hat — ein Skript kann `SIGTERM` abfangen, `SIGKILL` nicht.
 * Unter Windows beendet `taskkill /T` den Baum.
 */
function installBaumBeenden(pid, marke, wurzelLebt = true) {
  if (!pid) return;
  if (process.platform === "win32") {
    spawnSync("taskkill", ["/pid", String(pid), "/T", "/F"], { windowsHide: true });
    return;
  }
  installMengeBeenden(pid, marke, { wurzelLebt });
}

/**
 * Die Installationskommandos, die gerade laufen, je Wurzel-PID mit ihrer Lauf-Marke (Issue #2903,
 * #2917). Endet der Prozess vor ihrer Frist — der Runner bricht bei SIGINT/SIGTERM ueber
 * `laufAbbrechen` mit `process.exit` ab —, stirbt mit ihm der Timer, der sie an der Frist beendet
 * haette, und ihre Prozesse lebten weiter. Darum beendet ein `exit`-Handler jede noch
 * eingetragene Installation synchron; er wird beim ersten Kommando einmal gesetzt.
 */
const LAUFENDE_INSTALLATIONEN = new Map();
let ENDE_HANDLER_GESETZT = false;

/** Beendet jede noch laufende Installation samt aller ihrer Prozesse, synchron (Issue #2903, #2917). */
export function laufendeInstallationenBeenden() {
  for (const [pid, marke] of LAUFENDE_INSTALLATIONEN) installBaumBeenden(pid, marke);
  LAUFENDE_INSTALLATIONEN.clear();
}

/** Traegt eine laufende Installation ein und setzt beim ersten Mal den `exit`-Handler. */
function installationEintragen(pid, marke) {
  if (!pid) return;
  LAUFENDE_INSTALLATIONEN.set(pid, marke);
  if (ENDE_HANDLER_GESETZT) return;
  ENDE_HANDLER_GESETZT = true;
  process.on("exit", laufendeInstallationenBeenden);
}

/**
 * Faehrt ein Installationskommando, ohne den Prozess zu blockieren, und liefert
 * `{ status, signal, ausgabe, abgelaufen, fehler }` (Issue #2870). Bis dahin lief es per
 * `spawnSync` ohne Frist: Ein Skript, das nicht endet, hielt den Runner im Aufruf fest, und auch
 * die Timer der parallel laufenden Sitzungen — Zeitgrenze, Abbruch — reagierten nicht mehr.
 * Nach `fristMs` beendet die Funktion den ganzen Prozessbaum; die Ausgabe-Rohre schliesst sie
 * selbst, damit ein Enkel, der sie haelt, das Ende nicht aufschiebt. Die Frist stellt `abh.installUhr`
 * (Issue #3174); nach dem Ende des Kommandos bewirkt ihr Ablauf nichts mehr.
 *
 * Das Kommando traegt eine eigene Lauf-Marke in der Umgebung (Issue #2917), an der die Bereinigung
 * auch abgespaltene Prozesse findet. Mit `restBeenden` endet nach einem regulaeren Ende jeder
 * Prozess, der die Installation ueberlebt hat — ein Daemon aus einem freigegebenen Skript liefe
 * sonst mit den Rechten des Runners weiter.
 */
function installLaufen(kommando, cwd, env, fristMs, { restBeenden = false } = {}) {
  return new Promise((resolve) => {
    const posix = process.platform !== "win32";
    const marke = randomBytes(12).toString("hex");
    // PATH-Aufloesung bewusst, wie bei den uebrigen Config-Kommandos (S4036, Issue #183).
    const kind = spawn(kommando, { cwd, env: { ...env, [INSTALL_MARKE]: marke }, shell: true, detached: posix, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    installationEintragen(kind.pid, marke);
    let ausgabe = "";
    let abgelaufen = false;
    let fertig = false;
    for (const strom of [kind.stdout, kind.stderr]) {
      strom.setEncoding("utf-8");
      strom.on("data", (stueck) => { ausgabe += stueck; });  // eslint-disable-line no-loop-func -- beide Stroeme sammeln mit Absicht in dieselbe Ausgabe
      strom.on("error", () => {});
    }
    const ende = (status, signal, fehler = null) => {
      if (fertig) return;
      fertig = true;
      clearTimeout(uhr);
      LAUFENDE_INSTALLATIONEN.delete(kind.pid);
      if (restBeenden && !abgelaufen && posix) installBaumBeenden(kind.pid, marke, false);
      resolve({ status, signal, ausgabe, abgelaufen, fehler });
    };
    const uhr = abh.installUhr(() => {
      if (fertig) return;
      abgelaufen = true;
      installBaumBeenden(kind.pid, marke);
      kind.stdout.destroy();
      kind.stderr.destroy();
      if (kind.exitCode !== null || kind.signalCode !== null) ende(kind.exitCode, kind.signalCode);
    }, fristMs);
    kind.on("error", (err) => ende(null, null, err));
    kind.on("exit", (status, signal) => { if (abgelaufen) ende(status, signal); });
    kind.on("close", (status, signal) => ende(status, signal));
  });
}

/** Der Grund eines roten Installationslaufs fuer die Meldung. */
function installGrund(res, fristMs) {
  if (res.abgelaufen) return t("installFrist", { sekunden: String(fristMs / 1000) });
  if (res.fehler) return res.fehler.message;
  return res.status === null ? t("installSignal", { signal: res.signal }) : t("installExitCode", { status: res.status });
}

/**
 * Stellt die Abhaengigkeiten IM Worktree her (Issue #964, #2868) und liefert das gelaufene
 * Kommando, ohne `installCommand` `null`.
 *
 * Ein frischer Worktree traegt nur Versioniertes plus das gespiegelte `.claude/` — weder
 * `node_modules` noch `.venv` oder `vendor/`. Am 2026-09-27 brach darum in einem Worktree ein
 * Test nach 43 ms mit ERR_MODULE_NOT_FOUND ab und die Messung war still zu niedrig; am
 * 2026-11-29 war aus demselben Grund die Abschlusspruefung in der Paket-Arbeitskopie des
 * Runners rot. Der Schaden ist nicht der rote Lauf, sondern der falsche Messwert. Genutzt wird
 * der Schritt von `worktree.mjs anlegen` und vom Runner fuer jede Paket-Arbeitskopie.
 *
 * Das Kommando kommt aus der Config und braucht deshalb die Shell der Plattform — derselbe
 * Weg, den der Runner fuer `buildChecks` und `formatFixCommand` nimmt (Issue #199). Seine
 * Ausgabe geht auf stdout: Sie ist bei einem Fehlschlag die Diagnose, und `worktree.mjs`
 * schreibt seine JSON-Zeile erst danach. Wer auf stdout allein JSON ausgibt, nimmt sie mit
 * `{ ausgabeAufStderr: true }` auf stderr (Issue #3834).
 *
 * Ein roter Lauf laesst keinen halbfertigen Worktree zurueck — genau aus dem entstand der
 * stille Fehlmesswert. Der Fehler nennt Kommando und Exitcode.
 *
 * `{ eingeschraenkt: true }` (Issue #2869) gilt fuer die Paket-Arbeitskopie des Runners: Dort
 * liegt noch nicht uebernommener Paketcode, und das Kommando laeuft ausserhalb der
 * Sitzungssandbox. Es bekommt dann nur die Umgebung aus `installUmgebung` — ohne Geheimnisse
 * des Runners, mit abgeschalteten Installationsskripten —, und kein Prozess der Installation
 * ueberlebt ihr Ende (Issue #2917).
 *
 * Asynchron und mit Frist (Issue #2870): Das Kommando blockiert den Prozess nicht, und nach
 * `INSTALL_FRIST_MS` endet es samt allen Prozessen, die es gestartet hat — wie ein roter Lauf.
 */
export async function installiereIn(pfad, repoRoot, configWurzel = repoRoot, { eingeschraenkt = false, ausgabeAufStderr = false } = {}) {
  const kommando = installKommando(configWurzel);
  if (!kommando) return null;

  const env = eingeschraenkt ? installUmgebung() : process.env;
  const fristMs = abh.installFrist();
  const res = await installLaufen(kommando, pfad, env, fristMs, { restBeenden: eingeschraenkt });
  const { ausgabe } = res;
  if (ausgabe.trim() !== "") (ausgabeAufStderr ? process.stderr : process.stdout).write(ausgabe.endsWith("\n") ? ausgabe : `${ausgabe}\n`);
  if (res.status === 0 && !res.abgelaufen) return kommando;

  worktreeEntfernen(pfad, repoRoot);
  throw new Error(t("installRot", { kommando, code: installGrund(res, fristMs) }));
}

/**
 * Die Dateien, mit denen ein Paket seine npm-Abhaengigkeiten festlegt (Issue #2921): Manifest und
 * Sperrdateien von npm, pnpm und Yarn. Keine davon ist ausfuehrbar; die Skripte der `package.json`
 * behandelt `manifestOhnePaketSkripte`. Andere Oekosysteme fehlen bewusst: Bei pip (`setup.py`,
 * Build-Backend), Bundler (`Gemfile`) oder Gradle fuehrt schon das Lesen der Abhaengigkeiten Code
 * des Pakets aus, und ein `.npmrc` oder `.yarnrc.yml` des Pakets koennte Skripte freischalten oder
 * eine Yarn-Datei aus dem Paket starten.
 */
const NPM_ABHAENGIGKEITSDATEIEN = new Set(["package.json", "package-lock.json", "npm-shrinkwrap.json", "yarn.lock", "pnpm-lock.yaml"]);

/** Ein Eintrag aus `git diff --raw -z`: neuer Modus und Pfad; `null` fuer jeden anderen Teil der Ausgabe. */
function rohEintraege(ausgabe) {
  const teile = ausgabe.split("\0");
  const liste = [];
  for (let i = 0; i + 1 < teile.length; i += 2) {
    const kopf = /^:\d+ (\d+) \S+ \S+ \S+$/.exec(teile[i]);
    if (kopf) liste.push({ modus: kopf[1], pfad: teile[i + 1] });
  }
  return liste;
}

/**
 * Das Verzeichnis fuer `rel` im Baum `wurzel`, angelegt, wo es fehlt — `null`, wenn ein Teil des
 * Wegs ein Verweis oder kein Verzeichnis ist: Geschrieben wird nur innerhalb des Baums.
 */
function ordnerImBaum(wurzel, rel) {
  let ordner = wurzel;
  for (const teil of dirname(rel).split("/").filter((t) => t && t !== ".")) {
    ordner = join(ordner, teil);
    if (!vorhanden(ordner)) mkdirSync(ordner);
    else if (!echtesUnterverzeichnis(ordner, wurzel)) return null;
  }
  return ordner;
}

/**
 * Die `package.json` des Pakets mit den Skripten des uebernommenen Stands an derselben Stelle
 * (Issue #2921): Abhaengigkeiten und uebrige Felder kommen aus dem Paket, `scripts` nicht — ein
 * Lebenszyklus-Skript, das das Projekt mit `--ignore-scripts=false` freigibt, bleibt so das des
 * uebernommenen Stands. Ohne `package.json` dort (`vertrautText` ist `null`) hat das Manifest keine
 * Skripte. Ist der Text des Pakets kein JSON, bleibt er, wie er ist: npm liest ihn dann nicht und
 * fuehrt nichts daraus aus.
 */
function manifestOhnePaketSkripte(paketText, vertrautText) {
  let manifest;
  try {
    manifest = JSON.parse(paketText);
  } catch {
    return paketText;
  }
  if (!manifest || typeof manifest !== "object" || Array.isArray(manifest)) return paketText;
  let skripte;
  try {
    if (vertrautText !== null) skripte = JSON.parse(vertrautText)?.scripts;
  } catch {
    skripte = undefined;
  }
  const { scripts: _paketSkripte, ...rest } = manifest;
  return `${JSON.stringify(skripte === undefined ? rest : { ...rest, scripts: skripte }, null, 2)}\n`;
}

/**
 * Legt die npm-Abhaengigkeitsdateien des Pakets (`ref`) in den Baum `pfad`, der auf `vertrauensstand`
 * steht (Issue #2921), und liefert ihre Pfade. Die Installation danach stellt so die Abhaengigkeiten
 * des Paketstands her, waehrend jede Datei, die sie ausfuehrt — ein Skript im `installCommand`, ein
 * Installationsskript —, weiter aus dem uebernommenen Stand stammt (#2906). Was das Paket loescht,
 * entfaellt; ein Verweis oder ein Eintrag ausserhalb einer regulaeren Datei wird nicht uebernommen.
 * Der anschliessende Wechsel mit `--force` stellt jede dieser Dateien wieder auf den Paketstand.
 */
export function abhaengigkeitenDesPakets(pfad, vertrauensstand, ref) {
  const res = gitIm(pfad, ["diff", "--raw", "-z", "--no-renames", "--no-abbrev", vertrauensstand, ref]);
  if (res.status !== 0) throw new Error(t("paketAbhaengigkeitenRot", { ref, meldung: (res.stderr || res.stdout || "").trim() }));
  return rohEintraege(res.stdout ?? "")
    .filter(({ pfad: rel }) => NPM_ABHAENGIGKEITSDATEIEN.has(basename(rel)))
    .filter((eintrag) => paketDateiLegen(pfad, ref, eintrag))
    .map(({ pfad: rel }) => rel);
}

/**
 * Legt eine Abhaengigkeitsdatei des Pakets in den Baum `pfad` (Issue #2921): geloescht, wenn das
 * Paket sie loescht (Modus `000000`), sonst sein Inhalt — eine `package.json` ohne seine Skripte.
 * Liefert `false`, wenn sie ausgelassen ist: ein Verweis auf dem Weg oder am Ziel, ein Eintrag des
 * Pakets, der keine regulaere Datei ist.
 */
function paketDateiLegen(pfad, ref, { modus, pfad: rel }) {
  const ordner = ordnerImBaum(pfad, rel);
  if (ordner === null) return false;
  const ziel = join(ordner, basename(rel));
  if (vorhanden(ziel) && !istDatei(ziel)) return false;
  if (modus === "000000") {
    rmSync(ziel, { force: true });
    return true;
  }
  if (modus !== "100644" && modus !== "100755") return false;
  const blob = gitIm(pfad, ["show", `${ref}:${rel}`]);
  if (blob.status !== 0) throw new Error(t("paketAbhaengigkeitenRot", { ref, meldung: (blob.stderr || "").trim() }));
  if (basename(rel) !== "package.json") {
    writeFileSync(ziel, blob.stdout);
    return true;
  }
  const vertraut = istDatei(ziel) ? readFileSync(ziel, "utf-8") : null;
  writeFileSync(ziel, manifestOhnePaketSkripte(blob.stdout, vertraut));
  return true;
}

/**
 * Die Arbeitskopie eines Pakets auf `ref`, ihre Abhaengigkeiten installiert auf `vertrauensstand`
 * (Issue #2906). Liefert den Pfad.
 *
 * Die eingeschraenkte Umgebung aus #2869 haelt Geheimnisse fern und schaltet Installationsskripte
 * ab, aber das Kommando selbst laeuft weiter ausserhalb der Sitzungssandbox: Ein `installCommand`
 * wie `node scripts/install.mjs` oder ein mit `--ignore-scripts=false` freigegebenes Skript fuehrt
 * aus, was im Arbeitsbaum liegt. Beim Nachholen ist das noch nicht uebernommener Paketcode. Darum
 * entsteht die Arbeitskopie zuerst auf dem uebernommenen Stand, das Kommando laeuft dort, und erst
 * danach wechselt sie auf `ref` — Paketcode fuehrt der Runner so nie aus. Der Wechsel erzwingt den
 * Paketstand (`--force`): Eine Datei, die die Installation versioniert geaendert hat (etwa eine
 * Sperrdatei), gehoert dem uebernommenen Stand, nicht dem Paket. Gespiegelt wird `.claude/` erst
 * nach dem Wechsel, damit der Spiegel der Hauptkopie ueber dem Paketstand liegt wie zuvor.
 *
 * Die Abhaengigkeiten des Paketstands (Issue #2921): Bis dahin blieben nach dem Wechsel die des
 * uebernommenen Stands stehen, und eine Abhaengigkeit, die das Paket ergaenzt, fehlte der
 * Abschlusspruefung — ein korrektes Paket wurde zurueckgestellt. Darum liegen vor der Installation
 * die Abhaengigkeitsdateien des Pakets im uebernommenen Baum (`abhaengigkeitenDesPakets`), ohne die
 * Skripte seiner `package.json`. Ausgefuehrt wird weiter nur, was dem uebernommenen Stand gehoert.
 *
 * Ohne eigenen `vertrauensstand` ist `ref` selbst der uebernommene Stand (ein neues Paket auf dem
 * gemeinsamen Stand): dann wie bisher anlegen, spiegeln, installieren. Scheitert Installation oder
 * Wechsel, ist die Arbeitskopie wieder abgebaut und der Fehler nennt den Grund.
 */
export async function paketKopieAnlegen({ repoRoot, issueId, stempel, praefix = "paket", ref, vertrauensstand = ref }) {
  const fremd = vertrauensstand !== ref;
  const pfad = worktreeAnlegen({ repoRoot, issueId, stempel, praefix, ref: vertrauensstand, spiegeln: !fremd });
  if (fremd) {
    try {
      abhaengigkeitenDesPakets(pfad, vertrauensstand, ref);
    } catch (err) {
      worktreeEntfernen(pfad, repoRoot);
      throw err;
    }
  }
  await installiereIn(pfad, repoRoot, repoRoot, { eingeschraenkt: true });
  if (!fremd) return pfad;
  const res = gitIm(pfad, ["checkout", "--quiet", "--force", "--detach", ref]);
  if (res.status !== 0) {
    worktreeEntfernen(pfad, repoRoot);
    throw new Error(t("paketstandWechselRot", { ref, meldung: (res.stderr || res.stdout || "").trim() }));
  }
  try {
    claudeSpiegeln(repoRoot, pfad);
  } catch (err) {
    worktreeEntfernen(pfad, repoRoot);
    throw err;
  }
  return pfad;
}

/**
 * Das Temp-Verzeichnis als realpath (Issue #1372). Auf macOS fuehrt `tmpdir()` ueber den
 * Symlink `/var` bzw. `/tmp`, und `npm ci --prefix <pfad>` scheitert an einem solchen Pfad
 * mit „Missing: … from lock file“. Ueber den realpath laeuft es durch.
 */
function tempWurzel() {
  return realpathSync(tmpdir());
}

/**
 * Die Praefixe am festen Ort: der Arbeitsbereich zum Veroeffentlichen (Plan #2579, E5) und die
 * Messkopie der Fundmessung, deren Sitzung das Temp-Verzeichnis beschreiben darf und darum den
 * Worktree eines anderen Tests dort erreichte (Issue #3273).
 */
const FESTER_ORT_PRAEFIXE = new Set(["release", "vorbereitung", "fundmessung"]);

/**
 * Der Ordner, unter dem ein Worktree mit `praefix` liegt (Issue #2683, Plan #2579, E4, E5).
 *
 * Der Arbeitsbereich zum Veroeffentlichen (`release`, `vorbereitung`) liegt an einem festen Ort
 * ausserhalb des Projekts: `~/.cache/claude-workflow-kit/worktrees/<basename des Repos>-<kennung>/`,
 * unabhaengig von `XDG_CACHE_HOME` und `TMPDIR`. Im Temp-Verzeichnis darf eine Sitzung mit
 * Sandbox nicht schreiben (dort ist es `/tmp/claude-<uid>`, ausserhalb `/var/folders/…`), und
 * der Ort muss mit und ohne Sandbox derselbe sein. Nur Tests lenken ihn mit
 * `KIT_ARBEITSBEREICHE` um, wie `KIT_PROJEKTLISTE` in kit/board/projektliste.mjs.
 *
 * Die Kennung sind die ersten 12 Hex-Zeichen von SHA-256 ueber den kanonischen Pfad des Repos
 * (Issue #2756): Ohne sie teilten `/kunde-a/app` und `/kunde-b/app` denselben Ordner samt
 * Aufraeumpraefix, und das Aufraeumen des einen loeschte den Worktree des anderen. Die Rechnung
 * steht in board/fester-ort.mjs, damit der Installer denselben Ordner in die Schreibliste der
 * Sandbox eintraegt (Issue #2940).
 *
 * Alle uebrigen Praefixe bleiben im Temp-Verzeichnis. Der Ordner wird angelegt und als
 * realpath geliefert (Issue #1372).
 */
export function wurzelFuer(repoRoot, praefix = "kette", env = process.env) {
  if (!FESTER_ORT_PRAEFIXE.has(praefix)) return tempWurzel();
  const ordner = festerOrtFuer(repoRoot, env);
  mkdirSync(ordner, { recursive: true });
  return realpathSync(ordner);
}

/**
 * Der feste Ort vor Issue #2756, `<basis>/<basename des Repos>/`, den gleichnamige Projekte
 * teilten — nur noch zum Aufraeumen alter Reste, als realpath; `null`, wenn es ihn nicht gibt.
 */
function alterFesterOrt(repoRoot, env = process.env) {
  const ordner = join(festeBasis(env), basename(resolve(repoRoot)));
  return existsSync(ordner) ? echterPfad(ordner) : null;
}

/** Das gemeinsame Git-Verzeichnis eines Repos oder Worktrees als realpath, sonst `null`. */
function gemeinsamesGitVerzeichnis(cwd) {
  const res = gitIm(cwd, ["rev-parse", "--git-common-dir"]);
  if (res.status !== 0 || typeof res.stdout !== "string" || !res.stdout.trim()) return null;
  return echterPfad(resolve(cwd, res.stdout.trim()));
}

/**
 * Gehoert der Ordner `pfad` als Worktree zum Repo, dessen gemeinsames Git-Verzeichnis
 * `gemeinsam()` liefert (Issue #2756)? Gelesen wird die Datei `.git` im Ordner, ohne git darin zu
 * starten: Ihre Zeile `gitdir: <gemeinsam>/worktrees/<name>` nennt das Repo. Ein Ordner ganz ohne
 * `.git` ist kein Worktree irgendeines Repos, sondern ein Rest, und darf weg. Ein Ordner, dessen
 * `.git` auf ein anderes Repo zeigt oder sich nicht lesen laesst, ist fremd und bleibt stehen.
 * `gemeinsam` wird erst gefragt, wenn ein Ordner eine `.git` traegt.
 */
function gehoertZumRepo(pfad, gemeinsam) {
  const datei = join(pfad, ".git");
  if (!existsSync(datei)) return true;
  const eigenes = gemeinsam();
  if (eigenes === null) return false;
  let inhalt;
  try {
    inhalt = readFileSync(datei, "utf-8");
  } catch {
    return false;
  }
  const zeile = inhalt.split(/\r?\n/).find((z) => z.startsWith("gitdir:"));
  const gitdir = zeile?.slice("gitdir:".length).trim();
  if (!gitdir) return false;
  return echterPfad(dirname(dirname(resolve(pfad, gitdir)))) === eigenes;
}

/** `pfad` aufgeloest, wenn es ihn gibt, sonst nur normalisiert. */
function echterPfad(pfad) {
  try {
    return realpathSync(pfad);
  } catch {
    return resolve(pfad);
  }
}

/**
 * Liegt das Arbeitsverzeichnis des Prozesses innerhalb von `pfad` (Issue #955)?
 *
 * Ueber aufgeloeste, normalisierte Pfade — nicht ueber einen Zeichenkettenvergleich, der
 * `…/release-abc` fuer einen Teil von `…/release-a` hielte. Laesst sich eine der beiden
 * Seiten nicht aufloesen, lautet die Antwort nein: Dann ist kein Wechsel begruendet.
 */
function cwdLiegtIn(pfad) {
  let ziel, cwd;
  try {
    ziel = realpathSync(pfad);
    cwd = realpathSync(process.cwd());
  } catch {
    return false;
  }
  const rel = relative(ziel, cwd);
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
}

/**
 * Kopiert die Laufordner der abgelegten Ausgaben aus dem Worktree in die Hauptkopie (Issue
 * #2389, Plan #2386, A3, A4): Der Bericht nennt ihren Pfad, und nach dem Abbau gaebe es ihn
 * sonst nicht mehr. Eine Datei der Hauptkopie wird nicht ueberschrieben. Scheitert das
 * Kopieren, bleibt es bei einer Zeile: Die Ablage ist eine Auskunft, der Abbau geht weiter.
 */
function ausgabenZurueck(pfad, repoRoot, melden) {
  laufspurenZurueck(pfad, repoRoot, melden);
  const quelle = join(pfad, ".claude", "checks-protokolle");
  const ziel = join(repoRoot, ".claude", "checks-protokolle");
  if (!existsSync(quelle)) return;
  try {
    for (const eintrag of readdirSync(quelle, { withFileTypes: true })) {
      if (eintrag.isDirectory()) cpSync(join(quelle, eintrag.name), join(ziel, eintrag.name), { recursive: true, force: false });
    }
  } catch (e) {
    melden(t("ausgabenNichtZurueck", { ziel, fehler: e.message }));
  }
}

/**
 * Die Dateien unter `.claude/` eines Worktrees, die die Spuren eines Laufs tragen (Issue #2664,
 * Plan #2658, E5): Ergebnisstand und Protokoll `night-run-*`, Journal und Puls unter `lauf/`,
 * die Sitzungsprotokolle unter `protokolle/<lauf>/`. Relativ zum Repo, mit `/`. `taktgeber.*`
 * gehoert nicht dazu: Den Taktgeber gibt es nur in der Hauptkopie (E1), seine Dateien im
 * Worktree sind ein gespiegelter, veralteter Stand.
 */
function laufspuren(pfad) {
  const claude = join(pfad, ".claude");
  const spuren = [];
  const sammeln = (rel) => {
    let eintraege;
    try {
      eintraege = readdirSync(join(claude, ...rel.split("/")), { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of eintraege) {
      if (e.isDirectory()) sammeln(`${rel}/${e.name}`);
      else if (e.isFile()) spuren.push(`.claude/${rel}/${e.name}`);
    }
  };
  if (existsSync(claude)) {
    for (const e of readdirSync(claude, { withFileTypes: true })) {
      if (e.isFile() && e.name.startsWith("night-run-")) spuren.push(`.claude/${e.name}`);
    }
  }
  // SYNC: `lauf` ist LAUF_ORDNER in kit/night/laufstand.mjs, `protokolle` der Ordner der Sitzungsprotokolle.
  sammeln("lauf");
  sammeln("protokolle");
  return spuren.sort(vergleicheText);
}

/**
 * Holt die Spuren eines Laufs aus dem Worktree in die Hauptkopie (Issue #2664, Plan #2658, E5):
 * je Datei, und nur, was dort fehlt. Eine Datei, die die Hauptkopie schon traegt, bleibt
 * unveraendert; weicht die Fassung des Worktrees ab, nennt die Meldung sie als uebersprungen —
 * eine gleiche ist der Spiegel selbst und keine Spur, die verloren ginge. Jede gerettete Datei
 * steht in der Meldung. Scheitert eine Datei, bleibt es bei einer Zeile, der Abbau geht weiter.
 */
function laufspurenZurueck(pfad, repoRoot, melden) {
  const gerettet = [];
  const uebersprungen = [];
  for (const rel of laufspuren(pfad)) {
    const quelle = join(pfad, ...rel.split("/"));
    const ziel = join(repoRoot, ...rel.split("/"));
    try {
      if (existsSync(ziel)) {
        if (inhaltsHash(quelle) !== inhaltsHash(ziel)) uebersprungen.push(rel);
        continue;
      }
      mkdirSync(dirname(ziel), { recursive: true });
      cpSync(quelle, ziel, { force: false, errorOnExist: true });
      gerettet.push(rel);
    } catch (e) {
      melden(t("laufspurNichtZurueck", { datei: rel, fehler: e.message }));
    }
  }
  if (gerettet.length > 0) melden(t("laufspurenGerettet", { dateien: gerettet.join(", ") }));
  if (uebersprungen.length > 0) melden(t("laufspurenUebersprungen", { dateien: uebersprungen.join(", ") }));
}

/**
 * Entfernt den Worktree — ueber git, und den Ordner, falls er danach noch liegt.
 *
 * Steht das Arbeitsverzeichnis des Prozesses IM Worktree, wechselt die Funktion zuerst
 * hinaus nach `repoRoot` (Issue #955): Genau so rufen die Release-Skills den Abbau, und
 * ein Prozess soll nicht in einem Verzeichnis stehen, das unter ihm geloescht wird; ein
 * Dateisystem, das das Loeschen dann sperrt (EBUSY), liesse den Abbau scheitern.
 * `repoRoot` ist immer vorhanden und der Ort, an dem der Worktree-Eintrag gefuehrt wird.
 * Der Wechsel geschieht NUR in diesem Fall: Wer von aussen aufraeumt, soll sein cwd nicht wechseln sehen.
 *
 * Davor holt sie die abgelegten Ausgaben zurueck (`ausgabenZurueck`), an jeder Abbaustelle, auch
 * in Release- und Kit-Stand-Arbeitskopien. `melden` nimmt die Zeile, wenn das scheitert.
 *
 * `git worktree remove` und das Loeschen laufen je mit der Frist `ABBAU_GRENZE_MS` (Issue #2936).
 * Liefert `null`, wenn beide fertig wurden, sonst `{ schritt, pfad, grenzeMin }` — `schritt` ist
 * `loeschen`, wenn der Ordner liegen blieb, sonst `git`. Wer das Ergebnis nicht braucht, uebergeht es.
 */
export function worktreeEntfernen(pfad, repoRoot, melden = zeileAufStderr) {
  ausgabenZurueck(pfad, repoRoot, melden);
  if (cwdLiegtIn(pfad)) process.chdir(repoRoot);
  // Beide Schritte mit fester Frist (Issue #2936): Ein haengender Aufruf hielt den ganzen Runner an.
  const gitZeit = fristUeberschritten(abh.git(repoRoot, ["worktree", "remove", "--force", pfad], { timeout: ABBAU_GRENZE_MS }));
  // Auch nach der Frist von git: Der Ordner soll trotzdem weg, wenn das Loeschen gelingt.
  const loeschenZeit = ordnerLoeschen(pfad);
  // Der Halter bleibt, solange der Ordner liegt: Die Reste-Bereinigung des naechsten Laufs raeumt beides.
  if (!loeschenZeit) rmSync(halterPfad(pfad), { force: true });
  if (!gitZeit && !loeschenZeit) return null;
  return { schritt: loeschenZeit ? "loeschen" : "git", pfad, grenzeMin: ABBAU_GRENZE_MS / 60_000 };
}

/**
 * Die Frist je Schritt beim Abbau einer Arbeitskopie (Issue #2936): fest, keine Einstellung. Der
 * Normalfall dauert Sekunden; wer an die Frist kommt, haengt.
 */
export const ABBAU_GRENZE_MS = 5 * 60_000;

/** Ob ein Kindprozess an seiner Frist oder durch ein Signal endete, statt fertig zu werden. */
function fristUeberschritten(res) {
  return res?.error?.code === "ETIMEDOUT" || (Boolean(res?.signal) && res?.status === null);
}

/**
 * Loescht den Ordner einer Arbeitskopie. Unter POSIX als `rm -rf` mit der Frist des Abbaus, unter
 * Windows weiter ueber `rmSync`. Liefert `true`, wenn die Frist ablief; ein anderer Fehlschlag wirft
 * wie bisher `rmSync`.
 */
function ordnerLoeschen(pfad) {
  if (process.platform === "win32") {
    rmSync(pfad, { recursive: true, force: true });
    return false;
  }
  const res = abh.loeschen(pfad, ABBAU_GRENZE_MS);
  if (fristUeberschritten(res)) return true;
  if (res?.error || res?.status !== 0) {
    throw new Error(t("loeschenGescheitert", { pfad, fehler: res?.error?.message ?? (res?.stderr || `Exit ${res?.status}`).trim() }));
  }
  return false;
}

/**
 * Die Halter-Datei eines Worktrees oder Kit-Stands (Issue #1183, Plan #1113, E1): neben dem
 * Ordner im Temp-Verzeichnis, nicht darin — so bleibt der Git-Baum und mit ihm `gitClean`
 * unberuehrt, und der Ordnername samt Lauf-Stempel aendert sich nicht.
 */
const HALTER_ENDUNG = ".halter";

function halterPfad(pfad) {
  return `${pfad}${HALTER_ENDUNG}`;
}

/**
 * Schreibt den Halter von `pfad` mit `pid` neu (Issue #2729, Plan #2727, E1): Das pruefende Kind
 * der Pruefung je Karte uebernimmt so den Stand, aus dem es laeuft, und das Aufraeumen eines
 * spaeteren Starts laesst ihn stehen, solange es lebt — auch wenn sein Starter schon beendet ist.
 */
export function halterSchreiben(pfad, pid = process.pid) {
  writeFileSync(halterPfad(pfad), JSON.stringify({ host: hostname(), pid, seit: abh.jetzt().toISOString() }) + "\n", "utf-8");
}

/**
 * Gehoert der Ordner noch einem laufenden Runner? Nur dann, wenn sein Halter lesbar ist,
 * auf diesem Rechner geschrieben wurde und sein Prozess noch laeuft. Ein Ordner ohne Halter
 * stammt aus der Zeit vor den Haltern und gilt als verwaist (E2).
 */
function halterLebt(pfad) {
  let halter;
  try {
    halter = JSON.parse(readFileSync(halterPfad(pfad), "utf-8"));
  } catch {
    return false;
  }
  return halter?.host === hostname() && Number.isInteger(halter?.pid) && halter.pid > 0 && prozessLaeuft(halter.pid);
}

/**
 * Die Schwelle aus dem Config-Block `befunde` der Hauptkopie (Issue #800).
 * SYNC: `schwelleLesen` in kit/findings.mjs — dieselbe Regel samt Vorgabe 3, dupliziert
 * nach dem Muster #440 und mit `repoRoot` statt `process.cwd()`, denn der Runner steht
 * beim Abbau nicht zwingend in der Hauptkopie.
 */
function befundeSchwelle(repoRoot) {
  try {
    const { config: cfg } = normalisiereConfig(JSON.parse(readFileSync(join(repoRoot, ".claude", "workflow.config.json"), "utf-8")));
    const wert = cfg?.befunde?.schwelle;
    if (Number.isInteger(wert) && wert > 0) return wert;
  } catch { /* keine Config ist ein normaler Zustand — Vorgabe. */ }
  return 3;
}

// Die Arten, fuer die allein Funde im fertigen Programm zaehlen (Plan #3768 A1).
const BEFUNDE_NUR_PROGRAMM = new Set(ARTEN.filter((a) => a.nurProgramm === true).map((a) => a.name));

/**
 * Ob eine Protokollzeile (als Spalten) fuer die Frage nach einer Pruefung zur Art `art` zaehlt.
 * SYNC: `zaehltFuerFrage` in kit/findings.mjs (Issue #3770, Plan #3768 A6, E9) — dieselben
 * Zeilen, dupliziert nach dem Muster #440; test/befunde-zaehlung-sync.test.mjs haelt beide
 * zusammen. Fuer die Arten mit `nurProgramm` zaehlt allein `frage=ja` (Spalte 8); fuer die
 * uebrigen jede Stufe ausser `programm`.
 */
function befundeZaehltFuerFrage(s, art) {
  if (s.length < 7 || s[4] !== art) return false;
  if (BEFUNDE_NUR_PROGRAMM.has(art)) return s[7] === "ja";
  return s[1] !== "programm";
}

/**
 * Der Schluessel im Register `befunde-vorschlaege.json`: `<art>:<gruppe>` bzw. `<art>:programm`
 * fuer die Arten mit `nurProgramm`, sonst die Art. SYNC: `frageSchluessel` in kit/findings.mjs (E4, E11).
 */
function befundeSchluessel(art, gruppe = "-") {
  if (!BEFUNDE_NUR_PROGRAMM.has(art)) return art;
  return `${art}:${gruppe && gruppe !== "-" ? gruppe : "programm"}`;
}

/**
 * Der Nullpunkt je Art aus `befunde-vorschlaege.json` der Hauptkopie (Plan #797, E11); fuer die
 * Arten mit `nurProgramm` der des Gruppenschluessels, nie der alte (Plan #3768 E5, E11).
 * SYNC: `nullpunktFuer` in kit/findings.mjs — dupliziert wie die Schwelle darueber.
 */
export function befundeNullpunkt(repoRoot, art, gruppe = "-") {
  try {
    const daten = JSON.parse(readFileSync(join(repoRoot, ".claude", "befunde-vorschlaege.json"), "utf-8"));
    const wert = daten?.[befundeSchluessel(art, gruppe)]?.nullpunkt;
    if (Number.isInteger(wert) && wert >= 0) return wert;
  } catch { /* keine Vorschlagsdatei ist der Regelfall — Nullpunkt null. */ }
  return 0;
}

/** Der Zaehlerstand je Art (Spalte 5) aus Protokollzeilen, gezaehlt nach `befundeZaehltFuerFrage`;
 *  fehlerhafte Zeilen zaehlen nicht. SYNC: `zaehleArten` in kit/findings.mjs. */
export function befundeArtenZaehlen(zeilen) {
  const zaehler = new Map();
  for (const zeile of zeilen) {
    const spalten = zeile.split("\t");
    if (!befundeZaehltFuerFrage(spalten, spalten[4])) continue;
    zaehler.set(spalten[4], (zaehler.get(spalten[4]) ?? 0) + 1);
  }
  return zaehler;
}

/** Der Zaehlerstand je Schluessel (`befundeSchluessel`) aus denselben Zeilen.
 *  SYNC: `zaehleGruppen` in kit/findings.mjs. */
export function befundeGruppenZaehlen(zeilen) {
  const zaehler = new Map();
  for (const zeile of zeilen) {
    const spalten = zeile.split("\t");
    if (!befundeZaehltFuerFrage(spalten, spalten[4])) continue;
    const schluessel = befundeSchluessel(spalten[4], spalten[8] ?? "-");
    zaehler.set(schluessel, (zaehler.get(schluessel) ?? 0) + 1);
  }
  return zaehler;
}

/** Die Zeilen einer `befunde.tsv`; eine fehlende oder unlesbare Datei zaehlt als keine. */
function befundeZeilen(pfad) {
  try {
    return readFileSync(pfad, "utf-8").split(/\r?\n/).filter((z) => z !== "");
  } catch {
    return [];
  }
}

/**
 * Holt die im Worktree gebuchten Befunde in die Hauptkopie zurueck (Issue #803, night-69).
 *
 * ANHAENGEND, nie kopierend (Plan #797, E8): Der Spiegel traegt `befunde.tsv` gar nicht
 * erst in den Worktree, die Datei dort enthaelt also ausschliesslich die Buchungen dieser
 * Kette — und Kopieren ueberschriebe die Hauptkopie und loeschte jede fruehere Zeile.
 *
 * Die Schwelle prueft der Rueckweg selbst, am GESAMTSTAND der Hauptkopie nach dem
 * Anhaengen (E20, Fund B1 der Plan-Pruefung): Der Worktree zaehlt ab null — stehen zwei
 * Vorkommen in der Hauptkopie und kommt das dritte in der Kette, sah `buchen` dort den
 * Stand 1 und schwieg. Zurueck kommen nur die BERUEHRTEN Arten, die die Schwelle
 * (oberhalb ihres Nullpunkts, wie bei `buchen`) erreichen; der Aufrufer macht daraus je
 * Art einen Vorschlag (Issue #804).
 *
 * Fehlt die Datei im Worktree, bleibt die Hauptkopie unberuehrt. Ein gescheitertes
 * Anhaengen ist ein Hinweis im Protokoll und haelt den Abbau nicht auf — das Protokoll
 * ist Buchhaltung, keine Bedingung (Muster checks-7). `melden` nimmt den Hinweis; der Runner
 * reicht sein Protokoll herein, ohne ihn geht er auf stdout.
 */
export function befundeZurueck(pfad, repoRoot, melden = zeileAusgeben) {
  const zeilen = befundeZeilen(join(pfad, ".claude", "befunde.tsv"));
  if (zeilen.length === 0) return [];

  const ziel = join(repoRoot, ".claude", "befunde.tsv");
  try {
    mkdirSync(dirname(ziel), { recursive: true });
    appendFileSync(ziel, zeilen.map((z) => `${z}\n`).join(""), "utf-8");
  } catch (e) {
    melden(t("befundeNichtZurueck", { ziel, fehler: e.message }));
    return [];
  }

  // Je Schluessel gezaehlt (Issue #3770, Plan #3768 E11): Fuer `sicherheit` und `konvention`
  // gilt die Schwelle je beruehrter Gruppe gegen deren Nullpunkt, und die Art kommt zurueck,
  // sobald eine Gruppe sie erreicht; fuer die uebrigen Arten ist der Schluessel die Art.
  const beruehrt = befundeGruppenZaehlen(zeilen);
  const stand = befundeGruppenZaehlen(befundeZeilen(ziel));
  const schwelle = befundeSchwelle(repoRoot);
  const arten = new Set();
  for (const schluessel of beruehrt.keys()) {
    const trenner = schluessel.indexOf(":");
    const art = trenner === -1 ? schluessel : schluessel.slice(0, trenner);
    const gruppe = trenner === -1 ? "-" : schluessel.slice(trenner + 1);
    if ((stand.get(schluessel) ?? 0) - befundeNullpunkt(repoRoot, art, gruppe) >= schwelle) arten.add(art);
  }
  return [...arten].sort(vergleicheText);
}

/**
 * Raeumt liegengebliebene Worktrees dieses Repos auf — beim Start jeder Kette.
 *
 * Ein harter Absturz laesst den Ordner unter seiner Wurzel (`wurzelFuer`) und den Eintrag in
 * `git worktree list` zurueck; beide muessen weg, sonst legt der naechste Lauf einen
 * zweiten Worktree neben einen toten. Liefert die entfernten Pfade.
 *
 * Geraeumt wird nur der eigene Praefix (`kette` als Vorgabe, `pruefung` fuer den
 * Prueflauf am Tag): Ein Lauf, der jeden Praefix abraeumte, zerstoerte den Worktree
 * des jeweils anderen, der gerade daneben laeuft.
 *
 * Innerhalb des Praefixes bleibt jeder Ordner stehen, dessen Halter einem laufenden Prozess
 * auf diesem Rechner gehoert (Issue #1183): Ein zweiter Runner derselben Laufart in einer
 * anderen Session raeumt nur die Reste abgestuerzter Laeufe ab. Die Liste nennt nur sie.
 *
 * `behalten` nimmt einen Ordner ausdruecklich aus — den eigenen Kit-Stand (Issue #1200).
 */
export function worktreesAufraeumen(repoRoot, praefixName = "kette", behalten = null) {
  gitIm(repoRoot, ["worktree", "prune"]);
  const praefix = worktreePraefix(repoRoot, praefixName);
  const entfernt = [];
  const wurzeln = [wurzelFuer(repoRoot, praefixName)];
  // Reste am festen Ort vor #2756, den gleichnamige Projekte teilten: geraeumt wird dort wie
  // ueberall nur, was nachweislich zu diesem Repo gehoert (`gehoertZumRepo`).
  const alterOrt = FESTER_ORT_PRAEFIXE.has(praefixName) ? alterFesterOrt(repoRoot) : null;
  if (alterOrt && !wurzeln.includes(alterOrt)) wurzeln.push(alterOrt);
  // Reste am alten Ort (Issue #2683, Plan #2579, E7): Bis #2683 lag der Arbeitsbereich zum
  // Veroeffentlichen im Temp-Verzeichnis. Ein toter Eintrag dort blockiert nichts, belegt aber
  // Platz und verwirrt `git worktree list`; geraeumt wird mit derselben Halter-Pruefung.
  const alt = tempWurzel();
  if (!wurzeln.includes(alt)) wurzeln.push(alt);
  let gemeinsamGelesen;
  const gemeinsam = () => {
    if (gemeinsamGelesen === undefined) gemeinsamGelesen = gemeinsamesGitVerzeichnis(repoRoot);
    return gemeinsamGelesen;
  };
  for (const wurzel of wurzeln) entfernt.push(...wurzelAufraeumen(wurzel, praefix, repoRoot, behalten, gemeinsam));
  return entfernt;
}

/** Raeumt die Reste mit `praefix` unter einer Wurzel; liefert die entfernten Pfade. */
function wurzelAufraeumen(wurzel, praefix, repoRoot, behalten, gemeinsam) {
  const entfernt = [];
  let namen;
  try {
    namen = readdirSync(wurzel).filter((n) => n.startsWith(praefix));
  } catch {
    return entfernt;
  }
  for (const name of namen) {
    const pfad = join(wurzel, name);
    if (name.endsWith(HALTER_ENDUNG)) {
      // Ein Halter ohne Ordner ist der Rest eines Absturzes zwischen den beiden Loeschungen.
      const ordner = pfad.slice(0, -HALTER_ENDUNG.length);
      if (!existsSync(ordner) && !halterLebt(ordner)) rmSync(pfad, { force: true });
      continue;
    }
    // Der Ordner eines lebenden Runners ist kein Rest (Issue #1183): Ihn zu raeumen zerstoerte
    // die Arbeit einer Kette, die in einer anderen Session laeuft.
    if (halterLebt(pfad)) continue;
    // Ueber den realpath (Issue #1372): Gelistet wird unter dem realpath der Wurzel,
    // und ein frueher notierter Pfad kann noch ueber den Symlink laufen.
    if (behalten && pfad === echterPfad(behalten)) continue;
    // Ein gleichnamiges Projekt teilt Praefix und, im Temp-Verzeichnis, die Wurzel (Issue #2756):
    // Sein Worktree ist kein Rest dieses Repos, auch wenn sein Halter tot ist. `worktreeEntfernen`
    // loeschte den Ordner sonst, nachdem `git worktree remove` hier gescheitert waere.
    if (!gehoertZumRepo(pfad, gemeinsam)) continue;
    worktreeEntfernen(pfad, repoRoot);
    entfernt.push(pfad);
  }
  return entfernt;
}

// --- Die Reste des Arbeitsbaums ---

/**
 * Die Pfade, die kein Rest sind — eine Liste mit zwei Lesern (Issue #818).
 *
 * `gitReste()` misst damit, was als unkommittete Arbeit zaehlt, und
 * `salvageSauberkeitsKommando()` baut daraus das Kommando, das der Salvage-Prompt
 * der Session nennt. Bis #818 stand im Prompt ein nacktes `git status --porcelain`,
 * und damit urteilten Session und Runner in einem Projekt ohne den `.claude/*`-Block
 * in `.gitignore` verschieden: Die Session sah `night-run-*`, den Umsetzungs-Lock und
 * die Protokolle, liess das Board darum unberuehrt, und der Runner meldete danach
 * "SALVAGE UNVOLLSTAENDIG" mit hartem Stopp. Die Rettung scheiterte an einem
 * Widerspruch zwischen zwei Regeln desselben Werkzeugs. Eine Liste kann nicht
 * auseinanderlaufen, zwei Aufzaehlungen koennen es.
 *
 * `cfg` ist die Config des Projekts. Einen Vorgabewert gibt es nicht (Issue #1858, Plan #1853,
 * E3): Die geladene Config fuehrt der Runner, und seine Aufrufer uebergeben sie ausdruecklich.
 */
export function gitResteAusnahmen(cfg) {
  return [
    // Beim lokalen Tracker sind Board-Moves Dateiaenderungen unter issuesDir —
    // Board-Zustand ist kein Code-Zustand und zaehlt nicht als dirty.
    ...(cfg?.issueTracker === "local" ? [cfg.local?.issuesDir || "issues"] : []),
    // Das Protokoll des Laufs (Textdatei und Ergebnisstand, Issue #486) entsteht waehrend
    // des Laufs im Arbeitsbaum: Protokoll-Zustand ist kein Code-Zustand. Anders als die
    // issuesDir-Ausnahme gilt diese unabhaengig vom Tracker — der Runner legt seine
    // Dateien in jedem Projekt an, und ohne die Ausnahme stoppte der Rest-Guard (#152)
    // nach jeder erfolgreichen Runde hart, sobald .gitignore .claude/* nicht fuehrt.
    ".claude/night-run-*",
    // Altlast aus SDD, Rueckbau mit dem uebernaechsten Major (Plan #825, A5): Bis zum
    // Rueckbau von Spec-Driven Development legte `/techplan` wartende Vorhaben-Notizen unter
    // `.claude/vorhaben-wartend-*` ab. Heute entsteht keine mehr, aber in Zielprojekten kann
    // noch eine liegen. Ohne den `.claude/*`-Block in `.gitignore` (der Installer laesst eine
    // eigene `.claude`-Regel unangetastet) hielte sie den Lauf sonst hart an.
    ".claude/vorhaben-wartend-*",
    // Ein wartender Bericht des Laufs (Issue #645) liegt in der Hauptkopie, bis der Tracker ihn
    // annimmt — Protokoll-Zustand wie `night-run-*`, und aus demselben Grund hier ausgeschlossen.
    ".claude/night-bericht-*",
    // Die vorbereitete Veroeffentlichung (Plan #1243, A6; Issue #1254) liegt in der
    // Hauptkopie, bis `/push-main` sie uebernimmt oder verwirft — Protokoll-Zustand
    // wie der wartende Bericht des Laufs darueber, und aus demselben Grund hier ausgeschlossen.
    VORBEREITUNG_DATEI,
    // Die offen gebliebene Freigabe des Pruefzweigs (Plan #1965, E8; Issue #1973) liegt in der
    // Hauptkopie, bis der naechste Lauf oder `/push-main` sie nachholt — Laufzeit-Zustand wie
    // die Vorbereitung darueber, und aus demselben Grund hier ausgeschlossen.
    PRUEFZWEIG_OFFEN_DATEI,
    // Der Umsetzungs-Lock (Issue #696) liegt waehrend jeder Umsetzung in der Hauptkopie:
    // Laufzeit-Zustand, kein Code-Zustand. Der Ausschluss steht hier aus demselben Grund wie
    // das Protokoll darueber — nachgewiesen, nicht angenommen: Ohne ihn stoppte der
    // Rest-Guard (#152) in jedem Projekt ohne den `.claude/*`-Block nach der ersten
    // erfolgreichen Runde hart, und die Umsetzungsstufe saehe die Hauptkopie schon vor ihrem
    // ersten Paket als unsauber.
    UMSETZUNG_LOCK,
    // Die Markierung des festen Kit-Stands (Issue #1102, A4) liegt waehrend des Laufs in der
    // Hauptkopie: Laufzeit-Zustand wie der Lock darueber, kein Code-Zustand.
    KIT_STAND_MARKIERUNG,
    // Die feste Rechnerkennung (Issue #2168) legt der Runner beim ersten Start in der Hauptkopie
    // an: Zustand dieses Rechners, kein Code-Zustand. Ohne den Ausschluss hielte sie in jedem
    // Projekt ohne den `.claude/*`-Block den ersten Lauf an.
    // SYNC: derselbe Pfad steckt als RECHNER_DATEI in kit/night/laufstand.mjs, das ihn schreibt.
    ".claude/rechner.json",
    // Zustand und Protokoll des Taktgebers (Issue #2440, Plan #2427, A5, A9): je Rechner, kein
    // Code-Zustand. Ein Durchgang laesst die Arbeitskopie des Menschen unveraendert (Kriterium 12).
    // SYNC: dieselben Pfade stecken als ZUSTAND_DATEI und PROTOKOLL_DATEI in kit/night/taktgeber.mjs.
    ".claude/taktgeber.json",
    ".claude/taktgeber.log",
    ".claude/startauftraege.json", // SYNC: AUFTRAEGE_DATEI in kit/night/taktgeber.mjs (Issue #3806)
    // Der Vermerk des letzten Schreibens des Server-Stands (Issue #3802), Zustand dieses Rechners.
    ".claude/serverstand-ergebnis.json", // SYNC: ERGEBNIS_DATEI in kit/board/serverstand.mjs
    // Der Zustand der Vorarbeit (Issue #3594, Plan #3581 A2), getrennt von dem des normalen Durchgangs.
    ".claude/vorarbeit.json", // SYNC: kit/night/vorarbeit.mjs schreibt ihn (VORARBEIT_DATEI)
    // Der Abdruck des Texts je Karte aus dem Board-Dialog (Issue #3593): Zustand dieses Rechners.
    ".claude/dialog-abdruck.json", // SYNC: kit/board/dialog.mjs schreibt ihn (DIALOG_ABDRUCK_DATEI)
    // Die Wegmarken (Issue #733) entstehen bei JEDEM Zug nach In progress oder In review —
    // der Runner schreibt zwei je Runde, die Session weitere. Buchhaltung, kein
    // Code-Zustand, und aus demselben Grund hier ausgeschlossen wie das Protokoll darueber:
    // Ohne den Ausschluss stoppte der Rest-Guard (#152) in jedem Projekt ohne den
    // `.claude/*`-Block nach der ersten erfolgreichen Runde hart. Damit waere die Wegmarke
    // eine Bedingung der Arbeit statt ihrer Buchhaltung.
    // SYNC: derselbe Pfad steckt als WEGMARKEN_DATEI in kit/board.mjs, das ihn schreibt;
    // die Kit-Werkzeuge sind bewusst eigenstaendige Single-File-Tools ohne gemeinsames
    // Modul (#440), geteilte Konstanten werden dupliziert und hier markiert.
    ".claude/wegmarken.tsv",
    // Die Aufwands-Auswertung (Issue #752) entsteht am Ende JEDES Laufs im Arbeitsbaum —
    // `.claude/aufwand.md` fuer Menschen, `.claude/aufwand.json` fuer die zwei
    // Ausgabestellen. Protokoll-Zustand, kein Code-Zustand, und aus demselben Grund
    // ausgeschlossen wie `night-run-*` darueber: Ohne den Ausschluss stoppte der Rest-Guard
    // (#152) im naechsten Lauf nach der ersten erfolgreichen Runde hart, sobald `.gitignore`
    // den `.claude/*`-Block nicht fuehrt. Die Messung machte dann die Arbeit unmoeglich,
    // die sie misst.
    ".claude/aufwand.*",
    // Die Wirksamkeits-Auswertung (Plan #782, E12) legt vier weitere Dateien im Arbeitsbaum
    // an: die Protokolle `bewegungen.tsv` und `ausfuehrungen.tsv`, die in JEDEM Lauf
    // mitschreiben, und die beiden Berichte `wirksamkeit.md` (fuer Menschen) und
    // `wirksamkeit.json` (fuer die Weiterverarbeitung). Erhebung und Auswertung, kein
    // Code-Zustand — und aus demselben Grund ausgeschlossen wie `aufwand.*` darueber:
    // Ohne den Ausschluss stoppte der Rest-Guard (#152) in jedem Projekt, dessen
    // `.gitignore` den `.claude/*`-Block nicht fuehrt, nach der ersten erfolgreichen Runde
    // hart. Die Messung machte dann die Arbeit unmoeglich, die sie misst. Dieses Repo
    // fuehrt den Block und ist darum nicht selbst betroffen; ein frisch installiertes
    // Projekt ohne ihn waere es.
    // SYNC: die schreibenden Stellen liegen anderswo — `bewegungen.tsv` in kit/board.mjs,
    // `ausfuehrungen.tsv` in kit/checks.mjs, `wirksamkeit.md` und `wirksamkeit.json` in
    // kit/effectiveness.mjs; die Kit-Werkzeuge sind bewusst eigenstaendige Single-File-Tools
    // ohne gemeinsames Modul (#440), geteilte Konstanten werden dupliziert und hier markiert.
    ".claude/bewegungen.tsv", // SYNC: kit/board.mjs schreibt sie
    ".claude/ausfuehrungen.tsv", // SYNC: kit/checks.mjs schreibt sie
    // Der Pruef-Nachweis, aus demselben Grund und mit demselben Schadensbild (Issue #919):
    // Seit die Salvage-Vorpruefung ueber `checks.mjs run` geht, legt der RUNNER die Datei
    // selbst an. In einem Projekt ohne den `.claude/*`-Block zaehlte sie danach als
    // liegengebliebene Arbeit, und die geglueckte Rettung endete als "SALVAGE
    // WIDERSPRUECHLICH" — der Nachweis der Pruefung machte die Rettung unmoeglich, die er
    // belegt. Nachweis einer Pruefung, kein Code-Zustand.
    ".claude/checks-summary.json", // SYNC: kit/checks.mjs schreibt ihn (SUMMARY_DATEI)
    // Das Urteil der Sicherheitspruefung mit seinem Baum (Issue #3661), aus demselben Grund.
    ".claude/sicherheit-nachweis.json", // SYNC: kit/board/sicherheit.mjs schreibt ihn (SICHERHEIT_NACHWEIS)
    // Die Grundlage je Karte (Issue #3040), aus demselben Grund: die Zusammenfassung des
    // letzten Abschlusses, Nachweis einer Pruefung, kein Code-Zustand.
    ".claude/checks-grundlage.json", // SYNC: kit/checks.mjs schreibt sie (GRUNDLAGE_DATEI)
    // Das Ergebnis des Integrationslaufs (Issue #1982), aus demselben Grund: Nachweis einer
    // Pruefung, kein Code-Zustand.
    ".claude/integration.json", // SYNC: kit/checks.mjs schreibt sie (INTEGRATION_DATEI)
    // Die abgelegten Ausgaben roter Pruefungen (Issue #1196), aus demselben Grund: Ohne den
    // Ausschluss stoppte der Rest-Guard nach jedem roten Lauf in einem Projekt ohne den
    // `.claude/*`-Block hart.
    ".claude/checks-protokolle", // SYNC: kit/checks.mjs schreibt ihn (PROTOKOLL_ORDNER)
    ".claude/wirksamkeit.md", // SYNC: kit/effectiveness.mjs schreibt ihn
    ".claude/wirksamkeit.json", // SYNC: kit/effectiveness.mjs schreibt ihn
    // Die Befunde der Modell-Pruefungen (Plan #797; Issue #803) legen vier weitere Dateien
    // an: das Protokoll `befunde.tsv` (`befunde buchen` schreibt es, `befundeZurueck` holt
    // es aus dem Worktree zurueck), die Nullpunkte `befunde-vorschlaege.json` und die
    // Berichte `befunde.md` und `befunde.json`. Buchhaltung, kein Code-Zustand — und aus
    // demselben Grund ausgeschlossen wie die vier Dateien der Wirksamkeits-Auswertung
    // darueber: Ohne den Ausschluss stoppte der Rest-Guard (#152) in jedem Projekt ohne
    // den `.claude/*`-Block nach der ersten Buchung hart.
    ".claude/befunde.tsv", // SYNC: kit/findings.mjs schreibt sie
    ".claude/befunde-vorschlaege.json", // SYNC: kit/findings.mjs liest sie
    ".claude/befunde.md",
    ".claude/befunde.json",
    // Die Stuecke eines gestueckelten Abschlussberichts (Issue #1022): `issue report
    // --teil` legt sie ab, der Abschlussaufruf raeumt sie erst nach Ablage und Zug.
    // Scheitert er, liegen sie bis zur Wiederholung dort — Zwischenstand einer Meldung,
    // kein Code-Zustand, und ohne den Ausschluss stoppte der Rest-Guard (#152) in jedem
    // Projekt ohne den `.claude/*`-Block hart, obwohl die Wiederholung alles aufraeumt.
    ".claude/berichte/", // SYNC: kit/board.mjs schreibt sie (BERICHTE_ORDNER)
    // Journal und Puls jedes Laufs (Issue #1084): Laufzeit-Zustand, kein Code-Zustand —
    // und ohne den Ausschluss stoppte der Rest-Guard (#152) in jedem Projekt ohne den
    // `.claude/*`-Block schon nach der ersten Runde hart, weil der Runner beide selbst anlegt.
    ".claude/lauf/",
    // Die Protokolle je Schritt (Issue #1090, E16) aus demselben Grund: Der Runner legt sie
    // waehrend jeder Runde selbst an.
    ".claude/protokolle/",
    // Die Merkdatei des Spiegels (Issue #2504) legt der Runner selbst im Worktree an:
    // Laufzeit-Zustand, kein Code-Zustand.
    SPIEGEL_DATEI,
    // Die Umleitung des lokalen Boards (Issue #2788) legt der Runner ebenso selbst im Worktree an.
    BOARD_UMLEITUNG_DATEI,
  ];
}

/**
 * Die Ausnahmen als git-Pathspec (Issue #818). Eine Herleitung, zwei Verwendungen:
 * `gitReste()` uebergibt sie als Argumente, das Salvage-Kommando setzt sie als Text
 * zusammen. Zwei Herleitungen desselben Pathspec liefen bei der ersten Aenderung
 * auseinander — und genau das war der Fehler, den #818 behebt.
 */
export function gitRestePathspec(ausnahmen = gitResteAusnahmen()) {
  return ["--", ".", ...ausnahmen.map((pfad) => `:(exclude)${pfad}`)];
}

/**
 * Die unkommittierten Pfade in `cwd`, mit den Ausnahmen aus `gitResteAusnahmen(cfg)`.
 * Scheitert `git status`, wirft die Funktion einen `Error` (Issue #1858, Plan #1853, E3): Der
 * Runner faengt ihn und bricht ueber `fail` ab, `worktree.mjs` meldet ihn als `ok: false`.
 * `spawn` ersetzt den git-Aufruf im Test (Plan #1199, E6).
 *
 * Mit `pfade: true` liefert die Funktion statt der Porcelain-Zeilen die offenen Pfade selbst
 * (Issue #2551, Plan #2546, E8): gelesen aus `git status --porcelain -z`, bei einer Umbenennung
 * oder Kopie beide Namen, unverfolgte Dateien einzeln statt als Ordner. Ignorierte Dateien zaehlen
 * nicht. Die Uebernahme eines Pakets misst daran, ob es eine Datei beruehrt, an der der Mensch
 * offen arbeitet.
 *
 * Unversionierte Platzhalter zaehlen in beiden Formen nicht (Issue #3711): Die Sandbox von Claude
 * Code legt unter Linux waehrend jedes Befehls Geraetedateien ins Projektverzeichnis, etwa
 * `.bashrc` oder `.idea`. Sie sind fuer keinen Aufrufer Arbeit des Menschen, und mitgezaehlt
 * hielten sie nach `push main` das Nachziehen des lokalen `<mainBranch>` auf.
 */
export function gitReste(cwd = process.cwd(), cfg = null, { spawn = spawnSync, pfade = false } = {}) {
  const art = pfade ? ["--porcelain", "-z", "--untracked-files=all"] : ["--porcelain"];
  const res = spawn("git", ["status", ...art, ...gitRestePathspec(gitResteAusnahmen(cfg))], { encoding: "utf-8", cwd });
  if (res.status !== 0) throw new Error(t("gitStatusFehler"));
  // Im Worktree laesst die Merkdatei des Spiegels die gespiegelten Einstellungen weg, solange
  // ihr Inhalt unveraendert ist (Issue #2504); in der Hauptkopie gibt es sie nicht.
  const merk = spiegelLesen(cwd);
  if (pfade) return offenePfade(cwd, res.stdout).filter((pfad) => !nochGespiegelt(cwd, merk, `   ${pfad}`));
  return res.stdout.split(/\r?\n/)
    .filter((zeile) => zeile.trim() !== "" && !istPlatzhalter(cwd, zeile) && !nochGespiegelt(cwd, merk, zeile));
}

/**
 * Wahr, wenn die Statuszeile einen unversionierten Pfad nennt, der per `lstat` weder gewoehnliche
 * Datei noch symbolischer Link noch Ordner ist. Entschieden wird an der Art und nicht am Namen:
 * Eine echte `.bashrc` bleibt offen. Offen bleibt auch, was sich nicht lesen laesst, darunter ein
 * Name, den git ohne `-z` in Anfuehrungszeichen setzt.
 *
 * SYNC: dieselbe Regel steckt als keineGewoehnlicheDatei in kit/checks.mjs (Issue #3625); dort
 * kommen Ordner nicht vor, weil `--untracked-files=all` ihre Dateien einzeln nennt.
 */
function istPlatzhalter(cwd, zeile) {
  if (!zeile.startsWith("?? ")) return false;
  try {
    const st = lstatSync(join(cwd, zeile.slice(3)));
    return !st.isFile() && !st.isSymbolicLink() && !st.isDirectory();
  } catch {
    return false;
  }
}

/**
 * Die Pfade aus der Ausgabe von `git status --porcelain -z`: je Eintrag `XY <pfad>`, bei `R` und
 * `C` folgt der alte Name als eigener Eintrag ohne Statusfeld. Beide Namen zaehlen, Platzhalter nicht.
 */
function offenePfade(cwd, ausgabe) {
  const teile = ausgabe.split("\0");
  const pfade = [];
  for (let i = 0; i < teile.length; i++) {
    const eintrag = teile[i];
    if (eintrag.length < 4 || istPlatzhalter(cwd, eintrag)) continue;
    pfade.push(eintrag.slice(3));
    if (/[RC]/.test(eintrag.slice(0, 2)) && teile[i + 1]) pfade.push(teile[++i]);
  }
  return [...new Set(pfade)];
}
