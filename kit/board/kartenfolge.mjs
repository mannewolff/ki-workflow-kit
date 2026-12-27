// SPDX-License-Identifier: MIT
/**
 * board/kartenfolge.mjs — viele Karten nacheinander schreiben: die Pausen dazwischen und die
 * Wiederholung je Aufruf (Issue #3739, Plan #3737 E17). Die Aufnahme einer Fundliste (Pro) und das
 * Aufraeumen des Backlogs (Community) benutzen sie gemeinsam.
 *
 * Nicht zu verwechseln mit board/wiederholung.mjs: Dort wiederholt der Adapter den einzelnen Abruf
 * innerhalb eines Zeitbudgets, hier wartet der Aufrufer ab, was danach noch scheitert.
 *
 * Ein Teil von kit/board.mjs. Er importiert nie aus dem Einstieg und keinen Pro-Teil.
 *
 * QUELLE DER WAHRHEIT: Diese Datei wird im Kit-Repo (claude-workflow-kit) gepflegt.
 * Aenderungen ausschliesslich hier vornehmen, danach `node tools/sync-blobs.mjs`.
 */

/** Die Pausen in Millisekunden: zwischen zwei Karten, nach einem Fehlversuch, bei Drosselung. */
export const PAUSEN = Object.freeze({ zwischen: 250, fehler: 2000, drossel: 15_000 });
const VERSUCHE = 3;
/** So oft wird eine Drosselung je Aufruf abgewartet; danach zaehlt sie als Fehlversuch. */
const DROSSELUNGEN = 10;
/** Laenger wartet der Befehl nie am Stueck, auch wenn die Tafel mehr verlangt. */
const DROSSEL_MAX_MS = 120_000;

/** Der Schlaf zur Vorgabe; Tests reichen einen eigenen herein. */
export const warten = (ms) => new Promise((fertig) => { setTimeout(fertig, ms); });

/** Ein Aufruf an die Tafel mit bis zu drei Versuchen; eine Drosselung (HTTP 429) zaehlt nicht als Versuch. */
export async function mitWiederholung(aufruf, { pausen, schlaf }) {
  let fehlversuche = 0;
  let gedrosselt = 0;
  for (;;) {
    try {
      return await aufruf(); // eslint-disable-line no-await-in-loop -- NOSONAR S9382: ein Versuch wartet per Definition auf den vorigen
    } catch (e) {
      const drossel = e?.status === 429 && gedrosselt < DROSSELUNGEN;
      if (drossel) gedrosselt += 1;
      else fehlversuche += 1;
      if (fehlversuche >= VERSUCHE) throw e;
      const ms = drossel ? Math.min(Math.max(pausen.drossel, (e.retryAfter ?? 0) * 1000), DROSSEL_MAX_MS) : pausen.fehler;
      await schlaf(ms); // eslint-disable-line no-await-in-loop -- NOSONAR S9382: siehe oben
    }
  }
}
