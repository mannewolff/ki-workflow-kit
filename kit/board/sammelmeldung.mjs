// SPDX-License-Identifier: MIT
/**
 * board/sammelmeldung.mjs — die Sammelmeldung je Lauf (Issue #2882, Plan #2858, E2, E3, E4, E19,
 * E20; Fachplan #2855, Kriterien 9 und 10; Regel `R-collective-report`). Jede Grenze, die einen
 * Lauf nicht mehr anhaelt, wird hier als Eintrag gesammelt; am Ende schreibt der Lauf hoechstens
 * eine `[Human]`-Karte im Backlog, unter `## Aufgabe` je Eintrag eine Zeile
 * `- [ ] Meldung: <regel> | <gegenstand> — <Satz fuer den PO>`.
 *
 * Der Schluessel eines Eintrags ist `<regel> | <gegenstand>`, ohne Messwert (E3). Vor dem
 * Schreiben liest das Modul alle offenen Karten, deren Titel mit `Meldungen des Laufs` beginnt,
 * und laesst jeden Eintrag aus, dessen Schluessel dort mit leerem Kaestchen steht; eine Karte in
 * Done gilt als ganz erledigt. Das gilt ueber Rechner hinweg, weil das Board die Quelle ist und
 * keine lokale Liste. Zwei Laeufe, die zeitgleich denselben Eintrag schreiben, koennen ihn doppelt
 * setzen; das nimmt der Plan hin.
 *
 * Zwischen `eintragen` und `sammelmeldungSchreiben` liegen die Eintraege in einer Datei je Lauf
 * unter `.claude/lauf/` (dem Ordner des Laufstands, nicht versioniert): Ein unsauberer
 * Arbeitsbaum haelt den Runner hart an. Dieselbe Datei merkt sich die Karte des Laufs, damit ein
 * zweiter Aufruf sie ergaenzt statt eine zweite anzulegen.
 *
 * Ein Eintrag mit `erledigt: true` steht abgehakt (Issue #3895, Plan #3884 E4). Eine neue Karte nur aus
 * solchen geht gleich nach Done; liegt die Karte des Laufs dort, kommt nur noch Erledigtes dazu, und
 * Offenes bekommt eine neue Karte, die der Lauf danach weiterfuehrt.
 *
 * `adapter` ist ein Tracker aus kit/board/adapter.mjs oder etwas mit denselben Methoden:
 * `listIssues(status?)`, `getIssue(id)`, `createIssue({ title, body })`, `updateIssue(id, { body })`,
 * `moveIssue(id, status)`.
 *
 * QUELLE DER WAHRHEIT: Diese Datei wird im Kit-Repo (claude-workflow-kit) gepflegt.
 * Aenderungen ausschliesslich hier vornehmen, danach `node tools/sync-blobs.mjs`.
 */

import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { BoardError } from "./grundlagen.mjs";
import { meldungBauen } from "./meldung.mjs";
import { EINTRAG_ZEILE, FOLGEZEILE, OFFENE_ZEILE, SCHLUESSEL_TRENNER, TEXT_TRENNER, eintraegeVon, istSammelmeldung } from "./menschenkarten.mjs";
import { markerName, praefix, prozessSprache, text } from "./namen.mjs";

// Die Texte an den Menschen liegen unter kit/texte/board-sammelmeldung.mjs.
import { TEXTE } from "../texte/board-sammelmeldung.mjs";

export { TEXTE, istSammelmeldung };

const t = (schluessel, werte) => text(TEXTE, schluessel, werte);

// Der Ordner des Laufstands (kit/night/laufstand.mjs, LAUF_ORDNER), hier ohne dessen Importe.
const ABLAGE_ORDNER = join(".claude", "lauf");
const ABLAGE_ENDUNG = ".meldungen.json";
// Der Name der Ablage eines Aufrufs ohne Lauf (Skill ohne Runner): bis `flush` ein Lauf.
const OHNE_LAUF = "ohne-lauf";
const KURZ_LAENGE = 17;

const istText = (wert) => typeof wert === "string" && wert.trim() !== "";
const istEinzeilig = (wert) => !/[\r\n]/.test(wert);

/** Der Schluessel eines Eintrags: `<regel> | <gegenstand>`, ohne Messwert (E3). */
export function schluessel(eintrag) {
  return `${String(eintrag.regel).trim()}${SCHLUESSEL_TRENNER}${String(eintrag.gegenstand).trim()}`;
}

/** Der letzte Teil der Lauf-ID, ohne Zeichen, die im Titel stoeren, hoechstens 17 Zeichen. */
export function laufKurz(id) {
  const letzter = String(id).split("/").findLast(Boolean) ?? "";
  return letzter.replaceAll(/[^A-Za-z0-9-]/g, "").slice(0, KURZ_LAENGE);
}

/** Die Felder, die fehlen duerfen: Messwert und Grenze, der Bericht und ob der Eintrag erledigt ist. */
function freieFelderFehler(eintrag) {
  for (const feld of ["wert", "grenze"]) {
    const wert = eintrag[feld];
    if (wert === undefined || wert === null || typeof wert === "number") continue;
    if (typeof wert !== "string" || !istEinzeilig(wert)) return t("fehlerWert", { feld });
  }
  // Ein Bericht darf mehrzeilig sein und steht unveraendert unter dem Eintrag (Issue #3750).
  if (eintrag.bericht !== undefined && eintrag.bericht !== null && !istText(eintrag.bericht)) return t("fehlerBericht", { feld: "bericht" });
  if (eintrag.erledigt !== undefined && typeof eintrag.erledigt !== "boolean") return t("fehlerErledigt", { feld: "erledigt" });
  return null;
}

/** Die Pflichtfelder: vorhanden, eine Zeile, ohne den Trenner, der den Schluessel oder die Zeile teilt. */
function feldFehler(eintrag) {
  const pflicht = [["regel", [SCHLUESSEL_TRENNER, TEXT_TRENNER]], ["gegenstand", [TEXT_TRENNER]], ["text", []]];
  for (const [feld, trenner] of pflicht) {
    const wert = eintrag?.[feld];
    if (!istText(wert)) return t("fehlerFeld", { feld });
    if (!istEinzeilig(wert)) return t("fehlerEinzeilig", { feld });
    const getroffen = trenner.find((z) => wert.includes(z));
    if (getroffen) return t("fehlerTrenner", { feld, trenner: getroffen.trim() });
  }
  return freieFelderFehler(eintrag);
}

/** Der Lauf als `{ id, root }`; ein Text ist die Lauf-ID. */
function laufAus(lauf) {
  const roh = typeof lauf === "string" ? { id: lauf } : (lauf ?? {});
  return { id: roh.id ? String(roh.id) : null, root: roh.root ?? process.cwd(), modell: roh.modell ?? null };
}

const dateiname = (id) => `${id ? id.replaceAll(/[^\w.-]/g, "_") : OHNE_LAUF}${ABLAGE_ENDUNG}`;
const ablagePfad = ({ id, root }) => join(root, ABLAGE_ORDNER, dateiname(id));

/**
 * Der Stand der Ablage eines Laufs: `{ lauf, karte, geschrieben, erledigt, eintraege }`. `erledigt` sind die
 * Schluessel der abgehakt geschriebenen Eintraege, getrennt, weil sie keinen spaeteren offenen sperren.
 */
function ablageLesen(lauf) {
  const pfad = ablagePfad(lauf);
  if (!existsSync(pfad)) return { lauf: lauf.id, karte: null, geschrieben: [], erledigt: [], eintraege: [] };
  try {
    const stand = JSON.parse(readFileSync(pfad, "utf-8"));
    return {
      lauf: stand.lauf ?? lauf.id,
      karte: stand.karte ?? null,
      geschrieben: Array.isArray(stand.geschrieben) ? stand.geschrieben : [],
      erledigt: Array.isArray(stand.erledigt) ? stand.erledigt : [],
      eintraege: Array.isArray(stand.eintraege) ? stand.eintraege : [],
    };
  } catch (e) {
    throw new BoardError(t("fehlerAblage", { datei: pfad, grund: e.message }));
  }
}

function ablageSchreiben(lauf, stand) {
  mkdirSync(join(lauf.root, ABLAGE_ORDNER), { recursive: true });
  writeFileSync(ablagePfad(lauf), `${JSON.stringify(stand, null, 2)}\n`);
}

/** Ein Stempel wie der des Runners (`2026-11-30-190555`) fuer einen Aufruf ohne Lauf. */
const stempel = (jetzt) => jetzt.toISOString().slice(0, 19).replace("T", "-").replaceAll(":", "");

/**
 * Traegt einen Eintrag `{ regel, gegenstand, text, wert, grenze, bericht, erledigt }` in die Ablage des Laufs ein.
 * Derselbe Schluessel im selben Lauf bleibt ein Eintrag, der juengste Wert gilt. Ein Eintrag, der
 * nicht in die Form passt, wirft und laesst die Ablage unberuehrt. Rueckgabe: `{ lauf, schluessel }`.
 */
export function eintragen(lauf, eintrag, { jetzt = new Date() } = {}) {
  const fehler = feldFehler(eintrag);
  if (fehler) throw new BoardError(fehler);
  const wo = laufAus(lauf);
  const stand = ablageLesen(wo);
  const neu = { regel: eintrag.regel.trim(), gegenstand: eintrag.gegenstand.trim(), text: eintrag.text.trim() };
  if (eintrag.wert !== undefined && eintrag.wert !== null) neu.wert = eintrag.wert;
  if (eintrag.grenze !== undefined && eintrag.grenze !== null) neu.grenze = eintrag.grenze;
  if (istText(eintrag.bericht)) neu.bericht = eintrag.bericht;
  if (eintrag.erledigt) neu.erledigt = true;
  const key = schluessel(neu);
  const eintraege = [...stand.eintraege.filter((e) => schluessel(e) !== key), neu];
  ablageSchreiben(wo, { ...stand, lauf: stand.lauf ?? stempel(jetzt), eintraege });
  return { lauf: stand.lauf ?? stempel(jetzt), schluessel: key };
}

/** Die Eintraege eines Laufs in der Reihenfolge, in der sie zuerst kamen. */
export function eintraegeLesen(lauf) {
  return ablageLesen(laufAus(lauf)).eintraege;
}

/** Die Schluessel der Zeilen mit leerem Kaestchen im Body einer Sammelmeldung. */
function offeneZeilen(body) {
  return String(body ?? "").split(/\r?\n/).map((z) => OFFENE_ZEILE.exec(z)?.[1].trim()).filter(Boolean);
}

/**
 * Die Sammelmeldungen am Board, die nicht in Done liegen, als `{ id, title, body }`. Die Spalte Done
 * kommt aus der gefilterten Liste, weil nicht jeder Tracker sie in der ungefilterten nennt; einen
 * fehlenden Body holt `getIssue`.
 */
async function offeneSammelmeldungen(adapter) {
  const karten = (await adapter.listIssues()).filter((k) => istSammelmeldung(k.title));
  if (karten.length === 0) return [];
  const erledigt = new Set((await adapter.listIssues("done")).map((k) => String(k.id)));
  const offen = [];
  for (const karte of karten) {
    const id = String(karte.id);
    if (karte.status === "done" || erledigt.has(id)) continue;
    const body = karte.body ?? (await adapter.getIssue(id)).body;  // eslint-disable-line no-await-in-loop -- NOSONAR S9382: nur fuer Karten ohne Body in der Liste
    offen.push({ id, title: karte.title, body });
  }
  return offen;
}

/**
 * Die Schluessel aller offenen Eintraege am Board (E3): aus jeder Sammelmeldung, die nicht in Done
 * liegt, jede Zeile mit leerem Kaestchen.
 */
export async function offeneSchluessel(adapter) {
  return new Set((await offeneSammelmeldungen(adapter)).flatMap((karte) => offeneZeilen(karte.body)));
}

/** Gehoert der Schluessel zur Regel? Der Gegenstand zaehlt nicht: Er folgt der Sprache des Projekts. */
const istRegel = (key, regel) => key.startsWith(`${regel}${SCHLUESSEL_TRENNER}`);

/** Die Regel des Eintrags, der den fehlenden eigenen Zugang des Taktgebers nennt (Issue #3598, Plan #3581 E15). */
export const ZUGANG_REGEL = "vorarbeit-zugang";

/** Steht an dieser Karte ein offener Eintrag der Regel (Issue #3598)? Fuer Karten, die der Aufrufer schon hat. */
export const regelOffenAn = (karte, regel) => istSammelmeldung(karte.title) && offeneZeilen(karte.body).some((key) => istRegel(key, regel));

/** Die Sammelmeldungen am Board mit einem offenen Eintrag der Regel, gleich in welcher Spalte ausser Done. */
export async function kartenMitRegel(adapter, regel) {
  return (await offeneSammelmeldungen(adapter)).filter((karte) => regelOffenAn(karte, regel));
}

/**
 * Hakt jeden offenen Eintrag der Regel ab, sobald sein Anlass behoben ist (Issue #3598, Plan #3581
 * E15). Alles andere an der Karte bleibt, wie es ist. Rueckgabe die Nummern der geaenderten Karten.
 */
export async function eintragAbhaken(adapter, regel) {
  const karten = await kartenMitRegel(adapter, regel);
  for (const { id, body } of karten) {
    const zeilen = body.split("\n").map((z) => {
      const key = OFFENE_ZEILE.exec(z)?.[1].trim();
      return key !== undefined && istRegel(key, regel) ? z.replace("[ ]", "[x]") : z;
    });
    await adapter.updateIssue(id, { body: zeilen.join("\n") }); // eslint-disable-line no-await-in-loop -- NOSONAR S9382: nacheinander, keine Schreibwelle
  }
  return karten.map((karte) => karte.id);
}

/**
 * Die Karte `{ title, body, … }` ohne die Eintraege der Regel (Issue #3704, Plan #3687 E17): Die App zeigt
 * sie dem Kunden beim Anbieter nicht. `null`, wenn danach kein Eintrag mehr offen ist oder keiner bleibt;
 * ohne Eintrag der Regel die Karte selbst.
 */
export function ohneEintraege(karte, regel) {
  if (!istSammelmeldung(karte.title)) return karte;
  const bleibt = [];
  let andere = 0;
  let getroffen = false;
  let imEintrag = false;
  for (const zeile of String(karte.body ?? "").split("\n")) {
    const key = EINTRAG_ZEILE.exec(zeile)?.[1].trim();
    if (key === undefined) imEintrag &&= FOLGEZEILE.test(zeile);
    else imEintrag = istRegel(key, regel);
    if (imEintrag) getroffen = true;
    else bleibt.push(zeile);
    if (key !== undefined && !imEintrag) andere += 1;
  }
  if (!getroffen) return karte;
  const body = bleibt.join("\n");
  const nurAusfallOffen = regelOffenAn(karte, regel) && offeneZeilen(body).length === 0;
  return andere === 0 || nurAusfallOffen ? null : { ...karte, body };
}

/** Ein mehrzeiliger Bericht als Folgezeilen des Listenpunkts: jede Zeile eingerueckt, leere bleiben leer. */
const berichtZeilen = (bericht) => String(bericht).replaceAll("\r\n", "\n").split("\n").map((z) => (z === "" ? "" : `  ${z}`));

/**
 * Die Zeilen eines Eintrags unter `## Aufgabe`: Kaestchen, Grenze und Wert, die zwei Wege. Ein
 * Eintrag mit Bericht (Issue #3750) traegt statt der zwei Wege den Bericht, unveraendert eingerueckt.
 * Ein erledigter ist angehakt und nennt keine Wege.
 */
function eintragZeilen(eintrag) {
  const kopf = t("eintragZeile", { schluessel: schluessel(eintrag), text: eintrag.text });
  const zeilen = [eintrag.erledigt ? kopf.replace("[ ]", "[x]") : kopf];
  if (eintrag.grenze !== undefined) zeilen.push(t("eintragGrenze", { grenze: eintrag.grenze, wert: eintrag.wert ?? "?" }));
  else if (eintrag.wert !== undefined) zeilen.push(t("eintragWert", { wert: eintrag.wert }));
  if (istText(eintrag.bericht)) zeilen.push(...berichtZeilen(eintrag.bericht));
  else if (!eintrag.erledigt) zeilen.push(t("eintragWege"));
  return zeilen;
}

/** Was oben fuer den PO steht, je nachdem ob unter den `anzahl` Eintraegen offene und erledigte sind. */
function poTeil({ anzahl, offene, erledigte }) {
  if (!offene) return { was: t("poWasErledigt"), handlungen: [] };
  const was = [t("poWas", { anzahl }), ...(erledigte ? [t("poErledigtDabei")] : [])].join(" ");
  return { was, handlungen: [t("poHandlungEntscheiden"), t("poHandlungAbhaken")] };
}

/**
 * Titel und Body der Sammelmeldung: oben der Teil fuer den PO in der Form von `meldungBauen`,
 * darunter `## Aufgabe` mit den Eintraegen, `## Akzeptanzkriterium` und `## Abhaengigkeiten`.
 */
export function sammelmeldungBauen({ lauf, kurz, eintraege, datum, modell = null }) {
  const einzelheiten = [t("einzelheitenLauf", { lauf }), ...(modell ? [t("einzelheitenAutor", { modell })] : [])].join("\n");
  const kontext = meldungBauen({
    kopf: markerName("kontext", prozessSprache()),
    ...poTeil({ anzahl: eintraege.length, offene: eintraege.some((e) => !e.erledigt), erledigte: eintraege.some((e) => e.erledigt) }),
    einzelheiten,
    ziel: "board",
  });
  const body = [kontext, "", t("aufgabe"), ...eintraege.flatMap(eintragZeilen), "", t("akzeptanz"), "", t("abhaengigkeiten"), ""].join("\n");
  return { titel: `${praefix("mensch")} ${t("titel", { lauf: kurz, datum })}`, body };
}

/**
 * Der Body, dessen Kopf „nichts zu tun“ sagt, mit dem Kopf fuer offene Eintraege: Die Karte aus nur
 * Erledigtem blieb offen (ihr Zug nach Done scheiterte, oder ein Mensch holte sie zurueck), und jetzt
 * kommt Offenes dazu. Jeder andere Body bleibt, wie er ist.
 */
function kopfFuerOffenes(body, anzahl) {
  const kopf = (teil) => meldungBauen({ ...poTeil(teil), ziel: "board" });
  return body.replace(kopf({ offene: false }), () => kopf({ anzahl, offene: true, erledigte: true }));
}

/** Der Body mit den Eintraegen `neu` am Ende von `## Aufgabe`, vor `## Akzeptanzkriterium`. */
function ergaenzt(karte, eintraege) {
  const neu = eintraege.flatMap(eintragZeilen);
  const alt = String(karte.body ?? "");
  const body = eintraege.some((e) => !e.erledigt) ? kopfFuerOffenes(alt, eintraegeVon(karte).length + eintraege.length) : alt;
  const zeilen = body.split("\n");
  const kopf = t("akzeptanz").split("\n")[0];
  let ende = zeilen.findIndex((z) => z.trim() === kopf);
  if (ende === -1) ende = zeilen.length;
  while (ende > 0 && zeilen[ende - 1].trim() === "") ende -= 1;
  return [...zeilen.slice(0, ende), ...neu, ...zeilen.slice(ende)].join("\n");
}

// Eine Kartenkennung, wie sie die Tracker vergeben (Zahl, genullte Zahl, Kurzkennung): ohne
// Punkt, Schraegstrich oder Rueckstrich, damit kein Adapter daraus einen Pfad ausserhalb seines
// Kartenordners bilden kann (Issue #2930).
const KARTEN_KENNUNG = /^[A-Za-z0-9][\w-]{0,63}$/;
// Die Zeile `Lauf: <id>` der Einzelheiten in beiden Sprachen, als Praefix vor der Kennung.
const LAUF_ZEILEN = Object.values(TEXTE).map((s) => s.einzelheitenLauf.replace("{lauf}", ""));

/**
 * Die Karte aus der Ablage, wenn sie nachweislich die Sammelmeldung dieses Laufs ist, sonst `null`
 * (Issue #2930, Angriffsklasse `befehl-aus-text`). Die Ablage unter `.claude/lauf/` ist nicht
 * versioniert und kann von aussen geschrieben sein: Ihr Feld `karte` darf weder einen Pfad
 * bestimmen noch eine fremde Karte zum Schreibziel machen. Darum gilt sie nur, wenn sie die Form
 * einer Kartenkennung hat, der Titel die Sammelmeldung kennzeichnet und die Einzelheiten diesen
 * Lauf nennen. Andernfalls legt der Lauf seine eigene Karte an. Rueckgabe: `{ karte, title, body, inDone }`.
 */
async function eigeneKarte(ausAblage, lauf, adapter) {
  const istNummer = typeof ausAblage === "number" && Number.isSafeInteger(ausAblage) && ausAblage > 0;
  const karte = istNummer ? String(ausAblage) : ausAblage;
  if (typeof karte !== "string" || !KARTEN_KENNUNG.test(karte)) return null;
  const vorhanden = await adapter.getIssue(karte);
  if (!istSammelmeldung(vorhanden?.title)) return null;
  const zeilen = new Set(String(vorhanden.body ?? "").split(/\r?\n/).map((z) => z.trim()));
  const gehoertDazu = LAUF_ZEILEN.some((anfang) => zeilen.has(`${anfang}${lauf}`));
  if (!gehoertDazu) return null;
  // Nicht jeder Tracker nennt die Spalte an der einzelnen Karte; die gefilterte Liste kennt sie immer.
  const inDone = vorhanden.status ? vorhanden.status === "done" : (await adapter.listIssues("done")).some((k) => String(k.id) === karte);
  return { karte, title: vorhanden.title, body: vorhanden.body, inDone };
}

/** Zieht die Karte nach Done; ein Fehlschlag haelt nichts an, denn die Karte steht. Rueckgabe sein Grund oder `null`. */
async function nachDone(karte, adapter) {
  try {
    await adapter.moveIssue(karte, "done");
    return null;
  } catch (e) {
    return String(e.message).split("\n")[0];
  }
}

/** Ob Offenes auf die Karte darf: nicht nach Done, und kein Schluessel stuende dort ein zweites Mal. */
function nimmtOffenes(karte, offene) {
  if (karte.inDone) return false;
  const vorhanden = new Set(eintraegeVon(karte).map((e) => e.schluessel));
  return !offene.some((e) => vorhanden.has(schluessel(e)));
}

/**
 * Schreibt die neuen Eintraege des Laufs in seine Sammelmeldung (E2, E3). Neu ist ein Eintrag,
 * den dieser Lauf noch nicht geschrieben hat und dessen Schluessel am Board nicht offen steht.
 * Ohne neuen Eintrag entsteht keine Karte; ohne Eintrag fragt das Modul das Board nicht. Hat der
 * Lauf schon eine Karte, ergaenzt es sie, statt eine zweite anzulegen; Offenes bekommt eine neue,
 * wenn sie in Done liegt oder den Schluessel schon abgehakt traegt (Issue #3895).
 * Rueckgabe: `{ lauf, karte, neu, ausgelassen }`, `karte` ist `null`, wenn nichts geschrieben wurde,
 * und die neue, wenn zwei beschrieben wurden; dazu `zugFehler`, wenn der Zug nach Done scheiterte.
 */
export async function sammelmeldungSchreiben(lauf, adapter, { jetzt = new Date() } = {}) {
  const wo = laufAus(lauf);
  let stand = ablageLesen(wo);
  const kennung = stand.lauf ?? wo.id;
  const wartend = stand.eintraege.filter((e) => !stand.geschrieben.includes(schluessel(e)) && !(e.erledigt && stand.erledigt.includes(schluessel(e))));
  if (wartend.length === 0) return { lauf: kennung, karte: null, neu: [], ausgelassen: [] };
  // Nach jedem Schreiben am Board gemerkt: Scheitert das naechste, schreibt ein zweiter Aufruf nichts doppelt.
  const merken = (eintraege, karte = stand.karte) => {
    const keys = (erledigt) => eintraege.filter((e) => Boolean(e.erledigt) === erledigt).map(schluessel);
    stand = { ...stand, lauf: kennung, karte, geschrieben: [...stand.geschrieben, ...keys(false)], erledigt: [...stand.erledigt, ...keys(true)] };
    ablageSchreiben(wo, stand);
  };
  const amBoard = await offeneSchluessel(adapter);
  const neu = wartend.filter((e) => !amBoard.has(schluessel(e)));
  const schonOffen = wartend.filter((e) => !neu.includes(e));
  const ergebnis = { lauf: kennung, karte: null, neu: neu.map(schluessel), ausgelassen: schonOffen.map(schluessel) };
  if (schonOffen.length > 0) merken(schonOffen);
  if (neu.length === 0) return ergebnis;

  const vorher = await eigeneKarte(stand.karte, wo.id ?? kennung, adapter);
  let fuerNeue = neu;
  if (vorher) {
    const offene = neu.filter((e) => !e.erledigt);
    fuerNeue = nimmtOffenes(vorher, offene) ? [] : offene;
    const dazu = neu.filter((e) => !fuerNeue.includes(e));
    if (dazu.length > 0) {
      await adapter.updateIssue(vorher.karte, { body: ergaenzt(vorher, dazu) });
      merken(dazu, vorher.karte);
    }
  }
  if (fuerNeue.length === 0) return { ...ergebnis, karte: vorher.karte };

  const modell = wo.modell || String(process.env.KIT_AGENT_MODEL ?? "").trim() || null;
  const { titel, body } = sammelmeldungBauen({ lauf: kennung, kurz: laufKurz(kennung), eintraege: fuerNeue, datum: jetzt.toISOString().slice(0, 10), modell });
  const karte = String((await adapter.createIssue({ title: titel, body })).id);
  merken(fuerNeue, karte);
  const zugFehler = fuerNeue.every((e) => e.erledigt) ? await nachDone(karte, adapter) : null;
  return { ...ergebnis, karte, ...(zugFehler ? { zugFehler } : {}) };
}

// ============================================================
// Kommando `notice add | flush` (E4): fuer Skills ohne Runner, etwa push main
// ============================================================

/** Der Lauf eines Aufrufs: `--run`, sonst `KIT_NIGHT_RUN`, sonst die Ablage ohne Lauf. */
function laufDesAufrufs(args, { root, env }) {
  const id = istText(args.run) ? args.run.trim() : (env.KIT_NIGHT_RUN ?? "").trim() || null;
  return { id, root };
}

function eintraegeAusDatei(datei) {
  if (!istText(datei)) throw new BoardError(t("fehlerOhneDatei"));
  try {
    const daten = JSON.parse(readFileSync(datei, "utf-8"));
    return Array.isArray(daten) ? daten : [daten];
  } catch (e) {
    throw new BoardError(t("fehlerDatei", { datei, grund: e.code || e.message }));
  }
}

/**
 * Die Achse `notice` von board.mjs. `add --file <json>` traegt einen Eintrag oder eine Liste ein
 * und prueft vorher jeden, damit ein kaputter Eintrag keinen halben Stand hinterlaesst; `flush`
 * schreibt die Sammelmeldung. Ohne `--run` und `KIT_NIGHT_RUN` gehoeren alle Aufrufe bis zum
 * naechsten `flush` zu einem Lauf; `flush` beendet ihn. Rueckgabe ist das JSON der Ausgabe.
 */
export async function dispatchNotice(befehl, args, { tracker, root = process.cwd(), env = process.env, jetzt = new Date() } = {}) {
  const lauf = laufDesAufrufs(args, { root, env });
  if (befehl === "add") {
    const eintraege = eintraegeAusDatei(args.file);
    const fehler = eintraege.map(feldFehler).find(Boolean);
    if (fehler) throw new BoardError(fehler);
    const ergebnisse = eintraege.map((e) => eintragen(lauf, e, { jetzt }));
    return { lauf: ergebnisse[0]?.lauf ?? lauf.id, eintraege: eintraegeLesen(lauf).length, schluessel: ergebnisse.map((e) => e.schluessel) };
  }
  if (befehl === "flush") {
    const ergebnis = await sammelmeldungSchreiben(lauf, tracker, { jetzt });
    if (lauf.id === null) ablageEntfernen(lauf);
    return ergebnis;
  }
  throw new BoardError(t("fehlerBefehl", { befehl: String(befehl) }));
}

/**
 * Entfernt die Ablage eines Laufs: ohne Kennung beendet das den Lauf, der naechste `add` beginnt
 * einen neuen; ein kurzer Lauf wie der Durchgang des Taktgebers raeumt so nach `flush` auf.
 */
export function ablageEntfernen(lauf) {
  rmSync(ablagePfad(laufAus(lauf)), { force: true });
}
