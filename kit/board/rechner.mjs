// SPDX-License-Identifier: MIT
/**
 * board/rechner.mjs — die feste Kennung dieses Rechners und ihre Form im Zweignamen
 * (Issue #2465, Plan #2461 E6).
 *
 * `rechnerErmitteln` stand bis Issue #2465 in kit/night/laufstand.mjs, `rechnerKennung` im
 * Pro-Teil kit/night/kartenpruefung.mjs; beide sind unveraendert hierher umgezogen. Der
 * Sicherungszweig `sicherung/<rechner>` traegt denselben Rechnernamen wie der Pruefzweig der
 * Kartenpruefung, und das Sichern ist Community: Ein Modul unter kit/board/ importiert nie aus
 * kit/night/ und laedt keinen Pro-Teil. `laufstand.mjs` und `kartenpruefung.mjs` importieren
 * von hier und reichen die Namen weiter.
 *
 * Dieser Teil importiert nur aus `node:*`.
 *
 * QUELLE DER WAHRHEIT: Diese Datei wird im Kit-Repo (claude-workflow-kit) gepflegt.
 * Aenderungen ausschliesslich hier vornehmen, danach `node tools/sync-blobs.mjs`.
 */

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { dirname, join } from "node:path";

/** Die Datei der festen Rechnerkennung, unversioniert unter `.claude/` (Issue #2168). */
export const RECHNER_DATEI = ".claude/rechner.json";

/**
 * Die Kennung dieses Rechners (Plan #1113 E15, Issue #2168): das Feld `kennung` aus
 * `.claude/rechner.json`. Fehlt die Datei, entsteht sie einmal aus dem Rechnernamen bis zum ersten
 * Punkt und wird danach nur noch gelesen; `hostname()` ist auf macOS der Name, den der Router per
 * DHCP vergibt, und wechselt mit der Netzanmeldung. Ist die Datei kaputt, nicht lesbar oder nicht
 * schreibbar, oder fehlt `.claude/`, gilt der Rechnername, ohne Abbruch und ohne zu ueberschreiben.
 */
export function rechnerErmitteln({ repoRoot = process.cwd(), name = hostname } = {}) {
  const vorgabe = () => String(name()).split(".")[0];
  const pfad = join(repoRoot, ...RECHNER_DATEI.split("/"));
  let text;
  try {
    text = readFileSync(pfad, "utf-8");
  } catch (err) {
    if (err.code !== "ENOENT") return vorgabe();
    return kennungAnlegen(pfad, vorgabe());
  }
  try {
    const kennung = JSON.parse(text)?.kennung;
    if (typeof kennung === "string" && kennung.trim() !== "") return kennung.trim();
  } catch {
    // kaputt: der Rechnername gilt
  }
  return vorgabe();
}

/** Legt `rechner.json` mit `kennung` an, nur neben einem vorhandenen `.claude/`; gibt `kennung` zurueck. */
function kennungAnlegen(pfad, kennung) {
  try {
    if (existsSync(dirname(pfad))) writeFileSync(pfad, `${JSON.stringify({ kennung }, null, 2)}\n`, { flag: "wx" });
  } catch {
    // nicht schreibbar: der Rechnername gilt trotzdem
  }
  return kennung;
}

/** Die Kennung eines Rechners fuer den Zweignamen: klein, nur `[a-z0-9-]`, ohne Rand-Striche. */
export function rechnerKennung(rechner) {
  const teile = String(rechner ?? "").toLowerCase().split(/[^a-z0-9]/);
  return teile.filter(Boolean).join("-");
}
