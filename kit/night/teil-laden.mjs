// SPDX-License-Identifier: MIT
/**
 * night/teil-laden.mjs — wartet, bis ein dynamisch geladener Teil vollstaendig ausgewertet ist (Issue #3125).
 *
 * Unter Node 26.14.0 liefert `import()` den Namensraum eines Moduls zu frueh, wenn das Modul gerade
 * asynchron auswertet und dabei selbst auf einen dynamischen Import wartet — etwa weil ein Test den Teil
 * statisch laedt und danach den Einstieg `night.mjs`. Der erste noch unbelegte Export wirft dann
 * `ReferenceError: Cannot access '<name>' before initialization`. Unter 26.13.1 und Node 24 liefert
 * `import()` wie vorgesehen erst nach dem Ende der Auswertung.
 *
 * `teilVollstaendig(import("./teil.mjs"))` liest jeden Export einmal und wartet, solange einer noch
 * unbelegt ist; danach ist der Namensraum vollstaendig. Der Import bleibt im Aufruf literal, wie die
 * Regel des Einstiegs es verlangt. Bewusst ohne Importe und ohne Top-Level-Await: Jedes Modul darf es
 * laden, ohne selbst in den Fall zu geraten, den es abfaengt.
 *
 * QUELLE DER WAHRHEIT: Diese Datei wird im Kit-Repo (claude-workflow-kit) gepflegt.
 * Aenderungen ausschliesslich hier vornehmen, danach `node tools/sync-blobs.mjs`.
 */

/** Wie lange hoechstens auf die Belegung gewartet wird; danach wirft der urspruengliche Fehler. */
export const TEIL_FRIST_MS = 30_000;

/** Liest jeden Export einmal; wirft, solange einer noch unbelegt ist. */
function alleLesen(namensraum) {
  return Object.values(namensraum);
}

/** Wartet in Schritten von einer Millisekunde, bis `alleLesen` nicht mehr wirft oder die Frist um ist. */
async function belegtAbwarten(namensraum, beginn, fristMs) {
  try {
    alleLesen(namensraum);
    return namensraum;
  } catch (fehler) {
    if (!(fehler instanceof ReferenceError) || Date.now() - beginn >= fristMs) throw fehler;
  }
  await new Promise((weiter) => setTimeout(weiter, 1));
  return belegtAbwarten(namensraum, beginn, fristMs);
}

/**
 * Der Namensraum aus `laden` (dem Versprechen eines `import()`), erst wenn jeder Export belegt ist.
 * Mit `ersatz` ist der Import abgefangen: Scheitert er, kommt der Ersatz zurueck (`null`, ein
 * Ersatzobjekt) — so bleibt am Aufrufer keine Promise-Kette. Jeder andere Fehler als ein unbelegter
 * Export, und dieser nach `fristMs`, wirft.
 */
export async function teilVollstaendig(laden, optionen = {}) {
  const { fristMs = TEIL_FRIST_MS } = optionen;
  let namensraum;
  try {
    namensraum = await laden;
  } catch (fehler) {
    if (!Object.hasOwn(optionen, "ersatz")) throw fehler;
    return optionen.ersatz;
  }
  if (namensraum === null || typeof namensraum !== "object") return namensraum;
  return belegtAbwarten(namensraum, Date.now(), fristMs);
}
