// SPDX-License-Identifier: MIT
/**
 * board/config-anzeige.mjs — die Anzeigenamen der Einstellungen in der App (Issue #1950, Plan #1939
 * A15, A16, E6, Kriterium 18 aus #1937).
 *
 * Die Einstellungs-Oberflaeche aus kit/settings.mjs zeigt mit `--app` Abschnitte, Teile und
 * Einstellungen unter Namen in Alltagssprache statt unter ihren englischen Namen; die Namen in
 * den Dateien bleiben, wie sie sind. Beide Sprachen stehen in dieser einen Datei (E6), damit keine
 * zweite gleich gebaute Tabelle entsteht.
 *
 * Schluessel einer Einstellung ist ihr englischer Pfad, wie die Datei ihn schreibt
 * (`night.chain`, `app.brand.accent`). Abschnitte sind die Teile nach Zweck aus
 * config-arten.mjs, Teile die Kennungen aus `TEILE` in kit/settings.mjs.
 * test/app-texte.test.mjs haelt die Namen frei von Entwicklerbegriffen und verlangt fuer jede
 * Einstellung, die die Oberflaeche zeigt, einen Namen in beiden Sprachen.
 *
 * Dieses Modul importiert nichts, damit tools/sync-blobs.mjs es in kit/settings.mjs einbetten
 * kann.
 *
 * QUELLE DER WAHRHEIT: Diese Datei wird im Kit-Repo (claude-workflow-kit) gepflegt.
 * Aenderungen ausschliesslich hier vornehmen, danach `node tools/sync-blobs.mjs`.
 */

const paar = (de, en) => Object.freeze({ de, en });

/**
 * Je Teil sein Name, wie die Doku-Seite zu den Einstellungen ihn als Ueberschrift fuehrt: die zwei
 * Teile der Oberflaeche aus dem Katalog kit/board/config-arten.mjs (Issue #2609, Plan #2593 E10).
 */
export const ABSCHNITTE = Object.freeze({
  einrichten: paar("Beim Einrichten nötig", "Needed at setup"),
  vorgabe: paar("Vorgabe genügt", "Default is enough"),
});

/** Die Ueberschriften der zusammengefassten Teile je Kennung. */
export const TEILE = Object.freeze({
  m1: paar("Prüfende KI-Modelle", "Reviewing AI models"),
  m2: paar("Wer wen prüft", "Who reviews whom"),
  m3: paar("Prüfstufen", "Review stages"),
  m10: paar("Wiederkehrende Funde", "Recurring findings"),
  m4: paar("Prüfungen", "Checks"),
  m12: paar("Bereiche — wachsen mit dem Projekt", "Areas — grow with the project"),
  m6: paar("Automatischer Durchlauf", "Automatic run"),
  m8: paar("Aufwand", "Workload"),
  m9: paar("Wirksamkeit der Prüfungen", "Effectiveness of checks"),
  m11: paar("KI je Schwierigkeit", "AI per difficulty"),
});

/** Je englischem Pfad einer Einstellung ihr Anzeigename. */
export const EINSTELLUNGEN = Object.freeze({
  language: paar("Sprache des Projekts", "Project language"),
  codeHost: paar("Ablage der Arbeit", "Where the work is stored"),
  issueTracker: paar("Ort der Aufgabenliste", "Where tasks are tracked"),
  provider: paar("Früherer Ablageort", "Former storage place"),
  buildChecks: paar("Prüfungen vor dem Abschluss", "Checks before completion"),
  checkAreas: paar("Bereiche des Projekts", "Project areas"),
  noCheck: paar("Dateien ohne Prüfung", "Files without checks"),
  coupledAreas: paar("Eng verbundene Bereiche", "Closely linked areas"),
  testLocations: paar("Ablage der Tests", "Where tests are kept"),
  scaffoldOnly: paar("Nur vorbereitete Dateien", "Prepared-only files"),
  mutationCommand: paar("Gründliche Testprüfung", "Thorough test check"),
  mutationQuality: paar("Marke des Mutationstests", "Mutation test threshold"),
  strictness: paar("Strenge", "Strictness"),
  strictnessOverrides: paar("Abweichungen von der Strenge", "Deviations from the strictness"),
  "strictnessOverrides.pushScope": paar("Umfang der Prüfung vor dem Teilen", "Scope of checks before sharing"),
  "strictnessOverrides.mutation": paar("Mutationstest vor dem Teilen", "Mutation test before sharing"),
  "strictnessOverrides.quality": paar("Gütemessung als Pflicht", "Quality measurement required"),
  "strictnessOverrides.security": paar("Zeitpunkt der Sicherheitsprüfung", "When the security check runs"),
  "strictnessOverrides.codeReview": paar("Code-Review von selbst", "Automatic code review"),
  "strictnessOverrides.deliveryCatchUp": paar("Vor dem Betrieb nachholen", "Catch up before going live"),
  qualityCommands: paar("Qualitätsmessungen", "Quality measurements"),
  formatFixCommand: paar("Automatische Formatierung", "Automatic formatting"),
  installCommand: paar("Einrichten der Abhängigkeiten", "Setting up dependencies"),
  mainBranch: paar("Gemeinsamer Arbeitsstand", "Shared working state"),
  productionBranch: paar("Stand für den Betrieb", "Live state"),
  commitGate: paar("Prüfung beim Festhalten der Arbeit", "Check when work is saved"),
  nodeVersionMatch: paar("Gleiche Laufzeitumgebung wie die Prüfmaschine", "Same runtime environment as the check machine"),
  hotfixMinutes: paar("Zieldauer einer schnellen Behebung", "Target time for a quick fix"),
  runsInstance: paar("Laufender Betrieb vorhanden", "Live system in operation"),
  pushCheck: paar("Ort der Prüfung vor dem Teilen", "Where checks run before sharing"),
  "pushCheck.machine": paar("Name dieses Rechners beim Prüfen", "Name of this computer when checking"),
  release: paar("Neue Version beim Prüfen", "New version when checking"),
  "release.commands": paar("Schritte für Version und Änderungsliste", "Steps for version and change list"),
  "release.publishCommands": paar("Schritte für Version und Änderungsliste beim Veröffentlichen", "Steps for version and change list when publishing"),
  reviewScope: paar("Umfang der Durchsicht", "Scope of the review"),
  reviewModel: paar("KI für die Durchsicht", "AI for the review"),
  reviewCommand: paar("Anderes Werkzeug für die Durchsicht", "Other tool for the review"),
  reviewFamily: paar("Familie des Prüfwerkzeugs", "Family of the review tool"),
  reviewEnv: paar("Variablen für das Prüfwerkzeug", "Variables for the review tool"),
  reviewReadLimit: paar("Nur-Lesen-Schutz der Durchsicht", "Read-only protection for the review"),
  local: paar("Aufgabenliste auf diesem Rechner", "Task list on this computer"),
  "local.issuesDir": paar("Ordner der Aufgaben", "Task folder"),
  columns: paar("Spalten der Aufgabentafel", "Columns of the task board"),
  "columns.backlog": paar("Spalte für Wartendes", "Column for waiting work"),
  "columns.ready": paar("Spalte für Freigegebenes", "Column for approved work"),
  "columns.in_progress": paar("Spalte für Laufendes", "Column for work in progress"),
  "columns.in_review": paar("Spalte zum Prüfen", "Column for work to check"),
  "columns.done": paar("Spalte für Erledigtes", "Column for finished work"),
  github: paar("Aufgabentafel im Netz", "Online task board"),
  "github.projectNumber": paar("Nummer der Aufgabentafel", "Task board number"),
  toolbox: paar("Eigene Aufgabentafel", "Own task board"),
  "toolbox.host": paar("Adresse der Aufgabentafel", "Task board address"),
  "toolbox.tokenFile": paar("Datei mit dem Zugangsschlüssel", "File with the access key"),
  "issueReview.requiredBeforeReady": paar("Prüfung vor der Freigabe verlangen", "Require a review before approval"),
  "issueReview.reviewers": paar("Prüfende KI-Modelle", "Reviewing AI models"),
  "issueReview.pairs": paar("Wer wen prüft", "Who reviews whom"),
  reviewStages: paar("Prüfstufen", "Review stages"),
  "reviewStages.requirement": paar("Anforderung", "Requirement"),
  "reviewStages.plan": paar("Umsetzungsplan", "Implementation plan"),
  "reviewStages.issue": paar("Aufgabe", "Task"),
  "night.chain": paar("Automatischer Durchlauf", "Automatic run"),
  "night.model": paar("KI für unbeaufsichtigte Arbeit", "AI for unattended work"),
  "night.tiers": paar("KI je Schwierigkeit", "AI per difficulty"),
  "night.tiers.hard": paar("Schwere Aufgaben", "Hard tasks"),
  "night.tiers.medium": paar("Mittlere Aufgaben", "Medium tasks"),
  "night.tiers.easy": paar("Leichte Aufgaben", "Easy tasks"),
  "night.concurrentPackages": paar("Gleichzeitige Aufgaben", "Tasks at the same time"),
  "night.implementationNightMin": paar("Zeitrahmen eines Umsetzungslaufs", "Implementation run time limit"),
  "night.implementationCostUsd": paar("Kostenrahmen je Umsetzung", "Cost limit per implementation"),
  checkRun: paar("Täglicher Prüfdurchlauf", "Daily review run"),
  "checkRun.costUsd": paar("Kostenrahmen je Durchlauf", "Cost limit per run"),
  pacer: paar("Taktgeber", "Pacer"),
  "pacer.enabled": paar("Taktgeber eingeschaltet", "Pacer switched on"),
  "pacer.stage2": paar("Auch planen und schneiden", "Also plan and split"),
  "pacer.dailyCostUsd": paar("Kostengrenze je Tag", "Cost limit per day"),
  "pacer.intervalMinutes": paar("Abstand zwischen zwei Durchgängen", "Interval between two passes"),
  "pacer.machine": paar("Rechner des Taktgebers", "Computer of the pacer"),
  "pacer.dialogMinutes": paar("Abstand beim Dialog", "Interval for dialogue"),
  publishRun: paar("Veröffentlichungslauf", "Publish run"),
  "publishRun.deadline": paar("Endzeit des Laufs", "Deadline of the run"),
  "publishRun.costUsd": paar("Kostendeckel je Lauf", "Cost cap per run"),
  hosting: paar("Fernbetrieb", "Remote operation"),
  "hosting.mode": paar("Betrieb beim Anbieter", "Operation at the provider"),
  backup: paar("Sichern", "Backup"),
  "backup.automatic": paar("Automatisch sichern", "Back up automatically"),
  findingMeasurement: paar("Messung der Funde", "Measuring findings"),
  "findingMeasurement.testCommand": paar("Einen einzelnen Test ausführen", "Running a single test"),
  checkLimits: paar("Zeitgrenzen der Prüfungen", "Time limits of checks"),
  "checkLimits.workMin": paar("Obergrenze beim Arbeiten", "Limit while working"),
  "checkLimits.publishMin": paar("Obergrenze vor dem Veröffentlichen", "Limit before publishing"),
  "checkLimits.silenceMin": paar("Stille bis zum Abbruch", "Silence before abort"),
  "checkLimits.codeReviewMin": paar("Frist des Code-Reviews", "Code review deadline"),
  history: paar("Frühere Anforderungen suchen", "Look up earlier requirements"),
  scenariosFrom: paar("Szenarien verlangt ab", "Scenarios required from"),
  contractRepos: paar("Partnerprojekte", "Partner projects"),
  "app.brand": paar("Marke des Kunden", "Customer brand"),
  "app.brand.name": paar("Name der App", "App name"),
  "app.brand.logo": paar("Logo", "Logo"),
  "app.brand.accent": paar("Akzentfarbe", "Accent colour"),
  "app.brand.accentDark": paar("Akzentfarbe im Dunkelmodus", "Accent colour in dark mode"),
  "app.publish": paar("Sätze zum Veröffentlichen", "Publishing sentences"),
  "app.publish.team": paar("Satz zu „An das Team geben“", "Sentence for “Share with team”"),
  "app.publish.production": paar("Satz zu „In den Betrieb übernehmen“", "Sentence for “Go live”"),
  "app.controlCenterUrl": paar("Adresse des Leitstands", "Control center address"),
  "app.priorities": paar("Prioritäten", "Priorities"),
});

const SPRACHEN = new Set(["de", "en"]);

/** Die Namen einer Tabelle in einer Sprache; eine unbekannte Sprache faellt auf Deutsch. */
const inSprache = (tabelle, sprache) =>
  Object.fromEntries(Object.entries(tabelle).map(([schluessel, namen]) => [schluessel, namen[SPRACHEN.has(sprache) ? sprache : "de"]]));

/** Alle Anzeigenamen in einer Sprache: `{ abschnitte, teile, einstellungen }`, je Schluessel ein Text. */
export function anzeigeNamen(sprache) {
  return { abschnitte: inSprache(ABSCHNITTE, sprache), teile: inSprache(TEILE, sprache), einstellungen: inSprache(EINSTELLUNGEN, sprache) };
}
