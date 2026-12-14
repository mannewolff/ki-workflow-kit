// SPDX-License-Identifier: MIT
/**
 * night/herausnahmen.mjs — die Herausnahmen, die dieser Rechner selbst festgehalten hat (Issues #2901,
 * #3191).
 *
 * Die Lauf-ID steht sichtbar an jeder Karte des Laufs, und die Patch-Kennung eines Commits rechnet jeder
 * aus, der den Commit lesen kann. Ein Kommentar mit `Herausgenommen:` belegt darum keine Herausnahme: Ihn
 * kann jeder schreiben, der die Karte kommentieren darf. Belegt ist sie nur, soweit Lauf-ID, Karte und
 * Patch-Kennung einem Eintrag entsprechen, den dieser Rechner beim Herausnehmen selbst festgehalten hat —
 * der Veroeffentlichungslauf in `HERAUSNAHMEN_DATEI`, die Pruefung je Karte in
 * `KARTENPRUEFUNG_HERAUSNAHMEN_DATEI`, beide in der Hauptkopie. Eigener Teil ohne Abhaengigkeiten, damit
 * ihn der Runner auch ohne die Pro-Teile laedt.
 */

import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

/** Die gemerkten Herausnahmen des Veroeffentlichungslaufs, relativ zur Hauptkopie. */
export const HERAUSNAHMEN_DATEI = ".claude/publish-run-removed.json";

/** Die gemerkten Herausnahmen der Pruefung je Karte, relativ zur Hauptkopie (Issue #3191). */
export const KARTENPRUEFUNG_HERAUSNAHMEN_DATEI = ".claude/kartenpruefung-removed.json";

/** So viele Herausnahmen bleiben je Datei gemerkt; die aeltesten fallen heraus. */
const HERAUSNAHMEN_HOECHSTENS = 200;

const liste = (wert) => (Array.isArray(wert) ? wert : []);

/** Ein Eintrag `{ laufId, karte, patches }` mit Text-Werten, sonst `null`. */
export function herausnahmeEintrag(roh) {
  const laufId = typeof roh?.laufId === "string" ? roh.laufId.trim() : "";
  const karte = roh?.karte === undefined || roh?.karte === null ? "" : String(roh.karte).trim();
  const patches = liste(roh?.patches).filter((p) => typeof p === "string" && p.trim() !== "").map((p) => p.trim());
  return laufId && karte ? { laufId, karte, patches } : null;
}

/** Die gemerkten Herausnahmen `[{ laufId, karte, patches }]` aus `datei` in Merkfolge; ohne Datei oder unlesbar keine. */
export function gemerkteHerausnahmen(repoRoot, datei = HERAUSNAHMEN_DATEI) {
  try {
    const roh = JSON.parse(readFileSync(join(repoRoot, ...datei.split("/")), "utf-8"));
    return liste(roh?.eintraege).map(herausnahmeEintrag).filter(Boolean);
  } catch {
    return [];
  }
}

/**
 * Merkt die Herausnahmen `eintraege` (`[{ karte, patches }]`) des Laufs `laufId` in `datei`, bevor sie
 * ans Board gehen. Nur fuer Herausnahmen, die dieser Rechner selbst vornimmt. Ein Schreibfehler wird
 * geschluckt: Die Herausnahme zaehlt dann nicht als belegt, und falsch wird dadurch nichts.
 */
export function herausnahmenMerken(repoRoot, laufId, eintraege, datei = HERAUSNAHMEN_DATEI) {
  const neu = liste(eintraege).map((e) => herausnahmeEintrag({ ...e, laufId })).filter(Boolean);
  if (neu.length === 0) return;
  const schluessel = (e) => `${e.laufId}\u0000${e.karte}`;
  const ersetzt = new Set(neu.map(schluessel));
  const alle = [...gemerkteHerausnahmen(repoRoot, datei).filter((e) => !ersetzt.has(schluessel(e))), ...neu].slice(-HERAUSNAHMEN_HOECHSTENS);
  try {
    const pfad = join(repoRoot, ...datei.split("/"));
    mkdirSync(dirname(pfad), { recursive: true });
    const zwischen = `${pfad}.${process.pid}.tmp`;
    writeFileSync(zwischen, `${JSON.stringify({ eintraege: alle }, null, 2)}\n`, "utf-8");
    renameSync(zwischen, pfad);
  } catch {
    // Ohne Merken zaehlt die Herausnahme nicht als belegt; falsch wird nichts.
  }
}

/** Alle Herausnahmen, die dieser Rechner in der Hauptkopie `repoRoot` festgehalten hat: Veroeffentlichungslauf und Pruefung je Karte. */
export function alleGemerktenHerausnahmen(repoRoot) {
  if (!repoRoot) return [];
  return [...gemerkteHerausnahmen(repoRoot, HERAUSNAHMEN_DATEI), ...gemerkteHerausnahmen(repoRoot, KARTENPRUEFUNG_HERAUSNAHMEN_DATEI)];
}
