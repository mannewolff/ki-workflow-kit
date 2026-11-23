// SPDX-License-Identifier: MIT
/**
 * texte/night-sicherung.mjs — die Texttabelle von night/sicherung.mjs (Issue #2469). Eigener Teil,
 * damit `sonar.cpd.exclusions` die gleich gebauten Haelften de und en ausnehmen kann, ohne die
 * Logik des Moduls aus der Duplikatsmessung zu nehmen.
 */

// --- Texte an den Menschen (Issue #2469, Plan #2461 E10) ---
//
// Die Zeilen des Laufstands zum Sichern nach jedem Paket. Vertrag bleiben die Feldnamen und die
// Werte `gesichert|gescheitert` des Felds `sicherung` im Ergebnisstand.
export const TEXTE = Object.freeze({
  de: Object.freeze({
    gesichert: "Sicherung #{id}: {commit} auf {zweig}",
    gescheitert: "Sicherung #{id} gescheitert: {grund}",
    abhaengigkeitUnbekannt: "sicherungAbhaengigkeiten kennt keine Abhaengigkeit '{name}'",
  }),
  en: Object.freeze({
    gesichert: "Backup #{id}: {commit} on {zweig}",
    gescheitert: "Backup #{id} failed: {grund}",
    abhaengigkeitUnbekannt: "sicherungAbhaengigkeiten knows no dependency '{name}'",
  }),
});
