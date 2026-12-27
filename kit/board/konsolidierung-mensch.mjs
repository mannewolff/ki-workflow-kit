// SPDX-License-Identifier: MIT
/**
 * board/konsolidierung-mensch.mjs — der zweite Teil des Aufraeumens, `board.mjs consolidate prepare --human` und
 * `apply --human`: die Karten fuer einen Menschen (Issue #3887 bis #3890, Plan #3884 A1 bis A9, A11, A13; Regel
 * `R-consolidate-human`).
 *
 * `prepare --human` liest jede offene `[Human]`-Karte und nennt je offenem Eintrag die Wege, die das Modell
 * hoechstens waehlen darf. Die Sperre liegt hier und nicht im Skill: Den Text einer Karte kann jeder am Board
 * schreiben, darum haengt nie am Urteil, was nie automatisch sein darf. Vorher fuehrt es zu Ende, was ein
 * abgebrochenes Aufraeumen offen liess, zieht Sammelmeldungen nach Done, an denen nach dem letzten Haken nur dieser Zug
 * ausblieb (Issue #3959), und legt Zurueckgeholtes dem Menschen vor: Es leert die Kaestchen, die die KI abgehakt
 * hatte, und vermerkt an der entstandenen Aufgabe, dass die Entscheidung wieder offen ist. Sonst schreibt es nichts
 * an die Tafel.
 *
 * `apply --human` nimmt die Urteile an, liest die Tafel neu und prueft jedes gegen die Sperren von jetzt; die Datei
 * des Plans sagt nur, was das Modell vor sich hatte. Je Entscheidung schreibt es Kommentar, Haken samt Folgezeile
 * und, sind alle Eintraege abgehakt, den Zug nach Done. Geloescht oder freigegeben wird nichts.
 *
 * Zieht eine Entscheidung eine Aenderung nach sich (Weg `aufgabe`), entsteht zuerst die Aufgabe, nicht
 * freigegeben und je Eintrag genau eine: Vor dem Anlegen sucht das Kit ihre Zeile `Aus Meldung:` in allen
 * Karten. An einer Grenze entsteht nur die Aufgabe, der Eintrag bleibt offen beim Menschen.
 *
 * Was beim Menschen bleibt, legt `apply` je Eintrag als Rueckfrage an die Karte (Issue #3892, A10, A11, E9; Regel
 * `R-human-card-question`): eine Frage oder eine Anleitung in Alltagssprache, darunter fuer das Kit im Block
 * `kit-wirkung`, was aus jeder Moeglichkeit folgt. Schreiben und Lesen gehoeren zum Pro-Teil `hosting`. Fehlt er,
 * steht die Frage nur im Bericht und im Zustand.
 *
 * `consolidate answers` (Issue #3893, A12, A13, E2, E5) arbeitet die Antwort des Fachbereichs ohne Modell ein, auch zu
 * Beginn von `prepare --human`: Aus der gewaehlten Moeglichkeit folgt, was im Block `kit-wirkung` steht. Eine Antwort in
 * eigenen Worten geht als Material in den Plan, das Urteil dazu setzt `apply` auf demselben Weg um. Abgehakt wird
 * dabei ohne Folgezeile: Entschieden hat der Mensch.
 *
 * Getrennt vom Aufgabenteil sind Plan und Zustand (`.claude/konsolidierung-mensch.json`), gemeinsam ist die
 * Sperre. Am Zustand haengen, eine Karte je als Nummer und ein Eintrag als sein Schluessel, an einer
 * Einzelkarte `null`:
 *
 * - `schritte`: `{ karte, eintrag, schritt, ergebnis }` samt allem, was der Schritt zum Schreiben braucht; mit
 *   `ergebnis: null` ist er noch offen. Alle Schritte eines Eintrags stehen vor dem ersten Schreiben da: Sonst
 *   saehe ein Abbruch zwischen Kommentar und Haken aus, als haette der Mensch den Eintrag wieder geoeffnet.
 * - `beimMenschen`: `{ karte, eintrag, fassung, aufgabe, frage }`, was ein frueheres Aufraeumen beim Menschen liess;
 *   `aufgabe` steht nur, wenn aus dem Eintrag schon eine entstanden ist, `frage` ist der vorgelegte Punkt.
 * - `nachgeholt`: was ein abgebrochenes Aufraeumen erledigte und noch kein Bericht nannte.
 * - `antworten`: je eingearbeiteter Antwort ein Vorgang mit seinen Schritten; mit `ergebnis: null` ist er noch offen,
 *   sonst steht er da, bis ein Bericht ihn nennt.
 * - `zahlen`: was der Bericht nennt, `{ entschieden, beantwortet, beimMenschen, unbeurteilt }`; ohne Bericht `null`. Der
 *   Veroeffentlichungslauf liest sie (Issue #3896): `beimMenschen` traegt auch Vermerke zu Karten, die niemand mehr las.
 * - `doneGelesen`: die Karten in Done, an denen keine offene Rueckfrage mehr steht. So liest jede nur ein Aufruf.
 *
 * Alles oder nichts beim Lesen: Laesst sich die Tafel an einer Stelle nicht lesen, entsteht kein Plan. Ein
 * fehlender Kommentar oder Verlauf naehme sonst eine Sperre weg.
 *
 * Ein Teil von kit/board.mjs. Er importiert nie aus dem Einstieg und keinen Pro-Teil; `hosting` laedt er ueber `proLaden`.
 *
 * QUELLE DER WAHRHEIT: Diese Datei wird im Kit-Repo (claude-workflow-kit) gepflegt.
 * Aenderungen ausschliesslich hier vornehmen, danach `node tools/sync-blobs.mjs`.
 */

import { randomUUID } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { hauptkopieVonWorktree } from "./arbeitskopie.mjs";
import { abschnittsTitel, auftragAlleKarten, fenceLauf, karteAnlegen, zerlegeAbschnitte } from "./dokumente.mjs";
import { BoardError } from "./grundlagen.mjs";
import { schwaerzen } from "./geheimnisse.mjs";
import { UMFANG_WERT } from "./geschuetzt.mjs";
import { PAUSEN, mitWiederholung, warten } from "./kartenfolge.mjs";
import { BELEGT, nachherBehobenMessen, standHolen } from "./konsolidierung-messung.mjs";
import {
  AUFGABENSTUFEN, SperreBelegtError, TEXT_MAX, einzeilig, glatt, jsonErsetzen, jsonLesen, karteLesen, karteMitSpalte, mitSperre, nummerLesen, verlaeufeLesen, wartendeKarten, zitat, zurueckgeholtWeil,
} from "./konsolidierung.mjs";
import { nummerVon } from "./konsolidierung-verbleib.mjs";
import { begriffeIn, frageFormFehler } from "./meldung.mjs";
import { KLASSEN, STAENDE, aufgabenJeMeldung, eintraegeVon, eintragSetzen, eintragStand, herkunftVon, istSammelmeldung } from "./menschenkarten.mjs";
import { erkenneLabel, erkenneMarker, erkennePraefix, markerName, markerWerte, praefix, prozessSprache, text, ueberschriftName } from "./namen.mjs";
import { ausgabe, proLaden, wirksameEinstellungen } from "./pro.mjs";
import { kartentitelKuerzen } from "./reparatur.mjs";
import { umfangUndStufe } from "./sicherheit.mjs";
import { pruefeForm } from "./testhinweise.mjs";

// Die Texte an den Menschen liegen unter kit/texte/board-konsolidierung-mensch.mjs.
import { TEXTE } from "../texte/board-konsolidierung-mensch.mjs";

export { TEXTE };

const t = (schluessel, werte) => text(TEXTE, schluessel, werte);

// ============================================================
// Wege und Sperren (A3, A5)
// ============================================================

/** Die Wege eines Urteils. */
export const WEGE = Object.freeze({ entschieden: "entschieden", aufgabe: "aufgabe", frage: "frage", handgriff: "handgriff" });

const ALLE_WEGE = Object.freeze(Object.values(WEGE));

/** Was die Klasse eines Eintrags hoechstens erlaubt; eine Einzelkarte hat keine Klasse und erlaubt alles. */
const JE_KLASSE = Object.freeze({
  [KLASSEN.grenze]: Object.freeze([WEGE.aufgabe, WEGE.frage]),
  [KLASSEN.handgriff]: Object.freeze([WEGE.handgriff]),
  [KLASSEN.sicherheit]: Object.freeze([WEGE.frage]),
  [KLASSEN.befund]: ALLE_WEGE,
  [KLASSEN.hinweis]: ALLE_WEGE,
});

/** Hat der Mensch in eigenen Worten geantwortet, hat er entschieden: Aufgabe und Schliessen sind frei, auch an einer Grenze. */
const wegeNachAntwort = (klasse) => [
  WEGE.entschieden, WEGE.aufgabe, ...(klasse === null ? ALLE_WEGE : JE_KLASSE[klasse]).filter((w) => w === WEGE.frage || w === WEGE.handgriff),
];

/** Warum die KI einen Eintrag nicht entscheidet. */
export const SPERREN = Object.freeze({ wartend: "wartend", zurueckgeholt: "zurückgeholt", weitergegeben: "weitergegeben" });

/** Das Feld, in dem das Urteil zu einer Einzelkarte sagt, ob ihre Aufgabe ausserhalb des Projekts liegt. */
const AUSSERHALB = "ausserhalb";

/** Der Stand eines unveraenderten Eintrags, den ein frueheres Aufraeumen beim Menschen liess (A11). */
export const LIEGT_BEIM_MENSCHEN = "liegt beim Menschen";

/**
 * Ob ein Weg den Eintrag abhakt und damit eine Entscheidung ist. Eine Aufgabe tut das ueberall ausser an
 * einer Grenze: Dort bleibt der Eintrag als Frage offen.
 */
const hakAb = (weg, klasse) => weg === WEGE.entschieden || (weg === WEGE.aufgabe && klasse !== KLASSEN.grenze);
const ohneEntscheidung = (wege, klasse) => wege.filter((weg) => !hakAb(weg, klasse));

function wegeVon({ klasse, stand, sperren, antwort }) {
  if (stand === LIEGT_BEIM_MENSCHEN) return [];
  if (antwort !== undefined) return wegeNachAntwort(klasse);
  const wege = klasse === null ? ALLE_WEGE : JE_KLASSE[klasse];
  return sperren.length === 0 ? [...wege] : ohneEntscheidung(wege, klasse);
}

/**
 * Die Wege eines Eintrags aus dem Plan, nachdem das Urteil vorliegt. Eine Einzelkarte ist gesperrt, solange
 * das Urteil ihr Pflichtfeld `ausserhalb` nicht mit genau `nein` beantwortet; keine andere Sperre faellt damit.
 */
export function wegeNachUrteil({ klasse, wege, pflichtfelder }, urteil) {
  return pflichtfelder.includes(AUSSERHALB) && urteil?.[AUSSERHALB] !== "nein" ? ohneEntscheidung(wege, klasse) : wege;
}

// ============================================================
// Zustand
// ============================================================

const ZUSTAND = join(".claude", "konsolidierung-mensch.json");

const zeitpunkt = () => new Date().toISOString();
const istListe = (wert, pruefen) => Array.isArray(wert) && wert.every((e) => pruefen(e));
const istObjekt = (wert) => wert !== null && typeof wert === "object" && !Array.isArray(wert);
const istText = (wert) => typeof wert === "string" && wert.trim() !== "";
const nenntSache = (e) => istObjekt(e) && istText(e.karte) && (e.eintrag === null || istText(e.eintrag));
const istKopf = (k) => istObjekt(k) && istText(k.titel) && istText(k.spalte) && istListe(k.labels, istText);
/** Was ein Schritt zum Nachholen braucht; ohne es entstuende eine halbe Entscheidung. */
const SCHRITT_FORM = Object.freeze({
  anlegen: (e) => istText(e.titel) && istText(e.inhalt) && (e.entscheidung === undefined || istObjekt(e.entscheidung)),
  kommentieren: (e) => e.inhalt === null || istText(e.inhalt),
  abhaken: (e) => istObjekt(e.ki) && istText(e.ki.satz) && istText(e.grund),
  bewegen: () => true,
});
const istSchritt = (e) => nenntSache(e) && (e.ergebnis === null || istText(e.ergebnis)) && [e.lauf, e.fassung, e.stand].every(istText)
  && istKopf(e.kopf) && Object.hasOwn(SCHRITT_FORM, e.schritt) && SCHRITT_FORM[e.schritt](e);
const istPunkt = (p) => istObjekt(p) && istText(p.frage) && istListe(p.optionen, (o) => istObjekt(o) && istText(o.text));
const istVorlage = (e) => nenntSache(e) && istText(e.fassung) && (e.frage === undefined || istPunkt(e.frage));

const GETAN = "getan";
const VORGANG_SCHRITTE = new Set(["anlegen", "vermerken", "abhaken", "bewegen"]);
const istVorgangSchritt = (s) => istObjekt(s) && istText(s.karte) && VORGANG_SCHRITTE.has(s.schritt) && (s.schritt !== "anlegen" || (istText(s.titel) && istText(s.inhalt)));
/** Die Einarbeitung einer Antwort: welche, zu welcher Fassung, was daraus folgt und wie weit sie kam. */
const istVorgang = (v) => nenntSache(v) && [v.lauf, v.titel, v.fassung, v.satz].every(istText) && istListe(v.kennungen, istText) && Number.isInteger(v.zuege)
  && (v.ergebnis === null || istText(v.ergebnis)) && istListe(v.schritte, istVorgangSchritt);
const leeresBuch = () => ({ sachen: [], erledigt: [], liegen: [] });
const istBuch = (b) => istObjekt(b) && istListe(b.sachen, nenntSache) && istListe(b.erledigt, istText) && istListe(b.liegen, nenntSache);
const gleicheSache = (a, b) => a.karte === b.karte && a.eintrag === b.eintrag;

/** Traegt in `buch` ein, was die Schritte eines Eintrags bewirkt haben. */
function gruppeBuchen(buch, gruppe) {
  const getan = (name) => gruppe.find((s) => s.schritt === name && s.ergebnis === GETAN);
  const { karte, eintrag, kopf: { titel } } = gruppe[0];
  const [anlegen, abhaken] = [getan("anlegen"), getan("abhaken")];
  const aufgabe = anlegen === undefined ? null : { nummer: anlegen.aufgabe, titel: anlegen.titel };
  if (abhaken !== undefined || aufgabe !== null) {
    const { ki: { satz } = { satz: null }, grund = null, durch = null } = abhaken ?? {};
    buch.sachen.push({ karte, titel, eintrag, satz, grund, durch, aufgabe });
  }
  if (getan("bewegen") !== undefined) buch.erledigt.push(karte);
  const grund = gruppe.find((s) => s.ergebnis !== GETAN)?.ergebnis;
  if (grund !== undefined && !buch.liegen.some((l) => l.karte === karte && l.grund === grund)) buch.liegen.push({ karte, titel, eintrag, grund });
}

/** Der Vermerk zu einer Aufgabe, die an einer Grenze entstand: Entschieden ist dort nichts, der Eintrag liegt beim Menschen. */
const grenzVermerke = (schritte) => schritte.filter((s) => s.schritt === "anlegen" && s.ergebnis === GETAN && s.entscheidung === undefined)
  .map(({ karte, eintrag, fassung, aufgabe }) => ({ karte, eintrag, fassung, aufgabe }));

/**
 * Trennt die Schritte, die noch offen sind, von denen, die kein Bericht genannt hat: Ohne Bericht starb das
 * Aufraeumen, oder `prepare` holte nach. Ein Eintrag mit einem offenen Schritt bleibt ganz stehen.
 */
function nachholen({ schritte, beimMenschen, nachgeholt }) {
  const gruppen = Object.values(Object.groupBy(schritte, (s) => JSON.stringify([s.lauf, s.karte, s.eintrag])));
  const istOffen = (gruppe) => gruppe.some((s) => s.ergebnis === null);
  const fertig = gruppen.filter((g) => !istOffen(g));
  const buch = structuredClone(nachgeholt);
  for (const gruppe of fertig) gruppeBuchen(buch, gruppe);
  const vermerke = grenzVermerke(fertig.flat());
  return {
    schritte: gruppen.filter(istOffen).flat(), nachgeholt: buch,
    beimMenschen: [...beimMenschen.filter((b) => !vermerke.some((v) => gleicheSache(v, b))), ...vermerke],
  };
}

/**
 * Was ein frueheres Aufraeumen hinterliess. Fehlt die Datei, ist es nichts; laesst sie sich nicht lesen, ebenso,
 * und `unlesbar` nennt den Grund. Verloren geht damit keine Sperre: Ohne offene Schritte gilt ein Eintrag mit
 * Kommentar der KI als zurueckgeholt.
 */
function zustandLesen(pfad) {
  const nichts = { schritte: [], beimMenschen: [], nachgeholt: leeresBuch(), antworten: [], doneGelesen: [], unlesbar: null };
  let daten;
  try {
    daten = JSON.parse(readFileSync(pfad, "utf-8"));
  } catch (e) {
    return e.code === "ENOENT" ? nichts : { ...nichts, unlesbar: e.code ?? e.message };
  }
  const { schritte, beimMenschen, nachgeholt = leeresBuch(), antworten = [], doneGelesen = [], bericht = null, unlesbar = null } = istObjekt(daten) ? daten : {};
  const lesbar = [[schritte, istSchritt], [beimMenschen, istVorlage], [antworten, istVorgang], [doneGelesen, istText]].every(([liste, form]) => istListe(liste, form)) && istBuch(nachgeholt);
  if (!lesbar) return { ...nichts, unlesbar: t("zustandForm") };
  // Schrieb `answers` den Zustand neu, nennt erst der naechste Bericht, dass der davor nicht lesbar war.
  if (bericht === null) return { ...nachholen({ schritte, beimMenschen, nachgeholt }), antworten, doneGelesen, unlesbar };
  const offen = (liste) => liste.filter((e) => e.ergebnis === null);
  return { ...nichts, schritte: offen(schritte), beimMenschen, antworten: offen(antworten), doneGelesen };
}

/** Der Zustand eines neuen Durchgangs, der uebernimmt, was der vorige offen liess. */
const zustandBeginnen = ({ schritte, beimMenschen, nachgeholt, antworten, doneGelesen, unlesbar }) => ({
  lauf: randomUUID(), beginn: zeitpunkt(), ende: null, fehler: null, bericht: null, zahlen: null, unlesbar, schritte, beimMenschen, nachgeholt, antworten, doneGelesen,
});

// ============================================================
// Karten lesen
// ============================================================

const OFFENE_SPALTEN = new Set(["backlog", "ready", "in_progress"]);

// SYNC: der Titel der Karten aus kit/board/sicherheit.mjs, in beiden Sprachen gleich.
const KIT_SICHERHEIT = "sicherheit im kit:";

/** Der Grund, aus dem eine Karte ganz ausgelassen wird, sonst `null`; die App zeigt sie an anderer Stelle. */
function auslassenWeil({ titel, labels }) {
  if (titel.toLowerCase().includes(KIT_SICHERHEIT)) return t("auslassenSicherheit");
  return labels.some((l) => erkenneLabel(l) === "klaeren") ? t("auslassenFrage") : null;
}

/** Die offenen Karten fuer einen Menschen, einzeln gelesen, und die ausgelassenen mit Grund. */
async function kartenLesen(tafel, alle) {
  const karten = [];
  const ausgelassen = [];
  for (const k of alle.filter((e) => OFFENE_SPALTEN.has(e.spalte) && erkennePraefix(e.titel) === "mensch")) {
    // Kommentar-Herkunft: geprueft in rueckfragenVon -- eine Rueckfrage zaehlt nur mit vomKit, eine Antwort nur mit vomBerechtigten; ohne Kennzeichnung der Tafel fuehrt eine fremde Rueckfrage nur zum Menschen
    const voll = await karteLesen(tafel, k.id); // eslint-disable-line no-await-in-loop -- NOSONAR S9382: nacheinander, die Tafel drosselt
    // Seit der Liste geloescht oder weitergezogen; GitHub nennt an der Karte selbst keine Spalte.
    const spalte = voll?.spalte ?? k.spalte;
    if (voll === null || !OFFENE_SPALTEN.has(spalte)) continue;
    const grund = auslassenWeil(voll);
    if (grund === null) karten.push({ ...voll, spalte });
    else ausgelassen.push({ nummer: voll.nummer, titel: voll.titel, grund });
  }
  return { karten, ausgelassen };
}

// ============================================================
// Je Karte und je Eintrag
// ============================================================

/** Der Eintrag, den ein Kommentar in seiner Zeile `Eintrag:` nennt, sonst `null`. */
const genannterEintrag = (kommentar) => markerWerte(kommentar.text, "eintrag", { eingerueckt: false })[0]?.trim() ?? null;

/**
 * Ohne Verlauf der Tafel (GitHub, GitLab, lokale Karten) heisst eine Karte zurueckgeholt, wenn alle ihre
 * Eintraege abgehakt sind und die KI daran entschieden hat: Sie laege sonst in Done. Woher der Kommentar
 * stammt, zaehlt nicht; ein gefaelschter fuehrt nur dazu, dass der Mensch entscheidet.
 */
const ohneVerlaufZurueck = (eintraege) => (karte) => (eintraege.every((e) => e.abgehakt)
  && karte.kommentare.some((k) => erkenneMarker(k.text) === "kiEntschieden") ? t("zurueckKommentar") : null);

/** Der Stand eines offenen Eintrags (A9); `offenerSchritt` sagt, dass ein Aufraeumen ihn noch nicht fertig bearbeitet hat. */
function standVon(eintrag, kommentare, offenerSchritt) {
  const stand = eintragStand(eintrag, kommentare.map((k) => ({ body: k.text })));
  if (stand === STAENDE.weitergegeben) return stand;
  // Haken und Folgezeile schreibt das Kit zusammen: Steht nur noch die Zeile, hat jemand das Kaestchen geleert.
  if (eintrag.ki !== null) return STAENDE.zurueckgeholt;
  return stand === STAENDE.zurueckgeholt && offenerSchritt ? STAENDE.offen : stand;
}

/** Ob an der Karte steht, dass die KI diesen Eintrag entschieden hat, gleich wer es schrieb. */
const kiHatKommentiert = ({ schluessel }, kommentare) => kommentare.some((k) => erkenneMarker(k.text) === "kiEntschieden" && genannterEintrag(k) === schluessel);

const eintraegeJetzt = (karte) => eintraegeVon({ title: karte.titel, body: karte.text, status: karte.spalte });
/** Der Grund, aus dem die ganze Karte als zurueckgeholt gilt, sonst `null` (A9). */
const karteZurueckgeholt = (karte, verlauf) => zurueckgeholtWeil(karte, verlauf, ohneVerlaufZurueck(eintraegeJetzt(karte)));

/** Der Schritt, der eine Aufgabe anlegt. */
const ANLEGEN = "anlegen";
/**
 * Ob ein Schritt zu einer noch nicht fertigen Entscheidung gehoert. Das Anlegen allein ist keine: An einer Grenze
 * geschieht es auch bei einem zurueckgeholten Eintrag, und offen geblieben naehme es sonst dessen Sperre weg.
 */
const entscheidungOffen = (s) => s.ergebnis === null && s.schritt !== ANLEGEN;

/** Ein gelesener Kommentar in der Form des Dialogs; der Nachweis eines berechtigten Menschen geht mit (Issue #3945). */
const dialogKommentar = (k, vonKi) => ({ id: k.kennung, body: k.text, vonKi, ...(k.vomBerechtigten ? { zugangArt: "APP" } : {}) });

/**
 * Die geltenden Rueckfragen des Kits an einer Karte, je Eintrag. Wo die Tafel keine Herkunft kennzeichnet, zaehlt
 * jede: Eine gefaelschte fuehrt nur dazu, dass der Mensch entscheidet. Eine Antwort zaehlt dort nie.
 */
function rueckfragenVon(kommentare, { hosting, gekennzeichnet }) {
  if (hosting === null) return [];
  const vonKi = (k) => (gekennzeichnet ? k.vomKit : erkenneMarker(k.text) !== "dialogAntwort");
  return hosting.eintragLagen(kommentare.map((k) => dialogKommentar(k, vonKi(k))));
}

/** Die Lage der geltenden Rueckfrage zu einem Eintrag, sonst `null`; an einer einzelnen Karte ist der Schluessel `null`. */
const lageZu = (rueckfragen, schluessel) => rueckfragen.find((l) => l.eintrag === schluessel) ?? null;

const EINGEARBEITET = "eingearbeitet";
const GESCHEITERT = "gescheitert";
/** Ob der Mensch die Rueckfrage beantwortet hat und die Antwort noch nicht eingearbeitet ist. */
const antwortWartet = (lage) => lage.antwort !== null && lage.einarbeitung.stand !== EINGEARBEITET;
/** Die gewaehlte Moeglichkeit; `undefined` ohne Antwort und bei einer in eigenen Worten. */
const wahlVon = (lage) => lage.antwort?.punkte[0].wahl;

/** Ob ein Entwurf aus der Rueckfrage zur Aufgabe taugt; an `zeile` findet das Kit sie wieder und legt keine zweite an. */
const entwurfLesbar = ({ titel, inhalt }, zeile) => istText(titel) && istText(inhalt)
  && markerWerte(inhalt, "ausMeldung", { eingerueckt: false }).some((w) => w.trim() === zeile);
/** Ob zu jeder Moeglichkeit lesbar dasteht, was aus ihr folgt. */
const wirkungLesbar = ({ wirkung }, zeile) => wirkung !== null && wirkung.every(({ entwurf }) => entwurf === undefined || entwurfLesbar(entwurf, zeile));

/**
 * Die Antwort in eigenen Worten, die auf ein Urteil wartet, als `{ kennungen, text }`, sonst `undefined`. Sie hebt
 * Sperren auf, darum zaehlt sie nur zur Fassung von jetzt und nur, wo die Tafel die Herkunft kennzeichnet (A13).
 */
function eigeneWorte(lage, fassung, { gekennzeichnet }) {
  if (!gekennzeichnet || lage?.rueckfrage.fassung !== fassung || !antwortWartet(lage) || wahlVon(lage) !== undefined) return undefined;
  return { kennungen: lage.antwort.kennungen, text: lage.antwort.punkte[0].antwort };
}

/**
 * Ob die Rueckfrage zu dieser Fassung noch gilt (A11). Neu gefragt wird trotzdem, wenn die Antwort eingearbeitet und
 * der Eintrag wieder offen ist, wenn sie in eigenen Worten kam oder wenn sich die Wirkung nicht lesen laesst.
 */
function giltNoch(lage, sache, fragen) {
  const { fassung } = sache.eintrag;
  if (lage?.rueckfrage.fassung !== fassung) return false;
  if (!fragen.gekennzeichnet) return true;
  return lage.einarbeitung?.stand !== EINGEARBEITET && eigeneWorte(lage, fassung, fragen) === undefined && wirkungLesbar(lage, herkunftVon(sache).zeile);
}

/** Eine Karte des Plans mit ihren offenen Eintraegen, je mit Stand, Sperren und erlaubten Wegen. */
function kartePlanen(karte, { verlauf, wartende, zustand, alle: tafelKarten, meldungen, fragen }) {
  const { nummer, titel, spalte, labels, kommentare } = karte;
  const alle = eintraegeJetzt(karte);
  const schritte = zustand.schritte.filter((s) => s.karte === nummer && entscheidungOffen(s));
  const zurueckgeholt = schritte.length > 0 ? null : karteZurueckgeholt(karte, verlauf);
  const schluesselDerKarte = new Set(alle.map((e) => e.schluessel));
  const rueckfragen = rueckfragenVon(kommentare, fragen);

  const eintragPlanen = ({ abgehakt: _, ki: _ki, ...eintrag }, stand) => {
    const { schluessel, klasse, fassung } = eintrag;
    const lage = lageZu(rueckfragen, schluessel);
    const antwort = eigeneWorte(lage, fassung, fragen);
    // Mit offenem Vorgang ist die Antwort nicht zu Ende eingearbeitet; ohne ihn hat der Mensch den Eintrag danach wieder geoeffnet.
    const laufend = zustand.antworten.some((v) => v.ergebnis === null && gleicheSache(v, { karte: nummer, eintrag: schluessel }));
    const wiederOffen = fragen.gekennzeichnet && !laufend && lage?.einarbeitung?.stand === EINGEARBEITET;
    const zurueckWeil = [stand === STAENDE.zurueckgeholt && t("sperreZurueckgeholt"), wiederOffen && t("sperreNachAntwort")].find(Boolean);
    const sperren = antwort !== undefined ? [] : [
      [SPERREN.wartend, wartende.length > 0 && t("sperreWartend", { karten: wartende.map((n) => `#${n}`).join(", ") })],
      [SPERREN.zurueckgeholt, zurueckgeholt ?? zurueckWeil],
      [SPERREN.weitergegeben, stand === STAENDE.weitergegeben && t("sperreWeitergegeben")],
    ].filter(([, grund]) => grund).map(([art, grund]) => ({ art, grund }));
    const vermerke = zustand.beimMenschen.filter((b) => b.karte === nummer && b.eintrag === schluessel);
    // Vorgelegt ist, was als Rueckfrage an der Karte steht, ohne den Teil dafuer, was der Zustand mit seiner Frage fuehrt (A11, E9).
    const anDerKarte = laufend || giltNoch(lage, { karte, eintrag }, fragen) ? lage?.rueckfrage.punkte[0] : undefined;
    const vorgelegt = fragen.hosting === null ? vermerke.find((b) => b.fassung === fassung)?.frage : anDerKarte;
    const unveraendert = laufend || vorgelegt !== undefined;
    const vorliegend = vermerke.find((b) => istText(b.aufgabe))?.aufgabe ?? meldungen.get(herkunftVon({ karte, eintrag }).zeile);
    // Die Frage an den Menschen nennt die Aufgabe und ihren Stand; ohne Spalte an der Tafel ist er `null`.
    const mitAufgabe = () => ({ aufgabe: vorliegend, aufgabeStand: tafelKarten.find((k) => k.id === vorliegend)?.spalte ?? null });
    const geplant = {
      ...eintrag, stand: unveraendert ? LIEGT_BEIM_MENSCHEN : stand, sperren, ...(vorliegend === undefined ? {} : mitAufgabe()),
      ...(vorgelegt === undefined ? {} : { frage: vorgelegt }), ...(antwort === undefined ? {} : { antwort }),
    };
    return {
      ...geplant,
      // Ein Kommentar ohne Eintrag gilt der ganzen Karte; nur der eines anderen Eintrags gehoert nicht hierher.
      kommentare: kommentare.filter((k) => genannterEintrag(k) === schluessel || !schluesselDerKarte.has(genannterEintrag(k))),
      wege: wegeVon(geplant),
      pflichtfelder: klasse === null && antwort === undefined ? [AUSSERHALB] : [],
    };
  };

  return {
    nummer, titel, spalte, labels, text: karte.text, sammelmeldung: istSammelmeldung(titel), zurueckgeholt,
    eintraege: alle.filter((e) => !e.abgehakt)
      .map((e) => eintragPlanen(e, standVon(e, kommentare, schritte.some((s) => s.eintrag === e.schluessel)))),
  };
}

// ============================================================
// consolidate prepare --human
// ============================================================

/** Ob die Tafel kennzeichnet, was das Kit schrieb. Ohne einen Kommentar sagt es die Art des Zugangs, die nur eine solche Tafel nennt. */
function herkunftGekennzeichnet(tafel, karten) {
  const kommentare = karten.flatMap((k) => k.kommentare);
  return kommentare.length === 0 ? typeof tafel.zugangArt === "function" : kommentare.some((k) => k.herkunft);
}

/**
 * Was an der Tafel steht: alle Karten, die offenen fuer einen Menschen einzeln und ihre Verlaeufe, dazu unter `fragen`,
 * womit sich Rueckfragen lesen lassen. Jeder Fehler wirft.
 */
async function tafelLesen(tafel, hostingLaden) {
  const alle = (await auftragAlleKarten(tafel, new Map())).sort((a, b) => Number(a.id) - Number(b.id));
  const { karten, ausgelassen } = await kartenLesen(tafel, alle);
  const fragen = { hosting: await hostingLaden(), gekennzeichnet: herkunftGekennzeichnet(tafel, karten) };
  return { fragen, alle, karten, ausgelassen, verlaeufe: await verlaeufeLesen(tafel, karten.map((k) => k.nummer)), meldungen: aufgabenJeMeldung(alle) };
}

/** Der Plan des Menschenteils: `{ karten, ausgelassen, unlesbar }`. */
function planVon({ alle, karten, ausgelassen, verlaeufe, meldungen, fragen }, zustand) {
  const wartend = wartendeKarten(alle);
  return {
    karten: karten.map((k) => kartePlanen(k, { verlauf: verlaeufe[k.nummer], wartende: wartend.get(k.nummer) ?? [], zustand, alle, meldungen, fragen })),
    ausgelassen, unlesbar: zustand.unlesbar,
  };
}

/** Fuehrt zu Ende, was offen blieb, arbeitet Antworten ein (E2), zieht ganz Abgehaktes nach Done, legt Zurueckgeholtes dem Menschen vor und plant auf dem Stand danach. */
async function vorbereiten(pfad, { tafel, takt, hostingLaden }) {
  let zustand = await zuEndeFuehren(pfad, { tafel, takt });
  let gelesen = await tafelLesen(tafel, hostingLaden);
  const { geaendert } = await antwortenDurchgehen(pfad, gelesen, zustand, { tafel, takt });
  if (geaendert) {
    zustand = zustandLesen(pfad);
    gelesen = await tafelLesen(tafel, hostingLaden);
  }
  if (await abgehakteZiehen(pfad, gelesen, zustand, { tafel, takt })) {
    zustand = zustandLesen(pfad);
    gelesen = await tafelLesen(tafel, hostingLaden);
  }
  const karten = [];
  for (const karte of gelesen.karten) karten.push(await kaestchenLeeren(karte, gelesen.verlaeufe[karte.nummer], { tafel, takt })); // eslint-disable-line no-await-in-loop -- NOSONAR S9382: Karte fuer Karte, die Tafel drosselt
  const plan = planVon({ ...gelesen, karten }, zustand);
  for (const karte of karten) await wiederOffenVermerken(karte, gelesen.meldungen, { tafel, takt }); // eslint-disable-line no-await-in-loop -- NOSONAR S9382: Karte fuer Karte, die Tafel drosselt
  return plan;
}

/** Laedt den Teil, der Rueckfragen schreibt und liest; in Community und ohne seine Datei `null`. */
const hostingVon = (wurzel) => () => proLaden("hosting", undefined, wurzel);

/** `consolidate prepare --human --output <datei>`: Die Datei traegt den Plan, die Antwort nur Zahlen. */
async function prepare({ output }, { wurzel, tracker, pausen = PAUSEN, schlaf = warten, hostingLaden = hostingVon(wurzel) }) {
  if (!istText(output)) throw new BoardError(t("ausgabeFehlt"));
  const haupt = hauptkopieVonWorktree(wurzel) ?? wurzel;
  let plan;
  try {
    plan = await mitSperre(haupt, () => vorbereiten(join(haupt, ZUSTAND), { tafel: tracker(), takt: { pausen, schlaf }, hostingLaden }));
  } catch (e) {
    if (e instanceof SperreBelegtError) throw e;
    throw new BoardError(t("keinPlan", { grund: e.message }));
  }
  try {
    writeFileSync(output, `${JSON.stringify(plan, null, 2)}\n`);
  } catch (e) {
    throw new BoardError(t("nichtGeschrieben", { pfad: output, grund: e.code ?? e.message }));
  }
  const eintraege = plan.karten.flatMap((k) => k.eintraege);
  return {
    ausgabe: output, karten: plan.karten.length, eintraege: eintraege.length,
    gesperrt: eintraege.filter((e) => e.sperren.length > 0).length,
    liegtBeimMenschen: eintraege.filter((e) => e.stand === LIEGT_BEIM_MENSCHEN).length,
    ausgelassen: plan.ausgelassen.length,
  };
}

// ============================================================
// consolidate apply --human: Urteile lesen (A2, A4)
// ============================================================

/** Die sechs Merkmale aus `R-consolidate-human`, die eine Entscheidung der KI nicht beruehren darf, je mit ihrem Namen. */
const MERKMAL_TEXT = Object.freeze({
  sicherheit: "merkmalSicherheit", datenverlust: "merkmalDatenverlust", geld: "merkmalGeld",
  vertraege: "merkmalVertraege", bestelltes: "merkmalBestelltes", erleben: "merkmalErleben",
});
export const MERKMALE = Object.freeze(Object.keys(MERKMAL_TEXT));

const URTEIL_FELDER = new Set(["karte", "eintrag", "weg", "satz", "grund", "rueckweg", "beruehrt", "durch", "entwurf", "vorlage", AUSSERHALB]);
const ENTWURF_FELDER = new Set(["titel", "aufgabe", "akzeptanzkriterium", "umfang", "stufe"]);

/** Die Ausgabe von `prepare --human`; eine andere Datei weist es ab. */
function planLesen(pfad) {
  const plan = jsonLesen(pfad, "plan");
  const istEintrag = (e) => istObjekt(e) && (e.schluessel === null || istText(e.schluessel)) && istText(e.fassung);
  const istKarte = (k) => istObjekt(k) && istText(k.nummer) && istText(k.titel) && istText(k.spalte) && istListe(k.labels, istText) && istListe(k.eintraege, istEintrag);
  if (!istListe(plan?.karten, istKarte)) throw new BoardError(t("planForm"));
  return plan;
}

/** Die Liste `urteile`; eine andere Form der Datei bricht das ganze Aufraeumen ab. */
function urteileLesen(pfad) {
  const daten = jsonLesen(pfad, "verdicts");
  if (!istObjekt(daten) || !Array.isArray(daten.urteile) || Object.keys(daten).length !== 1) throw new BoardError(t("urteileForm"));
  return daten.urteile;
}

/** Das erste Feld eines Entwurfs, das er nicht kennt, als Mangel, sonst `null`: Spalte oder Kennzeichen nennt er nicht. */
function entwurfFeldFremd(entwurf) {
  const feld = Object.keys(entwurf).find((f) => !ENTWURF_FELDER.has(f));
  return feld === undefined ? null : t("urteilFeld", { feld: `entwurf.${einzeilig(feld)}` });
}

/** Ein Entwurf gehoert allein zum Weg `aufgabe` und traegt nur seine Felder. */
function entwurfFremd({ weg, entwurf }) {
  if (entwurf === undefined) return null;
  return weg !== WEGE.aufgabe || !istObjekt(entwurf) ? t("urteilEntwurf") : entwurfFeldFremd(entwurf);
}

/** Was an der Form eines Urteils fehlt, sonst `null`; ein solches Urteil gilt als keines. */
function formMangel(urteil, klasse) {
  const feld = Object.keys(urteil).find((f) => !URTEIL_FELDER.has(f));
  if (feld !== undefined) return t("urteilFeld", { feld: einzeilig(feld) });
  if (!ALLE_WEGE.includes(urteil.weg)) return t("urteilWeg", { weg: einzeilig(String(urteil.weg)) });
  return urteil.durch !== undefined && klasse !== KLASSEN.befund ? t("urteilDurch") : entwurfFremd(urteil);
}

/** Ein Satzende mitten im Text. Kurze Woerter davor sind meist Abkuerzungen (`z. B. Karte`). */
const ZWEITER_SATZ = /\p{L}{4}[.!?]["“”)]?\s+\p{Lu}/u;
const istEinSatz = (wert) => istText(wert) && !/[\r\n]/.test(wert.trim()) && !ZWEITER_SATZ.test(wert);
const beruehrtNichts = (wert) => istObjekt(wert) && Object.keys(wert).length === MERKMALE.length && MERKMALE.every((m) => wert[m] === "nein");

/** Der Grund, aus dem ein Urteil „entschieden“ beim Menschen landet (A4), sonst `null`. */
function pflichtMangel({ satz, grund, rueckweg, beruehrt }) {
  if (!beruehrtNichts(beruehrt)) return t("merkmalBeruehrt");
  if (!istText(satz)) return t("ohneSatz");
  if (!istText(grund)) return t("ohneGrund");
  return istEinSatz(rueckweg) ? null : t("ohneRueckweg");
}

/** Je offenem Eintrag von jetzt seine Urteile; was zu keinem passt, steht mit Grund in `fremd`. */
function urteileZuordnen(urteile, sachen) {
  const jeSache = new Map(sachen.map((s) => [s, []]));
  const fremd = [];
  for (const urteil of urteile) {
    const nummer = istObjekt(urteil) ? nummerLesen(urteil.karte) : null;
    const passend = sachen.filter((s) => s.karte.nummer === nummer && s.eintrag.schluessel === (urteil.eintrag ?? null));
    for (const s of passend) jeSache.get(s).push(urteil);
    if (passend.length > 0) continue;
    const ohneNummer = istObjekt(urteil) ? t("urteilNummer") : t("urteilKeines");
    fremd.push({ nummer, eintrag: istText(urteil?.eintrag) ? urteil.eintrag : null, grund: nummer === null ? ohneNummer : t("urteilFremd") });
  }
  return { jeSache, fremd };
}

// ============================================================
// consolidate apply --human: pruefen
// ============================================================

/** Wie ein Eintrag am Ende dieses Aufraeumens steht. */
const AUSGANG = Object.freeze({ entschieden: "entschieden", beantwortet: "beantwortet", mensch: "mensch", unbeurteilt: "unbeurteilt" });
const mensch = (grund = null) => ({ ausgang: AUSGANG.mensch, grund });
const unbeurteilt = (grund) => ({ ausgang: AUSGANG.unbeurteilt, grund });
const istErledigt = ({ ausgang }) => ausgang === AUSGANG.entschieden || ausgang === AUSGANG.beantwortet;

const gleicheLabels = (a, b) => a.length === b.length && a.every((l) => b.includes(l));
const gleicherKopf = (a, b) => a.titel === b.titel && a.spalte === b.spalte && gleicheLabels(a.labels, b.labels);

const gleicheListe = (a = [], b = []) => a.length === b.length && a.every((wert, i) => wert === b[i]);

/** Ob Karte, Eintrag und die Antwort dazu noch so stehen wie im Plan, den das Modell vor sich hatte. */
function wieGeplant({ karte, eintrag }, plan) {
  const damals = plan.karten.find((k) => k.nummer === karte.nummer);
  return damals !== undefined && gleicherKopf(damals, karte)
    && damals.eintraege.some((e) => e.schluessel === eintrag.schluessel && e.fassung === eintrag.fassung && gleicheListe(e.antwort?.kennungen, eintrag.antwort?.kennungen));
}

/** Der Text der Karte mit dem entschiedenen Eintrag; laesst er sich nicht eindeutig setzen, wirft es. */
const mitEntscheidung = ({ titel, spalte, text: body }, schluessel, ki) =>
  eintragSetzen({ title: titel, body, status: spalte }, schluessel, { ki, ...(schluessel === null ? {} : { abgehakt: true }) });

/** Der Grund, aus dem sich Haken und Folgezeile nicht schreiben liessen, sonst `null`; so steht nie ein Kommentar ohne sie da. */
function schreibMangel({ karte, eintrag }, ki) {
  if (eintrag.schluessel !== null && schwaerzen(eintrag.schluessel) !== eintrag.schluessel) return t("schluesselGeheim");
  try {
    mitEntscheidung(karte, eintrag.schluessel, ki);
    return null;
  } catch (e) {
    return e.message;
  }
}

/** Ein Zeitpunkt in Millisekunden; kennt die Tafel nur den Tag, gilt sein Ende. Unlesbar ist `NaN`. */
const spaetestens = (zeit) => Date.parse(/^\d{4}-\d{2}-\d{2}$/.test(zeit ?? "") ? `${zeit}T23:59:59.999Z` : zeit);

/** Wann die Karte angelegt wurde: aus ihrem Verlauf, sonst aus der Karte selbst. */
async function anlageZeit(tafel, nummer) {
  const verlaeufe = await verlaeufeLesen(tafel, [nummer]);
  const ausVerlauf = verlaeufe[nummer]?.find((e) => e?.type === "CREATED")?.createdAt;
  return spaetestens(ausVerlauf ?? (await tafel.getIssue(nummer)).created);
}

/**
 * Die Aufgabe hinter einem Befund (A6): `{ durch, beleg }`, wenn sie noch offen ist oder erledigt und ihr
 * veroeffentlichter Commit juenger ist als die Karte; sonst der Ausgang des Eintrags.
 */
async function behebungPruefen({ karte }, { durch }, { tafel, wurzel, takt, standHolenEinmal }) {
  const nummer = nummerLesen(durch);
  if (nummer === null) return mensch(t("ohneAufgabe"));
  // Kommentar-Herkunft: egal -- gelesen werden nur Titel und Spalte, die Kommentare wertet niemand aus
  const aufgabe = await mitWiederholung(() => karteMitSpalte(tafel, nummer), takt);
  const istAufgabe = aufgabe !== null && nummer !== karte.nummer && aufgabe.spalte !== null && [null, "task"].includes(erkennePraefix(aufgabe.titel));
  if (!istAufgabe) return mensch(t("keineAufgabe", { nummer }));
  if (aufgabe.spalte !== "done") return { durch: nummer, beleg: t("aufgabeLiegtVor", { nummer }) };
  const stand = await standHolenEinmal();
  // Ohne Netz ist nichts entschieden: Der Eintrag wird beim naechsten Mal neu beurteilt.
  if (stand.grund !== undefined) return unbeurteilt(stand.grund);
  const seit = await mitWiederholung(() => anlageZeit(tafel, karte.nummer), takt);
  const fund = nachherBehobenMessen({ repoRoot: wurzel, commit: stand.commit, nummer, seit });
  return fund.ergebnis === BELEGT ? { durch: nummer, beleg: fund.beleg } : mensch(fund.grund);
}

const ohnePraefixe = (titel) => titel.replace(/^(?:\s*\[[^\]]*\])+\s*/, "");
/** Der Titel einer neuen Aufgabe ohne Praefixe: Welche Art Karte entsteht, bestimmt nie der Entwurf. */
const entwurfTitel = ({ titel }) => (istText(titel) ? kartentitelKuerzen(ohnePraefixe(einzeilig(titel))) : "");
const umfangVon = ({ umfang }) => UMFANG_WERT.exec(String(umfang ?? "").trim())?.[1] ?? null;

/** Das erste Feld, das dem Entwurf fehlt oder nicht passt, sonst `undefined`. */
function entwurfLuecke(entwurf) {
  const passt = {
    titel: entwurfTitel(entwurf) !== "", aufgabe: istText(entwurf.aufgabe), akzeptanzkriterium: istText(entwurf.akzeptanzkriterium),
    umfang: umfangVon(entwurf) !== null, stufe: AUFGABENSTUFEN.includes(entwurf.stufe),
  };
  return Object.keys(passt).find((feld) => !passt[feld]);
}

/**
 * Ein Text des Entwurfs fuer einen Abschnitt der Aufgabe. Den Entwurf praegt der Kartentext, den jeder schreiben
 * kann: Eine Ueberschrift oder eine feste Zeile wie `Plan:` darin wird zum Zitat und wirkt nicht.
 */
function entwurfText(inhalt) {
  const imFence = fenceLauf();
  return glatt(schwaerzen(inhalt)).trim().split("\n").map((z) => {
    const ueberschrift = !imFence(z) && /^ {0,3}#{1,2}[ \t]/.test(z);
    return ueberschrift || erkenneMarker(z) !== null ? `> ${z.trimStart()}` : z;
  }).join("\n");
}

/** Der Text der neuen Aufgabe in den vier Abschnitten; `anlass` sagt, warum es sie gibt. */
function aufgabeText({ karte, eintrag }, entwurf, anlass, config) {
  const sprache = prozessSprache();
  const h = (sache) => `## ${ueberschriftName(sache, sprache)}`;
  const zeile = (sache, wert) => `${markerName(sache, sprache)} ${wert}`;
  const quelle = eintrag.schluessel === null ? [] : [`> ${einzeilig([eintrag.schluessel, eintrag.text].join(" — "))}`, ""];
  return [
    h("kontext"), t("aufgabeEinleitung", { karte: `#${karte.nummer}` }), "", ...quelle, anlass, "",
    zeile("ausMeldung", herkunftVon({ karte, eintrag }).zeile),
    zeile("autorModell", process.env.KIT_AGENT_MODEL?.trim() || "unbekannt"),
    zeile("umfang", t("aufgabeZeilen", { zahl: umfangVon(entwurf) })),
    ...umfangUndStufe(config, sprache, { sitzungsumfang: t("aufgabeUmfang"), stufe: entwurf.stufe, stufengrund: t("aufgabeStufengrund") }), "",
    h("aufgabe"), entwurfText(entwurf.aufgabe), "",
    h("akzeptanzkriterium"), entwurfText(entwurf.akzeptanzkriterium), "",
    h("abhaengigkeiten"), "Keine.", "",
  ].join("\n");
}

/** Prueft den Entwurf, bevor etwas geschrieben ist: `{ aufgabe: { titel, inhalt } }` oder `{ mangel }`. */
function aufgabeEntwerfen(sache, { entwurf }, anlass, { config, wurzel }) {
  const abweisen = (grund) => ({ mangel: t("ohneNeueAufgabe", { grund }) });
  if (entwurf === undefined) return abweisen(t("entwurfFehlt"));
  const feld = entwurfLuecke(entwurf);
  if (feld !== undefined) return abweisen(t("entwurfFeld", { feld }));
  const projekt = wirksameEinstellungen(config(), ausgabe({ wurzel }));
  const [titel, inhalt] = [entwurfTitel(entwurf), aufgabeText(sache, entwurf, anlass, projekt)];
  if (inhalt.length > TEXT_MAX) return abweisen(t("entwurfZuLang", { zeichen: inhalt.length, grenze: TEXT_MAX }));
  const { verstoesse } = pruefeForm(inhalt, `${praefix("task")} ${titel}`, projekt, [], wurzel);
  if (verstoesse.length > 0) return abweisen(verstoesse.map((v) => `${v.gate}: ${v.meldung}`).join(" "));
  return { aufgabe: { titel, inhalt } };
}

/** Prueft ein Urteil „aufgabe“ zu einer Grenze: `{ behebung }` mit der Aufgabe oder der Ausgang des Eintrags. */
function grenzePruefen(sache, urteil, lauf) {
  const { aufgabe, mangel } = aufgabeEntwerfen(sache, urteil, t("aufgabeGrenze"), lauf);
  return mangel === undefined ? { behebung: aufgabe } : mensch(mangel);
}

/** Prueft ein Urteil, das den Eintrag abhakt: `{ entscheidung }` mit fertigen Texten oder der Ausgang des Eintrags. */
async function entscheidungPruefen(sache, urteil, lauf) {
  const mangel = pflichtMangel(urteil);
  if (mangel !== null) return mensch(mangel);
  const [satz, grund, rueckweg] = [urteil.satz, urteil.grund, urteil.rueckweg].map(einzeilig);
  const ki = { zeitpunkt: lauf.daten.beginn, satz };
  const nichtSchreibbar = schreibMangel(sache, ki);
  if (nichtSchreibbar !== null) return mensch(nichtSchreibbar);
  if (urteil.weg === WEGE.aufgabe) {
    const { aufgabe, mangel: ohne } = aufgabeEntwerfen(sache, urteil, t("aufgabeAnlass", { satz, grund }), lauf);
    return ohne === undefined ? { entscheidung: { satz, grund, rueckweg, ki, aufgabe } } : mensch(ohne);
  }
  if (sache.eintrag.klasse !== KLASSEN.befund) return { entscheidung: { satz, grund, rueckweg, ki } };
  const behebung = await behebungPruefen(sache, urteil, lauf);
  return behebung.durch === undefined ? behebung : { entscheidung: { satz, grund, rueckweg, ki, ...behebung } };
}

// ============================================================
// consolidate apply --human: die Vorlage fuer den Menschen (A10)
// ============================================================

const FRAGE_FELDER = new Set(["frage", "moeglichkeiten", "empfehlung", "keineEmpfehlung", "einzelheiten"]);
const ANLEITUNG_FELDER = new Set(["anlass", "schritte", "eingabe", "einzelheiten"]);
const MOEGLICHKEIT_FELDER = new Set(["name", "folge", "wirkung", "entwurf"]);
const WIRKUNGEN = Object.freeze({ schliessen: "schliessen", aufgabe: "aufgabe" });

/** Ein Text des Urteils in einer Zeile und geschwaerzt; was kein Text ist, gilt als leer. */
const satzVon = (wert) => (typeof wert === "string" ? einzeilig(wert) : "");
const fremdesFeld = (objekt, felder) => Object.keys(objekt).find((f) => !felder.has(f));

/** Was aus der Moeglichkeit `wahl` folgt: `{ wirkung }` mit fertigem Entwurf oder `{ mangel }`. Andere Wirkungen gibt es nicht. */
function wirkungPruefen(sache, moeglichkeit, wahl, lauf) {
  const abweisen = (grund) => ({ mangel: t("vorlageWirkung", { nummer: wahl, grund }) });
  const { wirkung, entwurf, name } = moeglichkeit;
  const feld = fremdesFeld(moeglichkeit, MOEGLICHKEIT_FELDER);
  if (feld !== undefined) return abweisen(t("urteilFeld", { feld: einzeilig(feld) }));
  if (wirkung === WIRKUNGEN.schliessen && entwurf === undefined) return { wirkung: { wahl, wirkung } };
  if (wirkung !== WIRKUNGEN.aufgabe || !istObjekt(entwurf)) return abweisen(t("wirkungForm"));
  const fremd = entwurfFeldFremd(entwurf);
  if (fremd !== null) return abweisen(fremd);
  const { aufgabe, mangel } = aufgabeEntwerfen(sache, { entwurf }, t("aufgabeAntwort", { wahl: satzVon(name) }), lauf);
  return mangel === undefined ? { wirkung: { wahl, wirkung, entwurf: aufgabe } } : abweisen(mangel);
}

/** Eine Entscheidung als `{ punkt, wirkung }` oder `{ mangel }`. */
function fragePruefen(sache, vorlage, lauf) {
  const roh = Array.isArray(vorlage.moeglichkeiten) ? vorlage.moeglichkeiten : [];
  if (!roh.every(istObjekt)) return { mangel: t("vorlageFeld", { feld: "moeglichkeiten" }) };
  const { empfehlung, keineEmpfehlung } = vorlage;
  const frage = {
    frage: satzVon(vorlage.frage), moeglichkeiten: roh.map((m) => ({ name: satzVon(m.name), folge: satzVon(m.folge) })),
    ...(istObjekt(empfehlung) ? { empfehlung: { nummer: empfehlung.nummer, grund: satzVon(empfehlung.grund) } } : {}),
    ...(keineEmpfehlung === undefined ? {} : { keineEmpfehlung: satzVon(keineEmpfehlung) }),
  };
  const verstoesse = frageFormFehler(frage);
  if (verstoesse.length > 0) return { mangel: verstoesse.join(" ") };
  const wirkungen = roh.map((m, i) => wirkungPruefen(sache, m, i + 1, lauf));
  const mangel = wirkungen.find((w) => w.mangel !== undefined);
  if (mangel !== undefined) return mangel;
  const empfohlen = frage.empfehlung?.nummer;
  return {
    punkt: {
      nr: 1, frage: frage.frage,
      ...(empfohlen === undefined ? { grund: frage.keineEmpfehlung } : { empfehlung: frage.moeglichkeiten[empfohlen - 1].name, grund: frage.empfehlung.grund }),
      optionen: frage.moeglichkeiten.map(({ name, folge }, i) => ({ text: name, hinweis: folge, ...(i + 1 === empfohlen ? { empfohlen: true } : {}) })),
    },
    wirkung: wirkungen.map((w) => w.wirkung),
  };
}

/** Ein Handgriff als `{ punkt, wirkung }` oder `{ mangel }`: die Schritte in der Frage und allein „Erledigt“. */
function anleitungPruefen({ anlass, schritte, eingabe = false, einzelheiten }) {
  const saetze = Array.isArray(schritte) ? schritte.map((s) => satzVon(s).replace(/^\d+[.)]\s+/, "")) : [];
  const passt = {
    anlass: satzVon(anlass) !== "", schritte: saetze.length > 0 && saetze.every((s) => s !== ""), eingabe: typeof eingabe === "boolean",
    einzelheiten: eingabe !== true || istText(einzelheiten),
  };
  const feld = Object.keys(passt).find((f) => !passt[f]);
  if (feld !== undefined) return { mangel: t("vorlageFeld", { feld }) };
  const einleitung = [satzVon(anlass), ...(eingabe ? [t("poEingabe")] : [])].join(" ");
  const liste = saetze.map((s, i) => `${i + 1}. ${s}`).join("\n");
  return {
    punkt: {
      nr: 1, frage: `${einleitung}\n\n${liste}`, grund: t("poHandgriffGrund"),
      optionen: [{ text: t("poHandgriffErledigt"), hinweis: t("poHandgriffFolge") }],
    },
    wirkung: [{ wahl: 1, wirkung: WIRKUNGEN.schliessen }],
  };
}

/** Prueft die Vorlage eines Urteils: `{ punkt, wirkung, einzelheiten }` oder `{ mangel }`. */
function vorlagePruefen(sache, { weg, vorlage }, wege, lauf) {
  if (!istObjekt(vorlage)) return { mangel: t("vorlageFehlt") };
  const art = Object.hasOwn(vorlage, "schritte") ? WEGE.handgriff : WEGE.frage;
  // „Erledigt“ schloesse sonst eine Grenze oder einen Sicherheitsbefund, ueber die der Mensch entscheiden soll.
  if (!wege.includes(art) || ([WEGE.frage, WEGE.handgriff].includes(weg) && weg !== art)) return { mangel: t("vorlageArt") };
  const feld = fremdesFeld(vorlage, art === WEGE.frage ? FRAGE_FELDER : ANLEITUNG_FELDER);
  if (feld !== undefined) return { mangel: t("urteilFeld", { feld: `vorlage.${einzeilig(feld)}` }) };
  if (vorlage.einzelheiten !== undefined && typeof vorlage.einzelheiten !== "string") return { mangel: t("vorlageFeld", { feld: "einzelheiten" }) };
  const geprueft = art === WEGE.frage ? fragePruefen(sache, vorlage, lauf) : anleitungPruefen(vorlage);
  if (geprueft.mangel !== undefined) return geprueft;
  const [begriff] = begriffeIn(geprueft.punkt.frage, prozessSprache());
  if (begriff !== undefined) return { mangel: t("vorlageBegriff", { begriff }) };
  const fertig = { ...geprueft, einzelheiten: vorlage.einzelheiten ?? "" };
  const { length: zeichen } = rueckfrageText(sache, fertig);
  return zeichen > TEXT_MAX ? { mangel: t("vorlageZuLang", { zeichen, grenze: TEXT_MAX }) } : fertig;
}

/**
 * Der Ausgang mit der Vorlage des Urteils, wenn die Sache beim Menschen bleibt oder zu ihrer Grenze eine Aufgabe
 * entsteht. Auch eine Entscheidung darf eine mitbringen: Traegt sie nicht, geht gleich die Frage an den Menschen.
 * Mit einer mangelhaften gilt der Eintrag als nicht beurteilt, und es entsteht nichts.
 */
function mitVorlage(sache, urteil, wege, ausgang, lauf) {
  if (urteil.vorlage === undefined || (ausgang.ausgang !== AUSGANG.mensch && ausgang.behebung === undefined)) return ausgang;
  const vorlage = vorlagePruefen(sache, urteil, wege, lauf);
  return vorlage.mangel === undefined ? { ...ausgang, vorlage } : unbeurteilt([ausgang.grund, vorlage.mangel].filter(Boolean).join(" "));
}

/** So viel steht hoechstens aus dem Eintrag selbst unter den Einzelheiten; ganz steht er an der Karte. */
const QUELLE_MAX = 4000;

/** Der Text der Rueckfrage ohne ihren Kopf. Fremder Text steht als Zitat: Feste Zeilen und Bloecke darin wirken nicht. */
function rueckfrageText({ eintrag: { schluessel, text: satz, folgezeilen, fassung } }, { punkt, wirkung, einzelheiten }) {
  const zeile = (sache, wert) => `${markerName(sache, prozessSprache())} ${wert}`;
  const block = (kennung, inhalt) => ["```json " + kennung, JSON.stringify(inhalt), "```", ""];
  const quelle = schluessel === null ? "" : schwaerzen([`${schluessel} — ${satz}`, ...folgezeilen].join("\n")).slice(0, QUELLE_MAX);
  return [
    ...(schluessel === null ? [] : [zeile("eintrag", schluessel)]), zeile("fassung", fassung), "",
    ...block("kit-vorlage", [punkt]),
    `### ${markerName("einzelheiten", prozessSprache())}`, "",
    ...[quelle, einzelheiten].filter(istText).flatMap((inhalt) => [...zitat(inhalt), ""]),
    ...block("kit-wirkung", wirkung),
  ].join("\n");
}

const STAND_TEXT = Object.freeze({
  backlog: "poStandBacklog", ready: "poStandReady", in_progress: "poStandInArbeit", in_review: "poStandAbnahme", done: "poStandErledigt",
});

/** Der Punkt, dessen Frage die schon vorhandene Aufgabe und ihren Stand nennt; steht der Satz schon da, bleibt er einmal. */
function mitAufgabenSatz(punkt, nummer, stand) {
  if (nummer === undefined) return punkt;
  const satz = t("poFrageAufgabe", { nummer, stand: t(STAND_TEXT[stand] ?? "poStandUnbekannt") });
  if (punkt.frage.includes(satz)) return punkt;
  const [erster, ...rest] = punkt.frage.split("\n");
  return { ...punkt, frage: [`${erster} ${satz}`, ...rest].join("\n") };
}

/** Der Grund, aus dem sich ein Eintrag nicht eindeutig an der Karte befragen laesst, sonst `null`. */
function frageMangel({ karte, eintrag: { schluessel } }) {
  if (schluessel !== null && schwaerzen(schluessel) !== schluessel) return t("schluesselGeheim");
  return eintraegeJetzt(karte).filter((e) => e.schluessel === schluessel).length > 1 ? t("schluesselMehrfach") : null;
}

/**
 * Legt die Vorlage als Rueckfrage an die Karte und ersetzt dabei die aeltere desselben Eintrags. Vor jedem Versuch
 * liest es die Karte neu: Steht die Rueckfrage zu dieser Fassung schon da, entsteht keine zweite. Ohne den Teil
 * `hosting` schreibt es nichts, die Frage steht dann nur im Bericht (`imBericht`).
 */
async function frageStellen(sache, { vorlage, ...ausgang }, lauf) {
  const { karte: { nummer }, eintrag } = sache;
  const { fragen: { hosting, gekennzeichnet }, tafel, takt } = lauf;
  const aufgabe = ausgang.aufgabe ?? eintrag.aufgabe;
  const punkt = mitAufgabenSatz(vorlage.punkt, aufgabe, aufgabe === eintrag.aufgabe ? eintrag.aufgabeStand : "backlog");
  if (hosting === null) return { ...ausgang, frage: punkt, imBericht: true };
  const ohne = frageMangel(sache);
  if (ohne !== null) return { ...ausgang, grund: ohne, frage: punkt, imBericht: true };
  const inhalt = rueckfrageText(sache, { ...vorlage, punkt });
  const grund = await mitWiederholung(async () => {
    // Kommentar-Herkunft: geprueft in rueckfragenVon -- eine Rueckfrage zaehlt nur mit vomKit; ohne Kennzeichnung der Tafel fuehrt eine fremde nur zum Menschen
    const frisch = await karteMitSpalte(tafel, nummer);
    const dagegen = eintragGeaendert(frisch, sache, false);
    if (dagegen !== null) return dagegen;
    const lage = lageZu(rueckfragenVon(frisch.kommentare, lauf.fragen), eintrag.schluessel);
    if (!giltNoch(lage, sache, lauf.fragen)) await hosting.rueckfrageAblegen(tafel, { id: nummer, text: inhalt, ersetzt: lage?.rueckfrage.kennung ?? null, sprache: prozessSprache() });
    return null;
  }, takt);
  return grund === null ? { ...ausgang, frage: punkt, imBericht: !gekennzeichnet } : unbeurteilt(grund);
}

/** Prueft das Urteil zu einer Antwort in eigenen Worten: `{ einarbeitung: { satz, neue } }` oder der Ausgang des Eintrags. */
function antwortPruefen(sache, urteil, lauf) {
  if (!istText(urteil.satz)) return unbeurteilt(t("ohneSatz"));
  const satz = einzeilig(urteil.satz);
  if (urteil.weg !== WEGE.aufgabe) return { einarbeitung: { satz, neue: null } };
  const { aufgabe, mangel } = aufgabeEntwerfen(sache, urteil, t("aufgabeAntwort", { wahl: satzVon(sache.eintrag.antwort.text) }), lauf);
  return mangel === undefined ? { einarbeitung: { satz, neue: aufgabe } } : unbeurteilt(mangel);
}

/** Der Ausgang eines Eintrags nach seinen Urteilen, oder was noch zu schreiben ist: `{ entscheidung }`, `{ behebung }` oder `{ einarbeitung }`. */
async function sachePruefen(sache, urteile, lauf) {
  const { eintrag } = sache;
  if (eintrag.stand === LIEGT_BEIM_MENSCHEN) return mensch();
  if (urteile.length !== 1) return unbeurteilt(t(urteile.length === 0 ? "urteilFehlt" : "urteilDoppelt"));
  const [urteil] = urteile;
  const mangel = formMangel(urteil, eintrag.klasse);
  if (mangel !== null) return unbeurteilt(mangel);
  if (!wieGeplant(sache, lauf.plan)) return unbeurteilt(t("geaendert"));
  // Die Wege von jetzt, nicht die aus der Datei: Seither kann eine Sperre dazugekommen sein.
  const wege = wegeNachUrteil(eintrag, urteil);
  if (!wege.includes(urteil.weg)) {
    return mitVorlage(sache, urteil, wege, mensch([t("wegVerboten", { weg: urteil.weg }), ...eintrag.sperren.map((s) => s.grund)].join(" ")), lauf);
  }
  if (eintrag.antwort !== undefined && [WEGE.entschieden, WEGE.aufgabe].includes(urteil.weg)) return antwortPruefen(sache, urteil, lauf);
  if (hakAb(urteil.weg, eintrag.klasse)) return mitVorlage(sache, urteil, wege, await entscheidungPruefen(sache, urteil, lauf), lauf);
  // Hier bleibt die Sache in jedem Fall beim Menschen: Ohne Vorlage saehe er sie nicht, darum ist sie Pflicht.
  if (urteil.vorlage === undefined) return unbeurteilt(t("vorlageFehlt"));
  return mitVorlage(sache, urteil, wege, urteil.weg === WEGE.aufgabe ? grenzePruefen(sache, urteil, lauf) : mensch(), lauf);
}

// ============================================================
// consolidate apply --human: schreiben (A7, A8)
// ============================================================

/** Der Kommentar `## KI hat entschieden`; jede Angabe steht in einer Zeile, damit keine eine eigene feste Zeile ergibt. */
function kommentarText({ eintrag }, { satz, grund, rueckweg, durch, beleg }) {
  const zeile = (sache, wert) => `${markerName(sache, prozessSprache())} ${wert}`;
  const merkmale = MERKMALE.map((m) => t("merkmalNein", { merkmal: t(MERKMAL_TEXT[m]) })).join(", ");
  return [
    markerName("kiEntschieden", prozessSprache()), "",
    ...(eintrag.schluessel === null ? [] : [zeile("eintrag", eintrag.schluessel)]),
    zeile("entscheidung", satz), zeile("warteGrund", grund), t("kommentarRueckweg", { rueckweg }), t("kommentarMerkmale", { merkmale }),
    ...(durch === undefined ? [] : [t("kommentarAufgabe", { nummer: durch }), zeile("beleg", einzeilig(beleg))]),
    zeile("fassung", eintrag.fassung), "",
    t(eintrag.schluessel === null ? "poZurueckKarte" : "poZurueckEintrag"),
  ].join("\n");
}

/** Der Grund, aus dem ein Schritt an dem eben gelesenen Eintrag ausbleibt, sonst `null`. `begonnen`: Der Kommentar der KI stammt von hier. */
function eintragGeaendert(frisch, { karte, eintrag }, begonnen) {
  if (frisch === null) return t("karteWeg");
  const jetzt = eintraegeJetzt(frisch).find((e) => e.schluessel === eintrag.schluessel);
  // Entschieden wird nur ein offener Eintrag; zu einer Grenze entsteht die Aufgabe auch an einem zurueckgeholten.
  const gleich = gleicherKopf(frisch, karte) && jetzt?.fassung === eintrag.fassung && !jetzt.abgehakt
    && standVon(jetzt, frisch.kommentare, begonnen) === eintrag.stand;
  return gleich ? null : t("geaendert");
}

/** Der Grund, aus dem die Karte nicht nach Done geht, sonst `null`. */
function karteNichtFertig(frisch, karte) {
  if (frisch === null) return t("karteWeg");
  if (!gleicherKopf(frisch, karte) || karte.zurueckgeholt !== null) return t("geaendert");
  return eintraegeJetzt(frisch).every((e) => (e.schluessel === null ? e.ki !== null : e.abgehakt)) ? null : t("nichtAlleAbgehakt");
}

/**
 * Fuehrt einen vorgemerkten Schritt aus und schreibt sein Ergebnis in den Zustand. Vor jedem Versuch liest er
 * die Karte frisch; `getan` erkennt nach einem Fehlversuch, auch dem eines abgebrochenen Aufraeumens, dass die
 * Tafel ihn doch ausgefuehrt hat. Liefert
 * `null` oder den Grund, aus dem er ausblieb. Antwortet die Tafel nicht, wirft es, und der Schritt bleibt offen.
 */
async function schrittGehen({ tafel, takt, speichern }, schritt, { pruefen, getan, schreiben }) {
  let versucht = schritt.vorher !== null;
  schritt.vorher = zeitpunkt();
  speichern();
  const grund = await mitWiederholung(async () => {
    // Kommentar-Herkunft: geprueft in entscheidungSchreiben -- den eigenen Kommentar erkennt `getan` dort nur mit vomKit; in den uebrigen Schritten fuehrt ein fremder nur zum Menschen
    const frisch = await karteMitSpalte(tafel, schritt.karte);
    if (versucht && frisch !== null && getan(frisch)) return null;
    versucht = true;
    const dagegen = await pruefen(frisch);
    if (dagegen === null) await schreiben(frisch);
    return dagegen;
  }, takt);
  Object.assign(schritt, { nachher: zeitpunkt(), ergebnis: grund ?? GETAN });
  speichern();
  return grund;
}

/** Ein noch offener Schritt zu einem Eintrag. */
const neuerSchritt = ({ daten }, { karte, eintrag }, schritt, mehr = {}) => ({
  lauf: daten.lauf, karte: karte.nummer, eintrag: eintrag.schluessel, schritt, fassung: eintrag.fassung, stand: eintrag.stand,
  kopf: { titel: karte.titel, spalte: karte.spalte, labels: karte.labels }, ...mehr, vorher: null, nachher: null, ergebnis: null,
});

/** Nimmt Schritte in den Zustand; ein neues Urteil zum selben Eintrag loest ab, was ein abgebrochenes Aufraeumen davon offen liess. */
function vormerken({ daten, speichern }, neue) {
  daten.schritte = [...daten.schritte.filter((alt) => !neue.some((s) => alt.ergebnis === null && alt.karte === s.karte && alt.eintrag === s.eintrag)), ...neue];
  speichern();
}

/** Merkt die Schritte einer Entscheidung vor; `letzte` heisst, dass danach kein Eintrag der Karte mehr offen ist. */
function schritteVormerken(lauf, sache, entscheidung, letzte) {
  const { aufgabe, ...angaben } = entscheidung;
  const schritte = {
    // Der Kommentar nennt die Nummer der Aufgabe: Bis sie feststeht, traegt das Anlegen die Angaben fuer ihn.
    anlegen: aufgabe === undefined ? null : neuerSchritt(lauf, sache, ANLEGEN, { ...aufgabe, aufgabe: null, entscheidung: angaben }),
    kommentieren: neuerSchritt(lauf, sache, "kommentieren", { inhalt: aufgabe === undefined ? kommentarText(sache, entscheidung) : null }),
    abhaken: neuerSchritt(lauf, sache, "abhaken", { ki: entscheidung.ki, grund: entscheidung.grund, durch: entscheidung.durch ?? null }),
    bewegen: letzte ? neuerSchritt(lauf, sache, "bewegen", { eintrag: null }) : null,
  };
  vormerken(lauf, Object.values(schritte).filter((s) => s !== null));
  return schritte;
}

const WORTLAUT = abschnittsTitel("aufgabe", "akzeptanzkriterium");
/** Was eine Aufgabe verlangt: Titel, `## Aufgabe` und `## Akzeptanzkriterium`. Der Kontext sagt nur, woher sie kommt. */
function wortlautVon(titel, inhalt) {
  const { abschnitte } = zerlegeAbschnitte(inhalt, { mitCode: true });
  return [ohnePraefixe(titel).trim(), ...WORTLAUT.map((name) => glatt(abschnitte.find((a) => a.titel === name)?.zeilen.join("\n") ?? "").trim())];
}

/** Die vorhandene Aufgabe `nummer`, wenn sie etwas anderes verlangt als der Entwurf des Schritts, sonst `null` (Issue #3958). */
async function abweichendeAufgabe(nummer, { titel, inhalt }, { tafel }) {
  // Kommentar-Herkunft: egal -- gesucht wird dahinter nur der gleiche Vermerk; ein fremder erspart nur den zweiten
  const aufgabe = await karteMitSpalte(tafel, nummer);
  if (aufgabe === null) return { nummer, spalte: null };
  return gleicheListe(wortlautVon(aufgabe.titel, aufgabe.text), wortlautVon(titel, inhalt)) ? null : aufgabe;
}

/** Gibt der noch nicht freigegebenen Aufgabe den gewaehlten Entwurf; ihr bisheriger Text steht vorher als Kommentar an ihr. */
async function aufgabeAnpassen({ nummer, titel, text: bisher, kommentare }, schritt, { tafel }) {
  const vermerk = [t("aufgabeAngepasst", { karte: `#${schritt.karte}` }), "", ...zitat(`${titel}\n\n${bisher}`)].join("\n");
  if (!kommentare.some((k) => glatt(k.text).trim() === vermerk.trim())) await tafel.commentIssue(nummer, vermerk);
  await tafel.updateIssue(nummer, { title: `${praefix("task")} ${schritt.titel}`, body: schritt.inhalt });
}

/**
 * Legt die Aufgabe eines Eintrags an oder nimmt die, die schon vorliegt (A8). Vor jedem Versuch sucht es neu: Nicht
 * jede Tafel kennt den Schluessel, und ein Fehlversuch kann sie doch angelegt haben. `pruefen` nennt an der frisch
 * gelesenen Karte den Grund, aus dem keine entstehen darf, sonst `null`; `beiNummer(nummer)` laeuft, bevor der Schritt als getan gilt. Mit
 * `angleichen` hat der Mensch den Entwurf gewaehlt: Verlangt die vorhandene Aufgabe etwas anderes, bekommt sie ihn, solange sie im
 * Backlog liegt; danach bleibt sie, und das ist der Grund (Issue #3958). Liefert `null` oder den Grund, aus dem keine entstand.
 */
function aufgabeSchreiben(sache, schritt, pruefen, lauf, { beiNummer = () => {}, angleichen = false } = {}) {
  const { zeile, kennung } = herkunftVon(sache);
  let versucht = false;
  let nummer = null;
  let abweichend = null;
  return schrittGehen(lauf, schritt, {
    pruefen: async (frisch) => {
      const dagegen = pruefen(frisch);
      if (dagegen !== null) return dagegen;
      nummer = aufgabenJeMeldung(await auftragAlleKarten(lauf.tafel, new Map())).get(zeile) ?? null;
      abweichend = angleichen && nummer !== null ? await abweichendeAufgabe(nummer, schritt, lauf) : null;
      if (abweichend === null || abweichend.spalte === "backlog") return null;
      return t("poAntwortAufgabe", { nummer, stand: t(STAND_TEXT[abweichend.spalte] ?? "poStandUnbekannt") });
    },
    getan: () => false,
    schreiben: async () => {
      if (abweichend !== null) await aufgabeAnpassen(abweichend, schritt, lauf);
      const neu = nummer === null || versucht;
      if (nummer === null) {
        versucht = true;
        const { angelegt } = await karteAnlegen(lauf.tafel, { title: schritt.titel, body: schritt.inhalt, art: "task", "idempotency-key": kennung });
        nummer = nummerVon(angelegt.id);
      }
      schritt.aufgabe = nummer;
      if (neu) lauf.aufgaben.push({ nummer, titel: schritt.titel, sache });
      beiNummer(nummer);
    },
  });
}

/** Legt die Aufgabe zum Beheben einer Grenze an; der Eintrag bleibt offen beim Menschen und fuehrt ihre Nummer. */
async function grenzeBeheben(sache, behebung, lauf) {
  const schritt = neuerSchritt(lauf, sache, ANLEGEN, { ...behebung, aufgabe: null });
  vormerken(lauf, [schritt]);
  const grund = await aufgabeSchreiben(sache, schritt, (frisch) => eintragGeaendert(frisch, sache, false), lauf);
  if (grund !== null) return unbeurteilt(grund);
  return { ...mensch(t("grenzeMitAufgabe", { nummer: schritt.aufgabe })), aufgabe: schritt.aufgabe };
}

/** Legt die Aufgabe einer Entscheidung an und traegt sie in den Kommentar ein; ohne Aufgabe geschieht nichts. */
async function folgeaufgabe(sache, { anlegen, kommentieren, abhaken }, entscheidung, begonnen, lauf) {
  if (anlegen === null) return null;
  return aufgabeSchreiben(sache, anlegen, (frisch) => eintragGeaendert(frisch, sache, begonnen), lauf, { beiNummer: (nummer) => {
    Object.assign(entscheidung, { durch: nummer, beleg: t("aufgabeEntstand", { nummer }) });
    kommentieren.inhalt = kommentarText(sache, entscheidung);
    abhaken.durch = nummer;
  } });
}

/** Kommentar, dann Haken und Folgezeile; der Kommentar ist `null`, wenn er schon steht, und als eigener gilt er nur mit `vomKit` (Issue #3944). Liefert `null` oder den Grund, aus dem der Eintrag offen blieb. */
async function entscheidungSchreiben(sache, { kommentieren, abhaken }, begonnen, lauf) {
  const { karte: { nummer }, eintrag: { schluessel, fassung } } = sache;
  const grund = kommentieren === null ? null : await schrittGehen(lauf, kommentieren, {
    pruefen: (frisch) => eintragGeaendert(frisch, sache, begonnen),
    getan: (frisch) => frisch.kommentare.some((k) => k.vomKit && glatt(k.text).trim() === glatt(kommentieren.inhalt).trim()),
    schreiben: () => lauf.tafel.commentIssue(nummer, kommentieren.inhalt, ["consolidate-human", kommentieren.lauf, nummer, fassung].join("-")),
  });
  return grund ?? await schrittGehen(lauf, abhaken, {
    pruefen: (frisch) => eintragGeaendert(frisch, sache, true),
    getan: (frisch) => eintraegeJetzt(frisch).some((e) => e.schluessel === schluessel && e.ki?.satz === abhaken.ki.satz && (schluessel === null || e.abgehakt)),
    schreiben: (frisch) => lauf.tafel.updateIssue(nummer, { body: mitEntscheidung(frisch, schluessel, abhaken.ki) }),
  });
}

/** Schliesst die noch offenen der Schritte mit dem Grund, aus dem sie ausbleiben. */
function schliessen(schritte, grund, { speichern }) {
  for (const s of schritte) if (s !== null) s.ergebnis ??= grund;
  speichern();
}

/** Zieht eine Karte, deren Eintraege alle abgehakt sind, nach Done; liefert `null` oder den Grund, aus dem sie bleibt. */
const karteZiehen = (karte, schritt, lauf) => schrittGehen(lauf, schritt, {
  pruefen: (frisch) => karteNichtFertig(frisch, karte),
  getan: (frisch) => frisch.spalte === "done",
  schreiben: () => lauf.tafel.moveIssue(karte.nummer, "done"),
});

/** Schreibt eine Entscheidung und zieht mit der letzten die Karte nach Done; liefert den Ausgang des Eintrags. */
async function entscheiden(sache, entscheidung, letzte, lauf) {
  const { karte, eintrag } = sache;
  const { nummer } = karte;
  const begonnen = lauf.daten.schritte.some((s) => s.karte === nummer && s.eintrag === eintrag.schluessel && entscheidungOffen(s));
  const schritte = schritteVormerken(lauf, sache, entscheidung, letzte);
  const grund = await folgeaufgabe(sache, schritte, entscheidung, begonnen, lauf) ?? await entscheidungSchreiben(sache, schritte, begonnen, lauf);
  if (grund !== null) {
    schliessen(Object.values(schritte), grund, lauf);
    return unbeurteilt(grund);
  }
  // Steht der Haken, ist entschieden, auch wenn der Zug danach scheitert.
  Object.assign(sache, { ausgang: AUSGANG.entschieden, entscheidung });
  if (letzte) {
    const bleibt = await karteZiehen(karte, schritte.bewegen, lauf);
    if (bleibt === null) lauf.erledigt.push(nummer);
    else lauf.hinweise.push({ nummer, eintrag: null, grund: bleibt });
  }
  return { ausgang: AUSGANG.entschieden, entscheidung };
}

/** Legt zu einer Grenze zuerst die Aufgabe an, damit die Frage sie nennt, und stellt dann die Frage. */
async function vorlegen(sache, { behebung, vorlage, ...ausgang }, lauf) {
  const bleibt = behebung === undefined ? ausgang : await grenzeBeheben(sache, behebung, lauf);
  return bleibt.ausgang === AUSGANG.mensch ? frageStellen(sache, { ...bleibt, vorlage }, lauf) : bleibt;
}

/** Geht die Eintraege einer Karte in ihrer Folge durch. */
async function karteDurchgehen(sachen, jeSache, lauf) {
  for (const sache of sachen) {
    let ausgang = await sachePruefen(sache, jeSache.get(sache), lauf); // eslint-disable-line no-await-in-loop -- NOSONAR S9382: einzeln und in fester Folge (A7)
    if (ausgang.entscheidung !== undefined) {
      const letzte = sachen.every((s) => s === sache || istErledigt(s));
      ausgang = await entscheiden(sache, ausgang.entscheidung, letzte, lauf); // eslint-disable-line no-await-in-loop -- NOSONAR S9382: gehoert zum Eintrag davor
      await lauf.takt.schlaf(lauf.takt.pausen.zwischen); // eslint-disable-line no-await-in-loop -- NOSONAR S9382: die Tafel drosselt Massenabrufe
    } else if (ausgang.einarbeitung !== undefined) {
      ausgang = await antwortUmsetzen(sache, ausgang.einarbeitung, lauf); // eslint-disable-line no-await-in-loop -- NOSONAR S9382: gehoert zum Eintrag davor
      await lauf.takt.schlaf(lauf.takt.pausen.zwischen); // eslint-disable-line no-await-in-loop -- NOSONAR S9382: die Tafel drosselt Massenabrufe
    } else if (ausgang.vorlage !== undefined) {
      ausgang = await vorlegen(sache, ausgang, lauf); // eslint-disable-line no-await-in-loop -- NOSONAR S9382: gehoert zum Eintrag davor
      await lauf.takt.schlaf(lauf.takt.pausen.zwischen); // eslint-disable-line no-await-in-loop -- NOSONAR S9382: die Tafel drosselt Massenabrufe
    }
    Object.assign(sache, ausgang);
  }
}

// ============================================================
// consolidate prepare --human: Abgebrochenes zu Ende fuehren (A7, A8)
// ============================================================

/** Holt die offenen Schritte eines Eintrags nach; liefert `null` oder den Grund, aus dem sie ausbleiben. */
async function eintragNachholen(schritte, lauf) {
  const [erster] = schritte;
  const von = (name) => schritte.find((s) => s.schritt === name) ?? null;
  const [anlegen, kommentieren, abhaken] = ["anlegen", "kommentieren", "abhaken"].map(von);
  const sache = { karte: { nummer: erster.karte, ...erster.kopf }, eintrag: { schluessel: erster.eintrag, fassung: erster.fassung, stand: erster.stand } };
  // An einer Grenze entstand nur die Aufgabe, eine Entscheidung gibt es dort nicht.
  if (abhaken === null) return aufgabeSchreiben(sache, anlegen, (frisch) => eintragGeaendert(frisch, sache, false), lauf);
  return await folgeaufgabe(sache, { anlegen, kommentieren, abhaken }, { ...anlegen?.entscheidung }, true, lauf)
    ?? await entscheidungSchreiben(sache, { kommentieren, abhaken }, true, lauf);
}

/**
 * Holt den Zug nach Done nach. Zeigt der Verlauf ihn schon und die Karte liegt trotzdem offen, hat der Mensch sie
 * danach zurueckgeholt: Eine frueher erledigte Karte haette die KI nie entschieden.
 */
async function zugNachholen(schritt, lauf) {
  const { karte: nummer, kopf } = schritt;
  const zurueckgeholt = await mitWiederholung(async () => {
    // Kommentar-Herkunft: egal -- gelesen werden nur Spalte und Verlauf, die Kommentare wertet niemand aus
    const frisch = await karteMitSpalte(lauf.tafel, nummer);
    if (frisch === null || frisch.spalte === "done") return null;
    return zurueckgeholtWeil(frisch, (await verlaeufeLesen(lauf.tafel, [nummer]))[nummer], () => null);
  }, lauf.takt);
  return karteZiehen({ nummer, ...kopf, zurueckgeholt }, schritt, lauf);
}

/** Holt die offenen Schritte einer Karte nach; bleibt ein Eintrag liegen, bleibt es auch die Karte. */
async function karteNachholen(schritte, lauf) {
  const zug = schritte.find((s) => s.schritt === "bewegen");
  let bleibt = null;
  for (const gruppe of Object.values(Object.groupBy(schritte.filter((s) => s !== zug), (s) => JSON.stringify(s.eintrag)))) {
    const grund = await eintragNachholen(gruppe, lauf); // eslint-disable-line no-await-in-loop -- NOSONAR S9382: einzeln und in fester Folge (A7)
    if (grund !== null) schliessen(gruppe, grund, lauf);
    bleibt ??= grund;
  }
  if (zug === undefined) return;
  if (bleibt === null) await zugNachholen(zug, lauf);
  else schliessen([zug], bleibt, lauf);
}

/** Fuehrt die offenen Schritte eines abgebrochenen Aufraeumens zu Ende; liefert den Zustand danach. Ohne sie schreibt es nichts. */
async function zuEndeFuehren(pfad, { tafel, takt }) {
  const zustand = zustandLesen(pfad);
  const offen = zustand.schritte.filter((s) => s.ergebnis === null);
  if (offen.length === 0) return zustand;
  const daten = zustandBeginnen(zustand);
  const lauf = { tafel, takt, daten, speichern: () => jsonErsetzen(pfad, daten), aufgaben: [] };
  for (const schritte of Object.values(Object.groupBy(offen, (s) => s.karte))) await karteNachholen(schritte, lauf); // eslint-disable-line no-await-in-loop -- NOSONAR S9382: Karte fuer Karte, die Tafel drosselt
  return zustandLesen(pfad);
}

/** Ob an einer offenen Sammelmeldung nur noch der Zug nach Done fehlt. Ohne Verlauf der Tafel ist nicht zu sehen, ob der Mensch sie zurueckholte: Dann bleibt sie. */
function nurZugFehlt(karte, verlauf) {
  const eintraege = eintraegeJetzt(karte);
  return istSammelmeldung(karte.titel) && eintraege.length > 0 && eintraege.every((e) => e.abgehakt)
    && zurueckgeholtWeil(karte, verlauf, () => t("zurueckKommentar")) === null;
}

/**
 * Zieht Sammelmeldungen nach Done, deren Eintraege alle abgehakt sind und die trotzdem offen liegen (Issue #3959): Die App
 * hakt ab und zieht in zwei Schritten, und der zweite kann ausbleiben. Der Zug steht vorher im Zustand, darum fuehrt ihn
 * nach einem Abbruch der naechste Aufruf aus, und der Bericht nennt die Karte. Liefert, ob es etwas zu ziehen gab.
 */
async function abgehakteZiehen(pfad, { karten, verlaeufe }, zustand, { tafel, takt }) {
  const fertige = karten.filter((k) => nurZugFehlt(k, verlaeufe[k.nummer]));
  if (fertige.length === 0) return false;
  const daten = zustandBeginnen(zustand);
  const lauf = { tafel, takt, daten, speichern: () => jsonErsetzen(pfad, daten) };
  for (const karte of fertige) {
    const { fassung } = eintraegeJetzt(karte).at(-1);
    const schritt = neuerSchritt(lauf, { karte, eintrag: { schluessel: null, fassung, stand: STAENDE.abgehakt } }, "bewegen");
    vormerken(lauf, [schritt]);
    await karteZiehen({ ...karte, zurueckgeholt: null }, schritt, lauf); // eslint-disable-line no-await-in-loop -- NOSONAR S9382: Karte fuer Karte, die Tafel drosselt
  }
  return true;
}

// ============================================================
// consolidate prepare --human: Zurueckgeholtes (A9)
// ============================================================

/**
 * Leert an einer zurueckgeholten Karte die Kaestchen, die die KI abgehakt hatte, und nimmt an jedem wieder offenen
 * Eintrag ihre Folgezeile weg. Damit geschieht es genau einmal: Ein Haken ohne diese Zeile ist der des Menschen,
 * und dass die KI entschieden hatte, sagt weiter ihr Kommentar. Liefert die Karte, wie sie danach dasteht.
 */
async function kaestchenLeeren(karte, verlauf, { tafel, takt }) {
  const alle = eintraegeJetzt(karte);
  const zurueckgeholt = karteZurueckgeholt(karte, verlauf) !== null;
  const betroffen = alle.filter((e) => e.schluessel !== null && e.ki !== null && (zurueckgeholt || !e.abgehakt)
    && kiHatKommentiert(e, karte.kommentare) && alle.filter((a) => a.schluessel === e.schluessel).length === 1);
  if (betroffen.length === 0) return karte;
  const danach = betroffen.reduce((k, e) => ({ ...k, text: eintragSetzen({ title: k.titel, body: k.text, status: k.spalte }, e.schluessel, { abgehakt: false, ki: null }) }), karte);
  return mitWiederholung(async () => {
    // Kommentar-Herkunft: egal -- gelesen werden nur Titel, Text, Kennzeichen und Spalte, die Kommentare wertet niemand aus
    const frisch = await karteMitSpalte(tafel, karte.nummer);
    if (frisch?.text === danach.text) return danach;
    // Der Mensch schreibt gerade an der Karte: Das naechste Aufraeumen nimmt sie wieder auf.
    if (frisch === null || !gleicherKopf(frisch, karte) || frisch.text !== karte.text) return karte;
    await tafel.updateIssue(karte.nummer, { body: danach.text });
    return danach;
  }, takt);
}

const wiederOffenKopf = (muster, nummer) => muster.wiederOffenKopf.replace("{nummer}", nummer);

/** Der Kommentar „Entscheidung wieder offen“ an der Aufgabe, die aus der Karte `nummer` entstand. */
export const wiederOffenText = (nummer) => [t("wiederOffenKopf", { nummer }), "", t("wiederOffenSatz", { karte: `#${nummer}` })].join("\n");

/** Ob ein Kommentar diesen Vermerk zur Karte `nummer` traegt, gleich in welcher Sprache und von wem. */
export const istWiederOffen = (inhalt, nummer) => glatt(inhalt).split("\n").some((z) => Object.values(TEXTE).some((muster) => z === wiederOffenKopf(muster, nummer)));

/** Vermerkt an jeder Aufgabe, die aus einer wieder offenen Entscheidung der Karte entstand, genau einmal, dass sie wieder offen ist. */
async function wiederOffenVermerken(karte, meldungen, { tafel, takt }) {
  const { nummer, kommentare } = karte;
  for (const eintrag of eintraegeJetzt(karte).filter((e) => !e.abgehakt && (e.ki !== null || kiHatKommentiert(e, kommentare)))) {
    const { zeile, kennung } = herkunftVon({ karte, eintrag });
    const aufgabe = meldungen.get(zeile);
    if (aufgabe === undefined) continue;
    await mitWiederholung(async () => { // eslint-disable-line no-await-in-loop -- NOSONAR S9382: nacheinander, die Tafel drosselt
      // Kommentar-Herkunft: egal -- ein fremder gleicher Vermerk erspart nur den zweiten; er sagt dasselbe, und niemand wertet ihn weiter aus
      const frisch = await karteLesen(tafel, aufgabe);
      if (frisch === null || frisch.kommentare.some((k) => istWiederOffen(k.text, nummer))) return;
      await tafel.commentIssue(aufgabe, wiederOffenText(nummer), `${kennung}-wieder-offen`);
    }, takt);
  }
}

// ============================================================
// consolidate answers: die Antwort des Menschen einarbeiten (A12, A13, E5)
// ============================================================

/** Wie oft die Karte schon nach Done ging; ohne Verlauf 0. */
const zuegeNachDone = (verlauf = []) => verlauf.filter((e) => e?.type === "MOVED" && String(e.columnKey).toLowerCase() === "done").length;

const schrittVon = (vorgang, name) => vorgang.schritte.find((s) => s.schritt === name);

/**
 * Nimmt einen Vorgang in den Zustand, mit allen Schritten vor dem ersten Schreiben. Er loest jeden frueheren desselben
 * Eintrags ab, ausser einem erledigten, den noch kein Bericht nannte. `neue` ist die fertige Aufgabe oder `null`.
 */
function vorgangBeginnen({ karte: { nummer, titel }, eintrag: { schluessel, fassung } }, { kennungen, satz, neue }, { daten, verlaeufe }) {
  const schritt = (name, mehr = {}) => ({ schritt: name, karte: nummer, ...mehr, vorher: null, nachher: null, ergebnis: null });
  const vorgang = {
    lauf: daten.lauf, karte: nummer, titel, eintrag: schluessel, fassung, kennungen, satz, zuege: zuegeNachDone(verlaeufe[nummer]), ergebnis: null,
    schritte: [
      ...(neue === null ? [] : [schritt(ANLEGEN, { ...neue, aufgabe: null, neu: false })]), schritt("vermerken"),
      ...(schluessel === null ? [] : [schritt("abhaken")]), schritt("bewegen"),
    ],
  };
  daten.antworten = [...daten.antworten.filter((v) => v.ergebnis === GETAN || !gleicheSache(v, vorgang)), vorgang];
  return vorgang;
}

/** Der Grund, aus dem die Antwort an der eben gelesenen Karte nicht mehr passt, sonst `null`. Ein Haken des Menschen hindert nicht. */
function antwortHindernis(frisch, { eintrag, fassung }) {
  if (frisch === null) return t("poAntwortKarteWeg");
  const passend = eintraegeJetzt(frisch).filter((e) => e.schluessel === eintrag);
  if (passend.length > 1) return t("poAntwortMehrfach");
  return passend[0]?.fassung === fassung ? null : t("poAntwortGeaendert");
}

/** Schreibt den Stand der Einarbeitung an die eben gelesene Karte; steht genau er schon da, geschieht nichts. */
async function einarbeitungVermerken(frisch, { karte, eintrag, kennungen }, stand, grund, { tafel, fragen }) {
  const steht = lageZu(rueckfragenVon(frisch.kommentare, fragen), eintrag)?.einarbeitung;
  if (steht?.stand === stand && steht.grund === grund) return;
  const kommentare = frisch.kommentare.map((k) => dialogKommentar(k, k.vomKit));
  await fragen.hosting.eintragEinarbeitungSchreiben(tafel, { id: karte, kommentare, eintrag, antworten: kennungen, stand, grund, sprache: prozessSprache() });
}

/** Hakt den Eintrag ab, ohne Folgezeile der KI; hat der Mensch es schon getan, geschieht nichts. */
async function eintragAbhaken(frisch, { karte, eintrag }, { tafel }) {
  const danach = eintragSetzen({ title: frisch.titel, body: frisch.text, status: frisch.spalte }, eintrag, { abgehakt: true, ki: null });
  if (danach !== frisch.text) await tafel.updateIssue(karte, { body: danach });
}

/** Der Grund, aus dem die Karte noch nicht nach Done geht, sonst `null`: Ob es der letzte Eintrag war, sagt erst die Karte von jetzt. */
function zugHindernis(frisch, vorgang) {
  if (vorgang.eintrag === null || frisch === null) return antwortHindernis(frisch, vorgang);
  return eintraegeJetzt(frisch).every((e) => e.abgehakt) ? null : t("nichtAlleAbgehakt");
}

/** Was je Schritt eines Vorgangs geschieht, je `(schritt, vorgang, lauf)`; liefert `null` oder den Grund, aus dem er ausblieb. */
const VORGANG_GEHEN = Object.freeze({
  anlegen: (schritt, vorgang, lauf) => {
    const { karte: nummer, titel, eintrag: schluessel } = vorgang;
    // Der Bericht nennt die Aufgabe bei der Antwort, nicht noch einmal unter den neuen.
    const eigen = { ...lauf, aufgaben: [] };
    return aufgabeSchreiben({ karte: { nummer, titel }, eintrag: { schluessel } }, schritt, (frisch) => antwortHindernis(frisch, vorgang), eigen, {
      beiNummer: () => { schritt.neu = eigen.aufgaben.length > 0; }, angleichen: true,
    });
  },
  vermerken: (schritt, vorgang, lauf) => schrittGehen(lauf, schritt, {
    pruefen: (frisch) => antwortHindernis(frisch, vorgang), getan: () => false,
    schreiben: (frisch) => einarbeitungVermerken(frisch, vorgang, EINGEARBEITET, null, lauf),
  }),
  abhaken: (schritt, vorgang, lauf) => schrittGehen(lauf, schritt, {
    pruefen: (frisch) => antwortHindernis(frisch, vorgang), getan: () => false,
    schreiben: (frisch) => eintragAbhaken(frisch, vorgang, lauf),
  }),
  bewegen: async (schritt, vorgang, lauf) => {
    const grund = await schrittGehen(lauf, schritt, {
      pruefen: (frisch) => zugHindernis(frisch, vorgang), getan: () => false,
      schreiben: async (frisch) => { if (OFFENE_SPALTEN.has(frisch.spalte)) await lauf.tafel.moveIssue(vorgang.karte, "done"); },
    });
    // Bleibt eine Sammelmeldung wegen anderer Eintraege offen, ist diese Antwort trotzdem eingearbeitet.
    return vorgang.eintrag === null ? grund : null;
  },
});

/** Geht die offenen Schritte eines Vorgangs in ihrer Folge; liefert `null` oder den Grund, aus dem der Eintrag offen bleibt. */
async function vorgangGehen(vorgang, lauf) {
  for (const schritt of vorgang.schritte.filter((s) => s.ergebnis === null)) {
    const grund = await VORGANG_GEHEN[schritt.schritt](schritt, vorgang, lauf); // eslint-disable-line no-await-in-loop -- NOSONAR S9382: in fester Folge (A12)
    if (grund !== null) return grund;
  }
  return null;
}

/**
 * Nennt den Grund an der Karte. Der Vermerk „eingearbeitet“ gilt damit nicht mehr, darum steht sein Schritt vorher
 * wieder offen. Antwortet die Tafel auch darauf nicht, holt es der naechste Aufruf nach.
 */
async function scheiternVermerken(vorgang, grund, lauf) {
  schrittVon(vorgang, "vermerken").ergebnis = null;
  lauf.speichern();
  try {
    await mitWiederholung(async () => {
      // Kommentar-Herkunft: geprueft in einarbeitungVermerken -- rueckfragenVon dahinter nimmt Rueckfrage und Einarbeitung nur mit vomKit
      const frisch = await karteMitSpalte(lauf.tafel, vorgang.karte);
      if (frisch !== null) await einarbeitungVermerken(frisch, vorgang, GESCHEITERT, grund, lauf);
    }, lauf.takt);
  } catch (e) {
    vorgang.fehler = einzeilig(e?.message ?? String(e));
  }
}

/** Ob der Eintrag abgehakt ist: Dann fehlt hoechstens noch der Zug der Karte, die Antwort selbst ist eingearbeitet. */
const istAbgehakt = (vorgang) => schrittVon(vorgang, "abhaken")?.ergebnis === GETAN;

/**
 * Fuehrt einen Vorgang so weit wie moeglich. Antwortet die Tafel nicht, bleibt er offen, und der naechste Aufruf fuehrt ihn
 * zu Ende; mit `mangel` ist er schon gescheitert. Liefert `null` oder den Grund fuer den Menschen.
 */
async function vorgangFuehren(vorgang, lauf, mangel = null) {
  let grund = mangel;
  let abgebrochen = false;
  lauf.speichern();
  try {
    grund ??= await vorgangGehen(vorgang, lauf);
  } catch (e) {
    abgebrochen = true;
    vorgang.fehler = einzeilig(e?.message ?? String(e));
    grund = t("poAntwortTafel");
  }
  if (grund !== null && !istAbgehakt(vorgang)) await scheiternVermerken(vorgang, grund, lauf);
  if (!abgebrochen) vorgang.ergebnis = grund ?? GETAN;
  lauf.speichern();
  return grund;
}

/** Setzt in `apply` das Urteil zu einer Antwort in eigenen Worten um. */
async function antwortUmsetzen(sache, { satz, neue }, lauf) {
  const vorgang = vorgangBeginnen(sache, { kennungen: sache.eintrag.antwort.kennungen, satz, neue }, lauf);
  const grund = await vorgangFuehren(vorgang, lauf);
  return grund === null || istAbgehakt(vorgang) ? { ausgang: AUSGANG.beantwortet } : unbeurteilt(grund);
}

/**
 * Macht aus der offenen Rueckfrage eine `## Erledigte Frage` (E5): Der Mensch hat die Sache an der Tafel selbst erledigt.
 * Laesst die Tafel das Ersetzen nicht zu, schliesst ein neuer Kommentar sie mit `Ersetzt:`. Antwortete der Mensch
 * eben erst, bleibt sie stehen. Liefert, ob es geschah.
 */
function frageErledigen(nummer, { eintrag, rueckfrage: { kennung, fassung }, antwort }, { tafel, takt, fragen }) {
  return mitWiederholung(async () => {
    // Kommentar-Herkunft: geprueft in rueckfragenVon -- ersetzt wird nur eine Rueckfrage mit vomKit; eine Antwort zaehlt nur mit vomBerechtigten
    const frisch = await karteMitSpalte(tafel, nummer);
    const jetzt = frisch === null ? null : lageZu(rueckfragenVon(frisch.kommentare, fragen), eintrag);
    if (jetzt?.rueckfrage.kennung !== kennung || !gleicheListe(jetzt.antwort?.kennungen, antwort?.kennungen)) return false;
    const kopf = markerName("erledigteFrage", prozessSprache());
    const { text: inhalt } = frisch.kommentare.find((k) => String(k.kennung) === kennung);
    try {
      await tafel.ersetzeKommentar(nummer, kennung, inhalt.replace(/\S[^\r\n]*/, () => kopf));
    } catch (e) {
      if (e?.status !== 403) throw e;
      const zeilen = [["ersetzt", kennung], ["eintrag", eintrag], ["fassung", fassung]].filter(([, wert]) => wert !== null);
      await tafel.commentIssue(nummer, [kopf, ...zeilen.map(([sache, wert]) => `${markerName(sache, prozessSprache())} ${wert}`), ""].join("\n"));
    }
    return true;
  }, takt);
}

/** Der Hinweis zur Rueckfrage des Kits; aus der fremden Antwort steht nichts darin, nennen darf er nur die Frage selbst. */
function hinweisText({ kennung, punkte: [punkt] }) {
  const frage = satzVon(String(punkt.frage ?? "").trim().split("\n")[0]);
  return [markerName("antwortHinweis", prozessSprache()), "", `${markerName("antwortAuf", prozessSprache())} ${kennung}`, "", t("poAntwortNichtBelegt", { frage }), ""].join("\n");
}

/**
 * Sagt an der Karte einmal je Rueckfrage, dass eine Antwort ohne belegte Berechtigung nicht zaehlt (Issue
 * #4032), und zaehlt das in `zahlen`. Kam eben eine gueltige, bleibt es aus.
 */
async function antwortHinweisen({ nummer, kommentare }, { eintrag, rueckfrage: { kennung } }, { tafel, takt, fragen, zahlen }) {
  const faellig = (liste) => fragen.hosting.hinweisFaellig(liste.map((k) => dialogKommentar(k, k.vomKit)), kennung);
  if (!faellig(kommentare)) return;
  const schreiben = async () => {
    // Kommentar-Herkunft: geprueft in rueckfragenVon -- eine Rueckfrage zaehlt nur mit vomKit, eine Antwort nur mit vomBerechtigten; eine andere loest hier nur den Hinweis aus
    const frisch = await karteMitSpalte(tafel, nummer);
    const jetzt = frisch === null ? null : lageZu(rueckfragenVon(frisch.kommentare, fragen), eintrag);
    if (jetzt?.rueckfrage.kennung !== kennung || jetzt.antwort !== null || !faellig(frisch.kommentare)) return false;
    await tafel.commentIssue(nummer, hinweisText(jetzt.rueckfrage));
    return true;
  };
  try {
    if (await mitWiederholung(schreiben, takt)) zahlen.ohneNachweis += 1;
  } catch {
    // Der Hinweis steht nicht sicher an der Karte: Der naechste Aufruf sieht nach und holt ihn nach.
    zahlen.gescheitert += 1;
  }
}

/** Beginnt aus der gewaehlten Moeglichkeit einen Vorgang: `{ vorgang, mangel }`. */
function vorgangAusWahl(karte, lage, lauf) {
  const wahl = wahlVon(lage);
  const { fassung, punkte: [punkt] } = lage.rueckfrage;
  const sache = { karte, eintrag: { schluessel: lage.eintrag, fassung } };
  const lesbar = wirkungLesbar(lage, herkunftVon(sache).zeile);
  const entwurf = lesbar ? lage.wirkung.find((w) => w.wahl === wahl).entwurf : undefined;
  const neue = entwurf === undefined ? null : { titel: entwurf.titel, inhalt: entwurf.inhalt };
  const vorgang = vorgangBeginnen(sache, { kennungen: lage.antwort.kennungen, satz: satzVon(punkt.optionen[wahl - 1].text) || `${wahl}.`, neue }, lauf);
  return { vorgang, mangel: lesbar ? null : t("poAntwortWirkung") };
}

/**
 * Der Vorgang zu einer Rueckfrage, der jetzt an der Reihe ist, sonst `null`: der offene, solange dieselbe Antwort gilt,
 * sonst ein neuer aus der gewaehlten Moeglichkeit.
 */
function vorgangZu(karte, lage, offen, erledigt, lauf) {
  if (offen !== undefined && gleicheListe(offen.kennungen, lage.antwort?.kennungen)) {
    // Ging die Karte seit dem Beginn nach Done, ist der Zug getan, auch wenn der Mensch sie danach zurueckholte.
    if (zuegeNachDone(lauf.verlaeufe[karte.nummer]) > offen.zuege) schrittVon(offen, "bewegen").ergebnis = GETAN;
    return { vorgang: offen, mangel: null };
  }
  // Der Mensch hat inzwischen anders geantwortet; eine schon entstandene Aufgabe nennt der Bericht trotzdem.
  if (offen !== undefined) offen.ergebnis = (schrittVon(offen, ANLEGEN)?.aufgabe ?? null) === null ? t("poAntwortGeaendert") : GETAN;
  if (!antwortWartet(lage) || wahlVon(lage) === undefined) return null;
  const passt = eintraegeJetzt(karte).some((e) => e.schluessel === lage.eintrag && e.fassung === lage.rueckfrage.fassung);
  return passt || !erledigt ? vorgangAusWahl(karte, lage, lauf) : null;
}

/** Bearbeitet eine Rueckfrage und zaehlt in `lauf.zahlen`, was geschah; `offen` ist ein noch offener Vorgang zu diesem Eintrag. */
async function lageBearbeiten(karte, lage, offen, lauf) {
  const { zahlen } = lauf;
  const eintrag = eintraegeJetzt(karte).find((e) => e.schluessel === lage.eintrag);
  const erledigt = eintrag === undefined || eintrag.abgehakt || karte.spalte === "done";
  const naechster = vorgangZu(karte, lage, offen, erledigt, lauf);
  if (naechster !== null) {
    const grund = await vorgangFuehren(naechster.vorgang, lauf, naechster.mangel);
    zahlen[grund === null ? "eingearbeitet" : "gescheitert"] += 1;
    if (schrittVon(naechster.vorgang, ANLEGEN)?.neu) zahlen.aufgaben += 1;
  } else if (erledigt && (lage.antwort === null || antwortWartet(lage))) {
    try {
      if (!await frageErledigen(karte.nummer, lage, lauf)) return;
      zahlen.erledigteFragen += 1;
      lauf.geaendert = true;
    } catch {
      // Die Rueckfrage steht noch: Der naechste Aufruf liest die Karte wieder, auch in Done.
      zahlen.gescheitert += 1;
      lauf.nochmal.add(karte.nummer);
    }
  } else if (antwortWartet(lage)) zahlen.eigeneWorte += 1;
  else if (lage.antwort === null) await antwortHinweisen(karte, lage, lauf);
}

/** Bearbeitet die Rueckfragen einer Karte; `vorgaenge` sind die offenen des ganzen Zustands. */
async function karteBeantworten(karte, vorgaenge, lauf) {
  const lagen = rueckfragenVon(karte.kommentare, lauf.fragen);
  const eigene = vorgaenge.filter((v) => v.karte === karte.nummer);
  for (const v of eigene) if (lageZu(lagen, v.eintrag) === null) v.ergebnis = t("poAntwortGeaendert");
  // Ohne das ginge eine zurueckgeholte Karte nach Done, obwohl die Entscheidungen der KI daran wieder offen sind (A9).
  const unberuehrt = eigene.length === 0 && karte.spalte !== "done" && !lauf.daten.schritte.some((s) => s.karte === karte.nummer);
  let jetzt = karte;
  if (unberuehrt && lagen.some(antwortWartet)) jetzt = await kaestchenLeeren(karte, lauf.verlaeufe[karte.nummer], lauf);
  if (jetzt !== karte) lauf.geaendert = true;
  for (const lage of lagen) await lageBearbeiten(jetzt, lage, eigene.find((v) => v.eintrag === lage.eintrag), lauf); // eslint-disable-line no-await-in-loop -- NOSONAR S9382: Eintrag fuer Eintrag, die Tafel drosselt
}

/** Die `[Human]`-Karten in Done: alle `nummern`, dazu gelesen die, die noch kein Aufruf las oder an denen ein Vorgang offen ist. */
async function fertigeLesen(alle, { doneGelesen }, vorgaenge, tafel) {
  const nummern = alle.filter((k) => k.spalte === "done" && erkennePraefix(k.titel) === "mensch").map((k) => k.id);
  const karten = [];
  for (const id of nummern.filter((n) => !doneGelesen.includes(n) || vorgaenge.some((v) => v.karte === n))) {
    // Kommentar-Herkunft: geprueft in rueckfragenVon -- eine Rueckfrage zaehlt nur mit vomKit, eine Antwort nur mit vomBerechtigten; ohne Kennzeichnung der Tafel fuehrt eine fremde Rueckfrage nur zum Menschen
    const voll = await karteLesen(tafel, id); // eslint-disable-line no-await-in-loop -- NOSONAR S9382: nacheinander, die Tafel drosselt
    if (voll !== null) karten.push({ ...voll, spalte: voll.spalte ?? "done" });
  }
  return { karten, nummern };
}

const keineAntworten = () => ({ eingearbeitet: 0, aufgaben: 0, gescheitert: 0, eigeneWorte: 0, erledigteFragen: 0, ohneNachweis: 0 });

/**
 * Arbeitet alle Antworten der eben gelesenen Tafel ein: `{ zahlen, geaendert }`. Ohne den Teil `hosting` und auf einer
 * Tafel ohne Herkunft geschieht nichts. Scheitert eine Antwort, geht es mit der naechsten weiter.
 */
async function antwortenDurchgehen(pfad, { alle, karten, ausgelassen, verlaeufe, fragen }, zustand, { tafel, takt }) {
  const zahlen = keineAntworten();
  if (fragen.hosting === null || !fragen.gekennzeichnet) return { zahlen, geaendert: false };
  const daten = zustandBeginnen(zustand);
  const lauf = {
    tafel, takt, daten, fragen, zahlen, geaendert: false, nochmal: new Set(),
    speichern: () => {
      lauf.geaendert = true;
      jsonErsetzen(pfad, daten);
    },
  };
  const vorgaenge = daten.antworten.filter((v) => v.ergebnis === null);
  const fertige = await fertigeLesen(alle, daten, vorgaenge, tafel);
  lauf.verlaeufe = { ...verlaeufe, ...await verlaeufeLesen(tafel, fertige.karten.map((k) => k.nummer)) };
  for (const karte of [...karten, ...fertige.karten]) await karteBeantworten(karte, vorgaenge, lauf); // eslint-disable-line no-await-in-loop -- NOSONAR S9382: Karte fuer Karte, die Tafel drosselt
  const gesehen = new Set([...karten, ...fertige.karten, ...ausgelassen].map((k) => k.nummer));
  for (const v of vorgaenge) if (!gesehen.has(v.karte)) v.ergebnis = t("poAntwortKarteWeg");
  const gelesen = fertige.nummern.filter((n) => !lauf.nochmal.has(n));
  if (vorgaenge.length > 0 || !gleicheListe(gelesen, daten.doneGelesen)) {
    daten.doneGelesen = gelesen;
    lauf.speichern();
  }
  return { zahlen, geaendert: lauf.geaendert };
}

/** `consolidate answers`: liefert Zahlen und, wo es nichts tun kann, unter `hinweis` einen Satz dazu. */
async function answers({ wurzel, tracker, pausen = PAUSEN, schlaf = warten, hostingLaden = hostingVon(wurzel) }) {
  const haupt = hauptkopieVonWorktree(wurzel) ?? wurzel;
  return mitSperre(haupt, async () => {
    const hosting = await hostingLaden();
    if (hosting === null) return { ...keineAntworten(), hinweis: t("poAntwortenOhneTeil") };
    const tafel = tracker();
    let gelesen;
    try {
      gelesen = await tafelLesen(tafel, async () => hosting);
    } catch (e) {
      throw new BoardError(t("tafelNichtLesbar", { grund: e.message }));
    }
    if (!gelesen.fragen.gekennzeichnet) return { ...keineAntworten(), hinweis: t("poAntwortenOhneHerkunft") };
    const pfad = join(haupt, ZUSTAND);
    return (await antwortenDurchgehen(pfad, gelesen, zustandLesen(pfad), { tafel, takt: { pausen, schlaf } })).zahlen;
  });
}

// ============================================================
// consolidate apply --human: Bericht
// ============================================================

const mitZahl = (schluessel, zahl) => t(zahl === 1 ? `${schluessel}Eine` : schluessel, { zahl });

/** Karte und Eintrag in einer Zeile; eine Einzelkarte nennt nur sich selbst. */
function werZeile({ nummer, titel = null, eintrag }) {
  const teile = [nummer === null ? t("ohneKarte") : `#${nummer}`, titel?.replace(/^\s*\[[^\]]*\]\s*/, "") ?? "", eintrag === null ? "" : `„${eintrag}“`];
  return einzeilig(teile.filter((teil) => teil !== "").join(" "));
}
const werSache = ({ karte, eintrag }) => werZeile({ nummer: karte.nummer, titel: karte.titel, eintrag: eintrag.schluessel });

function entscheidungText(karte, { satz, grund, durch }) {
  const zeile = t("poEntscheidung", { karte, satz, grund });
  return (durch ?? null) === null ? zeile : `${zeile} ${t("poMitAufgabe", { nummer: durch })}`;
}
const entscheidungZeile = (sache) => entscheidungText(werSache(sache), sache.entscheidung);

const aufgabeZeile = ({ nummer, titel, sache }) => t("poAufgabe", { nummer, titel, karte: werSache(sache) });

/** Der erste Satz ohne eine Entscheidung. */
function nichtsEntschieden(bleiben) {
  return bleiben === 0 ? t("poNichtsKeine") : mitZahl("poNichts", bleiben);
}

/** Eine Frage oder Anleitung im Bericht; ein Handgriff nennt nur seine Schritte, sein „Erledigt“ gibt es dort nicht. */
function frageZeilen(sache) {
  const { frage, empfehlung, grund, optionen } = sache.frage;
  const wahl = optionen.length < 2 ? [] : [
    ...optionen.map((o, i) => `${i + 1}. ${[o.text, o.hinweis].filter(istText).join(" — ")}`),
    istText(empfehlung) ? t("poEmpfehlung", { name: empfehlung, grund: grund ?? "" }) : t("poOhneEmpfehlung", { grund: grund ?? "" }),
  ];
  const [erste, ...rest] = [...frage.split("\n"), ...wahl];
  return [`- ${werSache(sache)}: ${erste}`, ...rest.filter(istText).map((z) => `  ${z}`)].join("\n");
}

/** Was ein abgebrochenes Aufraeumen davor noch bewirkte, unter eigener Ueberschrift; ohne Nachgeholtes leer. */
function nachgeholtTeile({ sachen, erledigt, liegen }) {
  const wer = ({ karte: nummer, titel, eintrag }) => werZeile({ nummer, titel, eintrag });
  const entschieden = sachen.filter((s) => s.satz !== null);
  const neu = sachen.filter((s) => s.aufgabe !== null);
  const teile = [
    entschieden.length > 0 && entschieden.map((s) => entscheidungText(wer(s), s)).join("\n"),
    erledigt.length > 0 && t("poErledigt", { karten: erledigt.map((n) => `#${n}`).join(", ") }),
    neu.length > 0 && `${mitZahl("poAufgaben", neu.length)}\n\n${neu.map((s) => t("poAufgabe", { ...s.aufgabe, karte: wer(s) })).join("\n")}`,
    liegen.length > 0 && liegen.map((l) => `- ${wer(l)}: ${t("nichtZuEnde")} — ${einzeilig(l.grund)}`).join("\n"),
  ].filter(Boolean);
  return teile.length === 0 ? [] : [`### ${t("poNachgeholt")}`, ...teile];
}

/** Eine eingearbeitete Antwort mit der Aufgabe, die daraus entstand oder schon vorlag. */
function antwortZeile(vorgang) {
  const { aufgabe = null, neu = false } = schrittVon(vorgang, ANLEGEN) ?? {};
  const zeile = t("poAntwort", { karte: werZeile({ nummer: vorgang.karte, titel: vorgang.titel, eintrag: vorgang.eintrag }), satz: vorgang.satz });
  if (aufgabe === null) return zeile;
  return `${zeile} ${t(neu ? "poMitNeuerAufgabe" : "poMitAufgabe", { nummer: aufgabe })}`;
}

/** Der Bericht: oben, was der Mensch wissen muss, darunter die Einzelheiten fuer den Support. */
function berichtText({ daten: { fehler, unlesbar, nachgeholt, antworten }, sachen, fremd, hinweise, erledigt: gezogen, aufgaben }) {
  const beantwortet = antworten.filter((v) => v.ergebnis === GETAN);
  const erledigt = [...new Set([...gezogen, ...beantwortet.filter((v) => schrittVon(v, "bewegen").ergebnis === GETAN).map((v) => v.karte)])];
  const mit = (ausgang) => sachen.filter((s) => s.ausgang === ausgang);
  const [entschieden, bleiben, offen] = [AUSGANG.entschieden, AUSGANG.mensch, AUSGANG.unbeurteilt].map(mit);
  const vorgelegt = bleiben.filter((s) => s.imBericht && s.frage !== undefined);
  const oben = [
    fehler !== null && t("poAbbruch"),
    entschieden.length > 0 && `${mitZahl("poEntschieden", entschieden.length)}\n\n${entschieden.map(entscheidungZeile).join("\n")}`,
    beantwortet.length > 0 && `${mitZahl("poAntworten", beantwortet.length)}\n\n${beantwortet.map(antwortZeile).join("\n")}`,
    erledigt.length > 0 && t("poErledigt", { karten: erledigt.map((n) => `#${n}`).join(", ") }),
    entschieden.length === 0 && (fehler === null || bleiben.length > 0) && nichtsEntschieden(bleiben.length),
    // Ohne Entscheidung nennt schon der Satz davor die Zahl.
    entschieden.length > 0 && bleiben.length > 0 && mitZahl("poBleiben", bleiben.length),
    aufgaben.length > 0 && `${mitZahl("poAufgaben", aufgaben.length)}\n\n${aufgaben.map(aufgabeZeile).join("\n")}`,
    vorgelegt.length > 0 && `${t("poFragen")}\n\n${vorgelegt.map(frageZeilen).join("\n")}`,
    offen.length > 0 && mitZahl("poUnbeurteilt", offen.length),
  ];
  const zeile = (wer, was, grund) => `- ${wer}: ${[t(was), ...(grund === null ? [] : [einzeilig(grund)])].join(" — ")}`;
  const einzelheiten = [
    fehler !== null && t("fehlerZeile", { grund: fehler }),
    unlesbar !== null && t("zustandUnlesbar", { datei: ZUSTAND, grund: unlesbar }),
    ...bleiben.map((s) => zeile(werSache(s), "beimMenschen", s.grund)),
    ...offen.map((s) => zeile(werSache(s), "unbeurteilt", s.grund)),
    ...fremd.map((f) => zeile(werZeile(f), "abgewiesen", f.grund)),
    ...hinweise.map((h) => `- ${werZeile(h)}: ${einzeilig(h.grund)}`),
  ].filter(Boolean);
  const unten = einzelheiten.length === 0 ? [] : [`### ${markerName("einzelheiten", prozessSprache())}`, einzelheiten.join("\n")];
  return [...oben.filter(Boolean), ...nachgeholtTeile(nachgeholt), ...unten].join("\n\n");
}

/** Die Zahlen des Berichts; was ein abgebrochenes Aufraeumen davor entschied, zaehlt mit, weil erst dieser Bericht es nennt. */
function berichtZahlen({ daten: { nachgeholt, antworten }, sachen }) {
  const mit = (ausgang) => sachen.filter((s) => s.ausgang === ausgang).length;
  return {
    entschieden: mit(AUSGANG.entschieden) + nachgeholt.sachen.filter((s) => s.satz !== null).length,
    beantwortet: antworten.filter((v) => v.ergebnis === GETAN).length,
    beimMenschen: mit(AUSGANG.mensch), unbeurteilt: mit(AUSGANG.unbeurteilt),
  };
}

// ============================================================
// consolidate apply --human: der Ablauf
// ============================================================

/** Prueft die Urteile gegen die eben gelesene Tafel und schreibt; was geschah, steht auch nach einem Wurf in `lauf`. */
async function aufraeumen(args, zustand, lauf) {
  lauf.plan = planLesen(args.plan);
  const urteile = urteileLesen(args.verdicts);
  let jetzt;
  try {
    lauf.tafel = lauf.tracker();
    const gelesen = await tafelLesen(lauf.tafel, lauf.hostingLaden);
    Object.assign(lauf, { fragen: gelesen.fragen, verlaeufe: gelesen.verlaeufe });
    jetzt = planVon(gelesen, zustand);
  } catch (e) {
    throw new BoardError(t("tafelNichtLesbar", { grund: e.message }));
  }
  // Bis er an der Reihe war, gilt ein Eintrag als nicht beurteilt; was schon beim Menschen liegt, bleibt es auch nach einem Abbruch.
  const imBericht = lauf.fragen.hosting === null || !lauf.fragen.gekennzeichnet;
  const anfangs = ({ stand, frage }) => (stand === LIEGT_BEIM_MENSCHEN ? { ...mensch(), frage, imBericht } : unbeurteilt(t("nichtErreicht")));
  const jeKarte = jetzt.karten.map((karte) => karte.eintraege.map((eintrag) => ({ karte, eintrag, ...anfangs(eintrag) })));
  lauf.sachen = jeKarte.flat();
  const { jeSache, fremd } = urteileZuordnen(urteile, lauf.sachen);
  lauf.fremd = fremd;
  for (const sachen of jeKarte) await karteDurchgehen(sachen, jeSache, lauf); // eslint-disable-line no-await-in-loop -- NOSONAR S9382: Karte fuer Karte, die Tafel drosselt
}

/** Was nach diesem Aufraeumen beim Menschen liegt; Karten, die es nicht las, behalten ihren Vermerk. */
function beimMenschenJetzt(vorher, sachen) {
  const gelesen = (b) => sachen.some((s) => s.karte.nummer === b.karte && s.eintrag.schluessel === b.eintrag);
  return [
    ...vorher.filter((b) => !gelesen(b)),
    ...sachen.filter((s) => s.ausgang === AUSGANG.mensch).map(({ karte, eintrag, frage, aufgabe = eintrag.aufgabe }) => ({
      karte: karte.nummer, eintrag: eintrag.schluessel, fassung: eintrag.fassung, ...(aufgabe === undefined ? {} : { aufgabe }), ...(frage === undefined ? {} : { frage }),
    })),
  ];
}

/**
 * `consolidate apply --human --plan <datei> --verdicts <datei>`: liefert den Bericht. Brach das Aufraeumen ab,
 * wirft es mit demselben Bericht samt dem Grund, der Einstieg endet dann mit Exit 1.
 */
async function apply(args, { wurzel, config, tracker, pausen = PAUSEN, schlaf = warten, hostingLaden = hostingVon(wurzel) }) {
  for (const option of ["plan", "verdicts"]) if (!istText(args[option])) throw new BoardError(t("optionFehlt", { option }));
  const haupt = hauptkopieVonWorktree(wurzel) ?? wurzel;
  return mitSperre(haupt, async () => {
    const pfad = join(haupt, ZUSTAND);
    const zustand = zustandLesen(pfad);
    const daten = zustandBeginnen(zustand);
    const speichern = () => jsonErsetzen(pfad, daten);
    let stand = null;
    const standHolenEinmal = () => {
      stand ??= standHolen({ repoRoot: wurzel, mainBranch: config().mainBranch });
      return stand;
    };
    const lauf = {
      daten, speichern, tracker, hostingLaden, wurzel, config, standHolenEinmal, takt: { pausen, schlaf }, sachen: [], fremd: [], hinweise: [], erledigt: [], aufgaben: [],
    };
    speichern();
    try {
      await aufraeumen(args, zustand, lauf);
    } catch (e) {
      daten.fehler = einzeilig(e?.message ?? String(e));
    }
    let bericht = berichtText(lauf);
    Object.assign(daten, { ende: zeitpunkt(), bericht, zahlen: berichtZahlen(lauf), beimMenschen: beimMenschenJetzt(daten.beimMenschen, lauf.sachen) });
    try {
      speichern();
    } catch (e) {
      // Was entschieden ist, muss der Mensch trotzdem erfahren.
      bericht = `${bericht}\n\n${t("zustandFehlt", { datei: ZUSTAND, grund: e.code ?? e.message })}`;
    }
    if (daten.fehler !== null) throw new BoardError(bericht);
    return bericht;
  });
}

/** Der Verteiler fuer `consolidate <befehl> --human` und fuer `consolidate answers`, das nur diese Karten kennt. Ein Befehl ohne Menschenteil weist ab, statt den der Aufgaben zu nehmen. */
export async function dispatchHuman(befehl, args, rahmen) {
  if (befehl === "prepare") return prepare(args, rahmen);
  if (befehl === "apply") return apply(args, rahmen);
  if (befehl === "answers") return answers(rahmen);
  throw new BoardError(t("ohneMenschenteil", { befehl }));
}
