// SPDX-License-Identifier: MIT
/**
 * texte/checks-pruefmaschine.mjs — die Texttabelle von checks/pruefmaschine.mjs (Issue #3137,
 * Plan #3123, E11, E12): die Gruende, warum die Version einer Pruefmaschine nicht zu ermitteln ist,
 * die Zeilen beim Abschluss einer Karte und die Meldung des Runners vor der ersten Karte. Der Satz
 * `meldungPo` steht im Teil fuer den PO der Sammelmeldung und nennt darum weder Node noch den
 * Build-Dienst beim Namen (Regel `R-wording`). Unuebersetzt bleiben `node-version`, `checks.mjs`
 * und `.github/workflows/`: Das sind Namen von Dateien und Feldern, nicht Worte an Menschen.
 */
export const TEXTE = Object.freeze({
  de: Object.freeze({
    grundCodeHost: "der Code-Host ist {codeHost}, nicht github — das Kit liest nur Workflow-Dateien von GitHub Actions",
    grundKeinBuildDienst: "kein Build-Dienst: keine Workflow-Datei unter .github/workflows/",
    grundKeinJob: "kein Job unter .github/workflows/ ruft checks.mjs auf",
    grundUnlesbar: "{datei} ist nicht lesbar ({fehler})",
    grundKeineAngabe: "{datei}, Job {job}: keine Angabe node-version",
    grundAusdruck: "{datei}, Job {job}: node-version ist '{wert}', keine Zahl",
    maschine: "{datei}, Job {job}",
    abweichung: "Node {node} auf der Prüfmaschine ({maschinen})",
    weichtAb: "Umgebung weicht ab: Node {lokal} auf diesem Rechner, {abweichungen} — auf diesem Rechner Node {ziel} einrichten oder node-version im Build-Dienst auf {lokal} stellen, dann den Abschluss neu starten",
    nichtZuErmitteln: "Umgebung der Prüfmaschine nicht zu ermitteln: {grund}",
    vorflugWeichtAb: "Node-Abgleich: Node {lokal} auf diesem Rechner, {abweichungen} — der Lauf beginnt keine Karte. Auf diesem Rechner Node {ziel} einrichten oder node-version im Build-Dienst auf {lokal} stellen, dann den Lauf neu starten.",
    vorflugNichtZuErmitteln: "Node-Abgleich: Umgebung der Prüfmaschine nicht zu ermitteln: {grund} — der Lauf beginnt trotzdem.",
    meldungPo: "Auf diesem Rechner läuft die Laufzeitumgebung in Version {lokal}, auf der Prüfmaschine in Version {fern}; was hier grün ist, kann dort rot werden. Bitte auf diesem Rechner Version {ziel} einrichten oder die Prüfmaschine auf Version {lokal} umstellen und den Lauf danach neu starten.",
  }),
  en: Object.freeze({
    grundCodeHost: "the code host is {codeHost}, not github — the kit only reads workflow files of GitHub Actions",
    grundKeinBuildDienst: "no build service: no workflow file under .github/workflows/",
    grundKeinJob: "no job under .github/workflows/ calls checks.mjs",
    grundUnlesbar: "{datei} is not readable ({fehler})",
    grundKeineAngabe: "{datei}, job {job}: no node-version given",
    grundAusdruck: "{datei}, job {job}: node-version is '{wert}', not a number",
    maschine: "{datei}, job {job}",
    abweichung: "Node {node} on the check machine ({maschinen})",
    weichtAb: "Environment differs: Node {lokal} on this computer, {abweichungen} — install Node {ziel} on this computer or set node-version in the build service to {lokal}, then start the completion again",
    nichtZuErmitteln: "Environment of the check machine cannot be determined: {grund}",
    vorflugWeichtAb: "Node match: Node {lokal} on this computer, {abweichungen} — the run starts no card. Install Node {ziel} on this computer or set node-version in the build service to {lokal}, then start the run again.",
    vorflugNichtZuErmitteln: "Node match: environment of the check machine cannot be determined: {grund} — the run starts anyway.",
    meldungPo: "This computer runs the runtime environment in version {lokal}, the check machine in version {fern}; what is green here can turn red there. Please install version {ziel} on this computer or switch the check machine to version {lokal}, then start the run again.",
  }),
});
