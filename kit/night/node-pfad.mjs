// SPDX-License-Identifier: MIT
/**
 * night/node-pfad.mjs — der Node-Pfad, mit dem der Runner seine Kindprozesse startet (Issue #2818).
 *
 * `process.execPath` ist der aufgeloeste Pfad der laufenden Node-Binaerdatei, unter Homebrew etwa
 * `/opt/homebrew/Cellar/node/<version>/bin/node`, nicht der Symlink `/opt/homebrew/bin/node`. Ein
 * Upgrade mitten in einem stundenlangen Lauf loescht diesen Ordner, und jeder Kindprozess scheitert
 * danach mit ENOENT ohne Ausgabe. `nodeBinaer()` prueft den Pfad deshalb bei jeder Anfrage neu und
 * weicht, wenn er fehlt, auf die erste Datei `node` in den Eintraegen von PATH aus — die Sessions
 * nehmen ohnehin `node` aus dem PATH. Nur der Ersatz wird gemerkt und ebenfalls je Anfrage geprueft;
 * die Logzeile mit altem und neuem Pfad steht einmal je Ersatz. Erst ohne `node` im PATH wirft es.
 *
 * Bewusst ohne Importe ausser `node:fs` und `node:path`: Jedes Modul des Runners darf es laden,
 * ohne einen Importkreis zu schaffen. Texte und Protokoll bindet `night/grundlagen.mjs` beim Laden
 * mit `nodePfadAnbinden()` an; ein Aufrufer kann beides auch selbst mitgeben.
 */

import { existsSync as dateiDa } from "node:fs";
import { delimiter, resolve } from "node:path";

const anbindung = {
  log: () => {},
  text: (schluessel, werte) => `${schluessel}: ${Object.values(werte).join(" ")}`,
};

/** Bindet Protokoll und Texte an (aus `night/grundlagen.mjs`). */
export function nodePfadAnbinden({ log, text } = {}) {
  if (log) anbindung.log = log;
  if (text) anbindung.text = text;
}

const ZUSTAND = { ersatz: null };

// Jeder Kandidat wird vor Pruefung und Merken gegen das Arbeitsverzeichnis des Runners absolut
// aufgeloest (Issue #2865): Ein relativer PATH-Eintrag wie `tools/bin` bliebe sonst relativ, und
// `spawn()` laese ihn unter `cwd` der Arbeitskopie eines Pakets neu — dort startete dann ein
// fremdes `tools/bin/node` mit den Rechten und der Umgebung des Runners.
function imPfadSuchen(pfad, existsSync, cwd) {
  const name = process.platform === "win32" ? "node.exe" : "node";
  for (const eintrag of String(pfad ?? "").split(delimiter)) {
    if (!eintrag) continue;
    const kandidat = resolve(cwd, eintrag, name);
    if (existsSync(kandidat)) return kandidat;
  }
  return null;
}

/**
 * Der zu startende Node-Pfad. Alle Angaben sind fuer Tests einspeisbar; `zustand` haelt den
 * gemerkten Ersatz (Vorgabe: einer je Prozess, also je Lauf). Der Ersatz ist immer absolut,
 * aufgeloest gegen `cwd` (Vorgabe: das Arbeitsverzeichnis des Runners).
 */
export function nodeBinaer({
  existsSync = dateiDa,
  execPath = process.execPath,
  path = process.env.PATH,
  cwd = process.cwd(),
  log = (zeile) => anbindung.log(zeile),
  text = (schluessel, werte) => anbindung.text(schluessel, werte),
  zustand = ZUSTAND,
} = {}) {
  if (existsSync(execPath)) return execPath;
  if (zustand.ersatz && existsSync(zustand.ersatz)) return zustand.ersatz;
  const ersatz = imPfadSuchen(path, existsSync, cwd);
  if (!ersatz) throw new Error(text("nodeOhnePath", { alt: execPath }));
  zustand.ersatz = ersatz;
  log(text("nodeAusgewichen", { alt: execPath, neu: ersatz }));
  return ersatz;
}
