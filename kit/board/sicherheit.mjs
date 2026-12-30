// SPDX-License-Identifier: MIT
/**
 * board/sicherheit.mjs — Auswertung der Sicherheitspruefung vor dem Push (Issue #1992, Plan
 * #1988 E6, E7): `issue-review security-result --file <antwort> --base <anker> [--commit <sha>] [--cards]`.
 *
 * Ob ein Push anhaelt, haengt nicht vom Lesen eines Modells ab (E6): Das Kit liest die
 * Fundbloecke der Antwort selbst, in der Form der Rolle `sicherheit` (kit/rollen/sicherheit.md,
 * Issue #1990). Ein Fund KRITISCH oder WICHTIG ohne Angreifer, Grenze oder Folge wird hier
 * HINWEIS mit der Gegenprobe „nicht geprueft" — Kriterium 2 von #1978 haengt so nicht davon
 * ab, dass der Pruefer seine eigene Regel einhaelt.
 *
 * Ein Befund KRITISCH oder WICHTIG an einem unveraenderten Teil des Kits haelt nichts an (Issue #3658,
 * Plan #3649 E5): `herkunft` aus lieferstand.mjs ordnet jede Fundstelle am geprueften Commit dem Kit oder
 * dem Projekt zu, und nur Befunde zum Projekt bestimmen Urteil und `[Task]`-Karten. Die zum Kit stehen in `kitBefunde`
 * und werden mit `--cards` je eine `[Human]`-Karte `Sicherheit im Kit: …` mit einem Text an den Anbieter,
 * einmal je Befund (Issue #3659, E6, E7): Eine Karte gleichen Titels in irgendeiner Spalte oder im Archiv
 * haelt ihn zurueck, und `kitZeilen` nennt sie.
 *
 * Das Kommando haelt das Urteil mit dem geprueften Baum in `.claude/sicherheit-nachweis.json` fest
 * (Issue #3661, Plan #3649, E10): `push --to main` verlangt es fuer den Baum des Commits. Mit
 * `--without-proof`, dem Urteil ueber einen Teil des Materials, bleibt die Datei, wie sie ist (Issue #3714).
 *
 * Daneben `issue-review review-result --file <antwort>` (Issue #2055, Plan #2038 E3): das
 * nachgeholte Review nach einem Hotfix, die Antwort der Rolle `code-review`. Die Zerlegung der
 * Fundbloecke teilt es mit der Sicherheitspruefung; ein Fund KRITISCH haelt an.
 *
 * Mit `--cards` entsteht je Befund KRITISCH oder WICHTIG eine `[Task]`-Karte im Backlog (E7).
 * Derselbe Befund ist derselbe Titel `Sicherheit: <Angriffsklasse> in <Datei>`; Befunde
 * derselben Klasse in derselben Datei sind ein Befund, die Karte sammelt ihre Fundstellen.
 * Liegt die Karte noch offen, bekommt sie einen Kommentar statt einer zweiten. Keine Karte
 * geht nach Ready.
 *
 * Nach der Kartenbuchung zaehlen `securityResult`, `reviewResult` und `fidelityResult` mit `--cards`
 * die Funde fuer die Frage nach einer maschinellen Pruefung (Issue #3774, Plan #3768 A2, A3): ueber
 * `findings.mjs count-program` als Kindprozess, eingesetzt als `abhaengigkeiten.zaehlen`. Nur hier ist
 * bekannt, ob ein Fund eine neue Karte wurde, als Kommentar an eine offene ging, vermerkt, abgewiesen oder
 * widerlegt wurde. Das Ergebnis steht als `fundzaehlung` im Ergebnis; ein Fehler beim Zaehlen aendert
 * weder Urteil noch Karten noch Exit-Code (E7). Befunde zum Kit zaehlen nicht (E6). Die Zaehlung gehoert
 * zum Pro-Teil `findings`; in Community entfaellt sie still (Issue #3913).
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
 * Hat das Kit die fruehere Aufgabe eines Funds aufgeraeumt (Issue #3745, Plan #3737 E14), geht der Kommentar
 * an die offene Aufgabe, zu der sie fuehrt; ist keine offen oder der Verbleib nicht lesbar, entsteht eine
 * neue mit `Frühere Karte: #N`. Code-Review und Auftragstreue finden die fruehere ueber `Bekannt: #N`, die
 * Sicherheitspruefung ueber den gleichen Titel. Aufgeraeumt durch das Kit heisst nie abgewiesen.
 *
 * Das Board erreicht dieses Modul allein ueber die Kommandozeile von board.mjs
 * (`issue list | search | check-form | create | comment`) — dieselben Gates wie fuer jede Karte, und
 * ein Test setzt die Board-Attrappe ein. Community: `push main` ruft es (E9).
 *
 * QUELLE DER WAHRHEIT: Diese Datei wird im Kit-Repo (claude-workflow-kit) gepflegt.
 * Aenderungen ausschliesslich hier vornehmen, danach `node tools/sync-blobs.mjs`.
 */

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

import { BoardError, configWurzel } from "./grundlagen.mjs";
import { ausgabe, wirksameEinstellungen } from "./ausgabe.mjs";
import { BEFEHL_PRUEFER, meldungBauen, prueferFuerBoard } from "./meldung.mjs";
import { MARKER, erkenneLabel, erkenneMarker, istFundkarte, labelName, markerName, projektSprache, text, ueberschriftName } from "./namen.mjs";
import { arbeitsbaumHash, kartenGruppen as kartenGruppenAusGit } from "../checks.mjs";
import { auftragstreueAuswerten } from "./auftragstreue.mjs";
import { bodyHash, nachweisWurzel, planHerkunft, pruefrundenNachweise } from "./dokumente.mjs";
import { schwaerzen } from "./geheimnisse.mjs";
import { KOPIE_PFADE, trifftGeschuetzt } from "./geschuetzt.mjs";
import { abweisung, nummerVon, verbleib } from "./konsolidierung-verbleib.mjs";
import { herkunft, inhaltHash, kitStelle, lieferstandLesen } from "./lieferstand.mjs";

// Die Texte an den Menschen liegen unter kit/texte/board-sicherheit.mjs.
import { TEXTE } from "../texte/board-sicherheit.mjs";
// Die Gruende ohne feststellbaren Lieferstand teilt `security-result` mit `code kit-parts`.
import { TEXTE as BOARD_TEXTE } from "../texte/board.mjs";

export { TEXTE };

const t = (schluessel, werte) => text(TEXTE, schluessel, werte);

const BOARD = join(dirname(fileURLToPath(import.meta.url)), "..", "board.mjs");

/** Der Name der Rolle `auftragstreue`, zugleich ihr Teil in einer Antwort. */
const AUFTRAGSTREUE = "auftragstreue";

/**
 * Die Obergrenze eines Auftrags der Sicherheitspruefung in Zeichen, knapp unter der des Pruefers
 * (1.048.576), gemessen am fertigen Auftrag (Feld `zeichen`). Darueber prueft die Kartenpruefung den
 * Stand in Stuecken (Issue #2167), und `review-brief --grenze-pruefen` endet mit `ZU_VIEL_MATERIAL`
 * (Issue #3656, Plan #3649 E8).
 */
export const SICHERHEIT_MAX_ZEICHEN = 1_000_000;

/** Die Ursache eines Ausfalls, wenn ein Auftrag allein ueber `SICHERHEIT_MAX_ZEICHEN` liegt (Issue #3656). */
export const ZU_VIEL_MATERIAL = "zuVielMaterial";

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
// `Folge:` sagt in Alltagssprache, was schiefgehen kann (Issue #4197, Plan #4184 E3).
// `Baut:` nennt die offene Karte, die einen Fund WICHTIG laut ihrer Aufgabe baut (Issue #2992, Plan #2669 A11).
// `Beleg:` (englisch `Evidence:`) belegt einen Fund (Issue #3253, Plan #3219 E10, E17); kit/board/auftragstreue.mjs liest sie ebenso.
const BELEG_FELDER = Object.freeze(Object.fromEntries([MARKER.beleg.de, MARKER.beleg.en].map((z) => [z.slice(0, -1), "belegRoh"])));
const REVIEW_FELDER = Object.freeze({ Fundstelle: "fundstelleRoh", Folge: "folge", Gegenprobe: "gegenprobe", Art: "art", Bekannt: "bekanntRoh", Baut: "bautRoh", ...BELEG_FELDER });
const REVIEW_FELD = feldMuster(REVIEW_FELDER);
// Ein Abschnitt der Antwort beendet den Block davor.
const ABSCHNITT = /^\s{0,3}#{1,6}\s/;
// `<datei>[:<zeile>]` am Anfang der Fundstelle, auch in Backticks. Komma, Semikolon oder Leerraum
// beenden sie; ein Semikolon gehoert nicht zum Dateinamen (Issue #3622).
const FUNDSTELLE = /^`?([^`,;\s]+?)(:\d+(?:-\d+)?)?`?(?=[,;\s]|$)/;
// Dieselbe Fundstelle als Markdown-Link `[<datei>[:<zeile>]](<ziel>)`, wie Codex sie schreibt;
// ein Satzpunkt oder Semikolon danach entfaellt. Den Pfad liefert das Ziel, sofern es in einer Wurzel liegt —
// der Text nennt oft nur den Dateinamen, und den erkennt I7 nicht als Pfad (Issue #2213).
const FUNDSTELLE_LINK = /^\[`?([^`\]\s]+?)(:\d+(?:-\d+)?)?`?\]\(([^)]*)\)(?=[.,;\s]|$)/;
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

/** Der erste Satz eines Texts ohne Markdown-Links und Fettdruck, hoechstens 160 Zeichen. */
function kurzSatz(text) {
  const satz = ersterSatz(ohneLinks(text).replaceAll("**", "").trim());
  return satz.length <= TITEL_LAENGE ? satz : `${satz.slice(0, TITEL_LAENGE - 1).trimEnd()}…`;
}

/**
 * Die Kurzbeschreibung aus einem Ersatzweg (Issue #3622): der erste Satz ohne Backticks. Ein Pfad in
 * Backticks gaelte in `## Aufgabe` als Token der Formpruefung, und einer unter `.claude/` (I8, I9)
 * liesse die Fundkarte gar nicht entstehen.
 */
const ersatzSatz = (text) => kurzSatz(text).replaceAll("`", "");

/** Der Text der Zeile `Fundstelle:` hinter ihrer Ortsangabe, ohne Trennzeichen davor; ohne lesbare Ortsangabe leer (Issue #3622). */
function hinterFundstelle(roh) {
  const stelle = FUNDSTELLE_LINK.exec(roh) ?? FUNDSTELLE.exec(roh);
  return stelle ? roh.slice(stelle[0].length).replace(/^[\s.,;:—–-]+/, "") : "";
}

/**
 * Der Titel eines Blocks ohne Titel in der Kopfzeile (Issue #2797): der erste Satz des ersten
 * Absatzes nach der Zeile `Fundstelle:` — ohne sie nach der Kopfzeile —, der keine Feldzeile ist,
 * ohne Markdown-Links und Fettdruck, hoechstens 160 Zeichen. Folgt kein solcher Absatz, der erste
 * Satz hinter der Ortsangabe in der Zeile `Fundstelle:` selbst, ohne Backticks (Issue #3622); sonst leer.
 */
function titelAusText(zeilen, felder, feld) {
  const stelle = zeilen.findIndex((zeile) => felder[feld.exec(zeile)?.[1]] === "fundstelleRoh");
  const absatz = [];
  for (const zeile of zeilen.slice(stelle + 1)) {
    const leer = zeile.trim() === "" || feld.test(zeile);
    if (leer && absatz.length > 0) break;
    if (!leer) absatz.push(zeile.trim());
  }
  const satz = kurzSatz(absatz.join(" "));
  return satz || (stelle < 0 ? "" : ersatzSatz(hinterFundstelle(feld.exec(zeilen[stelle])[2])));
}

/** Schweregrad, Titel, Wortlaut und die Felder eines Blocks — beiden Rollen gemeinsam. Zeilen in einem Codeblock sind keine Felder. */
export function blockBefund(block, felder, feld) {
  const titel = block.titel || titelAusText(block.zeilen.slice(1), felder, feld);
  const befund = { schweregrad: block.schweregrad, titel, wortlaut: block.zeilen.join("\n").trim() };
  const imCode = imCodeblock(block.zeilen);
  block.zeilen.forEach((zeile, i) => {
    const m = imCode[i] ? null : feld.exec(zeile);
    if (m && befund[felder[m[1]]] === undefined) befund[felder[m[1]]] = m[2];
  });
  // Zuletzt die Folge, die die Rollen `sicherheit` und `code-review` als Feld kennen (Issue #3622).
  if (!befund.titel && befund.folge) befund.titel = ersatzSatz(befund.folge);
  return befund;
}

// Die Zaunzeile eines Codeblocks, auch eingerueckt unter einem Listenpunkt (Issue #3253).
const ZAUN = /^(\s*)(`{3,}|~{3,})/;

/** Die Zeile, die den Codeblock ab `start` schliesst: derselbe Zaun, mindestens so lang; sonst -1. */
function zaunEnde(zeilen, start) {
  const auf = ZAUN.exec(zeilen[start])[2];
  for (let i = start + 1; i < zeilen.length; i++) {
    const zu = /^\s*(`{3,}|~{3,})\s*$/.exec(zeilen[i])?.[1];
    if (zu?.startsWith(auf[0]) && zu.length >= auf.length) return i;
  }
  return -1;
}

/** Je Zeile, ob sie zu einem geschlossenen Codeblock gehoert, Zaunzeilen eingeschlossen. Ein Zaun ohne Ende oeffnet keinen. */
export function imCodeblock(zeilen) {
  const drin = zeilen.map(() => false);
  let i = 0;
  while (i < zeilen.length) {
    const ende = ZAUN.test(zeilen[i]) ? zaunEnde(zeilen, i) : -1;
    if (ende >= 0) drin.fill(true, i, ende + 1);
    i = Math.max(i, ende) + 1;
  }
  return drin;
}

// Die drei Formen der Zeile `Beleg:` (Plan #3219 E10). SYNC: kit/rollen/code-review.md, kit/rollen/auftragstreue.md
const BELEG_URTEIL = /^urteil$/i;
const BELEG_TEST = /^test$/i;
// `Stelle <datei>:<zeile> „<Wortlaut>“`, die Stelle auch in Backticks, der Wortlaut in deutschen,
// englischen oder geraden Anfuehrungszeichen.
const BELEG_STELLE = /^stelle\s+`?([^`\s]+?):(\d+)`?\s+[„“"](.*)[“”"]$/i;

/**
 * Der Beleg eines Fundblocks (Issue #3253, Plan #3219 E10, E11): aus der ersten Zeile `Beleg:` oder
 * `Evidence:` ausserhalb eines Codeblocks `{ form: "urteil" }`, `{ form: "stelle", datei, zeile,
 * wortlaut }` oder `{ form: "test", code }` mit dem Inhalt des geschlossenen Codeblocks direkt
 * darunter, Leerzeilen dazwischen erlaubt. Ohne Zeile, in keiner der drei Formen, bei „Test“ ohne
 * Codeblock oder mit leerem: `null`. Ob der Beleg den Fund traegt, misst er nicht.
 */
export function belegLesen(zeilen) {
  const imCode = imCodeblock(zeilen);
  const feld = feldMuster(BELEG_FELDER);
  const stelle = zeilen.findIndex((zeile, i) => !imCode[i] && feld.test(zeile));
  if (stelle < 0) return null;
  const wert = feld.exec(zeilen[stelle])[2].trim().replace(/\.$/, "");
  if (BELEG_URTEIL.test(wert.replaceAll("`", ""))) return { form: "urteil" };
  const ort = BELEG_STELLE.exec(wert);
  if (ort) return ort[3].trim() === "" ? null : { form: "stelle", datei: ort[1], zeile: Number(ort[2]), wortlaut: ort[3] };
  if (!BELEG_TEST.test(wert.replaceAll("`", ""))) return null;
  let auf = stelle + 1;
  while (auf < zeilen.length && zeilen[auf].trim() === "") auf += 1;
  if (auf >= zeilen.length || !imCode[auf] || !ZAUN.test(zeilen[auf])) return null;
  const einzug = ZAUN.exec(zeilen[auf])[1].length;
  const zu = zaunEnde(zeilen, auf);
  const code = zeilen.slice(auf + 1, zu).map((z) => (z.slice(0, einzug).trim() === "" ? z.slice(einzug) : z.trimStart())).join("\n");
  return code.trim() === "" ? null : { form: "test", code };
}

/**
 * Die Fundbloecke einer Antwort, in ihrer Reihenfolge. In einem Block bleibt ein geschlossener
 * Codeblock beisammen, etwa der Test eines Belegs: Eine Zeile darin beginnt keinen Block und keinen
 * Abschnitt (Issue #3253). Ein Zaun ohne Ende oeffnet keinen Codeblock.
 */
export function bloeckeLesen(antwort) {
  const bloecke = [];
  let offen = null;
  const zeilen = antwort.split(/\r?\n/);
  let i = 0;
  while (i < zeilen.length) {
    const start = i;
    const zeile = zeilen[start];
    const ende = offen && ZAUN.test(zeile) ? zaunEnde(zeilen, start) : -1;
    i = Math.max(start, ende) + 1;
    if (ende >= 0) {
      offen.zeilen.push(...zeilen.slice(start, ende + 1));
      continue;
    }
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
 * Ein Abschnitt der Antwort geschwaerzt. Beginnt er mit der Zeile `Fundstelle:`, gilt ihr Pfad je Teil
 * zwischen `/`: Als Ganzes kann ein langer Pfad wie eine Zufallsfolge aussehen, und der Befund verloere
 * seine Datei. Eine Ortsangabe mit Zuweisung ist kein Pfad.
 */
function abschnittSchwaerzen(zeilen) {
  const ganz = zeilen.join("\n");
  const feld = FELD.exec(zeilen[0]);
  const wert = feld && FELDER[feld[1]] === "fundstelleRoh" ? feld[2] : "";
  const ort = (FUNDSTELLE_LINK.exec(wert) ?? FUNDSTELLE.exec(wert))?.[0] ?? "";
  if (ort === "" || /=|:(?!\d)/.test(ort)) return schwaerzen(ganz);
  const ab = zeilen[0].lastIndexOf(wert);
  return ganz.slice(0, ab) + ort.split("/").map(schwaerzen).join("/") + schwaerzen(ganz.slice(ab + ort.length));
}

/**
 * Die Antwort der Sicherheitspruefung ohne Zugangsdaten (Issue #3660, Plan #3649 E12). Geschwaerzt wird
 * je Abschnitt ab einer Kopf- oder Feldzeile: Ein Schluesselblock ohne Ende naehme sonst Felder oder
 * ganze Befunde mit, und das Urteil hinge daran.
 */
function antwortSchwaerzen(antwort) {
  const abschnitte = [[]];
  for (const zeile of antwort.split("\n")) {
    const beginnt = FELD.test(zeile) || KOPF.test(zeile.replace(EINLEITUNG, ""));
    if (beginnt && abschnitte.at(-1).length > 0) abschnitte.push([]);
    abschnitte.at(-1).push(zeile);
  }
  return abschnitte.map(abschnittSchwaerzen).join("\n");
}

/**
 * Urteil und Befunde einer Prueferantwort: `kritisch`, wenn ein Fund KRITISCH bleibt;
 * `ausfall` bei leerer Antwort; sonst `gruen`, auch mit Funden WICHTIG und HINWEIS.
 * Eine Antwort ohne Fundblock ist "nichts gefunden" — die Rolle verlangt, das hinzuschreiben.
 * `wurzeln` sind die Verzeichnisse, gegen die ein absolutes Linkziel relativ wird (Issue #2213).
 *
 * `zuordnen(fundstelle)` nennt zu einem Befund KRITISCH oder WICHTIG die Herkunft "kit" oder "projekt"
 * (Issue #3658, Plan #3649 E5). Befunde zum Kit stehen nur in `kitBefunde` und zaehlen nicht im Urteil;
 * `befunde` sind die zum Projekt und jeder HINWEIS. Ohne Zuordnung ist alles Projekt.
 *
 * Gelesen wird die geschwaerzte Antwort (Issue #3660): So tragen Karte, Kommentar, `[Human]`-Karte, Titel,
 * Ausgabe und der Stand der Pruefung je Karte keine Zugangsdaten, ohne dass eine Stelle es vergessen kann.
 */
export function sicherheitAuswerten(antwort, { wurzeln = [], zuordnen = () => "projekt" } = {}) {
  if (typeof antwort !== "string" || antwort.trim() === "") {
    return { ergebnis: "ausfall", grund: t("antwortLeer"), befunde: [], kitBefunde: [] };
  }
  const alle = bloeckeLesen(antwortSchwaerzen(antwort)).map((block) => {
    const befund = befundAus(block, wurzeln);
    return befund.schweregrad === "HINWEIS" ? befund : { ...befund, herkunft: zuordnen(befund.fundstelle) };
  });
  const befunde = alle.filter((b) => b.herkunft !== "kit");
  const ergebnis = befunde.some((b) => b.schweregrad === "KRITISCH") ? "kritisch" : "gruen";
  return { ergebnis, befunde, kitBefunde: alle.filter((b) => b.herkunft === "kit") };
}

/**
 * Ein Block der Rolle `code-review` als Befund (Issue #2538, Plan #2533 E5): `datei` aus der Zeile
 * `Fundstelle:`, ohne sie `?`, und die Kennung `<Art> in <Datei>`. Die Kennung erkennt einen Fund
 * wieder, auch wenn der Pruefer ihn im naechsten Lauf anders betitelt.
 */
function reviewBefundAus(block, wurzeln) {
  const befund = blockBefund(block, REVIEW_FELDER, REVIEW_FELD);
  befund.beleg = belegLesen(block.zeilen);
  const { datei, fundstelle } = fundstelleLesen(befund.fundstelleRoh, wurzeln);
  befund.datei = datei ?? "?";
  befund.fundstelle = fundstelle;
  befund.kennung = `${befund.art?.replaceAll("`", "").trim() || "?"} in ${befund.datei}`;
  return befund;
}

/**
 * Urteil und Befunde einer Antwort der Rolle `code-review` (Issue #2055, Plan #2038 E3): das
 * nachgeholte Review nach einem Hotfix. `kritisch`, wenn ein Fund KRITISCH ist; `ausfall` bei
 * leerer Antwort; sonst `ok` mit allen Befunden. Die Rolle kennt weder Angreifer noch Grenze,
 * und eine fehlende Folge haelt nichts auf (Issue #4197), darum stuft hier nichts herab. `wurzeln` wie bei `sicherheitAuswerten`. Den Teil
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
// Der Block der offenen Karten (Issue #2992, Plan #2669 A11). SYNC: kit/rollen/code-review.md, kit/rollen/auftragstreue.md
const OFFENE_KARTEN_ABSCHNITT = "--- OFFENE KARTEN ---";
// Eine offene Karte im Block: die Kopfzeile `- #<nummer> …` am Zeilenanfang; ihre Aufgabe steht eingerueckt
// darunter und nennt keine Karte. SYNC: offeneKarteKopf in kit/texte/board-issue-review.mjs
const OFFENE_KARTE_ZEILE = /^-\s*#(\d+)\b/;
const AUFTRAG_ABSCHNITT = /^--- .+ ---\s*$/;
// Eine Fundkarte im Abschnitt: `- #<nummer> …`. SYNC: fundkarteOffen, fundkarteAbgewiesen, fundkarteAufgeraeumt in kit/texte/board-issue-review.mjs
const FUNDKARTE_ZEILE = /^\s*-\s*#(\d+)\b/;

/**
 * Die Nummern der Fundkarten, die der Auftrag `auftrag` nennt (Issue #2842, Plan #2837 E6): je
 * Abschnitt `--- BEKANNTE FUNDKARTEN ---` die Zeilen `- #N …`. Ein Auftrag mit mehreren Rollen
 * traegt den Abschnitt je Rolle; gezaehlt wird jeder.
 */
export function genannteFundkarten(auftrag) {
  return nummernImAbschnitt(auftrag, FUNDKARTEN_ABSCHNITT, FUNDKARTE_ZEILE);
}

/**
 * Die Nummern der offenen Karten, die der Auftrag `auftrag` im Block `--- OFFENE KARTEN ---` nennt
 * (Issue #2992, Plan #2669 A11): nur die Kopfzeilen `- #N …`, nicht die eingerueckte Aufgabe. Ohne
 * Block — `review-brief` ohne `--open-cards` — keine, und kein Fund wird vermerkt.
 */
export function genannteOffeneKarten(auftrag) {
  return nummernImAbschnitt(auftrag, OFFENE_KARTEN_ABSCHNITT, OFFENE_KARTE_ZEILE);
}

/** Die Nummern aus den Zeilen `muster` unter jedem Abschnitt `kopf` des Auftrags. */
function nummernImAbschnitt(auftrag, kopf, muster) {
  const nummern = new Set();
  let drin = false;
  for (const zeile of String(auftrag ?? "").split(/\r?\n/)) {
    if (AUFTRAG_ABSCHNITT.test(zeile)) {
      drin = zeile.trim() === kopf;
      continue;
    }
    const m = drin ? muster.exec(zeile) : null;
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

/**
 * Setzt `baut` je Befund (Issue #2992, Plan #2669 A11): die Nummer aus `Baut: #N`, wenn der Auftrag
 * sie im Block der offenen Karten nennt, sonst `null`. Vermerkt wird nur ein Fund WICHTIG; das
 * entscheidet die Kartenanlage.
 */
function bautSetzen(befunde, offen) {
  for (const befund of befunde) {
    const nummer = /#?(\d+)/.exec(befund.bautRoh ?? "")?.[1] ?? null;
    befund.baut = nummer !== null && offen.has(nummer) ? nummer : null;
  }
}

/** Der Auftrag in der Datei `pfad`; ohne Datei oder unlesbar leer. */
function auftragLesen(pfad) {
  if (typeof pfad !== "string" || pfad === "") return "";
  try {
    return readFileSync(pfad, "utf-8");
  } catch {
    return "";
  }
}

// Der Block der vermerkten Funde (Issue #2993, Plan #2669 A12). SYNC: vermerkterFundKopf in kit/texte/board-issue-review.mjs
const VERMERKTE_ABSCHNITT = "--- VERMERKTE FUNDE ---";
const VERMERK_KOPF = /^-\s*Vermerk (\S+) — baut #(\d+) — Rolle: ([a-z-]+)(?: — (.*))?$/;
// Die Kennung in den Feldern hinter der Rolle; sie steht dort zur Anzeige, unterscheiden tut die ID.
const VERMERK_KOPF_KENNUNG = /(?:^| — )Kennung: (.+?)(?= — Fundstelle: | — Stufe: |$)/;

// Die Abschnitte, deren Aufbau das Kit bestimmt: Kartentext steht darin einzeilig oder eingerueckt. Jeder andere
// traegt fremden Text im Wortlaut (Material, Auftraege, Plan).
const KIT_ABSCHNITTE = new Set(["--- BEKANNTE FUNDKARTEN ---", VERMERKTE_ABSCHNITT, "--- OFFENE KARTEN ---"]);
const ROLLEN_ABSCHNITT = /^--- ROLLE \S+ ---$/;
// Die Marken des Rahmens um diese Abschnitte (Issue #4167): Sie beginnen keinen fremden Text.
// SYNC: kit/rollen/code-review.md, kit/rollen/auftragstreue.md
const KARTEN_MARKE = /^--- (?:(?:ENDE|END) )?KARTEN [0-9a-f]{32} ---$/;

/**
 * Die Lage nach dem Abschnittskopf `kopf` (Issue #3050): `fremd` ab dem ersten Abschnitt mit fremdem
 * Text, `gelesen` nach dem ersten Block der vermerkten Funde der laufenden Rolle; ein Kopf
 * `--- ROLLE <name> ---` beginnt eine neue Rolle nur vor fremdem Text. `drin` nur im gueltigen Block.
 */
function abschnittBetreten(kopf, { fremd, gelesen }) {
  const rolle = ROLLEN_ABSCHNITT.test(kopf);
  const nachFremdem = fremd || (!rolle && !KIT_ABSCHNITTE.has(kopf) && !KARTEN_MARKE.test(kopf));
  const schonGelesen = rolle && !fremd ? false : gelesen;
  const drin = kopf === VERMERKTE_ABSCHNITT && !nachFremdem && !schonGelesen;
  return { drin, fremd: nachFremdem, gelesen: schonGelesen || drin };
}

/**
 * Die vermerkten Funde, die der Auftrag `auftrag` zur Nachpruefung nennt (Issue #2993, Plan #2669
 * A12): je Vermerk-ID (Issue #3023) `{ vermerkId, kennung, baut, rolle, wortlaut }`, den Wortlaut
 * ohne die Einrueckung des Blocks. Zwei Vermerke derselben Kennung bleiben getrennt. Ohne Block keine.
 * Es zaehlt nur der erste Block je Rolle und nur vor dem ersten Abschnitt mit fremdem Text (Issue
 * #3050): Ein Block, den das Pruefmaterial selbst mitbringt, nennt keinen Vermerk.
 */
export function genannteVermerke(auftrag) {
  const vermerke = new Map();
  let lage = { drin: false, fremd: false, gelesen: false };
  let offen = null;
  for (const zeile of String(auftrag ?? "").split(/\r?\n/)) {
    if (AUFTRAG_ABSCHNITT.test(zeile)) {
      lage = abschnittBetreten(zeile.trim(), lage);
      offen = null;
      continue;
    }
    if (!lage.drin) continue;
    const m = VERMERK_KOPF.exec(zeile);
    if (m) {
      const id = m[1].trim();
      offen = { vermerkId: id, kennung: VERMERK_KOPF_KENNUNG.exec(m[4] ?? "")?.[1]?.trim() ?? id, baut: m[2], rolle: m[3], zeilen: [] };
      vermerke.set(id, offen);
    } else if (offen && (zeile.startsWith("  ") || zeile.trim() === "")) {
      offen.zeilen.push(zeile.slice(2));
    } else {
      offen = null;
    }
  }
  return new Map([...vermerke].map(([k, { zeilen, ...v }]) => [k, { ...v, wortlaut: zeilen.join("\n").trim() }]));
}

/**
 * Setzt `bekannt`, `abgewiesen` und `baut` je Befund aus dem Auftrag in der Datei `pfad`. `baut`
 * bleibt `null` ohne `plaene` (Issue #3013): Der Auftrag traegt fremden Karteninhalt, ein
 * eingeschleuster Block `--- OFFENE KARTEN ---` darf allein keine Karte freigeben.
 */
function ausAuftragSetzen(befunde, pfad, plaene) {
  const auftrag = auftragLesen(pfad);
  bekanntSetzen(befunde, genannteFundkarten(auftrag));
  bautSetzen(befunde, plaene.size > 0 ? genannteOffeneKarten(auftrag) : new Set());
}

const ohneFuehrendeNullen = (nr) => String(nr).replace(/^0+(?=\d)/, "");

/**
 * Die Plaene aus `--open-cards <plan>[,<plan>…]` des Aufrufers (Issue #3013): die vertrauenswuerdige
 * Angabe, getrennt vom Auftrag, welche Karten einen Fund bauen duerfen. Ohne Option die leere Menge.
 */
function bauendePlaene(wert) {
  if (typeof wert !== "string") return new Set();
  return new Set(wert.split(",").map((nr) => nr.trim().replace(/^#/, "")).filter((nr) => /^\d+$/.test(nr)).map(ohneFuehrendeNullen));
}

// Die Spalten einer Karte, die einen Fund noch bauen kann. SYNC: BAUENDE_SPALTEN in kit/board/issue-review.mjs
const BAUEND = new Set(["backlog", "ready", "in_progress"]);

/**
 * Prueft je Befund mit `baut` die Zielkarte am Board, bevor ein Vermerk sie beschreibt (Issue #3013):
 * Sie steht in Backlog, Ready oder In progress und nennt in ihrem Herkunftsfeld (`planHerkunft`,
 * Issue #3018) `Plan: Issue #M` mit `M` aus `plaene`.
 * Sonst wird `baut` zu `null`, und der Fund wird eine Fundkarte.
 */
function bautPruefen(befunde, { board, alle, plaene }) {
  for (const befund of befunde) {
    if (befund.baut == null) continue;
    const karte = alle.find((k) => ohneFuehrendeNullen(k.id) === ohneFuehrendeNullen(befund.baut));
    if (!karte || !BAUEND.has(karte.status) || plaene.size === 0) {
      befund.baut = null;
      continue;
    }
    let body = karte.body;
    try {
      if (typeof body !== "string") body = board("issue", "get", String(karte.id))?.body;
    } catch (err) {
      if (!(err instanceof BoardError)) throw err;
      body = "";
    }
    if (!planHerkunft(body).some((plan) => plaene.has(plan))) befund.baut = null;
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
 * `Sitzungsumfang:` und bei aktivem `night.tiers` `Aufgabenstufe:` mit `Stufengrund:`, der gemeinsame
 * Baustein von `steuerZeilen` und der Aufnahme einer Fundliste (kit/board/aufnahme.mjs, Issue #3632,
 * Plan #3395 E4).
 */
export function umfangUndStufe(config, sprache, { sitzungsumfang, stufe, stufengrund }) {
  const zeilen = [`${markerName("sitzungsumfang", sprache)} ${sitzungsumfang}`];
  if (stufenAktiv(config)) zeilen.push(`${markerName("aufgabenstufe", sprache)} ${stufe}`, `Stufengrund: ${stufengrund}`);
  return zeilen;
}

/**
 * Die Zeilen nach `Autor-Modell:` im Kontext: Sitzungsumfang, dazu bei aktivem `night.tiers`
 * die Aufgabenstufe `schwer` mit Grund, sonst `Empfohlenes Modell:` nach der Regel aus
 * `/issues` — der erste Eintrag von `night.models` fuer Sicherheitslogik, ohne Liste keine Zeile.
 */
function steuerZeilen(config, sprache, rolle) {
  const zeilen = umfangUndStufe(config, sprache, {
    sitzungsumfang: rolle.text("sitzungsumfang"), stufe: "schwer", stufengrund: rolle.text("stufengrund"),
  });
  if (stufenAktiv(config)) return zeilen;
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
 * Die Zeile einer Stelle fuer `## Aufgabe`. Eine Stelle in der installierten Kopie des Kits steht ohne
 * Backticks, dahinter ihre Quelle im Kit und der Weg ueber das Kit-Update: Die Kopie wird nie von Hand
 * geaendert, und die Formpruefung (I9) liesse die Karte sonst nicht entstehen (Issue #3658).
 */
function stelleZeile(stelle, titel) {
  const datei = stelle.replace(/:\d+(?:-\d+)?$/, "");
  if (!KOPIE_PFADE.some((eintrag) => trifftGeschuetzt(datei, eintrag))) return `- \`${stelle}\` — ${titel}`;
  const quelle = datei.replace(/^(?:\.\/)?\.claude\//, "").replace(/^(?=workflow\/|CLAUDE-)/, "templates/");
  return `- ${t("stelleKopie", { stelle, titel, quelle })}`;
}

/**
 * Die Stellen eines Funds fuer `## Aufgabe`: seine Fundstelle; ohne sie die Dateien, die seine
 * Karten seit dem Anker geaendert haben (`karten`, etwa die Karte eines Funds `fehlt` der
 * Auftragstreue, Issue #2841), sonst `?`.
 */
function stellenZeilen(befund, karten, ermittelt) {
  const stelle = befund.fundstelle ?? (befund.datei === "?" ? null : befund.datei) ?? null;
  if (stelle !== null) return [stelleZeile(stelle, befund.titel)];
  const dateien = karten.length === 0 || ermittelt.fehler !== undefined
    ? []
    : [...new Set(ermittelt.gruppen.filter((g) => karten.includes(String(g.karte))).flatMap((g) => [...g.dateien]))];
  return dateien.length > 0 ? dateien.map((d) => stelleZeile(d, befund.titel)) : [`- \`?\` — ${befund.titel}`];
}

/** Der Beleg eines Funds in einer Zeile: Urteil, Stelle mit Wortlaut oder Test (Issue #3257). */
function belegText(beleg) {
  if (beleg?.form === "stelle") return t("belegStelle", { datei: beleg.datei, zeile: beleg.zeile, wortlaut: beleg.wortlaut });
  return t(beleg?.form === "test" ? "belegTest" : "belegUrteil");
}

/** Der Zaun eines Codeblocks um `code`: laenger als jede Folge von Backticks darin. */
function zaunFuer(code) {
  const laengste = Math.max(0, ...(String(code).match(/`+/g) ?? []).map((z) => z.length));
  return "`".repeat(Math.max(3, laengste + 1));
}

/**
 * Die Zeilen der Messung eines bestaetigten Funds auf seiner Karte (Issue #3257, Plan #3219 E8): der
 * Beleg mit dem Grund der Messung und beim Beleg „Test“ der Test als Codeblock. Ohne Messung oder
 * bei einem anderen Ausgang keine.
 */
function messungZeilen(befund) {
  if (befund.messung?.ausgang !== "bestaetigt") return [];
  const zeilen = [t("messungBeleg", { beleg: belegText(befund.beleg), grund: befund.messung.grund }), ""];
  const test = befund.messung.test ?? (befund.beleg?.form === "test" ? befund.beleg.code : null);
  if (typeof test !== "string" || test.trim() === "") return zeilen;
  const zaun = zaunFuer(test);
  return [...zeilen, t("messungTest"), "", `${zaun}js`, test.trimEnd(), zaun, ""];
}

/**
 * Die Folge eines Funds als ein einzeiliger Satz ohne Auszeichnung (Issue #4197, Plan #4184 E3). Der
 * Satz ist fremder Text: Jeder Umbruch wird ein Leerzeichen, damit nichts darin eine eigene feste
 * Zeile der Karte beginnt. Ohne einen Buchstaben leer.
 */
function folgeSatz(roh) {
  const satz = ohneLinks(String(roh ?? "").replaceAll(/[\p{Cc}\s]+/gu, " "))
    .replaceAll(/<\/?\p{L}[^<>]*>/gu, "")
    .replaceAll(/[\p{Cf}*`~]/gu, "")
    .replaceAll(/(?<![\p{L}\p{N}_])_+|(?<!_)_+(?![\p{L}\p{N}_])/gu, "")
    .replaceAll(/ {2,}/g, " ")
    .trim();
  return /\p{L}/u.test(satz) ? satz : "";
}

/** Die Zeile `Folge:` einer Karte: der Satz des schwersten Befunds, der einen nennt; ohne ihn keine. */
function folgeZeilen(gruppe, sprache) {
  const satz = ["KRITISCH", "WICHTIG"]
    .flatMap((stufe) => gruppe.befunde.filter((b) => b.schweregrad === stufe))
    .map((b) => folgeSatz(b.folge))
    .find((s) => s !== "");
  return satz === undefined ? [] : [`${markerName("folge", sprache)} ${satz}`];
}

/** Der Body der Karte in den vier Abschnitten eines Arbeitspakets. */
function kartenBody(gruppe, { verursacher, verursacherIds = [], ermittelt = { gruppen: [] }, config, env, sprache, rolle, pruefer, frueher = null }) {
  const h = (sache) => `## ${ueberschriftName(sache, sprache)}`;
  const stellen = [...new Set(gruppe.befunde.flatMap((b) => stellenZeilen(b, verursacherIds, ermittelt)))];
  const kriterien = gruppe.befunde.map((b) => `- ${rolle.kriterium(b)}`);
  const text = (schluessel) => rolle.text(schluessel, gruppenWerte(gruppe));
  return [
    h("kontext"),
    text("kontextEinleitung"),
    "",
    ...gruppe.befunde.flatMap((b) => [b.wortlaut, "", ...messungZeilen(b)]),
    ...(rolle.folge ? folgeZeilen(gruppe, sprache) : []),
    verursacher,
    // Die Aufgabe desselben Funds, die das Kit aufgeraeumt hatte (Issue #3745, Plan #3737 E14).
    ...(frueher === null ? [] : [`${markerName("fruehereKarte", sprache)} #${frueher}`]),
    // Ein vermerkter Fund, der weiter besteht, verweist auf die bauende Karte (Issue #2993, Plan #2669 A12).
    ...gruppe.befunde.filter((b) => b.vermerktAn).map((b) => t("vermerkVerweis", b.vermerktAn)),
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
 * der Titel, die Texte, das Kriterium, ob die Karte die Zeile `Folge:` traegt, die Zeile
 * `Reparatur:`, das Label und ob der Mensch einen Fund abweisen kann. Die Karten der Sicherheitspruefung tragen `kit:security-finding` und sind
 * nicht abweisbar (Issue #3616).
 */
const ROLLEN = Object.freeze({
  sicherheit: Object.freeze({
    stufen: ["KRITISCH", "WICHTIG"],
    titel: befundTitel,
    text: t,
    kriterium: (b) => t("akzeptanz", { angreifer: b.angreifer, grenze: b.grenze, folge: b.folge }),
    folge: true,
    reparatur: "sicherheit",
    // Das Label kennzeichnet die Herkunft aus der Sicherheitspruefung (Issue #3616).
    label: () => labelName("securityFinding"),
    abweisbar: false,
  }),
  // KRITISCH und WICHTIG werden Karten mit kit:review-finding; nichts geht in den Reparatur-Kreislauf (Issue #2841, Plan #2837 E5).
  "code-review": Object.freeze({
    stufen: ["KRITISCH", "WICHTIG"],
    titel: reviewTitel,
    text: (schluessel, werte) => t(`review_${schluessel}`, werte),
    kriterium: (b) => t("review_akzeptanz", { titel: b.titel, fundstelle: b.fundstelle ?? b.datei ?? "?" }),
    folge: true,
    reparatur: null,
    // Das Label kennzeichnet die Herkunft, auch beim Folgefund (Plan #2837 E5).
    label: () => labelName("reviewFinding"),
    abweisbar: true,
    // Der Zusatz zum Titel, wenn eine andere Karte denselben traegt (Issue #2842, Plan #2837 E6).
    zusatz: (b) => b.fundstelle ?? b.datei ?? "?",
    // Ein Fund WICHTIG mit angenommener Zeile `Baut: #N` wird ein Vermerk an #N (Issue #2992, Plan #2669 A11).
    vermerkbar: true,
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
    // Ein eigenes Label: Die Auftragstreue stellt eine fachliche Frage und gehoert nicht zu den
    // technischen Nacharbeiten (Issue #3785, Plan #3782, Anforderung #3421 Kriterium 2).
    label: () => labelName("fidelityFinding"),
    abweisbar: true,
    // Ohne Fundstelle ist die Anforderung die Stelle eines Funds `fehlt` oder `unbelegt`.
    zusatz: (b) => b.fundstelle ?? b.anforderung ?? b.datei ?? "?",
    // Der Fund nennt seine Karte selbst; sie ist der Verursacher.
    verursacher: (gruppe) => (gruppe.befunde[0].karte === "?" ? null : [gruppe.befunde[0].karte]),
    zusammenlegen: testKarteZusammenlegen,
    vermerkbar: true,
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
      ergebnisse.push(mitFunden({ aktion: "kommentiert", id, titel, kennung }, eigene));
    } catch (err) {
      if (!(err instanceof BoardError)) throw err;
      ergebnisse.push(mitFunden({ aktion: "nicht angelegt", titel, grund: err.message, kennung }, eigene));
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
 * abgewiesen hat; jeder Eintrag traegt `kennung`. Ein Fund WICHTIG mit angenommener Zeile `Baut: #N`
 * wird keine Karte, sondern `vermerkt` mit `baut` und `fund` und einem Kommentar `## Vermerkter Fund`
 * an #N (Issue #2992), nur wenn #N am Board offen in einem der `plaene` steht (Issue #3013).
 * `pruefer` ist das Autor-Modell der Karte, ohne ihn das aus `reviewModel`,
 * `reviewCommand` oder `KIT_AGENT_MODEL`.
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

/**
 * Die Funde hinter einem Eintrag der Buchung, als Symbol ausserhalb der JSON-Ausgabe (Issue #3279):
 * Die Kennung aus Art und Datei trennt zwei Funde gleicher Art in einer Datei nicht, ihre Identitaet schon.
 */
const FUNDE = Symbol("funde");

/** `eintrag` mit den Funden `befunde` unter `FUNDE`, nicht aufzaehlbar: Ausgabe und Vergleiche sehen sie nicht. */
function mitFunden(eintrag, befunde) {
  return Object.defineProperty(eintrag, FUNDE, { value: befunde, enumerable: false });
}

/**
 * Die Karten einer Rolle aus `ROLLEN`, nach den Regeln von `sicherheitKarten`. `art` ist die Ausgabe
 * der Installation: In Community gelten die Pro-Einstellungen wie nicht gesetzt (Issue #3910).
 */
function rollenKarten(name, befunde, {
  basis,
  board = boardAufruf,
  kartenGruppen = kartenGruppenAusGit,
  config: projektConfig = {},
  art = ausgabe({ wurzel: configWurzel() }),
  env = process.env,
  cwd = process.cwd(),
  pruefer,
  plaene = new Set(),
} = {}) {
  const config = wirksameEinstellungen(projektConfig, art);
  const rolle = ROLLEN[name];
  const relevant = befunde.filter((b) => rolle.stufen.includes(b.schweregrad));
  if (relevant.length === 0) return [];
  const sprache = projektSprache(config);
  const ermittelt = kartenGruppen(basis, { cwd });
  const alle = board("issue", "list");
  if (rolle.vermerkbar) bautPruefen(relevant, { board, alle, plaene });
  const offen = alle.filter((k) => OFFEN.has(k.status));
  // Die Karten in Done: Die Kommentare einer Abweisung oder des Aufraeumens liefert erst `issue get`.
  const erledigt = erledigteLesen(board, rolle);
  const umgebung = { basis, board, ermittelt, alle, offen, erledigt, config, env, sprache, rolle, pruefer, frueher: new Map() };
  // Ein Fund mit angenommener Zeile `Bekannt: #N` geht an #N (Issue #2842); nur die Rollen mit Abweisung kennen sie.
  const bekannt = rolle.abweisbar ? relevant.filter((b) => b.bekannt != null) : [];
  const ergebnis = bekannteBuchen(bekannt, umgebung);
  // Ein Fund, dessen aufgeraeumte Aufgabe zu keiner offenen fuehrt, steht in `frueher` und wird wieder eine Karte (Issue #3745).
  const neu = relevant.filter((b) => !bekannt.includes(b) || umgebung.frueher.has(b));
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
        ergebnis.push(mitFunden({ ...gruppeBuchen(gruppe, { ...umgebung, datei }), ...kennung }, gruppe.befunde));
      } catch (err) {
        if (!(err instanceof BoardError)) throw err;
        ergebnis.push(mitFunden({ aktion: "nicht angelegt", titel: gruppe.titel, grund: err.message, ...kennung }, gruppe.befunde));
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

/**
 * Die Karten in Done. Die Sicherheitspruefung braucht sie nur, um eine aufgeraeumte Aufgabe wiederzufinden
 * (Issue #3745): Antwortet das Board darauf nicht, legt sie ihren Befund als neue Karte an.
 */
function erledigteLesen(board, rolle) {
  try {
    return board("issue", "list", "--status", "done");
  } catch (err) {
    if (rolle.abweisbar || !(err instanceof BoardError)) throw err;
    return [];
  }
}

/**
 * Ob der Mensch die gelesene Karte abgewiesen hat (E6): `kit:repair` oder eine Fundkarte (`kit:review-finding`,
 * `kit:fidelity-finding`, Issue #3785) und eine belegte Abweisung `Abgewiesen:` (Issue #3943).
 */
// Kommentar-Herkunft: geprueft in abweisung -- nurVomKit dahinter nimmt nur Kommentare, die die Tafel dem Kit zuschreibt
const istAbgewiesen = (karte) => (traegtLabel(karte, "repair") || istFundkarte(karte))
  && abweisung(karte.comments, karte.body) !== null;

/**
 * Die Spalte der Karte `nummer` aus den Listen des Boards: `issue get` nennt sie bei GitHub nicht, und die
 * Gesamtliste ebenso wenig; dann entscheiden die Spaltenlisten. In keiner offenen Spalte und nicht in Done `null`.
 */
function spalteVon(nummer, { board, alle, erledigt }) {
  const gleiche = (k) => nummerVon(k.id) === nummer;
  if (erledigt.some(gleiche)) return "done";
  const spalte = alle.find(gleiche)?.status;
  if (spalte) return spalte;
  return [...OFFEN].find((s) => board("issue", "list", "--status", s).some((k) => k.status === s && gleiche(k))) ?? null;
}

/** Die Karte `nummer` mit Text, Labels, Kommentaren und Spalte; laesst sie sich nicht lesen, `null`. */
function karteLesen(nummer, umgebung) {
  try {
    return { ...umgebung.board("issue", "get", nummer), id: nummer, status: spalteVon(nummer, umgebung) };
  } catch (err) {
    if (!(err instanceof BoardError)) throw err;
    return null;
  }
}

/**
 * Wohin ein Fund mit `Bekannt: #<id>` gebucht wird (Issue #3745, Plan #3737 E14): `{ ziel }` an diese Karte,
 * `{ abgewiesen: true }` nirgends, weil der Mensch die Karte oder ihre Zielaufgabe abgewiesen hat, oder
 * `{ neu: true }` als neue Aufgabe. Eine Karte, die nicht in Done liegt, ist selbst das Ziel.
 */
function bekannteLage(id, umgebung) {
  const nummer = nummerVon(id);
  if (!umgebung.erledigt.some((k) => nummerVon(k.id) === nummer)) return { ziel: id };
  const karte = karteLesen(nummer, umgebung);
  if (karte === null) return { neu: true };
  if (istAbgewiesen(karte)) return { abgewiesen: true };
  const stand = verbleib(karte, (nr) => karteLesen(nr, umgebung));
  if (stand === null) return { ziel: id };
  if (stand.offen) return { ziel: stand.ziel };
  return stand.karte !== null && istAbgewiesen(stand.karte) ? { abgewiesen: true } : { neu: true };
}

/**
 * Die aufgeraeumte Aufgabe zu einer Gruppe der Sicherheitspruefung (Issue #3745, Plan #3737 E14), die kein
 * `Bekannt:` kennt: unter den Karten in Done mit demselben Titel, die juengste zuerst. `{ ziel }` ist die
 * offene Sicherheitsaufgabe, zu der eine von ihnen fuehrt; sonst ist `frueher` die juengste aufgeraeumte.
 */
function aufgeraeumteSuchen(titel, umgebung) {
  let frueher = null;
  const gleiche = umgebung.erledigt.filter((k) => ohnePraefix(k.title) === titel).sort((a, b) => Number(b.id) - Number(a.id));
  for (const { id } of gleiche) {
    const karte = karteLesen(nummerVon(id), umgebung);
    const stand = karte === null ? null : verbleib(karte, (nr) => karteLesen(nr, umgebung));
    if (stand === null) continue;
    if (stand.offen && traegtLabel(stand.karte, "securityFinding")) return { ziel: stand.karte, frueher: null };
    frueher ??= karte.id;
  }
  return { ziel: null, frueher };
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
 * Gruppe: an einer abgewiesenen Karte nichts (`abgewiesen`), sonst ein Kommentar (`kommentiert`) an #N
 * oder, wenn das Kit #N aufgeraeumt hat, an der offenen Aufgabe, zu der sie fuehrt (Issue #3745). Fuehrt
 * sie zu keiner, stehen die Funde mit #N in `umgebung.frueher` und werden neue Karten. Scheitert der
 * Kommentar am Board, steht die Gruppe als `nicht angelegt` da.
 */
function bekannteBuchen(befunde, umgebung) {
  const gruppen = new Map();
  for (const befund of befunde) {
    const id = String(befund.bekannt);
    if (!gruppen.has(id)) gruppen.set(id, { id, titel: titelAmBoard(id, umgebung), befunde: [] });
    gruppen.get(id).befunde.push(befund);
  }
  const ergebnis = [];
  for (const gruppe of gruppen.values()) {
    const kennung = gruppe.befunde[0].kennung;
    try {
      const eintrag = bekannteGruppeBuchen(gruppe, umgebung);
      if (eintrag === null) for (const befund of gruppe.befunde) umgebung.frueher.set(befund, nummerVon(gruppe.id));
      else ergebnis.push(mitFunden({ ...eintrag, kennung }, gruppe.befunde));
    } catch (err) {
      if (!(err instanceof BoardError)) throw err;
      ergebnis.push(mitFunden({ aktion: "nicht angelegt", titel: gruppe.titel, grund: err.message, kennung }, gruppe.befunde));
    }
  }
  return ergebnis;
}

/** Der Titel der Karte `id` ohne Praefix, ohne sie in der Liste `#<id>`. */
const titelAmBoard = (id, { alle }) => ohnePraefix(alle.find((k) => String(k.id) === id)?.title) || `#${id}`;

/** Eine Gruppe aus `bekannteBuchen` am Board; `null`, wenn ihre Funde neue Karten werden. */
function bekannteGruppeBuchen(gruppe, umgebung) {
  const { basis, board, rolle } = umgebung;
  const lage = bekannteLage(gruppe.id, umgebung);
  if (lage.neu) return null;
  if (lage.abgewiesen) return { aktion: "abgewiesen", id: gruppe.id, titel: gruppe.titel };
  const { zeile } = verursacherVon(gruppe, umgebung);
  board("issue", "comment", lage.ziel, "--text", kommentarText(gruppe, basis, zeile, rolle));
  return { aktion: "kommentiert", id: lage.ziel, titel: titelAmBoard(lage.ziel, umgebung) };
}

/**
 * Der Fund, den eine Gruppe vermerkt statt zur Karte macht (Issue #2992, Plan #2669 A11): bei einer
 * Rolle mit `vermerkbar` ein Fund WICHTIG mit angenommener Zeile `Baut: #N`, sonst `null`. Ein Fund
 * KRITISCH wird nie vermerkt, die Sicherheitspruefung vermerkt nie.
 */
function vermerkterFund(gruppe, rolle) {
  const befund = gruppe.befunde.length === 1 ? gruppe.befunde[0] : null;
  return rolle.vermerkbar && befund?.schweregrad === "WICHTIG" && befund.baut != null ? befund : null;
}

/** Der Kommentar `## Vermerkter Fund` an der bauenden Karte (E7): Kennung, Fundstelle, Stufe und der Grund im Wortlaut. */
function vermerkText(befund, { basis, rolle, sprache }) {
  const pruefung = t(rolle === ROLLEN.auftragstreue ? "vermerkPruefung_auftragstreue" : "vermerkPruefung_code_review");
  const einzelheiten = [
    t("vermerkEinleitung", { pruefung, basis }),
    t("vermerkKennung", { kennung: befund.kennung }),
    t("vermerkFundstelle", { fundstelle: befund.fundstelle ?? befund.datei ?? "?" }),
    t("vermerkStufe", { stufe: befund.schweregrad }),
    t("vermerkGrund"),
    "",
    befund.wortlaut,
  ].join("\n");
  return meldungBauen({ kopf: markerName("vermerkterFund", sprache), was: t("vermerkWas"), handlungen: [], einzelheiten, ziel: "board" });
}

// Die Zeile des Ausgangs eines Vermerks, in jeder Sprache deutsch wie `Bekannt:` (Issue #2993, Plan #2669 A12, A16).
const AUSGANG_ZEILE = /^Vermerk (.+): (besteht|behoben|verworfen)$/;
// Die Antwortzeile des Pruefers; Listenzeichen, Backticks und Fettdruck stoeren nicht.
const ANTWORT_ZEILE = /^Vermerk (.+):\s*(besteht|behoben)\s*\.?$/;

/** Die Anfaenge eines Texts aus `TEXTE` in beiden Sprachen, bis zum ersten Platzhalter. */
const anfaenge = (schluessel) => [...new Set(Object.values(TEXTE).map((s) => s[schluessel].split("{")[0]))];

/** Der Wert hinter dem ersten Anfang des Texts `schluessel` in `zeilen`, sonst `null`. */
function wertNach(zeilen, schluessel) {
  const vorne = anfaenge(schluessel);
  for (const zeile of zeilen) {
    const anfang = vorne.find((a) => zeile.startsWith(a));
    if (anfang !== undefined) return zeile.slice(anfang.length).trim();
  }
  return null;
}

/** Die Rolle eines Vermerks aus seiner Zeile `Prüfung:`; ohne sie `code-review`. */
function vermerkRolle(zeilen) {
  const zeile = wertNach(zeilen, "vermerkEinleitung") ?? "";
  const treue = Object.values(TEXTE).map((s) => s.vermerkPruefung_auftragstreue);
  return treue.some((name) => zeile.startsWith(name)) ? AUFTRAGSTREUE : "code-review";
}

/**
 * Die stabile ID eines Vermerks (Issue #3023): `V<baut>-` und die ersten zehn Hex-Zeichen von
 * SHA-256 ueber seinen Kommentar ohne `\r` und Leerraum am Rand. Der Kommentar aendert sich nicht,
 * also auch die ID nicht; die bauende Karte darin trennt gleiche Vermerke an zwei Karten.
 */
export function vermerkId(baut, body) {
  const hash = createHash("sha256").update(String(body ?? "").replaceAll("\r", "").trim()).digest("hex").slice(0, 10);
  return `V${baut == null ? "" : ohneFuehrendeNullen(baut)}-${hash}`;
}

/**
 * Ein Kommentar des Ausgangs mit den Zeilen `zeilen` schliesst die offenen Vermerke davor, deren ID
 * eine Zeile `Vermerk <id>: <ausgang>` nennt (Issue #3023); nennt die Zeile keine ID, sondern eine
 * Kennung (aeltere Form), schliesst sie die offenen Vermerke dieser Kennung.
 */
function ausgangSetzen(vermerke, zeilen) {
  for (const m of zeilen.map((z) => AUSGANG_ZEILE.exec(z.trim())).filter(Boolean)) {
    const schluessel = m[1].trim();
    const offen = vermerke.filter((x) => x.ausgang === null);
    const treffer = offen.filter((x) => x.vermerkId === schluessel);
    for (const v of treffer.length > 0 ? treffer : offen.filter((x) => x.kennung === schluessel)) v.ausgang = m[2];
  }
}

/**
 * Ob der Kommentar an `index` nachgewiesen ist (Issue #3049): Je Nachweis `vermerkterFund` mit seinem
 * Hash gilt ein Kommentar dieses Inhalts, in der Reihenfolge am Board. Eine fremde Kopie eines echten
 * Kommentars findet so keinen Nachweis mehr, ein nachtraeglich geaenderter keinen passenden — wie bei
 * den Pruefrunden in kit/board/issue-review.mjs (Issue #2689).
 */
function vermerkNachgewiesen(kommentare, index, nachweise) {
  const hash = bodyHash(kommentare[index]?.body ?? "");
  const gedeckt = nachweise.filter((n) => n?.sache === "vermerkterFund" && n?.kommentar === hash).length;
  const gleiche = kommentare.slice(0, index + 1).filter((k) => bodyHash(k?.body ?? "") === hash).length;
  return gleiche <= gedeckt;
}

/**
 * Die Vermerke an der Karte `baut` aus ihren Kommentaren (Issue #2993, Plan #2669 A12), in ihrer
 * Reihenfolge: je Kommentar `## Vermerkter Fund` mit Kennung `{ vermerkId, kennung, rolle,
 * fundstelle, stufe, wortlaut, ausgang }`. Den Ausgang setzt ein spaeterer Kommentar desselben Kopfs
 * mit der Zeile `Vermerk <vermerkId>: besteht|behoben|verworfen` (Issue #3023); ohne ihn ist er
 * `null`, der Vermerk offen. Eine Zeile aelterer Form mit der Kennung statt der ID schliesst wie
 * bisher die offenen Vermerke dieser Kennung davor.
 *
 * Kopf und Zeile kann jeder schreiben, der an der Karte kommentieren darf, und die ID ist berechenbar.
 * Ein Ausgang gilt darum nur aus einem Kommentar, den das Kit nachweislich geschrieben hat (Issue
 * #3049): `nachweise` sind die Eintraege aus `pruefrundenNachweise` fuer diese Karte. Dasselbe gilt
 * fuer den Fundkommentar selbst (Issue #3054): Ein fremder Kommentar mit Kennung und Wortlaut ist
 * kein Vermerk, er erreicht weder Pruefauftrag noch Ersatzkarte. Ohne Nachweise gibt es keinen Vermerk.
 */
export function vermerkeLesen(kommentare, baut = null, { nachweise = [] } = {}) {
  const vermerke = [];
  const liste = Array.isArray(kommentare) ? kommentare : [];
  const belegt = Array.isArray(nachweise) ? nachweise : [];
  for (const [index, kommentar] of liste.entries()) {
    const body = String(kommentar?.body ?? "").replaceAll("\r", "");
    if (erkenneMarker(body) !== "vermerkterFund") continue;
    const zeilen = body.split("\n");
    // Nur ein Kommentar, den das Kit nachweislich schrieb, ist Vermerk oder Ausgang (Issue #3049, #3054).
    if (!vermerkNachgewiesen(liste, index, belegt)) continue;
    const kennung = wertNach(zeilen, "vermerkKennung");
    if (kennung === null) {
      ausgangSetzen(vermerke, zeilen);
      continue;
    }
    const grund = zeilen.findIndex((z) => anfaenge("vermerkGrund").includes(z.trim()));
    vermerke.push({
      vermerkId: vermerkId(baut, body), kennung, rolle: vermerkRolle(zeilen), fundstelle: wertNach(zeilen, "vermerkFundstelle"), stufe: wertNach(zeilen, "vermerkStufe"),
      wortlaut: grund === -1 ? "" : zeilen.slice(grund + 1).join("\n").trim(), ausgang: null,
    });
  }
  return vermerke;
}

/**
 * Der Kommentar des Ausgangs an der bauenden Karte (Issue #2993, Plan #2669 A12): Kopf `## Vermerkter
 * Fund`, fuer den PO der Ausgang, in den Einzelheiten die Zeile `Vermerk <vermerkId>: <ausgang>`
 * (Issue #3023) und bei `behoben` der Commit des Anlaufs, sonst die Fundkarte.
 */
export function vermerkAusgangText({ vermerkId: id, ausgang, commit = null, karte = null, sprache = "de" }) {
  const einzelheiten = [
    `Vermerk ${id}: ${ausgang}`,
    ausgang === "behoben" ? t("vermerkErledigt", { commit: commit ?? "?" }) : t("vermerkFundkarte", { karte: karte ?? "?" }),
  ].join("\n");
  return meldungBauen({ kopf: markerName("vermerkterFund", sprache), was: t(`vermerkAusgangWas_${ausgang}`), handlungen: [], einzelheiten, ziel: "board" });
}

/** Die Antwortzeilen `Vermerk <vermerkId>: besteht|behoben` einer Antwort, je ID die letzte. */
function vermerkAntworten(antwort) {
  const antworten = new Map();
  for (const roh of String(antwort ?? "").split(/\r?\n/)) {
    const zeile = roh.replaceAll(/[`*]/g, "").trim().replace(/^[-+]\s+/, "");
    const m = ANTWORT_ZEILE.exec(zeile);
    if (m) antworten.set(m[1].trim(), m[2]);
  }
  return antworten;
}

/** Der Befund aus dem Wortlaut eines Vermerks, gelesen wie die Antwort seiner Rolle; ohne Fundblock `null`. */
function befundAusWortlaut(name, wortlaut, wurzeln) {
  const auswertung = name === AUFTRAGSTREUE ? auftragstreueAuswerten(wortlaut, { wurzeln }) : reviewAuswerten(wortlaut, { wurzeln });
  return auswertung.befunde[0] ?? null;
}

/**
 * Die Nachpruefung der vermerkten Funde, die der Auftrag `args.brief` der Rolle `name` nennt (Issue
 * #2993, Plan #2669 A12): je Vermerk `{ vermerkId, kennung, baut, ausgang }` aus der Antwortzeile seiner ID, ohne sie
 * `offen`. Mit `mitKarten` wird `besteht` eine Fundkarte mit Verweis auf die bauende Karte (`karte`),
 * `behoben` ein Kommentar „erledigt“ mit `args.commit` (`commit`); beide schliessen den Vermerk mit
 * einem Kommentar an der bauenden Karte. Hat ihn schon ein anderes Stueck geschlossen, bleibt es bei
 * dessen Ausgang. Scheitert das Board, bleibt der Vermerk offen und traegt `grund`. Ohne Vermerk `null`.
 */
function vermerkeNachpruefen(name, antwort, args, mitKarten, abhaengigkeiten) {
  const genannt = [...genannteVermerke(auftragLesen(args.brief)).values()].filter((v) => v.rolle === name);
  if (genannt.length === 0) return null;
  const antworten = vermerkAntworten(antwort);
  return genannt.map((v) => {
    const ausgang = antworten.get(v.vermerkId) ?? "offen";
    const eintrag = { vermerkId: v.vermerkId, kennung: v.kennung, baut: v.baut, ausgang };
    if (ausgang === "offen" || !mitKarten) return eintrag;
    try {
      return vermerkBuchen(name, v, eintrag, args, abhaengigkeiten);
    } catch (err) {
      if (!(err instanceof BoardError)) throw err;
      return { ...eintrag, ausgang: "offen", grund: err.message };
    }
  });
}

/** Bucht den Ausgang `eintrag.ausgang` des Vermerks `v` am Board; Rueckgabe der Eintrag des Ergebnisses. */
function vermerkBuchen(name, v, eintrag, args, abhaengigkeiten) {
  const board = abhaengigkeiten.board ?? boardAufruf;
  const sprache = projektSprache(abhaengigkeiten.config ?? {});
  // Vor jeder Buchung am Board (Issue #3050): Die Karte steht in einem Plan aus `--open-cards` und
  // traegt den Vermerk mit derselben Rolle. Der Auftrag allein gibt keine Karte frei.
  const plaene = bauendePlaene(args["open-cards"]);
  const ziel = board("issue", "get", v.baut);
  if (!planHerkunft(ziel?.body ?? "").some((plan) => plaene.has(plan))) return { ...eintrag, ausgang: "offen", grund: t("vermerkAusserhalbPlan", { karte: v.baut }) };
  const nachweise = (abhaengigkeiten.nachweise ?? ((id) => pruefrundenNachweise(nachweisWurzel(), id)))(v.baut);
  // Kommentar-Herkunft: geprueft in vermerkeLesen -- ein Vermerk zaehlt nur mit dem Nachweis der Pruefrunde
  const an = vermerkeLesen(ziel?.comments, v.baut, { nachweise }).filter((x) => x.vermerkId === v.vermerkId && x.rolle === name);
  if (an.length === 0) return { ...eintrag, ausgang: "offen", grund: t("vermerkNichtAnKarte", { karte: v.baut, vermerk: v.vermerkId }) };
  if (an.every((x) => x.ausgang !== null)) return { ...eintrag, ausgang: an.at(-1).ausgang };
  if (eintrag.ausgang === "behoben") {
    const commit = typeof args.commit === "string" && args.commit !== "" ? args.commit : null;
    board("issue", "comment", v.baut, "--text", vermerkAusgangText({ vermerkId: v.vermerkId, ausgang: "behoben", commit, sprache }));
    return { ...eintrag, commit };
  }
  const befund = befundAusWortlaut(name, v.wortlaut, abhaengigkeiten.wurzeln ?? []);
  if (befund === null) return { ...eintrag, ausgang: "offen", grund: t("vermerkOhneFund") };
  Object.assign(befund, { baut: null, bekannt: null, vermerktAn: { karte: v.baut, ausgang: "besteht" } });
  const pruefer = typeof args.reviewer === "string" && args.reviewer.trim() !== "" ? args.reviewer.trim() : undefined;
  const [karte] = rollenKarten(name, [befund], { basis: args.base, pruefer, ...abhaengigkeiten });
  if (!karte?.id) return { ...eintrag, ausgang: "offen", grund: karte?.grund ?? t("vermerkOhneFund") };
  board("issue", "comment", v.baut, "--text", vermerkAusgangText({ vermerkId: v.vermerkId, ausgang: "besteht", karte: karte.id, sprache }));
  return { ...eintrag, karte: String(karte.id) };
}

/**
 * Eine Gruppe am Board: ein Vermerk an der bauenden Karte (Issue #2992), ein Kommentar an die offene
 * Karte desselben Titels oder an die, zu der eine aufgeraeumte fuehrt (nur die Sicherheitspruefung, Issue
 * #2842, #3745), oder eine neue Karte nach check-form, mit `Frühere Karte:` nach einer aufgeraeumten.
 * Der Vermerk ist `{ aktion: "vermerkt", vermerkId, kennung, baut, fund }`; es entsteht keine Fundkarte.
 */
function gruppeBuchen(gruppe, { datei, ...umgebung }) {
  const { basis, board, ermittelt, alle, offen, config, env, sprache, rolle, pruefer } = umgebung;
  const vermerkt = vermerkterFund(gruppe, rolle);
  if (vermerkt) {
    const kommentar = vermerkText(vermerkt, { basis, rolle, sprache });
    board("issue", "comment", vermerkt.baut, "--text", kommentar);
    return { aktion: "vermerkt", vermerkId: vermerkId(vermerkt.baut, kommentar), kennung: vermerkt.kennung, baut: vermerkt.baut, fund: { schweregrad: vermerkt.schweregrad, kennung: vermerkt.kennung, fundstelle: vermerkt.fundstelle ?? null, titel: vermerkt.titel ?? "" } };
  }
  const { ids: verursacherIds, zeile: verursacher } = verursacherVon(gruppe, { basis, ermittelt, rolle });
  const vorhanden = rolle.abweisbar ? undefined : offen.find((k) => ohnePraefix(k.title) === gruppe.titel);
  if (vorhanden) {
    board("issue", "comment", String(vorhanden.id), "--text", kommentarText(gruppe, basis, verursacher, rolle));
    return { aktion: "kommentiert", id: String(vorhanden.id), titel: gruppe.titel };
  }
  const { ziel, frueher } = rolle.abweisbar
    ? { ziel: null, frueher: umgebung.frueher.get(gruppe.befunde[0]) ?? null }
    : aufgeraeumteSuchen(gruppe.titel, umgebung);
  if (ziel !== null) {
    board("issue", "comment", ziel.id, "--text", kommentarText(gruppe, basis, verursacher, rolle));
    return { aktion: "kommentiert", id: ziel.id, titel: ohnePraefix(ziel.title) };
  }
  writeFileSync(datei, kartenBody(gruppe, { verursacher, verursacherIds, ermittelt, config, env, sprache, rolle, pruefer, frueher }));
  const id = geprueftAnlegen(board, { titel: gruppe.titel, art: "task", datei });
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

/** Legt die Karte mit dem Body in `datei` an, wenn sie `issue check-form` besteht; Rueckgabe ihre Nummer, sonst ein BoardError. */
function geprueftAnlegen(board, { titel, art, datei }) {
  const form = board("issue", "check-form", "--body-file", datei, "--title", titel, "--art", art);
  if (!form?.ok) {
    const verstoesse = (form?.verstoesse ?? []).map((v) => (typeof v === "string" ? v : `${v.gate ?? ""} ${v.meldung ?? v.text ?? ""}`.trim())).join("; ");
    throw new BoardError(t("formVerstoss", { titel, verstoesse: verstoesse || form?.fehler || "?" }));
  }
  return String(board("issue", "create", "--title", titel, "--art", art, "--body-file", datei).id);
}

// Die Angriffsklassen mit festem Satz `poKitKlasse_<klasse>`. SYNC: kit/rollen/sicherheit.md
const KIT_KLASSEN = ["fremder-text-steuert", "befehl-aus-text", "oberflaeche-rechte", "zugangsschluessel", "auslieferung"];

/** Der Wert einer Spalte ohne Angabe; SYNC: `OHNE` in kit/findings.mjs. */
const OHNE_KLASSE = "-";

/**
 * Die Gruppe einer Angriffsklasse (Issue #3774, Plan #3768 E12): Kleinschreibung und erstes Wort, ohne
 * Backticks; ohne Bezeichnung `-`. So bilden „oberflaeche-rechte (IPC)“ und „oberflaeche-rechte“ dieselbe Gruppe.
 *
 * SYNC: `klasseNormiert` in kit/findings.mjs — dupliziert nach dem Muster #440, weil findings.mjs ohne
 * den Board-Teil laeuft.
 */
export function klasseNormiert(klasse) {
  if (typeof klasse !== "string") return OHNE_KLASSE;
  const wort = klasse.replaceAll("`", "").trim().toLowerCase().split(/[\s,;(]/)[0];
  return wort === "" ? OHNE_KLASSE : wort;
}

/** Die Angriffsklasse eines Befunds zum Kit; eine andere als die der Rolle ist Freitext des Pruefers und heisst `sonstige`. */
const kitKlasse = (befund) => KIT_KLASSEN.find((k) => k === klasseNormiert(befund.angriffsklasse)) ?? "sonstige";

/**
 * Die Befunde zum Kit je Titel (Issue #3659, Plan #3649 E6). Die Kennung aus Pfad, Angriffsklasse und
 * Inhalt der Stelle wechselt, wenn eine Fassung die Stelle aendert, und nicht mit der Fassungsnummer.
 */
function kitGruppen(kitBefunde, commit, ort) {
  const gruppen = new Map();
  for (const befund of kitBefunde) {
    const stelle = kitStelle(commit, befund.fundstelle, ort);
    const klasse = kitKlasse(befund);
    const kennung = stelle ? inhaltHash(JSON.stringify([stelle.datei, klasse, stelle.inhalt])).slice(0, 8) : "?";
    const titel = `Sicherheit im Kit: ${klasse} in ${befund.datei} (${kennung})`;
    if (!gruppen.has(titel)) gruppen.set(titel, { titel, kennung, klasse, eintraege: [] });
    gruppen.get(titel).eintraege.push({ befund, stelle });
  }
  return [...gruppen.values()];
}

/** Die Zeilen einer Stelle im Text an den Anbieter: Datei und Zeile, sonst je Eintrag sein Wert aus dem Lieferstand. */
function anbieterStelle({ datei, zeilen, eintraege }) {
  if (eintraege) {
    return eintraege.flatMap(({ pfad, wert }) => [t("kitTextEintrag", { datei, eintrag: pfad.join(".") }), t("kitTextWert", { wert: JSON.stringify(wert) })]);
  }
  if (!zeilen) return [t("kitTextDatei", { datei })];
  return [t("kitTextZeile", { datei, zeile: zeilen.von === zeilen.bis ? zeilen.von : `${zeilen.von}-${zeilen.bis}` })];
}

/**
 * Der Text an den Anbieter, nur aus Angaben des Kits: Er verlaesst das Projekt, und der Wortlaut des
 * Pruefers kann Code oder Werte des Projekts zitieren.
 */
function anbieterText({ klasse, eintraege }) {
  const { fassung, ausgabe } = eintraege[0].stelle;
  const schweregrad = eintraege.some(({ befund }) => befund.schweregrad === "KRITISCH") ? "KRITISCH" : "WICHTIG";
  return [
    t("kitTextTitel"),
    t("kitTextFassung", { fassung, ausgabe: ausgabe === "community" ? "Community" : "Pro" }),
    ...new Set(eintraege.flatMap(({ stelle }) => anbieterStelle(stelle))),
    t("kitTextSchweregrad", { schweregrad }),
    t("kitTextKlasse", { klasse }),
    t("kitTextBefund", { satz: t(`poKitKlasse_${klasse}`) }),
  ].join("\n");
}

/** Der Body der `[Human]`-Karte zu einer Gruppe aus `kitGruppen`. */
function kitKartenBody(gruppe, { config, env, sprache }) {
  const h = (sache) => `## ${ueberschriftName(sache, sprache)}`;
  const anbieter = anbieterText(gruppe);
  const zaun = zaunFuer(anbieter);
  const angaben = gruppe.eintraege.flatMap(({ befund }) => [
    `- ${t("kitAngreifer")}: ${befund.angreifer}`, `- ${t("kitGrenze")}: ${befund.grenze}`, `- ${t("kitFolge")}: ${befund.folge}`,
  ]);
  return [
    h("kontext"), t("poKitWas"), "", t(`poKitKlasse_${gruppe.klasse}`), "", ...new Set(angaben), "",
    `${markerName("autorModell", sprache)} ${autorModell(config, env)}`, "",
    h("aufgabe"), t("poKitAufgabe"), "", `${t("kitTextKopf")}:`, "", `${zaun}text`, anbieter, zaun, "",
    h("akzeptanzkriterium"), `- ${t("poKitAkzeptanz")}`, "",
    h("abhaengigkeiten"), "Keine.", "",
  ].join("\n");
}

/**
 * Die Nummer der Karte mit dem Titel der Gruppe, gleich in welcher Spalte, oder aus dem Archiv; ohne sie
 * `null`. Gesucht wird im Archiv die Kennung, verglichen der ganze Titel. Antwortet es nicht, ein BoardError.
 */
function kitKarteFinden({ titel, kennung }, alle, board) {
  const offen = alle.find((k) => ohnePraefix(k.title) === titel);
  if (offen) return String(offen.id);
  const suche = board("issue", "search", "--terms", kennung);
  if (!suche?.ok || !Array.isArray(suche.treffer)) throw new BoardError(t("kitArchivAus", { grund: suche?.meldung ?? suche?.grund ?? "?" }));
  const treffer = suche.treffer.find((k) => ohnePraefix(k.titel) === titel);
  return treffer ? String(treffer.nummer) : null;
}

/** Eine Gruppe als `[Human]`-Karte, `schon gemeldet` mit der frueheren Karte oder ein BoardError. */
function kitGruppeBuchen(gruppe, { alle, board, datei, ...werte }) {
  const { titel, eintraege } = gruppe;
  const unlesbar = eintraege.find(({ stelle }) => !stelle);
  if (unlesbar) throw new BoardError(t("kitStelleUnlesbar", { fundstelle: unlesbar.befund.fundstelle }));
  const vorhanden = kitKarteFinden(gruppe, alle, board);
  if (vorhanden !== null) return { aktion: "schon gemeldet", id: vorhanden, titel };
  writeFileSync(datei, kitKartenBody(gruppe, werte));
  return { aktion: "angelegt", id: geprueftAnlegen(board, { titel, art: "human", datei }), titel };
}

/** Die Ausgabezeile zu einem Eintrag: die fruehere Karte oder der Grund; zu einer neuen Karte keine. */
function kitZeile({ aktion, titel, id, grund }) {
  if (aktion === "schon gemeldet") return [t("kitSchonGemeldet", { titel, karte: id })];
  return aktion === "nicht angelegt" ? [t("kitNichtAngelegt", { titel, grund })] : [];
}

/**
 * Je Befund zum Kit eine `[Human]`-Karte zum Weitergeben an den Anbieter (Issue #3659, Plan #3649 E6, E7),
 * ohne Label, ohne `Reparatur:` und ohne Kommentar an einer vorhandenen. Liefert `kitBefunde` mit `karte`
 * (`{ aktion: "angelegt" | "schon gemeldet" | "nicht angelegt", id | grund, titel }`) und `kitZeilen`. Nichts
 * davon aendert das Urteil: Ohne Antwort von Board oder Archiv entsteht keine Karte, und eine Zeile nennt den Grund.
 */
function kitKarten(kitBefunde, { commit, ort, board = boardAufruf, config = {}, env = process.env }) {
  if (kitBefunde.length === 0) return { kitBefunde, kitZeilen: [] };
  const karten = new Map();
  const kitZeilen = [];
  const dir = mkdtempSync(join(tmpdir(), "sicherheit-kit-"));
  let alle = null;
  try {
    for (const gruppe of kitGruppen(kitBefunde, commit, ort)) {
      let karte;
      try {
        alle ??= board("issue", "list");
        karte = kitGruppeBuchen(gruppe, { alle, board, datei: join(dir, "karte.md"), config, env, sprache: projektSprache(config) });
      } catch (err) {
        if (!(err instanceof BoardError)) throw err;
        karte = { aktion: "nicht angelegt", titel: gruppe.titel, grund: err.message };
      }
      kitZeilen.push(...kitZeile(karte));
      for (const { befund } of gruppe.eintraege) karten.set(befund, karte);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  return { kitBefunde: kitBefunde.map((b) => ({ ...b, karte: karten.get(b) })), kitZeilen };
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

// --- Zaehlschritt nach der Kartenbuchung (Issue #3774, Plan #3768 A2, A3, A8, E6, E7) ---------

const FINDINGS = join(dirname(fileURLToPath(import.meta.url)), "..", "findings.mjs");

/** Die Messausgaenge, mit denen ein Fund ohne Karte bleibt und trotzdem eine Zeile wird (A8). SYNC: MESSUNG_GILT_NICHT in kit/findings.mjs */
const MESSUNG_OHNE_KARTE = new Set(["durchgefallen", "ungeklaert"]);

/** Die Stelle eines Funds: Fundstelle, ohne sie die Anforderung (Auftragstreue) oder die Datei. */
const fundStelle = (befund) => befund.fundstelle ?? befund.anforderung ?? befund.datei ?? null;

/** Ein Fund des Auftrags von `count-program` (A8). */
function auftragsFund(befund, name, { aktion, karte = null, bauendeKarte = null, stelle, bericht }) {
  const art = typeof befund.art === "string" ? befund.art.replaceAll("`", "").trim() : "";
  return {
    rolle: name,
    art: art || (name === "sicherheit" ? "sicherheit" : null),
    schweregrad: befund.schweregrad,
    angriffsklasse: klasseNormiert(befund.angriffsklasse),
    stelle: stelle ?? fundStelle(befund),
    aktion,
    karte: karte == null ? null : String(karte),
    messausgang: befund.messung?.ausgang ?? null,
    bauendeKarte: bauendeKarte == null ? null : String(bauendeKarte),
    bericht,
  };
}

/**
 * Der Auftrag fuer `count-program` (A8): je Eintrag der Buchung mit `FUNDE` seine Funde mit Aktion und
 * Karte — bei der Sicherheitspruefung je Gruppe einer, mit allen Fundstellen der Gruppe (E2) —, dazu je
 * HINWEIS und je widerlegtem oder ungeklaertem Fund eine Zeile ohne Karte. Ein Eintrag ohne `FUNDE`
 * (Ersatzzweig, `nichtGebucht`) traegt keinen Fundtext und geht nicht in den Auftrag; Kit-Befunde
 * stehen gar nicht in `befunde` (E6).
 */
function programmAuftrag(gebucht, befunde, name, bericht) {
  const erfasst = new Set();
  const funde = gebucht.flatMap((eintrag) => eintragFunde(eintrag, name, bericht, erfasst));
  const ohneKarte = befunde.filter((b) => !erfasst.has(b) && (b.schweregrad === "HINWEIS" || MESSUNG_OHNE_KARTE.has(b.messung?.ausgang)));
  funde.push(...ohneKarte.map((befund) => auftragsFund(befund, name, { aktion: "nicht angelegt", bericht })));
  return { rolle: name, funde };
}

/** Die Funde eines Eintrags der Buchung fuer den Auftrag; jeder steht danach in `erfasst`. Ohne `FUNDE` keine. */
function eintragFunde(eintrag, name, bericht, erfasst) {
  const eigene = eintrag[FUNDE];
  if (!Array.isArray(eigene) || eigene.length === 0) return [];
  for (const befund of eigene) erfasst.add(befund);
  const vermerkt = eintrag.aktion === "vermerkt";
  const werte = { aktion: eintrag.aktion, karte: vermerkt ? null : eintrag.id, bauendeKarte: vermerkt ? eintrag.baut : null, bericht };
  if (name !== "sicherheit") return eigene.map((befund) => auftragsFund(befund, name, werte));
  const stelle = [...new Set(eigene.map(fundStelle).filter(Boolean))].join(", ") || null;
  return [auftragsFund(eigene[0], name, { ...werte, stelle })];
}

/**
 * `findings.mjs count-program` als Kindprozess (A3) mit dem Auftrag in einer Datei ausserhalb des
 * Projekts; Rueckgabe die Antwort. Endet er nicht mit `ok: true`, wirft der Aufruf mit seinem Grund.
 */
function zaehlenImKindprozess(auftrag, { cwd }) {
  const ablage = mkdtempSync(join(tmpdir(), "fundzaehlung-"));
  try {
    const datei = join(ablage, "auftrag.json");
    writeFileSync(datei, JSON.stringify(auftrag), "utf-8");
    const res = spawnSync(process.execPath, [FINDINGS, "count-program", "--file", datei], { cwd, encoding: "utf-8", maxBuffer: BOARD_PUFFER });
    let antwort;
    try {
      antwort = JSON.parse(res.stdout);
    } catch {
      antwort = undefined;
    }
    if (res.status === 0 && antwort?.ok === true) return antwort;
    throw new Error(String(antwort?.fehler || res.stderr || res.error?.message || "").trim() || `exit ${res.status}`);
  } finally {
    rmSync(ablage, { recursive: true, force: true });
  }
}

/**
 * Zaehlt die Funde einer Auswertung nach der Kartenbuchung (Issue #3774, Plan #3768 A2, A3, E7): baut den
 * Auftrag aus `gebucht` und `befunde` und reicht ihn an `abhaengigkeiten.zaehlen`, ohne diese an den
 * Kindprozess `count-program`; `abhaengigkeiten.bericht` nennt den Bericht eines Funds ohne Karte. Ist `abhaengigkeiten.board` ersetzt und `zaehlen` nicht, zaehlt die Vorgabe
 * nicht: Das eingesetzte Board reicht nicht in den Kindprozess. Rueckgabe das Feld `fundzaehlung`:
 * `{ ok: true, geschrieben, gezaehlt, ideen }`, `{ ok: true, uebersprungen }` — auch in Community, der die
 * Auswertung `findings` fehlt (Issue #3913) — oder bei jedem Fehler
 * `{ ok: false, grund }` — Urteil, Karten und Exit-Code der Auswertung beruehrt es nie.
 */
export function programmfundeZaehlen(gebucht, befunde, rolle, abhaengigkeiten = {}) {
  try {
    if (abhaengigkeiten.zaehlen === undefined && abhaengigkeiten.board !== undefined) return { ok: true, uebersprungen: "board-ersetzt" };
    if (abhaengigkeiten.zaehlen === undefined && ausgabe({ wurzel: configWurzel() }) === "community") return { ok: true, uebersprungen: "community" };
    const zaehlen = abhaengigkeiten.zaehlen ?? zaehlenImKindprozess;
    const auftrag = programmAuftrag(gebucht, befunde, rolle, abhaengigkeiten.bericht ?? null);
    const antwort = zaehlen(auftrag, { cwd: abhaengigkeiten.cwd ?? process.cwd() });
    if (antwort?.ok !== true) return { ok: false, grund: String(antwort?.grund ?? antwort?.fehler ?? "?") };
    const { geschrieben = 0, gezaehlt = 0, ideen = [] } = antwort;
    return { ok: true, geschrieben, gezaehlt, ideen };
  } catch (err) {
    return { ok: false, grund: err?.message ?? String(err) };
  }
}

/** Der Bericht, in dem ein Fund ohne Karte steht: die Pruefung und ihr Stand. */
const berichtVon = (name, args) => `${name} ${args.commit ?? args.base ?? "HEAD"}`;

/**
 * `issue-review security-result --file <antwort> --base <anker> [--commit <sha>] [--cards]`: Ergebnis und
 * Befunde als Objekt, mit `--cards` dazu `karten` und `nichtAngelegt` (je Karte Titel und
 * Grund). Ein Aufruffehler wirft; eine leere oder unlesbare Antwort ist das Ergebnis
 * `ausfall` und legt keine Karte an. Eine gescheiterte Kartenanlage aendert das Urteil nicht
 * (Issue #2213).
 *
 * `--commit` ist der gepruefte Stand, an dem jede Fundstelle dem Kit oder dem Projekt zugeordnet wird,
 * ohne die Option `HEAD` des Aufrufverzeichnisses (Issue #3658, Plan #3649 E5). `[Task]`-Karten
 * entstehen nur zu Befunden zum Projekt, zu Befunden am Kit `[Human]`-Karten: `karte` je Eintrag in
 * `kitBefunde`, `kitZeilen` je zurueckgehaltenem Befund (Issue #3659). Ist der Lieferstand nicht feststellbar, ist alles Projekt, und
 * `lieferstandGrund` nennt den Grund mit dem Weg (E2). Die Antwortdatei traegt danach ihren geschwaerzten
 * Inhalt; eine Wiederholung mit ihr ergibt dasselbe Urteil (Issue #3660).
 */
export function securityResult(args, abhaengigkeiten = {}) {
  if (typeof args.file !== "string" || args.file === "") throw new BoardError(t("fileFehlt"));
  const mitKarten = args.cards === true;
  if (mitKarten && (typeof args.base !== "string" || args.base === "")) throw new BoardError(t("baseFehlt"));
  const commit = args.commit ?? "HEAD";
  if (typeof commit !== "string" || commit === "") throw new BoardError(t("commitOhneWert"));
  let antwort;
  try {
    antwort = readFileSync(args.file, "utf-8");
  } catch (e) {
    return { ergebnis: "ausfall", grund: t("antwortUnlesbar", { datei: args.file, grund: e.code || e.message }), befunde: [], kitBefunde: [] };
  }
  const wurzeln = abhaengigkeiten.wurzeln ?? repoWurzeln(abhaengigkeiten.cwd ?? process.cwd());
  const ort = { wurzel: abhaengigkeiten.cwd ?? process.cwd(), env: abhaengigkeiten.env ?? process.env };
  const stand = lieferstandLesen(ort.wurzel, ort);
  const auswertung = {
    ...sicherheitAuswerten(antwort, { wurzeln, zuordnen: (fundstelle) => herkunft(commit, fundstelle, ort) }),
    ...(stand.ok ? {} : { lieferstandGrund: text(BOARD_TEXTE, `lieferstand_${stand.grund}`) }),
  };
  // Vor dem Buchen: Scheitert das Schreiben, scheitert der Aufruf, und das gilt als Ausfall der Pruefung.
  const sauber = antwortSchwaerzen(antwort);
  if (sauber !== antwort) writeFileSync(args.file, sauber);
  if (!mitKarten || auswertung.ergebnis === "ausfall") return auswertung;
  let gebucht;
  try {
    gebucht = sicherheitKarten(auswertung.befunde, { basis: args.base, ...abhaengigkeiten });
  } catch (err) {
    if (!(err instanceof BoardError)) throw err;
    gebucht = befundGruppen(auswertung.befunde).map(({ titel }) => ({ aktion: "nicht angelegt", titel, grund: err.message }));
  }
  const nichtAngelegt = gebucht.filter((k) => k.aktion === "nicht angelegt").map(({ titel, grund }) => ({ titel, grund }));
  const kit = kitKarten(auswertung.kitBefunde, { commit, ort, ...abhaengigkeiten });
  // Nach der Kartenbuchung; die Befunde zum Kit stehen nicht in `befunde` und zaehlen nicht (Issue #3774, E6).
  const fundzaehlung = programmfundeZaehlen(gebucht, auswertung.befunde, "sicherheit", { ...abhaengigkeiten, bericht: berichtVon("sicherheit", args) });
  return { ...auswertung, ...kit, karten: gebucht.filter((k) => k.aktion !== "nicht angelegt"), nichtAngelegt, fundzaehlung };
}

// `commit-tree` verlangt einen Namen; der Stand wird nie veroeffentlicht und traegt darum den des Kits.
const STAND_AUTOR = Object.freeze({
  GIT_AUTHOR_NAME: "kit", GIT_AUTHOR_EMAIL: "kit@localhost", GIT_COMMITTER_NAME: "kit", GIT_COMMITTER_EMAIL: "kit@localhost",
});

/**
 * `issue-review security-state`: haelt den Stand des Arbeitsverzeichnisses, aus dem der Release-Commit
 * entsteht, als unveraenderlichen Commit fest (Issue #3713): `{ commit, baum }`. Material, Urteil und
 * Nachweis nennen diesen Commit, und `push --to main` vergleicht seinen Baum mit dem des
 * Release-Commits; eine Aenderung dazwischen hat so keinen Nachweis. Ohne offene Aenderung ist es `HEAD`,
 * sonst ein Commit auf `HEAD`, auf den kein Zweig zeigt; `HEAD`, Index und Dateien bleiben, wie sie sind.
 */
export function pruefstandBilden(cwd = process.cwd()) {
  const git = (...a) => {
    const res = spawnSync("git", a, { cwd, encoding: "utf-8", env: { ...process.env, ...STAND_AUTOR } });
    if (res.status !== 0) throw new BoardError(t("standGescheitert", { grund: (res.stderr || res.error?.message || "").trim() }));
    return res.stdout.trim();
  };
  const oben = git("rev-parse", "--show-toplevel");
  const kopf = git("rev-parse", "--verify", "HEAD^{commit}");
  const baum = arbeitsbaumHash(oben);
  if (!baum) throw new BoardError(t("standGescheitert", { grund: t("standOhneBaum") }));
  const commit = git("rev-parse", `${kopf}^{tree}`) === baum ? kopf : git("commit-tree", baum, "-p", kopf, "-m", "Stand der Sicherheitspruefung");
  return { commit, baum };
}

/** Der Nachweis der Sicherheitspruefung; SYNC: SICHERHEIT_NACHWEIS in kit/worktree.mjs. */
const SICHERHEIT_NACHWEIS = "sicherheit-nachweis.json";

/**
 * Haelt das Urteil aus `securityResult` mit dem geprueften Baum fest (Issue #3661, Plan #3649, E10) und
 * gibt es unveraendert zurueck. Es zaehlt allein der Baum des Commits aus `--commit`, ohne die Option der
 * von `HEAD`, nie das Arbeitsverzeichnis: Was dort nach dem Material geaendert wurde, hat niemand geprueft
 * (Issue #3713). Den Stand vor dem Release-Commit haelt `pruefstandBilden` fest. Auch `kritisch`
 * und `ausfall` werden geschrieben, damit kein frueheres `gruen` stehen bleibt; ohne feststellbaren Baum
 * ist `baum` `null` und gilt fuer keinen Commit. Ausserhalb eines Repositories entsteht keine Datei.
 * Nicht `securityResult` selbst ruft dies: Wer das Urteil im selben Prozess bildet, legt keinen Nachweis
 * in fremde Arbeitskopien. Es rufen das Kommando und die Pruefung je Karte; diese wertet ihre Stuecke mit
 * `--without-proof` aus und schreibt den Nachweis einmal aus dem Gesamturteil (Issue #3714).
 */
export function sicherheitNachweisSchreiben(args, urteil, cwd = process.cwd()) {
  const git = (...a) => {
    const res = spawnSync("git", a, { cwd, encoding: "utf-8" });
    return res.status === 0 ? res.stdout.trim() : null;
  };
  const oben = git("rev-parse", "--show-toplevel");
  if (!oben) return urteil;
  const baum = git("rev-parse", "--verify", "-q", "--end-of-options", `${args.commit ?? "HEAD"}^{tree}`);
  mkdirSync(join(oben, ".claude"), { recursive: true });
  writeFileSync(join(oben, ".claude", SICHERHEIT_NACHWEIS), `${JSON.stringify({ baum, ergebnis: urteil.ergebnis, zeitpunkt: new Date().toISOString() }, null, 2)}\n`, "utf-8");
  return urteil;
}

/**
 * `issue-review review-result --file <antwort> [--brief <auftrag>] [--base <anker> --cards] [--reviewer <modell>] [--open-cards <plan>[,<plan>…]]`:
 * Ergebnis und Befunde der Rolle `code-review` als Objekt. Mit `--cards` dazu `karten` und
 * `nichtAngelegt` aus `reviewKarten`, fuer KRITISCH und WICHTIG (Issue #2539, #2841); `--reviewer` nennt das
 * Autor-Modell der Karten. `--brief` ist der Auftrag des Pruefers: Nur eine Fundkarte, die er nennt,
 * nimmt `Bekannt: #N` an; je Befund stehen `bekannt` (Nummer oder `null`) und `abgewiesen` (Issue
 * #2842). `Baut: #N` nimmt nur ein Aufruf mit `--open-cards` an, den Plaenen getrennt vom Auftrag:
 * #N muss im Auftrag unter `--- OFFENE KARTEN ---` stehen und mit `--cards` am Board offen in einem
 * dieser Plaene (Issue #3013). Ein Aufruffehler wirft; eine leere oder unlesbare Antwort ist `ausfall`
 * und legt keine Karte an. Mit `--cards` misst `fundeMessen` (kit/board/fundmessung.mjs) jeden Fund
 * KRITISCH und WICHTIG am Commit aus `--commit`, bevor er gebucht wird; gebucht werden nur `bestaetigt`
 * und `ungemessen`, und `gemessen` nennt je Fund Kennung, Ausgang und Grund (Issue #3257, Plan #3219 E8).
 * Ohne `--cards` wird nicht gemessen. Asynchron, weil die Messung des Belegs „Test“ eine Sitzung startet.
 */
export async function reviewResult(args, abhaengigkeiten = {}) {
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
  const plaene = bauendePlaene(args["open-cards"]);
  ausAuftragSetzen(auswertung.befunde, args.brief, plaene);
  if (!mitKarten || auswertung.ergebnis === "ausfall") return mitVermerken(auswertung, "code-review", ohneRollenTeil(antwort, AUFTRAGSTREUE), args, false, { ...abhaengigkeiten, wurzeln });
  const pruefer = typeof args.reviewer === "string" && args.reviewer.trim() !== "" ? args.reviewer.trim() : undefined;
  // Zwischen Auswertung und Buchung: Gebucht werden nur bestaetigte und ungemessene Funde (Issue #3257, Plan #3219 E8, E9).
  const { befunde, zuBuchen } = await vorDerBuchungMessen(auswertung.befunde, "code-review", args, abhaengigkeiten, {});
  let gebucht;
  try {
    gebucht = reviewKarten(zuBuchen, { basis: args.base, pruefer, plaene, ...abhaengigkeiten });
  } catch (err) {
    if (!(err instanceof BoardError)) throw err;
    gebucht = nichtGebucht(zuBuchen, ROLLEN["code-review"], err);
  }
  const gemessen = { ...auswertung, befunde };
  const ergebnis = mitVermerken(mitGemessen(kartenAntwort(gemessen, gebucht), befunde, gebucht), "code-review", ohneRollenTeil(antwort, AUFTRAGSTREUE), args, true, { ...abhaengigkeiten, wurzeln });
  return { ...ergebnis, fundzaehlung: programmfundeZaehlen(gebucht, befunde, "code-review", { ...abhaengigkeiten, bericht: berichtVon("code-review", args) }) };
}

/** Die Ausgaenge einer Messung, mit denen ein Fund in die Buchung geht (Plan #3219 E8, E9). */
const GEBUCHTE_AUSGAENGE = new Set(["bestaetigt", "ungemessen"]);

/** `fundeMessen` aus dem Pro-Teil `card-check`; fehlt er, `null`. */
const fundmessungLaden = () => import("./fundmessung.mjs").then((m) => m.fundeMessen).catch(() => null);

/**
 * Misst die Funde einer Rolle zwischen Auswertung und Buchung (Issue #3257, Plan #3219 E8): am Commit
 * `args.commit`, im Repository unter `cwd`, mit dem Stand `stand` fuer das Urteil der Pruefung.
 * Rueckgabe `{ befunde, zuBuchen }`: alle Funde, ein gemessener mit `messung`, und die, die gebucht
 * werden — ohne Messung (unter WICHTIG) sowie `bestaetigt` und `ungemessen`. `abhaengigkeiten.messen`
 * ersetzt `fundeMessen` in Tests; ohne Pro-Teil wird nicht gemessen und gebucht wie zuvor.
 */
async function vorDerBuchungMessen(befunde, rolle, args, abhaengigkeiten, stand) {
  const messen = abhaengigkeiten.messen === undefined ? await fundmessungLaden() : abhaengigkeiten.messen;
  if (typeof messen !== "function") return { befunde, zuBuchen: befunde };
  const commit = typeof args.commit === "string" && args.commit !== "" ? args.commit : null;
  const gemessen = await messen(befunde, {
    // Installiert wird auf dem Anker des Reviews, nie im gemessenen Commit (Issue #3272).
    rolle, commit, vertrauensstand: args.base, stand, repoRoot: abhaengigkeiten.cwd ?? process.cwd(), config: abhaengigkeiten.config, env: abhaengigkeiten.env ?? process.env,
    ...(abhaengigkeiten.testMessen ? { testMessen: abhaengigkeiten.testMessen } : {}),
    ...(abhaengigkeiten.testLauf ? { testLauf: abhaengigkeiten.testLauf } : {}),
  });
  return { befunde: gemessen, zuBuchen: gemessen.filter((b) => !b.messung || GEBUCHTE_AUSGAENGE.has(b.messung.ausgang)) };
}

/**
 * Die Antwort mit `gemessen` (Issue #3257): je gemessenem Fund Kennung, Stufe, Ausgang und Grund, ein
 * bestaetigter mit dem Test seines Belegs, ein gebuchter mit der Nummer seiner Karte. Ein Fund an einer
 * abgewiesenen Karte (`abgewiesen` aus `kartenAntwort`) traegt `abgewiesen: true` und keine Karte:
 * Er ist keine Karte zur Behebung (Issue #3278). Zugeordnet wird ueber den Fund selbst (`FUNDE`), nicht
 * ueber die Kennung: Zwei Funde gleicher Art in einer Datei behalten je ihre Karte (Issue #3279).
 */
function mitGemessen(antwort, befunde, gebucht) {
  const gemessen = befunde.filter((b) => b.messung).map((b) => {
    const abgewiesen = b.abgewiesen === true;
    const karte = !abgewiesen && GEBUCHTE_AUSGAENGE.has(b.messung.ausgang) ? gebucht.find((k) => k[FUNDE]?.includes(b) && k.id && k.aktion !== "abgewiesen")?.id : null;
    return {
      kennung: b.kennung, schweregrad: b.schweregrad, ausgang: b.messung.ausgang, grund: b.messung.grund,
      ...(b.messung.test ? { test: b.messung.test } : {}), ...(karte ? { karte: String(karte) } : {}), ...(abgewiesen ? { abgewiesen: true } : {}),
    };
  });
  return { ...antwort, gemessen };
}

/**
 * Der Stand fuer das Urteil der Pruefung aus `--check-verdict`, `--check-commit` und `--check-run`, wie
 * `review-brief` sie bekommt (Issue #3186): `gruen` oder `rot` mit Commit ist ein Urteil, jeder andere
 * Wert keines; ohne `--check-verdict` liest die Messung die Statusdatei (`pruefungZumStand`).
 */
function standAusArgumenten(args) {
  if (args["check-verdict"] === undefined) return {};
  const urteil = args["check-verdict"];
  const commit = args["check-commit"];
  if (!["gruen", "rot"].includes(urteil) || typeof commit !== "string" || commit === "") return { pruefung: null };
  return { pruefung: { urteil, commit, adresse: typeof args["check-run"] === "string" ? args["check-run"] : null } };
}

/**
 * Die Antwort mit `vermerke`, der Nachpruefung der vermerkten Funde aus dem Auftrag (Issue #2993);
 * ohne vermerkten Fund im Auftrag unveraendert. Gebucht wird nur mit `mitKarten`.
 */
function mitVermerken(antwort, name, text, args, mitKarten, abhaengigkeiten) {
  const vermerke = vermerkeNachpruefen(name, text, args, mitKarten, abhaengigkeiten);
  return vermerke === null ? antwort : { ...antwort, vermerke };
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
 * `--brief` und `--open-cards` wie bei `review-result` (Issue #2842, #3013), die Messung vor der Buchung
 * ebenso (Issue #3257); das Urteil fuer den Beleg „Urteil“ nennen `--check-verdict`, `--check-commit`
 * und `--check-run` wie bei `review-brief`, ohne sie liest die Messung die Statusdatei.
 */
export async function fidelityResult(args, abhaengigkeiten = {}) {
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
  const plaene = bauendePlaene(args["open-cards"]);
  ausAuftragSetzen(auswertung.befunde, args.brief, plaene);
  const teil = rollenTeil(antwort, AUFTRAGSTREUE);
  // Ein Teilausfall traegt die gelesenen Funde mit; sie werden trotzdem gebucht (Issue #2778).
  if (!mitKarten || (auswertung.ergebnis === "ausfall" && auswertung.befunde.length === 0)) return mitVermerken(auswertung, AUFTRAGSTREUE, teil, args, false, { ...abhaengigkeiten, wurzeln });
  const pruefer = typeof args.reviewer === "string" && args.reviewer.trim() !== "" ? args.reviewer.trim() : undefined;
  const { befunde, zuBuchen } = await vorDerBuchungMessen(auswertung.befunde, AUFTRAGSTREUE, args, abhaengigkeiten, standAusArgumenten(args));
  let gebucht;
  try {
    gebucht = auftragstreueKarten(zuBuchen, { basis: args.base, pruefer, plaene, ...abhaengigkeiten });
  } catch (err) {
    if (!(err instanceof BoardError)) throw err;
    gebucht = nichtGebucht(zuBuchen, ROLLEN.auftragstreue, err);
  }
  const gemessen = { ...auswertung, befunde };
  const ergebnis = mitVermerken(mitGemessen(kartenAntwort(gemessen, gebucht), befunde, gebucht), AUFTRAGSTREUE, teil, args, true, { ...abhaengigkeiten, wurzeln });
  return { ...ergebnis, fundzaehlung: programmfundeZaehlen(gebucht, befunde, AUFTRAGSTREUE, { ...abhaengigkeiten, bericht: berichtVon(AUFTRAGSTREUE, args) }) };
}
