// SPDX-License-Identifier: MIT
/**
 * board/sicherheit.mjs — Auswertung der Sicherheitspruefung vor dem Push (Issue #1992, Plan
 * #1988 E6, E7): `issue-review security-result --file <antwort> --base <anker> [--cards]`.
 *
 * Ob ein Push anhaelt, haengt nicht vom Lesen eines Modells ab (E6): Das Kit liest die
 * Fundbloecke der Antwort selbst, in der Form der Rolle `sicherheit` (kit/rollen/sicherheit.md,
 * Issue #1990). Ein Fund KRITISCH oder WICHTIG ohne Angreifer, Grenze oder Folge wird hier
 * HINWEIS mit der Gegenprobe „nicht geprueft" — Kriterium 2 von #1978 haengt so nicht davon
 * ab, dass der Pruefer seine eigene Regel einhaelt.
 *
 * Daneben `issue-review review-result --file <antwort>` (Issue #2055, Plan #2038 E3): das
 * nachgeholte Review nach einem Hotfix, die Antwort der Rolle `code-review`. Die Zerlegung der
 * Fundbloecke teilt es mit der Sicherheitspruefung; ein Fund KRITISCH haelt an.
 *
 * Mit `--cards` entsteht je Befund KRITISCH oder WICHTIG eine `[Task]`-Karte im Backlog (E7).
 * Derselbe Befund ist derselbe Titel `Sicherheit: <Angriffsklasse> in <Datei>`; Befunde
 * derselben Klasse in derselben Datei sind ein Befund, die Karte sammelt ihre Fundstellen.
 * Liegt die Karte noch offen, bekommt sie einen Kommentar statt einer zweiten. Keine Karte
 * geht nach Ready, und gebucht wird nichts (E10): Die Karte ist die Spur.
 *
 * Dieselben Funktionen legen mit der Rolle als Parameter die Karten des selbsttaetigen
 * Code-Reviews an (Issue #2539, Plan #2533 E5 bis E7): `review-result --cards` je Fund KRITISCH
 * oder WICHTIG eine Karte `Code-Review: <Art> in <Datei>` mit dem Label `kit:review-finding`, auch
 * fuer einen Folgefund aus einer Karte mit diesem Label (Issue #2841, Plan #2837 E5). Derselbe Fund
 * ist nicht mehr derselbe Titel (Issue #2842, Plan #2837 E6): Der Pruefer schreibt `Bekannt: #N`,
 * und die Zeile gilt nur, wenn der Auftrag (`--brief`) #N unter den Fundkarten nennt. Dann bekommt
 * #N einen Kommentar statt einer neuen Karte, und hat der Mensch #N mit `Abgewiesen:` nach Done
 * gezogen, wird nichts gebucht, und der Fund gilt als abgewiesen. Ohne angenommene Zeile wird jeder
 * Fund eine eigene Karte; traegt sie den Titel einer anderen, steht die Fundstelle dahinter.
 *
 * Das Board erreicht dieses Modul allein ueber die Kommandozeile von board.mjs
 * (`issue list | check-form | create | comment`) — dieselben Gates wie fuer jede Karte, und
 * ein Test setzt die Board-Attrappe ein. Community: `push main` ruft es (E9).
 *
 * QUELLE DER WAHRHEIT: Diese Datei wird im Kit-Repo (claude-workflow-kit) gepflegt.
 * Aenderungen ausschliesslich hier vornehmen, danach `node tools/sync-blobs.mjs`.
 */

import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

import { BoardError } from "./grundlagen.mjs";
import { BEFEHL_PRUEFER, meldungBauen, prueferFuerBoard } from "./meldung.mjs";
import { erkenneLabel, erkenneMarker, labelName, markerName, projektSprache, text, ueberschriftName } from "./namen.mjs";
import { kartenGruppen as kartenGruppenAusGit } from "../checks.mjs";
import { auftragstreueAuswerten } from "./auftragstreue.mjs";

// Die Texte an den Menschen liegen unter kit/texte/board-sicherheit.mjs.
import { TEXTE } from "../texte/board-sicherheit.mjs";

export { TEXTE };

const t = (schluessel, werte) => text(TEXTE, schluessel, werte);

const BOARD = join(dirname(fileURLToPath(import.meta.url)), "..", "board.mjs");

/** Der Name der Rolle `auftragstreue`, zugleich ihr Teil in einer Antwort. */
const AUFTRAGSTREUE = "auftragstreue";

/** Die Spalten, in denen eine Karte als offen gilt; eine Karte in Done ist erledigt. */
const OFFEN = new Set(["backlog", "ready", "in_progress", "in_review"]);

/** Die Pflichtangaben eines Befunds KRITISCH oder WICHTIG (Kriterium 2 von #1978). */
const BELEG = ["angreifer", "grenze", "folge"];

// Die Fundblock-Zeilen der Rolle `sicherheit`. SYNC: kit/rollen/sicherheit.md
const FELDER = Object.freeze({
  Angreifer: "angreifer",
  Grenze: "grenze",
  Folge: "folge",
  Angriffsklasse: "angriffsklasse",
  Fundstelle: "fundstelleRoh",
  Gegenprobe: "gegenprobe",
  Art: "art",
});

// Die fette Kopfzeile eines Fundblocks, auch als Listenpunkt oder Ueberschrift: erst die
// Einleitung abtrennen, dann den Schweregrad lesen — in einem Ausdruck waere er zu verschachtelt.
const EINLEITUNG = /^\s*(?:[-*]\s+)?(?:#{1,6}\s+)?/;
const KOPF = /^\*\*\s*\[?(KRITISCH|WICHTIG|HINWEIS)\]?(.*)$/;
/**
 * Die Zeile `<Feld>: <Wert>` eines Fundblocks, fuer die Felder einer Rolle. Eine Deklaration, kein
 * Pfeil: kit/board/auftragstreue.mjs ruft sie beim Laden, und die beiden Module laden einander.
 */
export function feldMuster(felder) {
  return new RegExp(String.raw`^\s*(?:[-*]\s+)?(${Object.keys(felder).join("|")})\s*:\s*(.*?)\s*$`);
}
const FELD = feldMuster(FELDER);

// Die Fundblock-Zeilen der Rolle `code-review`. SYNC: kit/rollen/code-review.md
const REVIEW_FELDER = Object.freeze({ Fundstelle: "fundstelleRoh", Gegenprobe: "gegenprobe", Art: "art", Bekannt: "bekanntRoh" });
const REVIEW_FELD = feldMuster(REVIEW_FELDER);
// Ein Abschnitt der Antwort beendet den Block davor.
const ABSCHNITT = /^\s{0,3}#{1,6}\s/;
// `<datei>[:<zeile>]` am Anfang der Fundstelle, auch in Backticks.
const FUNDSTELLE = /^`?([^`,\s]+?)(:\d+(?:-\d+)?)?`?(?=[,\s]|$)/;
// Dieselbe Fundstelle als Markdown-Link `[<datei>[:<zeile>]](<ziel>)`, wie Codex sie schreibt;
// ein Satzpunkt danach entfaellt. Den Pfad liefert das Ziel, sofern es in einer Wurzel liegt —
// der Text nennt oft nur den Dateinamen, und den erkennt I7 nicht als Pfad (Issue #2213).
const FUNDSTELLE_LINK = /^\[`?([^`\]\s]+?)(:\d+(?:-\d+)?)?`?\]\(([^)]*)\)(?=[.,\s]|$)/;
// Die Zeilenangabe am Ende eines Linkziels: `:58`, `:58:3`, `:58-60`, `#L58` oder `#L58-L60`.
const ZIEL_ZEILE = /(?::\d+(?:[:-]\d+)?|#L[\dL-]+)$/;
// Der Puffer fuer die Antwort von board.mjs: `issue list` eines grossen Boards uebersteigt die
// Vorgabe von 1 MiB, und spawnSync bricht dann mit ENOBUFS ab (Issue #2086).
const BOARD_PUFFER = 64 * 1024 * 1024;

/** Die Kopfzeile ohne Schweregrad und ohne die schliessenden Sterne. */
function titelAus(rest) {
  return rest.replaceAll("**", "").replace(/^[\s:—-]+/, "").trim();
}

/**
 * Der Pfad eines absoluten Linkziels relativ zur ersten Wurzel, in der es liegt, ohne seine
 * Zeilenangabe; `null` fuer ein relatives Ziel oder eines ausserhalb jeder Wurzel.
 */
function pfadAusZiel(ziel, wurzeln) {
  const pfad = ziel.trim().replaceAll(/^<|>$/g, "").replace(/^file:\/\//, "").replace(ZIEL_ZEILE, "");
  if (!isAbsolute(pfad)) return null;
  for (const wurzel of wurzeln) {
    const rel = relative(wurzel, pfad);
    if (rel !== "" && !rel.startsWith("..") && !isAbsolute(rel)) return rel.split(sep).join("/");
  }
  return null;
}

/** Datei und Fundstelle aus der Zeile `Fundstelle:` eines Befunds, beide `null` ohne lesbare Stelle. */
export function fundstelleLesen(roh, wurzeln) {
  const link = FUNDSTELLE_LINK.exec(roh ?? "");
  const stelle = link ?? FUNDSTELLE.exec(roh ?? "");
  if (!stelle) return { datei: null, fundstelle: null };
  const datei = (link && pfadAusZiel(link[3], wurzeln)) ?? stelle[1];
  return { datei, fundstelle: `${datei}${stelle[2] ?? ""}` };
}

/** Ein gelesener Block als Befund: Felder, Fundstelle, und die Herabstufung ohne Beleg. */
function befundAus(block, wurzeln) {
  const befund = { ...blockBefund(block, FELDER, FELD), herabgestuft: false };
  Object.assign(befund, fundstelleLesen(befund.fundstelleRoh, wurzeln));
  befund.angriffsklasse = befund.angriffsklasse?.replaceAll("`", "").trim() || null;
  const unbelegt = BELEG.some((feld) => !befund[feld]);
  if (befund.schweregrad !== "HINWEIS" && unbelegt) {
    befund.urspruenglich = befund.schweregrad;
    befund.schweregrad = "HINWEIS";
    befund.herabgestuft = true;
    befund.gegenprobe = t("nichtGeprueft");
  }
  return befund;
}

// Die Laenge eines Titels aus dem Fundtext (Issue #2797).
const TITEL_LAENGE = 160;

/** Der Text ohne Markdown-Links: von `[text](ziel)` bleibt `text`. Ohne Regex, der zurueckgreifen muesste. */
function ohneLinks(text) {
  let aus = "";
  let i = 0;
  for (;;) {
    const zu = text.indexOf("](", i);
    const ende = zu < 0 ? -1 : text.indexOf(")", zu);
    if (ende < 0) return aus + text.slice(i);
    const auf = text.lastIndexOf("[", zu);
    if (auf < i) {
      aus += text.slice(i, zu + 2);
      i = zu + 2;
      continue;
    }
    aus += text.slice(i, auf) + text.slice(auf + 1, zu);
    i = ende + 1;
  }
}

/** Der erste Satz eines Absatzes: bis zum ersten `.`, `!` oder `?` vor Leerraum, ausserhalb von Backticks. */
function ersterSatz(absatz) {
  let imCode = false;
  for (let i = 0; i < absatz.length; i++) {
    const z = absatz[i];
    if (z === "`") imCode = !imCode;
    else if (!imCode && ".!?".includes(z) && (i + 1 === absatz.length || /\s/.test(absatz[i + 1]))) return absatz.slice(0, i + 1);
  }
  return absatz;
}

/**
 * Der Titel eines Blocks ohne Titel in der Kopfzeile (Issue #2797): der erste Satz des ersten
 * Absatzes nach der Zeile `Fundstelle:` — ohne sie nach der Kopfzeile —, der keine Feldzeile ist,
 * ohne Markdown-Links und Fettdruck, hoechstens 160 Zeichen. Ohne solchen Absatz leer.
 */
function titelAusText(zeilen, felder, feld) {
  const stelle = zeilen.findIndex((zeile) => felder[feld.exec(zeile)?.[1]] === "fundstelleRoh");
  const absatz = [];
  for (const zeile of zeilen.slice(stelle + 1)) {
    const leer = zeile.trim() === "" || feld.test(zeile);
    if (leer && absatz.length > 0) break;
    if (!leer) absatz.push(zeile.trim());
  }
  const satz = ersterSatz(ohneLinks(absatz.join(" ")).replaceAll("**", "").trim());
  return satz.length <= TITEL_LAENGE ? satz : `${satz.slice(0, TITEL_LAENGE - 1).trimEnd()}…`;
}

/** Schweregrad, Titel, Wortlaut und die Felder eines Blocks — beiden Rollen gemeinsam. */
export function blockBefund(block, felder, feld) {
  const titel = block.titel || titelAusText(block.zeilen.slice(1), felder, feld);
  const befund = { schweregrad: block.schweregrad, titel, wortlaut: block.zeilen.join("\n").trim() };
  for (const zeile of block.zeilen) {
    const m = feld.exec(zeile);
    if (m && befund[felder[m[1]]] === undefined) befund[felder[m[1]]] = m[2];
  }
  return befund;
}

/** Die Fundbloecke einer Antwort, in ihrer Reihenfolge. */
export function bloeckeLesen(antwort) {
  const bloecke = [];
  let offen = null;
  for (const zeile of antwort.split(/\r?\n/)) {
    const kopf = KOPF.exec(zeile.replace(EINLEITUNG, ""));
    if (kopf) {
      offen = { schweregrad: kopf[1], titel: titelAus(kopf[2]), zeilen: [zeile] };
      bloecke.push(offen);
    } else if (ABSCHNITT.test(zeile)) {
      offen = null;
    } else if (offen) {
      offen.zeilen.push(zeile);
    }
  }
  return bloecke;
}

// Die Trennzeile eines Teils in einer Antwort auf einen Auftrag mit mehreren Rollen. SYNC: issueReviewPruefauftrag in kit/board/issue-review.mjs
const ROLLE_TRENNER = /^--- ROLLE ([a-z0-9]+(?:-[a-z0-9]+)*) ---\s*$/;

/** Die Teile einer Antwort je Rolle; der Text vor der ersten Trennzeile steht unter `""`. Ohne Trennzeile `null`. */
function rollenTeile(antwort) {
  const teile = new Map();
  let name = "";
  let gefunden = false;
  for (const zeile of antwort.split(/\r?\n/)) {
    const m = ROLLE_TRENNER.exec(zeile);
    if (m) {
      name = m[1];
      gefunden = true;
      if (!teile.has(name)) teile.set(name, []);
      continue;
    }
    if (!teile.has(name)) teile.set(name, []);
    teile.get(name).push(zeile);
  }
  return gefunden ? new Map([...teile].map(([n, zeilen]) => [n, zeilen.join("\n")])) : null;
}

/**
 * Der Teil einer Rolle in einer Antwort (Plan #2581 E13): ohne Trennzeilen die ganze Antwort,
 * mit ihnen der Teil hinter `--- ROLLE <name> ---`, ohne ihn leer.
 */
export function rollenTeil(antwort, name) {
  const teile = rollenTeile(antwort);
  return teile === null ? antwort : (teile.get(name) ?? "");
}

/** Die Antwort ohne den Teil einer Rolle; ohne Trennzeilen unveraendert. */
function ohneRollenTeil(antwort, name) {
  const teile = rollenTeile(antwort);
  return teile === null ? antwort : [...teile].filter(([n]) => n !== name).map(([, inhalt]) => inhalt).join("\n");
}

/**
 * Urteil und Befunde einer Prueferantwort: `kritisch`, wenn ein Fund KRITISCH bleibt;
 * `ausfall` bei leerer Antwort; sonst `gruen`, auch mit Funden WICHTIG und HINWEIS.
 * Eine Antwort ohne Fundblock ist "nichts gefunden" — die Rolle verlangt, das hinzuschreiben.
 * `wurzeln` sind die Verzeichnisse, gegen die ein absolutes Linkziel relativ wird (Issue #2213).
 */
export function sicherheitAuswerten(antwort, { wurzeln = [] } = {}) {
  if (typeof antwort !== "string" || antwort.trim() === "") {
    return { ergebnis: "ausfall", grund: t("antwortLeer"), befunde: [] };
  }
  const befunde = bloeckeLesen(antwort).map((block) => befundAus(block, wurzeln));
  const ergebnis = befunde.some((b) => b.schweregrad === "KRITISCH") ? "kritisch" : "gruen";
  return { ergebnis, befunde };
}

/**
 * Ein Block der Rolle `code-review` als Befund (Issue #2538, Plan #2533 E5): `datei` aus der Zeile
 * `Fundstelle:`, ohne sie `?`, und die Kennung `<Art> in <Datei>`. Die Kennung erkennt einen Fund
 * wieder, auch wenn der Pruefer ihn im naechsten Lauf anders betitelt.
 */
function reviewBefundAus(block, wurzeln) {
  const befund = blockBefund(block, REVIEW_FELDER, REVIEW_FELD);
  const { datei, fundstelle } = fundstelleLesen(befund.fundstelleRoh, wurzeln);
  befund.datei = datei ?? "?";
  befund.fundstelle = fundstelle;
  befund.kennung = `${befund.art?.replaceAll("`", "").trim() || "?"} in ${befund.datei}`;
  return befund;
}

/**
 * Urteil und Befunde einer Antwort der Rolle `code-review` (Issue #2055, Plan #2038 E3): das
 * nachgeholte Review nach einem Hotfix. `kritisch`, wenn ein Fund KRITISCH ist; `ausfall` bei
 * leerer Antwort; sonst `ok` mit allen Befunden. Die Rolle kennt weder Angreifer noch Grenze
 * noch Folge, darum stuft hier nichts herab. `wurzeln` wie bei `sicherheitAuswerten`. Den Teil
 * `--- ROLLE auftragstreue ---` laesst das Urteil ausser Betracht (Plan #2581 E13): Seine Funde
 * wertet `fidelityResult` aus, und ein KRITISCH dort haelt den `push main` nach einem Hotfix nicht an.
 * Bleibt ohne diesen Teil nichts uebrig, fehlt das Code-Review: `ausfall` (Issue #2719).
 */
export function reviewAuswerten(antwort, { wurzeln = [] } = {}) {
  if (typeof antwort !== "string" || antwort.trim() === "") {
    return { ergebnis: "ausfall", grund: t("reviewAntwortLeer"), befunde: [] };
  }
  const codeReview = ohneRollenTeil(antwort, AUFTRAGSTREUE);
  if (codeReview.trim() === "") return { ergebnis: "ausfall", grund: t("reviewTeilFehlt"), befunde: [] };
  const befunde = bloeckeLesen(codeReview).map((block) => reviewBefundAus(block, wurzeln));
  const ergebnis = befunde.some((b) => b.schweregrad === "KRITISCH") ? "kritisch" : "ok";
  return { ergebnis, befunde };
}

// Der Abschnitt der Fundkarten im Auftrag; er endet an der naechsten Abschnittszeile `--- … ---`.
// SYNC: kit/rollen/code-review.md, kit/rollen/auftragstreue.md
const FUNDKARTEN_ABSCHNITT = "--- BEKANNTE FUNDKARTEN ---";
const AUFTRAG_ABSCHNITT = /^--- .+ ---\s*$/;
// Eine Fundkarte im Abschnitt: `- #<nummer> …`. SYNC: fundkarteOffen, fundkarteAbgewiesen in kit/texte/board-issue-review.mjs
const FUNDKARTE_ZEILE = /^\s*-\s*#(\d+)\b/;

/**
 * Die Nummern der Fundkarten, die der Auftrag `auftrag` nennt (Issue #2842, Plan #2837 E6): je
 * Abschnitt `--- BEKANNTE FUNDKARTEN ---` die Zeilen `- #N …`. Ein Auftrag mit mehreren Rollen
 * traegt den Abschnitt je Rolle; gezaehlt wird jeder.
 */
export function genannteFundkarten(auftrag) {
  const nummern = new Set();
  let drin = false;
  for (const zeile of String(auftrag ?? "").split(/\r?\n/)) {
    if (AUFTRAG_ABSCHNITT.test(zeile)) {
      drin = zeile.trim() === FUNDKARTEN_ABSCHNITT;
      continue;
    }
    const m = drin ? FUNDKARTE_ZEILE.exec(zeile) : null;
    if (m) nummern.add(m[1]);
  }
  return nummern;
}

/**
 * Setzt `bekannt` je Befund (Issue #2842): die Nummer aus `Bekannt: #N`, wenn der Auftrag sie
 * nennt, sonst `null` — auch eine Nummer, die das fremde Modell sich ausgedacht hat, wird keine
 * Zuordnung. `abgewiesen` steht vorerst auf `false`; erst das Buchen am Board weiss es besser.
 */
function bekanntSetzen(befunde, genannt) {
  for (const befund of befunde) {
    const nummer = /#?(\d+)/.exec(befund.bekanntRoh ?? "")?.[1] ?? null;
    befund.bekannt = nummer !== null && genannt.has(nummer) ? nummer : null;
    befund.abgewiesen = false;
  }
}

/** Die Fundkarten des Auftrags in der Datei `pfad`; ohne Datei oder unlesbar keine. */
function fundkartenAusAuftrag(pfad) {
  if (typeof pfad !== "string" || pfad === "") return new Set();
  try {
    return genannteFundkarten(readFileSync(pfad, "utf-8"));
  } catch {
    return new Set();
  }
}

/** Der Kartentitel eines Befunds ohne Praefix — zugleich seine Kennung (E7). */
export function befundTitel(befund) {
  return `Sicherheit: ${befund.angriffsklasse ?? "?"} in ${befund.datei ?? "?"}`;
}

/** Der Kartentitel eines Funds des Code-Reviews ohne Praefix — die Kennung mit festem Anfang (E5). */
export function reviewTitel(befund) {
  return `Code-Review: ${befund.kennung}`;
}

/** Die Befunde der Stufen einer Rolle, je Titel eine Gruppe, in der Reihenfolge der Antwort. */
function befundGruppen(befunde, rolle = ROLLEN.sicherheit) {
  const gruppen = new Map();
  for (const befund of befunde) {
    if (!rolle.stufen.includes(befund.schweregrad)) continue;
    const titel = rolle.titel(befund);
    if (!gruppen.has(titel)) gruppen.set(titel, { titel, befunde: [] });
    gruppen.get(titel).befunde.push(befund);
  }
  return [...gruppen.values()];
}

/** Ob `night.stufen` aktiv ist: eine Stufe mit Modell oder Kommando. SYNC: stufenEinstellung in kit/night/session.mjs */
function stufenAktiv(config) {
  const roh = config?.night?.stufen;
  if (!roh || typeof roh !== "object") return false;
  const belegt = (wert) => typeof wert === "string" && wert.trim() !== "";
  return ["leicht", "mittel", "schwer"].some((stufe) => belegt(roh[stufe]?.modell) || belegt(roh[stufe]?.kommando));
}

const nichtLeer = (wert) => typeof wert === "string" && wert.trim() !== "";

/**
 * `Autor-Modell:` aus `reviewModel`, sonst der Name `reviewCommand`, sonst `KIT_AGENT_MODEL` (E7).
 * Nie die Kommandozeile aus `reviewCommand`: Sie kann einen Zugangsschluessel tragen, und die
 * Fundkarte liest jeder am Board (Issue #2864).
 */
function autorModell(config, env) {
  const befehl = nichtLeer(config?.reviewCommand) ? BEFEHL_PRUEFER : null;
  return [config?.reviewModel, befehl, env.KIT_AGENT_MODEL].find(nichtLeer)?.trim() ?? "unbekannt";
}

/**
 * Die Zeilen nach `Autor-Modell:` im Kontext: Sitzungsumfang, dazu bei aktivem `night.tiers`
 * die Aufgabenstufe `schwer` mit Grund, sonst `Empfohlenes Modell:` nach der Regel aus
 * `/issues` — der erste Eintrag von `night.models` fuer Sicherheitslogik, ohne Liste keine Zeile.
 */
function steuerZeilen(config, sprache, rolle) {
  const zeilen = [`${markerName("sitzungsumfang", sprache)} ${rolle.text("sitzungsumfang")}`];
  if (stufenAktiv(config)) {
    zeilen.push(`${markerName("aufgabenstufe", sprache)} schwer`, `Stufengrund: ${rolle.text("stufengrund")}`);
    return zeilen;
  }
  const modelle = config?.night?.modelle;
  const erstes = Array.isArray(modelle) ? modelle.find((m) => typeof m === "string" && m.trim() !== "") : undefined;
  if (erstes) zeilen.push(`${markerName("empfohlenesModell", sprache)} ${erstes.trim()}`);
  return zeilen;
}

/** Die Karten, deren Commits seit dem Anker die Datei beruehrt haben. */
function verursacherKarten(datei, ermittelt) {
  if (ermittelt.fehler !== undefined) return [];
  return [...new Set(ermittelt.gruppen
    .filter((g) => g.karte !== null && g.dateien.has(datei))
    .map((g) => String(g.karte)))];
}

/** `Verursacher:` — die Karten aus `verursacherKarten`; ohne Fundstelle (`?`) ungeklaert (E5). */
function verursacherZeile(datei, basis, ermittelt) {
  if (datei === "?") return `Verursacher: ${t("verursacherUngeklaert")}`;
  if (ermittelt.fehler !== undefined) return `Verursacher: ${t("verursacherUnbekannt", { fehler: ermittelt.fehler })}`;
  const karten = verursacherKarten(datei, ermittelt);
  if (karten.length === 0) return `Verursacher: ${t("verursacherKeine", { basis })}`;
  const liste = karten.map((k) => "Issue #" + k).join(", ");
  return `Verursacher: ${liste}`;
}

/**
 * Die Stellen eines Funds fuer `## Aufgabe`: seine Fundstelle; ohne sie die Dateien, die seine
 * Karten seit dem Anker geaendert haben (`karten`, etwa die Karte eines Funds `fehlt` der
 * Auftragstreue, Issue #2841), sonst `?`.
 */
function stellenZeilen(befund, karten, ermittelt) {
  const stelle = befund.fundstelle ?? (befund.datei === "?" ? null : befund.datei) ?? null;
  if (stelle !== null) return [`- \`${stelle}\` — ${befund.titel}`];
  const dateien = karten.length === 0 || ermittelt.fehler !== undefined
    ? []
    : [...new Set(ermittelt.gruppen.filter((g) => karten.includes(String(g.karte))).flatMap((g) => [...g.dateien]))];
  return dateien.length > 0 ? dateien.map((d) => `- \`${d}\` — ${befund.titel}`) : [`- \`?\` — ${befund.titel}`];
}

/** Der Body der Karte in den vier Abschnitten eines Arbeitspakets. */
function kartenBody(gruppe, { verursacher, verursacherIds = [], ermittelt = { gruppen: [] }, config, env, sprache, rolle, pruefer }) {
  const h = (sache) => `## ${ueberschriftName(sache, sprache)}`;
  const stellen = [...new Set(gruppe.befunde.flatMap((b) => stellenZeilen(b, verursacherIds, ermittelt)))];
  const kriterien = gruppe.befunde.map((b) => `- ${rolle.kriterium(b)}`);
  const text = (schluessel) => rolle.text(schluessel, gruppenWerte(gruppe));
  return [
    h("kontext"),
    text("kontextEinleitung"),
    "",
    ...gruppe.befunde.flatMap((b) => [b.wortlaut, ""]),
    verursacher,
    // Ein Fund KRITISCH haelt das Veroeffentlichen an und zaehlt darum als Reparatur (Issue #2093, A6).
    ...(rolle.reparatur && gruppe.befunde.some((b) => b.schweregrad === "KRITISCH") ? [`${markerName("reparatur", sprache)} ${rolle.reparatur}`] : []),
    // Auch ein Aufruf als `--reviewer` erscheint nur als Name (Issue #2864).
    `${markerName("autorModell", sprache)} ${prueferFuerBoard(pruefer) ?? autorModell(config, env)}`,
    ...steuerZeilen(config, sprache, rolle),
    "",
    h("aufgabe"),
    text("aufgabeTest"),
    text("aufgabeEinleitung"),
    ...stellen,
    "",
    h("akzeptanzkriterium"),
    ...kriterien,
    "",
    h("abhaengigkeiten"),
    "Keine.",
    "",
  ].join("\n");
}

/** Die Werte einer Gruppe fuer die Texte einer Rolle: Abweichung und Karte der Auftragstreue, sonst leer. */
const gruppenWerte = (gruppe) => ({ abweichung: gruppe.befunde[0].abweichung ?? null, karte: gruppe.befunde[0].karte ?? "?" });

/** Der Kommentar an die offene Karte desselben Befunds: Teil fuer den PO, darunter der Fundblock im Wortlaut (Issue #2296). */
function kommentarText(gruppe, basis, verursacher, rolle) {
  const einzelheiten = [
    rolle.text("kommentarEinleitung", { ...gruppenWerte(gruppe), basis }),
    "",
    ...gruppe.befunde.flatMap((b) => [b.wortlaut, ""]),
    verursacher,
  ].join("\n");
  return meldungBauen({ kopf: rolle.text("kommentarKopf"), was: rolle.text("poErneutWas"), handlungen: [rolle.text("poErneutHandlung")], einzelheiten, ziel: "board" });
}

/** Ein Titel ohne Praefix der Art (`[Task] …`), zum Vergleich mit der Kennung. */
const ohnePraefix = (titel) => String(titel ?? "").replace(/^\[[^\]]+\]\s*/, "");

/** Ob eine Karte das Label der Sache traegt, gleich in welcher Sprache. */
const traegtLabel = (karte, sache) => (karte?.labels ?? []).some((l) => erkenneLabel(typeof l === "string" ? l : l?.name) === sache);

/**
 * Die Rollen, aus deren Funden Karten entstehen. Je Rolle die Stufen, die eine Karte werden,
 * der Titel, die Texte, das Kriterium, die Zeile `Reparatur:`, das Label und ob der Mensch einen
 * Fund abweisen kann. Die Sicherheitspruefung bleibt, wie sie war (Issue #2539).
 */
const ROLLEN = Object.freeze({
  sicherheit: Object.freeze({
    stufen: ["KRITISCH", "WICHTIG"],
    titel: befundTitel,
    text: t,
    kriterium: (b) => t("akzeptanz", { angreifer: b.angreifer, grenze: b.grenze, folge: b.folge }),
    reparatur: "sicherheit",
    label: () => null,
    abweisbar: false,
  }),
  // KRITISCH und WICHTIG werden Karten mit kit:review-finding; nichts geht in den Reparatur-Kreislauf (Issue #2841, Plan #2837 E5).
  "code-review": Object.freeze({
    stufen: ["KRITISCH", "WICHTIG"],
    titel: reviewTitel,
    text: (schluessel, werte) => t(`review_${schluessel}`, werte),
    kriterium: (b) => t("review_akzeptanz", { titel: b.titel, fundstelle: b.fundstelle ?? b.datei ?? "?" }),
    reparatur: null,
    // Das Label kennzeichnet die Herkunft, auch beim Folgefund (Plan #2837 E5).
    label: () => labelName("reviewFinding"),
    abweisbar: true,
    // Der Zusatz zum Titel, wenn eine andere Karte denselben traegt (Issue #2842, Plan #2837 E6).
    zusatz: (b) => b.fundstelle ?? b.datei ?? "?",
  }),
  // Die Pruefung auf Auftragstreue (Issue #2585, Plan #2581 E6 bis E8): Titel ist die Kennung,
  // KRITISCH (`fehlt`) wird wie WICHTIG eine Karte (Issue #2841, Plan #2837 E5).
  auftragstreue: Object.freeze({
    stufen: ["KRITISCH", "WICHTIG"],
    titel: (b) => b.kennung,
    text: treueText,
    kriterium: (b) => treueText("akzeptanz", {
      abweichung: b.abweichung, karte: b.karte, anforderung: b.anforderung ?? "?", fundstelle: b.fundstelle ?? b.datei ?? "?", titel: b.titel,
    }),
    reparatur: null,
    label: () => labelName("reviewFinding"),
    abweisbar: true,
    // Ohne Fundstelle ist die Anforderung die Stelle eines Funds `fehlt` oder `unbelegt`.
    zusatz: (b) => b.fundstelle ?? b.anforderung ?? b.datei ?? "?",
    // Der Fund nennt seine Karte selbst; sie ist der Verursacher.
    verursacher: (gruppe) => (gruppe.befunde[0].karte === "?" ? null : [gruppe.befunde[0].karte]),
    zusammenlegen: testKarteZusammenlegen,
  }),
});

/**
 * Die Texte der Rolle `auftragstreue`: `treue_<schluessel>_<abweichung>`, wo es ihn gibt, sonst
 * `treue_<schluessel>` — die Aufgabe einer Karte zu Ungefragtem ist eine andere als zu Unbelegtem.
 */
function treueText(schluessel, werte = {}) {
  const genau = `treue_${schluessel}_${werte.abweichung}`;
  return Object.hasOwn(TEXTE.de, genau) ? t(genau, werte) : t(`treue_${schluessel}`, werte);
}

/** Der Titel der Karte des Code-Reviews zum fehlenden Test in einer Datei. SYNC: reviewTitel, Art `test` */
const testKarteTitel = (datei) => `Code-Review: test in ${datei}`;

/** Ob die Zeile `Verursacher:` eines Bodys die Karte `nr` nennt. */
function nenntVerursacher(body, nr) {
  const zeile = /^Verursacher:(.*)$/m.exec(String(body ?? ""))?.[1] ?? "";
  return new RegExp(String.raw`#${nr}(?!\d)`).test(zeile);
}

/**
 * Derselbe fehlende Test aus beiden Pruefungen wird eine Karte (E8): Ein Fund `unbelegt` mit
 * Fundstelle in X, dessen Karte unter `Verursacher:` der offenen Karte `Code-Review: test in X`
 * steht, wird Kommentar dort. Die Karte liest `issue get`; scheitert das Lesen, bleibt der Fund
 * bei den uebrigen und wird eine eigene Karte. Liefert `{ rest, ergebnisse }`.
 */
function testKarteZusammenlegen(befunde, { board, offen, basis }) {
  const ziele = new Map();
  const rest = [];
  const gelesen = new Map();
  for (const befund of befunde) {
    const ziel = testKarte(befund, { board, offen, gelesen });
    if (ziel === null) {
      rest.push(befund);
      continue;
    }
    const id = String(ziel.id);
    const schluessel = `${id}\u0000${befund.kennung}`;
    if (!ziele.has(schluessel)) ziele.set(schluessel, { id, titel: ohnePraefix(ziel.title), befunde: [] });
    ziele.get(schluessel).befunde.push(befund);
  }
  const ergebnisse = [];
  for (const { id, titel, befunde: eigene } of ziele.values()) {
    const kennung = eigene[0].kennung;
    try {
      board("issue", "comment", id, "--text", zusammenKommentar(eigene, basis));
      ergebnisse.push({ aktion: "kommentiert", id, titel, kennung });
    } catch (err) {
      if (!(err instanceof BoardError)) throw err;
      ergebnisse.push({ aktion: "nicht angelegt", titel, grund: err.message, kennung });
    }
  }
  return { rest, ergebnisse };
}

/**
 * Die offene Karte `Code-Review: test in <Datei>` eines Funds `unbelegt` mit Fundstelle, deren
 * Zeile `Verursacher:` seine Karte nennt, sonst `null`. `gelesen` merkt sich je Karte die Antwort
 * von `issue get`, `null` nach einem gescheiterten Lesen.
 */
function testKarte(befund, { board, offen, gelesen }) {
  if (befund.abweichung !== "unbelegt" || befund.fundstelle === null || befund.karte === "?") return null;
  const ziel = offen.find((k) => ohnePraefix(k.title) === testKarteTitel(befund.datei));
  if (ziel === undefined) return null;
  const id = String(ziel.id);
  if (!gelesen.has(id)) {
    try {
      gelesen.set(id, board("issue", "get", id));
    } catch (err) {
      if (!(err instanceof BoardError)) throw err;
      gelesen.set(id, null);
    }
  }
  return nenntVerursacher(gelesen.get(id)?.body, befund.karte) ? ziel : null;
}

/** Der Kommentar an die Karte des Code-Reviews, die denselben fehlenden Test schon verlangt (E8). */
function zusammenKommentar(befunde, basis) {
  const einzelheiten = [
    treueText("zusammenEinleitung", { karte: befunde[0].karte, basis }),
    "",
    ...befunde.flatMap((b) => [b.wortlaut, ""]),
    `Verursacher: Issue #${befunde[0].karte}`,
  ].join("\n");
  return meldungBauen({ kopf: treueText("zusammenKopf"), was: treueText("zusammenWas"), handlungen: [], einzelheiten, ziel: "board" });
}

/**
 * Legt je Befund KRITISCH oder WICHTIG eine Karte an oder kommentiert die offene Karte mit
 * demselben Titel. Liefert je Gruppe `{ aktion: "angelegt" | "kommentiert", id, titel }`.
 * Eine Karte, die `issue check-form` nicht besteht oder am Board scheitert, wird nicht
 * angelegt und steht als `{ aktion: "nicht angelegt", titel, grund }` da; die naechste Gruppe
 * laeuft weiter (Issue #2213). Scheitert schon das Lesen des Boards, wirft der Aufruf.
 */
export function sicherheitKarten(befunde, abhaengigkeiten = {}) {
  return rollenKarten("sicherheit", befunde, abhaengigkeiten);
}

/**
 * Die Karten des selbsttaetigen Code-Reviews (Issue #2539, Plan #2533 E5 bis E7): je Kennung
 * eines Funds KRITISCH oder WICHTIG `angelegt` (mit `label`, `null`, wenn das Board es nicht
 * annahm, dann mit `labelFehler`; Issue #2841), `kommentiert` an
 * der offenen Karte derselben Kennung oder `abgewiesen` mit der Karte in Done, die der Mensch
 * abgewiesen hat; jeder Eintrag traegt `kennung`. `pruefer` ist das Autor-Modell der Karte,
 * ohne ihn das aus `reviewModel`, `reviewCommand` oder `KIT_AGENT_MODEL`.
 */
export function reviewKarten(befunde, abhaengigkeiten = {}) {
  return rollenKarten("code-review", befunde, abhaengigkeiten);
}

/**
 * Die Karten der Pruefung auf Auftragstreue (Issue #2585, Plan #2581 E6 bis E8): je Kennung eines
 * Funds KRITISCH oder WICHTIG wie bei `reviewKarten`; ein Fund `unbelegt`, den eine offene Karte
 * `Code-Review: test in <Datei>` schon abdeckt, wird Kommentar dort und traegt den Titel dieser Karte.
 */
export function auftragstreueKarten(befunde, abhaengigkeiten = {}) {
  return rollenKarten("auftragstreue", befunde, abhaengigkeiten);
}

/** Die Karten einer Rolle aus `ROLLEN`, nach den Regeln von `sicherheitKarten`. */
function rollenKarten(name, befunde, {
  basis,
  board = boardAufruf,
  kartenGruppen = kartenGruppenAusGit,
  config = {},
  env = process.env,
  cwd = process.cwd(),
  pruefer,
} = {}) {
  const rolle = ROLLEN[name];
  const relevant = befunde.filter((b) => rolle.stufen.includes(b.schweregrad));
  if (relevant.length === 0) return [];
  const sprache = projektSprache(config);
  const ermittelt = kartenGruppen(basis, { cwd });
  const alle = board("issue", "list");
  const offen = alle.filter((k) => OFFEN.has(k.status));
  // Abweisungen nur unter Karten in Done mit kit:repair oder kit:review-finding; die Kommentare
  // liefert erst `issue get`.
  const erledigt = rolle.abweisbar
    ? board("issue", "list", "--status", "done").filter((k) => traegtLabel(k, "repair") || traegtLabel(k, "reviewFinding"))
    : [];
  const umgebung = { basis, board, ermittelt, alle, offen, erledigt, config, env, sprache, rolle, pruefer };
  // Ein Fund mit angenommener Zeile `Bekannt: #N` geht an #N (Issue #2842); nur die Rollen mit Abweisung kennen sie.
  const bekannt = rolle.abweisbar ? relevant.filter((b) => b.bekannt != null) : [];
  const ergebnis = bekannteBuchen(bekannt, umgebung);
  const neu = relevant.filter((b) => !bekannt.includes(b));
  const { rest, ergebnisse: zusammengelegt } = rolle.zusammenlegen
    ? rolle.zusammenlegen(neu, { board, offen, basis })
    : { rest: neu, ergebnisse: [] };
  ergebnis.push(...zusammengelegt);
  const gruppen = rolle.abweisbar ? einzelGruppen(rest, rolle, offen) : befundGruppen(rest, rolle);
  const dir = mkdtempSync(join(tmpdir(), "sicherheit-karte-"));
  try {
    for (const gruppe of gruppen) {
      const datei = join(dir, `karte-${ergebnis.length + 1}.md`);
      const kennung = rolle.abweisbar ? { kennung: gruppe.befunde[0].kennung } : {};
      try {
        ergebnis.push({ ...gruppeBuchen(gruppe, { ...umgebung, datei }), ...kennung });
      } catch (err) {
        if (!(err instanceof BoardError)) throw err;
        ergebnis.push({ aktion: "nicht angelegt", titel: gruppe.titel, grund: err.message, ...kennung });
      }
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  return ergebnis;
}

/**
 * Je Fund eine Gruppe (Issue #2842, Plan #2837 E6): Verschiedene Beanstandungen gleicher Art in
 * einer Datei bleiben einzeln. Traegt ein anderer Fund dieser Antwort oder eine offene Karte
 * denselben Titel, steht der Zusatz der Rolle (die Fundstelle) in Klammern dahinter.
 */
function einzelGruppen(befunde, rolle, offen) {
  const anzahl = new Map();
  for (const befund of befunde) anzahl.set(rolle.titel(befund), (anzahl.get(rolle.titel(befund)) ?? 0) + 1);
  const offeneTitel = new Set(offen.map((k) => ohnePraefix(k.title)));
  return befunde.map((befund) => {
    const titel = rolle.titel(befund);
    const gleich = anzahl.get(titel) > 1 || offeneTitel.has(titel);
    return { titel: gleich ? `${titel} (${rolle.zusatz(befund)})` : titel, befunde: [befund] };
  });
}

/** Ob an der Karte `id` aus `erledigt` ein Kommentar mit `Abgewiesen:` beginnt (E6). */
function istAbgewiesen(id, { board, erledigt }) {
  if (!erledigt.some((k) => String(k.id) === id)) return false;
  const voll = board("issue", "get", id);
  return (voll?.comments ?? []).some((c) => erkenneMarker(c?.body) === "abgewiesen");
}

/** Die Zeile `Verursacher:` einer Gruppe und die Karten dahinter. */
function verursacherVon(gruppe, { basis, ermittelt, rolle }) {
  const genannt = rolle.verursacher?.(gruppe) ?? null;
  const ids = genannt ?? verursacherKarten(gruppe.befunde[0].datei, ermittelt);
  const zeile = genannt === null
    ? verursacherZeile(gruppe.befunde[0].datei, basis, ermittelt)
    : `Verursacher: ${genannt.map((k) => "Issue #" + k).join(", ")}`;
  return { ids, zeile };
}

/**
 * Die Funde mit angenommener Zeile `Bekannt: #N` (Issue #2842, Plan #2837 E6), je Nummer eine
 * Gruppe: an einer abgewiesenen Karte nichts (`abgewiesen`), sonst ein Kommentar an #N
 * (`kommentiert`). Scheitert der Kommentar am Board, steht die Gruppe als `nicht angelegt` da.
 */
function bekannteBuchen(befunde, umgebung) {
  const { basis, board, alle, rolle } = umgebung;
  const gruppen = new Map();
  for (const befund of befunde) {
    const id = String(befund.bekannt);
    if (!gruppen.has(id)) gruppen.set(id, { id, titel: ohnePraefix(alle.find((k) => String(k.id) === id)?.title) || `#${id}`, befunde: [] });
    gruppen.get(id).befunde.push(befund);
  }
  const ergebnis = [];
  for (const gruppe of gruppen.values()) {
    const kennung = gruppe.befunde[0].kennung;
    try {
      if (istAbgewiesen(gruppe.id, umgebung)) {
        ergebnis.push({ aktion: "abgewiesen", id: gruppe.id, titel: gruppe.titel, kennung });
        continue;
      }
      const { zeile } = verursacherVon(gruppe, umgebung);
      board("issue", "comment", gruppe.id, "--text", kommentarText(gruppe, basis, zeile, rolle));
      ergebnis.push({ aktion: "kommentiert", id: gruppe.id, titel: gruppe.titel, kennung });
    } catch (err) {
      if (!(err instanceof BoardError)) throw err;
      ergebnis.push({ aktion: "nicht angelegt", titel: gruppe.titel, grund: err.message, kennung });
    }
  }
  return ergebnis;
}

/**
 * Eine Gruppe am Board: Kommentar an die offene Karte desselben Titels (nur die Sicherheitspruefung,
 * Issue #2842) oder eine neue Karte nach check-form.
 */
function gruppeBuchen(gruppe, { basis, board, ermittelt, alle, offen, config, env, sprache, rolle, pruefer, datei }) {
  const { ids: verursacherIds, zeile: verursacher } = verursacherVon(gruppe, { basis, ermittelt, rolle });
  const vorhanden = rolle.abweisbar ? undefined : offen.find((k) => ohnePraefix(k.title) === gruppe.titel);
  if (vorhanden) {
    board("issue", "comment", String(vorhanden.id), "--text", kommentarText(gruppe, basis, verursacher, rolle));
    return { aktion: "kommentiert", id: String(vorhanden.id), titel: gruppe.titel };
  }
  writeFileSync(datei, kartenBody(gruppe, { verursacher, verursacherIds, ermittelt, config, env, sprache, rolle, pruefer }));
  const form = board("issue", "check-form", "--body-file", datei, "--title", gruppe.titel, "--art", "task");
  if (!form?.ok) {
    const verstoesse = (form?.verstoesse ?? []).map((v) => (typeof v === "string" ? v : `${v.gate ?? ""} ${v.meldung ?? v.text ?? ""}`.trim())).join("; ");
    throw new BoardError(t("formVerstoss", { titel: gruppe.titel, verstoesse: verstoesse || form?.fehler || "?" }));
  }
  const neu = board("issue", "create", "--title", gruppe.titel, "--art", "task", "--body-file", datei);
  const id = String(neu.id);
  if (!rolle.abweisbar) return { aktion: "angelegt", id, titel: gruppe.titel };
  const label = rolle.label(verursacherIds, alle);
  if (label === null) return { aktion: "angelegt", id, titel: gruppe.titel, label };
  try {
    board("issue", "label", "add", id, label);
    return { aktion: "angelegt", id, titel: gruppe.titel, label };
  } catch (err) {
    if (!(err instanceof BoardError)) throw err;
    return { aktion: "angelegt", id, titel: gruppe.titel, label: null, labelFehler: err.message };
  }
}

/**
 * Die Wurzeln, gegen die ein Linkziel relativ wird: die des Arbeitsbaums unter `cwd` und die
 * der Hauptkopie, falls `cwd` ein Worktree ist — der Pruefer kann in der Hauptkopie laufen,
 * die Auswertung laeuft im Worktree (Issue #2213). Ausserhalb eines Repositories keine.
 */
function repoWurzeln(cwd) {
  const git = (...args) => {
    const res = spawnSync("git", args, { cwd, encoding: "utf-8" });
    return res.status === 0 ? res.stdout.trim() : "";
  };
  const oben = git("rev-parse", "--show-toplevel");
  const gemeinsam = git("rev-parse", "--path-format=absolute", "--git-common-dir");
  return [...new Set([oben, gemeinsam && dirname(gemeinsam)].filter(Boolean))];
}

/**
 * board.mjs als Kindprozess im Arbeitsverzeichnis des Aufrufs, die Antwort als Objekt. Endet
 * er ungleich 0, gilt eine JSON-Antwort mit `ok: false` als Antwort (so meldet `check-form`
 * einen Verstoss), alles andere wirft.
 */
function boardAufruf(...args) {
  const res = spawnSync(process.execPath, [BOARD, ...args], { encoding: "utf-8", cwd: process.cwd(), maxBuffer: BOARD_PUFFER });
  let antwort;
  try {
    antwort = JSON.parse(res.stdout);
  } catch {
    antwort = undefined;
  }
  if (res.status === 0 && antwort !== undefined) return antwort;
  if (antwort?.ok === false) return antwort;
  const grund = (res.stderr || res.stdout || res.error?.message || `exit ${res.status}`).trim();
  throw new BoardError(t("boardGescheitert", { befehl: args.slice(0, 2).join(" "), grund }));
}

/**
 * `issue-review security-result --file <antwort> --base <anker> [--cards]`: Ergebnis und
 * Befunde als Objekt, mit `--cards` dazu `karten` und `nichtAngelegt` (je Karte Titel und
 * Grund). Ein Aufruffehler wirft; eine leere oder unlesbare Antwort ist das Ergebnis
 * `ausfall` und legt keine Karte an. Eine gescheiterte Kartenanlage aendert das Urteil nicht
 * (Issue #2213).
 */
export function securityResult(args, abhaengigkeiten = {}) {
  if (typeof args.file !== "string" || args.file === "") throw new BoardError(t("fileFehlt"));
  const mitKarten = args.cards === true;
  if (mitKarten && (typeof args.base !== "string" || args.base === "")) throw new BoardError(t("baseFehlt"));
  let antwort;
  try {
    antwort = readFileSync(args.file, "utf-8");
  } catch (e) {
    return { ergebnis: "ausfall", grund: t("antwortUnlesbar", { datei: args.file, grund: e.code || e.message }), befunde: [] };
  }
  const wurzeln = abhaengigkeiten.wurzeln ?? repoWurzeln(abhaengigkeiten.cwd ?? process.cwd());
  const auswertung = sicherheitAuswerten(antwort, { wurzeln });
  if (!mitKarten || auswertung.ergebnis === "ausfall") return auswertung;
  let gebucht;
  try {
    gebucht = sicherheitKarten(auswertung.befunde, { basis: args.base, ...abhaengigkeiten });
  } catch (err) {
    if (!(err instanceof BoardError)) throw err;
    gebucht = befundGruppen(auswertung.befunde).map(({ titel }) => ({ aktion: "nicht angelegt", titel, grund: err.message }));
  }
  const nichtAngelegt = gebucht.filter((k) => k.aktion === "nicht angelegt").map(({ titel, grund }) => ({ titel, grund }));
  return { ...auswertung, karten: gebucht.filter((k) => k.aktion !== "nicht angelegt"), nichtAngelegt };
}

/**
 * `issue-review review-result --file <antwort> [--brief <auftrag>] [--base <anker> --cards] [--reviewer <modell>]`:
 * Ergebnis und Befunde der Rolle `code-review` als Objekt. Mit `--cards` dazu `karten` und
 * `nichtAngelegt` aus `reviewKarten`, fuer KRITISCH und WICHTIG (Issue #2539, #2841); `--reviewer` nennt das
 * Autor-Modell der Karten. `--brief` ist der Auftrag des Pruefers: Nur eine Fundkarte, die er nennt,
 * nimmt `Bekannt: #N` an; je Befund stehen `bekannt` (Nummer oder `null`) und `abgewiesen` (Issue
 * #2842). Ein Aufruffehler wirft; eine leere oder unlesbare Antwort ist `ausfall` und legt keine Karte an.
 */
export function reviewResult(args, abhaengigkeiten = {}) {
  if (typeof args.file !== "string" || args.file === "") throw new BoardError(t("reviewFileFehlt"));
  const mitKarten = args.cards === true;
  if (mitKarten && (typeof args.base !== "string" || args.base === "")) throw new BoardError(t("reviewBaseFehlt"));
  let antwort;
  try {
    antwort = readFileSync(args.file, "utf-8");
  } catch (e) {
    return { ergebnis: "ausfall", grund: t("antwortUnlesbar", { datei: args.file, grund: e.code || e.message }), befunde: [] };
  }
  const wurzeln = abhaengigkeiten.wurzeln ?? repoWurzeln(abhaengigkeiten.cwd ?? process.cwd());
  const auswertung = reviewAuswerten(antwort, { wurzeln });
  bekanntSetzen(auswertung.befunde, fundkartenAusAuftrag(args.brief));
  if (!mitKarten || auswertung.ergebnis === "ausfall") return auswertung;
  const pruefer = typeof args.reviewer === "string" && args.reviewer.trim() !== "" ? args.reviewer.trim() : undefined;
  let gebucht;
  try {
    gebucht = reviewKarten(auswertung.befunde, { basis: args.base, pruefer, ...abhaengigkeiten });
  } catch (err) {
    if (!(err instanceof BoardError)) throw err;
    gebucht = nichtGebucht(auswertung.befunde, ROLLEN["code-review"], err);
  }
  return kartenAntwort(auswertung, gebucht);
}

/** Je Fund, den die Rolle zur Karte macht, `nicht angelegt` mit dem Grund `err`, wenn schon das Lesen des Boards scheiterte. */
function nichtGebucht(befunde, rolle, err) {
  return befunde.filter((b) => rolle.stufen.includes(b.schweregrad))
    .map((b) => ({ aktion: "nicht angelegt", titel: rolle.titel(b), grund: err.message, kennung: b.kennung }));
}

/**
 * Die Antwort mit `karten` und `nichtAngelegt`; je Befund `abgewiesen`, wenn seine Karte `Bekannt: #N`
 * als abgewiesen gebucht ist (Issue #2842). Daran entscheidet `werten` in kit/night/codereview.mjs ueber Rot.
 */
function kartenAntwort(auswertung, gebucht) {
  const abgewiesen = new Set(gebucht.filter((k) => k.aktion === "abgewiesen").map((k) => String(k.id)));
  for (const befund of auswertung.befunde) befund.abgewiesen = befund.bekannt != null && abgewiesen.has(String(befund.bekannt));
  const nichtAngelegt = gebucht.filter((k) => k.aktion === "nicht angelegt").map(({ titel, grund }) => ({ titel, grund }));
  return { ...auswertung, karten: gebucht.filter((k) => k.aktion !== "nicht angelegt"), nichtAngelegt };
}

/** `--expect-cards N,M` als Liste der Nummern; ohne Option oder ohne Wert die leere Liste (Issue #2759). */
const erwarteteKarten = (wert) => (typeof wert === "string" ? wert.split(",").map((nr) => nr.trim()).filter(Boolean) : []);

/**
 * `issue-review fidelity-result --file <antwort> [--brief <auftrag>] [--expect-cards <N,M>] [--cards --base <anker>] [--reviewer <modell>]`
 * (Issue #2585, Plan #2581 E5 bis E8, E13): Ergebnis und Befunde der Rolle `auftragstreue`, aus
 * ihrem Teil der Antwort. Mit `--cards` dazu `karten` und `nichtAngelegt` aus
 * `auftragstreueKarten`, fuer KRITISCH und WICHTIG (Issue #2841); ohne `--cards` fasst es das Board nicht an. Mit
 * `--expect-cards` braucht jede genannte Karte ein Ergebnis, sonst ist es ein Ausfall (Issue #2759);
 * die gelesenen Funde stehen dann daneben und werden mit `--cards` trotzdem gebucht (Issue #2778).
 * `--brief` wie bei `review-result` (Issue #2842).
 */
export function fidelityResult(args, abhaengigkeiten = {}) {
  if (typeof args.file !== "string" || args.file === "") throw new BoardError(t("treueFileFehlt"));
  const mitKarten = args.cards === true;
  if (mitKarten && (typeof args.base !== "string" || args.base === "")) throw new BoardError(t("treueBaseFehlt"));
  let antwort;
  try {
    antwort = readFileSync(args.file, "utf-8");
  } catch (e) {
    return { ergebnis: "ausfall", grund: t("antwortUnlesbar", { datei: args.file, grund: e.code || e.message }), befunde: [] };
  }
  const wurzeln = abhaengigkeiten.wurzeln ?? repoWurzeln(abhaengigkeiten.cwd ?? process.cwd());
  const auswertung = auftragstreueAuswerten(antwort, { wurzeln, karten: erwarteteKarten(args["expect-cards"]) });
  bekanntSetzen(auswertung.befunde, fundkartenAusAuftrag(args.brief));
  // Ein Teilausfall traegt die gelesenen Funde mit; sie werden trotzdem gebucht (Issue #2778).
  if (!mitKarten || (auswertung.ergebnis === "ausfall" && auswertung.befunde.length === 0)) return auswertung;
  const pruefer = typeof args.reviewer === "string" && args.reviewer.trim() !== "" ? args.reviewer.trim() : undefined;
  let gebucht;
  try {
    gebucht = auftragstreueKarten(auswertung.befunde, { basis: args.base, pruefer, ...abhaengigkeiten });
  } catch (err) {
    if (!(err instanceof BoardError)) throw err;
    gebucht = nichtGebucht(auswertung.befunde, ROLLEN.auftragstreue, err);
  }
  return kartenAntwort(auswertung, gebucht);
}
