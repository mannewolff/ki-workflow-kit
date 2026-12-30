// SPDX-License-Identifier: MIT
/**
 * board/config-anzeige.mjs — die Anzeigenamen der Einstellungen in der App (Issue #1950, Plan #1939
 * A15, A16, E6, Kriterium 18 aus #1937).
 *
 * Die Einstellungs-Oberflaeche aus kit/settings.mjs zeigt Teile und Einstellungen unter Namen in
 * Alltagssprache statt unter ihren englischen Namen; die Namen in den Dateien bleiben, wie sie
 * sind. Beide Sprachen stehen in dieser einen Datei (E6), damit keine
 * zweite gleich gebaute Tabelle entsteht.
 *
 * Schluessel einer Einstellung ist ihr englischer Pfad, wie die Datei ihn schreibt
 * (`night.chain`, `app.brand.accent`). Teile sind die Kennungen aus `TEILE` in kit/settings.mjs;
 * die Namen der zwei Teile nach Zweck sind mit ihrem Aufbau entfallen (Issue #3390).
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
  "mutationQuality.pattern": paar("Fundstelle des Werts im Mutationstest", "Where the mutation test reports its value"),
  "mutationQuality.marker": paar("Marke des Mutationstests", "Mutation test threshold"),
  strictness: paar("Strenge des Projekts", "Project strictness"),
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
  "issueReview.requiredBeforeReady": paar("Aufgaben erst nach Gegenlesen freigeben", "Approve tasks only after a review"),
  "issueReview.reviewers": paar("Prüfende KI-Modelle", "Reviewing AI models"),
  "issueReview.pairs": paar("Wer wen prüft", "Who reviews whom"),
  reviewStages: paar("Prüfstufen", "Review stages"),
  "reviewStages.requirement": paar("Anforderung", "Requirement"),
  "reviewStages.plan": paar("Umsetzungsplan", "Implementation plan"),
  "reviewStages.issue": paar("Aufgabe", "Task"),
  "reviewStages.requirement.reviewer": paar("Gegenleser je Anforderung", "Reviewers per requirement"),
  "reviewStages.plan.reviewer": paar("Gegenleser je Umsetzungsplan", "Reviewers per implementation plan"),
  "reviewStages.issue.reviewer": paar("Gegenleser je Aufgabe", "Reviewers per task"),
  "night.chain": paar("Automatischer Durchlauf", "Automatic run"),
  "night.chain.costUsdB": paar("Kostenrahmen eines Durchlaufs mit Umsetzung", "Cost limit of a run with implementation"),
  "night.chain.costUsd": paar("Kostenrahmen eines Durchlaufs ohne Umsetzung", "Cost limit of a run without implementation"),
  "night.chain.planMin": paar("Zeit für den Umsetzungsplan im Durchlauf", "Time for the implementation plan in the run"),
  "night.chain.reviewMin": paar("Zeit fürs Gegenlesen des Plans im Durchlauf", "Time for reviewing the plan in the run"),
  "night.chain.packagesMin": paar("Zeit fürs Aufteilen in Aufgaben im Durchlauf", "Time for splitting into tasks in the run"),
  "night.chain.coverageMin": paar("Zeit für den Abgleich mit der Anforderung im Durchlauf", "Time for matching against the requirement in the run"),
  "night.chain.implementationMin": paar("Zeit fürs Umsetzen im Durchlauf", "Time for implementing in the run"),
  "night.chain.preparationMin": paar("Zeit fürs Vorbereiten des Veröffentlichens im Durchlauf", "Time for preparing publication in the run"),
  "night.chain.transitions.implementationPreparation": paar("Nach dem Umsetzen das Veröffentlichen vorbereiten", "Prepare publication after implementing"),
  "night.model": paar("KI für unbeaufsichtigte Arbeit", "AI for unattended work"),
  "night.tiers": paar("KI je Schwierigkeit", "AI per difficulty"),
  "night.tiers.hard": paar("Schwere Aufgaben", "Hard tasks"),
  "night.tiers.medium": paar("Mittlere Aufgaben", "Medium tasks"),
  "night.tiers.easy": paar("Leichte Aufgaben", "Easy tasks"),
  "night.tiers.hard.model": paar("KI für schwere Aufgaben", "AI for hard tasks"),
  "night.tiers.hard.effort": paar("Denktiefe bei schweren Aufgaben", "Thinking depth for hard tasks"),
  "night.tiers.medium.model": paar("KI für mittlere Aufgaben", "AI for medium tasks"),
  "night.tiers.medium.effort": paar("Denktiefe bei mittleren Aufgaben", "Thinking depth for medium tasks"),
  "night.tiers.easy.model": paar("KI für leichte Aufgaben", "AI for easy tasks"),
  "night.tiers.easy.effort": paar("Denktiefe bei leichten Aufgaben", "Thinking depth for easy tasks"),
  "night.concurrentPackages": paar("Gleichzeitige Aufgaben", "Tasks at the same time"),
  "night.implementationNightMin": paar("Zeitrahmen beim Umsetzen freigegebener Aufgaben", "Time limit for implementing approved tasks"),
  "night.implementationCostUsd": paar("Kostenrahmen beim Umsetzen freigegebener Aufgaben", "Cost limit for implementing approved tasks"),
  checkRun: paar("Täglicher Prüfdurchlauf", "Daily review run"),
  "checkRun.costUsd": paar("Kostenrahmen des täglichen Prüfdurchlaufs", "Cost limit of the daily review run"),
  pacer: paar("Taktgeber", "Pacer"),
  "pacer.enabled": paar("Die KI arbeitet von selbst", "The AI works on its own"),
  "pacer.stage2": paar("Auch planen und schneiden", "Also plan and split"),
  "pacer.stage3": paar("Auch umsetzen", "Also implement"),
  "pacer.preparation": paar("Auch Ideen und Fragen vorbereiten", "Also prepare ideas and questions"),
  "pacer.preparationModel": paar("KI fürs Vorbereiten", "AI for preparing"),
  "pacer.maxTasks": paar("Höchstzahl je Umsetzung", "Maximum per implementation"),
  "pacer.followUps": paar("Nacharbeiten selbst erledigen", "Take care of follow-up work itself"),
  "pacer.followUpsCostShare": paar("Anteil für Nacharbeiten", "Share for follow-up work"),
  "pacer.publish": paar("Auch veröffentlichen", "Also publish"),
  "pacer.publishQuietMinutes": paar("Wartezeit vor dem Veröffentlichen", "Waiting time before publishing"),
  "pacer.publishMaxPerDay": paar("Höchstzahl der Veröffentlichungen am Tag", "Maximum publications per day"),
  "pacer.dailyCostUsd": paar("Kostenrahmen am Tag insgesamt", "Total cost limit per day"),
  "pacer.intervalMinutes": paar("Abstand zwischen zwei Durchgängen", "Interval between two passes"),
  "pacer.machine": paar("Rechner des Taktgebers", "Computer of the pacer"),
  "pacer.projectMachine": paar("Rechner des Projekts", "Computer of the project"),
  "pacer.dialogMinutes": paar("Abstand beim Dialog", "Interval for dialogue"),
  publishRun: paar("Veröffentlichungslauf", "Publish run"),
  "publishRun.deadline": paar("Späteste Uhrzeit fürs Veröffentlichen", "Latest time for publishing"),
  "publishRun.costUsd": paar("Kostenrahmen beim Veröffentlichen", "Cost limit for publishing"),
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

/** Alle Anzeigenamen in einer Sprache: `{ teile, einstellungen }`, je Schluessel ein Text. */
export function anzeigeNamen(sprache) {
  return { teile: inSprache(TEILE, sprache), einstellungen: inSprache(EINSTELLUNGEN, sprache) };
}
