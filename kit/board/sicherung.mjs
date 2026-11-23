// SPDX-License-Identifier: MIT
/**
 * board/sicherung.mjs — das Sichern des lokalen Stands auf den eigenen Sicherungszweig
 * `sicherung/<rechner>` (Issue #2467, Plan #2461 E2, E4, E5, E6, E7).
 *
 * `sichern` prueft die Voraussetzungen (Code-Host GitHub, ein `origin`, mit Build-Dienst der
 * Schutz von Haupt- und Veroeffentlichungszweig), liest die Workflows am zu sichernden Commit
 * und pusht nur, wenn keiner auf den Sicherungszweig anspringt oder ihn ausliefern kann — und
 * dann ausschliesslich auf den eigenen Sicherungszweig, ueber `pushRefMitLease` im Adapter.
 * Jede Ablehnung laesst den Server unveraendert. Geloescht wird der Zweig nie: Ein Loeschen
 * loeste `delete`-Ausloeser aus.
 *
 * Das Kommando `code backup`, der Runner und `push main` rufen dieselbe Funktion. Das Sichern
 * ist Community: Dieser Teil laedt keinen Pro-Teil und importiert nie aus kit/night/.
 *
 * Ein Teil von kit/board.mjs. Dieser Teil importiert nie aus dem Einstieg: Der Einstieg laedt
 * die Teile, ein Rueckimport waere ein Zyklus.
 *
 * QUELLE DER WAHRHEIT: Diese Datei wird im Kit-Repo (claude-workflow-kit) gepflegt.
 * Aenderungen ausschliesslich hier vornehmen, danach `node tools/sync-blobs.mjs`.
 */

import { spawnSync } from "node:child_process";

import { pushRefMitLease } from "./adapter.mjs";
import { projektSprache, text, zweigPraefix } from "./namen.mjs";
import { rechnerErmitteln, rechnerKennung } from "./rechner.mjs";
import { schutzZustand } from "./schutz.mjs";
import { WORKFLOWS, sicherungsLuecken } from "./workflow-ausloeser.mjs";

// Die Texte an den Menschen liegen unter kit/texte/board-sicherung.mjs.
import { TEXTE } from "../texte/board-sicherung.mjs";

export { TEXTE };

/** Ein Text dieses Teils in der Projektsprache. */
const t = (schluessel, werte) => text(TEXTE, schluessel, werte);

// Die Ausgabe von `git show` traegt eine ganze Workflow-Datei.
const PUFFER = 16 * 1024 * 1024;

/** git im Verzeichnis `cwd`: gibt die Ausgabe ungekuerzt zurueck, wirft bei einem Exitcode ungleich 0. */
function gitIn(cwd) {
  return (args) => {
    const res = spawnSync("git", args, { cwd, encoding: "utf-8", maxBuffer: PUFFER });
    if (res.error) throw res.error;
    if (res.status !== 0) throw new Error((res.stderr || res.stdout || "").trim() || `git ${args[0]}: Exitcode ${res.status}`);
    return res.stdout ?? "";
  };
}

/**
 * Der Sicherungszweig dieses Rechners (E6, E7): das Praefix der Projektsprache aus
 * kit/board/namen.mjs und die Kennung des Rechners aus `pushPruefung.machine`, sonst aus
 * `.claude/rechner.json` unter `repoRoot`.
 */
export function sicherungszweig(config, sprache = projektSprache(config), { repoRoot = process.cwd() } = {}) {
  const rechner = config?.pushPruefung?.machine || rechnerErmitteln({ repoRoot });
  return `${zweigPraefix("sicherungszweig", sprache)}${rechnerKennung(rechner)}`;
}

/**
 * Die Voraussetzungen des Sicherns (E4), in dieser Reihenfolge: (1) `codeHost` ist `github`,
 * (2) es gibt ein `origin`, (3) nur mit Build-Dienst meldet `schutzZustand` Haupt- und
 * Veroeffentlichungszweig als geschuetzt. `{ ok: true }` oder `{ ok: false, grund }`.
 */
export async function voraussetzungen(config, host, { cwd = process.cwd(), git = gitIn(cwd) } = {}) {
  const codeHost = config?.codeHost ?? "github";
  if (codeHost !== "github") return { ok: false, grund: t("codeHost", { host: codeHost }) };
  try {
    git(["remote", "get-url", "origin"]);
  } catch {
    return { ok: false, grund: t("keinOrigin") };
  }
  if (config?.pushPruefung?.ort !== "buildDienst") return { ok: true };
  let zustand;
  try {
    // Der ungepruefte Kopf des Hauptzweigs aendert `geschuetzt` nicht; er wird nicht gefragt.
    zustand = await schutzZustand(host, config, { kopfVon: () => null });
  } catch (e) {
    return { ok: false, grund: t("schutzNichtPruefbar", { fehler: e.message }) };
  }
  if (!zustand.geschuetzt) return { ok: false, grund: t("schutzFehlt", { fehlt: zustand.fehlt.join("; ") }) };
  return { ok: true };
}

/**
 * Die Workflows am Commit (E2): je Datei `.yml` oder `.yaml` direkt unter `.github/workflows/`
 * ein `{ datei, text }`, `text` null, wenn sie nicht lesbar ist. GitHub nimmt fuer Push und
 * Handstart diese Fassung, nicht die im Arbeitsverzeichnis.
 */
export function workflowsAmCommit(commit, { cwd = process.cwd(), git = gitIn(cwd) } = {}) {
  const eintraege = git(["ls-tree", "-z", commit, `${WORKFLOWS}/`]).split("\0").filter(Boolean);
  return eintraege
    .map((eintrag) => {
      const tab = eintrag.indexOf("\t");
      return { typ: eintrag.slice(0, tab).split(" ")[1], datei: eintrag.slice(tab + 1) };
    })
    .filter(({ typ, datei }) => typ === "blob" && /\.ya?ml$/.test(datei))
    .map(({ datei }) => {
      try {
        return { datei, text: git(["show", `${commit}:${datei}`]) };
      } catch {
        return { datei, text: null };
      }
    });
}

/** Der Stand von `refs/heads/<zweig>` auf origin, oder null, wenn der Zweig fehlt. */
function standAufOrigin(git, zweig) {
  const ref = `refs/heads/${zweig}`;
  const zeile = git(["ls-remote", "origin", ref]).split("\n").find((z) => z.endsWith(`\t${ref}`));
  return zeile ? zeile.split("\t")[0] : null;
}

/** Ist `vorfahr` ein Vorfahr von `commit` (oder derselbe)? Ein unbekannter Stand ist es nicht. */
function istVorfahr(git, vorfahr, commit) {
  try {
    git(["merge-base", "--is-ancestor", vorfahr, commit]);
    return true;
  } catch {
    return false;
  }
}

/**
 * Sichert `commit` auf den eigenen Sicherungszweig (E2, E4, E5). Rueckgabe
 * `{ ok, zweig, commit, ersetzt, grund, luecken }`: `luecken` je Workflow und Ausloeser ein
 * `{ datei, ausloeser }`, `ersetzt` true, wenn die bisherige Sicherung nicht im Commit enthalten
 * war und mit Lease ersetzt wurde. Jede Ablehnung laesst den Server unveraendert.
 */
export async function sichern({ commit, config, host, cwd = process.cwd(), git = gitIn(cwd) } = {}) {
  const zweig = sicherungszweig(config, projektSprache(config), { repoRoot: cwd });
  const ergebnis = { ok: false, zweig, commit, ersetzt: false, grund: null, luecken: [] };
  const abgelehnt = (grund, mehr = {}) => ({ ...ergebnis, ...mehr, grund });

  const vorher = await voraussetzungen(config, host, { git });
  if (!vorher.ok) return abgelehnt(vorher.grund);

  let sha;
  try {
    sha = git(["rev-parse", "--verify", "--quiet", `${commit}^{commit}`]).trim();
  } catch {
    return abgelehnt(t("commitUnbekannt", { commit }));
  }

  const ziele = { main: config?.mainBranch || "main", production: config?.productionBranch || "production" };
  const luecken = sicherungsLuecken(workflowsAmCommit(sha, { git }), zweig, ziele);
  if (luecken.length > 0) {
    const liste = luecken.map((l) => t("luecke", l)).join("; ");
    return abgelehnt(t("luecken", { liste }), { commit: sha, luecken });
  }

  let bisher;
  try {
    bisher = standAufOrigin(git, zweig);
  } catch (e) {
    return abgelehnt(t("serverUnlesbar", { fehler: e.message }), { commit: sha });
  }
  const ersetzt = bisher !== null && !istVorfahr(git, bisher, sha);
  try {
    pushRefMitLease(sha, zweig, ersetzt ? bisher : null, { erlaubt: zweig, config, ausfuehren: git });
  } catch (e) {
    return abgelehnt(t("pushGescheitert", { zweig, fehler: e.message }), { commit: sha });
  }
  return { ...ergebnis, ok: true, commit: sha, ersetzt };
}

/** Traegt das Arbeitsverzeichnis Aenderungen, die noch nicht festgeschrieben sind? Sie sichert `code backup` nicht. */
export function offeneAenderungen({ cwd = process.cwd(), git = gitIn(cwd) } = {}) {
  try {
    return git(["status", "--porcelain"]).trim() !== "";
  } catch {
    return false;
  }
}

/**
 * Die Meldung von `code backup` an die Sitzung (Issue #2468): gesichert mit Zweig, Commit und ob
 * die bisherige Sicherung ersetzt wurde, sonst abgelehnt mit Grund, bei Luecken je Workflow und
 * Ausloeser eine Zeile. `offen` haengt an eine Sicherung den Hinweis auf nicht festgeschriebene
 * Aenderungen.
 */
export function sicherungsMeldung(ergebnis, { offen = false } = {}) {
  if (!ergebnis.ok) {
    if (ergebnis.luecken.length === 0) return t("nichtGesichert", { grund: ergebnis.grund });
    return [t("lueckenKopf"), ...ergebnis.luecken.map((l) => t("lueckeZeile", l))].join("\n");
  }
  const zeilen = [t(ergebnis.ersetzt ? "gesichertErsetzt" : "gesichert", { commit: ergebnis.commit.slice(0, 12), zweig: ergebnis.zweig })];
  if (offen) zeilen.push(t("offeneAenderungen"));
  return zeilen.join("\n");
}
