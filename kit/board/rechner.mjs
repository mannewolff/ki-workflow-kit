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
 * Seit Issue #3241 stehen auch die Zweignamen hier, `pruefzweigName` und
 * `uebertragungszweigName` (Plan #3219 E3), vorher im Pro-Teil kit/night/kartenpruefung.mjs:
 * `doctor` meldet Workflows am Uebertragungszweig und laedt nichts aus kit/night/ (Issue #1860).
 *
 * Seit Issue #3798 steht hier auch `rechnerDesProjekts` (Plan #3796 E1, E19, E21): ob der Rechner
 * aus `pacer.machine` der Rechner des Projekts ist und ob die Sitzung auf ihm laeuft. Dafuer liest
 * der Teil die Namensaufloesung aus `./config-namen.mjs`, sonst nur `node:*`; das Commit-Gate laedt
 * die Funktion spaeter dynamisch, eine zweite Fassung von Rechnerkennung und Namen entsteht nicht.
 *
 * QUELLE DER WAHRHEIT: Diese Datei wird im Kit-Repo (claude-workflow-kit) gepflegt.
 * Aenderungen ausschliesslich hier vornehmen, danach `node tools/sync-blobs.mjs`.
 */

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { dirname, join } from "node:path";

import { mitEnglischenNamen } from "./config-namen.mjs";

/** Die Datei der festen Rechnerkennung, unversioniert unter `.claude/` (Issue #2168). */
export const RECHNER_DATEI = ".claude/rechner.json";

/**
 * Die Kennung dieses Rechners (Plan #1113 E15, Issue #2168): das Feld `kennung` aus
 * `.claude/rechner.json`. Fehlt die Datei, entsteht sie einmal aus dem Rechnernamen bis zum ersten
 * Punkt und wird danach nur noch gelesen; `hostname()` ist auf macOS der Name, den der Router per
 * DHCP vergibt, und wechselt mit der Netzanmeldung. Ist die Datei kaputt, nicht lesbar oder nicht
 * schreibbar, oder fehlt `.claude/`, gilt der Rechnername, ohne Abbruch und ohne zu ueberschreiben.
 * Mit `anlegen: false` entsteht die Datei nicht (`doctor` aendert nichts, Issue #3241).
 */
export function rechnerErmitteln({ repoRoot = process.cwd(), name = hostname, anlegen = true } = {}) {
  const vorgabe = () => String(name()).split(".")[0];
  const pfad = join(repoRoot, ...RECHNER_DATEI.split("/"));
  let text;
  try {
    text = readFileSync(pfad, "utf-8");
  } catch (err) {
    if (err.code !== "ENOENT" || !anlegen) return vorgabe();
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

/** Der Pruefzweig `<zweig>-<rechner>` (Plan #2231 E3). */
export function pruefzweigName(zweig, rechner) {
  return `${zweig}-${rechnerKennung(rechner)}`;
}

/** Das Praefix der Uebertragungszweige; wie `publish-run/` ausserhalb des Musters `<pushCheck.branch>-*`. */
export const UEBERTRAGUNG_PRAEFIX = "transfer/";

/** Der Uebertragungszweig `transfer/<zweig>-<rechner>` (Plan #3219 E3, E17). */
export function uebertragungszweigName(zweig, rechner) {
  return `${UEBERTRAGUNG_PRAEFIX}${pruefzweigName(zweig, rechner)}`;
}

/**
 * Der Rechner des Projekts (Issue #3798, Plan #3796 E1): Mit eingeschaltetem `pacer.projectMachine`
 * (deutsch `taktgeber.rechnerDesProjekts`) ist der Rechner aus `pacer.machine` der Server, der allein
 * die Aufgaben des Projekts umsetzt. `server` ist sein Name oder `null`, `hier`, ob dieser Rechner
 * (`rechnerErmitteln`) es ist. Ausgeschaltet, ohne Config oder ohne Rechner in `pacer.machine` gibt
 * es keinen: `{ server: null, hier: false }` — eine stille Annahme sperrte womoeglich den eigenen
 * Rechner; die Einstellungen nennen den fehlenden Rechner als Hinweis.
 */
export function rechnerDesProjekts(config, repoRoot = process.cwd()) {
  const pacer = mitEnglischenNamen(config ?? {})?.pacer;
  const machine = typeof pacer?.machine === "string" ? pacer.machine.trim() : "";
  if (pacer?.projectMachine !== true || machine === "") return { server: null, hier: false };
  return { server: machine, hier: rechnerErmitteln({ repoRoot }) === machine };
}
