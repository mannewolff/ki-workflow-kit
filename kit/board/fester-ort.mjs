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
 * Dieser Teil importiert nur `node:*`. Der Installer laedt ihn ueber `ladeTeil` als `data:`-URL,
 * ohne Nachbarn.
 *
 * QUELLE DER WAHRHEIT: Diese Datei wird im Kit-Repo (claude-workflow-kit) gepflegt.
 * Aenderungen ausschliesslich hier vornehmen, danach `node tools/sync-blobs.mjs`.
 */

import { createHash } from "node:crypto";
import { realpathSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join, resolve } from "node:path";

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
 * Der Ordner des Projekts `repoRoot` unter der festen Basis, nicht angelegt. Die Kennung sind
 * die ersten 12 Hex-Zeichen von SHA-256 ueber den kanonischen Pfad des Repos (Issue #2756).
 */
export function festerOrtFuer(repoRoot, env = process.env) {
  const kanonisch = echterPfad(resolve(repoRoot));
  const kennung = createHash("sha256").update(kanonisch).digest("hex").slice(0, 12);
  return join(festeBasis(env), `${basename(kanonisch)}-${kennung}`);
}
