// SPDX-License-Identifier: MIT
/**
 * board/fester-ort.mjs — der feste Ort des Worktrees zum Veroeffentlichen eines Projekts
 * (Issue #2683, #2756, #2940): `<basis>/<basename des Repos>-<kennung>/`, die Basis
 * `~/.cache/claude-workflow-kit/worktrees` oder `KIT_ARBEITSBEREICHE` (nur Tests).
 *
 * Eine reine Rechnung, die keinen Ordner anlegt. Zwei Stellen brauchen sie: `wurzelFuer` in
 * board/arbeitskopie.mjs legt den Worktree dort an, und der Installer traegt genau diesen
 * Ordner in die Schreibliste der Sandbox in `.claude/settings.local.json` ein (Issue #2940) —
 * je Rechner, weil die Kennung am Ablageort des Repos haengt.
 *
 * Ordnername und Kennung allein liefert `projektKennung`. Sie benennt auch die Datei mit dem
 * Zugang des Kits fuer ein Projekt, `kitTokenDateiFuer` in board/arbeitskopie.mjs (Issue #3563).
 *
 * Dieser Teil importiert nur `node:*`. Der Installer laedt ihn ueber `ladeTeil` als `data:`-URL,
 * ohne Nachbarn.
 *
 * QUELLE DER WAHRHEIT: Diese Datei wird im Kit-Repo (claude-workflow-kit) gepflegt.
 * Aenderungen ausschliesslich hier vornehmen, danach `node tools/sync-blobs.mjs`.
 */

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";

/** Der gemeinsame Ordner aller Projekte fuer den festen Ort (Issue #2683). */
export function festeBasis(env = process.env) {
  return env.KIT_ARBEITSBEREICHE || join(homedir(), ".cache", "claude-workflow-kit", "worktrees");
}

/** Der Pfad ohne Symlinks, soweit es ihn gibt, sonst normalisiert. */
function echterPfad(pfad) {
  try {
    return realpathSync(pfad);
  } catch {
    return resolve(pfad);
  }
}

/**
 * `<ordnername>-<kennung>` des Projekts `repoRoot`. Die Kennung sind die ersten 12 Hex-Zeichen von
 * SHA-256 ueber den kanonischen Pfad des Repos (Issue #2756); sie trennt gleichnamige Projekte.
 */
export function projektKennung(repoRoot) {
  const kanonisch = echterPfad(resolve(repoRoot));
  const kennung = createHash("sha256").update(kanonisch).digest("hex").slice(0, 12);
  return `${basename(kanonisch)}-${kennung}`;
}

/** Der Ordner des Projekts `repoRoot` unter der festen Basis, nicht angelegt. */
export function festerOrtFuer(repoRoot, env = process.env) {
  return join(festeBasis(env), projektKennung(repoRoot));
}

/**
 * Die Hauptkopie des verknuepften Worktrees `wurzel`, oder null. Wie `hauptkopieVonWorktree` in
 * kit/board/arbeitskopie.mjs, aber mit zwei Proben gegen einen umgebogenen `.git`-Verweis (Issue
 * #2790): Das git-Verzeichnis des Worktrees muss unter `<common>/worktrees/` liegen, wohin die
 * Sitzung nicht schreibt, und seine Datei `gitdir` muss auf genau diesen Worktree zurueckzeigen.
 * Bis Issue #3653 stand sie in kit/board/grundlagen.mjs; seither rechnet auch der Lieferstand
 * (board/lieferstand.mjs) seinen Schluessel daraus.
 */
export function hauptkopieDesWorktrees(wurzel) {
  const res = spawnSync("git", ["rev-parse", "--git-dir", "--git-common-dir"], { cwd: wurzel, encoding: "utf-8" });
  if (res.status !== 0 || typeof res.stdout !== "string") return null;
  const [gitDir, commonDir] = res.stdout.split("\n").map((zeile) => zeile.trim());
  if (!gitDir || !commonDir) return null;
  const git = echterPfad(resolve(wurzel, gitDir));
  const common = echterPfad(resolve(wurzel, commonDir));
  if (git === common || dirname(git) !== join(common, "worktrees")) return null;
  let rueck;
  try {
    rueck = readFileSync(join(git, "gitdir"), "utf-8").trim();
  } catch {
    return null;
  }
  if (echterPfad(resolve(git, rueck)) !== echterPfad(join(wurzel, ".git"))) return null;
  return dirname(common);
}
