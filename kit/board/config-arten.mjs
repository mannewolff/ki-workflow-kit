// SPDX-License-Identifier: MIT
/**
 * board/config-arten.mjs — je Einstellung ihre Art (Issue #2595, Plan #2593 E1, E7, E8, E14).
 *
 * Eine Einstellung gibt es nur, wo ein Projekt etwas entscheidet (Regel `R-config`). Dieser
 * Katalog legt fest, welche Art jede der 158 Einstellungen hat, gezaehlt wie in #2548: jeder
 * einzeln einstellbare Wert, eine Liste einmal, `pushCheck` einmal mit seinen drei Blaettern.
 *
 *   einrichten  beim Einrichten noetig, das Kit kann es nicht erraten
 *   vorgabe     das Kit bringt eine passende Vorgabe mit, ein Projekt aendert sie mit Grund
 *   fest        keine Einstellung mehr, das Kit gibt den Wert je Sprache vor
 *   abgeleitet  keine Einstellung mehr, das Kit bestimmt den Wert nach einer Regel
 *   verwaltet   keine Einstellung mehr, das Kit setzt den Wert selbst
 *   entfallen   keine Einstellung mehr, ihr Inhalt steht an anderer Stelle
 *
 * Schluessel sind die englischen Pfade, wie sie in der Datei stehen. Je Eintrag `art` und
 * `gruppe`; bei `fest` der Wert je Sprache (`wert`), bei `abgeleitet` die Regel (`regel`), bei
 * allem, was keine Einstellung mehr ist, der Grund fuer die Meldung nach dem Update (`grund`).
 * Daneben die ausgelieferten Claude-Modelle, die frueheren Modellvorgaben und die bekannten
 * Familien der Pruefer mit ihrer Erkennungsregel.
 *
 * Dieses Modul importiert nur `node:path`, damit tools/sync-blobs.mjs es in kit/settings.mjs einbetten
 * und der Installer es als Board-Teil laden kann (E1).
 *
 * QUELLE DER WAHRHEIT: Diese Datei wird im Kit-Repo (claude-workflow-kit) gepflegt.
 * Aenderungen ausschliesslich hier vornehmen, danach `node tools/sync-blobs.mjs`.
 */

import { basename } from "node:path";

/** Die Arten in der Reihenfolge der Zaehlung. */
export const ARTEN = Object.freeze(["einrichten", "vorgabe", "fest", "abgeleitet", "verwaltet", "entfallen"]);

/** Die ausgelieferten Claude-Modelle; Quelle von `night.models` (E8). */
export const MODELLE = Object.freeze(["claude-opus-5-6", "claude-opus-5-5", "claude-opus-5", "claude-sonnet-5-6", "claude-sonnet-5", "claude-fable-5"]);

/** Die Vorgabe jedes Modellfelds (E8). */
export const MODELLVORGABE = "claude-opus-5-6";

/** Fruehere Vorgaben der Modellfelder; ein Eintrag gleich einer davon nimmt das Update heraus (E8). */
export const FRUEHERE_MODELLVORGABEN = Object.freeze(["claude-opus-4-8", "claude-opus-5", "claude-opus-5-5"]);

/**
 * Die bekannten Familien der Pruefer mit ihrer Erkennungsregel (E7), gelesen von
 * `familieVon`: Ein Name gehoert zur Familie, wenn er mit einem
 * Praefix beginnt, einen der Teile enthaelt oder einem der Namen gleicht, jeweils klein geschrieben.
 */
export const FAMILIEN = Object.freeze([
  Object.freeze({ familie: "claude", praefixe: ["claude"], enthaelt: ["opus", "sonnet", "fable", "haiku"], gleich: [] }),
  Object.freeze({ familie: "openai", praefixe: ["gpt"], enthaelt: [], gleich: ["codex"] }),
]);

/**
 * Der Leseschutz bekannter Pruefprogramme (E7): je Programm ohne Pfad die Argumente, die das Kit
 * an den Aufruf haengt. Ein Programm, das hier fehlt, braucht eine eigene Angabe.
 */
export const LESESCHUTZ = Object.freeze({ codex: Object.freeze(["--sandbox", "read-only"]) });

/** Die Familie eines Modell- oder Programmnamens; `null`, wenn keine Regel greift (E7). */
export function familieVon(name) {
  const klein = typeof name === "string" ? name.trim().toLowerCase() : "";
  if (klein === "") return null;
  const treffer = FAMILIEN.find(({ praefixe, enthaelt, gleich }) =>
    praefixe.some((p) => klein.startsWith(p)) || enthaelt.some((t) => klein.includes(t)) || gleich.includes(klein));
  return treffer?.familie ?? null;
}

/** Die Familie eines Modell- oder Programmnamens nach der Familienliste; `null`, wenn keine Regel greift. */
export function modellFamilie(modell) {
  return familieVon(modell);
}

/** Eine von Hand genannte Familie, klein geschrieben; `null` ohne Angabe. */
export const familieAus = (wert) => (typeof wert === "string" && wert.trim() !== "" ? wert.trim().toLowerCase() : null);

/** Die Woerter einer Kommandozeile: am Leerraum zerlegt, ohne Shell. */
export const woerter = (zeile) => zeile.trim().split(/\s+/).filter(Boolean);

/** Das Programm eines Aufrufs ohne Pfad, wie es auch die Tabelle der Lesegrenzen liest. */
export const programmVon = (aufruf) => (typeof aufruf === "string" ? basename(woerter(aufruf)[0] ?? "") : undefined);

/** Die Familie eines Eintrags von `issueReview.reviewers`: `family`, sonst `model`, sonst das Programm von `command`. Der Name ist frei gewaehlt und zaehlt nicht. */
export function eintragFamilie(eintrag) {
  return familieAus(eintrag.family)
    ?? modellFamilie(eintrag.model)
    ?? (eintrag.kind === "command" ? modellFamilie(programmVon(eintrag.command)) : null);
}

const paar = (de, en) => Object.freeze({ de, en });
const gleich = (wert) => paar(wert, wert);

const GRUND = Object.freeze({
  phrasen: paar(
    "Die getippten Phrasen sind je Sprache fest; eine eigene Phrase wäre ein zweiter Ort für denselben Stop-Punkt.",
    "The typed phrases are fixed per language; a phrase of your own would be a second place for the same stop point.",
  ),
  kennzeichen: paar(
    "Kennzeichen am Board lesen Kit und kanban-kit gleichermaßen; ein anderer Name trennt die beiden.",
    "Board labels are read by the kit and kanban-kit alike; a different name separates the two.",
  ),
  fristen: paar(
    "Mit diesen Wiederholungen und Fristen schützt sich der automatische Lauf selbst; das Kit gibt sie vor.",
    "The automatic run protects itself with these retries and deadlines; the kit sets them.",
  ),
  uebergaenge: paar(
    "Die Übergänge der Kette gibt das Kit vor; freigegeben wird die Umsetzung an der einzelnen Karte.",
    "The kit sets the transitions of the chain; implementation is released on the individual card.",
  ),
  stufen: paar(
    "Je Stufe wählt ein Projekt Modell und Gründlichkeit; Kommando, Name und Regel der Stufen gibt das Kit vor.",
    "A project chooses model and effort per tier; the kit sets the command, name and rule of the tiers.",
  ),
  rollen: paar(
    "Die Rollen der Prüfer gibt das Kit vor; ein Projekt wählt nur ihre Zahl.",
    "The kit sets the reviewer roles; a project only chooses how many reviewers.",
  ),
  auswertungen: paar(
    "Die Schwellen der Auswertungen gibt das Kit vor, damit ihre Befunde zwischen Projekten vergleichbar bleiben.",
    "The kit sets the thresholds of the evaluations so that their findings stay comparable across projects.",
  ),
  massstaebe: paar(
    "Diesen Maßstab gibt das Kit vor; er gilt für jedes Projekt gleich.",
    "The kit sets this measure; it is the same for every project.",
  ),
  app: paar(
    "Den Rahmen für „Gleich erledigen“ gibt das Kit vor.",
    "The kit sets the limits for “Fix right away”.",
  ),
});

const eintrag = (art, gruppe, mehr = {}) => Object.freeze({ art, gruppe, ...mehr });
const einrichten = (gruppe) => eintrag("einrichten", gruppe);
const vorgabe = (gruppe, mehr) => eintrag("vorgabe", gruppe, mehr);
const fest = (gruppe, wert) => eintrag("fest", gruppe, { wert, grund: GRUND[gruppe] });
const modell = (gruppe) => vorgabe(gruppe, { vorgabe: MODELLVORGABE });

/**
 * Die Vorgaben des Veroeffentlichungslaufs (Issue #2697, Plan #2642 E3): die Endzeit als Uhrzeit
 * `HH:MM` in der Zeitzone des laufenden Rechners und der Kostendeckel je Lauf in US-Dollar,
 * getrennt von `pacer.dailyCostUsd`. SYNC: Das Laufmodul kit/night/veroeffentlichungslauf.mjs liest sie
 * von hier (`laufGrenzen`, Issue #2707), und `default` in templates/workflow.config.schema.json traegt
 * dieselben Werte.
 */
/** Die Vorgabe der Frist des Code-Reviews vor dem Veroeffentlichen in Minuten (Issue #2955). */
export const CODE_REVIEW_FRIST_VORGABE_MIN = 30;

/**
 * Die Frist des Code-Reviews in Millisekunden (Issue #2955): `checkLimits.codeReviewMin`, in der
 * geladenen Config `pruefGrenzen.codeReviewMin`; ohne gueltige Zahl (positiv, endlich) die Vorgabe.
 * Gilt fuer `publish-state`, den vollen Weg und den Veroeffentlichungslauf.
 */
export function codeReviewFristMs(config) {
  const min = config?.pruefGrenzen?.codeReviewMin ?? config?.checkLimits?.codeReviewMin;
  return (typeof min === "number" && Number.isFinite(min) && min > 0 ? min : CODE_REVIEW_FRIST_VORGABE_MIN) * 60_000;
}

export const VEROEFFENTLICHUNGSLAUF_VORGABEN = Object.freeze({ deadline: "06:30", costUsd: 150 });

/**
 * Die Groesse eines Bereichs im Audit ueber den Bestand in KB Text samt zugeordneten Tests (Issue
 * #3354, Plan #3348 E4): ein fester Massstab des Kits wie `packageSizeLines`, keine Einstellung.
 * Groessere Bausteine teilt der Schnitt; Binaerdateien zaehlen nicht.
 */
export const AUDIT_BEREICH_MAX_KB = 400;

const ROLLEN = Object.freeze({
  requirement: Object.freeze(["form-beobachtbarkeit", "abgrenzung"]),
  plan: Object.freeze(["architektur-bestand", "schnitt-abhaengigkeiten"]),
  issue: Object.freeze(["pruefbarkeit"]),
});

/** Je englischem Pfad einer Einstellung ihr Eintrag. */
export const EINSTELLUNGEN = Object.freeze({
  // Beim Einrichten noetig (8)
  language: einrichten("projekt"),
  codeHost: einrichten("projekt"),
  issueTracker: einrichten("projekt"),
  buildChecks: einrichten("projekt"),
  runsInstance: einrichten("projekt"),
  "github.projectNumber": einrichten("board"),
  "toolbox.host": einrichten("board"),
  "toolbox.tokenFile": einrichten("board"),

  // Vorgabe genuegt (92)
  strictness: vorgabe("strenge"),
  "strictnessOverrides.pushScope": vorgabe("strenge"),
  "strictnessOverrides.mutation": vorgabe("strenge"),
  "strictnessOverrides.quality": vorgabe("strenge"),
  "strictnessOverrides.security": vorgabe("strenge"),
  "strictnessOverrides.codeReview": vorgabe("strenge"),
  "strictnessOverrides.deliveryCatchUp": vorgabe("strenge"),
  commitGate: vorgabe("prozess"),
  nodeVersionMatch: vorgabe("prozess"),
  hotfixMinutes: vorgabe("prozess"),
  mutationCommand: vorgabe("werkzeuge"),
  "mutationQuality.pattern": vorgabe("werkzeuge"),
  "mutationQuality.marker": vorgabe("werkzeuge"),
  qualityCommands: vorgabe("werkzeuge"),
  formatFixCommand: vorgabe("werkzeuge"),
  installCommand: vorgabe("werkzeuge"),
  "findingMeasurement.testCommand": vorgabe("werkzeuge"),
  "release.commands": vorgabe("werkzeuge"),
  "release.publishCommands": vorgabe("werkzeuge"),
  pushCheck: vorgabe("werkzeuge", { blaetter: Object.freeze(["pushCheck.location", "pushCheck.branch", "pushCheck.machine"]) }),
  checkAreas: vorgabe("pruefbereiche"),
  noCheck: vorgabe("pruefbereiche"),
  coupledAreas: vorgabe("pruefbereiche"),
  testLocations: vorgabe("pruefbereiche"),
  scaffoldOnly: vorgabe("pruefbereiche"),
  contractRepos: vorgabe("pruefbereiche"),
  mainBranch: vorgabe("ablage"),
  productionBranch: vorgabe("ablage"),
  "local.issuesDir": vorgabe("ablage"),
  "columns.backlog": vorgabe("ablage"),
  "columns.ready": vorgabe("ablage"),
  "columns.in_progress": vorgabe("ablage"),
  "columns.in_review": vorgabe("ablage"),
  "columns.done": vorgabe("ablage"),
  "issueReview.reviewers": vorgabe("pruefer"),
  "issueReview.pairs": vorgabe("pruefer"),
  "issueReview.requiredBeforeReady": vorgabe("pruefer"),
  reviewModel: modell("pruefer"),
  reviewCommand: vorgabe("pruefer"),
  reviewEnv: vorgabe("pruefer"),
  reviewScope: vorgabe("pruefer"),
  history: vorgabe("pruefer"),
  "reviewStages.requirement.reviewer": vorgabe("pruefer"),
  "reviewStages.plan.reviewer": vorgabe("pruefer"),
  "reviewStages.issue.reviewer": vorgabe("pruefer"),
  "night.model": modell("modelle"),
  "night.tiers.hard.model": modell("modelle"),
  "night.tiers.hard.effort": vorgabe("modelle"),
  "night.tiers.medium.model": modell("modelle"),
  "night.tiers.medium.effort": vorgabe("modelle"),
  "night.tiers.easy.model": modell("modelle"),
  "night.tiers.easy.effort": vorgabe("modelle"),
  "night.chain.costUsd": vorgabe("kosten"),
  "night.chain.costUsdB": vorgabe("kosten"),
  "night.implementationCostUsd": vorgabe("kosten"),
  "checkRun.costUsd": vorgabe("kosten"),
  "pacer.dailyCostUsd": vorgabe("kosten"),
  "publishRun.costUsd": vorgabe("kosten", { vorgabe: VEROEFFENTLICHUNGSLAUF_VORGABEN.costUsd }),
  "night.chain.planMin": vorgabe("kettenzeiten"),
  "night.chain.packagesMin": vorgabe("kettenzeiten"),
  "night.chain.reviewMin": vorgabe("kettenzeiten"),
  "night.chain.coverageMin": vorgabe("kettenzeiten"),
  "night.chain.implementationMin": vorgabe("kettenzeiten"),
  "night.chain.preparationMin": vorgabe("kettenzeiten"),
  "night.concurrentPackages": vorgabe("lauf"),
  "night.implementationNightMin": vorgabe("lauf"),
  "night.chain.transitions.implementationPreparation": vorgabe("lauf"),
  "pacer.enabled": vorgabe("lauf"),
  "pacer.stage2": vorgabe("lauf"),
  "pacer.stage3": vorgabe("lauf"),
  "pacer.preparation": vorgabe("lauf"),
  // Den Zeitpunkt setzt das Kit beim Einschalten (Issue #3591). Nicht „verwaltet“: Was keine
  // Einstellung mehr ist, streicht normalisiereConfig beim Lesen, und der Taktgeber saehe ihn nicht.
  "pacer.preparationSince": vorgabe("lauf"),
  "pacer.preparationModel": vorgabe("lauf"),
  "pacer.maxTasks": vorgabe("lauf"),
  "pacer.followUps": vorgabe("lauf"),
  "pacer.followUpsCostShare": vorgabe("lauf"),
  "pacer.publish": vorgabe("lauf"),
  "pacer.publishQuietMinutes": vorgabe("lauf"),
  "pacer.publishMaxPerDay": vorgabe("lauf"),
  "pacer.intervalMinutes": vorgabe("lauf"),
  "pacer.dialogMinutes": vorgabe("lauf"),
  "pacer.machine": vorgabe("lauf"),
  "pacer.projectMachine": vorgabe("lauf"),
  "publishRun.deadline": vorgabe("lauf", { vorgabe: VEROEFFENTLICHUNGSLAUF_VORGABEN.deadline }),
  "hosting.mode": vorgabe("lauf"),
  "backup.automatic": vorgabe("lauf"),
  "checkLimits.workMin": vorgabe("pruefzeiten"),
  "checkLimits.publishMin": vorgabe("pruefzeiten"),
  // Einstellbar seit Issue #2885 (Plan #2858, E5): die eine Stille fuer checks.mjs und den Runner.
  "checkLimits.silenceMin": vorgabe("pruefzeiten"),
  // Einstellbar seit Issue #2955: die eine Frist des Code-Reviews vor dem Veroeffentlichen.
  "checkLimits.codeReviewMin": vorgabe("pruefzeiten"),
  "app.brand.name": vorgabe("app"),
  "app.brand.logo": vorgabe("app"),
  "app.brand.accent": vorgabe("app"),
  "app.brand.accentDark": vorgabe("app"),
  "app.publish.team": vorgabe("app"),
  "app.publish.production": vorgabe("app"),
  "app.controlCenterUrl": vorgabe("app"),
  "app.priorities": vorgabe("app"),

  // Keine Einstellung mehr, fester Wert (50)
  "triggers.go": fest("phrasen", gleich("GO")),
  "triggers.push": fest("phrasen", gleich("push main")),
  // Phrasen des Veroeffentlichungslaufs (Issue #2698, Plan #2642 E1), in beiden Sprachen gleich
  "triggers.pushUnattended": fest("phrasen", gleich("push main unattended")),
  "triggers.pushUnattendedMerge": fest("phrasen", gleich("push main unattended merge production")),
  "triggers.merge": fest("phrasen", gleich("merge production")),
  "triggers.hotfix": fest("phrasen", gleich("hotfix production")),
  "triggers.rollback": fest("phrasen", gleich("rollback production")),
  "triggers.backup": fest("phrasen", paar("push sicherung", "push backup")),
  "night.chain.label": fest("kennzeichen", gleich("kit:night")),
  "night.chain.variantBLabel": fest("kennzeichen", gleich("kit:carry-through")),
  "night.status.labels.running": fest("kennzeichen", gleich("run:running")),
  "night.status.labels.aborted": fest("kennzeichen", gleich("run:aborted")),
  "night.status.labels.waiting": fest("kennzeichen", gleich("run:waiting")),
  "checkRun.label": fest("kennzeichen", gleich("kit:check")),
  "night.chain.correctionRounds": fest("fristen", gleich(2)),
  "night.status.deadlineMin": fest("fristen", gleich(10)),
  "night.status.pauseMin": fest("fristen", gleich(5)),
  "night.stuckAfter": fest("fristen", gleich(3)),
  "night.goalImplementationMin": fest("fristen", gleich(10)),
  "night.logRetentionDays": fest("fristen", gleich(14)),
  "checkRun.checkMin": fest("fristen", gleich(25)),
  "night.chain.transitions.planReview": fest("uebergaenge", gleich(true)),
  "night.chain.transitions.reviewPackages": fest("uebergaenge", gleich(true)),
  "night.chain.transitions.packagesCoverage": fest("uebergaenge", gleich(true)),
  // Ohne Eintrag: eine Karte mit dem Variante-B-Label wird umgesetzt, eine ohne endet nach der Abdeckung.
  "night.chain.transitions.coverageImplementation": fest("uebergaenge", gleich(null)),
  // `null`: kein fremdes Programm, kein eigener Name, die Regel des Kits.
  "night.tiers.hard.command": fest("stufen", gleich(null)),
  "night.tiers.hard.name": fest("stufen", gleich(null)),
  "night.tiers.medium.command": fest("stufen", gleich(null)),
  "night.tiers.medium.name": fest("stufen", gleich(null)),
  "night.tiers.easy.command": fest("stufen", gleich(null)),
  "night.tiers.easy.name": fest("stufen", gleich(null)),
  "night.tierRule": fest("stufen", gleich(null)),
  "reviewStages.requirement.roles": fest("rollen", gleich(ROLLEN.requirement)),
  "reviewStages.plan.roles": fest("rollen", gleich(ROLLEN.plan)),
  "reviewStages.issue.roles": fest("rollen", gleich(ROLLEN.issue)),
  "workload.runs": fest("auswertungen", gleich(10)),
  "workload.thresholds.checkShare": fest("auswertungen", gleich(0.5)),
  "workload.thresholds.narrowingWithoutEffect": fest("auswertungen", gleich(true)),
  "workload.thresholds.toolShare": fest("auswertungen", gleich(0.5)),
  "workload.thresholds.writeCostShare": fest("auswertungen", gleich(0.75)),
  "effectiveness.windowDays": fest("auswertungen", gleich(30)),
  "effectiveness.neverFlaggedFromRuns": fest("auswertungen", gleich(10)),
  "effectiveness.rateThreshold": fest("auswertungen", gleich(0.2)),
  "effectiveness.rateFromPackages": fest("auswertungen", gleich(10)),
  "effectiveness.candidatesMax": fest("auswertungen", gleich(200)),
  "findings.threshold": fest("auswertungen", gleich(3)),
  packageSizeLines: fest("massstaebe", gleich(800)),
  "audit.areaMaxKb": fest("massstaebe", gleich(AUDIT_BEREICH_MAX_KB)),
  "app.quickFix.timeMin": fest("app", gleich(30)),
  "app.quickFix.costUsd": fest("app", gleich(10)),

  // Keine Einstellung mehr, abgeleitet (3)
  reviewFamily: eintrag("abgeleitet", "pruefer", {
    regel: paar(
      "Aus der Familie von reviewModel, sonst aus dem ersten Wort von reviewCommand nach den bekannten Familien.",
      "From the family of reviewModel, otherwise from the first word of reviewCommand by the known families.",
    ),
    grund: paar(
      "Das Kit bestimmt die Familie aus dem eingetragenen Prüfaufruf; anzugeben ist sie nur, wo es das nicht kann.",
      "The kit determines the family from the configured review call; it is only needed where the kit cannot.",
    ),
  }),
  reviewReadLimit: eintrag("abgeleitet", "pruefer", {
    regel: paar(
      "Aus der Tabelle der bekannten Prüfaufrufe; ein Claude-Prüfer liest mit dem Leseschutz des Kits.",
      "From the table of known review calls; a Claude reviewer reads with the kit's read protection.",
    ),
    grund: paar(
      "Das Kit bestimmt den Leseschutz aus dem eingetragenen Prüfaufruf; anzugeben ist er nur, wo es das nicht kann.",
      "The kit determines the read protection from the configured review call; it is only needed where the kit cannot.",
    ),
  }),
  "night.models": eintrag("abgeleitet", "modelle", {
    regel: paar("Die Modelle, die das Kit ausliefert.", "The models the kit ships."),
    grund: paar(
      "Welche Modelle ein Lauf nutzen kann, folgt aus den Modellen, die das Kit ausliefert.",
      "Which models a run can use follows from the models the kit ships.",
    ),
  }),

  // Keine Einstellung mehr, vom Kit verwaltet (3)
  version: eintrag("verwaltet", "verwaltet", {
    grund: paar("Die Version setzt der Installer je Projekt.", "The installer sets the version per project."),
  }),
  scenariosFrom: eintrag("verwaltet", "verwaltet", {
    grund: paar("Den Beginn der Szenarien setzt der Installer je Projekt.", "The installer sets the start of the scenarios per project."),
  }),
  provider: eintrag("verwaltet", "verwaltet", {
    grund: paar(
      "Veraltet; das Kit überträgt den Wert auf codeHost und issueTracker.",
      "Deprecated; the kit carries the value over to codeHost and issueTracker.",
    ),
  }),

  // Entfallen (2)
  "strictnessOverrides.reviewers.requirement": eintrag("entfallen", "strenge", {
    grund: paar(
      "Die Zahl der Prüfer steht nur noch bei der Prüfstufe, unter reviewStages.requirement.reviewer.",
      "The number of reviewers is only set at the review stage, under reviewStages.requirement.reviewer.",
    ),
  }),
  "strictnessOverrides.reviewers.plan": eintrag("entfallen", "strenge", {
    grund: paar(
      "Die Zahl der Prüfer steht nur noch bei der Prüfstufe, unter reviewStages.plan.reviewer.",
      "The number of reviewers is only set at the review stage, under reviewStages.plan.reviewer.",
    ),
  }),
});

// Je Blatt einer Einstellung mit mehreren Blaettern (pushCheck) der Name der Einstellung.
const ZU_BLATT = new Map(Object.entries(EINSTELLUNGEN).flatMap(([name, e]) => (e.blaetter ?? []).map((blatt) => [blatt, name])));

/** Der Name der Einstellung zu einem englischen Pfad, auch zu einem Blatt; `null`, wenn unbekannt. */
export function einstellungVon(pfad) {
  if (Object.hasOwn(EINSTELLUNGEN, pfad)) return pfad;
  return ZU_BLATT.get(pfad) ?? null;
}

/** Die Art der Einstellung zu einem englischen Pfad; `null`, wenn unbekannt. */
export function artVon(pfad) {
  const name = einstellungVon(pfad);
  return name === null ? null : EINSTELLUNGEN[name].art;
}

/** Je Art die Zahl ihrer Einstellungen. */
export function zaehleArten() {
  const zahlen = Object.fromEntries(ARTEN.map((art) => [art, 0]));
  for (const { art } of Object.values(EINSTELLUNGEN)) zahlen[art] += 1;
  return zahlen;
}

/**
 * Die Teile, die Einstellungsseite, Beispieldatei und Oberflaeche zeigen, in dieser Reihenfolge
 * (Issue #2609, Plan #2593 E10): nur, was eine Einstellung ist. Beide stehen beim Oeffnen offen.
 */
export const TEILE = Object.freeze(["einrichten", "vorgabe"]);

/**
 * Die Gruppen der beiden Teile in der Reihenfolge der Oberflaeche, je mit ihrem Titel (E10): die
 * Pruefbereiche zuerst (#2548 Kriterium 3), sonst die Folge des Katalogs; die Kosten fassen die sechs
 * Rahmen zusammen (Kriterium 10).
 */
export const GRUPPEN = Object.freeze({
  pruefbereiche: paar("Prüfbereiche", "Check areas"),
  projekt: paar("Projekt", "Project"),
  board: paar("Zugang zum Board", "Board access"),
  strenge: paar("Strenge", "Strictness"),
  prozess: paar("Prozess", "Process"),
  werkzeuge: paar("Werkzeuge des Projekts", "Project tools"),
  ablage: paar("Zweige, Ablage und Board", "Branches, storage and board"),
  pruefer: paar("Prüfer", "Reviewers"),
  modelle: paar("Modelle des automatischen Laufs", "Models of the automatic run"),
  kosten: paar("Kosten", "Costs"),
  kettenzeiten: paar("Zeitgrenzen der Kette", "Time limits of the chain"),
  lauf: paar("Automatischer Lauf", "Automatic run"),
  pruefzeiten: paar("Prüfzeiten", "Check times"),
  app: paar("App", "App"),
});

/**
 * Je Teil seine Gruppen mit den Namen ihrer Einstellungen, in der Reihenfolge von `GRUPPEN` und
 * innerhalb einer Gruppe in der des Katalogs (E10); `offen` sagt, ob der Teil beim Oeffnen offen steht.
 */
export function teileAusKatalog() {
  return TEILE.map((teil) => {
    const namen = Object.keys(EINSTELLUNGEN).filter((name) => EINSTELLUNGEN[name].art === teil);
    const gruppen = Object.keys(GRUPPEN)
      .map((gruppe) => ({ gruppe, einstellungen: namen.filter((name) => EINSTELLUNGEN[name].gruppe === gruppe) }))
      .filter((g) => g.einstellungen.length > 0);
    return { teil, offen: true, gruppen };
  });
}
