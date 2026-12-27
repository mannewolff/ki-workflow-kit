// SPDX-License-Identifier: MIT
/**
 * board/issue-review.mjs — Issue-Review-Achse des Board-Werkzeugs (Issue #1221, Plan #1199, E17):
 * Reviewer-Auswahl, Pruefstufen, Verfuegbarkeit mit Probelauf und die Befehle
 * `issue-review reviewers | code-reviewer | roles | matrix | kinds | check | review-brief | start |
 * security-state | security-result | review-result | fidelity-result`.
 *
 * Community und Pro pruefen gleich: mehrere Modelle mit Paarungen und Pruefstufen (Issue #2013,
 * Plan #2008 A4); kein Befehl dieser Achse fragt nach der Ausgabe.
 *
 * Ein Teil von kit/board.mjs. Der Einstieg laedt ihn erst nach der Auskunft ueber
 * --version und --help und exportiert seine Namen unveraendert weiter. Dieser Teil
 * importiert nie aus dem Einstieg: Der Einstieg laedt die Teile, ein Rueckimport waere
 * ein Zyklus. Darum bekommt `dispatchIssueReview` die Hilfe als Argument.
 *
 * Bewusst ohne eigene KIT_VERSION (Plan #1199, E19): Die Teile kommen im selben
 * Verzeichnis-Blob wie der Einstieg und werden nie einzeln verteilt.
 *
 * QUELLE DER WAHRHEIT: Diese Datei wird im Kit-Repo (claude-workflow-kit) gepflegt.
 * Aenderungen ausschliesslich hier vornehmen, danach `node tools/sync-blobs.mjs`.
 */

import { spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { BoardError, fail, out, loadConfig, configWurzel } from "./grundlagen.mjs";
import { auftragGeschwister, auftragKommentare, umgesetztePakete, istFachlich, istPlan, herkunftNummern, normalisiereZeilenenden, bodyHash, pruefrundenNachweise, nachweisWurzel } from "./dokumente.mjs";
import { resolveTracker } from "./adapter.mjs";
import { EINGABEWERTE, erkenneLabel, internerWert, istFundkarte, leseMarker, markerWerte, prozessSprache, text, ueberschriftName, ueberschriftZeile } from "./namen.mjs";
import { WEGE, abweisung, nummerVon, verbleibAsync } from "./konsolidierung-verbleib.mjs";
import { vorgeschichteAktiv, vorgeschichteSuchen } from "./vorgeschichte.mjs";
import { repoNamen } from "./vertraege.mjs";
import { arten } from "./arten.mjs";
import { strengeVorgaben } from "./strenge.mjs";
import { familieVon, MODELLVORGABE } from "./config-arten.mjs";
import { STAENDE, ausfallEintrag, ausfallNichtGemeldet, kommandoVerfuegbar, lesegrenzeVon, prueferStand, woerter } from "./pruefer-erlaubnis.mjs";

// Die Texte an den Menschen liegen unter kit/texte/board-issue-review.mjs (Issue #1526).
import { TEXTE } from "../texte/board-issue-review.mjs";

/**
 * Vergleicht zwei Zeichenketten nach Codepunkten, unabhaengig von der Locale.
 *
 * SYNC: dieselbe Funktion steckt in kit/checks.mjs — kein Import von dort, weil der Board-Teil
 * ohne die Pruefwerkzeuge laden muss (#440).
 */
function vergleicheText(a, b) {
  if (a < b) return -1;
  return a > b ? 1 : 0;
}

// Lesegrenze und Programmsuche stehen seit Issue #3692 (Plan #3687 E1) neben dem Vergleich, der sie
// braucht; ihre Namen bleiben hier erreichbar.
export { TEXTE, kommandoVerfuegbar, lesegrenzeVon };

/** Ein Text dieses Teils in der Projektsprache (Issue #1481, E13). */
const t = (schluessel, werte) => text(TEXTE, schluessel, werte);

// ============================================================
// Issue-Review-Achse (Issue #220)
// ============================================================
//
// Ein Issue ist die Quelle der Wahrheit fuer die Implementierung — ein Fehler darin
// pflanzt sich in die ganze Umsetzung fort. Der Autor sieht ihn nicht, weil er den
// Kontext im Kopf hat, aus dem das Issue entstanden ist. Deshalb pruefen zwei andere
// Modelle, und deshalb ist der Autor hier nie sein eigener Reviewer.
//
// Reviewer sind ein Adapter, keine Modell-Liste: `kind: "claude"` laeuft ueber das
// Agent-Tool, `kind: "command"` ueber ein beliebiges fremdes CLI. Damit nehmen auch
// Modelle aus anderen Haeusern teil — die teilen die blinden Flecken einer Familie
// nicht. Das Kit kennt das fremde Werkzeug nicht und muss es nicht kennen.

const REVIEWER_KINDS = ["claude", "command"];

// Die drei Stufen der Pruefung (Issue #278): das fachliche Anliegen, der Plan dorthin,
// das einzelne Arbeitspaket. Jede schaut anders hin und ist anders besetzt — fachlich
// und Plan mit je zwei Reviewern, das Arbeitspaket mit einem.
const REVIEW_STUFEN = ["fachlich", "plan", "issue"];

// Vorgabe je Stufe, die weder `reviewStufen` noch die Strenge besetzt: die Rollen der Stufe,
// ein Reviewer je Rolle (Plan #1375, E5). Jede Rolle braucht ihren Wortlaut unter
// kit/rollen/ — eine Vorgaberolle ohne Datei liesse jeden Pruefer eines Projekts ohne
// `reviewStufen` ausfallen. Die Stufe issue hat nur eine Rolle und darum einen Pruefer.
// SYNC: REVIEWER_VORGABE in kit/board/strenge.mjs, die Rollen in kit/board/config-arten.mjs (ROLLEN)
export const REVIEW_STUFEN_DEFAULT = {
  fachlich: { reviewer: 2, rollen: ["form-beobachtbarkeit", "abgrenzung"] },
  plan: { reviewer: 2, rollen: ["architektur-bestand", "schnitt-abhaengigkeiten"] },
  issue: { reviewer: 1, rollen: ["pruefbarkeit"] },
};

// Die Rollen der Stufe plan, aus denen eine vom Lauf erhoehte Pruefzahl aufgefuellt wird
// (Issue #1245). Abgeschrieben statt importiert: kit/settings.mjs ist ein Download
// und wird nicht nach .claude/kit/ gespiegelt (Plan #1243, Review-Fund 1).
// SYNC: ROLLEN_KATALOG.plan in kit/settings.mjs
const PLAN_ROLLEN = ["architektur-bestand", "schnitt-abhaengigkeiten"];

// Die Pruefrollen fuer Dokumente unter kit/rollen/, ohne `code-review`, `sicherheit` und
// `auftragstreue`, die den Code pruefen (Plan #2593 E6, Plan #2581 E11). Ein Test haelt die Liste gleich dem Verzeichnis.
// SYNC: DOKUMENT_ROLLEN in kit/settings.mjs
const DOKUMENT_ROLLEN = ["abgrenzung", "architektur-bestand", "form-beobachtbarkeit", "pruefbarkeit", "schnitt-abhaengigkeiten"];

/**
 * Die feste Rollenliste einer Pruefstufe (Plan #2593 E6): zuerst die Rollen der Stufe aus
 * `REVIEW_STUFEN_DEFAULT` (beim Plan dieselben wie `planReviewerAusLauf`), danach die uebrigen
 * Dokument-Rollen in der Reihenfolge von `DOKUMENT_ROLLEN`. n Pruefer bekommen die ersten n, ohne
 * Doppelung; mehr Pruefer, als die Liste traegt, weist `validateReviewStufen` ab.
 */
export function rollenDerStufe(stufe) {
  const eigene = REVIEW_STUFEN_DEFAULT[stufe]?.rollen ?? [];
  return [...eigene, ...DOKUMENT_ROLLEN.filter((r) => !eigene.includes(r))];
}

/**
 * Uebersetzt einen Autor-Wert auf einen Reviewer-Kurznamen (Issue #241).
 *
 * `/issues` schreibt die volle Modell-ID in den Kontext-Abschnitt
 * (`Autor-Modell: claude-opus-5`), `pairs` und `reviewers[].name` benutzen Kurznamen
 * (`opus`). Ohne Uebersetzung greift `pairs` nicht — und der Regel-Zweig filtert ueber
 * `r.name !== autor`, wo `"opus" !== "claude-opus-5"` wahr ist: Der Autor bleibt im
 * Kandidatenfeld und prueft sein eigenes Issue. Genau das, was `pairs` aus Issue #225
 * verhindern sollte, nur eine Ebene tiefer.
 *
 * Die Zuordnung steht schon in der Config — `reviewers[].model`. Es braucht deshalb
 * weder eine zweite Tabelle noch eine Heuristik auf Namensbestandteilen.
 *
 * Rueckgabe `null`, wenn nichts trifft: Das ist der erlaubte Fall (aelteres Issue ohne
 * Autor-Zeile, ein Mensch als Autor) — er soll nur nicht mehr stumm bleiben.
 */
function aufloesenAutor(alle, autor) {
  if (!autor) return null;
  const liste = alle || [];
  if (liste.some((r) => r.name === autor)) return autor;
  // `model` ist bei kind:"command" nicht gesetzt; der Vergleich gegen undefined
  // duerfte niemals treffen, deshalb die Existenzpruefung.
  const perModell = liste.find((r) => r.model && r.model === autor);
  return perModell ? perModell.name : null;
}

/**
 * Waehlt die Reviewer fuer ein Issue: die ersten `anzahl` Eintraege, deren Name nicht
 * der Autor ist. Reine Funktion — die Reihenfolge der Config ist die Steuerung, wer
 * eine feste Paarung will, sortiert entsprechend.
 *
 * `unterbesetzt` statt eines Fehlers, wenn zu wenige uebrig bleiben: Der Skill
 * entscheidet, ob er mit einem Reviewer faehrt — er muss es nur sichtbar machen.
 *
 * `autorAufgeloest` sagt, ob der uebergebene Autor einem Reviewer zugeordnet werden
 * konnte. Bei `false` ist die Auswahl unveraendert gueltig, beruht aber nicht auf einem
 * erkannten Autor — ein Aufrufer ohne Menschen davor soll das sehen koennen.

 */
// SYNC: dieselbe Wahl bildet kit/settings.mjs (waehleReviewer) fuer die Oberflaeche nach.
export function pickReviewers(alle, autor, anzahl = 2, pairs = {}) {
  const aufgeloest = aufloesenAutor(alle, autor);
  const schluessel = aufgeloest ?? autor;
  const gesperrt = new Set([schluessel]);

  // Explizite Zuordnung schlaegt die Regel (Issue #225). Ohne sie waehlt die Regel
  // immer die vordersten Eintraege — bei vier Reviewern kam der vierte nie zum Zug,
  // ausgerechnet das Modell aus dem fremden Haus. Und wer wissen will, wer sein Issue
  // prueft, soll es ablesen koennen statt es auszurechnen.
  const eintrag = pairs?.[schluessel];
  const genannt = Array.isArray(eintrag) ? eintrag.filter((n) => !gesperrt.has(n)) : [];
  if (genannt.length > 0) {
    // Auch hier auf `anzahl` kuerzen, nicht nur im Regel-Zweig unten (Issue #278):
    // Sonst liefert eine Stufe mit einem Reviewer trotzdem beide Namen aus der
    // Paar-Tabelle — der eine Reviewer waere stillschweigend zwei geblieben.
    // Gekuerzt wird in konfigurierter Reihenfolge, sie ist die Steuerung.
    const gewaehlt = genannt.map((n) => (alle || []).find((r) => r.name === n)).filter(Boolean).slice(0, anzahl);
    return { gewaehlt, unterbesetzt: gewaehlt.length < anzahl, quelle: "pairs", autorAufgeloest: aufgeloest !== null };
  }
  const passend = (alle || []).filter((r) => !gesperrt.has(r.name));
  const gewaehlt = passend.slice(0, anzahl);
  return { gewaehlt, unterbesetzt: gewaehlt.length < anzahl, quelle: "regel", autorAufgeloest: aufgeloest !== null };
}

// Beide Faelle sind harte Fehler, aus derselben Begruendung wie validateReviewers:
// Ein stiller Skip verwandelt einen Tippfehler in einen unsichtbaren Ein-Reviewer-Lauf.
// Und ein Autor, der sich selbst nennt, hebelt den Zweck des Verfahrens aus — das
// gehoert beim Schreiben der Config bemerkt, nicht beim Lesen des Review-Berichts.
// SYNC: dieselbe Regel prueft kit/settings.mjs (regelPaare) vor dem Speichern.
function validatePairs(pairs, reviewers) {
  const bekannt = new Set(reviewers.map((r) => r.name));
  for (const [autor, genannt] of Object.entries(pairs || {})) {
    const wo = `issueReview.pairs['${autor}']`;
    if (!Array.isArray(genannt)) fail(t("pairsKeineListe", { wo }));
    for (const name of genannt) {
      if (name === autor) fail(t("pairsSelbst", { wo, autor }));
      if (!bekannt.has(name)) fail(t("pairsUnbekannt", { wo, name }));
    }
  }
  return pairs || {};
}

// Eine halb ausgefuellte Reviewer-Definition still zu ueberspringen wuerde einen
// Tippfehler in einen unsichtbaren Ein-Reviewer-Lauf verwandeln — und der sieht am
// Board aus wie ein vollstaendiger. Deshalb harter Fehler mit sprechender Meldung.
/** Eine Liste von Umgebungsvariablen-Namen, wie `env` und `reviewEnv` sie tragen (Issue #2760). */
const istVariablenListe = (wert) => Array.isArray(wert) && wert.every((n) => typeof n === "string" && /^[A-Za-z_]\w*$/.test(n));

function validateReviewers(reviewers) {
  reviewers.forEach((r, i) => {
    const wo = `issueReview.reviewers[${i}]`;
    if (!r || typeof r.name !== "string" || !r.name) fail(t("reviewerOhneName", { wo }));
    if (!REVIEWER_KINDS.includes(r.kind)) {
      fail(t("reviewerKind", { wo, name: r.name, erlaubt: REVIEWER_KINDS.join(t("oder")), kind: r.kind }));
    }
    if (r.kind === "claude" && !r.model) fail(t("reviewerFeldFehlt", { wo, name: r.name, feld: "model" }));
    if (r.kind === "command" && !r.command) fail(t("reviewerFeldFehlt", { wo, name: r.name, feld: "command" }));
    if (r.lesegrenze !== undefined && r.kind !== "command") fail(t("lesegrenzeNurCommand", { wo, name: r.name }));
    pruefeZusatzfelder(r, wo);
  });
  return reviewers;
}

/** Form von Lesegrenze, Familie und Variablen eines Eintrags; `env` gilt nur bei kind 'command' (Issue #2760). */
function pruefeZusatzfelder(r, wo) {
  if (r.lesegrenze !== undefined && typeof r.lesegrenze !== "string") fail(t("lesegrenzeKeinText", { wo, name: r.name }));
  if (r.family !== undefined && typeof r.family !== "string") fail(t("familieKeinText", { wo, name: r.name }));
  if (r.env !== undefined && r.kind !== "command") fail(t("envNurCommand", { wo, name: r.name }));
  if (r.env !== undefined && !istVariablenListe(r.env)) fail(t("envKeineListe", { wo, name: r.name }));
}

/**
 * Liest den `reviewStufen`-Block und prueft ihn (Issue #278).
 *
 * Hart wie im uebrigen Config-Bereich, aus derselben Begruendung wie validateReviewers
 * und validatePairs: Ein stiller Skip verwandelt einen Tippfehler in einen unsichtbaren
 * unterbesetzten Lauf — und der sieht am Board aus wie ein vollstaendiger.
 *
 * Der Block darf einzelne Stufen auslassen (Plan #2593 E5): Eine fehlende Stufe traegt
 * `reviewer: null` und `rollen: null`, ihre Zahl bestimmt `besetzungDerStufe`. Eine genannte Stufe
 * braucht weiter eine gueltige Zahl — ein Tippfehler darin bleibt ein harter Fehler.
 */
// SYNC: die Regel reviewer <= rollenDerStufe(stufe).length prueft kit/settings.mjs (regelRollenzahl) vor dem Speichern.
function validateReviewStufen(block) {
  const leer = () => Object.fromEntries(REVIEW_STUFEN.map((s) => [s, { reviewer: null, rollen: null }]));
  if (block === undefined || block === null) return { stufen: leer(), stufenQuelle: "default" };
  if (typeof block !== "object" || Array.isArray(block)) {
    fail(t("stufenKeinObjekt", { stufen: REVIEW_STUFEN.join(", ") }));
  }
  const stufen = leer();
  for (const stufe of REVIEW_STUFEN) {
    const eintrag = block[stufe];
    if (eintrag !== undefined && eintrag !== null) stufen[stufe] = validateStufe(stufe, eintrag);
  }
  return { stufen, stufenQuelle: "stufen" };
}

/** Prueft eine genannte Stufe des Blocks und liefert `{ reviewer, rollen }`; jeder Fehler ist hart. */
function validateStufe(stufe, eintrag) {
  const wo = `reviewStufen.${stufe}`;
  if (typeof eintrag !== "object" || Array.isArray(eintrag)) {
    fail(t("stufeFehlt", { wo }));
  }
  const { reviewer } = eintrag;
  if (!Number.isInteger(reviewer) || reviewer < 1) {
    fail(t("stufeReviewer", { wo, wert: reviewer }));
  }
  const liste = rollenDerStufe(stufe);
  if (reviewer > liste.length) fail(t("stufeZuVieleReviewer", { wo, reviewer, rollen: liste.length }));
  // Die Rollen sind keine Einstellung mehr (Plan #2593 E2, E6): Beim Laden gestrichen, gelten
  // die Rollen des Kits fuer die Stufe, die ersten `reviewer` davon.
  const rollen = eintrag.rollen === undefined ? liste.slice(0, reviewer) : eintrag.rollen;
  if (!Array.isArray(rollen)) fail(t("stufeRollenListe", { wo }));
  rollen.forEach((name, i) => {
    if (typeof name !== "string" || !name) fail(t("stufeRolleLeer", { wo, i }));
  });
  if (new Set(rollen).size !== rollen.length) fail(t("stufeRolleDoppelt", { wo }));
  if (rollen.length !== reviewer) {
    fail(t("stufeRollenzahl", { wo, rollen: rollen.length, reviewer }));
  }
  return { reviewer, rollen };
}

/**
 * Besetzung einer Stufe nach der Regel aus E5 (Plan #2593): gesetzt in `reviewStufen`, sonst die
 * Zahl der Strenge (Leicht: je einer fuer Fachplan und Plan), sonst die Vorgabe aus
 * `REVIEW_STUFEN_DEFAULT`. Ohne eigene Rollen gelten die ersten `reviewer` aus `rollenDerStufe`.
 * `stufenQuelle` ist `stufen`, wenn die Stufe gesetzt ist, sonst `default`.
 */
function besetzungDerStufe(config, stufe, reviewStufen) {
  const eintrag = reviewStufen.stufen[stufe];
  if (eintrag.reviewer !== null) return { ...eintrag, stufenQuelle: "stufen" };
  const zahl = strengeVorgaben(config).pruefer?.[stufe];
  const reviewer = Number.isInteger(zahl) && zahl >= 1 ? zahl : REVIEW_STUFEN_DEFAULT[stufe].reviewer;
  return { reviewer, rollen: rollenDerStufe(stufe).slice(0, reviewer), stufenQuelle: "default" };
}

/**
 * Pruefzahl der Stufe plan aus dem Lauf (Issue #1245, Plan #1243, A8 und E2).
 *
 * Der Runner traegt `planreview:<n>` als KIT_PLAN_REVIEWER in die Review-Session; der
 * Wert gilt vor `reviewStufen`, ohne die Config zu aendern. Die Rollen kommen aus dem
 * Config-Eintrag `eintrag`, gekuerzt auf die Zahl oder aus PLAN_ROLLEN aufgefuellt.
 * `verfuegbar` ist die Zahl der Reviewer, die fuer diesen Autor in Frage kommen.
 *
 * Rein und werfend statt `fail` (A8): Ein Test prueft jeden Fall im selben Prozess.
 * Zwei verlangt und nur einer verfuegbar ist ein Fehler, kein `unterbesetzt` — sonst
 * liefe die Pruefung still mit einem Modell (Review-Fund 6). Ohne Wert: `null`.
 */
export function planReviewerAusLauf({ env = process.env, eintrag, verfuegbar }) {
  const wert = env.KIT_PLAN_REVIEWER;
  if (wert === undefined || wert === "") return null;
  if (wert !== "1" && wert !== "2") {
    throw new BoardError(t("planReviewerUngueltig", { wert }));
  }
  const reviewer = Number(wert);
  if (reviewer > verfuegbar) {
    throw new BoardError(t("planReviewerZuWenige"));
  }
  const rollen = eintrag.rollen.slice(0, reviewer);
  for (const rolle of PLAN_ROLLEN) {
    if (rollen.length >= reviewer) break;
    if (!rollen.includes(rolle)) rollen.push(rolle);
  }
  return { reviewer, rollen, stufenQuelle: "lauf" };
}

// Die Config ist injizierbar (Plan #1199, E6): Ein Test reicht sie im selben Prozess
// herein, statt dafuer ein Fixture-Verzeichnis und einen Kindprozess zu brauchen.
function issueReviewConfig(config = loadConfig()) {
  const block = config.issueReview || {};
  const reviewers = validateReviewers(Array.isArray(block.reviewers) ? block.reviewers : []);
  return {
    reviewers,
    pairs: validatePairs(block.pairs, reviewers),
    // `reviewStufen` steht auf oberster Ebene, nicht in `issueReview`: Die Besetzung
    // gilt fuer die drei Stufen der Pruefung, waehrend `issueReview` beschreibt, WER
    // ueberhaupt prueft. Geprueft wird trotzdem hier, damit ein kaputter Block bei
    // jedem issue-review-Befehl auffaellt und nicht erst beim ersten `roles`.
    reviewStufen: validateReviewStufen(config.reviewStufen),
  };
}


// ============================================================
// Pruefer anderer Modellfamilie (Issue #2538, Plan #2533 E2)
// ============================================================
//
// Ein Modell derselben Familie teilt die blinden Flecken des Autors. Das selbsttaetige
// Code-Review vergleicht darum Familien, nicht Namen wie `aufloesenAutor`. Bekannte Namen ordnet
// die Familienliste des Katalogs (`familieVon` in config-arten.mjs) zu; `reviewFamily` und das Feld
// `family` eines Eintrags gelten vor ihr. Ein unbekannter Name ist nicht bestimmbar (Issue #2602,
// Plan #2593 E7): Geraten haette er einen Pruefer derselben Familie verdecken koennen.

/** Die Familie eines Modell- oder Programmnamens nach der Familienliste; `null`, wenn keine Regel greift. */
export function modellFamilie(modell) {
  return familieVon(modell);
}

const familieAus = (wert) => (typeof wert === "string" && wert.trim() !== "" ? wert.trim().toLowerCase() : null);

// Das Programm eines Aufrufs ohne Pfad, wie es auch die Tabelle der Lesegrenzen liest.
const programmVon = (aufruf) => (typeof aufruf === "string" ? basename(woerter(aufruf)[0] ?? "") : undefined);

/**
 * Das Modell des eingestellten Pruefers: `reviewModel`, ohne `reviewCommand` sonst die Vorgabe des
 * Katalogs. Die Modellvorgabe steht nicht mehr in der Datei, sie kommt mit jedem Update neu
 * (Issue #2607, Plan #2593 E8).
 */
const prueferModell = (config) => config.reviewModel || (config.reviewCommand ? undefined : MODELLVORGABE);

/** Die Familie des eingestellten Pruefers: `reviewFamily`, sonst sein Modell, sonst das Programm von `reviewCommand`. */
export function prueferFamilie(config) {
  return familieAus(config.reviewFamily)
    ?? modellFamilie(prueferModell(config))
    ?? modellFamilie(programmVon(config.reviewCommand));
}

/** Die Familie eines Eintrags von `issueReview.reviewers`: `family`, sonst `model`, sonst das Programm von `command`. Der Name ist frei gewaehlt und zaehlt nicht. */
export function eintragFamilie(eintrag) {
  return familieAus(eintrag.family)
    ?? modellFamilie(eintrag.model)
    ?? (eintrag.kind === "command" ? modellFamilie(programmVon(eintrag.command)) : null);
}

// Die Felder, wie sie in der Datei heissen: Wer eine Angabe nachtragen muss, sucht diesen Namen.
const FELDER_EINGESTELLT = Object.freeze({ familie: "reviewFamily", lesegrenze: "reviewReadLimit" });
const felderDesEintrags = (i) => Object.freeze({ familie: `issueReview.reviewers[${i}].family`, lesegrenze: `issueReview.reviewers[${i}].readLimit` });

/**
 * Die erste Angabe, die ein Pruefer braucht, weil das Kit sie nicht bestimmen kann: zuerst die
 * Familie, dann der Leseschutz (ein Claude-Pruefer liest immer mit dem des Kits). Antwort
 * `{ fehler, feld, grund }` oder `null`, wenn beides bestimmbar ist (Issue #2602, Plan #2593 E7).
 */
function fehlendeAngabe(pruefer, felder) {
  if (pruefer.familie === null) return { fehler: "keine-familie", feld: felder.familie, grund: t("familieFehlt", { name: pruefer.name, feld: felder.familie }) };
  if (pruefer.kind === "command" && lesegrenzeVon(pruefer) === null) {
    return { fehler: "keine-lesegrenze", feld: felder.lesegrenze, grund: t("lesegrenzeFehlt", { name: pruefer.name, feld: felder.lesegrenze }) };
  }
  return null;
}

/** Der eingestellte Pruefer als Eintrag; ohne `reviewCommand` und `reviewModel` der Claude-Pruefer mit der Modellvorgabe. */
function eingestellterPruefer(config) {
  const familie = prueferFamilie(config);
  if (config.reviewCommand) {
    return { name: "reviewCommand", kind: "command", command: config.reviewCommand, lesegrenze: config.reviewLesegrenze, familie };
  }
  return { name: "reviewModel", kind: "claude", model: prueferModell(config), familie };
}

const gleicherName = (klein, wert) => typeof wert === "string" && wert.trim().toLowerCase() === klein;

/**
 * Die Familie eines Autor-Modells (Issue #2613): nach der Familienliste, sonst ueber den Pruefer der
 * Config, dessen Familie, Modell oder Aufruf genau so heisst, sonst ueber das Programm eines
 * Aufrufs. `null`, wenn nichts greift — dann ist nicht auszuschliessen, dass der Pruefer derselben
 * Familie angehoert.
 */
function autorFamilie(name, config) {
  const klein = name.toLowerCase();
  const bekannt = modellFamilie(klein);
  if (bekannt) return bekannt;
  const eintraege = Array.isArray(config.issueReview?.reviewers)
    ? config.issueReview.reviewers.filter((e) => e && typeof e === "object")
    : [];
  const pruefer = [
    { familie: prueferFamilie(config), namen: [config.reviewFamily, prueferModell(config), config.reviewCommand] },
    ...eintraege.map((e) => ({ familie: eintragFamilie(e), namen: [e.family, e.model, e.command] })),
  ];
  const treffer = pruefer.find((p) => p.familie !== null && p.namen.some((n) => gleicherName(klein, n)));
  return treffer?.familie ?? modellFamilie(programmVon(klein));
}

/**
 * `issue-review code-reviewer --authors <liste>`: der Pruefer des selbsttaetigen Code-Reviews.
 * `--authors` nennt die Autor-Modelle der gelesenen Karten, durch Komma getrennt; leer heisst,
 * keines ist bestimmbar. Der eingestellte Pruefer liest, wenn seine Familie keiner Autorfamilie
 * entspricht, sonst der erste Eintrag der Art `command` mit anderer Familie; gibt es keinen, ist
 * das Ergebnis `{ ausfall, grund }`. Laesst sich ein genanntes Autor-Modell keiner Familie
 * zuordnen, ist das Ergebnis ebenfalls ein Ausfall (Issue #2613). Ein Ausfall ist eine Antwort,
 * kein Aufruffehler.
 */
export function issueReviewCodeReviewer(args, config = loadConfig()) {
  if (args.authors === undefined) throw new BoardError(t("optionFehlt", { name: "authors" }));
  const liste = typeof args.authors === "string" ? args.authors.split(",") : [];
  const namen = [...new Set(liste.map((n) => n.trim()).filter((n) => n !== ""))];
  const familien = namen.map((name) => ({ name, familie: autorFamilie(name, config) }));
  const unbestimmt = familien.filter((a) => a.familie === null).map((a) => a.name);
  if (unbestimmt.length > 0) return { ausfall: true, grund: t("autorOhneFamilie", { autoren: unbestimmt.join(", ") }) };
  const autoren = [...new Set(familien.map((a) => a.familie))];
  const fremd = (familie) => familie !== null && !autoren.includes(familie);
  const eingestellt = eingestellterPruefer(config);
  if (autoren.length === 0 || fremd(eingestellt.familie)) return { reviewer: eingestellt };
  const ersatz = issueReviewConfig(config).reviewers
    .filter((r) => r.kind === "command")
    .map((r) => ({ ...r, familie: eintragFamilie(r) }))
    .find((r) => fremd(r.familie));
  if (ersatz) return { reviewer: ersatz };
  return { ausfall: true, grund: t("keinFremderPruefer", { familien: autoren.join(", ") || "?" }) };
}

// ============================================================
// Lesegrenze fremder Pruefer (Issue #1381, Plan #1375, A5, A6)
// ============================================================
//
// Ein fremder Pruefer darf nur lesen. Die Grenze setzt das Kit, nicht die Bitte im Auftrag:
// Es haengt die Argumente der Lesegrenze als letzte an die Kommandozeile. Das Kit kennt
// fremde Werkzeuge nicht, darum zwei Quellen — eine kleine Tabelle fuer bekannte Werkzeuge
// und das Feld `lesegrenze` (bzw. `reviewLesegrenze` fuer reviewCommand), das sie schlaegt. Beide
// wertet `lesegrenzeVon` aus board/pruefer-erlaubnis.mjs aus.

// Die Lesegrenze eines Claude-Pruefers ist der Leser-Agent mit der Positivliste Read, Grep, Glob.
const CLAUDE_LESEGRENZE = "kit-pruefer";

// Schalter, die die Grenze aufheben oder ueberschreiben koennen (A6, Review-Fund 7). Erkannt
// werden auch die Formen mit `=` und mit angehaengtem Wert (`-sX`, `-cX`, `-pX`).
const AUFHEBEND = new Set(["--full-auto", "--dangerously-bypass-approvals-and-sandbox"]);

function optionswert(argumente, i, lang, kurz) {
  const t = argumente[i];
  if (t === lang || t === kurz) return argumente[i + 1] ?? "";
  if (t.startsWith(`${lang}=`)) return t.slice(lang.length + 1);
  if (t.startsWith(kurz) && !t.startsWith("--")) return t.slice(kurz.length);
  return null;
}

/** Der erste Schalter in `argumente`, der die Lesegrenze aufhebt, sonst `null`. */
function aufhebenderSchalter(argumente) {
  for (let i = 0; i < argumente.length; i += 1) {
    const t = argumente[i];
    if (AUFHEBEND.has(t)) return t;
    const sandbox = optionswert(argumente, i, "--sandbox", "-s");
    if (sandbox !== null && sandbox !== "read-only") return `${t} ${sandbox}`.trim();
    const schluessel = optionswert(argumente, i, "--config", "-c");
    if (schluessel?.startsWith("sandbox")) return `${t} ${schluessel}`.trim();
    if (optionswert(argumente, i, "--profile", "-p") !== null) return t;
  }
  return null;
}

/**
 * Prueft die Argumente fuer den Start ohne Shell: Kommandozeile ohne erstes Wort, dahinter die
 * Lesegrenze. Antwort `{ lesegrenze }` oder `{ fehler, grund[, schalter] }`.
 */
function startPruefen(command, lesegrenze) {
  const grenze = lesegrenzeVon({ command, lesegrenze });
  if (grenze === null) return { fehler: "keine-lesegrenze", grund: t("keineLesegrenze") };
  const argumente = [...woerter(command).slice(1), ...grenze];
  const schalter = aufhebenderSchalter(argumente);
  if (schalter !== null) return { fehler: "lesegrenze-aufgehoben", schalter, grund: t("lesegrenzeAufgehoben", { schalter }) };
  return { lesegrenze: grenze.join(" ") };
}

// Ein Prompt, der nichts verlangt: Der Probelauf startet ein frei konfiguriertes
// fremdes Werkzeug, das seinerseits ein Agent sein kann. Er soll feststellen, ob es
// laeuft — nicht, was es kann.
// KIT_PROBE_PROMPT ist ein Test-Hook (dasselbe Muster wie KIT_PROBE_TIMEOUT_MS): Nur
// mit einem Prompt oberhalb des Pipe-Puffers laesst sich EPIPE deterministisch
// erzeugen, also der Fall, dass das Kommando weg ist, bevor der Prompt geschrieben
// wurde (Issue #393).
const PROBE_PROMPT = process.env.KIT_PROBE_PROMPT || "Antworte nur mit dem Wort OK.\n";

// Zeitlimit ist Pflicht, nicht Kuer: Ein haengender Reviewer ist fuer den Vorflug
// dasselbe Problem wie ein fehlender, und ohne Limit haengt der Vorflug mit.
// KIT_PROBE_TIMEOUT_MS ist ein Test-Hook (dasselbe Muster wie NIGHT_TIMEOUT_MS).
const PROBE_TIMEOUT_MS = Number(process.env.KIT_PROBE_TIMEOUT_MS) || 60_000;

// ============================================================
// Erlaubnis des Menschen (Issue #3695, Plan #3687 E1, E10, E13)
// ============================================================
//
// Ein fremdes Pruefprogramm startet nur, wenn der Mensch genau diesen Aufruf auf diesem Rechner
// erlaubt hat. Gefragt wird allein hier, unmittelbar vor dem `spawn`, und gestartet wird der Aufruf,
// den der Baustein geprueft hat: So kann kein Aufrufer daran vorbei.

/**
 * Der Stand der Erlaubnis fuer den Start von `pfad` im Arbeitsverzeichnis dieses Prozesses. `stand`
 * ersetzt nur ein Test im selben Prozess, `wurzel` nennt das Projekt, wenn es nicht das der Einstellungen ist.
 */
function erlaubnisStand(pruefer, pfad, { env, wurzel = configWurzel(), stand = prueferStand }) {
  return stand({ pruefer, wurzel, arbeitsverzeichnis: process.cwd(), env, programm: pfad });
}

/**
 * Startet ein Reviewer-Kommando einmal mit einem harmlosen Prompt ueber stdin.
 *
 * Der Grund (Issue #262): Die PATH-Suche sagt, dass etwas startbar ist, nicht dass es
 * benutzbar ist. Am 2026-08-08 lag `codex` im PATH und scheiterte trotzdem bei jedem
 * Aufruf an einem HTTP 400 — der Vorflug meldete `verfuegbar`, und unbeaufsichtigt haette
 * der Lauf mit einem toten Reviewer begonnen.
 *
 * Ohne Shell, wie alles in dieser Datei (Issue #196): Die Kommandozeile wird am
 * Whitespace zerlegt und als argv uebergeben. Dieselbe Annahme wie in
 * kommandoVerfuegbar — eine Reviewer-Kommandozeile mit Quotes oder Pipes ist damit
 * nicht abgedeckt, und das ist der Preis dafuer, dass keine Shell dazwischen steht.
 * Gestartet wird `pfad` aus kommandoVerfuegbar.
 *
 * `spawn`, Prompt, Zeitlimit und Umgebung sind injizierbar (Plan #1199, E6): Ein Test
 * reicht ein Ergebnis von spawnSync herein und belegt jeden Ausgang im selben Prozess,
 * ohne Attrappe, die haengt oder abstuerzt.
 *
 * Einen fremden Pruefer startet `check` wie `issue-review start`: mit den Angaben samt
 * Lesegrenze, `env` aus `prueferUmgebung` (Issue #3689, Plan #3687 E13) und nur mit Erlaubnis
 * (Issue #3695). `pruefer` ist sein Eintrag; jedes Kommando gilt als fremd, bis der Aufrufer
 * `fremd: false` sagt. Bestanden ist nur Exit 0 mit einer Zeile `OK` auf stdout.
 * `antwortNoetig: false` laesst Exit 0 genuegen. Mit beidem fragt `doctor` die Anmeldung des
 * eigenen `claude` ab.
 */
export function probelauf(kommandozeile, pfad, {
  pruefer = { name: woerter(kommandozeile)[0] ?? "", command: kommandozeile }, fremd = true, env = process.env, antwortNoetig = true,
  spawn = spawnSync, prompt = PROBE_PROMPT, timeoutMs = PROBE_TIMEOUT_MS, wurzel, stand,
} = {}) {
  let aufruf = { programm: pfad, argumente: woerter(kommandozeile).slice(1) };
  if (fremd) {
    const erlaubnis = erlaubnisStand(pruefer, pfad, { env, wurzel, stand });
    if (erlaubnis.stand !== STAENDE.ERLAUBT) return { ok: false, grund: erlaubnis.meldung };
    aufruf = erlaubnis.aufruf;
  }
  const res = spawn(aufruf.programm, aufruf.argumente, { input: prompt, encoding: "utf-8", timeout: timeoutMs, env });
  if (res.error?.code === "ETIMEDOUT" || res.signal === "SIGTERM") {
    return { ok: false, grund: t("zeitlimit", { ms: timeoutMs }) };
  }
  // Der Exit-Status schlaegt den Fehler (Issue #393). Endet das Kommando, bevor der
  // Prompt in seine stdin geschrieben ist, meldet spawnSync EPIPE — zusaetzlich zum
  // Status und zusaetzlich zu dem, was in stderr steht. Wer den Fehler zuerst prueft,
  // gibt `spawnSync ... EPIPE` aus und wirft genau die Auskunft weg, fuer die es den
  // Probelauf gibt.
  if (res.status !== null) {
    if (res.status === 0) {
      const geantwortet = (res.stdout ?? "").split("\n").some((zeile) => zeile.trim() === "OK");
      return geantwortet || !antwortNoetig ? { ok: true } : { ok: false, grund: t("keineAntwortOk") };
    }
    // Die Fehlermeldung des Werkzeugs ist die eigentliche Auskunft — sie sagt, ob ein
    // Modell fehlt, ein Token abgelaufen ist oder etwas ganz anderes klemmt.
    const letzte = (res.stderr || "").trim().split(/\r?\n/).findLast(Boolean);
    return { ok: false, grund: (letzte || `Exit ${res.status}`).slice(0, 300) };
  }
  if (res.error) return { ok: false, grund: res.error.message };
  // Kein Status und kein Fehler heisst: durch ein Signal gestorben (SIGSEGV, SIGKILL).
  // Ohne diesen Zweig fiele der Fall auf `ok: true` durch, und ein abgestuerzter
  // Reviewer gaelte als verfuegbar.
  return { ok: false, grund: t("signal", { signal: res.signal }) };
}

// Die Befehle unten liefern ihre Antwort zurueck, statt sie auszugeben; `dispatchIssueReview`
// gibt sie aus. So prueft ein Test die Antwort im selben Prozess (Plan #1199, E6).
export function issueReviewReviewers(args, config = loadConfig()) {
  const autor = args.author === true ? fail(t("optionOhneWert", { name: "author" })) : args.author;
  const { reviewers, pairs } = issueReviewConfig(config);
  return { autor: autor || null, ...pickReviewers(reviewers, autor, 2, pairs) };
}

/**
 * Besetzung und Blickwinkel einer Pruefstufe (Issue #278; gekuerzt in Plan #638, A15).
 *
 * `--author` ist verpflichtend, nicht bequem: `pickReviewers` braucht den Autor fuer
 * `pairs` und fuer den Selbstausschluss. Ohne ihn koennte der Befehl genau das nicht
 * leisten, wofuer es ihn gibt — und wuerde trotzdem eine Reviewer-Liste ausgeben.
 *
 * Zwei Quellen, zwei Felder: `quelle` bleibt die Quelle der Reviewer-AUSWAHL
 * ("pairs" | "regel", Bestandsverhalten), `stufenQuelle` nennt die Herkunft der
 * STUFENBESETZUNG ("stufen" | "default", bei der Stufe plan auch "lauf" aus
 * KIT_PLAN_REVIEWER, Issue #1245).
 *
 * `--issue`, `--role` und `--ausschluss` sind mit der Pruefvorgabe und der
 * Synthese-Pruefung entfallen. Sie werden abgewiesen statt still uebergangen: Ein
 * stilles Flag waere eine zweite Wahrheit ueber das, was das Kommando tut.
 */
const ROLES_ENTFALLEN = ["issue", "role", "ausschluss"];

export function issueReviewRoles(args, config = loadConfig(), env = process.env) {
  for (const option of ROLES_ENTFALLEN) {
    if (args[option] !== undefined) {
      fail(t("rolesEntfallen", { option }));
    }
  }
  // `--stage requirement` traegt ab hier den internen Schluessel `fachlich`, den auch
  // `reviewStufen` nennt (Issue #1555, Plan #1548 E5); getippt wird nur der englische Wert.
  const stufen = REVIEW_STUFEN.map((s) => EINGABEWERTE.stage[s]).join(" | ");
  if (args.stage === true) fail(t("optionOhneWert", { name: "stage" }));
  if (!args.stage) fail(t("stufeOptionFehlt", { stufen }));
  const stufe = internerWert("stage", args.stage);
  if (!REVIEW_STUFEN.includes(stufe)) {
    fail(t("stufeUnbekannt", { stufe: args.stage, stufen }));
  }
  const autor = args.author === true ? fail(t("optionOhneWert", { name: "author" })) : args.author;
  if (!autor) fail(t("autorFehlt"));
  const { reviewers, pairs, reviewStufen } = issueReviewConfig(config);
  // Bei der Stufe plan schlaegt die Pruefzahl des Laufs die Config (Issue #1245).
  // Verfuegbar ist, wen die Auswahl fuer zwei Plaetze faende — dieselbe Wahl wie unten.
  const besetzung = besetzungDerStufe(config, stufe, reviewStufen);
  const ausLauf = stufe === "plan"
    ? planReviewerAusLauf({ env, eintrag: besetzung, verfuegbar: pickReviewers(reviewers, autor, 2, pairs).gewaehlt.length })
    : null;
  const { reviewer, rollen, stufenQuelle } = ausLauf ?? besetzung;
  const auswahl = pickReviewers(reviewers, autor, reviewer, pairs);
  return {
    stufe,
    reviewer,
    rollen,
    // Je Rolle, ob ihr Wortlaut unter kit/rollen/ liegt (Issue #1381): Fehlt er, faellt der
    // Pruefer dieser Rolle aus, und der Skill bucht das in Zeile 2.
    rollenDateien: rollenDateien(rollen),
    stufenQuelle,
    autor,
    ...auswahl,
    gewaehlt: mitFamilie(auswahl.gewaehlt, reviewers),
  };
}

/**
 * Die gewaehlten Pruefer mit ihrer Familie (Issue #2602, Plan #2593 E7). Laesst sich Familie oder
 * Leseschutz eines davon nicht bestimmen und fehlt die Angabe, wirft das mit dem Feld: Die Pruefung
 * startet dann nicht. Ein nicht gewaehlter Eintrag haelt nichts an.
 */
function mitFamilie(gewaehlt, reviewers) {
  return gewaehlt.map((r) => {
    const mit = { ...r, familie: eintragFamilie(r) };
    const fehlt = fehlendeAngabe(mit, felderDesEintrags(reviewers.indexOf(r)));
    if (fehlt) throw new BoardError(fehlt.grund);
    return mit;
  });
}

// Die Tabelle, nach der man eigentlich fragt: wer prueft wen. Autoren sind alle
// Reviewer-Namen plus alle pairs-Schluessel — letztere auch dann, wenn sie selbst nicht
// als Reviewer auftreten (ein Modell kann schreiben, ohne zu pruefen).
export function issueReviewMatrix(config = loadConfig()) {
  const { reviewers, pairs } = issueReviewConfig(config);
  const autoren = [...new Set([...reviewers.map((r) => r.name), ...Object.keys(pairs)])];
  return {
    matrix: autoren.map((autor) => {
      const { gewaehlt, quelle } = pickReviewers(reviewers, autor, 2, pairs);
      // Die Modell-ID dazu (Issue #241): In den Issues steht `Autor-Modell:
      // claude-opus-5`, in dieser Tabelle stand bisher nur `opus`. Wer die Matrix
      // liest, soll den Wert wiedererkennen, der in seinen Issues steht.
      const modell = reviewers.find((r) => r.name === autor)?.model || null;
      return { autor, modell, reviewer: gewaehlt.map((r) => r.name), quelle };
    }),
  };
}

// Die Umgebung, in der dieses Kommando misst (Issue #269). Ein Befund von hier stammt
// immer aus dem aufrufenden Prozess — interaktiv ist das die Session des Menschen, im
// Runner der Runner selbst. Der Wert steht ausdruecklich im Befund, damit niemand ein
// `verfuegbar: true` auf eine Umgebung bezieht, in der gar nicht geprueft wurde. Der
// Runner erkennt seinen eigenen Session-Vorflug am Gegenwert "review-session";
// ein direkt hier gestarteter Prozess kann ihn nie erzeugen.
const CHECK_UMGEBUNG = "runner";

// Auskunft, kein Gate: Exit bleibt 0, auch wenn ein Reviewer fehlt. Wer daraus ein
// Gate macht, ist der Skill — er kann den Menschen fragen, dieses Kommando nicht.
// PATH-Suche und Probelauf sind injizierbar wie die Config (Plan #1199, E6).
/**
 * Verfuegbarkeit eines Reviewers: Lesegrenze, PATH-Suche, Erlaubnis und Probelauf (Issue #262, #1381,
 * #3695). `erlaubnis` nennt bei jedem fremden Pruefer den Stand, auch wenn er an etwas anderem scheitert.
 */
function pruefeReviewer(r, { verfuegbar, probe, nurPfad, env, stand }) {
  const basis = { name: r.name, kind: r.kind, umgebung: CHECK_UMGEBUNG };
  if (r.kind === "claude") return { ...basis, lesegrenze: CLAUDE_LESEGRENZE, verfuegbar: true };
  // Ohne Lesegrenze startet `issue-review start` nicht (A6) — der Pruefer ist dann nicht
  // verfuegbar, gleich ob das Werkzeug liefe.
  const start = startPruefen(r.command, r.lesegrenze);
  if (start.fehler) {
    const erlaubnis = erlaubnisStand(r, null, { env, stand }).stand;
    return { ...basis, lesegrenze: start.fehler === "keine-lesegrenze" ? null : lesegrenzeVon(r).join(" "), erlaubnis, verfuegbar: false, geprueft: "lesegrenze", grund: start.grund };
  }
  const { datei, ok, pfad } = verfuegbar(r.command);
  const erlaubnis = erlaubnisStand(r, pfad, { env, stand });
  Object.assign(basis, { lesegrenze: start.lesegrenze, erlaubnis: erlaubnis.stand });
  if (!ok) return { ...basis, verfuegbar: false, geprueft: "pfad", grund: t("nichtImPath", { datei }) };
  if (erlaubnis.stand !== STAENDE.ERLAUBT) return { ...basis, verfuegbar: false, geprueft: "erlaubnis", grund: erlaubnis.meldung };
  if (nurPfad) return { ...basis, verfuegbar: true, geprueft: "pfad" };
  const lauf = probe(r.command, pfad, { pruefer: r, env: prueferUmgebung(env, eintragFamilie(r), r.env), stand });
  return lauf.ok
    ? { ...basis, verfuegbar: true, geprueft: "probelauf" }
    : { ...basis, verfuegbar: false, geprueft: "probelauf", grund: lauf.grund };
}

/** Die Besetzung jeder Stufe nach `besetzungDerStufe`. */
function besetzungen(config, reviewStufen) {
  return Object.fromEntries(REVIEW_STUFEN.map((s) => [s, besetzungDerStufe(config, s, reviewStufen)]));
}

/** Die fehlenden Rollendateien je Stufe (Issue #1381). */
function fehlendeRollen(stufen) {
  return Object.entries(stufen).flatMap(([stufe, { rollen: namen }]) =>
    rollenDateien(namen).filter((r) => !r.rolleVorhanden).map(({ rolle, pfad }) => ({ stufe, rolle, pfad })));
}

/** Die Eintraege, die `check` prueft: alle, mit `--reviewer <name>` nur dieser (Issue #3689). */
function zuPruefende(reviewers, name) {
  if (name === undefined) return reviewers;
  const fehler = (meldung) => new BoardError(t("checkFehler", { meldung }));
  if (name === true || name === "") throw fehler(t("optionOhneWert", { name: "reviewer" }));
  const reviewer = reviewers.find((r) => r.name === name);
  if (!reviewer) throw fehler(t("reviewerUnbekannt", { name }));
  return [reviewer];
}

export function issueReviewCheck(args = {}, { config = loadConfig(), verfuegbar = kommandoVerfuegbar, probe = probelauf, env = process.env, stand } = {}) {
  // `--nur-pfad` faellt auf das Verhalten vor Issue #262 zurueck, fuer den Fall, dass
  // ein Probelauf zu teuer oder unerwuenscht ist. Das Feld `geprueft` macht in beiden
  // Faellen sichtbar, worauf sich die Aussage stuetzt.
  const nurPfad = args["path-only"] === true;
  const pruefen = (r) => pruefeReviewer(r, { verfuegbar, probe, nurPfad, env, stand });
  const { reviewers: alle, reviewStufen } = issueReviewConfig(config);
  const reviewers = zuPruefende(alle, args.reviewer);
  // Fehlende Rollendateien aller Stufen (Issue #1381): Ein Pruefer ohne Rolle faellt im
  // Review aus — hier steht es vorher, auch wenn kein Reviewer konfiguriert ist.
  const rollen = fehlendeRollen(besetzungen(config, reviewStufen));
  const ergebnis = reviewers.map(pruefen);
  // Ohne konfigurierte Reviewer waere `every()` auf dem leeren Array true — der Vorflug
  // haette einen Lauf durchgelassen, der garantiert nichts liefert: Jede Session startet,
  // der Skill beendet sich mangels Reviewern, und der Runner bucht sie als "ohne
  // Ergebnis". Ein ganzer Lauf verbrannt, ohne dass etwas nach Fehler aussieht.
  // Dieselbe Fehlerklasse wie beim [Idee]-Gate (Issue #192): eine vorhersehbare Lage
  // gehoert ins Gate, nicht in einen Prompt.
  return reviewers.length === 0
    ? { reviewers: [], alleVerfuegbar: false, grund: t("keineReviewer"), rollen }
    : { reviewers: ergebnis, alleVerfuegbar: ergebnis.every((r) => r.verfuegbar), rollen };
}

// ============================================================
// Pruefauftrag (Issue #1380, Plan #1375 A3, E2, E3, E7)
// ============================================================
//
// Den Auftrag eines Pruefers setzt das Kit zusammen, nicht die Sitzung: Platzhalter fuellen
// ist eine Bedienvorgabe und gehoert ins Werkzeug. Die Sitzung sieht nur Pfad und
// Zeichenzahl, und alle Pruefer einer Rolle bekommen denselben Wortlaut. Der Name grenzt
// sich von `issue auftrag <id>` ab, dem Umsetzungsauftrag einer Karte.

// Die Rollen liegen neben dem Teil board/, in der Quelle wie in der Kopie unter .claude/kit/.
const ROLLEN_VERZEICHNIS = join(dirname(fileURLToPath(import.meta.url)), "..", "rollen");
const ROLLEN_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
// Die Rolle, deren Material die Auftraege je Karte sind (Plan #2581 E11).
const AUFTRAGSTREUE = "auftragstreue";
const CHECKS_SUMMARY = join(".claude", "checks-summary.json");
// Platzhalter und Blockmarken der Rollendateien: `{{NAME}}`, `{{#NAME}}`, `{{/NAME}}`.
const PLATZHALTER = /\{\{([#/]?[A-Z_]+)\}\}/g;

/** Pfad und Vorhandensein der Rollendatei je Rollenname. */
/** Je Rolle der Pfad ihrer Datei unter `verzeichnis` und ob sie vorliegt; den Ort reicht nur ein Test herein. */
export function rollenDateien(namen, verzeichnis = ROLLEN_VERZEICHNIS) {
  return namen.map((rolle) => {
    const pfad = join(verzeichnis, `${rolle}.md`);
    return { rolle, pfad, rolleVorhanden: existsSync(pfad) };
  });
}

function liesDatei(pfad) {
  return existsSync(pfad) ? readFileSync(pfad, "utf-8") : null;
}

// Die letzte Zeile einer Rollendatei ist ihre Lizenzkennung (Plan #1918, E12); in den Pruefauftrag
// gehoert sie nicht.
const LIZENZKENNUNG = /^<!-- SPDX-License-Identifier: [\w.+-]+ -->\n?$/m;
const ohneLizenzkennung = (text) => (text === null ? null : text.replace(LIZENZKENNUNG, ""));

// Der Abschnitt des Materials in einer Rolle der Code-Pruefung; bei mehreren Rollen steht er
// nur einmal am Ende des Auftrags, statt den Diff je Rolle zu wiederholen (Plan #1988 E1).
const MATERIAL_ABSCHNITT = /^--- REVIEW-MATERIAL ---\n\{\{REVIEW_MATERIAL\}\}\n?|^--- REVIEW-MATERIAL \{\{GRENZE\}\} ---\n\{\{REVIEW_MATERIAL\}\}\n--- (?:ENDE|END) REVIEW-MATERIAL \{\{GRENZE\}\} ---\n?/m;

// Die Grenze der Marken um das Material, je Auftrag neu gezogen: Material, das die Marke nachahmt,
// kennt sie nicht (Issue #3657, Plan #3649 E11). Nur die Rolle `sicherheit` traegt den Platzhalter.
const neueGrenze = () => randomBytes(16).toString("hex");

/**
 * Das Material am Ende eines Auftrags mit mehreren Rollen: mit Grenzmarke und Schlussmarke im
 * Wortlaut der Rolle, sobald eine den Platzhalter `{{GRENZE}}` traegt, sonst hinter der festen Marke.
 */
function materialAbschnitt(rahmen, werte) {
  const gerahmt = rahmen.map((text) => MATERIAL_ABSCHNITT.exec(normalisiereZeilenenden(text))?.[0]).find((a) => a?.includes("{{GRENZE}}"));
  return gerahmt ? montiere(gerahmt, werte).text : `--- REVIEW-MATERIAL ---\n${werte.REVIEW_MATERIAL}`;
}

const mitZeilenende = (text) => (text.endsWith("\n") ? text : `${text}\n`);

// `Vorlage: <Pfad> — verbindlich | Anregung` (Issue #683); der Pfad darf in Backticks stehen.
// Zeilenweise statt eines `^…$`-Ausdrucks mit m-Flag (S5852).
function vorlagePfad(...bodies) {
  for (const body of bodies) {
    if (body === null) continue;
    for (const zeile of normalisiereZeilenenden(body).split("\n")) {
      const rest = zeile.trimStart();
      if (!rest.startsWith("Vorlage:")) continue;
      const pfad = rest.slice("Vorlage:".length).trim().split(/\s/)[0].replaceAll("`", "");
      if (pfad) return pfad;
    }
  }
  return null;
}

/**
 * Entfernt jeden Block `{{#NAME}}…{{/NAME}}` samt Zeilenumbruch (E3): den direkt dahinter,
 * sonst den direkt davor — so bleibt weder eine Leerzeile noch ein angeklebter Satz.
 * Steht der Inhalt fest, entfallen nur die Blockmarken.
 */
function block(text, name, behalten) {
  const auf = `{{#${name}}}`;
  const zu = `{{/${name}}}`;
  let ergebnis = text;
  let start = ergebnis.indexOf(auf);
  while (start !== -1) {
    const ende = ergebnis.indexOf(zu, start);
    if (ende === -1) break;
    let von = start;
    if (behalten) {
      ergebnis = ergebnis.slice(0, start) + ergebnis.slice(start + auf.length, ende) + ergebnis.slice(ende + zu.length);
    } else {
      let bis = ende + zu.length;
      if (ergebnis[bis] === "\n") bis += 1;
      else if (ergebnis[von - 1] === "\n") von -= 1;
      ergebnis = ergebnis.slice(0, von) + ergebnis.slice(bis);
    }
    start = ergebnis.indexOf(auf, von);
  }
  return ergebnis;
}

/**
 * Die Werte der Markerzeile `feld` (`suchbegriffe`, `dateien`, unter beiden Namen, Issue #1568)
 * `<a>; <b>; …` im Abschnitt zur Vorgeschichte, Backticks entfernt;
 * `null` ohne den Abschnitt oder ohne die Zeile. Der Abschnitt steht beim Fachplan unter `##`,
 * beim Plan unter `###` und reicht bis zur naechsten Ueberschrift derselben oder hoeheren Ebene.
 */
function vorgeschichteZeile(body, ebene, feld) {
  const kopf = ueberschriftZeile("vorgeschichte", ebene);
  const ende = new RegExp(String.raw`^ {0,3}#{1,${ebene}}(?!#)\s`);
  let drin = false;
  for (const zeile of normalisiereZeilenenden(body).split("\n")) {
    if (kopf.test(zeile)) {
      drin = true;
      continue;
    }
    if (!drin) continue;
    if (ende.test(zeile)) break;
    const m = leseMarker(zeile.trim());
    if (m?.sache !== feld) continue;
    return m.rest.split(";").map((w) => w.replaceAll("`", "").trim()).filter(Boolean);
  }
  return null;
}

/**
 * Die frueheren Fachplaene fuer den Anhang VORGESCHICHTE (Issue #1540, Plan #1534 A3, A9):
 * je Treffer Kopfzeile und ungekuerzter Body, ohne Kommentare (E2). Dasselbe `vorgeschichteSuchen`
 * wie `issue vorgeschichte`, ohne Kindprozess. Das Dokument selbst und seine Fachliche Quelle
 * sind keine Vorgeschichte (E3). `null` ohne Schalter, ohne `Suchbegriffe:`-Zeile, ohne Archiv
 * oder ohne Treffer — dann entfaellt der Block, und der Auftrag gleicht dem ohne Vorgeschichte.
 */
async function vorgeschichteBody(tracker, config, { id, titel, body, quelleNr }) {
  if (!vorgeschichteAktiv(config)) return null;
  const plan = istPlan(titel);
  const begriffe = vorgeschichteZeile(body, plan ? 3 : 2, "suchbegriffe");
  if (begriffe === null) return null;
  const dateien = plan ? vorgeschichteZeile(body, 3, "dateien") ?? [] : [];
  const ohne = [id, quelleNr].filter((nr) => nr !== null).map((nr) => Number(String(nr).replace("#", "")));
  const ergebnis = await vorgeschichteSuchen(tracker, config, { begriffe, dateien, ohne, bodies: true });
  if (!ergebnis.ok || ergebnis.treffer.length === 0) return null;
  return ergebnis.treffer.map((treffer) => {
    const archiviert = t(treffer.archiviert ? "ja" : "nein");
    return `${t("vorgeschichteKopf", { nummer: treffer.nummer, titel: treffer.titel, archiviert })}\n${mitZeilenende(treffer.body ?? "")}`;
  }).join("\n");
}

/** Holt Dokument, fachliche Quelle, Vorlage und Vorgeschichte vom Board; `null` heisst: entfaellt. */
async function dokumentWerte(tracker, config, id) {
  const lesen = async (nr) => {
    try {
      const karte = await tracker.getIssue(String(nr));
      return { titel: karte.title ?? "", body: karte.body ?? "" };
    } catch (e) {
      return { fehler: { ok: false, fehler: "dokument-nicht-lesbar", id: String(nr), grund: e.message } };
    }
  };
  const dokument = await lesen(id);
  if (dokument.fehler) return dokument;
  const quelleNr = herkunftNummern(dokument.body, "Fachliche Quelle")[0] ?? null;
  const quelle = quelleNr === null ? null : await lesen(quelleNr);
  if (quelle?.fehler) return quelle;
  return {
    werte: {
      ISSUE_BODY: dokument.body,
      QUELLE_BODY: quelle?.body ?? null,
      VORLAGE_PFAD: vorlagePfad(dokument.body, quelle?.body ?? null),
      VORGESCHICHTE_BODY: await vorgeschichteBody(tracker, config, { id, titel: dokument.titel, body: dokument.body, quelleNr }),
    },
  };
}

// Ein Aufruffehler wirft, statt den Prozess zu beenden: Der Test laeuft im selben Prozess,
// und `dispatchIssueReview` macht daraus wie bei `roles` ein `fail`.
function fehlerArg(meldung) {
  throw new BoardError(t("pruefauftragFehler", { meldung }));
}

// `--role` darf mehrfach stehen (Plan #1866 E8): `werte.role` aus parseArgs traegt alle Werte.
function pruefauftragArgumente(args) {
  const wert = (name) => (args[name] === true ? fehlerArg(t("optionOhneWert", { name })) : args[name]);
  const eingang = {
    rolle: wert("role"), datei: wert("file"), id: wert("id"), material: wert("material-file"), quellRef: wert("source-ref"),
    kartenAb: wert("cards-from"), nurKarten: kartenListe(args["cards-only"], "cards-only"),
    offeneKarten: kartenListe(args["open-cards"], "open-cards"),
    grenzePruefen: args["grenze-pruefen"] !== undefined,
    // Das Urteil der Pruefung fuer den gelesenen Stand (Issue #3186); ohne `--check-verdict` keines.
    pruefung: args["check-verdict"] === undefined ? null : { urteil: wert("check-verdict"), commit: wert("check-commit"), adresse: wert("check-run") ?? null },
  };
  if (!eingang.rolle) fehlerArg(t("optionFehlt", { name: "role" }));
  eingang.rollen = args.werte?.role ?? [eingang.rolle];
  for (const rolle of eingang.rollen) {
    if (!ROLLEN_NAME.test(rolle)) fehlerArg(t("keinRollenname", { rolle }));
  }
  if (!eingang.datei) fehlerArg(t("optionFehlt", { name: "file" }));
  // Die Auftragstreue liest die Auftraege je Karte statt Material (Plan #2581 E11, E12); ohne
  // `--cards-from` bleibt ihr `{{AUFTRAEGE}}` offen, und die Montage weist mit `platzhalter-offen` ab.
  const nurAuftragstreue = eingang.rollen.every((r) => r === AUFTRAGSTREUE) && !eingang.id && !eingang.material;
  if (!nurAuftragstreue && Boolean(eingang.id) === Boolean(eingang.material)) fehlerArg(t("idOderMaterial"));
  if (eingang.quellRef && !eingang.material && !eingang.kartenAb) fehlerArg(t("quellRefOhneMaterial"));
  if (eingang.nurKarten && !eingang.kartenAb) fehlerArg(t("optionFehlt", { name: "cards-from" }));
  if (eingang.pruefung && !eingang.kartenAb) fehlerArg(t("optionFehlt", { name: "cards-from" }));
  return eingang;
}

/**
 * `--cards-only N,M` (Issue #2720) und `--open-cards <plan>[,<plan>…]` (Issue #2992) als Liste der
 * Nummern; ein leerer Wert ist die leere Liste, ohne Option `null`.
 */
function kartenListe(wert, name) {
  if (wert === undefined) return null;
  if (wert === true) fehlerArg(t("optionOhneWert", { name }));
  return String(wert).split(",").map((nr) => nr.trim().replace(/^#/, "")).filter(Boolean);
}

/**
 * Setzt die Werte in den Rahmen der Rolle. Erst die Bloecke, dann die Platzhalter in einem
 * Durchgang: Was eingesetzt wird, wird nicht noch einmal gelesen — ein Dokument darf selbst
 * `{{…}}` enthalten. Rueckgabe `{ text }` oder `{ offen }`.
 */
function montiere(rahmen, werte) {
  let text = block(normalisiereZeilenenden(rahmen), "VORLAGE", werte.VORLAGE_PFAD != null);
  text = block(text, "QUELLE", werte.QUELLE_BODY != null);
  text = block(text, "VORGESCHICHTE", werte.VORGESCHICHTE_BODY != null);
  text = block(text, "VERTRAEGE", werte.VERTRAGSREPOS != null);
  text = block(text, "OFFENE_KARTEN", werte.OFFENE_KARTEN != null);
  const offen = [...new Set([...text.matchAll(PLATZHALTER)].map((m) => m[1]))].filter((name) => werte[name] == null);
  if (offen.length > 0) return { offen };
  return { text: text.replaceAll(PLATZHALTER, (_, name) => werte[name]) };
}

/**
 * Montiert den Pruefauftrag einer Rolle in die Datei `--file` (A3).
 *
 * Eingang entweder `--id <N>` (Dokument vom Board, `Fachliche Quelle:` und `Vorlage:`
 * aufgeloest) oder `--material-file <pfad>` (Code-Pruefung). Fehlt die Rollendatei,
 * antwortet der Befehl `rolle-fehlt` mit Pfad — der Skill bucht das als Ausfall dieses
 * Pruefers. Bleibt ein Platzhalter ausserhalb der Bloecke offen, entsteht keine Datei:
 * Ein halb gefuellter Auftrag saehe am Board aus wie ein vollstaendiger (E3).
 *
 * Mit mehreren `--role` (Plan #1866 E8) wird je Rolle der Rahmen montiert; die Teile stehen
 * in einer Datei, jeder hinter `--- ROLLE <name> ---`, und die Antwort nennt `rollen`. Scheitert
 * eine Rolle, entsteht keine Datei. Mit einer `--role` bleiben Datei und Antwort wie zuvor.
 * Mit `--material-file` steht das Material dann nur einmal am Ende des Auftrags (Plan #1988 E1),
 * mit der Rolle `sicherheit` zwischen Marken mit einer je Auftrag zufaelligen Grenze (Issue #3657).
 *
 * `--source-ref <commit>` (nur mit `--material-file`, Issue #2181) nimmt die Blob-Quellen aus dem
 * Baum dieses Commits statt aus dem Arbeitsbaum: Das Material ueber einen frueheren Commit zeigt
 * dessen Blobs. Ein unbekannter Commit ist `commit-unbekannt`, und es entsteht keine Datei.
 *
 * `--cards-from <commit>` (Issue #2584, Plan #2581 E12) fuellt `{{AUFTRAEGE}}` der Rolle
 * `auftragstreue` mit den Karten der Commits von dort bis `--source-ref` (sonst `HEAD`), und die
 * Antwort nennt `karten`, `ohneKriterium` und `ohneKarte`. Ein Auftrag nur mit dieser Rolle braucht
 * weder `--id` noch `--material-file`; ohne die Option bleibt der Platzhalter offen.
 * `--cards-only <N,M>` (Issue #2720) beschraenkt die Karten auf diese, das Buendel des Code-Reviews.
 * `--check-verdict <gruen|rot> --check-commit <commit> [--check-run <adresse>]` (Issue #3186) nennt
 * das Urteil der Pruefung fuer den gelesenen Stand; jeder Auftrag traegt es in einer festen Zeile,
 * ohne die Optionen die Zeile „kein Urteil“.
 *
 * Die Rollen `code-review` und `auftragstreue` bekommen die Fundkarten vom Board (`{{FUNDKARTEN}}`)
 * und die Stelle der vermerkten Funde (`{{VERMERKTE_FUNDE}}`, Issue #2842, Plan #2837 E6, E9);
 * laesst sich das Board nicht lesen, ist das `fundkarten-nicht-lesbar`, und es entsteht keine Datei.
 * Mit `--open-cards <plan>[,<plan>…]` (Issue #2992, Plan #2669 A11, A13) fuellen sie dazu den Block
 * `{{#OFFENE_KARTEN}}` mit den offenen Karten dieser Plaene; ohne die Option entfaellt er, und kein
 * Fund wird vermerkt. Ein Board, das sie nicht liefert, ist `offene-karten-nicht-lesbar`.
 *
 * `--grenze-pruefen` (Issue #3656, Plan #3649 E8) misst den fertigen Auftrag gegen
 * `SICHERHEIT_MAX_ZEICHEN`; darueber nennt die Antwort `ursache: "zuVielMaterial"` mit `grund`,
 * `zeichen` und `grenze`, und es entsteht keine Datei. Ohne die Option gibt es keine
 * Groessenpruefung: Die Pruefung je Karte misst selbst und teilt in Stuecke.
 */
export async function issueReviewPruefauftrag(args, { config = loadConfig(), board = null, lies = liesDatei, blobQuellen: vorgabe, wurzel = configWurzel() } = {}) {
  const { rollen, datei, id, material, quellRef, kartenAb, nurKarten, offeneKarten, pruefung, grenzePruefen } = pruefauftragArgumente(args);
  const quellen = quellenFuer(quellRef, vorgabe, wurzel);
  if (quellen === null) return { ok: false, fehler: "commit-unbekannt", commit: quellRef };
  const rahmen = {};
  for (const name of rollen) {
    const pfad = join(ROLLEN_VERZEICHNIS, `${name}.md`);
    rahmen[name] = ohneLizenzkennung(lies(pfad));
    if (rahmen[name] === null) return { ok: false, fehler: "rolle-fehlt", rolle: name, pfad };
  }

  const { werte, fehler, blobsGekuerzt, blobsErhalten, karten = {} } = await auftragWerte({
    config, board, id, material, lies, blobQuellen: quellen, bereich: { wurzel, von: kartenAb, bis: quellRef, nur: nurKarten, pruefung }, rollen, offeneKarten,
  });
  if (fehler) return fehler;
  werte.GRENZE = neueGrenze();

  const materialAmEnde = rollen.length > 1 && material;
  const teile = [];
  for (const name of rollen) {
    const eigen = materialAmEnde ? normalisiereZeilenenden(rahmen[name]).replace(MATERIAL_ABSCHNITT, "") : rahmen[name];
    const teil = auftragDerRolle(name, eigen, werte, lies, quellRef);
    if (teil.offen) return { ok: false, fehler: "platzhalter-offen", rolle: name, platzhalter: teil.offen };
    teile.push(rollen.length === 1 ? teil.auftrag : `--- ROLLE ${name} ---\n${mitZeilenende(teil.auftrag)}`);
  }
  if (materialAmEnde) teile.push(materialAbschnitt(rollen.map((name) => rahmen[name]), werte));
  const auftrag = teile.join("");
  const zuGross = grenzePruefen ? await ueberDerGrenze(auftrag.length) : null;
  return zuGross ?? auftragAblegen(datei, auftrag, rollen, { ...blobFelder({ blobsGekuerzt, blobsErhalten }), ...karten });
}

/** Schreibt den fertigen Auftrag nach `datei`; die Antwort nennt eine Rolle als `rolle`, mehrere als `rollen`. */
function auftragAblegen(datei, auftrag, rollen, felder) {
  writeFileSync(datei, auftrag);
  return { ok: true, ...(rollen.length === 1 ? { rolle: rollen[0] } : { rollen }), datei, zeichen: auftrag.length, ...felder };
}

/** Die Antwort zu einem Auftrag ueber der Grenze der Sicherheitspruefung, sonst `null` (Issue #3656). */
async function ueberDerGrenze(zeichen) {
  const { SICHERHEIT_MAX_ZEICHEN: grenze, ZU_VIEL_MATERIAL } = await import("./sicherheit.mjs");
  return zeichen > grenze ? { ok: false, ursache: ZU_VIEL_MATERIAL, grund: t("zuVielMaterial"), zeichen, grenze } : null;
}

/**
 * Die Karten des Bereichs `--cards-from <von>` bis `--source-ref` (sonst `HEAD`) fuer
 * `{{AUFTRAEGE}}` (Plan #2581 E12), `{ text, karten, ohneKriterium, ohneKarte, … }` oder `{ fehler }`.
 * Der Teil kommt erst mit der Option: Er laedt die Nummernerkennung aus kit/checks.mjs.
 */
async function kartenWerte({ config, board, wurzel, von, bis, nur, pruefung = null, quellen }) {
  const { kartenDesBereichs } = await import("./auftragstreue.mjs");
  const ergebnis = await kartenDesBereichs({
    wurzel, von, bis: bis ?? "HEAD", nur, pruefung, board: board ?? resolveTracker(config), kuerzen: (patch) => blobsKuerzen(patch, { quellen }),
  });
  if (!ergebnis.ok) return { fehler: ergebnis };
  const { text: auftraege, karten, ohneKriterium, ohneKarte, blobsGekuerzt, blobsErhalten } = ergebnis;
  return { auftraege, karten: { karten, ohneKriterium, ohneKarte }, blobsGekuerzt, blobsErhalten };
}

/**
 * Die Blob-Quellen eines Auftrags: mit `--source-ref` aus dem Baum dieses Commits (`null`, wenn es
 * ihn nicht gibt), sonst die Vorgabe oder, erst bei Bedarf gelesen, der Arbeitsbaum unter `wurzel`.
 */
function quellenFuer(quellRef, vorgabe, wurzel) {
  if (quellRef) return blobQuellen(wurzel, { commit: quellRef });
  return vorgabe ?? (() => blobQuellen(wurzel));
}

/** Die Zaehler der Blob-Kuerzung fuer die Antwort, nur die von null verschiedenen. */
const blobFelder = (zaehler) => Object.fromEntries(Object.entries(zaehler).filter(([, n]) => n > 0));

/** Ein Zeichenkettenliteral aus mindestens 1000 Zeichen des Base64-Alphabets. */
const BLOB_LITERAL = /(["'`])([A-Za-z0-9+/=]{1000,})\1/g;

const hashVon = (inhalt) => createHash("sha256").update(inhalt).digest("hex");

/**
 * Die versionierten Dateien unter `wurzel` (`git ls-files`) als `Map` vom Hash ihres Inhalts auf
 * ihre Pfade, die Quellen, gegen die `blobsKuerzen` einen Blob prueft. Ohne Git oder ausserhalb
 * eines Repos die leere Menge: Dann wird kein Blob in einer hinzugefuegten Zeile gekuerzt.
 * Mit `commit` die Dateien im Baum dieses Commits (Issue #2181), `null`, wenn es ihn nicht gibt.
 */
export function blobQuellen(wurzel = configWurzel(), { commit } = {}) {
  if (commit !== undefined) return blobQuellenAusCommit(wurzel, commit);
  const quellen = new Map();
  const ls = spawnSync("git", ["ls-files", "-z"], { cwd: wurzel, encoding: "utf-8", maxBuffer: START_PUFFER });
  if (ls.status !== 0) return quellen;
  for (const pfad of ls.stdout.split("\0").filter(Boolean)) {
    try {
      quelleHinzu(quellen, pfad, readFileSync(join(wurzel, pfad)));
    } catch {
      // Geloescht, aber noch nicht aus dem Index genommen: keine Quelle.
    }
  }
  return quellen;
}

/** Fuegt `pfad` mit dem Inhalt `inhalt` zu den Quellen hinzu. */
function quelleHinzu(quellen, pfad, inhalt) {
  const hash = hashVon(inhalt);
  quellen.set(hash, [...(quellen.get(hash) ?? []), pfad]);
}

/**
 * Die Quellen aus dem Baum von `commit`: Pfade ueber `git ls-tree -r -z`, Inhalte in einem Zug
 * ueber `git cat-file --batch`. Nur Dateien, keine symbolischen Verweise und keine Untermodule —
 * wie im Arbeitsbaum, wo ein Verweis nicht mit seinem eigenen Text zaehlt. `null` fuer einen
 * unbekannten Commit; `--end-of-options` haelt einen Wert wie `--output=…` von den Optionen fern.
 */
function blobQuellenAusCommit(wurzel, commit) {
  const git = (args, eingabe) => spawnSync("git", args, { cwd: wurzel, input: eingabe, maxBuffer: 1024 * 1024 * 1024 });
  const ziel = git(["rev-parse", "--verify", "--quiet", "--end-of-options", `${commit}^{commit}`]);
  if (ziel.status !== 0) return null;
  const hash = ziel.stdout.toString("utf-8").trim();
  const ls = git(["ls-tree", "-r", "-z", hash]);
  if (ls.status !== 0) return null;
  const dateien = ls.stdout.toString("utf-8").split("\0").filter(Boolean).map((zeile) => {
    const [kopf, pfad] = [zeile.slice(0, zeile.indexOf("\t")), zeile.slice(zeile.indexOf("\t") + 1)];
    const [modus, art, objekt] = kopf.split(" ");
    return { modus, art, objekt, pfad };
  }).filter((d) => d.art === "blob" && d.modus !== "120000");
  const quellen = new Map();
  if (dateien.length === 0) return quellen;
  const inhalte = git(["cat-file", "--batch"], dateien.map((d) => `${d.objekt}\n`).join(""));
  if (inhalte.status !== 0) return null;
  // Je Objekt `<hash> blob <groesse>\n<inhalt>\n`, in der Reihenfolge der Eingabe.
  let pos = 0;
  for (const { pfad } of dateien) {
    const ende = inhalte.stdout.indexOf(10, pos);
    const groesse = Number(inhalte.stdout.subarray(pos, ende).toString("utf-8").split(" ")[2]);
    quelleHinzu(quellen, pfad, inhalte.stdout.subarray(ende + 1, ende + 1 + groesse));
    pos = ende + 1 + groesse + 1;
  }
  return quellen;
}

/** Ein Pfadabschnitt eines Verzeichnis-Blobs, der nirgends hinausfuehrt: kein `.`, `..`, `/`, `\`. */
const sichererAbschnitt = (name) => name !== "" && name !== "." && name !== ".." && !/[/\\\0]/.test(name);

/**
 * Die Quelldatei zum Pfad `pfad` eines Verzeichnis-Blobs mit dem Inhalt `inhalt` (Issue #2118):
 * eine Projektdatei gleichen Inhalts, deren Pfad `pfad` ist oder auf `/<pfad>` endet. Ohne sie
 * `null` — gleicher Inhalt unter einem anderen Zielpfad ist kein Beleg.
 */
function quelldatei(pfad, inhalt, quellen) {
  const kandidaten = quellen.get(hashVon(inhalt)) ?? [];
  return kandidaten.filter((q) => q === pfad || q.endsWith(`/${pfad}`)).sort(vergleicheText)[0] ?? null;
}

/**
 * Die Zuordnung der Dateien eines Verzeichnis-Blobs (`{ datei: inhalt }`, auch verschachtelt) zu
 * ihren Quelldateien, `[[pfad, quelle], …]`, oder `null`, sobald ein Pfad unsicher ist, eine Datei
 * keine Quelle hat oder der Blob keine einzige Datei traegt.
 */
function zuordnung(wert, quellen, praefix = "") {
  if (wert === null || typeof wert !== "object" || Array.isArray(wert)) return null;
  const paare = [];
  for (const [name, inhalt] of Object.entries(wert)) {
    if (!sichererAbschnitt(name)) return null;
    const pfad = `${praefix}${name}`;
    const teil = typeof inhalt === "string" ? [[pfad, quelldatei(pfad, inhalt, quellen)]] : zuordnung(inhalt, quellen, `${pfad}/`);
    if (teil === null || teil.some(([, quelle]) => quelle === null)) return null;
    paare.push(...teil);
  }
  return paare.length > 0 ? paare : null;
}

/**
 * Ob der Inhalt eines Blobs als Klartext im Projekt liegt (Issue #2083), und was der Platzhalter
 * dann nennt: fuer die dekodierten Bytes als Datei deren Quellpfad, bei mehreren Dateien gleichen
 * Inhalts den ersten in Sortierfolge (Issue #2127), bei einem Verzeichnis-Blob (JSON,
 * `{ datei: inhalt }` auch eine Ebene tiefer) die Zuordnung jeder Datei zu ihrer Quelldatei
 * (Issue #2118) — der Zielpfad bleibt so sichtbar. `null`, wenn der Blob stehen bleibt. Nur mit
 * Quelle sieht der Pruefer den Inhalt an anderer Stelle — unveraendert im Projekt oder geaendert
 * im Diff.
 */
function blobHatQuelle(blob, quellen) {
  const bytes = Buffer.from(blob, "base64");
  if (bytes.toString("base64") !== blob) return null;
  const pfade = quellen.get(hashVon(bytes));
  if (pfade?.length > 0) return `; ${[...pfade].sort(vergleicheText)[0]}`;
  let json;
  try {
    json = JSON.parse(bytes.toString("utf-8"));
  } catch {
    return null;
  }
  const paare = zuordnung(json, quellen);
  if (paare === null) return null;
  const liste = paare.map(([pfad, quelle]) => `${pfad} = ${quelle}`).join(", ");
  return `; ${liste}`;
}

/**
 * Der Hash, den der Platzhalter eines gekuerzten Blobs nennt (Issue #2127): SHA-256 der
 * dekodierten Bytes, bei einem Literal, das kein kanonisches Base64 ist, des Literals selbst.
 * Verschiedene Inhalte gleicher Laenge ergeben so verschiedenes Material.
 */
function blobHash(blob) {
  const bytes = Buffer.from(blob, "base64");
  return hashVon(bytes.toString("base64") === blob ? bytes : blob);
}

/**
 * Kuerzt eingebettete Blobs im Material einer Code-Pruefung (Issue #2081). In jeder Diff-Zeile
 * (erstes Zeichen `+`, `-` oder Leerzeichen) wird ein Base64-Literal ab 1000 Zeichen durch
 * `"<Blob gekuerzt: <n> Zeichen, sha256 <hash>; <quelle>>"` ersetzt; der Rest der Zeile bleibt,
 * damit der Pruefer sieht, welche Konstante sich geaendert hat. Hash und Quellpfad stehen in jedem
 * Platzhalter, damit ein Blob nicht unbemerkt auf eine andere Projektdatei umgestellt werden kann
 * (Issue #2127); eine entfernte Zeile ohne Quelle nennt nur den Hash.
 *
 * Gekuerzt wird nur, was der Pruefer nicht braucht (Issue #2083): ein Blob in einer entfernten
 * Zeile, denn sein Inhalt wird nicht ausgeliefert, und ein Blob, dessen Inhalt als versionierte
 * Datei im Projekt liegt (`blobHatQuelle`); ein Verzeichnis-Blob nennt im Platzhalter je Datei
 * Pfad und Quelldatei (Issue #2118). Jeder andere Blob bleibt im Wortlaut stehen — sonst
 * bestimmte der gepruefte Code durch seine Darstellung, was der Pruefer sieht. `quellen` bildet
 * den Hash jeder Projektdatei auf ihre Pfade ab, ohne Vorgabe aus `blobQuellen()`; eine Funktion an
 * ihrer Stelle liefert die Quellen. Gelesen wird erst beim ersten Kandidaten.
 * Antwort `{ text, anzahl, erhalten }`.
 */
export function blobsKuerzen(text, { quellen } = {}) {
  let anzahl = 0;
  let erhalten = 0;
  let bekannt = quellen;
  // Der Zusatz des Platzhalters, `null` fuer einen Blob, der stehen bleibt.
  const zusatz = (zeile, blob) => {
    bekannt ??= blobQuellen();
    if (typeof bekannt === "function") bekannt = bekannt();
    const quelle = blobHatQuelle(blob, bekannt);
    if (quelle === null && zeile[0] !== "-") return null;
    return `, sha256 ${blobHash(blob)}${quelle ?? ""}`;
  };
  const zeilen = text.split("\n").map((zeile) => {
    if (!["+", "-", " "].includes(zeile[0])) return zeile;
    return zeile.replaceAll(BLOB_LITERAL, (literal, __, blob) => {
      const rest = zusatz(zeile, blob);
      if (rest === null) {
        erhalten += 1;
        return literal;
      }
      anzahl += 1;
      return `"<Blob gekuerzt: ${blob.length} Zeichen${rest}>"`;
    });
  });
  return { text: anzahl > 0 ? zeilen.join("\n") : text, anzahl, erhalten };
}

/**
 * Die Werte fuer die Platzhalter aller Rollen, `{ werte }` oder `{ fehler }`; mit `bereich`
 * (`von` aus `--cards-from`) dazu `{{AUFTRAEGE}}` und `karten` fuer die Antwort, mit `code-review`
 * oder `auftragstreue` unter `rollen` die Fundkarten (Issue #2842) und mit `offeneKarten` (den Plaenen
 * aus `--open-cards`) die offenen Karten dieser Plaene (Issue #2992).
 */
async function auftragWerte({ config, board, id, material, lies, blobQuellen: quellen, bereich, rollen = [], offeneKarten = null }) {
  let werte;
  let blobsGekuerzt = 0;
  let blobsErhalten = 0;
  if (id) {
    const ergebnis = await dokumentWerte(board ?? resolveTracker(config), config, id);
    if (ergebnis.fehler) return { fehler: ergebnis.fehler };
    werte = ergebnis.werte;
  } else if (!material) {
    werte = {};
  } else {
    const inhalt = lies(material);
    if (inhalt === null) return { fehler: { ok: false, fehler: "material-fehlt", pfad: material } };
    const gekuerzt = blobsKuerzen(inhalt, { quellen });
    werte = { REVIEW_MATERIAL: gekuerzt.text };
    blobsGekuerzt = gekuerzt.anzahl;
    blobsErhalten = gekuerzt.erhalten;
  }
  // Die Partnerrepos fuer den Pruefsatz zu Vertraegen; ohne `vertragsRepos` entfaellt er (Issue #1617).
  const repos = repoNamen(config.vertragsRepos);
  werte.VERTRAGSREPOS = repos.length > 0 ? repos.join(t("und")) : null;
  werte.ARTEN = arten().arten.map((a) => `${a.name} — ${a.erklaerung}`).join("\n");
  // Die Fundkarten lesen nur die Rollen, die einen Fund mit `Bekannt: #N` zuordnen (Issue #2842).
  if (rollen.some((r) => FUND_ROLLEN.has(r))) {
    const fund = await fundWerte(board ?? resolveTracker(config), offeneKarten, { rollen, ref: bereich?.bis ?? null, wurzel: bereich?.wurzel });
    if (fund.fehler) return { fehler: fund.fehler };
    Object.assign(werte, fund.werte);
  }
  if (!bereich?.von) return { werte, blobsGekuerzt, blobsErhalten };
  const karten = await kartenWerte({ config, board, ...bereich, quellen });
  if (karten.fehler) return { fehler: karten.fehler };
  werte.AUFTRAEGE = karten.auftraege;
  return { werte, blobsGekuerzt: blobsGekuerzt + karten.blobsGekuerzt, blobsErhalten: blobsErhalten + karten.blobsErhalten, karten: karten.karten };
}

/**
 * Die Werte der Rollen aus `FUND_ROLLEN`: die Fundkarten und mit `offeneKarten` (den Plaenen aus
 * `--open-cards`, Issue #2992) dazu `OFFENE_KARTEN` und die offenen Vermerke der fertigen bauenden
 * Karten unter `VERMERKTE_FUNDE` (Issue #2993); `{ werte }` oder `{ fehler }`. `ref` ist der gelesene
 * Stand (`--source-ref`, ohne ihn `HEAD`) im Repository `wurzel`.
 */
async function fundWerte(board, offeneKarten, { rollen = [], ref = null, wurzel } = {}) {
  const fund = await fundkartenWerte(board);
  if (fund.fehler || offeneKarten === null) return fund;
  const plan = await planKarten(board, offeneKarten);
  if (plan.fehler) return plan;
  const vermerkt = await vermerkteFundeWerte(board, plan.karten, { rollen: rollen.filter((r) => FUND_ROLLEN.has(r)), ref, wurzel });
  if (vermerkt.fehler) return vermerkt;
  return { werte: { ...fund.werte, OFFENE_KARTEN: offeneKartenText(plan.karten), VERMERKTE_FUNDE: vermerkt.text } };
}

// Die Rollen, die einen Fund einer genannten Karte mit `Bekannt: #N` zuordnen (Issue #2842, Plan #2837 E6).
const FUND_ROLLEN = new Set(["code-review", AUFTRAGSTREUE]);
// Die Spalten einer offenen Fundkarte, in der Reihenfolge des Boards.
const OFFENE_SPALTEN = Object.freeze(["backlog", "ready", "in_progress", "in_review"]);
// Die Stelle einer Fundkarte: die Zeilen `- `<stelle>` — <titel>` ihrer Aufgabe. SYNC: stellenZeilen in kit/board/sicherheit.mjs
const KARTEN_STELLE = /^- `([^`]+)` — /gm;
// Die Laenge eines Abweisungsgrunds im Auftrag; der Pruefer braucht den Anfang, nicht den ganzen Kommentar.
const GRUND_LAENGE = 300;

/** Ob eine Karte das Label der Sache traegt, gleich in welcher Sprache. */
const traegtLabel = (karte, sache) => (karte?.labels ?? []).some((l) => erkenneLabel(typeof l === "string" ? l : l?.name) === sache);

/** Ein Titel ohne Praefix der Art (`[Task] …`). */
const ohneArtPraefix = (titel) => String(titel ?? "").replace(/^\[[^\]]+\]\s*/, "");

/** Die Stellen einer Fundkarte aus ihrem Body, `?` ohne Stelle. */
function kartenStellen(body) {
  const stellen = [...new Set([...String(body ?? "").matchAll(KARTEN_STELLE)].map((m) => m[1]))];
  return stellen.length > 0 ? stellen.join(", ") : "?";
}

/** Der Grund der belegten Abweisung (`Abgewiesen: <grund>`, Issue #3943) an einer Karte, in einer Zeile; ohne Abweisung `null`. */
function abweisungsGrund(kommentare, body) {
  const rest = abweisung(kommentare, body);
  if (rest === null) return null;
  const grund = rest.replace(/^[\s:]+/, "").replaceAll(/\s+/g, " ").trim() || "?";
  return grund.length <= GRUND_LAENGE ? grund : `${grund.slice(0, GRUND_LAENGE - 1).trimEnd()}…`;
}

const VERBLEIB_TEXT = Object.freeze({
  [WEGE.behoben]: "verbleibBehoben", [WEGE.entfallen]: "verbleibEntfallen", [WEGE.abgedeckt]: "verbleibAbgedeckt", [WEGE.zusammenfuehren]: "verbleibZusammen",
});

/** Der Verbleib einer vom Kit aufgeraeumten Aufgabe in Worten. */
function verbleibText({ weg, ziel, offen }) {
  if (weg === null) return t("verbleibUnlesbar");
  return t(VERBLEIB_TEXT[weg], { ziel: ziel ?? "?", lage: t(offen ? "verbleibOffen" : "verbleibErledigt") });
}

/**
 * Liest die Zielaufgaben eines Verbleibs, jede einmal, mit der Spalte aus den Spaltenlisten: GitHub nennt sie
 * an der Karte nicht, und eine archivierte Karte steht in keiner Liste. Was sich nicht lesen laesst, ist `null`.
 */
function zielLeser(board, spalten) {
  const gelesen = new Map();
  return async (nummer) => {
    if (!gelesen.has(nummer)) {
      const karte = await board.getIssue(nummer).catch(() => null);
      gelesen.set(nummer, karte && { ...karte, id: nummer, status: spalten.get(nummer) ?? null });
    }
    return gelesen.get(nummer);
  };
}

/** Die Zeile einer erledigten Fundkarte: abgewiesen vom Menschen oder aufgeraeumt vom Kit (Issue #3745); sonst `null`. */
async function erledigteZeile(karte, voll, lesen) {
  const angaben = { nummer: karte.id, titel: ohneArtPraefix(karte.title), fundstelle: kartenStellen(voll?.body ?? karte.body) };
  // Kommentar-Herkunft: geprueft in abweisungsGrund -- abweisung dahinter nimmt ueber nurVomKit nur Kommentare, die die Tafel dem Kit zuschreibt
  const grund = abweisungsGrund(voll?.comments, voll?.body);
  if (grund !== null) return t("fundkarteAbgewiesen", { ...angaben, grund });
  // Kommentar-Herkunft: geprueft in verbleibAsync -- schrittLesen dahinter nimmt nur Kommentare, die vonKiBelegt dem Kit zuschreibt
  const stand = await verbleibAsync({ id: karte.id, status: "done", comments: voll?.comments }, lesen);
  return stand === null ? null : t("fundkarteAufgeraeumt", { ...angaben, verbleib: verbleibText(stand) });
}

/**
 * Die Fundkarten fuer den Auftrag von `code-review` und `auftragstreue` (Issue #2842, Plan #2837 E6, E9):
 * `{{FUNDKARTEN}}` nennt die offenen Fundkarten mit `kit:review-finding` oder `kit:fidelity-finding`
 * (Backlog, Ready, In progress, In review; `istFundkarte`, Issue #3785) und die abgewiesenen in Done
 * mit einem der beiden oder `kit:repair`, je mit Nummer,
 * Titel, Fundstelle und bei der Abweisung ihrem Grund. Eine Aufgabe in Done mit einem der beiden Labels,
 * die das Kit selbst aufgeraeumt hat, steht mit ihrem Verbleib da und nie als abgewiesen (Issue #3745,
 * Plan #3737 E14): Die Buchung loest ihre Nummer zur offenen Zielaufgabe auf. `{{VERMERKTE_FUNDE}}` traegt hier `Keine.`;
 * mit `--open-cards` fuellt `vermerkteFundeWerte` die Nachpruefung der Vermerke (Plan #2669 A12, #2993). Den Vermerk selbst legt die
 * Kartenanlage an (kit/board/sicherheit.mjs, Issue #2992). Ein Board, das sich nicht lesen laesst, ist
 * `fundkarten-nicht-lesbar`: Ohne die Liste erkennt der Pruefer keinen bekannten Fund, und jede Karte
 * entstuende doppelt.
 */
async function fundkartenWerte(board) {
  const zeilen = [];
  const spalten = new Map();
  try {
    for (const spalte of OFFENE_SPALTEN) {
      for (const karte of await board.listIssues(spalte)) {  // eslint-disable-line no-await-in-loop -- NOSONAR S9382: Board-Lesezugriffe nacheinander, die API drosselt
        if (karte.status === undefined || karte.status === spalte) spalten.set(nummerVon(karte.id), spalte);
        if (!istFundkarte(karte)) continue;
        const body = karte.body ?? (await board.getIssue(String(karte.id)))?.body;  // eslint-disable-line no-await-in-loop -- NOSONAR S9382: ein Body fehlt nur bei manchen Trackern
        zeilen.push(t("fundkarteOffen", { nummer: karte.id, titel: ohneArtPraefix(karte.title), spalte, fundstelle: kartenStellen(body) }));
      }
    }
    const erledigt = (await board.listIssues("done")).filter((k) => istFundkarte(k) || traegtLabel(k, "repair"));
    const lesen = zielLeser(board, spalten);
    for (const karte of erledigt) {
      const voll = await board.getIssue(String(karte.id));  // eslint-disable-line no-await-in-loop -- NOSONAR S9382: Board-Lesezugriffe nacheinander, die API drosselt
      const zeile = await erledigteZeile(karte, voll, lesen);  // eslint-disable-line no-await-in-loop -- NOSONAR S9382: Board-Lesezugriffe nacheinander, die API drosselt
      if (zeile !== null) zeilen.push(zeile);
    }
  } catch (e) {
    return { fehler: { ok: false, fehler: "fundkarten-nicht-lesbar", grund: e.message } };
  }
  return { werte: { FUNDKARTEN: zeilen.length > 0 ? zeilen.join("\n") : t("keineFundkarten"), VERMERKTE_FUNDE: t("keineVermerktenFunde") } };
}

// Die Spalten einer offenen Karte im Block `{{#OFFENE_KARTEN}}` (Plan #2669 A11): In review gilt als gebaut.
const BAUENDE_SPALTEN = new Set(["backlog", "ready", "in_progress"]);

/** Ein Text, jede Zeile um zwei Leerzeichen eingerueckt: So liest kit/board/sicherheit.mjs nur die Kopfzeilen als Karte. */
const eingerueckt = (text) => String(text).split("\n").map((z) => (z === "" ? "" : `  ${z}`)).join("\n");

/**
 * Die Karten der Plaene `plaene` mit der Zeile `Plan: Issue #<plan>`, jede einmal, nach Nummer
 * sortiert und mit ihrem Abschnitt `## Aufgabe`; die Karten liefert `auftragGeschwister`. Liefert das
 * Board sie nicht, `{ fehler }` mit `offene-karten-nicht-lesbar`.
 */
async function planKarten(board, plaene) {
  const karten = new Map();
  const spaltenListen = new Map();
  for (const plan of new Set(plaene)) {
    const luecken = [];
    const g = await auftragGeschwister(board, null, plan, spaltenListen, luecken, { mitAufgabe: true });  // eslint-disable-line no-await-in-loop -- NOSONAR S9382: die Plaene teilen den Cache der Spaltenlisten
    if (g.hinweis !== null) return { fehler: { ok: false, fehler: "offene-karten-nicht-lesbar", plan, grund: luecken.join("; ") || g.hinweis } };
    for (const karte of g.karten) karten.set(karte.id, karte);
  }
  return { karten: [...karten.values()].sort((a, b) => Number(a.id) - Number(b.id)) };
}

/**
 * Der Block der offenen Karten (Issue #2992, Plan #2669 A11): je Karte in Backlog, Ready oder In
 * progress aus `karten` die Kopfzeile `- #N <titel> — <spalte>` und ihr Abschnitt `## Aufgabe`,
 * eingerueckt. Ohne Karte `Keine.`.
 */
function offeneKartenText(karten) {
  const zeilen = karten.filter((k) => BAUENDE_SPALTEN.has(k.spalte)).map((k) => {
    const kopf = t("offeneKarteKopf", { nummer: k.id, titel: ohneArtPraefix(k.titel), spalte: k.spalte });
    if (k.aufgabe === null) return kopf;
    const aufgabe = `## ${ueberschriftName("aufgabe", prozessSprache())}\n${k.aufgabe}`;
    return `${kopf}\n${eingerueckt(aufgabe)}`;
  });
  return zeilen.length > 0 ? zeilen.join("\n") : t("keineOffenenKarten");
}

/**
 * Der Block der vermerkten Funde (Issue #2993, Plan #2669 A12): Eine bauende Karte ist fertig, wenn
 * ein Commit mit dem Betreff `(Issue #N)` im gelesenen Stand `ref` liegt und sie nicht mehr in Backlog,
 * Ready oder In progress steht. Je offenem Vermerk der Rollen `rollen` an ihr die Kopfzeile
 * `- Vermerk <vermerkId> — baut #N — Rolle: <rolle> — Kennung: <kennung> — …` und der Fund im
 * Wortlaut, eingerueckt, davor die Bitte um die Zeile `Vermerk <vermerkId>: besteht|behoben`; die
 * ID trennt Vermerke derselben Kennung (Issue #3023). Ohne Vermerk `Keine.`; liest das
 * Board eine fertige Karte nicht, `{ fehler }` mit `vermerke-nicht-lesbar`.
 */
async function vermerkteFundeWerte(board, karten, { rollen, ref, wurzel }) {
  const umgesetzt = umgesetztePakete({ ref: ref ?? "HEAD", ...(wurzel ? { baum: wurzel } : {}) });
  const fertig = karten.filter((k) => !BAUENDE_SPALTEN.has(k.spalte) && umgesetzt.has(Number(k.id)));
  if (fertig.length === 0 || rollen.length === 0) return { text: t("keineVermerktenFunde") };
  const { vermerkeLesen } = await import("./sicherheit.mjs");
  const zeilen = [];
  for (const k of fertig) {
    let kommentare;
    try {
      // Kommentar-Herkunft: geprueft in vermerkeLesen -- ein Vermerk zaehlt nur mit dem Nachweis der Pruefrunde
      kommentare = await auftragKommentare(board, k.id, await board.getIssue(k.id));  // eslint-disable-line no-await-in-loop -- NOSONAR S9382: Board-Lesezugriffe nacheinander, die API drosselt
    } catch (e) {
      return { fehler: { ok: false, fehler: "vermerke-nicht-lesbar", id: k.id, grund: e.message } };
    }
    // Ein Ausgang gilt nur, wenn das Kit ihn nachweislich geschrieben hat (Issue #3049).
    const nachweise = pruefrundenNachweise(nachweisWurzel(wurzel ?? configWurzel()), k.id);
    for (const v of vermerkeLesen(kommentare, k.id, { nachweise }).filter((x) => x.ausgang === null && rollen.includes(x.rolle))) {
      const kopf = t("vermerkterFundKopf", { vermerkId: v.vermerkId, kennung: v.kennung, baut: k.id, rolle: v.rolle, fundstelle: v.fundstelle ?? "?", stufe: v.stufe ?? "?" });
      zeilen.push(v.wortlaut ? `${kopf}\n${eingerueckt(v.wortlaut)}` : kopf);
    }
  }
  return { text: zeilen.length > 0 ? [t("vermerkteFundeBitte"), ...zeilen].join("\n") : t("keineVermerktenFunde") };
}

/** Der montierte Auftrag einer Rolle, `{ auftrag }` oder `{ offen }`. */
function auftragDerRolle(rolle, rahmen, werte, lies, quellRef) {
  const { text, offen } = montiere(rahmen, werte);
  if (offen) return { offen };
  // Die lokale Pruefung kann ein Pruefer ohne Ausfuehrungsrecht nicht selbst erzeugen (E7). Sie
  // gilt dem Stand der Hauptkopie; mit `--source-ref` wird ein anderer Stand geprueft, und sie
  // bleibt weg (Issue #2538, Plan #2533 E5).
  const summary = rolle === "code-review" && !quellRef ? lies(join(configWurzel(), CHECKS_SUMMARY)) : null;
  return { auftrag: summary === null ? text : `${mitZeilenende(text)}--- LOKALE PRUEFUNG ---\n${mitZeilenende(summary)}` };
}

// ============================================================
// Start eines fremden Pruefers (Issue #1381, Plan #1375, A4, A6)
// ============================================================

// Die Antwort eines Pruefers kann lang sein; der Vorgabewert von spawnSync (1 MiB) schnitte sie ab.
const START_PUFFER = 64 * 1024 * 1024;
// Ausschnitt aus stderr bei einem Ausfall: das Ende, dort steht die Fehlermeldung.
const STDERR_AUSSCHNITT = 1000;

function fehlerStart(meldung) {
  throw new BoardError(t("startFehler", { meldung }));
}

/** `--timeout-min <n>` in Millisekunden, ohne die Option undefined; keine positive Zahl wirft (Issue #1991). */
function zeitgrenzeMs(args) {
  const wert = args["timeout-min"];
  if (wert === undefined) return undefined;
  const minuten = typeof wert === "string" && wert.trim() !== "" ? Number(wert) : Number.NaN;
  if (!Number.isFinite(minuten) || minuten <= 0) fehlerStart(t("timeoutUngueltig", { wert: String(wert) }));
  return minuten * 60_000;
}

const pflichtwert = (args, name) => (args[name] === true || !args[name] ? fehlerStart(t("optionFehlt", { name })) : args[name]);

/** Wer startet: ein `kind: command`-Reviewer oder das persoenliche reviewCommand. */
function startPruefer(args, config) {
  const wert = (name) => (args[name] === true ? fehlerStart(t("optionOhneWert", { name })) : args[name]);
  const codeReview = args["code-review"] === true;
  const name = args.reviewer === undefined ? undefined : wert("reviewer");
  if (codeReview === Boolean(name)) fehlerStart(t("reviewerOderCodeReview"));
  if (codeReview) {
    if (!config.reviewCommand) fehlerStart(t("codeReviewOhneKommando"));
    const pruefer = { name: "reviewCommand", kind: "command", command: config.reviewCommand, lesegrenze: config.reviewLesegrenze, env: config.reviewEnv,
      family: config.reviewFamily, model: config.reviewModel };
    return { ...pruefer, familie: prueferFamilie(config), felder: FELDER_EINGESTELLT };
  }
  const { reviewers } = issueReviewConfig(config);
  const i = reviewers.findIndex((r) => r.name === name);
  const reviewer = reviewers[i];
  if (!reviewer) fehlerStart(t("reviewerUnbekannt", { name }));
  if (reviewer.kind !== "command") fehlerStart(t("reviewerClaude", { name, kind: reviewer.kind }));
  return { ...reviewer, familie: eintragFamilie(reviewer), felder: felderDesEintrags(i) };
}

// Die Umgebung eines fremden Pruefers (Issue #2744): Er bekommt nur, was ein Programm zum Starten,
// fuer Dateien, Sprache und Netzweg braucht, dazu die Anmeldedaten des Anbieters seiner Familie.
// Zugangsschluessel des Aufrufers (Board, GitHub, Pro, alles Uebrige) erreichen ihn nicht: Ein
// manipuliertes Pruefprogramm koennte sie sonst lesen und in seiner Antwort ausgeben. Die Namen
// gelten ohne Gross- und Kleinschreibung, wie Windows sie fuehrt. Braucht ein eigener Pruefer eine
// weitere Variable, etwa die Anmeldung eines Anbieters ohne Familie, nennt sein Eintrag sie in `env`
// (bei reviewCommand `reviewEnv`); genau diese Namen kommen hinzu (Issue #2760).
const GRUND_VARIABLEN = new Set([
  "PATH", "HOME", "USER", "LOGNAME", "SHELL", "TMPDIR", "TMP", "TEMP", "LANG", "LANGUAGE", "TERM", "TZ",
  "XDG_CONFIG_HOME", "XDG_DATA_HOME", "XDG_CACHE_HOME", "XDG_STATE_HOME", "XDG_RUNTIME_DIR",
  "HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "NO_PROXY", "SSL_CERT_FILE", "SSL_CERT_DIR", "NODE_EXTRA_CA_CERTS",
  "SYSTEMROOT", "WINDIR", "COMSPEC", "PATHEXT", "USERPROFILE", "APPDATA", "LOCALAPPDATA", "HOMEDRIVE", "HOMEPATH",
  "PROGRAMDATA", "PROGRAMFILES", "PROGRAMFILES(X86)",
]);
const GRUND_PRAEFIXE = Object.freeze(["LC_"]);
// Je Familie die Praefixe der Anmeldedaten ihres Anbieters; eine Familie ohne Eintrag bekommt keine.
const ANBIETER_PRAEFIXE = Object.freeze({
  openai: Object.freeze(["OPENAI_", "CODEX_", "AZURE_OPENAI_"]),
  claude: Object.freeze(["ANTHROPIC_", "CLAUDE_CODE_"]),
});

/** Die knappe Umgebung eines fremden Pruefers der Familie `familie` aus `env`, dazu die Variablen aus `namen` (Issue #2744, #2760). */
export function prueferUmgebung(env, familie, namen = []) {
  const anbieter = ANBIETER_PRAEFIXE[familie] ?? [];
  const genannt = new Set((Array.isArray(namen) ? namen : []).filter((n) => typeof n === "string").map((n) => n.toUpperCase()));
  const umgebung = {};
  for (const [name, wert] of Object.entries(env ?? {})) {
    if (wert === undefined) continue;
    const gross = name.toUpperCase();
    const erlaubt = GRUND_VARIABLEN.has(gross)
      || GRUND_PRAEFIXE.some((p) => gross.startsWith(p))
      || anbieter.some((p) => gross.startsWith(p))
      || genannt.has(gross);
    if (erlaubt) umgebung[name] = wert;
  }
  return umgebung;
}

/** Das Ende von stderr, bei einem Lauf ohne Exit-Status der Startfehler oder das Signal. */
function ausfallGrund(res) {
  if (res.status !== null) return res.stderr || "";
  return res.error ? res.error.message : t("signal", { signal: res.signal });
}

/**
 * Startet einen fremden Pruefer mit Lesegrenze (A4): Auftrag ueber stdin, Antwort aus stdout
 * in `--output`. Gestartet wird ohne Shell wie im Probelauf — die Kommandozeile wird am
 * Leerraum zerlegt, Quotes und Pipes traegt sie nicht. Ohne bekannte Lesegrenze oder mit einem
 * Schalter, der sie aufhebt, startet nichts (A6). Exit ungleich 0 ist ein Ausfall mit dem Ende
 * von stderr; die Ausgabedatei entsteht dann nicht, damit kein halber Befund als ganzer gilt.
 * Mit `--timeout-min <n>` beendet das Kit den Pruefer nach n Minuten und meldet `zeitgrenze`,
 * ebenfalls ohne Ausgabedatei (Issue #1991, Plan #1988, E3). Der Pruefer laeuft mit der knappen
 * Umgebung aus `prueferUmgebung`, ohne die Zugangsschluessel des Aufrufers (Issue #2744); was der
 * Eintrag in `env` nennt, kommt hinzu (Issue #2760). Ohne Erlaubnis des Menschen fuer genau diesen
 * Aufruf startet nichts: `fehler: "nicht-erlaubt"` mit dem Grund aus dem Baustein (Issue #3695).
 */
export function issueReviewStart(args, {
  config = loadConfig(), spawn = spawnSync, verfuegbar = kommandoVerfuegbar, env = process.env, wurzel, stand,
} = {}) {
  const pruefer = startPruefer(args, config);
  const auftrag = pflichtwert(args, "brief");
  const ausgabe = pflichtwert(args, "output");
  const reviewer = pruefer.name;
  const timeout = zeitgrenzeMs(args);

  // Ohne bestimmbare Familie oder Leseschutz startet nichts, und die Antwort nennt das Feld (Issue #2602).
  const fehlt = fehlendeAngabe(pruefer, pruefer.felder);
  if (fehlt) return { ok: false, reviewer, ...fehlt };
  const start = startPruefen(pruefer.command, pruefer.lesegrenze);
  if (start.fehler) return { ok: false, reviewer, ...start };
  const prompt = liesDatei(auftrag);
  if (prompt === null) return { ok: false, reviewer, fehler: "auftrag-fehlt", pfad: auftrag };
  const { datei, ok, pfad } = verfuegbar(pruefer.command);
  if (!ok) return { ok: false, reviewer, fehler: "nicht-im-path", grund: t("nichtImPath", { datei }) };

  const optionen = { input: prompt, encoding: "utf-8", env: prueferUmgebung(env, pruefer.familie, pruefer.env), maxBuffer: START_PUFFER };
  if (timeout !== undefined) optionen.timeout = timeout;
  const erlaubnis = erlaubnisStand(pruefer, pfad, { env, wurzel, stand });
  if (erlaubnis.stand !== STAENDE.ERLAUBT) return { ok: false, reviewer, fehler: "nicht-erlaubt", grund: erlaubnis.meldung };
  const res = spawn(erlaubnis.aufruf.programm, erlaubnis.aufruf.argumente, optionen);
  if (timeout !== undefined && (res.error?.code === "ETIMEDOUT" || (res.status === null && res.signal === "SIGTERM"))) {
    return { ok: false, reviewer, fehler: "zeitgrenze", grund: t("zeitgrenze", { minuten: timeout / 60_000 }) };
  }
  if (res.status !== 0) {
    return { ok: false, reviewer, fehler: "ausfall", exit: res.status, stderr: ausfallGrund(res).trim().slice(-STDERR_AUSSCHNITT) };
  }
  const antwort = res.stdout ?? "";
  writeFileSync(ausgabe, antwort);
  return { ok: true, reviewer, lesegrenze: start.lesegrenze, ausgabe, zeichen: antwort.length };
}

/**
 * Die Pruefstufe aus dem Titel-Praefix, wie sie auch `/issue-review` bestimmt.
 *
 * Nutzt die Praedikate aus dem Teil dokumente. Bis Issue #464 stand die Praefix-Form hier
 * ein drittes Mal — damals in derselben Datei, in der sie definiert war.
 */
export function stufeAusTitel(title) {
  if (istFachlich(title)) return "fachlich";
  if (istPlan(title)) return "plan";
  return "issue";
}

// ============================================================
// Liegengebliebene Pruefrunde (Issue #2666, Plan #2658 E7, Regel R-review-resume)
// ============================================================

// Je Kopf einer Pruefrunde die Stufe, wie `roles --stage` sie nimmt, und der Marker im Body.
// SYNC: PRUEFRUNDEN in kit/board/dokumente.mjs, das den Hash des geprueften Bodys anhaengt.
const RUNDEN_KOEPFE = Object.freeze({
  fachplanReviewRunde: { stufe: "requirement", marker: "fachplanReview" },
  planReviewRunde: { stufe: "plan", marker: "planReview" },
  issueReviewRunde: { stufe: "issue", marker: "issueReview" },
});

/** Kopf und Rundennummer eines Kommentars, dessen erste Zeile eine Pruefrunde oder Einarbeitung ist. */
function rundenKopf(kommentar) {
  const erste = String(kommentar?.body ?? "").split(/\r\n|\r|\n/).find((z) => z.trim() !== "");
  const marker = leseMarker(erste ?? "");
  if (!marker) return null;
  const runde = Number(/^\s*(\d+)/.exec(marker.rest)?.[1] ?? Number.NaN);
  return Number.isInteger(runde) ? { sache: marker.sache, runde } : null;
}

/** Der Kalendertag `JJJJ-MM-TT` am Anfang eines Zeitstempels, sonst `null`. */
const tagVon = (zeit) => /^\d{4}-\d{2}-\d{2}/.exec(String(zeit ?? ""))?.[0] ?? null;

/**
 * Ob die juengste Pruefrunde einer Karte liegengeblieben ist, allein aus Body und Kommentaren —
 * ohne Board-Zugriff, damit der Durchgang des Taktgebers dieselbe Erkennung nutzt (E10).
 * Liegengeblieben ist sie, wenn der juengste Kopf `## <Stufe>-Review, Runde <n>` mindestens einen
 * Prueferkopf `### Reviewer` traegt und ihm kein `## Einarbeitung, Runde <n>` folgt, auch nicht
 * als Halt aus `issue stop-question`. Dann `nachschreiben`, wenn der Body den Marker der Stufe mit
 * einem Datum ab dem Tag der Runde traegt — an einem Tag, an dem schon eine fruehere Runde begann,
 * nur mit einer Body-Aenderung nach dem Review-Kommentar —; `neu`, wenn der Body nach dem Review-Kommentar
 * geaendert wurde; sonst `einarbeiten`. Geaendert ist er, wenn sein Hash nicht mehr der Zeile
 * `Geprüfter Body:` des Review-Kommentars gleicht (Issue #2688); traegt der Kommentar keine, wenn
 * `bodyGeaendertAm` nach ihm liegt. Koepfe und Marker gelten in beiden Sprachen. Antwort
 * `{ zustand, runde, stufe, grund }`, `zustand` null, wenn nichts liegengeblieben ist.
 *
 * Fortgesetzt wird nur eine Runde, deren Kommentar das Kit nachweislich geschrieben hat (Issue #2689):
 * `nachweise` sind die Eintraege aus `pruefrundenNachweise` fuer diese Karte. Ein Kommentar ohne
 * passenden Nachweis — fremd, nachtraeglich geaendert oder eine weitere Kopie eines echten — setzt
 * nichts fort; ohne `nachweise` ist keiner nachgewiesen.
 */
// Kommentar-Herkunft: geprueft in nachgewiesen -- eine Runde zaehlt nur mit Nachweis; eine fremde Einarbeitung kann nur anhalten
export function liegengebliebeneRunde({ body = "", comments = [], bodyGeaendertAm = null, nachweise = [] } = {}) {
  const kommentare = Array.isArray(comments) ? comments : [];
  const index = kommentare.findLastIndex((k) => Object.hasOwn(RUNDEN_KOEPFE, rundenKopf(k)?.sache ?? ""));
  if (index === -1) return { zustand: null, runde: null, stufe: null, grund: t("resumeKeineRunde") };
  const review = kommentare[index];
  const { sache, runde } = rundenKopf(review);
  const { stufe, marker } = RUNDEN_KOEPFE[sache];
  const ergebnis = (zustand, schluessel) => ({ zustand, runde, stufe, grund: t(schluessel, { runde }) });

  if (markerWerte(review.body, "reviewer").length === 0) return ergebnis(null, "resumeOhnePruefer");
  if (!nachgewiesen(kommentare, index, { sache, runde }, nachweise)) return ergebnis(null, "resumeNichtNachgewiesen");
  const eingearbeitet = kommentare.slice(index + 1).some((k) => {
    const kopf = rundenKopf(k);
    return kopf?.sache === "einarbeitungRunde" && kopf.runde === runde;
  });
  if (eingearbeitet) return ergebnis(null, "resumeEingearbeitet");

  // Der Marker traegt nur den Tag. Begann an seinem Tag schon eine fruehere Runde, kann er von ihr
  // stammen und belegt diese Runde erst mit einer Body-Aenderung nach ihrem Kommentar (Issue #2687).
  const reviewTag = tagVon(review.createdAt);
  const nachDerRunde = bodyNachDerRunde(body, review, bodyGeaendertAm);
  const fruehereTage = new Set(kommentare.slice(0, index).filter((k) => rundenKopf(k)).map((k) => tagVon(k.createdAt)));
  const markerTage = markerWerte(body, marker).map((rest) => /\((\d{4}-\d{2}-\d{2})/.exec(rest)?.[1]).filter(Boolean);
  const belegt = (tag) => tag >= reviewTag && (nachDerRunde || !fruehereTage.has(tag));
  if (reviewTag && markerTage.some(belegt)) return ergebnis("nachschreiben", "resumeNachschreiben");
  if (nachDerRunde) return ergebnis("neu", "resumeNeu");
  return ergebnis("einarbeiten", "resumeEinarbeiten");
}

// Ob der Kommentar an `index` nachgewiesen ist: Je Nachweis gleicher Stufe, Runde und gleichen Hashs
// gilt ein Kommentar mit diesem Inhalt, in der Reihenfolge am Board. Eine fremde Kopie eines echten
// Kommentars findet so keinen Nachweis mehr, der echte zuerst geschriebene behaelt seinen.
function nachgewiesen(kommentare, index, { sache, runde }, nachweise) {
  const hash = bodyHash(kommentare[index].body);
  const gedeckt = (Array.isArray(nachweise) ? nachweise : [])
    .filter((n) => n?.sache === sache && Number(n?.runde) === runde && n?.kommentar === hash).length;
  const gleiche = kommentare.slice(0, index + 1).filter((k) => bodyHash(k?.body) === hash).length;
  return gleiche <= gedeckt;
}

// Ob der Body nach dem Review-Kommentar geaendert wurde: am Hash, den `issue comment` an den
// Kommentar haengt; ein Kommentar ohne Hash (vor Issue #2688) faellt auf den Zeitpunkt zurueck.
function bodyNachDerRunde(body, review, bodyGeaendertAm) {
  const gepruefter = /^\s*sha256\s+([0-9a-f]{12})\b/i.exec(markerWerte(review.body, "gepruefterBody").at(-1) ?? "")?.[1];
  if (gepruefter) return bodyHash(body) !== gepruefter.toLowerCase();
  const geaendert = Date.parse(bodyGeaendertAm ?? "");
  return !Number.isNaN(geaendert) && geaendert > Date.parse(review.createdAt);
}

/**
 * `issue-review resume <id>`: liest Body und Kommentare der Karte und die Nachweise ihrer Runden aus
 * der Hauptkopie und gibt aus, ob `/issue-review` eine liegengebliebene Runde fortsetzt. Eine Body-Aenderung erkennt es am Hash im Review-Kommentar;
 * fehlt der, nimmt es den Zeitpunkt der letzten Body-Aenderung, wenn das Board ihn als `bodyUpdatedAt` liefert.
 */
export async function issueReviewResume(args, { tracker = null, nachweise = (id) => pruefrundenNachweise(nachweisWurzel(), id) } = {}) {
  const id = args._?.[0];
  if (!id) throw new BoardError(t("resumeOhneId"));
  const board = tracker ?? resolveTracker(loadConfig());
  const karte = await board.getIssue(String(id));
  // Kommentar-Herkunft: geprueft in liegengebliebeneRunde -- sie nimmt eine Runde nur mit Nachweis
  return {
    id: String(id),
    ...liegengebliebeneRunde({
      body: karte.body ?? "", comments: karte.comments ?? [], bodyGeaendertAm: karte.bodyUpdatedAt ?? null, nachweise: nachweise(String(id)),
    }),
  };
}

/**
 * Traegt den Ausfall eines nicht erlaubten Pruefers in die Sammelmeldung des Laufs ein (Issue #3698,
 * Plan #3687 E11) und gibt `antwort` unveraendert zurueck. Nur in einem Lauf (`KIT_NIGHT_RUN`); die
 * Ablage ist die der Hauptkopie, auch aus einem Worktree. Ein Fehlschlag steht auf stderr.
 */
async function ausfallEintragen(antwort) {
  const lauf = (process.env.KIT_NIGHT_RUN ?? "").trim();
  if (antwort.fehler !== "nicht-erlaubt" || lauf === "") return antwort;
  try {
    const { eintragen } = await import("./sammelmeldung.mjs");
    eintragen({ id: lauf, root: nachweisWurzel(configWurzel()) }, ausfallEintrag({ pruefer: antwort.reviewer, grund: antwort.grund }));
  } catch (err) {
    process.stderr.write(`${ausfallNichtGemeldet(antwort.reviewer, err)}\n`);
  }
  return antwort;
}

// `pruefauftrag` und `start`: Ein Aufruffehler wirft und wird zu fail, eine Antwort mit
// `ok: false` gibt der Befehl aus und endet mit Exit 1.
async function antwortMitExit(befehl, { immerNull = false } = {}) {
  let antwort;
  try {
    antwort = await befehl();
  } catch (err) {
    if (err instanceof BoardError) return fail(err.message);
    throw err;
  }
  out(antwort);
  if (!immerNull && !antwort.ok) process.exitCode = 1;
}

// Die Hilfe kommt vom Einstieg herein: Sie steht dort, und ein Import von dort waere ein Zyklus.
export async function dispatchIssueReview(command, args, hilfe) {
  switch (command) {
    case "review-brief": return antwortMitExit(() => issueReviewPruefauftrag(args));
    case "start": return antwortMitExit(() => ausfallEintragen(issueReviewStart(args)));
    case "reviewers": return out(issueReviewReviewers(args));
    // Der Pruefer des selbsttaetigen Code-Reviews (Issue #2538, Plan #2533 E2).
    case "code-reviewer":
      try {
        return out(issueReviewCodeReviewer(args));
      } catch (err) {
        if (err instanceof BoardError) return fail(err.message);
        throw err;
      }
    // Eine Auskunft: Exit 1 gibt es nur beim Aufruffehler, etwa einem unbekannten --reviewer (Issue #3689).
    case "check": return antwortMitExit(() => issueReviewCheck(args), { immerNull: true });
    // Die liegengebliebene Pruefrunde (Issue #2666, Plan #2658 E7).
    case "resume": return antwortMitExit(async () => ({ ok: true, ...(await issueReviewResume(args)) }));
    case "matrix": return out(issueReviewMatrix());
    // Die Artenliste, die jedes Review braucht, in beiden Ausgaben (Issue #3913, Plan #3905 E5).
    case "kinds": return out(arten());
    // Der unveraenderliche Stand, den Material, Urteil und Nachweis nennen (Issue #3713).
    case "security-state": {
      const { pruefstandBilden } = await import("./sicherheit.mjs");
      return antwortMitExit(() => ({ ok: true, ...pruefstandBilden() }));
    }
    // Die Auswertung der Sicherheitspruefung vor dem Push (Issue #1992, Plan #1988 E6, E7).
    case "security-result": {
      const { securityResult, sicherheitNachweisSchreiben } = await import("./sicherheit.mjs");
      return antwortMitExit(() => {
        const urteil = securityResult(args, { config: loadConfig() });
        // Das Urteil ueber einen Teil des Materials bescheinigt keinen Stand (Issue #3714).
        return { ok: true, ...(args["without-proof"] === undefined ? sicherheitNachweisSchreiben(args, urteil) : urteil) };
      });
    }
    // Die Auswertung des nachgeholten Reviews nach einem Hotfix (Issue #2055, Plan #2038 E3).
    case "review-result": {
      const { reviewResult } = await import("./sicherheit.mjs");
      return antwortMitExit(async () => ({ ok: true, ...(await reviewResult(args, { config: loadConfig() })) }));
    }
    // Die Auswertung der Pruefung auf Auftragstreue (Issue #2585, Plan #2581 E5 bis E8).
    case "fidelity-result": {
      const { fidelityResult } = await import("./sicherheit.mjs");
      return antwortMitExit(async () => ({ ok: true, ...(await fidelityResult(args, { config: loadConfig() })) }));
    }
    case "roles":
      // Den BoardError der Pruefzahl aus dem Lauf macht erst der Befehl zu fail (A8).
      try {
        return out(issueReviewRoles(args));
      } catch (err) {
        if (err instanceof BoardError) return fail(err.message);
        throw err;
      }
    default:
      process.stdout.write(hilfe);
      fail(t("befehlUnbekannt", { befehl: command }));
  }
}
