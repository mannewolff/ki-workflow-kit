// SPDX-License-Identifier: MIT
/**
 * night/meldungen.mjs — die Sammelmeldung je Lauf (Issue #2882, Plan #2858, E2, E3, E4, E19,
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
 * `adapter` ist ein Tracker aus kit/board/adapter.mjs oder etwas mit denselben Methoden:
 * `listIssues(status?)`, `getIssue(id)`, `createIssue({ title, body })`, `updateIssue(id, { body })`.
 *
 * QUELLE DER WAHRHEIT: Diese Datei wird im Kit-Repo (claude-workflow-kit) gepflegt.
 * Aenderungen ausschliesslich hier vornehmen, danach `node tools/sync-blobs.mjs`.
 */

import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { BoardError } from "../board/grundlagen.mjs";
import { meldungBauen } from "../board/meldung.mjs";
import { markerName, praefix, prozessSprache, text } from "../board/namen.mjs";

// Die Texte an den Menschen liegen unter kit/texte/night-meldungen.mjs.
import { TEXTE } from "../texte/night-meldungen.mjs";

export { TEXTE };

const t = (schluessel, werte) => text(TEXTE, schluessel, werte);

// Der Ordner des Laufstands (kit/night/laufstand.mjs, LAUF_ORDNER), hier ohne dessen Importe.
const ABLAGE_ORDNER = join(".claude", "lauf");
const ABLAGE_ENDUNG = ".meldungen.json";
// Der Name der Ablage eines Aufrufs ohne Lauf (Skill ohne Runner): bis `flush` ein Lauf.
const OHNE_LAUF = "ohne-lauf";
const SCHLUESSEL_TRENNER = " | ";
const TEXT_TRENNER = " — ";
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
  for (const feld of ["wert", "grenze"]) {
    const wert = eintrag[feld];
    if (wert === undefined || wert === null || typeof wert === "number") continue;
    if (typeof wert !== "string" || !istEinzeilig(wert)) return t("fehlerWert", { feld });
  }
  return null;
}

/** Der Lauf als `{ id, root }`; ein Text ist die Lauf-ID. */
function laufAus(lauf) {
  const roh = typeof lauf === "string" ? { id: lauf } : (lauf ?? {});
  return { id: roh.id ? String(roh.id) : null, root: roh.root ?? process.cwd(), modell: roh.modell ?? null };
}

const dateiname = (id) => `${id ? id.replaceAll(/[^A-Za-z0-9._-]/g, "_") : OHNE_LAUF}${ABLAGE_ENDUNG}`;
const ablagePfad = ({ id, root }) => join(root, ABLAGE_ORDNER, dateiname(id));

/** Der Stand der Ablage eines Laufs: `{ lauf, karte, geschrieben, eintraege }`. */
function ablageLesen(lauf) {
  const pfad = ablagePfad(lauf);
  if (!existsSync(pfad)) return { lauf: lauf.id, karte: null, geschrieben: [], eintraege: [] };
  try {
    const stand = JSON.parse(readFileSync(pfad, "utf-8"));
    return {
      lauf: stand.lauf ?? lauf.id,
      karte: stand.karte ?? null,
      geschrieben: Array.isArray(stand.geschrieben) ? stand.geschrieben : [],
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
 * Traegt einen Eintrag `{ regel, gegenstand, text, wert, grenze }` in die Ablage des Laufs ein.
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
  const key = schluessel(neu);
  const eintraege = [...stand.eintraege.filter((e) => schluessel(e) !== key), neu];
  ablageSchreiben(wo, { ...stand, lauf: stand.lauf ?? stempel(jetzt), eintraege });
  return { lauf: stand.lauf ?? stempel(jetzt), schluessel: key };
}

/** Die Eintraege eines Laufs in der Reihenfolge, in der sie zuerst kamen. */
export function eintraegeLesen(lauf) {
  return ablageLesen(laufAus(lauf)).eintraege;
}

// Die Erkennungszeilen beider Sprachen: Ein Projekt kann die Sprache wechseln, alte Karten bleiben offen.
const TITEL_ANFAENGE = Object.values(TEXTE).map((s) => s.titelAnfang.toLowerCase());
const maskiert = (s) => s.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);
const OFFENE_ZEILE = new RegExp(
  String.raw`^\s*[-*+]\s+\[ \]\s+(?:${Object.values(TEXTE).map((s) => maskiert(s.zeilenMarker)).join("|")})\s+(.+?)${TEXT_TRENNER}`,
);

/** Ob der Titel (ohne Praefix in eckigen Klammern) mit dem Titelanfang der Sammelmeldung beginnt. */
function istSammelmeldung(titel) {
  const rest = String(titel ?? "").replace(/^\s*\[[^\]]*\]\s*/, "").toLowerCase();
  return TITEL_ANFAENGE.some((anfang) => rest.startsWith(anfang));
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

/** Die Zeilen eines Eintrags unter `## Aufgabe`: Kaestchen, Grenze und Wert, die zwei Wege. */
function eintragZeilen(eintrag) {
  const zeilen = [t("eintragZeile", { schluessel: schluessel(eintrag), text: eintrag.text })];
  if (eintrag.grenze !== undefined) zeilen.push(t("eintragGrenze", { grenze: eintrag.grenze, wert: eintrag.wert ?? "?" }));
  else if (eintrag.wert !== undefined) zeilen.push(t("eintragWert", { wert: eintrag.wert }));
  zeilen.push(t("eintragWege"));
  return zeilen;
}

/**
 * Titel und Body der Sammelmeldung: oben der Teil fuer den PO in der Form von `meldungBauen`,
 * darunter `## Aufgabe` mit den Eintraegen, `## Akzeptanzkriterium` und `## Abhaengigkeiten`.
 */
export function sammelmeldungBauen({ lauf, kurz, eintraege, datum, modell = null }) {
  const einzelheiten = [t("einzelheitenLauf", { lauf }), ...(modell ? [t("einzelheitenAutor", { modell })] : [])].join("\n");
  const kontext = meldungBauen({
    kopf: markerName("kontext", prozessSprache()),
    was: t("poWas", { anzahl: eintraege.length }),
    handlungen: [t("poHandlungEntscheiden"), t("poHandlungAbhaken")],
    einzelheiten,
    ziel: "board",
  });
  const body = [kontext, "", t("aufgabe"), ...eintraege.flatMap(eintragZeilen), "", t("akzeptanz"), "", t("abhaengigkeiten"), ""].join("\n");
  return { titel: `${praefix("mensch")} ${t("titel", { lauf: kurz, datum })}`, body };
}

/** Der Body mit den Zeilen `neu` am Ende von `## Aufgabe`, vor `## Akzeptanzkriterium`. */
function ergaenzt(body, neu) {
  const zeilen = String(body ?? "").split("\n");
  const kopf = t("akzeptanz").split("\n")[0];
  let ende = zeilen.findIndex((z) => z.trim() === kopf);
  if (ende === -1) ende = zeilen.length;
  while (ende > 0 && zeilen[ende - 1].trim() === "") ende -= 1;
  return [...zeilen.slice(0, ende), ...neu, ...zeilen.slice(ende)].join("\n");
}

// Eine Kartenkennung, wie sie die Tracker vergeben (Zahl, genullte Zahl, Kurzkennung): ohne
// Punkt, Schraegstrich oder Rueckstrich, damit kein Adapter daraus einen Pfad ausserhalb seines
// Kartenordners bilden kann (Issue #2930).
const KARTEN_KENNUNG = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
// Die Zeile `Lauf: <id>` der Einzelheiten in beiden Sprachen, als Praefix vor der Kennung.
const LAUF_ZEILEN = Object.values(TEXTE).map((s) => s.einzelheitenLauf.replace("{lauf}", ""));

/**
 * Die Karte aus der Ablage, wenn sie nachweislich die Sammelmeldung dieses Laufs ist, sonst `null`
 * (Issue #2930, Angriffsklasse `befehl-aus-text`). Die Ablage unter `.claude/lauf/` ist nicht
 * versioniert und kann von aussen geschrieben sein: Ihr Feld `karte` darf weder einen Pfad
 * bestimmen noch eine fremde Karte zum Schreibziel machen. Darum gilt sie nur, wenn sie die Form
 * einer Kartenkennung hat, der Titel die Sammelmeldung kennzeichnet und die Einzelheiten diesen
 * Lauf nennen. Andernfalls legt der Lauf seine eigene Karte an. Rueckgabe: `{ karte, body }`.
 */
async function eigeneKarte(karte, lauf, adapter) {
  if (typeof karte === "number" && Number.isSafeInteger(karte) && karte > 0) karte = String(karte);
  if (typeof karte !== "string" || !KARTEN_KENNUNG.test(karte)) return null;
  const vorhanden = await adapter.getIssue(karte);
  if (!istSammelmeldung(vorhanden?.title)) return null;
  const zeilen = new Set(String(vorhanden.body ?? "").split(/\r?\n/).map((z) => z.trim()));
  const gehoertDazu = LAUF_ZEILEN.some((anfang) => zeilen.has(`${anfang}${lauf}`));
  return gehoertDazu ? { karte, body: vorhanden.body } : null;
}

/**
 * Schreibt die neuen Eintraege des Laufs in seine Sammelmeldung (E2, E3). Neu ist ein Eintrag,
 * den dieser Lauf noch nicht geschrieben hat und dessen Schluessel am Board nicht offen steht.
 * Ohne neuen Eintrag entsteht keine Karte; ohne Eintrag fragt das Modul das Board nicht. Hat der
 * Lauf schon eine Karte, ergaenzt es sie, statt eine zweite anzulegen.
 * Rueckgabe: `{ lauf, karte, neu, ausgelassen }`, `karte` ist `null`, wenn nichts geschrieben wurde.
 */
export async function sammelmeldungSchreiben(lauf, adapter, { jetzt = new Date() } = {}) {
  const wo = laufAus(lauf);
  const stand = ablageLesen(wo);
  const kennung = stand.lauf ?? wo.id;
  const offen = stand.eintraege.filter((e) => !stand.geschrieben.includes(schluessel(e)));
  if (offen.length === 0) return { lauf: kennung, karte: null, neu: [], ausgelassen: [] };
  const amBoard = await offeneSchluessel(adapter);
  const neu = offen.filter((e) => !amBoard.has(schluessel(e)));
  const ausgelassen = offen.filter((e) => !neu.includes(e)).map(schluessel);
  if (neu.length === 0) {
    ablageSchreiben(wo, { ...stand, lauf: kennung, geschrieben: [...stand.geschrieben, ...ausgelassen] });
    return { lauf: kennung, karte: null, neu: [], ausgelassen };
  }
  const vorher = await eigeneKarte(stand.karte, wo.id ?? kennung, adapter);
  let karte;
  if (vorher) {
    karte = vorher.karte;
    await adapter.updateIssue(karte, { body: ergaenzt(vorher.body, neu.flatMap(eintragZeilen)) });
  } else {
    const modell = wo.modell || String(process.env.KIT_AGENT_MODEL ?? "").trim() || null;
    const { titel, body } = sammelmeldungBauen({ lauf: kennung, kurz: laufKurz(kennung), eintraege: neu, datum: jetzt.toISOString().slice(0, 10), modell });
    karte = String((await adapter.createIssue({ title: titel, body })).id);
  }
  const geschrieben = [...stand.geschrieben, ...ausgelassen, ...neu.map(schluessel)];
  ablageSchreiben(wo, { ...stand, lauf: kennung, karte, geschrieben });
  return { lauf: kennung, karte, neu: neu.map(schluessel), ausgelassen };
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
