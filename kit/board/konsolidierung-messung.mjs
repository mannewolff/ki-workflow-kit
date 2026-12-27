// SPDX-License-Identifier: MIT
/**
 * board/konsolidierung-messung.mjs — misst am veroeffentlichten Stand, ob eine Aufgabe behoben oder
 * ihr Gegenstand entfallen ist (Issue #3740, Plan #3737 E1 bis E4, E7). Das Aufraeumen bewegt
 * Aufgaben ohne Ja des Menschen; es bewegt nur, was hier belegt ist.
 *
 * - `standHolen` holt `origin/<mainBranch>` frisch und nennt den Commit (E1).
 * - `standMessen` — ob ein Commit zum veroeffentlichten Hauptzweig gehoert (E1).
 * - `stellenLesen` liest aus dem Text einer Aufgabe Dateien, Funktionen und zitierte Passagen.
 * - `behobenMessen` — „schon behoben“ bei einem Fund (E2).
 * - `pruefungMessen` — „schon behoben“ bei einer roten Pruefung (E3).
 * - `entfallenMessen` — „Gegenstand entfallen“ (E4).
 * - `nachherBehobenMessen` — ob ein Commit zu einer Karte juenger ist als ein Zeitpunkt (Issue #3888).
 * - `passageMessen` — ob eine Passage woertlich am Stand steht (E7).
 * - `dateiAmStand` — Inhalt und Verlauf einer Datei am Stand, fuer `consolidate read` (Issue #3762).
 *
 * Jede Messung liefert `{ ergebnis: BELEGT, beleg }` oder `{ ergebnis: NICHT_BELEGT, grund }` und
 * wirft nie: Eine nicht lesbare Angabe und ein gescheiterter Git-Aufruf belegen nichts. Gelesen wird
 * allein der uebergebene Commit, nie das Arbeitsverzeichnis; nur die Ergebnisse der Pruefungen kommen
 * aus `.claude/`. Pfade und Passagen gehen als Argumente an git, nie ueber eine Shell.
 *
 * Ein Teil von kit/board.mjs ohne Zugriff auf die Tafel. Er importiert nie aus dem Einstieg und
 * keinen Pro-Teil.
 *
 * QUELLE DER WAHRHEIT: Diese Datei wird im Kit-Repo (claude-workflow-kit) gepflegt.
 * Aenderungen ausschliesslich hier vornehmen, danach `node tools/sync-blobs.mjs`.
 */

import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join, posix } from "node:path";

import { configVonPlatte } from "./arbeitskopie.mjs";
import { istWacklerKarte } from "./dokumente.mjs";
import { markerWerte, text, ueberschriftZeile } from "./namen.mjs";
import { testdateienAus, ursacheZerlegen } from "./reparatur.mjs";
import { belegLesen, feldMuster, fundstelleLesen, imCodeblock } from "./sicherheit.mjs";

// Die Texte an den Menschen liegen unter kit/texte/board-konsolidierung-messung.mjs.
import { TEXTE } from "../texte/board-konsolidierung-messung.mjs";
import { TEXTE as REPARATUR_TEXTE } from "../texte/board-reparatur.mjs";

export { TEXTE };

const t = (schluessel, werte) => text(TEXTE, schluessel, werte);

export const BELEGT = "belegt";
export const NICHT_BELEGT = "nicht belegt";

const GIT_PUFFER = 256 * 1024 * 1024;
const HOLEN_FRIST_MS = 120_000;
// Ein Git-Aufruf darueber gilt als gescheitert; die Suche in der ganzen Historie dauert am laengsten.
const GIT_FRIST_MS = 120_000;
// So viele Commits prueft die Suche nach einer Funktion auf das ganze Wort, die juengsten zuerst.
const KANDIDATEN_MAX = 100;
// Ein Commit wird nur als Kennung angenommen, nie als Ausdruck oder Option.
const COMMIT_KENNUNG = /^[0-9a-f]{7,64}$/i;
const BETREFF_KARTE = /\(Issue #(\d+)\)/;

const kurz = (commit) => String(commit).slice(0, 12);

/** Der Grund, aus dem eine Messung nichts belegt; `messen` faengt ihn. */
class NichtBelegt extends Error {}

const abbruch = (schluessel, werte) => { throw new NichtBelegt(t(schluessel, werte)); };

/** Fuehrt eine Messung aus. `fn` liefert `{ beleg, … }` oder wirft; daraus wird nie ein Fehler nach aussen. */
function messen(fn) {
  try {
    return { ergebnis: BELEGT, ...fn() };
  } catch (err) {
    const grund = err instanceof NichtBelegt ? err.message : t("messungGescheitert", { fehler: err?.message ?? String(err) });
    return { ergebnis: NICHT_BELEGT, grund };
  }
}

// --- git ---

/** Ein Git-Aufruf ohne Shell; Pfade gelten woertlich. Ein Exit-Code ausserhalb von `ok` belegt nichts. */
function git(repoRoot, args, { ok = [0], input } = {}) {
  const res = spawnSync("git", args, {
    cwd: repoRoot, encoding: "utf-8", maxBuffer: GIT_PUFFER, timeout: GIT_FRIST_MS, input,
    env: { ...process.env, GIT_LITERAL_PATHSPECS: "1", GIT_OPTIONAL_LOCKS: "0" },
  });
  if (res.error || !ok.includes(res.status)) {
    abbruch("gitGescheitert", { befehl: args[0], fehler: (res.stderr || res.error?.message || `exit ${res.status}`).trim() });
  }
  return { status: res.status, aus: res.stdout };
}

// Kein Programm aus der Config des Repos: weder textconv noch ext-diff noch die Pruefung von Signaturen.
const LOG = Object.freeze(["-c", "log.follow=false", "log", "--no-show-signature", "--no-textconv", "--no-ext-diff", "--no-renames", "--no-color"]);
const ohneLeere = (aus, trenner) => aus.split(trenner).filter((z) => z !== "");
const commitsAus = (repoRoot, args) => ohneLeere(git(repoRoot, [...LOG, "--format=%H", ...args]).aus, "\n");

/** Der Stand als volle Kennung eines vorhandenen Commits. */
function standPruefen(repoRoot, commit) {
  if (!COMMIT_KENNUNG.test(String(commit ?? ""))) abbruch("standUngueltig", { stand: String(commit ?? "") });
  return git(repoRoot, ["rev-parse", "--verify", "--quiet", "--end-of-options", `${commit}^{commit}`]).aus.trim();
}

const hatVorgaenger = (repoRoot, commit) => git(repoRoot, ["rev-parse", "--verify", "--quiet", `${commit}^`], { ok: [0, 1] }).status === 0;

/** Der Eintrag eines Pfads im Baum des Commits, `{ modus, art }`; fehlt er, `null`. */
function eintragAm(repoRoot, commit, pfad) {
  const [zeile] = ohneLeere(git(repoRoot, ["ls-tree", "-z", "--full-tree", commit, "--", pfad]).aus, "\0");
  if (zeile === undefined) return null;
  const [modus, art] = zeile.split(/[ \t]/);
  return { modus, art };
}

/** Der Inhalt einer Datei im Commit mit `\n` als Zeilenende; fehlt sie, `null`. */
function inhaltAm(repoRoot, commit, pfad) {
  const eintrag = eintragAm(repoRoot, commit, pfad);
  if (eintrag === null) return null;
  if (eintrag.art !== "blob" || eintrag.modus === "120000") abbruch("keineGewoehnlicheDatei", { datei: pfad, stand: kurz(commit) });
  return git(repoRoot, ["show", "--no-textconv", `${commit}:${pfad}`]).aus.replaceAll("\r\n", "\n");
}

/** Wie `inhaltAm`, eine fehlende Datei belegt nichts. */
function inhaltPflicht(repoRoot, commit, pfad) {
  return inhaltAm(repoRoot, commit, pfad) ?? abbruch("dateiFehlt", { datei: pfad, stand: kurz(commit) });
}

// --- Lesen fuer den Skill (Issue #3762) ---

// So viele Commits nennt der Verlauf einer Datei, die juengsten zuerst.
const VERLAUF_MAX = 30;
const FELD = "\x1f";

/**
 * Prueft den Stand eines Plans fuer `consolidate read`: nur eine Kennung eines vorhandenen Commits, nie
 * ein Ausdruck oder eine Option. Wirft einen `Error` mit dem Grund; liefert die volle Kennung.
 */
export function standKennung(repoRoot, commit) {
  try {
    return standPruefen(repoRoot, commit);
  } catch (err) {
    throw new Error(err.message, { cause: err });
  }
}

/**
 * Inhalt und Verlauf einer Datei am Stand `commit` (volle Kennung aus `standKennung`): `{ datei, inhalt,
 * verlauf: [{ commit, datum, betreff }] }`, sonst `{ datei, grund }`. Der Pfad kommt aus Plan oder Karte
 * und geht als eigenes Argument an git, nie ueber eine Shell; ausserhalb des Repos wird nichts gelesen.
 */
export function dateiAmStand({ repoRoot, commit, datei }) {
  const pfad = pfadImRepo(datei);
  if (pfad === null || pfad !== String(datei)) return { datei, grund: t("pfadUngueltig", { datei: String(datei ?? "") }) };
  try {
    const inhalt = inhaltPflicht(repoRoot, commit, pfad);
    const zeilen = ohneLeere(git(repoRoot, [...LOG, `--format=%H${FELD}%aI${FELD}%s`, `--max-count=${VERLAUF_MAX}`, commit, "--", pfad]).aus, "\n");
    const verlauf = zeilen.map((z) => {
      const [kennung, datum, ...betreff] = z.split(FELD);
      return { commit: kennung, datum, betreff: betreff.join(FELD) };
    });
    return { datei, inhalt, verlauf };
  } catch (err) {
    return { datei, grund: err instanceof NichtBelegt ? err.message : t("messungGescheitert", { fehler: err?.message ?? String(err) }) };
  }
}

// --- Veroeffentlichter Stand (E1) ---

const hauptzweig = (repoRoot, mainBranch) => String(mainBranch ?? (configVonPlatte(repoRoot)?.mainBranch || "main"));

/** Ob `commit` zu `origin/<mainBranch>` gehoert, wie es zuletzt geholt wurde; geholt wird hier nichts. */
export function standMessen({ repoRoot, mainBranch, commit }) {
  return messen(() => {
    const stand = standPruefen(repoRoot, commit);
    const zweig = `origin/${hauptzweig(repoRoot, mainBranch)}`;
    if (git(repoRoot, ["merge-base", "--is-ancestor", stand, `refs/remotes/${zweig}`], { ok: [0, 1] }).status !== 0) {
      abbruch("nichtVeroeffentlicht", { stand: kurz(stand), zweig });
    }
    return { beleg: `${stand} (${zweig})` };
  });
}

/**
 * Holt `origin/<mainBranch>` frisch und liefert `{ commit, zweig }`, sonst `{ grund }`: Der letzte
 * bekannte Stand ist kein Ersatz. Den Zweig nennt `mainBranch`, sonst die Config, sonst `main`. Der
 * Abruf laeuft in der abgesicherten Umgebung aus `netzVorbereiten` (kit/worktree.mjs).
 */
export async function standHolen({ repoRoot, mainBranch } = {}) {
  const zweig = hauptzweig(repoRoot, mainBranch);
  try {
    const ziel = `refs/remotes/origin/${zweig}`;
    const gueltig = !zweig.startsWith("-") && spawnSync("git", ["check-ref-format", `refs/heads/${zweig}`], { cwd: repoRoot }).status === 0;
    if (!gueltig) return { grund: t("zweigUngueltig", { zweig }) };
    // Erst beim Aufruf: Ein statischer Import zoege die Arbeitskopien in jeden Board-Aufruf.
    const { netzVorbereiten } = await import("../worktree.mjs");
    const { befund, env } = netzVorbereiten(repoRoot);
    if (befund) return { grund: t("holenGescheitert", { zweig, fehler: befund }) };
    const abruf = spawnSync("git", ["fetch", "-q", "origin", `+refs/heads/${zweig}:${ziel}`], {
      cwd: repoRoot, encoding: "utf-8", env, timeout: HOLEN_FRIST_MS,
    });
    if (abruf.error || abruf.status !== 0) {
      return { grund: t("holenGescheitert", { zweig, fehler: (abruf.stderr || abruf.error?.message || `exit ${abruf.status}`).trim() }) };
    }
    return { commit: git(repoRoot, ["rev-parse", "--verify", "--quiet", `${ziel}^{commit}`]).aus.trim(), zweig: `origin/${zweig}` };
  } catch (err) {
    return { grund: t("holenGescheitert", { zweig, fehler: err?.message ?? String(err) }) };
  }
}

// --- Stellen einer Aufgabe ---

const FELD_FUNDSTELLE = feldMuster({ Fundstelle: true });
const AUFGABE = ueberschriftZeile("aufgabe");
const ABSCHNITT = /^ {0,3}#{1,2}(?!#)\s/;
// Dateien ohne Verzeichnis gelten nur mit einer gaengigen Endung: `process.env` ist keine Datei.
const ENDUNGEN = new Set([
  "js", "cjs", "mjs", "jsx", "ts", "cts", "mts", "tsx", "json", "jsonc", "json5", "md", "yml", "yaml", "toml", "xml", "html", "htm",
  "css", "scss", "vue", "svelte", "sh", "bash", "ps1", "bat", "py", "rb", "go", "rs", "java", "kt", "kts", "cs", "php", "sql", "swift",
  "c", "h", "cpp", "hpp", "txt", "tsv", "csv", "svg", "png", "lock", "properties", "gradle", "tf",
]);
const MIT_ENDUNG = /\.[\p{L}\d]+$/u;
// Ein Bezeichner ohne Klammern zaehlt nur mit Binnengrossschreibung oder Unterstrich; `gruen` ist ein Wort.
const BEZEICHNER = /^[A-Za-z_$][\w$]*$/;
const istBezeichner = (wort) => BEZEICHNER.test(wort) && (wort.includes("_") || /[a-z\d][A-Z]/.test(wort));

/** `<pfad>[:<zeile>[-<bis>]]` in seinen Teilen. */
function ortZerlegen(ort) {
  const m = /^(.*?)(?::(\d+)(?:-\d+)?)?$/s.exec(ort);
  return { pfad: m[1], zeile: m[2] === undefined ? null : Number(m[2]) };
}

/** Der Pfad relativ zur Wurzel des Repos, aufgeraeumt; ausserhalb oder ohne Namen `null`. */
function pfadImRepo(datei) {
  const roh = String(datei ?? "");
  if (roh === "" || roh === "?" || roh.includes("\0") || roh.startsWith("/") || /^[a-z]:[\\/]/i.test(roh)) return null;
  const pfad = posix.normalize(roh).replace(/\/$/, "");
  return pfad === "." || pfad === ".." || pfad.startsWith("../") ? null : pfad;
}

/** Der Name der Funktion aus `name(…)` oder `objekt.name(…)`, sonst `null`. */
function aufrufName(wort) {
  if (!wort.includes("(") || !wort.endsWith(")")) return null;
  const name = wort.slice(0, wort.indexOf("(")).trim().split(".").at(-1);
  return BEZEICHNER.test(name) ? name : null;
}

/** Das Wort ohne Satzzeichen am Ende. */
function ohneSatzende(wort) {
  let ende = wort.length;
  while (ende > 0 && ".:!?".includes(wort[ende - 1])) ende -= 1;
  return wort.slice(0, ende);
}

/** Ob ein Wort aus `## Aufgabe` eine Datei nennt. Innerhalb von Backticks genuegt ein `/`. */
function nenntDatei(wort, inBackticks) {
  const { pfad } = ortZerlegen(wort);
  if (pfad.includes("://") || /^[/~]/.test(pfad)) return false;
  if (!pfad.includes("/")) return pfad.includes(".") && ENDUNGEN.has(pfad.split(".").at(-1).toLowerCase());
  return inBackticks || MIT_ENDUNG.test(pfad);
}

/** Die Dateien und Funktionen einer Zeile aus `## Aufgabe`, in ihrer Reihenfolge. */
function nennungen(zeile) {
  const dateien = [];
  const funktionen = [];
  const woerter = (teil) => teil.split(/[\s()[\]{}<>"'„“”,;`]+/).map(ohneSatzende).filter((w) => w !== "" && nenntDatei(w, false));
  zeile.split("`").forEach((teil, i, teile) => {
    const inBackticks = i % 2 === 1 && i < teile.length - 1;
    const wort = teil.trim();
    const aufruf = inBackticks ? aufrufName(wort) : null;
    if (!inBackticks) dateien.push(...woerter(teil));
    else if (aufruf !== null) funktionen.push(aufruf);
    else if (istBezeichner(wort)) funktionen.push(wort);
    else if (/\s/.test(wort)) dateien.push(...woerter(teil));
    else if (nenntDatei(wort, true)) dateien.push(wort);
  });
  return { dateien, funktionen };
}

/**
 * Die Stellen einer Aufgabe, so wie die Fundkarten des Kits sie schreiben: die Zeilen `Fundstelle:`
 * und `Beleg: Stelle <datei>:<zeile> „<Passage>“` ausserhalb eines Codeblocks und die Dateien und
 * Funktionen aus `## Aufgabe`. Liefert `{ dateien: [{ datei, zeile, passagen }], funktionen,
 * unlesbar }`. Ein Beleg gehoert zur Fundstelle davor, wenn beide dieselbe Datei nennen. `unlesbar`
 * traegt die Angaben, aus denen kein Pfad im Repo wird; mit einer davon ist nichts belegt.
 * `wurzeln` sind die Verzeichnisse, in denen das Ziel eines Links liegen darf.
 */
export function stellenLesen(inhalt, { wurzeln = [] } = {}) {
  const zeilen = String(inhalt ?? "").split(/\r\n|\r|\n/);
  const imCode = imCodeblock(zeilen);
  const dateien = [];
  const funktionen = new Set();
  const unlesbar = [];

  const eintragen = (roh, zeile, angabe) => {
    const datei = pfadImRepo(roh);
    if (datei === null) {
      unlesbar.push(angabe);
      return null;
    }
    let stelle = dateien.find((s) => s.datei === datei && (zeile === null || s.zeile === null || s.zeile === zeile));
    if (stelle === undefined) {
      stelle = { datei, zeile, passagen: [] };
      dateien.push(stelle);
    }
    stelle.zeile ??= zeile;
    return stelle;
  };

  let fundstelle = null;
  let inAufgabe = false;
  zeilen.forEach((zeile, i) => {
    if (!imCode[i] && ABSCHNITT.test(zeile)) inAufgabe = AUFGABE.test(zeile);
    if (inAufgabe) {
      const genannt = nennungen(zeile);
      for (const ort of genannt.dateien) {
        const { pfad, zeile: nr } = ortZerlegen(ort);
        eintragen(pfad, nr, ort);
      }
      genannt.funktionen.forEach((f) => funktionen.add(f));
    }
    if (imCode[i]) return;
    const feld = FELD_FUNDSTELLE.exec(zeile);
    if (feld) {
      const ort = fundstelleLesen(feld[2], wurzeln).fundstelle ?? "";
      const { pfad, zeile: nr } = ortZerlegen(ort);
      fundstelle = eintragen(pfad, nr, feld[2]);
      return;
    }
    if (!/^\s*(?:[-*]\s+)?(?:Beleg|Evidence)\s*:/.test(zeile)) return;
    const beleg = belegLesen([zeile]);
    if (beleg?.form !== "stelle") return;
    const ziel = fundstelle !== null && fundstelle.datei === pfadImRepo(beleg.datei)
      ? fundstelle
      : eintragen(beleg.datei, beleg.zeile, `${beleg.datei}:${beleg.zeile}`);
    const passage = beleg.wortlaut.trim();
    if (ziel !== null && !ziel.passagen.includes(passage)) ziel.passagen.push(passage);
  });
  return { dateien, funktionen: [...funktionen], unlesbar };
}

/** Wirft, wenn die Aufgabe eine nicht lesbare Stelle nennt. */
function lesbarPruefen(stellen) {
  if (stellen.unlesbar.length > 0) abbruch("angabeUnlesbar", { angabe: stellen.unlesbar[0] });
}

const ortText = ({ datei, zeile }) => (zeile === null || zeile === undefined ? datei : `${datei}:${zeile}`);

// --- Passage pruefen (E7) ---

/** Beleg und Zeile, an der `passage` woertlich in `datei` am Commit steht; sonst Abbruch. */
function passageFinden(repoRoot, stand, roh, passage) {
  const datei = pfadImRepo(roh) ?? abbruch("angabeUnlesbar", { angabe: String(roh) });
  const gesucht = String(passage ?? "").replaceAll("\r\n", "\n").trim();
  if (gesucht === "") abbruch("passageLeer");
  const inhalt = inhaltPflicht(repoRoot, stand, datei);
  const ab = inhalt.indexOf(gesucht);
  if (ab < 0) abbruch("passageFehlt", { passage: gesucht, datei, stand: kurz(stand) });
  const zeile = inhalt.slice(0, ab).split("\n").length;
  return { beleg: t("passageDa", { passage: gesucht, datei, zeile, stand: kurz(stand) }), zeile };
}

/** Ob `passage` woertlich in `datei` am veroeffentlichten Commit steht (E7); belegt mit ihrer ersten `zeile`. */
export function passageMessen({ repoRoot, commit, datei, passage }) {
  return messen(() => passageFinden(repoRoot, standPruefen(repoRoot, commit), datei, passage));
}

// --- Schon behoben bei einem Fund (E2) ---

/** Der Text ohne das, was ein Formatierer aendert: Leerraum, Art der Anfuehrungszeichen, `;` und `,`. */
const kompakt = (s) => s.replaceAll(/[\s;,]+/g, "").replaceAll(/['`]/g, "\"");

/** Der juengste Commit bis `stand`, der `passage` aus `datei` entfernt hat; sonst Abbruch. */
function entfernenderCommit(repoRoot, stand, datei, passage) {
  const beruehrt = commitsAus(repoRoot, [`-S${passage}`, stand, "--", datei]);
  if (beruehrt.length === 0) abbruch("nieInHistorie", { passage, datei });
  const traegt = (commit) => inhaltAm(repoRoot, commit, datei)?.includes(passage) === true;
  return beruehrt.find((c) => !traegt(c) && hatVorgaenger(repoRoot, c) && traegt(`${c}^`)) ?? abbruch("keinEntfernen", { passage, datei });
}

/** Misst eine zitierte Passage: fehlt heute, stand frueher da, ein Commit hat sie entfernt. */
function passageEntfernt(repoRoot, stand, datei, passage) {
  const heute = inhaltPflicht(repoRoot, stand, datei);
  if (heute.includes(passage)) abbruch("stehtNoch", { passage, datei, stand: kurz(stand) });
  if (kompakt(passage) === "" || kompakt(heute).includes(kompakt(passage))) abbruch("nurUmformatiert", { passage, datei });
  const commit = entfernenderCommit(repoRoot, stand, datei, passage);
  const betreff = git(repoRoot, [...LOG, "-1", "--format=%s", commit]).aus.trim();
  const karte = BETREFF_KARTE.exec(betreff)?.[1] ?? null;
  return { karte, beleg: t(karte === null ? "entfernt" : "entferntKarte", { passage, datei, commit: kurz(commit), karte }) };
}

/**
 * „Schon behoben“ bei einem Fund (E2): an jeder genannten Datei stand jede zitierte Passage in der
 * Historie, fehlt heute in der ganzen Datei, ein veroeffentlichter Commit hat sie entfernt, und die
 * mitgegebene heutige Passage steht woertlich dort. `stellen` kommt aus `stellenLesen`, `heutige`
 * ist `[{ datei, passage }]`. Belegt traegt das Ergebnis `karten`, die Nummern aus den entfernenden
 * Commits.
 */
export function behobenMessen({ repoRoot, commit, stellen, heutige }) {
  return messen(() => {
    const stand = standPruefen(repoRoot, commit);
    lesbarPruefen(stellen);
    if (stellen.dateien.length === 0) abbruch("keineDatei");
    const belege = [];
    const karten = new Set();
    for (const stelle of stellen.dateien) {
      const { datei, passagen } = stelle;
      if (passagen.length === 0) abbruch("ohneZitat", { stelle: ortText(stelle) });
      for (const passage of passagen) {
        const entfernt = passageEntfernt(repoRoot, stand, datei, passage);
        belege.push(entfernt.beleg);
        if (entfernt.karte !== null) karten.add(entfernt.karte);
      }
      const dort = (heutige ?? []).filter((h) => pfadImRepo(h?.datei) === datei);
      if (dort.length === 0) abbruch("ohneHeutige", { datei });
      belege.push(...dort.map((h) => passageFinden(repoRoot, stand, datei, h.passage).beleg));
    }
    return { beleg: [...new Set(belege)].join("\n"), karten: [...karten] };
  });
}

// --- Schon behoben bei einer roten Pruefung (E3) ---

function jsonLesen(repoRoot, name) {
  try {
    return JSON.parse(readFileSync(join(repoRoot, ".claude", name), "utf-8"));
  } catch {
    return null; // fehlt oder kaputt: kein Ergebnis
  }
}

const liste = (wert) => (Array.isArray(wert) ? wert : []);

/** Gruen und Rot des Kommandos aus den Pruefungen je Karte, die genau diesen Commit ausgewertet haben. */
function ausKartenpruefung(repoRoot, stand, cmd) {
  const daten = jsonLesen(repoRoot, "kartenpruefung.json");
  const ausgewertet = [daten?.pruefung, ...liste(daten?.pruefungen)]
    .filter((p) => p?.commit === stand && ["gruen", "rot"].includes(p.ergebnis));
  return { gruen: ausgewertet.some((p) => liste(p.gruen).includes(cmd)), rot: ausgewertet.some((p) => liste(p.rot).includes(cmd)) };
}

/**
 * Ob die Zusammenfassung von checks.mjs genau den Baum des Commits geprueft hat. Sie nennt keinen
 * Commit, sondern ihre Basis und je seither geaenderter Datei den Blob: Beides zusammen muss den
 * Baum ergeben.
 */
function zusammenfassungGilt(repoRoot, stand, daten) {
  const { basis, hashes } = daten;
  if (!COMMIT_KENNUNG.test(String(basis ?? "")) || hashes === null || typeof hashes !== "object") return false;
  if (git(repoRoot, ["rev-parse", "--verify", "--quiet", `${basis}^{commit}`], { ok: [0, 1, 128] }).status !== 0) return false;
  const geaendert = ohneLeere(git(repoRoot, ["diff-tree", "-r", "-z", "--name-only", "--no-renames", basis, stand]).aus, "\0");
  if (geaendert.some((pfad) => !Object.hasOwn(hashes, pfad))) return false;
  const pfade = Object.keys(hashes);
  if (pfade.length === 0) return true;
  if (pfade.some((p) => p.includes("\n"))) return false;
  const blobs = git(repoRoot, ["cat-file", "--batch-check=%(objectname)"], { input: pfade.map((p) => `${stand}:${p}\n`).join("") }).aus.split("\n");
  return pfade.every((p, i) => (hashes[p] === null ? blobs[i].endsWith(" missing") : blobs[i] === hashes[p]));
}

/** Gruen und Rot des Kommandos aus der Zusammenfassung. Ein Teillauf, ein Wackler und ein behaltenes Ergebnis zaehlen nicht. */
function ausZusammenfassung(repoRoot, stand, cmd) {
  const daten = jsonLesen(repoRoot, "checks-summary.json");
  const eintraege = liste(daten?.laufen).filter((e) => e?.cmd === cmd);
  if (eintraege.length === 0 || daten.abgeschlossen !== true || !zusammenfassungGilt(repoRoot, stand, daten)) return { gruen: false, rot: false };
  const ganz = (e) => !e.gewackelt && e.behalten !== true && (e.gefahren === undefined || e.gefahren === cmd);
  return { gruen: eintraege.some((e) => e.ergebnis === "gruen" && ganz(e)), rot: eintraege.some((e) => e.ergebnis === "rot") };
}

function gruenBelegen(repoRoot, stand, cmd) {
  const quellen = [ausKartenpruefung(repoRoot, stand, cmd), ausZusammenfassung(repoRoot, stand, cmd)];
  if (quellen.some((q) => q.rot)) abbruch("auchRot", { cmd, stand: kurz(stand) });
  if (!quellen.some((q) => q.gruen)) abbruch("keinGruen", { cmd, stand: kurz(stand) });
  return t("gruen", { cmd, stand: kurz(stand) });
}

const regexText = (s) => s.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);

// Die Saetze, mit denen kit/night/integration.mjs den roten Commit an die Karte schreibt.
const ROTER_STAND = Object.values(TEXTE).flatMap((x) => [x.ursacheKontext, x.ursacheErneut])
  .map((satz) => new RegExp(regexText(satz.split("{commit}")[0]) + "([0-9a-f]{7,64})", "g"));
// Der feste Schluss des Satzes, mit dem kit/board/reparatur.mjs die Karte zu einem Wackler einleitet.
const WACKLER_SATZ = Object.values(REPARATUR_TEXTE).map((x) => x.wacklerKontext.split("{cmd}")[1]);

/** Der Beleg, dass eine Ursache in `datei` behoben ist: ein Commit mit der Nummer der Aufgabe oder eine Aenderung nach dem roten Stand. */
function testursacheBelegen(repoRoot, stand, karte, datei) {
  const nummer = /^#?(\d+)$/.exec(String(karte.id ?? ""))?.[1];
  if (nummer !== undefined) {
    const zeilen = ohneLeere(git(repoRoot, [...LOG, "--format=%H %s", "--fixed-strings", `--grep=(Issue #${nummer})`, stand]).aus, "\n");
    const treffer = zeilen.find((z) => BETREFF_KARTE.exec(z)?.[1] === nummer);
    if (treffer) return t("testNummer", { commit: kurz(treffer) });
  }
  const rote = [...new Set(ROTER_STAND.flatMap((muster) => [...String(karte.text ?? "").matchAll(muster)].map((m) => m[1])))];
  if (rote.length === 0) abbruch("ohneRotenStand", { datei });
  let juengster = null;
  for (const rot of rote) {
    const voll = standPruefen(repoRoot, rot);
    [juengster] = commitsAus(repoRoot, [`${voll}..${stand}`, "--", datei]);
    // Derselbe Inhalt unter anderem Commit, etwa nach einem Rebase, ist keine Aenderung.
    const gleich = git(repoRoot, ["diff-tree", "-r", "-z", "--name-only", "--no-renames", voll, stand, "--", datei]).aus === "";
    if (juengster === undefined || gleich) abbruch("testUnveraendert", { datei, commit: kurz(rot) });
  }
  return t("testGeaendert", { datei, rot: rote.map(kurz).join(", "), commit: kurz(juengster) });
}

/**
 * „Schon behoben“ bei einer roten Pruefung (E3), fuer `karte` mit `id`, `titel` und `text` (Body und
 * Kommentare). Nur mit einer Zeile `Reparatur:` oder `Ursache:`, und nur, wenn jedes dort genannte
 * Pruefkommando am Commit gruen ausgewertet vorliegt. Nennt die Ursache eine Testdatei, dazu eine
 * Behebung an ihr. Eine Karte zu einem Wackler geht nie auf diesem Weg. Gefahren wird nichts.
 */
export function pruefungMessen({ repoRoot, commit, karte }) {
  return messen(() => {
    const stand = standPruefen(repoRoot, commit);
    const inhalt = String(karte.text ?? "");
    if (istWacklerKarte(karte.titel) || WACKLER_SATZ.some((satz) => inhalt.includes(satz))) abbruch("wackler");
    const zeilen = inhalt.split(/\r\n|\r|\n/);
    const imCode = imCodeblock(zeilen);
    const frei = zeilen.filter((_, i) => !imCode[i]).join("\n");
    const ursachen = ["reparatur", "ursache"].flatMap((sache) => markerWerte(frei, sache, { eingerueckt: false })).map((u) => u.trim());
    if (ursachen.length === 0) abbruch("ohneUrsache");
    const belege = new Set();
    for (const ursache of ursachen) {
      const { cmd, testdatei } = ursacheZerlegen(ursache);
      belege.add(gruenBelegen(repoRoot, stand, cmd));
      const tests = testdatei === null ? testdateienAus(cmd).filter((d) => !/[*?[{]/.test(d)) : [testdatei];
      for (const datei of tests) belege.add(testursacheBelegen(repoRoot, stand, karte, datei));
    }
    return { beleg: [...belege].join("\n") };
  });
}

// --- Behebung nach einer Meldung (Plan #3884, A6) ---

/**
 * Ob der juengste Commit zur Karte `nummer` am veroeffentlichten Stand nach `seit` (Millisekunden) entstand; er
 * nennt sie im Betreff. Ist er eine Ruecknahme oder ist `seit` keine Zeit, ist nichts belegt.
 */
export function nachherBehobenMessen({ repoRoot, commit, nummer, seit }) {
  return messen(() => {
    const stand = standPruefen(repoRoot, commit);
    const { aus } = git(repoRoot, [...LOG, `--format=%H${FELD}%cI${FELD}%s`, "--fixed-strings", `--grep=(Issue #${nummer})`, stand]);
    const juengster = ohneLeere(aus, "\n").map((z) => z.split(FELD)).find(([, , ...betreff]) => BETREFF_KARTE.exec(betreff.join(FELD))?.[1] === nummer);
    if (juengster === undefined) abbruch("karteOhneCommit", { nummer, stand: kurz(stand) });
    const [kennung, zeit, betreff] = juengster;
    if (betreff.startsWith("Revert ")) abbruch("karteZurueckgenommen", { nummer, commit: kurz(kennung) });
    // Mit `>` gemessen: Ist eine der Zeiten nicht lesbar (`NaN`), ist nichts belegt.
    const juenger = Date.parse(zeit) > seit;
    if (!juenger) abbruch("karteCommitZuAlt", { nummer, commit: kurz(kennung) });
    return { beleg: t("karteBehoben", { nummer, commit: kurz(kennung) }) };
  });
}

// --- Gegenstand entfallen (E4) ---

/** Der heutige Name von `datei`, wenn git zwischen zwei Commits eine Umbenennung erkennt, sonst `null`. */
function umbenanntIn(repoRoot, von, bis, datei) {
  const felder = git(repoRoot, ["diff-tree", "-r", "-z", "-M", "-l0", "--diff-filter=R", "--name-status", von, bis]).aus.split("\0");
  for (let i = 0; i + 2 < felder.length; i += 3) if (felder[i + 1] === datei) return felder[i + 2];
  return null;
}

/** Der Beleg, dass es `datei` einmal gab und heute nicht mehr gibt, auch nicht unter anderem Namen. */
function dateiEntfallen(repoRoot, stand, datei) {
  if (eintragAm(repoRoot, stand, datei) !== null) abbruch("dateiNoch", { datei, stand: kurz(stand) });
  const [geloescht] = commitsAus(repoRoot, ["-1", "--diff-filter=D", stand, "--", datei]);
  if (geloescht === undefined) abbruch("dateiNie", { datei });
  const vorher = `${geloescht}^`;
  if (eintragAm(repoRoot, vorher, datei)?.art === "tree") abbruch("verzeichnis", { datei });
  // Gegen den loeschenden Commit und gegen heute: Loeschen und Neuanlegen koennen zwei Commits sein.
  const neu = umbenanntIn(repoRoot, vorher, geloescht, datei) ?? umbenanntIn(repoRoot, vorher, stand, datei);
  if (neu !== null) abbruch("dateiUmbenannt", { datei, neu });
  return t("dateiEntfallen", { datei, stand: kurz(stand), commit: kurz(geloescht) });
}

/** Die erste Datei, in der `wort` am Commit als ganzes Wort steht, sonst `null`. */
function dateiMitWort(repoRoot, commit, wort) {
  const { aus } = git(repoRoot, ["grep", "-z", "-l", "-w", "-F", "--no-textconv", "--full-name", "-e", wort, commit, "--"], { ok: [0, 1] });
  return ohneLeere(aus, "\0")[0]?.slice(commit.length + 1) ?? null;
}

/** Der Beleg, dass `funktion` einmal vorkam und heute in keiner Datei mehr steht. */
function funktionEntfallen(repoRoot, stand, funktion) {
  const datei = dateiMitWort(repoRoot, stand, funktion);
  if (datei !== null) abbruch("funktionNoch", { funktion, stand: kurz(stand), datei });
  // `-S` findet auch Teilworte (`pruefenAlles` fuer `pruefen`); ein Ausdruck mit Wortgrenzen brauchte
  // ueber eine lange Historie Minuten. Darum prueft erst der Vorgaenger jedes Treffers das ganze Wort.
  const beruehrt = commitsAus(repoRoot, [`-S${funktion}`, stand]);
  const entfernt = beruehrt.slice(0, KANDIDATEN_MAX).find((c) => hatVorgaenger(repoRoot, c)
    && dateiMitWort(repoRoot, `${c}^`, funktion) !== null);
  if (entfernt === undefined) abbruch(beruehrt.length > KANDIDATEN_MAX ? "funktionOffen" : "funktionNie", { funktion });
  return t("funktionEntfallen", { funktion, stand: kurz(stand), commit: kurz(entfernt) });
}

/**
 * „Gegenstand entfallen“ (E4): jede genannte Datei und Funktion stand frueher im veroeffentlichten
 * Hauptzweig und fehlt dort heute, ohne Umbenennung; eine Funktion steht auch in keiner anderen
 * Datei mehr. Bleibt eine uebrig, ist der Grund nicht belegt. `stellen` kommt aus `stellenLesen`.
 */
export function entfallenMessen({ repoRoot, commit, stellen }) {
  return messen(() => {
    const stand = standPruefen(repoRoot, commit);
    lesbarPruefen(stellen);
    const dateien = [...new Set(stellen.dateien.map((s) => pfadImRepo(s.datei) ?? abbruch("angabeUnlesbar", { angabe: String(s.datei) })))];
    if (dateien.length + stellen.funktionen.length === 0) abbruch("keineStelle");
    const belege = dateien.map((datei) => dateiEntfallen(repoRoot, stand, datei));
    belege.push(...stellen.funktionen.map((funktion) => funktionEntfallen(repoRoot, stand, funktion)));
    return { beleg: belege.join("\n") };
  });
}
