// SPDX-License-Identifier: MIT
/**
 * board/ursprung.mjs — Ist ein Plan durch, und welche Ursprungsdokumente wandern nach In
 * review (Issue #1285, Plan #1283 A3–A8, A11, E2–E4, E9)?
 *
 * Ursprungsdokumente sind das Plandokument und die fachliche Anforderung dahinter. Ein Plan
 * ist durch, wenn mindestens ein Paket feststellbar in In review oder Done liegt und keines
 * in Backlog, Ready oder In progress — dieselbe Spaltenregel wie bei Voraussetzungen.
 * Bewusst nicht `paketUmgesetzt` aus kit/night/kette.mjs: Ein Nachweis-Mangel haelt die
 * Karte in In review, und gezaehlt wird die Spalte.
 *
 * `ursprungAuswerten` entscheidet ohne Board-Zugriff ueber die Kartenliste aus
 * `auftragAlleKarten`; nur die Kommentare weiterer Plaene holt es ueber `kommentareVon`,
 * und zwar erst, wenn der eigene Plan durch ist und die Anforderung noch nicht in In review
 * oder Done liegt (E4). `ursprungLesen` und `ursprungNachziehen` sind der Board-Zugriff
 * dazu. Gezogen wird nur nach In review, nie nach Done, und ohne Wegmarke und Bewegung
 * (E9): Beide Protokolle messen Pakete.
 *
 * `stapelNachziehen` zieht nach demselben Muster die Karte eines Stapels aus `/intake`
 * (Issue #3634, Plan #3395 E11), sobald alle ihre Aufgaben in In review oder Done liegen, und
 * nennt an ihr die Ideen aus dem Stapel, die noch offen sind.
 *
 * QUELLE DER WAHRHEIT: Diese Datei wird im Kit-Repo (claude-workflow-kit) gepflegt.
 * Aenderungen ausschliesslich hier vornehmen, danach `node tools/sync-blobs.mjs`.
 */

import { COLUMN_DEFAULTS } from "./grundlagen.mjs";
import { auftragAlleKarten, herkunftNummern, istFachlich, istIdee, istPlan, istStapel, kitStandZeileFuer } from "./dokumente.mjs";
import { nurVomBerechtigten, nurVomKit } from "./herkunft.mjs";
import { erkenneMarker, markerName, praefix, prozessSprache, text } from "./namen.mjs";

// Die Texte an den Menschen liegen unter kit/texte/board-ursprung.mjs (Issue #1526).
import { TEXTE } from "../texte/board-ursprung.mjs";

export { TEXTE };

const t = (schluessel, werte) => text(TEXTE, schluessel, werte);
const nichtFeststellbar = (schluessel, werte) => t("nichtFeststellbar", { grund: t(schluessel, werte) });

const OFFEN = new Set(["backlog", "ready", "in_progress"]);
const ERLEDIGT = new Set(["in_review", "done"]);

const ohneFuehrendeNullen = (id) => String(id).replace(/^0+(?=\d)/, "");
const spaltenName = (spalte) => COLUMN_DEFAULTS[spalte] ?? spalte;
const nachNummer = (a, b) => Number(a.id) - Number(b.id);

/**
 * Durch-Urteil eines Plans nach A5: `{ durch, fehlend, grund }`. `grund` ist null, wenn der
 * Plan durch ist, sonst ein Satz, der sagt, warum nicht.
 */
function planStand(karten, planNr) {
  const pakete = karten.filter((k) => k.id !== planNr && herkunftNummern(k.body, "Plan").includes(planNr));
  const fehlend = pakete.filter((k) => OFFEN.has(k.spalte)).sort(nachNummer)
    .map(({ id, titel, spalte }) => ({ id, titel, spalte }));
  if (pakete.length === 0) return { durch: false, fehlend, grund: t("keinePakete", { plan: planNr }) };
  if (fehlend.length > 0) {
    const liste = fehlend.map((k) => t("paketInSpalte", { id: k.id, spalte: spaltenName(k.spalte) })).join(", ");
    return { durch: false, fehlend, grund: t("nichtDurch", { plan: planNr, liste }) };
  }
  if (!pakete.some((k) => ERLEDIGT.has(k.spalte))) return { durch: false, fehlend, grund: nichtFeststellbar("spaltenNichtLesbar") };
  return { durch: true, fehlend, grund: null };
}

/** Der Ausgang eines Dokuments, das schon in In review oder Done liegt, sonst null (A7). */
function lagBereits(spalte) {
  return ERLEDIGT.has(spalte) ? `lag bereits in ${spaltenName(spalte)}` : null;
}

function dokument(karte, id, art, aktion, grund) {
  return { id, art, spalte: karte?.spalte ?? null, aktion, grund };
}

/**
 * Ein weiterer Plan haelt die Anforderung fest, wenn er nicht durch und nicht als ueberholt vermerkt ist (A6).
 * Kommentieren darf an der Tafel jeder: Der Vermerk zaehlt nur vom Kit oder von einem berechtigten Menschen
 * (Issue #3947). Nennt die Tafel keine Herkunft, haelt der Plan die Anforderung fest, und der Mensch zieht sie.
 */
async function haltenderPlan(karten, nr, kommentareVon) {
  const stand = planStand(karten, nr);
  if (stand.durch) return null;
  const alle = await kommentareVon(nr);
  const belegt = [...nurVomKit(alle), ...nurVomBerechtigten(alle)];
  // Der Vermerk unter beiden Namen (Issue #1443).
  const ueberholt = belegt.some((k) => erkenneMarker(k.body) === "ueberholt");
  return ueberholt ? null : t("ohneVermerk", { plan: nr, anker: markerName("ueberholt", prozessSprache()), grund: stand.grund });
}

/** Die fachliche Anforderung hinter dem Plan, oder null, wenn der Plan keine nennt (A6, E3, E4). */
async function anforderungAuswerten(karten, planNr, planKarte, stand, kommentareVon) {
  const quelle = herkunftNummern(planKarte.body, "Fachliche Quelle")[0];
  if (quelle === undefined) return null;
  const karte = karten.find((k) => k.id === quelle);
  const bleibt = (grund) => dokument(karte, quelle, "fachlich", "bleibt", grund);
  if (!karte) return bleibt(nichtFeststellbar("nichtAufBoard", { id: quelle }));
  if (!istFachlich(karte.titel)) return bleibt(t("keinUrsprung", { id: quelle, praefix: praefix("fachlich", prozessSprache()) }));
  const bereits = lagBereits(karte.spalte);
  if (bereits) return dokument(karte, quelle, "fachlich", bereits, null);
  if (!stand.durch) return bleibt(stand.grund);
  if (karte.spalte === null) return bleibt(nichtFeststellbar("spalteNichtLesbar", { id: quelle }));
  const weitere = karten.filter((k) => k.id !== planNr && istPlan(k.titel)
    && herkunftNummern(k.body, "Fachliche Quelle").includes(quelle)).sort(nachNummer);
  const halten = [];
  for (const p of weitere) {
    try {
      const grund = await haltenderPlan(karten, p.id, kommentareVon);  // eslint-disable-line no-await-in-loop -- NOSONAR S9382: ein Lesefehler endet ohne die uebrigen Plaene
      if (grund) halten.push(grund);
    } catch (e) {
      return bleibt(nichtFeststellbar("kommentareNichtLesbar", { plan: p.id, fehler: e.message }));
    }
  }
  if (halten.length > 0) return bleibt(halten.join("; "));
  return dokument(karte, quelle, "fachlich", "wandert", t("allePlaeneDurch"));
}

/**
 * Die Auswertung eines Plans: `{ plan, durch, grund, fehlend: [{id, titel, spalte}],
 * dokumente: [{id, art: "plan"|"fachlich", spalte, aktion, grund}] }`. `aktion` ist
 * `wandert`, `lag bereits in In review`, `lag bereits in Done` oder `bleibt`. `grund` oben
 * ist null, wenn der Plan durch ist, sonst der Satz, warum nichts wegen des Plans wandert.
 */
export async function ursprungAuswerten({ karten, planNr, kommentareVon }) {
  const plan = ohneFuehrendeNullen(planNr);
  const leer = (grund, dokumente = []) => ({ plan, durch: false, grund, fehlend: [], dokumente });
  const planKarte = karten.find((k) => k.id === plan);
  if (!planKarte) return leer(nichtFeststellbar("planNichtAufBoard", { plan }));
  if (!istPlan(planKarte.titel)) {
    const grund = nichtFeststellbar("keinPraefix", { id: plan, praefix: praefix("plan", prozessSprache()) });
    return leer(grund, [dokument(planKarte, plan, "plan", "bleibt", grund)]);
  }
  const stand = planStand(karten, plan);
  const bereits = lagBereits(planKarte.spalte);
  let planDok;
  if (bereits) planDok = dokument(planKarte, plan, "plan", bereits, null);
  else if (!stand.durch) planDok = dokument(planKarte, plan, "plan", "bleibt", stand.grund);
  else if (planKarte.spalte === null) planDok = dokument(planKarte, plan, "plan", "bleibt", nichtFeststellbar("spalteNichtLesbar", { id: plan }));
  else planDok = dokument(planKarte, plan, "plan", "wandert", t("allePaketeDurch"));
  const anforderung = await anforderungAuswerten(karten, plan, planKarte, stand, kommentareVon);
  return {
    plan, durch: stand.durch, grund: stand.grund, fehlend: stand.fehlend,
    dokumente: anforderung ? [planDok, anforderung] : [planDok],
  };
}

/** Die Kommentare einer Karte, streng gelesen: Ein Fehler wirft, statt still leer zu sein. */
async function kommentareStreng(tracker, nr) {
  // Kommentar-Herkunft: weitergereicht
  if (typeof tracker.kommentareStreng === "function") return tracker.kommentareStreng(nr);
  // Kommentar-Herkunft: weitergereicht
  return (await tracker.getIssue(nr)).comments ?? [];
}

/** Die Auswertung am Board, rein lesend (A11). Ein Lesefehler der Listen heisst „nicht feststellbar“. */
export async function ursprungLesen(tracker, planNr) {
  let karten;
  try {
    karten = await auftragAlleKarten(tracker, new Map());
  } catch (e) {
    return { plan: ohneFuehrendeNullen(planNr), durch: false, grund: nichtFeststellbar("kartenNichtLesbar", { fehler: e.message }), fehlend: [], dokumente: [] };
  }
  // Kommentar-Herkunft: geprueft in haltenderPlan -- der Vermerk zaehlt dort nur vom Kit oder von einem berechtigten Menschen
  return ursprungAuswerten({ karten, planNr, kommentareVon: (nr) => kommentareStreng(tracker, nr) });
}

/**
 * Liest die Auswertung und zieht jedes Dokument mit Aktion `wandert` nach In review (A3,
 * A8, E9). Ein gescheiterter Zug haelt die uebrigen nicht auf; er steht in `fehler` mit dem
 * Kommando, mit dem der Mensch nachzieht.
 */
export async function ursprungNachziehen(tracker, planNr) {
  const auswertung = await ursprungLesen(tracker, planNr);
  const fehler = [];
  for (const d of auswertung.dokumente.filter((x) => x.aktion === "wandert")) {
    const gescheitert = await nachInReview(tracker, d.id);  // eslint-disable-line no-await-in-loop -- NOSONAR S9382: Board-Schreibzugriffe nacheinander, die API drosselt
    if (gescheitert) fehler.push(gescheitert);
  }
  return { ...auswertung, fehler };
}

/** Zieht ein Dokument nach In review: null, oder der Fehler mit dem Kommando zum Nachziehen. */
async function nachInReview(tracker, id) {
  try {
    await tracker.moveIssue(id, "in_review");
    return null;
  } catch (e) {
    return { id, art: t("nichtBewegt"), grund: e.message, kommando: `node .claude/kit/board.mjs issue move ${id} in_review` };
  }
}

// ============================================================
// Die Karte eines Stapels aus /intake (Issue #3634, Plan #3395 E11)
// ============================================================

/**
 * Ob die Karte des Stapels wandert, in der Form eines Dokuments aus `ursprungAuswerten`. Als
 * Aufgabe zaehlt jede Karte mit der Zeile `Stapel: Issue #N`, die weder Idee noch Dokument ist;
 * die Spaltenregel ist die der Plaene.
 */
function stapelAuswerten(karten, stapelNr, zugehoerige) {
  const karte = karten.find((k) => k.id === stapelNr);
  const ergebnis = (aktion, grund) => dokument(karte, stapelNr, "stapel", aktion, grund);
  if (!karte) return ergebnis("bleibt", nichtFeststellbar("nichtAufBoard", { id: stapelNr }));
  if (!istStapel(karte.titel)) return ergebnis("bleibt", nichtFeststellbar("keinPraefix", { id: stapelNr, praefix: praefix("stapel", prozessSprache()) }));
  const bereits = lagBereits(karte.spalte);
  if (bereits) return ergebnis(bereits, null);
  const aufgaben = zugehoerige.filter((k) => ![istIdee, istPlan, istFachlich, istStapel].some((ist) => ist(k.titel)));
  if (aufgaben.length === 0) return ergebnis("bleibt", t("stapelOhneAufgaben", { id: stapelNr }));
  const offen = aufgaben.filter((k) => OFFEN.has(k.spalte)).sort(nachNummer);
  if (offen.length > 0) {
    const liste = offen.map((k) => t("paketInSpalte", { id: k.id, spalte: spaltenName(k.spalte) })).join(", ");
    return ergebnis("bleibt", t("stapelNichtDurch", { id: stapelNr, liste }));
  }
  if (!aufgaben.some((k) => ERLEDIGT.has(k.spalte))) return ergebnis("bleibt", nichtFeststellbar("spaltenNichtLesbar"));
  if (karte.spalte === null) return ergebnis("bleibt", nichtFeststellbar("spalteNichtLesbar", { id: stapelNr }));
  return ergebnis("wandert", t("alleAufgabenUmgesetzt"));
}

/** Der Kommentar an der Karte des Stapels: was geschehen ist, die offenen Ideen und der naechste Schritt. */
function stapelKommentar(ideen) {
  const liste = ideen.map((k) => `- #${k.id} ${k.titel.replace(/^\s*\[[^\]]*\]/, "").trim()}`);
  const offen = ideen.length > 0 ? `${t("poStapelIdeenOffen")}\n\n${liste.join("\n")}` : t("poStapelKeineIdeeOffen");
  const koerper = [t("poStapelUmgesetzt"), offen, t("poStapelSchritt")].join("\n\n");
  const kitZeile = kitStandZeileFuer(koerper);
  return kitZeile ? `${koerper}\n\n${kitZeile}` : koerper;
}

/**
 * Zieht die Karte eines Stapels nach In review, wenn alle seine Aufgaben in In review oder Done
 * liegen, und nennt in einem Kommentar die Ideen aus dem Stapel, die noch nicht in Done liegen.
 * Liefert `{ dokument, fehler }` in der Form von `ursprungNachziehen`. Wirft nie.
 *
 * Erst der Zug, dann der Kommentar: Ein gescheiterter Zug hinterlaesst so keinen Kommentar, der
 * beim naechsten Anlauf ein zweites Mal entstuende. Eine Idee ohne Spalte liegt nicht auf dem
 * Board und zaehlt wie in den Vorhaben der App nicht.
 */
export async function stapelNachziehen(tracker, nummer) {
  const stapelNr = ohneFuehrendeNullen(nummer);
  let karten;
  try {
    karten = await auftragAlleKarten(tracker, new Map());
  } catch (e) {
    return { dokument: dokument(null, stapelNr, "stapel", "bleibt", nichtFeststellbar("kartenNichtLesbar", { fehler: e.message })), fehler: [] };
  }
  const zugehoerige = karten.filter((k) => k.id !== stapelNr && herkunftNummern(k.body, "Stapel").includes(stapelNr));
  const ergebnis = stapelAuswerten(karten, stapelNr, zugehoerige);
  if (ergebnis.aktion !== "wandert") return { dokument: ergebnis, fehler: [] };

  const gescheitert = await nachInReview(tracker, stapelNr);
  if (gescheitert) return { dokument: ergebnis, fehler: [gescheitert] };
  const ideen = zugehoerige.filter((k) => istIdee(k.titel) && k.spalte !== null && k.spalte !== "done").sort(nachNummer);
  try {
    await tracker.commentIssue(stapelNr, stapelKommentar(ideen));
  } catch (e) {
    return { dokument: ergebnis, fehler: [{ id: stapelNr, art: t("stapelKommentarFehlt"), grund: e.message }] };
  }
  return { dokument: ergebnis, fehler: [] };
}
