// SPDX-License-Identifier: MIT
/**
 * board/auslieferung.mjs — Uebertragung und Veroeffentlichung melden sich an den Paketen (Issue
 * #1836, Plan #1831 A3, A4, E3, E4, E6, E7, E8, E14): `code delivery begin|end`.
 *
 * `begin` haelt zu Beginn von `/push-main` und `/merge-production` die Freigabe fest, `end` schreibt
 * an jedem Ausgang danach den Kommentar `## Übertragung auf den Hauptzweig` beziehungsweise
 * `## Veröffentlichung` an jedes Paket aus den Betreffen `(Issue #N)` zwischen Basis und Stand.
 * Wortlaut und Werte stehen allein in MARKER und MELDUNG_WERTE (kit/board/namen.mjs); was sich nicht
 * belegen laesst, steht als `nicht erfasst` da, nie ausgelassen.
 *
 * Eine fehlende Meldung darf einen geschehenen Push nicht als gescheitert erscheinen lassen (E8):
 * Eine Karte, die nicht lesbar oder nicht beschreibbar ist, steht in `nichtGemeldet`, Exit 0. Mit
 * Exit 1 endet nur eine falsche Eingabe, und die aendert nichts.
 *
 * Ein Stand, dessen Build-Dienst beim `end` noch `ausstehend` ist, steht in
 * `.claude/build-ausstehend.json`; das naechste `begin` traegt sein Ergebnis mit dem Kommentar
 * `## Build-Dienst nachgetragen` an denselben Paketen nach und ersetzt nichts Gemeldetes (Issue
 * #1837, E5).
 *
 * Ein Teil von kit/board.mjs. Er importiert nie aus dem Einstieg und nie aus
 * kit/night/ (test/kit-importrichtung.test.mjs).
 *
 * QUELLE DER WAHRHEIT: Diese Datei wird im Kit-Repo (claude-workflow-kit) gepflegt.
 * Aenderungen ausschliesslich hier vornehmen, danach `node tools/sync-blobs.mjs`.
 */

import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { gitIm, paketeZwischen, volleKennung } from "./arbeitskopie.mjs";
import { BoardError } from "./grundlagen.mjs";
import { nurVomKit } from "./herkunft.mjs";
import { markerName, markerWerte, meldungWort, projektSprache, text } from "./namen.mjs";

// Die Texte an den Menschen liegen unter kit/texte/board-auslieferung.mjs.
import { TEXTE } from "../texte/board-auslieferung.mjs";

export { TEXTE };

const t = (schluessel, werte) => text(TEXTE, schluessel, werte);

const VERSUCH_DATEI = [".claude", "auslieferung-versuch.json"];
const AUSSTEHEND_DATEI = [".claude", "build-ausstehend.json"];
const VORBEREITUNG_DATEI = [".claude", "push-vorbereitung.json"];
const ZUSAMMENFASSUNG_DATEI = [".claude", "checks-summary.json"];
const STUFEN = ["push", "merge"];
const PRUEFZWEIG_VORGABE = "kit-pruefung";

// Die Werte von --outcome: zu welcher Stufe sie gehoeren und welches Wort in der Meldung steht.
const AUSGAENGE = Object.freeze({
  uebertragen: Object.freeze({ stufe: "push", wort: "uebertragen" }),
  "nicht-uebertragen": Object.freeze({ stufe: "push", wort: "nichtUebertragen" }),
  "pr-angelegt": Object.freeze({ stufe: "merge", wort: "pullRequestAngelegt" }),
  "nicht-veroeffentlicht": Object.freeze({ stufe: "merge", wort: "nichtVeroeffentlicht" }),
});

// Die Werte von --way und ihr Wort in der Meldung; `build-dienst` traegt sein Ergebnis in --build.
const WEGE = Object.freeze({ lokal: "lokal", "build-dienst": "buildDienst", notfall: "notfall", vorbereitet: "vorbereitet" });
const WEG_BUILD_DIENST = "build-dienst";
const BUILD_ERGEBNISSE = ["gruen", "rot"];
// Was getCiStatus als vorliegendes Ergebnis liefert; `laeuft` kommt auch ohne jeden Lauf (E5).
const BUILD_LIEGT_VOR = new Set(["gruen", "rot", "keine"]);
const NACHTRAG_GRENZE_MS = 30 * 24 * 60 * 60 * 1000;

const einzeilig = (wert) => String(wert).replaceAll(/\s+/g, " ").trim();
const gefuellt = (wert) => typeof wert === "string" && wert.trim() !== "";

function jsonLesen(pfad) {
  try {
    return JSON.parse(readFileSync(pfad, "utf-8"));
  } catch {
    return null; // fehlt oder kaputt: was daraus kaeme, steht als `nicht erfasst` da
  }
}

function eingabenPruefen({ way, outcome, buildResult }) {
  if (!Object.hasOwn(AUSGAENGE, outcome)) throw new BoardError(t("ausgangUnbekannt", { wert: outcome, erwartet: Object.keys(AUSGAENGE).join(", ") }));
  if (way !== undefined && !Object.hasOwn(WEGE, way)) throw new BoardError(t("wegUnbekannt", { wert: way, erwartet: Object.keys(WEGE).join(", ") }));
  if (buildResult !== undefined && !BUILD_ERGEBNISSE.includes(buildResult)) {
    throw new BoardError(t("buildUnbekannt", { wert: buildResult, erwartet: BUILD_ERGEBNISSE.join(", ") }));
  }
}

function kennung(wurzel, commit) {
  try {
    return volleKennung(wurzel, commit);
  } catch (e) {
    throw new BoardError(e.message);
  }
}

/** Ein Lauf des lokalen Wegs aus der Zusammenfassung des Release-Worktrees, sonst null (E6). */
async function lokalerLauf(inPath, pakete) {
  if (!gefuellt(inPath)) return null;
  const daten = jsonLesen(join(inPath, ...ZUSAMMENFASSUNG_DATEI));
  if (typeof daten?.zeitpunkt !== "string") return null;
  const { zusammenfassungBezeugt } = await import("../checks.mjs");
  return { ergebnis: zusammenfassungBezeugt(inPath, pakete).ergebnis, zeitpunkt: daten.zeitpunkt };
}

/** Der Lauf der Vorbereitung, sonst null (E6); `gruen-offen` ist ein gruener Lauf. */
function vorbereiteterLauf(wurzel) {
  const daten = jsonLesen(join(wurzel, ...VORBEREITUNG_DATEI));
  if (typeof daten?.pruefZeitpunkt !== "string") return null;
  return { ergebnis: daten.ergebnis === "rot" ? "rot" : "gruen", zeitpunkt: daten.pruefZeitpunkt };
}

/** Der Lauf, der je Weg zaehlt (E6), oder null. */
async function zaehlenderLauf({ way, buildResult, inPath, wurzel, pakete, jetzt }) {
  if (way === WEG_BUILD_DIENST) return buildResult ? { ergebnis: buildResult, zeitpunkt: jetzt } : null;
  if (way === "vorbereitet") return vorbereiteterLauf(wurzel);
  return way === undefined ? null : lokalerLauf(inPath, pakete);
}

/** Einmal je `end`, nicht je Karte; ein nicht erreichbarer Build-Dienst haelt nichts auf (E8). */
async function ciAbfragen({ host, sha, way, config }) {
  const pruefung = config.pushPruefung;
  const pruefzweige = way === WEG_BUILD_DIENST && pruefung?.ort === "buildDienst" ? pruefung.zweig || PRUEFZWEIG_VORGABE : undefined;
  try {
    return await host.getCiStatus(sha, undefined, pruefzweige ? { pruefzweige } : undefined);
  } catch {
    return null;
  }
}

function buildDienstWert({ ci, way, buildResult, jetzt, wort }) {
  if (ci?.status === "keine") return `${wort("keine")}, ${jetzt}`;
  if (way !== WEG_BUILD_DIENST) return BUILD_LIEGT_VOR.has(ci?.status) ? `${wort(ci.status)}, ${jetzt}` : wort("ausstehend");
  return buildResult ? `${wort(buildResult)}, ${jetzt}` : wort("nichtErfasst");
}

function quelleWert({ ci, way, lauf, wort }) {
  if (way === WEG_BUILD_DIENST) return ci?.adresse ?? wort("nichtErfasst");
  return lauf ? `${wort("prueflauf")} ${lauf.zeitpunkt}` : wort("nichtErfasst");
}

function freigabeWert(versuch, wort) {
  if (versuch === null) return wort("nichtErfasst");
  return `${versuch.freigegebenVon ?? wort("nichtErfasst")}, ${versuch.zeitpunkt}`;
}

function ausgefuehrtWert(model, jetzt, wort) {
  const modell = [model, process.env.KIT_AGENT_MODEL].find(gefuellt);
  return modell ? `${einzeilig(modell)}, ${jetzt}` : wort("nichtErfasst");
}

/** Die Zeilen von V2 ohne die vier, die V2 und V4 teilen. */
async function uebertragungWerte(e) {
  const { way, wort, jetzt, buildResult } = e;
  const lauf = await zaehlenderLauf(e);
  const ci = await ciAbfragen(e);
  return [
    ["weg", way === undefined ? wort("nichtErfasst") : wort(WEGE[way])],
    ["prueflauf", lauf ? `${wort(lauf.ergebnis)}, ${lauf.zeitpunkt}` : wort("nichtErfasst")],
    ["buildDienst", buildDienstWert({ ci, way, buildResult, jetzt, wort })],
    ["quelle", quelleWert({ ci, way, lauf, wort })],
  ];
}

/** Die Zeile `Version:` aus dem Betreff `chore: v<Version>` des Stands (E7). */
function versionWert({ wurzel, sha, wort }) {
  const betreff = gitIm(wurzel, ["show", "-s", "--format=%s", sha]).stdout.trim();
  return /^chore: v(\S+)$/.exec(betreff)?.[1] ?? wort("nichtErfasst");
}

function meldungText(ueberschrift, zeilen, sprache) {
  const koerper = zeilen.map(([sache, wert]) => `${markerName(sache, sprache)} ${wert}`);
  return [markerName(ueberschrift, sprache), "", ...koerper].join("\n");
}

function kommentarBauen({ e, stufe, ausgangWort, weitere }) {
  const { versuch, sha, basis, pakete, sprache, wort, jetzt, model, pr } = e;
  const kopf = [["versuch", versuch?.versuch ?? wort("nichtErfasst")]];
  const stand = [["commit", sha], ["basis", basis]];
  const ausgang = ["ausgang", ausgangWort];
  const schluss = [
    ["freigegebenVon", freigabeWert(versuch, wort)],
    ["ausgefuehrtVon", ausgefuehrtWert(model, jetzt, wort)],
    ["pakete", pakete.map((id) => `#${id}`).join(", ")],
  ];
  const zeilen = stufe === "push"
    ? [...kopf, ...stand, ...weitere, ausgang, ...schluss]
    : [...kopf, ["version", versionWert(e)], ...stand, ausgang, ["quelle", gefuellt(pr) ? einzeilig(pr) : wort("nichtErfasst")], ...schluss];
  return meldungText(stufe === "push" ? "uebertragung" : "veroeffentlichung", zeilen, sprache);
}

/**
 * Traegt die Karte diese Meldung schon (E14)? Mit Versuchsdatei zaehlt die Zeile `Versuch:`; ohne
 * sie, also bei der Wiederholung eines abgeschlossenen `end`, gleicher Stand mit gleichem Ausgang.
 * Der Nachtrag nennt weder Basis noch Ausgang, ihn bestimmt ohne Versuch allein der Commit.
 * `kommentare` sind nur die des Kits (Issue #3944): Eine fremde Meldung kann ihr Verfasser wieder loeschen.
 */
function schonGemeldet(kommentare, { sache, versuchId, sha, basis, ausgangWort }) {
  return kommentare.some(({ body }) => {
    const gleich = (marker, wert) => wert === undefined || markerWerte(body, marker).map((w) => w.trim()).includes(wert);
    if (markerWerte(body, sache).length === 0) return false;
    if (versuchId) return gleich("versuch", versuchId);
    return gleich("commit", sha) && gleich("basis", basis) && gleich("ausgang", ausgangWort);
  });
}

async function kartenMelden({ tracker, pakete, kommentar, sache, versuchId, sha, basis, ausgangWort, schluesselZusatz = "" }) {
  const gemeldet = [];
  const nichtGemeldet = [];
  for (const karte of pakete) {
    try {
      const kommentare = nurVomKit(await tracker.kommentareStreng(karte)); // eslint-disable-line no-await-in-loop -- NOSONAR S9382: Karte fuer Karte, jede mit eigenem Ausgang (E8)
      if (!schonGemeldet(kommentare, { sache, versuchId, sha, basis, ausgangWort })) {
        await tracker.commentIssue(karte, kommentar, versuchId ? `${versuchId}${schluesselZusatz}-${karte}` : undefined); // eslint-disable-line no-await-in-loop -- NOSONAR S9382: siehe oben
      }
      gemeldet.push(karte);
    } catch {
      nichtGemeldet.push(karte);
    }
  }
  return { gemeldet, nichtGemeldet };
}

function vermerkeLesen(wurzel) {
  const daten = jsonLesen(join(wurzel, ...AUSSTEHEND_DATEI));
  return Array.isArray(daten) ? daten.filter((v) => typeof v?.commit === "string" && Array.isArray(v.pakete)) : [];
}

function vermerkeSchreiben(wurzel, vermerke) {
  const pfad = join(wurzel, ...AUSSTEHEND_DATEI);
  if (vermerke.length === 0) {
    rmSync(pfad, { force: true });
    return;
  }
  mkdirSync(join(wurzel, AUSSTEHEND_DATEI[0]), { recursive: true });
  writeFileSync(pfad, `${JSON.stringify(vermerke, null, 2)}\n`, "utf-8");
}

/** Haelt einen Stand mit `ausstehend` fest; die Wiederholung eines `end` vermerkt ihn nicht erneut (E14). */
function ausstehendVermerken({ wurzel, versuch, sha, pakete, jetzt }) {
  const vermerke = vermerkeLesen(wurzel);
  const versuchId = versuch?.versuch ?? null;
  if (pakete.length === 0 || vermerke.some((v) => v.commit === sha && (versuchId === null || v.versuch === versuchId))) return;
  vermerkeSchreiben(wurzel, [...vermerke, { versuch: versuchId, commit: sha, pakete, zeitpunkt: jetzt }]);
}

/** Die Werte von `Build-Dienst:` und `Quelle:` des Nachtrags, oder null, solange nichts vorliegt (E5). */
async function nachtragWerte({ vermerk, host, config, wort }) {
  // Ein unlesbarer Zeitpunkt zaehlt als abgelaufen, sonst bliebe der Vermerk fuer immer stehen.
  const alter = Date.now() - Date.parse(vermerk.zeitpunkt);
  if (Number.isNaN(alter) || alter > NACHTRAG_GRENZE_MS) return { build: wort("nichtErfasst"), quelle: wort("nichtErfasst") };
  const ci = await ciAbfragen({ host, sha: vermerk.commit, config });
  if (!BUILD_LIEGT_VOR.has(ci?.status)) return null;
  return { build: `${wort(ci.status)}, ${new Date().toISOString()}`, quelle: ci.adresse ?? wort("nichtErfasst") };
}

/**
 * Traegt die vermerkten Staende an ihren Paketen nach (V3, E5). Gibt die Karten zurueck, an denen
 * das scheiterte; sie bleiben vermerkt, und der Rest des Vermerks ist erledigt.
 */
async function buildNachtragen({ tracker, host, config, wurzel }) {
  const sprache = projektSprache(config);
  const wort = (sache) => meldungWort(sache, sprache);
  const offen = [];
  const nichtGemeldet = new Set();
  for (const vermerk of vermerkeLesen(wurzel)) {
    const werte = await nachtragWerte({ vermerk, host, config, wort }); // eslint-disable-line no-await-in-loop -- NOSONAR S9382: Stand fuer Stand, jeder mit eigenem Ausgang (E8)
    if (werte === null) {
      offen.push(vermerk);
      continue;
    }
    const kommentar = meldungText("buildNachgetragen", [["versuch", vermerk.versuch ?? wort("nichtErfasst")], ["commit", vermerk.commit], ["buildDienst", werte.build], ["quelle", werte.quelle]], sprache);
    const ergebnis = await kartenMelden({ tracker, pakete: vermerk.pakete, kommentar, sache: "buildNachgetragen", versuchId: vermerk.versuch, sha: vermerk.commit, schluesselZusatz: "-nachtrag" }); // eslint-disable-line no-await-in-loop -- NOSONAR S9382: siehe oben
    if (ergebnis.nichtGemeldet.length > 0) offen.push({ ...vermerk, pakete: ergebnis.nichtGemeldet });
    for (const karte of ergebnis.nichtGemeldet) nichtGemeldet.add(karte);
  }
  vermerkeSchreiben(wurzel, offen);
  return [...nichtGemeldet];
}

/**
 * Die Freigabe aus `code delivery begin` (Issue #2843, Plan #2837 E3): `{ versuch, stage,
 * freigegebenVon, zeitpunkt }` aus der Versuchsdatei in `wurzel`, oder `null`, wenn sie fehlt,
 * unlesbar ist oder keine gueltige Kennung und Stufe traegt. `code-review-run` rechnet aus
 * `zeitpunkt` die Frist des Code-Reviews in `push main`.
 */
export function versuchLesen(wurzel = process.cwd()) {
  const gelesen = jsonLesen(join(wurzel, ...VERSUCH_DATEI));
  return typeof gelesen?.versuch === "string" && STUFEN.includes(gelesen.stage) ? gelesen : null;
}

/** `code delivery begin`: Kennung, Stufe, Name und Zeitpunkt der Freigabe (E3, E4), danach der Nachtrag (E5). */
export async function deliveryBegin({ stage, tracker, host, config, wurzel = process.cwd() }) {
  if (!STUFEN.includes(stage)) throw new BoardError(t("stufeUnbekannt", { wert: stage, erwartet: STUFEN.join(", ") }));
  const name = gitIm(wurzel, ["config", "user.name"]);
  const zeitpunkt = new Date().toISOString();
  const versuch = {
    versuch: `${zeitpunkt}-${stage}`,
    stage,
    freigegebenVon: name.status === 0 ? name.stdout.trim() || null : null,
    zeitpunkt,
  };
  mkdirSync(join(wurzel, VERSUCH_DATEI[0]), { recursive: true });
  writeFileSync(join(wurzel, ...VERSUCH_DATEI), `${JSON.stringify(versuch, null, 2)}\n`, "utf-8");
  const nichtGemeldet = await buildNachtragen({ tracker, host, config, wurzel });
  return { ok: true, ...versuch, nichtGemeldet };
}

/**
 * `code delivery end`: der Kommentar V2 oder V4 an jedes Paket zwischen `base` und `commit`. Die
 * Stufe kommt aus der Versuchsdatei, ohne sie aus dem Ausgang (E4: die Freigabe steht dann als
 * `nicht erfasst` da). Ausgabe `{ ok, versuch, pakete, gemeldet, nichtGemeldet }`.
 */
export async function deliveryEnd({ commit, base, way, outcome, model, buildResult, inPath, pr, tracker, host, config, wurzel = process.cwd() }) {
  eingabenPruefen({ way, outcome, buildResult });
  const versuchsPfad = join(wurzel, ...VERSUCH_DATEI);
  const versuch = versuchLesen(wurzel);
  const { stufe: ausgangStufe, wort: ausgangSache } = AUSGAENGE[outcome];
  const stufe = versuch?.stage ?? ausgangStufe;
  if (ausgangStufe !== stufe) throw new BoardError(t("ausgangPasstNicht", { wert: outcome, stufe }));

  const sha = kennung(wurzel, commit);
  const basis = kennung(wurzel, base);
  const pakete = paketeZwischen(wurzel, basis, sha);

  const sprache = projektSprache(config);
  const wort = (sache) => meldungWort(sache, sprache);
  const ausgangWort = wort(ausgangSache);
  const eingang = { versuch, sha, basis, pakete, way, model, buildResult, inPath, pr, host, config, wurzel, sprache, wort, jetzt: new Date().toISOString() };
  const weitere = stufe === "push" ? await uebertragungWerte(eingang) : [];
  const kommentar = kommentarBauen({ e: eingang, stufe, ausgangWort, weitere });

  const sache = stufe === "push" ? "uebertragung" : "veroeffentlichung";
  const ergebnis = await kartenMelden({ tracker, pakete, kommentar, sache, versuchId: versuch?.versuch ?? null, sha, basis, ausgangWort });
  if (weitere.some(([zeile, wert]) => zeile === "buildDienst" && wert === wort("ausstehend"))) ausstehendVermerken(eingang);
  rmSync(versuchsPfad, { force: true });
  return { ok: true, versuch: versuch?.versuch ?? null, pakete, ...ergebnis };
}
