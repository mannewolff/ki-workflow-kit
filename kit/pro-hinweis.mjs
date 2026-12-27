// SPDX-License-Identifier: MIT
// claude-workflow-kit pro-hinweis
/**
 * pro-hinweis.mjs — die Ersatzdatei fuer einen Einstieg, der zu Pro gehoert (Issue #3911,
 * Plan #3905 A4). Der Installer legt sie in Community unter den Namen aus `PRO_EINSTIEGE` ab.
 *
 * Direkt aufgerufen nennt sie die Funktion ihres Dateinamens als Teil von Pro und endet mit
 * Exit 3 wie `board.mjs edition gate`. Importiert tut sie nichts. Die zweite Zeile ist die
 * Kennung `ERSATZ_KENNUNG` aus board/ausgabe.mjs, an der `proVorhanden` die Datei erkennt.
 *
 * QUELLE DER WAHRHEIT: Diese Datei wird im Kit-Repo (claude-workflow-kit) gepflegt.
 * Aenderungen ausschliesslich hier vornehmen, danach `node tools/sync-blobs.mjs`.
 */

import { realpathSync } from "node:fs";
import { basename } from "node:path";
import { fileURLToPath } from "node:url";

const datei = fileURLToPath(import.meta.url);

// realpathSync wie in install.mjs: Node loest fuer import.meta.url Verknuepfungen auf, fuer argv[1] nicht.
let direkt = false;
if (process.argv[1]) {
  try {
    direkt = realpathSync(process.argv[1]) === datei;
  } catch { /* argv[1] nicht aufloesbar -> kein direkter Aufruf */ }
}

if (direkt) {
  // Erst hier geladen: Ein Import dieser Datei zieht nichts nach.
  const { PRO_EINSTIEGE, proMeldungText } = await import("./board/pro.mjs");
  process.stdout.write(`${proMeldungText(PRO_EINSTIEGE[basename(datei)])}\n`);
  process.exitCode = 3;
}
