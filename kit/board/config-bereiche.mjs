// SPDX-License-Identifier: MIT
/**
 * board/config-bereiche.mjs — die Bereiche der Einstellungsseite in der App und je Einstellung ihr
 * Bereich, ihr Publikum und ihr Satz (Issue #3379, Plan #3376 E2, E3, E5, E14, Anforderung #3373).
 *
 * Die App gliedert die Einstellungen nach Bereichen, die nach einer Frage heissen, und trennt den
 * Fachbereich von der Technik. Diese Gliederung ist eine eigene Sicht der App: Der Katalog
 * kit/board/config-arten.mjs behaelt die Gliederung von Doku-Seite und Beispieldatei (E2).
 *
 * Schluessel einer Einstellung ist ihr englischer Pfad, wie die Datei ihn schreibt. Je Einstellung
 * `bereich`, `fuer` (`fachbereich` oder `technik`) und `satz` in beiden Sprachen, was sie regelt;
 * kennt das Schema templates/workflow.config.schema.json keine Vorgabe, zusaetzlich `ohneWert` in
 * beiden Sprachen, was dann gilt. Den Namen der Zeile liefert kit/board/config-anzeige.mjs.
 *
 * test/einstellungen-bereiche-abgleich.test.mjs gleicht die Zuordnung mit den Einstellungen des
 * Katalogs der Arten `einrichten` und `vorgabe` ab und nennt jede fehlende und jede ueberzaehlige
 * mit ihrem Pfad (E3). `FEST_ANGEZEIGT` steht getrennt davon und zaehlt nicht mit (E14).
 * test/app-texte.test.mjs haelt Titel, Fragen und das, was der Fachbereich liest, frei von
 * Entwicklerbegriffen.
 *
 * Dieses Modul importiert nichts, damit tools/sync-blobs.mjs es in kit/settings.mjs einbetten
 * kann.
 *
 * QUELLE DER WAHRHEIT: Diese Datei wird im Kit-Repo (claude-workflow-kit) gepflegt.
 * Aenderungen ausschliesslich hier vornehmen, danach `node tools/sync-blobs.mjs`.
 */

const paar = (de, en) => Object.freeze({ de, en });

const bereich = (titel, frage, nurTechnik) => Object.freeze({ titel, frage, nurTechnik });

/** Die Bereiche in der Reihenfolge der Seite, je Bereich Titel und Frage in beiden Sprachen. */
export const BEREICHE = Object.freeze({
  geld: bereich(paar("Geld", "Money"), paar("Wie viel darf die KI ausgeben?", "How much may the AI spend?"), false),
  zeit: bereich(paar("Zeit", "Time"), paar("Wie lange darf die KI arbeiten?", "How long may the AI work?"), false),
  gruendlichkeit: bereich(paar("Gründlichkeit", "Thoroughness"), paar("Wie streng wird geprüft?", "How strictly is the work checked?"), false),
  selbsttaetig: bereich(paar("Selbsttätiger Betrieb", "Working on its own"), paar("Wann arbeitet die KI von selbst?", "When does the AI work on its own?"), false),
  pruefungen: bereich(paar("Prüfungen vor dem Veröffentlichen", "Checks before publishing"), paar("Was wird geprüft, bevor etwas hinausgeht?", "What is checked before anything goes out?"), false),
  modelle: bereich(paar("KI-Modelle", "AI models"), paar("Welche KI macht was?", "Which AI does what?"), true),
  auftritt: bereich(paar("Auftritt der App", "Look of the app"), paar("Wie zeigt sich die App dem Team?", "How does the app present itself to the team?"), true),
  projekt: bereich(paar("Projekt und Anbindung", "Project and connections"), paar("Womit ist das Projekt verbunden?", "What is the project connected to?"), true),
  wartung: bereich(paar("Wartung", "Maintenance"), paar("Stimmt die Einrichtung noch?", "Is the setup still right?"), true),
});

const fach = (b, satz, ohneWert) => Object.freeze({ bereich: b, fuer: "fachbereich", satz, ...(ohneWert ? { ohneWert } : {}) });
const tech = (b, satz, ohneWert) => Object.freeze({ bereich: b, fuer: "technik", satz, ...(ohneWert ? { ohneWert } : {}) });

const NACH_STRENGE = paar("Es gilt, was die Strenge des Projekts vorgibt.", "What the project strictness sets applies.");
const DENKTIEFE_OHNE = paar("Es gilt die Voreinstellung des Werkzeugs.", "The tool's own default applies.");

/** Je englischem Pfad einer Einstellung Bereich, Publikum und Satz; genau die 95 aus #3373 und die beiden der dritten Ausbaustufe (#3490). */
export const EINSTELLUNGEN_IN_BEREICHEN = Object.freeze({
  // Geld — Fachbereich (6)
  "night.chain.costUsdB": fach("geld", paar(
    "Wie viel ein automatischer Durchlauf höchstens kosten darf, der die Aufgaben auch umsetzt, in US-Dollar.",
    "The most an automatic run that also implements the tasks may cost, in US dollars.")),
  "night.chain.costUsd": fach("geld", paar(
    "Wie viel ein automatischer Durchlauf höchstens kosten darf, der nur plant und aufteilt, in US-Dollar.",
    "The most an automatic run that only plans and splits the work may cost, in US dollars.")),
  "night.implementationCostUsd": fach("geld", paar(
    "Wie viel das Umsetzen freigegebener Aufgaben höchstens kosten darf, in US-Dollar; danach beginnt keine weitere Aufgabe.",
    "The most implementing approved tasks may cost, in US dollars; after that no further task starts.")),
  "publishRun.costUsd": fach("geld", paar(
    "Ab welchen Kosten das Veröffentlichen gemeldet wird, in US-Dollar; Prüfen, Reparieren und Veröffentlichen laufen weiter.",
    "From what cost publishing is reported, in US dollars; checking, repairing and publishing go on.")),
  "checkRun.costUsd": fach("geld", paar(
    "Wie viel der tägliche Prüfdurchlauf höchstens kosten darf, in US-Dollar.",
    "The most the daily review run may cost, in US dollars.")),
  "pacer.dailyCostUsd": fach("geld", paar(
    "Wie viel die KI an einem Tag insgesamt höchstens ausgeben darf, wenn sie von selbst arbeitet, in US-Dollar.",
    "The most the AI may spend in total on one day when it works on its own, in US dollars.")),

  // Zeit — Fachbereich (3)
  "night.chain.implementationMin": fach("zeit", paar(
    "Wie lange der Schritt Umsetzen im automatischen Durchlauf höchstens dauern darf, in Minuten.",
    "How long the implementing step of the automatic run may take at most, in minutes.")),
  "night.implementationNightMin": fach("zeit", paar(
    "Nach wie vielen Minuten das Umsetzen freigegebener Aufgaben als zu lang gemeldet wird; weitere Aufgaben beginnen trotzdem. Bis dahin wartet die KI auf einen ausgefallenen Dienst.",
    "After how many minutes implementing approved tasks is reported as taking too long; further tasks still start. Until then the AI waits for a service that is down."),
  paar("Keine Grenze; es gilt nur die Zeit je Aufgabe.", "No limit; only the time per task applies.")),
  "publishRun.deadline": fach("zeit", paar(
    "Bis zu welcher Uhrzeit das Veröffentlichen fertig sein soll; danach wird es gemeldet und läuft weiter. Ein bis dahin nicht gestarteter Auftrag verfällt, und auf einen ausgefallenen Dienst wird nur bis dahin gewartet.",
    "The time of day by which publishing should be finished; after it, this is reported and publishing goes on. An order not started by then lapses, and a service that is down is only waited for until then.")),

  // Zeit — Technik (10)
  "night.chain.planMin": tech("zeit", paar(
    "Wie lange der Schritt Umsetzungsplan im automatischen Durchlauf höchstens dauern darf, Nachbesserungen eingeschlossen, in Minuten.",
    "How long the implementation plan step of the automatic run may take at most, corrections included, in minutes.")),
  "night.chain.packagesMin": tech("zeit", paar(
    "Wie lange der Schritt Aufteilen in Aufgaben im automatischen Durchlauf höchstens dauern darf, Nachbesserungen eingeschlossen, in Minuten.",
    "How long the step of splitting into tasks in the automatic run may take at most, corrections included, in minutes.")),
  "night.chain.reviewMin": tech("zeit", paar(
    "Wie lange der Schritt Gegenlesen des Plans im automatischen Durchlauf höchstens dauern darf, in Minuten.",
    "How long the plan review step of the automatic run may take at most, in minutes.")),
  "night.chain.coverageMin": tech("zeit", paar(
    "Wie lange der Schritt Abgleich der Aufgaben mit der Anforderung im automatischen Durchlauf höchstens dauern darf, in Minuten.",
    "How long the step of matching the tasks against the requirement in the automatic run may take at most, in minutes.")),
  "night.chain.preparationMin": tech("zeit", paar(
    "Wie lange der Schritt Vorbereiten des Veröffentlichens im automatischen Durchlauf höchstens dauern darf, Warten und Prüflauf eingeschlossen, in Minuten.",
    "How long the step of preparing publication in the automatic run may take at most, waiting and check run included, in minutes.")),
  "checkLimits.workMin": tech("zeit", paar(
    "Ab wie vielen Minuten eine Prüfung während der Arbeit und beim Abschluss als zu langsam gemeldet wird; sie läuft trotzdem zu Ende.",
    "After how many minutes a check during work and at completion is reported as too slow; it still runs to the end.")),
  "checkLimits.publishMin": tech("zeit", paar(
    "Ab wie vielen Minuten eine Prüfung vor dem Veröffentlichen als zu langsam gemeldet wird; sie läuft trotzdem zu Ende.",
    "After how many minutes a check before publishing is reported as too slow; it still runs to the end.")),
  "checkLimits.silenceMin": tech("zeit", paar(
    "Nach wie vielen Minuten ohne jede Ausgabe eine Prüfung als hängend gilt und abgebrochen wird.",
    "After how many minutes without any output a check counts as hanging and is aborted.")),
  "checkLimits.codeReviewMin": tech("zeit", paar(
    "Wie viele Minuten das Code-Review vor dem Veröffentlichen höchstens dauern darf; danach gilt es als ausgefallen.",
    "How many minutes the code review before publishing may take at most; after that it counts as failed.")),
  hotfixMinutes: tech("zeit", paar(
    "Zielmarke in Minuten für eine schnelle Behebung in Betrieb; sie ist ein Ziel, keine Abbruchgrenze.",
    "Target time in minutes for a quick fix in production; it is a goal, not a hard stop.")),

  // Gründlichkeit — Fachbereich (4)
  strictness: fach("gruendlichkeit", paar(
    "Wie streng das Projekt geprüft wird: leicht für Versuche, normal für gewöhnliche Projekte, streng bei hohem Sicherheitsanspruch.",
    "How strictly the project is checked: light for experiments, normal for ordinary projects, strict for high security needs.")),
  "reviewStages.requirement.reviewer": fach("gruendlichkeit", paar(
    "Wie viele KI-Modelle eine Anforderung gegenlesen, bevor ein Plan daraus entsteht.",
    "How many AI models review a requirement before a plan is made from it.")),
  "reviewStages.plan.reviewer": fach("gruendlichkeit", paar(
    "Wie viele KI-Modelle einen Umsetzungsplan gegenlesen, bevor Aufgaben daraus entstehen.",
    "How many AI models review an implementation plan before tasks are made from it.")),
  "issueReview.requiredBeforeReady": fach("gruendlichkeit", paar(
    "Ob eine Aufgabe erst umgesetzt wird, nachdem sie gegengelesen wurde.",
    "Whether a task is only implemented after it has been reviewed.")),

  // Gründlichkeit — Technik (10)
  "reviewStages.issue.reviewer": tech("gruendlichkeit", paar(
    "Wie viele KI-Modelle eine einzelne Aufgabe gegenlesen, wenn sie gegengelesen wird.",
    "How many AI models review a single task when it is reviewed.")),
  history: tech("gruendlichkeit", paar(
    "Ob vor einer neuen Anforderung oder einem Plan frühere Anforderungen zum selben Thema gesucht und genannt werden.",
    "Whether earlier requirements on the same topic are looked up and named before a new requirement or plan is written.")),
  "strictnessOverrides.pushScope": tech("gruendlichkeit", paar(
    "Weicht von der Strenge ab: ob vor dem Veröffentlichen nur die berührten Bereiche oder der ganze Stand geprüft werden.",
    "Deviates from the strictness: whether only the touched areas or the whole state are checked before publishing."), NACH_STRENGE),
  "strictnessOverrides.mutation": tech("gruendlichkeit", paar(
    "Weicht von der Strenge ab: ob der Mutationstest vor dem Veröffentlichen ausfällt, nur berichtet oder unter seiner Marke anhält.",
    "Deviates from the strictness: whether the mutation test before publishing is skipped, only reported, or stops below its threshold."), NACH_STRENGE),
  "strictnessOverrides.quality": tech("gruendlichkeit", paar(
    "Weicht von der Strenge ab: ob eine fehlende Gütemessung oder Marke als Lücke genannt wird.",
    "Deviates from the strictness: whether a missing quality measurement or threshold is named as a gap."), NACH_STRENGE),
  "strictnessOverrides.security": tech("gruendlichkeit", paar(
    "Weicht von der Strenge ab: ob die Sicherheitsprüfung vor jedem Veröffentlichen oder erst vor der Auslieferung läuft.",
    "Deviates from the strictness: whether the security check runs before every publication or only before delivery."), NACH_STRENGE),
  "strictnessOverrides.codeReview": tech("gruendlichkeit", paar(
    "Weicht von der Strenge ab: ob vor dem Veröffentlichen von selbst eine fremde KI den Code liest.",
    "Deviates from the strictness: whether another AI reads the code on its own before publishing."), NACH_STRENGE),
  "strictnessOverrides.deliveryCatchUp": tech("gruendlichkeit", paar(
    "Weicht von der Strenge ab: ob vor der Auslieferung voller Prüflauf, Mutationstest und Sicherheitsprüfung nachgeholt werden.",
    "Deviates from the strictness: whether the full check run, mutation test and security check are caught up before delivery."), NACH_STRENGE),
  commitGate: tech("gruendlichkeit", paar(
    "Ob vor jedem Festhalten der Arbeit (Commit) ein grüner Prüflauf verlangt wird; aus nur bei bewusstem Verzicht.",
    "Whether a green check run is required before work is saved (commit); off only as a deliberate choice.")),
  nodeVersionMatch: tech("gruendlichkeit", paar(
    "Ob die Hauptversion von Node auf diesem Rechner mit der der Prüfmaschinen abgeglichen wird.",
    "Whether the major Node version on this computer is matched against that of the check machines.")),

  // Selbsttätiger Betrieb — Fachbereich (1)
  "pacer.enabled": fach("selbsttaetig", paar(
    "Ob die KI in diesem Projekt von selbst arbeitet; abgeschaltet beginnt nichts Neues, Laufendes endet regulär.",
    "Whether the AI works on its own in this project; switched off, nothing new starts and running work ends normally.")),

  // Selbsttätiger Betrieb — Technik (12)
  "pacer.intervalMinutes": tech("selbsttaetig", paar(
    "Abstand in Minuten, in dem der Taktgeber zusätzlich zum Ende jedes Laufs an die Reihe kommt.",
    "Interval in minutes at which the pacer takes its turn, in addition to the end of every run.")),
  "night.concurrentPackages": tech("selbsttaetig", paar(
    "Wie viele Aufgaben das Umsetzen gleichzeitig bearbeitet; 1 schaltet das gleichzeitige Umsetzen aus.",
    "How many tasks implementation works on at the same time; 1 turns parallel implementation off.")),
  "backup.automatic": tech("selbsttaetig", paar(
    "Ob der unbeaufsichtigte Lauf nach jeder fertigen Aufgabe von selbst eine Sicherung anlegt.",
    "Whether the unattended run makes a backup on its own after every finished task.")),
  "pacer.stage2": tech("selbsttaetig", paar(
    "Ob der Taktgeber aus einer geklärten Anforderung auch Plan, Gegenlesen und Aufgaben anstößt.",
    "Whether the pacer also starts plan, review and tasks from a clarified requirement.")),
  "pacer.stage3": tech("selbsttaetig", paar(
    "Ob der Taktgeber die Umsetzung freigegebener Aufgaben von selbst startet; freigeben und in die Produktion übertragen bleibt beim Menschen, das Veröffentlichen hat eine eigene Einstellung.",
    "Whether the pacer starts implementing approved tasks on its own; approving and transferring to production stay with the human, publishing has a setting of its own.")),
  "pacer.followUps": tech("selbsttaetig", paar(
    "Ob die KI Nacharbeiten aus ihren eigenen Prüfungen selbst erledigt, ohne dass du jede einzeln freigibst; geht nur, wenn sie auch umsetzt.",
    "Whether the AI takes care of follow-up work from its own checks itself, without you approving each one; only possible when it also implements.")),
  "pacer.followUpsCostShare": tech("selbsttaetig", paar(
    "Wie viel vom Kostenrahmen am Tag höchstens auf diese Nacharbeiten entfällt, in Prozent.",
    "How much of the cost limit per day may go to this follow-up work at most, in percent.")),
  "pacer.publish": tech("selbsttaetig", paar(
    "Ob der Taktgeber Fertiges von selbst veröffentlicht, sobald eine Weile nichts mehr umzusetzen ist; geht nur, wenn er auch umsetzt, und in die Produktion überträgt weiter der Mensch.",
    "Whether the pacer publishes finished work on its own once there has been nothing left to implement for a while; only possible when it also implements, and transferring to production stays with the human.")),
  "pacer.publishQuietMinutes": tech("selbsttaetig", paar(
    "Wie viele Minuten lang nichts mehr umzusetzen sein darf, bevor der Taktgeber von selbst veröffentlicht.",
    "For how many minutes there must be nothing left to implement before the pacer publishes on its own.")),
  "pacer.publishMaxPerDay": tech("selbsttaetig", paar(
    "Wie oft am Tag der Taktgeber höchstens von selbst mit dem Veröffentlichen beginnt; was du selbst startest, zählt nicht mit.",
    "How often per day the pacer starts publishing on its own at most; what you start yourself does not count.")),
  "pacer.preparation": tech("selbsttaetig", paar(
    "Ob der Taktgeber neue Ideen klärt, offene Fragen mit Empfehlung vorbereitet und Antworten einarbeitet, auch ohne Fernbetrieb; entscheiden bleibt beim Menschen.",
    "Whether the pacer clarifies new ideas, prepares open questions with a recommendation and works in answers, even without remote operation; deciding stays with the human.")),
  "pacer.preparationModel": tech("selbsttaetig", paar(
    "Die KI, mit der der Taktgeber Ideen und Fragen vorbereitet, Antworten einarbeitet und im Gespräch antwortet.",
    "The AI the pacer uses to prepare ideas and questions, work in answers and reply in conversations."),
  paar("Keine eigene Wahl; es gilt das Modell der übrigen Läufe.", "No choice of its own; the model of the other runs applies.")),
  "pacer.maxTasks": tech("selbsttaetig", paar(
    "Wie viele Aufgaben eine vom Taktgeber gestartete Umsetzung höchstens bearbeitet.",
    "How many tasks an implementation started by the pacer works on at most."),
  paar("Keine eigene Zahl; es gilt die Grenze des von Hand gestarteten Laufs.", "No number of its own; the limit of the run started by hand applies.")),
  "pacer.dialogMinutes": tech("selbsttaetig", paar(
    "Abstand in Minuten, in dem der Taktgeber nachsieht, ob Ideen, Fragen, Antworten oder Gespräche auf Vorarbeit warten.",
    "Interval in minutes at which the pacer checks whether ideas, questions, answers or conversations are waiting for preparation.")),
  "pacer.machine": tech("selbsttaetig", paar(
    "Der Rechner, auf dem der Taktgeber läuft, für alle Rechner des Projekts derselbe.",
    "The computer the pacer runs on, the same for all computers of the project."),
  paar("Kein Rechner; der Taktgeber läuft nirgends.", "No computer; the pacer runs nowhere.")),
  "pacer.projectMachine": tech("selbsttaetig", paar(
    "Ob nur der Rechner des Taktgebers Aufgaben dieses Projekts umsetzt; jeder andere Rechner beginnt eine Umsetzung dann dort.",
    "Whether only the computer of the pacer implements tasks of this project; every other computer then starts an implementation there.")),
  "night.chain.transitions.implementationPreparation": tech("selbsttaetig", paar(
    "Ob der automatische Durchlauf nach dem Umsetzen von selbst das Veröffentlichen vorbereitet; veröffentlicht wird dabei nichts.",
    "Whether the automatic run prepares publication on its own after implementing; nothing is published by this.")),
  "hosting.mode": tech("selbsttaetig", paar(
    "Schaltet den Fernbetrieb ein: Die KI arbeitet im Rechenzentrum des Anbieters, Fragen und Freigaben gehen über die Aufgabentafel.",
    "Turns on remote operation: the AI works in the provider's data centre, questions and approvals go through the task board."),
  paar("Kein Fernbetrieb; die KI arbeitet auf den eigenen Rechnern.", "No remote operation; the AI works on your own computers.")),

  // Prüfungen vor dem Veröffentlichen — Technik (13)
  buildChecks: tech("pruefungen", paar(
    "Die Prüfkommandos (Bauen, Tests), die beim Abschluss einer Aufgabe und vor dem Veröffentlichen laufen.",
    "The check commands (build, tests) that run when a task is completed and before publishing.")),
  checkAreas: tech("pruefungen", paar(
    "Die benannten Bereiche des Projekts mit ihren Pfadmustern; eine Prüfung mit Bereich läuft nur, wenn einer davon berührt ist.",
    "The named areas of the project with their path patterns; a check with an area only runs when one of them is touched."),
  paar("Keine Bereiche; jede Prüfung läuft immer.", "No areas; every check always runs.")),
  noCheck: tech("pruefungen", paar(
    "Dateien, zu denen es mit Grund nichts zu prüfen gibt.",
    "Files that, for a stated reason, have nothing to check.")),
  coupledAreas: tech("pruefungen", paar(
    "Bereiche, die eine gemessene Kopplung in fast alle Prüfungen zwingt, jeweils mit Grund.",
    "Areas that a measured coupling forces into almost every check, each with a reason.")),
  testLocations: tech("pruefungen", paar(
    "Wo die Tests eines Bausteins liegen; daraus kommen Hinweise auf Tests, die ein Plan nicht nennt.",
    "Where the tests of a component are kept; this yields hints about tests a plan does not name."),
  paar("Es gelten die Ablagen, die das Kit für TypeScript und Java kennt.", "The test locations the kit knows for TypeScript and Java apply.")),
  scaffoldOnly: tech("pruefungen", paar(
    "Pfade, die Tests nur als Gerüst anlegen; ihre Erwähnung in einem Test zählt nicht als Kopplung.",
    "Paths that tests only create as scaffolding; mentioning them in a test does not count as coupling.")),
  contractRepos: tech("pruefungen", paar(
    "Partnerprojekte, die etwas lesen oder schreiben, das dieses Projekt festlegt; jeder Plan nennt dann seine Verträge mit ihnen.",
    "Partner projects that read or write something this project defines; every plan then names its contracts with them."),
  paar("Keine Partnerprojekte; Pläne nennen keine Verträge.", "No partner projects; plans name no contracts.")),
  pushCheck: tech("pruefungen", paar(
    "Wo der volle Prüflauf vor dem Veröffentlichen stattfindet: auf dem eigenen Rechner oder im Build-Dienst.",
    "Where the full check run before publishing takes place: on your own computer or in the build service.")),
  mutationCommand: tech("pruefungen", paar(
    "Das Kommando für den Mutationstest, der einmal vor jedem Veröffentlichen läuft; leer heißt kein Mutationstest.",
    "The command for the mutation test that runs once before every publication; empty means no mutation test.")),
  "mutationQuality.pattern": tech("pruefungen", paar(
    "Das Muster, mit dem der gemessene Prozentwert aus der Ausgabe des Mutationstests gelesen wird.",
    "The pattern used to read the measured percentage from the output of the mutation test."),
  paar("Kein Messwert; der Mutationstest wird nur berichtet.", "No measured value; the mutation test is only reported.")),
  "mutationQuality.marker": tech("pruefungen", paar(
    "Der Prozentwert, ab dem der Mutationstest genügt, von 0 bis 100.",
    "The percentage from which the mutation test is good enough, from 0 to 100."),
  paar("Keine Marke; der Mutationstest hält nichts an.", "No threshold; the mutation test stops nothing.")),
  qualityCommands: tech("pruefungen", paar(
    "Weitere Kommandos, die eine Gütemessung starten; eine Aufgabe, deren Kriterium eines davon nennt, wird abgewiesen.",
    "Further commands that start a quality measurement; a task whose criterion names one of them is rejected.")),
  "findingMeasurement.testCommand": tech("pruefungen", paar(
    "Das Kommando, mit dem eine einzelne Testdatei läuft, mit {file} für ihren Pfad; damit kann ein Fund einen Test als Beleg mitbringen.",
    "The command that runs a single test file, with {file} for its path; with it a finding can bring a test as evidence."),
  paar("Ein Fund kann keinen Test als Beleg mitbringen.", "A finding cannot bring a test as evidence.")),

  // KI-Modelle — Technik (13)
  "night.model": tech("modelle", paar(
    "Das Modell für unbeaufsichtigte Arbeit, wenn eine Aufgabe kein eigenes nennt.",
    "The model for unattended work when a task names none of its own.")),
  "night.tiers.hard.model": tech("modelle", paar(
    "Das Modell für Aufgaben der Stufe schwer.",
    "The model for tasks of the hard tier.")),
  "night.tiers.hard.effort": tech("modelle", paar(
    "Wie gründlich das Modell bei schweren Aufgaben nachdenkt.",
    "How thoroughly the model thinks on hard tasks."), DENKTIEFE_OHNE),
  "night.tiers.medium.model": tech("modelle", paar(
    "Das Modell für Aufgaben der Stufe mittel.",
    "The model for tasks of the medium tier.")),
  "night.tiers.medium.effort": tech("modelle", paar(
    "Wie gründlich das Modell bei mittleren Aufgaben nachdenkt.",
    "How thoroughly the model thinks on medium tasks."), DENKTIEFE_OHNE),
  "night.tiers.easy.model": tech("modelle", paar(
    "Das Modell für Aufgaben der Stufe leicht.",
    "The model for tasks of the easy tier.")),
  "night.tiers.easy.effort": tech("modelle", paar(
    "Wie gründlich das Modell bei leichten Aufgaben nachdenkt.",
    "How thoroughly the model thinks on easy tasks."), DENKTIEFE_OHNE),
  "issueReview.reviewers": tech("modelle", paar(
    "Die KI-Modelle, die Anforderungen, Pläne und Aufgaben gegenlesen; genommen werden die vordersten, die nicht selbst geschrieben haben.",
    "The AI models that review requirements, plans and tasks; the foremost ones that did not write the text are taken."),
  paar("Kein prüfendes Modell eingetragen.", "No reviewing model entered.")),
  "issueReview.pairs": tech("modelle", paar(
    "Feste Zuordnung, welches Modell die Texte welches Autors gegenliest; sie geht der Reihenfolge vor.",
    "Fixed assignment of which model reviews which author's texts; it takes precedence over the order."),
  paar("Keine feste Zuordnung; es gilt die Reihenfolge der prüfenden Modelle.", "No fixed assignment; the order of the reviewing models applies.")),
  reviewModel: tech("modelle", paar(
    "Das Claude-Modell, das den Code vor dem Veröffentlichen liest.",
    "The Claude model that reads the code before publishing.")),
  reviewCommand: tech("modelle", paar(
    "Ein fremdes Werkzeug, das den Code statt des Claude-Modells liest, als Kommandozeile.",
    "Another tool that reads the code instead of the Claude model, as a command line."),
  paar("Kein fremdes Werkzeug; es liest das Claude-Modell.", "No other tool; the Claude model reads.")),
  reviewEnv: tech("modelle", paar(
    "Namen weiterer Umgebungsvariablen, die das fremde Werkzeug für die Durchsicht erhält.",
    "Names of further environment variables the other review tool receives."),
  paar("Nur die Grundvariablen und die Anmeldung seines Anbieters.", "Only the basic variables and the login of its provider.")),
  reviewScope: tech("modelle", paar(
    "Ob die Durchsicht nur die Änderungen seit dem letzten Veröffentlichen oder den ganzen Quelltext liest.",
    "Whether the review reads only the changes since the last publication or the whole source code.")),

  // Auftritt der App — Technik (7)
  "app.brand.name": tech("auftritt", paar(
    "Der Name der App in der Marke des Kunden, wie er in der App und ihren Mitteilungen erscheint.",
    "The app's name in the customer's brand, as it appears in the app and its notifications."),
  paar("Die App heißt Kit.", "The app is called Kit.")),
  "app.brand.logo": tech("auftritt", paar(
    "Pfad zum Logo im Projekt, als PNG oder SVG bis 512 KB.",
    "Path to the logo in the project, as PNG or SVG up to 512 KB."),
  paar("Kein Logo.", "No logo.")),
  "app.brand.accent": tech("auftritt", paar(
    "Die Akzentfarbe des Kunden als #rrggbb; die App leitet alle Abstufungen daraus ab.",
    "The customer's accent colour as #rrggbb; the app derives all shades from it."),
  paar("Die Akzentfarbe des Kits.", "The kit's accent colour.")),
  "app.brand.accentDark": tech("auftritt", paar(
    "Die Akzentfarbe für den Dunkelmodus als #rrggbb.",
    "The accent colour for dark mode as #rrggbb."),
  paar("Die App leitet sie aus der Akzentfarbe ab.", "The app derives it from the accent colour.")),
  "app.publish.team": tech("auftritt", paar(
    "Der Satz neben „An das Team geben“, wer den Stand danach sieht.",
    "The sentence next to “Share with team” saying who sees the state afterwards."),
  paar("Kein eigener Satz; die App sagt es allgemein.", "No sentence of your own; the app says it in general terms.")),
  "app.publish.production": tech("auftritt", paar(
    "Der Satz neben „In den Betrieb übernehmen“, wer den Stand danach sieht.",
    "The sentence next to “Go live” saying who sees the state afterwards."),
  paar("Kein eigener Satz; die App sagt es allgemein.", "No sentence of your own; the app says it in general terms.")),
  "app.controlCenterUrl": tech("auftritt", paar(
    "Die Adresse des Leitstands, die „Im Leitstand ansehen“ öffnet.",
    "The address of the control center that “View in control center” opens."),
  paar("Kein Leitstand; die Verweise darauf entfallen.", "No control center; the links to it are left out.")),

  // Projekt und Anbindung — Technik (20)
  language: tech("projekt", paar(
    "Die Sprache des Kits in diesem Projekt, Deutsch oder Englisch; sie gilt für das ganze Team.",
    "The kit's language in this project, German or English; it applies to the whole team.")),
  codeHost: tech("projekt", paar(
    "Wo der Code des Projekts liegt.",
    "Where the project's code is stored.")),
  issueTracker: tech("projekt", paar(
    "Wo die Aufgaben des Projekts verwaltet werden; der Ort darf von dem des Codes abweichen.",
    "Where the project's tasks are managed; it may differ from where the code is stored.")),
  "toolbox.host": tech("projekt", paar(
    "Die Adresse der eigenen Aufgabentafel.",
    "The address of your own task board."),
  paar("Keine Adresse; die eigene Aufgabentafel ist nicht angebunden.", "No address; your own task board is not connected.")),
  "toolbox.tokenFile": tech("projekt", paar(
    "Die Datei mit dem Zugangsschlüssel zur eigenen Aufgabentafel, relativ zum Projekt; nie der Schlüssel selbst.",
    "The file with the access key for your own task board, relative to the project; never the key itself."),
  paar("Der Schlüssel kommt aus der Umgebung oder aus der Anmeldung auf diesem Rechner.", "The key comes from the environment or from the login on this computer.")),
  "github.projectNumber": tech("projekt", paar(
    "Die Nummer der Aufgabentafel auf GitHub, über die das Kit die Spalten bewegt.",
    "The number of the task board on GitHub through which the kit moves the columns."),
  paar("Keine Aufgabentafel; Spalten lassen sich nicht bewegen.", "No task board; columns cannot be moved.")),
  "local.issuesDir": tech("projekt", paar(
    "Der Ordner der Aufgaben, wenn die Aufgabenliste auf diesem Rechner liegt, relativ zum Projekt.",
    "The task folder when the task list lives on this computer, relative to the project.")),
  runsInstance: tech("projekt", paar(
    "Ob das Projekt einen laufenden Betrieb hat; ohne ihn entfallen Zurückkehren und der Halt vor der Freigabe zur Auslieferung.",
    "Whether the project has a live system; without one, rollback and the stop before release to delivery are left out.")),
  mainBranch: tech("projekt", paar(
    "Der Branch, auf dem die Arbeit festgehalten und veröffentlicht wird.",
    "The branch on which work is saved and published.")),
  productionBranch: tech("projekt", paar(
    "Der Branch des Stands für den Betrieb, Ziel der Freigabe zur Auslieferung.",
    "The branch of the live state, target of the release to delivery.")),
  "columns.backlog": tech("projekt", paar(
    "Der Name der Spalte für wartende Aufgaben auf der Aufgabentafel.",
    "The name of the column for waiting tasks on the task board.")),
  "columns.ready": tech("projekt", paar(
    "Der Name der Spalte für freigegebene Aufgaben.",
    "The name of the column for approved tasks.")),
  "columns.in_progress": tech("projekt", paar(
    "Der Name der Spalte für die Aufgabe, an der gerade gearbeitet wird.",
    "The name of the column for the task being worked on.")),
  "columns.in_review": tech("projekt", paar(
    "Der Name der Spalte für fertige Aufgaben, die noch geprüft werden.",
    "The name of the column for finished tasks still to be checked.")),
  "columns.done": tech("projekt", paar(
    "Der Name der Spalte für erledigte Aufgaben.",
    "The name of the column for finished tasks.")),
  installCommand: tech("projekt", paar(
    "Das Kommando, das die Abhängigkeiten des Projekts in einer frischen Arbeitskopie herstellt.",
    "The command that installs the project's dependencies in a fresh working copy.")),
  formatFixCommand: tech("projekt", paar(
    "Das Kommando, das Formatierungsfehler von selbst behebt, bevor die Prüfungen erneut laufen.",
    "The command that fixes formatting errors on its own before the checks run again.")),
  "release.commands": tech("projekt", paar(
    "Die Kommandos, die Version und Änderungsliste fortschreiben, in ihrer Reihenfolge.",
    "The commands that advance the version and change list, in their order."),
  paar("Version und Änderungsliste werden nicht fortgeschrieben.", "The version and change list are not advanced.")),
  "release.publishCommands": tech("projekt", paar(
    "Die Kommandos, die beim kurzen Weg der Freigabe zur Auslieferung Version und Änderungsliste mit der gewählten Stufe fortschreiben.",
    "The commands that advance the version and change list with the chosen level on the short path of the release to delivery."),
  paar("Der kurze Weg entfällt.", "The short path is not available.")),
  "app.priorities": tech("projekt", paar(
    "Hier steht, wie die Prioritäts-Kennzeichen an der Aufgabentafel des Projekts heißen, die höchste zuerst.",
    "This is where the names of the priority markers on the project's task board are kept, highest first.")),
});

/**
 * Feste Werte, die die Seite nur anzeigt (E14): der Rahmen fuer „Gleich erledigen“. Nicht Teil der
 * 99, ohne „Ändern“; den Wert liest die App aus dem Katalog.
 */
export const FEST_ANGEZEIGT = Object.freeze({
  "app.quickFix.timeMin": fach("geld", paar(
    "Wie lange „Gleich erledigen“ höchstens arbeitet, in Minuten; fest vorgegeben.",
    "How long “Fix right away” works at most, in minutes; fixed by the kit.")),
  "app.quickFix.costUsd": fach("geld", paar(
    "Wie viel „Gleich erledigen“ höchstens kostet, in US-Dollar; fest vorgegeben.",
    "How much “Fix right away” costs at most, in US dollars; fixed by the kit.")),
});

/**
 * Einstellungen des Katalogs, die die Seite bewusst nicht zeigt, je Pfad der Grund. Sie zaehlen
 * nicht zu den 99, und der Abgleich verlangt fuer sie keinen Bereich und keinen Namen. Den Zeitpunkt
 * der Zustimmung zur Vorarbeit schreibt und entfernt `speichere` in kit/settings.mjs (Issue #3591,
 * Plan #3581 E1).
 */
export const NOCH_NICHT_ANGEZEIGT = Object.freeze({
  "pacer.preparationSince": "Den Zeitpunkt setzt das Kit beim Einschalten von pacer.preparation und entfernt ihn beim Ausschalten; von Hand ist dort nichts zu wählen (Plan #3581 E1).",
});

const SPRACHEN = new Set(["de", "en"]);

const zeile = (pfad, eintrag, s, fest) => ({
  pfad,
  fuer: eintrag.fuer,
  satz: eintrag.satz[s],
  ...(eintrag.ohneWert ? { ohneWert: eintrag.ohneWert[s] } : {}),
  ...(fest ? { fest: true } : {}),
});

/**
 * Die Bereiche in der gewaehlten Sprache, in der Reihenfolge der Seite: je Bereich `id`, `titel`,
 * `frage`, `nurTechnik` und `einstellungen`, darin je Zeile `pfad`, `fuer`, `satz`, wo noetig
 * `ohneWert`, bei einem festen Wert `fest: true`. Eine unbekannte Sprache faellt auf Deutsch.
 */
export function bereicheFuer(sprache) {
  const s = SPRACHEN.has(sprache) ? sprache : "de";
  return Object.entries(BEREICHE).map(([id, b]) => ({
    id,
    titel: b.titel[s],
    frage: b.frage[s],
    nurTechnik: b.nurTechnik,
    einstellungen: [
      ...Object.entries(EINSTELLUNGEN_IN_BEREICHEN).filter(([, e]) => e.bereich === id).map(([pfad, e]) => zeile(pfad, e, s, false)),
      ...Object.entries(FEST_ANGEZEIGT).filter(([, e]) => e.bereich === id).map(([pfad, e]) => zeile(pfad, e, s, true)),
    ],
  }));
}
