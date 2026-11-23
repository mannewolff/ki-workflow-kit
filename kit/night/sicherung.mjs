// SPDX-License-Identifier: MIT
/**
 * night/sicherung.mjs — das Sichern nach jedem Paket im unbeaufsichtigten Lauf (Issue #2469,
 * Plan #2461 E9, E10, E16; Fachplan #1808, Kriterium 5).
 *
 * `sichernNachPaket` sichert bei eingeschaltetem `backup.automatic` den Kopf des lokalen
 * `mainBranch` der Hauptkopie ueber `sichern` aus kit/board/sicherung.mjs auf `sicherung/<rechner>`.
 * Ein gescheitertes Sichern haelt nichts an: Es steht im Laufstand, im Feld `sicherung` des
 * Ergebnisstands und im Bericht des Laufs; das Paket bleibt committet und In review.
 *
 * Ein Teil von kit/night.mjs. Dieser Teil importiert nur aus Teilen unter kit/night/ und
 * kit/board/, nie aus dem Einstieg: Der Einstieg laedt die Teile, ein Rueckimport waere ein Zyklus.
 *
 * QUELLE DER WAHRHEIT: Diese Datei wird im Kit-Repo (claude-workflow-kit) gepflegt.
 * Aenderungen ausschliesslich hier vornehmen, danach `node tools/sync-blobs.mjs`.
 */

import { dirname } from "node:path";

import { ZUSTAND, schreibeErgebnisstand } from "./grundlagen.mjs";
import { laufVermerken } from "./laufstand.mjs";
import { sichern } from "../board/sicherung.mjs";

// Die Texte an den Menschen liegen unter kit/texte/night-sicherung.mjs.
import { TEXTE } from "../texte/night-sicherung.mjs";

export { TEXTE };

// Das Register mit literalem Pfad und abgefangen, wie in den Grundlagen (Issue #1485): Fehlt
// board/namen.mjs neben night.mjs, bleiben die Texte deutsch.
const namen = await import("../board/namen.mjs").catch(() => null);

function t(schluessel, werte = {}) {
  if (namen) return namen.text(TEXTE, schluessel, werte);
  return TEXTE.de[schluessel].replaceAll(/\{([A-Za-z_]\w*)\}/g, (_, name) => String(werte[name]));
}

// --- Abhaengigkeiten nach aussen ---

// `git` ist die Funktion, die `sichern` fuer git nimmt; `null` laesst ihr die eigene.
const VORGABEN = Object.freeze({
  sichern,
  codeHost: async (cfg) => (await import("../board/adapter.mjs")).resolveCodeHost(cfg),
  git: null,
});
const abh = { ...VORGABEN };

/**
 * Setzt Abhaengigkeiten des Teils ein; nicht genannte behalten ihren Wert, ohne Argument gelten
 * wieder alle Vorgaben. Nur fuer Tests — der Runner arbeitet mit den Vorgaben.
 */
export function sicherungAbhaengigkeiten(neu) {
  if (neu === undefined) {
    Object.assign(abh, VORGABEN);
    return;
  }
  for (const [name, fn] of Object.entries(neu)) {
    if (!Object.hasOwn(VORGABEN, name)) throw new Error(t("abhaengigkeitUnbekannt", { name }));
    abh[name] = fn;
  }
}

/** Die Wurzel der Hauptkopie wie `hauptWurzel` in night/wartend.mjs, ohne dessen Import (Zyklus). */
function hauptkopie() {
  return ZUSTAND.CONFIG_PATH ? dirname(dirname(ZUSTAND.CONFIG_PATH)) : process.cwd();
}

/**
 * Sichert nach dem umgesetzten Paket `id` (E9, E10). Ohne `backup.automatic` kehrt sie sofort
 * zurueck, ohne git aufzurufen. Jedes Ergebnis geht als Zeile in den Laufstand und als Eintrag in
 * `lauf.sicherung` und das Feld `sicherung` des Ergebnisstands; eine Ausnahme gilt als gescheitert.
 */
export async function sichernNachPaket(lauf, id) {
  const config = ZUSTAND.config;
  if (config?.sicherung?.automatisch !== true) return;
  const root = hauptkopie();
  let eintrag;
  try {
    const host = await abh.codeHost({ ...config, codeHost: config.codeHost ?? "github" });
    const git = abh.git ? { git: abh.git } : {};
    const ergebnis = await abh.sichern({ commit: `refs/heads/${config.mainBranch || "main"}`, config, host, cwd: root, ...git });
    eintrag = ergebnis.ok
      ? { id: String(id), ergebnis: "gesichert", zweig: ergebnis.zweig, commit: ergebnis.commit }
      : { id: String(id), ergebnis: "gescheitert", zweig: ergebnis.zweig, grund: ergebnis.grund, luecken: ergebnis.luecken ?? [] };
  } catch (e) {
    eintrag = { id: String(id), ergebnis: "gescheitert", zweig: null, grund: e.message, luecken: [] };
  }
  laufVermerken(eintrag.ergebnis === "gesichert"
    ? t("gesichert", { id: eintrag.id, commit: eintrag.commit.slice(0, 12), zweig: eintrag.zweig })
    : t("gescheitert", { id: eintrag.id, grund: eintrag.grund }));
  lauf.sicherung = [...(lauf.sicherung ?? []), eintrag];
  if (!ZUSTAND.LAUF) return;
  ZUSTAND.LAUF.sicherung = [...(ZUSTAND.LAUF.sicherung ?? []), eintrag];
  schreibeErgebnisstand();
}
