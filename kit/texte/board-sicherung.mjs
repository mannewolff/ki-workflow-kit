// SPDX-License-Identifier: MIT
/**
 * texte/board-sicherung.mjs — die Texttabelle von board/sicherung.mjs (Issue #2467). Eigener Teil
 * nach dem Muster von texte/board-schutz.mjs: `sonar.cpd.exclusions` nimmt die gleich gebauten
 * Haelften de und en aus, ohne die Logik des Moduls aus der Duplikatsmessung zu nehmen.
 */

// ============================================================
// Texte an den Menschen (Issue #2467, Plan #2461 E4, E5)
// ============================================================

/**
 * Die Gruende, aus denen das Sichern ablehnt oder scheitert, und die Meldungen von `code backup`
 * an die Sitzung (Issue #2468), je Sprache. Vertragswerte bleiben
 * ausserhalb: die Feldnamen des Ergebnisses, die Ausloeser (`push`, `create`, `workflow_dispatch`,
 * `pull_request`, `pull_request_target`, `unlesbar`) und die Zweignamen.
 */
export const TEXTE = Object.freeze({
  de: Object.freeze({
    codeHost: "Gesichert wird nur bei GitHub; dieses Projekt liegt bei '{host}', es wird nicht gesichert.",
    keinOrigin: "Projekt ohne Repository auf einem Server, es wird nicht gesichert.",
    schutzFehlt: "Haupt- und Veröffentlichungszweig sind nicht geschützt ({fehlt}), es wird nicht gesichert.",
    schutzNichtPruefbar: "Der Schutz von Haupt- und Veröffentlichungszweig ist nicht prüfbar ({fehler}), es wird nicht gesichert.",
    luecken: "Ein Workflow könnte den Sicherungszweig starten oder ausliefern, es wird nicht gesichert: {liste}",
    luecke: "{datei} ({ausloeser})",
    commitUnbekannt: "Den Stand '{commit}' gibt es in diesem Repository nicht, es wird nicht gesichert.",
    serverUnlesbar: "Der Stand der Sicherung auf dem Server ist nicht lesbar ({fehler}), es wird nicht gesichert.",
    pushGescheitert: "Das Sichern auf '{zweig}' ist gescheitert: {fehler}",
    gesichert: "Gesichert: Der Stand {commit} liegt jetzt auf dem Server unter '{zweig}'. Die bisherige Sicherung dieses Rechners ist darin enthalten, ersetzt wurde nichts.",
    gesichertErsetzt: "Gesichert: Der Stand {commit} liegt jetzt auf dem Server unter '{zweig}'. Die bisherige Sicherung dieses Rechners baute nicht darauf auf und wurde ersetzt.",
    nichtGesichert: "Nicht gesichert: {grund}",
    lueckenKopf: "Nicht gesichert: Ein Workflow könnte den Sicherungszweig starten oder ausliefern. Betroffen sind:",
    lueckeZeile: "- {datei}, Auslöser {ausloeser}",
    offeneAenderungen: "Änderungen, die noch nicht festgeschrieben sind, sind nicht gesichert.",
  }),
  en: Object.freeze({
    codeHost: "Backups are only made on GitHub; this project is on '{host}', no backup is made.",
    keinOrigin: "Project without a repository on a server, no backup is made.",
    schutzFehlt: "The main and release branches are not protected ({fehlt}), no backup is made.",
    schutzNichtPruefbar: "The protection of the main and release branches cannot be checked ({fehler}), no backup is made.",
    luecken: "A workflow could start or deliver the backup branch, no backup is made: {liste}",
    luecke: "{datei} ({ausloeser})",
    commitUnbekannt: "The state '{commit}' does not exist in this repository, no backup is made.",
    serverUnlesbar: "The state of the backup on the server cannot be read ({fehler}), no backup is made.",
    pushGescheitert: "The backup to '{zweig}' failed: {fehler}",
    gesichert: "Backed up: the state {commit} is now on the server under '{zweig}'. The previous backup of this computer is part of it, nothing was replaced.",
    gesichertErsetzt: "Backed up: the state {commit} is now on the server under '{zweig}'. The previous backup of this computer did not build on it and was replaced.",
    nichtGesichert: "Not backed up: {grund}",
    lueckenKopf: "Not backed up: a workflow could start or deliver the backup branch. Affected:",
    lueckeZeile: "- {datei}, trigger {ausloeser}",
    offeneAenderungen: "Changes that have not been saved as a new state yet are not backed up.",
  }),
});
