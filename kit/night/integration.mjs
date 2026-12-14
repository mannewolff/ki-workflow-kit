// SPDX-License-Identifier: MIT
/**
 * night/integration.mjs — der Integrationslauf des Runners (Issue #1984, Plan #1969, E7, E9, E11).
 *
 * Der Runner faehrt `checks.mjs run --integration` in seinem eigenen Prozess, nicht in einer
 * Sitzung: Die Zeitgrenze der Sitzung gilt fuer ihn nicht, nur seine Obergrenze
 * (`integrationObergrenzeMs`). Danach wertet er aus:
 *
 *   - gruen: Das Ergebnis steht in `.claude/integration.json`; das schreibt `checks.mjs`.
 *   - rot: die Reparaturkarten legt kit/board/reparatur.mjs an (Issue #2095, Plan #2087, E5),
 *     je rote Pruefung und Plan eine (Schalter `jePlan`, Issue #2990, Plan #2669, A10), und eine vorhandene Karte derselben Pruefung bekommt den
 *     neuen Fund als Kommentar. Die Pakete wandern nicht zurueck. Die Plaene der angelegten und
 *     kommentierten Karten kommen als `gesperrtePlaene` zurueck: Der Lauf setzt kein weiteres
 *     Paket davon um.
 *   - Eigene Karten (Issue #2321): Umgesetzt wird nur, was der Runner selbst angelegt hat und was
 *     seitdem niemand geaendert hat; die lokale Liste und ihre Regeln stehen in kit/board/reparatur.mjs.
 *   - ohne Urteil: `offen` (E9), mit `offenInFolge` in `.claude/integration.json`. Der naechste
 *     Lauf holt ihn vor seinem ersten Paket nach (`nachholenNoetig`); beim zweiten `offen` in
 *     Folge entsteht statt eines dritten Laufs die `[Human]`-Karte.
 *
 * Kette und Ready-Lauf rufen dieselbe Funktion `integrationFahren` (E11): keine Kopie. Endet eine
 * Kette mit dem Ziel `push-vorbereitet`, ist der volle Lauf der Vorbereitung der Integrationslauf
 * (E12, Issue #1985): `integrationAusVorbereitung` traegt sein Urteil ein, ohne einen zweiten zu fahren.
 *
 * Board, Lauf und Dateien erreicht der Teil ueber `integrationAbhaengigkeiten`; die Tests setzen
 * Attrappen ein. `NIGHT_INTEGRATION_CMD` ersetzt den Aufruf von `checks.mjs`, wie
 * `NIGHT_CLAUDE_CMD` die Session — allein fuer die Ablauftests.
 *
 * Bewusst ohne eigene KIT_VERSION (Plan #1199, E19): Die Teile kommen im selben
 * Verzeichnis-Blob wie der Einstieg und werden nie einzeln verteilt.
 *
 * QUELLE DER WAHRHEIT: Diese Datei wird im Kit-Repo (claude-workflow-kit) gepflegt.
 * Aenderungen ausschliesslich hier vornehmen, danach `node tools/sync-blobs.mjs`.
 */

import { spawn, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { CHECKS_PATH, NACHBAR_CHECKS, ZUSTAND, board, boardRoh, log } from "./grundlagen.mjs";
import { nodeBinaer } from "./node-pfad.mjs";
import { teilVollstaendig } from "./teil-laden.mjs";
import { erkenneLabel, erkenneMarker, labelName, markerName, markerWerte, prozessSprache, SPRACHEN, text } from "../board/namen.mjs";
import { parseDeps } from "./abhaengigkeiten.mjs";
import { ausgabe } from "../board/ausgabe.mjs";
import { meldungBauen } from "../board/meldung.mjs";
import { eintragen as meldungEintragen } from "./meldungen.mjs";
import { standSetzen } from "./laufstand.mjs";
import {
  bodyHash, fallBestimmen, fallLesen, fallZeilen, geaenderteKarteAnhalten, gleicheUrsache, herkunftDerKarte, kartentitelKuerzen, nacharbeitZaehlen,
  reparaturKarten as kartenAusZusammenfassung, reparaturlisteLesen, reparaturlisteSchreiben, summeAusBuildDienst, testdateienDes, ursacheVon,
} from "../board/reparatur.mjs";

// Die Texte an den Menschen liegen unter kit/texte/night-integration.mjs.
import { TEXTE } from "../texte/night-integration.mjs";

export { TEXTE };

const t = (schluessel, werte = {}) => text(TEXTE, schluessel, werte);

// Ergebnisdatei und Obergrenze aus checks.mjs (Issue #1982). Abgefangen wie in wartend.mjs: Fehlt
// checks.mjs, wirft der Lauf erst, wenn er gebraucht wird. teilVollstaendig wartet, bis jeder Export
// belegt ist: Unter Node 26.14.0 kaeme der Namensraum sonst zu frueh, wenn checks.mjs gerade selbst
// asynchron auswertet (Issue #3125).
const checks = await teilVollstaendig(import(pathToFileURL(NACHBAR_CHECKS).href), { ersatz: null });

/** Die Vorgabe der Obergrenze des Integrationslaufs (E9) — die Konstante aus checks.mjs, sonst 20 Minuten. */
export const INTEGRATION_OBERGRENZE_MS = checks?.INTEGRATION_OBERGRENZE_MS ?? 20 * 60_000;

// Dieselbe Umgebungsvariable wie in checks.mjs: Ein Test setzt die Obergrenze fuer beide herab.
const OBERGRENZE_ENV = "KIT_CHECKS_INTEGRATION_OBERGRENZE_MS";

// checks.mjs bricht an der Obergrenze selbst ab und schreibt `offen`. Der Runner wartet eine
// Nachfrist laenger, bevor er den Prozess beendet — sonst nahme er ihm das Schreiben weg.
const NACHFRIST_MS = 60_000;

// Ab dem zweiten `offen` in Folge holt der Runner nicht mehr nach (E9).
const OFFEN_GRENZE = 2;

const ZUSAMMENFASSUNG = join(".claude", "checks-summary.json");
const CONFIG = join(".claude", "workflow.config.json");

// Die Pruefung, unter der ein roter Integrationslauf ohne rote Pruefung in der Zusammenfassung
// seine Karte bekommt: der Lauf selbst.
const INTEGRATION_CMD = "node .claude/kit/checks.mjs run --integration";
const PLAN = erkenneMarker("Plan:");

/**
 * Die wirksame Obergrenze: `checkLimits.publishMin` aus der Config (Plan #2386, E3), sonst die
 * Vorgabe; im Test ueber die Umgebung herabgesetzt.
 */
export function integrationObergrenzeMs(env = process.env) {
  const wert = Number(env[OBERGRENZE_ENV]);
  if (Number.isFinite(wert) && wert > 0) return wert;
  const minuten = ZUSTAND.config?.pruefGrenzen?.veroeffentlichenMin;
  return Number.isFinite(minuten) && minuten > 0 ? minuten * 60_000 : INTEGRATION_OBERGRENZE_MS;
}

/** Faehrt `checks.mjs run --integration` und beendet es nach `grenzeMs`. `{ status, abgebrochen }`. */
function laufVorgabe({ root, grenzeMs }) {
  return new Promise((fertig) => {
    const ersatz = process.env.NIGHT_INTEGRATION_CMD;
    if (!ersatz && !checks) throw new Error(t("checksFehlt", { pfad: NACHBAR_CHECKS }));
    const [bin, argv] = ersatz ? ["sh", ["-c", ersatz]] : [nodeBinaer(), [CHECKS_PATH, "run", "--integration"]];
    const kind = spawn(bin, argv, { cwd: root, stdio: "ignore" });
    let abgebrochen = false;
    let fertigGemeldet = false;
    const ende = (status) => {
      if (fertigGemeldet) return;
      fertigGemeldet = true;
      clearTimeout(uhr);
      fertig({ status, abgebrochen });
    };
    const uhr = setTimeout(() => {
      abgebrochen = true;
      kind.kill("SIGTERM");
      setTimeout(() => kind.kill("SIGKILL"), 5_000).unref();
    }, grenzeMs);
    kind.on("error", () => ende(null));
    kind.on("close", (status) => ende(status));
  });
}

/** `.claude/checks-summary.json` als Objekt, `null`, wenn sie fehlt oder kaputt ist. */
function zusammenfassungVorgabe(root) {
  try {
    return JSON.parse(readFileSync(join(root, ZUSAMMENFASSUNG), "utf-8"));
  } catch {
    return null;
  }
}

/** Der Code-Host des Projekts unter `root`, fuer das Protokoll des Build-Diensts (Issue #2095). */
async function hostVorgabe(root) {
  const config = ZUSTAND.config ?? JSON.parse(readFileSync(join(root, CONFIG), "utf-8"));
  return (await import("../board/adapter.mjs")).resolveCodeHost(config);
}

const VORGABEN = Object.freeze({
  lauf: laufVorgabe,
  host: hostVorgabe,
  board,
  boardRoh,
  lesen: (root) => checks?.integrationLesen(root) ?? null,
  schreiben: (daten, root) => checks?.integrationSchreiben(daten, root),
  zusammenfassung: zusammenfassungVorgabe,
  listeLesen: reparaturlisteLesen,
  listeSchreiben: reparaturlisteSchreiben,
  jetzt: () => Date.now(),
  ausgabe: (root) => ausgabe({ wurzel: root }),
  // Der Eintrag in die Ablage des Laufs (Issue #2887): `menschKarte` legt keine Karte mehr an.
  eintragen: meldungEintragen,
  // Der Laufstand `wartet` an der sofort geschriebenen Sammelmeldung (Issue #3340, Plan #3331, E9).
  standSetzen,
});
const abh = { ...VORGABEN };

/** Setzt Abhaengigkeiten ein; ohne Argument gelten wieder alle Vorgaben. Nur fuer Tests. */
export function integrationAbhaengigkeiten(neu) {
  if (neu === undefined) {
    Object.assign(abh, VORGABEN);
    return;
  }
  for (const [name, fn] of Object.entries(neu)) {
    if (!Object.hasOwn(VORGABEN, name)) throw new Error(`integrationAbhaengigkeiten kennt keine Abhaengigkeit '${name}'`);
    abh[name] = fn;
  }
}

/** Die Plannummer aus der ganzen Zeile `Plan: Issue #N` eines Bodys, sonst `null`. */
export function planVon(body) {
  for (const rest of markerWerte(String(body ?? ""), PLAN)) {
    const nummer = /^[^\S\n]*Issue[^\S\n]*#(\d+)[^\S\n]*$/.exec(rest)?.[1];
    if (nummer) return nummer;
  }
  return null;
}

/** Wie oft der letzte Integrationslauf in Folge `offen` war; 0, wenn er es nicht war. */
function offenZahl(stand) {
  if (stand?.ergebnis !== "offen") return 0;
  return Number(stand.offenInFolge) > 0 ? Number(stand.offenInFolge) : 1;
}

/**
 * Muss der Lauf vor seinem ersten Paket einen offenen Integrationslauf nachholen (E9)? Ja, wenn
 * der letzte `offen` war und das nicht schon zum zweiten Mal in Folge.
 */
export function nachholenNoetig(root = process.cwd()) {
  const n = offenZahl(abh.lesen(root));
  return n > 0 && n < OFFEN_GRENZE;
}

/**
 * Die Restzeit mit der Reserve des Integrationslaufs (E9): Ein neues Paket beginnt nur, wenn nach
 * seinem Bedarf noch die Obergrenze bleibt. Ohne Laufgrenze (`restMs === null`) unveraendert.
 */
export function mitReserve(zeit, reserveMs = integrationObergrenzeMs()) {
  if (zeit.restMs === null || zeit.restMs === undefined) return zeit;
  const bedarfMs = zeit.bedarfMs + reserveMs;
  return { ...zeit, bedarfMs, reicht: zeit.restMs >= bedarfMs };
}

/** Der Plan eines Pakets, gelesen am Board; ein Lesefehler zaehlt als Paket ohne Plan. */
function planDesPakets(id, root) {
  const res = abh.boardRoh("issue", "get", id, { cwd: root });
  return res?.status === 0 ? planVon(res.json?.body) : null;
}

/**
 * Legt eine Karte an und liefert ihre Nummer. `issue create` verlangt ein Autor-Modell; der Runner
 * selbst laeuft ohne `KIT_AGENT_MODEL` (das setzt er nur seinen Sitzungen), darum geht das Modell des
 * Laufs als `--author-model` mit (Issue #1985). `reparatur` sagt, ob die Karte aus einer Vorbereitung
 * stammt: Dann traegt sie in Pro `kit:repair` (Issue #2135, Plan #2131 E4). Der Titel wird gekuerzt
 * (Issue #2498): Er kann ein ganzes Pruefkommando tragen, der Body traegt es ungekuerzt.
 */
function karteAnlegen(titel, body, art, { plan = null, reparatur = null, modell: vorgabe = null, aufruf = abh.board } = {}) {
  const modell = vorgabe || String(process.env.KIT_AGENT_MODEL ?? "").trim() || ZUSTAND.LAUF?.modell;
  const zusatz = [...(plan ? ["--derived-from", plan] : []), ...(modell ? ["--author-model", modell] : [])];
  const res = aufruf("issue", "create", "--title", kartentitelKuerzen(titel), "--body", body, "--art", art, ...zusatz);
  const id = String(res.id);
  if (reparatur && abh.ausgabe(reparatur.root) === "pro") aufruf("issue", "label", "add", id, labelName("repair"));
  return id;
}

/**
 * Die lokale Liste der eigenen Reparaturkarten unter `root` (Issue #2321). Jeder Zugriff liest
 * neu: Runner und Pruefprozess schreiben sie unabhaengig, und ein verlorener Eintrag kostet nur
 * eine doppelte Karte. `eintragen` ersetzt den Eintrag derselben Karte; darueber zoege auch eine
 * eigene Aenderung am Body den Hash nach.
 */
function eigeneListe(root) {
  return {
    eintrag: (id, art) => abh.listeLesen(root).find((e) => e.karte === String(id) && e.art === art) ?? null,
    eintragen: (neu) => abh.listeSchreiben([...abh.listeLesen(root).filter((e) => e.karte !== neu.karte), neu], root),
  };
}

/**
 * Legt die Reparaturkarten aus der Zusammenfassung `summe` ueber kit/board/reparatur.mjs an (Issue
 * #2095, E5): keine zweite Kopie der Kartenanlage. `reparatur` sagt, ob sie aus einer Vorbereitung
 * stammen; dann tragen neue Karten in Pro `kit:repair` (Issue #2135, Plan #2131, E4). Rueckgabe
 * `{ karten, gesperrtePlaene, handgriffe }` mit den angelegten und den kommentierten Karten.
 * Scheitert das Board, steht der Grund im Protokoll, und es gibt keine Karte.
 */
async function kartenAnlegen(summe, { root, reparatur = false }) {
  const aufruf = boardStreng(root);
  let erg;
  try {
    erg = await kartenAusZusammenfassung(summe, { board: aufruf, autor: ZUSTAND.LAUF?.modell ?? null, selbst: reparatur, liste: eigeneListe(root), jePlan: true });
  } catch (e) {
    log(t("reparaturGescheitert", { fehler: e.message }));
    return { karten: [], gesperrtePlaene: [], handgriffe: [] };
  }
  if (reparatur && abh.ausgabe(root) === "pro") {
    for (const k of erg.angelegt) aufruf("issue", "label", "add", k.id, labelName("repair"));
  }
  const karten = [...erg.angelegt, ...erg.kommentiert]
    .map((k) => ({ id: k.id, art: k.plan ? "reparatur" : "ohnePlan", plan: k.plan ?? null, pakete: [] }));
  for (const k of erg.angehalten) log(t("karteGeaendert", { karte: k.id, ursache: k.cmd }));
  // Eine angehaltene Karte wird nicht umgesetzt, ihr Fund sperrt den Plan aber weiter.
  const gesperrtePlaene = [...new Set([...karten, ...erg.angehalten].map((k) => k.plan).filter((p) => p !== null))];
  return { karten, gesperrtePlaene, handgriffe: erg.handgriffe };
}

/** Ob `summe` mindestens eine rote Pruefung traegt. */
function hatRote(summe) {
  return (Array.isArray(summe?.laufen) ? summe.laufen : []).some((e) => e?.ergebnis === "rot" && typeof e.cmd === "string");
}

/**
 * Die Reparaturkarten eines roten Integrationslaufs (E7) aus seiner Zusammenfassung. Traegt sie
 * keine rote Pruefung, bekommt der Lauf selbst die Karte, an den Paketen seit dem Nullpunkt.
 */
function reparaturKarten({ stand, root }) {
  const summe = abh.zusammenfassung(root);
  if (hatRote(summe)) return kartenAnlegen(summe, { root });
  const ersatz = {
    laufen: [{ cmd: INTEGRATION_CMD, ergebnis: "rot", fund: t("ohneZusammenfassung") }],
    verursacher: [{ cmd: INTEGRATION_CMD, karten: paketeAus(stand).map((karte) => ({ karte })) }],
  };
  return kartenAnlegen(ersatz, { root });
}

// --- Reparaturkarte je Ursache (Issue #2152, Plan #2145, E9) ---
//
// Die Kartenpruefung legt keine Karte je Plan an, sondern je Ursache: den roten Pruefbefehl aus
// der Zeile `Verursacher (<cmd>): …` mit der roten Testdatei, die ihr Text nennt (Issue #2990,
// Plan #2669, A10, E10), ohne die Zeile den roten Job. Eine offene `kit:repair`-Karte mit
// derselben Zeile `Ursache:` bekommt das neue Ergebnis als Kommentar. Die Karte traegt keine
// Zeile `Plan:` — sie nennt alle Plaene des Buendels und sperrt darum keinen. Jeder Board-Aufruf
// geht ueber `boardRoh` und wirft bei einem Fehler: Der Pruefprozess meldet ihn, statt zu enden.

/**
 * Ein Board-Aufruf im Repo `root`, der bei einem Fehler wirft statt den Prozess zu beenden. Mit
 * `grund` (`fehlerGrund` der Pruefung je Karte, Issue #2730) ist die Meldung der lesbare Satz und
 * die Zeile der Fehlerausgabe steht als `roh` am Fehler.
 */
function boardStreng(root, grund = null) {
  return (...args) => {
    const res = abh.boardRoh(...args, { cwd: root });
    if (res?.status === 0) return res.json;
    const ausgabe = res?.text || `Exit ${res?.status}`;
    if (!grund) throw new Error(t("boardGescheitert", { aufruf: args.slice(0, 2).join(" "), fehler: ausgabe }));
    const { satz, roh } = grund(ausgabe, t("schrittBoard"));
    throw Object.assign(new Error(satz), { roh });
  };
}

/** Der Text ohne Geklammertes: Die Commits je Eintrag stehen in Klammern und sind selbst mit ", " getrennt. */
function ohneKlammern(text) {
  let tiefe = 0;
  let rest = "";
  for (const zeichen of text) {
    if (zeichen === "(") tiefe += 1;
    else if (zeichen === ")") tiefe = Math.max(0, tiefe - 1);
    else if (tiefe === 0) rest += zeichen;
  }
  return rest;
}

/**
 * Die verursachende Karte (E9): die eine Karte des Buendels, sonst die eine Karte, die die
 * Fundstelle aus `Verursacher` allein beruehrt. Nennt die Zeile mehrere Eintraege, einen Commit
 * ohne Karte oder nur einen Hinweis, ist die Ursache ungeklaert (`null`).
 */
function anlassVon(karten, text) {
  if (karten.length === 1) return String(karten[0]);
  const eintraege = ohneKlammern(String(text ?? "")).split(",").map((e) => e.trim()).filter(Boolean);
  if (eintraege.length !== 1) return null;
  return /^Issue #(\d+)$/.exec(eintraege[0])?.[1] ?? null;
}

/**
 * Die offene eigene `kit:repair`-Karte dieser Ursache, sonst `null` (Issue #2321). Die Ursache kommt
 * aus der Liste, nicht aus dem Body: Eine fremde Karte mit passender Zeile `Ursache:` zaehlt nicht,
 * und eine eigene bleibt die Karte ihrer Ursache, auch wenn jemand diese Zeile geaendert hat. Eine
 * Karte mit genau dieser Ursache geht vor; ein alter Eintrag ohne `plaene` und ohne Testdatei gilt
 * als Karte jeder Ursache desselben Kommandos (A10). Eine durch eine neue Karte abgeloeste Karte
 * (`abgeloestDurch` im Listeneintrag, Issue #3030) ist nicht mehr die Karte ihrer Ursache, auch
 * wenn sie noch in In review liegt.
 */
function offeneKarteDerUrsache(offen, ursache, liste) {
  const eintrag = (k) => {
    const e = liste.eintrag(k?.id, "ursache");
    return e?.abgeloestDurch ? null : e;
  };
  return offen.find((k) => eintrag(k)?.ursache === ursache)
    ?? offen.find((k) => eintrag(k) && gleicheUrsache(eintrag(k).ursache, ursache, !Array.isArray(eintrag(k).plaene)))
    ?? null;
}

/**
 * Die Ursache einer roten Pruefung je Karte (A10): das Kommando mit seiner roten Testdatei
 * `testdatei` (Issue #3024), ohne sie das Kommando allein. Ein Fund des Code-Reviews oder der
 * Codeanalyse behaelt seine Kennung.
 */
const ursacheDerPruefung = ({ cmd, testdatei = null, codeReview, codeanalyse }) => (codeReview || codeanalyse ? cmd : ursacheVon(cmd, testdatei));

/**
 * Die Ursachen einer roten Pruefung je Testdatei (Issue #3024, Plan #2669 A10): Eine Ursache mit den
 * roten `testdateien`, die checks.mjs als Zeile `Rote Testdateien (<cmd>): …` schreibt, wird eine je
 * Testdatei. Ohne sie gilt eine Testdatei, die der Text nennt — der Text der Zeile `Verursacher`
 * nennt nur Karten und Commits, eine schon zusammengesetzte Ursache `<cmd> — <testdatei>` aus dem
 * Veroeffentlichungslauf traegt ihre im Kommando. Ein Fund des Code-Reviews oder der Codeanalyse
 * bleibt eine Ursache.
 */
function jeTestdatei(ursachen) {
  return ursachen.flatMap((u) => {
    if (u.codeReview || u.codeanalyse) return [u];
    const dateien = testdateienDes(u, u.text);
    if (dateien.length === 0) return [u];
    return dateien.map((testdatei) => ({ ...u, testdatei }));
  });
}

/** Der Abschnitt `## Kontext` einer Karte: oben der Teil fuer den PO, darunter die Einzelheiten (Issue #2296, Plan #2238 A5). */
function kontextAbschnitt({ was, handlungen = [], einzelheiten }) {
  return meldungBauen({ kopf: markerName("kontext", prozessSprache()), was, handlungen, einzelheiten: einzelheiten.join("\n"), ziel: "board" });
}

/**
 * Die Zeilen, die Karte und Folgekommentar gemeinsam tragen: Anlass, Buendel, Plaene, Fundstelle,
 * Adresse. Bei einer Ursache des Code-Reviews (`codeReview`, Issue #2540) stehen davor je Fund
 * Fundstelle und Grund, und die Verursacher kommen aus den Commits, nicht aus dem Build-Log. Bei
 * einer Ursache der Codeanalyse (`codeanalyse`, Issue #2652) nennt der Kopf alle Anlaesse, und
 * darunter stehen Bedingungen, Funde und die Grenze der Ausnahme (`analyseZeilen`).
 */
function ursacheZeilen({ anlass, karten, plaene, text, adresse, codeReview = null, codeanalyse = null }) {
  const liste = (werte, form) => (werte.length > 0 ? werte.map(form).join(", ") : t("keine"));
  const funde = (codeReview?.funde ?? []).flatMap(({ fundstelle, grund }) => [t("reviewFundstelle", { fundstelle }), t("reviewGrund"), grund, ""]);
  const zeilen = [...funde, codeanalyse ? analyseAnlassZeile(codeanalyse, anlass) : anlassZeile(anlass)];
  zeilen.push(t("ursacheBuendel", { karten: liste(karten, (k) => `#${k}`) }), t("ursachePlaene", { plaene: liste(plaene, (p) => `Issue #${p}`) }));
  if (text && !codeanalyse) zeilen.push(t(codeReview ? "reviewVerursacher" : "ursacheVerursacher", { text }));
  if (adresse) zeilen.push(t("ursacheAdresse", { adresse }));
  if (codeanalyse) zeilen.push("", ...analyseZeilen(codeanalyse));
  return zeilen;
}

/** Die Zeile `Anlass:` aus der einen Karte von `anlassVon`, sonst ungeklaert. */
const anlassZeile = (anlass) => (anlass ? t("ursacheAnlass", { karte: anlass }) : t("ursacheUngeklaert"));

/**
 * Der Kopf einer Karte der Codeanalyse (Plan #2645, E6): alle Anlaesse aus Funden und Bedingungen,
 * `anlassVon` bleibt unveraendert. Ohne einen Anlass `Issue #N` gilt der Anlass von `anlassVon`.
 */
function analyseAnlassZeile({ bedingungen = [], funde = [] }, anlass) {
  const alle = [...funde, ...bedingungen].map((e) => String(e?.anlass ?? ""));
  const karten = [...new Set(alle.filter((a) => /^Issue #\d+$/.test(a)))];
  if (karten.length === 0) return anlassZeile(anlass);
  const ungeklaert = alle.some((a) => !/^Issue #\d+$/.test(a));
  return t(ungeklaert ? "analyseAnlaesseTeils" : "analyseAnlaesse", { anlaesse: karten.join(", ") });
}

/**
 * Bedingungen, Funde und Grenze der Ausnahme einer Ursache der Codeanalyse (Plan #2645, E5): je
 * verletzter Bedingung Metrik, Vergleich, Schwelle und gemessener Wert, je Fund Stelle, Text,
 * Regel, Schwere, Art und Anlass, bei `unvollstaendig` der Grund, zuletzt die feste Zeile der Ausnahme.
 */
function analyseZeilen({ bedingungen = [], funde = [], unvollstaendig = null }) {
  const oder = (w) => w ?? "-";
  const anlass = (e) => e?.anlass ?? t("analyseOhneAnlass");
  const zeilen = [];
  if (bedingungen.length > 0) {
    zeilen.push(t("analyseBedingungen"), ...bedingungen.map((b) => (b.metrik
      ? t("analyseBedingung", { metrik: b.metrik, vergleich: oder(b.vergleich), schwelle: oder(b.schwelle), wert: oder(b.wert), anlass: anlass(b) })
      : t("analyseBedingungText", { text: b.text, anlass: anlass(b) }))), "");
  }
  if (funde.length > 0) {
    const stelle = (f) => [f.datei ?? "-", ...(f.datei && f.zeile ? [f.zeile] : [])].join(":");
    zeilen.push(t("analyseFunde"), ...funde.map((f) => t("analyseFund", {
      stelle: stelle(f), text: f.text, regel: oder(f.regel), schwere: oder(f.schwere), art: oder(f.art), anlass: anlass(f),
    })), "");
  }
  if (unvollstaendig) zeilen.push(t("analyseUnvollstaendig", { grund: unvollstaendig }), "");
  zeilen.push(t("analyseAusnahme"));
  return zeilen;
}

/**
 * Legt je Ursache eine Reparaturkarte an oder schreibt das neue Ergebnis an die offene Karte
 * derselben Ursache (E9). `ursachen` ist `[{ cmd, text, testdateien? }]` mit dem Text der Zeile
 * `Verursacher` (oder `null`) und den roten Testdateien der Zeile `Rote Testdateien` (Issue #3024):
 * Je Testdatei entsteht eine eigene Ursache. `karten` ist das Buendel der Pruefung. Eine Ursache des Code-Reviews (Issue #2540,
 * Plan #2533 E5) traegt dazu `codeReview: { titel, funde: [{ fundstelle, grund }] }`: `cmd` ist
 * die Kennung des Funds, der Titel `Code-Review: <Kennung>`. Eine Ursache der Codeanalyse (Issue
 * #2652, Plan #2645 E1, E5) traegt `codeanalyse: { bedingungen, funde, unvollstaendig }` aus
 * `ursacheAus` in kit/night/codeanalyse.mjs, `cmd` ist `Quality Gate`. Rueckgabe je Ursache `{ ursache, karte, neu,
 * anlass }`, bei einer fremd geaenderten eigenen Karte dazu `halt: true`: Sie wird nicht umgesetzt,
 * und fuer die Ursache entsteht keine weitere (Issue #2321). Scheitert das Board an einer Ursache,
 * steht sie als `{ ursache, fehler }` ohne `karte` im Ergebnis, und die naechste kommt dran: Die
 * schon angelegten Karten bleiben umsetzbar (Issue #2498). Wirft nur, wenn schon `issue list` scheitert.
 * Mit `grund` (`fehlerGrund(ausgabe, schritt)`) traegt ein Fehler am Board den lesbaren Satz und
 * `roh`, ein Eintrag ohne Karte dazu `roh` (Issue #2730). Steht der Halt des Kreislaufs schon fest,
 * ist `halt` sein Grund: Karte und Kommentar nennen dann den Halt und den Neustart statt eines
 * Versuchs (Issue #2783).
 */
export function reparaturkartenJeUrsache({ commit, ursachen, karten = [], adresse = null, modell = null, root = process.cwd(), grund = null, halt = null, auszug = [], beiseitegelegt = [] }) {
  const aufruf = boardStreng(root, grund);
  const repair = labelName("repair");
  const eigene = eigeneListe(root);
  const liste = aufruf("issue", "list");
  // Eine beiseitegelegte Karte ist nicht mehr die offene Karte ihrer Ursache (Issue #2995, Plan #2669 A17):
  // Tritt die Ursache wieder auf, entsteht eine neue Karte, die auf sie verweist.
  const beiseite = Array.isArray(beiseitegelegt) ? beiseitegelegt : [];
  const offen = (Array.isArray(liste) ? liste : [])
    .filter((k) => (k?.labels ?? []).includes(repair) && k?.status !== "done" && !beiseite.some((b) => String(b?.karte) === String(k?.id)));
  const plaene = [...new Set(karten.map((id) => planDesPakets(id, root)).filter((p) => p !== null))];
  const kurz = String(commit ?? "").slice(0, 12) || "?";
  const ergebnis = [];
  for (const { cmd, text, testdatei = null, codeReview = null, codeanalyse = null } of jeTestdatei(ursachen)) {
    try {
      const ende = (Array.isArray(auszug) ? auszug : []).filter((a) => a?.cmd === cmd).map((a) => String(a.ende ?? ""));
      ergebnis.push(karteDerUrsache({ cmd, text, testdatei, codeReview, codeanalyse, karten, plaene, adresse, commit, kurz, offen, eigene, modell, root, aufruf, halt, ende, beiseite }));
    } catch (e) {
      ergebnis.push({ ursache: ursacheDerPruefung({ cmd, testdatei, codeReview, codeanalyse }), fehler: e.message, ...(e.roh ? { roh: e.roh } : {}) });
    }
  }
  return ergebnis;
}

/**
 * Der Teil fuer den PO, wenn der Halt des Kreislaufs mit dem Grund `halt` feststeht (Issue #2783):
 * kein Versprechen eines Versuchs, die Handlung ist der Neustart. Der Grund mit dem Befehl steht
 * in den Einzelheiten. Ohne Halt `null`.
 */
const haltTeil = (halt) => (halt === null ? null : { was: t("poUrsacheHaltWas"), handlungen: [t("poUrsacheHaltHandlung")], zeile: t("ursacheHalt", { grund: halt }) });

/**
 * Karte oder Kommentar fuer eine Ursache (E9); Rueckgabe der Eintrag fuer `reparaturkartenJeUrsache`.
 * Hat das Kit eine fruehere Karte derselben Ursache beiseitegelegt (`beiseite`, Issue #2995, oder
 * dauerhaft in der Reparaturliste vermerkt, Issue #3030), traegt die neue Karte die Zeile
 * `Frühere Karte: #N` und die Rueckgabe `frueher`; der Listeneintrag der frueheren haelt die
 * Abloesung als `abgeloestDurch` fest. Wirft, wenn das Board scheitert.
 */
function karteDerUrsache({ cmd: pruefung, text, testdatei = null, codeReview, codeanalyse, karten, plaene, adresse, commit = null, kurz, offen, eigene, modell, root, aufruf, halt = null, ende = [], beiseite = [] }) {
  const cmd = ursacheDerPruefung({ cmd: pruefung, testdatei, codeReview, codeanalyse });
  const anlass = anlassVon(karten, text);
  const angehalten = haltTeil(halt);
  const zeilen = [...(angehalten ? [angehalten.zeile, ""] : []), ...ursacheZeilen({ anlass, karten, plaene, text, adresse, codeReview, codeanalyse })];
  const vorhanden = offeneKarteDerUrsache(offen, cmd, eigene);
  if (vorhanden && herkunftDerKarte(vorhanden, eigene.eintrag(vorhanden.id, "ursache")) === "geaendert") {
    geaenderteKarteAnhalten(aufruf, vorhanden, cmd);
    return { ursache: cmd, karte: String(vorhanden.id), neu: false, anlass, halt: true };
  }
  if (vorhanden) {
    const einzelheiten = [t("ursacheErneut", { commit: kurz }), "", ...zeilen].join("\n");
    const po = angehalten ?? { was: t(codeanalyse ? "poAnalyseUrsacheErneutWas" : "poUrsacheErneutWas") };
    aufruf("issue", "comment", String(vorhanden.id), "--text", meldungBauen({ was: po.was, handlungen: po.handlungen, einzelheiten, ziel: "board" }));
    return { ursache: cmd, karte: String(vorhanden.id), neu: false, anlass };
  }
  // Eine Ursache des Code-Reviews hat eigene Saetze und den Titel aus der Kennung (Issue #2540).
  const art = codeReview ? "review" : "ursache";
  const frueher = fruehereKarte(beiseite, cmd, abh.listeLesen(root));
  let was = codeanalyse ? "poAnalyseUrsacheWas" : "poUrsacheWas";
  if (codeReview) was = "poReviewUrsacheWas";
  const kontext = kontextAbschnitt({
    was: angehalten?.was ?? t(was),
    handlungen: angehalten?.handlungen,
    einzelheiten: [t(`${art}Kontext`, { commit: kurz }), "", `${markerName("ursache", prozessSprache())} ${cmd}`,
      ...(frueher ? [`${markerName("fruehereKarte", prozessSprache())} #${frueher}`] : []),
      ...(codeReview || codeanalyse ? [] : fallZeilen(faelleDerUrsache({ plaene, karten, auszug: [text ?? "", ...ende].join("\n"), aufruf }))), "", ...zeilen],
  });
  const body = [kontext, "", t(`${art}Aufgabe`, { ursache: cmd }), "", t(`${art}Ak`, { ursache: cmd }), "", t("abhaengigkeitenKeine")].join("\n");
  const id = karteAnlegen(codeReview?.titel ?? t("ursacheTitel", { ursache: cmd }), body, "task", { reparatur: { root }, modell, aufruf });
  // Gehasht wird der Stand am Board: `issue create` ergaenzt den Body um die Zeile des Autor-Modells.
  const amBoard = aufruf("issue", "get", id);
  // `commit` ist der volle Hash der roten Pruefung (Issue #2994, Plan #2669 A17): An ihm misst das
  // Beiseitelegen, ob eine spaetere Pruefung den Stand der roten enthaelt.
  eigene.eintragen({ karte: id, art: "ursache", ursache: cmd, plaene, hash: bodyHash(amBoard?.body), commit: commit ?? null, ...(frueher ? { frueher } : {}) });
  // Die Abloesung steht dauerhaft in der Liste (Issue #3030): Sie gilt auch, wenn der Eintrag unter
  // `beiseitegelegt` entfaellt und die fruehere Karte noch in In review liegt.
  const alt = frueher ? eigene.eintrag(frueher, "ursache") : null;
  if (alt) eigene.eintragen({ ...alt, abgeloestDurch: id });
  offen.push({ id, body: amBoard?.body, labels: [labelName("repair")] });
  return { ursache: cmd, karte: id, neu: true, anlass, ...(frueher ? { frueher } : {}) };
}

/**
 * Die beiseitegelegte Karte der Ursache `ursache` (Issue #2995), die juengste zuerst; sonst `null`.
 * Zuerst aus `beiseite`, dann aus der Reparaturliste `liste`: Ein Eintrag mit `beiseitegelegt` und
 * ohne `abgeloestDurch` (Issue #3030) bleibt die fruehere Karte, auch nachdem ihr Eintrag unter
 * `beiseitegelegt` mit Done entfallen ist.
 */
function fruehereKarte(beiseite, ursache, liste = []) {
  const vermerkt = (Array.isArray(liste) ? liste : [])
    .filter((e) => e?.art === "ursache" && e.beiseitegelegt && !e.abgeloestDurch)
    .sort((a, b) => Number(a.karte) - Number(b.karte));
  const suchen = (eintraege) => eintraege.findLast((b) => b?.ursache === ursache) ?? eintraege.findLast((b) => gleicheUrsache(String(b?.ursache ?? ""), ursache, true));
  const treffer = suchen(beiseite) ?? suchen(vermerkt);
  return treffer ? String(treffer.karte) : null;
}

/**
 * Die Faelle einer Ursache (Issue #2991, Plan #2669 A15): je Plan des Buendels der Abgleich ueber
 * `issue pinned-coverage` (der Leser aus #2985), verglichen mit dem Auszug der roten Ausgabe und dem
 * Text der Zeile `Verursacher`. Ein Plan, der sich nicht abgleichen laesst, ist nicht bestimmbar;
 * die Karte entsteht trotzdem.
 */
function faelleDerUrsache({ plaene, karten, auszug, aufruf }) {
  const abgleiche = plaene.map((plan) => {
    try {
      return { plan, abgleich: aufruf("issue", "pinned-coverage", String(plan)) ?? null };
    } catch {
      return { plan, abgleich: null };
    }
  });
  return fallBestimmen({ plaene: abgleiche, auszug, verursacher: karten.length > 0 });
}

/**
 * Die vermeidbare Nacharbeit je Plan des Buendels `karten` (Issue #2991, Kriterium 3): die Plaene
 * der Karten und je Plan und Fall die Zahl der Reparaturkarten mit `Vermeidbare Nacharbeit: ja` im
 * Abschlussbericht. Gelesen wird ueber `tracker` (`getIssue`, `listIssues`), den die Pruefung je
 * Karte fuer ihre Kommentare ohnehin haelt; voll gelesen werden nur Karten, deren Zeile `Fall:`
 * einen dieser Plaene nennt oder die ihn als Zeile `Plan:` tragen. Gezaehlt werden Reparaturkarten
 * jedes Zustands (Issue #3028): die Liste aus `listAlleMitBody`, wo der Tracker sie fuehrt (GitHub
 * und GitLab liefern ueber `listIssues()` nur offene), dazu archivierte Karten ueber die Suche des
 * Boards (`sucheFachplaene`, `karteNachNummer`). Rueckgabe `{ plaene, zaehlung }`, ohne Plan oder
 * ohne lesenden Tracker `null`; ein Fehler am Board wirft.
 */
export async function nacharbeitJePlan({ karten = [], tracker }) {
  if (typeof tracker?.getIssue !== "function" || typeof tracker?.listIssues !== "function") return null;
  const plaene = [];
  for (const id of karten) {
    const plan = planVon((await tracker.getIssue(String(id)))?.body);  // eslint-disable-line no-await-in-loop -- NOSONAR S9382: je Karte ein Lesezugriff, der Reihe nach
    if (plan !== null && !plaene.includes(plan)) plaene.push(plan);
  }
  if (plaene.length === 0) return null;
  const betroffen = (body) => fallLesen(body).some((f) => (f.plan === null ? plaeneVon(body) : [f.plan]).some((p) => plaene.includes(p)));
  const reparaturen = [];
  const liste = typeof tracker.listAlleMitBody === "function" ? await tracker.listAlleMitBody() : await tracker.listIssues();
  for (const k of liste ?? []) {
    if (!betroffen(k?.body)) continue;
    const voll = await tracker.getIssue(String(k.id));  // eslint-disable-line no-await-in-loop -- NOSONAR S9382: je Reparaturkarte ein Lesezugriff, der Reihe nach
    reparaturen.push({ id: String(k.id), body: voll?.body ?? k.body, kommentare: Array.isArray(voll?.comments) ? voll.comments : [] });
  }
  const bekannt = new Set((liste ?? []).map((k) => String(k?.id)));
  for (const archiv of await archivierteReparaturen(tracker, bekannt)) {
    if (betroffen(archiv.body)) reparaturen.push(archiv);
  }
  return { plaene, zaehlung: nacharbeitZaehlen(reparaturen, plaene) };
}

// Die Begriffe der Archivsuche: die Zeile `Vermeidbare Nacharbeit:` in jeder Sprache, ohne Doppelpunkt.
const NACHARBEIT_BEGRIFFE = [...new Set(SPRACHEN.map((s) => markerName("vermeidbareNacharbeit", s).replace(/:\s*$/, "")))];
// Treffer je Begriff, wie bei der Suche nach Vermerken (kit/night/codereview.mjs).
const NACHARBEIT_SUCHE_GRENZE = 100;

/**
 * Die archivierten Karten, die die Suche des Boards zum Urteil `Vermeidbare Nacharbeit` findet
 * (Issue #3028), je `{ id, body, kommentare }`, ohne die Nummern aus `bekannt`. Archivierte Karten
 * fuehrt keine Spaltenliste, `getIssue` meldet sie als fehlend; gelesen wird darum ueber
 * `karteNachNummer`. Ein Tracker ohne Archivsuche liefert keine.
 */
async function archivierteReparaturen(tracker, bekannt) {
  if (typeof tracker.sucheFachplaene !== "function" || typeof tracker.karteNachNummer !== "function") return [];
  const nummern = new Set();
  for (const begriff of NACHARBEIT_BEGRIFFE) {
    const { treffer = [] } = (await tracker.sucheFachplaene(begriff, { limit: NACHARBEIT_SUCHE_GRENZE })) ?? {};  // eslint-disable-line no-await-in-loop -- NOSONAR S9382: die Suche der API drosselt
    for (const hit of treffer) if (hit?.archiviert === true && !bekannt.has(String(hit.nummer))) nummern.add(String(hit.nummer));
  }
  const karten = [];
  for (const nummer of nummern) {
    const karte = await tracker.karteNachNummer(nummer);  // eslint-disable-line no-await-in-loop -- NOSONAR S9382: Board-Lesezugriffe nacheinander, die API drosselt
    if (karte) karten.push({ id: nummer, body: karte.body ?? "", kommentare: Array.isArray(karte.comments) ? karte.comments : [] });
  }
  return karten;
}

/** Alle Plannummern aus den ganzen Zeilen `Plan: Issue #N` eines Bodys. */
const plaeneVon = (body) => markerWerte(String(body ?? ""), PLAN).map((r) => /^[^\S\n]*Issue[^\S\n]*#(\d+)[^\S\n]*$/.exec(r)?.[1]).filter(Boolean);

/** Die Reparaturkarte `karte` am Board, wie `issue get` sie liefert; ein Fehler wirft (Issue #2841). */
export function reparaturkarteLesen({ karte, root = process.cwd() }) {
  return boardStreng(root)("issue", "get", String(karte));
}

/**
 * Die Pruefung unmittelbar vor einem Reparaturversuch (Issue #2321): `eigen` (umsetzen), `geaendert`
 * (die Karte haelt an) oder `unbekannt` (kein Eintrag, die Karte bleibt unberuehrt). Zwischen dem
 * Anlegen und einem spaeteren Versuch liegt eine ganze Sitzung; darum zaehlt der Stand von jetzt.
 */
export function reparaturkartePruefen({ karte, root = process.cwd() }) {
  const aufruf = boardStreng(root);
  const amBoard = aufruf("issue", "get", String(karte));
  const eintrag = eigeneListe(root).eintrag(karte, "ursache");
  const herkunft = herkunftDerKarte(amBoard, eintrag);
  if (herkunft === "geaendert") geaenderteKarteAnhalten(aufruf, { ...amBoard, id: karte }, eintrag.ursache);
  return herkunft;
}

/** Ein Text als Teil des Schluessels: ohne Zeilenumbruch und ohne den Trenner ` — ` der Meldungszeile. */
const schluesselTeil = (text) => String(text).replaceAll(/\s+/g, " ").replaceAll(" — ", " - ").replaceAll(" | ", " / ").trim();

/**
 * Der Eintrag fuer die Sammelmeldung des Laufs (Issue #2887, Plan #2858, E8; frueher eine
 * `[Human]`-Karte): nach dem zweiten `offen` in Folge (E9) oder, mit `funde`, nach der letzten
 * erfolglosen Nachpruefung der Reparaturschleife (Issue #2138, Plan #2131, A7). Dann nennt er die
 * Runden, die offenen Funde der letzten Nachpruefung (`funde.pruefungen`, `funde.hinweis`) und die
 * Reparaturkarten, die sie hinterliess (`funde.karten`), und `grenzeMs` bleibt ungenutzt.
 *
 * `lauf` ist der Lauf der Ablage (`{ id, root }`), ohne ihn der des Runners. Rueckgabe wie frueher
 * die der Karte, nur ohne Nummer: `{ id: null, art: "mensch", eintrag, plan: null, pakete: [] }`,
 * `eintrag` ist der Schluessel. Es entsteht keine Karte; die schreibt die Sammelmeldung am Laufende.
 */
export function menschKarte(grenzeMs, { funde = null, runden = 0, lauf = null } = {}) {
  const eintrag = menschEintrag(grenzeMs, { funde, runden });
  const wo = lauf ?? { id: ZUSTAND.LAUF?.start ?? null, root: process.cwd() };
  const { schluessel } = abh.eintragen(wo, eintrag);
  return { id: null, art: "mensch", eintrag: schluessel, plan: null, pakete: [] };
}

/** Der Eintrag `{ regel, gegenstand, text, grenze, wert }` aus `menschKarte`, ohne ihn abzulegen. */
function menschEintrag(grenzeMs, { funde, runden }) {
  let eintrag;
  if (funde) {
    const pruefungen = funde.pruefungen.length > 0 ? funde.pruefungen.map((cmd) => `\`${cmd}\``).join(", ") : t("keine");
    const karten = funde.karten.length > 0 ? funde.karten.map((id) => `#${id}`).join(", ") : t("keine");
    eintrag = {
      regel: "reparatur-erschoepft",
      gegenstand: schluesselTeil(funde.hinweis || t("reparaturMenschGegenstand")),
      text: schluesselTeil(t("reparaturMenschMeldung", { runden, pruefungen, karten })),
      grenze: t("reparaturMenschGrenze", { runden }), wert: t("reparaturMenschWert"),
    };
  } else {
    eintrag = {
      regel: "zeit-integration", gegenstand: t("menschGegenstand"), text: t("menschMeldung"),
      grenze: `${Math.round(grenzeMs / 60_000)} min`, wert: t("menschWert"),
    };
  }
  return eintrag;
}

/**
 * Der Eintrag aus `menschKarte` fuer einen Prozess ohne Laufende des Runners, die Pruefung je Karte
 * (Issue #2887): Er schreibt die Sammelmeldung sofort ueber `notice flush` und liefert ihre Nummer
 * als `id` — `null`, wenn derselbe Eintrag am Board schon offen steht. Ein Board-Fehler wirft.
 *
 * Die Karte ist die Uebergabe des Reparatur-Kreislaufs an den Menschen und wird bei ihrer Anlage
 * gemeldet (Issue #3340, Plan #3331, E9): Sie bekommt den Laufstand `wartet` mit dem Satz fuer den
 * PO des Eintrags als Handgriff, unter der Kennung aus `sofortLauf` — `ZUSTAND.LAUF_STEMPEL` ist in
 * der Pruefung je Karte nie gesetzt, und `standSetzen` schriebe ohne Kennung still nichts. Bei
 * `id: null` steht die fruehere Meldung schon; ein gescheitertes Setzen haelt nichts an.
 */
export function menschKarteSofort(auftrag, root = process.cwd()) {
  const lauf = sofortLauf(root);
  const mensch = menschKarte(0, { ...auftrag, lauf });
  const geschrieben = boardStreng(root)("notice", "flush", "--run", lauf.id);
  const id = geschrieben?.karte ?? null;
  if (id !== null) {
    const { text: handgriff } = menschEintrag(0, { funde: auftrag?.funde ?? null, runden: auftrag?.runden ?? 0 });
    try {
      abh.standSetzen(id, "wartet", handgriff, { lauf: lauf.id, repoRoot: root });
    } catch (err) {
      log(t("menschStandFehler", { karte: id, fehler: err?.message ?? String(err) }));
    }
  }
  return { ...mensch, id };
}

/** Der Stempel der Pruefung je Karte, einmal je Prozess gebildet (Issue #2951). */
let kartenpruefungLauf = null;

/**
 * Der Lauf eines Prozesses ohne Laufende des Runners: die Lauf-ID des Runners, sonst `KIT_NIGHT_RUN`,
 * sonst ein Stempel der Pruefung je Karte, der fuer den ganzen Prozess gilt — zeitversetzte Meldungen
 * derselben Pruefung landen so in einer Sammelmeldung statt in einer je Sekunde (Issue #2951).
 */
function sofortLauf(root, env = process.env) {
  const run = String(env.KIT_NIGHT_RUN ?? "").trim();
  if (ZUSTAND.LAUF?.start) return { id: ZUSTAND.LAUF.start, root };
  if (run) return { id: run, root };
  kartenpruefungLauf ??= `kartenpruefung-${new Date(abh.jetzt()).toISOString().replaceAll(/\D/g, "").slice(0, 14)}`;
  return { id: kartenpruefungLauf, root };
}

/**
 * Ein Eintrag `{ regel, gegenstand, text, grenze, wert }` der Sammelmeldung fuer einen Prozess ohne
 * Laufende des Runners, die Pruefung je Karte (Issue #2892): eingetragen und sofort ueber
 * `notice flush` geschrieben. Rueckgabe die Nummer der Sammelmeldung, `null`, wenn derselbe Eintrag
 * am Board schon offen steht. Ein Board-Fehler wirft.
 */
export function meldungSofort(eintrag, root = process.cwd()) {
  const lauf = sofortLauf(root);
  abh.eintragen(lauf, eintrag);
  return boardStreng(root)("notice", "flush", "--run", lauf.id)?.karte ?? null;
}

/** Ob `nachher` von diesem Lauf stammt: neu geschrieben, nicht der Stand von vorher. */
function vonDiesemLauf(vorher, nachher) {
  if (nachher === null) return false;
  if (vorher === null) return true;
  return nachher.zeitpunkt !== vorher.zeitpunkt || nachher.commit !== vorher.commit || nachher.ergebnis !== vorher.ergebnis;
}

/** Schreibt `offen` samt Zaehler nach integration.json und liefert den Zaehler. */
function offenVermerken(vorher, nachher, eigen, startMs, root) {
  const offenInFolge = offenZahl(vorher) + 1;
  const basis = eigen ? nachher : { commit: vorher?.commit ?? null, zeitpunkt: new Date(startMs).toISOString(), verursacher: [] };
  abh.schreiben({ ...basis, ergebnis: "offen", offenInFolge }, root);
  return offenInFolge;
}

/** Die Pakete seit dem Nullpunkt aus integration.json, als Nummern. */
function paketeAus(stand) {
  return (Array.isArray(stand?.pakete) ? stand.pakete : []).map((p) => String(p?.karte ?? p)).filter((p) => p !== "undefined");
}

/**
 * Faehrt einen Integrationslauf und wertet ihn aus (E7, E9). `anlass` ist `ende` (nach dem
 * letzten Paket) oder `nachholen` (vor dem ersten Paket). Rueckgabe:
 * `{ anlass, ergebnis, dauerMs, offenInFolge, pakete, karten, gesperrtePlaene }`.
 */
export async function integrationFahren({ anlass, root = process.cwd() }) {
  const grenzeMs = integrationObergrenzeMs();
  const vorher = abh.lesen(root);
  const startMs = abh.jetzt();
  log(t("startLog", { anlass: t(`anlass_${anlass}`), grenze: Math.round(grenzeMs / 60_000) }));
  const res = await abh.lauf({ root, grenzeMs: grenzeMs + NACHFRIST_MS });
  const dauerMs = Math.max(0, abh.jetzt() - startMs);
  const nachher = abh.lesen(root);
  const eigen = vonDiesemLauf(vorher, nachher);
  let ergebnis = eigen && ["gruen", "rot"].includes(nachher.ergebnis) ? nachher.ergebnis : "offen";
  if (res?.abgebrochen) {
    ergebnis = "offen";
    log(t("abbruchLog", { grenze: Math.round(grenzeMs / 60_000) }));
  }
  const eintrag = { anlass, ergebnis, dauerMs, offenInFolge: 0, pakete: eigen ? paketeAus(nachher) : [], karten: [], gesperrtePlaene: [] };
  if (ergebnis === "rot") {
    Object.assign(eintrag, await reparaturKarten({ stand: nachher, root }));
  } else if (ergebnis === "offen") {
    eintrag.offenInFolge = offenVermerken(vorher, nachher, eigen, startMs, root);
    if (eintrag.offenInFolge === OFFEN_GRENZE) {
      log(t("keinNachholen"));
      eintrag.karten.push(menschKarte(grenzeMs));
    }
  }
  log(t("endeLog", { anlass: t(`anlass_${anlass}`), zeile: integrationZeile(eintrag) }));
  return eintrag;
}

/**
 * Das Urteil einer Vorbereitung als Integrationslauf (E12): `anlass`, `ergebnis`, `commit`, ob
 * es nach integration.json geht und ob Reparaturkarten entstehen. Das Urteil des Build-Diensts
 * geht vor; Rot dort wie auf dem eigenen Rechner bringt Reparaturkarten (Issue #2135, #2095). Prueft die Push-Stufe im
 * Build-Dienst und fehlt sein Urteil, gilt #1827, Kriterium 4: offen, aber nicht vermerkt — der
 * Runner holt ihn nicht nach (Kriterium 14). Nicht vorbereitet ist offen und wird nachgeholt.
 */
function vorbereitungsUrteil(vorbereitung, imBuildDienst) {
  const bd = vorbereitung?.buildDienst;
  if (bd?.ergebnis === "gruen" || bd?.ergebnis === "rot") {
    return { anlass: "buildDienst", ergebnis: bd.ergebnis, commit: bd.commit ?? vorbereitung.commit, schreiben: true, reparatur: bd.ergebnis === "rot" };
  }
  if (vorbereitung?.ergebnis === "rot") return { anlass: "vorbereitung", ergebnis: "rot", commit: vorbereitung.commit, schreiben: true, reparatur: true };
  if (imBuildDienst) return { anlass: "buildDienst", ergebnis: "offen", schreiben: false, reparatur: false };
  if (vorbereitung?.ergebnis === "gruen" || vorbereitung?.ergebnis === "gruen-offen") {
    return { anlass: "vorbereitung", ergebnis: "gruen", commit: vorbereitung.commit, schreiben: true, reparatur: false };
  }
  return { anlass: "vorbereitung", ergebnis: "offen", schreiben: true, reparatur: false };
}

/** Die roten Pruefungen einer Vorbereitung aus ihrem Feld `rot`. */
function roteDerVorbereitung(vorbereitung) {
  const rot = vorbereitung?.rot ?? null;
  return typeof rot?.pruefung === "string" ? rot.pruefung.split(", ").filter(Boolean) : [];
}

/**
 * Die Zusammenfassung aus dem Feld `rot` der Vorbereitung — der Rueckfall, wenn es keine passende
 * gibt: je roter Pruefung ein Eintrag ohne Wortlaut, verursacht durch `rot.karten`, sonst durch
 * die Pakete der Vorbereitung, dazu der Hinweis.
 */
function summeAusRot(vorbereitung, pakete) {
  const rot = vorbereitung?.rot ?? null;
  const karten = (Array.isArray(rot?.karten) ? rot.karten.map(String) : pakete).map((karte) => ({ karte }));
  const rote = roteDerVorbereitung(vorbereitung);
  const hinweis = typeof rot?.hinweis === "string" ? rot.hinweis : null;
  return {
    laufen: rote.map((cmd) => ({ cmd, ergebnis: "rot" })),
    verursacher: rote.flatMap((cmd) => [{ cmd, karten }, ...(hinweis ? [{ cmd, hinweis }] : [])]),
  };
}

/**
 * Die Zusammenfassung des Vorbereitungslaufs auf dem eigenen Rechner (Issue #2095): die Datei,
 * die der Rueckweg aus dem Release-Worktree ersetzt. Sie gilt diesem Lauf, wenn ihre roten
 * Pruefungen genau die aus `rot.pruefung` sind — die Datei traegt keinen Commit. Sonst `null`.
 */
function summeDerVorbereitung(vorbereitung, root) {
  const summe = abh.zusammenfassung(root);
  const rote = roteDerVorbereitung(vorbereitung);
  const inSumme = (Array.isArray(summe?.laufen) ? summe.laufen : []).filter((e) => e?.ergebnis === "rot").map((e) => e.cmd);
  const gleich = rote.length > 0 && rote.length === new Set(inSumme).size && rote.every((cmd) => inSumme.includes(cmd));
  return gleich ? summe : null;
}

/**
 * Die Reparaturkarten einer roten Vorbereitung, in Pro mit `kit:repair` (Issue #2135, #2095): nach
 * rotem Build-Dienst aus dem Protokoll seiner roten Jobs zum geprueften Commit, wie `issue repair
 * --ci <sha>` (A5); auf dem eigenen Rechner aus der Zusammenfassung des Vorbereitungslaufs. Das
 * Feld `rot` der Vorbereitung ist der Rueckfall, wenn beides fehlt.
 */
async function reparaturAusVorbereitung(vorbereitung, urteil, pakete, root) {
  let summe = null;
  if (urteil.anlass === "buildDienst") {
    try {
      summe = await summeAusBuildDienst(urteil.commit, await abh.host(root));
    } catch (e) {
      log(t("protokollUnlesbar", { commit: String(urteil.commit ?? "?").slice(0, 12), fehler: e.message }));
    }
  } else {
    summe = summeDerVorbereitung(vorbereitung, root);
  }
  return kartenAnlegen(summe ?? summeAusRot(vorbereitung, pakete), { root, reparatur: true });
}

/**
 * Der Integrationslauf am Ende einer Kette mit Ziel `push-vorbereitet` (Issue #1985, Plan #1969,
 * E12): Der volle Prueflauf der Vorbereitung ist er, ein zweiter laeuft nicht. Schreibt sein
 * Urteil nach integration.json — auf dem eigenen Rechner die Stufe `push` aus `/push-main
 * prepare`, sonst das Urteil des Build-Diensts — und legt bei Rot Reparaturkarten an, auf dem
 * eigenen Rechner wie im Build-Dienst (Kriterium 3 und 6, Issue #2135, #2095). `imBuildDienst` sagt, ob
 * die Push-Stufe im Build-Dienst prueft. Rueckgabe in der Form von `integrationFahren`.
 */
export async function integrationAusVorbereitung({ vorbereitung, imBuildDienst = false, dauerMs = 0, root = process.cwd() }) {
  const urteil = vorbereitungsUrteil(vorbereitung, imBuildDienst);
  const pakete = (Array.isArray(vorbereitung?.pakete) ? vorbereitung.pakete : []).map((p) => String(p?.karte ?? p));
  const eintrag = { anlass: urteil.anlass, ergebnis: urteil.ergebnis, dauerMs, offenInFolge: 0, pakete, karten: [], gesperrtePlaene: [] };
  if (urteil.schreiben) {
    const vorher = abh.lesen(root);
    const zeitpunkt = new Date(abh.jetzt()).toISOString();
    const quelle = urteil.anlass;
    if (urteil.ergebnis === "offen") {
      eintrag.offenInFolge = offenZahl(vorher) + 1;
      abh.schreiben({ commit: vorher?.commit ?? null, zeitpunkt, ergebnis: "offen", verursacher: [], quelle, offenInFolge: eintrag.offenInFolge }, root);
    } else {
      abh.schreiben({ commit: urteil.commit ?? null, zeitpunkt, ergebnis: urteil.ergebnis, verursacher: [], quelle, pakete: pakete.map((karte) => ({ karte })) }, root);
    }
  }
  if (urteil.reparatur) Object.assign(eintrag, await reparaturAusVorbereitung(vorbereitung, urteil, pakete, root));
  log(t("endeLog", { anlass: t(`anlass_${eintrag.anlass}`), zeile: integrationZeile(eintrag) }));
  return eintrag;
}

/** Eine Karte des Integrationslaufs in der Zeile: Nummer und Art. */
function karteText(k) {
  if (k.art === "reparatur") return t("karteMitPlan", { id: k.id, plan: k.plan });
  if (k.art === "mensch") return k.id ? t("karteMensch", { id: k.id }) : t("eintragMensch", { eintrag: k.eintrag });
  return t("karteOhnePlan", { id: k.id });
}

/** Ein Integrationslauf als eine Zeile fuer Protokoll, Laufstand und Bericht. */
export function integrationZeile(eintrag) {
  const liste = (werte) => (werte.length > 0 ? werte.join(", ") : t("keine"));
  const werte = {
    ergebnis: t(`ergebnis_${eintrag.ergebnis}`),
    dauer: (Number(eintrag.dauerMs) / 60_000).toFixed(1),
    pakete: liste((eintrag.pakete ?? []).map((p) => `#${p}`)),
    karten: liste((eintrag.karten ?? []).map(karteText)),
  };
  if (eintrag.ergebnis === "offen" && eintrag.offenInFolge > 1) return t("zeileOffenInFolge", { ...werte, n: eintrag.offenInFolge });
  return t("zeile", werte);
}

/**
 * Die Zeile, mit der ein Lauf statt des Integrationslaufs die Vorbereitung der Veroeffentlichung
 * ankuendigt (Plan #2131, A1; Issue #2136), mit den unveroeffentlichten Paketen.
 */
export function vorbereitungStattText(pakete) {
  return t("vorbereitungStatt", { pakete: pakete.map((id) => `#${id}`).join(", ") });
}

/**
 * Die Zeile, mit der ein Lauf in Pro statt Vorbereitung und Integrationslauf die Pruefung je Karte
 * startet (Plan #2145, E1, E14, E15; Issue #2155); `gestartet` sagt, ob der Start gelang.
 */
/** Die Zeile, wenn Pro den offenen Integrationslauf nicht nachholt (Issue #2186). */
export function nachholenEntfaelltText() {
  return t("nachholenEntfaellt");
}

export function kartenpruefungStattText(gestartet) {
  return t(gestartet ? "kartenpruefungStatt" : "kartenpruefungStattNicht");
}

/**
 * Die Zeile, mit der ein Lauf in Pro mit Build-Dienst am Laufende statt der Pruefung je Karte die
 * Uebertragung startet (Issue #3245, Plan #3219, E2); `gestartet` sagt, ob der Start gelang.
 */
export function uebertragungStattText(gestartet) {
  return t(gestartet ? "uebertragungStatt" : "uebertragungStattNicht");
}

/**
 * Die Zeile in Community (Plan #2131, A2): Die Vorbereitung gehoert zu Pro, der Lauf endet mit
 * dem lokalen Integrationslauf. `meldung` ist die Pro-Meldung in der Projektsprache.
 */
export function vorbereitungProText(meldung) {
  return t("vorbereitungPro", { meldung });
}

/** Die Zeile, mit der der Runner ein Paket eines gesperrten Plans auslaesst. */
export function planGesperrtText(id, plan) {
  return t("planGesperrtLog", { id, plan });
}

/** Der Anlass als Text, fuer den Bericht. */
export function anlassText(anlass) {
  return t(`anlass_${anlass}`);
}

// --- Herausgenommene Karten (Issue #2701, Plan #2642, E7) ---
//
// Eine Karte, die der Veroeffentlichungslauf aus dem Stand genommen hat, liegt in Backlog und
// traegt einen Kommentar `## Veröffentlichungslauf` mit der Zeile `Herausgenommen: <Grund>` und je
// herausgenommenem Commit einer Zeile `Herausgenommen-Patch: <patch-id>`. Die Zusammenfuehrung der
// Pruefung je Karte und `publish-state` lassen jeden Commit aus, dessen Patch-Kennung
// (`git patch-id --stable`) dort steht, solange die Karte in Backlog liegt. Die Kennung uebersteht
// ein `git rebase`, das den Commit mit neuem Datum neu schreibt. Ein Commit der Karte mit anderem
// Patch hebt die Ausnahme fuer die Karte auf: Sie ist repariert und erneut fertig.

const SPALTE_BACKLOG = "backlog";

// Die Zeile `Anlass:` einer Reparaturkarte in beiden Sprachen, aus ihren Texten (`ursacheAnlass`).
const ANLASS_ANFAENGE = Object.freeze(Object.values(TEXTE).map((texte) => String(texte.ursacheAnlass ?? "").split(" ")[0]).filter(Boolean));

const nummern = (text) => [...String(text ?? "").matchAll(/(?<![\w`/#])#(\d+)/g)].map((m) => m[1]);

/**
 * Die Karten, die eine Commit-Nachricht nennt: `(Issue #N)` im Betreff und je Zeile `Refs #N`,
 * ohne Doppelte, als Text.
 */
export function kartenDesCommits(nachricht) {
  const zeilenListe = String(nachricht ?? "").split(/\r\n|\r|\n/);
  const karten = [];
  const betreff = /\(Issue #(\d+)\)/.exec(zeilenListe[0] ?? "")?.[1];
  if (betreff) karten.push(betreff);
  for (const zeile of zeilenListe) {
    const rest = zeile.trimStart();
    if (/^refs\s/i.test(rest)) karten.push(...nummern(rest.slice(4)));
  }
  return [...new Set(karten)];
}

/**
 * Die Patch-Kennungen eines Kommentars, der eine Karte als herausgenommen vermerkt: `null`, wenn
 * keine Zeile `Herausgenommen:` darin steht, sonst die Kennungen der Zeilen `Herausgenommen-Patch:`.
 */
export function herausgenommenAusKommentar(body) {
  if (markerWerte(body, "herausgenommen", { eingerueckt: false }).length === 0) return null;
  return markerWerte(body, "herausgenommenPatch", { eingerueckt: false }).map((w) => w.trim()).filter((w) => /^[0-9a-f]{7,64}$/i.test(w));
}

/** Die Lauf-ID eines Kommentars (`Lauf-ID:`), sonst `null`. */
export const laufIdAusKommentar = (body) => markerWerte(body, "laufId", { eingerueckt: false }).map((w) => w.trim()).find((w) => w !== "") ?? null;

/**
 * Nur die Funde, denen zu trauen ist (Issues #2860, #2901): je Fund die Patch-Kennungen, die ein
 * Eintrag aus `vertraut` (`[{ laufId, karte, patches }]`) mit derselben Lauf-ID und Karte nennt;
 * ein Fund ohne solche Kennung faellt weg. Ein Kartenkommentar kann jeder schreiben, der die Karte
 * kommentieren darf, und die Lauf-ID steht sichtbar am Board; was der Lauf herausgenommen hat, weiss
 * nur der Rechner, der es festgehalten hat. Der Verfasser zaehlt darum nicht: Ein fremder Kommentar
 * nimmt nichts heraus, was der Lauf nicht herausgenommen hat, und hebt keine echte Herausnahme auf.
 */
export function vertrauteFunde(funde, vertraut) {
  const erlaubt = new Map();
  for (const { laufId, karte, patches } of vertraut ?? []) {
    const schluessel = `${laufId}\u0000${karte}`;
    erlaubt.set(schluessel, new Set([...(erlaubt.get(schluessel) ?? []), ...(patches ?? []).map((p) => String(p).toLowerCase())]));
  }
  return funde
    .map((f) => ({ ...f, patches: f.laufId === null ? [] : f.patches.filter((p) => erlaubt.get(`${f.laufId}\u0000${f.karte}`)?.has(p.toLowerCase())) }))
    .filter((f) => f.patches.length > 0);
}

/**
 * Liest am Board, welche der Karten `karten` herausgenommen sind (E7): die Karten in Backlog mit
 * einem Kommentar aus `herausgenommenAusKommentar`, je Karte die Kennungen aller solchen Kommentare.
 * Ein Abruf der Spalte Backlog, dann die Kommentare nur der Karten, die dort liegen. Mit `vertraut`
 * (`[{ laufId, karte, patches }]`, die Herausnahmen, die der Rechner selbst festgehalten hat) zaehlen
 * nur die Kennungen eines Kommentars, die ein Eintrag mit seiner Lauf-ID und Karte nennt, gleich wer
 * ihn verfasst hat (Issues #2860, #2901). Rueckgabe `[{ karte, patches }]`, nach Karte sortiert; ein
 * Fehler des Boards wirft.
 */
export async function herausgenommenLesen(tracker, karten, { vertraut = null } = {}) {
  const gesucht = new Set((karten ?? []).map(String));
  if (gesucht.size === 0) return [];
  const imBacklog = (await tracker.listIssues(SPALTE_BACKLOG)).map((k) => String(k.id)).filter((id) => gesucht.has(id));
  const funde = [];
  for (const karte of [...new Set(imBacklog)].sort((a, b) => Number(a) - Number(b))) {
    const kommentare = await tracker.kommentareStreng(karte);  // eslint-disable-line no-await-in-loop -- NOSONAR S9382: Board-Abrufe nacheinander, die API drosselt
    for (const k of kommentare) {
      const patches = herausgenommenAusKommentar(k.body);
      if (patches !== null) funde.push({ karte, patches, laufId: laufIdAusKommentar(k.body) });
    }
  }
  const liste = [];
  for (const { karte, patches } of vertraut ? vertrauteFunde(funde, vertraut) : funde) {
    const eintrag = liste.find((e) => e.karte === karte);
    if (eintrag) eintrag.patches = [...new Set([...eintrag.patches, ...patches])];
    else liste.push({ karte, patches: [...new Set(patches)] });
  }
  return liste;
}

/**
 * Die Patch-Kennungen (`git patch-id --stable`) der Commits in `repoRoot`: `Map` Commit ->
 * Kennung. Ein Commit ohne Aenderung hat keine und fehlt. Ein Fehler von git wirft.
 */
export function patchKennungen(repoRoot, commits) {
  const kennungen = new Map();
  const liste = commitIds(commits);
  if (liste.length === 0) return kennungen;
  const optionen = { cwd: repoRoot, encoding: "utf-8", maxBuffer: 512 * 1024 * 1024 };
  const show = spawnSync("git", ["show", "--no-color", "--no-ext-diff", "--pretty=format:commit %H%n", "-p", "--end-of-options", ...liste], optionen);
  if (show.status !== 0) throw new Error(`git show: ${(show.stderr || "").trim()}`);
  const pid = spawnSync("git", ["patch-id", "--stable"], { ...optionen, input: show.stdout });
  if (pid.status !== 0) throw new Error(`git patch-id: ${(pid.stderr || "").trim()}`);
  for (const zeile of String(pid.stdout ?? "").split("\n")) {
    const [kennung, commit] = zeile.trim().split(/\s+/);
    if (kennung && commit) kennungen.set(commit, kennung);
  }
  return kennungen;
}

/** Eine vollstaendige Commit-ID: 40 (SHA-1) oder 64 (SHA-256) Hex-Zeichen. */
const COMMIT_ID = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/i;

/**
 * Die Commits `commits` ohne Doppelte, jeder eine vollstaendige Commit-ID (Issue #3233): Was keine
 * ist, etwa ein aus einer Commitnachricht gelesenes `--output=<pfad>`, kommt nie in die Argumente
 * eines Git-Aufrufs, und der Aufruf wirft.
 */
function commitIds(commits) {
  const liste = [...new Set(commits ?? [])];
  const fremd = liste.find((c) => typeof c !== "string" || !COMMIT_ID.test(c));
  if (fremd !== undefined) throw new Error(`keine vollstaendige Commit-ID: ${JSON.stringify(String(fremd).slice(0, 80))}`);
  return liste;
}

/**
 * Die Karten der Commits in `repoRoot`: `Map` Commit -> Karten aus `kartenDesCommits`. Die Datensaetze
 * trennt NUL, das keine Commitnachricht enthaelt, und nur Commits aus `commits` kommen in die `Map`
 * (Issue #3233). Ein Fehler von git wirft.
 */
export function kartenJeCommit(repoRoot, commits) {
  const liste = commitIds(commits);
  if (liste.length === 0) return new Map();
  const res = spawnSync("git", ["show", "-s", "-z", "--format=%H%n%B", "--end-of-options", ...liste], { cwd: repoRoot, encoding: "utf-8", maxBuffer: 64 * 1024 * 1024 });
  if (res.status !== 0) throw new Error(`git show: ${(res.stderr || "").trim()}`);
  const gesucht = new Set(liste.map((c) => c.toLowerCase()));
  const karten = new Map();
  for (const eintrag of String(res.stdout ?? "").split("\0")) {
    const umbruch = eintrag.indexOf("\n");
    const commit = (umbruch < 0 ? eintrag : eintrag.slice(0, umbruch)).trim();
    if (gesucht.has(commit.toLowerCase())) karten.set(commit, kartenDesCommits(umbruch < 0 ? "" : eintrag.slice(umbruch + 1)));
  }
  return karten;
}

/**
 * Die Commits aus `commits`, die auszulassen sind (E7), als `Set`: jeder Commit einer Karte aus
 * `liste` (`[{ karte, patches }]`, aus `herausgenommenLesen` oder der Statusdatei), dessen
 * Patch-Kennung ihr Eintrag nennt. Ein Eintrag nimmt nur Commits seiner eigenen Karte heraus, nie
 * die einer anderen, auch wenn er deren Kennung nennt (Issue #2860). Traegt eine Karte unter
 * `commits` einen Commit mit einer Kennung, die ihr Eintrag nicht nennt, gilt ihr Eintrag nicht
 * mehr: Sie ist repariert und erneut fertig.
 */
export function herausgenommeneCommits(repoRoot, commits, liste) {
  const eintraege = (liste ?? []).filter((e) => e && Array.isArray(e.patches) && e.patches.length > 0);
  const kandidaten = [...new Set(commits ?? [])];
  if (eintraege.length === 0 || kandidaten.length === 0) return new Set();
  const kennungen = patchKennungen(repoRoot, kandidaten);
  const karten = kartenJeCommit(repoRoot, kandidaten);
  const aus = new Set();
  for (const { karte, patches } of eintraege) {
    const bekannt = new Set(patches.map((p) => String(p).toLowerCase()));
    const eigene = kandidaten.filter((c) => (karten.get(c) ?? []).includes(String(karte)) && kennungen.has(c));
    if (eigene.some((c) => !bekannt.has(kennungen.get(c)))) continue;
    for (const c of eigene) aus.add(c);
  }
  return aus;
}

/**
 * Die Karten aus `karten` (`[{ id, body }]`), deren Abschnitt `## Abhaengigkeiten` die Karte
 * `karte` nennt (E7): Sie bauen auf ihr auf. Direkt, ohne Kette; als Text, sortiert.
 */
export function abhaengigeKarten(karte, karten) {
  const ziel = Number(karte);
  return (karten ?? []).filter((k) => String(k.id) !== String(karte) && parseDeps(k.body).includes(ziel))
    .map((k) => String(k.id)).sort((a, b) => Number(a) - Number(b));
}

/**
 * Die Reparaturkarten der Karte `karte` unter `karten` (`[{ id, body, labels }]`, E7): Karten mit
 * dem Label `kit:repair`, deren Zeile `Anlass:` (englisch `Occasion:`) `Issue #<karte>` nennt.
 * Als Text, sortiert.
 */
export function reparaturkartenVon(karte, karten) {
  const ziel = String(karte);
  const anlass = (body) => String(body ?? "").split(/\r\n|\r|\n/).some((zeile) => {
    const rest = ANLASS_ANFAENGE.map((a) => (zeile.trimStart().startsWith(a) ? zeile.trimStart().slice(a.length) : null)).find((r) => r !== null);
    return rest !== undefined && [...rest.matchAll(/Issue #(\d+)/g)].some((m) => m[1] === ziel);
  });
  return (karten ?? []).filter((k) => (k.labels ?? []).some((l) => erkenneLabel(l) === "repair") && anlass(k.body))
    .map((k) => String(k.id)).sort((a, b) => Number(a) - Number(b));
}
