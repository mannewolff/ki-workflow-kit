// SPDX-License-Identifier: MIT
/**
 * board/namen.mjs — Namen-Register der Labels und Titel-Praefixe (Issue #1421, Plan #1420
 * E2 bis E4): je Sache ein deutscher und ein englischer Name, die Projektsprache aus der
 * Config und das Erkennen beider Namen. Dazu die zurueckgelesenen Marker in Kommentaren und
 * Body und der Texthelfer, ueber den jedes Modul seine Meldungen in der Projektsprache
 * waehlt (Issue #1440, E13, E15). Zuletzt die frueheren deutschen Befehlsnamen von
 * kit/board.mjs, die nur noch in der Abweisung erscheinen (Issue #1557).
 *
 * Hier und nur hier stehen die Namenspaare. Bis zu diesem Register standen dieselben Labels
 * mehrfach im Code, nur durch SYNC-Kommentare gehalten (`kit:klaeren` dreifach,
 * `kit:geschuetzt` doppelt). Jede Stelle soll ueber das Register beide Namen erkennen und
 * den Namen der Projektsprache schreiben (Plan #1420, Kriterium 4 der fachlichen Quelle
 * #1416); die Umstellung der Nutzer folgt in eigenen Paketen. Seit Issue #1552 (Plan #1548
 * E2) schreibt das Kit Labels und Titel-Praefixe in jedem Projekt englisch.
 *
 * Die englischen Namen legt E4 fest. `kit:night`, `kit:nightrun`, `planreview:1|2`, `[Plan]`
 * und `[Task]` sind schon englisch und heissen in beiden Sprachen gleich.
 *
 * Dieses Modul importiert nur Node-Bordmittel — es soll von jedem Teil des Kits geladen
 * werden koennen, ohne einen Zyklus zu bilden.
 *
 * QUELLE DER WAHRHEIT: Diese Datei wird im Kit-Repo (claude-workflow-kit) gepflegt.
 * Aenderungen ausschliesslich hier vornehmen, danach `node tools/sync-blobs.mjs`.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";

/** Die Sprachen des Kits; die erste ist die Vorgabe (E2). */
export const SPRACHEN = Object.freeze(["de", "en"]);
const VORGABE = SPRACHEN[0];

/**
 * Die Sprache des Projekts: das Wurzelfeld `language`, sonst sein deutscher Altname
 * `sprache`, sonst `de` (E2). Ein Wert ausserhalb von `de` und `en` gilt wie ein fehlendes
 * Feld — ein bestehendes Projekt bleibt deutsch, bis der Mensch es umstellt.
 */
export function projektSprache(config) {
  const wert = config?.language ?? config?.sprache;
  return SPRACHEN.includes(wert) ? wert : VORGABE;
}

const eintrag = (de, en = de) => Object.freeze({ de, en });

/**
 * Die Farben der Kit-Labels (Issue #3371): Die Farbe sagt, wer an der Karte dran ist. Installer
 * und Doctor nehmen sie von hier; ein vorhandenes Label behaelt seine Farbe.
 */
export const LABEL_FARBEN = Object.freeze({
  hinweis: "#1f75cb", // so ist die Karte entstanden oder das passiert gerade
  fehler: "#dd2b0e", // Fehler oder Stoerung
  erledigt: "#108548", // erledigter Schritt
  wartet: "#c17d10", // wartet auf einen Menschen
  freigabe: "#6e49cb", // Freigabe fuer den unbeaufsichtigten Lauf
  ziel: "#0b7285", // Ziel des Laufs
  sperre: "#737278", // der Automat fasst die Karte nicht an
});

/** Ein Kit-Label mit seiner Farbe (Issue #3371). */
const labelEintrag = (farbe, de, en = de) => Object.freeze({ de, en, farbe: LABEL_FARBEN[farbe] });

/** Ein Label, das nur der Runner liest oder setzt (Plan #1853 E7): Ohne Runner verlangt `doctor` es nicht. */
const runnerEintrag = (farbe, de, en = de) => Object.freeze({ de, en, farbe: LABEL_FARBEN[farbe], nurRunner: true });

/**
 * Die Kit-Labels, je Sache der deutsche und der englische Name (E4), die Farbe aus `LABEL_FARBEN`
 * (Issue #3371) und `nurRunner` bei den Labels des Runners.
 */
export const LABELS = Object.freeze({
  klaeren: labelEintrag("wartet", "kit:klaeren", "kit:clarify"),
  geschuetzt: labelEintrag("wartet", "kit:geschuetzt", "kit:protected"),
  durchziehen: runnerEintrag("freigabe", "kit:durchziehen", "kit:carry-through"),
  pruefen: runnerEintrag("freigabe", "kit:pruefen", "kit:check"),
  laufLaeuft: runnerEintrag("hinweis", "lauf:laeuft", "run:running"),
  laufAbgebrochen: runnerEintrag("fehler", "lauf:abgebrochen", "run:aborted"),
  laufWartet: runnerEintrag("wartet", "lauf:wartet", "run:waiting"),
  reviewFertig: labelEintrag("erledigt", "review:fertig", "review:done"),
  geklaert: labelEintrag("erledigt", "kit:geklaert", "kit:clarified"),
  zielPlan: runnerEintrag("ziel", "ziel:plan", "goal:plan"),
  zielPakete: runnerEintrag("ziel", "ziel:pakete", "goal:packages"),
  zielUmsetzung: runnerEintrag("ziel", "ziel:umsetzung", "goal:implementation"),
  zielPushVorbereitet: runnerEintrag("ziel", "ziel:push-vorbereitet", "goal:push-prepared"),
  night: runnerEintrag("freigabe", "kit:night"),
  nightrun: runnerEintrag("freigabe", "kit:nightrun"),
  // Kein deutscher Altname: Nie trug eine Karte ein deutsches Warte-Label (Plan #1624 E3).
  ereignis: labelEintrag("wartet", "kit:on-hold"),
  // Die Hotfix-Karte, solange der Hotfix nicht abgeschlossen ist (Issue #2053, Plan #2038 E9); kein deutscher Altname.
  hotfix: labelEintrag("fehler", "kit:hotfix"),
  // Gruen wie in der Tabelle im Kontext von Issue #3371 (Issue #3419).
  planreview1: runnerEintrag("erledigt", "planreview:1"),
  planreview2: runnerEintrag("erledigt", "planreview:2"),
  // Die Reparaturkarte aus einer Vorbereitung, die der Runner ohne GO umsetzt (Issue #2135, Plan #2131 E4); kein deutscher Altname.
  repair: runnerEintrag("hinweis", "kit:repair"),
  // Die Karte aus einem Fund WICHTIG des selbsttaetigen Code-Reviews, die der Runner am Ende eines
  // Laufs ueber Ready umsetzt (Issue #2539, Plan #2533 E5, E7); kein deutscher Altname.
  reviewFinding: runnerEintrag("hinweis", "kit:review-finding"),
  // Die Karte aus einem Fund der Sicherheitspruefung, die in Community wie in Pro vor jedem
  // Veroeffentlichen laeuft, darum auch ohne Runner verlangt (Issue #3422, Anforderung #3421); kein deutscher Altname.
  securityFinding: labelEintrag("hinweis", "kit:security-finding"),
  // Die Karte aus einem Fund der Pruefung auf Auftragstreue (Issue #3422, Anforderung #3421); kein deutscher Altname.
  fidelityFinding: runnerEintrag("hinweis", "kit:fidelity-finding"),
  // Die Karte, die der Taktgeber in keiner Ausbaustufe anstoesst (Issue #2439, Plan #2427 E5); nur
  // der Mensch setzt und nimmt es ab.
  manuell: runnerEintrag("sperre", "kit:manuell", "kit:manual"),
  // Die Karte, an der eine Freigabe des Kunden aussteht (Issue #2524, Plan #2521 E6, V3): Das
  // Rechenzentrum setzt es und nimmt es nach der Freigabe ab; kein deutscher Altname.
  freigabe: runnerEintrag("wartet", "kit:approval"),
  // Die Idee, die der Mensch in der App zurueckgestellt hat (Issue #4198, Plan #4184 E6). Es sperrt
  // nichts, dafuer steht `manuell`. Der Runner liest es nicht; verlangt wird es nur mit Pro, weil allein
  // die App es setzt und abnimmt, darum `runnerEintrag`; kein deutscher Altname.
  zurueckgestellt: runnerEintrag("wartet", "kit:deferred"),
});

/** Die Sache, an deren Stelle ein Laufstand-Label aus `night.stand.labels` / `night.status.labels` tritt. */
const STAND_SACHE = Object.freeze({
  laeuft: "laufLaeuft", running: "laufLaeuft",
  abgebrochen: "laufAbgebrochen", aborted: "laufAbgebrochen",
  wartet: "laufWartet", waiting: "laufWartet",
});

/**
 * Die Labelnamen aus der Config, je mit der Sache, an deren Stelle sie treten: `night.chain.label`
 * (`night`), `night.chain.variantBLabel` (`durchziehen`), `night.status.labels.*` (das jeweilige
 * Laufstand-Label) und `checkRun.label` (`pruefen`), auch unter den deutschen Schluesseln.
 * Leere Namen fallen weg.
 */
function configLabels(config) {
  const night = config?.night ?? {};
  const kette = { ...night.kette, ...night.chain };
  const stand = { ...night.stand?.labels, ...night.status?.labels };
  const pruefLauf = { ...config?.pruefLauf, ...config?.checkRun };
  const paare = [
    [kette.label, "night"],
    [kette.variantBLabel ?? kette.varianteBLabel, "durchziehen"],
    ...Object.entries(stand).map(([zustand, name]) => [name, STAND_SACHE[zustand] ?? "laufLaeuft"]),
    [pruefLauf.label, "pruefen"],
  ];
  return paare.filter(([name]) => typeof name === "string" && name.trim() !== "").map(([name, sache]) => ({ name, sache }));
}

/**
 * Die Labels des unbeaufsichtigten Betriebs (Plan #1866 E12): die englischen Namen der
 * `nurRunner`-Eintraege, dazu jeder abweichende Name aus `night.chain.label`,
 * `night.chain.variantBLabel`, `night.status.labels.*` und `checkRun.label`, auch unter den
 * deutschen Schluesseln (`night.kette`, `night.stand`, `pruefLauf`). Eine Stelle fuer `doctor`
 * und Installer.
 */
export function runnerLabels(config) {
  const namen = Object.values(LABELS).filter((e) => e.nurRunner).map((e) => e.en);
  for (const { name } of configLabels(config)) {
    if (!namen.includes(name)) namen.push(name);
  }
  return namen;
}

/**
 * Die Pflichtlabels mit Farbe (Issue #3371): je Label `{ name, farbe }`, zuerst jeder Eintrag aus
 * LABELS mit dem englischen Namen, mit Runner dazu jeder abweichende Name aus der Config mit der
 * Farbe des Labels, an dessen Stelle er tritt. Ohne Runner (`runner: false`) fallen die Labels aus
 * `runnerLabels(config)` weg (Plan #1853 E7, Plan #1866 E12). Die eine Liste fuer Installer und
 * Doctor.
 */
export function pflichtLabelsMitFarbe(config, { runner = true } = {}) {
  const liste = Object.values(LABELS).map((e) => ({ name: e.en, farbe: e.farbe }));
  if (!runner) {
    const nurRunner = runnerLabels(config);
    return liste.filter(({ name }) => !nurRunner.includes(name));
  }
  for (const { name, sache } of configLabels(config)) {
    if (!liste.some((l) => l.name === name)) liste.push({ name, farbe: LABELS[sache].farbe });
  }
  return liste;
}

/**
 * Die Pflichtlabels (E6), die `doctor` verlangt und der Installer anlegt: die Namen aus
 * `pflichtLabelsMitFarbe`. Ein abweichendes `--label` des Runners kennt die Config nicht.
 */
export function pflichtLabels(config, optionen = {}) {
  return pflichtLabelsMitFarbe(config, optionen).map(({ name }) => name);
}

/** Die Titel-Praefixe, je Art der deutsche und der englische Name (E4). */
export const PRAEFIXE = Object.freeze({
  fachlich: eintrag("[Fachlich]", "[Requirement]"),
  idee: eintrag("[Idee]", "[Idea]"),
  mensch: eintrag("[Mensch]", "[Human]"),
  plan: eintrag("[Plan]"),
  task: eintrag("[Task]"),
  // Die Karte eines Stapels aus `/intake` (Issue #3629, Plan #3395 E1): ein Dokument, das keine
  // Sitzung umsetzt und das nie nach Ready geht. Der interne Schluessel bleibt deutsch.
  stapel: eintrag("[Intake]"),
});

// Labels zeichengenau, wie der Bestand sie vergleicht (`labels.includes("kit:klaeren")`).
const LABEL_SACHE = new Map(
  Object.entries(LABELS).flatMap(([sache, { de, en }]) => [[de, sache], [en, sache]])
);

// Praefixe wie FACHLICH_PRAEFIX & Co. in kit/board/dokumente.mjs: am Titelanfang, fuehrender
// Leerraum erlaubt, Gross- und Kleinschreibung gleichgueltig.
const PRAEFIX_ART = new Map(
  Object.entries(PRAEFIXE).flatMap(([art, { de, en }]) => [[de.toLowerCase(), art], [en.toLowerCase(), art]])
);

function nameIn(tabelle, art, schluessel, sprache, vorgabe = VORGABE) {
  const e = Object.hasOwn(tabelle, schluessel) ? tabelle[schluessel] : undefined;
  if (!e) throw new Error(`namen: unbekannte ${art} "${schluessel}"`);
  return SPRACHEN.includes(sprache) ? e[sprache] : e[vorgabe];
}

// Labels und Titel-Praefixe schreibt das Kit in jedem Projekt englisch (Issue #1552, Plan
// #1548 E2); erkannt werden weiter beide Namen. Der deutsche Name bleibt nur auf ausdruecklichen
// Wunsch abrufbar, etwa fuer die Erkennung oder fuer Texte, die ihn noch nennen.

/** Der Name eines Labels in der Sprache; ohne oder mit unbekannter Sprache der englische. */
export function labelName(sache, sprache) {
  return nameIn(LABELS, "Sache", sache, sprache, "en");
}

/** Das Titel-Praefix einer Art in der Sprache; ohne oder mit unbekannter Sprache das englische. */
export function praefix(art, sprache) {
  return nameIn(PRAEFIXE, "Art", art, sprache, "en");
}

/** Die Sache hinter einem Labelnamen, gleich in welcher Sprache; sonst `null`. */
export function erkenneLabel(name) {
  return typeof name === "string" ? LABEL_SACHE.get(name) ?? null : null;
}

/**
 * Ob die Karte eine Fundkarte ist: `kit:review-finding` (Code-Review) oder `kit:fidelity-finding`
 * (Auftragstreue), gleich in welcher Sprache (Issue #3785, Plan #3782). Altkarten der Auftragstreue
 * tragen noch `kit:review-finding` und gelten darum weiter. `labels` sind Namen oder `{ name }`.
 */
export function istFundkarte(karte) {
  return (karte?.labels ?? []).some((l) => {
    const sache = erkenneLabel(typeof l === "string" ? l : l?.name);
    return sache === "reviewFinding" || sache === "fidelityFinding";
  });
}

/** Die Art des Titel-Praefixes am Anfang des Titels, gleich in welcher Sprache; sonst `null`. */
export function erkennePraefix(titel) {
  if (typeof titel !== "string") return null;
  const treffer = /^\s*(\[[^\]]*\])/.exec(titel);
  return treffer ? PRAEFIX_ART.get(treffer[1].toLowerCase()) ?? null : null;
}

/**
 * Die Marker, die der Code aus Kommentaren und Body zurueckliest (Issue #1440, Plan #1420
 * E15), je Sache der deutsche und der englische Name nach der Regel aus E4. Geschrieben wird
 * der Name der Projektsprache, erkannt werden beide; die Leser stellt ein eigenes Paket um.
 * Ein Marker mit veraenderlichem Rest (`## Einarbeitung, Runde 2`, `Plan: Issue #1420`)
 * steht hier nur mit seinem festen Anfang.
 */
export const MARKER = Object.freeze({
  // Laufstand-Kommentar: kit/board/dokumente.mjs, kit/night/laufstand.mjs, kit/night/kette.mjs.
  laufstand: eintrag("## Laufstand", "## Run status"),
  laufId: eintrag("Lauf-ID:", "Run-ID:"),
  stand: eintrag("Stand:", "Updated:"),
  position: eintrag("Position:"),
  protokoll: eintrag("Protokoll:", "Log:"),
  ziel: eintrag("Ziel:", "Goal:"),
  pruefer: eintrag("Prüfer:", "Reviewers:"),
  grenze: eintrag("Grenze:", "Limit:"),
  // Halt- und Vermerk-Kommentare.
  geschuetzteDatei: eintrag("## Geschuetzte Datei", "## Protected file"),
  wartend: eintrag("## Nachtlauf: wartende Sitzung", "## Night run: waiting session"),
  zeitgrenze: eintrag("## Nachtlauf: Zeitgrenze erreicht", "## Night run: time limit reached"),
  festgefahren: eintrag("## Nachtlauf: an einer Pruefung festgefahren", "## Night run: stuck on a check"),
  // Das gleichzeitig umgesetzte Paket, das nicht in den gemeinsamen Stand passte (Issue #1790,
  // Plan #1404 E8): kit/night/gleichzeitig.mjs zaehlt an ihm die Rueckstellungen.
  zusammenfuehrung: eintrag("## Nachtlauf: Zusammenführung gescheitert", "## Night run: merge failed"),
  nachweisMangel: eintrag("Nachtlauf: Nachweis", "Night run: evidence"),
  // Das Ergebnis der Pruefung je Karte (Issue #2150, Plan #2145 E6): kit/night/kartenpruefung.mjs
  // ersetzt den Kommentar je Karte, statt einen zweiten anzulegen.
  kartenpruefung: eintrag("## Kartenprüfung", "## Card check"),
  // Das Ergebnis des Code-Reviews vor dem Veroeffentlichen an den gelesenen Karten (Issue #2844,
  // Plan #2837 E10): ein eigener Kommentar, nicht im Kommentar der Uebertragung, den kanban-kit liest.
  codeReviewVorVeroeffentlichen: eintrag("## Code-Review vor dem Veröffentlichen", "## Code review before publishing"),
  // Der Fund, den eine offene Karte laut ihrer Aufgabe baut (Issue #2992, Plan #2669 A11, E7): der
  // Kommentar an der bauenden Karte statt einer Fundkarte; die Nachpruefung (#2993) liest ihn zurueck.
  vermerkterFund: eintrag("## Vermerkter Fund", "## Noted finding"),
  // Der Eintrag des Taktgebers je Karte (Issue #2439, Plan #2427 A9): ersetzt statt gestapelt.
  taktgeber: eintrag("## Taktgeber", "## Pacer"),
  // Die Ursache einer Reparaturkarte der Kartenpruefung (Issue #2152, Plan #2145 E9): An ihr
  // erkennt kit/night/integration.mjs die offene Karte derselben Ursache.
  ursache: eintrag("Ursache:", "Cause:"),
  // Die rote Pruefung einer Reparaturkarte (Issue #2092, Plan #2087, A8, E4): An ihr und an
  // der Zeile `Plan:` erkennt kit/board/reparatur.mjs die Karte derselben Pruefung.
  reparatur: eintrag("Reparatur:", "Repair:"),
  // Der Fall einer Reparaturkarte und das Urteil der reparierenden Sitzung (Issue #2991, Plan #2669
  // A15, A16): kit/board/reparatur.mjs schreibt `Fall:`, der Abschlussbericht traegt
  // `Vermeidbare Nacharbeit:`, kit/night/kartenpruefung.mjs und der Laufbericht zaehlen beides.
  fall: eintrag("Fall:", "Case:"),
  vermeidbareNacharbeit: eintrag("Vermeidbare Nacharbeit:", "Avoidable rework:"),
  // Die neue Reparaturkarte einer Ursache, deren fruehere Karte das Kit beiseitegelegt hatte (Issue
  // #2995, Plan #2669 A16, A17): kit/night/integration.mjs schreibt sie unter die Zeile `Ursache:`.
  fruehereKarte: eintrag("Frühere Karte:", "Earlier card:"),
  // Die Abweisung eines Funds durch den Menschen (Issue #2539, Plan #2533 E6): Ein Kommentar,
  // der damit beginnt, an einer Karte in Done haelt denselben Fund kuenftig zurueck.
  abgewiesen: eintrag("Abgewiesen:", "Rejected:"),
  // Das Aufraeumen des Backlogs (Issue #3741, Plan #3737 E9, E10): der Kommentar an einer Aufgabe, die
  // das Kit selbst nach Done zieht, mit dem Stand, an dem es gemessen hat, und die Zeile der
  // zusammengefuehrten Aufgabe mit ihren Ursprungsaufgaben.
  aufgeraeumt: eintrag("## Aufgeräumt", "## Cleaned up"),
  geprueftStand: eintrag("Geprüfter Stand:", "Checked state:"),
  zusammengefuehrtAus: eintrag("Zusammengeführt aus:", "Merged from:"),
  // Die Ursache dieser Aufgabe in Worten (Issue #3743, E7); `Ursache:` nennt dagegen ein Pruefkommando.
  gemeinsameUrsache: eintrag("Gemeinsame Ursache:", "Shared cause:"),
  // Die Karten fuer einen Menschen (Issue #3886, Plan #3884 A7, A8, A10, A14, E5): die Entscheidung der KI,
  // die Frage, die sich ohne Antwort erledigt hat, das Weitergeben, darunter Schluessel und Abdruck des
  // Eintrags; `Aus Meldung:` steht im Kontext der Aufgabe, die aus einem Eintrag entstand. `Version:` ist
  // schon die der Veroeffentlichung, darum heisst der Abdruck englisch `Entry version:`.
  kiEntschieden: eintrag("## KI hat entschieden", "## AI has decided"),
  erledigteFrage: eintrag("## Erledigte Frage", "## Settled question"),
  anSupportWeitergegeben: eintrag("## An den Support weitergegeben", "## Passed on to support"),
  eintrag: eintrag("Eintrag:", "Entry:"),
  fassung: eintrag("Fassung:", "Entry version:"),
  ausMeldung: eintrag("Aus Meldung:", "From notice:"),
  // Eine Karte, die der Veroeffentlichungslauf aus dem Stand genommen hat (Issue #2701, Plan #2642
  // E7): Grund und je Commit eine Patch-Kennung im Kommentar `## Veröffentlichungslauf`. Daran
  // lassen kit/night/kartenpruefung.mjs und kit/worktree.mjs ihre Commits aus.
  herausgenommen: eintrag("Herausgenommen:", "Removed:"),
  herausgenommenPatch: eintrag("Herausgenommen-Patch:", "Removed-Patch:"),
  // Die Abschlussmeldung und die Bestaetigung der Uebernahme des Veroeffentlichungslaufs (Issue #2703,
  // Plan #2642 E2, E10, E14): kit/night/veroeffentlichungslauf.mjs ersetzt den Kommentar derselben
  // Lauf-ID, statt einen zweiten anzulegen.
  veroeffentlichungslauf: eintrag("## Veröffentlichungslauf", "## Publish run"),
  ketteUngeprueft: eintrag("## Kette nicht gestartet: Pruefung fehlt", "## Chain not started: check missing"),
  ketteZiel: eintrag("## Kette nicht gestartet: unpassende Einstellung", "## Chain not started: unsuitable setting"),
  issuesHalt: eintrag("Kein Eingang für /issues", "No input for /issues"),
  // SYNC: HALT_FOLGESATZ in kit/night/wartend.mjs. Der alte Wortlaut mit /fachplan wird
  // weiter erkannt (MARKER_ALTNAMEN).
  haltFolgesatz: eintrag(
    "Daraus soll per /requirement eine fachliche Anforderung entstehen.",
    "A requirement is to be created from this via /requirement."
  ),
  ueberholt: eintrag("Ueberholt durch Plan #", "Superseded by plan #"),
  // Berichte und Review-Kommentare.
  berichtLauf: eintrag("Bericht-Lauf:", "Report-Run:"),
  kitStand: eintrag("Kit-Stand:", "Kit-Revision:"),
  nachtbericht: eintrag("## Nachtbericht, Kette", "## Night report, chain"),
  planReviewRunde: eintrag("## Plan-Review, Runde", "## Plan-Review, Round"),
  fachplanReviewRunde: eintrag("## Fachplan-Review, Runde", "## Requirement-Review, Round"),
  issueReviewRunde: eintrag("## Issue-Review, Runde", "## Issue-Review, Round"),
  einarbeitungRunde: eintrag("## Einarbeitung, Runde", "## Incorporation, Round"),
  // Der Hash des geprueften Bodys am Kommentar einer Pruefrunde (Issue #2688): Kein Adapter
  // liefert den Zeitpunkt der letzten Body-Aenderung, `issue-review resume` vergleicht darum ihn.
  gepruefterBody: eintrag("Geprüfter Body:", "Reviewed body:"),
  // Kopfzeilen in Body und Kontext der Dokumente.
  kontext: eintrag("## Kontext", "## Context"),
  autorModell: eintrag("Autor-Modell:", "Author-Model:"),
  planModell: eintrag("Plan-Modell:", "Plan-Model:"),
  plan: eintrag("Plan:"),
  fachlicheQuelle: eintrag("Fachliche Quelle:", "Requirement:"),
  // Der Stapel aus `/intake` (Issue #3629, Plan #3395 E2, E7): die Zeile, mit der eine Aufgabe an
  // der Karte ihres Stapels haengt, und die Zeilen, an denen ein Fund wiedererkannt wird.
  stapel: eintrag("Stapel:", "Intake:"),
  fundliste: eintrag("Fundliste:", "Findings list:"),
  stelle: eintrag("Stelle:", "Location:"),
  planEntscheidungen: eintrag("Plan-Entscheidungen:", "Plan-Decisions:"),
  entscheidung: eintrag("Entscheidung:", "Decision:"),
  aufgabenstufe: eintrag("Aufgabenstufe:", "Task-Tier:"),
  empfohlenesModell: eintrag("Empfohlenes Modell:", "Recommended model:"),
  sitzungsumfang: eintrag("Sitzungsumfang:", "Session scope:"),
  // Die Groessenmarke beim Schnitt (Issue #2391, Plan #2386, E11).
  umfang: eintrag("Umfang:", "Size:"),
  nichtGeteilt: eintrag("Nicht geteilt:", "Not split:"),
  vorlage: eintrag("Vorlage:", "Template:"),
  // Festgeschriebenes Verhalten (Issue #2985, Plan #2669 A2, A16, Regel `R-pinned-behavior`): die
  // Zeilen des Unterabschnitts im Plan und die Zeile je zugeordneter Stelle im Kontext eines Pakets.
  festgeschrieben: eintrag("Festgeschrieben:", "Pinned:"),
  gesuchtNach: eintrag("Gesucht nach:", "Searched for:"),
  keineStelle: eintrag("Keine Stelle gefunden.", "No location found."),
  keineVerhaltensaenderung: eintrag("Keine bewusste Verhaltensänderung.", "No deliberate change in behaviour."),
  planReview: eintrag("Plan-Review:"),
  fachplanReview: eintrag("Fachplan-Review:", "Requirement-Review:"),
  // Der Fachplan wartet auf ein aeusseres Ereignis (Issue #1661, Plan #1624 E1).
  ereignis: eintrag("Wartet auf Ereignis:", "Waiting for event:"),
  issueReview: eintrag("Issue-Review:"),
  // Fundblock-Zeilen (Issue #1558, Plan #1548 E19); die Werte hinter `Art:` bleiben deutsch (E5).
  gegenprobe: eintrag("Gegenprobe:", "Counter-check:"),
  art: eintrag("Art:", "Kind:"),
  // Der Beleg eines Funds der Rollen code-review und auftragstreue (Issue #3253, Plan #3219 E10,
  // E11, E17): kit/board/sicherheit.mjs liest beide Fassungen gleich, die Formen bleiben deutsch.
  beleg: eintrag("Beleg:", "Evidence:"),
  // Was schiefgehen kann, in einem Satz auf der Karte eines Funds der Rollen sicherheit und code-review
  // (Issue #4197, Plan #4184 E3): kit/board/sicherheit.mjs schreibt sie. Im Fundblock bleibt `Folge:` deutsch.
  folge: eintrag("Folge:", "Consequence:"),
  geprueftBestaetigt: eintrag("— geprueft, bestaetigt", "— checked, confirmed"),
  // Uebernahme- und Angabenvermerk im Fundblock, als ganze Zeile (Issue #1568).
  uebernommen: eintrag("Uebernahme: uebernommen", "Adoption: adopted"),
  abgelehnt: eintrag("Uebernahme: abgelehnt", "Adoption: rejected"),
  unvollstaendig: eintrag("Angaben: unvollstaendig", "Details: incomplete"),
  // Weitere feste Zeilen der Skills (Issue #1568): Kopf des Abschlussberichts und der roten
  // Tests, Code-Review- und Reviewer-Kopf, die Zeilen der Vorgeschichte.
  abschlussbericht: eintrag("## Abschlussbericht Issue #", "## Completion report issue #"),
  testsGeschrieben: eintrag("### Tests geschrieben (rot) — Issue #", "### Tests written (red) — issue #"),
  codeReview: eintrag("## Code-Review (Schritt 6)", "## Code review (step 6)"),
  reviewer: eintrag("### Reviewer"),
  suchbegriffe: eintrag("Suchbegriffe:", "Search terms:"),
  dateien: eintrag("Dateien:", "Files:"),
  // Geklaerter Stand einer Idee aus /triage (Issue #1627, Plan #1623 A6, E1).
  bahn: eintrag("Bahn:", "Lane:"),
  ergebnis: eintrag("Ergebnis:", "Result:"),
  // Die Trennzeile unter dem Teil fuer den PO (Issue #2294, Plan #2238 E4): kit/board/meldung.mjs.
  einzelheiten: eintrag("Einzelheiten für den Support", "Details for support"),
  // Die feste Form einer Halt-Frage und die Entscheidung dazu (Issue #2334, Plan #2310 A1, E1):
  // kit/board/meldung.mjs baut und liest sie. Der Anker der Kette bleibt in jeder Sprache gleich.
  haltFrage: eintrag("Frage:", "Question:"),
  haltEmpfehlung: eintrag("Empfehlung:", "Recommendation:"),
  haltOhneEmpfehlung: eintrag("Keine Empfehlung:", "No recommendation:"),
  haltEntschieden: eintrag("## Halt entschieden", "## Halt decided"),
  ketteAngehalten: eintrag("## Kette angehalten"),
  // Der Dialog ueber das Board im Fernbetrieb (Issue #2524, Plan #2521 E3, E7, V1): Rueckfrage an
  // den Kunden, seine Antwort und der Faden eines Gespraechs. `dialogVorlage` ist nicht `vorlage`.
  dialogVorlage: eintrag("## Rückfrage", "## Question"),
  dialogAntwort: eintrag("## Antwort", "## Answer"),
  gespraech: eintrag("## Gespräch", "## Conversation"),
  // Die Zeile unter dem Kopf eines Gespraechszugs der KI (Issue #2530, Plan #2521 E7, V2); ihr gilt
  // der Zug nur, wenn ihn der Zugang des Rechenzentrums geschrieben hat.
  vonKi: eintrag("Von: KI", "From: AI"),
  // Die Zeile unter dem Kopf einer Rueckfrage, die eine aeltere schliesst (Issue #2526, Plan #2521 E3).
  ersetzt: eintrag("Ersetzt:", "Replaces:"),
  // Der Stand des Einarbeitens einer Antwort am Board (Issue #3513, Plan #3510 A5, A12): Kopf und
  // Zeile `Antworten:` schreibt `issue dialog answer --begin|--done`, darunter die Zeile `stand`
  // mit dem Schluessel `begonnen` oder `eingearbeitet`; die App liest den Kommentar.
  einarbeitungAntwort: eintrag("## Einarbeitung der Antwort", "## Answer being processed"),
  antwortenListe: eintrag("Antworten:", "Answers:"),
  // Der Hinweis an einer Karte fuer einen Menschen, dass eine Antwort nicht zaehlt, weil die Tafel die
  // Berechtigung nicht belegt (Issue #4032); `Antwort auf:` nennt die Kennung der Rueckfrage, daran steht er je Rueckfrage nur einmal.
  antwortHinweis: eintrag("## Hinweis zur Antwort", "## Note on the answer"),
  antwortAuf: eintrag("Antwort auf:", "Answer to:"),
  // Der Grund, warum der Taktgeber nicht vorbereitet, im Kommentar `## Taktgeber` (Issue #3513,
  // Plan #3510 A6, E9): `Grund: <Schluessel>` (`WARTE_GRUENDE` in kit/board/dialog.mjs) und `Weiter: <Zeit>`.
  warteGrund: eintrag("Grund:", "Reason:"),
  weiterAb: eintrag("Weiter:", "Resumes:"),
  // Die Fassung, in der ein Mensch eine Aufgabe freigegeben hat (Issue #3715): kit/board/dokumente.mjs
  // schreibt den Vermerk beim Zug nach Ready, `issue brief` und der Runner pruefen ihn vor jedem Beginn.
  freigegebeneFassung: eintrag("## Freigegebene Fassung", "## Approved version"),
  // Der Start von Hand, den der Rechner des Projekts uebernimmt (Issue #3804, Plan #3796 E2): Auftrag
  // des eigenen Rechners und Antwort des Servers. kit/board/dokumente.mjs schreibt und liest ihn.
  startauftrag: eintrag("## Startauftrag", "## Start request"),
  // Der Anstoss des Menschen, eine Sache vorzubereiten, als Kommentar (Issue #3592, Plan #3581 E4).
  vorbereitenLassen: eintrag("## Vorbereiten lassen", "## Prepare this"),
  // Die Anhaenge an einer Idee (Issue #4138, Plan #4134 A7): die Ankuendigung nach dem Hochladen und der
  // Lesevermerk nach dem Klaeren. kit/board/anhaenge.mjs schreibt und liest beide.
  neueAnhaenge: eintrag("## Neue Anhänge", "## New attachments"),
  anhaengeGelesen: eintrag("## Anhänge gelesen", "## Attachments read"),
  // Die Meldungen zu Commit, Uebertragung und Veroeffentlichung, die kanban-kit je Zeilenanfang
  // liest (Issue #1833, Plan #1831 V1 bis V4, E9). `Stand:` bleibt allein die Laufstand-Zeile.
  commit: eintrag("Commit:"),
  prueflauf: eintrag("Prüflauf:", "Check run:"),
  umgesetztVon: eintrag("Umgesetzt von:", "Implemented by:"),
  uebertragung: eintrag("## Übertragung auf den Hauptzweig", "## Push to main"),
  buildNachgetragen: eintrag("## Build-Dienst nachgetragen", "## Build service recorded"),
  veroeffentlichung: eintrag("## Veröffentlichung", "## Release"),
  versuch: eintrag("Versuch:", "Attempt:"),
  // Die Nacharbeiten, die das Kit nach Zustimmung selbst freigibt (Issue #3785, Plan #3782 A5, A7,
  // E6): der Vermerk der Freigabe mit Zeitpunkt, Fund und Kosten des Tages, der Fall fuer den
  // Support und der Halt an Anteil oder Tagesgrenze. `Versuch:` oben zaehlt die Freigaben.
  nacharbeitFreigegeben: eintrag("## Nacharbeit freigegeben", "## Follow-up approved"),
  brauchtSupport: eintrag("## Braucht den Support", "## Needs support"),
  nacharbeitenAngehalten: eintrag("## Nacharbeiten angehalten", "## Follow-ups paused"),
  freigegeben: eintrag("Freigegeben:", "Approved:"),
  fund: eintrag("Fund:", "Finding:"),
  kostenHeute: eintrag("Kosten heute:", "Cost today:"),
  grenzeErreicht: eintrag("Grenze erreicht:", "Limit reached:"),
  basis: eintrag("Basis:", "Base:"),
  weg: eintrag("Weg:", "Way:"),
  buildDienst: eintrag("Build-Dienst:", "Build service:"),
  ausgang: eintrag("Ausgang:", "Outcome:"),
  freigegebenVon: eintrag("Freigegeben von:", "Approved by:"),
  ausgefuehrtVon: eintrag("Ausgeführt von:", "Executed by:"),
  pakete: eintrag("Pakete:", "Packages:"),
  version: eintrag("Version:"),
  quelle: eintrag("Quelle:", "Source:"),
  // Die erste Ausgabe eines Skills: Kern und die Kapitel, die er geladen hat (Issue #2414,
  // Plan #2409 E8). Der Rest der Zeile nennt die Kapitel und bleibt in jeder Sprache gleich.
  geladen: eintrag("Geladen: Kern", "Loaded: Core"),
  // Der Block des Gesamtbilds im Ergebnis einer Planung (Issue #3001, Plan #2999 E13): je
  // beruehrtem Punkt eine Zeile, auch die Hinweiszeile aus `board.mjs overview`.
  gesamtbild: eintrag("Gesamtbild:", "Big picture:"),
});

/**
 * Fruehere Wortlaute eines Markers, die nur noch erkannt und nie geschrieben werden: Offene
 * Karten tragen sie noch (Issue #1552, Plan #1548 E15).
 */
const MARKER_ALTNAMEN = Object.freeze({
  haltFolgesatz: Object.freeze(["Daraus soll per /fachplan eine fachliche Anforderung entstehen."]),
  // Der Prozess hatte neun Schritte, der Code-Review war Schritt 7 (Issue #1676, Plan #1671 E11).
  codeReview: Object.freeze(["## Code-Review (Schritt 7)", "## Code review (step 7)"]),
});

// Laengster Name zuerst: `Plan-Review:` darf nicht als `Plan:` gelten, und ein Name, der
// Anfang eines anderen ist, verliert gegen den laengeren.
const MARKER_NAMEN = [
  ...Object.entries(MARKER).flatMap(([sache, { de, en }]) => [[de.toLowerCase(), sache], [en.toLowerCase(), sache]]),
  ...Object.entries(MARKER_ALTNAMEN).flatMap(([sache, alte]) => alte.map((n) => [n.toLowerCase(), sache])),
].sort(([a], [b]) => b.length - a.length);

/** Der Name eines Markers in der Sprache; eine unbekannte Sprache gilt als `de`. */
export function markerName(sache, sprache) {
  return nameIn(MARKER, "Sache", sache, sprache);
}

/**
 * Die Sache des Markers am Anfang der Zeile, gleich in welcher Sprache; sonst `null`.
 * Fuehrender Leerraum ist erlaubt, Gross- und Kleinschreibung gleichgueltig. Endet der Name
 * auf einen Buchstaben, darf keiner folgen: `## Kontextwechsel` ist nicht `## Kontext`.
 */
export function erkenneMarker(zeile) {
  return leseMarker(zeile)?.sache ?? null;
}

/**
 * Sache und Rest des Markers am Anfang der Zeile, nach derselben Regel wie `erkenneMarker`:
 * `{ sache, rest }` mit dem Rest hinter dem Namen in der Schreibweise der Zeile, sonst `null`.
 * Die Leser der Module nehmen ihren Wert aus `rest` (Issue #1443).
 */
export function leseMarker(zeile) {
  if (typeof zeile !== "string") return null;
  const roh = zeile.trimStart();
  const z = roh.toLowerCase();
  for (const [name, sache] of MARKER_NAMEN) {
    if (!z.startsWith(name)) continue;
    if (/[\p{L}\p{N}]$/u.test(name) && /^[\p{L}\p{N}]/u.test(z.slice(name.length))) continue;
    return { sache, rest: roh.slice(name.length) };
  }
  return null;
}

/**
 * Die Reste aller Zeilen des Texts, die mit dem Marker `sache` beginnen, in ihrer Folge. Mit
 * `eingerueckt: false` zaehlt nur eine Zeile, deren Marker ganz vorn steht — fuer Leser, die
 * eine eingerueckte Zeile nie als Treffer gelten liessen.
 */
export function markerWerte(text, sache, { eingerueckt = true } = {}) {
  return String(text ?? "").split(/\r\n|\r|\n/)
    .filter((z) => eingerueckt || !/^\s/.test(z))
    .map(leseMarker).filter((m) => m?.sache === sache).map((m) => m.rest);
}

/**
 * Die Formatueberschriften der Dokumente (Issue #1460, Plan #1420 E15): Arbeitspaket, Plan,
 * Fachplan und Abschlussbericht, je Sache der deutsche und der englische Name. Die
 * Abschnittsparser erkennen beide; geschrieben wird, was der Skill der Projektsprache
 * schreibt. Die manuelle Pruefung steht nur mit ihrem festen Anfang hier, der Zusatz
 * `(Mensch, nicht Teil des Session-Abschlusses)` bzw. `(human, not part of the session
 * close)` gehoert nicht zur Erkennung.
 */
export const UEBERSCHRIFTEN = Object.freeze({
  // Arbeitspaket.
  kontext: eintrag("Kontext", "Context"),
  aufgabe: eintrag("Aufgabe", "Task"),
  akzeptanzkriterium: eintrag("Akzeptanzkriterium", "Acceptance criteria"),
  abhaengigkeiten: eintrag("Abhaengigkeiten", "Dependencies"),
  manuellePruefung: eintrag("Manuelle Pruefung", "Manual check"),
  // Plan; `Ziel` teilt er mit dem Fachplan.
  ziel: eintrag("Ziel", "Goal"),
  betroffeneBereiche: eintrag("Betroffene Bereiche", "Affected areas"),
  architektonischeEntscheidungen: eintrag("Architektonische Entscheidungen", "Architectural decisions"),
  geplanteAenderungen: eintrag("Geplante Aenderungen", "Planned changes"),
  offeneFragen: eintrag("Offene Fragen", "Open questions"),
  verifizierung: eintrag("Verifizierung", "Verification"),
  // Fachplan.
  fachlicheKriterien: eintrag("Fachliche Akzeptanzkriterien", "Business acceptance criteria"),
  nichtZiele: eintrag("Nicht-Ziele", "Non-goals"),
  // Fachplan, zwischen Kriterien und Nicht-Zielen (Issue #1589, Plan #1588 A1, E1).
  szenarien: eintrag("Szenarien", "Scenarios"),
  poFragen: eintrag("Offene Fragen an den PO", "Open questions for the PO"),
  // Fachplan und Plan (Issue #1537, Plan #1534 E1).
  vorgeschichte: eintrag("Vorgeschichte", "History"),
  // Plan, `###` am Ende der Architektonischen Entscheidungen (Issue #1612, Plan #1611 E1).
  vertraege: eintrag("Verträge", "Contracts"),
  // Plan, `###` in den Betroffenen Bereichen vor der Vorgeschichte (Issue #2985, Plan #2669 A2).
  festgeschriebenesVerhalten: eintrag("Festgeschriebenes Verhalten", "Pinned behavior"),
  // Abschlussbericht.
  aenderungen: eintrag("Änderungen", "Changes"),
  testsUndChecks: eintrag("Tests und Checks", "Tests and checks"),
  hinweise: eintrag("Hinweise", "Notes"),
  entscheidungen: eintrag("Entscheidungen", "Decisions"),
  ursprungsdokumente: eintrag("Ursprungsdokumente", "Origin documents"),
  standDesVorhabens: eintrag("Stand des Vorhabens", "State of the project"),
  // Tageslog aus /document (Issue #1568).
  einstieg: eintrag("Einstieg", "Start"),
  offenePunkte: eintrag("Offene Punkte", "Open points"),
  zuletztAktualisiert: eintrag("Zuletzt aktualisiert", "Last updated"),
  // Idee, geschrieben von /triage (Issue #1627, Plan #1623 A6).
  geklaerterStand: eintrag("Geklärter Stand", "Clarified state"),
  // Fachplan und Plan, `###` am Ende von `## Ziel` (Issue #3001, Plan #2999 E13).
  gesamtbild: eintrag("Gesamtbild", "Big picture"),
});

/**
 * Die Schluesselwoerter eines Szenarios im Fachplan (Issue #1589, Plan #1588 A2, E1, E2):
 * der Titel `### Szenario: <Titel>` und die Anfaenge der Listenzeilen, je Sprache. Die
 * Pruefung nimmt sie nur in der Projektsprache an; der Leser steht in kit/board/szenarien.mjs.
 */
export const GHERKIN = Object.freeze({
  szenario: eintrag("Szenario", "Scenario"),
  angenommen: eintrag("Angenommen", "Given"),
  wenn: eintrag("Wenn", "When"),
  dann: eintrag("Dann", "Then"),
  und: eintrag("Und", "And"),
});

/** Ein Schluesselwort eines Szenarios in der Sprache; eine unbekannte Sprache gilt als `de`. */
export function gherkinWort(sache, sprache) {
  return nameIn(GHERKIN, "Schluesselwort", sache, sprache);
}

/**
 * Die festen Woerter eines Vertrags im Plan (Issue #1612, Plan #1611 E2, E3): die
 * Zeilenanfaenge, die Abgleich-Werte, die Formen des gebauten Stands, die Richtungen, die drei
 * Entscheidungen hinter `Entschieden:` und die Leerform, je Sprache. Die Pruefung nimmt sie nur
 * in der Projektsprache an; der Leser steht in kit/board/vertraege.mjs.
 */
export const VERTRAG = Object.freeze({
  // Zeilenanfaenge unter einem Eintrag `- V<n>:`.
  gebauterStand: eintrag("Gebauter Stand:", "Built state:"),
  abgleich: eintrag("Abgleich:", "Match:"),
  wortlaut: eintrag("Wortlaut:", "Wording:"),
  vorgelegtLaut: eintrag("Vorgelegt laut Fachplan:", "Proposed per requirement:"),
  installiert: eintrag("Installiert:", "Installed:"),
  entschieden: eintrag("Entschieden:", "Decided:"),
  // Werte hinter `Abgleich:`.
  stimmt: eintrag("stimmt", "matches"),
  weichtAb: eintrag("weicht ab", "differs"),
  fehlt: eintrag("fehlt", "missing"),
  nichtPruefbar: eintrag("nicht prüfbar", "not checkable"),
  vorgelegt: eintrag("vom Projekt vorgelegt", "proposed by the project"),
  // Formen hinter `Gebauter Stand:` ausser der Fundstelle.
  standFehlt: eintrag("fehlt, geprüft", "missing, checked"),
  standNichtPruefbar: eintrag("nicht prüfbar:", "not checkable:"),
  // Richtungen im Kopf des Eintrags.
  liest: eintrag("liest", "reads"),
  schreibt: eintrag("schreibt", "writes"),
  // Entscheidungen hinter `Entschieden:`.
  planAngepasst: eintrag("Plan angepasst", "plan adjusted"),
  repoZiehtNach: eintrag("anderes Repo zieht nach", "other repo follows"),
  abweichungAngenommen: eintrag("Abweichung angenommen", "deviation accepted"),
  // Leerform des Unterabschnitts.
  keinVertrag: eintrag("- Kein Vertrag.", "- No contract."),
});

/** Ein festes Wort eines Vertrags in der Sprache; eine unbekannte Sprache gilt als `de`. */
export function vertragWort(sache, sprache) {
  return nameIn(VERTRAG, "Vertragswort", sache, sprache);
}

/** Die Tabelle VERTRAG in der Sprache, je Sache das Wort — die Ausgabe von `board.mjs names`. */
export function vertragWoerter(sprache) {
  return Object.fromEntries(Object.keys(VERTRAG).map((sache) => [sache, vertragWort(sache, sprache)]));
}

/**
 * Die Werte hinter den Zeilen der Meldungen zu Commit, Uebertragung und Veroeffentlichung
 * (Issue #1833, Plan #1831 V1 bis V4, E9), je Sprache; die Zeilenanfaenge stehen in MARKER.
 */
export const MELDUNG_WERTE = Object.freeze({
  // Ergebnis eines Laufs und seine Leerformen.
  gruen: eintrag("gruen", "green"),
  rot: eintrag("rot", "red"),
  keine: eintrag("keine", "none"),
  ausstehend: eintrag("ausstehend", "pending"),
  nichtErfasst: eintrag("nicht erfasst", "not recorded"),
  // Werte hinter `Weg:`.
  lokal: eintrag("lokal", "local"),
  buildDienst: eintrag("build-dienst", "build-service"),
  notfall: eintrag("notfall", "emergency"),
  vorbereitet: eintrag("vorbereitet", "prepared"),
  // Werte hinter `Ausgang:`.
  uebertragen: eintrag("übertragen", "pushed"),
  nichtUebertragen: eintrag("nicht übertragen", "not pushed"),
  pullRequestAngelegt: eintrag("Pull Request angelegt", "pull request opened"),
  nichtVeroeffentlicht: eintrag("nicht veröffentlicht", "not released"),
  // Quelle beim lokalen Weg.
  prueflauf: eintrag("Prüflauf", "check run"),
});

/** Ein Wert einer Meldung in der Sprache; eine unbekannte Sprache gilt als `de`. */
export function meldungWort(sache, sprache) {
  return nameIn(MELDUNG_WERTE, "Meldungswert", sache, sprache);
}

/** Die Tabelle MELDUNG_WERTE in der Sprache, je Sache das Wort — die Ausgabe von `board.mjs names`. */
export function meldungWoerter(sprache) {
  return Object.fromEntries(Object.keys(MELDUNG_WERTE).map((sache) => [sache, meldungWort(sache, sprache)]));
}

/**
 * Die Pflichten einer Zeile `Festgeschrieben:` im Kontext eines Pakets (Issue #2985, Plan #2669
 * A5, A16): `ändern` an genau ein Paket, `läuft mit` an jedes weitere. Geschrieben wird die
 * Sprache des Projekts, erkannt werden beide.
 */
export const FESTGESCHRIEBEN_PFLICHTEN = Object.freeze({
  aendern: eintrag("ändern", "change"),
  laeuftMit: eintrag("läuft mit", "runs along"),
});

/** Eine Pflicht in der Sprache; eine unbekannte Sprache gilt als `de`. */
export function pflichtWort(sache, sprache) {
  return nameIn(FESTGESCHRIEBEN_PFLICHTEN, "Pflicht", sache, sprache);
}

/** Die Sache der Pflicht `wort`, gleich in welcher Sprache und Schreibung; sonst `null`. */
export function erkennePflicht(wort) {
  const w = normUeberschrift(String(wort ?? ""));
  const treffer = Object.entries(FESTGESCHRIEBEN_PFLICHTEN)
    .find(([, { de, en }]) => normUeberschrift(de) === w || normUeberschrift(en) === w);
  return treffer ? treffer[0] : null;
}

/**
 * Die Praefixe der Zweige, die das Kit anlegt, je Sprache (Issue #2466, Plan #2461 E7): ein
 * Git-Ref ist weder Ueberschrift noch Marker und steht darum nicht in der Ausgabe von `names`.
 */
export const ZWEIGE = Object.freeze({
  sicherungszweig: eintrag("sicherung/", "backup/"),
});

/** Das Praefix eines Zweigs in der Sprache; eine unbekannte Sprache gilt als `de`. */
export function zweigPraefix(name, sprache) {
  return nameIn(ZWEIGE, "Zweig", name, sprache);
}

/** Ueberschriften vergleichbar machen: klein, Umlaute in beiden Schreibweisen, Leerraum einfach. */
export function normUeberschrift(text) {
  return String(text).trim().toLowerCase()
    .replaceAll("ä", "ae").replaceAll("ö", "oe").replaceAll("ü", "ue").replaceAll("ß", "ss")
    .replaceAll(/\s+/g, " ");
}

// Laengster Name zuerst, wie bei den Markern: `Offene Fragen an den PO` ist nicht `Offene Fragen`.
const UEBERSCHRIFT_NAMEN = Object.entries(UEBERSCHRIFTEN)
  .flatMap(([sache, { de, en }]) => [[normUeberschrift(de), sache], [normUeberschrift(en), sache]])
  .sort(([a], [b]) => b.length - a.length);

/** Der Name einer Formatueberschrift in der Sprache; eine unbekannte Sprache gilt als `de`. */
export function ueberschriftName(sache, sprache) {
  return nameIn(UEBERSCHRIFTEN, "Ueberschrift", sache, sprache);
}

/**
 * Sache und Rest der Formatueberschrift am Anfang des Titels (ohne Rauten), gleich in welcher
 * Sprache: `{ sache, rest }` mit dem normalisierten Rest, sonst `null`. Wie bei den Markern
 * darf auf einen Namen, der auf einen Buchstaben endet, keiner folgen.
 */
export function leseUeberschrift(titel) {
  if (typeof titel !== "string") return null;
  const t = normUeberschrift(titel);
  for (const [name, sache] of UEBERSCHRIFT_NAMEN) {
    if (!t.startsWith(name)) continue;
    if (/^[\p{L}\p{N}-]/u.test(t.slice(name.length))) continue;
    return { sache, rest: t.slice(name.length).trim() };
  }
  return null;
}

/** Die Sache des Titels, wenn er genau eine Formatueberschrift ist, gleich in welcher Sprache; sonst `null`. */
export function erkenneUeberschrift(titel) {
  const m = leseUeberschrift(titel);
  return m?.rest === "" ? m.sache : null;
}

/**
 * Der Titel, wie die Formgates ihn vergleichen: eine erkannte Formatueberschrift als ihr
 * deutscher Name, normalisiert, jede andere nur normalisiert. So gelten die Gates unter
 * beiden Namen, ohne dass jedes seine Abschnitte zweimal kennt.
 */
export function kanonischeUeberschrift(titel) {
  const sache = erkenneUeberschrift(titel);
  return normUeberschrift(sache ? UEBERSCHRIFTEN[sache].de : titel);
}

/**
 * Ein Pruefer fuer die Kopfzeile der Ueberschrift `sache` auf der Ebene `ebene` (2 fuer
 * `##`), beide Namen: bis zu drei Leerzeichen davor, genau so viele Rauten, der Name allein
 * auf der Zeile. Mit `anfang: true` darf ihm ein Zusatz folgen (der Block der manuellen
 * Pruefung). Ein Objekt mit `test`, weil die Abschnittsleser eine Ueberschrift so pruefen.
 */
export function ueberschriftZeile(sache, ebene = 2, { anfang = false } = {}) {
  if (!Object.hasOwn(UEBERSCHRIFTEN, sache)) throw new Error(`namen: unbekannte Ueberschrift "${sache}"`);
  const kopf = new RegExp(String.raw`^ {0,3}#{${ebene}}(?!#)\s*(.*)$`);
  return Object.freeze({
    test(zeile) {
      const m = kopf.exec(String(zeile));
      if (!m) return false;
      if (!anfang) return erkenneUeberschrift(m[1]) === sache;
      return leseUeberschrift(m[1])?.sache === sache;
    },
  });
}

/**
 * Die festen Zeilen der Skills in der Sprache (Issue #1558, Plan #1548, Entscheidung „Feste
 * Zeilen der Skills über ein Kommando“): je deutscher Zeile die Fassung der Sprache, aus MARKER
 * und UEBERSCHRIFTEN. Eine Formatueberschrift steht mit `## ` davor; ein Skill, der sie auf
 * einer anderen Ebene schreibt, nimmt den Namen dahinter.
 */
export function festeZeilen(sprache) {
  const zeilen = {};
  for (const sache of Object.keys(MARKER)) zeilen[MARKER[sache].de] = markerName(sache, sprache);
  for (const sache of Object.keys(UEBERSCHRIFTEN)) {
    zeilen[`## ${UEBERSCHRIFTEN[sache].de}`] = `## ${ueberschriftName(sache, sprache)}`;
  }
  return zeilen;
}

// --- Texthelfer (Plan #1420 E13) ----------------------------------------------------

let sprache = null;

/**
 * Die Sprache dieses Prozesses: einmal aus `.claude/workflow.config.json` im cwd gelesen,
 * danach fest. Fehlt die Datei oder ist sie nicht lesbar, gilt `de` — ein bestehendes
 * Projekt bleibt deutsch. Gelesen wird roh, ohne `normalisiereConfig`: `projektSprache` kennt
 * beide Namen des einen Felds, und install.mjs laedt dieses Modul als data:-URL, die keinen
 * relativen Import aufloest.
 */
export function prozessSprache() {
  if (sprache === null) {
    let config = {};
    try {
      config = JSON.parse(readFileSync(join(process.cwd(), ".claude", "workflow.config.json"), "utf-8"));
    } catch {
      // keine oder kaputte Config: Vorgabe
    }
    sprache = projektSprache(config);
  }
  return sprache;
}

/**
 * Legt die Sprache des Prozesses fest, etwa wo die Config schon geladen ist; `null` vergisst
 * sie, der naechste Text liest sie neu. Eine unbekannte Sprache wirft.
 */
export function spracheFestlegen(neu) {
  if (neu !== null && !SPRACHEN.includes(neu)) throw new Error(`namen: unbekannte Sprache "${neu}"`);
  sprache = neu;
}

/** Legt die Sprache des Prozesses nur fest, wenn sie es noch nicht ist; dann liest kein Text mehr die Config im cwd (Issue #3977). */
export function spracheVorgeben(vorgabe) {
  if (sprache === null) spracheFestlegen(vorgabe);
}

const PLATZHALTER = /\{([A-Za-z_]\w*)\}/g;

/**
 * Der Text zu `schluessel` aus einer Tabelle `{ de: {…}, en: {…} }` in der Sprache des
 * Prozesses, die Platzhalter `{name}` durch `werte` ersetzt. Fehlt der Text in der Sprache,
 * wirft der Helfer — nie still die andere Sprache; ebenso bei einem fehlenden Wert.
 */
export function text(tabelle, schluessel, werte = {}) {
  const s = prozessSprache();
  const vorlage = Object.hasOwn(tabelle?.[s] ?? {}, schluessel) ? tabelle[s][schluessel] : undefined;
  if (typeof vorlage !== "string") throw new Error(`namen: kein Text "${schluessel}" in der Sprache ${s}`);
  return vorlage.replaceAll(PLATZHALTER, (_, name) => {
    if (!Object.hasOwn(werte, name)) throw new Error(`namen: Text "${schluessel}" ohne Wert fuer {${name}}`);
    return String(werte[name]);
  });
}

const platzhalterVon = (vorlage) => [...new Set([...vorlage.matchAll(PLATZHALTER)].map((m) => m[1]))].sort((a, b) => a.localeCompare(b));

/**
 * Die Befunde einer Texttabelle: je Sprache dieselben Schluessel, jeder Wert ein Text, je
 * Schluessel dieselben Platzhalter. Leer, wenn alles passt.
 */
export function pruefeParitaet(tabelle) {
  const befunde = [];
  for (const s of SPRACHEN) {
    if (typeof tabelle?.[s] !== "object" || tabelle[s] === null) befunde.push(`Sprache ${s} fehlt`);
  }
  if (befunde.length > 0) return befunde;
  const schluessel = [...new Set(SPRACHEN.flatMap((s) => Object.keys(tabelle[s])))].sort((a, b) => a.localeCompare(b));
  for (const k of schluessel) {
    const fehlt = SPRACHEN.filter((s) => !Object.hasOwn(tabelle[s], k));
    if (fehlt.length > 0) {
      befunde.push(`"${k}" fehlt in ${fehlt.join(", ")}`);
      continue;
    }
    const keinText = SPRACHEN.filter((s) => typeof tabelle[s][k] !== "string");
    if (keinText.length > 0) {
      befunde.push(`"${k}" ist in ${keinText.join(", ")} kein Text`);
      continue;
    }
    const je = SPRACHEN.map((s) => platzhalterVon(tabelle[s][k]));
    if (je.some((p) => p.join() !== je[0].join())) {
      const liste = SPRACHEN.map((s, i) => s + " {" + je[i].join("}, {") + "}").join(" / ");
      befunde.push(`"${k}" hat abweichende Platzhalter: ${liste}`);
    }
  }
  return befunde;
}

// --- Altnamen (Plan #1548 E5, E7, E8) -------------------------------------------------

/**
 * Die getippten Auswahlwerte, die ein Verhalten des Kits waehlen (Issue #1555, Plan #1548 E5),
 * je englischer Option interner Schluessel -> englischer Wert: `--art`, `issue run-state
 * --state` und `issue-review roles --stage`. Die internen Schluessel (ARTEN, STAND_ZUSTAENDE,
 * REVIEW_STUFEN, der Config-Schluessel `reviewStufen.fachlich`) bleiben; abgebildet wird am
 * Einstieg. Getippt wird allein der englische Wert.
 */
export const EINGABEWERTE = Object.freeze({
  art: Object.freeze({ fachlich: "requirement", idee: "idea", mensch: "human", plan: "plan", task: "task", stapel: "intake" }),
  state: Object.freeze({ laeuft: "running", abgebrochen: "aborted", wartet: "waiting", fertig: "done" }),
  stage: Object.freeze({ fachlich: "requirement", plan: "plan", issue: "issue" }),
});

// Interne Schluessel, die nach Version 5 dazukamen und nie getippt wurden: Sie haben keinen
// frueheren deutschen Namen (die Karte eines Stapels, Issue #3629).
const OHNE_ALTNAMEN = Object.freeze({ art: new Set(["stapel"]) });

/** Die Paare einer Ebene, deren beide Namen sich unterscheiden und die einmal getippt wurden. */
const nurAbweichende = (ebene, option) => Object.freeze(Object.fromEntries(Object.entries(ebene)
  .filter(([de, en]) => de !== en && !OHNE_ALTNAMEN[option]?.has(de))));

/**
 * Die frueheren deutschen Namen der Achsen, Befehle, Optionen und Auswahlwerte von
 * kit/board.mjs, je Eintrag deutsch -> englisch (Issue #1557, Plan #1548). Seit Version 5
 * nimmt board.mjs nur die englischen an; diese Tabelle dient allein der Meldung, die einen
 * deutschen Namen abweist und den englischen nennt — zum Ausfuehren wird sie nie benutzt
 * (PO-Antwort 2, Kriterium 1). Die Befehle stehen je englischer Achse, die Werte je
 * englischer Option.
 */
export const ALTNAMEN = Object.freeze({
  achsen: Object.freeze({ kontext: "context", sitzung: "session" }),
  befehle: Object.freeze({
    issue: Object.freeze({ melden: "report", stand: "run-state", auftrag: "brief", ursprung: "origin",
      "check-geschuetzt": "check-protected", vorgeschichte: "history", fragen: "questions" }),
    code: Object.freeze({ schutz: "protection" }),
    "issue-review": Object.freeze({ pruefauftrag: "review-brief", arten: "kinds" }),
    nightrun: Object.freeze({ melden: "report" }),
    session: Object.freeze({ melden: "report" }),
    hook: Object.freeze({ "bash-pruefen": "bash-check" }),
  }),
  // Die Aktionen von `code protection`.
  schutz: Object.freeze({ einrichten: "setup", aussetzen: "suspend", wiederherstellen: "restore",
    nachpruefen: "verify" }),
  optionen: Object.freeze({ teil: "part", zustand: "state", spalte: "column", pfad: "path", zweig: "branch",
    "nur-pfad": "path-only", stufe: "stage", rolle: "role", datei: "file", "material-datei": "material-file",
    auftrag: "brief", ausgabe: "output", protokoll: "transcript", begriffe: "terms", dateien: "files",
    ohne: "without", vergleich: "compare", "ohne-commit": "without-commit" }),
  werte: Object.freeze(Object.fromEntries(Object.entries(EINGABEWERTE).map(([option, ebene]) => [option, nurAbweichende(ebene, option)]))),
});

const ALTNAMEN_TEXTE = Object.freeze({
  de: { altname: "unbekannt: '{name}' — englischer Name: '{englisch}'" },
  en: { altname: "unknown: '{name}' — English name: '{englisch}'" },
});

/**
 * Die Meldung zu einem frueheren deutschen Namen in der Projektsprache, etwa
 * "unbekannt: 'melden' — englischer Name: 'report'"; `null`, wenn `name` kein Altname ist.
 * `art` ist `achse`, `befehl` (mit der englischen Achse als `bereich`), `schutz`, `option`
 * (Name ohne `--`, die Meldung nennt ihn mit) oder `wert` (mit der englischen Option als
 * `bereich`).
 */
export function altnameHinweis(art, name, bereich) {
  const ebene = {
    achse: ALTNAMEN.achsen,
    befehl: ALTNAMEN.befehle[bereich],
    schutz: ALTNAMEN.schutz,
    option: ALTNAMEN.optionen,
    wert: ALTNAMEN.werte[bereich],
  }[art];
  if (!ebene || typeof name !== "string" || !Object.hasOwn(ebene, name)) return null;
  const vorn = art === "option" ? "--" : "";
  return text(ALTNAMEN_TEXTE, "altname", { name: vorn + name, englisch: vorn + ebene[name] });
}

/**
 * Der interne Schluessel zum getippten Wert der englischen Option `option` (`art`, `state`,
 * `stage`): ein englischer Wert wird abgebildet, `true` und ein fehlender Wert bleiben, jeder
 * andere — auch der interne Schluessel selbst, wo er nicht der englische Wert ist — ergibt
 * `null` (Issue #1557). Eine Option ohne Auswahlwerte laesst den Wert, wie er ist.
 */
export function internerWert(option, wert) {
  const ebene = Object.hasOwn(EINGABEWERTE, option) ? EINGABEWERTE[option] : null;
  if (ebene === null || typeof wert !== "string") return wert;
  return Object.keys(ebene).find((intern) => ebene[intern] === wert) ?? null;
}
