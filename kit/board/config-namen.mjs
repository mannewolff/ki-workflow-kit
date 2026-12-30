// SPDX-License-Identifier: MIT
/**
 * board/config-namen.mjs — Namenspaare der Einstellungen (Issue #1434, Plan #1420 E9 bis E11):
 * je Schluessel des Schemas und je Wert einer festen Aufzaehlung ein deutscher und ein
 * englischer Name, dazu der Normalisierer, der eine Config beim Einlesen auf die deutschen
 * Namen abbildet, und die Umbenennung in eine Sprache.
 *
 * Geschrieben wird mit englischen Schluesseln, gleich in welcher Sprache das Projekt arbeitet;
 * Werte fester Aufzaehlungen bleiben auf Wunsch, wie sie in der Datei stehen (Issue #1725,
 * Plan #1710 A2, A3). Stehen beide Namen einer Einstellung in einer Datei, gilt der englische
 * (A13).
 *
 * Intern bleiben die deutschen Schluessel massgeblich (E9): `normalisiereConfig` liefert eine
 * Config, wie der Bestand sie liest, gleich in welcher Sprache die Datei geschrieben ist. Die
 * Tabelle nennt jeden Pfad des Schemas, auch die schon englischen Namen (E10); das haelt
 * test/board-config-namen.test.mjs gegen templates/workflow.config.schema.json fest. Frei
 * gewaehlte Namen und Werte — Bereichsnamen in checkAreas, Autoren in issueReview.pairs,
 * Kommandos, Labels — stehen nicht in der Tabelle und bleiben unveraendert (E11).
 *
 * Schreibweise der Pfade: deutsche Namen, durch Punkte getrennt; ein Listeneintrag ist `[]`.
 *
 * Dieses Modul importiert nur Node-Bordmittel und config-arten.mjs, damit tools/sync-blobs.mjs
 * es in kit/settings.mjs einbetten kann (E10); den Import des Katalogs schreiben die Einbettung
 * und der Installer auf ihre eigene Fassung um (Issue #2595, Plan #2593 E1).
 *
 * QUELLE DER WAHRHEIT: Diese Datei wird im Kit-Repo (claude-workflow-kit) gepflegt.
 * Aenderungen ausschliesslich hier vornehmen, danach `node tools/sync-blobs.mjs`.
 */

// Der Katalog der Einstellungsarten (Issue #2595, Plan #2593 E1), weitergereicht fuer jeden, der
// die Namenstabelle schon laedt.
// kit/settings.mjs schreibt beide Nennungen des Nachbarn auf die eingebettete Fassung um.
import { EINSTELLUNGEN } from "./config-arten.mjs";

export { artVon } from "./config-arten.mjs";

/** Je Pfad des Schemas der englische Name seines letzten Glieds. */
export const SCHLUESSEL = Object.freeze({
  version: "version",
  language: "language",
  codeHost: "codeHost",
  issueTracker: "issueTracker",
  provider: "provider",
  buildChecks: "buildChecks",
  "buildChecks[].cmd": "cmd",
  "buildChecks[].areas": "areas",
  "buildChecks[].always": "always",
  "buildChecks[].stufe": "stage",
  "buildChecks[].nichtBeimAbschluss": "notAtCompletion",
  "buildChecks[].abschlussBereiche": "completionAreas",
  "buildChecks[].guete": "quality",
  "buildChecks[].guete.muster": "pattern",
  "buildChecks[].guete.marke": "marker",
  "buildChecks[].gleichzeitig": "concurrent",
  "buildChecks[].vorab": "upfront",
  "buildChecks[].art": "kind",
  "buildChecks[].retry": "retry",
  "buildChecks[].deferOnHotfix": "deferOnHotfix",
  "buildChecks[].nurTexte": "textOnly",
  "buildChecks[].fixCommand": "fixCommand",
  "buildChecks[].weight": "weight",
  "buildChecks[].beschreibung": "description",
  checkAreas: "checkAreas",
  ohnePruefung: "noCheck",
  "ohnePruefung[].muster": "pattern",
  "ohnePruefung[].grund": "reason",
  gekoppelteBereiche: "coupledAreas",
  "gekoppelteBereiche[].bereich": "area",
  "gekoppelteBereiche[].grund": "reason",
  testAblagen: "testLocations",
  "testAblagen[].quelle": "source",
  "testAblagen[].test": "test",
  "testAblagen[].vorgaben": "defaults",
  nurGeruest: "scaffoldOnly",
  "nurGeruest[].muster": "pattern",
  "nurGeruest[].grund": "reason",
  mutationCommand: "mutationCommand",
  mutationGuete: "mutationQuality",
  "mutationGuete.muster": "pattern",
  "mutationGuete.marke": "marker",
  strenge: "strictness",
  strengeUebersteuerung: "strictnessOverrides",
  "strengeUebersteuerung.pushUmfang": "pushScope",
  "strengeUebersteuerung.mutation": "mutation",
  "strengeUebersteuerung.guete": "quality",
  "strengeUebersteuerung.sicherheit": "security",
  "strengeUebersteuerung.codeReview": "codeReview",
  "strengeUebersteuerung.pruefer": "reviewers",
  "strengeUebersteuerung.pruefer.fachlich": "requirement",
  "strengeUebersteuerung.pruefer.plan": "plan",
  "strengeUebersteuerung.auslieferungNachholen": "deliveryCatchUp",
  guetekommandos: "qualityCommands",
  formatFixCommand: "formatFixCommand",
  installCommand: "installCommand",
  mainBranch: "mainBranch",
  productionBranch: "productionBranch",
  commitGate: "commitGate",
  nodeAbgleich: "nodeVersionMatch",
  hotfixMinutes: "hotfixMinutes",
  paketGroesseZeilen: "packageSizeLines",
  // Die Groesse eines Bereichs im Audit, ein fester Massstab und keine Einstellung (Issue #3354, Plan #3348 E4).
  audit: "audit",
  "audit.bereichMaxKb": "areaMaxKb",
  runsInstance: "runsInstance",
  pushPruefung: "pushCheck",
  "pushPruefung.ort": "location",
  "pushPruefung.zweig": "branch",
  "pushPruefung.machine": "machine",
  reviewScope: "reviewScope",
  reviewModel: "reviewModel",
  reviewCommand: "reviewCommand",
  reviewFamily: "reviewFamily",
  reviewEnv: "reviewEnv",
  reviewLesegrenze: "reviewReadLimit",
  triggers: "triggers",
  "triggers.go": "go",
  "triggers.push": "push",
  "triggers.pushUnattended": "pushUnattended",
  "triggers.pushUnattendedMerge": "pushUnattendedMerge",
  "triggers.merge": "merge",
  "triggers.hotfix": "hotfix",
  "triggers.rollback": "rollback",
  "triggers.sicherung": "backup",
  local: "local",
  "local.issuesDir": "issuesDir",
  columns: "columns",
  "columns.backlog": "backlog",
  "columns.ready": "ready",
  "columns.in_progress": "in_progress",
  "columns.in_review": "in_review",
  "columns.done": "done",
  github: "github",
  "github.projectNumber": "projectNumber",
  toolbox: "toolbox",
  "toolbox.host": "host",
  "toolbox.tokenFile": "tokenFile",
  issueReview: "issueReview",
  "issueReview.requiredBeforeReady": "requiredBeforeReady",
  "issueReview.reviewers": "reviewers",
  "issueReview.reviewers[].name": "name",
  "issueReview.reviewers[].kind": "kind",
  "issueReview.reviewers[].model": "model",
  "issueReview.reviewers[].command": "command",
  "issueReview.reviewers[].lesegrenze": "readLimit",
  "issueReview.reviewers[].family": "family",
  "issueReview.reviewers[].env": "env",
  "issueReview.pairs": "pairs",
  reviewStufen: "reviewStages",
  "reviewStufen.fachlich": "requirement",
  "reviewStufen.fachlich.reviewer": "reviewer",
  "reviewStufen.fachlich.rollen": "roles",
  "reviewStufen.plan": "plan",
  "reviewStufen.plan.reviewer": "reviewer",
  "reviewStufen.plan.rollen": "roles",
  "reviewStufen.issue": "issue",
  "reviewStufen.issue.reviewer": "reviewer",
  "reviewStufen.issue.rollen": "roles",
  night: "night",
  "night.kette": "chain",
  "night.kette.label": "label",
  "night.kette.varianteBLabel": "variantBLabel",
  "night.kette.planMin": "planMin",
  "night.kette.paketeMin": "packagesMin",
  "night.kette.reviewMin": "reviewMin",
  "night.kette.abdeckungMin": "coverageMin",
  "night.kette.umsetzungMin": "implementationMin",
  "night.kette.vorbereitungMin": "preparationMin",
  "night.kette.kostenUsd": "costUsd",
  "night.kette.kostenUsdB": "costUsdB",
  "night.kette.korrekturrunden": "correctionRounds",
  "night.kette.uebergaenge": "transitions",
  "night.kette.uebergaenge.planReview": "planReview",
  "night.kette.uebergaenge.reviewPakete": "reviewPackages",
  "night.kette.uebergaenge.paketeAbdeckung": "packagesCoverage",
  "night.kette.uebergaenge.abdeckungUmsetzung": "coverageImplementation",
  "night.kette.uebergaenge.umsetzungVorbereitung": "implementationPreparation",
  "night.stand": "status",
  "night.stand.labels": "labels",
  "night.stand.labels.laeuft": "running",
  "night.stand.labels.abgebrochen": "aborted",
  "night.stand.labels.wartet": "waiting",
  "night.stand.fristMin": "deadlineMin",
  "night.stand.pauseMin": "pauseMin",
  "night.modell": "model",
  "night.modelle": "models",
  "night.stufen": "tiers",
  "night.stufen.schwer": "hard",
  "night.stufen.schwer.modell": "model",
  "night.stufen.schwer.effort": "effort",
  "night.stufen.schwer.kommando": "command",
  "night.stufen.schwer.name": "name",
  "night.stufen.mittel": "medium",
  "night.stufen.mittel.modell": "model",
  "night.stufen.mittel.effort": "effort",
  "night.stufen.mittel.kommando": "command",
  "night.stufen.mittel.name": "name",
  "night.stufen.leicht": "easy",
  "night.stufen.leicht.modell": "model",
  "night.stufen.leicht.effort": "effort",
  "night.stufen.leicht.kommando": "command",
  "night.stufen.leicht.name": "name",
  "night.stufenRegel": "tierRule",
  "night.festgefahrenNach": "stuckAfter",
  "night.zielUmsetzungMin": "goalImplementationMin",
  "night.concurrentPackages": "concurrentPackages",
  "night.implementationNightMin": "implementationNightMin",
  "night.implementationCostUsd": "implementationCostUsd",
  "night.protokollFristTage": "logRetentionDays",
  pruefLauf: "checkRun",
  "pruefLauf.label": "label",
  "pruefLauf.pruefungMin": "checkMin",
  "pruefLauf.kostenUsd": "costUsd",
  taktgeber: "pacer",
  "taktgeber.eingeschaltet": "enabled",
  "taktgeber.stufe2": "stage2",
  "taktgeber.stufe3": "stage3",
  "taktgeber.vorarbeit": "preparation",
  "taktgeber.vorarbeitSeit": "preparationSince",
  "taktgeber.vorarbeitModell": "preparationModel",
  "taktgeber.hoechstzahl": "maxTasks",
  // Nacharbeiten selbst erledigen und ihr Anteil an der Tagesgrenze (Issue #3784, Plan #3782 A1, A2).
  "taktgeber.nacharbeiten": "followUps",
  "taktgeber.nacharbeitenAnteil": "followUpsCostShare",
  // Veroeffentlichen von selbst, Wartezeit und Hoechstzahl je Tag (Issue #4003, Plan #4000 A10).
  "taktgeber.veroeffentlichen": "publish",
  "taktgeber.veroeffentlichenRuheMinuten": "publishQuietMinutes",
  "taktgeber.veroeffentlichenHoechstzahl": "publishMaxPerDay",
  "taktgeber.tageskostenUsd": "dailyCostUsd",
  "taktgeber.abstandMinuten": "intervalMinutes",
  "taktgeber.rechner": "machine",
  // Der Rechner des Projekts (Issue #3798, Plan #3796 E1).
  "taktgeber.rechnerDesProjekts": "projectMachine",
  "taktgeber.dialogMinuten": "dialogMinutes",
  // Der Veroeffentlichungslauf (Issue #2697, Plan #2642 E3): Endzeit und Kostendeckel je Lauf.
  veroeffentlichungsLauf: "publishRun",
  "veroeffentlichungsLauf.endzeit": "deadline",
  "veroeffentlichungsLauf.kostenUsd": "costUsd",
  // Der Fernbetrieb (Issue #2524, Plan #2521 E20): ohne den Block kein Fernbetrieb.
  fernbetrieb: "hosting",
  "fernbetrieb.art": "mode",
  sicherung: "backup",
  "sicherung.automatisch": "automatic",
  // Die Messung der Funde an einem Test (Issue #3251, Plan #3219 E12, E17): ohne Kommando kein Beleg „Test“.
  fundMessung: "findingMeasurement",
  "fundMessung.testKommando": "testCommand",
  pruefGrenzen: "checkLimits",
  "pruefGrenzen.arbeitMin": "workMin",
  "pruefGrenzen.veroeffentlichenMin": "publishMin",
  "pruefGrenzen.stilleMin": "silenceMin",
  "pruefGrenzen.codeReviewMin": "codeReviewMin",
  aufwand: "workload",
  "aufwand.laeufe": "runs",
  "aufwand.schwellen": "thresholds",
  "aufwand.schwellen.pruefungAnteil": "checkShare",
  "aufwand.schwellen.eingrenzungOhneWirkung": "narrowingWithoutEffect",
  "aufwand.schwellen.werkzeugAnteil": "toolShare",
  "aufwand.schwellen.schreibkostenAnteil": "writeCostShare",
  wirksamkeit: "effectiveness",
  "wirksamkeit.fensterTage": "windowDays",
  "wirksamkeit.nieBeanstandetAbAusfuehrungen": "neverFlaggedFromRuns",
  "wirksamkeit.quoteSchwelle": "rateThreshold",
  "wirksamkeit.quoteAbPaketen": "rateFromPackages",
  "wirksamkeit.kandidatenMax": "candidatesMax",
  befunde: "findings",
  "befunde.schwelle": "threshold",
  vorgeschichte: "history",
  szenarienAb: "scenariosFrom",
  vertragsRepos: "contractRepos",
  "vertragsRepos[].name": "name",
  "vertragsRepos[].url": "url",
  "vertragsRepos[].zweig": "branch",
  release: "release",
  "release.commands": "commands",
  "release.publishCommands": "publishCommands",
  app: "app",
  "app.brand": "brand",
  "app.brand.name": "name",
  "app.brand.logo": "logo",
  "app.brand.accent": "accent",
  "app.brand.accentDark": "accentDark",
  "app.publish": "publish",
  "app.publish.team": "team",
  "app.publish.production": "production",
  "app.controlCenterUrl": "controlCenterUrl",
  "app.quickFix": "quickFix",
  "app.quickFix.timeMin": "timeMin",
  "app.quickFix.costUsd": "costUsd",
  "app.priorities": "priorities",
});

// Je englischem Pfad der Tabelle der deutsche (E9), fuer die englischen Pfade des Katalogs.
const DEUTSCH_VON = new Map(Object.keys(SCHLUESSEL).map((pfad) => {
  const teile = pfad.split(".");
  const englisch = teile.map((_, i) => SCHLUESSEL[teile.slice(0, i + 1).join(".")]);
  return [englisch.join("."), pfad];
}));

/** Der deutsche Pfad der Tabelle zu einem englischen Pfad; `null`, wenn er nicht darin steht (Issue #2605). */
export function deutscherPfad(englisch) {
  return DEUTSCH_VON.get(englisch) ?? null;
}

// Schon vor dem Katalog entfallen und in keiner Tabelle mehr (Issue #1726, Plan #1710 A11):
// gestrichen auch ohne Streichen, wie vor dem Katalog; der Installer nimmt sie aus der
// persoenlichen Datei.
export const FRUEHER_ENTFALLEN = Object.freeze(["toolbox.ideaStored"]);

// Die Pfade des Katalogs der Art `fest` und `entfallen` unter ihrem deutschen Namen (E2).
const KEINE_EINSTELLUNG = Object.freeze(Object.entries(EINSTELLUNGEN)
  .filter(([, { art }]) => art === "fest" || art === "entfallen")
  .map(([pfad]) => DEUTSCH_VON.get(pfad))
  .filter((pfad) => pfad !== undefined));

/**
 * Pfade, die keine Einstellung mehr sind, unter ihrem deutschen Namen: `toolbox.ideaStored`
 * (Issue #1726) und jeder Pfad des Katalogs der Art `fest` und `entfallen` (Issue #2599, Plan
 * #2593 E2). `normalisiereConfig` streicht sie beim Lesen: Eine Datei, die sie noch traegt,
 * wird ohne Fehler gelesen, der Eintrag wirkt nicht, und der Leser faellt auf seine Vorgabe.
 * Aus bestehenden Dateien nimmt sie das Update.
 */
export const ENTFALLEN = Object.freeze([...FRUEHER_ENTFALLEN, ...KEINE_EINSTELLUNG]);

const gleich = (...werte) => Object.fromEntries(werte.map((w) => [w, w]));
const AUFWAND_STUFEN = gleich("low", "medium", "high", "xhigh", "max");

/** Je Pfad mit fester Aufzaehlung: deutscher Wert → englischer Wert (E11). */
export const WERTE = Object.freeze({
  language: Object.freeze(gleich("de", "en")),
  codeHost: Object.freeze(gleich("github", "gitlab", "local")),
  issueTracker: Object.freeze(gleich("github", "gitlab", "local", "toolbox")),
  provider: Object.freeze(gleich("github", "gitlab", "local")),
  "buildChecks[].stufe": Object.freeze({ paket: "package", push: "push", merge: "merge" }),
  "buildChecks[].nichtBeimAbschluss": Object.freeze({ zusammenspiel: "interplay", volleTestmenge: "fullTestSet" }),
  "buildChecks[].art": Object.freeze({ hinweis: "hint", mutation: "mutation" }),
  pushPruefung: Object.freeze({ lokal: "local" }),
  "pushPruefung.ort": Object.freeze({ buildDienst: "buildService" }),
  reviewScope: Object.freeze(gleich("diff", "full")),
  strenge: Object.freeze({ leicht: "light", normal: "normal", streng: "strict" }),
  "strengeUebersteuerung.pushUmfang": Object.freeze({ bereiche: "areas", voll: "full" }),
  "strengeUebersteuerung.mutation": Object.freeze({ aus: "off", bericht: "report", halt: "block" }),
  "strengeUebersteuerung.guete": Object.freeze({ "wie-eingerichtet": "as-configured", pflicht: "required" }),
  "strengeUebersteuerung.sicherheit": Object.freeze({ "vor-push": "before-push", "vor-auslieferung": "before-delivery" }),
  "strengeUebersteuerung.codeReview": Object.freeze({ aus: "off", an: "on" }),
  "issueReview.reviewers[].kind": Object.freeze(gleich("claude", "command")),
  "night.stufen.schwer.effort": Object.freeze(AUFWAND_STUFEN),
  "night.stufen.mittel.effort": Object.freeze(AUFWAND_STUFEN),
  "night.stufen.leicht.effort": Object.freeze(AUFWAND_STUFEN),
  "fernbetrieb.art": Object.freeze(gleich("provider")),
});

// Je Elternpfad die Kinder: Name in jeder Sprache → { de, en }.
const KINDER = new Map();
for (const [pfad, en] of Object.entries(SCHLUESSEL)) {
  const trenner = pfad.lastIndexOf(".");
  const eltern = trenner < 0 ? "" : pfad.slice(0, trenner);
  const paar = Object.freeze({ de: trenner < 0 ? pfad : pfad.slice(trenner + 1), en });
  const kinder = KINDER.get(eltern) ?? new Map();
  kinder.set(paar.de, paar);
  kinder.set(paar.en, paar);
  KINDER.set(eltern, kinder);
}

// Je Aufzaehlungspfad: Wert in jeder Sprache → { de, en }.
const AUFZAEHLUNG = new Map(
  Object.entries(WERTE).map(([pfad, werte]) => [
    pfad,
    new Map(Object.entries(werte).flatMap(([de, en]) => [[de, { de, en }], [en, { de, en }]])),
  ])
);

const istObjekt = (w) => w !== null && typeof w === "object" && !Array.isArray(w);

/**
 * Bildet `wert` am Tabellenpfad `pfad` in die Zielsprache ab. `anzeige` ist derselbe Pfad mit
 * Listenposition (`buildChecks[0].stufe`) fuer Hinweise und Umbenennungen. Der Lauf `lauf`
 * traegt Zielsprache `ziel`, die Listen `hinweise` und `umbenannt` und mit `werte:
 * "wie-vorlage"` den Wunsch, Aufzaehlungswerte stehen zu lassen.
 */
function bilde(wert, pfad, anzeige, lauf) {
  if (Array.isArray(wert)) return wert.map((e, i) => bilde(e, `${pfad}[]`, `${anzeige}[${i}]`, lauf));
  if (typeof wert === "string") return bildeWert(wert, pfad, anzeige, lauf);
  if (!istObjekt(wert)) return wert;
  const kinder = KINDER.get(pfad);
  // Ein Objekt ohne Tabelleneintraege (checkAreas, issueReview.pairs) traegt frei gewaehlte Namen.
  return kinder ? bildeObjekt(wert, pfad, anzeige, kinder, lauf) : structuredClone(wert);
}

function bildeWert(wert, pfad, anzeige, { ziel, umbenannt, werte }) {
  if (werte === "wie-vorlage") return wert;
  const paar = AUFZAEHLUNG.get(pfad)?.get(wert);
  if (!paar || paar[ziel] === wert) return wert;
  umbenannt.push({ art: "wert", pfad: anzeige, von: wert, nach: paar[ziel] });
  return paar[ziel];
}

const pfadUnter = (eltern, name) => (eltern ? `${eltern}.${name}` : name);

/**
 * Je Einstellung des Objekts der geltende Name; jede Doppelung landet in `hinweise`. Bei einer
 * Doppelung gilt der englische Name (A13): Das Kit schreibt nur englische Namen, ein deutscher
 * daneben stammt aus einem aelteren Stand.
 */
function geltendeNamen(wert, anzeige, kinder, { hinweise }) {
  const gilt = new Map();
  for (const name of Object.keys(wert)) {
    const paar = kinder.get(name);
    if (!paar) continue;
    const vorher = gilt.get(paar.de);
    const gewinner = vorher === undefined || paar.en === name ? name : vorher;
    gilt.set(paar.de, gewinner);
    if (vorher === undefined) continue;
    hinweise.push(
      `Doppelung: "${pfadUnter(anzeige, vorher)}" und "${pfadUnter(anzeige, name)}" nennen dieselbe ` +
        `Einstellung; es gilt "${pfadUnter(anzeige, gewinner)}", der englische Name.`
    );
  }
  return gilt;
}

function bildeObjekt(wert, pfad, anzeige, kinder, lauf) {
  const gilt = geltendeNamen(wert, anzeige, kinder, lauf);
  const ergebnis = {};
  for (const [name, inhalt] of Object.entries(wert)) {
    const paar = kinder.get(name);
    if (!paar) {
      ergebnis[name] = structuredClone(inhalt);
    } else if (gilt.get(paar.de) === name) {
      const neu = paar[lauf.ziel];
      const kindAnzeige = pfadUnter(anzeige, paar.de);
      if (neu !== name) lauf.umbenannt.push({ art: "schluessel", pfad: kindAnzeige, von: name, nach: neu });
      ergebnis[neu] = bilde(inhalt, pfadUnter(pfad, paar.de), kindAnzeige, lauf);
    }
  }
  return ergebnis;
}

/**
 * Bildet eine eingelesene Config auf die deutschen Schluessel und Werte ab (E9). Stehen beide
 * Namen derselben Einstellung darin, gilt der englische (A13), und `hinweise` nennt die
 * Doppelung. Pfade, die keine Einstellung mehr sind (ENTFALLEN), fehlen im Ergebnis; mit
 * `{ streichen: false }` bleiben die des Katalogs, fuer Vergleich, Update und die Oberflaeche,
 * die die Datei zurueckschreibt (Plan #2593 E2, E3, E5) — das Ergebnis ist dann dasselbe wie
 * vor dem Katalog.
 * Unbekannte Schluessel und frei gewaehlte Werte bleiben unveraendert; die Eingabe wird nicht
 * veraendert. Die Projektsprache spielt dafuer keine Rolle mehr; `{ sprache }` (Issue #1435)
 * wird angenommen und nicht gebraucht.
 */
export function normalisiereConfig(roh, { streichen = true } = {}) {
  const hinweise = [];
  if (!istObjekt(roh)) return { config: roh, hinweise };
  const config = bilde(roh, "", "", { ziel: "de", hinweise, umbenannt: [] });
  for (const pfad of streichen ? ENTFALLEN : FRUEHER_ENTFALLEN) streiche(config, pfad.split("."));
  return { config, hinweise };
}

function streiche(wert, [name, ...rest]) {
  if (!istObjekt(wert)) return;
  if (rest.length === 0) delete wert[name];
  else streiche(wert[name], rest);
}

/**
 * Benennt eine Config in die Sprache `sprache` (`de` oder `en`) um: Schluessel und Werte fester
 * Aufzaehlungen, gleich in welcher Sprache sie stehen. `umbenannt` nennt je Umbenennung Art
 * (`schluessel` oder `wert`), Pfad in der deutschen Schreibweise, alten und neuen Namen; ein
 * Name, der in beiden Sprachen gleich heisst, ist keine Umbenennung. Andere Werte bleiben gleich.
 * Mit `{ werte: "wie-vorlage" }` werden nur Schluessel umbenannt, Aufzaehlungswerte bleiben,
 * wie sie stehen (A2, E1).
 */
export function benenneUm(config, sprache, { werte } = {}) {
  if (sprache !== "de" && sprache !== "en") throw new Error(`config-namen: unbekannte Sprache "${sprache}"`);
  const umbenannt = [];
  if (!istObjekt(config)) return { config, umbenannt };
  const ergebnis = bilde(config, "", "", { ziel: sprache, hinweise: [], umbenannt, werte });
  return { config: ergebnis, umbenannt };
}

/**
 * Die Config mit englischen Schluesseln, jeder Wert unveraendert (A3): auch der Altname
 * `sprache` wird `language`, der nicht in SCHLUESSEL steht und sonst als einziger deutscher
 * Name bliebe. Steht `language` schon daneben, gilt es, und `sprache` entfaellt.
 */
export function mitEnglischenNamen(config) {
  if (!istObjekt(config)) return config;
  const { config: englisch } = benenneUm(config, "en", { werte: "wie-vorlage" });
  if (!("sprache" in englisch)) return englisch;
  const { sprache, ...rest } = englisch;
  if ("language" in rest) return rest;
  return Object.fromEntries(Object.entries(englisch).map(([k, v]) => (k === "sprache" ? ["language", v] : [k, v])));
}

// Je Einstellung der Vorlage der Name, unter dem sie dort steht — bei einer Doppelung der
// englische, wie in normalisiereConfig.
function namenDerVorlage(vorlage, kinder) {
  const namen = new Map();
  for (const name of Object.keys(vorlage)) {
    const paar = kinder.get(name);
    if (paar && (!namen.has(paar.de) || paar.en === name)) namen.set(paar.de, name);
  }
  return namen;
}

function wieVorlage(wert, vorlage, pfad, lauf) {
  if (Array.isArray(wert)) {
    return wert.map((e, i) => wieVorlage(e, Array.isArray(vorlage) ? vorlage[i] : undefined, `${pfad}[]`, lauf));
  }
  if (typeof wert === "string") return wertWieVorlage(wert, vorlage, pfad, lauf);
  if (!istObjekt(wert)) return wert;
  const kinder = KINDER.get(pfad);
  if (!kinder) return structuredClone(wert);
  return objektWieVorlage(wert, istObjekt(vorlage) ? vorlage : {}, pfad, kinder, lauf);
}

function wertWieVorlage(wert, vorlage, pfad, { sprache, werte }) {
  const paar = AUFZAEHLUNG.get(pfad)?.get(wert);
  if (!paar) return wert;
  if (typeof vorlage === "string" && AUFZAEHLUNG.get(pfad).get(vorlage) === paar) return vorlage;
  return werte === "wie-vorlage" ? paar.en : paar[sprache];
}

function objektWieVorlage(wert, vorlage, pfad, kinder, lauf) {
  const vorhanden = namenDerVorlage(vorlage, kinder);
  const ergebnis = {};
  for (const [name, inhalt] of Object.entries(wert)) {
    const paar = kinder.get(name);
    if (!paar) {
      ergebnis[name] = structuredClone(inhalt);
      continue;
    }
    const inVorlage = vorhanden.get(paar.de);
    ergebnis[paar.en] = wieVorlage(inhalt, inVorlage === undefined ? undefined : vorlage[inVorlage], pfadUnter(pfad, paar.de), lauf);
  }
  // Der unterlegene Name einer Doppelung bleibt in der Datei stehen, solange die Einstellung
  // bleibt: Ihn zu streichen, waere eine Aenderung, die niemand verlangt hat.
  for (const [name, inhalt] of Object.entries(vorlage)) {
    const paar = kinder.get(name);
    if (paar && !(name in ergebnis) && vorhanden.get(paar.de) !== name && paar.en in ergebnis) {
      ergebnis[name] = structuredClone(inhalt);
    }
  }
  return ergebnis;
}

/**
 * Bringt eine Config mit deutschen Namen in die Datei `vorlage` zurueck (Issue #1441, #1725):
 * Jede bekannte Einstellung bekommt ihren englischen Namen, gleich in welcher Sprache das
 * Projekt arbeitet und unter welchem Namen sie in der Vorlage stand (A2). Ein Aufzaehlungswert,
 * der dort schon steht, behaelt seine Schreibweise; ein neuer bekommt den Wert der Sprache
 * `sprache`, mit `{ werte: "wie-vorlage" }` den englischen. Frei gewaehlte Namen bleiben.
 */
export function benenneWieVorlage(config, vorlage, sprache, { werte } = {}) {
  if (sprache !== "de" && sprache !== "en") throw new Error(`config-namen: unbekannte Sprache "${sprache}"`);
  return wieVorlage(config, vorlage, "", { sprache, werte });
}
