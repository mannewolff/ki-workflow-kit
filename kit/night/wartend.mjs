// SPDX-License-Identifier: MIT
/**
 * night/wartend.mjs — die Runde des Umsetzungslaufs (Issue #1231, Plan #1199, E17): die
 * wartende Sitzung, der Zeitabbruch-Vermerk, die Gruende einer Runde ohne Ergebnis, die
 * Auswertung einer Runde mit Halt, Salvage und Stash, die Runde selbst und die
 * Implementierungsschleife.
 *
 * Ein Teil von kit/night.mjs. Der Einstieg laedt ihn erst nach der Auskunft ueber
 * --version und --help und exportiert seine Namen unveraendert weiter. Dieser Teil
 * importiert nur aus Teilen unter kit/night/ und kit/board/, nie aus dem Einstieg:
 * Der Einstieg laedt die Teile, ein Rueckimport waere ein Zyklus.
 *
 * Mitgezogen, obwohl E17 sie nicht nennt, weil die Runde ihr Hauptaufrufer ist: die Gates
 * eines Ready-Issues (`pruefeIssueGates` samt Review-Marker, `kit:klaeren`,
 * `kit:geschuetzt` und dem Gate geschuetzter Dateien), der Folgesatz des Halts
 * (`HALT_FOLGESATZ`), der Salvage-Versuch, die Warnung zum Routing-Label und die
 * Modul-Merker der laufenden Runde. Kette und Probelauf nehmen sie von hier.
 *
 * Den Abschluss des Laufs (`laufAbschliessen`) ruft die Schleife, ohne ihn zu importieren:
 * Er steht noch im Einstieg, und ein Import waere ein Zyklus. Der Einstieg bindet ihn ueber
 * `wartendAnbinden` an (Plan #1199, E16).
 *
 * Das Board und git erreicht der Teil ueber `board`, `boardRoh`, `leseKarte`, `gitClean` und
 * `gitReste`; alle lassen sich ueber `wartendAbhaengigkeiten` einsetzen (Plan #1199, E6). So
 * pruefen die Tests die Auswertung einer Runde im selben Prozess, ohne Kindprozess.
 *
 * Bewusst ohne eigene KIT_VERSION (Plan #1199, E19): Die Teile kommen im selben
 * Verzeichnis-Blob wie der Einstieg und werden nie einzeln verteilt.
 *
 * QUELLE DER WAHRHEIT: Diese Datei wird im Kit-Repo (claude-workflow-kit) gepflegt.
 * Aenderungen ausschliesslich hier vornehmen, danach `node tools/sync-blobs.mjs`.
 */

import { spawnSync } from "node:child_process";
import { existsSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname, resolve, basename, relative, isAbsolute } from "node:path";
import { pathToFileURL } from "node:url";

import { ZUSTAND, NACHBAR_DIR, log, board, boardHerkunft, boardRoh, einheitAnlegen, einheitErgaenzen, ersteZeile, gitClean,
  gitReste, gitResteAusnahmen, gitRestePathspec, gleichzeitigFelder, hefteStoppGrund, hoechstePrueflaeufe, hefteStoppGrundAnLauf, lastCommitHash,
  merkeHartenStopp, resteText, schrittBeginnen, schrittEnden, schrittOeffnen, schreibeErgebnisstand, vermerkeOhneArbeit, vorgangAbschliessen, auswahlFilter, KIT_MODELLE } from "./grundlagen.mjs";
import { LAUF_KONTEXT, RECHNER, REGEL_ANMELDUNG, anhaltenLaeuft, anhaltenVermerken, ausfallEndzeitSetzen, ausfallMelden,
  exitText, hatSitzungsereignis, laufVermerken, standSetzen } from "./laufstand.mjs";
import { abschlussDesLaufs, kartenpruefungAktiv, kartenpruefungStarten, uebertragungNachPaket, uebertragungStarten, umsetzungLockNehmen, kitStandAbgeben, kitStandInBaum, prozessLaeuft, worktreeEntfernen,
  trackerImWorktreeUmleiten, worktreesAufraeumen } from "./kitstand.mjs";
import { paketKopieAnlegen } from "../board/arbeitskopie.mjs";
import { abhaengigkeitsBefund, abhaengigkeitsBlock, parseDeps, gateKarte, kreisLogZeile, leseKarte,
  satisfiedIds } from "./abhaengigkeiten.mjs";
import { anmeldungGescheitert, ausfallFrist, frischeStufenFelder, KETTE_BUDGET_DEFAULTS, ladeKetteBudget, leseErgebnisText, leseKennzahlen, lesePruefung,
  neueKommentare, paketWahl, runSession, salvagePrompt, stufenEinstellung, SALVAGE_TIMEOUT_MS, umsetzungKostenbudget,
  verifyChecksForSalvage, vorpruefungFristMs } from "./session.mjs";
import { bewertePruefung, verwerfeZusammenfassung, kommentareVon, paketUmfangMessen, umfangLesen, zielUmsetzungMin } from "./bericht.mjs";
import { sichernNachPaket } from "./sicherung.mjs";
import { alleGemerktenHerausnahmen } from "./herausnahmen.mjs";
import { eintraegeLesen as meldungEintraegeLesen, eintragen as meldungEintragen } from "./meldungen.mjs";
import { anlassText, herausgenommenAusKommentar, integrationFahren, integrationZeile, kartenJeCommit, kartenpruefungStattText, uebertragungStattText, laufIdAusKommentar, mitReserve,
  nachholenEntfaelltText, nachholenNoetig, patchKennungen, vertrauteFunde,
  planGesperrtText, planVon, vorbereitungProText, vorbereitungStattText } from "./integration.mjs";

// Die Texte an den Menschen liegen unter kit/texte/night-wartend.mjs (Issue #1525).
import { TEXTE } from "../texte/night-wartend.mjs";

export { TEXTE };

// Das Register mit literalem Pfad und abgefangen, wie in den Grundlagen (Issue #1485): Fehlt
// board/namen.mjs neben night.mjs, bleiben die Texte deutsch.
const namen = await import("../board/namen.mjs").catch(() => null);

function t(schluessel, werte = {}) {
  if (namen) return namen.text(TEXTE, schluessel, werte);
  return TEXTE.de[schluessel].replaceAll(/\{([A-Za-z_]\w*)\}/g, (_, name) => String(werte[name]));
}

/** Ein Text mit dem Praefix `Nachtlauf: `, das jeder Kommentar des Runners traegt. */
const nachtlauf = (schluessel, werte = {}) => t("nachtlauf", { text: t(schluessel, werte) });

// Der Baustein der Meldung an den PO, abgefangen wie das Register: Fehlt board/meldung.mjs neben
// night.mjs, bleibt es beim bisherigen Text (Issue #2295, Plan #2238 A5, E5).
const meldung = await import("../board/meldung.mjs").catch(() => null);

/** Ein Vermerk am Board: Kopf, Teil fuer den PO, Handlungen und darunter die Einzelheiten. */
export function vermerkBauen({ kopf, was, handlungen, einzelheiten }) {
  if (meldung) return meldung.meldungBauen({ kopf, was, handlungen, einzelheiten, ziel: "board" });
  return [kopf, einzelheiten].filter(Boolean).join("\n\n");
}

/** Der Teil fuer den PO aus den Schluesseln des Satzes und der einen Handlung. */
const poTeil = (was, handlung, werte = {}) => ({ was: t(was, werte), handlungen: [t(handlung, werte)] });

// Die Anker der Vermerke ohne Register, wie im Laufstand (Issue #1486).
const ANKER_OHNE_REGISTER = Object.freeze({
  wartend: "## Nachtlauf: wartende Sitzung",
  zeitgrenze: "## Nachtlauf: Zeitgrenze erreicht",
  festgefahren: "## Nachtlauf: an einer Pruefung festgefahren",
});

/** Der Anker eines Vermerks in der Sprache des Prozesses; erkannt werden beide Namen (#1443). */
function anker(sache) {
  return namen ? namen.markerName(sache, namen.prozessSprache()) : ANKER_OHNE_REGISTER[sache];
}

/**
 * Ein Kit-Label, wie der Runner es nennt: englisch, in jedem Projekt (Issue #1553, Plan #1548
 * E2). `rueckfall` gilt ohne Register und ist selbst der englische Name.
 */
function kitLabel(sache, rueckfall) {
  return namen ? namen.labelName(sache) : rueckfall;
}

// Die gleichzeitige Umsetzung ist der Pro-Teil `parallel` (Issue #2015, Plan #2008 A3): geladen
// ueber `proLaden`, in Community nie, auch wenn die Datei liegt. Ohne ihn bleibt `PARALLEL` null,
// und der Lauf setzt die Pakete nacheinander um. Ein Fehler beim Laden einer vorhandenen Datei
// geht weiter: Fehlen ist erlaubt, kaputt sein nicht.
const proTeil = await import("../board/pro.mjs").catch(() => null);
const PARALLEL = proTeil ? await proTeil.proLaden("parallel") : null;
const { kandidatenWaehlen, paketAnlegen, paketAuswerten, protokolleZurueck, restzeit, rueckstellungTeilFuerPo, uebernehmen,
  wartenderVermerk, wartendFesthalten, wartendeLesen, wartendLoesen, wartendVerwerfen } = PARALLEL ?? {};
// Die Bremse und die Eintraege der dritten Ausbaustufe (Issue #3495, Plan #3487, E5, E11): der Pro-Teil
// `pacer`, geladen erst beim Start des Umsetzungslaufs (`taktgeberLaden`) und nur, wenn der Taktgeber
// ihm eine Kartenliste mitgibt — beim Laden dieses Moduls stuende er in einem Importkreis. Ohne ihn bremst nichts.
let TAKTGEBER = null;

/** Laedt den Pro-Teil `pacer` fuer einen Lauf mit Kartenliste (Issue #3495), einmal je Prozess. */
async function taktgeberLaden(args) {
  if (TAKTGEBER || !proTeil || !Array.isArray(args?.taktAufgaben)) return;
  TAKTGEBER = await proTeil.proLaden("pacer");
}

/**
 * Ohne den Pro-Teil `parallel` gilt die Zahl gleichzeitiger Pakete wie 1 (Issue #2015, #1995
 * Kriterium 1): setzt sie in `args` zurueck und liefert die Zeile, die die uebergangene
 * Einstellung nennt — `--concurrent`, wenn das Argument sie gesetzt hat, sonst
 * `night.concurrentPackages`. `null`, wenn nichts uebergangen wird.
 */
/**
 * Setzt der Lauf getrennt um — jedes Paket in einer eigenen Arbeitskopie (Issue #2553)? In Pro mit
 * geladenem Teil `parallel` immer, auch mit einem Platz; in Community nie.
 */
export function getrenntVerfuegbar() {
  return abh.getrennt();
}

export function gleichzeitigOhnePro(args, { ausArgument = false, verfuegbar = PARALLEL !== null } = {}) {
  if (verfuegbar || (args.concurrentPackages ?? 1) <= 1) return null;
  args.concurrentPackages = 1;
  const name = ausArgument ? "--concurrent" : "night.concurrentPackages";
  return proTeil?.uebergangenText([name]) ?? null;
}

// Die Praefixe kommen aus dem Board-Teil dokumente, die Erkennung geschuetzter Dateien aus dem
// Board-Teil geschuetzt (Issue #1218, #1219). Abgefangen wie im Einstieg: Fehlt ein Teil, wirft
// jede Funktion erst, wenn jemand sie braucht — ein stilles `false` liesse ein Plandokument als
// Arbeitspaket durch, ein stilles "keine Treffer" ein Paket mit geschuetzter Datei in eine
// Session. Die Pfade sind nicht literal, deshalb nennt die Gruppe dieses Teils die Bereiche
// board-dokumente und board-geschuetzt von Hand (E3).
const boardTeilFehlt = (teil, was, werte = {}) => () => {
  throw new Error(t("boardTeilFehlt", { teil, pfad: join(NACHBAR_DIR, "board"), was: t(was, werte) }));
};
const {
  istFachlich: isFachlich,
  istPlan: isPlan,
  istIdee: isIdee,
  istMensch: isMensch,
  istStapel: isStapel,
} = await import(pathToFileURL(join(NACHBAR_DIR, "board", "dokumente.mjs")).href).catch(() => ({
  istFachlich: boardTeilFehlt("dokumente.mjs", "teilPraefix", { praefix: "[Requirement]" }),
  istPlan: boardTeilFehlt("dokumente.mjs", "teilPraefix", { praefix: "[Plan]" }),
  istIdee: boardTeilFehlt("dokumente.mjs", "teilPraefix", { praefix: "[Idea]" }),
  istMensch: boardTeilFehlt("dokumente.mjs", "teilPraefix", { praefix: "[Human]" }),
  istStapel: boardTeilFehlt("dokumente.mjs", "teilPraefix", { praefix: "[Intake]" }),
}));
// Die Labels mit Freigaberecht samt ihrer Erkennung unter beiden Namen ebenso (Issue #1424,
// Plan #1420 E8). Fehlt der Teil, bleiben die beiden Namen leer: Jede Pruefung, nach der sie
// gebraucht wuerden, wirft vorher.
const { geschuetzteTreffer, geschuetztKommentar, geschuetztFreigabe, traegtLabel,
  GESCHUETZT_LABEL: geschuetztLabel, KLAEREN_LABEL: klaerenLabel,
  GESCHUETZT_LABEL_GESETZT: labelGesetztZeile, GESCHUETZT_LABEL_NICHT_GESETZT: labelNichtGesetztZeile } = await import(
  pathToFileURL(join(NACHBAR_DIR, "board", "geschuetzt.mjs")).href,
).catch(() => ({
  geschuetzteTreffer: boardTeilFehlt("geschuetzt.mjs", "teilErkennung"),
  geschuetztKommentar: boardTeilFehlt("geschuetzt.mjs", "teilKommentar"),
  geschuetztFreigabe: boardTeilFehlt("geschuetzt.mjs", "teilFreigabe"),
  traegtLabel: boardTeilFehlt("geschuetzt.mjs", "teilLabels"),
}));
export { traegtLabel };

// --- Abhaengigkeiten nach aussen (Plan #1199, E6) ---

const VORGABEN = Object.freeze({ board, boardRoh, leseKarte, gitClean, gitReste, lesePruefung,
  prozessLebt: prozessLaeuft, jetzt: () => new Date(), integration: integrationFahren, integrationNachholen: nachholenNoetig,
  abschluss: abschlussDesLaufs, kartenpruefung: kartenpruefungStarten, uebertragung: uebertragungStarten, kartenpruefungAktiv, runde: laufeRunde,
  getrennt: () => PARALLEL !== null, meldungEintragen, meldungEintraege: meldungEintraegeLesen,
  // Das Sichern der Reste im Stash (Issue #2888): einsetzbar wie `gitReste`, damit eine Auswertung im
  // selben Prozess nie den Baum des Aufrufers in den Stash legt.
  resteInStash: (top, cwd) => resteInStash(top, cwd),
  // Der Abbau einer Arbeitskopie (Issue #2936): einsetzbar, damit ein Test die Frist ohne Wartezeit zeigt.
  worktreeEntfernen: (pfad, repoRoot) => worktreeEntfernen(pfad, repoRoot),
  // Die Bremse und der Eintrag an der Karte aus dem Pro-Teil `pacer` (Issue #3495, E5, E11).
  bremse: (repoRoot) => (TAKTGEBER ? TAKTGEBER.umsetzungBremse({ repoRoot, jetzt: abh.jetzt() }) : null),
  taktgeberEintrag: taktgeberEintragSchreiben });
const abh = { ...VORGABEN };

/**
 * Setzt Abhaengigkeiten des Teils ein; nicht genannte behalten ihren Wert, ohne Argument
 * gelten wieder alle Vorgaben. Nur fuer Tests — der Runner arbeitet mit den Vorgaben.
 */
export function wartendAbhaengigkeiten(neu) {
  if (neu === undefined) {
    Object.assign(abh, VORGABEN);
    return;
  }
  for (const [name, fn] of Object.entries(neu)) {
    if (!Object.hasOwn(VORGABEN, name)) throw new Error(t("abhaengigkeitUnbekannt", { name }));
    abh[name] = fn;
  }
}

// --- Anbindung an den Einstieg (Plan #1199, E16) ---

// Der Abschluss des Laufs steht im Einstieg; ein Teil, der allein geladen ist, hat keinen. Die
// Vorbereitung der Veroeffentlichung und ihre Reparaturschleife stehen im Teil kette, der diesen Teil
// importiert (Issue #2136, #2138):
// Der Einstieg bindet sie hier an, ein Rueckimport waere ein Zyklus.
const anbindung = {
  laufAbschliessen: () => {
    throw new Error(t("nichtAngebunden", { haken: "laufAbschliessen" }));
  },
  vorbereitungLaufen: async () => {
    throw new Error(t("nichtAngebunden", { haken: "vorbereitungLaufen" }));
  },
  reparaturSchleife: async () => {
    throw new Error(t("nichtAngebunden", { haken: "reparaturSchleife" }));
  },
};

/** Setzt die Haken aus `anbindung`; nicht genannte behalten ihren Wert. */
export function wartendAnbinden(haken) {
  for (const [name, fn] of Object.entries(haken)) {
    if (!Object.hasOwn(anbindung, name)) throw new Error(t("hakenUnbekannt", { name }));
    anbindung[name] = fn;
  }
}

// --- Merker der laufenden Runde ---

// Der Satz einer Rettung ohne Commit (Issue #1089) und der Grund eines abgebrochenen Pakets,
// dessen Reste im Stash liegen — dasselbe Muster wie STOPP_GRUND, fuer den Ausgang
// `abgebrochen`, der den Lauf nicht anhaelt.
let SALVAGE_GRUND = "";
// Der Kommentar einer Rettung, die committet oder gezogen und doch Reste hinterlassen hat (Issue
// #2888, Plan #2858, E21): Er geht mit dem Ort der Sicherung in einem Kommentar an die Karte.
let SALVAGE_KOMMENTAR = null;
// Die Rettung dieser Runde ist gelungen (Issue #2322): Dann gilt ihre gruene Vorpruefung, nicht
// der Nachweis der regulaeren Runde, und der Laufstand nennt sie.
let SALVAGE_GELUNGEN = false;
let ABBRUCH_GRUND = "";
// Die Pakete, die in diesem Lauf abgebrochen sind (E15): Ein Paket, das von einem davon
// abhaengt, zeigt am Gate `wartet` statt nur zurueckzugehen.
const ABGEBROCHENE_PAKETE = new Set();

// Hat die Sitzung der laufenden Runde auf eine selbst angestossene Arbeit gewartet
// (Issue #776)? Modul-Zustand nach demselben Muster wie STOPP_GRUND darueber und aus
// demselben Grund: Der Befund faellt in der Auswertung, gebraucht wird er beim Fuellen der
// Einheit — und die Rueckgabewerte der Auswertungswege bleiben die Zaehlwoerter, die
// mehrere Stellen als String vergleichen. Vor jeder Session zurueckgesetzt, damit keine
// Runde den Befund ihrer Vorgaengerin erbt.
let WARTEND_BEENDET = false;

// Ist die Sitzung der laufenden Runde am Zeitlimit abgebrochen worden (Issue #977)?
// Derselbe Modul-Merker nach demselben Muster wie WARTEND_BEENDET darueber und aus
// demselben Grund: Der Befund faellt in den drei Auswertungswegen, gebraucht wird er beim
// Fuellen der Einheit — und deren Rueckgabewerte bleiben die Zaehlwoerter. Vor jeder
// Session zurueckgesetzt, damit keine Runde den Befund ihrer Vorgaengerin erbt.
//
// Gesetzt wird er allein in den Zweigen OHNE In-review-Ergebnis: Eine vom Salvage
// gerettete Karte ist fertig und soll in keiner Auswertung als Zeitabbruch zaehlen
// (Plan #974, E8).
let ZEITLIMIT_BEENDET = false;

// Die Art des Halts der laufenden Runde (Issue #1050, E12): `"klaeren"`, `"geschuetzt"` oder
// `null`. Derselbe Modul-Merker wie WARTEND_BEENDET und aus demselben Grund: Der Befund
// faellt in `werteRunde`, gebraucht wird er beim Fuellen der Einheit und in der Kette —
// und der Rueckgabewert bleibt das Zaehlwort `angehalten`. Vor jeder Session zurueckgesetzt.
let HALT_ART = null;

// Die Bremse der laufenden Runde (Issue #1390, Plan #1386, E8): `{ pruefung, fehler, versuche,
// zeitgrenzeMs }`, sobald die Runde als `festgefahren` ausgewertet ist, sonst `null`. Derselbe
// Modul-Merker wie HALT_ART und aus demselben Grund; gesetzt erst, wenn der Ausgang feststeht —
// ein Stash, der scheitert, ist ein harter Stopp und traegt das Feld nicht.
let FESTGEFAHREN = null;

/**
 * Die Merker der zuletzt ausgewerteten Runde: wartend, Zeitabbruch und die Art des Halts —
 * `"klaeren"`, `"geschuetzt"` oder `null`. Die Kette liest die Art des Halts nach einer
 * Runde ihrer Umsetzungsstufe; setzen darf die Merker allein dieser Teil.
 */
export function rundenMerker() {
  return { wartend: WARTEND_BEENDET, zeitlimit: ZEITLIMIT_BEENDET, haltArt: HALT_ART };
}

/**
 * Setzt die Merker vor einer Runde zurueck. Der Merker der wartenden Sitzung gehoert dieser
 * einen Runde (Issue #776): Ohne das Zuruecksetzen truege die naechste Einheit den Befund der
 * vorigen — und im Ergebnisstand stuende eine Runde als wartend, die es nie war. Ebenso der
 * Merker des Zeitabbruchs (Issue #977), die Art des Halts (Issue #1050) und die Bremse
 * (Issue #1390).
 */
export function rundenMerkerZuruecksetzen() {
  WARTEND_BEENDET = false;
  ZEITLIMIT_BEENDET = false;
  HALT_ART = null;
  FESTGEFAHREN = null;
  SALVAGE_GELUNGEN = false;
}

const MAX_ITERATIONS = 500; // Notbremse gegen Endlosschleifen, weit ueber jedem realen Lauf

// --- Die Gates eines Ready-Issues (mitgezogen, siehe Kopf) ---

// Review-Marker aus /issue-review (Issue #223). Anders als die beiden Filter darueber
// greift dieser am BODY: Der Marker steht im Kontext-Abschnitt, nicht im Titel. Der
// Body liegt ohnehin vor, weil parseDeps ihn braucht — kein zusaetzlicher Board-Aufruf.
//
// Bewusst streng: Nur eine Zeile, die mit 'Issue-Review:' beginnt und danach etwas
// traegt, zaehlt. 'Issue-Review folgt noch' ist das Gegenteil einer Freigabe und darf
// nicht als eine durchgehen.
// `[^\S\n]*` statt `\s*` nach dem Doppelpunkt (Issue #403): Der Wert muss auf
// derselben Zeile stehen. Vorher lief `\s*` in die Folgezeile, sodass
// "Issue-Review:\nGO" als Marker galt — das Gegenteil dessen, was der Kommentar
// oben seit jeher beschreibt. Die einzige gewollte Verhaltensaenderung dieser Etappe.
//
// Kein fuehrender Leerraum mehr im Ausdruck (Issue #496): `^[^\S\n]*` mit m-Flag
// war der Teil, den SonarCloud als S8786 fuehrte — eine unbegrenzte Wiederholung
// direkt hinter einem Zeilenanfang, der an jeder Zeile ansetzen kann. #403 hatte
// den Ausdruck an dieser Stelle noch fuer harmlos gehalten und ihn nur gemessen;
// der Fund blieb trotzdem offen. Die Einrueckung raeumt jetzt `hasReviewMarker`
// je Zeile per `trimStart()` ab — derselbe Weg, den #403 fuer PRUEFUNG_ZEILE
// gegangen ist. Die Funktion antwortet auf jeden Body wie zuvor; der Ausdruck
// allein tut es nicht mehr, denn er sieht nur noch die getrimmte Zeile.
export const REVIEW_MARKER_ZEILE = /^Issue-Review:[^\S\n]*\S/i;

export function hasReviewMarker(body) {
  // `trimStart()` statt `[^\S\n]*` im Ausdruck: Es raeumt genau dieselben Zeichen
  // ab — jeden Leerraum ausser dem Zeilenumbruch, den `split` schon entfernt hat.
  // `[ \t]` waere hier zu eng gewesen: Ein `\r` aus CRLF-Zeilenenden faellt nicht
  // darunter.
  return (body || "").split("\n").some((zeile) => REVIEW_MARKER_ZEILE.test(zeile.trimStart()));
}

// Die Pruefer-Vermerke an Plan und Anforderung stehen seit Issue #1230 im Teil
// kit/night/bericht.mjs (Plan #1199, E17); der Einstieg laedt ihn oben und exportiert
// ihre Namen weiter.

/**
 * Der Freigabe-Befund eines Ready-Issues fuer das Gate `requiredBeforeReady` (#304,
 * gekuerzt in Plan #638, A17).
 *
 * Zwei Arten, und sie bleiben unterscheidbar, weil sie beim naechsten Blick aufs Board Verschiedenes bedeuten:
 *   `marker`     — es ist geprueft worden (Issue-Review-Marker im Body), frei
 *   `ungeprueft` — kein Marker, zurueckgestellt
 *
 * Die Arten `verzicht`, `verfallen` und `ungueltig` hingen an der Pruefvorgabe
 * (`Pruefung:`-Zeile), die mit Stufe 2 des Umbaus entfaellt. Eine solche Zeile im Body
 * hat keine Wirkung mehr.
 */
export function reviewFreigabe(body) {
  if (hasReviewMarker(body)) return { frei: true, art: "marker" };
  return { frei: false, art: "ungeprueft" };
}

/** Protokollzeile, Board-Kommentar und Dry-Run-Grund je Ablehnungsart (#304). */
export const GATE_ABLEHNUNG = {
  ungeprueft: {
    kurz: () => t("ungeprueftKurz"),
    log: () => t("ungeprueftLog"),
    kommentar: (id) => t("ungeprueftKommentar", { id }),
    po: (id) => poTeil("poGateUngeprueftWas", "poGateUngeprueftHandlung", { id }),
  },
};

/**
 * Das Zeichen fuer eine offene menschliche Entscheidung (Plan #368, A4).
 *
 * Anders als die Titel-Praefixe haengt dieses Gate an einem Label — und es hat eine
 * Richtung: Die Maschine darf es SETZEN, aber nie ABNEHMEN. Ein Lauf, der sein
 * eigenes `kit:klaeren` abraeumen duerfte, koennte sich selbst freigeben. Deshalb
 * kommt `issue label remove` mit diesem Namen im ganzen Runner nicht vor.
 *
 * Die beiden Labelsorten leisten Verschiedenes: `review:*` **beschreibt** einen
 * abgeleiteten Zustand und ist jederzeit neu berechenbar, `kit:klaeren`
 * **entscheidet** und bleibt stehen, bis ein Mensch es abnimmt.
 *
 * Name und Erkennung kommen aus dem Register (Issue #1424): Der Halt gilt unter jedem Namen
 * des Labels, auch unter `kit:clarify`.
 */
export const KLAEREN_LABEL = klaerenLabel;

export function hatKlaerenLabel(issue) {
  return traegtLabel(issue?.labels, "klaeren");
}

/**
 * Das Zeichen fuer eine wartende menschliche Handlung an einer geschuetzten Datei (Issue
 * #1046, Plan #987, E11).
 *
 * Dieselbe Richtung wie bei `kit:klaeren`: Die Maschine SETZT das Label, abnehmen darf es
 * allein der Mensch — das Abnehmen ist zusammen mit dem Halt-Kommentar die Freigabe (E5).
 * Ein Lauf, der es abraeumen duerfte, gaebe sich selbst frei; `issue label remove` mit
 * diesem Namen kommt im Runner darum nicht vor. Ein eigenes Label und nicht `kit:klaeren`,
 * weil hier nichts zu entscheiden, sondern etwas zu tun ist.
 *
 * `GESCHUETZT_LABEL` kommt samt Erkennung unter beiden Namen aus kit/board/geschuetzt.mjs
 * und damit aus dem Register (Issue #1424). SYNC: `GESCHUETZT_ANKER` steht gleichlautend in
 * kit/board.mjs (Issue #1045), wo `geschuetztKommentar` den Halt-Text baut und
 * `geschuetztFreigabe` ihn zurueckliest. Wer ihn hier aendert, aendert ihn dort mit — der
 * Gleichlauf-Test in test/ablauf-night-geschuetzt-gate.test.mjs vergleicht beide Seiten.
 */
export const GESCHUETZT_LABEL = geschuetztLabel;
export const GESCHUETZT_ANKER = "## Geschuetzte Datei";
// Die Zeile, mit der `issue check-geschuetzt --pfad` einen beim Schreiben abgewiesenen Pfad
// fuehrt (Issue #1053). Der Auffang aus #1051 erkennt daran, dass der Pfad aus dem Stream der
// Session stammt und nicht aus der Aufgabe. SYNC: gleichlautend in kit/board.mjs.
export const GESCHUETZT_ABGEWIESEN = "beim Schreiben abgewiesen";

export function hatGeschuetztLabel(issue) {
  return traegtLabel(issue?.labels, "geschuetzt");
}

// Der Kommentar des Label-Gates. SYNC: Ohne das Praefix `Nachtlauf: ` steht er als
// Backlog-Text von `issue auftrag` in kit/board.mjs (Issue #1052).
// In der Projektsprache (Issue #1487); der Gleichlauf gilt fuer die deutsche Fassung.
const geschuetztGateText = () => nachtlauf("gateGeschuetzt", { label: kitLabel("geschuetzt", "kit:protected") });
export const GESCHUETZT_LABEL_GATE_TEXT = geschuetztGateText();

/**
 * Der feste Folgesatz, an dem der Runner einen Halt-Kommentar erkennt (Issue #572).
 *
 * Eine Implementierungs-Session, bei der doch eine Abwaegung auftaucht, zeichnet die
 * Karte, benennt die Entscheidung in einem Kommentar und schiebt sie nach Backlog.
 * Dieser Satz schliesst den Kommentar ab — und nur an ihm ist er von jedem anderen
 * Kommentar zu unterscheiden. Dass irgendein Kommentar hinzukam, genuegt nicht: Das
 * ist im Regelbetrieb fast immer wahr, und der Abbruch VOR dem Kommentar bliebe
 * unerkannt.
 *
 * Exportiert, damit der Skill-Text (Issue #573) in einem Test gegen diese Konstante
 * geprueft werden kann statt gegen eine Abschrift — zwei Literale liefen auseinander,
 * und der Halt waere danach still wirkungslos.
 */
export const HALT_FOLGESATZ = "Daraus soll per /requirement eine fachliche Anforderung entstehen.";

// Erkannt wird der Halt-Kommentar unter jedem Wortlaut des Folgesatzes (Issue #1553, Plan #1548
// E15): dem deutschen, dem englischen aus dem Register und dem alten mit /fachplan, den offene
// Karten und Skills vor ihrer Umstellung noch tragen. Exportiert, damit die Skill-Tests gegen
// diese Liste pruefen. SYNC: MARKER und MARKER_ALTNAMEN in kit/board/namen.mjs.
const HALT_FOLGESATZ_ALT = "Daraus soll per /fachplan eine fachliche Anforderung entstehen.";
export const HALT_FOLGESAETZE = Object.freeze([...new Set([HALT_FOLGESATZ, HALT_FOLGESATZ_ALT,
  ...(namen ? namen.SPRACHEN.map((s) => namen.markerName("haltFolgesatz", s)) : [])])]);

// Vorflug-Warnung zum Routing-Label (Issue #179). Ein Vertipper im --label-Wert ist
// syntaktisch gueltig: --label no filtert auf ein Label namens "no", findet nichts,
// und der Lauf endet ohne Arbeit — im Protokoll nicht von einem abgearbeiteten Board
// zu unterscheiden. Die Warnung trennt die beiden Faelle.
//
// Bewusst nur eine Warnung, kein Stopp: Ein Lauf ohne passende Issues ist ein
// legitimer Zustand. Ein zusaetzlicher naechtlicher Abbruchgrund waere schlimmer als
// das Problem, das er meldet (dieselbe Abwaegung wie bei der Versions-Drift, #172).
//
// Der "einmal zeigen"-Zustand steht im Kontext statt in einer Closure: Beide
// Programme, die warnen koennen (Dry-Run und Implementierung), teilen sich denselben
// Kontext, und die Warnung soll je Lauf einmal erscheinen — nicht je Programm.
export function warnWennLabelNirgendsVorkommt(ctx, ready) {
  if (ctx.labelWarnungGezeigt || ctx.labelFilter === null || ready.length === 0) return;
  if (ready.some(ctx.hasLabel)) return;
  ctx.labelWarnungGezeigt = true;
  const vorhanden = [...new Set(ready.flatMap((i) => i.labels || []))];
  log(t("labelWarnung", { label: ctx.labelFilter }));
  log(t("boardVon", boardHerkunft()));
  log(t("labelVorhanden", { labels: vorhanden.length ? vorhanden.join(", ") : t("keineLabels") }));
  log(t("labelTippfehler"));
}

// Die Titel-Gates der Karten, die keine Sitzung umsetzt, in ihrer Pruefreihenfolge: Erkennung,
// Schluessel der Texte (`gate<Art>`, `gate<Art>Log`, `poGate<Art>Was|Handlung`) und ob der
// Kommentar die Kartennummer nennt. Der Menschenschritt (Issue #984): Die Aufgabe liegt
// ausserhalb des Repositories, kein Zug einer Sitzung erledigt sie; der Kommentar sagt
// ausdruecklich, dass die Karte wartet und nicht gescheitert ist — sonst sieht sie im Backlog
// aus wie ein gescheitertes Paket. Die Karte eines Stapels aus /intake (Issue #3629, Plan #3395
// E1) ist ein Dokument, keine Aufgabe; SYNC: AUFTRAG_BACKLOG_TEXTE.stapel in kit/board/dokumente.mjs.
const PRAEFIX_GATES = [
  [(titel) => isFachlich(titel), "Fachlich", true],
  [(titel) => isIdee(titel), "Idee", true],
  [(titel) => isPlan(titel), "Plan", true],
  [(titel) => isMensch(titel), "Mensch", false],
  [(titel) => isStapel(titel), "Stapel", false],
];

/**
 * Die sieben Gruende, aus denen ein Ready-Issue nicht implementiert wird (Issue #404, #984).
 *
 * Rueckgabe: `null`, wenn das Issue drankommt — sonst `{ log, kommentar, po }` mit der
 * Protokollzeile, dem einzeiligen Text und dem Teil fuer den PO. `kommentar` ist zugleich der
 * Grund in der Ergebnisdatei (Plan #2238, V4) und steht am Board unter den Einzelheiten, den
 * ganzen Kommentar baut `gateVermerk`. Der Aufrufer verschiebt das Issue danach ins Backlog;
 * welcher Grund gilt, entscheidet allein diese Funktion.
 *
 * Der volle Body wird erst geholt, wenn die Titel- und Label-Gates durch sind.
 * Ihn vorher zu laden waere ein Board-Aufruf je Issue, das ohnehin ausscheidet.
 *
 * SYNC: Die Backlog-Kommentare der Titel- und Label-Gates stehen ohne das Praefix
 * `Nachtlauf: ` als `AUFTRAG_BACKLOG_TEXTE` in kit/board.mjs (`issue auftrag`, Issue
 * #1023). Wer einen hier aendert, aendert ihn dort mit — der Gleichlauf-Test in
 * test/ablauf-board-dokumente-auftrag.test.mjs vergleicht beide Seiten.
 */
export function pruefeIssueGates(top, { gleichzeitig = false, unterwegs = null } = {}) {
  // Vor allen anderen (Plan #1404, E5): Haelt ein anderer lebender Lauf die Karte, gehoert sie
  // ihm — kein Kommentar, kein Zug, nur die Logzeile; der Aufrufer laesst sie aus.
  const fremd = fremderHalter(top);
  if (fremd) return { art: "fremdLaeuft", auslassen: true, log: t("fremdLaeuftLog", { id: top.id, laufId: fremd.laufId }) };
  const praefixGate = PRAEFIX_GATES.find(([passt]) => passt(top.title));
  if (praefixGate) {
    const [, art, mitId] = praefixGate;
    const werte = mitId ? { id: top.id } : undefined;
    return { log: t(`gate${art}Log`, { id: top.id }), kommentar: nachtlauf(`gate${art}`, werte),
      po: poTeil(`poGate${art}Was`, `poGate${art}Handlung`, werte) };
  }
  // Das Label bleibt dabei stehen: Es abzunehmen ist Sache des Menschen (A4).
  if (hatKlaerenLabel(top)) {
    const label = kitLabel("klaeren", "kit:clarify");
    return {
      log: t("gateKlaerenLog", { id: top.id, label }),
      grundArt: "klaeren",
      kommentar: nachtlauf("gateKlaeren", { label }),
      po: poTeil("poGateKlaerenWas", "poGateKlaerenHandlung", { id: top.id }),
    };
  }
  // Auch dieses Label bleibt stehen (E11): Erst wenn der Mensch es abnimmt, prueft das
  // Body-Gate unten die Freigabe.
  if (hatGeschuetztLabel(top)) {
    return {
      log: t("gateGeschuetztLog", { id: top.id, label: kitLabel("geschuetzt", "kit:protected") }),
      kommentar: geschuetztGateText(),
      po: poTeil("poGateGeschuetztWas", "poGateGeschuetztHandlung"),
    };
  }

  const full = gateKarte(top);
  // Vor Review- und Abhaengigkeits-Gate (E10): Der Befund nennt dem Menschen eine Handlung,
  // die teurere Auskunft gehoert zuerst gemeldet.
  const geschuetzt = geschuetztGate(top, full);
  if (geschuetzt) return geschuetzt;
  // Ungepruefte Issues zurueckstellen (Issue #223). Nur wenn ausdruecklich aktiviert:
  // Ein Kit-Update darf keinem Bestandsprojekt unangekuendigt den Runner anhalten, deshalb
  // ist der Default false. Anders als bei [Fachlich]/[Idee] wuerde der Runner ein
  // ungepruftes Issue nicht ablehnen — er wuerde es implementieren, und die Maengel
  // fielen erst im Code auf.
  if (ZUSTAND.config.issueReview?.requiredBeforeReady) {
    const freigabe = reviewFreigabe(full.body);
    if (!freigabe.frei) {
      const texte = GATE_ABLEHNUNG[freigabe.art];
      return {
        log: `#${top.id} ${texte.log()}`,
        kommentar: t("nachtlauf", { text: texte.kommentar(top.id) }),
        po: texte.po(top.id),
      };
    }
  }

  // Der Befund erst, wenn es Abhaengigkeiten gibt: Ein Paket mit "Keine." kostet so
  // keinen Abruf der Sperrspalten mehr als vorher.
  if (parseDeps(full.body).length === 0) return null;
  const befund = abhaengigkeitsBefund(top, full.body, satisfiedIds());
  const offen = befund.abhaengigkeiten.filter((a) => !a.erfuellt).map((a) => a.nummer);
  // Im gleichzeitigen Zweig ist ein Vorgaenger, den dieser Lauf gerade umsetzt, kein Gate (E10):
  // Die Kandidatenwahl haelt das Paket zurueck, bis er uebernommen oder zurueckgestellt ist.
  // `unterwegs` nennt dazu die Karten, die die Schleife in diesem Lauf noch umsetzen kann —
  // auch einen Vorgaenger, der am Board davor steht und noch nicht begonnen hat (Issue #1791).
  const unmet = gleichzeitig ? offen.filter((n) => !unterwegs?.has(Number(n)) && !laeuftInDiesemLauf(n)) : offen;
  if (unmet.length > 0) {
    return {
      unmet,
      grundArt: "abhaengigkeit",
      log: t("gateAbhaengigkeitLog", { id: top.id, nummern: unmet.map((d) => "#" + d).join(", ") }),
      kommentar: nachtlauf("gateAbhaengigkeit", { nummern: unmet.map((d) => "#" + d).join(", ") }),
      po: poTeil("poGateAbhaengigkeitWas", "poGateAbhaengigkeitHandlung", { nummern: unmet.map((d) => "#" + d).join(", ") }),
      block: abhaengigkeitsBlock(befund),
      kreisLog: befund.kreise.map((k) => kreisLogZeile(top.id, k)),
    };
  }
  // Ein startendes Paket wird nicht zurueckgestellt, also kein Kommentar (E11) — aber der
  // Dokument-Verweis steht im Protokoll.
  const dokumente = befund.abhaengigkeiten.filter((a) => a.dokument);
  if (dokumente.length > 0) {
    const verweise = dokumente.map((a) => `#${a.nummer} (${a.dokument})`).join(", ");
    log(t("dokumentVerweis", { id: top.id, verweise }));
  }
  return null;
}

/**
 * Der Board-Kommentar eines Gates (Issue #2295, Plan #2238 A5, V4): der Teil fuer den PO, darunter
 * der heutige Text samt Label-Nennung und dem Befund-Block. `gate.kommentar` bleibt einzeilig,
 * denn er ist auch der Grund in der Ergebnisdatei.
 */
export function gateVermerk(gate) {
  const einzelheiten = gate.block ? `${gate.kommentar}\n\n${gate.block}` : gate.kommentar;
  return gate.po ? vermerkBauen({ ...gate.po, einzelheiten }) : einzelheiten;
}

// Wie lange ein Laufstand von einem anderen Rechner als lebend gilt (E5): die Vorgabe der
// Sitzungszeitgrenze (`--timeout-min 60`) plus dieselbe Reserve wie bei den Wurzeln der Kette.
// Ein lebender Lauf darf nie als tot gelten, ein toter wartet nur laenger.
const FREMDER_LAUF_FRIST_MS = (60 + 15) * 60_000;

// --- Wer haelt eine laufende Karte (Plan #1404, E5, E10) ---
//
// Seit Issue #2015 hier und nicht in kit/night/gleichzeitig.mjs: Auch der Weg nacheinander laesst
// eine Karte aus, die ein anderer lebender Lauf haelt, und gleichzeitig.mjs ist ein Pro-Teil.

/** Lauf-ID, Rechner, PID und Stand aus dem juengsten Laufstand der Karte — `null` ohne Lauf-ID oder Register. */
function juengsterLaufstand(karte) {
  if (!namen) return null;
  const texte = kommentareVon(karte).filter((k) => namen.erkenneMarker(k) === "laufstand");
  if (texte.length === 0) return null;
  const einWort = /^[^\S\n]*(\S+)[^\S\n]*$/;
  const wert = (sache) => namen.markerWerte(texte.at(-1), sache, { eingerueckt: false }).map((rest) => einWort.exec(rest)?.[1]).find(Boolean);
  const laufId = wert("laufId");
  if (!laufId) return null;
  const [host, pid] = laufId.split("/");
  return { laufId, host, pid: Number(pid), stand: Date.parse(wert("stand") ?? "") };
}

/** Traegt die Karte das Label `laeuft` — unter dem Namen der Config oder einem Namen des Registers? */
function traegtLaeuft(karte, laeuftLabel) {
  return (karte?.labels ?? []).some((l) => l === laeuftLabel || namen?.erkenneLabel(l) === "laufLaeuft");
}

/**
 * Haelt ein lebender Lauf die Karte (E5, E10)? Rueckgabe `{ laufId, eigen }` oder `null`.
 *
 * Gewertet wird nur eine Karte mit dem Label `laeuft` und dem juengsten Laufstand samt Lauf-ID.
 * Die eigene Lauf-ID (`eigeneLaufId`) lebt; eine fremde auf demselben Rechner (`host`), wenn
 * `prozessLebt(pid)` es sagt, von einem anderen Rechner aus, wenn ihr `Stand:` juenger ist als
 * `fristMs`. Rein: Rechner, Zeit und Prozess-Probe reicht der Aufrufer herein.
 */
export function laufendeKarteHalter(karte, { eigeneLaufId, host, jetzt = new Date(), fristMs, prozessLebt, laeuftLabel } = {}) {
  if (!traegtLaeuft(karte, laeuftLabel)) return null;
  const kopf = juengsterLaufstand(karte);
  if (!kopf) return null;
  if (kopf.laufId === eigeneLaufId) return { laufId: kopf.laufId, eigen: true };
  const lebt = kopf.host === host
    ? Number.isInteger(kopf.pid) && kopf.pid > 0 && prozessLebt(kopf.pid)
    : Number.isFinite(kopf.stand) && jetzt.getTime() - kopf.stand < fristMs;
  return lebt ? { laufId: kopf.laufId, eigen: false } : null;
}

/** Die Optionen fuer `laufendeKarteHalter` aus dem Zustand dieses Laufs. */
function halterOptionen() {
  return {
    eigeneLaufId: `${RECHNER}/${process.pid}/${ZUSTAND.LAUF_STEMPEL}`,
    host: RECHNER,
    jetzt: abh.jetzt(),
    fristMs: FREMDER_LAUF_FRIST_MS,
    prozessLebt: abh.prozessLebt,
    laeuftLabel: ZUSTAND.config?.night?.stand?.labels?.laeuft?.trim() || kitLabel("laufLaeuft", "run:running"),
  };
}

/**
 * Der lebende fremde Lauf, der die Ready-Karte haelt (E5) — `null`, wenn keiner. Die Karte wird
 * nur geholt, wenn sie das Label `laeuft` traegt: Die Laufstaende stehen in den Kommentaren.
 */
function fremderHalter(top) {
  const opts = halterOptionen();
  if (!(top.labels ?? []).includes(opts.laeuftLabel) && !traegtLabel(top.labels, "laufLaeuft")) return null;
  const halter = laufendeKarteHalter(gateKarte(top), opts);
  return halter && !halter.eigen ? halter : null;
}

/** Setzt dieser Lauf die Karte gerade um (E10)? Label `laeuft` mit der eigenen Lauf-ID. */
function laeuftInDiesemLauf(nummer) {
  const karte = abh.leseKarte(nummer);
  return Boolean(karte && laufendeKarteHalter(karte, halterOptionen())?.eigen);
}

/**
 * Das Gate fuer ein Paket, das eine geschuetzte Datei beim Namen nennt (Issue #1046, Plan
 * #987, E10). Rueckgabe `null`, wenn nichts getroffen ist oder der Mensch nach E5
 * freigegeben hat — sonst `{ art: "geschuetzt", log, kommentar }` mit dem Halt-Text aus
 * `geschuetztKommentar` ohne Label-Zeile; die setzt `geschuetztAmBoardVermerken`, weil erst
 * nach dem `label add` feststeht, wie sie lautet.
 *
 * Gemessen wird gegen die Wurzel der Hauptkopie, nicht gegen einen Worktree: Die lokalen
 * Einstellungen sind nicht versioniert und fehlen dort — ihre Schreibsperren gaelten sonst
 * in der Kette nicht.
 */
export function geschuetztGate(top, full) {
  const body = full?.body || "";
  const treffer = geschuetzteTreffer(body, top.title || full?.title || "", hauptWurzel());
  if (treffer.length === 0) return null;
  const kommentare = kommentareVon(full).map((k) => ({ body: k }));
  if (geschuetztFreigabe(treffer, kommentare, full?.labels || top.labels || [])) return null;
  const fundstellen = treffer.map((tr) => t("fundstelle", { pfad: tr.pfad, zeile: tr.zeile.trim() })).join("; ");
  return {
    art: "geschuetzt",
    log: t("geschuetztLog", { id: top.id, fundstellen, label: GESCHUETZT_LABEL }),
    kommentar: geschuetztKommentar(treffer),
  };
}

/** Die Wurzel der Hauptkopie: das Verzeichnis, aus dem die Lauf-Config stammt. */
export function hauptWurzel() {
  return ZUSTAND.CONFIG_PATH ? dirname(dirname(ZUSTAND.CONFIG_PATH)) : process.cwd();
}

/**
 * Label und Halt-Kommentar an einem Paket mit geschuetzter Datei (Issue #1046, Plan #987,
 * E11, E14), in dieser Reihenfolge: erst `label add`, dann der Kommentar, der dessen
 * Ausgang als eigene Zeile vermerkt — nur so traegt er die Freigabe-Bedingung aus E5.
 *
 * Das Label geht ueber `boardRoh`: `board()` beendete bei Exit != 0 den ganzen Lauf, und
 * ein Board, an dem `kit:geschuetzt` (noch) nicht angelegt ist, weist es ab. Der Fehlschlag
 * steht im Protokoll und im Kommentar; der Lauf geht weiter.
 */
export function geschuetztAmBoardVermerken(karte, gate) {
  const id = String(karte.id);
  const res = abh.boardRoh("issue", "label", "add", id, GESCHUETZT_LABEL);
  const gesetzt = res.status === 0;
  if (!gesetzt) {
    const grund = res.text || "Exit " + res.status;
    log(t("labelNichtGesetzt", { id, label: GESCHUETZT_LABEL, grund }));
  }
  // Die Label-Zeile ist Vertrag (E14): `geschuetztFreigabe` liest sie zurueck.
  const zeile = gesetzt ? labelGesetztZeile : labelNichtGesetztZeile;
  abh.board("issue", "comment", id, "--text", `${gate.kommentar}\n\n${zeile}`);
}

/**
 * Der Salvage-Versuch nach einer Runde, die nichts abgeschlossen hat (Issue #167).
 *
 * Bevor der Lauf hart stoppt, pruefen wir selbst, ob die Arbeit inhaltlich fertig
 * ist. Gruene buildChecks sind das Indiz dafuer, dass die Session nur ihr Ergebnis
 * verloren hat (Hintergrund-Check ohne Folge-Turn) und nicht wirklich gescheitert
 * ist. Genau ein Versuch pro Issue.
 *
 * Vier Ausgaenge, und sie sind nicht dasselbe: `erfolg` (der Lauf geht weiter),
 * `gescheitert` (Commit oder Zug mit Resten; Grund und Kommentar sind gemerkt, der Aufrufer
 * sichert die Reste im Stash — seit Issue #2888 kein harter Stopp mehr), `ohneCommit`
 * (Issue #1089: kein Commit, kein Zug — der Aufrufer sichert die Reste im Stash) und
 * `nichtMoeglich` (rote Checks — danach gilt die regulaere Fehlschlag-Meldung des
 * Aufrufers). Wer die letzten beiden zusammenfasst, schreibt entweder eine
 * Fehlschlag-Zeile zu viel oder eine zu wenig.
 *
 * Die Vorpruefung kuendigt sich an und hat eine Frist (Issue #2322), denn sie blockiert den
 * Runner: Protokollzeile und Laufstand stehen vor ihrem Start. Ein Fristablauf ist
 * `nichtMoeglich` wie rote Pruefungen. Ausgelassen wird sie nie — ohne sie fehlte dem Salvage
 * die Grundlage.
 *
 * Der Ausgang `gescheitert` traegt seit Issue #672 drei unterscheidbare Endzustaende,
 * weil sie nach dem Lauf drei verschiedene Griffe verlangen (seit Issue #1089 traegt der erste
 * den eigenen Rueckgabewert `ohneCommit`; seit Issue #2888 enden alle drei im Stash):
 *   - kein neuer Commit, Karte nicht bewegt -> die Session hat nichts hinterlassen
 *   - neuer Commit, Karte nicht bewegt      -> die Arbeit ist da, der Board-Zug fehlt
 *   - Karte in In review, Baum unsauber     -> die Karte behauptet mehr, als committet ist
 * Ob committet wurde, sagt der Vergleich des Commit-Hashes vor und nach der Session:
 * Der Arbeitsbaum ist vor der regulaeren Runde sauber, ein neuer Commit ist damit die
 * einzige Spur, die die Salvage-Session sicher hinterlaesst.
 */
async function versucheSalvage(top, args, sessionWahl, res, pruefung, vorgang) {
  const minuten = Math.ceil(vorpruefungFristMs() / 60_000);
  log(t("vorpruefungStart", { id: top.id, minuten }));
  standSetzen(top.id, "laeuft", t("standVorpruefung", { zeit: new Date().toISOString(), minuten }));
  const checks = verifyChecksForSalvage(ZUSTAND.config, top.id);
  if (!checks.ok) {
    // Kommando und Ausgabe dazu (Issue #668): Ohne sie stand hier ein Satz, der nur das
    // Urteil nannte. Wer nach dem Lauf sichtet, braucht den Befund — die letzten Zeilen sind
    // dieselbe Menge, die auch der Salvage-Prompt mitgibt.
    const tail = (checks.output || "").trim().split("\n").slice(-15).join("\n");
    const grund = checks.fristAbgelaufen
      ? t("grundVorpruefungFrist", { minuten })
      : grundCheckRot(checks.rotesKommando ?? t("unbenanntesKommando"), t("vorpruefung"));
    log(t("salvageNichtMoeglich", { grund }));
    if (tail) log(t("ausgabeRot", { tail }));
    return "nichtMoeglich";
  }
  log(t("salvageGestartet", { id: top.id }));
  const commitVorher = lastCommitHash();
  const rettung = await runSession(top.id, args, {
    prompt: salvagePrompt(top.id, checks.output, checks.formatFixCmd, checks.richtiggestellt ?? []),
    timeoutMs: SALVAGE_TIMEOUT_MS,
    // Derselbe Weg wie die regulaere Runde (Issue #665, erweitert um #711): Der Salvage
    // prueft deren Zwischenstand gegen das Issue. Ein anderes Modell beurteilte fremde
    // Arbeit nach anderem Massstab, und die Wahl galt der Karte, nicht der Betriebsart —
    // darum geht bei einer Kommando-Stufe auch die Kommandozeile mit.
    // Der Strom wie in der regulaeren Runde und in der Kette (Issue #871): `sessionStart`
    // haengt `--output-format stream-json` nur bei `args.verbose || opts.stream` an, und
    // `runProcess` misst unter derselben Bedingung. Ohne das Feld lief die Rettung unter
    // `--verbose no` ohne Strom, und ihre Kennzahlen fehlten im Verbrauch der Einheit —
    // entgegen der Zusage in docs/dokumentation.md, dass weder die Datei noch die
    // Kennzahlen an einem Flag haengen.
    stream: true,
    ...sessionWahl,
    // Der Rettungsversuch ist ein eigener Anlauf der Umsetzung (Issue #2488, E9): gelungen nur,
    // wenn er die Karte sauber nach In review gebracht hat.
    ...umsetzungsVorgang(top, vorgang),
    extraEnv: { NIGHT_SALVAGE: "1" },
  });
  const salvaged = abh.board("issue", "list", "--status", "in_review").some((i) => Number(i.id) === Number(top.id));
  const reste = abh.gitReste();
  vorgangAbschliessen(rettung?.vorgang, { gelungen: salvaged && reste.length === 0 });
  if (salvaged && reste.length === 0) {
    log(t("salvageErfolg", { commit: lastCommitHash(), id: top.id }));
    SALVAGE_GELUNGEN = true;
    // EIN Satz zum Zeitabbruch der regulaeren Runde, nicht der volle Vermerk (Plan #974,
    // E11): Kein Stand-Abschnitt und keine Empfehlung — an einer fertigen Karte ist nichts
    // zu teilen, und wer den Abbruch nach dem Lauf einordnen will, braucht hier nur die Auskunft,
    // dass die Uhr und nicht die Arbeit die regulaere Runde beendet hat. `ZEITLIMIT_BEENDET`
    // bleibt aus demselben Grund ungesetzt (E8).
    //
    // Der Befund muss durchgereicht werden: `behandleDirtyRunde` kehrt bei `erfolg` sofort
    // zurueck und erreicht seinen eigenen `rundenGrund`-Aufruf nie.
    const zeitlimitSatz = rundenGrund(res, pruefung) === grundZeitlimit()
      ? t("salvageZeitlimit", { grund: grundZeitlimit(), grenze: grenzeText(grenzeMinuten(res)) })
      : "";
    abh.board("issue", "comment", String(top.id), "--text", nachtlauf("salvageKommentar", { zeitlimit: zeitlimitSatz }));
    return "erfolg";
  }
  // Der Grund traegt den Protokollsatz woertlich. Wo der Satz die Reste bereits nennt,
  // waere ein zweites `resteText` dieselbe Liste ein zweites Mal — nur beim engen
  // "kein Commit"-Satz kommt sie hier dazu, denn auch er braucht beim Sichten die Namen.
  const commitNachher = lastCommitHash();
  const committet = commitNachher !== commitVorher;
  let satz;
  let grund;
  let kommentar;
  if (salvaged) {
    satz = t("salvageWiderspruch", { id: top.id, reste: resteText(reste) });
    grund = satz;
    kommentar = nachtlauf("salvageWiderspruchKommentar");
  } else if (committet) {
    satz = t("salvageUnvollstaendig", { id: top.id, commit: commitNachher, reste: resteText(reste) });
    grund = satz;
    kommentar = nachtlauf("salvageUnvollstaendigKommentar", { commit: commitNachher });
  } else {
    // Ohne Commit und ohne Zug liegt nur der Arbeitsbaum da (Issue #1089, E14): Kein harter
    // Stopp mehr, der Aufrufer sichert die Reste im Stash, und der Lauf geht weiter. Die
    // beiden Faelle darueber bleiben harter Stopp — dort kann ein Commit unvollstaendig sein.
    const satzOhne = t("salvageGescheitert", { id: top.id });
    log(`  ${satzOhne}`);
    SALVAGE_GRUND = satzOhne;
    return "ohneCommit";
  }
  log(`  ${satz}`);
  // Kein harter Stopp mehr (Issue #2888, Plan #2858, E21): Grund und Kommentar werden HIER
  // gemerkt, der Aufrufer sichert die Reste im Stash und legt die Karte ins Backlog. Den Lauf
  // beendet nur noch ein misslungener Stash. Der Commit bleibt lokal liegen; der Kommentar nennt ihn.
  SALVAGE_GRUND = grund;
  SALVAGE_KOMMENTAR = kommentar;
  return "gescheitert";
}

/**
 * Die Buchung eines Anlaufs der Umsetzung fuer `runSession` (Issue #2488, Plan #2481, E5, E7):
 * Stufe `UMSETZUNG`, Karte das Paket, Einheit unter Variante B die der Kette (`vorgang.einheit`),
 * sonst das Paket. Den Ausgang kennt erst der Aufrufer, er schliesst den Vorgang ab.
 */
function umsetzungsVorgang(top, vorgang) {
  return { vorgangStufe: "UMSETZUNG", vorgangKarte: top.id, vorgangEinheit: vorgang?.einheit ?? top.id };
}

// Die Gruende einer Runde ohne Ergebnis (Issue #668).
//
// Woertliche Konstanten, weil Tests per Regex auf sie pruefen und weil sie in drei
// Ausgaben zugleich erscheinen: Protokoll, Board-Kommentar und `grund` des
// Ergebnisstands. Eine zweite Fassung an einer der drei Stellen waere eine zweite
// Wahrheit ueber denselben Vorgang.
//
// Sie beantworten die Frage, die der bisherige Text offenliess: nicht WAS der Runner
// vorgefunden hat — "nicht in In review UND Working Tree dirty" —, sondern WARUM. Die
// naechsten Schritte sind je Fall verschieden: Ein `end_turn` ohne Commit ist eine
// Session, die auf etwas gewartet hat; ein Zeitlimit heisst, dass die Zeit ausging —
// warum, folgt nicht aus dem Abbruch und steht allenfalls im Vermerk unter
// `ZEITLIMIT_ANKER` am Arbeitspaket; ein `is_error` ist ein Abbruch; ein roter
// Pflichtcheck ist Arbeit am Code.
//
// In der Projektsprache (Issue #1487) und darum Funktionen: Der Text entsteht beim Aufruf, in
// der Sprache, die dann gilt — die Vergleiche darunter sehen so stets dieselbe Fassung.
const grundEndTurn = () => t("grundEndTurn");
const grundZeitlimit = () => t("grundZeitlimit");
const grundIsError = () => t("grundIsError");
const grundUnbekannt = () => t("grundUnbekannt");
// Die Bremse von `checks.mjs` hat die Sitzung beendet (Issue #1390, Plan #1386, E8) — vor der
// Zeitgrenze und nicht an ihr.
const grundFestgefahren = () => t("grundFestgefahren");
// Die Stille-Wache hat die Sitzung beendet (Issue #2886, Plan #2858, E5): ein Ausfall, keine Zeitgrenze.
const grundHaengend = () => t("grundHaengend");
const grundCheckRot = (kommando, quelle) => t("grundCheckRot", { kommando, quelle });

// --- Die wartende Sitzung (Plan #773, Issue #775) ---
//
// Der fuenfte Grund, und der einzige, der nicht aus einem Feld der CLI kommt, sondern aus
// dem, was die Sitzung zuletzt gesagt hat: Sie hat eine lange Arbeit angestossen, darauf
// gewartet und damit ihren Zug beendet — headless gibt es keinen Folge-Turn. Bis hierher
// sah dieser Ausgang aus wie ein regulaeres Ende ohne Commit, also wie Aufgeben.
//
// Woertlicher Text aus demselben Grund wie die vier darueber: Er erscheint in Protokoll,
// Board-Kommentar und `grund` des Ergebnisstands zugleich. Die Konstante traegt die Fassung
// beim Laden fuer Kette und Prueflauf; dieser Teil fragt die Funktion.
const grundWartend = () => t("grundWartend");
export const GRUND_WARTEND = grundWartend();

// Erkannt wird am Schlusstext, nicht am Werkzeug und nicht an der Zeit (Plan #773, A1).
// Die Muster sind benannt, weil sie zwei verschiedene Dinge beschreiben: das Warten auf
// eine selbst angestossene Arbeit — der Fall — und das Warten auf einen Menschen, das
// keiner ist. Eine Sitzung, die auf eine Antwort wartet, hat nichts verloren; ihre Frage
// steht am Board und der Halt-Weg hat sie schon verbucht.
//
// Ueberall `\b…\b`: Ohne Wortgrenze traefe das kurze "GO" der Ausnahmeliste in beliebigen
// Woertern (ALGOL, Logo) und zoege damit echte Faelle aus der Wertung — die Ausnahme hat
// Vorrang, also ist ein Fehltreffer dort teurer als einer in der Musterliste.
const WARTEN_MUSTER = [
  // Case-sensitiv (Issue #1207): Das Verb steht klein ("warte", "wartet", "warten") oder
  // gross am Satzanfang ("Warte", "Wartet"); "Warten" gross ist im Deutschen das
  // Substantiv ("begrenztes Warten auf eine Bedingung") und beschreibt keinen Zustand der
  // Sitzung. Die Versalform bleibt erkannt, wie vor der Schaerfung.
  /\b(?:warte[nt]?|Wartet?|WARTE[NT]?)\s+(?:auf|AUF)\b/,
  /\bl(?:ae|ä)uft\s+noch\b/i,
  // "sobald … fertig ist" — die beiden Woerter stehen selten direkt beieinander
  // ("sobald der Lauf durch ist"), darum eine begrenzte Spanne dazwischen und keine
  // Satzgrenze darin.
  /\bsobald\b[^.!?\n]{0,80}\b(?:fertig|durch)\b/i,
  /\bErgebnis\s+steht\s+noch\s+aus\b/i,
];

// "im Hintergrund" steht nicht in der Musterliste, weil die Wendung ueber den Zeitpunkt
// nichts sagt (Issue #819): Dieselben drei Woerter stehen im Rueckblick einer fertigen
// Sitzung ("die Checks liefen im Hintergrund durch, alles gruen"). Als eigenes Muster
// gewertet, endete eine erledigte Runde als abgebrochen und ihr Paket bekam den Vermerk
// der wartenden Sitzung. Sie zaehlt darum nur zusammen mit einem Warteverb im Praesens —
// das Praeteritum ("liefen") und ein Abschlusswort ("erledigt") bleiben draussen.
const HINTERGRUND_MUSTER = /\bim\s+Hintergrund\b/i;
const HINTERGRUND_PRAESENS_MUSTER = /\b(?:l(?:ae|ä)uft|laufen|warte[nt]?|noch\s+nicht\s+fertig)\b/i;

const WARTEN_AUSNAHME_MUSTER = [
  /\bAntwort\b/i,
  /\bR(?:ue|ü)ckmeldung\b/i,
  /\bFreigabe\b/i,
  // Case-sensitiv und ohne Bindestrich an den Raendern, waehrend die uebrigen Ausnahmen
  // `i` tragen: "GO" ist als kurzes Wort so unspezifisch, dass jede Lockerung es in
  // Bezeichnern treffen laesst ("Go-Test", "GO-Baustein") — und weil die Ausnahme Vorrang
  // hat, zoege jeder solche Treffer einen echten Wartefall aus der Wertung.
  /(?<![\w-])GO(?![\w-])/,
  /\bKl(?:ae|ä)rung\b/i,
  /\bReview\s+durch\b/i,
];

/**
 * Hat diese Sitzung auf eine selbst angestossene Arbeit gewartet (Plan #773, A2)?
 *
 * Reine Funktion neben `rundenGrund` und `istHalt`: nur Text hinein, nur Ja/Nein heraus —
 * kein Board, kein Dateisystem. Nur so ist die Zuordnung an Fixtures pruefbar, ohne einen
 * Lauf zu fahren.
 *
 * Gelesen wird ausschliesslich der Schlusstext. Eine Wartemeldung mitten im Strom bleibt
 * damit folgenlos: Wer spaeter fertig wird, sagt zum Schluss etwas anderes.
 *
 * Exportiert fuer die Tests.
 */
export function wartendeSession(text) {
  const s = typeof text === "string" ? text : "";
  if (s.trim() === "") return false;
  if (WARTEN_AUSNAHME_MUSTER.some((m) => m.test(s))) return false;
  if (HINTERGRUND_MUSTER.test(s) && HINTERGRUND_PRAESENS_MUSTER.test(s)) return true;
  return WARTEN_MUSTER.some((m) => m.test(s));
}

/**
 * Der Anker des Vermerks am Arbeitspaket (Plan #773, A8).
 *
 * Woertlich derselbe Text, den `implement-next` und `implement-done` nennen: Die Skills
 * weisen die naechste Sitzung an, ihn zu melden, statt stillschweigend auf halbem Weg
 * weiterzumachen. Zwei Fassungen waeren zwei Anker, und einer davon fuehrte ins Leere.
 *
 * Exportiert fuer die Tests und die Auswertungswege der Folgepakete.
 */
export const WARTEND_ANKER = anker("wartend");

// Mehr als 2.000 Zeichen Schlusstext sagen ueber den Stand nichts Neues, machen den
// Board-Kommentar aber unlesbar.
const WARTEND_STAND_MAX = 2000;

/**
 * Der Vermerk, den eine wartende Sitzung am Arbeitspaket hinterlaesst (Plan #773, A8).
 *
 * Reine Funktion: Schlusstext und die Pfade aus `gitReste()` hinein, Text heraus. Mehr
 * weiss der Runner nicht — eine Liste der angefangenen und nicht abgeschlossenen Schritte
 * waere geraten und saehe aus wie Wissen.
 *
 * Ist die Pfadliste leer, entfaellt der Abschnitt ersatzlos statt "keine" zu melden: Im
 * Rueckstellungsfall ist der Baum sauber, und eine Meldung ueber nichts ist keine.
 *
 * Einen Fall "Schlusstext fehlt" gibt es nicht — `leseErgebnisText` liefert bei leerem
 * Text `null`, und ohne Schlusstext erkennt `wartendeSession` den Fall gar nicht erst.
 *
 * Exportiert fuer die Tests und die Auswertungswege der Folgepakete.
 */
export function wartendVermerk(schlusstext, pfade = []) {
  const stand = String(schlusstext ?? "");
  const gekuerzt = stand.length > WARTEND_STAND_MAX
    ? t("gekuerzt", { stand: stand.slice(0, WARTEND_STAND_MAX), max: WARTEND_STAND_MAX })
    : stand;

  const teile = [
    grundWartend(),
    "",
    t("zuletztBekannt"),
    "",
    gekuerzt,
  ];

  if (Array.isArray(pfade) && pfade.length > 0) {
    // `resteText` kuerzt ab dem elften Eintrag auf Anzahl und die ersten zehn — dieselbe
    // Darstellung wie in jedem anderen Grund des Runners (night-11).
    teile.push("", t("imArbeitsverzeichnis"), "", resteText(pfade));
  }

  const po = poTeil("poWartendWas", "poWartendHandlung");
  return `${vermerkBauen({ kopf: anker("wartend"), ...po, einzelheiten: teile.join("\n") })}\n`;
}

/**
 * Der Anker des Zeitabbruch-Vermerks am Arbeitspaket (Plan #974, Issue #976).
 *
 * Neben `WARTEND_ANKER` und aus demselben Grund woertlich: Die implement-Skills weisen die
 * naechste Sitzung an, einen Vermerk unter diesem Anker zu melden, statt stillschweigend
 * auf halbem Weg weiterzumachen. Zwei Fassungen waeren zwei Anker, und einer fuehrte ins
 * Leere.
 */
export const ZEITLIMIT_ANKER = anker("zeitgrenze");

/**
 * Die Grenze in Minuten fuer den Vermerkstext (Issue #976).
 *
 * Fehlt sie, steht das da — eine erfundene Zahl an der Karte waere schlimmer als keine,
 * und "unbekannt" ist dieselbe Regel wie "nicht gemessen" statt 0. Nicht ganze Werte
 * behalten eine Nachkommastelle: Unter `NIGHT_TIMEOUT_MS` sind Grenzen unter einer Minute
 * ueblich, und "0 Minuten" waere falsch.
 */
function grenzeText(grenzeMin) {
  if (typeof grenzeMin !== "number" || !Number.isFinite(grenzeMin)) return t("grenzeUnbekannt");
  return t("minuten", { anzahl: Number.isInteger(grenzeMin) ? grenzeMin : grenzeMin.toFixed(1) });
}

/**
 * Die wirksame Grenze dieser Runde in Minuten — oder `null` (Issue #977).
 *
 * Aus `res.timeoutMs`, das `runSession` seit Issue #976 fuehrt, und NICHT aus
 * `args.timeoutMin`: Gerechnet hat die Runde mit dem einen Wert, den `runSession`
 * bestimmt hat — `NIGHT_TIMEOUT_MS`, `opts.timeoutMs` oder das Flag. Eine zweite
 * Herleitung aus dem Flag laege an genau den Stellen daneben, an denen es darauf ankommt.
 *
 * Fehlt das Feld, bleibt es bei `null`; `grenzeText` macht daraus "Grenze nicht bekannt"
 * statt einer erfundenen Zahl.
 */
function grenzeMinuten(res) {
  const ms = res?.timeoutMs;
  return typeof ms === "number" && Number.isFinite(ms) ? ms / 60000 : null;
}

/**
 * Der Vermerk, den ein Zeitabbruch am Arbeitspaket hinterlaesst (Plan #974, Issue #976).
 *
 * Reine Funktion wie `wartendVermerk`: die wirksame Grenze, das Ergebnis des
 * `fortschrittBeobachter` und die Pfade aus `gitReste()` hinein, Text heraus. Wer ihn an
 * die Karte schreibt, entsteht im Folgepaket.
 *
 * `fortschritt` traegt drei unterscheidbare Zustaende, und alle drei stehen verschieden im
 * Text: `null` heisst "nicht beobachtet" (kein Strom — die Kommando-Stufe, ein Lauf ohne
 * `stream`), eine leere Liste heisst "nichts gemeldet", und eine gefuellte traegt den
 * Stand. Die beiden ersten zusammenzufassen waere dieselbe Luege wie eine 0 fuer einen
 * fehlenden Messwert.
 *
 * Der Schlusstext fehlt hier strukturell: Am Zeitlimit wird die Sitzung samt Prozessgruppe
 * gekillt, ein `result`-Ereignis kommt nie an, und `leseErgebnisText` liefert `null`. Was
 * die Sitzung unterwegs gesagt hat, ist alles, was bleibt.
 *
 * Exportiert fuer die Tests und die Verdrahtung des Folgepakets.
 */
export function zeitlimitVermerk(grenzeMin, fortschritt, pfade = []) {
  const zeilen = Array.isArray(fortschritt?.zeilen) ? fortschritt.zeilen : null;

  const stand = [];
  if (zeilen === null) {
    stand.push(t("nichtBeobachtet"));
  } else if (zeilen.length === 0) {
    stand.push(t("keineAuskunft"));
  } else {
    stand.push(...zeilen);
    const gesehen = fortschritt.gesehen;
    if (typeof gesehen === "number" && gesehen > zeilen.length) {
      // Ohne diesen Satz saehe eine gekappte Liste wie die ganze aus.
      stand.push("", t("gekappt", { gesehen, anzahl: zeilen.length }));
    }
  }

  const teile = [
    t("zeitlimitGrund", { grund: grundZeitlimit(), grenze: grenzeText(grenzeMin) }),
    t("zeitlimitUhr"),
    "",
    t("eigeneAuskunft"),
    "",
    ...stand,
    "",
    t("naechsterSchritt"),
    "",
    t("empfehlung"),
    "",
    // Kriterium 5 des Fachplans: Der Abbruch ist ein Befund ueber die Uhr und keiner ueber
    // das Paket. Wer ihn als "zu gross geschnitten" liest, hat die Ursache geraten.
    t("ursache"),
  ];

  if (Array.isArray(pfade) && pfade.length > 0) {
    // Wie bei `wartendVermerk`: ohne Pfade entfaellt der Abschnitt ersatzlos, statt "keine"
    // zu melden — und `resteText` kuerzt lange Listen wie in jedem anderen Grund des Runners.
    teile.push("", t("imArbeitsverzeichnis"), "", resteText(pfade));
  }

  const po = poTeil("poZeitgrenzeWas", "poZeitgrenzeHandlung");
  return `${vermerkBauen({ kopf: anker("zeitgrenze"), ...po, einzelheiten: teile.join("\n") })}\n`;
}

/**
 * Der Anker des Vermerks an einem festgefahrenen Paket (Issue #1390, Plan #1386, E9) — neben
 * `ZEITLIMIT_ANKER` und aus demselben Grund woertlich: Die implement-Skills nennen ihn.
 */
export const FESTGEFAHREN_ANKER = anker("festgefahren");

/**
 * Der Vermerk, den eine Bremsung am Arbeitspaket hinterlaesst (Issue #1390, Plan #1386, E9).
 *
 * Reine Funktion wie `zeitlimitVermerk`: die Angaben der Bremse `{ pruefung, fehler,
 * versuche }`, die Laufzeit bis zum Abbruch und die Grenze in Minuten hinein, Text heraus.
 * Den Ort der gesicherten Aenderungen nennt er nicht — den Stash-Namen haengt `resteSichern`
 * an (Review-Fund 4, Issue #2295); bei sauberem Baum (`sauber`) sagt er selbst, dass nichts zu sichern
 * war. Eine fehlende Angabe steht als "nicht bekannt" da, nie als erfundener Wert.
 */
export function festgefahrenVermerk(info, laufzeitMin, grenzeMin, sauber = false) {
  const unbekannt = t("nichtBekannt");
  const versuche = Number.isInteger(info?.versuche) ? t("versucheGleich", { anzahl: info.versuche }) : unbekannt;
  const laufzeit = laufzeitMin === null || laufzeitMin === undefined || laufzeitMin === "" ? unbekannt : t("minuten", { anzahl: laufzeitMin });
  const teile = [
    t("festgefahrenGrund", { grund: grundFestgefahren() }),
    "",
    t("festgefahrenPruefung", { wert: info?.pruefung || unbekannt }),
    t("festgefahrenFehler", { wert: info?.fehler || unbekannt }),
    t("festgefahrenVersuche", { wert: versuche }),
    t("festgefahrenLaufzeit", { wert: laufzeit }),
    t("festgefahrenGrenze", { wert: grenzeText(grenzeMin) }),
    "",
    t("keinRettungsversuch"),
  ];
  if (sauber) teile.push("", t("nichtsGesichert"));
  const po = poTeil("poFestgefahrenWas", "poFestgefahrenHandlung");
  return `${vermerkBauen({ kopf: anker("festgefahren"), ...po, einzelheiten: teile.join("\n") })}\n`;
}

/**
 * Warum hat diese Runde nichts abgeschlossen (Issue #668)?
 *
 * Reine Funktion ueber dem Ergebnis von `runSession` und der Pruef-Zusammenfassung der
 * Session, damit die Zuordnung an Fixtures pruefbar ist. Die Reihenfolge ist die
 * Rangfolge: Das Zeitlimit schlaegt alles, weil ein gekillter Baum ueber seinen
 * `stop_reason` nichts mehr sagt; danach der Abbruch; danach ein roter Pflichtcheck der
 * Session, weil er konkreter ist als jedes Ende; zuletzt das regulaere Ende.
 *
 * Der Grund der wartenden Sitzung (Plan #773, A4) sitzt hinter dem roten Pflichtcheck und
 * vor `end_turn`: Er VERFEINERT das regulaere Ende und loest es nicht ab — eine Sitzung,
 * die regulaer endet, ohne zu warten, behaelt `GRUND_END_TURN`. Ein anderer `stop_reason`
 * sagt ueber den Ausgang zu wenig, um den Fall zu behaupten.
 *
 * Die Bremse steht vor dem Zeitlimit (Issue #1390): Sie beendet die Sitzung auf demselben
 * Weg, und ein `SIGTERM` laese sich sonst als Zeitabbruch.
 *
 * Exportiert fuer die Tests.
 */
export function rundenGrund(res, pruefung) {
  if (res?.festgefahren) return grundFestgefahren();
  // Vor dem Zeitlimit (Issue #2886): Die Stille-Wache beendet auf demselben Weg.
  if (res?.haengend) return grundHaengend();
  if (res?.error?.code === "ETIMEDOUT" || res?.signal === "SIGTERM") return grundZeitlimit();
  const kennzahlen = leseKennzahlen(res?.stdout);
  if (kennzahlen?.isError === true) return grundIsError();
  if (pruefung?.zustand === "rot") return grundCheckRot(pruefung.rotesKommando ?? t("unbenanntesKommando"), t("quelleSession"));
  if (kennzahlen?.stopReason === "end_turn") {
    return wartendeSession(leseErgebnisText(res?.stdout)) ? grundWartend() : grundEndTurn();
  }
  return grundUnbekannt();
}

/**
 * Der Vermerk zu einem Grund — oder `null`, wenn dieser Grund keinen traegt (Issue #977).
 *
 * Zwei der Gruende haben einen eigenen Text am Paket: die wartende Sitzung (Plan #773) und
 * der Zeitabbruch (Plan #974). Sie hier zusammenzuführen hat einen Grund: Beide Zweige der
 * Auswertung — Rueckstellung bei sauberem Baum und Fehlschlag bei unsauberem — treffen
 * dieselbe Wahl, und zwei Fassungen davon liefen auseinander. Der Aufrufer entscheidet
 * allein, WIE er den Vermerk setzt: als ganzen Kommentar oder angehaengt an seinen eigenen.
 *
 * `pfade` reicht durch: Im Rueckstellungszweig ist der Baum sauber und die Liste leer, im
 * Fehlschlag-Zweig traegt sie die Reste. Beide Vermerke lassen den Abschnitt bei leerer
 * Liste ersatzlos weg.
 */
/**
 * Der Grund, der eine Rueckstellung bei SAUBEREM Baum benennt — oder `null` (Issue #977).
 *
 * Nur zwei der Gruende erscheinen hier: die wartende Sitzung und der Zeitabbruch. Die
 * uebrigen (is_error, roter Pflichtcheck, regulaeres Ende) bleiben stumm — in diesem Zweig
 * ist der Baum sauber, und der bisherige Rueckstellungstext war fuer sie nie falsch.
 *
 * Die Wartend-Erkennung bleibt bei `wartendeSession` und wechselt NICHT zu `rundenGrund`:
 * Die beiden sind nicht deckungsgleich — `rundenGrund` liefert `GRUND_WARTEND` nur bei
 * `stopReason === "end_turn"` —, und ein stiller Wechsel aenderte das Verhalten von
 * night-55. `rundenGrund` wird allein fuer den Zeitlimit-Fall befragt.
 *
 * Die Reihenfolge entscheidet nichts, sie macht nur sichtbar, dass beides zugleich nicht
 * eintreten kann: Am Zeitlimit wird die Sitzung samt Prozessgruppe gekillt,
 * `leseErgebnisText` liefert `null`, und ohne Schlusstext ist `wartendeSession` nie wahr.
 */
function rueckstellungsGrund(res, pruefung) {
  // Die Bremse zuerst (Issue #1390, Review-Fund 2): Sie endet wie am Zeitlimit.
  if (res?.festgefahren) return grundFestgefahren();
  if (res?.haengend) return grundHaengend();
  if (wartendeSession(leseErgebnisText(res?.stdout))) return grundWartend();
  if (rundenGrund(res, pruefung) === grundZeitlimit()) return grundZeitlimit();
  return null;
}

// `minutes` traegt nur der Vermerk der Bremse (Issue #1390): Er nennt die Laufzeit bis zum
// Abbruch, und ein leeres `pfade` heisst dort, dass der Baum sauber war.
function rundenVermerk(grund, res, pfade = [], minutes = null) {
  if (grund === grundFestgefahren()) return festgefahrenVermerk(res.festgefahren, minutes, grenzeMinuten(res), pfade.length === 0);
  if (grund === grundWartend()) return wartendVermerk(leseErgebnisText(res?.stdout), pfade);
  if (grund === grundZeitlimit()) return zeitlimitVermerk(grenzeMinuten(res), res?.fortschritt, pfade);
  return null;
}

/**
 * Der Halt mit unsauberem Baum (Issue #572, beide Arten seit #1050, E12) — `null`, wenn die
 * Session keinen Halt hinterliess, sonst `hardStop`. Steht VOR dem Salvage: Dessen Auftrag
 * lautet, einen passenden Stand zu committen und die Karte nach In review zu schieben — an
 * einer angehaltenen Karte waere das genau der halbfertige Stand, den der Halt verworfen hat.
 *
 * `kit:klaeren` gilt wie bisher schon am Label allein, der geschuetzte Halt an seinem
 * vollstaendigen Nachweis — sein Label kann fehlen (E11).
 */
function haltMitUnsauberemBaum(top, minutes, vorher) {
  // Frisch gelesen: `top` stammt aus der Ready-Liste VOR der Session und kennt das
  // Label nicht, das die Session selbst gesetzt hat.
  const nachher = abh.board("issue", "get", String(top.id));
  const haltArt = hatKlaerenLabel(nachher) ? "klaeren" : istHalt(vorher, nachher);
  if (!haltArt) return null;
  const label = kitLabel("klaeren", "kit:clarify");
  const befund = haltArt === "klaeren" ? t("haltBefundKlaeren", { label }) : t("haltBefundGeschuetzt");
  const satz = t("haltUnsauber", { minuten: minutes, id: top.id, befund });
  log(`  ${satz}`);
  const getan = haltArt === "klaeren" ? t("haltGetanKlaeren", { label }) : t("haltGetanGeschuetzt");
  abh.board("issue", "comment", String(top.id), "--text", vermerkBauen({ was: t("poHaltUnsauber"), handlungen: null, einzelheiten: nachtlauf("haltUnsauberKommentar", { getan }) }));
  merkeHartenStopp("harterStopp", `${satz} ${resteText(abh.gitReste())}`);
  return "hardStop";
}

/**
 * Die Runde hat nichts abgeschlossen und den Baum veraendert (Issue #404). Bis Issue
 * #1089 der vierte harte Stopp; seitdem gehen die Reste in den Stash, und der Lauf geht
 * weiter (E14). Harter Stopp bleibt der Halt mit unsauberem Baum; eine Rettung, die
 * committet oder gezogen hat, geht seit Issue #2888 (Plan #2858, E21) ebenso in den Stash.
 *
 * Zuerst bekommt der Salvage seinen einen Versuch. Erst wenn der nicht moeglich war
 * — rote Checks —, gilt die regulaere Fehlschlag-Meldung. Ein GESCHEITERTER Salvage
 * hat seine Begruendung dagegen schon protokolliert und kommentiert; die Zeile hier
 * waere die zweite zum selben Fall.
 *
 * Die wartende Sitzung (Plan #773, night-56) wird in BEIDEN Fehlschlag-Wegen vermerkt,
 * nicht nur im Fehlschlag-Zweig unten: Bei `gescheitert` kehrt die Funktion vor
 * `rundenGrund` zurueck, und ohne den eigenen Griff dort entstuende der Befund nur fuer
 * die Haelfte der Faelle. Geprueft wird allein der Schlusstext der REGULAEREN Runde —
 * die Salvage-Session hat mit night-27 bereits drei eigene Endzustaende samt Grund, und
 * ein zweites Urteil ueber denselben Vorgang waere eine zweite Wahrheit.
 *
 * Mit dem Stash geht das Issue ins Backlog (Issue #1089): Bliebe es in Ready, zoege der Lauf
 * es erneut. Vom zurueckgestellten Ticket unterscheiden es Laufstand `abgebrochen` und
 * Kommentar, die beide den Stash nennen. Beim harten Stopp bleibt es liegen, wo es ist.
 *
 * Den Ausschluss der angehaltenen Karte (Issue #572) prueft der Aufrufer vorher, seit
 * Issue #1050 in `haltMitUnsauberemBaum` — er braucht die Karte vor der Session.
 */
async function behandleDirtyRunde(top, args, minutes, salvageAttempted, res, pruefung, sessionWahl, vorgang) {
  // Vor Salvage und Stash (Issue #1051, E20): Scheiterte die Session am Schutz einer Datei und
  // vermerkte keinen Halt, haelt der Runner das Paket selbst an.
  const auffang = geschuetztAuffangen(top, res, minutes);
  if (auffang) return auffang;
  // Die Bremse (Issue #1390, E9): kein Salvage — er liefe nur erneut gegen dieselbe rote
  // Pruefung —, sondern gleich der Stash.
  if (res?.festgefahren) return festgefahrenSichern(top, minutes, res);
  if (!salvageAttempted.has(String(top.id))) {
    salvageAttempted.add(String(top.id));
    const salvage = await versucheSalvage(top, args, sessionWahl, res, pruefung, vorgang);
    if (salvage === "erfolg") return "erfolg";
    // Klasse und Grund hat versucheSalvage bereits gemerkt — hier bleibt nur der Ausgang.
    // Ohne Commit (Issue #1089, E14) dieselben Vermerke, danach der Stash statt des Stopps.
    if (salvage === "gescheitert" || salvage === "ohneCommit") return salvageGescheitert(top, salvage, res, pruefung);
  }
  // Der Grund steht VOR dem Zustand (Issue #668): Wer nach dem Lauf sichtet, liest zuerst,
  // warum die Runde nichts abgeschlossen hat, und danach, was der Runner vorgefunden hat.
  // Der Zustandstext bleibt erhalten — er war nie falsch, nur unvollstaendig.
  const grund = rundenGrund(res, pruefung);
  // `rundenGrund` traegt den Fall der wartenden Sitzung bereits mit seiner Rangfolge —
  // ein zweiter Aufruf von `wartendeSession` hier waere eine zweite Herleitung desselben
  // Befunds, ohne Zeitlimit, Abbruch und roten Pflichtcheck davor.
  const wartend = grund === grundWartend();
  if (wartend) WARTEND_BEENDET = true;
  // Derselbe Griff fuer den Zeitabbruch (Issue #977): Der Grund steht schon heute im Text,
  // neu sind Auskunft, Empfehlung und Ursachen-Vorbehalt des Vermerks.
  if (grund === grundZeitlimit()) ZEITLIMIT_BEENDET = true;
  const satz = t("fehlschlagDirty", { minuten: minutes, id: top.id, grund });
  log(`  ${satz}`);
  // Der Vermerk ERWEITERT den Kommentar, anders als im Rueckstellungsfall: Dort ist er
  // die ganze Botschaft, hier folgt ihm der Fehlschlag (Issue #2295) — mit den Pfaden aus
  // `gitReste()`, denn der Baum ist unsauber.
  const vermerk = rundenVermerk(grund, res, abh.gitReste());
  return resteSichern(top, `${satz} ${resteText(abh.gitReste())}`, nachtlauf("fehlschlagDirtyKommentar", { grund }), vermerk);
}

/** Merkt die Bremse fuer die Einheit (Issue #1390, E8) — erst, wenn der Ausgang feststeht. */
function festgefahrenMerken(res) {
  const { pruefung, fehler, versuche } = res.festgefahren;
  FESTGEFAHREN = { pruefung, fehler, versuche, zeitgrenzeMs: res.timeoutMs ?? null };
}

/**
 * Die gebremste Runde mit unsauberem Baum (Issue #1390, Plan #1386, E9): `resteSichern`
 * unveraendert — Stash `nachtrest #<id> <lauf>`, Kommentar mit dem Stash am Ende, Backlog; misslingt
 * der Stash, harter Stopp. Nur die Rueckgabe `abgebrochen` wird zu `festgefahren`.
 */
function festgefahrenSichern(top, minutes, res) {
  const { pruefung } = res.festgefahren;
  const satz = t("festgefahrenDirty", { minuten: minutes, id: top.id, grund: grundFestgefahren(), pruefung });
  log(`  ${satz}`);
  const vermerk = rundenVermerk(grundFestgefahren(), res, abh.gitReste(), minutes);
  const ausgang = resteSichern(top, `${satz} ${resteText(abh.gitReste())}`,
    nachtlauf("festgefahrenKommentar", { grund: grundFestgefahren() }), vermerk);
  if (ausgang !== "abgebrochen") return ausgang;
  festgefahrenMerken(res);
  return "festgefahren";
}

// Die Werkzeuge, mit denen eine Session Dateien schreibt. Abweisungen anderer Werkzeuge —
// vor allem `Bash` durch den Hook `bash-pruefen` — stehen in derselben Liste und zaehlen
// hier nicht.
const SCHREIBWERKZEUGE = new Set(["Write", "Edit", "MultiEdit", "NotebookEdit"]);

/**
 * Ein Pfad mit aufgeloesten Verweisen, auch wenn die Datei oder ihre Ordner (noch) fehlen:
 * aufgeloest wird der naechste vorhandene Vorfahre, der Rest haengt woertlich daran. Sonst
 * stuende unter macOS `/var/…` neben `/private/var/…`, und kein Pfad laege im Baum.
 */
function echterPfad(pfad) {
  let kopf = resolve(pfad);
  const rest = [];
  while (!existsSync(kopf) && dirname(kopf) !== kopf) {
    rest.unshift(basename(kopf));
    kopf = dirname(kopf);
  }
  try {
    return join(realpathSync(kopf), ...rest);
  } catch {
    return resolve(pfad);
  }
}

/** Die `permission_denials` einer Zeile des Streams, wenn sie eine `result`-Zeile ist, sonst `[]`. */
function abweisungenDerZeile(zeile) {
  if (!zeile.includes("permission_denials")) return [];
  try {
    const ereignis = JSON.parse(zeile);
    return ereignis?.type === "result" && Array.isArray(ereignis.permission_denials) ? ereignis.permission_denials : [];
  } catch {
    return [];
  }
}

/**
 * Die Pfade, deren Schreibanfrage die Session abgewiesen bekam (Issue #1051, Beleg an Issue
 * #1042): aus `permission_denials` der `result`-Zeilen des `stream-json`, je Eintrag mit
 * `tool_name` eines Schreibwerkzeugs und `tool_input.file_path`. Relativ zum Arbeitsbaum der
 * Session, damit sie gegen die Sperrliste der Projektwurzel gelesen werden koennen; ein Pfad
 * ausserhalb des Baums faellt weg. Reine Funktion ueber den Text.
 */
export function abgewieseneSchreibpfade(stream, baum = process.cwd()) {
  const wurzel = echterPfad(baum);
  const pfade = [];
  for (const d of String(stream ?? "").split("\n").flatMap(abweisungenDerZeile)) {
    const datei = d?.tool_input?.file_path ?? d?.tool_input?.notebook_path;
    if (!SCHREIBWERKZEUGE.has(d?.tool_name) || typeof datei !== "string") continue;
    const rel = relative(wurzel, echterPfad(isAbsolute(datei) ? datei : join(wurzel, datei)));
    if (rel && !rel.startsWith("..") && !isAbsolute(rel)) pfade.push(rel.replaceAll('\\', '/'));
  }
  return [...new Set(pfade)];
}

/**
 * Der Auffang aus E20 (Issue #1051): Traegt der Stream der Session eine abgewiesene
 * Schreibanfrage auf einen geschuetzten Pfad, sichert der Runner den Zwischenstand im Stash,
 * zieht die Karte nach Backlog, vermerkt den Halt wie der Rueckfall der Skills (Label, dann
 * Anker-Kommentar mit dem Ort des Zwischenstands) und macht mit dem naechsten Paket weiter.
 * `null`, wenn kein solcher Pfad abgewiesen wurde oder sich der Baum nicht sichern liess —
 * dann greift der Bestand (Salvage, Stash oder harter Stopp).
 */
function geschuetztAuffangen(top, res, minutes) {
  const pfade = abgewieseneSchreibpfade(res?.stdout);
  if (pfade.length === 0) return null;
  const id = String(top.id);
  const pruef = abh.boardRoh("issue", "check-protected", id, ...pfade.flatMap((p) => ["--path", p]));
  const abgewiesen = (pruef.json?.treffer ?? []).filter((t) => t.zeile === GESCHUETZT_ABGEWIESEN);
  if (abgewiesen.length === 0 || !pruef.json?.kommentar) return null;

  const { ok, name, meldung } = abh.resteInStash(top);
  if (!ok) {
    log(t("auffangNichtMoeglich", { id, meldung }));
    return null;
  }
  const dateien = [...new Set(abgewiesen.map((t) => t.pfad))].join(", ");
  log(t("auffang", { minuten: minutes, id, dateien, name }));
  abh.board("issue", "move", id, "backlog");
  geschuetztAmBoardVermerken(top, { kommentar: t("zwischenstand", { kommentar: pruef.json.kommentar, name }) });
  HALT_ART = "geschuetzt";
  return "angehalten";
}

/**
 * Die Rettung ist gescheitert (`gescheitert`) oder blieb ohne Commit (`ohneCommit`, Issue
 * #1089): erst die Vermerke der regulaeren Runde, dann der Stash (seit Issue #2888 in beiden Faellen).
 */
function salvageGescheitert(top, salvage, res, pruefung) {
  const schlusstext = leseErgebnisText(res?.stdout);
  if (wartendeSession(schlusstext)) {
    WARTEND_BEENDET = true;
    // Vorangestellt, nicht ersetzt: Der night-27-Grund ist die konkretere Auskunft
    // ueber das, was nach dem Lauf im Arbeitsverzeichnis liegt, und war nie falsch — zwei
    // Vorgaenge sind zu berichten: warum die regulaere Runde nichts hinterliess, und
    // was der Salvage vorfand.
    SALVAGE_GRUND = `${grundWartend()}; ${SALVAGE_GRUND}`;
    abh.board("issue", "comment", String(top.id), "--text", wartendVermerk(schlusstext, abh.gitReste()));
  } else if (rundenGrund(res, pruefung) === grundZeitlimit()) {
    // Derselbe eigene Griff wie fuer die wartende Sitzung darueber, und aus demselben
    // Grund (Issue #977): Dieser Zweig kehrt zurueck, bevor der Fehlschlag-Zweig unten
    // mit `rundenGrund` erreicht ist — ohne ihn entstuende der Befund nur fuer die
    // Haelfte der Faelle. Der Stopp-Grund bleibt unangetastet: Der night-27-Satz
    // benennt, was nach dem Lauf im Arbeitsverzeichnis liegt, der Zeitabbruch steht im
    // Vermerk und am Feld `zeitlimitBeendet` der Einheit.
    //
    // `else if`, nicht ein zweites `if`: Zeitlimit und wartend schliessen einander aus
    // (am Zeitlimit kommt kein `result`-Ereignis an, `leseErgebnisText` liefert `null`),
    // und zwei Vermerke zu derselben Runde waeren zwei Wahrheiten ueber sie.
    ZEITLIMIT_BEENDET = true;
    abh.board("issue", "comment", String(top.id), "--text",
      zeitlimitVermerk(grenzeMinuten(res), res?.fortschritt, abh.gitReste()));
  }
  // Mit Commit oder Zug wie ohne (Issue #2888, E21): die Reste in den Stash, die Karte ins Backlog.
  const grund = salvage === "gescheitert" ? SALVAGE_GRUND : `${SALVAGE_GRUND} ${resteText(abh.gitReste())}`;
  return resteSichern(top, grund, SALVAGE_KOMMENTAR ?? nachtlauf("salvageOhneCommitKommentar"));
}

/**
 * Die Pfade der Reste, wie `gitReste()` sie zaehlt — aus `git status -z`, damit Leerzeichen,
 * Anfuehrungszeichen und Umbenennungen (beide Pfade) heil ankommen.
 */
function restPfade(cwd = process.cwd()) {
  const res = spawnSync("git", ["status", "--porcelain", "-z", ...gitRestePathspec(gitResteAusnahmen(ZUSTAND.config))], { encoding: "utf-8", cwd });
  if (res.status !== 0) return [];
  const teile = res.stdout.split("\0").filter(Boolean);
  const pfade = [];
  let i = 0;
  while (i < teile.length) {
    pfade.push(teile[i].slice(3));
    // Eine Umbenennung traegt ihren alten Pfad als naechsten Eintrag.
    if (/^[RC]/.test(teile[i])) pfade.push(teile[i + 1]);
    i += /^[RC]/.test(teile[i]) ? 2 : 1;
  }
  return pfade;
}

/** Der Name des Stashs, in dem die Reste eines abgebrochenen Pakets liegen (E14). */
const nachtrestName = (id, lauf) => `nachtrest #${id} ${lauf ?? "ohne-lauf"}`;

/**
 * Legt die Reste eines Pakets in den Stash `nachtrest #<id> <lauf>`. Gesichert wird genau,
 * was `gitReste()` als Rest zaehlt — samt unversionierter Dateien, ohne Journal, Protokoll und
 * Board-Dateien. `ok` erst, wenn der Baum danach sauber ist. `cwd` ist der Baum, dessen Reste
 * gesichert werden: die Hauptkopie oder die Arbeitskopie eines Pakets (Issue #3086) — der Stash
 * gehoert dem Repository und ist aus jeder seiner Arbeitskopien sichtbar.
 */
function resteInStash(top, cwd = process.cwd()) {
  const name = nachtrestName(top.id, ZUSTAND.LAUF_STEMPEL);
  // Die Pfade einzeln und woertlich, nicht die Ausschluesse als Pathspec: `git stash push`
  // bricht ab, sobald ein Ausschluss auf eine ignorierte Datei zeigt.
  // Ohne Pfad kein Aufruf: `git stash push` ohne Pathspec saehe alles, auch Journal und Protokoll.
  const pfade = restPfade(cwd);
  const res = pfade.length > 0
    ? spawnSync("git", ["stash", "push", "--include-untracked", "-m", name, "--", ...pfade.map((p) => `:(literal)${p}`)], { encoding: "utf-8", cwd })
    : { status: 1, stderr: t("keinePfade") };
  if (res.status === 0 && abh.gitClean(cwd)) return { ok: true, name };
  return { ok: false, name, meldung: ersteZeile(res.stderr || res.stdout || "Exit " + res.status) };
}

/**
 * Sichert die Reste eines gescheiterten Pakets im Stash (Issue #1089, Plan #1079 E14) und
 * legt die Karte nach Backlog: Der Lauf geht weiter, und das naechste Paket baut nicht auf
 * halben Aenderungen auf. Laesst sich der Baum so nicht saeubern, bleibt es beim harten
 * Stopp: Weiterbauen auf einem unsauberen Baum ist genau das, was der Stash verhindern soll.
 */
function resteSichern(top, grund, kommentar, vermerk = null) {
  const { ok, name, meldung } = abh.resteInStash(top);
  if (!ok) {
    const satz = t("stashGescheitert", { id: top.id, meldung });
    log(`  ${satz}`);
    abh.board("issue", "comment", String(top.id), "--text", t("stashGescheitertKommentar", { kommentar }));
    merkeHartenStopp("harterStopp", `${satz} ${grund}`);
    return "hardStop";
  }
  log(t("stashGesichert", { id: top.id, name }));
  // Die herausgenommene Arbeit steht in der Sammelmeldung (Issue #2888, E21; Fachplan #2855, Kriterium 6).
  laufMeldung({ regel: "kaputter-stand", gegenstand: t("kaputterStandGegenstand", { id: top.id }),
    text: t("kaputterStandMeldung", { id: top.id, name }) });
  const text = t("stashKommentar", { kommentar, name });
  // Der Vermerk zuerst (Issue #2295, E5): Er traegt Anker und Teil fuer den PO, der Ort der
  // Sicherung gehoert ans Ende der Einzelheiten.
  abh.board("issue", "comment", String(top.id), "--text", vermerk ? `${vermerk}\n${text}` : text);
  abh.board("issue", "move", String(top.id), "backlog");
  ABBRUCH_GRUND = t("abbruchGrund", { grund, name });
  return "abgebrochen";
}

/**
 * Wertet aus, was eine Implementierungs-Runde hinterlassen hat (Issue #404).
 *
 * Rueckgabe: `"erfolg"`, `"fehlschlag"`, `"hardStop"`, `"angehalten"` (Issue #572),
 * `"abgebrochen"`, `"festgefahren"` (Issue #1390) oder `"deferred"`. Die Worte sind die Zaehler des Laufs; der Unterschied zwischen
 * ihnen ist das Signal, das nach dem Lauf gelesen wird.
 */
/**
 * Der Mangel am Nachweis, oder `null` — Grund fuer Log und Board in einem.
 *
 * `geprueft` und `leeresPaket` sind Erfolg wie bisher; die drei uebrigen Zustaende
 * sind es nicht. Jeder traegt seinen eigenen Text: #463 verlangt, dass der Betreiber
 * den Grund von Absturz und Infrastrukturfehler unterscheiden kann, und der
 * generische "Session ohne In-review-Ergebnis" leistet das nicht.
 */
function nachweisMangel(pruefung) {
  const zustand = pruefung?.zustand;
  if (zustand === "ungeprueft") {
    return t("nachweisFehlt");
  }
  if (zustand === "unlesbar") {
    return t("nachweisUnlesbar", { fehler: pruefung.fehler });
  }
  if (zustand === "rot") {
    return t("nachweisRot", { kommando: pruefung.rotesKommando, ergebnis: pruefung.rotesErgebnis });
  }
  return null;
}

/**
 * Der Grund, aus dem werteRunde ein Paket zuruecklegt (Issue #488).
 *
 * Ein Text fuer Board-Kommentar und Ergebnisstand: Zwei Formulierungen desselben
 * Vorgangs waeren zwei Wahrheiten darueber, warum das Paket liegen blieb.
 */
const deferredGrund = () => t("deferredGrund");

/**
 * Der Grund, aus dem eine Runde ohne jede Board-Aenderung endet (Issue #927).
 *
 * Eine EIGENE Konstante neben `DEFERRED_GRUND`, nicht dessen zweite Verwendung: Die
 * Faelle sind verschieden — dort wurde ein Zustand gelesen und war nicht `in_review`,
 * hier ist er unbekannt —, und ihr Text ist das Einzige, woran die Sichtung nach dem Lauf sie
 * unterscheidet. Ein nicht lesbarer Zustand ist keine Aussage ueber die Spalte, also
 * folgt ihm auch keine Rueckstellung.
 */
const zustandUnlesbarGrund = () => t("zustandUnlesbar");

/**
 * Uebersetzt den Rueckgabewert von werteRunde in die Felder der Einheit (Issue #488).
 *
 * Die Woerter der Zaehler (`deferred`, `hardStop`) und das Vokabular des
 * Ergebnisstands (`zurueckgestellt`, `harterStopp`) bleiben getrennt: Die Zaehler
 * gehoeren dem Textprotokoll und den bestehenden Tests, die Einheit dem Leitstand.
 */
/**
 * Das Feld `wartendBeendet` fuer die Einheit — oder gar keines (Issue #776).
 *
 * Die eine Stelle, an der alle drei Auswertungswege des Plans #773 ihren Befund in die
 * Einheit bringen. Ohne den Fall bleibt das Feld WEG statt `false` zu tragen: Dieselbe
 * Linie wie bei den nicht gemessenen Feldern des Ergebnisstands — ein `false` behauptete
 * eine Messung, die es nicht gab, und eine Zaehlung ueber mehrere Laeufe kaeme auf
 * dieselbe Zahl, egal ob gemessen wurde oder nicht.
 *
 * `ausgang` ruehrt es nicht an: Ausgang und Weiterlauf haengen am Zustand des
 * Arbeitsverzeichnisses und nicht an diesem Fall.
 */
function wartendFelder() {
  return WARTEND_BEENDET ? { wartendBeendet: true } : {};
}

/**
 * Das Feld `zeitlimitBeendet` fuer die Einheit — oder gar keines (Issue #977).
 *
 * Dieselbe Anlage wie `wartendFelder` darueber und aus demselben Grund: Ohne den Fall
 * bleibt das Feld WEG statt `false` zu tragen. Ein `false` behauptete eine Messung, die es
 * nicht gab, und eine Zaehlung ueber mehrere Laeufe kaeme auf dieselbe Zahl, egal ob
 * gemessen wurde oder nicht. Die Auswertung der Zielmarke (Issue #978) liest genau dieses
 * Feld, um Zeitabbrueche aus ihren Mittelwerten herauszuhalten.
 */
function zeitlimitFelder() {
  return ZEITLIMIT_BEENDET ? { zeitlimitBeendet: true } : {};
}

/**
 * Das Feld `festgefahren` fuer die Einheit — oder gar keines (Issue #1390, Plan #1386, E8):
 * Pruefung, Fehler, Versuche und die Zeitgrenze der Runde. Die Laufzeit bis zum Abbruch ist
 * das vorhandene `dauerMs`; die geschaetzte gesparte Zeit rechnet der Bericht.
 */
function festgefahrenFelder() {
  return FESTGEFAHREN ? { festgefahren: FESTGEFAHREN } : {};
}

function ausgangsFelder(ausgang) {
  if (ausgang === "deferred") return { ausgang: "zurueckgestellt", grund: deferredGrund(), grundArt: "ohneInReview" };
  if (ausgang === "hardStop") return { ausgang: "harterStopp" };
  // Das Paket ist an sich selbst gescheitert, seine Reste liegen im Stash (Issue #1089).
  if (ausgang === "abgebrochen") return { ausgang, grund: ABBRUCH_GRUND, grundArt: "sonst" };
  // Die Bremse hat die Sitzung beendet (Issue #1390, E8) — ein eigener Ausgang.
  if (ausgang === "festgefahren") return { ausgang, grund: grundFestgefahren(), grundArt: "sonst" };
  // Die Stille-Wache hat die Sitzung beendet (Issue #2886) — ein eigener Ausgang.
  if (ausgang === "haengend") return { ausgang, grund: grundHaengend(), grundArt: "sonst" };
  // `angehalten` braucht keinen eigenen Zweig (Issue #572): Der Default liefert
  // `{ ausgang: "angehalten" }`, und einen Grund traegt der Halt nicht — er steht
  // als Kommentar der Session an der Karte, und eine zweite Fassung waere eine
  // zweite Wahrheit ueber denselben Vorgang.
  return { ausgang };
}

/**
 * Hat die Session einen VOLLSTAENDIG nachgewiesenen Halt hinterlassen (Issue #572)?
 *
 * Drei Spuren muessen zusammenkommen — die vierte, der saubere Arbeitsbaum, hat der
 * Dirty-Guard beim Aufrufer bereits geprueft. Das Label allein genuegt ausdruecklich
 * nicht: Eine Session kann nach dem Label und vor Kommentar oder Move abbrechen, und
 * der Infrastruktur-Guard laesst ein Timeout absichtlich passieren. Fehlt eine Spur,
 * faellt die Runde auf den bisherigen Rueckstellungsweg zurueck.
 *
 * Gewertet wird nur, was WAEHREND der Session hinzukam — ueber `neueKommentare`,
 * dieselbe Funktion, die auch der Review-Modus benutzt. Ein Zeitstempel wird nicht
 * herangezogen: Ein Zeitfenster belegt keine Urheberschaft (Issue #568).
 *
 * Rueckgabe ist die ART des Halts (Issue #1050, Plan #987, E12): `"klaeren"` fuer eine
 * Stopp-Frage (`kit:klaeren` samt `HALT_FOLGESATZ`), `"geschuetzt"` fuer eine Session, die
 * erst beim Schreiben am Schutz scheiterte (`GESCHUETZT_ANKER` in einem neuen Kommentar),
 * sonst `null`. Das Label ist fuer den geschuetzten Halt keine Spur: Es kann nach E11
 * fehlen, wenn es am Board nicht angelegt ist. Wer beide Arten zu einem `true` faltete,
 * meldete nach dem Lauf eine Entscheidung, wo eine Handlung wartet.
 */
export function istHalt(vorher, nachher) {
  if (nachher?.status !== "backlog") return null;
  const neue = neueKommentare(vorher, nachher).map(String);
  if (hatKlaerenLabel(nachher) && neue.some((text) => HALT_FOLGESAETZE.some((satz) => text.includes(satz)))) return "klaeren";
  if (neue.some((text) => text.includes(GESCHUETZT_ANKER))) return "geschuetzt";
  return null;
}

/** Die Logzeile nach `istHalt`, je Art des Halts (Issue #1050). */
const HALT_LOG_TEXT = { klaeren: "haltLogKlaeren", geschuetzt: "haltLogGeschuetzt" };

/** Der Laufstand eines angehaltenen Pakets, je Art des Halts (Issue #1050). */
const HALT_STAND_TEXT = { klaeren: "haltStandKlaeren", geschuetzt: "haltStandGeschuetzt" };

/**
 * Wertet eine gelaufene Runde aus. Die Angaben kommen als EIN Objekt statt als acht
 * Parameter (Sonar S107): Die einzige Aufrufstelle uebergibt ohnehin die Felder einer
 * Runde, und benannt gelesen kann keine zwei von ihnen die Reihenfolge vertauschen.
 *
 * Exportiert fuer die Tests: Mit eingesetztem Board und git pruefen sie die Auswertung im
 * selben Prozess (Plan #1199, E6).
 */
export async function werteRunde({ top, res: sitzung, minutes, args, salvageAttempted, pruefung, vorher, sessionWahl, vorgang }) {
  // Die Bremse (Issue #1390, Plan #1386, E7): aus dem Strom (`res.festgefahren`), sonst —
  // ohne Strom — aus der Zusammenfassung, die die Sitzung hinterliess.
  const res = sitzung?.festgefahren ? sitzung : { ...sitzung, festgefahren: bremseAusZusammenfassung(top.id) };
  // Die abgelaufene Anmeldung (Issue #2373) liegt an keiner Karte und betraefe jede weitere
  // Sitzung ebenso: harter Stopp, die Karte bleibt, wo sie liegt, auch ein Commit und Reste
  // im Baum. Ein Rettungsversuch scheiterte an derselben Anmeldung.
  if (anmeldungGescheitert(res.stdout)) {
    const satz = t("anmeldungAbgelaufen", { minuten: minutes, id: top.id });
    merkeHartenStopp("umgebung", `${satz} ${resteText(abh.gitReste())}`);
    anhaltenVermerken(satz, { regel: REGEL_ANMELDUNG });
    return "hardStop";
  }
  // Der Zustand kommt vom Einzelabruf an der Karte, nicht aus der Sammelliste
  // `issue list --status in_review` (Issue #927): Im Lauf night-run-2026-09-25-061517
  // fuehrte die Liste eine Karte nicht, die nachweislich in In review stand — die
  // Session hatte sie dorthin gezogen, gruen geprueft und committet —, und der Runner
  // stellte ein fertiges Paket zurueck. `leseKarte` fragt dort, wo die Antwort
  // eindeutig ist; denselben Weg geht der Ketten-Pfad in `paketeAbschliessen`.
  const kartenStatus = abh.leseKarte(top.id)?.status ?? null;
  // Unbekannter Zustand: KEINE Board-Mutation. Aus fehlendem Wissen eine
  // Rueckstellung zu machen ist genau der Fehlgriff, den dieses Paket behebt. Der
  // Ausgang ist `fehlschlag` — das Wort des Laufs fuer "Karte bleibt, Commit bleibt,
  // weiter"; WARUM sie bleibt, sagt allein diese Log-Zeile.
  if (kartenStatus === null) {
    log(t("unlesbarLog", { minuten: minutes, id: top.id, grund: zustandUnlesbarGrund() }));
    return "fehlschlag";
  }
  if (kartenStatus === "in_review") return werteInReview(top, minutes, pruefung);

  // Infrastruktur-Guard (Issue #149): Exit != 0 ohne Timeout heisst, das CLI selbst
  // ist gescheitert (Auth abgelaufen, Fehlkonfiguration) — mit dem Issue ist nichts
  // falsch. Harter Stopp ohne Kommentar und ohne Backlog-Move, sonst raeumt eine
  // kaputte Umgebung die ganze Ready-Spalte leer.
  //
  // Seit Issue #1088 (E13) nur noch, wenn die Sitzung kein Ereignis gemeldet hat, und erst
  // nach dem einen Versuch in runSession: Eine Sitzung, die zustande kam und mit Exit
  // ungleich 0 endete, ist ein Paketfehler und geht den Weg jeder Runde ohne Ergebnis.
  // Die Kommando-Stufe meldet keine Ereignisse und bleibt beim harten Stopp.
  // Eine gebremste Sitzung zaehlt wie ein Zeitlimit (Issue #1390): Sie kann erst auf SIGKILL
  // enden und ist dann kein gescheiterter Sitzungsstart.
  const timedOut = res.error?.code === "ETIMEDOUT" || res.signal === "SIGTERM" || Boolean(res.festgefahren) || Boolean(res.haengend);
  const kommando = Boolean(sessionWahl?.kommando);
  if (!timedOut && (res.error || res.status !== 0) && (kommando || !hatSitzungsereignis(res.stdout))) {
    const exitInfo = exitText(res);
    const detail = (res.stderr || res.stdout || "").trim().split(/\r?\n/).slice(0, 3).join(" | ");
    const kopf = t("infrastruktur", { minuten: minutes, exit: exitInfo, id: top.id });
    log(`  ${kopf}`);
    if (detail) log(`  ${t("cliMeldung", { detail })}`);
    // Beide Protokollzeilen, in derselben Reihenfolge (Issue #558): Die CLI-Meldung ist
    // hier das Einzige, was den Ausfall benennt — exitInfo allein sagt nur, dass es ihn gab.
    merkeHartenStopp("umgebung", detail ? `${kopf}\n${t("cliMeldung", { detail })}` : kopf);
    anhaltenVermerken(detail ? t("startGescheitertDetail", { exit: exitInfo, detail }) : t("startGescheitert", { exit: exitInfo }));
    return "hardStop";
  }

  if (!abh.gitClean()) return haltMitUnsauberemBaum(top, minutes, vorher) ?? behandleDirtyRunde(top, args, minutes, salvageAttempted, res, pruefung, sessionWahl, vorgang);

  // Der Halt-Zweig (Issue #572) — NACH dem Infrastruktur- und dem Dirty-Guard und VOR
  // der Rueckstellung. Ein abgestuerztes CLI und ein unsauberer Baum sind auch dann
  // kein Halt, wenn das Label steht. Hier ist der Halt kein Fehler: eigene Log-Zeile,
  // kein Board-Kommentar und kein Move — beides hat die Session bereits getan.
  const haltArt = istHalt(vorher, abh.board("issue", "get", String(top.id)));
  if (haltArt) {
    HALT_ART = haltArt;
    log(t("angehalten", { text: t(HALT_LOG_TEXT[haltArt]), id: top.id, minuten: minutes }));
    return "angehalten";
  }

  return stelleRundeZurueck(top, res, minutes, pruefung);
}

/**
 * Die ausgeloeste Bremse aus der Zusammenfassung der Sitzung, `{ pruefung, fehler, versuche }`
 * oder `null` (Issue #1390, E7) — der Rueckfall fuer eine Sitzung ohne Strom, deren Ende der
 * Runner nicht selbst gesehen hat. `checks.mjs` schreibt das Feld nur unbeaufsichtigt.
 */
function bremseAusZusammenfassung(issueId) {
  const ausgeloest = abh.lesePruefung(issueId).roh?.festgefahren?.ausgeloest;
  if (!ausgeloest || typeof ausgeloest.pruefung !== "string") return null;
  const { pruefung, fehler, versuche } = ausgeloest;
  return { pruefung, fehler: typeof fehler === "string" ? fehler : "", versuche: Number.isInteger(versuche) ? versuche : null };
}

/**
 * Der Erfolgspfad: Die Karte steht in In review (Issue #404, herausgezogen in #927).
 *
 * Steht getrennt von `werteRunde`, seit dort mit dem unlesbaren Zustand eine dritte
 * Verzweigung hinzukam: Die Auswertung liest sich sonst als eine Folge von Guards, in
 * deren erstem Zweig zwei weitere Guards stecken.
 */
function werteInReview(top, minutes, pruefung) {
  log(t("erfolg", { minuten: minutes, commit: lastCommitHash(), id: top.id }));
  // Rest-Guard (Issue #152): Eine erfolgreiche Runde muss den Tree sauber
  // hinterlassen. Unkommittete Reste (z. B. Temp-Dateien) wuerden die
  // Diagnose der Folgerunde verfaelschen und koennten sie faelschlich als
  // dirty hart stoppen — darum hier stoppen, wo die Ursache noch klar ist.
  // Seit Issue #2888 (Plan #2858, E21) kein harter Stopp mehr: Die Reste gehen in den Stash, die
  // Karte ins Backlog, der Lauf nimmt die naechste. Den Lauf beendet nur ein misslungener Stash.
  const reste = abh.gitReste();
  if (reste.length > 0) {
    const satz = t("resteNachErfolg", { id: top.id });
    log(`  ${satz}`);
    return resteSichern(top, `${satz} ${resteText(reste)}`, nachtlauf("resteNachErfolgKommentar", { commit: lastCommitHash() }));
  }
  // Nachweis-Guard (Issue #471): NACH dem Rest-Guard und nur hier, im
  // In-review-Pfad. Stuende er weiter oben, griffe er auch fuer eine Karte in
  // Ready — und weil die Karte dabei liegen bleibt, zoege die naechste Iteration
  // dasselbe Issue erneut, bis MAX_ITERATIONS erschoepft ist. Dazu bekaeme ein
  // gescheiterter CLI-Start (Infrastruktur-Guard, #149) den Kommentar "keine
  // Pruefung gefahren", und der Dirty-Guard waere umgangen.
  const mangel = nachweisMangel(pruefung);
  if (mangel) {
    log(t("ohneNachweisLog", { minuten: minutes, id: top.id, mangel }));
    abh.board("issue", "comment", String(top.id), "--text", nachtlauf("ohneNachweisKommentar", { mangel }));
    return "fehlschlag";
  }
  return "erfolg";
}

/**
 * Der Rueckstellungsweg: kein In-review-Ergebnis, Arbeitsbaum sauber, kein Halt
 * (Issue #488, um die wartende Sitzung erweitert in #776).
 *
 * Steht getrennt von `werteRunde`, seit der Zweig zwei Faelle unterscheidet — die
 * Auswertung liest sich sonst als eine Folge von Guards mit einem Schluss, der selbst
 * wieder verzweigt.
 *
 * Der Fall der wartenden Sitzung (Plan #773) VERFEINERT die Rueckstellung und loest sie
 * nicht ab: Ausgangsart, Backlog-Move und Weiterlauf haengen am Zustand des
 * Arbeitsverzeichnisses, und der ist hier sauber. Anders ist nur, was die Sichtung nach dem Lauf liest —
 * ein Text, der den Fall benennt, statt eine geordnete Rueckstellung zu behaupten.
 */
function stelleRundeZurueck(top, res, minutes, pruefung) {
  const grund = rueckstellungsGrund(res, pruefung);
  // Die Bremse bei sauberem Baum (Issue #1390, E9): kein Stash, derselbe Vermerk, der selbst
  // sagt, dass nichts zu sichern war — und ein eigener Ausgang statt der Rueckstellung.
  if (grund === grundFestgefahren()) {
    log(t("festgefahrenSauber", { minuten: minutes, id: top.id, grund, pruefung: res.festgefahren.pruefung }));
    abh.board("issue", "comment", String(top.id), "--text", rundenVermerk(grund, res, [], minutes));
    abh.board("issue", "move", String(top.id), "backlog");
    festgefahrenMerken(res);
    return "festgefahren";
  }
  if (grund === grundWartend()) WARTEND_BEENDET = true;
  if (grund === grundZeitlimit()) ZEITLIMIT_BEENDET = true;
  // Der Grund steht VOR dem Zustand — dieselbe Ordnung wie im Dirty-Zweig (Issue #668):
  // erst warum die Runde nichts abgeschlossen hat, dann was der Runner vorgefunden hat.
  const grundTeil = grund ? t("rueckstellungGrund", { grund }) : "";
  log(t("rueckstellungLog", { minuten: minutes, id: top.id, grund: grundTeil }));
  // Der Vermerk IST der Kommentar: Er traegt seinen Grund bereits im Wortlaut, und ein
  // vorangestelltes zweites Mal waere dieselbe Aussage doppelt. Ohne Pfade — in diesem
  // Zweig ist der Baum sauber, und eine Meldung ueber nichts ist keine.
  const vermerk = rundenVermerk(grund, res);
  abh.board("issue", "comment", String(top.id), "--text", vermerk ?? nachtlauf("deferredGrund"));
  abh.board("issue", "move", String(top.id), "backlog");
  // Die haengende Sitzung (Issue #2886, Plan #2858, E5) ist ein eigener Ausgang.
  return grund === grundHaengend() ? "haengend" : "deferred";
}

/**
 * Ein Paket, das an einem Gate haengenbleibt: Log, Board-Kommentar, Backlog — und
 * seine Einheit im Ergebnisstand (Issue #404, erweitert um #488).
 *
 * Die Einheit traegt denselben Text, der am Board haengt. Als blosser Zaehler bliebe
 * beim Sichten offen, WELCHES Issue an welchem Gate liegt.
 */
export function stelleAmGateZurueck(top, gate) {
  log(gate.log);
  // Beim geschuetzten Treffer erst der Move, dann Label und Kommentar (E11) — der Kommentar
  // ist der Halt-Text samt Label-Zeile, ein zweiter entsteht nicht.
  if (gate.art === "geschuetzt") {
    abh.board("issue", "move", String(top.id), "backlog");
    geschuetztAmBoardVermerken(top, gate);
    einheitErgaenzen(einheitAnlegen(top.id, top.title), { ausgang: "zurueckgestellt", grund: gate.log, grundArt: "sonst" });
    return;
  }
  // Die zweite Logzeile je Kreis (Issue #1063, E10) — die erste bleibt einzeilig wie bisher.
  for (const zeile of gate.kreisLog ?? []) log(zeile);
  // Der Befund-Block des Abhaengigkeits-Gates (Issue #1062, E10) nur hier, an der Karte.
  abh.board("issue", "comment", String(top.id), "--text", gateVermerk(gate));
  abh.board("issue", "move", String(top.id), "backlog");
  // Die Art des Grundes liest der Melder statt des Textes (Issue #1426); ein Gate ohne
  // eigene Art — Titel-Praefix, Review-Freigabe — ist `sonst`.
  einheitErgaenzen(einheitAnlegen(top.id, top.title), { ausgang: "zurueckgestellt", grund: gate.kommentar, grundArt: gate.grundArt ?? "sonst" });
  // Haengt das Paket an einem Paket, das in diesem Lauf abgebrochen ist, wartet es (E15) —
  // zusaetzlich zum Rueckstell-Kommentar, der unveraendert bleibt.
  const an = (gate.unmet ?? []).filter((n) => ABGEBROCHENE_PAKETE.has(Number(n)));
  if (an.length > 0) standSetzen(top.id, "wartet", an.map((n) => t("haengtAn", { nummer: n })).join("\n"));
}

/**
 * Uebernimmt `night.stufen` und `night.stufenRegel` frisch von Platte in die Lauf-Config
 * (Issue #711, Plan #707, E19).
 *
 * Geschrieben wird in dieselbe `config`, mit der der Lauf ohnehin arbeitet: Eine zweite,
 * daneben gefuehrte Fassung der Einstellung waere eine zweite Wahrheit darueber, was
 * gerade gilt. Ein Feld, das auf Platte verschwunden ist, verschwindet auch hier — sonst
 * bliebe eine geloeschte Stufe bis zum Laufende aktiv.
 */
function stufenFelderAuffrischen() {
  // Aus der Quelle des Laufs (Issue #2988, Plan #2669, E5): im Kind des Kit-Stands dessen Datei.
  const lokalVon = ZUSTAND.CONFIG_PATH ? dirname(ZUSTAND.CONFIG_PATH) : null;
  const { stufen, stufenRegel, grund } = frischeStufenFelder(ZUSTAND.CONFIG_QUELLE ?? ZUSTAND.CONFIG_PATH, ZUSTAND.config, { lokalVon });
  if (grund) log(`  ${grund}`);
  ZUSTAND.config.night ??= {};
  for (const [feld, wert] of [["stufen", stufen], ["stufenRegel", stufenRegel]]) {
    if (wert === undefined) delete ZUSTAND.config.night[feld];
    else ZUSTAND.config.night[feld] = wert;
  }
}

/**
 * Die Hinweiszeile einer Runde zur Modellwahl, oder `null` (Issue #665, erweitert um #711
 * und #846).
 *
 * Sie erscheint nur, wenn es etwas zu sagen gibt — eine Stufe im Spiel oder ein Grund.
 * Ein Paket ohne beides protokolliert wie bisher nichts: Eine Zeile je Paket, die nur
 * "Modell des Laufs" wiederholt, machte die interessanten Zeilen unsichtbar.
 */
function rundenHinweis({ modell, herkunft, grund, stufe, stufeVerwendet, effort }) {
  if (!stufe && !grund) return null;
  const teile = [];
  if (stufe) teile.push(t("hinweisStufe", { stufe }));
  teile.push(modell ? t("hinweisModell", { modell, herkunft }) : t("hinweisKeinModell", { herkunft }));
  if (stufeVerwendet && stufeVerwendet !== stufe) teile.push(t("hinweisUeber", { stufe: stufeVerwendet }));
  // Nur wenn gesetzt (Issue #846): Ohne Gruendlichkeit bleibt die Zeile wortgleich mit
  // der von vorher — eine Stufe ohne `effort` faehrt mit der Voreinstellung der CLI, und
  // das ist keine Auskunft, die eine eigene Angabe verdient.
  if (effort) teile.push(t("hinweisEffort", { effort }));
  return grund ? `${teile.join(", ")} — ${grund}` : teile.join(", ");
}

/**
 * Ein Paket, dessen Stufe auf keiner Ebene startet (Issue #711, Kriterium 10).
 *
 * Fehlschlag und nicht Rueckstellung: Zurueckgestellt ist ein Paket, das an einem Gate
 * haengt oder dessen Session nichts abgeschlossen hat — hier ist die Einstellung des
 * Projekts unvollstaendig, und das soll beim naechsten Blick aufs Board als Fehlschlag sichtbar sein. Das Issue
 * wandert nach Backlog wie bei jeder Runde ohne Ergebnis; bliebe es in Ready, zoege die
 * naechste Iteration dasselbe Paket erneut, bis MAX_ITERATIONS erschoepft ist.
 */
function ohneSessionGescheitert(top, einheit, modellStand, started) {
  const grund = t("keineStufe", { stufe: modellStand.stufe, grund: modellStand.grund });
  log(t("ohneSessionLog", { id: top.id, grund }));
  abh.board("issue", "comment", String(top.id), "--text", nachtlauf("ohneSessionKommentar", { grund }));
  abh.board("issue", "move", String(top.id), "backlog");
  einheitErgaenzen(einheit, {
    ausgang: "fehlschlag",
    grund,
    grundArt: "sonst",
    dauerMs: Date.now() - started,
    commit: null,
    endStatus: abh.board("issue", "get", String(top.id)).status,
    // Ohne Session gibt es weder Pruefstand noch Kennzahlen. Beide Felder stehen trotzdem
    // da: Ein fehlendes Feld liesse offen, ob niemand gemessen hat oder ob nichts lief.
    pruefung: null,
    kennzahlen: null,
  });
  return "fehlschlag";
}

/**
 * Eine vollstaendige Runde: Session starten, auswerten, Einheit fuellen (Issue #488).
 *
 * Liefert den Ausgang aus `werteRunde` unveraendert zurueck — die Uebersetzung ins
 * Vokabular des Ergebnisstands passiert hier drin, die Zaehler des Aufrufers bleiben
 * bei ihren alten Woertern.
 */
export async function laufeRunde(top, args, salvageAttempted, pruefungen, vorgang) {
  // Jede Runde ist ein Schritt ihres Pakets mit eigenem Protokoll (Issue #1090, E16) —
  // die Salvage-Session derselben Runde schreibt mit hinein.
  const vorherLog = schrittBeginnen(top.id, "umsetzung");
  try {
    return await rundeLaufen(top, args, salvageAttempted, pruefungen, vorgang);
  } finally {
    schrittEnden(vorherLog);
  }
}

/**
 * Der Inhalt von `laufeRunde`, ganz im Protokoll ihres Schritts. `vorgang` (`{ einheit }`) nennt
 * unter Variante B die Einheit der Kette, an der die Anlaeufe stehen (Issue #2488, Plan #2481, E5);
 * ohne ihn stehen sie am Paket.
 */
async function rundeLaufen(top, args, salvageAttempted, pruefungen, vorgang) {
  // Die Einheit entsteht VOR der Session und wird sofort geschrieben: Bricht der Lauf
  // mitten in der Runde ab, steht das gezogene Paket trotzdem im Stand — mit ausgang
  // "unbekannt", was etwas anderes sagt als ein Fehlschlag.
  const commitVorher = lastCommitHash();
  const started = Date.now();
  // Der Laufstand des Pakets an der Paketkarte (Issue #1089, E2) — in Kette und
  // Umsetzungslauf gleich, denn beide gehen durch diese Runde.
  standSetzen(top.id, "laeuft", t("laeuftSeit", { zeit: new Date(started).toISOString() }));
  ABBRUCH_GRUND = "";
  SALVAGE_KOMMENTAR = null;
  // Vor dem Start verwerfen, direkt danach lesen (Issue #428): So zaehlt fuer eine
  // Session nur, was sie selbst geschrieben hat — und die Salvage-Session, die
  // weiter unten in werteRunde laufen kann, ist aussen vor.
  verwerfeZusammenfassung();
  // Ebenfalls vor dem Start: die Merker der wartenden Sitzung, des Zeitabbruchs und des Halts.
  rundenMerkerZuruecksetzen();
  // Die Karte VOR der Session, vollstaendig (Issue #572): Nur gegen diesen Stand
  // laesst sich sagen, welche Kommentare die Session selbst beigetragen hat — und nur
  // ein eigener Kommentar belegt den Halt. `top` stammt aus der Ready-Liste und
  // traegt den Body nicht in jeder Adapter-Fassung.
  const vorher = abh.board("issue", "get", String(top.id));
  // Die Einstellung frisch von Platte, unmittelbar vor diesem Paket (Issue #711, E19):
  // Eine Aenderung an den Stufen soll noch im selben Lauf wirken. Alles andere bleibt
  // beim Stand des Laufbeginns.
  stufenFelderAuffrischen();
  // Modell und Stufe dieser Karte (Issue #665, #711) — aus dem Body, den `vorher` ohnehin
  // traegt. Ein eigener `issue get` je Karte waere ein zweiter Aufruf gegen eine API, die
  // drosselt, fuer einen Wert, der bereits vorliegt.
  const modellStand = paketWahl({
    body: vorher?.body,
    einstellung: stufenEinstellung(ZUSTAND.config),
    erlaubteModelle: KIT_MODELLE,
    laufModell: args.model,
  });
  // Die Einheit entsteht erst hier, weil sie das Modell traegt — und das steht erst fest,
  // wenn der Body gelesen ist. Sie wird weiterhin VOR der Session geschrieben: Bricht der
  // Lauf mitten in der Runde ab, steht das gezogene Paket trotzdem im Stand.
  const einheit = einheitAnlegen(top.id, top.title, modellStand);
  const hinweis = rundenHinweis(modellStand);
  if (hinweis) log(t("hinweisZu", { id: top.id, hinweis }));

  // Kein startbarer Weg fuer die Stufe dieses Pakets (Issue #711, Kriterium 10): Das Paket
  // wird OHNE Session als Fehlschlag verbucht und der Lauf zieht das naechste. Der Rueckfall
  // auf das Modell des Laufs waere hier falsch — wer eine Stufe setzt, will dieses Paket auf
  // dieser Ebene laufen lassen. Und weil die Entscheidung vor dem ersten Arbeitsschritt
  // faellt, wird keine begonnene Umsetzung mit einem zweiten Modell wiederholt.
  if (!modellStand.startbar) {
    const ohne = ohneSessionGescheitert(top, einheit, modellStand, started);
    paketStandAbschliessen(top, ohne, einheit.grund);
    return ohne;
  }

  // Womit die Session startet (Issue #711): Modellname oder die Kommandozeile der Stufe.
  // Dasselbe Buendel geht spaeter an die Salvage-Session desselben Pakets — sie prueft den
  // Zwischenstand der regulaeren Runde und muss dafuer auf demselben Weg laufen.
  // `effort` gehoert ins selbe Buendel (Issue #846): Es ist die Gruendlichkeit der Stufe,
  // die auch das Modell gestellt hat, und die Salvage-Session desselben Pakets soll auf
  // demselben Weg laufen — mit demselben Modell und derselben Gruendlichkeit.
  const sessionWahl = modellStand.kommando
    ? { model: modellStand.modell, kommando: modellStand.kommando, stufenName: modellStand.stufenName, aufgabenstufe: modellStand.stufe }
    : { model: modellStand.modell, effort: modellStand.effort };
  // `stream` und `vordergrundCheck` seit Issue #668. Der Strom traegt `stop_reason`, an
  // dem der Grund-Praefix haengt — ohne ihn waere der Fall, den dieses Paket erkennbar
  // macht, in genau den Laeufen unsichtbar, die mit `--verbose no` fahren. `vordergrundCheck`
  // sperrt `Monitor` und hebt die Bash-Zeitlimits; beides gilt nur fuer die
  // Implementierungs-Runde.
  // Eine Fundkarte liegt in In progress statt Ready (Issue #3281): `KIT_FINDING_FIX` sagt es der Session
  // und `issue brief`, das die Karte dann dort erwartet.
  const fund = top.fundBehebung ? { extraEnv: { KIT_FINDING_FIX: "1" } } : {};
  const res = await runSession(top.id, args, { stream: true, vordergrundCheck: true, ...sessionWahl, ...umsetzungsVorgang(top, vorgang), ...fund });
  // Einmal lesen und durchreichen (Issue #471): Die Salvage-Session, die in
  // werteRunde laufen kann, wuerde die Datei sonst ueberschreiben, und der
  // zweite Lesevorgang bewertete ihren Lauf statt den der regulaeren Session.
  //
  // Der Commit dieser Session, sofort nach ihr (Issue #865): Er ist der Stand, zu dem
  // der Nachweis gehoeren muss. `commitNachher` weiter unten taugt dafuer nicht — es
  // steht hinter werteRunde und kann der Commit einer Salvage-Session sein.
  const commitDerSession = lastCommitHash();
  const pruefung = bewertePruefung(top.id, commitDerSession === commitVorher ? null : commitDerSession, ZUSTAND.config);
  pruefungen.push(pruefung);
  // Die gerundete Minutenangabe fuer die Textzeilen der Auswertung: Sie benennt die
  // Dauer der Implementierungs-Session und wird deshalb VOR werteRunde bestimmt.
  const minutes = ((Date.now() - started) / 60000).toFixed(1);

  const ausgang = await werteRunde({ top, res, minutes, args, salvageAttempted, pruefung, vorher, sessionWahl, vorgang });
  // Gelungen ist der Anlauf nur mit dem Ausgang `erfolg`, und nie, wenn erst der Rettungsversuch
  // ihn gebracht hat (Issue #2488, E9) — der hat seinen eigenen Vorgang abgeschlossen.
  vorgangAbschliessen(res.vorgang, { gelungen: ausgang === "erfolg" && !SALVAGE_GELUNGEN });
  // Die Rohdifferenz fuer den Ergebnisstand, NACH werteRunde (Issue #488, korrigiert im
  // Code-Review zu #924): In werteRunde kann eine Salvage-Session laufen, samt ihrer
  // Vorpruefungen. Vor dem Aufruf gemessen fehlte diese Zeit, und ein Paket mit langer
  // Rettung erschiene faelschlich unter der Zielmarke — die Quelle verlangt die Dauer
  // "bis zum bestandenen Abschluss, einschliesslich aller Pruefungen und Korrekturen".
  const dauerMs = Date.now() - started;
  // Unmittelbar nach der Auswertung (Issue #558): Die Guards kennen den Grund, aber
  // nicht die Einheit — hier liegt beides vor.
  if (ausgang === "hardStop") hefteStoppGrund(einheit);
  const commitNachher = lastCommitHash();
  einheitErgaenzen(einheit, {
    ...ausgangsFelder(ausgang),
    dauerMs,
    // Nur ein WIRKLICH neuer Hash zaehlt: Ein unveraenderter Stand hiesse sonst,
    // dem Paket den Commit des vorigen zuzuschreiben.
    commit: commitNachher === commitVorher ? null : commitNachher,
    endStatus: abh.board("issue", "get", String(top.id)).status,
    pruefung,
    kennzahlen: leseKennzahlen(res.stdout),
    // Der Umfang des Pakets (Issue #2392); ohne eigenen Commit nicht gemessen.
    umfang: {
      zeilen: paketUmfangMessen(process.cwd(), commitVorher, commitNachher === commitVorher ? null : commitNachher),
      schaetzung: umfangLesen(vorher?.body),
    },
    // Ganz hinten (Issue #776): Neue Felder haengen an, die bestehenden behalten Namen und
    // Reihenfolge — sie sind der Vertrag mit den Auswertungen.
    ...wartendFelder(),
    ...zeitlimitFelder(),
    // Die Art des Halts (Issue #1050), nur beim Halt — sonst WEG, wie die beiden davor.
    ...(ausgang === "angehalten" && HALT_ART ? { haltArt: HALT_ART } : {}),
    // Die Bremse (Issue #1390), nur beim Ausgang festgefahren — sonst WEG.
    ...festgefahrenFelder(),
  });
  paketStandAbschliessen(top, ausgang, rundenStandGrund(ausgang, { einheit, pruefung, res, commit: commitNachher }));
  return ausgang;
}

// Der Laufstand eines Pakets nach dem Ausgang seiner Runde (E2); alles Uebrige ist `abgebrochen`.
const RUNDEN_STAND = { erfolg: "fertig", angehalten: "wartet" };

/** Der Grund im Laufstand einer Runde, je Ausgang aus dem, was die Auswertung schon weiss. */
function rundenStandGrund(ausgang, { einheit, pruefung, res, commit }) {
  if (ausgang === "erfolg" && SALVAGE_GELUNGEN) return t("standSalvageErfolg", { commit });
  if (ausgang === "erfolg") return t("standErfolg", { zustand: pruefung?.zustand ?? "ungeprueft", commit });
  if (ausgang === "angehalten") return t(HALT_STAND_TEXT[HALT_ART ?? "klaeren"]);
  if (ausgang === "deferred") return t("standWeiter", { grund: rundenGrund(res, pruefung) });
  if (ausgang === "fehlschlag") return nachweisMangel(pruefung) ?? zustandUnlesbarGrund();
  // Mit Stash nennt ABBRUCH_GRUND ihn (Issue #1390); bei sauberem Baum bleibt der Grund allein.
  if (ausgang === "festgefahren") return ABBRUCH_GRUND || t("standWeiter", { grund: grundFestgefahren() });
  if (ausgang === "haengend") return t("standWeiter", { grund: grundHaengend() });
  return einheit.grund ?? ZUSTAND.STOPP_GRUND;
}

/**
 * Setzt den Laufstand eines Pakets zum Ende seiner Runde (Issue #1089, E2): `fertig` bei In
 * review mit Nachweis, `wartet` beim Halt, sonst `abgebrochen` mit Grund. Nach dem Anhalten
 * steht der Stand schon (E15). Ein abgebrochenes Paket merkt sich der Lauf fuer das Gate.
 */
function paketStandAbschliessen(top, ausgang, grund, po = null) {
  if (anhaltenLaeuft()) return;
  const zustand = RUNDEN_STAND[ausgang] ?? "abgebrochen";
  if (zustand === "abgebrochen") ABGEBROCHENE_PAKETE.add(Number(top.id));
  standSetzen(top.id, zustand, t("rundeBeendet", { ausgang, zeit: new Date().toISOString(), grund }), po ? { po } : {});
}

/**
 * Nimmt den Umsetzungs-Lock und meldet, was daraus wurde (Issue #696).
 *
 * Steht getrennt, damit die Schleife nur zwei Zeilen dafuer braucht: Sie ruft die Funktion
 * ueber `??=` genau einmal — vor der ersten Session — und liest danach nur noch `ok`.
 */
function lockVorErsterSession() {
  const lock = umsetzungLockNehmen(process.cwd());
  if (!lock.ok) log(t("umsetzungAusgelassen", { grund: lock.grund }));
  else if (lock.hinweis) log(lock.hinweis);
  return lock;
}

/**
 * Der Fall eines Laufs, dem Ready ausgegangen ist (Issue #887).
 *
 * Eine leere Spalte, die dieser Lauf selbst geraeumt hat, ist keine leere Spalte:
 * "Ready ist leer" schickte die Sichtung dann in die falsche Richtung.
 */
function fallLeeresReady(lauf) {
  return lauf.zaehler.deferred > 0
    ? { fall: "alleZurueckgestellt", daten: { anzahl: lauf.zaehler.deferred } }
    : { fall: "readyLeer", daten: {} };
}

/**
 * Vermerkt am Lauf, was ein nicht genommener Umsetzungs-Lock bedeutet (Issue #887).
 *
 * Die beiden Arten stehen fuer Verschiedenes (Issue #886): Ein belegter Lock ist ein
 * ruhiger Lauf neben einem anderen und endet ohne Paket; ein Schreibfehler ist eine
 * Stoerung der Umgebung und gehoert als harter Stopp gemeldet, nicht als ruhiger Lauf
 * weggeschrieben. Der Schreibfehler geht denselben Weg wie der Vorflug-Guard: Hier ist
 * kein Paket gezogen, der Grund gehoert deshalb an den Lauf und nicht an eine Einheit.
 *
 * Die Schleife ruft das und bricht danach ab — sie bricht also nicht ohne Auskunft ab.
 */
function lockFehlschlagVermerken(lauf) {
  if (lauf.lock.art === "schreibfehler") {
    merkeHartenStopp("umgebung", lauf.lock.grund);
    hefteStoppGrundAnLauf();
    lauf.hardStop = true;
    return;
  }
  lauf.ohneArbeit = { fall: "umsetzungBelegt", daten: { grund: lauf.lock.grund } };
}

/**
 * Ein Paket, das an einem Gate haengt, in der Schleife: Haelt ein anderer lebender Lauf die
 * Karte (Plan #1404, E5), bleibt sie unberuehrt in Ready und wird in diesem Lauf ausgelassen;
 * sonst stellt der Runner sie zurueck.
 */
function gateInSchleife(top, gate, lauf, ausgelassen) {
  if (gate.auslassen) {
    log(gate.log);
    ausgelassen.add(String(top.id));
    return;
  }
  stelleAmGateZurueck(top, gate);
  lauf.zaehler.deferred++;
}

/**
 * Die Runden des Umsetzungslaufs, eine nach der anderen.
 *
 * Fuehrt ihren Zustand in `lauf`, nicht ueber Rueckgaben: Bricht sie mit `break` ab — und
 * das tun vier harte Stopps —, muss der Aufrufer trotzdem wissen, wie weit sie kam.
 *
 * Kein `break` ohne Auskunft (Fachliche Quelle #880): Jedes Ende ohne Paket merkt sich
 * seinen Fall auf `lauf.ohneArbeit`, ausgewertet wird er EINMAL nach der Schleife. Dass
 * die Faelle hier nur gemerkt und nicht schon vermerkt werden, ist der Punkt: Ob der
 * Lauf ueberhaupt ohne Arbeit blieb, weiss erst der Aufrufer — und vier Stellen, die
 * dieselbe Frage beantworten, laufen auseinander.
 */
async function implementierungsSchleife(args, ctx, lauf) {
  let iterations = 0;
  // Karten, die ein anderer lebender Lauf haelt (Plan #1404, E5): Sie bleiben in Ready, und die
  // Schleife nimmt in diesem Lauf die naechste.
  const ausgelassen = new Set();
  Object.assign(LAUF_KONTEXT, { karte: null, kandidaten: () => umsetzungsKandidaten(ctx) });
  // An der Bremse des Taktgebers (Issue #3495) beginnt keine weitere Aufgabe.
  while (sitzungsGrenzeFrei(args, lauf) && !lauf.bremse && iterations < MAX_ITERATIONS) {
    iterations++;
    LAUF_KONTEXT.karte = null;
    const top = naechsteKarte(ctx, lauf, ausgelassen);
    if (!top) break;
    // Jenseits der gewaehlten Zahl bleibt die Karte unberuehrt in Ready (Plan #2393, A2): vor den
    // Gates, damit sie weder Kommentar noch Zug bekommt.
    if (!aufgabeDarfBeginnen(args, lauf, top.id)) {
      zurueckhalten(lauf, top.id, ausgelassen);
      continue;
    }
    // Ab hier ist es die Karte des Laufs: Ein Umgebungsfehler wird an ihr vermerkt (E13).
    LAUF_KONTEXT.karte = String(top.id);

    const gate = pruefeIssueGates(top);
    if (gate) {
      gateInSchleife(top, gate, lauf, ausgelassen);
      continue;
    }

    // Erst hier, nicht beim Eintritt: Ein Lauf, der an leerem Ready, am Routing-Label oder
    // an lauter Gates endet, setzt keine Umsetzung in Gang und darf keine Kette abhalten.
    lauf.lock ??= lockVorErsterSession();
    if (!lauf.lock.ok) {
      lockFehlschlagVermerken(lauf);
      break;
    }
    // Der feste Kit-Stand in der Hauptkopie (Issue #1102, A3): nach dem Zustands-Vorflug und
    // erst mit dem Lock — ein Lauf ohne ihn ueberschriebe die Kopie dessen, der gerade baut.
    kitStandInBaum(process.cwd());
    // Ein offener Integrationslauf des vorigen Laufs geht dem ersten Paket voraus (Issue #1984, E9).
    if (await gesperrtNachNachholen(lauf, top, ausgelassen)) continue;  // eslint-disable-line no-await-in-loop -- NOSONAR S9382: ein offener Integrationslauf geht dem Paket voraus; Pakete laufen einzeln

    lauf.sessions++;
    await taktgeberBegonnen(args, top.id, aufgabeBegonnen(args, lauf, top.id));  // eslint-disable-line no-await-in-loop -- NOSONAR S9382: der Eintrag gehoert zum Beginn der Karte
    log(t("session", { nummer: sessionNummer(args, lauf, top.id), max: args.max, id: top.id, titel: top.title }));
    const ausgang = await abh.runde(top, args, lauf.salvageAttempted, lauf.pruefungen);  // eslint-disable-line no-await-in-loop -- NOSONAR S9382: Pakete laufen einzeln in der Hauptkopie
    // Die Eintraege der Karte fuer die Sammelmeldung (Issue #2887, E4): aus Zusammenfassung und Bericht.
    eintraegeDerKarte(top.id, lauf.pruefungen.at(-1), ausgang === "erfolg");
    if (await laufEndetNachRunde(ausgang, args, lauf, top)) break;  // eslint-disable-line no-await-in-loop -- NOSONAR S9382: das Sichern gehoert zum Paket, vor dem naechsten
  }
}

// --- Die Zahl der Aufgaben eines Starts (Issue #2397, Plan #2393, A2, E4 bis E7) ---

/**
 * Darf die Karte noch beginnen? Mit der Kartenliste des Taktgebers nur, wenn die Bremse keinen Grund
 * nennt (Issue #3495); dann ohne `--max-tasks` immer; sonst, wenn sie in diesem Lauf schon
 * begonnen hat — ein weiterer Anlauf zaehlt nicht neu —, oder noch Platz unter der Zahl ist.
 */
export function aufgabeDarfBeginnen(args, lauf, id) {
  if (!bremseFrei(args, lauf)) return false;
  if (args.maxTasks == null) return true;
  return lauf.begonnen.has(String(id)) || lauf.begonnen.size < args.maxTasks;
}

/**
 * Die Bremse der dritten Ausbaustufe (Issue #3495, Plan #3487, E5; Fachplan #3367, Kriterien 7 und
 * 10): Mit gesetzter Kartenliste (`args.taktAufgaben`) fragt der Lauf vor jeder weiteren Sitzung den
 * Pro-Teil `pacer`. Nennt er einen Grund, steht er auf `lauf.bremse`, und keine Sitzung beginnt mehr;
 * Begonnenes laeuft zu Ende. Die Zeile im Protokoll steht einmal, bei der Tagesgrenze dazu der
 * Eintrag `kosten-taktgeber` in der Sammelmeldung und Grenze und Kosten an `aufgabenGrenze`.
 * Ohne Liste gilt keine Bremse.
 */
function bremseFrei(args, lauf) {
  if (!Array.isArray(args.taktAufgaben)) return true;
  if (lauf.bremse) return false;
  const bremse = abh.bremse(process.cwd());
  if (!bremse) return true;
  lauf.bremse = bremse;
  if (bremse.grund !== "tagesgrenze") {
    log(t(bremse.grund === "abgeschaltet" ? "bremseAbgeschaltetLog" : "bremseZustimmungLog"));
    return false;
  }
  const werte = { kosten: bremse.kostenUsd.toFixed(2), grenze: bremse.grenzeUsd.toFixed(2) };
  log(t("bremseTagesgrenzeLog", werte));
  if (ZUSTAND.LAUF?.aufgabenGrenze) ZUSTAND.LAUF.aufgabenGrenze.tagesgrenze = { grenzeUsd: bremse.grenzeUsd, kostenUsd: bremse.kostenUsd };
  laufMeldung({
    regel: "kosten-taktgeber", gegenstand: t("bremseTagesgrenzeGegenstand"), text: t("bremseTagesgrenzeMeldung"),
    grenze: `${werte.grenze} USD`, wert: `${werte.kosten} USD`,
  });
  return false;
}

/**
 * Schreibt der Karte beim Beginn ihrer Aufgabe in den Kommentar `## Taktgeber`, dass der Taktgeber
 * sie angestossen hat (Issue #3495, Plan #3487, E11), ueber `eintragSchreiben` aus dem Pro-Teil.
 * Nur mit Kartenliste und geladenem Teil; ein Fehler steht im Protokoll und haelt nichts an.
 */
async function taktgeberEintragSchreiben(id, eintrag) {
  if (!TAKTGEBER) return;
  const { resolveTracker } = await import("../board/adapter.mjs");
  await TAKTGEBER.eintragSchreiben(resolveTracker(ZUSTAND.config), String(id), eintrag);
}

/** Der Eintrag `begonnen` an der Karte (E11), nur beim ersten Beginn der Karte in diesem Lauf. */
async function taktgeberBegonnen(args, id, neu) {
  if (!neu || !Array.isArray(args.taktAufgaben)) return;
  const zeit = abh.jetzt().toISOString().replace(/\.\d{3}Z$/, "Z");
  try {
    await abh.taktgeberEintrag(id, { art: "begonnen", zeit, id: args.anstoss ?? args.pacer ?? "?" });
  } catch (err) {
    log(t("taktgeberEintragFehlt", { id, fehler: ersteZeile(err.message) }));
  }
}

/**
 * Darf der Lauf noch eine Sitzung starten? Ohne `--max-tasks` zaehlt `--max` die Sitzungen; mit
 * ihr zaehlt allein `aufgabeDarfBeginnen`, und die Schleife endet, wenn keine Karte mehr bleibt.
 */
export function sitzungsGrenzeFrei(args, lauf) {
  return args.maxTasks == null ? lauf.sessions < args.max : true;
}

/**
 * Traegt die Karte beim Start ihrer Sitzung als begonnen ein und schreibt den Stand (E5): Eine
 * ohne Sitzung gescheiterte zaehlt mit, sie scheitert erst hinter diesem Punkt. Rueckgabe, ob die
 * Karte in diesem Lauf zum ersten Mal beginnt.
 */
function aufgabeBegonnen(args, lauf, id) {
  const neu = !lauf.begonnen.has(String(id));
  lauf.begonnen.add(String(id));
  // Das Feld steht mit --max-tasks und mit der Kartenliste des Taktgebers (Issue #3491).
  if (ZUSTAND.LAUF?.aufgabenGrenze) {
    ZUSTAND.LAUF.aufgabenGrenze.begonnen = [...lauf.begonnen];
    schreibeErgebnisstand();
  }
  return neu;
}

/** Die Nummer der Zeile `Session <i>/<k>` (E4): mit gesetzter Zahl die Position der Karte in `lauf.begonnen`. */
function sessionNummer(args, lauf, id) {
  return args.maxTasks == null ? lauf.sessions : [...lauf.begonnen].indexOf(String(id)) + 1;
}

/**
 * Die Karte beginnt nicht: An der Zahl bleibt sie unberuehrt in Ready und faellt aus der Auswahl
 * dieses Laufs. An der Bremse des Taktgebers (Issue #3495) beginnt keine weitere Aufgabe — im
 * gleichzeitigen Zweig haelt `nacht.neueStoppen` neue Pakete an, die laufenden enden.
 */
function zurueckhalten(lauf, id, ausgelassen, nacht = null) {
  if (lauf.bremse) {
    if (nacht) nacht.neueStoppen = true;
    return;
  }
  zahlErreichtMelden(lauf);
  ausgelassen.add(String(id));
}

/** Die Protokollzeile zur erreichten Zahl, einmal je Lauf. */
function zahlErreichtMelden(lauf) {
  if (lauf.zahlGemeldet) return;
  lauf.zahlGemeldet = true;
  log(t("zahlErreichtLog", { anzahl: lauf.begonnen.size }));
}

/**
 * Das Ende eines Laufs mit gewaehlter Zahl (E6): `angehalten` bei hartem Stopp, Sperre oder
 * Anhalten, sonst der Grund der Bremse des Taktgebers (`abgeschaltet`, `zustimmung`, `tagesgrenze`,
 * Issue #3495), sonst `rahmen` bei erreichtem Kostenbudget oder Zeitgrenze, sonst `zahl`, wenn die
 * Grenze erreicht ist und Aufgaben uebrig sind, sonst `leer` — mit uebrigen Aufgaben `angehalten`.
 */
export function aufgabenEnde({ angehalten, bremse = null, rahmen, begonnen, gewaehlt, uebrig }) {
  if (angehalten) return "angehalten";
  if (bremse) return bremse;
  if (rahmen) return "rahmen";
  // Ohne gewaehlte Zahl (Kartenliste des Taktgebers ohne --max-tasks, Issue #3491) gibt es kein Ende an der Zahl.
  if (gewaehlt != null && begonnen >= gewaehlt && uebrig !== 0) return "zahl";
  return uebrig > 0 ? "angehalten" : "leer";
}

/**
 * Die Zahl der uebrigen Aufgaben (E7): Ready mit dem Label des Laufs ohne die begonnenen Karten,
 * beim Lesefehler `null`. Ueber `boardRoh`: Ein Lesefehler am Ende beendet den Lauf nicht.
 */
function uebrigeAufgaben(ctx, lauf) {
  const res = abh.boardRoh("issue", "list", "--status", "ready");
  if (res?.status !== 0 || !Array.isArray(res.json)) return null;
  return res.json
    .filter((issue) => ctx.labelFilter === null || ctx.hasLabel(issue))
    .filter((issue) => !lauf.begonnen.has(String(issue.id))).length;
}

/**
 * Schreibt `ende` und `uebrig` an `aufgabenGrenze` (E6, E7), nach den Schleifen und vor dem
 * Abschluss des Laufs. Ohne `--max-tasks` und ohne Kartenliste bleibt der Stand ohne das Feld.
 */
export function aufgabenGrenzeAbschliessen(args, ctx, lauf) {
  const grenze = ZUSTAND.LAUF?.aufgabenGrenze;
  if (!grenze) return;
  const uebrig = uebrigeAufgaben(ctx, lauf);
  grenze.begonnen = [...lauf.begonnen];
  grenze.uebrig = uebrig;
  grenze.ende = aufgabenEnde({
    angehalten: lauf.hardStop || lauf.lock?.ok === false || anhaltenLaeuft(),
    bremse: lauf.bremse?.grund ?? null,
    rahmen: Boolean(ZUSTAND.LAUF.kostenbudget?.erreicht || ZUSTAND.LAUF.zeitgrenzeErreicht),
    begonnen: lauf.begonnen.size, gewaehlt: args.maxTasks, uebrig,
  });
  schreibeErgebnisstand();
}

/**
 * Die naechste Karte der Schleife aus Ready, ohne die ausgelassenen; `null`, wenn keine bleibt —
 * dann steht der Fall auf `lauf.ohneArbeit`.
 */
function naechsteKarte(ctx, lauf, ausgelassen) {
  const ready = abh.board("issue", "list", "--status", "ready").filter((i) => !ausgelassen.has(String(i.id)));
  if (ready.length === 0) {
    lauf.ohneArbeit = fallLeeresReady(lauf);
    return null;
  }
  warnWennLabelNirgendsVorkommt(ctx, ready);

  // Routing-Label (#159): erstes Ready-Issue mit dem gesuchten Label; ungelabelte
  // Issues davor bleiben unangetastet. Kein Treffer -> Lauf endet wie bei leerem Ready.
  const top = ctx.labelFilter === null ? ready[0] : ready.find(ctx.hasLabel);
  if (!top) lauf.ohneArbeit = { fall: "keinLabel", daten: { label: ctx.labelFilter, anzahl: ready.length } };
  return top ?? null;
}

/**
 * Zaehlt den Ausgang einer Runde und sagt, ob der Lauf danach endet. Kein Ende bei
 * Paketfehlern (Issue #1089, E14): Ein abgebrochenes Paket haelt nur sich und die von ihm
 * abhaengigen an. Es enden der harte Stopp, fuer Umgebung und Reste nach einem Erfolg, und
 * das erreichte Kostenbudget (Issue #1949). Ein umgesetztes Paket wird bei `backup.automatic`
 * gesichert (Issue #2469, Plan #2461 E9); ein gescheitertes Sichern beendet den Lauf nicht.
 */
async function laufEndetNachRunde(ausgang, args, lauf, top) {
  if (ausgang === "hardStop") {
    lauf.hardStop = true;
    return true;
  }
  lauf.zaehler[ausgang]++;
  // Fuer den Integrationslauf am Ende (Issue #1984): die umgesetzten Pakete dieses Laufs.
  if (ausgang === "erfolg") {
    lauf.umgesetzt.push(String(top.id));
    await sichernNachPaket(lauf, String(top.id));
    await uebertragungNachDemPaket(process.cwd(), String(top.id));
  }
  return kostenbudgetErreicht(args);
}

/**
 * Prueft nach einer Session die Kosten des Laufs gegen `night.implementationCostUsd` (Issue
 * #1949), wie die Kette ihr Kostenbudget prueft: nach der Session, nie mittendrin. Der Stand
 * steht im Lauf-Kopf; ist das Budget erreicht, meldet das Protokoll den Verbrauch, und der
 * Aufrufer startet keine weitere Session.
 */
function kostenbudgetErreicht(args) {
  if (!ZUSTAND.LAUF || args.implementationCostUsd == null) return false;
  const stand = umsetzungKostenbudget(ZUSTAND.LAUF.verbrauch, args.implementationCostUsd);
  ZUSTAND.LAUF.kostenbudget = stand;
  schreibeErgebnisstand();
  if (stand.erreicht) {
    log(t("kostenbudgetLog", { summe: stand.summeUsd.toFixed(2), deckel: stand.deckelUsd }));
    // Die Sammelmeldung nennt Deckel und Kosten (Issue #2887, Plan #2858, E7; Kriterium 4).
    laufMeldung({
      regel: "kosten-umsetzung", gegenstand: t("nachtgrenzeGegenstand"), text: t("kostenbudgetMeldung"),
      grenze: `${stand.deckelUsd} USD`, wert: `${stand.summeUsd.toFixed(2)} USD`,
    });
  }
  return stand.erreicht;
}

// --- Die Sammelmeldung des Laufs (Issue #2887, Plan #2858, E4, E19; Regel `R-collective-report`) ---
//
// Drei Quellen: die eigenen Grenzen des Runners (`laufMeldung`), das Feld `meldungen` der
// Zusammenfassung von checks.mjs und die Zeilen `Gemeldet:` unter `### Entscheidungen` des
// Abschlussberichts (`eintraegeDerKarte`). Alle gehen in die Ablage des Laufs unter `.claude/lauf/`;
// `sammelmeldungAmLaufende` schreibt sie am Ende des Laufs, auch am vorzeitigen, in genau eine Karte.

/** Der Lauf der Ablage: die Laufkennung `start`, sonst `null` (Trockenlauf, Vorbereitung ohne Lauf). */
function meldungsLauf() {
  const id = ZUSTAND.LAUF?.start ?? null;
  return id ? { id, root: process.cwd() } : null;
}

/**
 * Traegt einen Eintrag in die Ablage des Laufs ein. Ohne Lauf geschieht nichts: Die Ablage ohne
 * Kennung gehoert den Skills (`notice add`). Ein Fehlschlag haelt nichts an, er geht ins Protokoll.
 */
export function laufMeldung(eintrag, fehlerText = "meldungFehlt") {
  const lauf = meldungsLauf();
  if (!lauf) return;
  try {
    abh.meldungEintragen(lauf, eintrag);
  } catch (e) {
    log(t(fehlerText, { schluessel: `${eintrag.regel} | ${eintrag.gegenstand}`, fehler: e.message }));
  }
}

// Ein Eintrag unter `### Entscheidungen`: `- E<n>: <Frage>`, darunter oder dahinter `Gemeldet:` bzw.
// `Reported:` (Regel `R-decision-format`). Die Frage endet vor `Gewählt:`/`Chosen:` derselben Zeile.
const ENTSCHEIDUNG_ZEILE = /^ {0,3}[-*+] (E\d+):(.*)$/;
const GEMELDET = /\b(?:Gemeldet|Reported):(.*)$/;
const FRAGE_ENDE = /\b(?:Gew(?:ä|ae)hlt|Chosen):/;
const ABSCHNITT_KOPF = /^ {0,3}#{1,3} /;

/** Die Frage eines Eintrags: der Rest seiner Zeile ohne `Gewählt: …` und ohne `Gemeldet: …`. */
function frageAus(rest) {
  const ohneGemeldet = rest.replace(GEMELDET, "");
  const ende = ohneGemeldet.search(FRAGE_ENDE);
  return (ende === -1 ? ohneGemeldet : ohneGemeldet.slice(0, ende)).trim();
}

/** Die frueheren Klasse aus `Gemeldet: <Klasse>` einer Zeile, sonst `null`. */
function klasseAus(zeile) {
  const klasse = GEMELDET.exec(zeile)?.[1].trim();
  return klasse || null;
}

/** Die Eintraege mit `Gemeldet:` aus dem Abschnitt `### Entscheidungen` eines Kommentars, je Nummer. */
function gemeldetAusKommentar(kommentar, kopf, treffer) {
  let drin = false;
  let aktuell = null;
  for (const zeile of String(kommentar).split(/\r\n|\r|\n/)) {
    if (ABSCHNITT_KOPF.test(zeile)) {
      drin = kopf.test(zeile);
      aktuell = null;
    } else if (drin) {
      const eintrag = ENTSCHEIDUNG_ZEILE.exec(zeile);
      if (eintrag) aktuell = { nummer: eintrag[1], frage: frageAus(eintrag[2]) };
      const klasse = aktuell && klasseAus(eintrag ? eintrag[2] : zeile);
      if (klasse) treffer.set(aktuell.nummer, { ...aktuell, klasse });
    }
  }
}

/**
 * Die Entscheidungen mit `Gemeldet:` (englisch `Reported:`) aus den Abschlussberichten unter
 * `kommentare`, je `{ nummer, frage, klasse }` — die Frage ohne den Rest ihrer Zeile. Gelesen wird
 * nur der Abschnitt `### Entscheidungen` eines Kommentars, der mit dem Kopf des Abschlussberichts
 * beginnt; berichtet ein spaeterer Bericht dieselbe Nummer, gilt er.
 */
export function entscheidungenGemeldet(kommentare) {
  if (!namen) return [];
  const kopf = namen.ueberschriftZeile("entscheidungen", 3);
  const treffer = new Map();
  for (const kommentar of kommentare ?? []) {
    if (namen.markerWerte(kommentar, "abschlussbericht", { eingerueckt: false }).length === 0) continue;
    gemeldetAusKommentar(kommentar, kopf, treffer);
  }
  return [...treffer.values()];
}

/**
 * Die Entscheidungen mit `Gemeldet:` (englisch `Reported:`) unter `## Architektonische
 * Entscheidungen` eines Plans (Issue #2891, Plan #2858, E4 c), je `{ nummer, frage, klasse }`.
 * Ein Unterabschnitt wie `### Verträge` beendet den Abschnitt; ein V-Eintrag ist kein E-Eintrag.
 */
export function entscheidungenGemeldetImPlan(body) {
  if (!namen) return [];
  const treffer = new Map();
  gemeldetAusKommentar(body ?? "", namen.ueberschriftZeile("architektonischeEntscheidungen", 2), treffer);
  return [...treffer.values()];
}

/** Je Entscheidung mit `Gemeldet:` ein Eintrag der Sammelmeldung, Gegenstand `Karte #<id> E<n>`. */
function entscheidungenMelden(id, entscheidungen) {
  for (const e of entscheidungen) {
    laufMeldung({ regel: "entscheidung", gegenstand: t("entscheidungGegenstand", { id, nummer: e.nummer }),
      text: t("entscheidungMeldung", { frage: e.frage, klasse: e.klasse }) });
  }
}

/**
 * Traegt die gemeldeten Entscheidungen eines Plans in die Sammelmeldung des Laufs ein (Issue
 * #2891): Die Kette ruft sie an ihrem Ende fuer ihren Plan. Ohne Lauf oder ohne lesbaren Plan
 * geschieht nichts; ein Lesefehler am Board haelt nichts an. Rueckgabe: die Zahl der Eintraege.
 */
export function planEntscheidungenMelden(planId) {
  if (!planId || !meldungsLauf()) return 0;
  const res = abh.boardRoh("issue", "get", String(planId));
  if (res?.status !== 0 || !res.json) return 0;
  const gemeldet = entscheidungenGemeldetImPlan(res.json.body);
  entscheidungenMelden(String(planId), gemeldet);
  return gemeldet.length;
}

/**
 * Uebernimmt nach der Sitzung einer Karte ihre Eintraege (E4 b und c): das Feld `meldungen` der
 * Pruefung — nicht aus einem fremden Nachweis, der einer anderen Karte gehoeren kann — und, wenn
 * die Karte fertig ist, je Entscheidung mit `Gemeldet:` aus ihrem Abschlussbericht einen Eintrag.
 * Ein Lesefehler am Board haelt nichts an. Exportiert fuer die Umsetzungsstufe der Kette in der
 * Hauptkopie (Issue #2891), die ihre Runden ohne die Schleife dieses Teils faehrt.
 */
export function eintraegeDerKarte(id, pruefung, fertig) {
  if (!pruefung?.nachweisFremd) {
    for (const m of Array.isArray(pruefung?.meldungen) ? pruefung.meldungen : []) laufMeldung(m);
  }
  if (!fertig || !meldungsLauf()) return;
  const res = abh.boardRoh("issue", "get", String(id));
  if (res?.status !== 0 || !res.json) return;
  entscheidungenMelden(id, entscheidungenGemeldet(kommentareVon(res.json)));
}

/**
 * Schreibt die Sammelmeldung des Laufs (E19): einmal am Ende jedes Laufs, auch am vorzeitigen —
 * `laufAbschliessen` und der Abbruch im Einstieg rufen sie. Ueber `notice flush` des Board-Werkzeugs,
 * das `sammelmeldungSchreiben` aus kit/night/meldungen.mjs faehrt: derselbe Tracker und dieselbe
 * Wurzel wie jeder andere Board-Aufruf des Laufs, und synchron, weil der Abschluss es ist. Ohne neuen
 * Eintrag fragt das Modul das Board nicht und legt keine Karte an; ein zweiter Aufruf ergaenzt die
 * Karte des Laufs. Ein Fehlschlag haelt nichts an, die Eintraege bleiben in der Ablage liegen.
 */
export function sammelmeldungAmLaufende() {
  // Ohne bestaetigte Aufgabentafel bleiben die Eintraege in der Ablage (Issue #3453, Plan #3442 E11).
  if (ZUSTAND.TAFEL_GESPERRT) return null;
  const lauf = meldungsLauf();
  if (!lauf || abh.meldungEintraege(lauf).length === 0) return null;
  const res = abh.boardRoh("notice", "flush", "--run", lauf.id);
  if (res?.status !== 0) {
    log(t("sammelmeldungFehlt", { fehler: res?.text || `Exit ${res?.status}` }));
    return null;
  }
  if (res.json?.karte && res.json.neu?.length > 0) log(t("sammelmeldungLog", { neu: res.json.neu.length, karte: res.json.karte }));
  return res.json;
}

// --- Die gleichzeitige Umsetzung (Issue #1791, Plan #1404, E2, E4, E5, E6, E10, E13, E24) ---
//
// Ein eigener Zweig neben `implementierungsSchleife` (E2): Bis zu `concurrentPackages` Pakete
// laufen je in einer eigenen Arbeitskopie, ihre Sessions als Promises nebeneinander. Die Karte
// bleibt bis zur Uebernahme in Ready und traegt den Laufstand `laeuft` (E5). Fertige Pakete gehen
// in Board-Reihenfolge in den gemeinsamen Stand (E6) — ein spaeteres wartet, bis die laufenden
// frueheren Sessions geendet haben. Ausgewertet wird je Paket am eigenen Objekt (E24), nicht ueber
// `rundeLaufen` und die Merker der Runde.

// Das Kuerzen des Belegungsprotokolls der Pruefplaetze (Issue #1785, E11) am Ende des Laufs und die
// Belegung des Laufs im Bericht. Die Plaetze sind seit Issue #2016 der Pro-Teil `check-slots`
// (Plan #2008 E1), geladen ueber `proLaden` wie `parallel`: Ohne ihn bleibt das Protokoll
// ungekuerzt, und die Belegungszeile entfaellt — das ist Buchhaltung, keine Bedingung.
const { belegungKuerzen = null, belegungLesen = null, pruefplatzGrenze = null } =
  (proTeil ? await proTeil.proLaden("check-slots") : null) ?? {};

/** Die Restzeit des Laufs jetzt (E13), aus den Messungen dieses Laufs und der Grenze des Kerns. */
function restzeitJetzt(args, nacht) {
  return restzeit({
    grenzeMin: nacht.grenzeMin ?? null,
    startMs: nacht.startMs,
    jetztMs: abh.jetzt().getTime(),
    paketDauernMs: nacht.paketDauernMs,
    letztePruefungMs: nacht.letztePruefungMs,
    zielMin: zielUmsetzungMin(ZUSTAND.config?.night?.zielUmsetzungMin),
  });
}

/**
 * Die Laufgrenze ist erreicht (E13): Seit Issue #2886 (Plan #2858, E6) haelt sie den Beginn
 * weiterer Pakete nicht mehr auf. Sie schreibt einmal je Lauf einen Eintrag `zeit-lauf |
 * Umsetzungslauf` in die Sammelmeldung, und der Lauf arbeitet weiter; den Umfang begrenzen
 * `--max`, `--max-tasks` und der Kostendeckel. Ein Fehlschlag beim Eintragen haelt nichts an.
 */
function nachtgrenzeErreicht(zeit, lauf, nacht) {
  if (nacht.nachtgrenzeGemeldet) return;
  nacht.nachtgrenzeGemeldet = true;
  const rest = Math.max(0, Math.floor(zeit.restMs / 60_000));
  const bedarf = Math.ceil(zeit.bedarfMs / 60_000);
  log(t("nachtgrenzeLog", { rest, bedarf }));
  laufMeldung({
    regel: "zeit-lauf", gegenstand: t("nachtgrenzeGegenstand"), text: t("nachtgrenzeMeldung"),
    grenze: `${nacht.grenzeMin} min`, wert: t("nachtgrenzeWert", { rest, bedarf }),
  }, "nachtgrenzeMeldungFehlt");
}

/**
 * Der Vermerk an einem abhaengigen Paket, das in diesem Lauf nicht beginnt (E6, E10; #1347 AK 3
 * und 4): Laufstand `wartet` (Label `run:waiting`) mit dem Text aus `wartenderVermerk`; die Karte
 * bleibt in Ready.
 */
function wartendVermerken(top, nummer, art) {
  const { text } = wartenderVermerk(nummer, art);
  log(t("wartetLog", { id: top.id, text }));
  standSetzen(top.id, "wartet", text);
}

/**
 * Die Karten, die jetzt beginnen duerfen, in Board-Reihenfolge, je `{ top, karte }`. Die Gates
 * laufen mit `unterwegs`, den Karten, die dieser Lauf noch umsetzen kann; stellt ein Gate eine
 * Karte zurueck oder laesst sie aus, laufen die uebrigen erneut — ein Vorgaenger, der eben ins
 * Backlog ging, ist kein wartender mehr. Haengt ein Paket an einem in diesem Lauf
 * zurueckgestellten oder steht es am Board vor seinem Vorgaenger, wartet es mit Vermerk (E6, E10).
 */
function bereiteKarten(ready, lauf, nacht) {
  const reihe = ready.map((i) => Number(i.id));
  let kandidaten = ready;
  for (;;) {
    const unterwegs = new Set([...nacht.laufend.keys(), ...nacht.fertig.keys(), ...kandidaten.map((i) => i.id)].map(Number));
    const bereit = kandidaten.map((top) => karteBereit(top, { reihe, unterwegs }, lauf, nacht)).filter(Boolean);
    LAUF_KONTEXT.karte = null;
    if (bereit.length === kandidaten.length) return bereit;
    kandidaten = bereit.map((b) => b.top);
  }
}

/**
 * Eine Karte durch Gates und die Abhaengigkeiten dieses Laufs: `{ top, karte }`, wenn sie
 * beginnen darf, sonst `null` — zurueckgestellt, ausgelassen oder wartend vermerkt. Verglichen
 * wird als Zahl: Der lokale Tracker fuehrt `0001`, `parseDeps` liest `1`.
 */
function karteBereit(top, { reihe, unterwegs }, lauf, nacht) {
  const id = String(top.id);
  LAUF_KONTEXT.karte = id;
  const gate = pruefeIssueGates(top, { gleichzeitig: true, unterwegs });
  if (gate) {
    gateInSchleife(top, gate, lauf, nacht.ausgelassen);
    return null;
  }
  const karte = gateKarte(top);
  const deps = parseDeps(karte.body);
  const imLauf = new Set([...nacht.laufend.keys(), ...nacht.fertig.keys()].map(Number));
  const zurueck = deps.find((n) => [...nacht.zurueckgestellt].some((z) => Number(z) === n));
  const davor = deps.find((n) => reihe.indexOf(n) > reihe.indexOf(Number(id)) && !imLauf.has(n));
  const anWartendem = deps.find((n) => [...nacht.fertig.values()].some((e) => e.wartend && Number(e.paket.id) === n));
  if (!zurueck && !davor && !anWartendem) return { top, karte };
  if (!zurueck && !davor) {
    abhaengigWartet(top, anWartendem, nacht);
    return null;
  }
  wartendVermerken(top, zurueck ?? davor, zurueck ? "zurueckgestellt" : "umordnen");
  nacht.ausgelassen.add(id);
  return null;
}

/**
 * Ein Paket, das an einem wartenden haengt (Issue #2554, Plan #2546, E6; #2506 Kriterium 4): Es
 * beginnt erst nach dessen Uebernahme und nennt es als Grund, einmal je Lauf. Anders als ein
 * zurueckgestelltes bleibt es fuer diesen Lauf offen — nach der Uebernahme beginnt es noch.
 */
function abhaengigWartet(top, nummer, nacht) {
  const id = String(top.id);
  nacht.gruende.set(id, "wartet-auf-uebernahme");
  const schluessel = `${id}:${nummer}`;
  if (nacht.wartendVermerkt.has(schluessel)) return;
  nacht.wartendVermerkt.add(schluessel);
  wartendVermerken(top, nummer, "wartetAufUebernahme");
}

/**
 * Startet, was neben den laufenden Paketen beginnen darf (E9, E10): Auswahl ueber
 * `kandidatenWaehlen`, dann je Paket Laufgrenze, Lock und Kit-Stand in der Reihenfolge aus E4.
 * Haelt die Wahl ein Paket zurueck, merkt sich der Lauf den Grund (E22). Die Karten liefert
 * `nacht.kandidaten` (Issue #2553); nennt `nacht.vorStart` vor einem Paket einen Grund, beginnt
 * keines mehr.
 */
async function neuePaketeStarten(args, lauf, nacht) {
  const offen = (i) => !nacht.laufend.has(String(i.id)) && !nacht.fertig.has(String(i.id)) && !nacht.ausgelassen.has(String(i.id));
  const { karten, ohneArbeit } = nacht.kandidaten(offen);
  if (ohneArbeit) {
    lauf.ohneArbeit = ohneArbeit;
    return;
  }
  const bereit = bereiteKarten(karten, lauf, nacht);
  if (bereit.length === 0) {
    lauf.ohneArbeit = fallLeeresReady(lauf);
    return;
  }
  // Fertige, noch nicht uebernommene Pakete zaehlen fuer Abhaengigkeit und Pruefbereich mit,
  // belegen aber keinen Platz: Ihre Session ist vorbei. Ein wartendes zaehlt nur fuer
  // Abhaengigkeiten (Issue #2554, Plan #2546, E15) und darum auch nicht bei den Plaetzen.
  const imStand = [...nacht.laufend.values(), ...nacht.fertig.values()]
    .map((e) => ({ id: e.paket.id, body: e.body, ...(e.wartend ? { wartend: true } : {}) }));
  const fertigOhneWartende = [...nacht.fertig.values()].filter((e) => !e.wartend).length;
  const wahl = kandidatenWaehlen(bereit.map((b) => ({ id: String(b.top.id), body: b.karte.body })), imStand, ZUSTAND.config,
    { plaetze: nacht.plaetze + fertigOhneWartende, root: nacht.repoRoot });
  for (const w of wahl) {
    if (!w.start) {
      nacht.gruende.set(w.id, w.nacheinanderGrund);
      continue;
    }
    if (!aufgabeDarfBeginnen(args, lauf, w.id)) {
      zurueckhalten(lauf, w.id, nacht.ausgelassen, nacht);
      continue;
    }
    if (!darfBeginnen(args, lauf, nacht)) return;
    if (vorStartGrund(w.id, nacht)) return;
    const naechstes = bereit.find((b) => String(b.top.id) === w.id);
    if (await gesperrtNachNachholen(lauf, naechstes.top, nacht.ausgelassen)) continue;  // eslint-disable-line no-await-in-loop -- NOSONAR S9382: ein offener Integrationslauf geht dem Start des Pakets voraus
    await paketStarten(naechstes, args, lauf, nacht);  // eslint-disable-line no-await-in-loop -- NOSONAR S9382: die Installation der Arbeitskopie blockiert den Lauf nicht mehr (Issue #2870), die Pakete beginnen trotzdem nacheinander
  }
}

/**
 * Der Haken `vorStart` des Kerns (Issue #2553): Nennt er vor einem Paket einen Grund, beginnt
 * keines mehr; die laufenden enden und werden noch uebernommen. Liefert, ob er einen nannte.
 */
function vorStartGrund(id, nacht) {
  const grund = nacht.vorStart ? nacht.vorStart(id) : null;
  if (!grund) return false;
  nacht.neueStoppen = true;
  nacht.vorStartGrund = grund;
  return true;
}

/**
 * Darf jetzt noch ein Paket beginnen? `--max` und Laufgrenze (E13). Die Laufgrenze haelt die
 * Obergrenze des Integrationslaufs als Reserve zurueck (Issue #1984, Plan #1969, E9). Lock, fester
 * Kit-Stand und Aufraeumen stehen seit Issue #2554 (Plan #2546, A4) im Nachholschritt; haelt der
 * Lauf den Lock nicht, beginnt keine Session.
 */
function darfBeginnen(args, lauf, nacht) {
  if (!sitzungsGrenzeFrei(args, lauf)) return false;
  const zeit = mitReserve(restzeitJetzt(args, nacht));
  // Melden statt anhalten (Issue #2886, Plan #2858, E6): Das Paket beginnt trotzdem.
  if (!zeit.reicht) nachtgrenzeErreicht(zeit, lauf, nacht);
  if (!lauf.lock?.ok) {
    nacht.neueStoppen = true;
    return false;
  }
  return true;
}

// --- Wartende Pakete nachholen (Issue #2554, Plan #2546, A4, E3, E4, E11, E12) ---

/**
 * Der Nachholschritt zu Beginn des Kerns, vor der ersten Auswahl (A4): Umsetzungs-Lock nehmen,
 * die Verweise `refs/kit/wartend/*` lesen, je Karte in Ready eine Arbeitskopie auf ihrem Kopf
 * anlegen und das Paket in `nacht.fertig` fuehren — dort beginnt es nicht noch einmal —, Karten
 * ausserhalb von Ready mit Kommentar abbauen (E4), dann der feste Kit-Stand in der Hauptkopie (E12)
 * und erst danach das Aufraeumen der Arbeitskopien frueherer Laeufe. Das Routing-Label zaehlt nicht
 * (E11): Das GO liegt vor, die Arbeit ist getan. Die Kartenliste des Taktgebers zaehlt (Issue #3507):
 * Ein Paket ausserhalb der Liste holt der Lauf nicht nach, es bleibt unberuehrt in den Verweisen.
 *
 * Ein Lauf mit leerem Ready und ohne Verweise gibt den Lock sofort wieder frei. Ist der Lock
 * belegt, holt der Lauf nichts nach und beginnt nichts; bei leerem Ready bleibt es beim Fall
 * „Ready ist leer“.
 */
async function wartendeNachholen(args, lauf, nacht) {
  const ready = abh.board("issue", "list", "--status", "ready");
  if (!lauf.lock) {
    // Nur den selbst genommenen gibt der Kern bei leerem Ready gleich wieder frei (Issue #2556):
    // Die Kette reicht ihren herein, ihre Pakete stehen bis zum Zug in Backlog.
    nacht.eigenerLock = true;
    const lock = umsetzungLockNehmen(nacht.repoRoot);
    if (!lock.ok && ready.length === 0) {
      nacht.neueStoppen = true;
      lauf.ohneArbeit = fallLeeresReady(lauf);
      return;
    }
    if (!lock.ok) log(t("umsetzungAusgelassen", { grund: lock.grund }));
    else if (lock.hinweis) log(lock.hinweis);
    lauf.lock = lock;
  }
  if (!lauf.lock.ok) {
    lockFehlschlagVermerken(lauf);
    nacht.neueStoppen = true;
    return;
  }
  const { eintraege, abgebaut } = wartendeLesen(nacht.repoRoot, ready, {}, { nehmen: taktListeNehmen(args) });
  for (const { id, kommentar } of abgebaut) wartendVerworfenMelden(id, kommentar);
  if (ready.length === 0 && eintraege.length === 0 && nacht.eigenerLock) {
    lauf.lock.freigeben();
    lauf.lock = null;
    return;
  }
  for (const eintrag of eintraege) await wartendesAnlegen(eintrag, lauf, nacht);  // eslint-disable-line no-await-in-loop -- NOSONAR S9382: die Arbeitskopien entstehen nacheinander, wie zuvor
  kitStandInBaum(nacht.repoRoot);
  worktreesAufraeumen(nacht.repoRoot, "paket");
}

/**
 * Die Kartenliste als Filter fuer das Nachholen (Issue #3507): die des Taktgebers oder die eines Starts
 * aus der App mit `--tasks` (Issue #3640); ohne Liste jede Karte. Tagesgrenze und Eintraege haengen
 * weiter allein an `args.taktAufgaben`.
 */
function taktListeNehmen(args) {
  const gewaehlt = auswahlFilter(args);
  return gewaehlt ? (karte) => gewaehlt(karte.id) : () => true;
}

/**
 * Die Arbeitskopie eines Pakets auf `ref`, mit den Abhaengigkeiten aus dem `installCommand` der
 * Hauptkopie (Issue #2868): Ohne sie misst die Abschlusspruefung dort still zu niedrig oder scheitert.
 * Scheitert das Kommando, ist die Arbeitskopie wieder abgebaut und der Fehler nennt Kommando und
 * Exitcode — das Paket endet wie bei einer Arbeitskopie, die nicht angelegt wurde.
 *
 * Eingeschraenkt (Issue #2869): Beim Nachholen steht dort noch nicht uebernommener Paketcode, und
 * der Runner laeuft ausserhalb der Sitzungssandbox — ohne seine Geheimnisse, ohne Installationsskripte.
 * Und auf `vertrauensstand` (Issue #2906): Das Kommando laeuft auf dem uebernommenen Stand, erst
 * danach wechselt die Arbeitskopie auf `ref` — so fuehrt es keine Datei des Paketstands aus.
 * Asynchron mit Frist (Issue #2870): Waehrend der Installation reagieren die Timer laufender
 * Sitzungen weiter, und ein Kommando, das nicht endet, bricht an der Frist ab.
 */
async function paketArbeitskopieAnlegen(repoRoot, id, ref, vertrauensstand = ref) {
  return paketKopieAnlegen({ repoRoot, issueId: id, stempel: ZUSTAND.LAUF_STEMPEL, praefix: "paket", ref, vertrauensstand });
}

/** Ein nachgeholtes Paket in seiner Arbeitskopie auf dem festgehaltenen Kopf; ohne sie bleibt es in den Verweisen. */
export async function wartendesAnlegen(eintrag, lauf, nacht) {
  const { paket } = eintrag;
  try {
    // Installiert wird auf dem gemeinsamen Stand, nicht auf dem Kopf des Pakets (Issue #2906).
    paket.arbeitskopie = await paketArbeitskopieAnlegen(nacht.repoRoot, paket.id, eintrag.kopf, gemeinsamerStand(nacht.repoRoot));
  } catch (err) {
    log(t("arbeitskopieFehlt", { id: paket.id, fehler: ersteZeile(err.message) }));
    return;
  }
  kitStandInBaum(paket.arbeitskopie);
  // Das Board der Hauptkopie, nicht eine Kopie im Arbeitsbaum (Issue #2777).
  trackerImWorktreeUmleiten(paket.arbeitskopie, nacht.repoRoot);
  // Eine gespiegelte Zusammenfassung der Hauptkopie gaelte sonst als Pruefung des Pakets.
  verwerfeZusammenfassung(paket.arbeitskopie);
  // Neu pruefen, auch ohne Rebase (E3): Der Pruefstand der abgebauten Arbeitskopie ist fort.
  eintrag.pruefen = true;
  nacht.fertig.set(paket.id, eintrag);
  nacht.ausgelassen.add(paket.id);
  lauf.wartendeNachgeholt++;
  log(t("wartendNachgeholtLog", { id: paket.id, commit: paket.commit }));
}

/** Der Kommentar an eine Karte, deren wartende Arbeit verworfen ist (E4), ueber eine Datei (Transportregel). */
function wartendVerworfenMelden(id, kommentar) {
  log(t("wartendVerworfenLog", { id }));
  const pfad = join(tmpdir(), `night-wartend-${process.pid}-${id}-${Date.now()}.md`);
  writeFileSync(pfad, kommentar, "utf-8");
  try {
    abh.board("issue", "comment", id, "--text-file", pfad);
  } finally {
    rmSync(pfad, { force: true });
  }
}

// --- Warten an offener Arbeit (Issue #2554, Plan #2546, A5, E1, E2, E9) ---

/** Der Takt, in dem ein Lauf mit Grenze den Wartegrund neu misst (E1); `NIGHT_WARTEN_MS` nur fuer Tests. */
const wartenTaktMs = () => Number(process.env.NIGHT_WARTEN_MS) || 30_000;

/**
 * Ein fertiges Paket wartet an offener Arbeit des Menschen (A5, E9): Verweise auf Kopf und Stand,
 * Laufstand `wartet` mit dem Wartetext, die Karte bleibt in Ready. Der Abschluss laeuft an
 * `paketAbschliessen` vorbei — kein `abgebrochen`, kein Zurueckstellen, kein Zaehler —, und die
 * Einheit traegt `zurueckgestellt` mit Grundart `sonst` und `zusammenfuehrung: "wartet"`. Das Paket
 * bleibt in `nacht.fertig` und wird vor jedem weiteren Uebernahmeversuch neu gemessen (E2).
 */
function paketWartend(eintrag, dateien, nacht) {
  const { paket, top, einheit } = eintrag;
  try {
    wartendFesthalten(paket, nacht.repoRoot);
  } catch (err) {
    log(t("wartendNichtFestgehalten", { id: paket.id, fehler: ersteZeile(err.message) }));
  }
  eintrag.wartend = true;
  eintrag.wartendDateien = [...dateien];
  const grund = t("wartetStand", { dateien: dateien.join(", ") });
  if (eintrag.wartendGrund === grund) return;
  eintrag.wartendGrund = grund;
  if (!anhaltenLaeuft()) standSetzen(paket.id, "wartet", grund);
  einheitErgaenzen(einheit, {
    ausgang: "zurueckgestellt",
    grund,
    grundArt: "sonst",
    dauerMs: Date.now() - eintrag.started,
    commit: null,
    endStatus: abh.board("issue", "get", paket.id).status,
    pruefung: paket.pruefung,
    kennzahlen: leseKennzahlen(paket.sitzung?.stdout),
    ...gleichzeitigFelder({
      gleichzeitig: eintrag.gleichzeitig,
      nacheinanderGrund: nacht.gruende.get(paket.id),
      pruefWartezeitMs: paket.pruefWartezeitMs,
      konflikt: paket.konflikt,
      zusammenfuehrung: "wartet",
    }),
  });
  log(t("wartendLog", { id: top.id, grund }));
}

const wartendeIds = (nacht) => [...nacht.fertig.values()].filter((e) => e.wartend).map((e) => `#${e.paket.id}`);

/** Nimmt den Umsetzungs-Lock vor einem Uebernahmeversuch neu (E1); belegt bleibt `lauf.lock` leer. */
function lockNeuNehmen(lauf) {
  const lock = umsetzungLockNehmen(process.cwd());
  lauf.lock = lock.ok ? lock : null;
  return lock.ok;
}

/** Gibt den Umsetzungs-Lock fuer das Warten frei (E1). */
function lockAbgeben(lauf) {
  if (lauf.lock?.ok) lauf.lock.freigeben();
  lauf.lock = null;
}

/**
 * Laeuft nichts mehr und warten nur noch Pakete (E1): Ohne Grenze endet der Lauf, und der naechste
 * holt sie nach. Mit Grenze misst er alle 30 Sekunden neu, solange die Restzeit fuer die letzte
 * Uebernahmepruefung reicht und niemand ihn anhaelt; waehrend des Wartens ist der Umsetzungs-Lock
 * frei, vor jedem Uebernahmeversuch nimmt er ihn neu. Liefert `true`, sobald ein Paket
 * abgeschlossen ist — der Lauf haelt dann den Lock und setzt fort —, sonst `false`.
 */
async function aufUebernahmeWarten(args, lauf, nacht) {
  const ids = wartendeIds(nacht);
  if (ids.length === 0) return false;
  if (nacht.grenzeMin === null || nacht.grenzeMin === undefined) {
    log(t("wartendLaufEndet", { ids: ids.join(", ") }));
    return false;
  }
  log(t("wartendWarten", { ids: ids.join(", "), sekunden: Math.round(wartenTaktMs() / 1000) }));
  lockAbgeben(lauf);
  while (!anhaltenLaeuft() && restzeitJetzt(args, nacht).restMs >= (nacht.letztePruefungMs ?? 0)) {
    await new Promise((weiter) => setTimeout(weiter, wartenTaktMs()));  // eslint-disable-line no-await-in-loop -- NOSONAR S9382: Takt des Wartens, bis der Mensch festschreibt oder verwirft
    if (!lockNeuNehmen(lauf)) continue;
    const erledigt = await uebernahmenAbarbeiten(args, lauf, nacht);  // eslint-disable-line no-await-in-loop -- NOSONAR S9382: jeder Versuch misst den Wartegrund neu
    await nachPaketenLaufen(nacht);  // eslint-disable-line no-await-in-loop -- NOSONAR S9382: der Haken sieht den Stand nach der Uebernahme
    if (erledigt > 0) return true;
    lockAbgeben(lauf);
  }
  log(t("wartendWartenEnde", { ids: wartendeIds(nacht).join(", ") }));
  // Der Rest des Laufs — Code-Review-Karten, Integrationslauf — laeuft wie vorher unter dem Lock.
  lockNeuNehmen(lauf);
  return false;
}

/** Der Commit, auf dem die Hauptkopie gerade steht — Ausgangspunkt jeder neuen Arbeitskopie. */
function gemeinsamerStand(repoRoot) {
  const res = spawnSync("git", ["rev-parse", "HEAD"], { cwd: repoRoot, encoding: "utf-8" });
  if (res.status !== 0) throw new Error((res.stderr || "").trim() || exitText(res));
  return res.stdout.trim();
}

/**
 * Startet ein Paket in seiner Arbeitskopie (E4, E5, E18): Laufstand `laeuft`, Modellwahl wie in
 * `rundeLaufen`, Arbeitskopie auf dem gemeinsamen Stand, dort der feste Kit-Stand und keine
 * gespiegelte Zusammenfassung, dann die Session mit `KIT_PACKAGE_WORKTREE` und `KIT_PACKAGE_BASE`.
 */
async function paketStarten({ top, karte }, args, lauf, nacht) {
  const id = String(top.id);
  const started = Date.now();
  lauf.sessions++;
  await taktgeberBegonnen(args, id, aufgabeBegonnen(args, lauf, id));
  const schritt = schrittOeffnen(id, "umsetzung");
  log(t("session", { nummer: sessionNummer(args, lauf, id), max: args.max, id, titel: top.title }), schritt);
  standSetzen(id, "laeuft", t("laeuftSeit", { zeit: new Date(started).toISOString() }));
  const vorher = abh.board("issue", "get", id);
  stufenFelderAuffrischen();
  const modellStand = paketWahl({
    body: vorher?.body,
    einstellung: stufenEinstellung(ZUSTAND.config),
    erlaubteModelle: KIT_MODELLE,
    laufModell: args.model,
  });
  const einheit = einheitAnlegen(id, top.title, modellStand);
  const hinweis = rundenHinweis(modellStand);
  if (hinweis) log(t("hinweisZu", { id, hinweis }), schritt);
  nacht.ausgelassen.add(id);
  if (!modellStand.startbar) {
    const ohne = ohneSessionGescheitert(top, einheit, modellStand, started);
    paketStandAbschliessen(top, ohne, einheit.grund);
    lauf.zaehler[ohne]++;
    return;
  }
  const sessionWahl = modellStand.kommando
    ? { model: modellStand.modell, kommando: modellStand.kommando, stufenName: modellStand.stufenName, aufgabenstufe: modellStand.stufe }
    : { model: modellStand.modell, effort: modellStand.effort };

  let basis, arbeitskopie;
  try {
    basis = gemeinsamerStand(nacht.repoRoot);
    arbeitskopie = await paketArbeitskopieAnlegen(nacht.repoRoot, id, basis);
  } catch (err) {
    const grund = t("arbeitskopieFehlt", { id, fehler: ersteZeile(err.message) });
    log(`  ${grund}`, schritt);
    const eintrag = { top, paket: paketAnlegen({ id, arbeitskopie: null, start: basis ?? null }), einheit, started, gleichzeitig: false };
    paketAbschliessen(eintrag, { ausgang: "abgebrochen", grund }, lauf, nacht);
    return;
  }
  kitStandInBaum(arbeitskopie);
  // Nach dem Kit-Stand: Die Session liest und schreibt das Board der Hauptkopie, auch beim lokalen
  // Tracker mit `local.issuesDir: "issues"` (Issue #2777).
  trackerImWorktreeUmleiten(arbeitskopie, nacht.repoRoot);
  verwerfeZusammenfassung(arbeitskopie);
  log(t("gleichzeitigSession", { id, pfad: arbeitskopie, basis: basis.slice(0, 12) }), schritt);

  const paket = paketAnlegen({ id, arbeitskopie, start: basis });
  paket.vorher = vorher;
  const eintrag = { top, body: karte.body, paket, einheit, schritt, started, kommando: Boolean(sessionWahl.kommando),
    gleichzeitig: nacht.laufend.size > 0, res: null, ende: null };
  for (const anderes of nacht.laufend.values()) anderes.gleichzeitig = true;
  // Mindestens zwei Pakete ueberlappten (Issue #1792, E17): der Lauf zaehlt als "mit".
  if (eintrag.gleichzeitig && ZUSTAND.LAUF) ZUSTAND.LAUF.gleichzeitigGelaufen = true;
  eintrag.promise = runSession(id, args, {
    stream: true, vordergrundCheck: true, ...sessionWahl, ...umsetzungsVorgang(top, nacht.vorgang), cwd: arbeitskopie, schritt,
    extraEnv: { KIT_PACKAGE_WORKTREE: "1", KIT_PACKAGE_BASE: basis },
  }).catch((err) => ({ status: null, error: err, stdout: "", stderr: err?.message ?? String(err) }))
    .then((res) => {
      eintrag.res = res;
      eintrag.ende = Date.now();
      return eintrag;
    });
  nacht.laufend.set(id, eintrag);
}

/**
 * Ist die Session an der Umgebung gescheitert, nicht am Paket? Dieselbe Regel wie der
 * Infrastruktur-Guard in `werteRunde`: Exit ungleich 0 ohne Zeitlimit und ohne ein einziges
 * Ereignis der Sitzung, oder der zweite Startversuch scheiterte.
 */
function sessionUmgebungGescheitert(res, kommando) {
  if (res?.umgebungGescheitert) return true;
  const timedOut = res?.error?.code === "ETIMEDOUT" || res?.signal === "SIGTERM" || Boolean(res?.festgefahren) || Boolean(res?.haengend);
  return !timedOut && Boolean(res?.error || res?.status !== 0) && (kommando || !hatSitzungsereignis(res?.stdout));
}

/**
 * Sichert die Reste aus der Arbeitskopie eines Pakets ohne Ergebnis (Issue #3086, Regel
 * `R-stuck-check-brake`), bevor sie abgebaut wird: geaenderte und unversionierte Dateien in den
 * Stash `nachtrest #<id> <lauf>`, wie `resteSichern` im Nacheinander. Rueckgabe: `pfade` (die
 * Reste), dazu `name` nach dem Sichern oder `fehler` mit `pfad`, wenn es misslang — dann bleibt
 * die Arbeitskopie stehen (`eintrag.arbeitskopieBleibt`), und der Lauf geht weiter: Die
 * Hauptkopie ist nicht beruehrt, kein weiteres Paket baut auf halben Aenderungen auf.
 */
function paketResteSichern(eintrag) {
  const { paket } = eintrag;
  const pfad = paket.arbeitskopie;
  if (!pfad || !existsSync(pfad)) return { pfade: [] };
  const pfade = abh.gitReste(pfad);
  if (pfade.length === 0) return { pfade };
  const { ok, name, meldung } = abh.resteInStash({ id: paket.id }, pfad);
  if (!ok) {
    eintrag.arbeitskopieBleibt = true;
    log(t("paketResteGescheitertLog", { id: paket.id, pfad, meldung }), eintrag.schritt);
    return { pfade, fehler: meldung, pfad };
  }
  log(t("stashGesichert", { id: paket.id, name }), eintrag.schritt);
  laufMeldung({ regel: "kaputter-stand", gegenstand: t("kaputterStandGegenstand", { id: paket.id }),
    text: t("kaputterStandMeldung", { id: paket.id, name }) });
  return { pfade, name };
}

/** Der Satz zum Ort der Reste am Ende eines Vermerks; ohne Reste `null`. */
function paketResteSatz(sicherung) {
  if (sicherung.name) return t("paketResteGesichert", { name: sicherung.name });
  if (sicherung.fehler) return t("paketResteGescheitert", { meldung: sicherung.fehler, pfad: sicherung.pfad });
  return null;
}

/** Der Vermerk des Grundes eines Pakets ohne Ergebnis samt Ausgang und Feldern; ohne eigenen Vermerk `vermerk: null`. */
function paketVermerk(paket, minuten, sicherung) {
  const res = paket.sitzung;
  if (paket.festgefahren) {
    return { vermerk: festgefahrenVermerk(paket.festgefahren, minuten, grenzeMinuten(res), sicherung.pfade.length === 0),
      ausgang: "festgefahren", felder: { festgefahren: paket.festgefahren } };
  }
  // Die Stille-Wache (Issue #2886, Plan #2858, E5): eigener Ausgang, die Karte geht ins Backlog.
  if (paket.haengend) return { vermerk: null, ausgang: "haengend", felder: { haengend: paket.haengend } };
  if (paket.wartend) {
    return { vermerk: wartendVermerk(leseErgebnisText(res?.stdout), sicherung.pfade), ausgang: "deferred", felder: { wartendBeendet: true } };
  }
  if (paket.zeitlimit) {
    return { vermerk: zeitlimitVermerk(grenzeMinuten(res), res?.fortschritt, sicherung.pfade), ausgang: "deferred", felder: { zeitlimitBeendet: true } };
  }
  return { vermerk: null, ausgang: "deferred", felder: {} };
}

// --- Wieder freigegebene herausgenommene Karte (Issue #3161, Regel `R-withdrawn-card-released`) ---

/** Die Zustaende der Abschlusspruefung ohne Mangel am Nachweis, wie in `nachweisMangel`. */
const NACHWEIS_OHNE_MANGEL = Object.freeze(["geprueft", "leeresPaket"]);

/** git in `dir`; Rueckgabe die Ausgabe ohne Rand, bei einem Fehler `null`. */
function gitAusgabe(dir, ...args) {
  const res = spawnSync("git", args, { cwd: dir, encoding: "utf-8", maxBuffer: 64 * 1024 * 1024 });
  return res.status === 0 ? String(res.stdout ?? "").trim() : null;
}

/**
 * Die Hashes der Commits, die Karte `id` im Stand vor `start` traegt und die noch nicht auf
 * `origin/<mainBranch>` liegen, aelteste zuerst; ohne lesbares `origin/<mainBranch>` die ganze
 * Geschichte von `start`. Die Hashes kommen allein aus `git rev-list`, nie aus dem Text einer
 * Commitnachricht, und nur vollstaendige Commit-IDs zaehlen (Issue #3233); die Nachrichten liest
 * `kartenJeCommit` getrennt davon. Ein Fehler von git heisst: keine.
 */
function kartenCommitsVor(dir, id, start) {
  const basis = `origin/${ZUSTAND.config?.mainBranch ?? "main"}`;
  const bereich = gitAusgabe(dir, "rev-parse", "--verify", "-q", "--end-of-options", basis) ? [`${basis}..${start}`] : [start];
  const liste = gitAusgabe(dir, "rev-list", "--no-merges", "--reverse", "--end-of-options", ...bereich);
  if (liste === null) return [];
  const commits = liste.split("\n").map((c) => c.trim()).filter((c) => /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/i.test(c));
  if (commits.length === 0) return [];
  try {
    const karten = kartenJeCommit(dir, commits);
    return commits.filter((c) => (karten.get(c) ?? []).includes(String(id)));
  } catch {
    return [];
  }
}

/**
 * Die Patch-Kennungen, fuer die eine Herausnahme der Karte `id` belegt ist (Issue #3191): je Kommentar
 * mit `Herausgenommen:` die Kennungen, die eine Herausnahme derselben Lauf-ID und Karte nennt, die
 * dieser Rechner in der Hauptkopie `repoRoot` selbst festgehalten hat. Der Kommentar allein belegt
 * nichts — ihn kann jeder schreiben, der die Karte kommentieren darf.
 */
function belegteHerausnahme(karte, id, repoRoot) {
  const funde = kommentareVon(karte)
    .map((k) => ({ karte: String(id), patches: herausgenommenAusKommentar(k), laufId: laufIdAusKommentar(k) }))
    .filter((f) => f.patches !== null);
  if (funde.length === 0) return new Set();
  return new Set(vertrauteFunde(funde, alleGemerktenHerausnahmen(repoRoot)).flatMap((f) => f.patches.map((p) => p.toLowerCase())));
}

/** Traegt jeder der Commits `commits` in `dir` eine Patch-Kennung aus `belegt`? Ein Fehler von git heisst nein. */
function alleBelegt(dir, commits, belegt) {
  try {
    const kennungen = patchKennungen(dir, commits);
    return commits.every((c) => belegt.has(kennungen.get(c)?.toLowerCase()));
  } catch {
    return false;
  }
}

/**
 * Liegt die Arbeit einer wieder freigegebenen herausgenommenen Karte schon im Stand? Nur aus
 * Tatsachen, die der Runner selbst prueft, nie aus dem Bericht der Sitzung (#3080) und nie aus einem
 * Kartenkommentar allein (#3191): Die Sitzung hinterliess keinen Commit, die Karte traegt einen
 * Kommentar mit `Herausgenommen:`, dessen Lauf-ID und Patch-Kennungen eine Herausnahme nennt, die
 * dieser Rechner in der Hauptkopie `repoRoot` festgehalten hat, Commits mit ihrer Nummer liegen im
 * Stand vor dem Ausgangspunkt der Sitzung und jeder davon traegt eine dieser Kennungen, die
 * Arbeitskopie ist sauber und steht noch auf ihm, und die Abschlusspruefung hat einen Nachweis ohne
 * Mangel. Rueckgabe die kurzen Hashes der vorgefundenen Commits, sonst `null`.
 */
function wiederImStand(paket, repoRoot) {
  if (paket.commit !== null || !NACHWEIS_OHNE_MANGEL.includes(paket.pruefung?.zustand)) return null;
  const pfad = paket.arbeitskopie;
  if (!pfad || !existsSync(pfad) || !paket.start || !repoRoot) return null;
  if (abh.gitReste(pfad).length > 0) return null;
  const kopf = gitAusgabe(pfad, "rev-parse", "HEAD");
  if (kopf === null || kopf !== gitAusgabe(pfad, "rev-parse", paket.basis ?? paket.start)) return null;
  const belegt = belegteHerausnahme(abh.board("issue", "get", paket.id), paket.id, repoRoot);
  if (belegt.size === 0) return null;
  const commits = kartenCommitsVor(pfad, paket.id, paket.start);
  if (commits.length === 0 || !alleBelegt(pfad, commits, belegt)) return null;
  return commits.map((c) => c.slice(0, 12));
}

/**
 * Die Karte kommt zurueck in die Pruefung (Regel `R-withdrawn-card-released`): ein Kommentar mit
 * den vorgefundenen Commits, der Zug nach In review, kein Zurueckstellen. Fuer fertig erklaert ist
 * sie damit nicht; die Pruefung je Karte nimmt sie wieder ins Buendel und prueft sie erneut.
 */
function wiederInDiePruefung(paket, commits, minuten, schritt) {
  const liste = commits.join(", ");
  log(t("wiederImStandLog", { id: paket.id, minuten, commits: liste }), schritt);
  abh.board("issue", "comment", paket.id, "--text",
    vermerkBauen({ was: t("poWiederImStand"), handlungen: null, einzelheiten: nachtlauf("wiederImStandKommentar", { commits: liste }) }));
  abh.board("issue", "move", paket.id, "in_review");
  return { ausgang: "erfolg", grund: t("standWiederImStand", { commits: liste }), felder: {} };
}

/**
 * Ein Paket ohne Nachweis (E24): Der Halt hat die Session schon an die Karte geschrieben; sonst
 * geht der Vermerk des Grundes — Bremse, wartende Sitzung, Zeitlimit oder der Mangel am Nachweis —
 * an die Karte, und sie geht ins Backlog wie im Nacheinander. Die Reste der Arbeitskopie gehen
 * vorher in den Stash (Issue #3086), der Vermerk nennt ihn; ohne Reste wird sie verworfen.
 * `repoRoot` ist die Hauptkopie mit den gemerkten Herausnahmen (Issue #3191); ohne sie gilt keine
 * Herausnahme als belegt.
 *
 * Exportiert fuer den Test der Reste; der Runner ruft sie nur aus diesem Teil.
 */
export function paketOhneErgebnis(eintrag, minuten, repoRoot = null) {
  const { paket, schritt } = eintrag;
  const id = paket.id;
  if (paket.halt) {
    log(t("angehalten", { text: t(HALT_LOG_TEXT[paket.halt]), id, minuten }), schritt);
    return { ausgang: "angehalten", felder: { haltArt: paket.halt } };
  }
  // Die Arbeit einer wieder freigegebenen herausgenommenen Karte liegt schon im Stand (Issue #3161).
  const vorgefunden = wiederImStand(paket, repoRoot);
  if (vorgefunden) return wiederInDiePruefung(paket, vorgefunden, minuten, schritt);
  const sicherung = paketResteSichern(eintrag);
  const ort = paketResteSatz(sicherung);
  const { vermerk, ausgang, felder } = paketVermerk(paket, minuten, sicherung);
  const grund = (paket.haengend ? grundHaengend() : null) ?? paket.abbruchGrund ?? nachweisMangel(paket.pruefung)
    ?? ohneErgebnisGrund(paket);
  log(t("paketOhneErgebnisLog", { minuten, id, grund }), schritt);
  const ohneVermerk = ort ? `${nachtlauf("paketOhneErgebnisMitResten", { grund })} ${ort}` : nachtlauf("paketOhneErgebnis", { grund });
  const text = vermerk && ort ? `${vermerk}\n${ort}` : vermerk;
  abh.board("issue", "comment", id, "--text", text ?? ohneVermerk);
  abh.board("issue", "move", id, "backlog");
  return { ausgang, grund, felder };
}

/**
 * Der Grund eines Pakets ohne Ergebnis, wenn kein Mangel am Nachweis vorliegt: fehlt der Commit,
 * dieser; fehlt der Bericht, dieser. Liegen beide vor, fehlt der Nachweis der Pruefung fuer den
 * Commit — ein leeres Paket nach dem Commit (Issue #3428). Der Text zum Bericht stand frueher
 * auch dann und schickte den Menschen an die falsche Stelle.
 */
function ohneErgebnisGrund(paket) {
  if (paket.commit === null) return t("ohneCommit", { id: paket.id });
  if (!paket.bericht) return t("ohneBericht");
  return paket.pruefung?.zustand === "leeresPaket" ? t("leerOhneNachweis", { commit: paket.commit }) : t("nachweisFehlt");
}

/** Die Felder des Ausgangs an der Einheit, im Vokabular des Ergebnisstands wie `ausgangsFelder`. */
function paketAusgangsFelder(ausgang, grund, zusammenfuehrung) {
  if (ausgang === "deferred") return { ausgang: "zurueckgestellt", grund, grundArt: zusammenfuehrung ? "sonst" : "ohneInReview" };
  if (ausgang === "hardStop") return { ausgang: "harterStopp", grund };
  if (ausgang === "abgebrochen" || ausgang === "festgefahren" || ausgang === "haengend") return { ausgang, grund, grundArt: "sonst" };
  return { ausgang };
}

/** Raeumt die Arbeitskopie eines Pakets ab (E4): Protokolle zurueck, Kit-Stand abgeben, entfernen. */
function arbeitskopieAbbauen(eintrag, nacht) {
  const pfad = eintrag.paket?.arbeitskopie;
  if (!pfad || eintrag.abgebaut) return;
  eintrag.abgebaut = true;
  protokolleZurueck(pfad, nacht.repoRoot);
  kitStandAbgeben(pfad);
  // Reste, die sich nicht sichern liessen (Issue #3086): Die Arbeitskopie bleibt, der Vermerk nennt sie.
  if (eintrag.arbeitskopieBleibt) {
    log(t("arbeitskopieBleibtLog", { pfad }));
    return;
  }
  let frist = null;
  try {
    frist = abh.worktreeEntfernen(pfad, nacht.repoRoot);
  } catch (err) {
    log(t("arbeitskopieNichtEntfernt", { pfad, fehler: err.message }));
  }
  if (frist) abbauFristMelden(frist);
}

/**
 * Ein Abbau, der an seiner Frist abbrach (Issue #2936): Logzeile und ein Eintrag der Sammelmeldung
 * mit Pfad, Schritt und Grenze. Kein Halt (Regel `R-only-security-halts`): Der Lauf nimmt die naechste
 * Karte, den liegen gebliebenen Ordner raeumt die Reste-Bereinigung des naechsten Laufs.
 */
function abbauFristMelden({ schritt, pfad, grenzeMin }) {
  log(t("arbeitskopieNichtEntfernt", { pfad, fehler: t("abbauFrist", { schritt, grenzeMin }) }));
  laufMeldung({
    regel: "abbau-arbeitskopie", gegenstand: pfad, text: t("abbauMeldung", { schritt }),
    grenze: `${grenzeMin} min`, wert: t("abbauWert", { grenzeMin }),
  });
}

/**
 * Schliesst ein Paket ab: Arbeitskopie weg, Einheit mit den Feldern der gleichzeitigen Umsetzung,
 * Laufstand, Zaehler. Danach nimmt der Lauf die Karte nicht noch einmal.
 *
 * Exportiert fuer den Test der Dauer (Issue #2936); der Runner ruft sie nur aus diesem Teil.
 */
export function paketAbschliessen(eintrag, { ausgang, grund = null, felder = {}, zusammenfuehrung = null, rueckstellung = null }, lauf, nacht) {
  const { paket, top, einheit } = eintrag;
  // Vor dem Abbau, danach ist die Arbeitskopie fort (Issue #2392). `basis` statt `start`: Nach
  // einem Rebase laegen zwischen `start` und dem Ergebnis auch die Commits anderer Pakete.
  const zeilen = zusammenfuehrung === "uebernommen" ? paketUmfangMessen(paket.arbeitskopie, paket.basis, paket.uebernommen?.kopf) : null;
  // Die Dauer endet vor dem Abbau (Issue #2936): Er ist Wartezeit des Runners, keine Arbeit am Paket.
  const dauerMs = abh.jetzt().getTime() - eintrag.started;
  arbeitskopieAbbauen(eintrag, nacht);
  nacht.ausgelassen.add(paket.id);
  // Der Grund des Wartens gilt nicht mehr (Issue #2554): Der Ausgang setzt seine eigenen Felder.
  if (eintrag.wartend) {
    delete einheit.grund;
    delete einheit.grundArt;
  }
  // Der Anlauf des Pakets (Issue #2488, E9): gelungen nur mit dem Ausgang `erfolg`.
  vorgangAbschliessen(eintrag.res?.vorgang, { gelungen: ausgang === "erfolg" });
  einheitErgaenzen(einheit, {
    ...paketAusgangsFelder(ausgang, grund, zusammenfuehrung),
    dauerMs,
    commit: zusammenfuehrung === "uebernommen" ? paket.commit : null,
    endStatus: abh.board("issue", "get", paket.id).status,
    pruefung: paket.pruefung,
    kennzahlen: leseKennzahlen(paket.sitzung?.stdout),
    umfang: { zeilen, schaetzung: umfangLesen(paket.vorher?.body) },
    ...felder,
    ...gleichzeitigFelder({
      gleichzeitig: eintrag.gleichzeitig,
      nacheinanderGrund: nacht.gruende.get(paket.id),
      pruefWartezeitMs: paket.pruefWartezeitMs,
      konflikt: paket.konflikt,
      zusammenfuehrung,
    }),
  });
  let standGrund = grund;
  // Ohne eigenen Commit traegt eine Karte, deren Arbeit schon im Stand lag, ihren Grund (Issue #3161).
  if (ausgang === "erfolg" && !(paket.commit === null && grund)) standGrund = t("standErfolg", { zustand: paket.pruefung?.zustand ?? "ungeprueft", commit: paket.commit });
  if (ausgang === "angehalten") standGrund = t(HALT_STAND_TEXT[paket.halt ?? "klaeren"]);
  // Die zurueckgestellte Zusammenfuehrung sagt im Laufstand dasselbe wie ihr Kommentar (Issue #3650):
  // Zustand und Einzelheiten bleiben `abgebrochen`, nur der Teil fuer den PO kommt aus derselben Stelle.
  const po = zusammenfuehrung === "zurueckgestellt" && rueckstellung && rueckstellungTeilFuerPo
    ? rueckstellungTeilFuerPo(rueckstellung) : null;
  paketStandAbschliessen(top, ausgang, standGrund, po);
  if (ausgang === "erfolg") lauf.umgesetzt.push(paket.id);
  lauf.zaehler[ausgang === "hardStop" ? "abgebrochen" : ausgang]++;
  // Fuer den Haken `nachPaket` des Kerns (Issue #2553): Die Schleife ruft ihn nach diesem Schritt.
  if (nacht.nachPaket) nacht.abgeschlossen.push(paket.id);
}

/** Wertet ein Paket nach seiner Session aus (E24): fertig zur Uebernahme oder abgeschlossen. */
async function paketNachSession(eintrag, args, lauf, nacht) {
  const { paket, schritt } = eintrag;
  nacht.laufend.delete(paket.id);
  paket.sitzung = eintrag.res;
  // Die Kosten der Session gleich bei ihrem Ende (Issue #2781): Ein fertiges Paket, das danach an
  // offener Arbeit wartet, erreicht `nachPaket` erst bei seiner Uebernahme oder nie.
  if (nacht.nachSession) nacht.nachSession(paket.id, leseKennzahlen(eintrag.res?.stdout));
  nacht.paketDauernMs.push(eintrag.ende - eintrag.started);
  const minuten = ((eintrag.ende - eintrag.started) / 60_000).toFixed(1);
  if (sessionUmgebungGescheitert(eintrag.res, eintrag.kommando)) {
    // Wie der Infrastruktur-Guard: kein Kommentar, kein Zug; der Lauf beginnt nichts mehr.
    const kopf = t("infrastruktur", { minuten, exit: exitText(eintrag.res), id: paket.id });
    log(`  ${kopf}`, schritt);
    merkeHartenStopp("umgebung", kopf);
    lauf.hardStop = true;
    nacht.neueStoppen = true;
    lauf.pruefungen.push({ id: paket.id, zustand: "ungeprueft" });
    paketAbschliessen(eintrag, { ausgang: "hardStop", grund: kopf }, lauf, nacht);
    return;
  }
  // Die abgelaufene Anmeldung (Issue #2373): Der Lauf beginnt nichts mehr. Ein schon fertiges
  // Paket geht trotzdem zur Uebernahme, seine Arbeit laege sonst in einer verworfenen Arbeitskopie.
  const anmeldung = anmeldungGescheitert(eintrag.res?.stdout) ? t("anmeldungAbgelaufen", { minuten, id: paket.id }) : null;
  if (anmeldung) {
    log(`  ${anmeldung}`, schritt);
    merkeHartenStopp("umgebung", anmeldung);
    // Ein Eintrag fuer den Lauf, nicht je Karte (Issue #2889, E13): Der Gegenstand ist der Lauf.
    ausfallMelden(anmeldung, REGEL_ANMELDUNG);
    lauf.hardStop = true;
    nacht.neueStoppen = true;
  }
  await paketAuswerten(paket, paket.arbeitskopie);
  lauf.pruefungen.push(paket.pruefung);
  eintraegeDerKarte(paket.id, paket.pruefung, paket.erfolg);
  if (paket.erfolg) {
    log(t("paketFertigLog", { id: paket.id, minuten, commit: paket.commit }), schritt);
    nacht.fertig.set(paket.id, eintrag);
    return;
  }
  paketAbschliessen(eintrag, anmeldung ? { ausgang: "hardStop", grund: anmeldung } : paketOhneErgebnis(eintrag, minuten, nacht.repoRoot), lauf, nacht);
}

/**
 * Baut ein wartendes Paket ab, dessen Karte nicht mehr in Ready liegt (Issue #2789): Das GO ist
 * zurueckgenommen wie beim Nachholen in `wartendeLesen` (E4) — Verweise weg, Kommentar an die
 * Karte, Arbeitskopie weg. Die Karte bleibt, wo der Mensch sie hingelegt hat, und der Lauf nimmt
 * sie nicht noch einmal.
 */
function wartendZurueckgenommen(eintrag, nacht) {
  const { paket } = eintrag;
  nacht.fertig.delete(paket.id);
  nacht.ausgelassen.add(paket.id);
  arbeitskopieAbbauen(eintrag, nacht);
  vorgangAbschliessen(eintrag.res?.vorgang, { gelungen: false });
  const kommentar = wartendVerwerfen(paket.id, nacht.repoRoot);
  if (kommentar) wartendVerworfenMelden(paket.id, kommentar);
  else log(t("wartendVerworfenLog", { id: paket.id }));
}

/**
 * Uebernimmt die fertigen Pakete in Board-Reihenfolge (E6): Ein Paket wartet, solange eine
 * Session eines am Board frueheren Pakets laeuft. Ein Paket, das an offener Arbeit des Menschen
 * wartet, wird uebersprungen (Issue #2554, Plan #2546, E7): Spaetere unabhaengige Pakete ueberholen
 * es. Liegt die Karte eines wartenden Pakets nicht mehr in Ready, wird es abgebaut statt
 * uebernommen (Issue #2789). Liefert die Zahl der abgeschlossenen Pakete, abgebaute eingeschlossen.
 */
async function uebernahmenAbarbeiten(args, lauf, nacht) {
  if (nacht.fertig.size === 0) return 0;
  const reihe = abh.board("issue", "list", "--status", "ready").map((i) => String(i.id));
  let erledigt = 0;
  // Loeschen waehrend des Durchlaufs ist bei einer Map sicher: Der Lauf besucht nur, was noch da ist.
  for (const eintrag of nacht.fertig.values()) {
    if (!eintrag.wartend || reihe.includes(eintrag.paket.id)) continue;
    wartendZurueckgenommen(eintrag, nacht);
    erledigt++;
  }
  const rang = (id) => (reihe.includes(id) ? reihe.indexOf(id) : Number.POSITIVE_INFINITY);
  const fertig = [...nacht.fertig.values()].sort((a, b) => rang(a.paket.id) - rang(b.paket.id));
  for (const eintrag of fertig) {
    if ([...nacht.laufend.keys()].some((id) => rang(id) < rang(eintrag.paket.id))) break;
    const ausgang = await paketUebernehmen(eintrag, args, lauf, nacht);  // eslint-disable-line no-await-in-loop -- NOSONAR S9382: Uebernahmen in Board-Reihenfolge, jede auf dem Stand der vorigen
    if (ausgang === "wartet") continue;
    erledigt++;
  }
  return erledigt;
}

/**
 * Ein Paket in den gemeinsamen Stand (E6, E7, E21): Rebase und `--ff-only` ueber `uebernehmen`,
 * mit der Restzeit fuer den Loesungsversuch. Uebernommen zieht der Runner die Karte nach In review
 * (E5); zurueckgestellt bleibt sie in Ready, beim zweiten Mal steht sie schon im Backlog (E8).
 */
async function paketUebernehmen(eintrag, args, lauf, nacht) {
  const { paket, schritt } = eintrag;
  const ergebnis = await uebernehmen(paket, nacht.repoRoot, {
    args, schritt, restzeitReicht: () => restzeitJetzt(args, nacht).reicht, pruefen: eintrag.pruefen === true,
  });
  eintrag.pruefen = false;
  if (paket.uebernahmePruefungMs !== null) nacht.letztePruefungMs = paket.uebernahmePruefungMs;
  // Wartet es an offener Arbeit des Menschen, bleibt es fertig und wird spaeter neu gemessen (Issue #2554).
  if (ergebnis.ausgang === "wartet") {
    paketWartend(eintrag, ergebnis.dateien, nacht);
    return "wartet";
  }
  nacht.fertig.delete(paket.id);
  if (eintrag.wartend) wartendLoesen(paket.id, nacht.repoRoot);
  nacht.gemeinsamePruefungen.push({
    id: paket.id, ausgang: ergebnis.ausgang, zustand: paket.pruefung?.zustand ?? null,
    dauerMs: paket.uebernahmePruefungMs, vermerk: paket.uebernommen?.vermerk ?? null,
  });
  if (ergebnis.ausgang === "uebernommen") {
    abh.board("issue", "move", paket.id, "in_review");
    paketAbschliessen(eintrag, { ausgang: "erfolg", zusammenfuehrung: "uebernommen" }, lauf, nacht);
    // Nach der Uebernahme auf den Hauptzweig (Issue #2469, Plan #2461 E9; Issue #3245, Plan #3219, E2).
    await sichernNachPaket(lauf, paket.id);
    await uebertragungNachDemPaket(nacht.repoRoot, paket.id);
    return ergebnis.ausgang;
  }
  nacht.zurueckgestellt.add(paket.id);
  paketAbschliessen(eintrag, {
    ausgang: "deferred", grund: ergebnis.grund, zusammenfuehrung: "zurueckgestellt",
    rueckstellung: ergebnis.rueckstellung ?? paket.zusammenfuehrung?.rueckstellung ?? null,
  }, lauf, nacht);
  return ergebnis.ausgang;
}

/**
 * Die hoechste Zahl gleichzeitiger voller Prueflaeufe dieses Laufs in den Ergebnisstand
 * (Issue #1792, Plan #1404, E20): aus `belegung.jsonl` fuer das Zeitfenster vom Start bis jetzt.
 * Ein Lesefehler laesst das Feld bei `null` — nicht gemessen, keine geratene Zahl.
 */
function belegungDerNacht() {
  if (!ZUSTAND.LAUF || !belegungLesen || !pruefplatzGrenze) return;
  try {
    ZUSTAND.LAUF.hoechstePrueflaeufe = hoechstePrueflaeufe(belegungLesen(), {
      start: ZUSTAND.LAUF.start, ende: abh.jetzt().toISOString(), grenze: pruefplatzGrenze(),
    });
  } catch (err) {
    log(t("belegungFehler", { fehler: err.message }));
  }
}

/** Kuerzt das Belegungsprotokoll der Pruefplaetze am Ende des Laufs (E11). */
function belegungAmNachtende() {
  if (!belegungKuerzen) return;
  try {
    const { entfernt } = belegungKuerzen();
    if (entfernt > 0) log(t("belegungGekuerzt", { entfernt }));
  } catch (err) {
    log(t("belegungFehler", { fehler: err.message }));
  }
}

/**
 * Der gemeinsame Kern jeder getrennten Umsetzung (Issue #2553, Plan #2546, A1, A2): bis zu `plaetze`
 * Pakete je in einer eigenen Arbeitskopie, Uebernahme per Rebase und `--ff-only`, ein
 * Loesungsversuch und Zurueckstellen (#1347). Der Lauf ueber Ready ruft ihn in Pro immer, auch mit
 * einem Platz; die Kette baut ihre Umsetzungsstufe darauf.
 *
 * Je Durchgang: beginnen, was beginnen darf; uebernehmen, was in Board-Reihenfolge an der Reihe
 * ist; auf das Ende der naechsten Session warten. Die Schleife endet, wenn nichts mehr laeuft und
 * nichts mehr beginnen kann. Den Zustand fuehrt sie wie `implementierungsSchleife` in `lauf`;
 * ihr eigener steht in `nacht`. Im `finally` raeumt sie jede verbliebene Arbeitskopie ab.
 *
 * - `kandidaten(offen)` liefert `{ karten }` in Board-Reihenfolge — die Karten, die `offen` gelten
 *   laesst — oder `{ ohneArbeit }` mit dem Fall des Laufs, wenn keine bleibt.
 * - `grenze` ist die Laufgrenze in Minuten (E13), `null` ohne Grenze.
 * - `vorStart(id)` nennt vor jedem Paket einen Grund, der das Starten beendet, sonst `null`.
 * - `nachSession(id, kennzahlen)` laeuft genau einmal je Session, sobald sie endet — vor Auswertung,
 *   Uebernahme und Warten an offener Arbeit (Issue #2781), mit den Kennzahlen aus ihrem Strom.
 * - `nachPaket(id)` laeuft nach jedem abgeschlossenen Paket, auch einem zurueckgestellten.
 * - `vorgang` nennt das Ziel der Anlaeufe; ohne Angabe gilt `umsetzungsVorgang(top)`.
 * - `startMs` ist der Beginn, von dem an `grenze` zaehlt; ohne Angabe der Start des Laufs. Die
 *   Kette nennt den Beginn ihrer Stufe umsetzung (Issue #2556).
 *
 * Haelt `lauf.lock` beim Aufruf schon den Umsetzungs-Lock, gehoert er dem Aufrufer, und der Kern
 * gibt ihn bei leerem Ready nicht frei. Rueckgabe `{ vorStartGrund, wartend }`: `wartend` nennt je
 * Paket, das am Ende noch an offener Arbeit des Menschen wartet, `{ id, dateien }`.
 */
export async function getrenntUmsetzen({ args, kandidaten, plaetze, lauf, grenze = null, vorStart = null, nachSession = null, nachPaket = null, vorgang, startMs = null }) {
  const nacht = {
    repoRoot: process.cwd(),
    startMs: startMs ?? (Date.parse(ZUSTAND.LAUF?.start ?? "") || abh.jetzt().getTime()),
    laufend: new Map(), fertig: new Map(),
    ausgelassen: new Set(), zurueckgestellt: new Set(), gruende: new Map(),
    paketDauernMs: [], letztePruefungMs: null,
    neueStoppen: false, wartendVermerkt: new Set(),
    gemeinsamePruefungen: [],
    kandidaten, plaetze, grenzeMin: grenze, vorStart, vorStartGrund: null, nachSession, nachPaket, abgeschlossen: [], vorgang,
  };
  lauf.gemeinsamePruefungen = nacht.gemeinsamePruefungen;
  // Dieselbe Liste im Ergebnisstand (Issue #1792, E15): Jede Uebernahme steht dort, sobald sie geprueft ist.
  if (ZUSTAND.LAUF) ZUSTAND.LAUF.gemeinsamePruefungen = nacht.gemeinsamePruefungen;
  LAUF_KONTEXT.karte = null;
  log(t("gleichzeitigStart", { n: plaetze }));
  try {
    // Vor der ersten Auswahl (Issue #2554, Plan #2546, A4): Eine allein wartende Karte bekommt so keine zweite Session.
    await wartendeNachholen(args, lauf, nacht);
    for (let durchgang = 0; durchgang < MAX_ITERATIONS; durchgang++) {
      if (!nacht.neueStoppen && !anhaltenLaeuft() && sitzungsGrenzeFrei(args, lauf)) await neuePaketeStarten(args, lauf, nacht);  // eslint-disable-line no-await-in-loop -- NOSONAR S9382: ein Durchgang der Steuerschleife arbeitet auf dem Stand des vorigen
      const erledigt = await uebernahmenAbarbeiten(args, lauf, nacht);  // eslint-disable-line no-await-in-loop -- NOSONAR S9382: ein Durchgang der Steuerschleife arbeitet auf dem Stand des vorigen
      await nachPaketenLaufen(nacht);  // eslint-disable-line no-await-in-loop -- NOSONAR S9382: der Haken sieht den Stand nach der Uebernahme
      if (nacht.laufend.size === 0) {
        // Eine Uebernahme kann ein abhaengiges Paket freigeben — dann noch ein Durchgang.
        if (erledigt > 0 && !nacht.neueStoppen) continue;
        // Warten nur noch Pakete an offener Arbeit, wartet ein Lauf mit Grenze auf sie (E1).
        if (await aufUebernahmeWarten(args, lauf, nacht)) continue;  // eslint-disable-line no-await-in-loop -- NOSONAR S9382: das Warten gehoert zum Durchgang, danach setzt der Lauf fort
        break;
      }
      await Promise.race([...nacht.laufend.values()].map((e) => e.promise));  // eslint-disable-line no-await-in-loop -- NOSONAR S9382: wartet, bis eine der laufenden Sessions endet
      await sessionsAuswerten(args, lauf, nacht);  // eslint-disable-line no-await-in-loop -- NOSONAR S9382: ein Durchgang der Steuerschleife arbeitet auf dem Stand des vorigen
      await nachPaketenLaufen(nacht);  // eslint-disable-line no-await-in-loop -- NOSONAR S9382: der Haken sieht den Stand nach der Auswertung
    }
  } finally {
    // Fuer die Karten aus dem Code-Review danach (Issue #2543): Hielt die Schleife neue Pakete an,
    // ist der Rahmen des Laufs erschoepft.
    lauf.rahmenErschoepft = nacht.neueStoppen;
    for (const eintrag of [...nacht.laufend.values(), ...nacht.fertig.values()]) arbeitskopieAbbauen(eintrag, nacht);
    belegungAmNachtende();
  }
  const wartend = [...nacht.fertig.values()].filter((e) => e.wartend)
    .map((e) => ({ id: String(e.paket.id), dateien: e.wartendDateien ?? [] }));
  return { vorStartGrund: nacht.vorStartGrund, wartend };
}

/** Ruft `nachPaket` fuer jedes seit dem letzten Aufruf abgeschlossene Paket, in dieser Reihenfolge. */
async function nachPaketenLaufen(nacht) {
  while (nacht.abgeschlossen.length > 0) await nacht.nachPaket(nacht.abgeschlossen.shift());  // eslint-disable-line no-await-in-loop -- NOSONAR S9382: die Haken laufen nacheinander auf demselben Stand
}

/**
 * Der Lauf ueber Ready auf dem Kern (Plan #1404, E2; Issue #2553): die Ready-Karten des
 * Routing-Labels, ohne die drei Haken, mit der Laufgrenze und den Plaetzen des Laufs.
 */
async function gleichzeitigeSchleife(args, ctx, lauf) {
  Object.assign(LAUF_KONTEXT, { karte: null, kandidaten: () => umsetzungsKandidaten(ctx) });
  let gewarnt = false;
  const kandidaten = (offenFilter) => {
    const offen = abh.board("issue", "list", "--status", "ready").filter(offenFilter);
    if (offen.length === 0) return { ohneArbeit: fallLeeresReady(lauf) };
    if (!gewarnt) warnWennLabelNirgendsVorkommt(ctx, offen);
    gewarnt = true;
    const mitLabel = ctx.labelFilter === null ? offen : offen.filter(ctx.hasLabel);
    if (mitLabel.length === 0) return { ohneArbeit: { fall: "keinLabel", daten: { label: ctx.labelFilter, anzahl: offen.length } } };
    return { karten: mitLabel };
  };
  await getrenntUmsetzen({ args, kandidaten, plaetze: args.concurrentPackages, lauf, grenze: args.implementationNightMin ?? null });
}

/**
 * Wertet die beendeten Sessions aus und prueft danach das Kostenbudget (Issue #1949): Ist es
 * erreicht, enden die laufenden Sessions noch, nur keine neue beginnt.
 */
async function sessionsAuswerten(args, lauf, nacht) {
  for (const eintrag of [...nacht.laufend.values()].filter((e) => e.res)) await paketNachSession(eintrag, args, lauf, nacht);  // eslint-disable-line no-await-in-loop -- NOSONAR S9382: die Auswertungen schreiben nacheinander in denselben Laufzustand
  if (!nacht.neueStoppen && kostenbudgetErreicht(args)) nacht.neueStoppen = true;
}

/**
 * Die Karten, die die Schleife jetzt als naechste aufnaehme (E15): Ready mit Routing-Label,
 * die `pruefeIssueGates` bestehen — so, wie sie im Moment des Anhaltens am Board liegen.
 */
function umsetzungsKandidaten(ctx) {
  const ready = abh.board("issue", "list", "--status", "ready");
  return ready
    .filter((issue) => ctx.labelFilter === null || ctx.hasLabel(issue))
    .filter((issue) => !pruefeIssueGates(issue))
    .map((issue) => String(issue.id));
}

/**
 * Die Implementierungsschleife (Phase 9 aus Issue #398).
 *
 * Liefert ein Ergebnisobjekt und beendet den Prozess NIE selbst. In der Phase endete
 * bis Issue #404 kein Pfad mit `return`: Die vier harten Stopps setzten `hardStop`
 * und brachen mit `break` ab, die uebrigen Enden liessen es ungesetzt, und der
 * Exit-Code entstand am Ende von main(). Wuerde die Schleife selbst exiten, ginge der
 * Unterschied zwischen "sauber beendet" und "hart gestoppt" verloren — und das ist
 * das Signal, das nach dem Lauf gelesen wird.
 */
/**
 * Setzt, bis wann der Lauf auf einen ausgefallenen Dienst wartet (Issue #2889, Plan #2858, E13),
 * nach der Laufart aus `args`; eine feste Endzeit zaehlt ab jetzt, dem Start des Laufs.
 * `NIGHT_AUSFALL_MS` ersetzt nur im Test (wie `NIGHT_STILLE_MS`) die Frist durch eine kurze Spanne
 * ab dem ersten Fehlschlag: Ein Test, der einen Ausfall nachstellt, wartet sonst bis zur Endzeit.
 */
export function ausfallFristSetzen(args, config = ZUSTAND.config) {
  const frist = ausfallFrist(args, config, Date.now());
  const testMs = Number(process.env.NIGHT_AUSFALL_MS);
  ausfallEndzeitSetzen(testMs > 0 ? { endzeitMs: null, ersatzMs: testMs, warten: frist.warten } : frist);
}

export async function laufeImplementierung(args, ctx) {
  await taktgeberLaden(args);
  const lauf = {
    sessions: 0,
    // Die Karten, deren Sitzung in diesem Lauf begonnen hat (Issue #2397, Plan #2393, A2) — je
    // Karte einmal, gegen `--max-tasks` gezaehlt.
    begonnen: new Set(),
    zahlGemeldet: false,
    hardStop: false,
    // Die Ausgaenge von werteRunde als Zaehler, unter ihren eigenen Namen. Der
    // Ausgang indiziert direkt — eine if/else-Kette waere eine zweite Stelle, an der
    // die Woerter des Laufs stehen. `angehalten` (Issue #572) ist kein Fehlschlag und
    // keine Rueckstellung: Es steht als eigener Zaehler daneben, damit die Sichtung nach dem Lauf die
    // wartende Entscheidung nicht in der Rueckstellungszahl sucht.
    // `festgefahren` (Issue #1390) ebenso: die Runden, die die Bremse beendet hat.
    // `haengend` (Issue #2886): die Runden, die die Stille-Wache beendet hat.
    zaehler: { erfolg: 0, deferred: 0, fehlschlag: 0, angehalten: 0, abgebrochen: 0, festgefahren: 0, haengend: 0 },
    // Genau ein Salvage-Versuch pro Issue und Lauf (#167).
    salvageAttempted: new Set(),
    // Der Fall, an dem die Schleife ohne Paket endete (Issue #887) — gemerkt in der
    // Schleife, ausgewertet danach.
    ohneArbeit: null,
    // Was jede Session gepruft und was sie ausgelassen hat (#428) — je Runde ein Eintrag,
    // auch bei hartem Stopp: Der Bericht soll gerade dann sagen, was noch geprueft wurde.
    pruefungen: [],
    lock: null,
    // Der Integrationslauf (Issue #1984): die umgesetzten Pakete dieses Laufs, seine Laeufe, die
    // Plaene mit rotem Lauf und ob der offene des vorigen Laufs schon nachgeholt ist.
    umgesetzt: [],
    integration: [],
    gesperrtePlaene: new Set(),
    nachgeholt: false,
    // Die Pakete, die der Lauf aus den Verweisen frueherer Laeufe nachgeholt hat (Issue #2554).
    wartendeNachgeholt: 0,
  };
  const { zaehler, pruefungen } = lauf;

  try {
    // In Pro immer der gemeinsame Kern, auch mit einem Platz (Issue #2553, Plan #2546, A1, A2);
    // ohne den Pro-Teil `parallel` die Schleife von heute (Issue #2015).
    if (getrenntVerfuegbar()) await gleichzeitigeSchleife(args, ctx, lauf);
    else await implementierungsSchleife(args, ctx, lauf);
    // Vor der Freigabe des Locks: Kein anderer Lauf veraendert den Stand, den er misst.
    await integrationAmEnde(lauf);
  } finally {
    // Nur den eigenen: Wer ihn nicht genommen hat, gibt ihn nicht frei.
    if (lauf.lock?.ok) lauf.lock.freigeben();
    kitStandAbgeben(process.cwd());
    belegungDerNacht();
  }
  // Nach der Freigabe: Die Vorbereitung wartet selbst, bis nichts mehr baut, und nimmt die Sperre.
  await vorbereitungAmEnde(lauf, args);
  aufgabenGrenzeAbschliessen(args, ctx, lauf);
  const { sessions, hardStop } = lauf;

  // Die eine Stelle, die "gab es Arbeit?" beantwortet (Issue #887). Ein harter Stopp ist
  // kein Lauf ohne Arbeit, sondern eine Stoerung: Er traegt seinen `fehlerText`, und ein
  // `noWorkReason` daneben liesse ihn wie einen ruhigen Lauf aussehen. Fehlt der Fall,
  // sagt der Rueckfall ausdruecklich, dass hier eine Lage unbenannt geblieben ist.
  // Ein nachgeholtes Paket ist Arbeit ohne Session (Issue #2554): kein Fall „ohne Arbeit“.
  // An der Bremse des Taktgebers (Issue #3495) nennt deren Zeile im Protokoll den Grund.
  if (sessions === 0 && !hardStop && lauf.wartendeNachgeholt === 0 && !lauf.bremse) {
    const { fall, daten } = lauf.ohneArbeit ?? { fall: null, daten: {} };
    vermerkeOhneArbeit(fall, daten);
  }

  // Der Abschluss gehoert hierher und nicht in main(): Der Dry-Run beendet den Prozess
  // selbst und kaeme an einer Stelle in main() nie an.
  anbindung.laufAbschliessen(hardStop ? "harterStopp" : "regulaer");
  return {
    sessions, hardStop, pruefungen,
    succeeded: zaehler.erfolg,
    deferred: zaehler.deferred,
    ohneNachweis: zaehler.fehlschlag,
    angehalten: zaehler.angehalten,
    abgebrochen: zaehler.abgebrochen,
    festgefahren: zaehler.festgefahren,
    haengend: zaehler.haengend,
    // Die Pruefungen der Uebernahmen (E15) — nur im gleichzeitigen Zweig, sonst bleibt das
    // Ergebnis wie vorher.
    ...(lauf.gemeinsamePruefungen ? { gemeinsamePruefungen: lauf.gemeinsamePruefungen } : {}),
    // Die Integrationslaeufe (Issue #1984) — nur, wenn einer lief.
    ...(lauf.integration.length > 0 ? { integration: lauf.integration } : {}),
  };
}

// --- Der Integrationslauf (Issue #1984, Plan #1969, E7, E9) ---

/**
 * Holt einen offenen Integrationslauf des vorigen Laufs nach, einmal je Lauf und erst mit dem
 * Lock, unmittelbar vor dem ersten Paket (E9). Ist er rot, sperrt er seine Plaene fuer diesen Lauf.
 * In Pro entfaellt das Nachholen (Plan #2145, E15; Issue #2186): Die Pruefung je Karte deckt den
 * Stand ab, und eine Zeile im Protokoll sagt, warum `integration.json` offen bleibt.
 */
export async function integrationVorErstemPaket(lauf) {
  if (lauf.nachgeholt) return;
  lauf.nachgeholt = true;
  if (!abh.integrationNachholen(process.cwd())) return;
  if (await abh.kartenpruefungAktiv(process.cwd())) {
    log(nachholenEntfaelltText());
    return;
  }
  integrationVermerken(lauf, await abh.integration({ anlass: "nachholen", root: process.cwd() }));
}

/**
 * Der Integrationslauf nach dem letzten Paket (Kriterium 4): nur, wenn der Lauf mindestens ein
 * Paket umgesetzt hat, und nicht nach einem harten Stopp oder beim Anhalten — dann misst er einen
 * Stand, von dem der Runner selbst weiss, dass er gestoert ist.
 *
 * Liegen unveroeffentlichte Pakete vor und wirkt der Pro-Teil `build-verdict`, endet der Lauf
 * statt dessen mit der Vorbereitung der Veroeffentlichung (Plan #2131, A1; Issue #2136): Hier
 * merkt er sie nur vor, `vorbereitungAmEnde` faehrt sie nach der Freigabe der Sperre. In Community
 * (A2) bleibt es beim Integrationslauf, und sein Eintrag traegt die Pro-Meldung. In Pro (Plan #2145,
 * E1, E14, E15; Issue #2155) weder das eine noch das andere: Die Pakete stehen im Hauptzweig, und
 * der Runner startet die Pruefung je Karte losgeloest (`--card-check --detach`); in Pro mit
 * Build-Dienst statt ihrer die Uebertragung (`--card-transfer --detach`, Issue #3245, Plan #3219, E2).
 */
async function integrationAmEnde(lauf) {
  if (lauf.umgesetzt.length === 0 || lauf.hardStop || anhaltenLaeuft()) return;
  const abschluss = await abh.abschluss(process.cwd());
  if (abschluss.art === "kartenpruefung") {
    log(kartenpruefungStattText(abh.kartenpruefung(process.cwd())));
    return;
  }
  if (abschluss.art === "uebertragung") {
    log(uebertragungStattText(abh.uebertragung(process.cwd(), { anlass: "ende" })));
    return;
  }
  if (abschluss.art === "vorbereitung") {
    log(vorbereitungStattText(abschluss.pakete));
    lauf.vorbereitung = true;
    return;
  }
  const eintrag = await abh.integration({ anlass: "ende", root: process.cwd() });
  if (abschluss.proMeldung) {
    eintrag.vorbereitungPro = abschluss.proMeldung;
    log(vorbereitungProText(abschluss.proMeldung));
  }
  integrationVermerken(lauf, eintrag);
}

/**
 * Die Uebertragung nach einem Paket im Hauptzweig unter `repoRoot` (Issue #3245, Plan #3219, E2):
 * nur in Pro mit Build-Dienst, mit den Abhaengigkeiten dieses Teils. Ein gescheiterter Start haelt
 * nichts an; er steht im Bericht des Laufs.
 */
function uebertragungNachDemPaket(repoRoot, id) {
  return uebertragungNachPaket(repoRoot, id, { abschluss: abh.abschluss, starten: abh.uebertragung });
}

/**
 * Die Vorbereitung am Ende des Laufs ueber Ready (Plan #2131, A1; Issue #2136): dieselbe Stufe wie
 * nach den Ketten, mit den umgesetzten Paketen als ausloesenden Karten, bei Rot mit der
 * Reparaturschleife (Issue #2138). Ihr Bericht geht in den Laufbericht, das Ergebnis jeder Pruefung
 * als Integrationslauf in Laufstand und Ergebnisstand.
 */
async function vorbereitungAmEnde(lauf, args) {
  if (!lauf.vorbereitung) return;
  let budget = KETTE_BUDGET_DEFAULTS;
  try {
    budget = ladeKetteBudget(ZUSTAND.config);
  } catch (e) {
    log(e.message);
  }
  const optionen = { repoRoot: process.cwd(), budgetMin: budget.vorbereitungMin, karten: lauf.umgesetzt.map(String), berichtZiel: [], args };
  // Bei Rot die Reparaturschleife (Issue #2138): jede Pruefung, die erste eingeschlossen, ist ein Integrationslauf.
  const { integrationen } = await anbindung.reparaturSchleife(optionen, await anbindung.vorbereitungLaufen(optionen), { budget });
  for (const integration of integrationen) integrationVermerken(lauf, integration);
}

/**
 * Merkt sich einen Integrationslauf am Lauf, im Laufstand des Laufs und im Ergebnisstand, den der
 * Bericht liest; rote Plaene sperren. Der Laufstand der Pakete bleibt ihr eigener: Der Lauf gehoert
 * keinem Paket allein.
 */
function integrationVermerken(lauf, eintrag) {
  lauf.integration.push(eintrag);
  laufVermerken(t("integrationStand", { anlass: anlassText(eintrag.anlass), zeile: integrationZeile(eintrag) }));
  for (const plan of eintrag.gesperrtePlaene ?? []) lauf.gesperrtePlaene.add(String(plan));
  if (!ZUSTAND.LAUF) return;
  ZUSTAND.LAUF.integration = lauf.integration;
  schreibeErgebnisstand();
}

/** Holt einen offenen Integrationslauf nach und sagt, ob die Karte danach gesperrt ist. */
async function gesperrtNachNachholen(lauf, top, ausgelassen) {
  await integrationVorErstemPaket(lauf);
  return planGesperrt(lauf, top, ausgelassen);
}

/**
 * Gehoert die Karte zu einem Plan mit rotem Integrationslauf (E7)? Dann laesst der Lauf sie aus,
 * sie bleibt unberuehrt in Ready. Eine Reparaturkarte aus einer Vorbereitung (`kit:repair`) geht
 * durch: Sie behebt den Fund, der den Plan sperrt (Issue #2135, Plan #2131 E4).
 */
export function planGesperrt(lauf, top, ausgelassen) {
  if (lauf.gesperrtePlaene.size === 0) return false;
  if (traegtLabel(top.labels, "repair")) return false;
  const plan = planVon(top.body ?? gateKarte(top).body);
  if (plan === null || !lauf.gesperrtePlaene.has(plan)) return false;
  log(planGesperrtText(top.id, plan));
  ausgelassen.add(String(top.id));
  return true;
}
