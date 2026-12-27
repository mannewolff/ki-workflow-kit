// SPDX-License-Identifier: MIT
/**
 * texte/board-serverstand.mjs — die Texttabelle von board/serverstand.mjs (Issue #3801). Eigener Teil
 * nach dem Muster von texte/board-sicherung.mjs: `sonar.cpd.exclusions` nimmt die gleich gebauten
 * Haelften de und en aus, ohne die Logik des Moduls aus der Duplikatsmessung zu nehmen.
 */

// ============================================================
// Texte an den Menschen (Issue #3801, Plan #3796 E13, E14)
// ============================================================

/**
 * Die Gruende, aus denen das Schreiben des Server-Stands scheitert oder die Kopie bleibt, je Sprache. Vertragswerte
 * bleiben ausserhalb: die Feldnamen des Stands, die Zustaende und die Kennungen unter `refs/kit/`.
 */
export const TEXTE = Object.freeze({
  de: Object.freeze({
    keinOrigin: "Projekt ohne Repository auf einem Server, der Stand des Servers wird nicht geschrieben.",
    keineWurzel: "Der Ordner ist nicht die Wurzel eines Repositories, der Stand des Servers wird nicht geschrieben.",
    nichtGebaut: "Der Stand des Servers ließ sich nicht als Commit anlegen: {fehler}",
    abgelehnt: "Das Repository hat den Stand des Servers auf '{ref}' nicht angenommen: {fehler}",
    keineWurzelLesen: "Der Ordner ist nicht die Wurzel eines Repositories.",
    // Warum die Kopie am eigenen Rechner nicht vorgezogen wurde (Issue #3810), je `art`; ohne Pfade und fremden Text.
    "kopie_nicht-geholt": "Stand des Servers nicht geholt",
    "kopie_kein-stand": "Der Server meldet keinen Stand",
    "kopie_anderer-zweig": "Kopie nicht vorgezogen: Sie steht nicht auf dem Hauptzweig",
    kopie_sperre: "Kopie nicht vorgezogen: Hier läuft gerade eine Umsetzung",
    kopie_geaendert: "Kopie nicht vorgezogen: Sie trägt nicht festgeschriebene Änderungen",
    "kopie_eigene-commits": "Kopie nicht vorgezogen: {anzahl} Commit(s) dieses Rechners hat der Server noch nicht, Handgriff: push main",
    kopie_unbelegt: "Kopie nicht vorgezogen: Es ist nicht belegt, dass der gemeldete Stand vom Server stammt, Handgriff: seinen Schlüssel auf beiden Rechnern eintragen (Doku „Einen Server einrichten“)",
    kopie_auseinander: "Kopie nicht vorgezogen: Sie und der Stand des Servers sind auseinandergelaufen",
    kopie_gescheitert: "Kopie nicht vorgezogen: git hat das Vorziehen abgelehnt",
  }),
  en: Object.freeze({
    keinOrigin: "Project without a repository on a server, the server state is not written.",
    keineWurzel: "The folder is not the root of a repository, the server state is not written.",
    nichtGebaut: "The server state could not be created as a commit: {fehler}",
    abgelehnt: "The repository did not accept the server state on '{ref}': {fehler}",
    keineWurzelLesen: "The folder is not the root of a repository.",
    "kopie_nicht-geholt": "Server state not fetched",
    "kopie_kein-stand": "The server reports no state",
    "kopie_anderer-zweig": "Copy not moved forward: it is not on the main branch",
    kopie_sperre: "Copy not moved forward: an implementation is running here",
    kopie_geaendert: "Copy not moved forward: it carries uncommitted changes",
    "kopie_eigene-commits": "Copy not moved forward: the server does not have {anzahl} commit(s) of this machine yet, next step: push main",
    kopie_unbelegt: "Copy not moved forward: there is no proof that the reported state comes from the server, next step: enter its key on both machines (docs \"Setting up a server\")",
    kopie_auseinander: "Copy not moved forward: it and the server state have diverged",
    kopie_gescheitert: "Copy not moved forward: git refused the fast-forward",
  }),
});
