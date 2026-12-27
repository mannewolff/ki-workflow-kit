// SPDX-License-Identifier: MIT
/**
 * board/menschenkarten.mjs — was ein Eintrag einer Karte fuer einen Menschen ist, was die KI damit
 * hoechstens darf und wie er steht (Issue #3886, Plan #3884 A3, A7, A9, A11; Regel `R-consolidate-human`).
 * Aufraeumen, App und Tests lesen es hier, damit alle dieselbe Vorstellung haben.
 *
 * Eine Sammelmeldung hat je Kaestchenzeile einen Eintrag mit dem Schluessel `<regel> | <gegenstand>`;
 * das Muster der Zeile steht hier, kit/board/sammelmeldung.mjs liest mit demselben. Jede andere Karte ist genau
 * eine Sache ohne Schluessel und ohne Kaestchen: Sie ist erledigt, wenn sie in Done liegt.
 *
 * Reine Funktionen: Sie lesen und bauen Text, die Tafel ruft der Aufrufer. `karte` ist
 * `{ title, body, status }`, ein Kommentar `{ body }`, wie die Tracker sie liefern.
 *
 * Ein Teil von kit/board.mjs. Er importiert nie aus dem Einstieg und keinen Pro-Teil.
 *
 * QUELLE DER WAHRHEIT: Diese Datei wird im Kit-Repo (claude-workflow-kit) gepflegt.
 * Aenderungen ausschliesslich hier vornehmen, danach `node tools/sync-blobs.mjs`.
 */

import { createHash } from "node:crypto";

import { fenceLauf } from "./dokumente.mjs";
import { BoardError } from "./grundlagen.mjs";
import { erkenneMarker, erkennePraefix, markerWerte, prozessSprache, text, ueberschriftZeile } from "./namen.mjs";

// Die Texte an den Menschen liegen unter kit/texte/board-menschenkarten.mjs.
import { TEXTE } from "../texte/board-menschenkarten.mjs";
// Die Zeile im Kommentar der KI, die ihre Aufgabe nennt; kit/board/konsolidierung-mensch.mjs schreibt sie.
import { TEXTE as KOMMENTAR_TEXTE } from "../texte/board-konsolidierung-mensch.mjs";
// Titelanfang und Zeilenmarker der Sammelmeldung, die kit/board/sammelmeldung.mjs schreibt.
import { TEXTE as MELDUNG_TEXTE } from "../texte/board-sammelmeldung.mjs";

export { TEXTE };

const t = (schluessel, werte) => text(TEXTE, schluessel, werte);

const maskiert = (s) => s.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);

// ============================================================
// Die Zeile einer Sammelmeldung
// ============================================================

// Kein Board-Teil laedt aus kit/night/ (Issue #1784): Darum stehen die Muster hier, und der Runner holt sie.
export const SCHLUESSEL_TRENNER = " | ";
export const TEXT_TRENNER = " — ";
// Die Erkennungszeilen beider Sprachen: Ein Projekt kann die Sprache wechseln, alte Karten bleiben offen.
const TITEL_ANFAENGE = Object.values(MELDUNG_TEXTE).map((s) => s.titelAnfang.toLowerCase());
/** Der Kopf eines Eintrags mit leerem Kaestchen; die Gruppe ist sein Schluessel. */
export const OFFENE_ZEILE = new RegExp(
  String.raw`^\s*[-*+]\s+\[ \]\s+(?:${Object.values(MELDUNG_TEXTE).map((s) => maskiert(s.zeilenMarker)).join("|")})\s+(.+?)${TEXT_TRENNER}`,
);
/** Dasselbe mit leerem oder angehaktem Kaestchen, und seine eingerueckten Folgezeilen. */
export const EINTRAG_ZEILE = new RegExp(OFFENE_ZEILE.source.replace(String.raw`\[ \]`, String.raw`\[[ xX]\]`));
export const FOLGEZEILE = /^\s+\S/;

/** Ob der Titel (ohne Praefix in eckigen Klammern) mit dem Titelanfang der Sammelmeldung beginnt. */
export function istSammelmeldung(titel) {
  const rest = String(titel ?? "").replace(/^\s*\[[^\]]*\]\s*/, "").toLowerCase();
  return TITEL_ANFAENGE.some((anfang) => rest.startsWith(anfang));
}

// ============================================================
// Klasse je Regel (A3)
// ============================================================

/** Die Klassen eines Eintrags; was die KI je Klasse darf, sagt die Regel `R-consolidate-human`. */
export const KLASSEN = Object.freeze({
  grenze: "grenze", handgriff: "handgriff", sicherheit: "sicherheit", befund: "befund", hinweis: "hinweis",
});

// SYNC: die Tabelle „Die Sperre je Klasse“ in templates/workflow/human-cards.md.
const REGELN = new Map([
  [KLASSEN.grenze, ["budget", "budget-zahl", "budget-kern", "pruefzeit", "paket-groesse", "codeanalyse-schwelle"]],
  [KLASSEN.handgriff, ["pruefprogramm-nicht-erlaubt", "vorarbeit-zugang"]],
  [KLASSEN.sicherheit, ["code-review-kritisch", "auftragstreue-kritisch"]],
  [KLASSEN.befund, [
    "roter-stand", "kaputter-stand", "haengen", "code-review-ausfall", "reparatur-erschoepft", "abbau-arbeitskopie",
    "node-abgleich", "hauptzweig-rueckstand", "form", "pruefung-gewackelt",
  ]],
  [KLASSEN.hinweis, ["aufraeumen", "entscheidung"]],
].flatMap(([klasse, regeln]) => regeln.map((regel) => [regel, klasse])));

/** Die Familien `kosten-*` und `zeit-*`: der Anfang allein ist noch kein Regelname. */
const GRENZ_FAMILIE = /^(?:kosten|zeit)-./;

const klasseAusTabelle = (regel) => REGELN.get(regel) ?? (GRENZ_FAMILIE.test(regel ?? "") ? KLASSEN.grenze : null);

/** Ob die Tabelle die Regel nennt. */
export const hatKlasse = (regel) => klasseAusTabelle(regel) !== null;

/** Die Klasse einer Regel; was die Tabelle nicht nennt, gilt als `sicherheit` und landet nie bei der KI. */
export const klasseVon = (regel) => klasseAusTabelle(regel) ?? KLASSEN.sicherheit;

// ============================================================
// Text in Zeilen
// ============================================================

/** Der Text als `[{ inhalt, ende }]`, das Zeilenende getrennt, damit jede unberuehrte Zeile bleibt, wie sie ist. */
function zeilenVon(body) {
  const teile = String(body ?? "").split("\n");
  const letzte = teile.pop();
  const zeilen = teile.map((z) => (z.endsWith("\r") ? { inhalt: z.slice(0, -1), ende: "\r\n" } : { inhalt: z, ende: "\n" }));
  return letzte === "" ? zeilen : [...zeilen, { inhalt: letzte, ende: "" }];
}

const zusammen = (zeilen) => zeilen.map((z) => z.inhalt + z.ende).join("");
const istLeer = (zeile) => zeile.inhalt.trim() === "";
const einrueckung = (inhalt) => /^\s*/.exec(inhalt)[0].length;

/** Die letzte Zeile des Codeblocks, der bei `start` beginnt; ohne Codeblock oder ohne sein Ende -1. */
function codeblockEnde(zeilen, start) {
  const imBlock = fenceLauf();
  if (!imBlock(zeilen[start].inhalt)) return -1;
  for (let i = start + 1; i < zeilen.length; i += 1) {
    imBlock(zeilen[i].inhalt);
    // Eine leere Zeile aendert den Zustand nicht und verraet, ob der Block noch offen ist.
    if (!imBlock("")) return i;
  }
  return -1;
}

/** Fuegt nach der Zeile `index` eine Zeile ein, mit dem Zeilenende der Umgebung. */
function einfuegen(zeilen, index, inhalt) {
  const vorher = zeilen[index];
  const ende = vorher.ende || zeilen[0].ende || "\n";
  zeilen.splice(index + 1, 0, { inhalt, ende: vorher.ende });
  vorher.ende = ende;
}

/** Entfernt die Zeile `index`; war sie die letzte ohne Zeilenende, verliert es auch die davor. */
function entfernen(zeilen, index) {
  const [weg] = zeilen.splice(index, 1);
  if (weg.ende === "" && index > 0) zeilen[index - 1].ende = "";
}

// ============================================================
// Die Folgezeile des Kits (A7)
// ============================================================

/** Das Muster der Folgezeile einer Sprache: der feste Text maskiert, die zwei Platzhalter als Gruppen. */
function kiMuster({ folgezeile }) {
  const fest = maskiert(folgezeile)
    .replace(String.raw`\{zeitpunkt\}`, "(?<zeitpunkt>[^()]+)")
    .replace(String.raw`\{satz\}`, String.raw`(?<satz>\S.*)`);
  return new RegExp(String.raw`^\s+${fest}$`);
}

const KI_ZEILEN = Object.values(TEXTE).map(kiMuster);

/** Zeitpunkt und Satz der Folgezeile, gleich in welcher Sprache; sonst `null`. */
function kiLesen(inhalt) {
  for (const muster of KI_ZEILEN) {
    const m = muster.exec(inhalt ?? "");
    if (m) return { zeitpunkt: m.groups.zeitpunkt, satz: m.groups.satz };
  }
  return null;
}

/** Die eingerueckte Zeile `KI hat entschieden (Aufräumen <Zeitpunkt>): <Satz>`; passt sie nicht in ihre Form, wirft es. */
export function folgezeileBauen({ zeitpunkt, satz }, sprache = prozessSprache()) {
  // Eingesetzt wird ueber eine Funktion: Ein `$&` im Satz bleibt so stehen, wie er kam.
  const werte = { zeitpunkt: String(zeitpunkt ?? "").trim(), satz: String(satz ?? "").trim() };
  const muster = (TEXTE[sprache] ?? TEXTE.de).folgezeile;
  const zeile = `  ${muster.replaceAll(/\{(\w+)\}/g, (_, name) => werte[name])}`;
  const gelesen = /[\r\n]/.test(zeile) ? null : kiLesen(zeile);
  if (gelesen?.zeitpunkt !== werte.zeitpunkt || gelesen.satz !== werte.satz) throw new BoardError(t("folgezeileForm"));
  return zeile;
}

// ============================================================
// Eintraege lesen
// ============================================================

/** Kaestchen einer Liste zaehlen in der Fassung nicht mit, sonst aenderte das Abhaken sie. */
const ohneHaken = (inhalt) => inhalt.replace(/^(\s*[-*+]\s+)\[[ xX]\]/, "$1[ ]");

/** Der Abdruck `Fassung:` aus dem Kopf der Sache und ihren Zeilen (A11). */
function abdruck(kopf, zeilen) {
  const inhalt = zeilen.map((z) => ohneHaken(z.trimEnd())).join("\n").trimEnd();
  return createHash("sha256").update(JSON.stringify([...kopf, inhalt]), "utf-8").digest("hex").slice(0, 12);
}

/**
 * Das Ende eines Eintrags (ausschliesslich): Zu ihm gehoert, was tiefer eingerueckt ist als sein Kopf,
 * samt Leerzeilen dazwischen. Ein im Bericht zitierter Eintrag und ein Codeblock im Bericht bleiben so
 * Teil des Berichts, auch wenn der Codeblock nie endet.
 */
function eintragEnde(zeilen, kopf) {
  const tiefe = einrueckung(zeilen[kopf].inhalt);
  let ende = kopf + 1;
  for (let i = kopf + 1; i < zeilen.length; i += 1) {
    if (istLeer(zeilen[i])) continue;
    if (!FOLGEZEILE.test(zeilen[i].inhalt) || einrueckung(zeilen[i].inhalt) <= tiefe) break;
    ende = i + 1;
  }
  return ende;
}

/** Der Eintrag mit dem Kopf `index` und dem Schluessel aus dem Muster; `kiZeile` ist die Stelle der Folgezeile oder -1. */
function eintragLesen(zeilen, index, ende, schluessel) {
  const kopf = zeilen[index].inhalt;
  const teilung = schluessel.indexOf(SCHLUESSEL_TRENNER);
  const regel = teilung === -1 ? null : schluessel.slice(0, teilung).trim();
  const satz = kopf.slice(kopf.indexOf(TEXT_TRENNER) + TEXT_TRENNER.length).trim();
  // Nur direkt unter dem Kopf: Weiter unten waere es ein Zitat im Bericht.
  const ki = index + 1 < ende ? kiLesen(zeilen[index + 1].inhalt) : null;
  const folgezeilen = zeilen.slice(index + (ki ? 2 : 1), ende).map((z) => z.inhalt);
  return {
    stelle: index,
    kiZeile: ki ? index + 1 : -1,
    eintrag: {
      schluessel, regel, gegenstand: regel === null ? null : schluessel.slice(teilung + SCHLUESSEL_TRENNER.length).trim(),
      klasse: klasseVon(regel), text: satz, folgezeilen, abgehakt: !/^\s*[-*+]\s+\[ \]/.test(kopf), ki,
      fassung: abdruck([schluessel, satz], folgezeilen),
    },
  };
}

function eintraegeDerSammelmeldung(zeilen) {
  const gefunden = [];
  let i = 0;
  while (i < zeilen.length) {
    const schluessel = EINTRAG_ZEILE.exec(zeilen[i].inhalt)?.[1].trim();
    if (schluessel === undefined) {
      i = Math.max(i, codeblockEnde(zeilen, i)) + 1;
    } else {
      const ende = eintragEnde(zeilen, i);
      gefunden.push(eintragLesen(zeilen, i, ende, schluessel));
      i = ende;
    }
  }
  return gefunden;
}

const IST_AUFGABE = ueberschriftZeile("aufgabe");
const ABSCHNITT = /^ {0,3}#{1,2}(?!#)\s/;

/** Die letzte beschriebene Zeile unter `## Aufgabe`, den Kopf eingeschlossen; ohne den Abschnitt -1. */
function letzteZeileDerAufgabe(zeilen) {
  let letzte = -1;
  let i = 0;
  while (i < zeilen.length) {
    const { inhalt } = zeilen[i];
    if (letzte === -1 ? IST_AUFGABE.test(inhalt) : !istLeer(zeilen[i])) {
      if (letzte !== -1 && ABSCHNITT.test(inhalt)) break;
      letzte = i;
    }
    const blockEnde = codeblockEnde(zeilen, i);
    if (blockEnde !== -1 && letzte !== -1) letzte = blockEnde;
    i = Math.max(i, blockEnde) + 1;
  }
  return letzte;
}

function einzelneSache(karte, zeilen) {
  const letzte = letzteZeileDerAufgabe(zeilen);
  const ki = letzte === -1 ? null : kiLesen(zeilen[letzte].inhalt);
  const titel = String(karte.title ?? "").trim();
  const ohneKi = zeilen.filter((_, i) => ki === null || i !== letzte).map((z) => z.inhalt);
  return {
    stelle: letzte,
    kiZeile: ki ? letzte : -1,
    eintrag: {
      schluessel: null, regel: null, gegenstand: null, klasse: null, text: titel, folgezeilen: [],
      abgehakt: karte.status === "done", ki, fassung: abdruck([titel], ohneKi),
    },
  };
}

const stellenVon = (karte, zeilen) => (istSammelmeldung(karte.title) ? eintraegeDerSammelmeldung(zeilen) : [einzelneSache(karte, zeilen)]);

/**
 * Die Eintraege einer Karte in ihrer Folge: `{ schluessel, regel, gegenstand, klasse, text, folgezeilen,
 * abgehakt, ki, fassung }`. `folgezeilen` stehen ohne die Zeile des Kits, die als `ki: { zeitpunkt, satz }`
 * daneben steht. Eine Einzelkarte ist ein Eintrag, dessen Schluessel, Regel, Gegenstand und Klasse `null`
 * sind: Ob die KI ihn entscheiden darf, sagt keine Tabelle.
 */
export function eintraegeVon(karte) {
  return stellenVon(karte, zeilenVon(karte.body)).map((s) => s.eintrag);
}

// ============================================================
// Genau einen Eintrag setzen (A7, A9)
// ============================================================

/** Die eine Stelle des Schluessels; an einer Einzelkarte ist er `null`. Fehlt er oder steht er mehrfach da, wirft es. */
function stelleSuchen(karte, zeilen, schluessel) {
  const stellen = stellenVon(karte, zeilen);
  if (!istSammelmeldung(karte.title)) {
    if (schluessel !== null) throw new BoardError(t("einzelkarteSchluessel", { schluessel }));
    if (stellen[0].stelle === -1) throw new BoardError(t("ohneAufgabe"));
    return stellen[0];
  }
  if (schluessel === null) throw new BoardError(t("ohneSchluessel"));
  const passend = stellen.filter((s) => s.eintrag.schluessel === schluessel);
  if (passend.length === 0) throw new BoardError(t("schluesselFehlt", { schluessel }));
  if (passend.length > 1) throw new BoardError(t("schluesselDoppelt", { schluessel, anzahl: passend.length }));
  return passend[0];
}

/**
 * Der Text der Karte, in dem sich genau der Eintrag `schluessel` aendert; alles andere bleibt Zeichen
 * fuer Zeichen gleich. `abgehakt` setzt oder leert sein Kaestchen, `ki: { zeitpunkt, satz }` schreibt die
 * Folgezeile oder ersetzt sie, `ki: null` entfernt sie. Was fehlt, bleibt, wie es ist. An einer
 * Einzelkarte (`schluessel` ist `null`) gibt es nur die Folgezeile.
 */
export function eintragSetzen(karte, schluessel, { abgehakt, ki } = {}) {
  const zeilen = zeilenVon(karte.body);
  const { stelle, kiZeile, eintrag } = stelleSuchen(karte, zeilen, schluessel ?? null);
  if (abgehakt !== undefined && eintrag.schluessel === null) throw new BoardError(t("einzelkarteKaestchen"));
  if (abgehakt !== undefined && abgehakt !== eintrag.abgehakt) {
    zeilen[stelle].inhalt = zeilen[stelle].inhalt.replace(/\[[ xX]\]/, abgehakt ? "[x]" : "[ ]");
  }
  if (ki) {
    const zeile = folgezeileBauen(ki);
    if (kiZeile === -1) einfuegen(zeilen, stelle, zeile);
    else zeilen[kiZeile].inhalt = zeile;
  } else if (ki === null && kiZeile !== -1) {
    entfernen(zeilen, kiZeile);
  }
  return zusammen(zeilen);
}

// ============================================================
// Stand je Eintrag (A9)
// ============================================================

/** Wie ein Eintrag steht. */
export const STAENDE = Object.freeze({
  offen: "offen", abgehakt: "abgehakt", kiEntschieden: "ki-entschieden", zurueckgeholt: "zurueckgeholt", weitergegeben: "weitergegeben",
});

/** Die Kommentare der Sache `sache` zu diesem Eintrag; an einer Einzelkarte nennt keiner einen Eintrag. */
const kommentareZu = (eintrag, kommentare, sache) => kommentare.filter(({ body }) => erkenneMarker(body) === sache
  && (markerWerte(body, "eintrag", { eingerueckt: false })[0]?.trim() ?? null) === eintrag.schluessel);
const hatKommentar = (eintrag, kommentare, sache) => kommentareZu(eintrag, kommentare, sache).length > 0;

/**
 * Der Stand eines Eintrags aus `eintraegeVon` und den Kommentaren der Karte. Von der KI entschieden ist er
 * nur mit Haken, Folgezeile und Kommentar; ein Haken allein ist der des Menschen. Ein leeres Kaestchen mit
 * Kommentar heisst zurueckgeholt, ausser der Aufrufer weiss von einem noch offenen Schritt des Aufraeumens.
 * Weitergegeben geht vor: Weitergeben laesst sich nur, was offen beim Menschen liegt, es kam also danach.
 * Die Herkunft der Kommentare prueft der Aufrufer, wo sie zaehlt (A13); hier fuehrt ein gefaelschter
 * Kommentar an einem offenen Eintrag nur dazu, dass der Mensch entscheidet.
 */
export function eintragStand(eintrag, kommentare) {
  const entschieden = hatKommentar(eintrag, kommentare, "kiEntschieden");
  if (eintrag.abgehakt) return entschieden && eintrag.ki !== null ? STAENDE.kiEntschieden : STAENDE.abgehakt;
  if (hatKommentar(eintrag, kommentare, "anSupportWeitergegeben")) return STAENDE.weitergegeben;
  return entschieden ? STAENDE.zurueckgeholt : STAENDE.offen;
}

/** Die Zeile `Aufgabe: Issue #N` des Kommentars der KI, je Sprache. */
const AUFGABE_ZEILEN = Object.values(KOMMENTAR_TEXTE).map(({ kommentarAufgabe }) => {
  const [davor, danach] = kommentarAufgabe.split("{nummer}").map(maskiert);
  return new RegExp(String.raw`^${davor}(\d+)${danach}$`, "m");
});

/**
 * Satz und Grund der KI, dazu die Nummer der Aufgabe, die sie nennt, sonst `null`, aus dem juengsten Kommentar `## KI hat entschieden`, der zu genau der Folgezeile des Eintrags
 * gehoert, sonst `null`. Die Herkunft der Kommentare prueft der Aufrufer: Den Text der Karte kann jeder schreiben,
 * belegt ist die Folgezeile erst durch den Kommentar des Kits.
 */
export function kiEntscheidungLesen(eintrag, kommentare) {
  const wert = ({ body }, sache) => markerWerte(body, sache, { eingerueckt: false })[0]?.trim() || null;
  const beleg = kommentareZu(eintrag, kommentare, "kiEntschieden").findLast((k) => wert(k, "entscheidung") === eintrag.ki?.satz);
  if (beleg === undefined) return null;
  const aufgabe = AUFGABE_ZEILEN.map((muster) => muster.exec(beleg.body)?.[1]).find(Boolean) ?? null;
  return { satz: eintrag.ki.satz, grund: wert(beleg, "warteGrund"), aufgabe };
}

// ============================================================
// Die Aufgabe, die aus einem Eintrag entstand (A8)
// ============================================================

/** Woran das Kit die Aufgabe eines Eintrags wiedererkennt: der Rest ihrer Zeile `Aus Meldung:` und der Schluessel fuer das Anlegen. */
export function herkunftVon({ karte: { nummer }, eintrag: { schluessel } }) {
  const abdruck = createHash("sha256").update(schluessel ?? "", "utf-8").digest("hex").slice(0, 12);
  return { zeile: `Issue #${nummer} | ${abdruck}`, kennung: ["consolidate-human", nummer, abdruck].join("-") };
}

/** Je Wert der Zeile `Aus Meldung:` die Nummer der Aufgabe, die sie traegt, gleich in welcher Spalte; bei mehreren die kleinste. */
export function aufgabenJeMeldung(alle) {
  const jeZeile = new Map();
  for (const { id, titel, body } of alle.toSorted((a, b) => Number(a.id) - Number(b.id))) {
    if (![null, "task"].includes(erkennePraefix(titel))) continue;
    for (const wert of markerWerte(body, "ausMeldung", { eingerueckt: false })) if (!jeZeile.has(wert.trim())) jeZeile.set(wert.trim(), id);
  }
  return jeZeile;
}
