// SPDX-License-Identifier: MIT
/**
 * board/konsolidierung-verbleib.mjs — wohin eine vom Kit aufgeraeumte Aufgabe gefuehrt hat (Issue #3745,
 * Plan #3737 E14): `verbleib(karte, lesen)` liest den Kommentar `## Aufgeräumt` und folgt ihm bis zur
 * offenen Zielaufgabe.
 *
 * Drei Stellen benutzen ihn: die Karten aus roten Pruefungen (kit/board/reparatur.mjs, kit/night/integration.mjs,
 * Issue #3746) ueber `verbleibSchritte`, die Fundbuchung (kit/board/sicherheit.mjs), damit ein erneut gemeldeter Fund
 * an die zusammengefuehrte Aufgabe geht, und der Pruefauftrag (kit/board/issue-review.mjs), der den
 * Verbleib nennt. Er liegt neben dem Aufraeumen und nicht darin: kit/board/konsolidierung.mjs laedt
 * die Fundbuchung, und laege der Leser dort, luden sich beide gegenseitig.
 *
 * Im Zweifel ist der Verbleib nicht lesbar und kein Ziel offen: Dann entsteht eine neue Aufgabe. Ein
 * falsch gelesener Verbleib verdeckte sonst einen Fund. Kommentieren darf jeder am Board (Issue #3761):
 * Einem Kommentar zu einer abdeckenden Aufgabe wird darum nur gefolgt, wenn das Board ihn dem Kit
 * zuschreibt (`vonKi: true`); sonst ist der Verbleib nicht lesbar. Eine zusammengefuehrte Aufgabe bestaetigt
 * ihre Ursprungsaufgaben selbst in ihrem Text, „schon behoben“ und „Gegenstand entfallen“ fuehren nirgendwohin.
 *
 * Daneben steht `abweisung(kommentare, body)` (Issue #3943): ob eine Karte in Done nicht aufgeraeumt, sondern
 * abgewiesen ist. Fundbuchung und Pruefauftrag brauchen beides und muessen es gleich lesen.
 *
 * QUELLE DER WAHRHEIT: Diese Datei wird im Kit-Repo (claude-workflow-kit) gepflegt.
 * Aenderungen ausschliesslich hier vornehmen, danach `node tools/sync-blobs.mjs`.
 */

import { nurVomKit, vonKiBelegt } from "./herkunft.mjs";
import { erkenneMarker, leseMarker, markerWerte } from "./namen.mjs";

// Die Gruende stehen im Kommentar in der Sprache des Projekts, das ihn schrieb; gelesen werden beide.
import { TEXTE } from "../texte/board-konsolidierung.mjs";

/** Was mit einer Aufgabe geschehen kann: die drei Gruende fuer Done und das Zusammenfuehren. */
export const WEGE = Object.freeze({
  behoben: "schon behoben", entfallen: "Gegenstand entfallen", abgedeckt: "anderswo abgedeckt", zusammenfuehren: "zusammenführen",
});

/** Je Weg der Schluessel seines Namens in kit/texte/board-konsolidierung.mjs. */
export const WEG_TEXT = Object.freeze({
  [WEGE.behoben]: "nameBehoben", [WEGE.entfallen]: "nameEntfallen", [WEGE.abgedeckt]: "nameAbgedeckt", [WEGE.zusammenfuehren]: "nameZusammenfuehren",
});

/** Eine Kartennummer als Text ohne fuehrende Nullen. */
export const nummerVon = (id) => String(id).replace(/^0+(?=\d)/, "");

/** Weg und Ziel aus der Zeile `Grund:` eines Kommentars in beiden Sprachen, sonst `null`. */
export function grundLesen(grund) {
  const ziel = /Issue #(\d+)$/.exec(grund)?.[1];
  for (const muster of Object.values(TEXTE)) {
    for (const weg of Object.values(WEGE)) {
      const name = muster[WEG_TEXT[weg]];
      const jeWeg = { [WEGE.abgedeckt]: muster.grundDurch, [WEGE.zusammenfuehren]: muster.grundZusammen };
      const erwartet = (jeWeg[weg] ?? name).replace("{grund}", name).replace("{ziel}", `Issue #${ziel}`);
      if (grund === erwartet) return { weg, ziel };
    }
  }
  return null;
}

/** Der Rest hinter `Abgewiesen:` am Anfang des Texts, sonst `null`. */
function abweisungIn(inhalt) {
  const marker = leseMarker(inhalt);
  return marker?.sache === "abgewiesen" ? marker.rest : null;
}

/**
 * Der Text hinter `Abgewiesen:` an einer Karte, ohne belegte Abweisung `null` (Issue #3943). Kommentieren darf
 * jeder am Board; es zaehlt darum nur
 *   - der juengste Kommentar, der so beginnt und den das Board dem Kit zuschreibt (`vonKi: true`), oder
 *   - die erste nichtleere Zeile im Text der Karte: Ihn aendert nur, wer die Karte bearbeiten darf. Weiter unten
 *     zaehlt die Zeile nicht, dort steht der Wortlaut des Pruefers und mit ihm womoeglich fremder Text.
 * Ein Kommentar des Menschen zaehlt nicht: Welches Konto entscheiden darf, weiss das Kit nicht.
 */
export function abweisung(kommentare, body) {
  const vomKit = nurVomKit(kommentare).map((k) => abweisungIn(k.body)).findLast((rest) => rest !== null);
  return vomKit ?? abweisungIn(body)?.split(/\r\n|\r|\n/)[0] ?? null;
}

const OFFENE_SPALTEN = new Set(["backlog", "ready", "in_progress", "in_review"]);

const UNLESBAR = Object.freeze({ weg: null, ziel: null, offen: false, karte: null });

/**
 * `{ weg, ziel, vomKit }` aus dem juengsten Kommentar des Aufraeumens, `{ weg: null }` mit unlesbarem Grund, ohne
 * Kommentar `null`. `vomKit` sagt, ob das Board den Kommentar dem Kit zuschreibt.
 */
// Kommentar-Herkunft: geprueft in vonKiBelegt -- nur ein Kommentar, den die Tafel dem Kit zuschreibt, nennt einen Schritt
function schrittLesen({ comments }) {
  const kommentar = (comments ?? []).findLast((k) => erkenneMarker(k?.body) === "aufgeraeumt");
  if (kommentar === undefined) return null;
  const grund = markerWerte(kommentar.body, "warteGrund", { eingerueckt: false })[0]?.trim() ?? "";
  const gelesen = grundLesen(grund);
  return gelesen === null ? { weg: null } : { ...gelesen, vomKit: vonKiBelegt(kommentar) };
}

/** Ob die zusammengefuehrte Aufgabe `ziel` die Aufgabe `nummer` in `Zusammengeführt aus:` nennt. */
const nenntUrsprung = (ziel, nummer) => markerWerte(ziel.body, "zusammengefuehrtAus", { eingerueckt: false })
  .some((rest) => [...rest.matchAll(/#(\d+)/g)].some((m) => nummerVon(m[1]) === nummer));

/**
 * Ob `karte` als Ziel der Stufe `weg` aus der Aufgabe `nummer` gilt. Einen Kommentar kann jeder schreiben, der
 * die Aufgabe sieht; die zusammengefuehrte muss sie darum selbst nennen. Eine abdeckende bestaetigt nichts
 * zurueck, ihr Schritt gilt nur mit einem Kommentar des Kits (`ohneNachweis`, Issue #3761).
 */
const giltAlsZiel = (karte, weg, nummer) => Boolean(karte) && (weg !== WEGE.zusammenfuehren || nenntUrsprung(karte, nummer));

/** Ob einem Schritt ohne Lesen des Ziels schon nicht gefolgt wird: eine Abdeckung ohne Kommentar des Kits. */
const ohneNachweis = ({ weg, vomKit }) => weg === WEGE.abgedeckt && !vomKit;

/** Die Stufen als Generator: Er fragt mit `yield` nach einer Karte, synchron oder asynchron beantwortet. */
export function* verbleibSchritte(start) {
  if (OFFENE_SPALTEN.has(start.status)) return null;
  let schritt = schrittLesen(start);
  if (schritt === null) return null;
  const { weg } = schritt;
  const gesehen = new Set([nummerVon(start.id)]);
  let nummer = nummerVon(start.id);
  let karte = null;
  for (;;) {
    if (schritt.weg === null || ohneNachweis(schritt)) return UNLESBAR;
    const erledigt = { weg, ziel: karte === null ? null : nummer, offen: false, karte };
    if (schritt.ziel === undefined) return erledigt;
    const naechste = nummerVon(schritt.ziel);
    if (gesehen.has(naechste)) return erledigt;
    gesehen.add(naechste);
    karte = yield naechste;
    if (!giltAlsZiel(karte, schritt.weg, nummer)) return UNLESBAR;
    nummer = naechste;
    if (OFFENE_SPALTEN.has(karte.status)) return { weg, ziel: nummer, offen: true, karte };
    schritt = schrittLesen(karte) ?? {};
  }
}

/**
 * Der Verbleib einer Karte in Done, die das Kit aufgeraeumt hat: `{ weg, ziel, offen, karte }`. `weg` ist ihr
 * Grund aus `WEGE`, `ziel` die Nummer der letzten Aufgabe, zu der die Kommentare fuehren, `karte` diese Aufgabe
 * und `offen`, ob sie noch offen ist; „schon behoben“ und „Gegenstand entfallen“ haben kein Ziel. Laesst sich
 * eine Stufe nicht lesen, ist `weg` `null`. Ohne Kommentar des Aufraeumens oder bei einer offenen Karte `null`.
 *
 * `karte` hat `{ id, status, body, comments }` wie `issue get`. `lesen(nummer)` liefert eine weitere Karte in
 * dieser Form oder `null`, wenn sie sich nicht lesen laesst; ohne bekannte Spalte gilt sie nicht als offen.
 */
export function verbleib(karte, lesen) {
  const lauf = verbleibSchritte(karte);
  let stand = lauf.next();
  while (!stand.done) stand = lauf.next(lesen(stand.value));
  return stand.value;
}

/** `verbleib` mit einem asynchronen `lesen`. */
export async function verbleibAsync(karte, lesen) {
  const lauf = verbleibSchritte(karte);
  let stand = lauf.next();
  while (!stand.done) stand = lauf.next(await lesen(stand.value)); // eslint-disable-line no-await-in-loop -- NOSONAR S9382: jede Stufe nennt erst die naechste
  return stand.value;
}
