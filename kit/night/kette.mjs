// SPDX-License-Identifier: MIT
/**
 * night/kette.mjs — die Kette (Issue #1232, Plan #1199, E17): Auswahl und Ausschluss
 * der Auftraege, die Stufen plan, review, pakete und abdeckung, die Stufe umsetzung unter
 * Variante B, das vorhandene Ergebnis einer Stufe, die freigegebenen Uebergaenge, das
 * Beanspruchen der Wurzeln und der Lauf der Kette.
 *
 * Ein Teil von kit/night.mjs. Der Einstieg laedt ihn erst nach der Auskunft ueber
 * --version und --help und exportiert seine Namen unveraendert weiter. Dieser Teil
 * importiert nur aus Teilen unter kit/night/ und kit/board/, nie aus dem Einstieg:
 * Der Einstieg laedt die Teile, ein Rueckimport waere ein Zyklus.
 *
 * Mitgezogen, weil die Kette ihr Hauptaufrufer ist: die Stopp-Fragen und die Herkunft
 * erzeugter Dokumente, das Erfolgssignal der Erzeugung, die belegte Wurzel
 * (`wurzelBelegt`), das Kennzeichen `review:fertig`, was im Abschnitt des Berichts des Laufs
 * allein die Kette ruft, die Budgets der Kette samt ihrer Protokollzeile und das
 * Beanspruchen. Prueflauf und Probelauf nehmen sie von hier. Die Bausteine des Prueflaufs,
 * die im Abschnitt der Kette standen, stehen seit Issue #1234 im Teil kit/night/tag.mjs.
 *
 * Den Abschluss des Laufs (`laufAbschliessen`) und den Reviewer-Vorflug (`fuehreVorflug`)
 * ruft die Kette, ohne sie zu importieren: Beide stehen im Einstieg, und ein Import waere ein
 * Zyklus. Der Einstieg bindet sie ueber `ketteAnbinden` an (Plan #1199, E16).
 *
 * Bewusst ohne eigene KIT_VERSION (Plan #1199, E19): Die Teile kommen im selben
 * Verzeichnis-Blob wie der Einstieg und werden nie einzeln verteilt.
 *
 * QUELLE DER WAHRHEIT: Diese Datei wird im Kit-Repo (claude-workflow-kit) gepflegt.
 * Aenderungen ausschliesslich hier vornehmen, danach `node tools/sync-blobs.mjs`.
 */

import { existsSync, readFileSync, writeFileSync, rmSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { tmpdir } from "node:os";
import { createHash } from "node:crypto";

import { ZUSTAND, NACHBAR_DIR, log, board, boardHerkunft, boardRoh, einheitAnlegen, einheitErgaenzen, gitClean, gitReste,
  laufMelden, resteText, schreibeErgebnisstand, schrittBeginnen, schrittEnden, vergleicheText,
  prueferVorgaengeBuchen, vermerkeOhneArbeit, vorgangAbschliessen } from "./grundlagen.mjs";
import { ABBRUCH_BUDGET_MS, LAUF_KONTEXT, LAUF_ORDNER, RECHNER, abgeben, laufIdAus, exitText, journalLesen, laufAnhalten,
  anhaltenLaeuft, laufLebt, laufPositionSetzen, menschenschrittGemeldetIn, menschenschrittMeldung, pulsZustandSetzen,
  standSetzen } from "./laufstand.mjs";
import { UMSETZUNG_WARTEN_MS, VORBEREITUNG_DATEI, abschlussDesLaufs, aufMenschenschrittWarten, aufUmsetzungWarten, befundeZurueckUndVorschlagen, buildDienstPunkt,
  kartenpruefungAktiv, kartenpruefungStarten, kitStandAbgeben, kitStandInBaum, uebertragungNachPaket, uebertragungStarten,
  prozessLaeuft, pruefzweigDesLaufs, reparaturRundenLesen, reparaturRundenSetzen, umsetzungLockNehmen, vorbereitungErgaenzen,
  trackerImWorktreeUmleiten, vorbereitungImBuildDienst, vorbereitungLaeuftAufheben, vorbereitungLaeuftSetzen, worktreeAnlegen,
  worktreeEntfernen, worktreesAufraeumen } from "./kitstand.mjs";
import { ABSCHNITTS_ENDE, ENTSCHEIDUNGEN_NAME, ENTSCHEIDUNGEN_UEBERSCHRIFT, OFFENE_FRAGEN_NAME, OFFENE_FRAGEN_UEBERSCHRIFT,
  PO_FRAGEN_NAME, PO_FRAGEN_UEBERSCHRIFT, abschnittLesen, fenceLauf, leseKarte, wartetAufPush } from "./abhaengigkeiten.mjs";
import { flatten, kennzahlenAddieren, ketteBudgetDefaults, kostenAddieren, KETTE_BUDGET_DEFAULTS, ladeKetteBudget,
  ladeKetteUebergaenge, ladePruefLaufBudget, leseErgebnisText, leseKennzahlen, neueKommentare, runSession,
  KETTE_ZIELE, PLANREVIEW_LABELS, pruefreihenVon, SESSION_ABHAENGIGKEITEN, varianteVon, zielVon, zielLabelName,
  istZielLabel, kennzeichenName, kennzeichenNamen, kitLabel, LOKALER_KOMMENTARKOPF } from "./session.mjs";
import { berichtFuerKette, berichtSchreiben, hatFachplanReviewMarker, hatPlanReviewMarker, kommentareVon, planReviewWert,
  amMenschenschritt, menschenschrittOffen, pruefBericht, vorbereitungsBericht, wartendeMenschenschritte } from "./bericht.mjs";
import { GRUND_WARTEND, KLAEREN_LABEL, WARTEND_ANKER, geschuetztAmBoardVermerken, getrenntUmsetzen, getrenntVerfuegbar, hatKlaerenLabel,
  laufeRunde, laufMeldung, pruefeIssueGates, rundenMerker, traegtLabel, vermerkBauen, gateVermerk, wartendVermerk, wartendeSession,
  eintraegeDerKarte, planEntscheidungenMelden, sammelmeldungAmLaufende } from "./wartend.mjs";
import { sichernNachPaket } from "./sicherung.mjs";
import { integrationAusVorbereitung, integrationFahren, kartenpruefungStattText, menschKarte, uebertragungStattText,
  vorbereitungProText, vorbereitungStattText } from "./integration.mjs";

import { haltFormFehler, haltFragenLesen, haltMeldungBauen, meldungBauen } from "../board/meldung.mjs";
import { paketGroesseMarke } from "../board/geschuetzt.mjs";

// Die Texte an den Menschen liegen unter kit/texte/night-kette.mjs (Issue #1525).
import { TEXTE } from "../texte/night-kette.mjs";

export { TEXTE };

// Das Register aus dem Board-Teil, abgefangen: Fehlt board/namen.mjs neben night.mjs, bleiben
// die Texte deutsch, und die Marker sind nicht lesbar (unten bei `markerWerte`).
const namen = await import(pathToFileURL(join(NACHBAR_DIR, "board", "namen.mjs")).href).catch(() => null);
// Der Leser fuer den Abschnitt Szenarien, ebenso abgefangen (Plan #1588 A7, Issue #1593): Fehlt
// board/szenarien.mjs, prueft die Kette keine Szenarien und nennt keinen Stichtag.
const szenarien = await import(pathToFileURL(join(NACHBAR_DIR, "board", "szenarien.mjs")).href).catch(() => null);
// Der Leser der Wartezeile `Wartet auf Ereignis:`, ebenso abgefangen (Plan #1624 E5, E6, Issue
// #1663): Fehlt board/ereignis.mjs, haelt das Warten keine Kette an.
const ereignis = await import(pathToFileURL(join(NACHBAR_DIR, "board", "ereignis.mjs")).href).catch(() => null);

function t(schluessel, werte = {}) {
  if (namen) return namen.text(TEXTE, schluessel, werte);
  return TEXTE.de[schluessel].replaceAll(/\{([A-Za-z_]\w*)\}/g, (_, name) => String(werte[name]));
}

/** Der Text zu `schluessel` in der Sprache `sprache`, fuer die Leser, die beide Sprachen erkennen. */
const textIn = (sprache, schluessel, werte = {}) => TEXTE[sprache][schluessel]
  .replaceAll(/\{([A-Za-z_]\w*)\}/g, (_, name) => String(werte[name]));

/** Ein Name aus dem Register in der Sprache des Prozesses; ohne Register der deutsche. */
const nameDerSprache = (art, sache, deutsch) => (namen ? namen[art](sache, namen.prozessSprache()) : deutsch);

/**
 * Ein Titel-Praefix, wie der Lauf es nennt: englisch, in jedem Projekt (Issue #1553, Plan
 * #1548 E2). `rueckfall` gilt ohne Register und ist selbst der englische Name.
 */
const kitPraefix = (art, rueckfall) => (namen ? namen.praefix(art) : rueckfall);

// Die Praefixe kommen aus dem Board-Teil dokumente (Issue #1218). Abgefangen wie im Einstieg:
// Fehlt der Teil, wirft jede Funktion erst, wenn jemand sie braucht — ein stilles `false`
// liesse ein Plandokument als Arbeitspaket durch. Der Pfad ist nicht literal, deshalb nennt
// die Gruppe dieses Teils den Bereich board-dokumente von Hand (E3).
const praefixFehlt = (was) => () => {
  throw new Error(t("praefixFehlt", { pfad: join(NACHBAR_DIR, "board"), praefix: was }));
};
const {
  istFachlich: isFachlich,
  istPlan: isPlan,
  istIdee: isIdee,
  istMensch: isMensch,
  istStapel: isStapel,
} = await import(pathToFileURL(join(NACHBAR_DIR, "board", "dokumente.mjs")).href).catch(() => ({
  istFachlich: praefixFehlt("[Requirement]"),
  istPlan: praefixFehlt("[Plan]"),
  istIdee: praefixFehlt("[Idea]"),
  istMensch: praefixFehlt("[Human]"),
  istStapel: praefixFehlt("[Intake]"),
}));

// Die Marker in Body und Kommentaren kommen aus dem Register im Board-Teil und gelten unter
// beiden Namen (Issue #1443, Plan #1420 E15). Fehlt es, wirft der Ersatz beim ersten Lesen.
const namenFehlt = () => {
  throw new Error(t("namenFehlt", { pfad: join(NACHBAR_DIR, "board") }));
};
const { erkenneMarker, markerWerte } = namen ?? { erkenneMarker: namenFehlt, markerWerte: namenFehlt };

// --- Anbindung an den Einstieg (Plan #1199, E16) ---

// Abschluss des Laufs und Reviewer-Vorflug stehen im Einstieg; ein Teil, der allein geladen
// ist, hat keinen.
const anbindung = {
  laufAbschliessen: () => {
    throw new Error(t("nichtAngebunden", { haken: "laufAbschliessen" }));
  },
  fuehreVorflug: async () => {
    throw new Error(t("nichtAngebunden", { haken: "fuehreVorflug" }));
  },
};

/** Setzt die Haken aus `anbindung`; nicht genannte behalten ihren Wert. */
export function ketteAnbinden(haken) {
  for (const [name, fn] of Object.entries(haken)) {
    if (!Object.hasOwn(anbindung, name)) throw new Error(t("hakenUnbekannt", { name }));
    anbindung[name] = fn;
  }
}

// --- Die Abhaengigkeiten des Kettenlaufs (Issue #1233, Plan #1199, E6) ---

/**
 * Was der Lauf der Kette von aussen braucht, jeweils mit der echten Implementierung als
 * Vorgabe: `spawn` startet die Session einer Stufe und `spawnSync` fragt danach ihre
 * Prozessgruppe ab (beide gehen an `runSession`), `jetzt` und `schlaf` sind Uhr und Warten
 * (Budgets der Stufen, Bestaetigungsfrist des Beanspruchens), `schlafen` das asynchrone
 * Warten auf Umsetzungssperre und Vorbereitung, `board` und `boardRoh` die
 * Aufrufe des Board-Werkzeugs, `gitClean` und `gitReste` der Blick auf die Hauptkopie vor
 * der Umsetzung, `beenden` das Ende des Prozesses, `integration` der Integrationslauf am Ende der
 * Stufe umsetzung (Issue #1985), `runde` die Runde eines Pakets in `umsetzePaket` (Issue #2138),
 * `kreislauf` die Uebergabe der Reparaturschleife an den Kreislauf der Pruefung je Karte (Issue #2153),
 * `kartenpruefung` der Start der Pruefung je Karte nach den Paketen einer Kette in Pro (Issue #2155),
 * `abschluss` die Wahl, wie die Stufe umsetzung endet (`abschlussDesLaufs`, Issue #2155),
 * `getrennt` die Frage, ob die Stufe umsetzung ueber den gemeinsamen Kern baut, und `kern` dieser
 * Kern (`getrenntUmsetzen`, Issue #2556), `melden` die Laufmeldung an den Leitstand nach der Meldung
 * der Menschenschritte (`laufMelden`, Issue #3335).
 *
 * `laufeKette` nimmt sie als Parameter, nach dem Muster von `ToolboxIssueTracker({ jetzt,
 * schlaf, zufall })`: Ein Test im selben Prozess setzt Attrappen ein, der Runner ruft ohne.
 * Die Teile, die die Kette ruft (Laufstand, Worktree, Bericht), haben ihre eigenen.
 */
export const KETTE_ABHAENGIGKEITEN = Object.freeze({
  spawn: SESSION_ABHAENGIGKEITEN.spawn,
  spawnSync: SESSION_ABHAENGIGKEITEN.spawnSync,
  jetzt: () => new Date(),
  schlaf: (ms) => { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); },
  // Das Warten ueber Minuten (Plan #1243, E8): asynchron, damit Puls-Takt, Abbruch-Handler
  // und Laufmeldung waehrenddessen weiterlaufen. `schlaf` bleibt der Bestaetigungsfrist.
  schlafen: (ms) => new Promise((r) => setTimeout(r, ms)),
  board,
  boardRoh,
  gitClean,
  gitReste,
  beenden: (code) => process.exit(code),
  integration: integrationFahren,
  runde: laufeRunde,
  kreislauf: kreislaufAbgeben,
  kartenpruefung: kartenpruefungStarten,
  uebertragung: uebertragungStarten,
  abschluss: abschlussDesLaufs,
  getrennt: getrenntVerfuegbar,
  kern: getrenntUmsetzen,
  melden: () => laufMelden(),
});

// Die Abhaengigkeiten des laufenden Laufs; `laufeKette` setzt sie fuer seine Dauer. Modul-
// Zustand wie `anbindung`, weil die Stufen sie brauchen, ohne dass jede Funktion sie
// durchreicht. Ausserhalb eines Laufs gelten die Vorgaben.
const abh = { ...KETTE_ABHAENGIGKEITEN };

/**
 * Setzt Abhaengigkeiten des Teils ausserhalb eines Kettenlaufs ein; nicht genannte behalten
 * ihren Wert, ohne Argument gelten wieder alle Vorgaben. Nur fuer Tests: Der Prueflauf am Tag
 * (kit/night/tag.mjs) ruft Beanspruchen, belegte Wurzel und Wartend-Vermerk von hier, und sein
 * Test im selben Prozess braucht dafuer dieselben Attrappen (Issue #1234, E6).
 */
export function ketteAbhaengigkeiten(neu) {
  if (neu === undefined) {
    Object.assign(abh, KETTE_ABHAENGIGKEITEN);
    return;
  }
  for (const [name, fn] of Object.entries(neu)) {
    if (!Object.hasOwn(KETTE_ABHAENGIGKEITEN, name)) throw new Error(t("abhaengigkeitUnbekannt", { name }));
    abh[name] = fn;
  }
}

// --- Die Budgets der Kette ---

// Geladen in vorbereiten() des Einstiegs ueber ketteBudgetSetzen() — Modul-Zustand wie
// `config`, weil ART_LABEL und die Stufen sie brauchen, ohne dass jede Funktion sie
// durchreicht.
let KETTE_BUDGET = null;
// Die Budget-Felder, die aus den Defaults stammen (Issue #659) — geladen zusammen mit
// KETTE_BUDGET, gezeigt im Protokoll und am Lauf-Kopf.
let KETTE_BUDGET_AUS_DEFAULT = [];
// Die freigegebenen Uebergaenge der Kette (Issue #1087), geladen zusammen mit KETTE_BUDGET.
let KETTE_UEBERGAENGE = null;

/**
 * Laedt Budgets und Uebergaenge der Kette aus der Config. Eine kaputte Zahl wirft; der
 * Einstieg macht daraus den Config-Fehler, mit dem der Lauf gar nicht erst beginnt.
 * `budget` und `uebergaenge` reichen einem Test feste Werte am Leser vorbei (Plan #2593, E13).
 */
export function ketteBudgetSetzen(config, { budget, uebergaenge } = {}) {
  KETTE_BUDGET = ladeKetteBudget(config, budget);
  KETTE_UEBERGAENGE = ladeKetteUebergaenge(config, uebergaenge);
  KETTE_BUDGET_AUS_DEFAULT = ketteBudgetDefaults(config);
}

/** Die geladenen Budgets der Kette und die Felder daraus, die aus den Defaults stammen. */
export function ketteBudgetStand() {
  return { budget: KETTE_BUDGET, ausDefault: KETTE_BUDGET_AUS_DEFAULT };
}

// Was die Protokollzeile je Lauf-Art ueber ihren Config-Block sagen muss. Getrennt von der
// Zeile selbst, weil nur diese drei Angaben sich unterscheiden — der Satzbau nicht. Eine
// Funktion, damit der Name in der Sprache des Prozesses steht.
const ketteBudgetText = () => ({ name: t("budgetName"), block: "night.kette", defaults: KETTE_BUDGET_DEFAULTS });

/**
 * Die Protokollzeile zu den Budgets aus den Defaults (Issue #659), `null` ohne solche.
 * Setzt der Block kein einziges Feld, sagt die Zeile das dazu: Ob er fehlt oder leer ist,
 * macht fuer den Leser keinen Unterschied — beide Male gilt kein eigener Wert.
 *
 * `text` nennt den Lauf und seinen Block (Issue #909): Kette und Prueflauf bilden dieselbe
 * Zeile, und zwei Fassungen desselben Satzes liefen bei der ersten Aenderung auseinander.
 */
export function budgetDefaultsZeile(budget, ausDefault, text = ketteBudgetText()) {
  if (ausDefault.length === 0) return null;
  const werte = ausDefault.map((feld) => `${feld}=${budget[feld]}`).join(", ");
  const ganz = ausDefault.length === Object.keys(text.defaults).length ? t("budgetBlockLeer", { block: text.block }) : "";
  return t("budgetDefaults", { name: text.name, werte, ganz });
}

// --- Wurzel belegt (Plan #1113, E5, E6) ---
//
// Was aus dem Laufstand-Text liest, ob ein anderer Runner eine fachliche Wurzel haelt. Der
// Laufstand selbst steht in kit/night/laufstand.mjs (Issue #1225).

/** Reserve auf die Gesamtzeit-Obergrenze, bevor ein fremder Laufstand als verwaist gilt (E5). */
const WURZEL_RESERVE_MS = 15 * 60_000;

/**
 * Die Gesamtzeit-Obergrenze einer Karte in Millisekunden (E5): die Summe der Kettenstufen
 * oder das Budget des Prueflaufs. Der Laufstand nennt seine Laufart nicht; darum gilt die
 * groessere — ein lebender Lauf darf nie als tot gelten, ein toter wartet nur laenger.
 */
function wurzelObergrenzeMs({ kette, pruefLauf }) {
  const ketteMin = kette.planMin + kette.paketeMin + kette.reviewMin + kette.abdeckungMin + kette.umsetzungMin;
  return Math.max(ketteMin, pruefLauf.pruefungMin) * 60_000;
}

/** Ist der Kommentar ein Laufstand, unter beiden Namen des Ankers (Issue #1443)? */
const istLaufstandKommentar = (kommentar) => erkenneMarker(kommentar) === "laufstand";

/** Der erste Rest hinter dem Marker `sache`, auf den `ausdruck` passt: sein erster Capture, sonst undefined. */
const markerCapture = (text, sache, ausdruck) => markerWerte(text, sache, { eingerueckt: false }).map((rest) => ausdruck.exec(rest)?.[1]).find(Boolean);

/** Lauf-ID, Stand und Position aus einem Laufstand-Text (#1186) — `null` ohne Lauf-ID. Marker unter beiden Namen (#1443). */
export function laufstandKopf(text) {
  const t = String(text ?? "");
  const einWort = /^[^\S\n]*(\S+)[^\S\n]*$/;
  const laufId = markerCapture(t, "laufId", einWort);
  if (!laufId) return null;
  const [host, pid] = laufId.split("/");
  const stand = Date.parse(markerCapture(t, "stand", einWort) ?? "");
  const k = Number(markerCapture(t, "position", /^[^\S\n]*(\d+)[^\S\n]+von[^\S\n]+\d+[^\S\n]*$/));
  return { laufId, host, pid: Number(pid), stand, k: k > 0 ? k : 1 };
}

/**
 * Haelt ein lebender Runner die fachliche Wurzel `F` (Plan #1113, E5, E6)? Rein bis auf die
 * Prozess-Probe auf demselben Rechner.
 *
 * Gewertet werden F selbst und jeder Plan (`isPlan`) mit `Fachliche Quelle:` F; ein Plan ohne
 * Anforderung ist seine eigene Wurzel F und belegt sie als F selbst (Plan #1645, E1). Arbeitspakete
 * tragen dieselbe Zeile, ihre Konkurrenz regelt aber die Umsetzungssperre. `staende` ordnet
 * Kartennummern ihren Laufstand `{ zustand, text }` zu (Map oder Objekt). Nur `laeuft` mit
 * Lauf-ID belegt; lebend heisst auf demselben Rechner (`host` wie in der Lauf-ID) ein
 * laufender Prozess, von einem anderen Rechner aus ein `Stand:`, der juenger ist als Position
 * mal Gesamtzeit-Obergrenze plus Reserve — Karte k kommt fruehestens nach k−1 Budgets dran.
 *
 * Rueckgabe `{ karte, laufId }` des ersten lebenden Halters, sonst `null`.
 */
export function wurzelBelegt(F, issues, staende, jetzt, host, { budgets = { kette: ladeKetteBudget({}), pruefLauf: ladePruefLaufBudget({}) } } = {}) {
  const wurzel = String(F);
  const standVon = (id) => (staende instanceof Map ? staende.get(id) : staende?.[id]);
  const obergrenzeMs = wurzelObergrenzeMs(budgets);
  const karten = (issues || [])
    .filter((i) => String(i?.id) === wurzel || (isPlan(i?.title ?? "") && fachlicheQuelleVon(i?.body || "") === wurzel))
    .map((i) => String(i.id));
  for (const karte of karten) {
    const stand = standVon(karte);
    if (stand?.zustand !== "laeuft") continue;
    const kopf = laufstandKopf(stand.text);
    if (!kopf) continue;
    const lebt = kopf.host === host
      ? Number.isInteger(kopf.pid) && kopf.pid > 0 && prozessLaeuft(kopf.pid)
      : Number.isFinite(kopf.stand) && jetzt.getTime() - kopf.stand < kopf.k * obergrenzeMs + WURZEL_RESERVE_MS;
    if (lebt) return { karte, laufId: kopf.laufId };
  }
  return null;
}


// --- Die Pruefung vor der Kette (Fachplan #702, Plan #716) ---


/**
 * Die Spur einer gelaufenen Pruefung, die die Kette voraussetzt (Fachplan #702,
 * Plan #716, E2).
 *
 * Der Name ist eine feste Konstante und kommt bewusst NICHT aus der Config: Die Regel
 * soll in jedem Projekt ohne Einstellung gelten, und ein Config-Feld waere ueber einen
 * leeren Wert genau die Abschaltung, die es nicht geben soll. `/issue-review` setzt das
 * Label; die Kette liest es nur.
 */
export const REVIEW_FERTIG_LABEL = "review:fertig";

/** Der Name, unter dem der Lauf `review:fertig` nennt: `review:done`, in jedem Projekt (Issue #1553). */
export const reviewFertigLabelName = () => kitLabel("reviewFertig", "review:done");

// Erkannt unter jedem Namen des Labels, auch `review:done` (Issue #1424, Plan #1420 E8).
export function hatReviewFertigLabel(issue) {
  return traegtLabel(issue?.labels, "reviewFertig");
}

/**
 * Das feste Praefix jedes Grundes „Pruefung fehlt" (Plan #716).
 *
 * Fest, weil der ganze Grundtext je Karte verschieden ist — er nennt ihre Nummer. Wer
 * die Faelle wiedererkennen will (der Kommentar an der abgelehnten Anforderung), prueft
 * auf dieses Praefix und nicht auf den ganzen Text.
 */
const ungeprueftPraefix = (label) => t("ungeprueftPraefix", { label });
// Die deutsche Fassung, unabhaengig von der Sprache des Prozesses, mit dem Labelnamen, den der
// Lauf nennt (Issue #1553). Den alten Grund mit `review:fertig` erkennt `istUngeprueftGrund`.
export const UNGEPRUEFT_PRAEFIX = textIn("de", "ungeprueftPraefix", { label: reviewFertigLabelName() });

/**
 * Ob ein Grund der Grund „Pruefung fehlt" ist — in jeder Sprache und unter dem Labelnamen
 * jeder Sprache: Der Grund steht in der Projektsprache und nennt deren Labelnamen (Issue
 * #1429, #1491), erkannt wird er immer.
 */
export function istUngeprueftGrund(grund) {
  const g = String(grund);
  const labels = [REVIEW_FERTIG_LABEL, reviewFertigLabelName()];
  return Object.keys(TEXTE).some((sprache) => labels.some((label) => g.startsWith(textIn(sprache, "ungeprueftPraefix", { label }))));
}

/**
 * Grund und naechster Schritt fuer eine Karte ohne `review:fertig` — getrennt geliefert.
 *
 * Das Kettenlabel kommt als Argument aus `night.kette.label` und wird nicht fest
 * geschrieben: Der Bestand nennt es ueberall dynamisch, und in einem Projekt mit anderem
 * Label waere `kit:night` im Text schlicht falsch (Plan #716, E8).
 */
export function pruefungFehltGrund(id, kettenLabel) {
  const label = reviewFertigLabelName();
  const praefix = ungeprueftPraefix(label);
  const schritt = t("pruefungFehltSchritt", { id, label, kettenLabel });
  return { praefix, schritt, text: t("pruefungFehlt", { praefix, schritt }) };
}

/**
 * Der Anker des Kommentars an der wegen fehlender Pruefung abgelehnten Anforderung
 * (Fachplan #702, Kriterium 4; Plan #716, E3).
 *
 * Er steht als erste Zeile des Kommentars und traegt keinen Laufstempel: Genau daran
 * erkennt der naechste Lauf, dass der Hinweis schon dasteht, und schreibt keinen
 * zweiten. Ein Label als Merker verlangte ein weiteres Kennzeichen am Board, eine
 * lokale Datei ueberlebte den Worktree nicht.
 *
 * Aehnlich, aber nicht dasselbe wie der Kommentar `Kette nicht gestartet` bei
 * gescheitertem Reviewer-Vorflug: Der eine sagt, die Pruefung der Anforderung fehlt,
 * der andere, die Reviewer waren nicht erreichbar.
 */
export const KETTE_UNGEPRUEFT_ANKER = "## Kette nicht gestartet: Pruefung fehlt";

/**
 * Das feste Praefix jedes Grundes einer unpassenden Ziel- oder Pruefer-Einstellung (Plan
 * #1243, A9; Issue #1244) — wie `UNGEPRUEFT_PRAEFIX` erkennt `uebersprungeneVerbuchen`
 * daran die Karten, die einen Hinweis bekommen.
 */
export const ZIEL_UNPASSEND_PRAEFIX = textIn("de", "zielUnpassendPraefix");

/** Ob ein Grund der einer unpassenden Einstellung ist, in jeder Sprache (Issue #1491). */
export function istZielUnpassendGrund(grund) {
  return Object.keys(TEXTE).some((sprache) => String(grund).startsWith(textIn(sprache, "zielUnpassendPraefix")));
}

/** Der Anker des einmaligen Hinweises an einer solchen Karte, gebaut wie `KETTE_UNGEPRUEFT_ANKER`. */
export const KETTE_ZIEL_ANKER = "## Kette nicht gestartet: unpassende Einstellung";


// --- Stopp-Fragen und Herkunft erzeugter Dokumente ---

// Die vorgeschriebene Form eines Plandokuments ohne offene Punkte (Regel P6): erste
// nichtleere Zeile des Abschnitts, ein Zusatz dahinter ist der Regelfall.
const KEINE_STOPP_FRAGEN = "- Keine.";
// Wie viel von einer offenen Frage in den Grund wandert. Kurz genug fuer eine Log-Zeile,
// lang genug, um die Frage wiederzuerkennen.
const STOPP_FRAGE_ZITAT = 120;

/**
 * Die Stopp-Fragen-Pruefung eines Plandokuments (Issue #519) — `null`, wenn keine offen ist.
 *
 * Sie ersetzt die am 28. August gestrichene Regel P8 (Begruendung: Plan #513, A5); P8
 * selbst wird nicht wiederbelebt.
 *
 * Ein FEHLENDER Abschnitt ist ein Ausschluss, keine Erlaubnis: Das `parseDeps`-Muster
 * liefert bei fehlender Ueberschrift eine leere Liste, und "keine Zeile, also keine offene
 * Frage" liesse ausgerechnet einen Plan ohne den Pflichtabschnitt durch.
 */
export function stoppFragenGrund(body) {
  const abschnitt = abschnittLesen(body, OFFENE_FRAGEN_UEBERSCHRIFT);
  const name = nameDerSprache("ueberschriftName", "offeneFragen", OFFENE_FRAGEN_NAME);
  if (abschnitt === null) return t("stoppAbschnittFehlt", { name });
  // Nur Zeilen ausserhalb eines Fence: Ein Plan, der die Regelform als Beispiel zeigt,
  // haette sich sonst mit seinem eigenen Codeblock freigegeben.
  const erste = abschnitt.zeilen.find((z, i) => abschnitt.ausserhalb[i] && z.trim() !== "");
  if (erste === undefined) return t("stoppAbschnittLeer", { name });
  if (erste.trim().startsWith(KEINE_STOPP_FRAGEN)) return null;
  return t("stoppFrageOffen", { frage: flatten(erste, STOPP_FRAGE_ZITAT) });
}

// Wie eine fachliche Anforderung sagt, dass keine Frage mehr offen ist: die erste
// nichtleere Zeile beginnt mit "Keine" — ein fuehrender Listenstrich davor und ein
// beliebiger Zusatz dahinter sind erlaubt. Bewusst laxer als `KEINE_STOPP_FRAGEN`:
// `/fachplan` schreibt keine Listenform vor, und die vorhandenen Anforderungen tragen
// dort Fliesstext ("Keine. Die vier Fragen hat der PO entschieden …").
const KEINE_PO_FRAGEN = /^(?:[-*+]\s+)?Keine/;

/**
 * Traegt eine fachliche Anforderung offene Fragen an den PO (Issue #916)? — `null`, wenn
 * nicht.
 *
 * Eigene Funktion neben `stoppFragenGrund` und mit eigener Ueberschrift-Konstante: Die
 * beiden Faelle unterscheiden sich in Ueberschrift, erlaubter Schreibweise und Wirkung
 * (Halt mitten in der Kette gegen Ausschluss vor dem Start). Ein gemeinsamer Parameter
 * verbaende zwei Regeln, die getrennt wandern koennen.
 *
 * Ein FEHLENDER Abschnitt laeuft, anders als beim Plandokument: Ob eine fachliche
 * Anforderung ihren Pflichtabschnitt traegt, prueft Gate F7 in board.mjs; die Kette misst
 * sie nicht ein zweites Mal daran.
 */
export function offeneFragenGrund(body) {
  const abschnitt = abschnittLesen(body, PO_FRAGEN_UEBERSCHRIFT);
  if (abschnitt === null) return null;
  // Nur Zeilen ausserhalb eines Fence, aus demselben Grund wie bei `stoppFragenGrund`:
  // Eine im Codeblock gezeigte Beispielfrage ist keine offene Frage.
  const erste = abschnitt.zeilen.find((z, i) => abschnitt.ausserhalb[i] && z.trim() !== "");
  if (erste === undefined) return null;
  if (KEINE_PO_FRAGEN.test(erste.trim())) return null;
  return t("poFrageOffen", { frage: flatten(erste, STOPP_FRAGE_ZITAT) });
}

// --- Das Erfolgssignal der Erzeugung (Issue #520) ---

// Welche Herkunftszeile ein erzeugtes Dokument seiner Quelle traegt: Ein Plandokument
// nennt die `Fachliche Quelle`, ein Arbeitspaket den `Plan`. Nicht `derivedFrom` — das
// Feld wertet allein der toolbox-Adapter aus, die uebrigen Tracker nehmen es folgenlos
// an; die Zeilen stehen im Body und tragen ueberall.
export const HERKUNFT_FELD = { plan: "Fachliche Quelle", issue: "Plan" };

/**
 * Die Nummern der GANZEN Herkunftszeilen `<feld>: Issue #N` zeichengleich, mit fuehrenden
 * Nullen. Das Feld kommt mit seinem deutschen Namen aus `HERKUNFT_FELD`, gelesen wird es
 * unter beiden Namen des Markers (Issue #1443).
 */
function herkunftZeilen(body, feld) {
  return markerWerte(String(body ?? ""), erkenneMarker(`${feld}:`)).map(herkunftNummer).filter(Boolean);
}

/**
 * Die Nummer im Rest einer Herkunftszeile der Form `Issue #N` — sonst `undefined`.
 * `[^\S\n]` statt `\s`: Das Zeilenende hinter der Nummer bleibt hart.
 */
const herkunftNummer = (rest) => /^[^\S\n]*Issue[^\S\n]*#(\d+)[^\S\n]*$/.exec(rest)?.[1];

/**
 * Traegt dieses Dokument die Zielstufe des Laufs (Issue #520)?
 *
 * `plan` erzeugt ein `[Plan]`-Dokument, `issue` erzeugt Arbeitspakete — und die tragen
 * keines der drei Praefixe.
 */
function zielstufePasst(title, stufe) {
  if (stufe === "plan") return isPlan(title);
  return !isPlan(title) && !isFachlich(title) && !isIdee(title);
}

/**
 * Ist dieses Dokument in diesem Lauf aus dieser Quelle entstanden (Issue #520)?
 *
 * Zwei Bedingungen, und beide muessen tragen:
 *
 *   1. eine GANZE Zeile `Fachliche Quelle: Issue #N` bzw. `Plan: Issue #M` mit exakt
 *      dieser Nummer. Das Zeilenende hinter der Nummer ist der Kern: Ohne es zaehlte ein
 *      Lauf zu Quelle #40 jedes Dokument aus #408 als sein eigenes Ergebnis. Eine
 *      Erwaehnung im Fliesstext oder in Fettung ist keine Herkunftszeile.
 *   2. die Zielstufe am Titel. Ohne sie unterdrueckten Arbeitspakete eines frueheren
 *      Laufs die Plan-Session, weil sie dieselbe `Fachliche Quelle` tragen — und das
 *      "vorhandene Dokument" waere dann ein Arbeitspaket statt eines Plans.
 *
 * Reine Funktion: Sie beantwortet dieselbe Frage fuer den
 * Fortsetzen-Check VOR der Session und fuer die Backlog-Differenz DANACH — zwei
 * Rechenwege liefen auseinander, und der Lauf legte Dokumente doppelt an.
 */
export function stammtAusErzeugung(issue, quelleId, stufe) {
  // `Object.hasOwn` wie in `erzeugungsEingangsstufe`: 'constructor' als Stufe lieferte
  // sonst eine Funktion statt eines Feldnamens.
  if (!Object.hasOwn(HERKUNFT_FELD, stufe ?? "")) return false;
  if (!zielstufePasst(issue?.title ?? "", stufe)) return false;
  // Nur Ziffern, und die Nummer geht unveraendert in den Ausdruck: Kartennummern sind
  // numerisch, und ein Sonderzeichen aus einer fremden Id wuerde hier zum Metazeichen.
  // Die Session schreibt die Nummer so, wie der Auftrag sie ihr genannt hat — beim
  // lokalen Tracker also mitsamt fuehrenden Nullen.
  const nummer = String(quelleId ?? "");
  if (!/^\d+$/.test(nummer)) return false;
  return herkunftZeilen(issue?.body, HERKUNFT_FELD[stufe]).includes(nummer);
}

/**
 * Die fachliche Wurzel eines Plandokuments (Fachplan #883, Plan #890) — `null` ohne sie.
 *
 * Dieselbe Zeilenform wie in `stammtAusErzeugung`, nur ohne vorgegebene Nummer: Dort
 * wird gefragt „traegt dieses Dokument Quelle #N?", hier „welche Quelle traegt es?".
 * Der Feldname kommt aus `HERKUNFT_FELD.plan`, damit die Schreibweise nicht an zwei
 * Stellen gepflegt wird.
 *
 * Die Nummer geht UNVERAENDERT zurueck, ohne fuehrende Nullen zu streichen: Der lokale
 * Tracker nummeriert `0001`, und eine normalisierte `1` traefe dort keine Karte. Wer
 * vergleicht, vergleicht zeichengleich.
 */
export function fachlicheQuelleVon(body) {
  return herkunftZeilen(body, HERKUNFT_FELD.plan)[0] ?? null;
}

/**
 * Wie steht der Plan zu seiner fachlichen Anforderung (Plan #1645, E1, E2)?
 *
 * `{ lage: "keine" }` ohne Zeile `Fachliche Quelle:` — der Plan ist seine eigene Wurzel.
 * `{ lage: "karte", nummer }`, wenn jede solche Zeile die Form `Issue #N` hat und eine Karte
 * aus `karten` zeichengleich trifft; `nummer` ist die erste, wie `fachlicheQuelleVon` sie
 * liefert. Sonst `{ lage: "insLeere", zeile }` mit der ersten Zeile, die nichts trifft: Ein
 * Verweis ins Leere ist kein Plan ohne Anforderung, im Zweifel bleibt der Plan liegen.
 *
 * Gelesen wird wie in `herkunftZeilen` ueber das Marker-Register, also unter beiden Namen
 * des Markers (`Fachliche Quelle:` und `Requirement:`), unabhaengig von der Projektsprache.
 */
export function quelleLage(body, karten) {
  const sache = erkenneMarker(`${HERKUNFT_FELD.plan}:`);
  const zeilen = String(body ?? "").split(/\r\n|\r|\n/).filter((z) => markerWerte(z, sache).length > 0);
  if (zeilen.length === 0) return { lage: "keine" };
  const ids = new Set((karten || []).map((k) => String(k?.id)));
  const leer = zeilen.find((z) => {
    const nummer = herkunftNummer(markerWerte(z, sache)[0]);
    return !nummer || !ids.has(nummer);
  });
  if (leer !== undefined) return { lage: "insLeere", zeile: leer.trim() };
  return { lage: "karte", nummer: fachlicheQuelleVon(body) };
}


// --- Die Kette (Plan #638; Issue #643) ---
//
// Ein Fachplan geht hinein, und wenn der Lauf endet, liegen Plan, Pakete und der Bericht des
// Laufs am Fachplan vor (#643 bis zum geprueften Plan, #644 Pakete und Abdeckung, #645 Bericht).

// Der Zusatz, der einer Kette-Session die Betriebsart nennt. Massgeblich bleibt allein
// KIT_AGENT_MODEL — der Satz wiederholt es nur an der Stelle, an der es ankommt.
//
// Der zweite Teil ist die Regel aus `CLAUDE-workflow.md` („Keine Session endet mit
// laufender eigener Arbeit", Issue #774), fuer die Stufen-Sessions ausgeschrieben: Sie
// haben keinen Skill, der sie ihnen sagt — `/techplan`, `/issue-review` und `/issues`
// fuehren sie nicht, und die Korrektur- und Abdeckungs-Sessions laufen ohne Skill. Die
// Implementierungs-Runde bekommt den Zusatz ausdruecklich NICHT: Ihre Anweisung steht in
// `implement-next` und `implement-done`, und zwei Orte fuer dieselbe Regel liefen
// auseinander.
//
// Ausnahme ist die Abdeckungs-Session: Sie aendert nichts und gibt ihr Ergebnis als letzte
// Nachricht aus. Der Satz ueber das Board widersprach ihrem Auftrag, darum bekommt sie
// `ABDECKUNG_ZUSATZ` — dieselben Saetze ohne ihn (Issue #1106).
//
// Der Zusatz steht in der Sprache des Projekts in TEXTE (`ketteZusatz`, Issue #1471);
// `KETTE_ZUSATZ` bleibt der deutsche Wortlaut, exportiert fuer die Tests.
export const KETTE_ZUSATZ = textIn("de", "ketteZusatz");
/** Der Zusatz der Stufen-Sessions in der Sprache des Prozesses. */
export const ketteZusatz = () => t("ketteZusatz");
export const ABDECKUNG_ZUSATZ = "Dieser Lauf ist unbeaufsichtigt: Es sieht niemand zu, und es wird nicht gefragt. "
  + "Gib dein Ergebnis als letzte Nachricht aus, bevor die Session endet. "
  + "Beende deine Arbeit nicht, solange eine von dir angestossene lange Arbeit laeuft: "
  + "Warte auf ihr Ergebnis oder brich sie ab und melde den Abbruch als Fehlschlag.";
// Der Anker des Halt-Kommentars am Fachplan.
export const KETTE_HALT_ANKER = namen ? namen.markerName("ketteAngehalten", "de") : "## Kette angehalten";
// Die Routing-Labels der beiden entfallenen Betriebsarten: Wer sie noch setzt, bekommt
// eine Zeile im Protokoll statt eines stillen Laufs (Fachplan #635, Kriterium 12).
const ALTE_ROUTING_LABELS = ["kit:nightreview", "kit:nightplan", "kit:nightissues"];
// Unter dieser Restzeit startet keine Session mehr: Eine Minute reicht fuer keinen Plan.
const KETTE_MINDEST_REST_MS = 60 * 1000;
// Die Ausgaenge einer Stufe und einer Kette (Fachplan #635, Kriterium 2; erweitert um
// `unvollstaendig`, Issue #862). `unvollstaendig` steht zwischen `fertig` und den beiden
// Stoerungen: Die Kette lief durch, hat aber etwas Bestelltes nicht getan. Sie haelt
// niemanden auf — anders als `angehalten` wartet keine Frage auf einen Menschen —, und
// sie ist kein Fehler — anders als `abgebrochen` ist nichts schiefgegangen.
// `wartet` (Plan #3331, E4): Die Kette hat umgesetzt, was ging, und ein Menschenschritt ist offen.
const KETTE_AUSGAENGE = ["fertig", "wartet", "unvollstaendig", "angehalten", "abgebrochen"];

/**
 * Der Anfang des Grundes, den eine Kette traegt, deren bestellte Umsetzung ausblieb
 * (Issue #862) — woertlich aus dem Arbeitspaket. Exportiert fuer die Tests.
 */
export const UMSETZUNG_AUSGELASSEN_PRAEFIX = textIn("de", "umsetzungAusgelassenPraefix");
// Woran der Runner den Halt von /issues erkennt: der Kommentar, den der Skill
// unbeaufsichtigt an den Plan schreibt, wenn er kein Paket anlegt (skills-14).
export const ISSUES_HALT_KOPF = "Kein Eingang für /issues";

/**
 * Der Prompt der Abdeckungs-Session (Plan #638, A9): Sie liest Fachplan, Plan und Pakete,
 * aendert nichts und gibt als letzte Nachricht die Zuordnung zurueck. Ihr Text landet im
 * Ergebnisstand und im Bericht — kein eigener Kommentar, kein Tor (Kriterium 5).
 */
export const ABDECKUNG_PROMPT = abdeckungRumpf({
  gegenstand: "Fachplan",
  einheit: {
    je: "fachlichem Akzeptanzkriterium des Fachplans",
    eintrag: "das Kriterium (Nummer und Anfang des Wortlauts)",
    pronomen: "es",
    ohne: "Jedes Kriterium, das in keinem Paket abgebildet ist, mit seinem Wortlaut.",
    alle: "Alle Kriterien sind abgebildet.",
  },
  szenarien: "Traegt der Fachplan einen Abschnitt Szenarien, halte auch sie gegen die Pakete: Jedes Szenario des Fachplans steht woertlich in mindestens einem Arbeitspaket; ein Szenario, das in keinem Paket steht, nennst du unter \"Ohne Paket\" mit seinem Titel. Nach Tests fragt diese Pruefung nicht.",
});

/**
 * Der Rumpf eines Abdeckungs-Prompts fuer einen Gegenstand (Plan #1645, E5): Schreibverbot,
 * Szenarien-Absatz und die drei Abschnitte. `gegenstand` ist das Dokument, gegen das gehalten
 * wird, `einheit` sagt, was darin je Zeile zugeordnet wird und was ohne Paket bleibt,
 * `szenarien` ist der Absatz dazu oder `null` — ein Plan hat keine Szenarien. Als Deklaration
 * gehoben: `ABDECKUNG_PROMPT` darueber nutzt sie schon.
 */
function abdeckungRumpf({ gegenstand, einheit, szenarien }) {
  return [
    "Aendere dabei NICHTS: kein Kommentar, keine Karte, kein Label, keine Datei.",
    "",
    ...(szenarien ? [szenarien, ""] : []),
    "Gib als letzte Nachricht genau diese drei Abschnitte aus, in Markdown:",
    "",
    "### Zuordnung",
    `Je ${einheit.je} eine Zeile: ${einheit.eintrag} und das Paket oder die Pakete, in denen ${einheit.pronomen} abgebildet ist, oder "kein Paket".`,
    "",
    "### Ohne Paket",
    `${einheit.ohne} Sonst der Satz: ${einheit.alle}`,
    "",
    "### Zuwachs",
    `Was in den Paketen steht, ohne im ${gegenstand} zu stehen — je Punkt das Paket und ein Satz. Sonst der Satz: Nichts Zusaetzliches.`,
  ].join("\n");
}

const paketListe = (paketIds) => paketIds.map((id) => `#${id}`).join(", ");

export function abdeckungPrompt(fachplanId, planId, paketIds) {
  return `Du haeltst die Arbeitspakete gegen die fachliche Anforderung. Lies mit \`node .claude/kit/board.mjs issue get <nummer>\` den Fachplan #${fachplanId}, den Plan #${planId} und die Pakete ${paketListe(paketIds)}.\n${ABDECKUNG_PROMPT}`;
}

/**
 * Der Prompt der Abdeckungs-Session beim Plan ohne fachliche Anforderung (Plan #1645, E4, E5):
 * gehalten wird gegen die geplanten Aenderungen und Pruefungen des Plans, ohne Szenarien.
 */
export function abdeckungPlanPrompt(planId, paketIds) {
  const aenderungen = nameDerSprache("ueberschriftName", "geplanteAenderungen", "Geplante Aenderungen");
  const verifizierung = nameDerSprache("ueberschriftName", "verifizierung", "Verifizierung");
  const rumpf = abdeckungRumpf({
    gegenstand: "Plan",
    einheit: {
      je: `geplanter Aenderung aus "## ${aenderungen}" und je geplanter Pruefung aus "## ${verifizierung}" des Plans`,
      eintrag: "die Aenderung oder Pruefung (Anfang des Wortlauts)",
      pronomen: "sie",
      ohne: "Jede geplante Aenderung und Pruefung, die in keinem Paket abgebildet ist, mit ihrem Wortlaut.",
      alle: "Alle geplanten Aenderungen und Pruefungen sind abgebildet.",
    },
    szenarien: null,
  });
  return `Du haeltst die Arbeitspakete gegen den Plan; eine fachliche Anforderung gibt es nicht. Lies mit \`node .claude/kit/board.mjs issue get <nummer>\` den Plan #${planId} und die Pakete ${paketListe(paketIds)}.\n${rumpf}`;
}

/**
 * Der Grund, aus dem eine gekennzeichnete fachliche Anforderung nicht laeuft — `null`,
 * wenn sie laeuft.
 *
 * Die Reihenfolge ist die Antwort: Erst die Spalte (E4: ausserhalb von Backlog ist ein
 * Versehen), dann das Warten auf ein Ereignis (Plan #1624, E5: der Wartegrund zuerst, und
 * weil er kein Grund „Pruefung fehlt" ist, unterbleibt deren Kommentar), dann `kit:klaeren` (A2: die Antwort auf die Stopp-Frage muss vorher am
 * Fachplan stehen), dann die fehlende Pruefung (Fachplan #702), zuletzt die offenen
 * Fragen an den PO (Issue #916). Die Pruefung steht hinter `kit:klaeren`, damit ein
 * Fachplan mit offener Frage den spezifischeren Grund behaelt: Wer die Frage beantwortet,
 * kommt weiter, wer nur pruefen laesst, nicht.
 *
 * Die Praefix-Probe steht seit Issue #895 NICHT mehr hier, sondern in
 * `waehleKettenKandidaten`: Dort entscheidet sie ueber die Auftragsart, und eine Karte
 * ohne beide Praefixe bekommt dort ihren Grund. Zwei Praefix-Proben — eine je Art —
 * liefen bei der ersten Aenderung auseinander.
 */
export function kettenAusschluss(issue, kettenLabel, config) {
  if (issue.status !== "backlog") return t("nichtInBacklog", { status: issue.status ?? t("unbekannt") });
  const wartet = ereignisGrundVon(issue);
  if (wartet !== null) return t("ketteEreignis", { grund: wartet, id: issue.id });
  if (hatKlaerenLabel(issue)) return t("ketteKlaeren", { label: klaerenLabelName() });
  if (!hatReviewFertigLabel(issue)) return pruefungFehltGrund(issue.id, kettenLabel).text;
  // Zuletzt die offenen Fragen an den PO (Issue #916): Wer die Pruefung noch gar nicht
  // laufen liess, soll das zuerst erfahren; die Fragen sind der naechste Schritt danach.
  // `review:fertig` bezeugt die Pruefung durch fremde Modelle — die Reviewer duerfen die
  // PO-Fragen ausdruecklich nicht beantworten, also sagt das Label darueber nichts.
  const poFrage = offeneFragenGrund(issue?.body || "");
  if (poFrage !== null) {
    return t("poFragen", { frage: poFrage, name: nameDerSprache("ueberschriftName", "poFragen", PO_FRAGEN_NAME) });
  }
  // Nach den PO-Fragen die Szenarien (Issue #1593, Kriterium 4): Ein pflichtiger Fachplan
  // ohne vollstaendiges Szenario laeuft in keinen Plan; Altbestand und ein fehlender
  // Stichtag schliessen nicht aus (Kriterium 5, A6).
  return szenarienGrund(issue, config);
}

/** Der Grund aus der Wartezeile im Ziel einer Fachplan-Karte — `null`, wenn sie nicht wartet. */
function ereignisGrundVon(karte) {
  return ereignis ? ereignis.ereignisGrund(karte?.body || "") : null;
}

/** Der Grund, wenn ein pflichtiger Fachplan kein vollstaendiges Szenario traegt — sonst `null`. */
function szenarienGrund(issue, config) {
  if (szenarien?.szenarienPflicht(issue.id, config) !== true) return null;
  if (szenarien.szenarienLesen(issue?.body || "").szenarien.some((s) => s.vollstaendig)) return null;
  return t("szenarienFehlen", { id: issue.id });
}

/**
 * Der Hinweis auf den fehlenden Stichtag `szenarienAb` (Plan #1588 E14) — `null`, wenn er
 * gesetzt ist. Die Kette nennt ihn einmal je Lauf im Protokoll und im Bericht des Laufs.
 */
export function stichtagFehltHinweis(config) {
  // Ohne Stichtag antwortet `szenarienPflicht` weder `true` noch `false`.
  if (!szenarien || typeof szenarien.szenarienPflicht(null, config) === "boolean") return null;
  return szenarien.stichtagHinweis();
}

/** Die eine Protokollzeile je Lauf, wenn der Stichtag fehlt (E14) — kein Kommentar, kein Laufstand. */
function stichtagNennen() {
  const hinweis = stichtagFehltHinweis(ZUSTAND.config);
  if (hinweis) log(t("stichtagFehlt", { hinweis }));
}

/**
 * Der Grund, aus dem ein gekennzeichneter Plan nicht laeuft — `null`, wenn er laeuft
 * (Fachplan #883, Plan #890, E6).
 *
 * Die Reihenfolge folgt derselben Regel wie die von `kettenAusschluss`: Der
 * spezifischere Grund gewinnt, damit die Karte beim naechsten Blick aufs Board den Satz traegt, der den
 * naechsten Schritt nennt. Erst die Spalte (ausserhalb von Backlog ist ein Versehen),
 * dann die Herkunft (eine Zeile `Fachliche Quelle:`, die ins Leere verweist, haelt an),
 * dann das Warten des Fachplans (Plan #1624, E6: die Wartezeile der Fachplan-Karte aus
 * `karten`, kein weiterer Abruf), dann `kit:klaeren` (die Entscheidung gehoert in den Plan), dann die offene Frage im Plan,
 * zuletzt die fehlende Pruefung. Die beiden letzten stehen in dieser Folge, weil wer die
 * Frage beantwortet weiterkommt, wer nur pruefen laesst nicht.
 *
 * Ein Plan ohne Zeile `Fachliche Quelle:` hat keine fachliche Anforderung und ist seine
 * eigene Wurzel (Plan #1645, E1): Fuer ihn gelten die uebrigen Gruende unveraendert.
 *
 * `karten` ist die Liste aus `issue list`: Die Herkunftsnummer muss eine Karte DIESES
 * Boards treffen, zeichengleich — siehe `quelleLage`.
 */
export function planAusschluss(issue, kettenLabel, karten) {
  if (issue?.status !== "backlog") return t("nichtInBacklog", { status: issue?.status ?? t("unbekannt") });
  const quelle = quelleLage(issue?.body || "", karten);
  if (quelle.lage === "insLeere") return t("quelleInsLeere", { zeile: quelle.zeile });
  if (quelle.lage === "karte") {
    const fachplan = (karten || []).find((k) => String(k?.id) === quelle.nummer);
    const wartet = ereignisGrundVon(fachplan);
    if (wartet !== null) return t("planEreignis", { F: quelle.nummer, grund: wartet });
  }
  if (hatKlaerenLabel(issue)) return t("planKlaeren", { label: klaerenLabelName() });
  const frage = stoppFragenGrund(issue?.body || "");
  if (frage !== null) {
    return t("planEntscheidung", {
      frage,
      entscheidungen: nameDerSprache("ueberschriftName", "architektonischeEntscheidungen", ENTSCHEIDUNGEN_NAME),
      offen: nameDerSprache("ueberschriftName", "offeneFragen", OFFENE_FRAGEN_NAME),
      keine: KEINE_STOPP_FRAGEN,
    });
  }
  if (!hatReviewFertigLabel(issue)) return pruefungFehltGrund(issue.id, kettenLabel).text;
  return null;
}

/**
 * Der Grund, aus dem Ziel- oder Pruefer-Labels an einer Karte nicht passen — `null`, wenn
 * sie passen (Plan #1243, A9, E3; Issue #1244).
 *
 * `art` ist die Auftragsart aus `auftragsartVon`, `plan` beim Fachplan-Auftrag das
 * Plandokument zur Anforderung (sonst `null`). Die Regeln sind die aus E3, in ihrer
 * Reihenfolge: Widersprueche an der Karte selbst zuerst, dann was an der Kartenart nicht
 * passt. Jeder Grund nennt den naechsten Schritt; die Labels nimmt nur der Mensch ab.
 */
export function zielAusschluss(karte, art, plan) {
  const labels = karte?.labels || [];
  const praefix = t("zielUnpassendPraefix");
  const schritt = t("zielSchritt");
  const ziele = labels.filter(istZielLabel);
  if (ziele.length > 1) return t("zielMehrere", { praefix, ziele: ziele.join(", "), schritt });
  const pruefer = PLANREVIEW_LABELS.filter((l) => labels.includes(l));
  if (pruefer.length > 1) return t("prueferZugleich", { praefix, pruefer: pruefer.join(t("prueferUnd")), schritt });
  const zielPlan = kennzeichenName(labels, zielLabelName("plan"), "zielPlan");
  if (art === "plan" && zielPlan) return t("zielPlanAmPlan", { praefix, label: zielPlan, schritt });
  if (art === "plan" && pruefer.length === 1) return t("prueferAmPlan", { praefix, label: pruefer[0], schritt });
  if (art === "fachplan" && pruefer.length === 1 && plan && hatPlanReviewMarker(plan.body || "")) {
    return t("planSchonGeprueft", { praefix, label: pruefer[0], plan: plan.id, schritt });
  }
  return null;
}

/** Der Grund an einer gekennzeichneten Karte, die keine der beiden Auftragsarten traegt. */
const keineAuftragsartGrund = () => t("keineAuftragsart", {
  fachlich: kitPraefix("fachlich", "[Requirement]"),
  plan: kitPraefix("plan", "[Plan]"),
});

/** Der Name, unter dem der Lauf `kit:klaeren` nennt: `kit:clarify`, in jedem Projekt (Issue #1553). */
const klaerenLabelName = () => kitLabel("klaeren", "kit:clarify");

/** Die Auftragsart am Titel-Praefix — `null`, wenn die Karte keine der beiden traegt. */
function auftragsartVon(titel) {
  if (isPlan(titel)) return "plan";
  if (isFachlich(titel)) return "fachplan";
  return null;
}

/**
 * Der Auftrag zu einer Karte: Wurzel und Plannummer stehen je Art woanders.
 *
 * Beim Fachplan-Auftrag ist die Karte selbst die Wurzel und es gibt keinen Plan; beim
 * Plan-Auftrag kommt die Wurzel aus der Herkunftszeile — dass sie, wenn sie steht, eine
 * Karte des Boards trifft, hat `planAusschluss` schon geprueft. Ohne Herkunftszeile ist
 * der Plan seine eigene Wurzel und traegt `ohneAnforderung` (Plan #1645, E1).
 */
function auftragAus(issue, art) {
  if (art !== "plan") return { karte: issue, art, F: String(issue.id), planId: null };
  const quelle = fachlicheQuelleVon(issue.body || "");
  return {
    karte: issue, art, F: quelle ?? String(issue.id), planId: String(issue.id),
    ...(quelle === null ? { ohneAnforderung: true } : {}),
  };
}

/** Die Wurzel eines Plans: seine fachliche Anforderung, ohne sie der Plan selbst (Plan #1645, E1). */
const planWurzel = (plan) => fachlicheQuelleVon(plan?.body || "") ?? String(plan.id);

/**
 * Der Grund, aus dem ein Auftrag einer anderen Karte weicht — `null`, wenn er bleibt
 * (Issue #895).
 *
 * Beide Kollisionen haengen am selben Wert: dem juengsten gekennzeichneten Plan zur
 * Wurzel des Auftrags. Eine Anforderung weicht ihm immer, ein Plan nur einem juengeren
 * als er selbst.
 */
function kollisionsGrund(auftrag, juengster) {
  if (juengster === null) return null;
  if (auftrag.art === "fachplan") {
    return t("kollisionAnforderung", { plan: juengster.id });
  }
  if (juengster.id !== auftrag.planId) {
    return t("kollisionPlan", { quelle: auftrag.F, plan: juengster.id });
  }
  return null;
}

/**
 * Der juengste Plan des Boards zur fachlichen Anforderung `F`, gekennzeichnet oder nicht —
 * `null`, wenn es keinen gibt. Fuer `zielAusschluss`: Ob ein Plan schon geprueft ist, haengt
 * nicht an seinem Kettenlabel.
 */
function juengsterPlanAmBoard(issues, F) {
  return (issues || [])
    .filter((i) => isPlan(i?.title ?? "") && fachlicheQuelleVon(i?.body || "") === String(F))
    .sort((a, b) => Number(b.id) - Number(a.id))[0] ?? null;
}

/** Der Ausschluss je Auftragsart, danach die unpassende Einstellung (Issue #1244) — `null`, wenn die Karte laeuft. */
function ausschlussGrund(issue, art, label, issues, config) {
  const grund = art === "plan" ? planAusschluss(issue, label, issues) : kettenAusschluss(issue, label, config);
  return grund ?? zielAusschluss(issue, art, art === "fachplan" ? juengsterPlanAmBoard(issues, issue.id) : null);
}

/**
 * Waehlt die Ketten eines Laufs aus allen Karten (Plan #638, A2, A13, E4, W5; zwei
 * Auftragsarten seit Fachplan #883, Plan #890, Issue #895).
 *
 * Reine Funktion ueber `issue list` OHNE Status-Filter: Was das Label traegt, aber nicht
 * laufen darf, geht mit Grund in `uebersprungen` — im Ergebnisstand sichtbar, das Label
 * bleibt stehen. Kandidaten laufen in Listenreihenfolge; ab `max` bleiben sie liegen.
 *
 * Ein Kandidat ist seit #895 kein rohes Issue mehr, sondern ein Auftrag
 * `{ karte, art, F, planId }`: `art` kommt aus dem Titel-Praefix, `F` ist immer die
 * fachliche Wurzel (beim Plan-Auftrag aus `fachlicheQuelleVon`, beim Plan ohne Anforderung
 * der Plan selbst, sonst die Karte selbst),
 * `planId` nur beim Plan-Auftrag. Die Kette braucht beide Nummern — die gekennzeichnete
 * Karte fuer Label und Einheit, die Wurzel fuer Abdeckung und Bericht.
 *
 * Die Kollisionen stehen zwischen Ausschluss und `max` (Kriterium 10 der fachlichen
 * Quelle): Eine Karte, die einer anderen weicht, soll keinen der knappen Plaetze
 * verbrauchen. Massgeblich fuer beide Regeln ist die Menge der GEKENNZEICHNETEN Plaene,
 * nicht die der laufenden — das Kennzeichen hat der Mensch gesetzt, und eine Anforderung
 * soll auch dann nicht ersatzweise neu geplant werden, wenn der Plan daneben an einer
 * eigenen Voraussetzung scheitert.
 *
 * Vor den Kollisionen steht die belegte Wurzel (Plan #1113, E7; Issue #1188): `belegt(F)`
 * liefert den lebenden Halter `{ karte, laufId }` oder `null`, wie `wurzelBelegt`. Auch sie
 * verbraucht keinen Platz.
 */
export function waehleKettenKandidaten(issues, label, max, { belegt = () => null, sache = "night", config = ZUSTAND.config, karte = null, pacer = false } = {}) {
  // Der gesetzte Wert und beide Vorgabenamen (Issue #1425, Plan #1420 E7).
  const gekennzeichnet = (issues || []).filter((i) => kennzeichenName(i?.labels, label, sache));
  const { alle, fehlt } = auswahlMenge(issues || [], gekennzeichnet, karte, label, { pacer });
  if (fehlt !== null) return { kandidaten: [], uebersprungen: [fehlt], liegengeblieben: [] };
  const gruende = new Map();
  const auftraege = [];

  // Jeder gekennzeichnete Plan mit seiner Wurzel, unabhaengig von seinem Ausschluss. Ein
  // Plan ohne Anforderung ist seine eigene Wurzel, wie in `auftragAus` (Plan #1645, E1).
  const gekennzeichnetePlaene = gekennzeichnet
    .filter((i) => isPlan(i?.title ?? ""))
    .map((i) => ({ id: String(i.id), F: planWurzel(i) }));
  /** Der juengste gekennzeichnete Plan zu einer Wurzel — `null`, wenn es keinen gibt. */
  const juengsterPlanZu = (F) => gekennzeichnetePlaene
    .filter((p) => p.F === F)
    .sort((a, b) => Number(b.id) - Number(a.id))[0] ?? null;

  for (const issue of alle) {
    const art = auftragsartVon(issue?.title ?? "");
    if (art === null) {
      gruende.set(String(issue.id), keineAuftragsartGrund());
      continue;
    }
    const grund = ausschlussGrund(issue, art, label, issues || [], config);
    if (grund === null) auftraege.push(auftragAus(issue, art));
    else gruende.set(String(issue.id), grund);
  }

  const kandidaten = [];
  const liegengeblieben = [];
  for (const auftrag of auftraege) {
    const id = String(auftrag.karte.id);
    const halter = belegt(auftrag.F);
    const kollision = kollisionsGrund(auftrag, juengsterPlanZu(auftrag.F));
    if (halter) gruende.set(id, beanspruchtGrund(halter.laufId));
    else if (kollision !== null) gruende.set(id, kollision);
    else if (kandidaten.length >= max) liegengeblieben.push({ id, title: auftrag.karte.title ?? "" });
    else kandidaten.push(auftrag);
  }

  // `uebersprungen` in Board-Reihenfolge, nicht in der Reihenfolge der beiden Durchgaenge:
  // Wer das Protokoll liest, liest es neben dem Board.
  const uebersprungen = alle
    .filter((i) => gruende.has(String(i.id)))
    .map((i) => ({ id: String(i.id), title: i.title ?? "", grund: gruende.get(String(i.id)) }));
  return { kandidaten, uebersprungen, liegengeblieben };
}

/** Zwei Kartennummern gleich, auch mit fuehrenden Nullen des lokalen Trackers (0001 und 1). */
function gleicheNummer(a, b) {
  return String(a) === String(b) || (/^\d+$/.test(String(a)) && /^\d+$/.test(String(b)) && Number(a) === Number(b));
}

/**
 * Die Karten, die die Auswahl prueft (Issue #1942): ohne `--card` alle gekennzeichneten, mit
 * `--card` nur diese. `fehlt` ist der Eintrag fuer `uebersprungen`, wenn sie nicht vorgemerkt
 * ist. Die Plaene fuer die Kollision kommen weiter aus allen gekennzeichneten Karten.
 *
 * Mit `pacer` gilt die genannte Karte ohne Kennzeichen als vorgemerkt (Issue #2438, Plan #2427,
 * A1, A4): Der Taktgeber nennt sie, und das Kennzeichen des Menschen braucht er nicht. Steht sie
 * nicht am Board, bleibt der Grund. Auch der Prueflauf waehlt hierueber.
 */
export function auswahlMenge(issues, gekennzeichnet, karte, label, { pacer = false } = {}) {
  if (karte === null) return { alle: gekennzeichnet, fehlt: null };
  const genannt = pacer ? issues.find((i) => gleicheNummer(i?.id, karte)) : null;
  if (genannt) return { alle: [genannt], fehlt: null };
  const fehlt = karteNichtVorgemerkt(issues, gekennzeichnet, karte, label);
  return { alle: gekennzeichnet.filter((i) => gleicheNummer(i.id, karte)), fehlt };
}

/**
 * Der Eintrag fuer `uebersprungen`, wenn die mit `--card` genannte Karte nicht am Board steht
 * oder das Kettenlabel nicht traegt — `null`, wenn sie vorgemerkt ist (Issue #1942).
 */
function karteNichtVorgemerkt(issues, gekennzeichnet, karte, label) {
  const issue = issues.find((i) => gleicheNummer(i?.id, karte));
  if (!issue) return { id: String(karte), title: "", grund: t("karteNichtAmBoard") };
  if (gekennzeichnet.includes(issue)) return null;
  return { id: String(issue.id), title: issue.title ?? "", grund: t("karteNichtVorgemerkt", { label }) };
}

/**
 * Der Prompt einer Korrektursession (Plan #638, A7): genau die Verstoesse, nichts sonst.
 */
export function korrekturPrompt(dokId, verstoesse) {
  const liste = (verstoesse || []).map((v) => {
    const gate = v.gate ? `${v.gate}: ` : "";
    return `- ${gate}${v.meldung ?? JSON.stringify(v)}`;
  }).join("\n");
  return [
    `Das Dokument #${dokId} hat die Formpruefung nicht bestanden (\`node .claude/kit/board.mjs issue check-form ${dokId}\`):`,
    liste,
    "",
    `Behebe genau diese Verstoesse im Body von #${dokId}. Lies den Body mit \`node .claude/kit/board.mjs issue get ${dokId}\`,`,
    "schreibe den vollstaendigen korrigierten Body stueckweise in eine Datei ausserhalb des Projektverzeichnisses",
    `und uebertrage ihn mit \`node .claude/kit/board.mjs issue update ${dokId} --body-file <pfad>\`.`,
    "Aendere sonst nichts: keinen Inhalt, keine anderen Karten, keine Dateien im Projekt.",
    // Nur eine Frage der Gruppe 1 haelt die Kette an (Issue #2891, Plan #2858, E14; Regel `R-only-stop-class-halts`):
    // Einen offenen Vertrag entscheidet die Sitzung fuer die eigene Seite und meldet ihn, statt eine Frage zu schreiben.
    "Verlangt eine Formmeldung (P14) eine Entscheidung zu einem offenen Vertrag, entscheidest du nur die eigene Seite: "
      + "Plan anpassen, `Entschieden: Plan angepasst` mit dem Vermerk eintragen, dass du entschieden hast, und die Entscheidung als "
      + "E-Eintrag mit der Zeile `Gemeldet: Vertrag nach außen` festhalten; das andere Repo aenderst du nie. "
      + "Unter `## Offene Fragen` schreibst du nur eine Frage zu Datenverlust oder Sicherheit.",
    "",
    ketteZusatz(),
  ].join("\n");
}

/** Der Text eines Abschnitts ohne Ueberschrift, fuer den Halt-Kommentar. */
function abschnittText(body, ueberschrift) {
  const abschnitt = abschnittLesen(body, ueberschrift);
  return abschnitt ? abschnitt.zeilen.join("\n").trim() : "";
}

// Die Umleitung des lokalen Boards im Worktree zog nach kit/night/kitstand.mjs (Issue #2777): Auch
// die Paket-Arbeitskopien in kit/night/wartend.mjs brauchen sie, und wartend.mjs importiert nicht von hier.
export { trackerImWorktreeUmleiten };

/**
 * Die eine Stufe ohne Erkennung der wartenden Sitzung (Issue #778).
 *
 * Der Schlusstext der Abdeckung ist kein Abschlussbericht, sondern das Arbeitsergebnis
 * selbst: `stufeAbdeckung` liest ihn mit `leseErgebnisText` als Befundliste ein, und bei
 * einem anderen Ausgang als `fertig` faellt der Befund weg. Ein Befundsatz wie
 * "Kriterium 3: Ergebnis steht noch aus" traefe die Musterliste und liesse die Stufe als
 * wartend abbrechen — der Befund waere verworfen, und zwar genau dann, wenn er etwas zu
 * sagen hat.
 */
const STUFE_OHNE_WARTEND_ERKENNUNG = "abdeckung";

/**
 * Der Vermerk einer wartenden Stufen-Session am Dokument ihrer Stufe (Issue #778).
 *
 * Derselbe Text wie am Arbeitspaket — `wartendVermerk` ist die eine Fassung —, nur OHNE
 * die Pfade aus `gitReste()`: Die Stufen-Session arbeitet im Worktree der Kette, und die
 * Reste der Hauptkopie sagten ueber sie nichts.
 *
 * Ueber eine Datei wie `reviewRestVermerken`, und aus demselben Grund: Der Vermerk traegt
 * bis zu 2.000 Zeichen fremden Schlusstext, und der geht nicht als Argument an eine
 * Kommandozeile.
 */
export function wartendVermerken(dokId, stufe, schlusstext) {
  const pfad = join(tmpdir(), `night-wartend-${process.pid}-${dokId}-${ZUSTAND.LAUF_STEMPEL ?? abh.jetzt().getTime()}.md`);
  writeFileSync(pfad, wartendVermerk(schlusstext), "utf-8");
  try {
    abh.board("issue", "comment", String(dokId), "--text-file", pfad);
    log(t("wartendVermerkt", { stufe, grund: GRUND_WARTEND, anker: WARTEND_ANKER, id: dokId }));
  } finally {
    rmSync(pfad, { force: true });
  }
}

/**
 * Ob eine Stufen-Session als wartend endet — und wenn ja, mit Vermerk am Dokument der Stufe.
 *
 * Klingt der Schlusstext nach Warten, entscheidet `ergebnisDa` (Issue #1207): Liegt das
 * Ergebnis der Stufe vor, endet die Session nicht als wartend, und eine Protokollzeile
 * sagt, dass der Schlusstext nach Warten klang.
 */
export function wartendBeendet(stufe, schlusstext, dokId, ergebnisDa) {
  if (stufe === STUFE_OHNE_WARTEND_ERKENNUNG || !wartendeSession(schlusstext)) return false;
  if (ergebnisDa?.()) {
    log(t("wartendErgebnisDa", { stufe }));
    return false;
  }
  if (dokId) wartendVermerken(dokId, stufe, schlusstext);
  return true;
}

/**
 * Eine Session der Kette mit Zeit- und Kostenbudget (Plan #638, A5, A6).
 *
 * `stufeStart` und `budgetMs` beschreiben die Stufe, Korrekturrunden zaehlen gegen dieselbe
 * Stufe (`budgetStufe`). Beide Budgets melden, statt abzubrechen (Issue #2890, Plan #2858, E6,
 * E7): Die Session laeuft mit der Sitzungszeitgrenze `--timeout-min`, nicht mit dem Rest der
 * Stufe, und hat die Stufe ihr Budget nach der Session ueberschritten, traegt `stufenZeitMelden`
 * das in die Sammelmeldung ein. Die Kosten werden nach der Session addiert; ueber dem Deckel
 * traegt `kostenMelden` ein, und erst die Stufe umsetzung beginnt danach kein weiteres Paket.
 * Rueckgabe: `{ ausgang, grund, dauerMs, kennzahlen, res }`.
 *
 * `dokId` ist das Dokument der Stufe — der Fachplan, solange es keinen Plan gibt, sonst
 * der Plan oder das Paket in der Formpruefung. Nur eine wartende Sitzung braucht es
 * (Issue #778); eine Stufe ohne Dokument uebergibt nichts und bekommt keinen Vermerk.
 *
 * `ergebnisDa` prueft, ob das Ergebnis der Stufe nach der Session vorliegt (Issue #1207).
 * Aufgerufen wird es nur, wenn der Schlusstext nach Warten klingt: Das Ergebnis ist ein
 * Beleg, der Schlusstext nur ein Indiz. Liefert es `true`, endet die Session `fertig`,
 * ohne Vermerk am Dokument.
 *
 * `extraEnv` geht unveraendert an `runSession` (Plan #1243, A6, A8; Issue #1252). Es traegt
 * nur `KIT_PLAN_REVIEWER` der Review-Stufe; `KIT_NIGHT_RUN` und `KIT_STAND` setzt
 * `runSession` fuer jede Session selbst.
 *
 * Der Vorgang der Session (Issue #2486, Plan #2481, E5-E7) steht an der Karte, mit der die Kette
 * begann, und nennt die Karte der Stufe (`dokId`, ohne sie die Wurzel). Die Stufe kommt aus
 * `VORGANG_STUFEN`, die Formkorrektur nennt sie mit `vorgangStufe`; `vorbereitung` hat keine
 * und bucht nichts. Ein Abbruch schliesst den Vorgang hier als nicht gelungen ab, nach einem
 * regulaeren Ende steht der Griff in `vorgang`, und die Stufe urteilt ueber ihr Ergebnis.
 */
async function ketteSession(kette, stufe, prompt, stufeStart, budgetMs, { dokId = null, ergebnisDa = null, extraEnv, vorgangStufe = VORGANG_STUFEN[stufe], budgetStufe = stufe } = {}) {
  const beginn = abh.jetzt().getTime();
  const res = await runSession(kette.F, kette.args, {
    prompt: `${prompt}\n\n${stufe === "abdeckung" ? ABDECKUNG_ZUSATZ : ketteZusatz()}`, cwd: kette.wt, stream: true, stufe,
    ...(extraEnv ? { extraEnv } : {}),
    ...(vorgangStufe && kette.karte ? { vorgangStufe, vorgangKarte: dokId ?? kette.F, vorgangEinheit: String(kette.karte.id) } : {}),
  }, { spawn: abh.spawn, spawnSync: abh.spawnSync });
  const vorgang = res.vorgang ?? null;
  const abbruch = (ergebnis) => { vorgangAbschliessen(vorgang, { gelungen: false }); return ergebnis; };
  const dauerMs = abh.jetzt().getTime() - beginn;
  const minuten = (dauerMs / 60000).toFixed(1);
  const kennzahlen = leseKennzahlen(res.stdout);
  kostenAddieren(kette.kosten, kennzahlen);
  if (ZUSTAND.LAUF) kostenAddieren(ZUSTAND.LAUF, kennzahlen);
  stufenZeitMelden(kette, budgetStufe, stufeStart, budgetMs);
  if (kette.kosten.kostenSumme > kettenKostendeckel(kette)) kostenMelden(kette);
  // Die Stille-Wache (Issue #2886, Plan #2858, E5): eine haengende Session, kein Zeitbudget.
  if (res.haengend) {
    return abbruch({ ausgang: "abgebrochen", grund: t("sitzungHaengt", { stufe, minuten }), dauerMs, kennzahlen, sitzungsAbbruch: true });
  }
  const timedOut = res.error?.code === "ETIMEDOUT" || res.signal === "SIGTERM";
  if (timedOut) {
    return abbruch({ ausgang: "abgebrochen", grund: t("zeitbudgetLimit", { stufe, minuten }), grundArt: "zeitbudget", dauerMs, kennzahlen, sitzungsAbbruch: true });
  }
  if (res.umgebungGescheitert) laufAnhalten(t("sitzungsstartGescheitert", { stufe, id: kette.F, exit: exitText(res) }));
  if (res.error || res.status !== 0) {
    return abbruch({ ausgang: "abgebrochen", grund: t("technischerFehler", { stufe, exit: exitText(res) }), dauerMs, kennzahlen, sitzungsAbbruch: true });
  }
  // Die wartende Sitzung (Plan #773, Issue #778) — hinter Testlimit und technischem
  // Fehler, weil sie ein REGULAERES Ende verfeinert: Die Session hat eine lange Arbeit
  // angestossen, darauf gewartet und damit ihren Zug beendet. Ohne diesen Zweig zaehlte
  // sie als `fertig`, obwohl sie nichts hinterlassen hat.
  if (wartendBeendet(stufe, leseErgebnisText(res.stdout), dokId, ergebnisDa)) {
    // `wartend` reist am Ergebnis mit, statt ueber den Modul-Merker WARTEND_BEENDET zu
    // laufen: Der gehoert einer Implementierungs-RUNDE und wird vor jeder zurueckgesetzt
    // — unter Variante B saehe die Ketten-Einheit sonst den Befund einer Paket-Session.
    return abbruch({ ausgang: "abgebrochen", grund: GRUND_WARTEND, wartend: true, dauerMs, kennzahlen });
  }
  return { ausgang: "fertig", dauerMs, kennzahlen, res, vorgang };
}

// --- Eintraege der Kette in die Sammelmeldung (Issue #2890, Plan #2858, E6, E7, E12) ---

/** Minuten als Text fuer einen Eintrag: ganze ohne Nachkommastelle, sonst eine. */
function minutenText(ms) {
  const min = ms / 60_000;
  return `${Number.isInteger(min) ? min : Number(min.toFixed(1))} min`;
}

/** Ein Text als eine Zeile: Ein Eintrag der Sammelmeldung traegt keinen Umbruch. */
const einzeilig = (text) => String(text).split(/\r\n|\r|\n/).map((z) => z.trim()).filter(Boolean).join(" ");

/** Der Gegenstand einer Stufe: die Kette mit ihrer Wurzel, ohne Wurzel (Vorbereitung) die Stufe allein. */
const stufenGegenstand = (kette, stufe) => (kette.F ? t("meldungStufeGegenstand", { id: kette.F, stufe }) : t("meldungStufeOhneKette", { stufe }));

/**
 * Hat die Stufe ihr Zeitbudget ueberschritten, ein Eintrag `zeit-stufe` (Gruppe 3, E6): Die
 * Stufe laeuft weiter, die Grenze steht mit der gemessenen Dauer seit ihrem Beginn in der
 * Sammelmeldung. Derselbe Schluessel je Stufe, der juengste Wert gilt.
 */
function stufenZeitMelden(kette, stufe, stufeStart, budgetMs) {
  const dauerMs = abh.jetzt().getTime() - stufeStart;
  if (dauerMs <= budgetMs) return;
  laufMeldung({
    regel: "zeit-stufe", gegenstand: stufenGegenstand(kette, stufe), text: t("meldungZeitStufe", { stufe }),
    grenze: minutenText(budgetMs), wert: minutenText(dauerMs),
  });
}

/**
 * Der Kostendeckel der Kette ist ueberschritten: ein Eintrag `kosten-kette` mit Deckel und Kosten
 * (Gruppe 3, E7). Er haelt keine Stufe an; nur die Stufe umsetzung beginnt danach kein weiteres Paket.
 */
function kostenMelden(kette) {
  laufMeldung({
    regel: "kosten-kette", gegenstand: t("meldungKetteGegenstand", { id: kette.F }), text: t("meldungKostenKette"),
    grenze: `${kettenKostendeckel(kette)} USD`, wert: `${kette.kosten.kostenSumme.toFixed(2)} USD`,
  });
}

/**
 * Die Stufe des Vorgangs je Stufe der Kette (Plan #2481, E7), mit den deutschen Namen aus V1. Die
 * Formkorrektur traegt die Stufe ihres Dokuments, die Vorbereitung keine: V1 kennt sie nicht,
 * und ein unbekannter Name wiese die ganze Meldung ab.
 */
const VORGANG_STUFEN = Object.freeze({ plan: "PLAN", review: "REVIEW", pakete: "PAKETE", abdeckung: "ABDECKUNG" });

/**
 * Der Kostendeckel DIESER Kette (Plan #691): unter Variante B `kostenUsdB` an der Stelle
 * von `kostenUsd`.
 *
 * Der Deckel gilt der ganzen Kette und nicht nur der Umsetzungsstufe: Eine B-Kette, die
 * in der Plan-Stufe am Deckel einer A-Kette abbraeche, erreichte die Umsetzung nie — und
 * der groessere Betrag stuende in der Config fuer eine Stufe, die dann nicht laeuft.
 */
function kettenKostendeckel(kette) {
  return kette.variante === "B" ? kette.budget.kostenUsdB : kette.budget.kostenUsd;
}

/**
 * Stufe Plan: /techplan und Formpruefung mit Korrekturrunden (Plan #638, A7, E2). Eine offene
 * Frage im Plan haelt hier nicht an: Erst die Stufe review prueft den Plan und haelt danach
 * an (Plan #1697, E1).
 */
async function stufePlan(kette) {
  const { F, budget } = kette;
  const stufeStart = abh.jetzt().getTime();
  const budgetMs = budget.planMin * 60 * 1000;
  const stand = { id: null, dauerMs: 0, kennzahlen: null, korrekturrunden: 0, weitere: [] };
  kette.stufen.plan = stand;
  const summe = (s) => { stand.dauerMs += s.dauerMs; stand.kennzahlen = kennzahlenAddieren(stand.kennzahlen, s.kennzahlen); };

  const vorher = new Set(abh.board("issue", "list").map((i) => String(i.id)));
  log(t("planStart", { id: F, minuten: budget.planMin }));
  // Das Ergebnis ist die Herkunftszeile, nicht der Session-Text (E2): nur neue
  // [Plan]-Karten mit `Fachliche Quelle: Issue #F`; bei mehreren die hoechste Nummer.
  const neuePlaene = () => abh.board("issue", "list")
    .filter((i) => !vorher.has(String(i.id)) && stammtAusErzeugung(i, F, "plan"))
    .sort((a, b) => Number(b.id) - Number(a.id));
  // Dokument der Stufe ist der Fachplan: Der Plan entsteht erst in dieser Session.
  const s = await ketteSession(kette, "plan", `/techplan #${F}`, stufeStart, budgetMs, { dokId: F, ergebnisDa: () => neuePlaene().length > 0 });
  summe(s);
  if (s.ausgang !== "fertig") return s;

  const neue = neuePlaene();
  if (neue.length === 0) {
    vorgangAbschliessen(s.vorgang, { gelungen: false });
    return { ausgang: "abgebrochen", grund: t("keinPlan", { plan: kitPraefix("plan", "[Plan]") }) };
  }
  stand.id = String(neue[0].id);
  stand.weitere = neue.slice(1).map((i) => String(i.id));
  // Gelungen mit gelesener Plannummer; geschrieben hat die Session jeden neuen Plan (E9).
  vorgangAbschliessen(s.vorgang, { gelungen: true, dokumente: [stand.id, ...stand.weitere] });
  const weitere = stand.weitere.length ? t("planWeitere", { ids: stand.weitere.map((i) => "#" + i).join(", ") }) : "";
  log(t("planEntstanden", { plan: stand.id, id: F, weitere }));

  const form = await formSicherstellen(kette, stand, stufeStart, budgetMs, summe, "PLAN");
  if (form !== null) return form;

  // Eine offene Frage im Plan haelt erst nach der Pruefung an (Plan #1697, E1).
  if (stoppFragenGrund(abh.board("issue", "get", stand.id).body) !== null) log(t("planFrageWeiter", { plan: stand.id }));
  return { ausgang: "fertig", id: stand.id };
}

/**
 * Formpruefung mit Korrekturrunden (Plan #638, A7) — `null`, wenn die Kette mit dem Dokument
 * weiterlaeuft, sonst der Ausgang der Stufe.
 *
 * Das Kommando sagt "fertig", nicht die Selbstauskunft der Session, obwohl der Skill
 * selbst prueft. Jede Korrekturrunde ist eine frische Session mit genau den Verstoessen;
 * ihre Zeit zaehlt gegen dieselbe Stufe. Bleibt die Form nach den Korrekturrunden rot, gibt
 * sie den Stand weiter und traegt die Verstoesse ein (Issue #2890, Plan #2858, E12). I8 bleibt
 * der Halt am Gate der Umsetzungsstufe, I10 (Groessenmarke) ist ein Eintrag ohne Korrekturrunde.
 *
 * Jede Korrekturrunde ist ein Vorgang der Stufe `vorgangStufe` am korrigierten Dokument (Issue
 * #2486, E6, E7). Gelungen ist er, wenn die naechste Formpruefung gruen ist (E9); ohne diese
 * Pruefung — Kostenbudget, kein JSON — gelingt er nicht.
 */
async function formSicherstellen(kette, stand, stufeStart, budgetMs, summe, vorgangStufe) {
  const { budget } = kette;
  let korrektur = null;
  const korrekturAbschliessen = (gelungen) => vorgangAbschliessen(korrektur, { gelungen, dokumente: [stand.id] });
  for (;;) {
    const form = abh.boardRoh("issue", "check-form", stand.id, { cwd: kette.wt });
    if (!form.json) {
      korrekturAbschliessen(false);
      return { ausgang: "abgebrochen", grund: t("formKeinJson", { id: stand.id, text: form.text.slice(0, 200) }) };
    }
    // I8 ist kein Korrekturfall (Plan #987, E15): Die geschuetzte Datei verlangt eine
    // [Mensch]-Karte und eine Teilung, und der korrekturPrompt verbietet beides. Der Verstoss
    // steht im Protokoll, die Karte laeuft ins Gate der Umsetzungsstufe. I10 ebenso wenig: Die
    // Groessenmarke ist eine Grenze der Gruppe 2 und wird eingetragen (Plan #2858, E12).
    const verstoesseAlle = form.json.verstoesse || [];
    const geschuetzt = verstoesseAlle.filter((v) => v.gate === "I8");
    const zuKorrigieren = verstoesseAlle.filter((v) => v.gate !== "I8" && v.gate !== "I10");
    if (geschuetzt.length > 0) {
      const meldungen = geschuetzt.map((v) => `${v.gate}: ${v.meldung}`).join("; ");
      log(t("formGeschuetzt", { id: stand.id, meldungen }));
    }
    for (const v of verstoesseAlle.filter((x) => x.gate === "I10")) groesseMelden(stand.id, v.meldung);
    if (form.json.ok || zuKorrigieren.length === 0) {
      korrekturAbschliessen(true);
      log(t("formGruen", { id: stand.id }));
      // Nur Eintraege mit Baustein und Test sind Testhinweise; Abhaengigkeits-Hinweise der
      // Pakete (Plan #1057 E4) tragen keine und bleiben hier ohne Kommentar (Issue #1059).
      testhinweiseVermerken(stand.id, (form.json.hinweise || []).filter((h) => h.baustein && h.test));
      return null;
    }
    const verstoesse = zuKorrigieren.map((v) => `${v.gate}: ${v.meldung}`).join("; ");
    korrekturAbschliessen(false);
    if (stand.korrekturrunden >= budget.korrekturrunden) {
      formMelden(stand.id, budget.korrekturrunden, zuKorrigieren.length, verstoesse);
      log(t("formWeiter", { runden: stand.korrekturrunden, id: stand.id, verstoesse }));
      return null;
    }
    stand.korrekturrunden++;
    log(t("formRot", { id: stand.id, verstoesse, runde: stand.korrekturrunden, max: budget.korrekturrunden }));
    const k = await ketteSession(kette, "form", korrekturPrompt(stand.id, zuKorrigieren), stufeStart, budgetMs, { dokId: stand.id, vorgangStufe, budgetStufe: vorgangStufe.toLowerCase() });  // eslint-disable-line no-await-in-loop -- NOSONAR S9382: eine Korrekturrunde wartet auf das Urteil der vorigen
    summe(k);
    if (k.ausgang !== "fertig") return k;
    korrektur = k.vorgang;
  }
}

/** Die Form bleibt nach den Korrekturrunden rot: ein Eintrag `form` mit den Verstoessen (Gruppe 2, E12). */
function formMelden(id, runden, anzahl, verstoesse) {
  laufMeldung({
    regel: "form", gegenstand: t("meldungKarteGegenstand", { id }), text: einzeilig(t("meldungForm", { id, verstoesse })),
    grenze: t("meldungFormGrenze", { runden }), wert: t("meldungFormWert", { anzahl }),
  });
}

/**
 * I10, die Groessenmarke eines Pakets: ein Eintrag `paket-groesse` (Gruppe 2, E12). Der Wert ist
 * die erste Zahl der Meldung — der Umfang, wenn das Paket einen nennt; ohne ihn fehlt der Wert.
 */
function groesseMelden(id, meldung) {
  const umfang = /\d+/.exec(String(meldung))?.[0];
  laufMeldung({
    regel: "paket-groesse", gegenstand: t("meldungKarteGegenstand", { id }), text: einzeilig(t("meldungGroesse", { id, meldung })),
    grenze: t("meldungZeilen", { anzahl: paketGroesseMarke(ZUSTAND.config) }), ...(umfang ? { wert: t("meldungZeilen", { anzahl: umfang }) } : {}),
  });
}

/**
 * Ein Vermerk der Kette als Kommentar an `dokId` (Issue #1698, Plan #1697 E12).
 *
 * Ueber eine Datei unter `tmpdir()`, weil der Text fremde Meldungen traegt und nicht als
 * Argument an eine Kommandozeile geht; der Name aus `art`, Prozess, Dokument und Laufstempel.
 * `boardRoh` statt `board`: Ein Vermerk ist Hinweis, kein Zustand, und ein totes Board darf
 * die Kette nicht anhalten. Der Helfer wirft nie und protokolliert nicht selbst — das tut der
 * Aufrufer mit dem Ergebnis `{ ok, text }`.
 */
function kommentarVermerken(dokId, art, zeilen) {
  const pfad = join(tmpdir(), `night-${art}-${process.pid}-${dokId}-${ZUSTAND.LAUF_STEMPEL ?? abh.jetzt().getTime()}.md`);
  try {
    writeFileSync(pfad, zeilen.join("\n"), "utf-8");
    const res = abh.boardRoh("issue", "comment", String(dokId), "--text-file", pfad);
    return { ok: res.status === 0, text: String(res.text ?? "") };
  } catch (e) {
    return { ok: false, text: e.message };
  } finally {
    rmSync(pfad, { force: true });
  }
}

/** Der Anker des Kommentars mit den Testhinweisen, die nach der Planungssitzung stehen bleiben. */
export const TESTHINWEIS_ANKER = "## Testhinweise der Formpruefung";

/**
 * Die Testhinweise der Formpruefung als Kommentar am Plan (Issue #1033, Plan #1029 A10, E1).
 *
 * In der Kette reagiert die planende Sitzung selbst auf die Hinweise; was danach stehen bleibt,
 * schreibt der Runner an den Plan — nicht die Sitzung, damit der Kommentar nicht an ihrer
 * Disziplin haengt. Ein Hinweis haelt nichts an: Scheitert das Kommentieren, steht das im
 * Protokoll, und die Kette laeuft weiter. Pakete koennen Abhaengigkeits-Hinweise tragen
 * (Plan #1057 E4); die sind keine Testhinweise und werden hier nicht vermerkt — der Aufrufer
 * reicht nur Eintraege mit `baustein` und `test` weiter (Issue #1059).
 */
function testhinweiseVermerken(dokId, hinweise) {
  if (!Array.isArray(hinweise) || hinweise.length === 0) return;
  const res = kommentarVermerken(dokId, "testhinweise", [TESTHINWEIS_ANKER, "", ...hinweise.map((h) => `- ${h.meldung}`), ""]);
  if (res.ok) log(t("testhinweiseGeschrieben", { anzahl: hinweise.length, anker: TESTHINWEIS_ANKER, id: dokId }));
  else log(t("testhinweiseNicht", { id: dokId, text: res.text.slice(0, 200) }));
}

/** Der Anker des Vermerks, den ein Abbruch der Review-Stufe am Plandokument hinterlaesst. */
export const REVIEW_REST_ANKER = "## Review unvollstaendig";

/**
 * Der Vermerk am Plan, wenn die Review-Stufe zwischen Befunden und Einarbeitung abbricht
 * (Issue #654).
 *
 * Die Einarbeitung steht am Ende der Stufe, hinter Reviewer-Laeufen und Befunde-Kommentar
 * — ein Abbruch trifft deshalb fast immer genau diese Luecke. Zurueck bleibt der teuerste
 * aller Zustaende: Die Pruefung ist bezahlt, ihre Befunde stehen am Board, der Body ist
 * unveraendert und traegt keinen Marker. Wer das Dokument spaeter sichtet, sieht ein
 * ungeprueftes und prueft erneut; genau so blieb Issue #316 einen Monat lang liegen.
 *
 * Ein groesseres Zeitbudget verschiebt die Grenze, es beseitigt sie nicht — eine Spur am
 * Dokument schon. Sie aendert den Ausgang nicht: Der Abbruch bleibt ein Abbruch mit
 * seinem Grund, die Spur ist Hinweis, kein Zustand.
 */
function reviewRestVermerken(kette, planId, grund) {
  const res = kommentarVermerken(planId, "review-rest", [
    REVIEW_REST_ANKER,
    "",
    t("reviewRestGelaufen", { stempel: ZUSTAND.LAUF_STEMPEL ?? t("ohneStempel") }),
    "",
    t("reviewRestFehlt", { grund }),
    "",
    t("reviewRestWeg", { id: planId }),
    "",
  ]);
  if (res.ok) log(t("reviewRestVermerkt", { id: planId, anker: REVIEW_REST_ANKER }));
  else log(t("reviewRestNicht", { id: planId, anker: REVIEW_REST_ANKER, text: res.text.slice(0, 200) }));
}

/** Der Anker des Pruefstands, den die Kette beim Halt nach der Pruefung an den Plan schreibt (Plan #1697 E12). */
export const PRUEFSTAND_ANKER = "## Pruefstand der Kette";

/** Die ersten `n` Hex-Zeichen von SHA-256 ueber `text`. */
const hashVon = (text, n) => createHash("sha256").update(text, "utf-8").digest("hex").slice(0, n);

/**
 * Der Pruefstand eines Plan-Bodys: `rest` und `entscheidungen` (Issue #1699, Plan #1697 E6).
 *
 * Normiert vor jedem Hash — `\r\n` und `\r` zu `\n`, jede Zeile am Ende getrimmt, Leerzeilen
 * am Ende weg —, weil ein Board Zeilenenden und Leerraum aendern kann, ohne dass jemand den
 * Plan geaendert hat (`kit/night/bericht.mjs` kennt Bodys mit `\r`). Beim lokalen Tracker
 * stehen die Kommentare im Body; sie gehoeren nicht zum Plan. `rest` laesst die Inhalte von
 * `## Offene Fragen` und `## Architektonische Entscheidungen` und die Markerzeile aus, denn
 * dort schreibt der Mensch seine Antwort und die Pruefung ihren Marker. `entscheidungen`
 * traegt je nichtleere Zeile des Entscheidungsabschnitts einen Hash, damit ein Vergleich
 * Ergaenzungen von Aenderungen trennen kann.
 */
export function pruefstandVon(body) {
  const zeilen = String(body ?? "").split(LOKALER_KOMMENTARKOPF)[0].split(/\r\n|\r|\n/).map((z) => z.trimEnd());
  while (zeilen.length > 0 && zeilen.at(-1) === "") zeilen.pop();
  const rest = [];
  const entscheidungen = [];
  zeilenNachAbschnitt(zeilen, (zeile, abschnitt) => {
    if (abschnitt === "entscheidungen") {
      if (zeile !== "") entscheidungen.push(hashVon(zeile, 8));
    } else if (abschnitt === null && planReviewWert(zeile) === null) {
      rest.push(zeile);
    }
  });
  return { rest: hashVon(rest.join("\n"), 12), entscheidungen };
}

/** Der Abschnitt, den eine Kopfzeile `## …` beginnt: `fragen`, `entscheidungen` oder `null` fuer jeden anderen. */
function pruefstandAbschnitt(kopf) {
  if (OFFENE_FRAGEN_UEBERSCHRIFT.test(kopf)) return "fragen";
  if (ENTSCHEIDUNGEN_UEBERSCHRIFT.test(kopf)) return "entscheidungen";
  return null;
}

/**
 * Ruft `jeZeile(zeile, abschnitt)` fuer jede Zeile mit dem Abschnitt, in dem sie steht; eine
 * Kopfzeile `## …` ausserhalb eines Codeblocks gehoert keinem (`null`), sie zaehlt im Rest mit.
 */
function zeilenNachAbschnitt(zeilen, jeZeile) {
  const imFence = fenceLauf();
  let abschnitt = null;
  for (const zeile of zeilen) {
    if (!imFence(zeile) && ABSCHNITTS_ENDE.test(zeile)) {
      abschnitt = pruefstandAbschnitt(zeile);
      jeZeile(zeile, null);
    } else {
      jeZeile(zeile, abschnitt);
    }
  }
}

/**
 * Ob der Plan seit dem Pruefstand `alt` nur die Antwort traegt (Plan #1697 E6): `rest` gleich,
 * und die alten Entscheidungszeilen stehen in ihrer Reihenfolge als Teilfolge in den neuen.
 */
export function pruefstandUnveraendert(alt, neu) {
  if (alt.rest !== neu.rest) return false;
  let i = 0;
  for (const h of neu.entscheidungen) if (i < alt.entscheidungen.length && h === alt.entscheidungen[i]) i++;
  return i === alt.entscheidungen.length;
}

/**
 * Der Pruefstand als Kommentar am Plan (Plan #1697 E6, E9, E12): Marker, Pruefer der Kette
 * (leer bei Vorgabe des Projekts), `rest` und die Entscheidungs-Hashes. Wirft nie — der
 * Pruefstand darf den Halt nicht verhindern; ob er steht, sagt die Rueckgabe.
 */
export function pruefstandVermerken(kette, planId, body) {
  const stand = pruefstandVon(body);
  const res = kommentarVermerken(planId, "pruefstand", [
    PRUEFSTAND_ANKER,
    "",
    `Plan-Review: ${planReviewWert(body) ?? ""}`,
    `Prüfer: ${kette?.planReviewer ?? ""}`,
    `Rest: ${stand.rest}`,
    `Entscheidungen: ${stand.entscheidungen.join(" ")}`,
    "",
  ].map((z) => z.trimEnd()));
  if (res.ok) log(t("pruefstandVermerkt", { id: planId, anker: PRUEFSTAND_ANKER }));
  else log(t("pruefstandNicht", { id: planId, anker: PRUEFSTAND_ANKER, text: res.text.slice(0, 200) }));
  return res.ok;
}

/** Der Wert der Zeile `name:` eines Kommentars, am Ende getrimmt — `null` ohne die Zeile. */
function zeilenWert(kommentar, name) {
  const zeile = kommentar.split(/\r\n|\r|\n/).find((z) => z.startsWith(`${name}:`));
  return zeile === undefined ? null : zeile.slice(name.length + 1).trim();
}

/** Der juengste Pruefstand am Plan — `null` ohne Kommentar mit dem Anker (Plan #1697 E7). */
export function pruefstandLesen(plan) {
  const kommentar = kommentareVon(plan).findLast((k) => k.trimStart().startsWith(PRUEFSTAND_ANKER));
  if (kommentar === undefined) return null;
  return {
    planReview: zeilenWert(kommentar, "Plan-Review") ?? "",
    pruefer: zeilenWert(kommentar, "Prüfer") ?? "",
    rest: zeilenWert(kommentar, "Rest") ?? "",
    entscheidungen: (zeilenWert(kommentar, "Entscheidungen") ?? "").split(/\s+/).filter(Boolean),
  };
}

/**
 * Ob die Antwort den Plan ueber das Eintragen hinaus geaendert hat (Plan #1697 E6, E7).
 *
 * Gilt nur der juengste Pruefstand und nur, wenn sein Marker dem im Body gleicht; ohne ihn
 * gilt der Plan als unveraendert — ein Plan aus einem frueheren Lauf oder einer von Hand
 * neu geprueften bekaeme sonst eine Pruefung, die niemand bestellt hat. `melden: false`
 * laesst die Protokollzeile weg, fuer eine Vorfrage, nach der die Ergebnisregel sie schreibt.
 */
export function pruefstandVeraltet(plan, { melden = true } = {}) {
  const stand = pruefstandLesen(plan);
  const marker = planReviewWert(plan?.body);
  if (!stand || marker === null || stand.planReview !== marker) return false;
  if (pruefstandUnveraendert(stand, pruefstandVon(plan?.body))) return false;
  if (melden) log(t("pruefstandVeraltetLog", { id: plan?.id }));
  return true;
}

/**
 * Stufe Review: /issue-review am Plan, danach der Halt vor dem Schnitt (Plan #638, A8, A16;
 * Plan #1697, E1, E5, E9).
 *
 * Nach der fertigen Sitzung zuerst die offene Frage im Body — ob sie schon im Plan stand oder
 * erst die Pruefung sie eintrug —, mit dem Pruefstand am Plan; danach `kit:klaeren` wie bisher.
 * `planReviewer` ersetzt `kette.planReviewer` fuer `KIT_PLAN_REVIEWER` (genutzt vom Neustart).
 */
async function stufeReview(kette, planId, { planReviewer = kette.planReviewer } = {}) {
  const { budget } = kette;
  const stand = { dauerMs: 0, kennzahlen: null, marker: false };
  kette.stufen.review = stand;
  const vorher = abh.board("issue", "get", planId);
  log(t("reviewStart", { id: planId, minuten: budget.reviewMin }));
  // Ergebnis der Stufe ist eine Marker-Zeile, die nach der Session da und anders als vorher
  // ist — neu oder mit neuem Datum (Issue #1207). Das Label `review:fertig` taugt dafuer
  // nicht: Es kann von einer frueheren Pruefung stehen.
  const markerNeu = () => {
    const wert = planReviewWert(abh.board("issue", "get", planId).body);
    return wert !== null && wert !== planReviewWert(vorher.body);
  };
  const s = await ketteSession(kette, "review", `/issue-review #${planId}`, abh.jetzt().getTime(), budget.reviewMin * 60 * 1000, {
    dokId: planId, ergebnisDa: markerNeu, extraEnv: planReviewer ? { KIT_PLAN_REVIEWER: String(planReviewer) } : undefined,
  });
  stand.dauerMs = s.dauerMs;
  stand.kennzahlen = s.kennzahlen;
  if (s.ausgang !== "fertig") {
    // Auch beim Abbruch wird nachgesehen, was in der bezahlten Zeit entstanden ist.
    const rest = abh.board("issue", "get", planId);
    reviewVorgangAbschliessen(s.vorgang, vorher, rest, false);
    if (kette.karte) prueferVorgaengeBuchen(kette.karte.id, neueKommentare(vorher, rest), planId);
    stand.marker = hatPlanReviewMarker(rest.body);
    // Der eigene Vermerk der wartenden Sitzung zaehlt hier nicht (Issue #778): Er ist in
    // genau diesem Zweig kurz zuvor an den Plan gegangen, und ohne den Ausschluss
    // behauptete die Spur daneben, es lägen Reviewer-Befunde am Dokument.
    const fremde = neueKommentare(vorher, rest).filter((k) => !String(k).includes(WARTEND_ANKER));
    if (!stand.marker && fremde.length > 0) reviewRestVermerken(kette, planId, s.grund);
    return s;
  }
  const nachher = abh.board("issue", "get", planId);
  reviewVorgangAbschliessen(s.vorgang, vorher, nachher, hatPlanReviewMarker(nachher.body) || hatFachplanReviewMarker(nachher.body));
  if (kette.karte) prueferVorgaengeBuchen(kette.karte.id, neueKommentare(vorher, nachher), planId);
  stand.marker = hatPlanReviewMarker(nachher.body);
  const grund = stoppFragenGrund(nachher.body);
  if (grund !== null) {
    // Scheitert der Vermerk, bleibt der Halt; das Protokoll nennt es.
    pruefstandVermerken(kette, planId, nachher.body);
    return { ausgang: "angehalten", grund: t("stoppFrageGeprueft", { plan: planId }), dokId: planId, frage: abschnittText(nachher.body, OFFENE_FRAGEN_UEBERSCHRIFT) || grund };
  }
  if (hatKlaerenLabel(nachher)) {
    const neue = neueKommentare(vorher, nachher);
    return { ausgang: "angehalten", grund: t("reviewStoppFrage", { id: planId }), dokId: planId, frage: neue.at(-1) ?? t("letzterKommentar", { id: planId }) };
  }
  log(t("reviewDurch", { id: planId, marker: stand.marker ? t("reviewMarker") : "" }));
  return { ausgang: "fertig" };
}

/**
 * Der Vorgang der Review-Session (Issue #2486, E9): gelungen mit dem Marker `Plan-Review:` oder
 * `Fachplan-Review:` im Body, geschrieben hat sie den Plan nur, wenn sich sein Body geaendert hat.
 * Der Vorgang eines Abbruchs ist schon als nicht gelungen abgeschlossen; `gelungen` ist dann false.
 */
function reviewVorgangAbschliessen(vorgang, vorher, nachher, gelungen) {
  const geschrieben = String(nachher?.body ?? "") !== String(vorher?.body ?? "");
  vorgangAbschliessen(vorgang, { gelungen, dokumente: geschrieben ? [nachher.id] : [] });
}

/**
 * Stufe Pakete: /issues am Plan, Formpruefung je Paket, Halt am Kommentar (Plan #638, A7, E2).
 *
 * Ergebnis sind nur Karten mit `Plan: Issue #M` (E2); andere neue Karten stehen als
 * `nichtZuordenbar` in der Einheit. Kein Paket und ein Kommentar `Kein Eingang für
 * /issues` am Plan heisst angehalten; kein Paket ohne den Kommentar heisst abgebrochen.
 */
async function stufePakete(kette, planId) {
  const { budget } = kette;
  const stufeStart = abh.jetzt().getTime();
  const budgetMs = budget.paketeMin * 60 * 1000;
  const stand = { ids: [], nichtZuordenbar: [], dauerMs: 0, kennzahlen: null, korrekturrunden: 0 };
  kette.stufen.pakete = stand;
  const summe = (s) => { stand.dauerMs += s.dauerMs; stand.kennzahlen = kennzahlenAddieren(stand.kennzahlen, s.kennzahlen); };

  const vorherIds = new Set(abh.board("issue", "list").map((i) => String(i.id)));
  const vorherPlan = abh.board("issue", "get", planId);
  log(t("paketeStart", { id: planId, minuten: budget.paketeMin }));
  const paketeEntstanden = () => abh.board("issue", "list").some((i) => !vorherIds.has(String(i.id)) && stammtAusErzeugung(i, planId, "issue"));
  const s = await ketteSession(kette, "pakete", `/issues #${planId}`, stufeStart, budgetMs, { dokId: planId, ergebnisDa: paketeEntstanden });
  summe(s);
  if (s.ausgang !== "fertig") return s;

  const neue = abh.board("issue", "list").filter((i) => !vorherIds.has(String(i.id)));
  const pakete = neue.filter((i) => stammtAusErzeugung(i, planId, "issue"));
  stand.ids = pakete.map((i) => String(i.id));
  stand.nichtZuordenbar = neue.filter((i) => !stammtAusErzeugung(i, planId, "issue")).map((i) => String(i.id));
  // Gelungen mit mindestens einem Paket; geschrieben hat die Session jede neue Karte (E9).
  vorgangAbschliessen(s.vorgang, { gelungen: pakete.length > 0, dokumente: [...stand.ids, ...stand.nichtZuordenbar] });
  if (stand.nichtZuordenbar.length > 0) {
    log(t("nichtZuordenbar", { id: planId, ids: stand.nichtZuordenbar.map((i) => "#" + i).join(", ") }));
  }
  if (pakete.length === 0) {
    const nachherPlan = abh.board("issue", "get", planId);
    const halt = neueKommentare(vorherPlan, nachherPlan).find((k) => erkenneMarker(String(k)) === "issuesHalt");
    if (halt) {
      // Die Frage steht im Plan (Plan #2310, A9); der Kommentar traegt sie nur, wenn der Abschnitt
      // keine nennt, etwa bei einem offenen Vertrag.
      const frage = stoppFragenGrund(nachherPlan.body) === null ? halt : abschnittText(nachherPlan.body, OFFENE_FRAGEN_UEBERSCHRIFT) || halt;
      return { ausgang: "angehalten", grund: t("paketeStoppFrage", { id: planId }), dokId: planId, frage };
    }
    return { ausgang: "abgebrochen", grund: t("keinPaket", { id: planId }) };
  }
  log(t("paketeAusPlan", { id: planId, ids: stand.ids.map((i) => "#" + i).join(", ") }));

  // Formpruefung je Paket, mit demselben Korrekturbudget je Dokument wie beim Plan.
  for (const id of stand.ids) {
    const paketStand = { id, korrekturrunden: 0 };
    const form = await formSicherstellen(kette, paketStand, stufeStart, budgetMs, summe, "PAKETE");  // eslint-disable-line no-await-in-loop -- NOSONAR S9382: Sitzungen laufen einzeln, das Korrekturbudget zaehlt ueber alle Pakete
    stand.korrekturrunden += paketStand.korrekturrunden;
    if (form !== null) return form;
  }
  festgeschriebenAbgleichen(stand, planId);
  return { ausgang: "fertig", ids: stand.ids };
}

/**
 * Nach dem Schnitt die Stellen des festgeschriebenen Verhaltens vergeben (Issue #2985, Plan
 * #2669 A5, E3): `issue pinned-coverage <plan> --fix`. Die Stellen ohne Paket — eine Text- oder
 * Verweis-Stelle, die keine Aufgabe nennt — stehen in `stand.festgeschrieben.ohnePaket` und
 * damit je als Zeile im Bericht der Stufe. Scheitert der Abgleich, haelt die Kette nicht an: Der
 * Grund steht im Protokoll und unter `stand.festgeschrieben.fehler`.
 */
function festgeschriebenAbgleichen(stand, planId) {
  let res;
  try {
    res = abh.boardRoh("issue", "pinned-coverage", String(planId), "--fix");
  } catch (e) {
    res = { status: 1, json: null, text: e.message };
  }
  if (res?.status !== 0 || !res.json) {
    stand.festgeschrieben = { fehler: String(res?.text ?? "").slice(0, 300) };
    log(t("festgeschriebenFehler", { id: planId, grund: stand.festgeschrieben.fehler }));
    return;
  }
  const ohnePaket = (res.json.ohnePaket ?? []).map(({ pfad, art }) => ({ pfad, art }));
  stand.festgeschrieben = { form: res.json.form ?? null, geschrieben: res.json.geschrieben ?? [], ohnePaket };
  log(t("festgeschriebenVergeben", { id: planId, geschrieben: stand.festgeschrieben.geschrieben.length, ohne: ohnePaket.length }));
}

/**
 * Stufe Abdeckung: eine lesende Session haelt die Pakete gegen den Fachplan (Plan #638, A9),
 * beim Plan ohne fachliche Anforderung gegen den Plan (Plan #1645, E4).
 *
 * Ihr Text kommt aus dem `result`-Ereignis. Fehlstart oder fehlender Text lassen die Kette
 * trotzdem `fertig` enden — die Abdeckung ist eine Auskunft, kein Tor (Kriterium 5); der Grund
 * steht an der Stufe. Zeit- und Kostenbudget melden nur (Issue #2890).
 */
async function stufeAbdeckung(kette, fachplanId, planId, paketIds) {
  const { budget } = kette;
  const stand = { dauerMs: 0, kennzahlen: null, text: null };
  kette.stufen.abdeckung = stand;
  const vorherKarten = abh.board("issue", "list").length;
  // Die Schreibprobe liest die Wurzel: beim Plan ohne Anforderung den Plan selbst.
  const vorherFachplan = abh.board("issue", "get", fachplanId);
  // Beim Plan ohne Anforderung haelt die Abdeckung gegen den Plan (Plan #1645, E4).
  const ohne = kette.ohneAnforderung === true;
  log(ohne
    ? t("abdeckungStartPlan", { id: planId, minuten: budget.abdeckungMin })
    : t("abdeckungStart", { id: fachplanId, minuten: budget.abdeckungMin }));
  const prompt = ohne ? abdeckungPlanPrompt(planId, paketIds) : abdeckungPrompt(fachplanId, planId, paketIds);
  const s = await ketteSession(kette, "abdeckung", prompt, abh.jetzt().getTime(), budget.abdeckungMin * 60 * 1000);
  stand.dauerMs = s.dauerMs;
  stand.kennzahlen = s.kennzahlen;
  if (s.ausgang !== "fertig") {
    stand.grund = s.grund;
    log(t("abdeckungOhneText", { grund: s.grund }));
    return { ausgang: "fertig" };
  }
  // Gelungen mit einem Text; ohne ihn traegt die Stufe einen Grund (E9).
  vorgangAbschliessen(s.vorgang, { gelungen: leseErgebnisText(s.res.stdout) !== null });
  stand.text = leseErgebnisText(s.res.stdout);
  if (stand.text === null) {
    stand.grund = t("abdeckungKeinText");
    log(t("abdeckungOhneText", { grund: stand.grund }));
  }
  // Der Prompt verbietet Schreiben; ein Verstoss ist ein Befund fuer den Bericht, kein
  // Grund, die Pakete zu verwerfen.
  const nachherKarten = abh.board("issue", "list").length;
  const nachherFachplan = abh.board("issue", "get", fachplanId);
  if (nachherKarten !== vorherKarten || neueKommentare(vorherFachplan, nachherFachplan).length > 0) {
    kette.abdeckungSchrieb = true;
    log(t("abdeckungSchrieb"));
  }
  return { ausgang: "fertig" };
}

// --- Stufe Umsetzung, nur unter Variante B (Plan #691, E4-E8, E11, E14, E16-E18) ---

/** Der Kommentar an einem selbst gezogenen Paket, das nicht in In review endet (E7). */
const umsetzungRueckstellung = () => t("umsetzungRueckstellung");

/** Der Grund, mit dem ein bereits von der Session zurueckgelegtes Paket im Bericht steht. */
const umsetzungSchonZurueck = () => t("umsetzungSchonZurueck");

/**
 * Bucht die Kosten der eben gelaufenen Runde auf die Kette.
 *
 * Die Kennzahlen stehen in der Einheit, die `laufeRunde` ohnehin anlegt — der
 * Session-Strom wird kein zweites Mal gelesen, und `laufeRunde` bleibt unveraendert (E8).
 * Ohne Ergebnisstand zaehlt die Runde als nicht gemessen, wie jede Session ohne Kennzahl.
 */
function rundeVerbuchen(kette, id) {
  const einheit = ZUSTAND.LAUF?.einheiten.findLast((e) => e.id === String(id));
  kostenAddieren(kette.kosten, einheit?.kennzahlen);
}

/**
 * Der Endstand jedes selbst gezogenen Pakets — die Rueckstellpflicht aus E7.
 *
 * Genau eine Stelle entscheidet, in welche Liste ein gezogenes Paket faellt, und sie
 * fragt dafuer das Board, nicht den Rueckgabewert der Runde: Sie laeuft auch nach einem
 * Wurf und nach einem harten Stopp, wo es keinen Rueckgabewert gibt.
 *
 * Was in Backlog liegt, bleibt liegen — ein angehaltenes Paket hat die Session selbst
 * dorthin geschoben und kommentiert, ein zweiter Kommentar waere die zweite Wahrheit
 * ueber denselben Vorgang. Pakete, die der Runner nicht gezogen hat, sind hier nie
 * dabei. `boardRoh` statt `board`: Ein toter Tracker darf diesen Aufraeumschritt nicht
 * in einen Prozessabbruch verwandeln, der den eigentlichen Fehler verschluckt.
 *
 * Ein umgesetztes Paket traegt zusaetzlich `stufe`, `stufeVerwendet` und `modell` —
 * dieselben Werte, die `laufeRunde` in der Paket-Einheit ablegt (Issue #713). Die
 * Paket-Einheit steht in `LAUF.einheiten`; ohne sie (Dry-Run, toter Ergebnisstand)
 * tragen alle drei `null`.
 *
 * Ein Paket, das die Bremse beendet hat, faellt in die eigene Liste `festgefahren` mit
 * Pruefung, Fehler und Versuchen (Issue #1391, Plan #1386, E13) — auch das liest die
 * Paket-Einheit, wie fuer `umgesetzt`. Unter "nicht begonnen" verloere der Bericht, woran
 * es hing; seine Karte hat der Runner schon mit Vermerk nach Backlog gelegt.
 */
function paketeAbschliessen(stand, gezogen) {
  stand.festgefahren ??= [];
  for (const id of gezogen) {
    const status = leseKarte(id)?.status ?? null;
    const einheit = ZUSTAND.LAUF?.einheiten.findLast((e) => e.id === String(id));
    // Nur in Backlog: Liegt die Karte woanders, gilt weiter die Rueckstellpflicht darunter.
    if (status === "backlog" && einheit?.ausgang === "festgefahren" && einheit.festgefahren) {
      const { pruefung, fehler, versuche } = einheit.festgefahren;
      stand.festgefahren.push({ id, pruefung, fehler, versuche });
      continue;
    }
    if (status === "in_review") {
      stand.umgesetzt.push({
        id, stufe: einheit?.stufe ?? null, stufeVerwendet: einheit?.stufeVerwendet ?? null, modell: einheit?.modell ?? null,
        effort: einheit?.effort ?? null,
      });
      continue;
    }
    if (stand.angehalten.includes(id)) continue;
    // Ein wartendes Paket bleibt in Ready (Issue #2556, E10): Es ist fertig und wartet auf seine Uebernahme.
    if (status === "ready" && (stand.wartend ?? []).some((w) => w.id === String(id))) continue;
    paketZurueckstellen(stand, id, status, einheit);
  }
}

/**
 * Ein gezogenes Paket ohne In-review-Ergebnis: Liegt es schon in Backlog, nur in die Liste; sonst
 * mit Kommentar zurueck nach Backlog. Wurde es beim Uebernehmen zurueckgestellt (Kriterium 5 aus
 * #2506, Issue #2556), geht der Grund des Kerns in den Bericht.
 */
function paketZurueckstellen(stand, id, status, einheit) {
  if (status === "backlog") {
    stand.zurueckgestellt.push({ id, grund: umsetzungSchonZurueck() });
    return;
  }
  const uebernahme = einheit?.zusammenfuehrung === "zurueckgestellt" && einheit.grund ? einheit.grund : null;
  stand.zurueckgestellt.push({ id, grund: uebernahme ?? t("rundeEndeteIn", { status: status ?? t("statusUnbekannt") }) });
  abh.boardRoh("issue", "comment", id, "--text", umsetzungRueckstellung());
  const move = abh.boardRoh("issue", "move", id, "backlog");
  log(move.status === 0
    ? t("paketZurueckgestellt", { id })
    : t("paketNichtZurueck", { id, text: move.text.slice(0, 200) }));
}

/** Die nicht begonnenen Pakete ueber alle Ketten des Laufs — fuer die Schlusszeile (Issue #1170). */
let NICHT_BEGONNEN_GESAMT = 0;

/** Die offenen Menschenschritte ueber alle Ketten des Laufs — fuer die Schlusszeile (Issue #1281). */
const MENSCHENSCHRITTE_OFFEN = new Set();

/** Die Menschenschritte und Pakete daran ueber alle wartenden Ketten des Laufs — fuer die Schlusszeile (Plan #3331, E4). */
const WARTET_AUF_DICH = { ids: new Set(), haengen: new Set() };

/**
 * Fuehrt Pakete als nicht begonnen mit ihrem Grund — im Bericht und im Protokoll. `zusatz`
 * traegt, was `wartendeMenschenschritte` liest (Issue #1281): `mensch` beim Menschenschritt,
 * `unmet` bei unerfuellten Abhaengigkeiten.
 */
function paketeNichtBegonnen(stand, ids, grund, zusatz = {}) {
  for (const id of ids) {
    stand.nichtBegonnen.push({ id: String(id), grund, ...zusatz });
    NICHT_BEGONNEN_GESAMT++;
    if (zusatz.mensch) MENSCHENSCHRITTE_OFFEN.add(String(id));
    log(t("paketNichtBegonnen", { id, grund }));
  }
}

/**
 * Was ein Gate fuer `wartendeMenschenschritte` am Eintrag hinterlaesst (Issue #1281): den
 * Menschenschritt an derselben Pruefung wie das Gate, nicht am Grundtext, sonst die
 * unerfuellten Abhaengigkeiten.
 */
/**
 * Am Board wie im Einzellauf (E9, E14), nur ohne Move — das Paket steht schon in Backlog. Eine
 * Karte, die ein anderer lebender Lauf haelt (Plan #1404, E5), bekommt nur die Logzeile.
 */
function gateVermerken(karte, id, gate) {
  if (gate.art === "geschuetzt" || gate.auslassen) log(gate.log);
  if (gate.art === "geschuetzt") {
    geschuetztAmBoardVermerken(karte, gate);
  } else if (gate.unmet) {
    const res = abh.boardRoh("issue", "comment", id, "--text", gateVermerk(gate));
    if (res.status !== 0) log(t("abhaengigkeitNicht", { id, text: res.text.slice(0, 200) }));
  } else if (isStapel(karte.title)) {
    stapelZurueckstellen(karte, id, gate);
  }
}

/**
 * Die Karte eines Stapels unter den Paketen (Issue #3630, Plan #3395 E1): der Kommentar wie im
 * Einzellauf, und liegt sie in Ready, geht sie zurueck nach Backlog. Ein Fehlschlag haelt nichts an.
 */
function stapelZurueckstellen(karte, id, gate) {
  const zuege = [["comment", id, "--text", gateVermerk(gate)]];
  if (karte.status === "ready") zuege.push(["move", id, "backlog"]);
  for (const zug of zuege) {
    const res = abh.boardRoh("issue", ...zug);
    if (res.status !== 0) log(t("stapelNicht", { id, text: res.text.slice(0, 200) }));
  }
}

/**
 * Den Kommentar an einem abhaengigen Paket schreibt die Stufe erst an ihrem Ende (Plan #3331, E14):
 * Wird sein Menschenschritt im Lauf erledigt, setzt sie es noch um. Jedes andere Gate wie bisher sofort.
 */
function gateVermerkenOderAufschieben(lauf, karte, id, gate) {
  if (lauf.gateAmEnde && gate.unmet && gate.art !== "geschuetzt") lauf.gateAmEnde.set(String(id), { karte, gate });
  else gateVermerken(karte, id, gate);
}

function gateZusatz(karte, gate) {
  if (isMensch(karte.title)) return { mensch: true };
  return gate.unmet ? { unmet: gate.unmet.map(String) } : {};
}

/**
 * Der Grund, aus dem vor dem naechsten Paket keine Session mehr startet — `null`, solange
 * der Kostendeckel reicht (unter Variante B `kostenUsdB`).
 *
 * Nur der Kostendeckel beginnt kein weiteres Paket (Issue #2890, Plan #2858, E7); das begonnene
 * laeuft zu Ende, und ein Eintrag nennt Deckel und Kosten. Das Zeitbudget der Stufe haelt den
 * Beginn nicht mehr auf (E6): Ist es ueberschritten, steht ein Eintrag `zeit-stufe` in der
 * Sammelmeldung. Mit ihm entfaellt die Reserve fuer den Integrationslauf (Issue #1985): Sie hielt
 * Zeit zurueck, die nichts mehr begrenzt.
 */
export function umsetzungBudgetGrund(kette, lauf) {
  stufenZeitMelden(kette, "umsetzung", lauf.stufeStart, lauf.budgetMs);
  const deckel = kettenKostendeckel(kette);
  if (kette.kosten.kostenSumme > deckel) {
    kostenMelden(kette);
    return t("umsetzungKosten", { summe: kette.kosten.kostenSumme.toFixed(2), deckel });
  }
  return null;
}

/**
 * Der Vermerk am Paket, das auf einen Push wartet (Issue #1170) — sonst saehe der Mensch am
 * Board nur ein ausgelassenes Paket. Je Lauf hoechstens einer: Traegt der letzte Kommentar
 * der Karte schon denselben Vermerk, liefert die Funktion `null`.
 */
export function pushVermerk(karte, verweise) {
  const text = vermerkBauen({
    was: t("poPushWartenWas"),
    handlungen: [t("poPushWartenHandlung")],
    einzelheiten: t("pushVermerk", { verweise }),
  });
  return kommentareVon(karte).at(-1)?.trim() === text ? null : text;
}

/** Schreibt den Push-Vermerk an die Karte; ein Fehlschlag haelt den Lauf nicht an. */
function wartenAmBoardVermerken(karte, verweise) {
  const text = pushVermerk(karte, verweise);
  if (text === null) return;
  const res = abh.boardRoh("issue", "comment", String(karte.id), "--text", text);
  if (res.status !== 0) log(t("pushVermerkNicht", { id: karte.id, text: res.text.slice(0, 200) }));
}

/**
 * Ein Paket der Stufe umsetzung: pruefen, ziehen, Runde fahren, verbuchen.
 *
 * Rueckgabe ist `null`, solange die Stufe weiterlaufen kann — sonst der Grund ihres
 * Abbruchs. Das Paket wird erst UNMITTELBAR vor seiner Session gezogen (E5), und die
 * Gates laufen VOR dem Zug (E6): Ein angehaltenes oder gescheitertes Paket steht in
 * Backlog, damit ist jede `Issue #N`-Referenz auf es unerfuellt und die abhaengigen
 * fallen hier von selbst heraus. Bei `issueReview.requiredBeforeReady` faellt so jedes
 * Paket heraus und die Kette auf Variante A zurueck (E18).
 *
 * An die Kette bindet sie nichts (Issue #2138): `kette` braucht nur `args` und `kosten`, so setzt
 * auch die Reparaturschleife der Vorbereitung ihre Karten damit um. Mit `arbeitsbaum` laeuft die
 * Runde dort statt im Verzeichnis des Prozesses (Issue #2153, E10): der Reparaturlauf im Worktree
 * des Kreislaufs.
 */
export async function umsetzePaket(kette, id, lauf, zaehler, { arbeitsbaum = null } = {}) {
  const karte = leseKarte(id);
  if (!karte) {
    paketeNichtBegonnen(lauf.stand, [id], t("karteNichtLesbar"));
    return null;
  }
  const gate = pruefeIssueGates(karte);
  if (gate) {
    gateVermerkenOderAufschieben(lauf, karte, id, gate);
    paketeNichtBegonnen(lauf.stand, [id], (gate.kommentar ?? gate.log).replace(/^(?:Nachtlauf|Night run):\s*/, ""), gateZusatz(karte, gate));
    return null;
  }
  // Wartet das Paket auf einen Push (Issue #1104), zieht die Kette es nicht nach Ready: Es
  // bleibt sichtbar wartend in Backlog, und Pakete, die von ihm abhaengen, fallen ueber
  // ihre Gates von selbst heraus.
  const push = wartetAufPush(karte.body);
  if (push.length > 0) {
    const verweise = push.map((n) => "Issue #" + n).join(", ");
    paketeNichtBegonnen(lauf.stand, [id], t("wartetAufPush", { verweise }));
    wartenAmBoardVermerken(karte, verweise);
    return null;
  }

  // Eine Fundkarte des Code-Reviews zieht das Kit nie nach Ready (Regel `R-publish-run-findings`,
  // Issue #3281): Sie geht aus dem Backlog nach In progress, und die Session beginnt sie dort.
  const fundBehebung = traegtLabel(karte.labels, "reviewFinding");
  abh.board("issue", "move", id, fundBehebung ? "in_progress" : "ready");
  lauf.gezogen.add(id);
  log(t(fundBehebung ? "fundkarteGezogen" : "paketGezogen", { id, zaehler }));
  // Test-Hook wie NIGHT_MELDEN_ERZWINGEN: Von aussen laesst sich hier sonst keine
  // Ausnahme ausloesen, und der Wurf-Pfad der Rueckstellpflicht bliebe ungeprueft —
  // genau der Pfad, der ein Paket in Ready zuruecklassen wuerde.
  if (process.env.NIGHT_KETTE_WURF === id) throw new Error(`Test-Hook NIGHT_KETTE_WURF bei Paket #${id}`);

  // Unter Variante B stehen die Anlaeufe an der Karte, mit der die Kette begann (Issue #2488,
  // Plan #2481, E5); der Reparaturlauf hat keine, dort stehen sie am Paket.
  const vorgang = kette.karte ? { einheit: String(kette.karte.id) } : undefined;
  const ausgang = await imArbeitsbaum(arbeitsbaum,
    () => abh.runde({ id, title: karte.title, labels: karte.labels, ...(fundBehebung ? { fundBehebung } : {}) }, kette.args, lauf.salvageAttempted, lauf.pruefungen, vorgang));
  rundeVerbuchen(kette, id);
  // Die Eintraege des Pakets fuer die Sammelmeldung (Issue #2891, Plan #2858, E4): wie im Lauf ueber
  // Ready aus Zusammenfassung und Abschlussbericht, hier ohne dessen Schleife.
  eintraegeDerKarte(id, lauf.pruefungen?.at(-1), ausgang === "erfolg");
  // Die Umsetzungsstufe laeuft nicht durch `laufEndetNachRunde` und sichert selbst (Issue #2469,
  // Plan #2461 E9). Ein Reparaturlauf im Arbeitsbaum sichert nicht: Dort rueckt der lokale
  // `mainBranch` nicht vor.
  // Danach in Pro mit Build-Dienst die Uebertragung (Issue #3245, Plan #3219, E2).
  if (ausgang === "erfolg" && !arbeitsbaum) {
    await sichernNachPaket(lauf, id);
    await uebertragungNachPaket(kette.repoRoot, id, { abschluss: abh.abschluss, starten: abh.uebertragung });
  }
  if (ausgang === "angehalten") {
    lauf.stand.angehalten.push(id);
    // Die Art je Paket (Issue #1050): Stufengrund und Bericht nennen sie.
    lauf.stand.haltArten[id] = rundenMerker().haltArt ?? "klaeren";
  }
  return ausgang === "hardStop" ? t("harterStopp", { id }) : null;
}

/**
 * Der Stufengrund einer Umsetzung mit angehaltenen Paketen, je Art des Halts (Issue #1050,
 * E12) — dazu die Art der Stufe: `klaeren`, sobald ein Paket an einer Stopp-Frage haelt,
 * sonst `geschuetzt`. Ein Paket ohne vermerkte Art (Stand von vor #1050) zaehlt als
 * Stopp-Frage, wie es damals verbucht wurde.
 */
export function umsetzungHaltGrund(stand) {
  const art = (id) => stand.haltArten?.[id] ?? "klaeren";
  const teile = [];
  for (const [a, text] of [["klaeren", t("haeltKlaeren")], ["geschuetzt", t("haeltGeschuetzt")]]) {
    const ids = stand.angehalten.filter((id) => art(id) === a);
    if (ids.length > 0) teile.push(`${ids.map((id) => "#" + id).join(", ")} ${text}`);
  }
  return {
    grund: t("haltGrund", { teile: teile.join("; ") }),
    haltArt: stand.angehalten.some((id) => art(id) === "klaeren") ? "klaeren" : "geschuetzt",
  };
}

/**
 * Fuehrt `fn` mit `arbeitsbaum` als Arbeitsverzeichnis aus und kehrt danach zurueck, auch nach
 * einem Wurf (Issue #2153). Ohne Arbeitsbaum bleibt es beim Verzeichnis des Prozesses.
 */
export async function imArbeitsbaum(arbeitsbaum, fn) {
  if (!arbeitsbaum) return fn();
  const vorher = process.cwd();
  process.chdir(arbeitsbaum);
  try {
    return await fn();
  } finally {
    process.chdir(vorher);
  }
}

/**
 * Die Pakete der Reihe nach (E16), bis eines hart stoppt oder der Kostendeckel erreicht ist. Danach
 * wartet die Stufe auf einen offenen Menschenschritt, an dem noch Pakete haengen, und setzt die frei
 * gewordenen ueber denselben Weg um (Plan #3331, E6, E14). Die Gate-Kommentare an abhaengigen Paketen
 * stehen erst am Ende, nur an denen, die dann noch warten.
 */
async function umsetzungSchleife(kette, paketIds, lauf) {
  return mitGateAmEnde(lauf, async () => {
    const ergebnis = await paketeDerReihe(kette, paketIds, lauf);
    if (ergebnis.ausgang !== "fertig") return ergebnis;
    return menschenschritteAbwarten(kette, lauf, (ids) => paketeDerReihe(kette, ids, lauf));
  });
}

/**
 * Faehrt `fn` mit aufgeschobenen Gate-Kommentaren an abhaengigen Paketen (Plan #3331, E14) und
 * schreibt sie danach, auch nach einem Wurf — beide Wege der Stufe umsetzung.
 */
async function mitGateAmEnde(lauf, fn) {
  lauf.gateAmEnde = new Map();
  try {
    return await fn();
  } finally {
    gateAmEndeVermerken(lauf);
  }
}

/** Die Gate-Kommentare, die `umsetzePaket` aufgeschoben hat — nur an Paketen, die noch warten (E14). */
function gateAmEndeVermerken(lauf) {
  for (const [id, { karte, gate }] of lauf.gateAmEnde ?? []) {
    if (lauf.stand.nichtBegonnen.some((e) => e.id === id && e.unmet)) gateVermerken(karte, id, gate);
  }
  lauf.gateAmEnde = null;
}

/** Der Kern von `umsetzungSchleife`: die Pakete `paketIds` der Reihe nach. */
async function paketeDerReihe(kette, paketIds, lauf) {
  for (let i = 0; i < paketIds.length; i++) {
    const budgetGrund = umsetzungBudgetGrund(kette, lauf);
    if (budgetGrund) {
      paketeNichtBegonnen(lauf.stand, paketIds.slice(i), budgetGrund);
      break;
    }
    const stopp = await umsetzePaket(kette, String(paketIds[i]), lauf, `${i + 1}/${paketIds.length}`);  // eslint-disable-line no-await-in-loop -- NOSONAR S9382: Pakete laufen einzeln in der Hauptkopie
    if (stopp) {
      paketeNichtBegonnen(lauf.stand, paketIds.slice(i + 1), t("frueherGestoppt"));
      return { ausgang: "abgebrochen", grund: stopp };
    }
  }
  return { ausgang: "fertig" };
}

/**
 * Wartet nach den unabhaengigen Paketen auf die offenen Menschenschritte, an denen noch Pakete
 * haengen (Plan #3331, E6; Fachplan #2161, Kriterium 6) — nur, solange der Kostendeckel reicht und
 * nach dieser Kette keine weitere im Lauf aussteht; eine solche endet `wartet` und wird beim naechsten
 * Start fortgesetzt. Grenze ist der Rest von `night.chain.implementationMin` ab Beginn der Stufe.
 *
 * Waehrend des Wartens ist die Umsetzungssperre frei, danach nimmt die Stufe sie ueber
 * `aufUmsetzungWarten` neu. Nach jedem erledigten Menschenschritt raeumt sie seine Eintraege ab (E14),
 * setzt die frei gewordenen Pakete mit `umsetzen` um und wartet im selben Rahmen auf den naechsten.
 */
async function menschenschritteAbwarten(kette, lauf, umsetzen, { kitStand = true } = {}) {
  for (;;) {
    // Vor dem Warten erledigt (Issue #3412): erst die Pakete nachholen, deren Menschenschritt schon erledigt ist.
    const abbruch = await schonErledigteNachholen(kette, lauf, umsetzen);  // eslint-disable-line no-await-in-loop -- NOSONAR S9382: die frei gewordenen Pakete vor dem naechsten Warten
    if (abbruch) return abbruch;
    const mitPaketen = menschenschritteMitPaketen(kette);
    if (mitPaketen.length === 0 || kette.letzte === false || umsetzungBudgetGrund(kette, lauf)) return { ausgang: "fertig" };
    const restMs = lauf.budgetMs - (abh.jetzt().getTime() - lauf.stufeStart);
    if (restMs <= 0) return { ausgang: "fertig" };
    const warten = await ohneSperreWarten(kette, lauf, mitPaketen, restMs, { kitStand });  // eslint-disable-line no-await-in-loop -- NOSONAR S9382: nacheinander, je erledigtem Menschenschritt
    if (warten.erledigt.length === 0) {
      log(t("menschenschrittWartenAbgelaufen", { ids: mitPaketen.map((id) => "#" + id).join(", "), minuten: warten.minuten ?? 0 }));
      return { ausgang: "fertig" };
    }
    const frei = menschenschrittErledigt(kette, lauf, warten.erledigt.map(String));
    if (!lauf.lock?.ok) {
      paketeNichtBegonnen(lauf.stand, frei, lauf.lock?.grund ?? t("statusUnbekannt"));
      return { ausgang: "fertig" };
    }
    log(t("menschenschrittErledigtWeiter", { ids: warten.erledigt.map((id) => "#" + id).join(", "), anzahl: frei.length }));
    const ergebnis = await umsetzen(frei);  // eslint-disable-line no-await-in-loop -- NOSONAR S9382: die frei gewordenen Pakete vor dem naechsten Warten
    if (ergebnis.ausgang !== "fertig") return ergebnis;
  }
}

/** Die offenen Menschenschritte, an denen noch Pakete haengen — auf sie wartet die Stufe. */
function menschenschritteMitPaketen(kette) {
  return (offeneMenschenschritte(kette)?.je ?? []).filter((e) => e.haengen.length > 0).map((e) => e.id);
}

/**
 * Holt die Pakete nach, deren Menschenschritt der Mensch schon vor dem Warten erledigt hat — etwa
 * waehrend eines unabhaengigen Pakets (Issue #3412). Massgeblich sind die Menschenschritte, die die
 * Stufe als nicht begonnen vermerkt hat (`mensch: true`), abgeglichen mit dem Board; das wiederholt
 * sich, bis keiner mehr erledigt ist. Rueckgabe ist ein Ergebnis von `umsetzen`, das nicht `fertig`
 * ist, sonst `null`.
 */
async function schonErledigteNachholen(kette, lauf, umsetzen) {
  for (;;) {
    const vermerkt = [...new Set(lauf.stand.nichtBegonnen.filter((e) => e.mensch).map((e) => e.id))];
    const erledigt = vermerkt.filter((id) => {
      const karte = leseKarte(id);
      return Boolean(karte) && !menschenschrittOffen(karte);
    });
    if (erledigt.length === 0) return null;
    const frei = menschenschrittErledigt(kette, lauf, erledigt);
    log(t("menschenschrittErledigtWeiter", { ids: erledigt.map((id) => "#" + id).join(", "), anzahl: frei.length }));
    const ergebnis = await umsetzen(frei);  // eslint-disable-line no-await-in-loop -- NOSONAR S9382: die frei gewordenen Pakete vor dem naechsten Abgleich
    if (ergebnis.ausgang !== "fertig") return ergebnis;
  }
}

/**
 * Gibt die Umsetzungssperre (und in der Hauptkopie den festen Kit-Stand) frei, wartet mit
 * `aufMenschenschrittWarten` und nimmt beides danach neu (E6): Die gehaltene Sperre liesse jede andere
 * Kette und jeden Umsetzungslauf am Projekt warten. Der neue Lock steht danach in `lauf.lock`.
 */
async function ohneSperreWarten(kette, lauf, ids, restMs, { kitStand = true } = {}) {
  const start = abh.jetzt().getTime();
  const standSetzen = (zustand, text) => ketteStand(kette, zustand, text);
  if (kitStand) kitStandAbgeben(kette.repoRoot);
  lauf.lock?.freigeben();
  let warten;
  try {
    warten = await aufMenschenschrittWarten({
      offen: () => ids.filter((id) => menschenschrittOffen(leseKarte(id))),
      jetzt: () => abh.jetzt().getTime(),
      schlafen: abh.schlafen,
      budgetMs: restMs,
      standSetzen,
      melden: () => {
        schreibeErgebnisstand();
        abh.melden();
      },
    });
  } finally {
    lauf.lock = await aufUmsetzungWarten({
      nehmen: () => umsetzungLockNehmen(kette.repoRoot),
      jetzt: () => abh.jetzt().getTime(),
      schlafen: abh.schlafen,
      budgetMs: restMs - (abh.jetzt().getTime() - start),
      standSetzen,
    });
    if (lauf.lock.ok && kitStand) kitStandInBaum(kette.repoRoot);
  }
  return warten;
}

/**
 * Raeumt die Eintraege eines im Lauf erledigten Menschenschritts ab (Plan #3331, E14, E17): ihn und
 * die Pakete daran aus `stand.nichtBegonnen`, `NICHT_BEGONNEN_GESAMT` und `MENSCHENSCHRITTE_OFFEN`, seine
 * Einheit `menschenschritt` aus dem Ergebnisstand; sein Laufstand geht auf `fertig`. Rueckgabe sind
 * die frei gewordenen Pakete in der Reihenfolge der Stufe pakete.
 */
function menschenschrittErledigt(kette, lauf, erledigt) {
  const pakete = (kette.stufen.pakete?.ids ?? []).map((id) => leseKarte(id)).filter(Boolean);
  const daran = new Set(erledigt.flatMap((id) => amMenschenschritt(pakete, id)));
  const stand = lauf.stand;
  const frei = stand.nichtBegonnen.filter((e) => e.unmet && daran.has(e.id)).map((e) => e.id);
  const weg = new Set([...erledigt, ...frei]);
  const vorher = stand.nichtBegonnen.length;
  stand.nichtBegonnen = stand.nichtBegonnen.filter((e) => !weg.has(e.id));
  NICHT_BEGONNEN_GESAMT -= vorher - stand.nichtBegonnen.length;
  for (const id of erledigt) {
    MENSCHENSCHRITTE_OFFEN.delete(id);
    if (ZUSTAND.LAUF) ZUSTAND.LAUF.einheiten = ZUSTAND.LAUF.einheiten.filter((e) => !(e.id === id && e.ausgang === "menschenschritt"));
    const spalte = pakete.find((k) => String(k.id) === id)?.status ?? t("statusUnbekannt");
    standSetzen(id, "fertig", t("menschErledigt", { id, spalte }), { repoRoot: kette.repoRoot });
  }
  schreibeErgebnisstand();
  const reihe = (kette.stufen.pakete?.ids ?? []).map(String);
  return [...new Set(frei)].sort((a, b) => reihe.indexOf(a) - reihe.indexOf(b));
}

/**
 * Stufe Umsetzung: die Pakete des gekennzeichneten Fachplans im selben Lauf bauen.
 *
 * Sie baut zuerst den Worktree ab und arbeitet in der Hauptkopie (E4) — seine Commits
 * traegen kein Ref und waeren nach dem Lauf verloren. Die Pakete kommen aus
 * `kette.stufen.pakete.ids` (E16); gewertet wird mit `laufeRunde` unveraendert (E8), und
 * die Session erfaehrt von der Variante nichts — sie sieht ein regulaeres Ready-Paket (E11).
 *
 * Ausgaenge: `fertig` auch bei erschoepftem Kostenbudget (E14, die uebrigen
 * Pakete stehen als nicht begonnen im Bericht), `unvollstaendig` bei einem Umsetzungs-Lock,
 * der bis zum Ende des Umsetzungsbudgets gehalten blieb (Issue #696, #1185, der Rueckfall
 * auf Variante A), und bei einer unsauberen
 * Hauptkopie vor dem ersten Paket (Issue #878, derselbe Rueckfall) — beide liefen gar
 * nicht erst an, siehe `umsetzungAusgelassen` (Issue #862) —, `angehalten` bei mindestens
 * einem angehaltenen Paket — aber ohne `haltAmAuftrag` (E17) —, `abgebrochen` nur beim
 * harten Stopp.
 */
/**
 * Die Stufe umsetzung hat ihre Arbeit ausgelassen (Issue #862) — der gemeinsame Ausgang
 * der beiden Rueckfaelle auf Variante A: gehaltener Lock und unsaubere Hauptkopie.
 *
 * Beide sind aus Sicht des Menschen derselbe Befund: Er hat "zieh die Pakete gleich
 * durch" bestellt, und die Bestellung wurde nicht ausgefuehrt. Sie auseinanderzuziehen
 * ergaebe zwei Wahrheiten ueber eine Lage; was sie unterscheidet, steht im `grund`.
 *
 * `stand.ausgelassen` ist der Befund fuer den Bericht — nur daran, nicht an einer leeren
 * `umgesetzt`-Liste, ist "gar nicht erst gelaufen" von "gelaufen und nichts geschafft" zu
 * unterscheiden.
 */
function umsetzungAusgelassen(kette, stand, paketIds, stufeStart, grund, zusatz = "") {
  paketeNichtBegonnen(stand, paketIds, grund);
  stand.ausgelassen = grund;
  stand.dauerMs = abh.jetzt().getTime() - stufeStart;
  log(t("umsetzungAusgelassen", { grund, zusatz }));
  return { ausgang: "unvollstaendig", grund: `${t("umsetzungAusgelassenPraefix")}${grund}` };
}

async function stufeUmsetzung(kette, paketIds) {
  const { budget } = kette;
  const stufeStart = abh.jetzt().getTime();
  const stand = { umgesetzt: [], angehalten: [], haltArten: {}, festgefahren: [], zurueckgestellt: [], nichtBegonnen: [], dauerMs: 0 };
  kette.stufen.umsetzung = stand;
  const lauf = {
    stand, gezogen: new Set(), salvageAttempted: new Set(), pruefungen: [],
    stufeStart, budgetMs: budget.umsetzungMin * 60 * 1000,
  };

  // Der Lock steht vor allem anderen — auch vor dem Worktree-Abbau und vor dem
  // Sauberkeits-Guard. Haelt ihn ein lebender Lauf, verhaelt sich die Kette wie eine unter
  // Variante A und laesst den Worktree bis zu ihrem eigenen Ende stehen. Und eine
  // Hauptkopie, in der gerade ein anderer Lauf baut, ist erwartbar unsauber: Der Lock ist
  // dafuer die genauere Auskunft als "nicht sauber" und der freundlichere Ausgang.
  // Belegt wartet die Kette im Rahmen ihres Umsetzungsbudgets darauf (E10).
  const lock = await aufUmsetzungWarten({
    nehmen: () => umsetzungLockNehmen(kette.repoRoot),
    jetzt: Date.now,
    schlafen: abh.schlafen,
    budgetMs: lauf.budgetMs,
    standSetzen: (zustand, text) => ketteStand(kette, zustand, text),
  });
  if (!lock.ok) return umsetzungAusgelassen(kette, stand, paketIds, stufeStart, lock.grund);
  if (lock.hinweis) log(`  ${lock.hinweis}`);
  // Das Warten auf einen Menschenschritt gibt die Sperre frei und nimmt sie neu (Plan #3331, E6).
  lauf.lock = lock;

  try {
    if (kette.wt) {
      befundeZurueckUndVorschlagen(kette);
      worktreeEntfernen(kette.wt, kette.repoRoot);
      kette.wt = null;
      log(t("worktreeAbgebaut", { pfad: kette.repoRoot }));
    }
    // In Pro baut die Stufe ueber den gemeinsamen Kern, je Paket in einer eigenen Arbeitskopie
    // (Issue #2556, Plan #2546, A2, A6, E12): kein Sauberkeits-Guard, und den festen Kit-Stand
    // bekommen die Arbeitskopien je Paket.
    if (abh.getrennt()) {
      log(t("umsetzungStart", { anzahl: paketIds.length, minuten: budget.umsetzungMin, deckel: kettenKostendeckel(kette) }));
      lauf.lock = lock;
      return await umsetzungGetrennt(kette, paketIds, lauf);
    }
    // Variante B baut in Community in der Hauptkopie: Auch dort arbeiten die Sessions mit dem
    // festen Kit-Stand (Issue #1102, A3). Die Markierung ist vom Sauberkeits-Guard ausgenommen.
    kitStandInBaum(kette.repoRoot);
    log(t("umsetzungStart", { anzahl: paketIds.length, minuten: budget.umsetzungMin, deckel: kettenKostendeckel(kette) }));

    // Einmal vor dem ersten Paket: Was die Sessions selbst hinterlassen, pruefen danach
    // Rest-Guard und Dirty-Guard in `werteRunde`.
    //
    // Ausgang `unvollstaendig` wie beim gehaltenen Lock darueber (Issue #878, #862): Eine
    // unsaubere Hauptkopie ist kein technischer Fehler, sondern ein Zustand, den nur ein
    // Mensch bereinigen kann. Die Arbeitspakete stehen fertig da, sie lassen sich in diesem
    // Lauf nur nicht bauen — derselbe Rueckfall auf Variante A, und derselbe Ausgang.
    if (!abh.gitClean(kette.repoRoot)) {
      const grund = t("hauptkopieUnsauber", { reste: resteText(abh.gitReste(kette.repoRoot)) });
      return umsetzungAusgelassen(kette, stand, paketIds, stufeStart, grund, t("hauptkopieBereinigen"));
    }

    return await umsetzungAbschliessen(kette, lauf, () => umsetzungSchleife(kette, paketIds, lauf));
  } finally {
    // Auch nach einem Wurf aus der Stufe heraus: Ein liegengebliebener Lock haelt den
    // naechsten Lauf ab, bis sein Prozess als tot erkannt wird. Der Kern nimmt ihn beim Warten
    // auf ein Paket neu (Issue #2556): freigegeben wird, was zuletzt gehalten wurde.
    if (lauf.lock && lauf.lock !== lock && lauf.lock.ok) lauf.lock.freigeben();
    lock.freigeben();
    kitStandAbgeben(kette.repoRoot);
  }
}

/**
 * Faehrt die Pakete der Stufe (`schleife`) und schliesst sie ab: Rueckstellpflicht, Dauer,
 * Pruefbericht, Integrationslauf und der Ausgang bei angehaltenen Paketen — gemeinsam fuer den Weg in
 * der Hauptkopie (Community) und den ueber den Kern (Pro, Issue #2556).
 */
async function umsetzungAbschliessen(kette, lauf, schleife) {
  const { stand, stufeStart } = lauf;
  let ergebnis;
  try {
    ergebnis = await schleife();
  } finally {
    // Auch nach einem Wurf: Die Rueckstellpflicht ist der Grund fuer dieses finally.
    paketeAbschliessen(stand, lauf.gezogen);
    stand.dauerMs = abh.jetzt().getTime() - stufeStart;
    for (const zeile of pruefBericht(lauf.pruefungen, ZUSTAND.LAUF?.einheiten ?? [], ZUSTAND.config?.night?.zielUmsetzungMin,
      { sicherung: lauf.sicherung })) log(`  ${zeile}`);
  }
  // Vor der Freigabe des Locks: Kein anderer Lauf veraendert den Stand, den er misst.
  await integrationNachDenPaketen(kette, stand, ergebnis);
  if (ergebnis.ausgang === "fertig" && stand.angehalten.length > 0) {
    // Das kit:klaeren traegt bereits das Paket; ein zweites am Fachplan schloesse ihn aus
    // `waehleKettenKandidaten` aus und blockierte die naechste Kette (E17).
    // Ersetzte die Vorbereitung den Integrationslauf, faehrt der Lauf sie auch fuer diese Kette (Issue #2136).
    return { ausgang: "angehalten", ...umsetzungHaltGrund(stand), ohneHaltAmFachplan: true, ...(stand.vorbereitung ? { vorbereitung: true } : {}) };
  }
  return ergebnis;
}

// --- Die Stufe umsetzung ueber den gemeinsamen Kern (Issue #2556, Plan #2546, A2, E10, E12) ---

/**
 * Der Weg der Stufe in Pro: `getrenntUmsetzen` mit den Paketen der Kette, einem Platz und
 * `night.chain.implementationMin` als Grenze ab dem Beginn der Stufe. Die Haken tragen, was
 * `umsetzePaket` je Paket zusaetzlich tut: `vorStart` zieht nach Ready und haelt den Kostendeckel der
 * Kette (`umsetzungBudgetGrund`, das Zeitbudget meldet nur), `nachSession` bucht jede Session bei ihrem Ende auf
 * `kette.kosten` (Issue #2781), `nachPaket` vermerkt angehaltene Pakete, `vorgang` stellt die Anlaeufe
 * an die Kettenkarte (#2484). Gates und `wartetAufPush` laufen schon bei der
 * Auswahl (`kandidaten`): Ein Grund aus `vorStart` beendet das Starten der ganzen Stufe, ein Gate
 * nur dieses eine Paket.
 *
 * Haengt ein Paket nur an Paketen dieser Kette (Issue #2920), entscheidet die Auswahl es nicht: Es
 * bleibt offen, ohne Kommentar und ohne Eintrag, und geht an den Kern, sobald jeder dieser Vorgaenger
 * gezogen ist und nicht zurueck in Backlog liegt — der Kern prueft es dann wie im Einzellauf
 * (`bereiteKarten` mit `unterwegs`). Was am Ende der Stufe noch an einem Vorgaenger haengt, bekommt
 * Kommentar und Eintrag genau einmal, mit dem Vorgaenger als Grund. Kommt in einer Auswahl kein Paket
 * hinzu und laeuft keines, endet der Kern und mit ihm die Stufe.
 *
 * Wartet ein Paket am Ende an offener Arbeit des Menschen, steht es in `stand.wartend` mit seinen
 * Dateien, seine Karte bleibt in Ready, und der Ausgang der Stufe bleibt `fertig` (E10).
 */
async function umsetzungGetrennt(kette, paketIds, lauf) {
  const { stand } = lauf;
  stand.wartend = [];
  // Die Felder, die der Kern in seinem Lauf fuehrt (wie `laufeImplementierung`); `pruefungen`,
  // `salvageAttempted` und `lock` teilt er mit der Stufe.
  Object.assign(lauf, {
    sessions: 0, begonnen: new Set(), zahlGemeldet: false, hardStop: false,
    zaehler: { erfolg: 0, deferred: 0, fehlschlag: 0, angehalten: 0, abgebrochen: 0, festgefahren: 0 },
    ohneArbeit: null, umgesetzt: [], integration: [], gesperrtePlaene: new Set(), nachgeholt: true, wartendeNachgeholt: 0,
  });
  const ids = paketIds.map(String);
  const entschieden = new Set();
  // Ein Menschenschritt und die Karte eines Stapels (Issue #3630) zaehlen nicht als Vorgaenger im Lauf:
  // Kein Zug einer Session erledigt sie, ein Paket daran ist im ersten Durchgang entschieden (Plan #3331, E7).
  const ohneSession = (titel) => isMensch(titel) || isStapel(titel);
  const imLauf = new Set(ids.filter((id) => !ohneSession(leseKarte(id)?.title ?? "")).map(Number));
  // Die Pakete des laufenden Aufrufs des Kerns: erst alle, nach dem Warten die frei gewordenen.
  let durchgangIds = ids;
  const kandidaten = (offen) => {
    const karten = [];
    for (const id of durchgangIds) {
      if (entschieden.has(id)) continue;
      const vor = paketVorstufe(id, lauf, imLauf);
      if (!vor) {
        entschieden.add(id);
        continue;
      }
      if (vor.vorgaenger && !vorgaengerUnterwegs(vor.vorgaenger, ids, lauf)) continue;
      if (offen(vor.top)) karten.push(vor.top);
    }
    return karten.length > 0 ? { karten } : { ohneArbeit: { fall: "readyLeer", daten: {} } };
  };
  const vorStart = (id) => {
    const grund = umsetzungBudgetGrund(kette, lauf);
    if (grund) return grund;
    entschieden.add(String(id));
    abh.board("issue", "move", id, "ready");
    lauf.gezogen.add(String(id));
    log(t("paketGezogen", { id, zaehler: `${ids.indexOf(String(id)) + 1}/${ids.length}` }));
    if (process.env.NIGHT_KETTE_WURF === String(id)) throw new Error(`Test-Hook NIGHT_KETTE_WURF bei Paket #${id}`);
    return null;
  };
  // Gebucht wird beim Ende der Session, genau einmal (Issue #2781): Ein fertiges Paket, das an
  // offener Arbeit wartet, erreicht `nachPaket` erst bei der Uebernahme oder nie, und bis dahin
  // muss sein Verbrauch schon im Kostendeckel von `vorStart` stehen.
  const nachSession = (id, kennzahlen) => kostenAddieren(kette.kosten, kennzahlen);
  const nachPaket = (id) => {
    const einheit = ZUSTAND.LAUF?.einheiten.findLast((e) => e.id === String(id));
    if (einheit?.ausgang === "angehalten" && !stand.angehalten.includes(String(id))) {
      stand.angehalten.push(String(id));
      stand.haltArten[id] = einheit.haltArt ?? "klaeren";
    }
  };
  /** Ein Aufruf des Kerns mit den Paketen `runde`, danach ihre Buchung wie am Ende der Stufe. */
  const durchgang = async (runde) => {
    durchgangIds = runde;
    for (const id of runde) entschieden.delete(id);
    // Mit allen Paketen der Kette, nicht mit `--max`: Die Stufe begrenzen ihr Budget und ihr Kostendeckel.
    const args = { ...kette.args, max: Number.POSITIVE_INFINITY, maxTasks: null, concurrentPackages: 1 };
    const ergebnis = await imArbeitsbaum(kette.repoRoot, () => abh.kern({
      args, kandidaten, plaetze: 1, lauf, grenze: kette.budget.umsetzungMin, startMs: lauf.stufeStart,
      vorStart, nachSession, nachPaket, vorgang: kette.karte ? { einheit: String(kette.karte.id) } : undefined,
    }));
    for (const w of ergebnis?.wartend ?? []) {
      if (!lauf.gezogen.has(w.id) || stand.wartend.some((e) => e.id === w.id)) continue;
      stand.wartend.push({ id: w.id, dateien: w.dateien });
      log(t("paketWartet", { id: w.id, dateien: w.dateien.join(", ") }));
    }
    const offen = runde.filter((id) => !entschieden.has(id));
    if (lauf.hardStop) {
      const gestoppt = [...lauf.gezogen].find((id) => ZUSTAND.LAUF?.einheiten.findLast((e) => e.id === id)?.ausgang === "harterStopp");
      paketeNichtBegonnen(stand, offen, t("frueherGestoppt"));
      return { ausgang: "abgebrochen", grund: t("harterStopp", { id: gestoppt ?? [...lauf.gezogen].at(-1) ?? "?" }) };
    }
    const ohneVorgaenger = offen.filter((id) => !amVorgaengerVermerkt(id, lauf));
    if (ohneVorgaenger.length > 0) paketeNichtBegonnen(stand, ohneVorgaenger, ergebnis?.vorStartGrund ?? t("kernNichtBegonnen"));
    return { ausgang: "fertig" };
  };
  return umsetzungAbschliessen(kette, lauf, () => mitGateAmEnde(lauf, async () => {
    const ergebnis = await durchgang(ids);
    if (ergebnis.ausgang !== "fertig") return ergebnis;
    // Wie im Weg in der Hauptkopie (Plan #3331, E7): warten, dann der Kern ein weiteres Mal mit den
    // frei gewordenen Paketen. Den festen Kit-Stand bekommen hier die Arbeitskopien, nicht die Hauptkopie.
    return menschenschritteAbwarten(kette, lauf, durchgang, { kitStand: false });
  }));
}

/**
 * Die Vorstufe eines Pakets vor der Auswahl des Kerns, wie in `umsetzePaket`: Karte lesen, Gates,
 * Warten auf einen Push. Liefert `{ top }` mit der Karte fuer den Kern oder `null`, wenn das Paket
 * nicht beginnt — dann steht es mit Grund unter „nicht begonnen“.
 *
 * Ist der einzige Grund eine unerfuellte Abhaengigkeit auf Pakete aus `imLauf` (Issue #2920), ist
 * das Paket noch nicht entschieden: Rueckgabe `{ top, vorgaenger }` mit deren Nummern, ohne Kommentar
 * und ohne Eintrag. Jedes andere Gate entscheidet sofort: Der Menschenschritt selbst steht mit
 * `mensch: true` unter „nicht begonnen“, ein Paket daran mit seiner Abhaengigkeit, aber ohne
 * Kommentar — den schreibt die Stufe an ihrem Ende, nur wenn es dann noch wartet (Plan #3331, E7, E14).
 */
function paketVorstufe(id, lauf, imLauf = new Set()) {
  const karte = leseKarte(id);
  if (!karte) {
    paketeNichtBegonnen(lauf.stand, [id], t("karteNichtLesbar"));
    return null;
  }
  const gate = pruefeIssueGates(karte);
  const vorgaenger = gate?.unmet && gate.unmet.every((n) => imLauf.has(Number(n))) ? gate.unmet.map(Number) : null;
  if (gate && !vorgaenger) {
    paketAmGateVermerken(lauf, karte, id, gate);
    return null;
  }
  const push = wartetAufPush(karte.body);
  if (push.length > 0) {
    const verweise = push.map((n) => "Issue #" + n).join(", ");
    paketeNichtBegonnen(lauf.stand, [id], t("wartetAufPush", { verweise }));
    wartenAmBoardVermerken(karte, verweise);
    return null;
  }
  const top = { id: String(karte.id), title: karte.title, labels: karte.labels, body: karte.body, status: karte.status };
  return vorgaenger ? { top, vorgaenger } : { top };
}

/** Kommentar und Eintrag eines Gates, wie in `umsetzePaket`. */
function paketAmGateVermerken(lauf, karte, id, gate) {
  gateVermerkenOderAufschieben(lauf, karte, id, gate);
  paketeNichtBegonnen(lauf.stand, [id], (gate.kommentar ?? gate.log).replace(/^(?:Nachtlauf|Night run):\s*/, ""), gateZusatz(karte, gate));
}

/**
 * Sind alle Vorgaenger eines Pakets dieser Kette unterwegs (Issue #2920)? Unterwegs ist ein gezogenes
 * Paket, das nicht zurueck in Backlog liegt — es laeuft, wartet auf die Uebernahme oder ist fertig.
 * Erst dann bekommt der Kern das abhaengige Paket; vorher saehe er den Vorgaenger nicht als
 * `unterwegs` und stellte es zurueck. Ein Vorgaenger, der noch nicht begonnen hat, haelt es offen.
 */
function vorgaengerUnterwegs(vorgaenger, ids, lauf) {
  return vorgaenger.every((n) => {
    const id = ids.find((i) => Number(i) === n);
    return lauf.gezogen.has(id) && leseKarte(id)?.status !== "backlog";
  });
}

/**
 * Am Ende der Stufe (Issue #2920): Haengt ein offenes Paket noch an einer unerfuellten
 * Abhaengigkeit, stehen Kommentar und Eintrag mit dem Vorgaenger als Grund genau hier, einmal.
 * Liefert, ob es so vermerkt ist; sonst gilt der allgemeine Grund des Aufrufers.
 */
function amVorgaengerVermerkt(id, lauf) {
  const karte = leseKarte(id);
  const gate = karte ? pruefeIssueGates(karte) : null;
  if (!gate?.unmet) return false;
  paketAmGateVermerken(lauf, karte, id, gate);
  return true;
}

// --- Der Integrationslauf am Ende der Kette (Issue #1985, Plan #1969, E7, E9, E12) ---

/** Sperrt das Projekt den Uebergang zur Vorbereitung nach einer Umsetzung, die in diesem Lauf lief? */
const vorbereitungGesperrt = (kette, umsetzung) => uebergangGesperrt(kette, "umsetzungVorbereitung", umsetzung);

/**
 * Das Ende nach dem letzten Paket der Kette: nur, wenn die Stufe mindestens ein Paket umgesetzt
 * hat, nicht nach einem harten Stopp und nicht beim Anhalten — wie im Lauf ueber Ready.
 *
 * In Pro (Plan #2145, E1, E14, E15; Issue #2155) gibt es weder Vorbereitung noch Integrationslauf:
 * Die Pakete stehen im Hauptzweig, und der Runner startet die Pruefung je Karte losgeloest
 * (`--card-check --detach`); die Stufe merkt sich das als `kartenpruefung`. In Pro mit Build-Dienst
 * startet er statt ihrer die Uebertragung (`--card-transfer --detach`, Issue #3245, Plan #3219, E2),
 * nach jedem Paket und hier am Ende, und die Stufe merkt sich `uebertragung`. Wirkte frueher die
 * Vorbereitung, merkt die Stufe sie als `vorbereitung`, und der Lauf faehrt sie nach allen Ketten.
 * Sonst der lokale Integrationslauf wie bisher; in Community (A2) traegt sein Eintrag die
 * Pro-Meldung unter `vorbereitungPro`. Rot legt `integrationFahren` die Reparaturkarten am Plan an.
 */
async function integrationNachDenPaketen(kette, stand, ergebnis) {
  if (stand.umgesetzt.length === 0 || ergebnis.ausgang === "abgebrochen" || anhaltenLaeuft()) return;
  const abschluss = await abh.abschluss(kette.repoRoot);
  if (abschluss.art === "kartenpruefung") {
    log(kartenpruefungStattText(abh.kartenpruefung(kette.repoRoot)));
    stand.kartenpruefung = true;
    return;
  }
  if (abschluss.art === "uebertragung") {
    log(uebertragungStattText(abh.uebertragung(kette.repoRoot, { anlass: "ende" })));
    stand.uebertragung = true;
    return;
  }
  if (abschluss.art === "vorbereitung" && !vorbereitungGesperrt(kette, {})) {
    log(vorbereitungStattText(abschluss.pakete));
    stand.vorbereitung = true;
    return;
  }
  const eintrag = await abh.integration({ anlass: "ende", root: kette.repoRoot });
  if (abschluss.proMeldung) {
    eintrag.vorbereitungPro = abschluss.proMeldung;
    log(vorbereitungProText(abschluss.proMeldung));
  }
  integrationVermerken(stand, eintrag);
}

/** Haelt einen Integrationslauf am Stand der Stufe und im Ergebnisstand fest, den der Bericht liest. */
function integrationVermerken(stand, eintrag) {
  if (stand) stand.integration = eintrag;
  if (!ZUSTAND.LAUF) return;
  ZUSTAND.LAUF.integration = [...(ZUSTAND.LAUF.integration ?? []), eintrag];
  schreibeErgebnisstand();
}

/** Der Grund, der im Bericht hinter einem nicht bestaetigten Ueberholt-Kommentar steht. */
export const UEBERHOLT_UNBESTAETIGT_GRUND = textIn("de", "ueberholtUnbestaetigt");

/** Traegt der Kommentar eine Zeile `Ueberholt durch Plan #<plan>`, unter beiden Namen (Issue #1443)? */
function traegtUeberholt(kommentar, plan) {
  return markerWerte(kommentar, "ueberholt").some((rest) => rest.startsWith(String(plan)));
}

/**
 * Aeltere Plandokumente zum selben Fachplan sind mit dem neuen Plan ueberholt (Plan
 * #638, A8): ein Kommentar je Karte, kein Label, kein Move.
 *
 * Jeder Kommentar wird danach einmal zurueckgelesen (Issue #653). Ein erfolgreicher
 * POST ist kein Beweis, dass der Kommentar am Board steht — am 2026-09-14 fehlte er an
 * Plan #577, obwohl der Bericht ihn auswies. Ein Bericht, der eine Handlung behauptet,
 * die niemand sieht, ist schlimmer als keiner: Wer ihn liest, sieht nicht nach.
 *
 * Nicht bestaetigt heisst getrennt ausweisen, nicht abbrechen: Der Kommentar ist
 * Hinweis, kein Gate. Rueckgabe sind beide Listen — die Funktion setzt nichts an
 * `kette`, sie wird an genau einer Stelle gerufen.
 */
function aeltereUeberholen(kette, aeltere, neuerPlan) {
  const ueberholt = [];
  const ueberholtUnbestaetigt = [];
  for (const id of aeltere) {
    // Der Anker steht am Zeilenanfang des geschriebenen Textes und traegt den
    // Kettenstempel nicht — er bleibt ueber Laeufe hinweg wiedererkennbar.
    const anker = `${nameDerSprache("markerName", "ueberholt", "Ueberholt durch Plan #")}${neuerPlan}`;
    abh.board("issue", "comment", id, "--text", t("ueberholtKommentar", { anker, stempel: ZUSTAND.LAUF_STEMPEL ?? t("ohneStempel") }));
    if (kommentareVon(abh.board("issue", "get", id)).some((k) => traegtUeberholt(k, neuerPlan))) {
      ueberholt.push(id);
      log(t("ueberholtKommentiert", { id, neu: neuerPlan }));
    } else {
      ueberholtUnbestaetigt.push({ id, grund: t("ueberholtUnbestaetigt") });
      log(t("ueberholtNichtAuffindbar", { id }));
    }
  }
  return { ueberholt, ueberholtUnbestaetigt };
}

/**
 * Der Weg nach vorn im Halt-Kommentar: die Schritte, nach denen der Plan im naechsten
 * Lauf als Plan-Auftrag wieder anlaeuft (Issue #896).
 *
 * Der Ort der Entscheidung ist seit Issue #895 der Plan, nicht die fachliche Anforderung:
 * Die naechste Kette uebernimmt das Dokument und faehrt von der Stufe `pakete` an weiter,
 * statt von vorn zu beginnen. Die Schritte nennen darum genau die Form, die
 * `planAusschluss` wieder durchlaesst.
 *
 * Der frueher hier stehende Satz "Antwort bitte in den Fachplan schreiben" fuehrte an
 * diesem Weg vorbei — und der naheliegende Griff, die Antwort unter die Frage zu setzen,
 * war der teuerste: `stoppFragenGrund` liest die erste nichtleere Zeile unter `## Offene
 * Fragen` und liesse den Plan allein bei `- Keine.` durch. Der Antworttext selbst waere
 * im naechsten Lauf der Ausschlussgrund gewesen.
 *
 * Eine Pruefung von Hand nennt der Weg nicht (Plan #1697, E10): Jeder inhaltliche Halt liegt
 * hinter der Pruefung, und hat die Antwort den Plan ueber sich hinaus geaendert, prueft die
 * naechste Kette ihn vor dem Schnitt selbst erneut (`pruefstandVeraltet`).
 */
function haltWegNachVorn(kette, planId) {
  const plan = t("planName", { id: planId });
  const schritte = [
    t("wegAntwort", { entscheidungen: nameDerSprache("ueberschriftName", "architektonischeEntscheidungen", ENTSCHEIDUNGEN_NAME), plan }),
    t("wegOffen", { offen: nameDerSprache("ueberschriftName", "offeneFragen", OFFENE_FRAGEN_NAME), plan, keine: KEINE_STOPP_FRAGEN }),
  ];
  // Beim Plan ohne Anforderung (Plan #1645) gibt es keine Anforderung, an der etwas haengt.
  const ohne = kette.ohneAnforderung === true;
  schritte.push(
    ohne
      ? t("wegKlaerenOhne", { n: schritte.length + 1, label: klaerenLabelName(), plan })
      : t("wegKlaeren", { n: schritte.length + 1, label: klaerenLabelName(), plan, fachplan: kette.F }),
    t("wegLabel", { n: schritte.length + 2, label: kette.budget.label, plan }),
  );
  return [
    ohne ? t("wegKopfOhne", { plan }) : t("wegKopf", { plan, fachplan: kette.F }),
    "",
    ...schritte,
    "",
    t("wegEntwurf"),
  ];
}

/** Worum es geht und die Fragen, wenn `frage` vollstaendig in der Form steht (Plan #2310, E3), sonst `null`. */
function haltInDerForm(frage) {
  const gelesen = haltFragenLesen(frage);
  return gelesen && haltFormFehler(gelesen).length === 0 ? gelesen : null;
}

/**
 * Der Halt der Kette (Plan #638, A8): die eine Frage als Kommentar an der gekennzeichneten
 * Karte und kit:klaeren dort. Der Plan bleibt als Entwurf stehen. Das Label abnehmen darf
 * nur der Mensch — dieselbe Regel wie im Implementierungslauf.
 *
 * Adressat ist die Karte, die das Kennzeichen trug (Issue #896), nicht die Wurzel: Beim
 * Plan-Auftrag ist das der Plan selbst, und ein `kit:klaeren` an der fachlichen
 * Anforderung sperrte dort eine Karte, die in diesem Lauf nichts beauftragt hat.
 *
 * Oben steht die Frage in Alltagssprache, darunter getrennt der technische Teil (Plan #2310, A9).
 * Eine Frage ausserhalb der Form steht nur dort, oben dann der feste Text (E3).
 */
function haltAmAuftrag(kette, ergebnis) {
  const ziel = String(kette.karte.id);
  // Bei jedem `angehalten` steht der Plan schon fest: Die Stufe `plan` setzt ihre Nummer,
  // bevor sie an einer Stopp-Frage halten kann, und der Plan-Auftrag bringt sie mit.
  const planId = kette.stufen.plan?.id ?? ergebnis.dokId;
  const pfad = join(tmpdir(), `night-halt-${process.pid}-${ziel}-${ZUSTAND.LAUF_STEMPEL ?? abh.jetzt().getTime()}.md`);
  const einzelheiten = [
    t("haltKopf", { stempel: ZUSTAND.LAUF_STEMPEL ?? t("ohneStempel"), stufe: ergebnis.stufe, dok: ergebnis.dokId, grund: ergebnis.grund }),
    "",
    ergebnis.frage,
    "",
    ...haltWegNachVorn(kette, planId),
  ].join("\n");
  const form = haltInDerForm(ergebnis.frage);
  const text = form
    ? haltMeldungBauen({ kopf: KETTE_HALT_ANKER, ...form, einzelheiten, ziel: "board" })
    : meldungBauen({ kopf: KETTE_HALT_ANKER, was: t("poHaltOhneForm"), handlungen: null, einzelheiten, ziel: "board" });
  writeFileSync(pfad, text, "utf-8");
  try {
    abh.board("issue", "comment", ziel, "--text-file", pfad);
    abh.board("issue", "label", "add", ziel, KLAEREN_LABEL);
  } finally {
    rmSync(pfad, { force: true });
  }
  // Der Halt-Stand (Issue #1090, E1): Erst mit ihm ist am Board ohne Deutung zu sehen, dass
  // eine Frage wartet und kein technischer Abbruch vorliegt — auch wenn die Kette ausserhalb
  // einer Stufe anhielt.
  ketteStand(kette, "wartet", haltWartet());
}

// --- Warten auf die Vorbereitung der Veroeffentlichung (Plan #1243, E8; Issue #1250) ---

// Die Phase im Puls, solange ein Lauf in seiner Vorbereitung wartet. Ein solcher Lauf baut
// nicht und zaehlt fuer andere Wartende nicht mit, sonst verklemmten sich zwei Vorbereitungen.
const PHASE_VORBEREITUNG_WARTET = "vorbereitung-wartet";

/**
 * Die fremden Laeufe dieses Projekts, die gerade bauen: lebende Pulse unter `.claude/lauf/`,
 * ohne den eigenen, ohne Prueflauf (`art: pruefung`, er baut nicht) und ohne einen Lauf, der
 * selbst in seiner Vorbereitung wartet.
 */
function bauendeLaeufe(repoRoot) {
  const ordner = join(repoRoot, LAUF_ORDNER);
  if (!existsSync(ordner)) return [];
  const bauend = [];
  for (const name of readdirSync(ordner).filter((n) => n.endsWith(".puls")).sort(vergleicheText)) {
    const lauf = name.slice(0, -".puls".length);
    if (lauf === ZUSTAND.LAUF_STEMPEL) continue;
    let puls;
    try {
      puls = JSON.parse(readFileSync(join(ordner, name), "utf-8"));
    } catch {
      continue;
    }
    if (puls?.art === "pruefung" || puls?.phase === PHASE_VORBEREITUNG_WARTET) continue;
    if (laufLebt(repoRoot, lauf)) bauend.push(t("bauendProzess", { lauf, pid: puls.pid }));
  }
  return bauend;
}

/**
 * Wartet, bis im Projekt nichts mehr baut (Kriterium 13): bis dieser Lauf die
 * Umsetzungssperre haelt und kein fremder Lauf dieses Projekts mehr baut — im Takt der
 * Umsetzungssperre, hoechstens `fristMin` (Vorgabe `vorbereitungMin` der Kette).
 *
 * Erst die Pulse, dann die Sperre, dann noch einmal die Pulse: Wer die Sperre haelt, waehrend
 * er auf eine andere Kette wartet, hielte sie von ihrer Umsetzung ab, und ein Lauf, der
 * zwischen erstem Blick und Sperre beginnt, faellt erst beim zweiten auf. Baut dann doch
 * einer, geht die Sperre zurueck.
 *
 * Fuer die Dauer des Wartens steht `phase: vorbereitung-wartet` im eigenen Puls, danach nicht
 * mehr, auch nach Fristablauf. Bei Erfolg kommt die Sperre wie aus `umsetzungLockNehmen`
 * zurueck und bleibt gehalten; frei gibt sie der Aufrufer nach der Vorbereitung — so laufen
 * zwei Vorbereitungen nacheinander. Nach Fristablauf `{ ok: false, grund }` ohne Sperre, ein
 * Schreibfehler der Sperre kommt sofort zurueck.
 */
export async function aufVorbereitungWarten(kette, { fristMin = kette.budget?.vorbereitungMin ?? KETTE_BUDGET_DEFAULTS.vorbereitungMin } = {}) {
  const fristMs = fristMin * 60 * 1000;
  const start = abh.jetzt().getTime();
  pulsZustandSetzen({ phase: PHASE_VORBEREITUNG_WARTET });
  try {
    for (;;) {
      const versuch = vorbereitungVersuchen(kette.repoRoot);
      if (versuch.lock) return versuch.lock;
      const rest = fristMs - (abh.jetzt().getTime() - start);
      if (rest <= 0) return { ok: false, grund: t("fristAbgelaufen", { hindernis: versuch.hindernis, minuten: fristMin }) };
      await abh.schlafen(Math.min(UMSETZUNG_WARTEN_MS, rest));  // eslint-disable-line no-await-in-loop -- NOSONAR S9382: Takt der Abfrage, bis die Vorbereitung frei ist
    }
  } finally {
    pulsZustandSetzen({ phase: undefined });
  }
}

/**
 * Ein Versuch von `aufVorbereitungWarten`: `{ lock }` mit der gehaltenen Sperre oder einem
 * Schreibfehler, der nicht wartet, sonst `{ hindernis }` mit dem Grund, weiter zu warten.
 */
function vorbereitungVersuchen(repoRoot) {
  const bauendText = (bauend) => t("baut", { laeufe: bauend.join(", ") });
  let bauend = bauendeLaeufe(repoRoot);
  if (bauend.length > 0) return { hindernis: bauendText(bauend) };
  const lock = umsetzungLockNehmen(repoRoot);
  if (!lock.ok) return lock.art === "belegt" ? { hindernis: lock.grund } : { lock };
  bauend = bauendeLaeufe(repoRoot);
  if (bauend.length > 0) {
    lock.freigeben();
    return { hindernis: bauendText(bauend) };
  }
  if (lock.hinweis) log(`  ${lock.hinweis}`);
  return { lock };
}

// --- Die Vorbereitung der Veroeffentlichung (Plan #1243, A4, A5, A6, E12, E17; Issue #1254) ---

// Der Auftrag der Session: der Modus `prepare` von /push-main (#1253; englisch seit Issue #1568,
// Plan #1548 E14). Er legt seinen Worktree selbst an und haelt das Ergebnis ueber
// `worktree.mjs record-preparation` fest.
const VORBEREITUNG_PROMPT = "/push-main prepare";

/** Das Ergebnis einer Vorbereitung, die keinen Stand dieses Laufs festhielt. */
const nichtVorbereitet = (grund) => ({ ergebnis: "nicht-vorbereitet", grund });

/**
 * Liest `.claude/push-vorbereitung.json` aus der Hauptkopie und prueft, dass sie aus diesem
 * Lauf stammt: dieselbe Laufkennung (`KIT_NIGHT_RUN`, der `start` des Ergebnisstands) und ein
 * Zeitpunkt nicht vor dem Beginn der Vorbereitung. Fehlt sie oder ist sie fremd, heisst das
 * Ergebnis `nicht-vorbereitet` mit Grund — eine Datei aus einem frueheren Lauf ist keine
 * Aussage ueber diesen Stand.
 */
function vorbereitungLesen(repoRoot, seit) {
  let daten;
  try {
    daten = JSON.parse(readFileSync(join(repoRoot, ...VORBEREITUNG_DATEI.split("/")), "utf-8"));
  } catch {
    return nichtVorbereitet(t("vorbereitungFehlt", { datei: VORBEREITUNG_DATEI }));
  }
  const laufId = ZUSTAND.LAUF?.start ?? null;
  if (daten?.laufId !== laufId) {
    return nichtVorbereitet(t("vorbereitungFremd", { datei: VORBEREITUNG_DATEI, fremd: daten?.laufId ?? t("vorbereitungKeine"), erwartet: laufId }));
  }
  const zeit = Date.parse(daten.zeitpunkt);
  if (Number.isNaN(zeit) || zeit < seit.getTime()) {
    return nichtVorbereitet(t("vorbereitungZuFrueh", {
      datei: VORBEREITUNG_DATEI, zeitpunkt: daten.zeitpunkt ?? t("vorbereitungKeiner"), seit: seit.toISOString(),
    }));
  }
  return daten;
}

/**
 * Wartet, faehrt die Session und liest ihr Ergebnis — alles innerhalb von `budgetMin` ab
 * `start` (E8: Warten und Pruefung eingeschlossen). Die Umsetzungssperre haelt sie vom Ende
 * des Wartens bis nach dem Lesen und gibt sie in jedem Fall frei, auch nach einem Wurf.
 *
 * Die Session gehoert keiner Kette (Plan #2131, A1): Sie laeuft mit den Argumenten des Laufs
 * `args`, unter der Nummer `issue` und ohne eigenen Kostendeckel; ihre Kosten zaehlen im Lauf.
 */
async function vorbereitungFahren({ repoRoot, start, budgetMin, args, issue }) {
  const lock = await aufVorbereitungWarten({ repoRoot }, { fristMin: budgetMin });
  if (!lock.ok) return nichtVorbereitet(lock.grund);
  try {
    // In der Hauptkopie (A5): Den Worktree legt der Skill an. KIT_NIGHT_RUN und KIT_STAND
    // setzt `runSession` wie fuer jede Session, ohne eigenes `extraEnv` (A6).
    const sitzung = { F: issue, args, wt: repoRoot, kosten: { kostenSumme: 0, kostenUnbekannt: 0 }, budget: { kostenUsd: Infinity }, variante: "A" };
    const session = await ketteSession(sitzung, "vorbereitung", VORBEREITUNG_PROMPT, start.getTime(), budgetMin * 60 * 1000);
    const daten = vorbereitungLesen(repoRoot, start);
    if (daten.ergebnis === "nicht-vorbereitet" && session.ausgang !== "fertig") return nichtVorbereitet(`${session.grund}; ${daten.grund}`);
    return daten;
  } catch (e) {
    return nichtVorbereitet(t("vorbereitungTechnisch", { meldung: e.message }));
  } finally {
    lock.freigeben();
  }
}

/**
 * Die Stufe `vorbereitung` (A4; Plan #2131, A1; Issue #2136): der Abschluss jedes Laufs mit
 * unveroeffentlichten Paketen, einmal je Lauf und an keine Kette gebunden. Sie wartet, bis nichts
 * mehr baut, faehrt die Session `/push-main prepare` in der Hauptkopie `repoRoot` und prueft deren
 * Datei, alles in `budgetMin` (`night.kette.vorbereitungMin`). Prueft die Push-Stufe im
 * Build-Dienst, bringt der Runner danach den Stand selbst auf den Pruefzweig und haelt das Urteil
 * fest (`buildDienstLaufen`, Plan #1965, E1); den Hauptzweig beruehrt er nie. Ohne Build-Dienst
 * ist das Ergebnis der Session das Urteil (A3): Sie prueft die volle Push-Stufe im Release-Worktree.
 *
 * `karten` sind die ausloesenden Karten, `args` die Argumente des Laufs. Der Bericht geht in den
 * Laufbericht (das Feld `vorbereitung` des Ergebnisstands) und je Karte aus `berichtZiel` als
 * eigener Bericht des Laufs `— Vorbereitung` (E12). Der volle Lauf ist der Integrationslauf (Issue
 * #1985, E12). Rueckgabe `{ vorbereitung, integration, zweig }`.
 */
export async function vorbereitungLaufen({ repoRoot, budgetMin = KETTE_BUDGET_DEFAULTS.vorbereitungMin, karten = [], berichtZiel = [], args }) {
  const start = abh.jetzt();
  log(t("vorbereitungStart", { karten: karten.map((id) => "#" + id).join(", "), minuten: budgetMin }));
  let vorbereitung = { ...(await vorbereitungFahren({ repoRoot, start, budgetMin, args, issue: karten[0] ?? null })), karten };
  const grund = vorbereitung.grund ? ` — ${vorbereitung.grund}` : "";
  log(t("vorbereitungErgebnis", { ergebnis: vorbereitung.ergebnis, grund }));
  const zweig = buildDienstZweig(repoRoot, vorbereitung);
  vorbereitung = await buildDienstLaufen(repoRoot, vorbereitung, zweig);
  // Der volle Lauf der Vorbereitung ist der Integrationslauf (Issue #1985, E12): kein zweiter.
  const integration = await integrationAusVorbereitung({
    vorbereitung, imBuildDienst: zweig !== null, dauerMs: abh.jetzt().getTime() - start.getTime(), root: repoRoot,
  });
  integrationVermerken(null, integration);
  for (const karte of berichtZiel) {
    // Mit eigenem Stempel: Ein wartender Bericht der Kette liegt sonst unter demselben Namen.
    berichtSchreiben(String(karte.id), vorbereitungsBericht(karte, vorbereitung, { repoRoot }),
      { stempel: `${ZUSTAND.LAUF_STEMPEL}-vorbereitung`, repoRoot });
  }
  if (ZUSTAND.LAUF) ZUSTAND.LAUF.vorbereitung = vorbereitung;
  schreibeErgebnisstand();
  return { vorbereitung, integration, zweig };
}

// --- Die Reparaturschleife der Vorbereitung (Plan #2131, A7, E2; Issue #2138) ---

/** Hoechstens so viele Reparaturrunden je Vorbereitung; die erste Pruefung zaehlt nicht mit. */
export const REPARATUR_RUNDEN_MAX = 3;

/** Die Karten eines roten Integrationslaufs, die `kit:repair` tragen — nur sie setzt der Runner ohne GO um. */
function reparaturkartenVon(integration) {
  return (integration?.karten ?? []).map((k) => String(k.id)).filter((id) => traegtLabel(leseKarte(id)?.labels, "repair"));
}

/** Die offenen Funde einer roten Vorbereitung fuer die `[Human]`-Karte: rote Pruefungen, Hinweis, wartende Karten. */
function offeneFunde(vorbereitung, karten) {
  const rot = vorbereitung?.rot ?? null;
  const pruefungen = typeof rot?.pruefung === "string" ? rot.pruefung.split(", ").filter(Boolean) : [];
  return { pruefungen, hinweis: typeof rot?.hinweis === "string" ? rot.hinweis : null, karten };
}

/**
 * Der Grund, aus dem in der Reparaturschleife keine Umsetzung mehr startet, oder `null`: wie in der
 * Stufe umsetzung die Mindestrestzeit im Budget `umsetzungMin` und der Kostendeckel `kostenUsd`.
 */
function reparaturBudgetGrund(ctx, lauf) {
  const restMs = lauf.budgetMs - (abh.jetzt().getTime() - lauf.stufeStart);
  if (restMs < KETTE_MINDEST_REST_MS) return t("umsetzungZeitbudget", { minuten: ctx.budget.umsetzungMin });
  if (ctx.kosten.kostenSumme > ctx.budget.kostenUsd) {
    return t("umsetzungKosten", { summe: ctx.kosten.kostenSumme.toFixed(2), deckel: ctx.budget.kostenUsd });
  }
  return null;
}

/**
 * Eine Reparaturrunde: zieht die Karten nach Ready und setzt sie der Reihe nach unter der
 * Umsetzungssperre um, solange das Budget reicht. Rueckgabe `true`, wenn jede Karte eine Session
 * bekam; sonst bleiben die uebrigen in Ready, und der naechste Lauf setzt fort.
 */
async function reparaturRundeUmsetzen(ctx, lauf, karten, runde) {
  for (const id of karten) abh.board("issue", "move", id, "ready");
  log(t("reparaturRunde", { runde, max: REPARATUR_RUNDEN_MAX, karten: karten.map((id) => "#" + id).join(", ") }));
  const lock = umsetzungLockNehmen(ctx.repoRoot);
  if (!lock.ok) {
    log(t("reparaturWartet", { grund: lock.grund }));
    return false;
  }
  try {
    for (let i = 0; i < karten.length; i++) {
      const grund = reparaturBudgetGrund(ctx, lauf);
      if (grund) {
        log(t("reparaturWartet", { grund }));
        return false;
      }
      const stopp = await umsetzePaket(ctx, karten[i], lauf, `${i + 1}/${karten.length}`);  // eslint-disable-line no-await-in-loop -- NOSONAR S9382: Pakete laufen einzeln in der Hauptkopie
      if (stopp) {
        log(t("reparaturWartet", { grund: stopp }));
        return false;
      }
    }
    return true;
  } finally {
    lock.freigeben();
  }
}

/**
 * Die Reparaturschleife nach einer roten Vorbereitung (Plan #2131, A7, E2; Issue #2138; Fachplan
 * #2130, Kriterium 2): Sie zieht die Reparaturkarten mit `kit:repair` der letzten Pruefung nach
 * Ready — trotz Plansperre, denn sie beheben den Fund, der den Plan sperrt —, setzt sie ueber
 * `umsetzePaket` ohne Kette um und ruft `vorbereitungLaufen` mit denselben `optionen` erneut auf.
 *
 * Hoechstens `REPARATUR_RUNDEN_MAX` Runden je Basis `origin/<mainBranch>`; der Zaehler steht als
 * `reparaturRunden` in `.claude/push-vorbereitung.json` und zaehlt jede begonnene Runde. Die erste
 * Pruefung zaehlt nicht mit, Reparatur-Commits setzen ihn nicht zurueck. Ist die Nachpruefung der
 * letzten Runde rot, traegt sie ueber `menschKarte` die offenen Funde in die Sammelmeldung des
 * Laufs ein (Issue #2887) und haelt an. Reicht das Budget nicht (`umsetzungMin`, `kostenUsd` aus `budget`), bleiben die
 * Karten in Ready; der naechste Lauf setzt sie um, und seine Vorbereitung ist die Nachpruefung.
 *
 * In Pro gibt sie die Umsetzung an den Kreislauf der Pruefung je Karte ab (Issue #2153, Plan #2145,
 * E10): `abh.kreislauf` startet `--card-check --detach`, und die Schleife endet ohne eigene Runde.
 *
 * `erste` ist die Rueckgabe des ersten `vorbereitungLaufen`. Rueckgabe wie dort, dazu
 * `integrationen` mit dem Urteil jeder Pruefung dieses Aufrufs, die erste eingeschlossen.
 */
export async function reparaturSchleife(optionen, erste, { budget = ladeKetteBudget(ZUSTAND.config) } = {}) {
  const ctx = { repoRoot: optionen.repoRoot, args: optionen.args, budget, kosten: { kostenSumme: 0, kostenUnbekannt: 0 } };
  const lauf = {
    stand: { umgesetzt: [], angehalten: [], haltArten: {}, nichtBegonnen: [], zurueckgestellt: [], festgefahren: [] },
    gezogen: new Set(), salvageAttempted: new Set(), pruefungen: [],
    budgetMs: budget.umsetzungMin * 60 * 1000, stufeStart: abh.jetzt().getTime(),
  };
  const integrationen = [erste.integration];
  let letzte = erste;
  while (letzte.integration?.ergebnis === "rot") {
    const karten = reparaturkartenVon(letzte.integration);
    if (karten.length === 0) break;
    const runden = reparaturRundenLesen(optionen.repoRoot);
    if (runden >= REPARATUR_RUNDEN_MAX) {
      const mensch = menschKarte(0, { runden, funde: offeneFunde(letzte.vorbereitung, karten) });
      letzte.integration.karten.push(mensch);
      log(t("reparaturHalt", { runden, eintrag: mensch.eintrag }));
      break;
    }
    // In Pro setzt der Kreislauf der Pruefung je Karte um (Issue #2153, E10): im eigenen Worktree,
    // getrennt von der Hauptkopie, mit seiner Nachpruefung. Die Schleife hier endet damit.
    if (await abh.kreislauf(optionen.repoRoot)) {  // eslint-disable-line no-await-in-loop -- NOSONAR S9382: eine Reparaturrunde wartet auf die Vorbereitung der vorigen
      log(t("reparaturAbgegeben", { karten: karten.map((id) => "#" + id).join(", ") }));
      break;
    }
    reparaturRundenSetzen(optionen.repoRoot, runden + 1);
    if (!(await reparaturRundeUmsetzen(ctx, lauf, karten, runden + 1))) break;  // eslint-disable-line no-await-in-loop -- NOSONAR S9382: eine Reparaturrunde wartet auf die Vorbereitung der vorigen
    letzte = await vorbereitungLaufen(optionen);  // eslint-disable-line no-await-in-loop -- NOSONAR S9382: eine Reparaturrunde wartet auf die Vorbereitung der vorigen
    integrationen.push(letzte.integration);
  }
  return { ...letzte, integrationen };
}

// --- Der Reparaturlauf des Kreislaufs (Issue #2153, Plan #2145, E10) ---

// SYNC: dieselbe Zeile liest `reparaturErgebnisLesen` in kit/night/kartenpruefung.mjs (Pro-Teil,
// darum kein Import von hier).
const REPARATUR_ERGEBNIS = "Reparatur-Ergebnis:";

/**
 * Gibt die Reparatur an den Kreislauf der Pruefung je Karte ab, wenn der Pro-Teil `card-check` da
 * ist: startet `--card-check --detach` in `repoRoot` und liefert, ob der Start gelang. In Community
 * `false`. Gestartet wird wie nach dem Umsetzungslauf ueber `kartenpruefungStarten` (Issue #2729,
 * Plan #2727, E1): das `night.mjs` der Hauptkopie, ohne den geerbten Stand dieses Laufs.
 */
async function kreislaufAbgeben(repoRoot) {
  const pro = await import("../board/pro.mjs").catch(() => null);
  if (!pro || !(await pro.proLaden("card-check"))) return false;
  return kartenpruefungStarten(repoRoot);
}

/**
 * Die letzte Zeile des Reparaturlaufs (Issue #2153, E10): die Kosten fuer den Rahmen des Kreislaufs
 * und, wenn die Runde mit Erfolg und Commit endete, dieser Commit (Issue #2785). Der Kreislauf liest
 * ihn, statt allein dem Kopf seines Worktrees zu trauen.
 */
export function reparaturErgebnisZeile(kosten, einheit) {
  const kostenUsd = kosten.kostenUnbekannt > 0 ? null : kosten.kostenSumme;
  const commit = einheit?.ausgang === "erfolg" && einheit.commit ? einheit.commit : null;
  return `${REPARATUR_ERGEBNIS} ${JSON.stringify({ kostenUsd, ...(commit ? { commit } : {}) })}\n`;
}

/**
 * Der Reparaturlauf `--repair <N>` (Issue #2153, E10): Der Kreislauf der Pruefung je Karte startet
 * ihn in seinem Worktree, und er setzt genau Karte N mit `umsetzePaket` um — mit Laufstand,
 * Lauf-ID und Meldung an den Leitstand wie jeder Lauf. Die letzte Zeile nennt die Kosten fuer den
 * Rahmen des Kreislaufs und den Commit der Runde (`reparaturErgebnisZeile`). Beendet den Prozess selbst.
 */
export async function laufeReparatur(args) {
  const id = String(args.reparatur);
  const repoRoot = process.cwd();
  const ctx = { repoRoot, args, kosten: { kostenSumme: 0, kostenUnbekannt: 0 } };
  const lauf = {
    stand: { umgesetzt: [], angehalten: [], haltArten: {}, nichtBegonnen: [], zurueckgestellt: [], festgefahren: [] },
    gezogen: new Set(), salvageAttempted: new Set(), pruefungen: [],
  };
  log(t("reparaturLauf", { id, baum: repoRoot }));
  const stopp = await umsetzePaket(ctx, id, lauf, "1/1", { arbeitsbaum: repoRoot });
  const einheit = ZUSTAND.LAUF?.einheiten?.findLast((e) => e.id === id) ?? null;
  process.stdout.write(reparaturErgebnisZeile(ctx.kosten, einheit));
  anbindung.laufAbschliessen("regulaer");
  return abh.beenden(stopp ? 1 : 0);
}

/**
 * Nur die Vorbereitung (`--prepare`, Plan #2131, A8, A9; Issue #2139): fuer die unveroeffentlichten
 * Pakete der Hauptkopie, mit der Reparaturschleife, ohne Umsetzung aus Ready und ohne Kette. Die
 * Umsetzungssperre nimmt die Vorbereitung selbst, sobald nichts mehr baut (`vorbereitungFahren`),
 * ebenso jede Reparaturrunde. Vom Start bis zum Ende steht `laeuft` in der Datei der Vorbereitung,
 * solange sie sie nicht neu schreibt. Das Budget ist `--timeout-min`, sonst `vorbereitungMin`.
 * Der Bericht geht als Kommentar an die juengste Paket-Karte und als Feld `bericht` in die Datei.
 * Ohne unveroeffentlichtes Paket oder ohne den Pro-Teil `build-verdict` faehrt sie nichts.
 * Beendet den Prozess selbst.
 */
export async function laufeVorbereitungAllein(args) {
  const repoRoot = process.cwd();
  // In Pro gibt es keine Vorbereitung und keine Markierung „laeuft“ (Issue #2155, Plan #2145, E14).
  if (await kartenpruefungAktiv(repoRoot)) {
    log(t("vorbereitungAlleinPro"));
    anbindung.laufAbschliessen("regulaer");
    return abh.beenden(0);
  }
  vorbereitungLaeuftSetzen(repoRoot, { laufId: ZUSTAND.LAUF_STEMPEL ?? null });
  try {
    const abschluss = await abschlussDesLaufs(repoRoot);
    if (abschluss.art !== "vorbereitung") {
      log(abschluss.proMeldung ? vorbereitungProText(abschluss.proMeldung) : t("vorbereitungAlleinNichts"));
    } else {
      await vorbereitungAllein(repoRoot, args, abschluss.pakete);
    }
  } finally {
    vorbereitungLaeuftAufheben(repoRoot);
  }
  anbindung.laufAbschliessen("regulaer");
  return abh.beenden(0);
}

async function vorbereitungAllein(repoRoot, args, pakete) {
  let budget = KETTE_BUDGET_DEFAULTS;
  try {
    budget = ladeKetteBudget(ZUSTAND.config);
  } catch (e) {
    log(e.message);
  }
  const budgetMin = args.timeoutGesetzt ? args.timeoutMin : budget.vorbereitungMin;
  // Ohne Bericht je Runde: Den einen Bericht ueber das Ende schreibt dieser Lauf selbst.
  const optionen = { repoRoot, budgetMin, karten: pakete, berichtZiel: [], args };
  const { vorbereitung } = await reparaturSchleife(optionen, await vorbereitungLaufen(optionen), { budget });
  const juengste = pakete.at(-1);
  const text = vorbereitungsBericht(leseKarte(juengste) ?? { id: juengste }, vorbereitung, { repoRoot });
  berichtSchreiben(juengste, text, { stempel: `${ZUSTAND.LAUF_STEMPEL}-vorbereitung`, repoRoot });
  vorbereitungErgaenzen(repoRoot, { bericht: text });
}

/**
 * Die Vorbereitung fuer die Ketten, die sie ausloesen (`{ kette, ausgang }` je Kette): eine fuer
 * alle, mit Bericht an jeder Karte. Stufenzeilen und Laufstand bekommen nur die Ketten, die an
 * ihrem Ende stehen — eine angehaltene Kette behaelt ihren Halt am Board.
 */
async function vorbereitungFuerKetten(ausloesend) {
  const erste = ausloesend[0].kette;
  const amEnde = ausloesend.filter((e) => e.ausgang === "fertig").map((e) => e.kette);
  for (const k of amEnde) stufeBeginnt(k, "vorbereitung", k.karte.id);
  const optionen = {
    repoRoot: erste.repoRoot, budgetMin: erste.budget?.vorbereitungMin ?? KETTE_BUDGET_DEFAULTS.vorbereitungMin,
    karten: ausloesend.map((e) => String(e.kette.karte.id)), berichtZiel: ausloesend.map((e) => e.kette.karte), args: erste.args,
  };
  const { vorbereitung, zweig } = await reparaturSchleife(optionen, await vorbereitungLaufen(optionen), { budget: erste.budget });
  const vorbereitet = vorbereitung.ergebnis !== "nicht-vorbereitet";
  for (const k of amEnde) {
    if (vorbereitung.buildDienstPro) k.laufstand.hinweis = t("buildDienstPro", { zweig, meldung: vorbereitung.buildDienstPro });
    stufeEndet(k, "vorbereitung", k.karte.id, vorbereitet ? { ausgang: "fertig" } : { ausgang: "abgebrochen", grund: vorbereitung.grund });
    if (vorbereitet && endetAmZiel(k, "vorbereitung")) log(t("vorbereitungZiel", { ziel: k.ziel, id: k.karte.id }));
  }
  return vorbereitung;
}

/**
 * Der Pruefzweig, auf dem der Build-Dienst die Vorbereitung prueft, oder `null`: nur, wenn die
 * Push-Stufe im Build-Dienst prueft und die Session `gruen` oder `gruen-offen` mit dem
 * Build-Dienst-Punkt hinterliess. Dieselbe Bedingung entscheidet, wessen Urteil der
 * Integrationslauf der Kette ist (Issue #1985, E12).
 */
function buildDienstZweig(repoRoot, vorbereitung) {
  if (vorbereitung.ergebnis !== "gruen" && vorbereitung.ergebnis !== "gruen-offen") return null;
  const zweig = pruefzweigDesLaufs(repoRoot);
  if (!zweig) return null;
  if (vorbereitung.ergebnis === "gruen-offen" && !(vorbereitung.offen ?? []).includes(buildDienstPunkt(zweig))) return null;
  return zweig;
}

/**
 * Der Lauf im Build-Dienst nach der Vorbereitung (Plan #1965, E1, E2, E10; Issue #1974): nur,
 * wenn die Push-Stufe im Build-Dienst prueft und die Session `gruen` oder `gruen-offen` mit dem
 * Build-Dienst-Punkt hinterliess. Die Umsetzungssperre ist da schon frei (E2) — gewartet wird
 * bis zu 90 Minuten, ohne sichtbaren Lauf 5 (Issue #2132), und andere Umsetzungen sollen weiterlaufen. Die Stufenzeile nennt den
 * erreichten Schritt und das Urteil. Bei lokalem Pruefweg bleibt alles wie zuvor (Kriterium 9).
 *
 * Rueckgabe ist die Vorbereitung mit dem Urteil unter `buildDienst`; scheitert der Schritt
 * selbst, die unveraenderte, und der Grund steht im Protokoll. Fehlt der Pro-Teil dafuer (in
 * Community, Issue #2018), schiebt der Runner nichts: Die Vorbereitung traegt dann die
 * Pro-Meldung unter `buildDienstPro`, und Stufenzeile, Laufstand und Bericht nennen sie.
 */
async function buildDienstLaufen(repoRoot, vorbereitung, zweig = buildDienstZweig(repoRoot, vorbereitung)) {
  if (zweig === null) return vorbereitung;
  try {
    const ausgang = await vorbereitungImBuildDienst({ repoRoot, zweig });
    if (ausgang.ergebnis === "pro") {
      log(t("stufeZeile", { stufe: t("stufenwortVorbereitung"), grund: t("buildDienstPro", { zweig, meldung: ausgang.meldung }) }));
      return { ...vorbereitung, buildDienstPro: ausgang.meldung };
    }
    log(t("stufeZeile", {
      stufe: t("stufenwortVorbereitung"),
      grund: t("buildDienstStufe", {
        zweig, schritt: t(`buildDienstSchritt_${ausgang.schritt}`), urteil: t(`buildDienstUrteil_${ausgang.ergebnis}`),
        grund: ausgang.grund ? ` — ${ausgang.grund}` : "",
        bereinigung: ausgang.bereinigung === "offen" ? t("buildDienstBereinigungOffen") : "",
      }),
    }));
    return { ...ausgang.vorbereitung, karten: vorbereitung.karten };
  } catch (e) {
    log(t("stufeZeile", { stufe: t("stufenwortVorbereitung"), grund: t("buildDienstFehler", { zweig, meldung: e.message }) }));
    return vorbereitung;
  }
}

// --- Der Bericht des Laufs am Fachplan (Plan #638, A10, A11; Issue #645) ---
//
// Der Bericht selbst steht seit Issue #1230 im Teil kit/night/bericht.mjs (Plan #1199,
// E17). Was hier steht, ruft allein die Kette.

/**
 * Der Vorflug ist vor der ersten Kette gescheitert: Der Vorab-Stand jedes Kandidaten wird
 * `abgebrochen` mit `Kette nicht gestartet` und dem Befund (Issue #1090, E17) — der
 * fruehere eigene Kommentar geht darin auf. Das Label bleibt, die Geste ist nicht
 * verbraucht, denn es lief nichts. Ohne `fail`, weil der Aufrufer gleich selbst hart stoppt.
 */
function ketteNichtGestartet(kandidaten, grund) {
  const zeit = abh.jetzt().toISOString();
  for (const k of kandidaten) {
    const ergebnis = standSetzen(k.id, "abgebrochen", t("nichtGestartetStand", { zeit, grund }), { budgetMs: ABBRUCH_BUDGET_MS });
    log(ergebnis === "geschrieben"
      ? t("nichtGestartetGeschrieben", { id: k.id })
      : t("nichtGestartetOffen", { id: k.id }));
  }
}

/**
 * Der einmalige Hinweis an einer Anforderung, die die Kette wegen fehlender Pruefung
 * abgelehnt hat (Fachplan #702, Kriterium 4; Issue #719).
 *
 * Grund und naechster Schritt stehen im Wortlaut des Protokolls: Wer die Karte
 * liest, soll nicht erst im Protokoll nachsehen muessen. Einmalig wird der Kommentar
 * ueber den Anker — die Karte wird vorher zurueckgelesen, wie die Kette es mit ihren
 * Ueberholt-Kommentaren haelt (Plan #716, E3).
 *
 * Nicht lesbar heisst nicht schreiben: Ohne die vorhandenen Kommentare ist nicht zu
 * entscheiden, ob der Hinweis schon dasteht, und ein Lauf, der das bei jedem Start neu
 * versucht, haengte der Karte den Hinweis mehrfach an. Ein gescheiterter Board-Aufruf
 * wird protokolliert und haelt den Lauf nicht auf — der Kommentar ist Hinweis, kein Gate.
 */
function pruefungFehltKommentieren(u, anker = KETTE_UNGEPRUEFT_ANKER, po = "Ungeprueft") {
  const karte = leseKarte(u.id);
  if (!karte) {
    log(t("hinweisNichtLesbar", { id: u.id }));
    return;
  }
  if (kommentareVon(karte).some((k) => traegtAnker(k, anker))) {
    log(t("hinweisSchonDa", { id: u.id }));
    return;
  }
  const kopf = namen ? namen.markerName(namen.erkenneMarker(anker), namen.prozessSprache()) : anker;
  const text = vermerkBauen({ kopf, was: t(`poKette${po}Was`), handlungen: [t(`poKette${po}Handlung`, { id: u.id })], einzelheiten: `${u.grund}.` });
  const res = abh.boardRoh("issue", "comment", String(u.id), "--text", `${text}\n`);
  log(res.status === 0
    ? t("hinweisGeschrieben", { id: u.id })
    : t("hinweisNicht", { id: u.id, text: res.text.slice(0, 120) }));
}

/** Traegt der Kommentar den Anker, unter beiden Namen? Je Zeile, wie `k.includes(anker)` es tat (Issue #1443). */
function traegtAnker(kommentar, anker) {
  const sache = erkenneMarker(anker);
  return String(kommentar).split("\n").some((z) => erkenneMarker(z) === sache);
}

/**
 * Der Hinweis, dass das Board `review:fertig` offenbar gar nicht kennt (Fachplan #702,
 * Kriterium 8; Plan #716, E4).
 *
 * Ob das Kennzeichen am Board definiert ist, kann der Runner nicht fragen — kein
 * Kommando liest die dort angelegten Labels. Der Hinweis entsteht deshalb als Heuristik
 * ueber die ohnehin geholte Liste: Traegt keine einzige Karte das Label, ist er in
 * beiden Lesarten wahr, und sein Text nennt beide Wege.
 *
 * Er erscheint nur, wenn mindestens eine Anforderung deshalb abgelehnt wurde — ohne
 * Adressaten waere er Rauschen in jedem Protokoll. In Vorschau und Lauf gleichermassen:
 * Er schreibt nichts, er sagt nur etwas.
 */
function hinweisAufUnbekanntesKennzeichen(alle, abgelehnt, kettenLabel) {
  if (abgelehnt.length === 0 || (alle || []).some(hatReviewFertigLabel)) return;
  log(t("kennzeichenUnbekannt", { label: reviewFertigLabelName() }));
  log(t("kennzeichenWege", { kettenLabel }));
}

/**
 * Die uebersprungenen Karten eines Laufs: Protokollzeile und Einheit im Ergebnisstand
 * wie bisher, dazu der Hinweis an den wegen fehlender Pruefung abgelehnten Anforderungen
 * (Issue #719).
 *
 * Beides steht VOR dem Reviewer-Vorflug (Plan #716, E7): Der Vorflug betrifft nur die
 * laufenden Ketten; scheitert er, sollen die abgelehnten Fachplaene ihren Kommentar
 * trotzdem schon haben.
 */
function uebersprungeneVerbuchen(uebersprungen, alle, kettenLabel, dryRun) {
  // Erkannt am festen Praefix, nicht am ganzen Grundtext: Der traegt je Karte ihre
  // Nummer und ist deshalb kein Vergleichswert.
  const abgelehnt = uebersprungen.filter((u) => istUngeprueftGrund(u.grund));
  for (const u of uebersprungen) {
    log(t("uebersprungen", { id: u.id, titel: u.title, grund: u.grund }));
    einheitErgaenzen(einheitAnlegen(u.id, u.title), { ausgang: "uebersprungen", grund: u.grund, grundArt: "sonst" });
    // Der Dry-Run schreibt nichts ans Board; der Hinweis auf das Kennzeichen kommt
    // auch dort, er ist nur eine Protokollzeile.
    if (!dryRun && abgelehnt.includes(u)) pruefungFehltKommentieren(u);
    // Die unpassende Einstellung (Issue #1244, A9) auf demselben Weg, mit eigenem Anker.
    if (!dryRun && istZielUnpassendGrund(u.grund)) pruefungFehltKommentieren(u, KETTE_ZIEL_ANKER, "Ziel");
  }
  hinweisAufUnbekanntesKennzeichen(alle, abgelehnt, kettenLabel);
}

/**
 * Fuehrt eine Stufe der Kette aus und meldet danach den Lauf (Issue #794).
 *
 * Der Grund liegt bei der Gegenstelle: kanban-kit erklaert einen nicht abgeschlossenen
 * Lauf fuer verstummt, wenn laenger als seine Stillefrist keine neue Meldung kam, und
 * als Lebenszeichen zaehlt allein eine Meldung (kanban-kit #1086, AK 6; ein eigenes
 * Lebenszeichen hat es mit #1074 bewusst abgelehnt). Zwischen der Startmeldung (Issue
 * #743) und der ersten Paket-Meldung lag bis hierher die ganze Planungsphase — mit den
 * Budgets dieses Repos bis zu 95 Minuten, mehr als die Frist. Ein gesunder Kettenlauf
 * fiel dort mitten in der Planung aus den aktiven Laeufen.
 *
 * Die Stufe meldet, nicht ihr Ausgang: Jede Stufe hat ein Budget von hoechstens 30
 * Minuten, und weil dieser Wrapper JEDEN Aufruf in `stufenDerKette` umschliesst, fuehrt
 * kein Weg durch die Kette ueber zwei Stufen ohne Meldung — gleich, ob eine Stufe fertig
 * wird, anhaelt oder abbricht. Stuende der Aufruf stattdessen an den Rueckgabepunkten der
 * Stufen selbst, waere er an jedem neuen `return` erneut zu bedenken.
 *
 * Erst schreiben, dann melden, wie beim Start: `laufMelden()` liest ERGEBNIS_FILE ueber
 * einen eigenen Prozess von der Platte. Ohne eigene Protokollzeile — `laufMelden()`
 * bringt seine eigene mit, und `meldezeile()` fasst sie ueber den ganzen Lauf zu einer
 * zusammen.
 */
async function mitMeldung(stufe) {
  const ergebnis = await stufe();
  schreibeErgebnisstand();
  laufMelden();
  return ergebnis;
}

// --- Vorhandenes Ergebnis einer Stufe (Issue #1086, Plan #1079 E2, E9, E10, E11) ---
//
// Eine Stufe prueft vor ihrem Start und nach jedem Abbruch am Board, ob ihr Ergebnis
// schon vorliegt, statt vorher und nachher zu vergleichen: Der Vergleich sieht nach einem
// Absturz nichts mehr. So gilt ein Pruefvermerk, der vor dem Zeitlimit im Plan stand, als
// Ergebnis (Belegfall 2 aus #1075), und `kit:night` an der Karte setzt bei der ersten
// Stufe ohne Ergebnis an.

// Ein Plan in Done zaehlt nicht: Wer einen frischen Plan will, schliesst den alten (E9).
const PLAN_VORHANDEN_SPALTEN = new Set(["backlog", "ready", "in_review"]);
const PAKET_UMGESETZT_SPALTEN = new Set(["in_review", "done"]);
// Der Kopf des Kommentars, den `werteInReview` an ein Paket mit Nachweis-Mangel schreibt, ist
// der Marker `nachweisMangel` im Register (Issue #1443).
// Der Wortlaut des Teilschnitts (E10) steht als `teilschnitt` in TEXTE.

// Die Woerter `begonnen|fertig` eines Stufeneintrags, je Schluessel in TEXTE.
const EINTRAG_WORT = Object.freeze({ begonnen: "eintragBegonnen", fertig: "eintragFertig" });

/** Die Sprache des Prozesses; ohne Register Deutsch. */
const spracheJetzt = () => (namen ? namen.prozessSprache() : "de");

/** Das Wort einer Stufe im Laufstand in `sprache` — englisch nach der Vorlage `packages`, `coverage` … */
const stufenWortIn = (sprache, stufe) => textIn(sprache, `stufenwort${stufe[0].toUpperCase()}${stufe.slice(1)}`);

/** Der Stufeneintrag in der Sprache `sprache`: `<stufe> begonnen|fertig für #<ziel>`. */
const stufenEintragIn = (sprache, stufe, was, ziel) => textIn(sprache, "stufenEintrag",
  { stufe: stufenWortIn(sprache, stufe), was: textIn(sprache, EINTRAG_WORT[was]), ziel });

/** Ein Laufstand-Eintrag einer Stufe in der Sprache des Prozesses; die Sprachen mischen sich darin nicht. */
const stufenEintrag = (stufe, was, ziel) => stufenEintragIn(spracheJetzt(), stufe, was, ziel);

const regexText = (text) => text.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);

/**
 * Traegt einer der Texte den Eintrag — in einer der beiden Sprachen, denn ein frueherer Lauf
 * kann in der anderen geschrieben haben; mit Zahlgrenze, sonst passte #12 auf #123.
 */
function eintragDa(texte, stufe, was, ziel) {
  const muster = Object.keys(TEXTE).map((sprache) =>
    new RegExp(String.raw`(?:^|[^\w])${regexText(stufenEintragIn(sprache, stufe, was, ziel))}(?!\d)`, "m"));
  return texte.some((t) => muster.some((m) => m.test(t)));
}

/**
 * Tragen die Laufstand-Texte `pakete fertig` oder `abdeckung fertig` fuer den Plan `planId` (E9)?
 * Die Regel der Stufe pakete, dazu fuer den Taktgeber (Issue #2439, Plan #2427 A3), der mit den
 * Texten aus `issue list` rechnet statt mit dem Board.
 */
export function paketeFertig(texte, planId) {
  return eintragDa(texte, "pakete", "fertig", planId) || eintragDa(texte, "abdeckung", "fertig", planId);
}

/**
 * Der Kommentar `## Laufstand` einer Karte, wie er jetzt am Board steht — leer ohne ihn.
 */
const laufstandAmBoard = (karteId) => kommentareVon(leseKarte(karteId)).filter(istLaufstandKommentar);

/**
 * Der Laufstand-Text der tragenden Karte aus allen Quellen (E10): der Kommentar, wie ihn
 * die Kette beim Start vorfand (`auftrag.laufstandVorher`), wie er jetzt steht, und die
 * Standzeilen dieser Karte in jedem Journal unter `.claude/lauf/`. Der Kommentar wird bei
 * jedem Wechsel ersetzt — von den eigenen Stufen dieses Laufs, von einem Abbruch oder vom
 * Waechter —, das Journal haengt nur an und haelt die Stufenzeilen fest.
 */
function laufstandTexte(auftrag) {
  const karteId = auftrag.karte.id;
  const texte = [...(auftrag.laufstandVorher ?? []), ...laufstandAmBoard(karteId)];
  const ordner = join(auftrag.repoRoot, LAUF_ORDNER);
  if (existsSync(ordner)) {
    for (const name of readdirSync(ordner).filter((n) => n.endsWith(".jsonl")).sort(vergleicheText)) {
      for (const s of journalLesen(join(ordner, name)).staende) {
        if (s.karte === String(karteId)) texte.push(String(s.text ?? ""));
      }
    }
  }
  return texte;
}

/**
 * Ist dieses Paket umgesetzt (E9)? In In review oder Done und ohne den Kommentar, den
 * `werteInReview` bei fehlendem, unlesbarem oder rotem Nachweis schreibt — derselbe Guard
 * wie dort (Issue #471). Exportiert fuer die Tests.
 */
export function paketUmgesetzt(issue) {
  if (!issue || !PAKET_UMGESETZT_SPALTEN.has(issue.status)) return false;
  return !kommentareVon(issue).some((k) => erkenneMarker(k) === "nachweisMangel");
}

/** Die Arbeitspakete zum Plan am Board, aufsteigend nach Nummer. */
function paketeZumPlan(planId) {
  return abh.board("issue", "list")
    .filter((i) => stammtAusErzeugung(i, planId, "issue"))
    .sort((a, b) => Number(a.id) - Number(b.id))
    .map((i) => String(i.id));
}

/**
 * Liegt das Ergebnis dieser Stufe schon vor (E9)? `null`, wenn nicht, sonst ein Objekt mit
 * dem, was die folgenden Stufen brauchen.
 *
 * `auftrag` traegt `karte` (die Karte, die die Kette traegt), `F`, `repoRoot`, dazu je
 * nach Stufe `planId` und `paketIds`. Die Eintraege von pakete und abdeckung stehen an der
 * tragenden Karte (E2). `abdeckung fertig` deckt `pakete fertig` mit: Der Laufstand-
 * Kommentar nennt nur den zuletzt abgeschlossenen Schritt, und die Abdeckung kommt nach
 * den Paketen.
 */
export function ergebnisVorhanden(stufe, auftrag) {
  return Object.hasOwn(ERGEBNIS_REGELN, stufe) ? ERGEBNIS_REGELN[stufe](auftrag) : null;
}

/** Die fuenf Ergebnisregeln aus E9, je Stufe eine. */
const ERGEBNIS_REGELN = {
  plan: (auftrag) => {
    const plan = abh.board("issue", "list")
      .filter((i) => PLAN_VORHANDEN_SPALTEN.has(i.status) && stammtAusErzeugung(i, auftrag.F, "plan"))
      .sort((a, b) => Number(b.id) - Number(a.id))[0];
    return plan ? { id: String(plan.id) } : null;
  },
  // Der Marker zaehlt nur, solange kein gueltiger Pruefstand eine Aenderung meldet (Plan #1697 E8).
  review: (auftrag) => {
    const plan = leseKarte(auftrag.planId);
    return hatPlanReviewMarker(plan?.body) && !pruefstandVeraltet(plan) ? {} : null;
  },
  pakete: (auftrag) => (paketeFertig(laufstandTexte(auftrag), auftrag.planId) ? { ids: paketeZumPlan(auftrag.planId) } : null),
  abdeckung: (auftrag) => (eintragDa(laufstandTexte(auftrag), "abdeckung", "fertig", auftrag.planId) ? {} : null),
  umsetzung: (auftrag) => {
    const ids = auftrag.paketIds ?? [];
    return ids.length > 0 && ids.every((id) => paketUmgesetzt(leseKarte(id))) ? { ids } : null;
  },
};

/**
 * Der Teilschnitt (E10): Der Laufstand dieser Karte traegt `pakete begonnen für #M` ohne
 * `pakete fertig für #M`, und am Board liegen schon Pakete zum Plan. Die Stufe startet
 * dann nicht — `/issues` kennt keinen Wiedereinstieg, und eine Wiederholung legte doppelt
 * an. Pakete ohne jeden Laufstand-Eintrag zaehlen wie bisher (Issue #895): Die Stufe
 * laeuft. `null` ohne Teilschnitt.
 */
function teilschnitt(auftrag, planId) {
  if (!eintragDa(laufstandTexte(auftrag), "pakete", "begonnen", planId)) return null;
  const ids = paketeZumPlan(planId);
  if (ids.length === 0) return null;
  return { ausgang: "abgebrochen", grund: t("teilschnitt", { ids: ids.map((id) => "#" + id).join(", ") }) };
}

// Der Wortlaut von `wartet` bei einem inhaltlichen Halt (E1), wie er im Regeltext steht.
const haltWartet = () => t("haltWartet", { anker: KETTE_HALT_ANKER });

/**
 * Schreibt den Laufstand der tragenden Karte (E2): zuletzt begonnener und zuletzt
 * abgeschlossener Schritt, darueber bei einem Abbruch oder Halt dessen Grund. Ein Board,
 * das nicht annimmt, haelt nichts an — `standSetzen` laesst die Zeile offen im Journal.
 */
function ketteStand(kette, zustand, kopf = null) {
  const s = kette.laufstand;
  const zuletzt = [
    ...(s.begonnen ? [t("zuletztBegonnen", { eintrag: s.begonnen })] : []),
    ...(s.abgeschlossen ? [t("zuletztAbgeschlossen", { eintrag: s.abgeschlossen })] : []),
  ];
  // Ein Hinweis der Stufe, etwa die Pro-Meldung zur Pruefung im Build-Dienst (Issue #2018).
  const bloecke = [kopf, zielZeilen(kette).join("\n"), zuletzt.join("\n"), s.hinweis].filter(Boolean);
  standSetzen(kette.karte.id, zustand, bloecke.join("\n\n"), { repoRoot: kette.repoRoot });
  kette.standGesetzt = true;
}

/**
 * Die Zeilen unter dem Kopf jeder Fassung (Plan #1243, E5, E16): Nach dem Verbrauch der
 * Labels beim Start liest das Board Ziel und Prueferzahl nur noch hier. Ohne Ziel und ohne
 * `planreview:*` leer — dann bleibt der Laufstand wie vor #1251.
 */
function zielZeilen(kette) {
  const grenze = grenzeVorZiel(kette);
  return [
    ...(kette.ziel ? [`${nameDerSprache("markerName", "ziel", "Ziel:")} ${zielWort(kette.ziel)}`] : []),
    ...(kette.planReviewer ? [`${nameDerSprache("markerName", "pruefer", "Prüfer:")} ${kette.planReviewer}`] : []),
    ...(grenze ? [`${nameDerSprache("markerName", "grenze", "Grenze:")} ${stufenWortIn(spracheJetzt(), grenze)}`] : []),
  ];
}

/**
 * Das Ziel, wie es der Laufstand nennt: der Name des Ziel-Labels ohne Praefix, englisch also
 * `packages` zu `goal:packages` (Vorlage am Plan #1420). Ein Wort des Textes in der Sprache
 * des Prozesses, kein Label — darum nicht englisch in jedem Projekt (Issue #1553).
 */
function zielWort(ziel) {
  const sache = KETTE_ZIELE.find((z) => z.ziel === ziel)?.sache;
  return sache ? nameDerSprache("labelName", sache, `ziel:${ziel}`).replace(/^[^:]*:/, "") : ziel;
}

// Die Stufen der Kette in fester Folge, je mit dem Uebergang, ueber den sie folgt (E5).
const STUFEN_FOLGE = Object.freeze([
  ["plan", null], ["review", "planReview"], ["pakete", "reviewPakete"], ["abdeckung", "paketeAbdeckung"],
  ["umsetzung", "abdeckungUmsetzung"], ["vorbereitung", "umsetzungVorbereitung"],
]);

/**
 * Die letzte erreichbare Stufe, wenn ein im Projekt gesperrter Uebergang (ausdrueckliches
 * `false`) vor der Endstufe des Ziels liegt — sonst `null`. Beim Plan-Auftrag beginnt die
 * Kette bei `pakete`; die Uebergaenge davor betreffen sie nicht.
 */
function grenzeVorZiel(kette) {
  const endstufe = KETTE_ZIELE.find((z) => z.ziel === kette.ziel)?.endstufe;
  if (!endstufe) return null;
  const erste = STUFEN_FOLGE.findIndex(([stufe]) => stufe === (kette.art === "plan" ? "pakete" : "plan"));
  for (let i = erste + 1; i < STUFEN_FOLGE.length; i++) {
    if (kette.uebergaenge?.[STUFEN_FOLGE[i][1]] === false) return STUFEN_FOLGE[i - 1][0];
    if (STUFEN_FOLGE[i][0] === endstufe) return null;
  }
  return null;
}

// Was nach dem Ende am Ziel dem Menschen gehoert (E5), je Ziel.
// Die Saetze stehen in TEXTE, hier ihre Schluessel.
const ALS_NAECHSTES = Object.freeze({
  plan: "naechstesPlan",
  pakete: "naechstesPakete",
  umsetzung: "naechstesUmsetzung",
  "push-vorbereitet": "naechstesPushVorbereitet",
});

/**
 * Die Zeile `Als Nächstes:` am Ziel. Wartet ein Menschenschritt (Issue #1281), ist er der
 * naechste Handgriff — nicht der Text aus ALS_NAECHSTES, der die Kette fuer erledigt ausgibt.
 */
function alsNaechstes(kette) {
  const wartend = wartendeMenschenschritte(kette.stufen?.umsetzung);
  if (wartend.length === 0) return t(ALS_NAECHSTES[kette.ziel]);
  const haengen = new Set(wartend.flatMap((w) => w.haengen));
  return t("naechstesMenschenschritt", { ids: wartend.map((w) => "#" + w.id).join(", "), id: kette.karte.id, anzahl: haengen.size });
}

/** Der Laufstand zum Beginn einer Stufe. `ziel` ist die Karte, an der sie arbeitet. */
function stufeBeginnt(kette, stufe, ziel) {
  kette.laufstand.begonnen = t("stufenEintragZeit", { eintrag: stufenEintrag(stufe, "begonnen", ziel), zeit: abh.jetzt().toISOString() });
  ketteStand(kette, "laeuft");
}

/** Der Laufstand zum Ende einer Stufe — `fertig`, oder ihr Abbruch beziehungsweise Halt. */
function stufeEndet(kette, stufe, ziel, ergebnis) {
  if (ergebnis.ausgang === "fertig") {
    kette.laufstand.abgeschlossen = t("stufenEintragZeit", { eintrag: stufenEintrag(stufe, "fertig", ziel), zeit: abh.jetzt().toISOString() });
    // Nach der Umsetzung entscheidet ein offener Menschenschritt den Ausgang (Plan #3331, E4, E17):
    // Laufstand `fertig` mit „wartet auf dich“ statt `fertig bis <ziel>`, kein `run:waiting`.
    if (stufe === "umsetzung") kette.amMenschen = offeneMenschenschritte(kette);
    if (stufe === "umsetzung" && kette.amMenschen) {
      ketteStand(kette, "fertig", wartetZeile(kette));
      return;
    }
    // Die Vorbereitung ist die letzte Stufe jeder Kette (Issue #2136): Danach steht sie an ihrem Ziel.
    const amEnde = endetAmZiel(kette, stufe) || (stufe === "vorbereitung" && kette.ziel);
    ketteStand(kette, "fertig", amEnde ? t("fertigBis", { ziel: zielWort(kette.ziel), naechstes: alsNaechstes(kette) }) : null);
  } else if (ergebnis.ausgang === "angehalten") {
    // Haelt ein Paket der Umsetzung an, steht die Frage am Paket, nicht an dieser Karte (E17).
    ketteStand(kette, "wartet", ergebnis.ohneHaltAmFachplan ? t("haltMitGrund", { grund: ergebnis.grund }) : haltWartet());
  } else {
    ketteStand(kette, ergebnis.ausgang === "abgebrochen" ? "abgebrochen" : "fertig",
      t("ausgangStufe", { ausgang: ergebnis.ausgang, stufe, grund: ergebnis.grund ?? t("ohneGrund") }));
  }
}

/**
 * Eine Stufe mit Ergebnispruefung (E9): vorher am Board nachsehen und ohne Session
 * `fertig` mit `vorgefunden: true` melden; sonst laufen lassen und nach dem Abbruch
 * einer Session noch einmal nachsehen. `vorfinden` setzt den Stand der Stufe fuer den vorgefundenen
 * Fall und liefert das Ergebnis der Stufe.
 */
async function stufeMitErgebnis(kette, stufe, ziel, { auftrag, laufen, vorfinden, vorab = null }) {
  const vorhanden = ergebnisVorhanden(stufe, auftrag);
  if (vorhanden) {
    log(t("ergebnisLiegtVor", { stufe }));
    const ergebnis = vorfinden(vorhanden);
    stufeEndet(kette, stufe, ziel, ergebnis);
    return ergebnis;
  }
  const sperre = vorab?.();
  if (sperre) {
    log(t("stufeZeile", { stufe, grund: sperre.grund }));
    stufeEndet(kette, stufe, ziel, sperre);
    return sperre;
  }
  const vorherLog = schrittBeginnen(kette.karte.id, stufe);
  try {
    return await stufeLaufen(kette, stufe, ziel, { auftrag, laufen, vorfinden });
  } finally {
    schrittEnden(vorherLog);
  }
}

/** Der laufende Teil von `stufeMitErgebnis`, ganz im Protokoll seines Schritts. */
async function stufeLaufen(kette, stufe, ziel, { auftrag, laufen, vorfinden }) {
  stufeBeginnt(kette, stufe, ziel);
  let ergebnis = await laufen();
  // Nur nach dem Abbruch einer SESSION von aussen (Testlimit, Haengen, technischer Fehler): Dort
  // ist offen, was sie hinterlassen hat. Ein harter Stopp ist dagegen ein Urteil ueber das
  // Ergebnis. Die wartende Sitzung ebenso: Sie sagt selbst, dass ihre Arbeit noch nicht durch
  // ist (Issue #778). Der Kostendeckel bricht keine Stufe mehr ab (Issue #2890).
  if (ergebnis.ausgang === "abgebrochen" && ergebnis.sitzungsAbbruch) {
    const nachher = ergebnisVorhanden(stufe, auftrag);
    if (nachher) {
      log(t("abgebrochenErgebnisDa", { stufe, grund: ergebnis.grund }));
      ergebnis = vorfinden(nachher, kette.stufen[stufe]);
    }
  }
  stufeEndet(kette, stufe, ziel, ergebnis);
  return ergebnis;
}

// --- Freigegebene Uebergaenge (Issue #1087, Plan #1079 E1, E12) ---

// Die beiden Wortlaute von `wartet` aus E1, wie sie im Regeltext stehen.
const uebergangNichtFreigegeben = (uebergang) => t("uebergangNichtFreigegeben", { uebergang });
const ohneFreigabeZurUmsetzung = () => t("ohneFreigabeZurUmsetzung");

/**
 * Folgt die naechste Stufe automatisch? Gesperrt wird nur das Folgen auf eine Stufe, die in
 * DIESEM Lauf lief. War die vorige vorgefunden, ist die naechste die erste offene, und dort
 * hat der Mensch mit `kit:night` selbst angestossen — sonst setzte die Geste, die der
 * Wartetext nennt, nie bei der wartenden Stufe an. Gesperrt ist nur ein ausdrueckliches
 * `false`; ein nicht gesetzter `abdeckungUmsetzung` (`null`) sperrt nicht (Issue #1105).
 */
const uebergangGesperrt = (kette, uebergang, vorige) => !vorige.vorgefunden && kette.uebergaenge[uebergang] === false;

/** Ende der Kette vor `stufe`: Laufstand `wartet` mit dem Wortlaut, Ausgang `unvollstaendig`. */
function ketteWartet(kette, stufe, text) {
  log(t("stufeZeile", { stufe, grund: text }));
  ketteStand(kette, "wartet", text);
  return { ausgang: "unvollstaendig", grund: text, stufe };
}

/**
 * Ende an der Projektgrenze vor `stufe`: derselbe Wartetext wie bisher, dazu der Vermerk
 * `projektgrenze` fuer den Bericht des Laufs (E6) — kein eigener Ausgang.
 */
function anDerGrenze(kette, stufe, uebergang) {
  return { ...ketteWartet(kette, stufe, uebergangNichtFreigegeben(uebergang)), projektgrenze: true };
}

/**
 * Endet die Kette nach der Abdeckung? Das GO steht an der Karte (`kit:durchziehen`), das
 * Projekt kann es nur zulassen (E12). Ohne Label endet sie `fertig`, nur ein gesetztes `true`
 * laesst sie auf die Freigabe der Karte warten; mit Label sperrt nur ein gesetztes `false`
 * (Issue #1105). `null`, wenn die Umsetzung folgt.
 */
function vorDerUmsetzung(kette, abdeckung) {
  if (kette.variante !== "B") {
    return kette.uebergaenge.abdeckungUmsetzung === true ? ketteWartet(kette, "umsetzung", ohneFreigabeZurUmsetzung()) : { ausgang: "fertig" };
  }
  return uebergangGesperrt(kette, "abdeckungUmsetzung", abdeckung)
    ? anDerGrenze(kette, "umsetzung", "abdeckungUmsetzung")
    : null;
}

/**
 * Endet die Kette nach `stufe` an ihrem Ziel (Plan #1243, A2)? Dann Ausgang `fertig` mit
 * dem Vermerk `zielErreicht`, sonst `null`. Ohne Ziel nie. `push-vorbereitet` endet nach
 * der Stufe `vorbereitung`, die der Lauf nach allen Ketten faehrt (`vorbereitungLaufen`).
 */
function amZiel(kette, stufe) {
  if (!endetAmZiel(kette, stufe)) return null;
  if (stufe === "umsetzung" && kette.amMenschen) return wartetAufDich(kette);
  log(t("zielErreicht", { ziel: zielWort(kette.ziel), stufe }));
  return { ausgang: "fertig", zielErreicht: true };
}

/** Ist `stufe` die letzte Stufe zum Ziel der Kette? Eine Regel fuer `amZiel` und den Laufstand. */
function endetAmZiel(kette, stufe) {
  if (!kette.ziel) return false;
  const endstufe = KETTE_ZIELE.find((z) => z.ziel === kette.ziel)?.endstufe;
  return endstufe === stufe;
}

/**
 * Nach der fertigen Umsetzung (Plan #1243, A4, E7; Plan #2131, A1): Liegen unveroeffentlichte
 * Pakete vor, meldet die Kette `vorbereitung: true` — die Stufe selbst laeuft einmal je Lauf nach
 * allen Ketten —, unabhaengig vom Ziel. Mit Ziel `push-vorbereitet` wartet sie vor einem im Projekt
 * gesperrten Uebergang wie bisher; sonst wirkt dieses Ziel wie `umsetzung` (Issue #2136) und endet
 * ohne Vorbereitung hier an seinem Ziel.
 */
async function nachDerUmsetzung(kette, umsetzung) {
  // In Pro gibt es keine Vorbereitung (Plan #2145, E14; Issue #2155): `push-vorbereitet` wirkt wie
  // `umsetzung`, und der Laufstand sagt das in einer Zeile.
  if (kette.ziel === "push-vorbereitet" && await kartenpruefungAktiv(kette.repoRoot)) {
    kette.laufstand.hinweis = t("pushVorbereitetPro");
    return ohneVorbereitungAmZiel(kette);
  }
  if (kette.ziel === "push-vorbereitet" && vorbereitungGesperrt(kette, umsetzung)) {
    return anDerGrenze(kette, "vorbereitung", "umsetzungVorbereitung");
  }
  if (await vorbereitungFaellig(kette, umsetzung)) {
    const ende = amZiel(kette, "umsetzung") ?? (kette.amMenschen ? wartetAufDich(kette) : { ausgang: "fertig" });
    return { ...ende, vorbereitung: true };
  }
  return amZiel(kette, "umsetzung") ?? ohneVorbereitungAmZiel(kette);
}

/**
 * Loest die Kette die Vorbereitung aus? Hat ihre Umsetzung in diesem Lauf Pakete gebaut, hat das
 * Ende der Stufe schon entschieden (`integrationNachDenPaketen`). Fand sie die Umsetzung fertig vor,
 * entscheidet dieselbe Regel jetzt: unveroeffentlichte Pakete und der Pro-Teil `build-verdict`.
 */
async function vorbereitungFaellig(kette, umsetzung) {
  const stand = kette.stufen.umsetzung;
  if (stand?.vorbereitung) return true;
  if ((stand?.umgesetzt?.length ?? 0) > 0 || vorbereitungGesperrt(kette, umsetzung)) return false;
  return (await abh.abschluss(kette.repoRoot)).art === "vorbereitung";
}

/**
 * Das Ende einer Kette mit Ziel `push-vorbereitet` ohne Vorbereitung (Issue #2136): Das Ziel wirkt
 * wie `umsetzung`, die Kette steht nach der Umsetzung an ihrem Ziel. Jedes andere Ziel endet wie bisher.
 */
function ohneVorbereitungAmZiel(kette) {
  if (kette.amMenschen) {
    // Den Hinweis aus dem Pro-Zweig traegt erst dieser Stand (wie `fertig bis` unten).
    if (kette.ziel === "push-vorbereitet") ketteStand(kette, "fertig", wartetZeile(kette));
    return wartetAufDich(kette);
  }
  if (kette.ziel !== "push-vorbereitet") return { ausgang: "fertig" };
  log(t("zielErreicht", { ziel: zielWort(kette.ziel), stufe: "umsetzung" }));
  ketteStand(kette, "fertig", t("fertigBis", { ziel: zielWort(kette.ziel), naechstes: alsNaechstes({ ...kette, ziel: "umsetzung" }) }));
  return { ausgang: "fertig", zielErreicht: true };
}

/**
 * Die offenen Menschenschritte unter den Paketen der Stufe pakete (Plan #3331, E3, E4):
 * `{ ids, haengen, je }` oder `null`, `je` mit den Paketen je Menschenschritt. Offen ist eine `[Human]`-Karte in Backlog, Ready oder In progress;
 * die Pakete daran nennt allein `amMenschenschritt`, nicht `nichtBegonnen` — so zaehlt auch ein
 * Paket, das der Kostendeckel vor dem Gate aufhielt. Ein offener Menschenschritt, der an einem
 * anderen haengt, zaehlt als Menschenschritt, nicht als Paket.
 */
function offeneMenschenschritte(kette) {
  const pakete = (kette.stufen.pakete?.ids ?? []).map((id) => leseKarte(id)).filter(Boolean);
  const offen = pakete.filter((k) => isMensch(k.title) && menschenschrittOffen(k)).map((k) => String(k.id));
  if (offen.length === 0) return null;
  const je = offen.map((id) => ({ id, haengen: amMenschenschritt(pakete, id).filter((n) => !offen.includes(n)) }));
  const haengen = new Set(je.flatMap((e) => e.haengen));
  return { ids: offen, haengen: [...haengen].sort((a, b) => a.localeCompare(b, "en", { numeric: true })), je };
}

/** „wartet auf dich: <n> Menschenschritt(e), <m> Pakete hängen daran“ — fuer Laufstand, Bericht und Protokoll. */
function wartetAufDichText(amMenschen) {
  const n = amMenschen.ids.length;
  return t("wartetAufDich", { schritte: t(n === 1 ? "wartetEinSchritt" : "wartetSchritte", { anzahl: n }), daran: wartetDaran(amMenschen.haengen.length) });
}

/** Der zweite Teil von „wartet auf dich“: wie viele Pakete an den Menschenschritten haengen. */
function wartetDaran(m) {
  if (m === 0) return t("wartetNichtsDaran");
  return t(m === 1 ? "wartetEinPaketDaran" : "wartetPaketeDaran", { anzahl: m });
}

/** Der Kopf des Laufstands einer wartenden Kette: die Zeile aus E4, darunter der naechste Handgriff. */
function wartetZeile(kette) {
  const w = kette.amMenschen;
  const naechstes = t("naechstesMenschenschritt", { ids: w.ids.map((id) => "#" + id).join(", "), id: kette.karte.id, anzahl: w.haengen.length });
  return t("wartetMitNaechstem", { zeile: wartetAufDichText(w), naechstes });
}

/** Der Ausgang `wartet` (E4) mit den Zahlen fuer Einheit, Bericht und Schlusszeile. */
function wartetAufDich(kette) {
  log(t("ketteWartetAufDich", { zeile: wartetAufDichText(kette.amMenschen) }));
  return { ausgang: "wartet", amMenschen: kette.amMenschen };
}

/** Endet die Kette nach `review`: am Ziel `plan` oder vor einem gesperrten Uebergang zu `pakete`. */
function nachDemReview(kette, review) {
  const amEnde = amZiel(kette, "review");
  if (amEnde) return amEnde;
  return uebergangGesperrt(kette, "reviewPakete", review) ? anDerGrenze(kette, "pakete", "reviewPakete") : null;
}

/**
 * Der vorgefundene Marker als Ergebnis der Stufe review, fuer beide Wege in sie (Fachplan-Kette
 * und erneute Pruefung beim Plan-Auftrag). Wie `stufeReview` zuerst die offene Frage im Body
 * (Plan #1697, E15): Nach einem Sitzungsabbruch kann die Einarbeitung Marker und Frage schon
 * geschrieben haben — ohne diesen Halt liefe die Kette ohne Pruefstand bis `pakete`.
 */
const reviewVorfinden = (kette, planId) => (v, vorher) => {
  kette.stufen.review = { dauerMs: 0, kennzahlen: null, ...vorher, marker: true, vorgefunden: true };
  const body = leseKarte(planId)?.body || "";
  const grund = stoppFragenGrund(body);
  if (grund !== null) {
    pruefstandVermerken(kette, planId, body);
    return { ausgang: "angehalten", grund: t("stoppFrageGeprueft", { plan: planId }), dokId: planId, frage: abschnittText(body, OFFENE_FRAGEN_UEBERSCHRIFT) || grund };
  }
  return { ausgang: "fertig", vorgefunden: true };
};

/**
 * Die Stufen vor pakete: `{ planId }`, wenn es mit pakete weitergeht, sonst `{ ende }` mit
 * dem Ausgang der Kette.
 */
async function bisZuDenPaketen(kette, auftrag) {
  if (kette.art === "plan") {
    // Der Plan ist der Auftrag: Er steht schon da, geprueft und ohne offene Frage. Hat die
    // Antwort auf eine Frage aus dem Halt nach der Pruefung ihn darueber hinaus geaendert
    // (`pruefstandVeraltet`), prueft die Stufe review ihn vor dem Schnitt erneut, mit den
    // Pruefern aus dem Pruefstand (Plan #1697 E8, E9) — danach folgt pakete ohne
    // `nachDemReview`: `reviewPakete` und das Ziel gelten am Plan-Auftrag nicht (`grenzeVorZiel`).
    // Traegt er aus einem frueheren Lauf bereits Arbeitspakete OHNE Laufstand-Eintrag,
    // laeuft die Stufe trotzdem unveraendert und zaehlt nur die neu entstandenen Karten —
    // ein hingenommener Fall (Issue #895): Die aelteren Pakete bleiben in Backlog stehen,
    // und ein weiteres Tor davor sperrte den haeufigen Fall aus, um den seltenen zu
    // verhindern. Mit Eintrag gelten sie als vorgefunden oder als Teilschnitt (#1086).
    const planId = kette.stufen.plan.id;
    const plan = leseKarte(planId);
    if (!pruefstandVeraltet(plan, { melden: false })) return { planId };
    // Die Protokollzeile schreibt die Ergebnisregel review; leere Pruefer: Vorgabe des Projekts.
    const planReviewer = pruefstandLesen(plan).pruefer || null;
    const review = await mitMeldung(() => stufeMitErgebnis(kette, "review", planId, {
      auftrag: { ...auftrag, planId },
      laufen: () => stufeReview(kette, planId, { planReviewer }),
      vorfinden: reviewVorfinden(kette, planId),
    }));
    return review.ausgang === "fertig" ? { planId } : { ende: { ...review, stufe: "review" } };
  }
  const plan = await mitMeldung(() => stufeMitErgebnis(kette, "plan", kette.F, {
    auftrag,
    laufen: () => stufePlan(kette),
    vorfinden: (v, vorher) => {
      kette.stufen.plan = { dauerMs: 0, kennzahlen: null, korrekturrunden: 0, weitere: [], ...vorher, id: v.id, vorgefunden: true };
      return { ausgang: "fertig", id: v.id, vorgefunden: true };
    },
  }));
  if (plan.ausgang !== "fertig") return { ende: { ...plan, stufe: "plan" } };
  const planId = plan.id;
  if (uebergangGesperrt(kette, "planReview", plan)) return { ende: anDerGrenze(kette, "review", "planReview") };
  const review = await mitMeldung(() => stufeMitErgebnis(kette, "review", planId, {
    auftrag: { ...auftrag, planId },
    laufen: () => stufeReview(kette, planId),
    vorfinden: reviewVorfinden(kette, planId),
  }));
  if (review.ausgang !== "fertig") return { ende: { ...review, stufe: "review" } };
  const ende = nachDemReview(kette, review);
  return ende ? { ende } : { planId };
}

// --- Menschenschritte nach dem Schneiden melden (Issue #3335, Plan #3331, E1, E2, E10, E15, E17) ---

const ABSCHNITT_AUFGABE = namen ? namen.ueberschriftZeile("aufgabe") : /^##\s+Aufgabe\s*$/;

/**
 * Der Handgriff eines Menschenschritts (E2): der erste Satz unter `## Aufgabe`, ausserhalb von
 * Codebloecken, ohne Listenzeichen. Ohne Satzende gilt der erste Absatz; ohne Abschnitt leer.
 */
export function handgriffAus(body) {
  const abschnitt = abschnittLesen(body, ABSCHNITT_AUFGABE);
  if (!abschnitt) return "";
  const absatz = [];
  for (const [i, zeile] of abschnitt.zeilen.entries()) {
    const rein = abschnitt.ausserhalb[i] ? zeile.trim().replace(/^(?:[-*+]|\d+\.)\s+/, "") : "";
    if (rein === "" && absatz.length > 0) break;
    if (rein !== "") absatz.push(rein);
  }
  const text = absatz.join(" ");
  return /^.+?[.!?](?=\s|$)/.exec(text)?.[0] ?? text;
}

/** Traegt die Karte das Label des Stands `wartet` (unter jedem Namen der Sache)? */
const traegtWartet = (karte) => (karte?.labels ?? []).some((l) =>
  (namen ? namen.erkenneLabel(String(l?.name ?? l)) === "laufWartet" : String(l?.name ?? l) === "run:waiting"));

/** Ist der Menschenschritt schon gemeldet: Stand `wartet` mit der Erkennungszeile im juengsten Laufstand (E15)? */
function menschenschrittGemeldet(karte) {
  if (!traegtWartet(karte)) return false;
  const juengster = kommentareVon(karte).findLast(istLaufstandKommentar);
  return juengster !== undefined && menschenschrittGemeldetIn(juengster, karte.id);
}

/**
 * Meldet jeden offenen Menschenschritt unter den geschnittenen Paketen `ids` sofort, bevor das
 * erste Paket beginnt (Regel `R-human-step-notice`): je `[Human]`-Karte in Backlog, Ready oder
 * In progress der Laufstand `wartet` mit dem Text aus E2 und eine Einheit `menschenschritt` mit
 * diesem Text, danach einmal Ergebnisstand und Laufmeldung. Die Pakete, die daran haengen, nennt
 * `amMenschenschritt`.
 *
 * Ein schon gemeldeter Menschenschritt (E15) bekommt keinen neuen Laufstand; fand der Lauf die
 * Pakete vor (`vorgefunden`), traegt er fuer ihn nur die Einheit nach. Ein Menschenschritt in
 * In review oder Done mit noch gesetztem `run:waiting` bekommt den Laufstand `fertig`, der das
 * Label abnimmt (E17), und keine Einheit. Die gekennzeichnete Karte beruehrt die Funktion nicht.
 * Ohne Leitstand entfaellt nur die Laufmeldung (`laufMelden` schreibt dann seine Logzeile), und
 * nichts haelt an (E10). Rueckgabe: die Nummern der Menschenschritte mit Einheit.
 */
export function menschenschritteMelden(kette, ids, { vorgefunden = false } = {}) {
  const pakete = (ids ?? []).map((id) => leseKarte(id)).filter(Boolean);
  const mitEinheit = pakete.filter((k) => isMensch(k.title))
    .filter((karte) => menschenschrittMelden(kette, karte, pakete, vorgefunden));
  if (mitEinheit.length > 0) {
    schreibeErgebnisstand();
    abh.melden();
  }
  return mitEinheit.map((k) => String(k.id));
}

/** Ein Menschenschritt aus `menschenschritteMelden`; `true`, wenn er eine Einheit bekam. */
function menschenschrittMelden(kette, karte, pakete, vorgefunden) {
  const id = String(karte.id);
  if (!menschenschrittOffen(karte)) {
    if (traegtWartet(karte)) standSetzen(id, "fertig", t("menschErledigt", { id, spalte: karte.status }), { repoRoot: kette.repoRoot });
    return false;
  }
  const gemeldet = menschenschrittGemeldet(karte);
  if (gemeldet && !vorgefunden) return false;
  const meldung = menschenschrittMeldung({ id, titel: karte.title, handgriff: handgriffAus(karte.body), haengen: amMenschenschritt(pakete, id) });
  if (!gemeldet) standSetzen(id, "wartet", meldung.einzelheiten, { repoRoot: kette.repoRoot, po: meldung.po });
  log(t("menschenschrittGemeldet", { id, neu: gemeldet ? t("menschNurEinheit") : t("menschMitStand") }));
  if (ZUSTAND.LAUF?.einheiten.some((e) => e.id === id && e.ausgang === "menschenschritt")) return false;
  Object.assign(einheitAnlegen(id, karte.title), { ausgang: "menschenschritt", text: meldung.text, grund: meldung.einzelheiten });
  return true;
}

/**
 * Die Stufen einer Kette in Reihenfolge; die erste, die nicht fertig wird, ist der
 * Ausgang der Kette (mit ihrem Namen fuer den Halt-Kommentar). Unter Variante B kommt
 * hinter `abdeckung` die fuenfte Stufe `umsetzung` dazu (Plan #691, E12).
 *
 * Jede der vier erzeugenden Stufen laeuft durch `mitMeldung` (Issue #794). Die Stufe
 * `umsetzung` nicht: Sie meldet ueber `laufeRunde` schon nach jedem fertigen Paket.
 *
 * Jede Stufe laeuft durch `stufeMitErgebnis` (Issue #1086): Liegt ihr Ergebnis schon vor,
 * startet keine Session, und ihr Laufstand steht an der Karte, die die Kette traegt.
 */
async function stufenDerKette(kette) {
  // Der Laufstand, den die Kette vorfand — VOR ihrem ersten eigenen, der ihn ersetzt.
  const auftrag = { F: kette.F, karte: kette.karte, repoRoot: kette.repoRoot, laufstandVorher: kette.laufstandVorher ?? laufstandAmBoard(kette.karte.id) };
  kette.laufstand ??= { begonnen: null, abgeschlossen: null };
  const vorDenPaketen = await bisZuDenPaketen(kette, auftrag);
  if (vorDenPaketen.ende) return vorDenPaketen.ende;
  const { planId } = vorDenPaketen;
  const pakete = await mitMeldung(() => stufeMitErgebnis(kette, "pakete", planId, {
    auftrag: { ...auftrag, planId },
    laufen: () => stufePakete(kette, planId),
    vorab: () => teilschnitt(auftrag, planId),
    vorfinden: (v, vorher) => {
      kette.stufen.pakete = { nichtZuordenbar: [], dauerMs: 0, kennzahlen: null, korrekturrunden: 0, ...vorher, ids: v.ids, vorgefunden: true };
      return { ausgang: "fertig", ids: v.ids, vorgefunden: true };
    },
  }));
  if (pakete.ausgang !== "fertig") return { ...pakete, stufe: "pakete" };
  // Vor jeder weiteren Stufe, auch wenn die Kette vor der Umsetzung endet (E8).
  menschenschritteMelden(kette, kette.stufen.pakete?.ids ?? pakete.ids ?? [], { vorgefunden: pakete.vorgefunden === true });
  if (uebergangGesperrt(kette, "paketeAbdeckung", pakete)) return anDerGrenze(kette, "abdeckung", "paketeAbdeckung");
  const abdeckung = await mitMeldung(() => stufeMitErgebnis(kette, "abdeckung", planId, {
    auftrag: { ...auftrag, planId },
    laufen: () => stufeAbdeckung(kette, kette.F, planId, pakete.ids),
    vorfinden: () => {
      kette.stufen.abdeckung = { dauerMs: 0, kennzahlen: null, text: null, grund: t("abdeckungVorgefunden"), vorgefunden: true };
      return { ausgang: "fertig", vorgefunden: true };
    },
  }));
  if (abdeckung.ausgang !== "fertig") return { ...abdeckung, stufe: "abdeckung" };
  // Vor `vorDerUmsetzung`: Sonst wartete `ziel:pakete` bei `abdeckungUmsetzung: true` als
  // Variante A auf eine Freigabe, statt an seinem Ziel zu enden.
  const ohneUmsetzung = amZiel(kette, "abdeckung") ?? vorDerUmsetzung(kette, abdeckung);
  if (ohneUmsetzung) return ohneUmsetzung;
  // Die Paketliste kommt aus dem Stand der Stufe pakete (E16), nicht aus der
  // Ready-Spalte und nicht aus einer erneuten Abfrage nach Herkunft. Was davon schon
  // umgesetzt ist, laeuft nicht noch einmal (E9).
  const paketIds = kette.stufen.pakete?.ids ?? [];
  const ursprungVorher = ursprungSpalten([planId, kette.F]);
  const umsetzung = await stufeMitErgebnis(kette, "umsetzung", planId, {
    auftrag: { ...auftrag, planId, paketIds },
    laufen: async () => {
      const vorgefunden = paketIds.filter((id) => paketUmgesetzt(leseKarte(id)));
      const ergebnis = await stufeUmsetzung(kette, paketIds.filter((id) => !vorgefunden.includes(id)));
      if (vorgefunden.length > 0) kette.stufen.umsetzung.vorgefundenePakete = vorgefunden;
      return ergebnis;
    },
    vorfinden: (v, vorher) => {
      kette.stufen.umsetzung = { umgesetzt: [], angehalten: [], zurueckgestellt: [], nichtBegonnen: [], dauerMs: 0, ...vorher, vorgefundenePakete: v.ids, vorgefunden: true };
      return { ausgang: "fertig", vorgefunden: true };
    },
  });
  ursprungFesthalten(kette, planId, ursprungVorher);
  if (umsetzung.ausgang !== "fertig") return { ...umsetzung, stufe: "umsetzung" };
  return nachDerUmsetzung(kette, umsetzung);
}

const ohneFuehrendeNullen = (id) => String(id).replace(/^0+(?=\d)/, "");

/**
 * Die Spalten von Plan und Anforderung beim Eintritt in die Stufe umsetzung, `{<nr>: spalte}`
 * mit der Nummer ohne fuehrende Nullen, wie sie `issue ursprung` nennt. Eine nicht lesbare
 * Karte fehlt; der Bericht nennt sie dann ohne Vergleich.
 */
function ursprungSpalten(ids) {
  const vorher = {};
  for (const id of new Set(ids.filter(Boolean).map(String))) {
    const status = leseKarte(id)?.status;
    if (status) vorher[ohneFuehrendeNullen(id)] = status;
  }
  return vorher;
}

/**
 * Der Stand der Ursprungsdokumente nach der Stufe umsetzung (Issue #1290, Plan #1283 A10,
 * A11): an einer Stelle hinter `stufeMitErgebnis`, gleich ob die Stufe lief, ausgelassen oder
 * vorgefunden wurde, als `stufen.umsetzung.ursprung` — `{ vorher, auswertung }` mit der
 * Ausgabe von `issue origin <plan>`, oder `{ fehler }`. Nur lesend und ueber `boardRoh`:
 * Ein Lesefehler haelt die Kette nicht an, `abh.board` liesse den Lauf nach dem zweiten
 * Versuch anhalten.
 */
function ursprungFesthalten(kette, planId, vorher) {
  const stand = kette.stufen.umsetzung;
  if (!stand) return;
  let res;
  try {
    res = abh.boardRoh("issue", "origin", String(planId));
  } catch (e) {
    res = { status: 1, json: null, text: e.message };
  }
  if (res.status === 0 && res.json) {
    stand.ursprung = { vorher, auswertung: res.json };
    log(t("ursprungZeile", { id: planId, stand: res.json.durch ? t("ursprungDurch") : res.json.grund ?? t("ursprungNichtDurch") }));
  } else {
    const grund = res.text || "Exit " + res.status;
    stand.ursprung = { fehler: t("ursprungNichtLesbar", { id: planId, grund }) };
    log(t("ursprungZeile", { id: planId, stand: stand.ursprung.fehler }));
  }
}

/**
 * Der Auftakt einer Kette: Protokollzeile, verbrauchtes Kennzeichen, Ausgangslage.
 *
 * Rueckgabe sind die aelteren Plaene zur Wurzel, die nach einem NEUEN Plan den
 * Ueberholt-Kommentar bekommen (A8). Beim Plan-Auftrag ist die Liste leer und die Stufe
 * `plan` stattdessen vorbelegt: Es entsteht kein neuer Plan, und der uebernommene ist
 * keiner, der einen anderen ueberholte — er ist der, den der Mensch gewaehlt hat. Leer
 * ist sie auch, wenn ein Plan vorgefunden wird (Issue #1086, E9): Die Stufe plan legt
 * dann keinen neuen an.
 */
function ketteBeginnen(kette, auftrag, nummer, args) {
  const karte = auftrag.karte;
  const start = auftrag.ohneAnforderung
    ? t("ketteStartPlanOhne", { nummer, max: args.max, plan: auftrag.planId, titel: karte.title })
    : t("ketteStartPlan", { nummer, max: args.max, plan: auftrag.planId, quelle: kette.F, titel: karte.title });
  log(auftrag.art === "plan" ? start : t("ketteStartIssue", { nummer, max: args.max, id: kette.F, titel: karte.title }));
  // Das Kennzeichen ist mit dem Start verbraucht (A2): Ein Abbruch fuehrt zu einem
  // Bericht mit Grund und einer neuen Geste, nicht zur stillen Wiederholung.
  // Fuer den Taktgeber (Issue #2438, Plan #2427, A1, A4) faehrt die Kette bis zu den Paketen,
  // gleich welches Ziel die Karte traegt, und nimmt kein Label ab: Die Kennzeichen gehoeren dem
  // Menschen, und der Taktgeber hat keins gesetzt.
  if (args.pacer) {
    kette.ziel = "pakete";
    kette.planReviewer = pruefreihenVon(karte);
    log(t("pacerStart", { id: karte.id, pacer: args.pacer }));
  } else {
    kennzeichenVerbrauchen(kette, karte);
  }

  if (auftrag.art === "plan") {
    kette.stufen.plan = { id: auftrag.planId, uebernommen: true, dauerMs: 0, kennzahlen: null, korrekturrunden: 0, weitere: [] };
    log(t("planUebernommen", { id: auftrag.planId }));
    return [];
  }
  // Ein vorgefundener Plan (E9) ist das Ergebnis der Stufe plan, kein neuer: Er ueberholt
  // keinen anderen, und der Ueberholt-Kommentar entfaellt.
  if (ergebnisVorhanden("plan", { F: kette.F })) return [];
  // VOR der Plan-Stufe gesammelt: Danach stuende der neue Plan mit in der Liste.
  return abh.board("issue", "list")
    .filter((i) => stammtAusErzeugung(i, kette.F, "plan"))
    .map((i) => String(i.id));
}

/**
 * Nimmt Kennzeichen, Ziel- und Pruefer-Labels der Karte ab und haelt Ziel und Prueferzahl in der
 * Kette fest. Ziel und Prueferzahl gelten ebenso fuer genau diesen Lauf (E1): Sie stehen danach
 * nur noch in der Kette, eine stehengebliebene Angabe wirkte sonst still in der naechsten.
 * Abgenommen wird der Name, den die Karte traegt, jeder, wenn sie mehrere traegt (Issue #1425).
 */
function kennzeichenVerbrauchen(kette, karte) {
  const kennzeichen = kennzeichenNamen(karte.labels, kette.budget.label, "night");
  for (const label of kennzeichen.length > 0 ? kennzeichen : [kette.budget.label]) {
    abh.board("issue", "label", "remove", String(karte.id), label);
    log(t("labelEntfernt", { label }));
  }
  kette.ziel = zielVon(karte, kette.budget);
  kette.planReviewer = pruefreihenVon(karte);
  const verbraucht = (karte.labels || []).filter((l) => istZielLabel(l) || PLANREVIEW_LABELS.includes(l));
  for (const label of verbraucht) abh.board("issue", "label", "remove", String(karte.id), label);
  if (verbraucht.length > 0) {
    log(t("zielLabelsEntfernt", {
      namen: verbraucht.map((l) => "'" + l + "'").join(", "),
      ziel: kette.ziel ? zielWort(kette.ziel) : t("zielKeins"),
      pruefer: kette.planReviewer ?? t("prueferNachProjekt"),
    }));
  }
}

/** Der Grund einer Kette, deren Karte beim Start das Startkennzeichen nicht mehr traegt (Issue #1263). */
export const kennzeichenZurueckGrund = () => t("kennzeichenZurueck");

/**
 * Die gekennzeichnete Karte, wie sie beim Start der Kette am Board steht (Issue #1263):
 * `{ karte }` zum Fahren oder `{ grund }`, wenn die Kette nicht laufen darf.
 *
 * Die Auswahl gehoert dem Laufbeginn, die Labels dem Kettenstart: Die zweite Kette eines
 * Laufs startet oft eine Stunde spaeter, und was der Mensch bis dahin an Kennzeichen, Ziel
 * oder Prueferzahl aendert, gilt (Plan #1243, E1). Nimmt er das Kennzeichen zurueck oder
 * ist die Einstellung jetzt unpassend (E3), hat er das GO fuer diesen Stand zurueckgezogen.
 * Scheitert das Lesen, gilt der Stand vom Laufbeginn — ein Board-Fehler verhindert keine
 * Kette, die sonst liefe.
 *
 * Nach dem Kennzeichen das Warten auf ein Ereignis (Plan #1624, E7): Wartet die Karte oder —
 * beim Plan-Auftrag — sein Fachplan inzwischen, ist die Rueckgabe `{ grund, nurUebersprung:
 * true }`. Das GO steht dann noch; die Kette verbucht nur den Uebersprung (E8).
 */
function karteBeimStart(auftrag, pacer = false) {
  const alt = auftrag.karte;
  let karte;
  let plan = null;
  try {
    karte = abh.board("issue", "get", String(alt.id));
    const labels = karte?.labels || [];
    // Den Plan braucht `zielAusschluss` nur fuer `planreview:*` an einer Anforderung.
    if (auftrag.art === "fachplan" && PLANREVIEW_LABELS.some((l) => labels.includes(l))) {
      plan = juengsterPlanAmBoard(abh.board("issue", "list"), alt.id);
    }
  } catch (e) {
    log(t("nichtFrischLesbar", { id: alt.id, text: e.message }));
    return { karte: alt };
  }
  // Die vom Taktgeber genannte Karte traegt kein Kennzeichen, das zurueckgenommen sein koennte (Issue #2438).
  if (!pacer && !kennzeichenName(karte?.labels, KETTE_BUDGET.label, "night")) return { grund: kennzeichenZurueckGrund() };
  const wartet = wartegrundBeimStart(auftrag, karte);
  if (wartet) return { grund: wartet, nurUebersprung: true };
  const grund = zielAusschluss(karte, auftrag.art, plan);
  return grund ? { grund } : { karte: { ...alt, ...karte } };
}

/**
 * Der Wartegrund beim Kettenstart (Plan #1624, E7) — `null`, wenn nichts wartet. Beim
 * Fachplan-Auftrag die Wartezeile der frisch gelesenen Karte, beim Plan-Auftrag die seines
 * Fachplans aus einem zusaetzlichen `issue get`. Scheitert dieses Lesen, gilt der Stand vom
 * Laufbeginn: Da wartete der Fachplan nicht, sonst stuende der Plan nicht unter den Ketten.
 */
function wartegrundBeimStart(auftrag, karte) {
  if (auftrag.art !== "plan") {
    const wartet = ereignisGrundVon(karte);
    return wartet === null ? null : t("ketteEreignis", { grund: wartet, id: karte.id });
  }
  if (auftrag.ohneAnforderung) return null;
  let fachplan;
  try {
    fachplan = abh.board("issue", "get", String(auftrag.F));
  } catch (e) {
    log(t("nichtFrischLesbar", { id: auftrag.F, text: e.message }));
    return null;
  }
  const wartet = ereignisGrundVon(fachplan);
  return wartet === null ? null : t("planEreignis", { F: auftrag.F, grund: wartet });
}

/** Die `zuletzt`-Zeilen des Laufstands vor diesem Lauf — an ihnen findet der naechste Lauf vorhandene Ergebnisse. */
function zuletztZeilen(auftrag) {
  // In beiden Sprachen: Der vorige Lauf kann in der anderen geschrieben haben.
  const istZuletzt = (z) => Object.keys(TEXTE).some((sprache) => z.startsWith(textIn(sprache, "zuletztPraefix")));
  return String((auftrag.laufstandVorher ?? []).at(-1) ?? "").split("\n").filter(istZuletzt).join("\n");
}

/**
 * Eine Kette, die beim Start nicht mehr laufen darf (Issue #1263): verbucht wie eine beim
 * Laufbeginn uebersprungene Karte, mit dem Hinweis nach A9, ohne Label-Abnahme und ohne
 * Worktree. Der Vorab-Stand `laeuft` aus dem Beanspruchen wird zu `Kette nicht gestartet`
 * wie nach einem gescheiterten Vorflug; die `zuletzt`-Zeilen des Laufstands davor bleiben,
 * denn an ihnen findet der naechste Lauf vorhandene Ergebnisse (`ergebnisVorhanden`).
 */
function ketteNichtMehrFreigegeben(auftrag, nummer, args, grund) {
  const { id, title } = auftrag.karte;
  log(t("nichtMehrFreigegeben", { nummer, max: args.max, id }));
  uebersprungeneVerbuchen([{ id: String(id), title: title ?? "", grund }], [], KETTE_BUDGET.label, false);
  const text = [t("nichtGestartetStand", { zeit: abh.jetzt().toISOString(), grund }), zuletztZeilen(auftrag)].filter(Boolean).join("\n\n");
  standSetzen(id, "abgebrochen", text, { budgetMs: ABBRUCH_BUDGET_MS });
  return { ausgang: "uebersprungen", vorbereitung: false, kette: null };
}

/**
 * Eine Kette, deren Karte oder Fachplan beim Start auf ein Ereignis wartet (Plan #1624, E7):
 * nur der Uebersprung wie bei der Auswahl (E8), kein Laufstand `abgebrochen`. Den Vorab-Stand
 * `laeuft` aus dem Beanspruchen loest der Stand `wartet` mit dem Wartegrund ab — bliebe er
 * stehen, truege die Karte weiter das Label `laeuft`, und ein spaeterer Abbruch des Laufs
 * schriebe an ihr doch `abgebrochen`. Die `zuletzt`-Zeilen bleiben wie beim Kennzeichen.
 */
function ketteWartetBeimStart(auftrag, nummer, args, grund) {
  const { id, title } = auftrag.karte;
  log(t("wartetBeimStart", { nummer, max: args.max, id }));
  uebersprungeneVerbuchen([{ id: String(id), title: title ?? "", grund }], [], KETTE_BUDGET.label, false);
  const text = [t("nichtGestartetStand", { zeit: abh.jetzt().toISOString(), grund }), zuletztZeilen(auftrag)].filter(Boolean).join("\n\n");
  standSetzen(id, "wartet", text, { budgetMs: ABBRUCH_BUDGET_MS });
  return { ausgang: "uebersprungen", vorbereitung: false, kette: null };
}

/**
 * Eine Kette zu einem Auftrag: Label verbrauchen, Worktree, Stufen, Einheit.
 *
 * Rueckgabe ist `{ ausgang, vorbereitung, kette }` (Plan #1243, Plan-Review Runde 2, Fund 2):
 * der Ausgang der Kette, ob sie die Vorbereitung des Laufs ausloest, und die Kette selbst,
 * deren Karte und Laufstand die Vorbereitung danach fortschreibt. Der Worktree wird in jedem
 * Fall entfernt — auch nach einem Wurf mitten in einer Stufe; ein liegengebliebener raeumt
 * der naechste Start.
 *
 * Ziel, Variante, Prueferzahl und die abzunehmenden Labels kommen aus dem Stand beim Start,
 * nicht aus der Liste des Laufbeginns (Issue #1263); ist die Karte dann nicht mehr
 * freigegeben, ist der Ausgang `uebersprungen` und `kette` ist `null`.
 */
async function laufeEineKette(auftrag, nummer, args) {
  const start = karteBeimStart(auftrag, Boolean(args.pacer));
  if (start.nurUebersprung) return ketteWartetBeimStart(auftrag, nummer, args, start.grund);
  if (start.grund) return ketteNichtMehrFreigegeben(auftrag, nummer, args, start.grund);
  return ketteMitKarte({ ...auftrag, karte: start.karte }, nummer, args);
}

/**
 * Die Auftragsart und — nur beim Plan-Auftrag mit Anforderung — die fachliche Wurzel fuer die
 * Einheit (Issue #895): Die Einheit traegt die Nummer der gekennzeichneten Karte, und ohne
 * `fachplan` waere von aussen nicht zu sehen, wogegen die Abdeckung gehalten hat. Beim Plan
 * ohne Anforderung fehlt das Feld (Plan #1645, E6): erkennbar an `auftrag: "plan"`.
 */
function auftragFelder(kette) {
  return { auftrag: kette.art, ...(kette.art === "plan" && !kette.ohneAnforderung ? { fachplan: kette.F } : {}) };
}

/** Der Rumpf von `laufeEineKette`, mit der Karte vom Kettenstart. */
async function ketteMitKarte(auftrag, nummer, args) {
  const karte = auftrag.karte;
  const F = String(auftrag.F);
  const einheit = einheitAnlegen(String(karte.id), karte.title);
  const kette = {
    F, art: auftrag.art, karte, args, budget: KETTE_BUDGET, repoRoot: process.cwd(), wt: null, start: abh.jetzt(),
    // Der Plan ohne Anforderung ist seine eigene Wurzel (Plan #1645, E1).
    ohneAnforderung: auftrag.ohneAnforderung === true,
    kosten: { kostenSumme: 0, kostenUnbekannt: 0 }, stufen: {},
    // Die Variante steht an der gekennzeichneten Karte, nicht an der Wurzel: Wer den
    // Plan durchziehen lassen will, zeichnet den Plan (Issue #895).
    variante: varianteVon(karte, KETTE_BUDGET),
    uebergaenge: KETTE_UEBERGAENGE,
    // Der Laufstand vor dem Vorab-Stand dieses Laufs (Issue #1090) — fuer die Ergebnispruefung.
    laufstandVorher: auftrag.laufstandVorher,
    // Kommt nach dieser Kette noch eine, wartet sie nicht auf einen Menschenschritt (Plan #3331, E6).
    letzte: auftrag.letzte !== false,
    // Der Hinweis fuer den Bericht des Laufs, wenn `szenarienAb` fehlt (Issue #1593, E14).
    stichtagFehlt: stichtagFehltHinweis(ZUSTAND.config),
  };
  // Haelt der Lauf wegen der Umgebung an, sind die naechsten die Pakete des Auftrags ohne
  // Ergebnis (E15).
  Object.assign(LAUF_KONTEXT, {
    karte: String(karte.id),
    kandidaten: () => (kette.stufen.pakete?.ids ?? []).map(String).filter((id) => !paketUmgesetzt(leseKarte(id))),
  });
  const aeltere = ketteBeginnen(kette, auftrag, nummer, args);

  let ergebnis;
  try {
    kette.wt = worktreeAnlegen({ repoRoot: kette.repoRoot, issueId: F, stempel: ZUSTAND.LAUF_STEMPEL ?? String(abh.jetzt().getTime()) });
    // Nach dem Spiegel: Der Stand ueberschreibt die gespiegelte Kopie der Hauptkopie (Issue #1102, A3).
    kitStandInBaum(kette.wt);
    trackerImWorktreeUmleiten(kette.wt, kette.repoRoot);
    log(`  Worktree: ${kette.wt}`);
  } catch (e) {
    ergebnis = { ausgang: "abgebrochen", grund: t("worktreeFehler", { meldung: e.message }) };
  }
  try {
    if (!ergebnis) ergebnis = await stufenDerKette(kette);
    // `ohneHaltAmFachplan` setzt allein die Stufe umsetzung (E17): Dort traegt das
    // angehaltene PAKET bereits kit:klaeren, und ein zweites an der gekennzeichneten Karte
    // schloesse sie aus der naechsten Kette aus. Der Feldname bleibt der von E17.
    if (ergebnis.ausgang === "angehalten" && !ergebnis.ohneHaltAmFachplan) haltAmAuftrag(kette, ergebnis);
    // Endet die Kette, bevor sie einen Stand setzte — etwa am Worktree —, stuende sonst der
    // Vorab-Stand `laeuft` weiter an der Karte (Issue #1090, E17).
    if (!kette.standGesetzt) {
      const zustand = { abgebrochen: "abgebrochen", angehalten: "wartet" }[ergebnis.ausgang] ?? "fertig";
      ketteStand(kette, zustand, `${ergebnis.ausgang}: ${ergebnis.grund ?? t("ohneGrund")}`);
    }
    const neuerPlan = kette.stufen.plan?.id;
    const ueberholung = neuerPlan && aeltere.length > 0
      ? aeltereUeberholen(kette, aeltere, neuerPlan)
      : { ueberholt: [], ueberholtUnbestaetigt: [] };
    einheitErgaenzen(einheit, {
      ausgang: ergebnis.ausgang,
      // Die Art des Grundes liest der Melder statt des Textes (Issue #1426): Sie traegt nur
      // das Ergebnis einer Stufe, deren Grund eingeordnet ist — sonst `sonst`.
      ...(ergebnis.grund ? { grund: ergebnis.grund, grundArt: ergebnis.grundArt ?? "sonst" } : {}),
      ...auftragFelder(kette),
      variante: kette.variante,
      ...zielFelder(kette, ergebnis),
      // Die Zahlen des Ausgangs `wartet` fuer Bericht und Teil fuer den PO (Plan #3331, E4).
      ...(ergebnis.amMenschen ? { amMenschen: ergebnis.amMenschen } : {}),
      stufen: kette.stufen,
      ...(ueberholung.ueberholt.length > 0 ? { ueberholt: ueberholung.ueberholt } : {}),
      ...(ueberholung.ueberholtUnbestaetigt.length > 0 ? { ueberholtUnbestaetigt: ueberholung.ueberholtUnbestaetigt } : {}),
      ...(kette.abdeckungSchrieb ? { abdeckungSchrieb: true } : {}),
      // Derselbe Feldname wie an der Einheit einer Implementierungsrunde (Issue #776) und
      // aus demselben Grund WEG statt `false`, wenn der Fall nicht eintrat: Ein `false`
      // behauptete eine Messung, die es nicht gab. Der Befund kommt aus dem Ergebnis der
      // Stufe und nicht aus dem Modul-Merker — die Begruendung steht in `ketteSession`.
      ...(ergebnis.wartend ? { wartendBeendet: true } : {}),
      kostenUsd: kette.kosten.kostenSumme,
      kostenUnbekannt: kette.kosten.kostenUnbekannt,
    });
    kette.sammelmeldung = sammelmeldungDerKette(kette);
    // Der Bericht ist der letzte Schritt jeder Kette, bei jedem Ausgang (A10) — nach dem
    // Halt-Kommentar, damit er hinter der Frage steht, und vor dem Abbau des Worktrees.
    // Adressat ist die gekennzeichnete Karte, wie beim Halt (Issue #896).
    einheitErgaenzen(einheit, { bericht: berichtSchreiben(String(karte.id), berichtFuerKette(kette, einheit, ergebnis)) });
  } finally {
    if (kette.wt) {
      befundeZurueckUndVorschlagen(kette);
      worktreeEntfernen(kette.wt, kette.repoRoot);
    }
  }
  ketteEndeMelden(F, ergebnis, kette);
  return { ausgang: ergebnis.ausgang, vorbereitung: ergebnis.vorbereitung === true, kette };
}

/**
 * Die Protokollzeile am Ende einer Kette: Ausgang mit Grund, bei `wartet` mit „wartet auf dich: …“
 * (Plan #3331, E4); die Zahlen gehen zugleich in die Schlusszeile des Laufs.
 */
function ketteEndeMelden(F, ergebnis, kette) {
  let zusatz = ergebnis.grund ? ` — ${ergebnis.grund}` : "";
  if (ergebnis.amMenschen) {
    for (const id of ergebnis.amMenschen.ids) WARTET_AUF_DICH.ids.add(id);
    for (const id of ergebnis.amMenschen.haengen) WARTET_AUF_DICH.haengen.add(id);
    zusatz = ` — ${wartetAufDichText(ergebnis.amMenschen)}`;
  }
  log(t("ketteEnde", { id: F, ausgang: ergebnis.ausgang, zusatz, kosten: kette.kosten.kostenSumme.toFixed(2) }));
}

/**
 * Die Sammelmeldung am Ende einer Kette (Issue #2891, Plan #2858, E2, E4 c, E19): erst die
 * Entscheidungen mit `Gemeldet:` aus dem Plan der Kette, dann die Eintraege des Laufs in seine eine
 * Karte — ein spaeterer Aufruf, auch am Ende des Laufs, ergaenzt sie. Rueckgabe ist die Nummer der
 * Karte, wenn diese Kette etwas hineingeschrieben hat, sonst `null`. Der Ausgang der Kette bleibt,
 * wie er ist: Die Sammelmeldung ist keine wartende Sache, der Bericht nennt sie nur.
 */
function sammelmeldungDerKette(kette) {
  planEntscheidungenMelden(kette.stufen.plan?.id);
  const ergebnis = sammelmeldungAmLaufende();
  return ergebnis?.karte && ergebnis.neu?.length > 0 ? String(ergebnis.karte) : null;
}

/** Ziel und Projektgrenze fuer die Einheit, nur wenn gesetzt (E5, E6): Ohne Ziel bleibt der Bericht wie bisher. */
function zielFelder(kette, ergebnis) {
  if (!kette.ziel) return {};
  return { ziel: kette.ziel, ...(ergebnis.projektgrenze ? { projektgrenze: true } : {}) };
}

/** Die Hinweise zu Labels, die es nicht mehr gibt (Fachplan #635, Kriterium 12). */
function warneVorAltenLabels(issues) {
  for (const issue of issues) {
    for (const alt of ALTE_ROUTING_LABELS) {
      if ((issue.labels || []).includes(alt)) {
        log(t("alteLabels", { id: issue.id, alt, label: KETTE_BUDGET.label }));
      }
    }
  }
}

/** Die Bestaetigungsfrist des Beanspruchens (Plan #1113, E4), ab dem eigenen Schreiben. */
export const BESTAETIGUNGSFRIST_MS = 10_000;

const bestaetigungsfristMs = () => (process.env.NIGHT_BESTAETIGUNG_MS !== undefined
  ? Number(process.env.NIGHT_BESTAETIGUNG_MS)
  : BESTAETIGUNGSFRIST_MS);

/** Der Grund, mit dem ein Runner eine Wurzel auslaesst, die ein anderer haelt (Kriterium 3 aus #1014). */
export const beanspruchtGrund = (laufId) => t("beansprucht", { laufId });

/**
 * Der Name des Labels `laeuft` aus `night.stand.labels` — dieselbe Vorgabe wie in kit/board.mjs:
 * ohne gesetzten Wert `run:running`, in jedem Projekt (Issue #1553, Plan #1548 E2).
 */
export const laeuftLabelName = (config) => config?.night?.stand?.labels?.laeuft?.trim()
  || kitLabel("laufLaeuft", "run:running");
const laeuftLabel = () => laeuftLabelName(ZUSTAND.config);

/**
 * Die Laufstand-Kommentare einer gelesenen Karte und ihr juengster Stand fuer
 * `wurzelBelegt` — `zustand` ist `laeuft`, wenn die Karte das Label traegt.
 */
function laufstandDerKarte(karte) {
  const texte = kommentareVon(karte).filter(istLaufstandKommentar);
  const zustand = kennzeichenName(karte?.labels, laeuftLabel(), "laufLaeuft") ? "laeuft" : null;
  return { texte, stand: texte.length > 0 ? { zustand, text: texte.at(-1) } : null };
}

/**
 * Die erste Haelfte des Beanspruchens fuer eine Karte: lesen und, wenn kein lebender Runner
 * sie haelt, unmittelbar danach `laeuft` schreiben. Rueckgabe `{ grund }` fuer eine
 * ausgelassene Karte, sonst `{}`, mit `uebernommen`, wenn ein toter Halter abgeloest wurde.
 */
function lesenUndSchreiben(a, { lesen, schreiben, host, eintrag }) {
  const id = String(a.karte.id);
  const karte = lesen(id);
  if (!karte) return { grund: t("laufstandNichtLesbar") };
  const { texte, stand } = laufstandDerKarte(karte);
  const halter = wurzelBelegt(a.F, [karte], stand ? { [id]: stand } : {}, abh.jetzt(), host);
  if (halter) return { grund: beanspruchtGrund(halter.laufId) };
  const alt = stand?.zustand === "laeuft" ? laufstandKopf(stand.text) : null;
  if (alt) log(t("wurzelUebernommen", { id, wurzel: a.F, laufId: alt.laufId }));
  a.laufstandVorher = texte;
  schreiben(id, "laeuft", eintrag);
  return alt ? { uebernommen: { id, laufId: alt.laufId } } : {};
}

/**
 * Beansprucht die Wurzeln der ausgewaehlten Auftraege am Board (Plan #1113, E3, E4, E7;
 * Issue #1188). Das Board kennt kein bedingtes Schreiben, darum je Karte: lesen, schreiben,
 * warten, wiederlesen.
 *
 * Traegt der gelesene Laufstand eine lebende Lauf-ID (`wurzelBelegt`), schreibt der Runner
 * nicht und laesst die Karte aus. Sonst schreibt er unmittelbar `laeuft`; der gelesene
 * Laufstand wird zu `laufstandVorher` (Grundlage von `ergebnisVorhanden`), nie einer mit
 * lebender Lauf-ID. Haelt ihn ein Runner, der nicht mehr laeuft (E5), nennt das Protokoll
 * die Uebernahme mit der alten Lauf-ID. Nach dem letzten Schreiben wartet er die Frist
 * einmal fuer alle Karten ab — jede liegt so mindestens die Frist hinter ihrem Schreiben —
 * und liest wieder: Gehoert der juengste Laufstand dann ihm, ist die Wurzel seine, denn
 * `issue run-state` ersetzt immer den juengsten und der letzte Schreiber gewinnt. Sonst traegt
 * er die Karte im Journal als `abgegeben` aus und schreibt nichts mehr an sie.
 *
 * Eingespeist fuer die Tests: `lesen` (`issue get`), `schreiben` (`standSetzen`), `warten`,
 * `abgeben`, die eigene `laufId` und der Rechner `host`. Rueckgabe `{ beansprucht,
 * abgegeben, uebernommen }`; `abgegeben` traegt `{ id, title, grund }` wie `uebersprungen`.
 */
export function beanspruchen(auftraege, {
  lesen = leseKarte,
  schreiben = (karte, zustand, text) => standSetzen(karte, zustand, text),
  warten = abh.schlaf,
  abgeben: austragen = (karte) => abgeben(karte),
  laufId = laufIdAus(ZUSTAND.LAUF_STEMPEL),
  host = RECHNER,
  frist = bestaetigungsfristMs(),
} = {}) {
  const eintrag = t("laufAngenommen", { zeit: abh.jetzt().toISOString() });
  const geschrieben = [];
  const abgegeben = [];
  const uebernommen = [];
  const auslassen = (a, grund) => abgegeben.push({ id: String(a.karte.id), title: a.karte.title ?? "", grund });
  for (const a of auftraege) {
    const gelesen = lesenUndSchreiben(a, { lesen, schreiben, host, eintrag });
    if (gelesen.grund) auslassen(a, gelesen.grund);
    else geschrieben.push(a);
    if (gelesen.uebernommen) uebernommen.push(gelesen.uebernommen);
  }
  if (geschrieben.length > 0) warten(frist);
  const beansprucht = [];
  for (const a of geschrieben) {
    const id = String(a.karte.id);
    const karte = lesen(id);
    const juengster = karte ? laufstandKopf(laufstandDerKarte(karte).stand?.text) : null;
    if (juengster?.laufId === laufId) {
      beansprucht.push(a);
      continue;
    }
    austragen(id);
    auslassen(a, karte ? beanspruchtGrund(juengster?.laufId ?? t("ohneLaufId")) : t("bestaetigungNichtLesbar"));
  }
  return { beansprucht, abgegeben, uebernommen };
}

/**
 * Wer haelt welche Wurzel (Issue #1188)? Gelesen werden nur Karten mit dem Label `laeuft`,
 * die eine Wurzel tragen koennen: eine gekennzeichnete Karte, ihre fachliche Quelle und
 * die Plaene zu ihr. Ein Plan ohne Anforderung ist seine eigene Wurzel (Plan #1645, E1):
 * Er steht als gekennzeichnete Karte schon in der Menge. Rueckgabe ist `belegt(F)` fuer `waehleKettenKandidaten` und
 * `waehlePruefLaufKandidaten`.
 */
export function belegteWurzeln(alle, label, sache) {
  const wurzeln = new Set();
  for (const i of alle.filter((k) => kennzeichenName(k?.labels, label, sache))) {
    wurzeln.add(String(i.id));
    const quelle = isPlan(i?.title ?? "") ? fachlicheQuelleVon(i?.body || "") : null;
    if (quelle) wurzeln.add(quelle);
  }
  const lesbar = (i) => wurzeln.has(String(i.id)) || (isPlan(i?.title ?? "") && wurzeln.has(fachlicheQuelleVon(i?.body || "")));
  const staende = new Map();
  for (const i of alle.filter((k) => kennzeichenName(k?.labels, laeuftLabel(), "laufLaeuft") && lesbar(k))) {
    const karte = leseKarte(i.id);
    const stand = karte ? laufstandDerKarte(karte).stand : null;
    if (stand) staende.set(String(i.id), stand);
  }
  const jetzt = abh.jetzt();
  return (F) => wurzelBelegt(F, alle, staende, jetzt, RECHNER);
}

/**
 * Der Vorab-Stand (Issue #1090, E17), seit #1188 das Beanspruchen mit Bestaetigung: Stirbt
 * der Lauf in der Vorabpruefung, zeigt die Karte, dass er sie angenommen hatte
 * (Belegfall 1). Nicht im Trockenlauf — er veraendert kein Label. Seit #1189 geht auch der
 * Prueflauf diesen Weg, mit seinen Karten als eigene Wurzel. Der Laufstand vorher steht
 * danach am Auftrag (E10).
 */
export function vorabStandSetzen(args, auftraege) {
  if (args.dryRun) return { beansprucht: auftraege, abgegeben: [] };
  auftraege.forEach((a, i) => laufPositionSetzen(a.karte.id, { k: i + 1, n: auftraege.length }));
  return beanspruchen(auftraege);
}

/**
 * Programm Kette (Plan #638): Kandidaten, Vorflug, Dry-Run, dann Kette fuer Kette.
 * Beendet den Prozess selbst, wie der Dry-Run der Implementierung — ueber `beenden`, und
 * gibt dessen Rueckgabe zurueck.
 *
 * `abhaengigkeiten` ersetzt Eintraege aus `KETTE_ABHAENGIGKEITEN` fuer die Dauer des Laufs
 * (Issue #1233, Plan #1199, E6); nicht genannte bleiben die echten. Danach gilt wieder der
 * Stand davor.
 */
export async function laufeKette(args, abhaengigkeiten = {}) {
  for (const name of Object.keys(abhaengigkeiten)) {
    if (!Object.hasOwn(KETTE_ABHAENGIGKEITEN, name)) throw new Error(t("laufeKetteUnbekannt", { name }));
  }
  const vorher = { ...abh };
  Object.assign(abh, abhaengigkeiten);
  try {
    return await ketteFahren(args);
  } finally {
    Object.assign(abh, vorher);
  }
}

/**
 * Die Ketten nacheinander, danach einmal die Vorbereitung fuer die, die sie ausloesen
 * (Plan #1243, A4; Plan #2131, A1) — erst dann baut dieser Runner nichts mehr. Rueckgabe sind die Ausgaenge
 * gezaehlt.
 */
async function kettenUndVorbereitung(auftraege, args) {
  // `uebersprungen` zaehlt die Ketten, die beim Start nicht mehr freigegeben waren (Issue #1263).
  const zaehler = Object.fromEntries([...KETTE_AUSGAENGE, "uebersprungen"].map((a) => [a, 0]));
  const ausloesend = [];
  let nummer = 0;
  for (const auftrag of auftraege) {
    nummer++;
    // Nur die letzte Kette des Laufs wartet auf einen Menschenschritt (Plan #3331, E6).
    const { ausgang, vorbereitung, kette } = await laufeEineKette({ ...auftrag, letzte: nummer === auftraege.length }, nummer, args);  // eslint-disable-line no-await-in-loop -- NOSONAR S9382: Ketten laufen einzeln, sonst raeumen sie sich die Worktrees weg
    zaehler[ausgang]++;
    if (vorbereitung) ausloesend.push({ kette, ausgang });
  }
  if (ausloesend.length > 0) await vorbereitungFuerKetten(ausloesend);
  return zaehler;
}

/**
 * Der Zusatz der Schlusszeile: „wartet auf dich: …“ ueber alle wartenden Ketten (Plan #3331, E4),
 * sonst die offenen Menschenschritte unter den nicht begonnenen Paketen (Issue #1281), sonst leer.
 */
function menschenschritteSchluss() {
  if (WARTET_AUF_DICH.ids.size > 0) {
    const amMenschen = { ids: [...WARTET_AUF_DICH.ids], haengen: [...WARTET_AUF_DICH.haengen].filter((id) => !WARTET_AUF_DICH.ids.has(id)) };
    return t("wartetAufDichSchluss", { zeile: wartetAufDichText(amMenschen) });
  }
  return MENSCHENSCHRITTE_OFFEN.size > 0 ? t("menschenschritteOffen", { anzahl: MENSCHENSCHRITTE_OFFEN.size }) : "";
}

async function ketteFahren(args) {
  const budget = KETTE_BUDGET;
  const repoRoot = process.cwd();
  const defaultsZeile = budgetDefaultsZeile(budget, KETTE_BUDGET_AUS_DEFAULT);
  if (defaultsZeile) log(defaultsZeile);
  if (!args.dryRun) {
    for (const p of worktreesAufraeumen(repoRoot)) log(t("worktreeEntfernt", { pfad: p }));
  }
  const alle = abh.board("issue", "list");
  warneVorAltenLabels(alle);
  const auswahl = waehleKettenKandidaten(alle, budget.label, args.max, { belegt: belegteWurzeln(alle, budget.label, "night"), karte: args.karte ?? null, pacer: Boolean(args.pacer) });
  const { liegengeblieben } = auswahl;
  stichtagNennen();
  uebersprungeneVerbuchen(auswahl.uebersprungen, alle, budget.label, args.dryRun);
  for (const l of liegengeblieben) {
    log(t("ueberMax", { id: l.id, titel: l.title, max: args.max }));
    einheitErgaenzen(einheitAnlegen(l.id, l.title), { ausgang: "liegengeblieben" });
  }

  // Direkt nach der Auswahl beanspruchen (E7): Wer die Bestaetigung verliert, weicht wie
  // eine belegte Wurzel aus der Auswahl.
  const { beansprucht: auftraege, abgegeben } = vorabStandSetzen(args, auswahl.kandidaten);
  uebersprungeneVerbuchen(abgegeben, alle, budget.label, args.dryRun);
  const uebersprungen = [...auswahl.uebersprungen, ...abgegeben];
  // Vorflug, Nicht-gestartet-Kommentar und Tracker-Probe arbeiten mit Karten, nicht mit
  // Auftraegen (Issue #895): Ihr Verhalten haengt an keiner der beiden Auftragsarten.
  const kandidaten = auftraege.map((a) => a.karte);
  if (kandidaten.length === 0 && uebersprungen.length === 0 && !alle.some((i) => kennzeichenName(i.labels, budget.label, "night"))) {
    const vorhanden = [...new Set(alle.flatMap((i) => i.labels || []))];
    log(t("keinLabelWarnung", { label: budget.label }));
    log(t("boardVon", boardHerkunft()));
    log(t("vorhandeneLabels", { labels: vorhanden.length ? vorhanden.join(", ") : t("keineLabels") }));
  }

  // Der Reviewer-Vorflug bleibt (A16): Die Pruefer-Session braucht die Reviewer in ihrer
  // eigenen Sandbox, und die Vorflug-Session ist die einzige Probe dafuer.
  await anbindung.fuehreVorflug(args, kandidaten, "--chain --dry-run", (grund) => ketteNichtGestartet(kandidaten, grund));

  if (kandidaten.length === 0) {
    if (uebersprungen.length > 0) {
      vermerkeOhneArbeit("ketteAlleUebersprungen", { anzahl: uebersprungen.length, label: budget.label });
    } else {
      vermerkeOhneArbeit("ketteKeinLabel", { label: budget.label });
    }
    anbindung.laufAbschliessen("regulaer");
    return abh.beenden(0);
  }

  if (args.dryRun) {
    log(t("dryBudget", {
      plan: budget.planMin, pakete: budget.paketeMin, review: budget.reviewMin, abdeckung: budget.abdeckungMin,
      kosten: budget.kostenUsd, runden: budget.korrekturrunden,
    }));
    auftraege.forEach((a, i) => {
      const plan = a.ohneAnforderung ? t("dryPlanAuftragOhne") : t("dryPlanAuftrag", { quelle: a.F });
      const art = a.art === "plan" ? plan : "";
      log(t("dryKette", { id: a.karte.id, titel: a.karte.title, nummer: i + 1, art, variante: varianteVon(a.karte, budget) }));
    });
    log(t("dryEnde", { anzahl: auftraege.length }));
    return abh.beenden(0);
  }

  MENSCHENSCHRITTE_OFFEN.clear();
  WARTET_AUF_DICH.ids.clear();
  WARTET_AUF_DICH.haengen.clear();
  const zaehler = await kettenUndVorbereitung(auftraege, args);
  log(t("ketteBeendet", {
    fertig: zaehler.fertig, wartet: zaehler.wartet, unvollstaendig: zaehler.unvollstaendig, angehalten: zaehler.angehalten, abgebrochen: zaehler.abgebrochen,
    uebersprungen: uebersprungen.length + zaehler.uebersprungen, liegengeblieben: liegengeblieben.length,
    nichtBegonnen: NICHT_BEGONNEN_GESAMT, menschenschritte: menschenschritteSchluss(),
  }));
  log(t("morgenRitual", { label: budget.varianteBLabel, pfad: ZUSTAND.LOG_FILE }));
  anbindung.laufAbschliessen("regulaer");
  return abh.beenden(0);
}
