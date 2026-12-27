// SPDX-License-Identifier: MIT
/**
 * board/konsolidierung.mjs — das Aufraeumen des Backlogs, `board.mjs consolidate prepare`,
 * `consolidate read` und `consolidate apply` (Issue #3741 bis #3744, #3762, Plan #3737; Regel `R-consolidate`).
 *
 * `read` liest fuer das Urteil des Skills die Dateien einer Karte am Stand des Plans (Issue #3762): Commit
 * und Pfade kommen aus Plan oder Karte, nie aus der Befehlszeile, und git laeuft ohne Shell. So setzt die
 * Sitzung keinen Pfad aus fremdem Text in einen Shell-Befehl ein.
 *
 * `prepare` liest die Aufgaben (`[Task]`) im Backlog, misst ihre Stellen am veroeffentlichten Stand
 * und legt je Aufgabe fest, was mit ihr geschehen darf: den Schutz mit Grund und die erlaubten Wege.
 * Dazu nennt es, welche Karte eine Aufgabe abdecken koennte und welche Aufgaben sich zusammenfuehren
 * liessen. Es bewegt nichts, ausser es fuehrt zuerst ein abgebrochenes Aufraeumen zu Ende. Der Schutz liegt hier und nicht im Skill, damit er nicht davon
 * abhaengt, dass eine Sitzung den Text befolgt.
 *
 * `apply` nimmt die Urteile des Skills als Vorschlag, liest die Tafel neu, prueft jedes Urteil selbst
 * nach und zieht allein das Belegte nach Done: erst der Kommentar, dann der Zug, je Schritt ein
 * Eintrag in `.claude/konsolidierung.json` davor und danach. Im Zweifel bleibt die Aufgabe liegen.
 * Gleichartige Aufgaben fuehrt es zu genau einer neuen zusammen, die nicht freigegeben ist und jede
 * Beanstandung, jeden Schutz und jede Voraussetzung weitertraegt.
 *
 * Jeder begonnene Fall steht als Eintrag in der Datei, bis er abgeschlossen ist. Bricht das Aufraeumen ab, fuehrt
 * ihn der naechste Aufruf zu Ende, mit denselben Schritten: Jeder erkennt an der Tafel, was schon
 * geschehen ist. Ohne die Datei zeigen es der Kommentar der Aufgabe und ihr Verlauf.
 *
 * Alles oder nichts beim Lesen: Laesst sich der Stand nicht holen oder die Tafel an einer Stelle nicht lesen,
 * entsteht kein Plan. Ein fehlendes Label oder ein fehlender Kommentar naehme sonst einen Schutz weg.
 *
 * Ein Teil von kit/board.mjs. Er importiert nie aus dem Einstieg und keinen Pro-Teil; die Tafel
 * reicht der Einstieg herein.
 *
 * QUELLE DER WAHRHEIT: Diese Datei wird im Kit-Repo (claude-workflow-kit) gepflegt.
 * Aenderungen ausschliesslich hier vornehmen, danach `node tools/sync-blobs.mjs`.
 */

import { createHash, randomUUID } from "node:crypto";
import { linkSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, posix } from "node:path";

import { LabelFehltError } from "./adapter.mjs";
import { hauptkopieVonWorktree, pidAusInhalt, prozessLaeuft } from "./arbeitskopie.mjs";
import { BoardError, VALID_STATUSES } from "./grundlagen.mjs";
import { abhaengigkeitenLesen, abhaengigkeitenMitHerkunft, abschnittsTitel, auftragAlleKarten, fenceLauf, herkunftNummern, karteAnlegen, karteUnbekannt, normalisiereZeilenenden, zerlegeAbschnitte } from "./dokumente.mjs";
import { ausgabe, wirksameEinstellungen } from "./ausgabe.mjs";
import { schwaerzen } from "./geheimnisse.mjs";
import { berechtigtBelegt, nichtVomKit, nurVomKit, vonKiBelegt } from "./herkunft.mjs";
import { PAUSEN, mitWiederholung, warten } from "./kartenfolge.mjs";
import { BELEGT, behobenMessen, dateiAmStand, entfallenMessen, passageMessen, pruefungMessen, standHolen, standKennung, standMessen, stellenLesen } from "./konsolidierung-messung.mjs";
import { WEGE, WEG_TEXT, grundLesen, nummerVon } from "./konsolidierung-verbleib.mjs";
import { erkenneLabel, erkenneMarker, erkennePraefix, labelName, leseMarker, markerName, markerWerte, praefix, prozessSprache, text, ueberschriftName, ueberschriftZeile } from "./namen.mjs";
import { kartentitelKuerzen } from "./reparatur.mjs";
import { befundTitel, imCodeblock, reviewTitel, umfangUndStufe } from "./sicherheit.mjs";
import { pruefeForm } from "./testhinweise.mjs";

// Die Texte an den Menschen liegen unter kit/texte/board-konsolidierung.mjs.
import { TEXTE } from "../texte/board-konsolidierung.mjs";

export { TEXTE, WEGE };

const t = (schluessel, werte) => text(TEXTE, schluessel, werte);

/** Die Unterbefehle der Achse `consolidate`. */
export const CONSOLIDATE_BEFEHLE = Object.freeze(["prepare", "read", "apply", "answers"]);

/** Die Arten von Schutz. */
export const SCHUTZ = Object.freeze({
  sicherheit: "sicherheit", frage: "offene Frage", zurueckgeholt: "zurückgeholt", voraussetzung: "Voraussetzung", reparatur: "Reparatur",
});

const NUR_ZUSAMMENFUEHREN = Object.freeze([WEGE.zusammenfuehren]);
const NUR_GEMESSEN = Object.freeze([WEGE.behoben, WEGE.entfallen]);

/** Was jede Art von Schutz noch erlaubt; bei mehreren gilt, was alle erlauben. */
const ERLAUBT = Object.freeze({
  [SCHUTZ.sicherheit]: NUR_ZUSAMMENFUEHREN,
  [SCHUTZ.frage]: NUR_ZUSAMMENFUEHREN,
  [SCHUTZ.zurueckgeholt]: Object.freeze([]),
  [SCHUTZ.voraussetzung]: NUR_GEMESSEN,
  [SCHUTZ.reparatur]: NUR_GEMESSEN,
});

// ============================================================
// Karten lesen
// ============================================================

/** Vergleicht nach Zeichenwert: Die Folge haengt nicht an der Locale des Rechners. */
const nachText = (a, b) => (a < b ? -1 : Number(a > b));

/**
 * Der Fingerabdruck einer Aufgabe aus Spalte, Titel, Text und Kennzeichen. An ihm erkennt ein
 * spaeterer Schritt, dass sich die Aufgabe seit `prepare` geaendert hat (E11).
 */
export function fingerabdruck({ spalte, titel, text: inhalt, labels }) {
  return createHash("sha256").update(JSON.stringify([spalte, titel, inhalt, labels.toSorted(nachText)]), "utf-8").digest("hex");
}

/**
 * Eine Karte mit Text, Labels und Kommentaren, einzeln und streng gelesen: Die Spaltenlisten liefern
 * bei GitHub Labels nur nach Moeglichkeit, und `getIssue` verschweigt bei GitLab einen Fehler der
 * Kommentare. Kennt die Tafel die Nummer nicht, auch nicht mehr, `null`. `vomKit` traegt ein Kommentar,
 * den das Board dem Kit zuschreibt (`vonKi: true`, Issue #3761); kommentieren darf jeder am Board;
 * `vomBerechtigten` einer mit dem Nachweis eines berechtigten Menschen (Issue #3945).
 */
export async function karteLesen(tafel, id) {
  let roh;
  let kommentare;
  try {
    roh = await tafel.getIssue(id);
    // Kommentar-Herkunft: weitergereicht
    kommentare = await tafel.kommentareStreng(id);
  } catch (e) {
    if (karteUnbekannt(e)) return null;
    throw e;
  }
  return {
    nummer: nummerVon(id), titel: roh.title ?? "", text: roh.body ?? "", spalte: roh.status ?? null, labels: roh.labels ?? [],
    kommentare: kommentare.map((k) => ({ kennung: k.id, zeit: k.createdAt, text: k.body, vomKit: vonKiBelegt(k), herkunft: typeof k.vonKi === "boolean", vomBerechtigten: berechtigtBelegt(k) })),
  };
}

/** Der Nachweis der Herkunft an einem Kommentar aus `karteLesen`. */
const gelesenVomKit = (kommentar) => kommentar.vomKit;

const traegt = (karte, sache) => karte.labels.some((l) => erkenneLabel(l) === sache);
const hatKommentar = (karte, sache) => karte.kommentare.some((k) => erkenneMarker(k.text) === sache);

/** Die Verlaeufe je Nummer; ohne Sammelform der Tafel leer (GitHub, GitLab). */
export async function verlaeufeLesen(tafel, nummern) {
  if (typeof tafel.listActivityMany !== "function" || nummern.length === 0) return {};
  const verlaeufe = await tafel.listActivityMany(nummern);
  for (const n of nummern) if (!Array.isArray(verlaeufe[n])) throw new BoardError(verlaeufe[n]?.fehler ?? t("verlaufFehlt", { nummer: n }));
  return verlaeufe;
}

/** Der Abdruck von Titel und Text allein: Eine abdeckende Aufgabe darf seit `prepare` weitergewandert sein. */
const inhaltAbdruck = (karte) => fingerabdruck({ ...karte, spalte: null, labels: [] });

/** `karteLesen` samt Spalte: Nennt die Karte selbst keine (GitHub), kommt sie aus den Spaltenlisten. */
export async function karteMitSpalte(tafel, id) {
  // Kommentar-Herkunft: weitergereicht
  const karte = await karteLesen(tafel, id);
  if (karte?.spalte !== null) return karte;
  for (const spalte of VALID_STATUSES) {
    const liste = await tafel.listIssues(spalte); // eslint-disable-line no-await-in-loop -- NOSONAR S9382: eine Aufgabe steht meist schon in der ersten Liste
    if (liste.some((k) => k.status === spalte && nummerVon(k.id) === karte.nummer)) return { ...karte, spalte };
  }
  return karte;
}

// ============================================================
// Schutz
// ============================================================

// Die Titelanfaenge der Sicherheitsfunde: aus der Sicherheitspruefung und aus dem Code-Review.
const SICHERHEIT_ANFANG = befundTitel({ angriffsklasse: "|" }).split("|")[0];
const SICHERHEIT_TITEL = [SICHERHEIT_ANFANG, reviewTitel({ kennung: "sicherheit in " })].map((s) => s.toLowerCase());
const ohnePraefix = (titel) => titel.replace(/^\s*\[[^\]]*\]\s*/, "");

/** Ob das Kit die Karte selbst als Sicherheitsaufgabe erkennt (E8); ein Urteil des Skills kann es nur hinzufuegen. */
const istSicherheit = (karte) => traegt(karte, "securityFinding")
  || SICHERHEIT_TITEL.some((anfang) => ohnePraefix(karte.titel).toLowerCase().startsWith(anfang));

const aufgeraeumtWeil = (karte) => (hatKommentar(karte, "aufgeraeumt") ? t("zurueckKommentar") : null);

/**
 * Der Grund, aus dem eine Aufgabe als zurueckgeholt gilt (E9), sonst `null`. Sie liegt im Backlog,
 * also kam sie nach einem Zug nach Done zurueck. Einen Verlauf fuehrt die Tafel, wenn seine Eintraege
 * `columnKey` tragen (kanban-kit); der Verlauf der lokalen Karten kennt keine Zuege. Ohne ihn urteilt
 * `ohneVerlauf`: bei einer Aufgabe der Kommentar `## Aufgeräumt`, der Menschenteil reicht seine Pruefung herein.
 */
export function zurueckgeholtWeil(karte, verlauf = [], ohneVerlauf = aufgeraeumtWeil) {
  if (!verlauf.some((e) => e !== null && typeof e === "object" && "columnKey" in e)) {
    return ohneVerlauf(karte);
  }
  const zuege = verlauf.filter((e) => e?.type === "MOVED");
  if (zuege.some((e) => String(e.columnKey).toLowerCase() === "done")) return t("zurueckVerlauf");
  return zuege.some((e) => typeof e.columnKey !== "string") ? t("zurueckUnklar") : null;
}

/** Je Nummer die anderen offenen Karten, die in `## Abhaengigkeiten` auf sie warten. */
export function wartendeKarten(alle) {
  const jeNummer = new Map();
  for (const k of alle.filter((e) => e.spalte !== null && e.spalte !== "done")) {
    for (const n of abhaengigkeitenLesen(k.body).map(String)) {
      if (n !== k.id) jeNummer.set(n, [...(jeNummer.get(n) ?? []), k.id]);
    }
  }
  return jeNummer;
}

/** Der Schutz einer Aufgabe, je Art mit Grund. */
function schutzVon(karte, { verlauf, wartende }) {
  const zurueck = zurueckgeholtWeil(karte, verlauf);
  const faelle = [
    [SCHUTZ.sicherheit, istSicherheit(karte) && t("grundSicherheit")],
    [SCHUTZ.frage, (traegt(karte, "klaeren") || traegt(karte, "geschuetzt")) && t("grundFrage")],
    [SCHUTZ.zurueckgeholt, zurueck],
    [SCHUTZ.voraussetzung, wartende.length > 0 && t("grundVoraussetzung", { karten: wartende.map((n) => `#${n}`).join(", ") })],
    [SCHUTZ.reparatur, traegt(karte, "repair") && t("grundReparatur")],
  ];
  return faelle.filter(([, grund]) => grund).map(([art, grund]) => ({ art, grund }));
}

const wegeNach = (schutz) => Object.values(WEGE).filter((weg) => schutz.every(({ art }) => ERLAUBT[art].includes(weg)));

// ============================================================
// Anforderung aufgegeben (E5)
// ============================================================

/** Die Zeilen eines Texts ausserhalb von Codebloecken. */
function freieZeilen(inhalt) {
  const zeilen = inhalt.split(/\r\n|\r|\n/);
  const imCode = imCodeblock(zeilen);
  return zeilen.filter((_, i) => !imCode[i]);
}

/** Die Nummern einer Herkunftszeile ausserhalb von Codebloecken. */
const verweise = (inhalt, feld) => [...new Set(herkunftNummern(freieZeilen(inhalt).join("\n"), feld))];

/** Je Herkunftszeile die Art der Karte, auf die sie zeigen muss: die fachliche Quelle eine Anforderung. */
const QUELLE_ART = Object.freeze({ "Fachliche Quelle": "fachlich", Plan: "plan" });

/**
 * Ob die Karte als aufgegeben gilt (Issue #3761): Sie hat die Art ihrer Zeile, liegt in Done, und ihr
 * Text traegt am Zeilenanfang ausserhalb von Codebloecken eine Zeile `Abgewiesen:`. Beides schreibt nur,
 * wer die Karte bearbeiten darf; ein Kommentar genuegt nicht, kommentieren darf jeder am Board.
 */
const istAufgegeben = (karte, art) => karte !== null && karte.spalte === "done" && erkennePraefix(karte.titel) === art
  && freieWerte(karte.text, "abgewiesen").length > 0;

/**
 * Liefert `aufgegeben(aufgabe)`: die Nummer der aufgegebenen fachlichen Anforderung hinter der Aufgabe,
 * sonst `null`. `Fachliche Quelle:` zeigt direkt auf sie. Ueber `Plan:` zaehlt die `Fachliche Quelle:`
 * des Plans, ein abgewiesener Plan ersetzt ihre Abweisung nicht (Issue #3766); nur ein Plan ohne
 * fachliche Quelle ist seine eigene Wurzel und zaehlt mit seiner eigenen Abweisung. Nennt eine Zeile
 * mehrere Karten, muessen alle aufgegeben sein. Jede Karte wird einmal gelesen; eine, die die Tafel
 * nicht kennt, etwa eine archivierte, gilt nicht als aufgegeben.
 */
function aufgegebenLesen(tafel) {
  const gelesen = new Map();
  const lesen = async (nummer) => {
    // Kommentar-Herkunft: egal -- gelesen werden nur Titel, Text und Spalte, die Kommentare wertet niemand aus
    if (!gelesen.has(nummer)) gelesen.set(nummer, await karteMitSpalte(tafel, nummer));
    return gelesen.get(nummer);
  };
  /** Die Nummer, die fuer alle `nummern` steht, wenn jede nach `pruefen` aufgegeben ist, sonst `null`. */
  const alleAufgegeben = async (nummern, pruefen) => {
    if (nummern.length === 0) return null;
    let stellvertreter = null;
    for (const n of nummern) {
      const nummer = await pruefen(n); // eslint-disable-line no-await-in-loop -- NOSONAR S9382: hoechstens eine Handvoll, die Tafel drosselt
      if (nummer === null) return null;
      stellvertreter ??= nummer;
    }
    return stellvertreter;
  };
  const anforderung = async (n) => (istAufgegeben(await lesen(n), QUELLE_ART["Fachliche Quelle"]) ? n : null);
  const plan = async (n) => {
    const karte = await lesen(n);
    if (karte === null || erkennePraefix(karte.titel) !== QUELLE_ART.Plan) return null;
    const quellen = verweise(karte.text, "Fachliche Quelle");
    if (quellen.length > 0) return alleAufgegeben(quellen, anforderung);
    return istAufgegeben(karte, QUELLE_ART.Plan) ? n : null;
  };
  return async (aufgabe) => (await alleAufgegeben(verweise(aufgabe.text, "Fachliche Quelle"), anforderung))
    ?? alleAufgegeben(verweise(aufgabe.text, "Plan"), plan);
}

// ============================================================
// Messen
// ============================================================

/**
 * „Schon behoben“ ueber das Pruefkommando der Aufgabe (E3). Belegen koennen es nur ihr Text und die Kommentare,
 * die nachweislich vom Kit stammen (Issue #3946). Jeder andere kann den Beleg nur verhindern: Kennzeichnet die Tafel
 * keine Herkunft, kann er vom Kit sein und eine weitere rote Ursache, einen juengeren roten Stand oder einen Wackler
 * nennen. Er wird einzeln gemessen, damit ein offener Codeblock darin keinen anderen verdeckt.
 */
function pruefungVon(aufgabe, { repoRoot, commit }) {
  const belegt = [aufgabe.text, ...nurVomKit(aufgabe.kommentare, gelesenVomKit).map((k) => k.text)];
  const messen = (texte) => pruefungMessen({ repoRoot, commit, karte: { id: aufgabe.nummer, titel: aufgabe.titel, text: texte.join("\n\n") } });
  const pruefung = messen(belegt);
  if (pruefung.ergebnis !== BELEGT) return pruefung;
  for (const { text: fremd } of nichtVomKit(aufgabe.kommentare, gelesenVomKit)) {
    const damit = messen([...belegt, fremd]);
    if (damit.ergebnis !== BELEGT) return damit;
  }
  return pruefung;
}

/** „Gegenstand entfallen“: die aufgegebene Anforderung (E5), sonst die fehlende Stelle (E4). */
const entfallenVon = ({ stellen, aufgegeben }, { repoRoot, commit }) => (aufgegeben === null
  ? entfallenMessen({ repoRoot, commit, stellen })
  : { ergebnis: BELEGT, beleg: t("aufgegeben", { nummer: aufgegeben }) });

/**
 * Die Messungen einer Aufgabe am veroeffentlichten Stand. „Schon behoben“ bleibt hier stets offen,
 * denn die heutige Passage nennt erst der Skill; der Grund sagt, ob nur sie noch fehlt. Ist keiner
 * der beiden gemessenen Wege erlaubt, entfallen ihre Messungen (`null`).
 */
function messungenVon(aufgabe, { repoRoot, commit }) {
  const { stellen, wege } = aufgabe;
  const passagen = stellen.dateien.flatMap(({ datei, passagen: zitate }) =>
    zitate.map((passage) => ({ datei, passage, ...passageMessen({ repoRoot, commit, datei, passage }) })));
  if (!wege.includes(WEGE.behoben)) return { passagen, behoben: null, pruefung: null, entfallen: null };
  return {
    passagen,
    behoben: behobenMessen({ repoRoot, commit, stellen, heutige: [] }),
    pruefung: pruefungVon(aufgabe, { repoRoot, commit }),
    entfallen: entfallenVon(aufgabe, { repoRoot, commit }),
  };
}

// ============================================================
// Kandidaten (E6, E13)
// ============================================================

/** Die Plaene einer Karte als Schluessel; gleich ist er auch, wenn beide keinen nennen. */
const planSchluessel = (inhalt) => [...new Set(herkunftNummern(inhalt, "Plan"))].sort((a, b) => Number(a) - Number(b)).join(",");

/** Die erste Stelle, an der beide dieselbe Datei und dieselbe Passage oder Zeile nennen, sonst `null`. */
function gemeinsameStelle(eine, andere) {
  for (const { datei, zeile, passagen } of eine.dateien) {
    for (const s of andere.dateien.filter((e) => e.datei === datei)) {
      const passage = passagen.find((p) => s.passagen.includes(p)) ?? null;
      if (passage !== null || (zeile !== null && zeile === s.zeile)) return { datei, zeile, passage };
    }
  }
  return null;
}

/**
 * Welche Karte eine Aufgabe abdecken koennte: eine Aufgabe in irgendeiner Spalte mit derselben Datei
 * und derselben Passage oder Zeile und denselben Plaenen. Nie eine Sicherheitsaufgabe und nie eine,
 * die selbst aussortiert wurde. Ob beide dasselbe beanstanden, urteilt der Skill.
 */
async function abdeckungSuchen(tafel, aufgaben, alle, wurzel) {
  const offen = aufgaben.filter((a) => a.wege.includes(WEGE.abgedeckt) && a.stellen.dateien.length > 0);
  const dateien = [...new Set(offen.flatMap((a) => a.stellen.dateien.map((s) => s.datei)))];
  const karten = alle
    .filter((k) => k.spalte !== null && ["task", null].includes(erkennePraefix(k.titel)) && dateien.some((d) => k.body.includes(d)))
    .map((k) => ({ ...k, stellen: stellenLesen(k.body, { wurzeln: [wurzel] }), plan: planSchluessel(k.body) }));
  const gelesen = new Map(aufgaben.map((a) => [a.nummer, a]));
  const treffer = [];
  for (const a of offen) {
    const plan = planSchluessel(a.text);
    for (const k of karten.filter((e) => e.id !== a.nummer && e.plan === plan)) {
      const stelle = gemeinsameStelle(a.stellen, k.stellen);
      if (stelle === null) continue;
      // Kommentar-Herkunft: egal -- ein fremdes `## Aufgeräumt` nimmt nur eine abdeckende Aufgabe aus der Auswahl, die Aufgabe bleibt liegen
      if (!gelesen.has(k.id)) gelesen.set(k.id, await karteLesen(tafel, k.id)); // eslint-disable-line no-await-in-loop -- NOSONAR S9382: nur die wenigen Treffer, jede Karte einmal
      const voll = gelesen.get(k.id);
      if (voll === null || istSicherheit(voll) || (k.spalte === "done" && hatKommentar(voll, "aufgeraeumt"))) continue;
      treffer.push({ nummer: a.nummer, durch: k.id, titel: k.titel, spalte: k.spalte, stelle, abdruck: inhaltAbdruck(voll) });
    }
  }
  return treffer;
}

/**
 * Der Rahmen, in dem der Skill Gruppen bilden darf: die Aufgaben, die sich zusammenfuehren lassen,
 * getrennt nach Plaenen (E13) und nach Sicherheit (E8). Die gemeinsame Ursache benennt der Skill;
 * gleiche Art oder Datei ist keine (E7).
 */
function gruppenBilden(aufgaben) {
  const gruppen = new Map();
  for (const a of aufgaben.filter((e) => e.wege.includes(WEGE.zusammenfuehren))) {
    const plan = planSchluessel(a.text);
    const schluessel = `${a.sicherheit}|${plan}`;
    if (!gruppen.has(schluessel)) gruppen.set(schluessel, { plan: plan === "" ? [] : plan.split(","), sicherheit: a.sicherheit, nummern: [] });
    gruppen.get(schluessel).nummern.push(a.nummer);
  }
  return [...gruppen.values()].filter((g) => g.nummern.length > 1);
}

/** Die Werte eines Markers am Zeilenanfang ausserhalb von Codebloecken; ein Zitat zaehlt nicht. */
const freieWerte = (inhalt, sache) => markerWerte(freieZeilen(inhalt).join("\n"), sache, { eingerueckt: false });
/** Die Ursprungsaufgaben einer zusammengefuehrten Aufgabe aus ihren Zeilen `Zusammengeführt aus:`; sonst leer. */
const ursprungsNummern = (inhalt) => [...new Set(freieWerte(inhalt, "zusammengefuehrtAus").flatMap((rest) => [...rest.matchAll(/#(\d+)/g)].map((m) => nummerVon(m[1]))))];
const ursacheLesen = (inhalt) => freieWerte(inhalt, "gemeinsameUrsache")[0]?.trim() ?? null;
const istOffen = ({ spalte }) => spalte !== null && spalte !== "done";

// ============================================================
// consolidate prepare
// ============================================================

/**
 * Die Karte ohne die Kommentare `## Aufgeräumt`, deren Zug nach Done nachweislich nie geschah (Issue #3781):
 * `unvollendet` sind die Eintraege der lokalen Datei. Ohne Verlauf der Tafel hiesse die Aufgabe sonst
 * zurueckgeholt und wuerde nie mehr neu gemessen.
 */
function ohneUnvollendete(karte, unvollendet) {
  const eigene = unvollendet.filter((u) => nummerVon(u.karte) === karte.nummer).map((u) => glatt(u.kommentar).trim());
  if (eigene.length === 0) return karte;
  return { ...karte, kommentare: karte.kommentare.filter((k) => !eigene.includes(glatt(k.text).trim())) };
}

/** Liest die Tafel: die Aufgaben mit Schutz, Wegen und Stellen, dazu die Kandidaten. Jeder Fehler wirft. */
async function tafelLesen(tafel, wurzel, unvollendet = []) {
  const alle = (await auftragAlleKarten(tafel, new Map())).sort((a, b) => Number(a.id) - Number(b.id));
  const karten = [];
  for (const k of alle.filter((e) => e.spalte === "backlog" && erkennePraefix(e.titel) === "task")) {
    // Kommentar-Herkunft: geprueft in pruefungVon -- als Beleg zaehlen dort nur Kommentare mit vomKit; ein fremdes `## Aufgeräumt` laesst die Aufgabe nur liegen
    const voll = await karteLesen(tafel, k.id); // eslint-disable-line no-await-in-loop -- NOSONAR S9382: nacheinander, die Tafel drosselt
    // Seit der Liste weggezogen oder geloescht: keine Aufgabe im Backlog mehr. GitHub nennt hier keine Spalte.
    if (voll !== null && [null, "backlog"].includes(voll.spalte)) karten.push(ohneUnvollendete({ ...voll, spalte: "backlog" }, unvollendet));
  }
  const verlaeufe = await verlaeufeLesen(tafel, karten.map((k) => k.nummer));
  const wartend = wartendeKarten(alle);
  const aufgegeben = aufgegebenLesen(tafel);
  const aufgaben = [];
  for (const k of karten) {
    const schutz = schutzVon(k, { verlauf: verlaeufe[k.nummer], wartende: wartend.get(k.nummer) ?? [] });
    aufgaben.push({
      ...k, fingerabdruck: fingerabdruck(k), sicherheit: istSicherheit(k), schutz, wege: wegeNach(schutz),
      stellen: stellenLesen(k.text, { wurzeln: [wurzel] }),
      aufgegeben: await aufgegeben(k), // eslint-disable-line no-await-in-loop -- NOSONAR S9382: jede Anforderung wird einmal gelesen
    });
  }
  return {
    verlaeufe, aufgaben, abdeckung: await abdeckungSuchen(tafel, aufgaben, alle, wurzel), gruppen: gruppenBilden(aufgaben),
    // Damit der Skill eine Ursache, die schon eine offene Aufgabe traegt, gleich benennt.
    zusammengefuehrt: alle.filter((k) => istOffen(k) && ursprungsNummern(k.body).length > 0)
      .map((k) => ({ nummer: k.id, titel: k.titel, spalte: k.spalte, ursache: ursacheLesen(k.body), aus: ursprungsNummern(k.body) })),
  };
}

/** Was ein abgebrochenes Aufraeumen nachholte, in einem Satz; ohne Nachgeholtes `null`. */
function nachgeholtSatz({ bewegt, neu }) {
  const was = [...bewegt, ...neu].map((e) => `#${e.nummer} ${e.titel}`).join(", ");
  return was === "" ? null : t("keinPlanNachgeholt", { was });
}

/**
 * Der Plan des Aufraeumens: `{ stand, aufgaben, abdeckung, gruppen, zusammengefuehrt }` und die Zahl des
 * Nachgeholten. Zuerst der Stand, ohne ihn bleibt die Tafel ungelesen; dann fuehrt es zu Ende, was
 * offen ist, und liest erst danach das Backlog. Ohne Offenes nimmt es weder Sperre noch Datei in die Hand.
 */
async function vorbereiten({ wurzel, mainBranch, tracker, takt }) {
  const stand = await standHolen({ repoRoot: wurzel, mainBranch });
  if (stand.grund !== undefined) throw new BoardError(t("keinPlan", { grund: stand.grund }));
  const haupt = hauptkopieVonWorktree(wurzel) ?? wurzel;
  const geschehen = { bewegt: [], neu: [] };
  try {
    const tafel = tracker();
    const nachholen = (faelle) => mitSperre(haupt, () => inPrepareNachholen(haupt, faelle, { tafel, takt, stand: stand.commit }, geschehen));
    if (zustandLesen(join(haupt, ZUSTAND)).faelle.length > 0) await nachholen([]);
    const unvollendet = () => zustandLesen(join(haupt, ZUSTAND)).unvollendet;
    let gelesen = await tafelLesen(tafel, wurzel, unvollendet());
    const abgebrochen = await ohneDateiErkennen(gelesen, tafel, stand.commit);
    if (abgebrochen.length > 0) {
      await nachholen(abgebrochen);
      gelesen = await tafelLesen(tafel, wurzel, unvollendet());
    }
    const { verlaeufe: _, ...plan } = gelesen;
    const aufgaben = plan.aufgaben.map((a) => ({ ...a, messungen: messungenVon(a, { repoRoot: wurzel, commit: stand.commit }) }));
    return { plan: { stand, ...plan, aufgaben }, nachgeholt: geschehen.bewegt.length };
  } catch (e) {
    if (e instanceof SperreBelegtError) throw e;
    const grund = t("tafelNichtLesbar", { grund: e.message });
    const satz = nachgeholtSatz(geschehen);
    throw new BoardError(satz === null ? t("keinPlan", { grund }) : `${satz} ${grund}`);
  }
}

/** `consolidate prepare --output <datei>`: Die Datei traegt den Plan, die Antwort nur Zahlen. */
async function prepare({ output }, { wurzel, config, tracker, pausen = PAUSEN, schlaf = warten }) {
  if (typeof output !== "string" || output.trim() === "") throw new BoardError(t("ausgabeFehlt"));
  const { plan, nachgeholt } = await vorbereiten({ wurzel, mainBranch: config().mainBranch, tracker, takt: { pausen, schlaf } });
  try {
    writeFileSync(output, `${JSON.stringify(plan, null, 2)}\n`);
  } catch (e) {
    throw new BoardError(t("nichtGeschrieben", { pfad: output, grund: e.code ?? e.message }));
  }
  const { stand, aufgaben, abdeckung, gruppen } = plan;
  return {
    ausgabe: output, stand: stand.commit, aufgaben: aufgaben.length, geschuetzt: aufgaben.filter((a) => a.schutz.length > 0).length,
    abdeckung: abdeckung.length, gruppen: gruppen.length, nachgeholt,
  };
}

// ============================================================
// consolidate read: die Dateien einer Karte am Stand (Issue #3762)
// ============================================================

// Eine Kartennummer, wie die Sitzung sie in den Befehl schreibt: nur Ziffern.
const KARTENNUMMER = /^\d{1,12}$/;

/**
 * Die Stellen der Karte `nummer`: aus dem Plan, wenn sie eine Aufgabe dort ist; als abdeckende Karte aus
 * dem Text an der Tafel. Jede andere Nummer weist es ab, damit `read` nur liest, was das Urteil braucht.
 */
async function stellenDerKarte(plan, nummer, { tafel, wurzel }) {
  const aufgabe = plan.aufgaben.find((a) => nummerVon(a.nummer) === nummer);
  if (aufgabe !== undefined) return aufgabe.stellen?.dateien ?? [];
  if (!plan.abdeckung.some((a) => nummerVon(a.durch) === nummer)) throw new BoardError(t("leseNichtImPlan", { nummer }));
  // Kommentar-Herkunft: egal -- gelesen werden nur die Stellen aus dem Text, die Kommentare wertet niemand aus
  const karte = await karteLesen(tafel(), nummer);
  if (karte === null) throw new BoardError(t("leseKarteFehlt", { nummer }));
  return stellenLesen(karte.text, { wurzeln: [wurzel] }).dateien;
}

/**
 * `consolidate read --plan <datei> --task <nummer>`: `{ stand, nummer, dateien }`, je Datei der Inhalt
 * am Stand des Plans und ihr Verlauf bis dorthin, oder der Grund, warum sie nicht gelesen wurde.
 */
async function lesen(args, { wurzel, tracker }) {
  const task = typeof args.task === "string" ? args.task.trim() : "";
  if (!istText(args.plan) || !KARTENNUMMER.test(task)) throw new BoardError(t("leseOption"));
  const plan = planLesen(args.plan);
  let commit;
  try {
    commit = standKennung(wurzel, plan.stand.commit);
  } catch (e) {
    throw new BoardError(e.message);
  }
  const nummer = nummerVon(task);
  const dateien = [...new Set((await stellenDerKarte(plan, nummer, { tafel: tracker, wurzel })).map((s) => s.datei))];
  return { stand: commit, nummer, dateien: dateien.map((datei) => dateiAmStand({ repoRoot: wurzel, commit, datei })) };
}

// ============================================================
// consolidate apply: die Urteile des Skills
// ============================================================

/** Die Aufgabe bleibt; nur so nennt der Skill eine Sicherheitsfolge an einer Aufgabe, die er nicht bewegt. */
const BLEIBT = "bleibt";
/** Als Name bekannt, gilt erst mit der Schwelle aus #3540 und wird bis dahin immer abgewiesen (E19). */
const SCHWELLE = "unter der Schwelle";
/** Nur „nein“ laesst eine Bewegung zu; „unsicher“ zaehlt als Sicherheit (E8). */
const SICHERHEITSFOLGE = Object.freeze(["nein", "ja", "unsicher"]);
const ZU_PRUEFEN = Object.freeze([WEGE.behoben, WEGE.entfallen, WEGE.abgedeckt]);
const GRUENDE = new Set([BLEIBT, SCHWELLE, ...ZU_PRUEFEN]);
const URTEIL_FELDER = new Set(["nummer", "grund", "heutige", "durch", "sicherheitsfolge"]);
const URTEILE_FELDER = new Set(["aufgaben", "gruppen"]);
const GRUPPE_FELDER = new Set(["ursache", "behebung", "aufgaben"]);
const MITGLIED_FELDER = new Set(["nummer", "sicherheitsfolge", "stellen"]);

const istObjekt = (wert) => wert !== null && typeof wert === "object" && !Array.isArray(wert);
const istText = (wert) => typeof wert === "string" && wert.trim() !== "";
const fremdesFeld = (wert, felder) => Object.keys(wert).find((f) => !felder.has(f));

/** Ein Text in einer Zeile, ohne Werte in Schluesselform; geschwaerzt wird vorher, ein Schluesselblock hat mehrere. */
export const einzeilig = (wert) => schwaerzen(wert).replaceAll(/\s+/g, " ").trim();
export const nummerLesen = (wert) => (/^[1-9]\d*$/.test(String(wert)) && ["string", "number"].includes(typeof wert) ? String(wert) : null);
const nummernListe = (nummern) => nummern.map((n) => `#${n}`).join(", ");

const istStellenliste = (wert) => Array.isArray(wert) && wert.every((s) => istText(s?.datei) && istText(s.passage));

/** Was an der Form eines Urteils fehlt, sonst `null`. */
function formMangel(urteil) {
  if (!istObjekt(urteil)) return t("urteilKeines");
  const feld = fremdesFeld(urteil, URTEIL_FELDER);
  if (feld !== undefined) return t("urteilFeld", { feld: einzeilig(feld) });
  const { nummer, grund, heutige = [], durch, sicherheitsfolge } = urteil;
  if (nummerLesen(nummer) === null) return t("urteilNummer");
  if (!GRUENDE.has(grund)) return t("urteilGrund", { grund: einzeilig(String(grund)) });
  if (!ZU_PRUEFEN.includes(grund)) return null;
  if (!SICHERHEITSFOLGE.includes(sicherheitsfolge)) return t("urteilSicherheitFehlt");
  if (!istStellenliste(heutige)) return t("urteilHeutige");
  return grund === WEGE.abgedeckt && nummerLesen(durch) === null ? t("urteilDurch") : null;
}

/** Dasselbe fuer eine Aufgabe in einer Gruppe: `{ nummer, sicherheitsfolge, stellen: [{ datei, passage }] }`. */
function mitgliedMangel(mitglied) {
  if (!istObjekt(mitglied) || nummerLesen(mitglied.nummer) === null) return t("urteilNummer");
  const feld = fremdesFeld(mitglied, MITGLIED_FELDER);
  if (feld !== undefined) return t("urteilFeld", { feld: einzeilig(feld) });
  if (!SICHERHEITSFOLGE.includes(mitglied.sicherheitsfolge)) return t("urteilSicherheitFehlt");
  return istStellenliste(mitglied.stellen ?? []) ? null : t("gruppeStellen");
}

/** Dasselbe fuer eine Gruppe: `{ ursache, behebung, aufgaben }`. */
function gruppeMangel(gruppe) {
  if (!istObjekt(gruppe)) return t("urteilKeines");
  const feld = fremdesFeld(gruppe, GRUPPE_FELDER);
  if (feld !== undefined) return t("urteilFeld", { feld: einzeilig(feld) });
  const { ursache, behebung, aufgaben } = gruppe;
  if (!istText(ursache) || !istText(behebung) || !Array.isArray(aufgaben) || aufgaben.length === 0) return t("gruppeForm");
  return aufgaben.map(mitgliedMangel).find((m) => m !== null) ?? null;
}

/** Der Inhalt der Datei hinter einer Option als JSON. */
export function jsonLesen(pfad, option) {
  try {
    return JSON.parse(readFileSync(pfad, "utf-8"));
  } catch (e) {
    throw new BoardError(t("optionUnlesbar", { option, grund: e.code ?? einzeilig(e.message) }));
  }
}

/** Die Ausgabe von `consolidate prepare`; eine andere Datei weist es ab. */
function planLesen(pfad) {
  const plan = jsonLesen(pfad, "plan");
  const aufgaben = Array.isArray(plan?.aufgaben) && plan.aufgaben.every((a) => istText(a?.nummer) && istText(a.fingerabdruck));
  const abdeckung = Array.isArray(plan?.abdeckung) && plan.abdeckung.every((a) => istText(a?.nummer) && istText(a.durch) && istText(a.abdruck));
  if (!istText(plan?.stand?.commit) || !aufgaben || !abdeckung) throw new BoardError(t("planForm"));
  return plan;
}

function urteileLesen(pfad) {
  const urteile = jsonLesen(pfad, "verdicts");
  const { aufgaben, gruppen = [] } = istObjekt(urteile) ? urteile : {};
  if (!Array.isArray(aufgaben) || !Array.isArray(gruppen) || fremdesFeld(urteile, URTEILE_FELDER) !== undefined) throw new BoardError(t("urteileForm"));
  return { aufgaben, gruppen };
}

/** Die Nummern, die ein Gruppen-Urteil nennt, so weit sie sich lesen lassen. */
const gruppenNummern = (gruppe) => (Array.isArray(gruppe?.aufgaben) ? gruppe.aufgaben : [])
  .map((a) => nummerLesen(istObjekt(a) ? a.nummer : a)).filter((n) => n !== null);

// ============================================================
// consolidate apply: nachpruefen
// ============================================================

/** Der Schutz, der einer Aufgabe diesen Weg verbietet, als Satz; sonst `null`. */
const schutzGegen = (aufgabe, weg) => (aufgabe.wege.includes(weg)
  ? null : aufgabe.schutz.filter(({ art }) => !ERLAUBT[art].includes(weg)).map((s) => s.grund).join(" "));

/** Der Grund, aus dem ein Urteil schon ohne Messung nichts bewegt, sonst `null`. */
function vorabAbgewiesen(nummer, { grund, sicherheitsfolge }, { geplant, aufgaben, doppelt, gruppiert }) {
  const plan = geplant.get(nummer);
  const aufgabe = aufgaben.get(nummer);
  if (doppelt.has(nummer)) return t("urteilDoppelt");
  if (plan === undefined) return t("fremdeNummer");
  if (aufgabe === undefined) return t("nichtImBacklog");
  if (aufgabe.fingerabdruck !== plan.fingerabdruck) return t("geaendert");
  if (grund === SCHWELLE) return t("schwelle");
  if (gruppiert.has(nummer)) return t("gruppeUndUrteil");
  if (sicherheitsfolge !== "nein") return t("urteilSicherheit");
  return schutzGegen(aufgabe, grund);
}

/** „Schon behoben“: ueber das Pruefkommando (E3) oder ueber die zitierten Passagen (E2). */
export function behobenPruefen(aufgabe, heutige, messort) {
  const pruefung = pruefungVon(aufgabe, messort);
  if (pruefung.ergebnis === BELEGT) return { beleg: pruefung.beleg };
  const fund = behobenMessen({ ...messort, stellen: aufgabe.stellen, heutige });
  return fund.ergebnis === BELEGT ? { beleg: fund.beleg, behebende: fund.karten } : { abgewiesen: `${fund.grund} ${pruefung.grund}` };
}

/**
 * „Anderswo abgedeckt“ (E6): `prepare` und die eben gelesene Tafel nennen das Paar beide, die
 * Abdeckende traegt noch denselben Text, hat auch nach dem Urteil keine Sicherheitsfolge, und ist sie
 * erledigt, ist ihre Behebung gemessen. Dass sie selbst nicht bewegt wird, prueft `urteilePruefen`.
 */
async function abdeckungPruefen(nummer, { durch, heutige }, { tafel, wurzel, plan, abdeckung, unsicher, messort }) {
  const abdeckende = nummerLesen(durch);
  const paar = (liste) => liste.find((a) => a.nummer === nummer && a.durch === abdeckende);
  const [damals, jetzt] = [paar(plan.abdeckung), paar(abdeckung)];
  if (damals === undefined || jetzt === undefined) return { abgewiesen: t("abdeckendeFremd", { nummer: abdeckende }) };
  if (damals.abdruck !== jetzt.abdruck) return { abgewiesen: t("abdeckendeGeaendert", { nummer: abdeckende }) };
  if (unsicher.has(abdeckende)) return { abgewiesen: t("abdeckendeSicherheit", { nummer: abdeckende }) };
  const { datei, zeile, passage } = jetzt.stelle;
  const beleg = passage === null
    ? t("abgedecktZeile", { nummer: abdeckende, datei, zeile })
    : t("abgedecktPassage", { nummer: abdeckende, datei, passage });
  const ziel = { durch: abdeckende, abdruck: jetzt.abdruck, erledigt: jetzt.spalte === "done" };
  if (!ziel.erledigt) return { beleg, ...ziel };
  // Kommentar-Herkunft: egal -- gelesen werden nur die Stellen aus dem Text, die Kommentare wertet niemand aus
  const karte = await karteLesen(tafel, abdeckende);
  const fund = behobenMessen({ ...messort, stellen: stellenLesen(karte?.text, { wurzeln: [wurzel] }), heutige });
  if (fund.ergebnis !== BELEGT) return { abgewiesen: t("abdeckendeNichtBehoben", { nummer: abdeckende, grund: fund.grund }) };
  return { beleg: `${beleg} ${fund.beleg}`, ...ziel };
}

/** Misst ein Urteil, das vorab bestand: `{ beleg, … }` oder `{ abgewiesen }`. */
async function urteilMessen(nummer, urteil, lage) {
  const aufgabe = lage.aufgaben.get(nummer);
  if (urteil.grund === WEGE.abgedeckt) return abdeckungPruefen(nummer, urteil, lage);
  if (urteil.grund === WEGE.behoben) return behobenPruefen(aufgabe, urteil.heutige, lage.messort);
  const entfallen = entfallenVon(aufgabe, lage.messort);
  return entfallen.ergebnis === BELEGT ? { beleg: entfallen.beleg } : { abgewiesen: entfallen.grund };
}

/** Die Nummern, die mehr als ein Urteil nennen. */
function doppelte(nummern) {
  const gesehen = new Set();
  return new Set(nummern.filter((n) => n !== null && (gesehen.has(n) || !gesehen.add(n))));
}

// --- Gruppen (E7, E8, E13, E20) ---

/** Kennzeichen, mit denen ein Mensch eine Aufgabe festhaelt; sie gingen beim Zusammenfuehren verloren. */
const HAELT_FEST = Object.freeze(["manuell", "ereignis", "freigabe", "hotfix"]);

/** Der Grund, aus dem eine Aufgabe in keine Gruppe darf, sonst `null`. */
function mitgliedAbgewiesen(nummer, { geplant, aufgaben, mehrfach, beurteilt }) {
  const plan = geplant.get(nummer);
  const aufgabe = aufgaben.get(nummer);
  if (mehrfach.has(nummer)) return t("gruppeDoppelt");
  if (beurteilt.has(nummer)) return t("gruppeUndUrteil");
  if (plan === undefined) return t("fremdeNummer");
  if (aufgabe === undefined) return t("nichtImBacklog");
  if (aufgabe.fingerabdruck !== plan.fingerabdruck) return t("geaendert");
  const fest = HAELT_FEST.find((sache) => traegt(aufgabe, sache));
  if (fest !== undefined) return t("gruppeFestgehalten", { label: labelName(fest) });
  // Eine schon zusammengefuehrte nimmt auf und geht selbst nicht nach Done; ihren Schutz prueft `zielAbgewiesen`.
  return ursprungsNummern(aufgabe.text).length > 0 ? null : schutzGegen(aufgabe, WEGE.zusammenfuehren);
}

/**
 * Das Erkennungszeichen der Ursache an jeder Stelle einer Aufgabe (E7): Je Stelle mit Zeile oder Zitat
 * steht eine eigene Passage woertlich in der Datei am veroeffentlichten Stand. Eine Datei ohne Zeile,
 * etwa der Test, den es noch nicht gibt, braucht keine. Liefert `{ zeichen }` oder `{ abgewiesen }`.
 */
function zeichenPruefen({ stellen }, genannt, messort) {
  if (stellen.unlesbar.length > 0) return { abgewiesen: t("gruppeUnlesbar", { angabe: einzeilig(stellen.unlesbar[0]) }) };
  if (genannt.length === 0) return { abgewiesen: t("gruppeOhnePassage") };
  const zeichen = [];
  for (const { datei: roh, passage } of genannt) {
    const datei = posix.normalize(roh.trim());
    if (zeichen.some((z) => z.datei === datei && z.passage === passage)) continue;
    const fund = passageMessen({ ...messort, datei, passage });
    if (fund.ergebnis !== BELEGT) return { abgewiesen: fund.grund };
    zeichen.push({ datei, passage, zeile: fund.zeile });
  }
  const noetig = stellen.dateien.filter((s) => s.zeile !== null || s.passagen.length > 0).map((s) => s.datei);
  const offen = noetig.find((datei) => zeichen.filter((z) => z.datei === datei).length < noetig.filter((d) => d === datei).length);
  return offen === undefined ? { zeichen } : { abgewiesen: t("gruppeStelleOffen", { datei: offen }) };
}

/** Die Erkennungszeichen je Ursprungsaufgabe als Map, oder der Grund, aus dem eines fehlt. */
function gruppenZeichen(aufgaben, gruppe, messort) {
  const zeichen = new Map();
  for (const [i, a] of aufgaben.entries()) {
    if (ursprungsNummern(a.text).length > 0) continue;
    const fund = zeichenPruefen(a, gruppe.aufgaben[i].stellen ?? [], messort);
    if (fund.abgewiesen !== undefined) return { abgewiesen: `#${a.nummer}: ${fund.abgewiesen}` };
    zeichen.set(a.nummer, fund.zeichen);
  }
  return zeichen.size === 0 ? { abgewiesen: t("gruppeZuKlein") } : { zeichen };
}

/** Prueft eine Gruppe ohne Blick auf schon zusammengefuehrte Aufgaben: der Fall oder `{ abgewiesen }`. */
function gruppePruefen(gruppe, lage) {
  const mangel = gruppeMangel(gruppe);
  if (mangel !== null) return { abgewiesen: mangel };
  const nummern = gruppenNummern(gruppe);
  for (const n of nummern) {
    const grund = mitgliedAbgewiesen(n, lage);
    if (grund !== null) return { abgewiesen: `#${n}: ${grund}` };
  }
  const aufgaben = nummern.map((n) => lage.aufgaben.get(n));
  const sicher = new Set(aufgaben.map((a, i) => a.sicherheit || gruppe.aufgaben[i].sicherheitsfolge !== "nein" || lage.unsicher.has(a.nummer)));
  if (sicher.size > 1) return { abgewiesen: t("gruppeSicherheit") };
  if (new Set(aufgaben.map((a) => planSchluessel(a.text))).size > 1) return { abgewiesen: t("gruppePlan") };
  const { zeichen, abgewiesen } = gruppenZeichen(aufgaben, gruppe, lage.messort);
  if (abgewiesen !== undefined) return { abgewiesen };
  return {
    ursache: einzeilig(gruppe.ursache), behebung: einzeilig(gruppe.behebung), sicher: sicher.has(true), zeichen,
    ursprung: [...zeichen.keys()], ziele: nummern.filter((n) => !zeichen.has(n)),
  };
}

/** Prueft alle Gruppen; `bewegt` sind die Aufgaben, die eine bestandene Gruppe nach Done zieht. */
function gruppenPruefen(gruppen, lage) {
  const ergebnisse = gruppen.map((g) => ({ nummern: gruppenNummern(g), weg: WEGE.zusammenfuehren, ...gruppePruefen(g, lage) }));
  const bestanden = ergebnisse.filter((e) => e.abgewiesen === undefined);
  return { bestanden, abgewiesen: ergebnisse.filter((e) => e.abgewiesen !== undefined), bewegt: bestanden.flatMap((e) => e.ursprung) };
}

/**
 * Prueft alle Urteile und liefert `{ bewegen, zusammenfuehren, abgewiesen }`. Eine Aufgabe deckt nur
 * ab, wenn kein bestandenes Urteil sie selbst bewegt: So decken sich zwei nie gegenseitig ab, und aus
 * einer Kette geht je Durchgang nur das letzte Glied.
 */
async function urteilePruefen(urteile, lage) {
  const { aufgaben } = lage;
  const nummern = urteile.aufgaben.map((u) => nummerLesen(u?.nummer));
  const inGruppen = urteile.gruppen.flatMap(gruppenNummern);
  const voll = {
    ...lage, doppelt: doppelte(nummern), gruppiert: new Set(inGruppen), mehrfach: doppelte(inGruppen),
    beurteilt: new Set(nummern.filter((_, i) => urteile.aufgaben[i]?.grund !== BLEIBT)),
    unsicher: new Set(nummern.filter((_, i) => ["ja", "unsicher"].includes(urteile.aufgaben[i]?.sicherheitsfolge))),
  };
  const ergebnisse = [];
  for (const [i, urteil] of urteile.aufgaben.entries()) {
    const nummer = nummern[i];
    const kopf = { nummer, titel: aufgaben.get(nummer)?.titel ?? null, weg: Object.hasOwn(GRUND_TEXT, String(urteil?.grund)) ? urteil.grund : null };
    let abgewiesen = formMangel(urteil);
    if (abgewiesen === null && urteil.grund === BLEIBT && !voll.doppelt.has(nummer)) continue;
    abgewiesen ??= vorabAbgewiesen(nummer, urteil, voll);
    ergebnisse.push({ ...kopf, ...(abgewiesen === null ? await urteilMessen(nummer, urteil, voll) : { abgewiesen }) }); // eslint-disable-line no-await-in-loop -- NOSONAR S9382: nacheinander, die Tafel drosselt
  }
  const gruppen = gruppenPruefen(urteile.gruppen, voll);
  const bestanden = new Set([...ergebnisse.filter((e) => e.abgewiesen === undefined).map((e) => e.nummer), ...gruppen.bewegt]);
  const geprueft = ergebnisse.map((e) => (e.durch !== undefined && bestanden.has(e.durch)
    ? { ...e, abgewiesen: t("abdeckendeBewegt", { nummer: e.durch }) } : e));
  return {
    bewegen: geprueft.filter((e) => e.abgewiesen === undefined), zusammenfuehren: gruppen.bestanden,
    abgewiesen: [...geprueft.filter((e) => e.abgewiesen !== undefined), ...gruppen.abgewiesen],
  };
}

// ============================================================
// consolidate apply: Sperre und Zustand (E10, E11)
// ============================================================

const ZUSTAND = join(".claude", "konsolidierung.json");
const SPERRE = join(".claude", "konsolidierung.lock");
/** Ein anderes Aufraeumen laeuft; `prepare` unterscheidet das von einer Tafel, die nicht antwortet. */
export class SperreBelegtError extends BoardError {}
/** So lange gilt eine leere Sperre als eben angelegt; danach gehoert sie niemandem. */
const SPERRE_LEER_MS = 5000;

/** Der Inhalt einer Datei; fehlt sie, `null`. */
function inhaltVon(pfad) {
  try {
    return readFileSync(pfad, "utf-8");
  } catch (e) {
    if (e.code === "ENOENT") return null;
    throw e;
  }
}

/** Raeumt die Sperre eines toten Prozesses weg; haelt sie ein lebender, wirft es. */
function verwaisteSperreRaeumen(pfad) {
  const gesehen = inhaltVon(pfad);
  if (gesehen === null) return;
  const pid = pidAusInhalt(gesehen);
  const belegt = () => new SperreBelegtError(t("sperreBelegt", { sperre: pfad, pid: pid ?? "?" }));
  const alter = Date.now() - (statSync(pfad, { throwIfNoEntry: false })?.mtimeMs ?? 0);
  if (pid === null ? alter < SPERRE_LEER_MS : prozessLaeuft(pid)) throw belegt();
  const weg = `${pfad}.${process.pid}.verwaist`;
  try {
    renameSync(pfad, weg);
  } catch (e) {
    if (e.code === "ENOENT") return;
    throw e;
  }
  const fremd = inhaltVon(weg) !== gesehen;
  // Zwischen Lesen und Umbenennen nahm ein anderer sie neu: Sie kommt zurueck, ohne eine noch neuere zu ueberschreiben.
  if (fremd) try { linkSync(weg, pfad); } catch { /* es liegt schon wieder eine da */ }
  rmSync(weg, { force: true });
  if (fremd) throw belegt();
}

/** Fuehrt `fn` unter der Sperre des Aufraeumens aus; ein zweites auf demselben Rechner endet hier. */
export async function mitSperre(wurzel, fn) {
  const pfad = join(wurzel, SPERRE);
  mkdirSync(dirname(pfad), { recursive: true });
  const nehmen = () => {
    try {
      writeFileSync(pfad, String(process.pid), { flag: "wx" });
      return true;
    } catch (e) {
      if (e.code === "EEXIST") return false;
      throw new BoardError(t("sperreFehler", { sperre: pfad, grund: e.code ?? e.message }));
    }
  };
  if (!nehmen()) {
    verwaisteSperreRaeumen(pfad);
    if (!nehmen()) throw new SperreBelegtError(t("sperreBelegt", { sperre: pfad, pid: "?" }));
  }
  try {
    return await fn();
  } finally {
    rmSync(pfad, { force: true });
  }
}

const zeitpunkt = () => new Date().toISOString();

const istNummer = (wert) => typeof wert === "string" && nummerLesen(wert) !== null;
const istNummernliste = (wert) => Array.isArray(wert) && wert.every(istNummer);
const istListe = (wert) => Array.isArray(wert) && wert.every(istObjekt);

/** Ob ein Eintrag der Datei ein Fall ist, den `fallNachholen` zu Ende fuehren kann. */
function fallLesbar(fall) {
  const aufgabe = (a) => istObjekt(a) && istNummer(a.nummer) && istText(a.titel) && istText(a.fingerabdruck) && istText(a.beleg)
    && istNummernliste(a.behebende) && (a.durch === undefined || istNummer(a.durch));
  const neue = (n) => n === null || (istObjekt(n) && (n.nummer === null || istNummer(n.nummer)) && istNummernliste(n.aus)
    && Array.isArray(n.sachen) && n.sachen.every((s) => MITGEHEND.includes(s)) && (n.fertig === true || (istText(n.titel) && istText(n.text) && n.aus.length > 0)));
  return istObjekt(fall) && istText(fall.id) && Object.values(WEGE).includes(fall.weg) && istText(fall.stand) && fall.neu !== undefined && neue(fall.neu)
    && Array.isArray(fall.aufgaben) && fall.aufgaben.length > 0 && fall.aufgaben.every(aufgabe);
}

const leeresBuch = () => ({ bewegt: [], neu: [], liegen: [] });

/**
 * Was ein frueheres Aufraeumen hinterliess: die offenen Faelle mit ihren Schritten und, was noch kein
 * Bericht genannt hat. Fehlt die Datei, ist nichts offen; laesst sie sich nicht lesen, ebenso, und
 * `unlesbar` nennt den Grund.
 */
function zustandLesen(pfad) {
  const nichts = { faelle: [], schritte: [], nachgeholt: leeresBuch(), unvollendet: [], unlesbar: null };
  let alt;
  try {
    const inhalt = inhaltVon(pfad);
    if (inhalt === null) return nichts;
    alt = JSON.parse(inhalt);
  } catch (e) {
    return { ...nichts, unlesbar: einzeilig(e.code ?? e.message) };
  }
  const { faelle = [], schritte, bewegt = [], neu = [], nachgeholt = leeresBuch(), unvollendet = [], bericht = null, unlesbar = null } = istObjekt(alt) ? alt : {};
  const lesbar = Array.isArray(faelle) && faelle.every(fallLesbar) && istObjekt(nachgeholt)
    && [schritte, bewegt, neu, nachgeholt.bewegt, nachgeholt.neu, nachgeholt.liegen].every(istListe)
    && istListe(unvollendet) && unvollendet.every((u) => istNummer(u.karte) && istText(u.kommentar));
  if (!lesbar) return { ...nichts, unlesbar: t("zustandForm") };
  const offen = new Set(faelle.map((f) => f.id));
  return {
    faelle, schritte: schritte.filter((s) => offen.has(s.fall)), unvollendet,
    // Ohne Bericht starb der Lauf, oder `prepare` schrieb den Stand: Beides nennt erst der naechste Bericht.
    ...(bericht === null
      ? { nachgeholt: { bewegt: [...nachgeholt.bewegt, ...bewegt], neu: [...nachgeholt.neu, ...neu], liegen: nachgeholt.liegen }, unlesbar }
      : { nachgeholt: leeresBuch(), unlesbar: null }),
  };
}

/** Schreibt `daten` als JSON und ersetzt die Datei dabei ganz: Ein Leser sieht nie einen halben Stand. */
export function jsonErsetzen(pfad, daten) {
  const zwischen = `${pfad}.${process.pid}.tmp`;
  writeFileSync(zwischen, `${JSON.stringify(daten, null, 2)}\n`);
  renameSync(zwischen, pfad);
}

/**
 * Der Zustand dieses Aufraeumens: Stand, Beginn, Ende, Bewegtes, neue und ergaenzte Aufgaben, das
 * Nachgeholte, Fehlergrund, je offenem Fall und je Schritt ein Eintrag. Offene Faelle eines
 * abgebrochenen Laufs bleiben darin stehen.
 */
function zustandBeginnen(wurzel) {
  const pfad = join(wurzel, ZUSTAND);
  const { faelle, schritte, nachgeholt, unvollendet, unlesbar } = zustandLesen(pfad);
  const daten = {
    lauf: randomUUID(), stand: null, beginn: zeitpunkt(), ende: null, bewegt: [], neu: [], nachgeholt, liegend: null, fehler: null, bericht: null, unlesbar, faelle, schritte, unvollendet,
  };
  return { daten, speichern: () => jsonErsetzen(pfad, daten) };
}

// ============================================================
// consolidate apply: kommentieren und bewegen (E10, E11)
// ============================================================

/** Der Name eines Grunds in der Projektsprache; die Urteile nennen ihn immer deutsch. */
const GRUND_TEXT = Object.freeze({ ...WEG_TEXT, [SCHWELLE]: "nameSchwelle" });
const wegName = (weg) => t(GRUND_TEXT[weg]);
function grundText({ weg, durch, ziel }, verweis) {
  if (ziel !== undefined) return t("grundZusammen", { ziel: `${verweis}${ziel}` });
  return durch === undefined ? wegName(weg) : t("grundDurch", { grund: wegName(weg), ziel: `${verweis}${durch}` });
}

/** Der Anfang des Fingerabdrucks im Kommentar: Auch ein anderer Rechner sieht daran, ob sich die Aufgabe seither geaendert hat. */
const kurzAbdruck = (abdruck) => abdruck.slice(0, 12);

/**
 * Der Kommentar an einer aufgeraeumten Aufgabe. Das Ziel steht als `Issue #N` in der Zeile `Grund:`,
 * dort liest es eine spaetere Pruefung; der Beleg steht in einer Zeile, damit kein Zitat darin eine
 * eigene feste Zeile ergibt.
 */
function aufgeraeumtText(fall, stand, abdruck) {
  const zeile = (sache, wert) => `${markerName(sache, prozessSprache())} ${wert}`;
  const behebende = fall.behebende ?? [];
  return [
    markerName("aufgeraeumt", prozessSprache()), "",
    zeile("warteGrund", grundText(fall, "Issue #")),
    zeile("beleg", einzeilig(fall.beleg)),
    ...(behebende.length === 0 ? [] : [t("behebende", { karten: behebende.map((n) => `Issue #${n}`).join(", ") })]),
    zeile("geprueftStand", stand), t("fassung", { abdruck: kurzAbdruck(abdruck) }), "",
    t("poZurueckholen"),
  ].join("\n");
}

/** Der Grund, aus dem eine eben gelesene Aufgabe liegen bleibt, sonst `null`. */
function ursprungGeaendert(frisch, aufgabe) {
  if (frisch === null) return t("karteWeg");
  return fingerabdruck(frisch) === aufgabe.fingerabdruck ? null : t("geaendert");
}

/** Dasselbe fuer die abdeckende Aufgabe: noch da, derselbe Text, weiter offen bzw. weiter erledigt. */
function abdeckendeGeaendert(frisch, { durch, abdruck, erledigt }) {
  const gleich = frisch !== null && frisch.spalte !== null && (frisch.spalte === "done") === erledigt && inhaltAbdruck(frisch) === abdruck && !istSicherheit(frisch);
  return gleich ? null : t("abdeckendeGeaendert", { nummer: durch });
}

/**
 * Oeffnet den Eintrag eines Falls; er bleibt in der Datei, bis jede seiner Aufgaben verbucht ist. `neu` ist
 * die Aufgabe, zu der eine Gruppe zusammengeht, sonst `null`. Was darin steht, ist geschwaerzt.
 */
function fallBeginnen(lauf, { weg, neu = null, aufgaben }) {
  const { daten, speichern } = lauf.zustand;
  const fall = { id: randomUUID(), lauf: daten.lauf, weg, stand: lauf.stand, neu, aufgaben };
  daten.faelle.push(fall);
  speichern();
  return fall;
}

/** Eine Aufgabe eines Falls mit dem, was ihr Kommentar und ihr Zug brauchen. */
const fallAufgabe = ({ nummer, titel, fingerabdruck: abdruckVorher }, { beleg, behebende = [], durch, abdruck, erledigt }) => ({
  nummer, titel: einzeilig(titel), fingerabdruck: abdruckVorher, beleg: einzeilig(beleg), behebende, ...(durch === undefined ? {} : { durch, abdruck, erledigt }), ergebnis: null,
});
const offeneAufgaben = (fall) => fall.aufgaben.filter((a) => a.ergebnis === null);

/** Ob dieser Schritt des Falls schon abgeschlossen ist, in diesem oder in einem abgebrochenen Lauf. */
const schrittGetan = ({ zustand: { daten } }, fall, gesucht) => daten.schritte
  .some((s) => s.fall === fall.id && s.ergebnis === "getan" && Object.entries(gesucht).every(([feld, wert]) => s[feld] === wert));

/**
 * Fuehrt einen Schritt mit Wiederholung aus und schreibt seinen Eintrag davor und danach. `versuchen(n,
 * eintrag)` liefert `null` oder den Grund, aus dem nichts geschah.
 */
async function schrittFuehren({ takt, zustand: { daten, speichern } }, angaben, versuchen) {
  const eintrag = { lauf: daten.lauf, ...angaben, vorher: zeitpunkt(), nachher: null, ergebnis: null };
  daten.schritte.push(eintrag);
  speichern();
  let versuch = 0;
  const grund = await mitWiederholung(() => {
    versuch += 1;
    return versuchen(versuch, eintrag);
  }, takt);
  Object.assign(eintrag, { nachher: zeitpunkt(), ergebnis: grund ?? "getan" });
  speichern();
  return grund;
}

/**
 * Ein Schritt an einer vorhandenen Karte. Vor jedem Versuch liest er sie frisch; `pruefen` sagt, warum
 * sie liegen bleibt, und `getan` erkennt, dass er schon geschehen ist: nach einem Fehlversuch, den die
 * Tafel doch ausgefuehrt hat, oder in einem abgebrochenen Lauf. `schreiben` darf einen Grund liefern, aus dem es nicht ging. Liefert `null` oder den Grund.
 */
function schrittGehen(lauf, angaben, { pruefen, getan, schreiben }) {
  return schrittFuehren(lauf, angaben, async (versuch) => {
    // Kommentar-Herkunft: geprueft in kommentarSchritt -- den eigenen Kommentar erkennt `getan` dort nur mit vomKit; die uebrigen Schritte lesen Titel, Text, Kennzeichen und Spalte
    const frisch = await karteMitSpalte(lauf.tafel, angaben.karte);
    if (versuch > 1 && frisch !== null && getan(frisch)) return null;
    const grund = pruefen(frisch);
    if (grund !== null || getan(frisch)) return grund;
    return await schreiben() ?? null;
  });
}

/**
 * Kommentiert `karte`; der Schluessel haelt einen zweiten gleichen Kommentar auch an der Tafel ab. Als eigener gilt
 * nur einer, den die Tafel dem Kit zuschreibt (Issue #3944). Wo sie das nicht tut, zaehlt allein der abgeschlossene
 * Schritt im Zustand; blieb die Antwort der Tafel aus, kann der Kommentar dort doppelt stehen.
 */
function kommentarSchritt(lauf, { schritt, karte, nummer, inhalt, fall }, pruefen) {
  return schrittGehen(lauf, { fall: fall.id, schritt, karte, nummer, weg: fall.weg }, {
    pruefen,
    getan: (frisch) => schrittGetan(lauf, fall, { schritt, karte, nummer })
      || frisch.kommentare.some((k) => k.vomKit && glatt(k.text).trim() === glatt(inhalt).trim()),
    schreiben: async () => { await lauf.tafel.commentIssue(karte, inhalt, ["consolidate", fall.lauf, nummer, karte].join("-")); },
  });
}

/**
 * Raeumt eine belegte Aufgabe auf: die abdeckende kommentieren, sie selbst kommentieren, sie bewegen.
 * Vor jedem Schritt wird neu gelesen; liefert `null` oder den Grund, aus dem sie liegen bleibt.
 */
async function aufgabeAufraeumen(fall, aufgabe, lauf) {
  const { nummer, durch } = aufgabe;
  const ursprung = (frisch) => ursprungGeaendert(frisch, aufgabe);
  if (durch !== undefined) {
    // Erst der Ursprung: Bleibt er liegen, soll an der abdeckenden kein Kommentar ueber ihn stehen.
    // Kommentar-Herkunft: egal -- gelesen werden nur Titel, Text, Kennzeichen und Spalte, die Kommentare wertet niemand aus
    const vorab = ursprung(await mitWiederholung(() => karteMitSpalte(lauf.tafel, nummer), lauf.takt));
    const grund = vorab ?? await kommentarSchritt(lauf, {
      schritt: "abdeckende kommentieren", karte: durch, nummer, inhalt: t("abdeckendeKommentar", { nummer, titel: ohnePraefix(aufgabe.titel) }), fall,
    }, (frisch) => abdeckendeGeaendert(frisch, aufgabe));
    if (grund !== null) return grund;
  }
  aufgabe.kommentar ??= aufgeraeumtText({ ...aufgabe, weg: fall.weg, ziel: fall.neu?.nummer }, fall.stand, aufgabe.fingerabdruck);
  return await kommentarSchritt(lauf, { schritt: "kommentieren", karte: nummer, nummer, inhalt: aufgabe.kommentar, fall }, ursprung)
    ?? await schrittGehen(lauf, { fall: fall.id, schritt: "bewegen", karte: nummer, nummer, weg: fall.weg }, {
      pruefen: ursprung,
      getan: (frisch) => frisch.spalte === "done",
      schreiben: async () => { await lauf.tafel.moveIssue(nummer, "done"); },
    });
}

// ============================================================
// consolidate apply: zusammenfuehren (E7, E8, E10, E12)
// ============================================================

/** Die Kennzeichen der Herkunft und des Halts, die eine neue Aufgabe uebernimmt; kein anderes geht mit. */
const MITGEHEND = Object.freeze(["securityFinding", "reviewFinding", "fidelityFinding", "klaeren", "geschuetzt"]);
const HALT = Object.freeze(["klaeren", "geschuetzt"]);
/** Zeilen, die ein Leser des Kits am Zeilenanfang sucht; im Zitat faende er sie nicht. */
const MITGEHENDE_ZEILEN = new Set(["stapel", "reparatur", "ursache", "plan", "fachlicheQuelle", "vorlage", "festgeschrieben"]);
/** Kommentare, die das Kit selbst fuehrt: Sie tragen nie eine Frage, und ihr Text wechselt. */
const KIT_KOMMENTARE = new Set(["laufstand", "taktgeber", "aufgeraeumt", "freigegebeneFassung"]);
/** GitHub nimmt 65.536 Zeichen an; darueber scheiterte das Anlegen bei jedem Aufraeumen erneut. */
export const TEXT_MAX = 60_000;

const STUFEN = Object.freeze(["KRITISCH", "WICHTIG", "HINWEIS"]);
/** Die Stufe eines Funds: fett am Anfang seiner Zeile, in einer Fundliste oder in einer zusammengefuehrten Aufgabe. */
const STUFE = [/^[\s#*-]*\*\*\s*\[?(KRITISCH|WICHTIG|HINWEIS)\b/, /^\s*(?:Fund|Finding) \d+ \((KRITISCH|WICHTIG|HINWEIS)\b/, /^(?:Stufe|Severity): (KRITISCH|WICHTIG|HINWEIS)\b/];
export const AUFGABENSTUFEN = Object.freeze(["schwer", "mittel", "leicht"]);

const stufeAus = (zeile) => STUFE.map((muster) => muster.exec(zeile)?.[1]).find(Boolean) ?? null;
const stufenZeile = (zeile) => STUFE[2].exec(zeile)?.[1] ?? null;
function aufgabenstufeAus(zeile) {
  const m = leseMarker(zeile);
  const wort = m?.sache === "aufgabenstufe" ? m.rest.trim().split(/\s/)[0].toLowerCase() : null;
  return AUFGABENSTUFEN.includes(wort) ? wort : null;
}
/** Der schwerste Wert, den eine Zeile der Aufgaben nennt, sonst `null`. */
function hoechste(mitglieder, lesen, rang) {
  const genannt = new Set(mitglieder.flatMap((m) => freieZeilen(m.text).map(lesen)));
  return rang.find((wert) => genannt.has(wert)) ?? null;
}

const markerZeile = (sache, wert) => `${markerName(sache, prozessSprache())} ${wert}`;
export const glatt = (inhalt) => normalisiereZeilenenden(inhalt).split("\n").map((z) => z.trimEnd()).join("\n");
/** Ein Text als Zitat: Ueberschriften, Codebloecke und feste Zeilen darin wirken in der neuen Aufgabe nicht. */
export const zitat = (inhalt) => glatt(schwaerzen(inhalt)).trim().split("\n").map((z) => `> ${z}`.trimEnd());

/**
 * Der Block einer Ursprungsaufgabe: Nummer, Titel, ihr ganzer Text und, haelt sie an, ihre Kommentare. Vor jedem ohne
 * belegte Herkunft steht ausserhalb des Zitats, dass er nicht nachweislich vom Kit stammt (Issue #3946).
 */
function ursprungsBlock({ nummer, titel, text: inhalt, labels, kommentare }) {
  const kopf = [`### Issue #${nummer}: ${einzeilig(ohnePraefix(titel))}`, "", ...zitat(inhalt)];
  if (!HALT.some((sache) => traegt({ labels }, sache))) return kopf.join("\n");
  const fragen = kommentare.filter((k) => k.text.trim() !== "" && !KIT_KOMMENTARE.has(erkenneMarker(k.text)));
  if (fragen.length === 0) return [...kopf, "", t("neuFrageOhne", { nummer })].join("\n");
  return [...kopf, "", t("neuFrage", { nummer }), ...fragen.flatMap((k) => ["", ...(gelesenVomKit(k) ? [] : [t("neuFremd"), ""]), ...zitat(k.text), "", "---"]).slice(0, -2)].join("\n");
}

const traegtBlock = (inhalt, block) => `${glatt(inhalt)}\n`.includes(`${glatt(block)}\n`);

/** Haengt Zeilen ans Ende eines Abschnitts; der uebrige Text bleibt. Fehlt der Abschnitt, faellt es in `textMangel` auf. */
function anhaengen(inhalt, sache, neue) {
  const zeilen = normalisiereZeilenenden(inhalt).split("\n");
  const kopf = ueberschriftZeile(sache);
  const imFence = fenceLauf();
  const frei = zeilen.map((z) => !imFence(z));
  const start = zeilen.findIndex((z, i) => frei[i] && kopf.test(z));
  if (start < 0 || neue.length === 0) return inhalt;
  const naechster = zeilen.findIndex((z, i) => i > start && frei[i] && /^ {0,3}##\s/.test(z));
  let ende = naechster < 0 ? zeilen.length : naechster;
  while (ende > start + 1 && zeilen[ende - 1].trim() === "") ende -= 1;
  zeilen.splice(ende, 0, ...neue);
  return zeilen.join("\n");
}

/** Hebt die Zeile einer Stufe auf `wert`, wenn er schwerer ist; fehlt sie, kommt sie in den Kontext. */
function stufeHeben(inhalt, { lesen, rang, wert, zeile }) {
  if (wert === null) return inhalt;
  const zeilen = inhalt.split("\n");
  const stelle = zeilen.findIndex((z) => lesen(z) !== null);
  if (stelle < 0) return anhaengen(inhalt, "kontext", ["", zeile]);
  if (rang.indexOf(wert) < rang.indexOf(lesen(zeilen[stelle]))) zeilen[stelle] = zeile;
  return zeilen.join("\n");
}

/** Die Voraussetzungen der Aufgaben als Verweiszeilen, ohne die schon genannten. */
function voraussetzungen(mitglieder, genannt = []) {
  const jeNummer = new Map();
  for (const { nummer, stelle } of mitglieder.flatMap((m) => abhaengigkeitenMitHerkunft(m.text))) {
    if (genannt.includes(nummer)) continue;
    const aufPush = /^\W*Issue #\d+\s*\(wartet auf Push\)/i.test(stelle);
    jeNummer.set(nummer, aufPush || jeNummer.get(nummer) === true);
  }
  return [...jeNummer].map(([nummer, aufPush]) => `Issue #${nummer}${aufPush ? " (wartet auf Push)" : ""}`);
}

/** Traegt Voraussetzungen ein; das `Keine.` im Abschnitt gilt dann nicht mehr. */
function voraussetzungenEintragen(inhalt, neue) {
  if (neue.length === 0) return inhalt;
  const zeilen = anhaengen(inhalt, "abhaengigkeiten", neue).split("\n");
  const kopf = ueberschriftZeile("abhaengigkeiten");
  const start = zeilen.findLastIndex((z) => kopf.test(z));
  const keine = zeilen.findIndex((z, i) => i > start && z.trim() === "Keine.");
  if (keine >= 0) zeilen.splice(keine, 1);
  return zeilen.join("\n");
}

/** Die Dateien einer Aufgabe, an denen kein Erkennungszeichen steht, etwa ihr Test. */
const weitereDateien = ({ stellen }, zeichen) => [...new Set(stellen.dateien.map((s) => s.datei))].filter((d) => !zeichen.some((z) => z.datei === d));

/** Die Zeilen der Aufgaben, die in der neuen weiter wirken sollen: Herkunft, Reparatur und Verursacher. */
const mitgehendeZeilen = (mitglieder) => [...new Set(mitglieder.flatMap((m) => freieZeilen(m.text))
  .filter((z) => z.startsWith("Verursacher:") || (!/^\s/.test(z) && MITGEHENDE_ZEILEN.has(erkenneMarker(z)))).map(einzeilig))];

const [AKZEPTANZKRITERIUM] = abschnittsTitel("akzeptanzkriterium");

/**
 * Die Kriterien einer Ursprungsaufgabe im Wortlaut, mit ihrer Nummer davor (Issue #3931): Der Pruefer der
 * Auftragstreue bekommt allein diesen Abschnitt (Regel `R-card-order-fidelity`). Ohne Kriterien bleibt der Verweis.
 */
function kriterienZeilen({ nummer, text: inhalt }) {
  const abschnitt = zerlegeAbschnitte(inhalt, { mitCode: true }).abschnitte.find((a) => a.titel === AKZEPTANZKRITERIUM);
  const wortlaut = abschnitt?.zeilen.join("\n") ?? "";
  if (wortlaut.trim() === "") return [t("neuKriteriumJe", { nummer })];
  return [t("neuKriterienAus", { nummer }), "", ...zitat(wortlaut)];
}

/**
 * Nimmt Aufgaben in den Text einer zusammengefuehrten auf, gleich ob sie gerade entsteht oder schon
 * liegt: Es kommt nur dazu, ausser einer gehobenen Stufe und dem `Keine.` vor der ersten Voraussetzung.
 * In Community (`art`) geht keine Aufgabenstufe mit (Issue #3910, Plan #3905 E2).
 */
function aufnehmen(inhalt, mitglieder, zeichen, art) {
  const vorhanden = new Set(freieZeilen(inhalt).map((z) => z.trim()));
  const funde = mitglieder.flatMap((m) => zeichen.get(m.nummer).map((z) => ({ ...z, nummer: m.nummer, ort: `${z.datei}:${z.zeile}` })));
  const orte = funde.map(({ ort, passage }) => ["Fundstelle: " + ort, markerZeile("beleg", `Stelle ${ort} „${einzeilig(passage)}“`)].join("\n"));
  const offen = voraussetzungen(mitglieder, abhaengigkeitenLesen(inhalt));
  const stufe = hoechste(mitglieder, stufeAus, STUFEN);
  const aufgabenstufe = art === "community" ? null : hoechste(mitglieder, aufgabenstufeAus, AUFGABENSTUFEN);

  let neu = anhaengen(inhalt, "kontext", [
    "", markerZeile("zusammengefuehrtAus", nummernListe(mitglieder.map((m) => m.nummer))),
    ...mitgehendeZeilen(mitglieder).filter((z) => !vorhanden.has(z)),
    ...new Set(orte),
    ...mitglieder.flatMap((m) => ["", ursprungsBlock(m)]),
  ]);
  neu = stufeHeben(neu, { lesen: stufenZeile, rang: STUFEN, wert: stufe, zeile: t("neuStufe", { stufe }) });
  neu = stufeHeben(neu, { lesen: aufgabenstufeAus, rang: AUFGABENSTUFEN, wert: aufgabenstufe, zeile: markerZeile("aufgabenstufe", aufgabenstufe) });
  neu = anhaengen(neu, "aufgabe", [
    // Datei und Zeile getrennt: Nur so erkennt die Formpruefung eine geschuetzte Datei.
    ...funde.map(({ datei, zeile, nummer }) => t("neuStelle", { datei, zeile, nummer })),
    ...mitglieder.flatMap((m) => weitereDateien(m, zeichen.get(m.nummer)).map((datei) => t("neuDatei", { datei, nummer: m.nummer }))),
  ]);
  neu = anhaengen(neu, "akzeptanzkriterium", mitglieder.flatMap(kriterienZeilen));
  return voraussetzungenEintragen(neu, offen);
}

/** Das staerkste empfohlene Modell der Aufgaben nach der Liste des Projekts, sonst `null`. */
function empfohlenesModell(mitglieder, config) {
  const liste = Array.isArray(config?.night?.modelle) ? config.night.modelle : [];
  const rang = (modell) => (liste.includes(modell) ? liste.indexOf(modell) : liste.length);
  const genannt = mitglieder.flatMap((m) => markerWerte(freieZeilen(m.text).join("\n"), "empfohlenesModell")).map(einzeilig).filter(Boolean);
  return genannt.toSorted((a, b) => rang(a) - rang(b))[0] ?? null;
}

/** Der Text einer neuen Aufgabe, bevor sie ihre Ursprungsaufgaben aufnimmt. */
function grundgeruest(mitglieder, { ursache, behebung, sicher }, config) {
  const sprache = prozessSprache();
  const h = (sache) => `## ${ueberschriftName(sache, sprache)}`;
  const steuerung = umfangUndStufe(config, sprache, {
    sitzungsumfang: t("neuUmfang"), stufengrund: t("neuStufengrund"),
    stufe: hoechste(mitglieder, aufgabenstufeAus, AUFGABENSTUFEN) ?? (sicher ? "schwer" : "mittel"),
  });
  const modell = empfohlenesModell(mitglieder, config);
  return [
    h("kontext"), t("neuEinleitung"), "",
    markerZeile("gemeinsameUrsache", ursache),
    markerZeile("autorModell", process.env.KIT_AGENT_MODEL?.trim() || "unbekannt"),
    ...steuerung,
    // Mit Aufgabenstufe waehlt der Runner das Modell selbst.
    ...(steuerung.length > 1 || modell === null ? [] : [markerZeile("empfohlenesModell", modell)]), "",
    h("aufgabe"), t("neuBehebung", { behebung }), "", t("neuStellen"), "",
    h("akzeptanzkriterium"), t("neuKriterium"), "",
    h("abhaengigkeiten"), "Keine.", "",
  ].join("\n");
}

const ursacheVergleich = (wert) => einzeilig(wert ?? "").toLowerCase();

/** Die zusammengefuehrten Aufgaben, die eine Gruppe aufnehmen koennten: im Urteil genannt, aus ihren Aufgaben entstanden oder offen mit derselben Ursache. */
function zieleSuchen(alle, { ursprung, ziele, ursache }, plan) {
  return alle.filter((k) => {
    const aus = ursprungsNummern(k.body);
    if (aus.length === 0) return false;
    if (ziele.includes(k.id) || aus.some((n) => ursprung.includes(n))) return true;
    return istOffen(k) && planSchluessel(k.body) === plan && ursacheVergleich(ursacheLesen(k.body)) === ursacheVergleich(ursache);
  });
}

/** Der Grund, aus dem eine liegende zusammengefuehrte Aufgabe `neue` nicht aufnimmt, sonst `null`. */
function zielAbgewiesen(ziel, neue, { sicher }, { aufgaben, geplant }) {
  const { nummer } = ziel;
  const aufgabe = aufgaben.get(nummer);
  if (ziel.spalte !== "backlog") return t("zielFreigegeben", { nummer });
  if (aufgabe === undefined || !geplant.has(nummer)) return t("zielUnbekannt", { nummer });
  if (geplant.get(nummer).fingerabdruck !== fingerabdruck(ziel)) return t("zielNimmtNicht", { nummer, grund: t("geaendert") });
  const zurueck = aufgabe.schutz.find((s) => s.art === SCHUTZ.zurueckgeholt);
  if (zurueck !== undefined) return t("zielNimmtNicht", { nummer, grund: zurueck.grund });
  if (aufgabe.sicherheit !== sicher) return t("gruppeSicherheit");
  if (planSchluessel(ziel.text) !== planSchluessel(neue[0].text)) return t("gruppePlan");
  const wartet = aufgabe.schutz.some((s) => s.art === SCHUTZ.voraussetzung);
  return wartet && voraussetzungen(neue).length > 0 ? t("zielWartet", { nummer }) : null;
}

/** Was an einem fertigen Text fehlt oder die Formpruefung beanstandet, sonst `null`. */
function textMangel(inhalt, titel, mitglieder, { config, wurzel }) {
  const aus = ursprungsNummern(inhalt);
  const vollstaendig = planSchluessel(inhalt) === planSchluessel(mitglieder[0].text)
    && voraussetzungen(mitglieder, abhaengigkeitenLesen(inhalt)).length === 0
    && mitglieder.every((m) => aus.includes(m.nummer) && traegtBlock(inhalt, ursprungsBlock(m)));
  if (!vollstaendig) return t("gruppeUnvollstaendig");
  if (inhalt.length > TEXT_MAX) return t("gruppeZuLang", { zeichen: inhalt.length });
  const { verstoesse } = pruefeForm(inhalt, titel, config, [], wurzel);
  return verstoesse.length === 0 ? null : t("gruppeFormpruefung", { grund: verstoesse.map((v) => `${v.gate}: ${v.meldung}`).join(" ") });
}

/** Liest die Ursprungsaufgaben frisch; `{ mitglieder, alle }` oder `{ grund }`, sobald eine nicht mehr passt (E11). */
async function gruppeFrischLesen({ ursprung }, { aufgaben }, { tafel, takt }) {
  const mitglieder = [];
  for (const nummer of ursprung) {
    // Kommentar-Herkunft: geprueft in ursprungsBlock -- er kennzeichnet beim Zitieren jeden Kommentar ohne vomKit
    const frisch = await mitWiederholung(() => karteMitSpalte(tafel, nummer), takt); // eslint-disable-line no-await-in-loop -- NOSONAR S9382: nacheinander, die Tafel drosselt
    const grund = ursprungGeaendert(frisch, aufgaben.get(nummer));
    if (grund !== null) return { grund: `#${nummer}: ${grund}` };
    mitglieder.push({ ...aufgaben.get(nummer), kommentare: frisch.kommentare });
  }
  const alle = await mitWiederholung(() => auftragAlleKarten(tafel, new Map()), takt);
  const wartend = wartendeKarten(alle);
  const voraus = ursprung.find((n) => wartend.has(n));
  if (voraus !== undefined) return { grund: `#${voraus}: ${t("grundVoraussetzung", { karten: nummernListe(wartend.get(voraus)) })}` };
  return { mitglieder, alle };
}

/** Legt die neue Aufgabe eines Falls an. Nach einem Fehlversuch sucht es erst, ob sie doch entstand. */
export function aufgabeAnlegen(fall, lauf) {
  const { neu } = fall;
  const { aus } = neu;
  const plaene = [...new Set(herkunftNummern(neu.text, "Plan"))];
  const args = {
    title: neu.titel, body: neu.text, art: "task", "idempotency-key": ["consolidate", fall.lauf, "neu", aus[0]].join("-"),
    ...(plaene.length === 1 ? { "derived-from": plaene[0] } : {}),
  };
  return schrittFuehren(lauf, { fall: fall.id, schritt: "anlegen", karte: null, nummer: aus[0], aus, weg: fall.weg }, async (versuch, eintrag) => {
    const schonDa = versuch === 1 ? undefined
      : (await auftragAlleKarten(lauf.tafel, new Map())).find((k) => k.spalte !== "done" && aus.every((n) => ursprungsNummern(k.body).includes(n)));
    neu.nummer = nummerVon(schonDa?.id ?? (await karteAnlegen(lauf.tafel, args)).angelegt.id);
    eintrag.karte = neu.nummer;
    return null;
  });
}

/** Ergaenzt eine liegende zusammengefuehrte Aufgabe; liefert `null` oder den Grund, aus dem sie bleibt, wie sie ist. */
function aufgabeErgaenzen(fall, mitglieder, lauf) {
  const { nummer, aus, vorher, text: body } = fall.neu;
  const steht = (frisch) => frisch !== null && aus.every((n) => traegtBlock(frisch.text, ursprungsBlock(mitglieder.get(n))));
  return schrittGehen(lauf, { fall: fall.id, schritt: "ergaenzen", karte: nummer, nummer: aus[0], aus, weg: fall.weg }, {
    pruefen: (frisch) => (steht(frisch) || (frisch !== null && fingerabdruck(frisch) === vorher) ? null : t("zielNimmtNicht", { nummer, grund: t("geaendert") })),
    getan: steht,
    schreiben: async () => { await lauf.tafel.updateIssue(nummer, { body }); },
  });
}

/**
 * Setzt die Kennzeichen, die der Aufgabe noch fehlen; ohne sie ginge ein Schutz verloren. Eines, das
 * ein abgebrochener Lauf schon gesetzt hat, setzt es nicht neu: Fehlt es jetzt, nahm es der Mensch ab.
 */
async function kennzeichnen(fall, lauf) {
  const { nummer, sachen } = fall.neu;
  for (const sache of sachen) {
    const label = labelName(sache);
    const schritt = { schritt: "kennzeichnen", karte: nummer, label };
    if (schrittGetan(lauf, fall, schritt)) continue;
    const schreiben = async () => {
      try {
        await lauf.tafel.labelIssue(nummer, label, "add");
        return null;
      } catch (e) {
        // Die Tafel kennt das Kennzeichen nicht: Ein neuer Versuch hilft nicht, der Rest laeuft weiter.
        if (e instanceof LabelFehltError) return t("labelFehlt", { nummer, label, grund: einzeilig(e.message) });
        throw e;
      }
    };
    const grund = await schrittGehen(lauf, { fall: fall.id, ...schritt, nummer, weg: fall.weg }, { // eslint-disable-line no-await-in-loop -- NOSONAR S9382: Kennzeichen einer Karte nacheinander
      pruefen: (frisch) => (frisch === null ? t("karteWeg") : null), getan: (frisch) => traegt(frisch, sache), schreiben,
    });
    if (grund !== null) return grund;
  }
  return null;
}

/**
 * Bestimmt, wohin eine Gruppe geht: `{ ziel, nachtrag }` mit der liegenden Aufgabe oder `null` und den
 * Aufgaben, die ihr Text noch nicht traegt, sonst `{ grund }`.
 */
async function zielBestimmen(fall, { mitglieder, alle }, lage, { tafel, takt }) {
  const treffer = zieleSuchen(alle, fall, planSchluessel(mitglieder[0].text));
  if (treffer.length > 1) return { grund: t("zielMehrere", { nummern: nummernListe(treffer.map((k) => k.id)) }) };
  if (treffer.length === 0) return mitglieder.length > 1 ? { ziel: null, nachtrag: mitglieder } : { grund: t("gruppeZuKlein") };
  const [{ id: nummer }] = treffer;
  // Kommentar-Herkunft: egal -- gelesen werden nur Text, Kennzeichen und Spalte, die Kommentare wertet niemand aus
  const ziel = await mitWiederholung(() => karteMitSpalte(tafel, nummer), takt);
  if (ziel === null || !istOffen(ziel)) return { grund: t("zielErledigt", { nummer }) };
  const aus = ursprungsNummern(ziel.text);
  const anders = mitglieder.find((m) => aus.includes(m.nummer) && !traegtBlock(ziel.text, ursprungsBlock(m)));
  if (anders !== undefined) return { grund: t("zielAnders", { nummer, ursprung: anders.nummer }) };
  const nachtrag = mitglieder.filter((m) => !aus.includes(m.nummer));
  const grund = nachtrag.length === 0 ? null : zielAbgewiesen(ziel, nachtrag, fall, lage);
  return grund === null ? { ziel, nachtrag } : { grund };
}

/**
 * Was die neue oder die liegende Aufgabe bekommt, bevor etwas geschrieben ist: `{ neu }` fuer den Fall
 * oder `{ grund }`. Traegt die liegende schon alles, ist sie `fertig`.
 */
function neuePlanen(gruppe, { ziel, nachtrag }, sachen, lauf) {
  if (nachtrag.length === 0) return { neu: { nummer: ziel.nummer, aus: [], sachen, fertig: true } };
  const neuerTitel = gruppe.sicher ? `${SICHERHEIT_ANFANG}${gruppe.ursache}` : t("neuTitel", { ursache: gruppe.ursache });
  const titel = einzeilig(ziel === null ? kartentitelKuerzen(neuerTitel) : ohnePraefix(ziel.titel));
  const body = aufnehmen(ziel?.text ?? grundgeruest(nachtrag, gruppe, lauf.config), nachtrag, gruppe.zeichen, lauf.art);
  const grund = textMangel(body, `${praefix("task")} ${titel}`, nachtrag, lauf);
  if (grund !== null) return { grund };
  return {
    neu: {
      nummer: ziel?.nummer ?? null, titel, text: body, aus: nachtrag.map((m) => m.nummer), ergaenzt: ziel !== null,
      vorher: ziel === null ? null : fingerabdruck(ziel), sachen, fertig: false,
    },
  };
}

/** Verbucht die neue oder ergaenzte Aufgabe eines Falls, sobald ihr Text an der Tafel steht. */
function neueVerbuchen({ neu }, { buch, zustand: { daten, speichern } }) {
  neu.fertig = true;
  buch.neu.push({ nummer: neu.nummer, titel: neu.titel, aus: neu.aus, ergaenzt: neu.ergaenzt });
  if (!neu.ergaenzt && daten.liegend !== null) daten.liegend += 1;
  speichern();
}

/** Schreibt die neue Aufgabe oder ergaenzt die liegende; liefert `null` oder den Grund, aus dem es nicht ging. */
async function neueSchreiben(fall, mitglieder, lauf) {
  if (fall.neu.fertig) return null;
  let grund = null;
  if (fall.neu.ergaenzt) grund = await aufgabeErgaenzen(fall, mitglieder, lauf);
  else if (fall.neu.nummer === null) grund = await aufgabeAnlegen(fall, lauf);
  if (grund === null) neueVerbuchen(fall, lauf);
  return grund;
}

/** Der Beleg im Kommentar einer Ursprungsaufgabe: die Ursache und woran sie an ihren Stellen zu erkennen ist. */
const zusammenBeleg = (ursache, zeichen) => t("belegZusammen", {
  ursache: /[.!?]$/.test(ursache) ? ursache : `${ursache}.`,
  zeichen: zeichen.map((z) => t("belegZeichen", { ...z, passage: einzeilig(z.passage) })).join(", "),
});

/**
 * Fuehrt den Fall einer Gruppe aus: neue Aufgabe anlegen oder die liegende ergaenzen, Kennzeichen setzen,
 * dann je Ursprungsaufgabe Kommentar und Zug. Keine geht nach Done, solange die Zielaufgabe ihren Text
 * und jedes Kennzeichen nicht traegt. `mitglieder` sind die frisch gelesenen Aufgaben je Nummer.
 */
async function gruppeAusfuehren(fall, mitglieder, lauf) {
  const grund = await neueSchreiben(fall, mitglieder, lauf) ?? await kennzeichnen(fall, lauf);
  if (grund !== null) {
    fallAbweisen(fall, grund, lauf);
    return;
  }
  const { nummer, sachen } = fall.neu;
  for (const a of offeneAufgaben(fall)) {
    await lauf.takt.schlaf(lauf.takt.pausen.zwischen); // eslint-disable-line no-await-in-loop -- NOSONAR S9382: die Tafel drosselt Massenabrufe
    // Kommentar-Herkunft: egal -- gelesen werden nur Text, Kennzeichen und Spalte, die Kommentare wertet niemand aus
    const ziel = await mitWiederholung(() => karteMitSpalte(lauf.tafel, nummer), lauf.takt); // eslint-disable-line no-await-in-loop -- NOSONAR S9382: die Zielaufgabe kann sich zwischen zwei Aufgaben aendern
    const liegt = traegtWeiter(ziel, mitglieder.get(a.nummer), sachen) ? await aufgabeAufraeumen(fall, a, lauf) : t("zielWeg", { nummer }); // eslint-disable-line no-await-in-loop -- NOSONAR S9382: einzeln und in fester Folge (E10)
    await verbuchen(fall, a, liegt, lauf); // eslint-disable-line no-await-in-loop -- NOSONAR S9382: gehoert zur Aufgabe davor
  }
}

/** Ob die Zielaufgabe offen ist und Text und Kennzeichen der Ursprungsaufgabe traegt. */
const traegtWeiter = (ziel, mitglied, sachen) => ziel !== null && istOffen(ziel) && traegtBlock(ziel.text, ursprungsBlock(mitglied)) && sachen.every((sache) => traegt(ziel, sache));

/** Fuehrt eine geprüfte Gruppe zusammen. Liefert `null` oder den Grund, aus dem kein Fall begann und die ganze Gruppe bleibt. */
async function gruppeZusammenfuehren(gruppe, lage, lauf) {
  const gelesen = await gruppeFrischLesen(gruppe, lage, lauf);
  if (gelesen.grund !== undefined) return gelesen.grund;
  const { mitglieder } = gelesen;
  const wohin = await zielBestimmen(gruppe, gelesen, lage, lauf);
  if (wohin.grund !== undefined) return wohin.grund;
  const sachen = MITGEHEND.filter((sache) => (sache === "securityFinding" && gruppe.sicher) || mitglieder.some((m) => traegt(m, sache)));
  const { neu, grund } = neuePlanen(gruppe, wohin, sachen, lauf);
  if (grund !== undefined) return grund;
  const fall = fallBeginnen(lauf, {
    weg: WEGE.zusammenfuehren, neu, aufgaben: mitglieder.map((m) => fallAufgabe(m, { beleg: zusammenBeleg(gruppe.ursache, gruppe.zeichen.get(m.nummer)) })),
  });
  await gruppeAusfuehren(fall, new Map(mitglieder.map((m) => [m.nummer, m])), lauf);
  return null;
}

const fallSchliessen = (fall, daten) => { daten.faelle = daten.faelle.filter((f) => f !== fall); };

/** Schliesst einen Fall, dessen uebrige Aufgaben alle aus demselben Grund liegen bleiben. */
function fallAbweisen(fall, grund, { buch, zustand: { daten, speichern } }) {
  buch.liegen.push({ nummern: offeneAufgaben(fall).map((a) => a.nummer), weg: fall.weg, abgewiesen: einzeilig(grund) });
  fallSchliessen(fall, daten);
  speichern();
}

/**
 * Merkt den Kommentar einer liegen gebliebenen Aufgabe, deren Zug nach Done nie geschah, dauerhaft als
 * unvollendet (Issue #3781); nach einem Zug zaehlt ihr Kommentar wieder als Aufraeumen.
 */
function unvollendetMerken(fall, { nummer, kommentar }, grund, daten) {
  daten.unvollendet = daten.unvollendet.filter((u) => u.karte !== nummer);
  const bewegt = schrittGetan({ zustand: { daten } }, fall, { schritt: "bewegen", karte: nummer });
  if (grund !== null && kommentar !== undefined && !bewegt) daten.unvollendet.push({ karte: nummer, kommentar });
}

/** Verbucht den Ausgang einer Aufgabe: bewegt, oder mit Grund liegen geblieben. Mit der letzten schliesst der Fall. */
async function verbuchen(fall, aufgabe, grund, { tafel, takt, buch, zustand: { daten, speichern } }) {
  const { nummer, titel, durch } = aufgabe;
  aufgabe.ergebnis = grund ?? "getan";
  unvollendetMerken(fall, aufgabe, grund, daten);
  if (grund === null) {
    buch.bewegt.push({ nummer, titel: ohnePraefix(titel), grund: grundText({ weg: fall.weg, durch, ziel: fall.neu?.nummer }, "#") });
    if (daten.liegend !== null) daten.liegend -= 1;
  } else {
    buch.liegen.push({ nummer, titel, weg: fall.weg, abgewiesen: einzeilig(grund) });
  }
  if (offeneAufgaben(fall).length === 0) fallSchliessen(fall, daten);
  speichern();
  if (grund === null || daten.liegend === null) return;
  // Kommentar-Herkunft: egal -- gelesen wird nur die Spalte, die Kommentare wertet niemand aus
  const frisch = await mitWiederholung(() => karteMitSpalte(tafel, nummer), takt);
  if (frisch?.spalte !== "backlog") daten.liegend -= 1;
}

// ============================================================
// Ein abgebrochenes Aufraeumen zu Ende fuehren (E9, E10, E11)
// ============================================================

/** Der Commit eines Stands, wie ihn Fall und Kommentar tragen: `<commit> (origin/<zweig>)` oder der Commit allein. */
const standCommit = (stand) => String(stand ?? "").trim().split(/\s/)[0];

/**
 * Ob ein Beleg, gemessen am Stand `alt`, am frisch geholten Stand `neu` noch gilt (Issue #3765): nur am selben
 * Commit. Die Messung ist dort dieselbe, an einem anderen kann der Beleg weg sein, etwa nach einer
 * zurueckgenommenen Behebung. Liefert `null` oder den Grund, aus dem die Aufgabe liegen bleibt.
 */
function standVeraltet(alt, neu) {
  const [vorher, jetzt] = [standCommit(alt), standCommit(neu)];
  return vorher !== "" && vorher === jetzt ? null : t("standVeraltet", { alt: vorher.slice(0, 12) || "?", neu: jetzt.slice(0, 12) || "?" });
}

const ohneAufgeraeumt = (karte) => ({ ...karte, kommentare: karte.kommentare.filter((k) => erkenneMarker(k.text) !== "aufgeraeumt") });

/**
 * Der Grund, aus dem eine Aufgabe eines abgebrochenen Falls jetzt liegen bleibt, sonst `null`: Der Mensch
 * hat sie freigegeben, geaendert oder zurueckgeholt, ihr Beleg stammt von einem anderen als dem frisch
 * geholten Stand, oder ein Schutz verbietet inzwischen ihren Weg. Ohne Verlauf sagt der abgeschlossene Zug
 * in der Datei, dass sie schon in Done lag.
 */
async function nachholGrund(fall, aufgabe, frisch, wartend, lauf) {
  const geaendert = ursprungGeaendert(frisch, aufgabe);
  if (geaendert !== null) return geaendert;
  const { nummer } = aufgabe;
  if (schrittGetan(lauf, fall, { schritt: "bewegen", karte: nummer })) return t("zurueckKommentar");
  const veraltet = standVeraltet(fall.stand, lauf.stand);
  if (veraltet !== null) return veraltet;
  const verlaeufe = await mitWiederholung(() => verlaeufeLesen(lauf.tafel, [nummer]), lauf.takt);
  // Der Kommentar stammt aus diesem Fall und heisst hier nicht „zurueckgeholt“.
  const schutz = schutzVon(ohneAufgeraeumt(frisch), { verlauf: verlaeufe[nummer], wartende: wartend.get(nummer) ?? [] });
  return schutzGegen({ schutz, wege: wegeNach(schutz) }, fall.weg);
}

/**
 * Sucht die neue Aufgabe eines Falls, dessen Anlegen oder Ergaenzen offen blieb: `{ steht }`, oder
 * `{ grund }`, wenn eine andere Aufgabe eine der Ursprungsaufgaben schon traegt.
 */
async function neueWiederfinden({ neu }, alle, lauf) {
  if (neu.ergaenzt) {
    // Kommentar-Herkunft: egal -- gelesen werden nur Text und Spalte, die Kommentare wertet niemand aus
    const ziel = await mitWiederholung(() => karteMitSpalte(lauf.tafel, neu.nummer), lauf.takt);
    if (ziel === null || !istOffen(ziel)) return { grund: t("zielErledigt", { nummer: neu.nummer }) };
    return { steht: neu.aus.every((n) => ursprungsNummern(ziel.text).includes(n)) };
  }
  if (neu.nummer !== null) return { steht: true };
  const treffer = alle.filter((k) => ursprungsNummern(k.body).some((n) => neu.aus.includes(n)));
  if (treffer.length === 0) return { steht: false };
  if (treffer.length > 1) return { grund: t("zielMehrere", { nummern: nummernListe(treffer.map((k) => k.id)) }) };
  const [{ id, spalte, body }] = treffer;
  if (spalte === "done" || !neu.aus.every((n) => ursprungsNummern(body).includes(n))) return { grund: t("zielErledigt", { nummer: id }) };
  neu.nummer = id;
  return { steht: true };
}

/** Liest die offenen Aufgaben eines Falls frisch: `mitglieder` je Nummer, die schon bewegten und die, die jetzt liegen bleiben. */
async function fallFrischLesen(fall, wartend, lauf) {
  const mitglieder = new Map();
  const fertig = [];
  const liegen = [];
  for (const a of offeneAufgaben(fall)) {
    // Kommentar-Herkunft: geprueft in ursprungsBlock -- er kennzeichnet beim Zitieren jeden Kommentar ohne vomKit; `## Aufgeräumt` verbucht hier nur eine Aufgabe, die schon in Done liegt
    const frisch = await mitWiederholung(() => karteMitSpalte(lauf.tafel, a.nummer), lauf.takt); // eslint-disable-line no-await-in-loop -- NOSONAR S9382: nacheinander, die Tafel drosselt
    mitglieder.set(a.nummer, frisch);
    const bewegt = frisch?.spalte === "done" && hatKommentar(frisch, "aufgeraeumt");
    const grund = bewegt ? null : await nachholGrund(fall, a, frisch, wartend, lauf); // eslint-disable-line no-await-in-loop -- NOSONAR S9382: gehoert zur Aufgabe davor
    if (bewegt) fertig.push([a, null]);
    if (grund !== null) liegen.push([a, grund]);
  }
  return { mitglieder, fertig, liegen };
}

/** Fuehrt einen offenen Fall zu Ende. Was schon geschehen ist, wird nur verbucht; was der Mensch anfasste, bleibt. */
async function fallNachholen(fall, { alle, wartend }, lauf) {
  const { mitglieder, fertig, liegen } = await fallFrischLesen(fall, wartend, lauf);
  if (fall.neu?.fertig === false) {
    const { steht, grund } = await neueWiederfinden(fall, alle, lauf);
    // Noch steht nichts an der Tafel: Passt eine Aufgabe nicht mehr, bleibt wie beim ersten Mal die ganze Gruppe.
    const abbruch = grund ?? (steht || liegen.length === 0 ? null : `#${liegen[0][0].nummer}: ${liegen[0][1]}`);
    if (abbruch !== null) {
      fallAbweisen(fall, abbruch, lauf);
      return;
    }
    if (steht) neueVerbuchen(fall, lauf);
  }
  for (const [a, grund] of [...fertig, ...liegen]) await verbuchen(fall, a, grund, lauf); // eslint-disable-line no-await-in-loop -- NOSONAR S9382: in fester Folge
  if (fall.neu !== null) {
    await gruppeAusfuehren(fall, mitglieder, lauf);
    return;
  }
  for (const a of offeneAufgaben(fall)) await verbuchen(fall, a, await aufgabeAufraeumen(fall, a, lauf), lauf); // eslint-disable-line no-await-in-loop -- NOSONAR S9382: einzeln und in fester Folge (E10)
}

/**
 * Fuehrt alle offenen Faelle des Zustands zu Ende; was geschieht, steht in `nachgeholt`. `stand` ist der
 * eben geholte veroeffentlichte Stand: Nur ein Beleg von dort traegt noch einen Zug.
 */
async function offeneNachholen({ tafel, takt, zustand, stand }) {
  const { daten } = zustand;
  if (daten.faelle.length === 0) return;
  const lauf = { tafel, takt, zustand, stand, buch: daten.nachgeholt };
  const alle = await mitWiederholung(() => auftragAlleKarten(tafel, new Map()), takt);
  const wartend = wartendeKarten(alle);
  for (const fall of daten.faelle) { // `fallSchliessen` ersetzt die Liste, diese hier bleibt
    await fallNachholen(fall, { alle, wartend }, lauf); // eslint-disable-line no-await-in-loop -- NOSONAR S9382: einzeln und in fester Folge (E10)
    await takt.schlaf(takt.pausen.zwischen); // eslint-disable-line no-await-in-loop -- NOSONAR S9382: die Tafel drosselt Massenabrufe
  }
}

/** Das Nachholen in `prepare`, unter der Sperre. `geschehen` sammelt, was dieser Aufruf tat, auch wenn er scheitert. */
async function inPrepareNachholen(haupt, weitere, { tafel, takt, stand }, geschehen) {
  const zustand = zustandBeginnen(haupt);
  const { daten, speichern } = zustand;
  const { bewegt, neu } = daten.nachgeholt;
  const vorher = [bewegt.length, neu.length];
  daten.faelle = [...daten.faelle, ...weitere.map((fall) => ({ ...fall, lauf: daten.lauf }))];
  speichern();
  try {
    await offeneNachholen({ tafel, takt, zustand, stand });
  } finally {
    geschehen.bewegt.push(...bewegt.slice(vorher[0]));
    geschehen.neu.push(...neu.slice(vorher[1]));
  }
}

// --- Ohne die lokale Datei ---

/**
 * Was der juengste Kommentar `## Aufgeräumt` einer Aufgabe sagt, sonst `null`. Mit `nurBelegt` zaehlt nur
 * einer, den das Board dem Kit zuschreibt (Issue #3761): Allein aus ihm darf ein Fall wieder aufgenommen werden.
 */
function hinweisLesen({ kommentare }, { nurBelegt = false } = {}) {
  const kommentar = kommentare.findLast((k) => erkenneMarker(k.text) === "aufgeraeumt" && (!nurBelegt || k.vomKit));
  if (kommentar === undefined) return null;
  const wert = (sache) => markerWerte(kommentar.text, sache, { eingerueckt: false })[0]?.trim() ?? "";
  const fassung = /^(?:Fassung der Aufgabe|Version of the task): ([0-9a-f]{12})\s*$/m.exec(kommentar.text)?.[1] ?? null;
  return { ...kommentar, fassung, beleg: wert("beleg"), stand: wert("geprueftStand"), ...grundLesen(wert("warteGrund")) };
}

/** Ob der Mensch die Aufgabe seit dem Kommentar bewegt hat; ohne lesbare Zeiten im Zweifel ja. */
function seitherBewegt(verlauf, zeit) {
  const seit = Date.parse(zeit);
  if (Number.isNaN(seit)) return true;
  return verlauf.filter((e) => e?.type === "MOVED").map((e) => Date.parse(e.createdAt)).some((wann) => Number.isNaN(wann) || wann > seit);
}

/** Das Ziel eines Kommentars als Teil des Falls, `{ neu, durch, abdruck, erledigt }`, oder `null`, wenn es nicht mehr traegt. */
async function zielDesHinweises(aufgabe, { weg, ziel }, abdeckung, tafel) {
  if (weg === WEGE.abgedeckt) {
    const paar = abdeckung.find((a) => a.nummer === aufgabe.nummer && a.durch === ziel);
    // Ist die abdeckende erledigt, braucht es die Messung ihrer Behebung; die macht erst `apply`.
    return paar === undefined || paar.spalte === "done" ? null : { neu: null, durch: ziel, abdruck: paar.abdruck, erledigt: false };
  }
  if (weg !== WEGE.zusammenfuehren) return { neu: null };
  // Kommentar-Herkunft: egal -- gelesen werden nur Text, Kennzeichen und Spalte, die Kommentare wertet niemand aus
  const karte = await karteMitSpalte(tafel, ziel);
  const sachen = MITGEHEND.filter((sache) => traegt(aufgabe, sache));
  const traegtSie = karte !== null && ursprungsNummern(karte.text).includes(aufgabe.nummer) && traegtWeiter(karte, aufgabe, sachen);
  return traegtSie ? { neu: { nummer: ziel, aus: [], sachen, fertig: true } } : null;
}

/**
 * Die Faelle, die ein Abbruch ohne lokale Datei hinterliess, etwa auf einem anderen Rechner: Aufgaben im
 * Backlog mit dem Kommentar `## Aufgeräumt`, deren Verlauf keinen Zug nach Done zeigt. Ohne Verlauf ist
 * eine solche nicht von einer zurueckgeholten zu unterscheiden und bleibt liegen (E10), ebenso eine,
 * die seit dem Kommentar geaendert oder bewegt wurde. Es zaehlt nur ein Kommentar, den das Board dem Kit
 * zuschreibt (Issue #3761); einen anderen kann jeder schreiben, der kommentieren darf, und die Aufgabe wird
 * beim naechsten Aufraeumen neu gemessen. Ebenso eine, deren Kommentar einen anderen Stand nennt als den eben
 * geholten `commit` (Issue #3765): Ihr Beleg gilt nur dort.
 */
async function ohneDateiErkennen({ aufgaben, abdeckung, verlaeufe }, tafel, commit) {
  const faelle = [];
  for (const a of aufgaben) {
    const hinweis = hinweisLesen(a, { nurBelegt: true });
    const passt = hinweis?.weg !== undefined && a.wege.includes(hinweis.weg) && hinweis.beleg !== "" && hinweis.stand !== ""
      && hinweis.fassung === kurzAbdruck(a.fingerabdruck) && !seitherBewegt(verlaeufe[a.nummer] ?? [], hinweis.zeit)
      && standVeraltet(hinweis.stand, commit) === null;
    const ziel = passt ? await zielDesHinweises(a, hinweis, abdeckung, tafel) : null; // eslint-disable-line no-await-in-loop -- NOSONAR S9382: hoechstens wenige, die Tafel drosselt
    if (ziel === null) continue;
    const { neu, ...deckung } = ziel;
    faelle.push({
      id: randomUUID(), weg: hinweis.weg, stand: hinweis.stand, neu,
      aufgaben: [{ ...fallAufgabe(a, { beleg: hinweis.beleg, ...deckung }), kommentar: hinweis.text }],
    });
  }
  return faelle;
}

/** Je Aufgabe im Backlog mit dem Kommentar `## Aufgeräumt`, deren Verlauf kein Zurueckholen belegt, eine Zeile fuer den Bericht. */
function ungeklaerte({ aufgaben }) {
  return aufgaben.flatMap((a) => {
    const hinweis = hinweisLesen(a);
    const belegt = a.schutz.some((s) => s.art === SCHUTZ.zurueckgeholt && s.grund !== t("zurueckKommentar"));
    if (hinweis === null || belegt) return [];
    const werte = { nummer: a.nummer, titel: einzeilig(ohnePraefix(a.titel)), ziel: hinweis.ziel };
    return [{ nummer: a.nummer, zeile: t(hinweis.ziel === undefined ? "ungeklaert" : "ungeklaertZiel", werte) }];
  });
}

// ============================================================
// consolidate apply: der Ablauf
// ============================================================

/** Prueft die Urteile und raeumt auf; was geschah, steht auch nach einem Wurf in `zustand` und `abgewiesen`. */
async function aufraeumen({ planDatei, urteilDatei }, { wurzel, config, tracker, takt, zustand, abgewiesen, offen }) {
  const { daten } = zustand;
  const plan = planLesen(planDatei);
  const urteile = urteileLesen(urteilDatei);
  const { commit } = plan.stand;
  const { mainBranch } = config();
  // Frisch geholt (Issue #3764): Ein Plan gilt nur am Stand, der jetzt veroeffentlicht ist. Wurde dazwischen
  // etwa eine Behebung zurueckgenommen, belegte der alte Stand, was heute nicht mehr gilt.
  const frisch = await standHolen({ repoRoot: wurzel, mainBranch });
  if (frisch.grund !== undefined) throw new BoardError(frisch.grund);
  const stand = standMessen({ repoRoot: wurzel, mainBranch, commit });
  if (stand.ergebnis !== BELEGT) throw new BoardError(stand.grund);
  if (standCommit(stand.beleg) !== frisch.commit) {
    throw new BoardError(t("planVeraltet", { alt: standCommit(stand.beleg).slice(0, 12), neu: frisch.commit.slice(0, 12) }));
  }
  daten.stand = commit;
  const tafel = tracker();
  // Sonst kommentierte dieser Durchgang eine Aufgabe, deren Fall noch offen ist, ein zweites Mal.
  await offeneNachholen({ tafel, takt, zustand, stand: stand.beleg });
  let gelesen;
  try {
    gelesen = await tafelLesen(tafel, wurzel, daten.unvollendet);
  } catch (e) {
    throw new BoardError(t("tafelNichtLesbar", { grund: e.message }));
  }
  offen.push(...ungeklaerte(gelesen));
  const aufgaben = new Map(gelesen.aufgaben.map((a) => [a.nummer, a]));
  daten.liegend = aufgaben.size;
  const lage = {
    tafel, wurzel, plan, aufgaben, geplant: new Map(plan.aufgaben.map((a) => [a.nummer, a])), abdeckung: gelesen.abdeckung, messort: { repoRoot: wurzel, commit },
  };
  const geprueft = await urteilePruefen(urteile, lage);
  abgewiesen.push(...geprueft.abgewiesen);
  const art = ausgabe({ wurzel });
  const lauf = { tafel, takt, zustand, stand: stand.beleg, wurzel, art, config: wirksameEinstellungen(config(), art), buch: { bewegt: daten.bewegt, neu: daten.neu, liegen: abgewiesen } };
  for (const [i, urteil] of geprueft.bewegen.entries()) {
    const fall = fallBeginnen(lauf, { weg: urteil.weg, aufgaben: [fallAufgabe(aufgaben.get(urteil.nummer), urteil)] });
    const [aufgabe] = fall.aufgaben;
    if (i > 0) await takt.schlaf(takt.pausen.zwischen); // eslint-disable-line no-await-in-loop -- NOSONAR S9382: die Tafel drosselt Massenabrufe
    const grund = await aufgabeAufraeumen(fall, aufgabe, lauf); // eslint-disable-line no-await-in-loop -- NOSONAR S9382: einzeln und in fester Folge (E10)
    await verbuchen(fall, aufgabe, grund, lauf); // eslint-disable-line no-await-in-loop -- NOSONAR S9382: gehoert zur Aufgabe davor
  }
  // Zuletzt, denn eine Abdeckende kann eine zusammengefuehrte Aufgabe sein, deren Text sich hier aendert.
  for (const gruppe of geprueft.zusammenfuehren) {
    await takt.schlaf(takt.pausen.zwischen); // eslint-disable-line no-await-in-loop -- NOSONAR S9382: die Tafel drosselt Massenabrufe
    const grund = await gruppeZusammenfuehren(gruppe, lage, lauf); // eslint-disable-line no-await-in-loop -- NOSONAR S9382: die naechste Gruppe sieht die eben angelegte Aufgabe
    if (grund !== null) abgewiesen.push({ ...gruppe, abgewiesen: grund });
  }
}

// ============================================================
// consolidate apply: der Bericht (E16)
// ============================================================

const mitZahl = (schluessel, zahl) => t(zahl === 1 ? `${schluessel}Eine` : schluessel, { zahl });

/** Eine Zeile der Einzelheiten: Nummer und Titel, das Urteil und warum es nichts bewegt. */
function abgewiesenZeile({ nummer = null, nummern = [], titel = null, weg, abgewiesen }) {
  const wer = nummernListe(nummer === null ? nummern : [nummer]) || t("urteilOhneNummer");
  const kopf = [wer, titel === null ? null : einzeilig(ohnePraefix(titel)), weg === null ? null : `— ${wegName(weg)}`];
  return `- ${kopf.filter((k) => k !== null).join(" ")}: ${einzeilig(abgewiesen)}`;
}

/** Der erste Satz des Berichts. */
function berichtAnfang({ bewegt, neu, liegend, fehler }) {
  if (fehler !== null) return t(bewegt.length === 0 ? "poAbbruchNichts" : "poAbbruch");
  if (bewegt.length === 0 && neu.length > 0) return t("poNurNeu");
  return bewegt.length === 0 ? mitZahl("poNichts", liegend) : mitZahl("poBewegt", bewegt.length);
}

const neueZeile = (n) => `- #${n.nummer} ${n.titel} — ${t("poAus", { nummern: nummernListe(n.aus) })}`;

/** Die neuen oder die ergaenzten Aufgaben mit ihren Ursprungsaufgaben, `null` ohne solche. */
function neueAufgaben(neu, ergaenzt) {
  const eigene = neu.filter((n) => n.ergaenzt === ergaenzt);
  if (eigene.length === 0) return null;
  return [t(ergaenzt ? "poErgaenzt" : "poNeu"), "", ...eigene.map(neueZeile)].join("\n");
}

const bewegtZeilen = (bewegt) => bewegt.map((b) => `- #${b.nummer} ${b.titel} — ${b.grund}`).join("\n");

/** Das Nachgeholte unter eigener Ueberschrift, getrennt vom neu Bewegten; ohne Nachgeholtes leer. */
function nachgeholtTeile({ bewegt, neu }) {
  return [
    bewegt.length > 0 && `${t("poNachgeholt")}\n\n${bewegtZeilen(bewegt)}`,
    neu.length > 0 && `${t("poNachgeholtNeu")}\n\n${neu.map(neueZeile).join("\n")}`,
  ];
}

/** Der Bericht: oben, was der Mensch wissen muss, darunter die Einzelheiten fuer den Support. */
function berichtText(daten, abgewiesen, offen) {
  const { stand, bewegt, neu, nachgeholt, liegend, fehler, unlesbar } = daten;
  const fertig = fehler === null;
  const nichts = bewegt.length === 0 && neu.length === 0;
  const oben = [
    berichtAnfang(daten),
    bewegtZeilen(bewegt),
    neueAufgaben(neu, false),
    neueAufgaben(neu, true),
    ...nachgeholtTeile(nachgeholt),
    // Ist nichts bewegt, nennt schon der erste Satz die Zahl.
    liegend !== null && !(fertig && nichts) && mitZahl("poLiegen", liegend),
    abgewiesen.some((a) => a.weg === SCHWELLE) && t("poSchwelle"),
    fertig && !nichts && t("poNichtsZuTun"),
  ];
  const einzelheiten = [
    !fertig && t("fehlerZeile", { grund: fehler }),
    unlesbar !== null && t("zustandUnlesbar", { datei: ZUSTAND, grund: unlesbar }),
    ...nachgeholt.liegen.map(abgewiesenZeile),
    ...abgewiesen.map(abgewiesenZeile),
    ...offen.filter((o) => !bewegt.some((b) => b.nummer === o.nummer)).map((o) => o.zeile),
    stand !== null && !(nichts && abgewiesen.length === 0) && `${markerName("geprueftStand", prozessSprache())} ${stand}`,
  ].filter(Boolean);
  const unten = einzelheiten.length === 0 ? [] : [`### ${markerName("einzelheiten", prozessSprache())}`, einzelheiten.join("\n")];
  return [...oben.filter(Boolean), ...unten].join("\n\n");
}

/**
 * `consolidate apply --plan <datei> --verdicts <datei>`: liefert den Bericht. Brach das Aufraeumen ab,
 * wirft es mit demselben Bericht samt dem Grund, der Einstieg endet dann mit Exit 1.
 */
async function apply(args, { wurzel, config, tracker, pausen = PAUSEN, schlaf = warten }) {
  for (const option of ["plan", "verdicts"]) if (!istText(args[option])) throw new BoardError(t("optionFehlt", { option }));
  const haupt = hauptkopieVonWorktree(wurzel) ?? wurzel;
  return mitSperre(haupt, async () => {
    const zustand = zustandBeginnen(haupt);
    const { daten, speichern } = zustand;
    const abgewiesen = [];
    const offen = [];
    speichern();
    try {
      await aufraeumen({ planDatei: args.plan, urteilDatei: args.verdicts }, { wurzel, config, tracker, takt: { pausen, schlaf }, zustand, abgewiesen, offen });
    } catch (e) {
      daten.fehler = einzeilig(e?.message ?? String(e));
    }
    let bericht = berichtText(daten, abgewiesen, offen);
    Object.assign(daten, { ende: zeitpunkt(), bericht });
    try {
      speichern();
    } catch (e) {
      // Was bewegt ist, muss der Mensch trotzdem erfahren.
      bericht = `${bericht}\n\n${t("zustandFehlt", { datei: ZUSTAND, grund: e.code ?? e.message })}`;
    }
    if (daten.fehler !== null) throw new BoardError(bericht);
    return bericht;
  });
}

/**
 * Der Verteiler der Achse `consolidate`; liefert das JSON fuer stdout (`prepare`, `read`), bei `apply` den Bericht als
 * Text. `config` und `tracker` sind Funktionen, damit ein falscher Aufruf abweist, bevor er
 * Einstellungen oder Tafel braucht. `pausen` und `schlaf` stellen Tests auf null. Mit `--human` geht der Aufruf
 * an den Teil fuer die Karten eines Menschen (Issue #3887), `answers` immer (Issue #3893); er laedt erst dann, weil er von hier importiert.
 */
export async function dispatchConsolidate(befehl, args, rahmen) {
  if (args.human !== undefined || befehl === "answers") {
    const { dispatchHuman } = await import("./konsolidierung-mensch.mjs");
    return dispatchHuman(befehl, args, rahmen);
  }
  if (befehl === "prepare") return prepare(args, rahmen);
  if (befehl === "read") return lesen(args, rahmen);
  if (befehl === "apply") return apply(args, rahmen);
  throw new BoardError(`consolidate ${befehl}`);
}
