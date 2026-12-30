// SPDX-License-Identifier: MIT
/**
 * board/auftragstreue.mjs — die Karten eines Commit-Bereichs fuer die Pruefung auf Auftragstreue
 * (Issue #2584, Plan #2581 E3, E4, E10, E11, E12).
 *
 * Je Karte ihr Abschnitt „Akzeptanzkriterium“ im Wortlaut und die Patches aller ihrer Commits im
 * Bereich `<von>..<bis>`, Zwischenstaende mit `Refs #N` eingeschlossen; die Nummer eines Commits
 * erkennt dieselbe Funktion wie im Commit-Gate (`kartennummerAusBotschaft`). Eine Karte mit
 * `kit:repair`, deren Titel eine Kennung der Auftragstreue traegt, zaehlt mit ihren Commits zur
 * Karte aus der Kennung und wird nicht eigens geprueft (E4). Eine Karte ohne Kriterium steht in
 * `ohneKriterium`, ein Commit ohne Karte in `ohneKarte`; beide legt das Kit dem Pruefer nicht vor
 * (E10). Geteilt wird nur nach ganzen Karten (E11).
 *
 * Daneben die Auswertung einer Antwort der Rolle (Issue #2585, Plan #2581 E5, E6): je Fundblock
 * Karte, Abweichung, Anforderung im Wortlaut, Datei und Kennung, die Stufe fest nach der Abweichung,
 * gleich, was die Kopfzeile sagt. Die Fundbloecke liest dieselbe Zerlegung wie beim Code-Review
 * (`blockBefund` aus kit/board/sicherheit.mjs, E14).
 *
 * Community: Den Weg von Hand (`/kit-review`) und den selbsttaetigen (Pro) traegt dieselbe Montage
 * ueber `issue-review review-brief --cards-from` (E12). `issue-review.mjs` laedt diesen Teil erst
 * mit der Option, weil er die Nummernerkennung aus kit/checks.mjs mitbringt.
 *
 * QUELLE DER WAHRHEIT: Diese Datei wird im Kit-Repo (claude-workflow-kit) gepflegt.
 * Aenderungen ausschliesslich hier vornehmen, danach `node tools/sync-blobs.mjs`.
 */

import { spawnSync } from "node:child_process";

import { abschnittsTitel, zerlegeAbschnitte } from "./dokumente.mjs";
import { traegtLabel } from "./geschuetzt.mjs";
import { text } from "./namen.mjs";
import { belegLesen, blockBefund, bloeckeLesen, feldMuster, fundstelleLesen, rollenTeil } from "./sicherheit.mjs";
import { erzeugteGeaenderte, kartennummerAusBotschaft, ohnePfade } from "../checks.mjs";

// Die Texte an den Menschen liegen unter kit/texte/board-auftragstreue.mjs.
import { TEXTE } from "../texte/board-auftragstreue.mjs";

export { TEXTE };

const t = (schluessel, werte) => text(TEXTE, schluessel, werte);

const [AKZEPTANZKRITERIUM] = abschnittsTitel("akzeptanzkriterium");

// Feld- und Satztrenner fuer `git log`, wie in kit/checks.mjs: Botschaften sind freie Prosa.
const LOG_FELD = "\x1f";
const LOG_SATZ = "\x1e";
// Die Patches einer grossen Karte; was ueber der Grenze des Auftrags liegt, wird ein Ausfall (E11).
const GIT_PUFFER = 256 * 1024 * 1024;

/** Die Kennung der Auftragstreue im Titel einer Reparaturkarte (E6): die Nummer der Karte, sonst `null`. */
const KENNUNG = /Auftragstreue: (?:fehlt|unbelegt|ungefragt) in #(\d+)/;

// Die Fundblock-Zeilen der Rolle `auftragstreue`. SYNC: kit/rollen/auftragstreue.md
const FELDER = Object.freeze({
  Karte: "karteRoh",
  Abweichung: "abweichungRoh",
  Anforderung: "anforderungRoh",
  Fundstelle: "fundstelleRoh",
  Gegenprobe: "gegenprobe",
  Art: "art",
  // Die Karte eines bekannten Funds (Issue #2842); angenommen wird sie in kit/board/sicherheit.mjs.
  Bekannt: "bekanntRoh",
  // Die offene Karte, die einen Fund WICHTIG baut (Issue #2992); angenommen in kit/board/sicherheit.mjs.
  Baut: "bautRoh",
});
const FELD = feldMuster(FELDER);

/** Die feste Stufe je Abweichung (E5): Der Pruefer bestimmt sie nicht. */
const STUFE = Object.freeze({ fehlt: "KRITISCH", unbelegt: "WICHTIG", ungefragt: "WICHTIG" });

// Je ein Anfuehrungszeichen am Anfang und am Ende einer Anforderung, deutsch, englisch und gerade.
const ANFUEHRUNG = /^[„“"'‚‘]|[“”"'‘’]$/g;

const ohneKuerzung = (inhalt) => ({ text: inhalt, anzahl: 0, erhalten: 0 });

/** Der Text ohne die Zeilenumbrueche an seinem Ende; Leerraum davor bleibt im Wortlaut. */
function ohneZeilenendeAmSchluss(inhalt) {
  let ende = inhalt.length;
  while (ende > 0 && inhalt[ende - 1] === "\n") ende -= 1;
  return inhalt.slice(0, ende);
}

function git(wurzel, ...args) {
  return spawnSync("git", args, { cwd: wurzel, encoding: "utf-8", maxBuffer: GIT_PUFFER });
}

const commitDa = (wurzel, ref) => git(wurzel, "rev-parse", "--verify", "--quiet", `${ref}^{commit}`).status === 0;

/** Die Commits `von..bis` ohne Merges, aeltester zuerst: `[{ sha, betreff, karte }]` oder `{ fehler }`. */
function commitsDesBereichs(wurzel, von, bis) {
  const res = git(wurzel, "log", "--reverse", "--no-merges", `--format=%H${LOG_FELD}%s${LOG_FELD}%b${LOG_SATZ}`, `${von}..${bis}`);
  if (res.status !== 0) return { fehler: { ok: false, fehler: "git-gescheitert", grund: (res.stderr || res.error?.message || "").trim() } };
  const commits = [];
  for (const satz of res.stdout.split(LOG_SATZ)) {
    if (satz.trim() === "") continue;
    const [sha, betreff, rumpf = ""] = satz.replace(/^\n+/, "").split(LOG_FELD);
    commits.push({ sha, betreff, karte: kartennummerAusBotschaft(betreff, rumpf) });
  }
  return { commits };
}

/**
 * Ein Block der Rolle als Befund: `karte` (Nummer ohne `#`, sonst `?`), `abweichung` (`fehlt`,
 * `unbelegt`, `ungefragt`, sonst `null`), `anforderung` im Wortlaut ohne Anfuehrungszeichen,
 * `datei` und `fundstelle` aus der Zeile `Fundstelle:`, die Kennung (E6) und die feste Stufe (E5).
 * Eine unbekannte Abweichung behaelt die Stufe der Kopfzeile.
 */
function befundAus(block, wurzeln) {
  const befund = blockBefund(block, FELDER, FELD);
  befund.beleg = belegLesen(block.zeilen);
  const { datei, fundstelle } = fundstelleLesen(befund.fundstelleRoh, wurzeln);
  befund.karte = /#?(\d+)/.exec(befund.karteRoh ?? "")?.[1] ?? "?";
  const abweichung = String(befund.abweichungRoh ?? "").replaceAll("`", "").trim().toLowerCase();
  befund.abweichung = Object.hasOwn(STUFE, abweichung) ? abweichung : null;
  befund.anforderung = String(befund.anforderungRoh ?? "").trim().replaceAll(ANFUEHRUNG, "").trim() || null;
  befund.datei = datei ?? "?";
  befund.fundstelle = fundstelle;
  if (befund.abweichung !== null) befund.schweregrad = STUFE[befund.abweichung];
  const zusatz = befund.abweichung === "ungefragt" ? `, ${befund.datei}` : "";
  befund.kennung = `Auftragstreue: ${befund.abweichung ?? "?"} in #${befund.karte}${zusatz}`;
  return befund;
}

// Das Ergebnis einer Karte ohne Fund, wie die Rolle es verlangt: die feste Zeile
// `Karte #N: keine Abweichung`, Listenzeichen und Fettdruck sind Beiwerk. Eine blosse Kartennummer
// belegt keinen Pruefabschluss (Issue #2737). SYNC: kit/rollen/auftragstreue.md
const KARTE_OHNE_ABWEICHUNG = /^Karte #(\d+): ?keine Abweichung\b/i;
// Eine Zeile, die mit einer Karte beginnt, etwa der Grund, warum sie nicht geprueft ist (Issue #2759).
const KARTE_AM_ANFANG = /^Karte #(\d+)\b/i;

/** Die Zeilen des Teils ohne Listenzeichen und Fettdruck, wie die Rolle sie schreibt. */
const zeilenOhneBeiwerk = (teil) => teil.split(/\r?\n/).map((zeile) => zeile.replaceAll("*", "").trim().replace(/^[-+] /, "").trim());

/** Die Nummern der Karten, die `muster` am Anfang einer Zeile des Teils trifft. */
const kartenDerZeilen = (zeilen, muster) => new Set(zeilen.map((zeile) => muster.exec(zeile)?.[1]).filter(Boolean));

// Ein Kriterium zum Ergebnis der Pruefung, das der Pruefer ohne Urteil im Auftrag nicht bewertet
// (Issue #3186): `Unbewertet: „<Wortlaut>“ — <Grund>` unter der Zeile seiner Karte. SYNC: kit/rollen/auftragstreue.md
const UNBEWERTET = /^Unbewertet: ?(.*)$/i;
// Die Karte einer Zeile in beiden Formen der Rolle: `Karte #N…` und die Fundzeile `Karte: #N`
// (Issue #3200). SYNC: kit/rollen/auftragstreue.md
const KARTE_EINER_ZEILE = /^Karte:? ?#(\d+)\b/i;

/**
 * Die unbewerteten Kriterien des Teils (Issue #3186): `[{ karte, anforderung }]`, die Karte aus der
 * letzten Zeile davor, die mit einer Karte beginnt, auch der Fundzeile `Karte: #N` (Issue #3200;
 * sonst `?`), die Anforderung im Wortlaut ohne Anfuehrungszeichen und ohne den Grund hinter dem
 * Gedankenstrich. Sie sind kein Fund.
 */
function unbewerteteKriterien(zeilen) {
  const liste = [];
  let karte = "?";
  for (const zeile of zeilen) {
    karte = KARTE_EINER_ZEILE.exec(zeile)?.[1] ?? karte;
    const treffer = UNBEWERTET.exec(zeile);
    if (!treffer) continue;
    const wortlaut = treffer[1].split(/ [—–-] (?=[^—–-]*$)/)[0];
    liste.push({ karte, anforderung: wortlaut.trim().replaceAll(ANFUEHRUNG, "").trim() });
  }
  return liste;
}

/** Eine Kartennummer ohne `#` und Leerraum, gleich ob als Zahl oder Text gegeben. */
const nummerOhneRaute = (nr) => String(nr).trim().replace(/^#/, "");

/**
 * Die erwarteten Karten ohne Ergebnis (Issue #2759): erwartet sind `karten` und jede Karte, mit der
 * eine Zeile des Teils beginnt; ein Ergebnis ist ein Fundblock der Karte oder ihre Zeile
 * `Karte #N: keine Abweichung`. In der Reihenfolge der Erwartung, ohne Doppel.
 */
function kartenOhneErgebnis(zeilen, befunde, karten) {
  const mitErgebnis = kartenDerZeilen(zeilen, KARTE_OHNE_ABWEICHUNG);
  for (const b of befunde) mitErgebnis.add(b.karte);
  const erwartet = new Set([...karten.map(nummerOhneRaute).filter(Boolean), ...kartenDerZeilen(zeilen, KARTE_AM_ANFANG)]);
  return [...erwartet].filter((nr) => !mitErgebnis.has(nr));
}

/**
 * Urteil und Befunde einer Antwort der Rolle `auftragstreue` (E5, E13): nur ihr Teil hinter
 * `--- ROLLE auftragstreue ---`, ohne Trennzeilen die ganze Antwort. `kritisch`, wenn eine
 * Anforderung fehlt; `ausfall` bei leerem Teil und bei einem Teil ohne Fundblock und ohne Zeile
 * `Karte #N: keine Abweichung` — eine Fehlermeldung des Pruefers ist kein Ergebnis, auch wenn sie
 * eine Karte nennt (Issue #2718, #2737); `ausfall` auch, sobald eine erwartete Karte weder Fund
 * noch diese Zeile hat (Issue #2759), die gelesenen Funde stehen dann daneben, die Nummern dieser
 * Karten in `ohneErgebnis` (Issue #4119). Erwartet sind die Karten `karten` des Auftrags und jede, mit
 * der eine Zeile des Teils beginnt; sonst `ok`. `wurzeln` wie bei `reviewAuswerten`. Zeilen
 * `Unbewertet: …` stehen als `unbewertet` daneben und sind kein Fund (Issue #3186).
 */
export function auftragstreueAuswerten(antwort, { wurzeln = [], karten = [] } = {}) {
  const teil = typeof antwort === "string" ? rollenTeil(antwort, "auftragstreue") : "";
  if (teil.trim() === "") return { ergebnis: "ausfall", grund: t("antwortLeer"), befunde: [] };
  const befunde = bloeckeLesen(teil).map((block) => befundAus(block, wurzeln));
  const zeilen = zeilenOhneBeiwerk(teil);
  if (befunde.length === 0 && kartenDerZeilen(zeilen, KARTE_OHNE_ABWEICHUNG).size === 0) {
    return { ergebnis: "ausfall", grund: t("antwortOhneKarte"), befunde: [] };
  }
  const offen = kartenOhneErgebnis(zeilen, befunde, karten);
  const unbewertet = unbewerteteKriterien(zeilen);
  const daneben = unbewertet.length > 0 ? { befunde, unbewertet } : { befunde };
  if (offen.length > 0) return { ergebnis: "ausfall", grund: t("kartenOhneErgebnis", { karten: offen.map((nr) => `#${nr}`).join(", ") }), ...daneben, ohneErgebnis: offen };
  return { ergebnis: befunde.some((b) => b.schweregrad === "KRITISCH") ? "kritisch" : "ok", ...daneben };
}

/** Die Karte aus der Kennung einer Reparaturkarte der Auftragstreue (E4), sonst `null`. */
export function reparaturZiel(karte) {
  if (!traegtLabel(karte?.labels, "repair")) return null;
  return KENNUNG.exec(String(karte?.title ?? ""))?.[1] ?? null;
}

/** Der Abschnitt „Akzeptanzkriterium“ im Wortlaut, gleich unter welchem der beiden Namen; leer ist `null`. */
function kriteriumAus(body) {
  const abschnitt = zerlegeAbschnitte(body ?? "", { mitCode: true }).abschnitte.find((a) => a.titel === AKZEPTANZKRITERIUM);
  const wortlaut = abschnitt?.zeilen.join("\n").trim() ?? "";
  return wortlaut === "" ? null : wortlaut;
}

/**
 * Liest die Karten `nummern` vom Board in eine `Map`; `{ fehler }` bei der ersten unlesbaren. Mit
 * `nachsichtig` bleibt eine unlesbare Karte aus der `Map` und der Lauf geht weiter (Issue #2737).
 */
async function kartenLesen(board, nummern, karten, { nachsichtig = false } = {}) {
  for (const nr of nummern) {
    if (karten.has(nr)) continue;
    try {
      karten.set(nr, await board.getIssue(nr));  // eslint-disable-line no-await-in-loop -- NOSONAR S9382: das Board liest Karte fuer Karte
    } catch (err) {
      if (nachsichtig) continue;
      return { fehler: { ok: false, fehler: "dokument-nicht-lesbar", id: nr, grund: err.message } };
    }
  }
  return {};
}

/**
 * Die Karten des Bereichs in `karten`. Mit Buendel `nur` muss nur jede Karte darin lesbar sein; eine
 * Karte ausserhalb liest das Kit nur, um eine Reparaturkarte zu erkennen, und eine unlesbare dort
 * bricht nichts ab (Issue #2737). Ohne Buendel bricht jede unlesbare Karte ab.
 */
async function bereichLesen(board, reihenfolge, nur, karten) {
  if (nur === null) return kartenLesen(board, reihenfolge, karten);
  const buendel = new Set(nur.map(String));
  const gelesen = await kartenLesen(board, reihenfolge.filter((nr) => buendel.has(nr)), karten);
  if (gelesen.fehler) return gelesen;
  return kartenLesen(board, reihenfolge, karten, { nachsichtig: true });
}

// Die Urteile der Pruefung, die ein Auftrag als Beleg nennt; jedes andere ist „kein Urteil“ (Issue #3186).
const URTEILE = Object.freeze(["gruen", "rot"]);

/**
 * Die feste Zeile zum Ergebnis der Pruefung fuer den gelesenen Stand (Issue #3186, Regel
 * `R-card-order-fidelity`): Urteil, Commit und die Adresse des Laufs im Build-Dienst, ohne Adresse
 * das Urteil der Pruefung auf diesem Rechner. Ohne `pruefung`, ohne Commit oder mit einem anderen
 * Urteil als `gruen` und `rot` sagt sie, dass kein Urteil vorliegt. An ihr allein misst der Pruefer
 * ein Kriterium zum Ergebnis der Pruefung.
 */
export function pruefungsZeile(pruefung) {
  const urteil = String(pruefung?.urteil ?? "");
  const commit = String(pruefung?.commit ?? "").trim();
  if (!URTEILE.includes(urteil) || commit === "") return t("pruefungOhne");
  const werte = { urteil: t(`urteil_${urteil}`), commit: commit.slice(0, 12) };
  const adresse = String(pruefung.adresse ?? "").trim();
  return adresse === "" ? t("pruefungLokal", werte) : t("pruefungMitLauf", { ...werte, adresse });
}

/**
 * Der Text des Auftrags einer Karte: Kopf, die Zeile zum Ergebnis der Pruefung (Issue #3186),
 * Kriterium, Reparaturen, die Patches ihrer Commits. Dateien mit dem Git-Attribut
 * `linguist-generated` fehlen im Patch, je Commit nennt eine Zeile sie (Issue #2762).
 */
function auftragText(wurzel, { karte, titel, kriterium, commits, reparaturen, pruefung }, kuerzen) {
  const teile = [t("kartenKopf", { karte, titel }), pruefungsZeile(pruefung), t("kriteriumKopf"), kriterium, ""];
  if (reparaturen.length > 0) teile.push(t("reparaturen", { karten: reparaturen.map((r) => `#${r}`).join(", ") }), "");
  teile.push(t("aenderungKopf", { anzahl: commits.length }));
  let anzahl = 0;
  let erhalten = 0;
  for (const c of commits) {
    const erzeugt = erzeugteGeaenderte(wurzel, ["show", "--format=", c.sha]);
    const patch = git(wurzel, "show", "--format=", "--no-color", "--patch", c.sha, ...ohnePfade(erzeugt));
    if (patch.status !== 0) return { fehler: { ok: false, fehler: "git-gescheitert", grund: (patch.stderr || patch.error?.message || "").trim() } };
    const gekuerzt = kuerzen(patch.stdout);
    anzahl += gekuerzt.anzahl;
    erhalten += gekuerzt.erhalten;
    teile.push(t("commitKopf", { commit: c.sha.slice(0, 12), betreff: c.betreff }));
    if (erzeugt.length > 0) teile.push(t("erzeugtWeggelassen", { pfade: erzeugt.join(", ") }));
    teile.push(ohneZeilenendeAmSchluss(gekuerzt.text));
  }
  return { text: `${teile.join("\n")}\n`, anzahl, erhalten };
}

/**
 * Ob eine gepruefte Karte zum Buendel `nur` gehoert (Issue #2720): eine Reparaturkarte darin als die
 * Karte aus ihrer Kennung (`ziel`). Ohne Buendel gehoert jede Karte dazu.
 */
function imBuendel(nur, ziel) {
  if (nur === null) return () => true;
  const erlaubt = new Set(nur.map((nr) => ziel.get(String(nr)) ?? String(nr)));
  return (nr) => erlaubt.has(nr);
}

/**
 * Die Karten des Bereichs `von..bis` (E3, E4, E10, E12). Rueckgabe `{ ok: true, karten,
 * ohneKriterium, ohneKarte, auftraege, text, blobsGekuerzt, blobsErhalten }`: `karten` die
 * gepruefte Karten in der Reihenfolge ihres ersten Commits, `auftraege` je Karte `{ karte, titel,
 * commits, reparaturen, text }`, `text` alle Auftraege fuer `{{AUFTRAEGE}}`. `kuerzen` nimmt den
 * Patch eines Commits und gibt `{ text, anzahl, erhalten }` (die Blob-Kuerzung von `review-brief`).
 * Mit `nur` (Kartennummern, das Buendel des Code-Reviews) werden nur diese Karten geprueft, eine
 * Reparaturkarte als die Karte aus ihrer Kennung, je Karte mit allen ihren Commits ab `von`
 * (Issue #2720); eine unlesbare Karte ausserhalb des Buendels bricht dabei nicht ab (Issue #2737).
 * `pruefung` `{ urteil, commit, adresse }` ist das Urteil der Pruefung fuer den gelesenen Stand; jeder
 * Auftrag nennt es in seiner zweiten Zeile (`pruefungsZeile`, Issue #3186).
 * Fehler: `commit-unbekannt`, `dokument-nicht-lesbar`, `git-gescheitert`.
 */
export async function kartenDesBereichs({ wurzel, von, bis = "HEAD", board, kuerzen = ohneKuerzung, nur = null, pruefung = null }) {
  for (const ref of [von, bis]) {
    if (!commitDa(wurzel, ref)) return { ok: false, fehler: "commit-unbekannt", commit: ref };
  }
  const { commits, fehler } = commitsDesBereichs(wurzel, von, bis);
  if (fehler) return fehler;

  const ohneKarte = commits.filter((c) => c.karte === null).map((c) => ({ commit: c.sha.slice(0, 12), betreff: c.betreff }));
  const reihenfolge = [...new Set(commits.filter((c) => c.karte !== null).map((c) => c.karte))];
  const karten = new Map();
  const gelesen = await bereichLesen(board, reihenfolge, nur, karten);
  if (gelesen.fehler) return gelesen.fehler;

  // Reparaturkarten der Auftragstreue zaehlen zur Karte aus ihrer Kennung (E4).
  const ziel = new Map();
  for (const nr of reihenfolge) {
    const z = reparaturZiel(karten.get(nr));
    if (z !== null && z !== nr) ziel.set(nr, z);
  }
  const geprueft = [...new Set(reihenfolge.map((nr) => ziel.get(nr) ?? nr))].filter(imBuendel(nur, ziel));
  const nachgelesen = await kartenLesen(board, geprueft, karten);
  if (nachgelesen.fehler) return nachgelesen.fehler;

  const ohneKriterium = [];
  const auftraege = [];
  let blobsGekuerzt = 0;
  let blobsErhalten = 0;
  for (const nr of geprueft) {
    const karte = karten.get(nr);
    const titel = karte.title ?? "";
    const kriterium = kriteriumAus(karte.body);
    if (kriterium === null) {
      ohneKriterium.push({ karte: nr, titel });
      continue;
    }
    const reparaturen = reihenfolge.filter((r) => ziel.get(r) === nr);
    const eigene = commits.filter((c) => c.karte === nr || reparaturen.includes(c.karte));
    const auftrag = auftragText(wurzel, { karte: nr, titel, kriterium, commits: eigene, reparaturen, pruefung }, kuerzen);
    if (auftrag.fehler) return auftrag.fehler;
    blobsGekuerzt += auftrag.anzahl;
    blobsErhalten += auftrag.erhalten;
    auftraege.push({ karte: nr, titel, commits: eigene.map((c) => c.sha.slice(0, 12)), reparaturen, text: auftrag.text });
  }
  return {
    ok: true,
    karten: auftraege.map((a) => a.karte),
    ohneKriterium,
    ohneKarte,
    auftraege,
    text: auftraegeVerbinden(auftraege),
    blobsGekuerzt,
    blobsErhalten,
  };
}

/** Die Auftraege mehrerer Karten als ein Text, eine Leerzeile dazwischen. */
const auftraegeVerbinden = (auftraege) => auftraege.map((a) => a.text).join("\n");

/**
 * Stuecke aus ganzen Karten (E11): Benachbarte Karten teilen sich ein Stueck, solange der fertige
 * Auftrag — `rahmenZeichen` fuer die Rolle ohne `{{AUFTRAEGE}}` plus die Auftraege — unter `grenze`
 * bleibt. Eine Karte allein ueber der Grenze wird nicht geteilt, sondern ist ein Ausfall mit Karte
 * und Zeichenzahl im Grund. Rueckgabe `{ stuecke: [{ karten, text, zeichen }], ausfaelle: [{ karte,
 * zeichen, grund }] }`; `text` ist der Wert fuer `{{AUFTRAEGE}}` des Stuecks.
 */
export function stueckeNachKarten(auftraege, { grenze, rahmenZeichen = 0 }) {
  const stuecke = [];
  const ausfaelle = [];
  let aktuell = null;
  for (const a of auftraege) {
    const allein = rahmenZeichen + a.text.length;
    if (allein > grenze) {
      ausfaelle.push({ karte: a.karte, zeichen: allein, grund: t("karteZuGross", { karte: a.karte, zeichen: allein, grenze }) });
      continue;
    }
    const zusammen = aktuell === null ? null : auftraegeVerbinden([aktuell, a]);
    if (zusammen !== null && rahmenZeichen + zusammen.length <= grenze) {
      aktuell.karten.push(a.karte);
      aktuell.text = zusammen;
      aktuell.zeichen = rahmenZeichen + zusammen.length;
      continue;
    }
    aktuell = { karten: [a.karte], text: a.text, zeichen: allein };
    stuecke.push(aktuell);
  }
  return { stuecke, ausfaelle };
}
