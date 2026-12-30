// SPDX-License-Identifier: MIT
/**
 * board/lauf-voraussetzungen.mjs — was einem Projekt fuer den Veroeffentlichungslauf fehlt
 * (Issue #4002, Plan #4000 E11; bis dahin in kit/night/veroeffentlichungslauf.mjs, Plan #2642 E5).
 *
 * `voraussetzungen` nennt je fehlender Voraussetzung einen Schluessel mit seinen Werten, nie einen
 * Satz: Den Text bildet der Aufrufer, der Lauf aus kit/texte/night-veroeffentlichungslauf.mjs.
 *
 *   pro          die Installation ist Community
 *   buildDienst  `pushCheck.location` ist nicht `buildService`
 *   pruefzweig   `pushCheck.branch` ist nicht gesetzt
 *   codeReview   die Strenge schaltet das Code-Review aus; Wert `strenge`
 *   pruefer      kein Pruefer anderer Familie als der Autor; Wert `familie`
 *
 * Erwartet wird die Config mit deutschen Schluesseln und Werten (`normalisiereConfig` aus
 * config-namen.mjs), wie strenge.mjs sie liest.
 *
 * Dieses Modul importiert nur ausgabe.mjs, config-arten.mjs und strenge.mjs, damit
 * tools/sync-blobs.mjs es in kit/settings.mjs einbetten kann; dort zeigen die drei Importe auf
 * die eingebetteten Fassungen.
 *
 * QUELLE DER WAHRHEIT: Diese Datei wird im Kit-Repo (claude-workflow-kit) gepflegt.
 * Aenderungen ausschliesslich hier vornehmen, danach `node tools/sync-blobs.mjs`.
 */

import { ausgabe } from "./ausgabe.mjs";
import { eintragFamilie, familieVon, MODELLVORGABE } from "./config-arten.mjs";
import { strengeVorgaben } from "./strenge.mjs";

/** Der Pruefzweig `pushCheck.branch` ohne Leerraum am Rand, `null` ohne ihn. */
export function pruefzweigVon(config) {
  const zweig = config?.pushPruefung?.zweig;
  return typeof zweig === "string" && zweig.trim() !== "" ? zweig.trim() : null;
}

/** Die Familie des Modells, das im Lauf schreibt: `night.modell`, sonst die Modellvorgabe. */
export const autorFamilie = (config) => familieVon(config?.night?.modell || MODELLVORGABE);

/** `reviewCommand` oder ein Eintrag in `issueReview.reviewers` mit bestimmbarer, anderer Familie als der Autor. */
export function prueferDa(config) {
  if (typeof config?.reviewCommand === "string" && config.reviewCommand.trim() !== "") return true;
  const autor = autorFamilie(config);
  const eintraege = Array.isArray(config?.issueReview?.reviewers) ? config.issueReview.reviewers : [];
  return eintraege.some((e) => {
    if (!e || typeof e !== "object") return false;
    const familie = eintragFamilie(e);
    return familie !== null && familie !== autor;
  });
}

/**
 * Die fehlenden Voraussetzungen als `[{ schluessel, werte }]`, leer, wenn der Lauf beginnen darf.
 * Pro liest die Ausgabe der Installation unter `wurzel`.
 */
export function voraussetzungen(config, { wurzel } = {}) {
  const fehlt = [];
  const nein = (schluessel, werte = {}) => fehlt.push({ schluessel, werte });
  if (ausgabe({ wurzel }) !== "pro") nein("pro");
  const pp = config?.pushPruefung;
  if (pp === null || typeof pp !== "object" || pp.ort !== "buildDienst") nein("buildDienst");
  if (pruefzweigVon(config) === null) nein("pruefzweig");
  const strenge = strengeVorgaben(config);
  if (strenge.codeReview === "aus") {
    nein("codeReview", { strenge: strenge.strenge });
  } else if (!prueferDa(config)) {
    nein("pruefer", { familie: autorFamilie(config) ?? "?" });
  }
  return fehlt;
}
