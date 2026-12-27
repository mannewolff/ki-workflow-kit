// SPDX-License-Identifier: MIT
/**
 * board/reparatur.mjs — Reparaturkarten aus einem roten Prueflauf (Issue #2092, Plan #2087, A4,
 * A6, A7, A8, E2, E4, E5): `issue repair --summary <datei>`, fuer den Build-Dienst
 * `issue repair --ci <sha>` (Issue #2094, A5).
 *
 * Die eine Stelle, an der alle Laufarten (Integrationslauf des Runners, Build-Dienst,
 * interaktiver Lauf) ihre Reparaturkarten anlegen (A4). Die Eingabe sind die roten Eintraege
 * aus `laufen[]` der Zusammenfassung von checks.mjs mit `fund`, `abdruck`, `art`, `handgriff`
 * und `beschreibung` (Issue #2090, #2091), dazu `verursacher[]`.
 *
 *   - Je Ursache eine Karte (Issue #2990, Plan #2669, A10, E10): Ursache ist das rote Kommando
 *     (`cmd`) mit der roten Testdatei, die sein Fund nennt, sonst das Kommando allein. Die Karte
 *     nennt alle Verursacher und je Plan eine Zeile `Plan: Issue #N`; `--derived-from` steht nur
 *     bei genau einem Plan (E4). Mehrere Funde derselben Ursache stehen in derselben Karte.
 *   - Die Integrationslaeufe (Zusammenfassung mit `integration`, Runner mit `jePlan`) bleiben
 *     je Pruefung und Plan (A7, #1964): Ein Verursacher-Plan kommt aus der Zeile `Plan:` seines
 *     Pakets, Pakete ohne Plan und eine Pruefung ohne Paket ergeben eine Karte ohne Plan.
 *   - Ein Eintrag mit `art: "umgebung"` wird keine Karte, sondern ein Handgriff.
 *   - Doppelpruefung (A8): Traegt eine Karte dieselbe Ursache in der Zeile `Reparatur:` (je Plan:
 *     dazu denselben Plan), bekommt sie in Backlog, Ready und In progress einen Kommentar mit dem neuen Fund, in
 *     In review dazu den Zug zurueck nach Backlog (neues GO); erst eine Karte in Done oder keine
 *     ergibt eine neue.
 *   - Aus dem Build-Dienst (A5): Die roten Eintraege liest `getFunde(id, adresse)` des Hosts aus
 *     dem Protokoll jedes roten Laufs, den `getCiStatus(sha)` nennt; ein roter Job ohne jede
 *     Kit-Zeile ist ein Fund an der Umgebung. Die Karten legt an, wer das Urteil liest, nicht
 *     der Build-Job: Ein Board-Zugang dort waere ein Geheimnis an einem fremden Ort.
 *   - Nur eigene Karten (Issue #2321): Der Runner uebergibt `liste`, und dann zaehlt eine Karte nur,
 *     wenn sie in der lokalen Liste steht (`.claude/reparaturkarten.json`, Karte, Ursache und Hash
 *     des Bodys) und ihr Body zum Hash passt. Das Board kann den Runner nicht von einem anderen
 *     Besitzer eines Projekt-Tokens unterscheiden, eine lokale Datei liegt ausserhalb dessen
 *     Reichweite. Eine Karte ohne Eintrag gilt als unbekannt, und es entsteht eine eigene; eine
 *     geaenderte haelt mit `kit:clarify` und Frage an. `issue repair` von Hand fuehrt keine Liste.
 *   - Wackler (Issue #3138, Plan #3123, E13, E14): Ein Eintrag, der erst bei der Wiederholung gruen
 *     wurde (`gewackelt`), ergibt eine Karte der Art `wackler` je Kommando und roter Testdatei des
 *     Erstlaufs, im Backlog und ohne `kit:repair` — das GO gibt der Mensch. Eine offene Karte
 *     derselben Ursache bekommt einen Kommentar statt einer zweiten. In der Liste des Runners steht
 *     sie unter der Art `wackler`; die Pruefung je Karte legt nur Eintraege der Art `ursache`
 *     beiseite, ein spaeteres gruenes Ergebnis erledigt sie also nicht (Fachplan #3091, Kriterium 9).
 *   - Aufgeraeumte Karten (Issue #3746, Plan #3737, E14): Hat das Kit eine Karte derselben Ursache nach
 *     Done gezogen, entscheidet ihr Verbleib (kit/board/konsolidierung-verbleib.mjs). Fuehrt sie zu einer
 *     offenen Zielaufgabe, bekommt diese den Kommentar (`aufgeraeumteSuchen`); sonst nennt die neue Karte
 *     sie mit `Frühere Karte: #N`. Die Zielaufgabe kommt nie in die Liste des Runners: Sie wartet auf
 *     das GO des Menschen.
 *
 * Das Board erreicht dieses Modul allein ueber die Kommandozeile von board.mjs (`issue list |
 * get | create | comment | move`) — dieselben Gates wie fuer jede Karte, und ein Test setzt
 * eine eigene Board-Funktion ein. Die Antwort darf ein Promise sein.
 *
 * QUELLE DER WAHRHEIT: Diese Datei wird im Kit-Repo (claude-workflow-kit) gepflegt.
 * Aenderungen ausschliesslich hier vornehmen, danach `node tools/sync-blobs.mjs`.
 */

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { BoardError } from "./grundlagen.mjs";
import { meldungBauen } from "./meldung.mjs";
import { traegtLabel } from "./geschuetzt.mjs";
import { nummerVon, verbleibSchritte } from "./konsolidierung-verbleib.mjs";
import { labelName, markerName, markerWerte, prozessSprache, text, ueberschriftName } from "./namen.mjs";

// Die Texte an den Menschen liegen unter kit/texte/board-reparatur.mjs.
import { TEXTE } from "../texte/board-reparatur.mjs";

export { TEXTE };

const t = (schluessel, werte) => text(TEXTE, schluessel, werte);

/** Ein Text in `sprache` statt der Prozesssprache; eine unbekannte Sprache gilt als `de`. */
const tIn = (sprache, schluessel, werte = {}) => (TEXTE[sprache] ?? TEXTE.de)[schluessel].replaceAll(/\{(\w+)\}/g, (_, name) => String(werte[name]));

const BOARD = join(dirname(fileURLToPath(import.meta.url)), "..", "board.mjs");

// Der Puffer fuer die Antwort von board.mjs: `issue list` eines grossen Boards uebersteigt die
// Vorgabe von 1 MiB, und spawnSync bricht dann mit ENOBUFS ab (Issue #2086).
const BOARD_PUFFER = 64 * 1024 * 1024;

/** Die Spalten, in denen eine vorhandene Karte nur einen Kommentar bekommt (A8). */
const OFFEN = new Set(["backlog", "ready", "in_progress"]);

/**
 * board.mjs als Kindprozess im Arbeitsverzeichnis `cwd` mit der Umgebung `env`, die Antwort als
 * Objekt; ein Fehler wirft.
 */
export function boardAufruf(cwd, env = process.env) {
  return (...args) => {
    const res = spawnSync(process.execPath, [BOARD, ...args], { encoding: "utf-8", cwd, env, maxBuffer: BOARD_PUFFER });
    if (res.status === 0) {
      try {
        return JSON.parse(res.stdout);
      } catch {
        // faellt in den Fehler darunter
      }
    }
    const grund = (res.stderr || res.stdout || res.error?.message || `exit ${res.status}`).trim();
    throw new BoardError(t("boardGescheitert", { befehl: args.slice(0, 2).join(" "), grund }));
  };
}

// --- Die lokale Liste der eigenen Reparaturkarten (Issue #2321) ---

const LISTE = join(".claude", "reparaturkarten.json");

/** Der Hash eines Bodys, wie er am Board steht; Zeilenenden und Rand aendert jeder Tracker anders. */
export function bodyHash(body) {
  return createHash("sha256").update(String(body ?? "").replaceAll(/\r\n?/g, "\n").trim()).digest("hex");
}

/** Die Eintraege der Liste unter `root`. Fehlt sie oder ist sie kaputt, ist sie leer: Jede Karte gilt dann als unbekannt. */
export function reparaturlisteLesen(root = process.cwd()) {
  try {
    const karten = JSON.parse(readFileSync(join(root, LISTE), "utf-8"))?.karten;
    return Array.isArray(karten) ? karten.filter((e) => typeof e?.karte === "string" && typeof e?.hash === "string") : [];
  } catch {
    return [];
  }
}

/** Schreibt die Liste ueber eine Zwischendatei, damit ein paralleler Leser nie einen halben Stand sieht. Ein Fehler wirft. */
export function reparaturlisteSchreiben(eintraege, root = process.cwd()) {
  const pfad = join(root, LISTE);
  mkdirSync(dirname(pfad), { recursive: true });
  const zwischen = `${pfad}.${process.pid}.tmp`;
  writeFileSync(zwischen, `${JSON.stringify({ karten: eintraege }, null, 2)}\n`, "utf-8");
  renameSync(zwischen, pfad);
}

/** Die Herkunft einer Karte laut `eintrag`: `eigen`, `geaendert` oder ohne Eintrag `unbekannt`. */
export function herkunftDerKarte(karte, eintrag) {
  if (!eintrag) return "unbekannt";
  return eintrag.hash === bodyHash(karte?.body) ? "eigen" : "geaendert";
}

/**
 * Haelt eine fremd geaenderte eigene Karte an: die Frage an den Menschen und `kit:clarify`, nur beim
 * ersten Mal. Der Kommentar geht zuerst: Scheitert das Label, fragt der naechste Lauf noch einmal.
 * Die Antwort des Boards darf ein Promise sein, dann ist es auch die Rueckgabe.
 */
export function geaenderteKarteAnhalten(board, karte, ursache) {
  if (traegtLabel(karte.labels, "klaeren")) return undefined;
  const frage = meldungBauen({
    was: t("poGeaendertWas"), handlungen: [t("poGeaendertJa"), t("poGeaendertNein")], einzelheiten: t("geaendertEinzelheiten", { ursache }), ziel: "board",
  });
  const label = () => board("issue", "label", "add", String(karte.id), labelName("klaeren"));
  const kommentiert = board("issue", "comment", String(karte.id), "--text", frage);
  return typeof kommentiert?.then === "function" ? kommentiert.then(label) : label();
}

/** Die Plannummern aus den ganzen Zeilen `Plan: Issue #N` eines Bodys, ohne Doppelte. */
function plaeneAus(body) {
  const nummern = markerWerte(body, "plan").map((rest) => /^[^\S\n]*Issue[^\S\n]*#(\d+)[^\S\n]*$/.exec(rest)?.[1]).filter(Boolean);
  return [...new Set(nummern)];
}

/** Die erste Plannummer eines Bodys, sonst `null`: der Plan eines Pakets. */
const planAus = (body) => plaeneAus(body)[0] ?? null;

/**
 * Die Ursachen aus allen Zeilen `Reparatur: <cmd>[ — <testdatei>]` eines Bodys (Issue #3746): Eine
 * zusammengefuehrte Aufgabe traegt je Ursprungsaufgabe eine. Ein Fund im Codeblock zaehlt nicht.
 */
function ursachenAus(body) {
  let zaunOffen = null;
  const frei = String(body ?? "").split(/\r\n|\r|\n/).filter((zeile) => {
    const inhalt = zeile.trim();
    const zeichen = /^(?:`{3,}|~{3,})/.exec(inhalt)?.[0] ?? null;
    if (zaunOffen === null) {
      zaunOffen = zeichen;
      return zeichen === null;
    }
    if (zeichen === inhalt && zeichen.startsWith(zaunOffen)) zaunOffen = null;
    return false;
  });
  return markerWerte(frei.join("\n"), "reparatur").map((wert) => wert.trim());
}

// --- Die Ursache (Issue #2990, Plan #2669, A10, E10) ---

/** Der Trenner zwischen Kommando und Testdatei in `Reparatur:`, `Ursache:` und im Listenfeld `ursache`. */
const URSACHE_TRENNER = " — ";

/**
 * Die rote Testdatei, die ein Fund nennt: der erste Pfad unter `test/`, relativ zur Wurzel, ohne
 * Zeile und Spalte; sonst `null`. Ein absoluter Pfad oder eine `file://`-Adresse verliert alles
 * vor `test/`.
 */
export function testdateiAus(text) {
  return testdateienAus(text)[0] ?? null;
}

/**
 * Alle roten Testdateien, die ein Fund nennt, je Datei einmal, in der Reihenfolge des Texts (Issue
 * #3024): dieselbe Regel wie `testdateiAus`, nicht nur der erste Pfad.
 */
export function testdateienAus(text) {
  const dateien = [...String(text ?? "").matchAll(/(?:^|[\s(/'"`])(test\/[^\s:'"`()]+)/gm)].map((m) => m[1]);
  return [...new Set(dateien)];
}

/**
 * Die roten Testdateien eines Eintrags (Issue #3024): die Liste `testdateien`, die checks.mjs aus der
 * ganzen Ausgabe bestimmt und als Zeile `Rote Testdateien (<cmd>): …` schreibt, sonst die Pfade des
 * Texts `fund`. Leer, wenn keine Testdatei bekannt ist.
 */
export function testdateienDes(eintrag, fund = eintrag?.fund) {
  const liste = Array.isArray(eintrag?.testdateien) ? eintrag.testdateien.filter((d) => /^test\/\S+$/.test(String(d))) : [];
  return liste.length > 0 ? [...new Set(liste.map(String))] : testdateienAus(fund);
}

/** Die Ursache aus Kommando und Testdatei: `<cmd> — <testdatei>`, ohne Testdatei das Kommando allein. */
export const ursacheVon = (cmd, testdatei) => (testdatei ? `${cmd}${URSACHE_TRENNER}${testdatei}` : cmd);

/** Kommando und Testdatei einer Ursache `<cmd>[ — <testdatei>]`; die Testdatei ist `null`, wenn sie fehlt. */
export function ursacheZerlegen(ursache) {
  const wert = String(ursache ?? "");
  const i = wert.lastIndexOf(URSACHE_TRENNER);
  const rest = i < 0 ? "" : wert.slice(i + URSACHE_TRENNER.length);
  return /^test\/\S+$/.test(rest) ? { cmd: wert.slice(0, i), testdatei: rest } : { cmd: wert, testdatei: null };
}

/**
 * Ob eine vorhandene Karte mit der Ursache `vorhanden` die Karte der Ursache `gesucht` ist: dieselbe
 * Ursache, oder eine alte Karte (`alt`, ohne Testdatei) desselben Kommandos (A10).
 */
export function gleicheUrsache(vorhanden, gesucht, alt) {
  if (vorhanden === gesucht) return true;
  return alt && ursacheZerlegen(vorhanden).testdatei === null && ursacheZerlegen(gesucht).cmd === vorhanden;
}

// --- Der Fall einer Reparaturkarte (Issue #2991, Plan #2669 A15, Regel `R-repair-cards`) ---

/**
 * Die fuenf Werte der Zeile `Fall:`, in der Reihenfolge der Zaehlung: Die rote Stelle fehlte im
 * Plan, stand im Plan ohne Karte, war einer Karte zugeordnet und nicht erledigt, ist nicht
 * bestimmbar, oder kein Plan der Verursacher aendert das Verhalten bewusst.
 */
export const FAELLE = Object.freeze(["fehlt", "ohneKarte", "nichtErledigt", "unbestimmbar", "keinPlan"]);

/** Die Formen von `### Festgeschriebenes Verhalten`, die eine bewusste Verhaltensaenderung nennen. */
const MIT_AENDERUNG = new Set(["stellen", "keineStelle"]);

/** Ob der Auszug ueberhaupt eine Datei nennt: eine Testdatei oder ein Pfad mit Verzeichnis und Endung. */
const nenntDatei = (auszug) => testdateiAus(auszug) !== null
  || auszug.split(/[\s()'"`,:#]+/).some((wort) => wort.includes("/") && /\.[a-z0-9]+$/i.test(wort));

/** Die Karte einer zugeordneten Stelle: die mit `ändern`, sonst die erste. */
const zustaendigeKarte = (pakete) => String((pakete.find((p) => p.pflicht === "aendern") ?? pakete[0]).id);

/** Der Fall eines Plans mit Verhaltensaenderung: die erste Stelle, deren Pfad der Auszug nennt. */
function fallDesPlans(plan, stellen, auszug) {
  const stelle = stellen.find((s) => typeof s?.pfad === "string" && s.pfad !== "" && auszug.includes(s.pfad));
  if (!stelle) return nenntDatei(auszug) ? { fall: "fehlt", plan } : { fall: "unbestimmbar" };
  const pakete = Array.isArray(stelle.pakete) ? stelle.pakete : [];
  return pakete.length === 0 ? { fall: "ohneKarte", plan } : { fall: "nichtErledigt", plan, karte: zustaendigeKarte(pakete) };
}

/**
 * Die Faelle einer Ursache (A15). `plaene` je Plan der Verursacher `{ plan, abgleich }`, `abgleich`
 * die Ausgabe von `issue pinned-coverage <plan>` (`form`, `stellen` mit ihren `pakete`) oder `null`,
 * wenn sie sich nicht lesen liess. `auszug` ist der Auszug der roten Ausgabe mit dem Wortlaut der
 * Funde, `verursacher`, ob die Pruefung verursachende Karten kennt. Je Plan mit Verhaltensaenderung
 * ein Eintrag; ohne einen solchen Plan `keinPlan`, ohne Verursacher `unbestimmbar`. `unbestimmbar`
 * steht hoechstens einmal.
 */
export function fallBestimmen({ plaene = [], auszug = "", verursacher = true } = {}) {
  if (!verursacher) return [{ fall: "unbestimmbar" }];
  const text = String(auszug ?? "");
  const faelle = [];
  for (const { plan, abgleich } of plaene) {
    if (abgleich?.form === "keineAenderung") continue;
    const stellen = Array.isArray(abgleich?.stellen) ? abgleich.stellen : [];
    const fall = MIT_AENDERUNG.has(abgleich?.form) ? fallDesPlans(String(plan), stellen, text) : { fall: "unbestimmbar" };
    if (fall.fall !== "unbestimmbar" || !faelle.some((f) => f.fall === "unbestimmbar")) faelle.push(fall);
  }
  return faelle.length > 0 ? faelle : [{ fall: "keinPlan" }];
}

/** Die Zeilen `Fall: <wert>` der Faelle in der Sprache. */
export function fallZeilen(faelle, sprache = prozessSprache()) {
  const name = markerName("fall", sprache);
  return faelle.map((f) => `${name} ${tIn(sprache, "fall_" + f.fall, { plan: f.plan, karte: f.karte })}`);
}

/** Die Vorlagen der Werte als Ausdruecke, je Sprache und Fall; `{plan}` und `{karte}` werden Zahlen. */
const FALL_MUSTER = Object.entries(TEXTE).flatMap(([, tabelle]) => FAELLE.map((fall) => {
  const vorlage = tabelle[`fall_${fall}`];
  const namen = [...vorlage.matchAll(/\{(\w+)\}/g)].map((m) => m[1]);
  const quelle = vorlage.split(/\{\w+\}/).map((teil) => teil.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`)).join(String.raw`(\d+)`);
  return { fall, namen, muster: new RegExp(`^${quelle}$`, "i") };
}));

/** Die Faelle aus den Zeilen `Fall:` eines Texts, in beiden Sprachen, je `{ fall, plan, karte }`. */
export function fallLesen(body) {
  return markerWerte(body, "fall").map((rest) => rest.trim()).flatMap((wert) => {
    for (const { fall, namen, muster } of FALL_MUSTER) {
      const treffer = muster.exec(wert);
      if (!treffer) continue;
      const werte = Object.fromEntries(namen.map((n, i) => [n, treffer[i + 1]]));
      return [{ fall, plan: werte.plan ?? null, karte: werte.karte ?? null }];
    }
    return [];
  });
}

/** Das Urteil `Vermeidbare Nacharbeit: ja|nein` eines Texts, die letzte Zeile gilt; ohne Zeile `null`. */
export function nacharbeitLesen(body) {
  const wert = markerWerte(body, "vermeidbareNacharbeit").at(-1);
  if (wert === undefined) return null;
  if (/^\s*(ja|yes)\b/i.test(wert)) return true;
  return /^\s*(nein|no)\b/i.test(wert) ? false : null;
}

/**
 * Die Schluessel `[plan, fall]` einer Karte, je einmal: der Plan aus der Zeile `Fall:`, ohne ihn die
 * Zeilen `Plan:` der Karte; mit `zulaessig` nur diese Plaene.
 */
function schluesselDerKarte(body, zulaessig) {
  const schluessel = new Set();
  for (const { fall, plan } of fallLesen(body)) {
    const plaeneDerZeile = plan === null ? plaeneAus(body) : [plan];
    for (const p of plaeneDerZeile.filter((x) => !zulaessig || zulaessig.has(x))) schluessel.add(JSON.stringify([p, fall]));
  }
  return schluessel;
}

/**
 * Die Zaehlung der vermeidbaren Nacharbeit (Kriterium 3): je Plan und Fall die Reparaturkarten,
 * deren Abschlussbericht `Vermeidbare Nacharbeit: ja` traegt. `karten` je `{ body, kommentare }`;
 * ein Fall ohne Plan zaehlt fuer die Zeilen `Plan:` der Karte. Mit `plaene` nur diese Plaene.
 * Rueckgabe `[{ plan, fall, anzahl }]`, nach Plan und der Reihenfolge von `FAELLE`.
 */
export function nacharbeitZaehlen(karten, plaene = null) {
  const zulaessig = plaene === null ? null : new Set(plaene.map(String));
  const zaehler = new Map();
  for (const karte of karten ?? []) {
    const bericht = (karte?.kommentare ?? []).map((k) => k?.body ?? "").join("\n");
    if (nacharbeitLesen(bericht) !== true) continue;
    for (const schluessel of schluesselDerKarte(karte?.body, zulaessig)) zaehler.set(schluessel, (zaehler.get(schluessel) ?? 0) + 1);
  }
  return [...zaehler].map(([schluessel, anzahl]) => {
    const [plan, fall] = JSON.parse(schluessel);
    return { plan, fall, anzahl };
  }).sort((a, b) => Number(a.plan) - Number(b.plan) || FAELLE.indexOf(a.fall) - FAELLE.indexOf(b.fall));
}

/** Die Kurzform eines Falls fuer die Zaehlung, ohne Karte und Plan. */
export const fallKurz = (fall, sprache = prozessSprache()) => tIn(sprache, `fallKurz_${fall}`);

/**
 * Die Zeilen der Zaehlung (Issue #2991, Kriterium 3) fuer den Kommentar `## Kartenprüfung` und den
 * Laufbericht: je Plan aus `nacharbeit.plaene` eine Zeile mit der Zahl je Fall, ohne Karte mit `ja`
 * „keine“. Ohne `nacharbeit` keine Zeile.
 */
export function nacharbeitZeilen(nacharbeit, sprache = prozessSprache()) {
  if (!Array.isArray(nacharbeit?.plaene)) return [];
  const zaehlung = Array.isArray(nacharbeit.zaehlung) ? nacharbeit.zaehlung : [];
  return nacharbeit.plaene.map((plan) => {
    const je = zaehlung.filter((z) => String(z.plan) === String(plan)).map((z) => tIn(sprache, "nacharbeitFall", { fall: fallKurz(z.fall, sprache), anzahl: z.anzahl }));
    return tIn(sprache, "nacharbeitZeile", { plan, faelle: je.length > 0 ? je.join(", ") : tIn(sprache, "nacharbeitKeine") });
  });
}

/**
 * Die Faelle einer Gruppe: je Plan der Abgleich ueber `issue pinned-coverage` (der Leser aus #2985);
 * scheitert er, gilt der Plan als nicht lesbar. Die Antwort des Boards darf ein Promise sein.
 */
async function faelleDerGruppe(board, g) {
  const plaene = [];
  for (const plan of g.plaene) {
    let abgleich = null;
    try {
      abgleich = (await board("issue", "pinned-coverage", String(plan))) ?? null;  // eslint-disable-line no-await-in-loop -- NOSONAR S9382: je Plan ein Lesezugriff, der Reihe nach
    } catch {
      // Ein Plan, der sich nicht abgleichen laesst, ist nicht bestimmbar.
    }
    plaene.push({ plan, abgleich });
  }
  return fallBestimmen({ plaene, auszug: g.funde.join("\n"), verursacher: g.pakete.length > 0 });
}

/** Ein Codezaun, laenger als jede Folge von Backticks im Text. */
function zaun(inhalt) {
  const laengste = Math.max(2, ...[...String(inhalt).matchAll(/`+/g)].map((m) => m[0].length));
  return "`".repeat(laengste + 1);
}

/** Der Fund im Wortlaut als Codeblock. */
function fundBlock(fund) {
  const z = zaun(fund);
  let inhalt = String(fund);
  while (inhalt.endsWith("\n")) inhalt = inhalt.slice(0, -1);
  return [z, inhalt, z];
}

/** Der Fund eines Eintrags: `fund`, sonst der Abdruck, sonst das Kommando. */
const fundVon = (eintrag) => eintrag.fund || eintrag.abdruck || eintrag.fehler || eintrag.cmd;

/** Die Kartennummern der Verursacher einer Pruefung, ohne Commits ohne Karte. */
function paketeVon(verursacher, cmd) {
  const nummern = verursacher.filter((v) => v?.cmd === cmd)
    .flatMap((v) => (Array.isArray(v.karten) ? v.karten : []).map((k) => k?.karte))
    .filter((k) => k !== null && k !== undefined).map(String);
  return [...new Set(nummern)];
}

/** Die Hinweise der Verursacher einer Pruefung, etwa „keine Karte beruehrt diese Pruefung". */
function hinweiseVon(verursacher, cmd) {
  return [...new Set(verursacher.filter((v) => v?.cmd === cmd && typeof v.hinweis === "string").map((v) => v.hinweis))];
}

/**
 * Die Teile `[ursache, plaene, pakete]` eines roten Eintrags: mit `jePlan` einer je Plan seiner
 * Pakete (ohne Paket einer ohne Plan), sonst einer je roter Testdatei (Issue #3024) mit der Ursache
 * aus Kommando und Testdatei und allen Plaenen, numerisch sortiert; ohne Testdatei einer mit dem
 * Kommando allein.
 */
function gruppenTeile(eintrag, pakete, nachPlan, jePlan) {
  if (jePlan) {
    if (nachPlan.size === 0) return [[eintrag.cmd, [], []]];
    return [...nachPlan].map(([plan, ids]) => [eintrag.cmd, plan === null ? [] : [plan], ids]);
  }
  const plaene = [...nachPlan.keys()].filter((p) => p !== null).sort((a, b) => Number(a) - Number(b));
  const dateien = testdateienDes(eintrag);
  return (dateien.length > 0 ? dateien : [null]).map((datei) => [ursacheVon(eintrag.cmd, datei), plaene, pakete]);
}

/**
 * Die Gruppen der Karten mit allen Funden, Paketen und Protokollen. Ohne `jePlan` je Ursache eine
 * (A10): Kommando mit je einer roten Testdatei des Funds (Issue #3024), mit den Paketen und Plaenen aller Verursacher. Mit
 * `jePlan` je Pruefung und Plan eine wie bisher (A7), fuer die Integrationslaeufe (#1964); die
 * Testdatei zaehlt dort nicht. `planVon(id)` liefert den Plan eines Pakets oder `null`.
 */
async function gruppenBilden(rote, verursacher, planVon, { jePlan = false } = {}) {
  const gruppen = new Map();
  const gruppe = (ursache, cmd, plaene, eintrag) => {
    const schluessel = JSON.stringify([ursache, plaene]);
    if (!gruppen.has(schluessel)) {
      gruppen.set(schluessel, {
        ursache, cmd, plaene, plan: plaene.length === 1 ? plaene[0] : null, jePlan,
        beschreibung: null, funde: [], pakete: [], protokolle: [], hinweise: hinweiseVon(verursacher, cmd),
      });
    }
    const g = gruppen.get(schluessel);
    g.beschreibung ??= eintrag.beschreibung || null;
    g.funde.push(fundVon(eintrag));
    if (eintrag.protokoll && !g.protokolle.includes(eintrag.protokoll)) g.protokolle.push(eintrag.protokoll);
    return g;
  };
  for (const eintrag of rote) {
    const pakete = paketeVon(verursacher, eintrag.cmd);
    const nachPlan = new Map();
    for (const id of pakete) {
      const plan = await planVon(id);  // eslint-disable-line no-await-in-loop -- NOSONAR S9382: teilt den Plan-Cache, parallel holte ein geteilter Plan doppelt
      nachPlan.set(plan, [...(nachPlan.get(plan) ?? []), id]);
    }
    for (const [ursache, plaene, ids] of gruppenTeile(eintrag, pakete, nachPlan, jePlan)) {
      const g = gruppe(ursache, eintrag.cmd, plaene, eintrag);
      for (const id of ids) if (!g.pakete.includes(id)) g.pakete.push(id);
    }
  }
  return [...gruppen.values()];
}

/** Die Zeilen, die Karte und Kommentar gemeinsam tragen: Funde, Verursacher, Hinweise, Protokolle. */
function fundZeilen(g) {
  const zeilen = [t("fundKopf"), ""];
  for (const fund of g.funde) zeilen.push(...fundBlock(fund), "");
  zeilen.push(g.pakete.length > 0
    ? t("verursacher", { pakete: g.pakete.map((id) => `Issue #${id}`).join(", ") })
    : t("verursacherKeine"));
  for (const hinweis of g.hinweise) zeilen.push(t("hinweis", { hinweis }));
  for (const pfad of g.protokolle) zeilen.push(t("protokoll", { pfad }));
  return zeilen;
}

/** Die Laenge, auf die das Kit den Titel einer selbst angelegten Karte kuerzt (Issue #2498). */
export const KARTENTITEL_MAX = 200;

/**
 * Der Titel `titel`, gekuerzt auf hoechstens `max` Zeichen samt `…` am Ende (Issue #2498). Fuer
 * Karten, die das Kit selbst anlegt: Ein Pruefkommando kann laenger sein, als ein Tracker im Titel
 * annimmt. Gezaehlt werden Zeichen, nicht UTF-16-Einheiten; das ganze Kommando steht im Body.
 */
export function kartentitelKuerzen(titel, max = KARTENTITEL_MAX) {
  const zeichen = [...String(titel)];
  return zeichen.length <= max ? String(titel) : `${zeichen.slice(0, max - 1).join("").trimEnd()}…`;
}

/**
 * Der Titel der Karte: die Beschreibung der Pruefung, sonst ihr Kommando, mit der Testdatei der
 * Ursache, gekuerzt (Issue #2498). Nur je Plan (Integrationslauf) dazu `(Plan #N)` (A10).
 */
function titelVon(g) {
  const { testdatei } = ursacheZerlegen(g.ursache);
  const was = ursacheVon(g.beschreibung || g.cmd, testdatei);
  return kartentitelKuerzen(g.jePlan && g.plan ? t("titel", { was, plan: g.plan }) : t("titelOhnePlan", { was }));
}

/** Die Zeile `Frühere Karte: #N` nach einer aufgeraeumten Karte derselben Ursache (Issue #3746), sonst keine. */
const fruehereZeile = (g, sprache) => (g.frueher ? [`${markerName("fruehereKarte", sprache)} #${g.frueher}`] : []);

/**
 * Der Body der Karte in den vier Abschnitten eines Arbeitspakets; `## Kontext` beginnt mit dem Teil
 * fuer den PO (Issue #2296, Plan #2238 A5, E5). `selbst` sagt, ob das Kit die Karte ohne GO umsetzt.
 */
function kartenBody(g, sprache, selbst) {
  const h = (sache) => `## ${ueberschriftName(sache, sprache)}`;
  const einzelheiten = [
    t("kontextEinleitung", { was: g.beschreibung || `\`${g.cmd}\`` }),
    "",
    `${markerName("reparatur", sprache)} ${g.ursache}`,
    ...fruehereZeile(g, sprache),
    ...g.plaene.map((plan) => `${markerName("plan", sprache)} Issue #${plan}`),
    ...fallZeilen(g.faelle ?? [], sprache),
    "",
    ...fundZeilen(g),
  ].join("\n");
  return [
    meldungBauen({
      kopf: h("kontext"),
      was: t(selbst ? "poSelbstWas" : "poWartetWas"),
      handlungen: selbst ? [] : [t("poWartetHandlung")],
      einzelheiten,
      ziel: "board",
    }),
    "",
    h("aufgabe"),
    t("aufgabe", { cmd: g.cmd }),
    "",
    h("akzeptanzkriterium"),
    `- ${t("akzeptanz", { cmd: g.cmd })}`,
    "",
    h("abhaengigkeiten"),
    t("keine"),
    "",
  ].join("\n");
}

/** Der Kommentar an die vorhandene Karte derselben Pruefung und desselben Plans. */
function kommentarText(g, zurueck) {
  return [
    t("kommentarKopf"),
    "",
    t("kommentarEinleitung", { cmd: g.cmd }),
    ...(zurueck ? ["", t("kommentarZurueck")] : []),
    "",
    ...fundZeilen(g),
  ].join("\n");
}

/** Das Autor-Modell der Karte: `KIT_AGENT_MODEL`, sonst das uebergebene, sonst `unbekannt`. */
function autorModell(env, vorgabe) {
  return [env.KIT_AGENT_MODEL, vorgabe].find((w) => typeof w === "string" && w.trim() !== "")?.trim() ?? "unbekannt";
}

/** Die Plaene eines Listeneintrags: `plaene`, bei einem alten Eintrag sein `plan` (A10). */
const plaeneDesEintrags = (e) => (Array.isArray(e.plaene) ? e.plaene.map(String) : [e.plan].filter((p) => p !== null && p !== undefined).map(String));

/**
 * Ob die Karte mit Ursache `ursache`, Plaenen `plaene` und dem Merkmal `alt` zur Gruppe gehoert: je
 * Plan dieselbe Pruefung mit denselben Plaenen; je Ursache dieselbe Ursache gleich welcher Plaene,
 * eine alte Karte ohne Testdatei auch fuer jede Ursache desselben Kommandos (A10).
 */
function gehoertZurGruppe(g, ursache, plaene, alt) {
  if (ursache === null || ursache === undefined) return false;
  if (g.jePlan) return ursacheZerlegen(ursache).cmd === g.cmd && JSON.stringify(plaene) === JSON.stringify(g.plaene);
  return gleicheUrsache(ursache, g.ursache, alt);
}

/**
 * Die Karte am Board, die zur Gruppe gehoert, und ihre Spalte: zuerst eine nicht erledigte, sonst
 * `null`. Eine Karte mit genau dieser Ursache geht vor einer alten Karte desselben Kommandos; eine
 * in diesem Aufruf angelegte (`neu`) zaehlt nur mit genau dieser Ursache. Alt ist ohne Liste jede
 * Karte, die nicht in diesem Aufruf entstand, mit Liste ein Eintrag ohne `plaene`. Ein Tracker ohne
 * Spalte in der Liste (GitHub liefert nur offene Karten) fragt die Spalte In review eigens ab.
 */
function vorhandeneKarte(karten, g, imReview, liste) {
  // Eine Karte zu einem Wackler kennt auch die Reparaturkarte derselben Ursache (Issue #3138).
  const arten = g.wackler ? ["wackler", "reparatur"] : ["reparatur"];
  const eintragVon = (k) => arten.map((art) => liste.eintrag(k.id, art)).find(Boolean) ?? null;
  const merkmale = liste
    ? (k) => {
      const e = eintragVon(k);
      return e ? { ursachen: [e.ursache], plaene: plaeneDesEintrags(e), alt: !Array.isArray(e.plaene) } : { ursachen: [] };
    }
    : (k) => ({ ursachen: ursachenAus(k.body), plaene: plaeneAus(k.body), alt: !k.neu });
  const passend = (genau) => (k) => {
    const m = merkmale(k);
    return m.ursachen.some((ursache) => gehoertZurGruppe(g, ursache, m.plaene, !genau && m.alt));
  };
  const reihenfolge = [...karten.filter(passend(true)), ...karten.filter((k) => !passend(true)(k) && passend(false)(k))];
  for (const k of reihenfolge) {
    const spalte = k.status ?? (imReview().has(String(k.id)) ? "in_review" : "backlog");
    if (spalte !== "done") return { id: String(k.id), spalte, karte: k, geaendert: Boolean(liste) && herkunftDerKarte(k, eintragVon(k)) === "geaendert" };
  }
  return null;
}

// --- Die aufgeraeumte Karte derselben Ursache (Issue #3746, Plan #3737, E14) ---
//
// Was am Board zu lesen ist, steht als Generator da: Er nennt mit `yield` die Argumente eines Aufrufs und
// bekommt die Antwort, ein Fehler des Boards kommt als Ausnahme herein. `issue repair` fragt asynchron
// (`schritteAsync`), die Pruefung je Karte synchron (`schritteFahren`).

const SPALTEN = ["backlog", "ready", "in_progress", "in_review", "done"];

/** Faehrt einen solchen Generator mit dem synchronen `board` und liefert sein Ergebnis. */
export function schritteFahren(lauf, board) {
  let stand = lauf.next();
  while (!stand.done) {
    let antwort;
    try {
      antwort = board(...stand.value);
    } catch (e) {
      stand = lauf.throw(e);
      continue;
    }
    stand = lauf.next(antwort);
  }
  return stand.value;
}

/** `schritteFahren` mit einem Board, dessen Antwort ein Promise sein darf. */
async function schritteAsync(lauf, board) {
  let stand = lauf.next();
  while (!stand.done) {
    let antwort;
    try {
      antwort = await board(...stand.value);  // eslint-disable-line no-await-in-loop -- NOSONAR S9382: jeder Schritt haengt an der Antwort des vorigen
    } catch (e) {
      stand = lauf.throw(e);
      continue;
    }
    stand = lauf.next(antwort);
  }
  return stand.value;
}

const gleicheNummer = (nummer) => (k) => nummerVon(k?.id) === nummer;

/** Die Spalte der Karte `nummer`: aus der Gesamtliste `alle`, ohne Angabe dort (GitHub) aus den Spaltenlisten; sonst `null`. */
function* spalteSuchen(nummer, alle) {
  const bekannt = alle.find(gleicheNummer(nummer))?.status;
  if (bekannt) return bekannt;
  for (const spalte of SPALTEN) {
    const liste = (yield ["issue", "list", "--status", spalte]) ?? [];
    if (liste.some((k) => k.status === spalte && gleicheNummer(nummer)(k))) return spalte;
  }
  return null;
}

/** Die Karte `nummer` mit Text, Kommentaren und Spalte (`status`, sonst gesucht); laesst sie sich nicht lesen, `null`. */
function* karteLesen(nummer, alle, status = null) {
  try {
    const karte = yield ["issue", "get", nummer];
    return { ...karte, id: nummer, status: status ?? (yield* spalteSuchen(nummer, alle)) };
  } catch {
    return null;
  }
}

/** Der Verbleib einer gelesenen Karte; jede weitere Stufe liest das Board. */
function* verbleibLesen(karte, alle) {
  const lauf = verbleibSchritte(karte);
  let stand = lauf.next();
  while (!stand.done) stand = lauf.next(yield* karteLesen(stand.value, alle));
  return stand.value;
}

/**
 * Die Karten derselben Ursache, die das Kit aufgeraeumt hat, die juengste zuerst: `ziel` ist die offene
 * Aufgabe, zu der eine von ihnen fuehrt (`{ id, status, … }`), sonst `null` und `frueher` die juengste von
 * ihnen. `kandidat(k)` waehlt aus der Liste der Spalte Done, `passt(karte)` prueft die gelesene Karte. Eine
 * Karte ohne den Kommentar des Aufraeumens zaehlt nicht. Laesst sich Done nicht lesen, gibt es keine: Im
 * Zweifel entsteht eine neue Karte.
 */
export function* aufgeraeumteSuchen({ alle = [], kandidat, passt = () => true }) {
  let erledigt;
  try {
    erledigt = (yield ["issue", "list", "--status", "done"]) ?? [];
  } catch {
    return { ziel: null, frueher: null };
  }
  let frueher = null;
  for (const { id } of erledigt.filter((k) => k?.status === "done" && kandidat(k)).sort((a, b) => Number(b.id) - Number(a.id))) {
    const karte = yield* karteLesen(nummerVon(id), alle, "done");
    const stand = karte !== null && passt(karte) ? yield* verbleibLesen(karte, alle) : null;
    if (stand === null) continue;
    if (stand.offen) return { ziel: stand.karte, frueher: null };
    frueher ??= karte.id;
  }
  return { ziel: null, frueher };
}

/**
 * Die Auswahl fuer `aufgeraeumteSuchen` zur Gruppe `g`. Mit `liste` zaehlt nur eine Karte aus ihr, gleich
 * welcher Art; ohne sie die Zeilen `Reparatur:` im Body. Nennt die Liste von Done keinen Body (GitHub),
 * waehlt der Titel vor, den das Kit dieser Ursache gibt, und der gelesene Body entscheidet.
 */
function auswahlVon(g, liste) {
  if (liste) {
    return {
      kandidat: (k) => ["reparatur", "wackler"].map((art) => liste.eintrag(k.id, art)).filter(Boolean)
        .some((e) => gehoertZurGruppe(g, e.ursache, plaeneDesEintrags(e), !Array.isArray(e.plaene))),
    };
  }
  const passt = (k) => ursachenAus(k.body).some((ursache) => gehoertZurGruppe(g, ursache, plaeneAus(k.body), true));
  const titel = [titelVon(g), wacklerTitel(g)];
  return { passt, kandidat: (k) => (typeof k.body === "string" ? passt(k) : titel.some((x) => String(k.title ?? "").endsWith(x))) };
}

// --- Die Karte zu einem Wackler (Issue #3138, Plan #3123, E13, E14) ---

/** Die Eintraege, die erst bei der Wiederholung gruen wurden: `gewackelt` an einem nicht roten Eintrag. */
const wacklerVon = (laufen) => laufen.filter((e) => e?.gewackelt && typeof e.cmd === "string" && e.ergebnis !== "rot");

/**
 * Die Gruppen der Wackler: je Kommando und roter Testdatei des Erstlaufs eine (E14), ohne Testdatei
 * eine mit dem Kommando allein; ohne Plan und Verursacher, denn am Stand ist nichts rot.
 */
function wacklerGruppen(eintraege) {
  const gruppen = new Map();
  for (const e of eintraege) {
    const dateien = testdateienDes(e.gewackelt, "");
    for (const datei of dateien.length > 0 ? dateien : [null]) {
      const ursache = ursacheVon(e.cmd, datei);
      if (!gruppen.has(ursache)) {
        gruppen.set(ursache, {
          ursache, cmd: e.cmd, plaene: [], plan: null, jePlan: false, wackler: true, beschreibung: null,
          funde: [], pakete: [], protokolle: [], hinweise: [],
        });
      }
      const g = gruppen.get(ursache);
      if (e.gewackelt.protokoll && !g.protokolle.includes(e.gewackelt.protokoll)) g.protokolle.push(e.gewackelt.protokoll);
    }
  }
  return [...gruppen.values()];
}

/** Der Titel der Karte zu einem Wackler: Kommando und Testdatei, gekuerzt. */
const wacklerTitel = (g) => kartentitelKuerzen(t("wacklerTitel", { was: g.ursache }));

/** Die Zeilen zur Ausgabe des ersten Laufs, je Ablage eine. */
const erstlaufZeilen = (g) => g.protokolle.map((pfad) => t("wacklerErstlauf", { pfad }));

/**
 * Der Body der Karte zu einem Wackler in den vier Abschnitten (Kriterium 9 des Fachplans #3091):
 * Die Ursache wird an jeder Stelle der Tests behoben, der Abschlussbericht nennt Suche und Fund.
 */
function wacklerBody(g, sprache) {
  const h = (sache) => `## ${ueberschriftName(sache, sprache)}`;
  const einzelheiten = [
    t("wacklerKontext", { cmd: g.cmd }),
    "",
    `${markerName("reparatur", sprache)} ${g.ursache}`,
    ...fruehereZeile(g, sprache),
    ...erstlaufZeilen(g),
  ].join("\n");
  return [
    meldungBauen({ kopf: h("kontext"), was: t("poWacklerWas"), handlungen: [t("poWartetHandlung")], einzelheiten, ziel: "board" }),
    "",
    h("aufgabe"),
    t("wacklerAufgabe", { ursache: g.ursache }),
    "",
    h("akzeptanzkriterium"),
    `- ${t("wacklerAkzeptanzUeberall")}`,
    `- ${t("wacklerAkzeptanzBericht")}`,
    "",
    h("abhaengigkeiten"),
    t("keine"),
    "",
  ].join("\n");
}

/** Der Kommentar an die offene Karte derselben Ursache, wenn der Wackler erneut auftritt. */
function wacklerKommentar(g, zurueck) {
  return [
    t("wacklerKommentarKopf"),
    "",
    t("wacklerKommentarEinleitung", { cmd: g.cmd }),
    ...(zurueck ? ["", t("kommentarZurueck")] : []),
    ...(g.protokolle.length > 0 ? ["", ...erstlaufZeilen(g)] : []),
  ].join("\n");
}

/** Die Handgriffe der Funde an der Umgebung, je Pruefung und Handgriff einmal. */
export function handgriffeVon(rot) {
  const handgriffe = [];
  for (const e of rot.filter((x) => x.art === "umgebung")) {
    const handgriff = e.handgriff ?? "";
    if (!handgriffe.some((h) => h.cmd === e.cmd && h.handgriff === handgriff)) handgriffe.push({ cmd: e.cmd, handgriff });
  }
  return handgriffe;
}

/**
 * Die Nummern der Karten in In review, als Funktion fuer `vorhandeneKarte`. Nur ein Tracker,
 * der in der Liste keine Spalte nennt, kostet dafuer einen zweiten Aufruf.
 */
export async function spalteInReview(board, karten) {
  const ohneSpalte = karten.some((k) => k.status === null || k.status === undefined);
  const liste = ohneSpalte ? (await board("issue", "list", "--status", "in_review")) ?? [] : [];
  const ids = new Set(liste.map((k) => String(k.id)));
  return () => ids;
}

/** Der Eintrag einer Karte im Ergebnis: Nummer, Pruefung, Ursache, Plaene und der Plan bei genau einem. */
const kurzVon = (id, g) => ({ id, cmd: g.cmd, ursache: g.ursache, plan: g.plan, plaene: g.plaene });

/**
 * Eine schon vorhandene Karte der Gruppe: Eine fremd geaenderte haelt an (Issue #2321), eine offene
 * bekommt den neuen Fund, eine aus In review dazu den Zug nach Backlog. `true`, wenn damit erledigt.
 */
async function vorhandeneBehandeln(board, vorhanden, g, ergebnis) {
  if (vorhanden.geaendert) {
    await geaenderteKarteAnhalten(board, vorhanden.karte, g.ursache);
    ergebnis.angehalten.push(kurzVon(vorhanden.id, g));
    return true;
  }
  if (!OFFEN.has(vorhanden.spalte) && vorhanden.spalte !== "in_review") return false;
  const zurueck = vorhanden.spalte === "in_review";
  await board("issue", "comment", vorhanden.id, "--text", g.wackler ? wacklerKommentar(g, zurueck) : kommentarText(g, zurueck));
  ergebnis.kommentiert.push({ ...kurzVon(vorhanden.id, g), ...(vorhanden.zielaufgabe ? { zielaufgabe: true } : {}) });
  if (zurueck) {
    await board("issue", "move", vorhanden.id, "backlog");
    ergebnis.zurueck.push(kurzVon(vorhanden.id, g));
  }
  return true;
}

/**
 * Der Fund der Gruppe an einer Karte, die es schon gibt, Rueckgabe `true`: an der vorhandenen derselben
 * Ursache, sonst an der offenen Zielaufgabe, zu der eine aufgeraeumte fuehrt (Issue #3746). Fuehrt sie zu
 * keiner, merkt sich die Gruppe die aufgeraeumte als `frueher`.
 */
async function amBoardBehandeln(board, karten, g, { imReview, liste, ergebnis }) {
  const vorhanden = vorhandeneKarte(karten, g, imReview, liste);
  if (vorhanden && await vorhandeneBehandeln(board, vorhanden, g, ergebnis)) return true;
  const { ziel, frueher } = await schritteAsync(aufgeraeumteSuchen({ alle: karten, ...auswahlVon(g, liste) }), board);
  g.frueher = frueher;
  return ziel !== null && vorhandeneBehandeln(board, { id: ziel.id, spalte: ziel.status, zielaufgabe: true }, g, ergebnis);
}

/**
 * Legt die Karte einer Gruppe am Board an: eine Reparaturkarte samt ihren Faellen, bei einem Wackler
 * die Karte der Art `wackler` (Issue #3138). Mit `liste` kommt sie mit dem Hash ihres Bodys vom Board
 * unter ihrer Art hinein. Rueckgabe `{ id, titel, body }`.
 */
async function karteAnlegen(board, g, { sprache, selbst, modell, liste }) {
  const titel = g.wackler ? wacklerTitel(g) : titelVon(g);
  if (!g.wackler) g.faelle = await faelleDerGruppe(board, g);
  const body = g.wackler ? wacklerBody(g, sprache) : kartenBody(g, sprache, selbst);
  // E4: Ein Vorfahr nur bei genau einem Plan; mehrere stehen allein im Body.
  const zusatz = [...(g.plaene.length === 1 ? ["--derived-from", g.plaene[0]] : []), "--author-model", modell];
  const id = String((await board("issue", "create", "--title", titel, "--body", body, "--art", "task", ...zusatz)).id);
  if (liste) liste.eintragen({ karte: id, art: g.wackler ? "wackler" : "reparatur", ursache: g.ursache, plaene: g.plaene, hash: bodyHash((await board("issue", "get", id))?.body) });
  return { id, titel, body };
}

/**
 * Legt aus der Zusammenfassung `summe` die Reparaturkarten an oder kommentiert die vorhandenen.
 * Rueckgabe `{ angelegt, kommentiert, zurueck, angehalten, handgriffe, wackler }`; `angelegt` je Karte
 * `{ id, titel, cmd, ursache, plan, plaene }`, `kommentiert`, `zurueck` und `angehalten` je Karte
 * `{ id, cmd, ursache, plan, plaene }` (`plan` nur bei genau einem Plan, sonst `null`); `zielaufgabe: true`
 * sagt, dass der Kommentar an die Aufgabe ging, zu der eine aufgeraeumte Karte fuehrt (Issue #3746),
 * `handgriffe` je Fund an der Umgebung `{ cmd, handgriff }`. Ein Fehler des Boards wirft. `selbst`
 * sagt, ob das Kit die neuen Karten ohne GO umsetzt, wie nach einer Vorbereitung; das sagt der Teil
 * fuer den PO. `liste` (`{ eintrag, eintragen }`, Issue #2321) setzt der Runner: Dann zaehlen nur
 * Karten aus der Liste, und jede neue kommt mit dem Hash ihres Bodys vom Board hinein. `jePlan`
 * gruppiert je Pruefung und Plan (A10, die Integrationslaeufe); ohne Angabe gilt es fuer eine
 * Zusammenfassung von `checks.mjs run --integration` (Feld `integration`). `wackler` traegt dieselben
 * Listen fuer die Karten zu Eintraegen, die erst bei der Wiederholung gruen wurden (Issue #3138); das
 * Feld fehlt ohne einen solchen Eintrag.
 */
export async function reparaturKarten(summe, { board = boardAufruf(process.cwd()), env = process.env, autor = null, sprache = prozessSprache(), selbst = false, liste = null, jePlan = null } = {}) {
  const laufen = Array.isArray(summe?.laufen) ? summe.laufen : [];
  const verursacher = Array.isArray(summe?.verursacher) ? summe.verursacher : [];
  const rot = laufen.filter((e) => e?.ergebnis === "rot" && typeof e.cmd === "string");
  const wackler = wacklerVon(laufen);
  // Die Karten der Wackler stehen getrennt (Issue #3138): Der Runner setzt `angelegt` und
  // `kommentiert` als Reparaturen um, eine Karte zu einem Wackler wartet auf das GO des Menschen.
  const ergebnis = {
    angelegt: [], kommentiert: [], zurueck: [], ...(liste ? { angehalten: [] } : {}), handgriffe: handgriffeVon(rot),
    ...(wackler.length > 0 ? { wackler: { angelegt: [], kommentiert: [], zurueck: [], ...(liste ? { angehalten: [] } : {}) } } : {}),
  };
  const projekt = rot.filter((e) => e.art !== "umgebung");
  if (projekt.length === 0 && wackler.length === 0) return ergebnis;

  const plaene = new Map();
  const planVon = async (id) => {
    if (!plaene.has(id)) {
      let plan = null;
      try {
        plan = planAus((await board("issue", "get", id))?.body);
      } catch {
        // Ein Paket, das sich nicht lesen laesst, zaehlt als Paket ohne Plan.
      }
      plaene.set(id, plan);
    }
    return plaene.get(id);
  };
  const gruppen = [
    ...await gruppenBilden(projekt, verursacher, planVon, { jePlan: jePlan ?? Boolean(summe?.integration) }),
    ...wacklerGruppen(wackler),
  ];
  const karten = (await board("issue", "list")) ?? [];
  const imReview = await spalteInReview(board, karten);
  const modell = autorModell(env, autor);

  for (const g of gruppen) {
    const ziel = g.wackler ? ergebnis.wackler : ergebnis;
    if (await amBoardBehandeln(board, karten, g, { imReview, liste, ergebnis: ziel })) continue;  // eslint-disable-line no-await-in-loop -- NOSONAR S9382: Kommentar vor dem Zug, Board-Schreibzugriffe in fester Reihenfolge
    const { titel, ...neu } = await karteAnlegen(board, g, { sprache, selbst, modell, liste });  // eslint-disable-line no-await-in-loop -- NOSONAR S9382: die naechste Gruppe prueft die eben angelegte Karte als vorhanden
    karten.push({ ...neu, status: "backlog", neu: true });
    ziel.angelegt.push({ titel, ...kurzVon(neu.id, g) });
  }
  return ergebnis;
}

/**
 * Die Zusammenfassung aus dem Build-Dienst (Issue #2094, A5): `laufen` sind die Eintraege, die
 * `host.getFunde` aus dem Protokoll jedes roten Laufs liest, je Pruefung und Wortlaut einmal;
 * `verursacher` folgt aus ihren Paketen und Hinweisen. Ein roter Job, dessen Protokoll keine
 * Kit-Zeile traegt, wird ein Fund an der Umgebung. Laeuft der Dienst noch, bricht sie ab.
 */
export async function summeAusBuildDienst(sha, host) {
  const ci = await host.getCiStatus(sha);
  if (ci?.status === "laeuft") throw new BoardError(t("ciLaeuft", { sha }));
  const roteJobs = (Array.isArray(ci?.jobs) ? ci.jobs : []).filter((j) => j?.ergebnis === "rot");
  const laufen = [];
  const gelesen = new Map();
  for (const job of roteJobs) {
    if (!gelesen.has(job.id)) gelesen.set(job.id, job.id === null || job.id === undefined ? [] : await host.getFunde(job.id, ci.adresse ?? null));  // eslint-disable-line no-await-in-loop -- NOSONAR S9382: gh und glab lesen das Protokoll synchron, parallel gewinnt nichts
    const funde = gelesen.get(job.id);
    if (funde.length === 0) {
      const handgriff = t("handgriffOhneZeile", { job: job.name, adresse: ci.adresse ?? t("keineAdresse") });
      laufen.push({ cmd: job.name, ergebnis: "rot", fund: handgriff, art: "umgebung", handgriff });
    }
    for (const e of funde) if (!laufen.some((l) => l.cmd === e.cmd && l.fund === e.fund)) laufen.push(e);
  }
  const verursacher = laufen.map((e) => (typeof e.hinweis === "string"
    ? { cmd: e.cmd, hinweis: e.hinweis }
    : { cmd: e.cmd, karten: (e.pakete ?? []).map((karte) => ({ karte, shas: [] })) }));
  return { laufen, verursacher };
}

/** Die Zusammenfassung aus der Datei `--summary`. */
function summeAusDatei(datei) {
  try {
    return JSON.parse(readFileSync(datei, "utf-8"));
  } catch (e) {
    throw new BoardError(t("summaryUnlesbar", { datei, grund: e.code || e.message }));
  }
}

/**
 * `issue repair --summary <datei> | --ci <sha> [--author-model <modell>]`: die Zusammenfassung
 * lesen oder aus dem Build-Dienst holen, Karten anlegen. `--ci` braucht `abhaengigkeiten.host`.
 */
export async function issueRepair(args, abhaengigkeiten = {}) {
  const { host, ...rest } = abhaengigkeiten;
  const summary = typeof args.summary === "string" && args.summary !== "";
  const ci = typeof args.ci === "string" && args.ci !== "";
  if (args.summary !== undefined && args.ci !== undefined) throw new BoardError(t("summaryUndCi"));
  if (!summary && !ci) throw new BoardError(t("summaryFehlt"));
  const summe = ci ? await summeAusBuildDienst(args.ci, host) : summeAusDatei(args.summary);
  const autor = typeof args["author-model"] === "string" ? args["author-model"] : null;
  return reparaturKarten(summe, { autor, ...rest });
}
