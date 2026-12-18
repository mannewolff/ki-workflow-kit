// SPDX-License-Identifier: MIT
/**
 * checks/pruefmaschine.mjs — die Hauptversion von Node je Pruefmaschine des Build-Diensts und ihr
 * Abgleich mit diesem Rechner (Issue #3137, Plan #3123, E11, E12, E20; Fachplan #3091, Kriterium 8).
 *
 * Die Quelle sind die Workflow-Dateien unter `.github/workflows/` und keine eigene Einstellung
 * (E11): Eine zweite Quelle koennte von der ersten abweichen, und genau diese Abweichung ist der
 * Anlass. Gelesen wird jede Angabe `node-version` eines Jobs, der `checks.mjs` aufruft. Ein Aufruf
 * ist allein, was ein Schritt ausfuehrt: der Wert von `run:`, einzeilig, als Block oder in der
 * Kurzform mit Klammern. `name:`, `env:` und andere Metadaten zaehlen nicht (Issue #3170), eine
 * Kommentarzeile auch nicht. `run` zaehlt nur als Schluessel eines Listenpunkts unter `steps:` des
 * Jobs, nicht unter `env:`, `with:`, `defaults:` oder einem anderen Schluessel (Issue #3216). Einen
 * Schritt beginnt nur ein Listenstrich auf der Einrueckung der Schrittliste, und die Zeilen eines
 * mehrzeiligen Textwerts (`name: |`) sind Text, auch wenn sie mit `- ` beginnen (Issue #3235).
 * Steht dort ein Ausdruck statt einer Zahl oder fehlt die Angabe, ist die Version dieser Pruefmaschine nicht zu ermitteln; ohne Workflow-Datei, ohne Job
 * mit `checks.mjs` oder bei einem anderen Code-Host als GitHub die aller.
 *
 * Gelesen wird zeilenweise und ohne YAML-Bibliothek: Das Kit hat keine Abhaengigkeiten, und gesucht
 * sind nur die Schluessel unter `jobs:` und eine Angabe je Zeile. Was sich so nicht lesen laesst,
 * faellt unter „nicht zu ermitteln“ und haelt nichts auf (PO-Antwort 9).
 *
 * Ausgeschaltet (`nodeAbgleich` nicht `true`, Vorgabe aus, E20) liest `nodeAbgleich` keine Datei.
 *
 * QUELLE DER WAHRHEIT: Diese Datei wird im Kit-Repo (claude-workflow-kit) gepflegt.
 * Aenderungen ausschliesslich hier vornehmen, danach `node tools/sync-blobs.mjs`.
 */

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { TEXTE } from "../texte/checks-pruefmaschine.mjs";

// Die Texttabelle liegt im Teil texte/ (Issue #1524); exportiert bleibt sie unter ihrem Namen.
export { TEXTE };

// Der Texthelfer aus dem Board-Teil namen (Plan #1420 E13), abgefangen: Fehlt
// board/namen.mjs neben dem Kit, bleiben die Texte deutsch.
const namen = await import(new URL("../board/namen.mjs", import.meta.url).href).catch(() => null);

/** Der Text zu `schluessel` aus `TEXTE` in der Sprache des Prozesses; ohne Register deutsch. */
export function t(schluessel, werte = {}) {
  if (namen) return namen.text(TEXTE, schluessel, werte);
  return TEXTE.de[schluessel].replaceAll(/\{([A-Za-z_]\w*)\}/g, (_, name) => String(werte[name]));
}

const ORDNER = ".github/workflows";
const AUFRUF = /\bchecks\.mjs\b/;
// Der Schluessel `run` am Anfang einer Zeile, auch hinter dem Listenstrich eines Schritts (Issue #3170).
const RUN = /^(\s*(?:-\s+)?)run:(.*)$/;
// `run` in der Kurzform eines Schritts: `- { name: x, run: y }`.
const RUN_KURZ = /^\s*(?:-\s+)?\{(?:.*,)?\s*run:([^,}]*)/;
// Der Schluessel `steps` mit seiner Liste darunter.
const STEPS = /^\s*steps:\s*$/;
// Der Listenstrich eines Schritts samt Leerraum dahinter; der Rest der Zeile ist ein Schluessel des Schritts.
const STRICH = /^(\s*-)(\s+|$)/;
// Die Einleitung eines Blocks: `|`, `>`, mit `+`, `-` oder Einrueckungsziffer.
const BLOCK = /^[|>][+-]?\d*$/;
const ANGABE = /(?:^|[\s{,])node-version:(.*)$/;
const SCHLUESSEL = /^(\s*)(?:"([^"]+)"|'([^']+)'|([\w.-]+))\s*:/;
const HAUPTVERSION = /^v?(\d+)(?:\.(?:\d+|x)){0,2}$/;

/** Die Hauptversion von Node auf diesem Rechner. */
export const lokaleHauptversion = () => process.versions.node.split(".")[0];

/** Die Einrueckung einer Zeile in Leerzeichen. */
const einrueckung = (zeile) => zeile.length - zeile.trimStart().length;

/** Eine Zeile ohne Bedeutung: leer oder ganz Kommentar. */
const leer = (zeile) => zeile.trim() === "" || zeile.trimStart().startsWith("#");

/** Eine Zeile ohne Kommentar am Ende: ab dem ersten `#` nach Leerraum. */
function ohneKommentar(zeile) {
  const stelle = zeile.search(/\s#/);
  return stelle === -1 ? zeile : zeile.slice(0, stelle);
}

/** Der Wert ohne Kommentar am Zeilenende und ohne Anfuehrungszeichen. */
function wertVon(roh) {
  const wert = ohneKommentar(roh).trim();
  const zeichen = wert[0];
  if ((zeichen === '"' || zeichen === "'") && wert.length > 1 && wert.endsWith(zeichen)) return wert.slice(1, -1).trim();
  return wert;
}

/** Der Wert eines Listenpunkts (`- 24`), sonst `null`. */
function listenpunkt(zeile) {
  const rest = zeile.trimStart();
  return rest.startsWith("-") ? wertVon(rest.slice(1)) : null;
}

/** Text in fester Reihenfolge, unabhaengig von der Sprache des Rechners (wie `vergleicheText` in kit/checks.mjs). */
function vergleicheText(a, b) {
  if (a < b) return -1;
  return a > b ? 1 : 0;
}

/** Die Werte einer Angabe: einer, eine Liste in eckigen Klammern oder die Listenpunkte darunter. */
function angabeWerte(zeilen, i, wert) {
  if (wert.startsWith("[") && wert.endsWith("]")) {
    return wert.slice(1, -1).split(",").map((w) => wertVon(w)).filter((w) => w !== "");
  }
  if (wert !== "") return [wert];
  const tiefe = einrueckung(zeilen[i]);
  const werte = [];
  for (let j = i + 1; j < zeilen.length && (leer(zeilen[j]) || einrueckung(zeilen[j]) > tiefe); j++) {
    const punkt = leer(zeilen[j]) ? null : listenpunkt(zeilen[j]);
    if (punkt) werte.push(punkt);
  }
  return werte;
}

/** Die Jobs einer Workflow-Datei: je Job `{ job, ruftChecks, werte }`. */
export function jobsLesen(text) {
  const zeilen = text.split(/\r?\n/);
  const start = zeilen.findIndex((z) => /^jobs:\s*(#.*)?$/.test(z));
  if (start === -1) return [];
  const jobs = [];
  let tiefe = null;
  let job = null;
  let lage = neueLage();
  for (let i = start + 1; i < zeilen.length; i++) {
    const zeile = zeilen[i];
    if (leer(zeile)) continue;
    const einger = einrueckung(zeile);
    if (einger === 0) break;
    tiefe ??= einger;
    const kopf = einger === tiefe ? SCHLUESSEL.exec(zeile) : null;
    if (kopf) {
      job = { job: kopf[2] ?? kopf[3] ?? kopf[4], ruftChecks: false, werte: [] };
      jobs.push(job);
      lage = neueLage();
      continue;
    }
    if (job !== null) jobZeileLesen(job, zeilen, i, lage);
  }
  return jobs;
}

/**
 * Der Lesezustand im Rumpf eines Jobs (Issue #3216): `rumpf` ist die Spalte seiner Schluessel,
 * `steps` die Spalte von `steps:`, solange dessen Liste laeuft, `strich` die Spalte ihrer
 * Listenstriche (Issue #3235), `punkt` die Spalte der Schluessel des laufenden Schritts (`-1` nach
 * einem Listenstrich allein in der Zeile), `block` die Spalte des Schluessels `run`, solange sein
 * Block laeuft, und `text` die Spalte eines anderen Schluessels, solange sein mehrzeiliger
 * Textwert laeuft (Issue #3235).
 */
const neueLage = () => ({ block: null, text: null, rumpf: null, steps: null, strich: null, punkt: null });

/**
 * Die Spalte des Schluessels, wenn die Zeile einen mehrzeiligen Textwert einleitet (`name: |`,
 * auch hinter dem Listenstrich eines Schritts), sonst `null` (Issue #3235).
 */
function textblockSpalte(zeile) {
  const strich = STRICH.exec(zeile);
  const ohneStrich = strich ? " ".repeat(strich[0].length) + zeile.slice(strich[0].length) : zeile;
  const kopf = SCHLUESSEL.exec(ohneStrich);
  return kopf && BLOCK.test(ohneStrich.slice(kopf[0].length).trim()) ? kopf[1].length : null;
}

/**
 * Fuehrt `lage.steps` nach der Zeile nach: Eine Zeile links der Schrittliste oder ohne Strich auf
 * ihrer Hoehe beendet sie, `steps:` auf der Spalte des Rumpfs beginnt sie. Ob die Liste laeuft.
 */
function schrittlisteLaeuft(zeile, einger, strich, lage) {
  if (lage.steps !== null && (einger < lage.steps || (einger === lage.steps && !strich))) {
    lage.steps = null;
    lage.strich = null;
    lage.punkt = null;
  }
  if (lage.steps !== null) return true;
  if (einger === lage.rumpf && STEPS.test(zeile)) lage.steps = einger;
  return false;
}

/**
 * Ob die Zeile ein Schluessel eines Schritts unter `steps:` ist, und der Teil ab diesem Schluessel;
 * sonst `null`. Fuehrt nebenbei `lage.steps`, `lage.strich` und `lage.punkt` nach der Einrueckung nach.
 */
function schrittSchluessel(zeile, lage) {
  const einger = einrueckung(zeile);
  lage.rumpf ??= einger;
  const strich = STRICH.exec(zeile);
  if (!schrittlisteLaeuft(zeile, einger, strich, lage)) return null;
  if (strich) {
    // Einen Schritt beginnt nur ein Strich auf der Spalte der Schrittliste; ein tieferer gehoert zu
    // einer Liste unter einem Schluessel des Schritts (Issue #3235).
    lage.strich ??= einger;
    if (einger !== lage.strich) return null;
    const rest = zeile.slice(strich[0].length);
    lage.punkt = rest === "" ? -1 : strich[0].length;
    return rest === "" ? null : " ".repeat(strich[0].length) + rest;
  }
  if (lage.punkt === -1) lage.punkt = einger;
  return einger === lage.punkt ? zeile : null;
}

/**
 * Was die Zeile ausfuehrt (Issue #3170): der Wert von `run:`, die Zeile eines Blocks unter `run:`
 * oder der Wert von `run` in der Kurzform; sonst leer. `lage.block` ist die Spalte des Schluessels
 * `run`, solange sein Block laeuft: Tiefer eingerueckte Zeilen gehoeren dazu, die erste andere
 * beendet ihn. Ausserhalb eines Blocks zaehlt `run` nur als Schluessel eines Schritts (Issue #3216).
 * Die Zeilen eines anderen mehrzeiligen Textwerts sind Text: Sie fuehren nichts aus und beginnen
 * keinen Schritt (Issue #3235).
 */
function ausgefuehrt(zeile, lage) {
  if (lage.block !== null) {
    if (einrueckung(zeile) > lage.block) return zeile;
    lage.block = null;
  }
  if (lage.text !== null) {
    if (einrueckung(zeile) > lage.text) return "";
    lage.text = null;
  }
  const schluessel = schrittSchluessel(zeile, lage);
  const run = schluessel === null ? null : RUN.exec(schluessel);
  if (!run) {
    lage.text = textblockSpalte(zeile);
    return schluessel === null ? "" : (RUN_KURZ.exec(schluessel)?.[1] ?? "");
  }
  const wert = run[2].trim();
  if (wert !== "" && !BLOCK.test(wert)) return wert;
  lage.block = run[1].length;
  return "";
}

/** Eine Zeile im Rumpf eines Jobs: der Aufruf von `checks.mjs` in einem Schritt und die Angabe `node-version`. */
function jobZeileLesen(job, zeilen, i, lage) {
  const zeile = ohneKommentar(zeilen[i]);
  if (AUFRUF.test(ausgefuehrt(zeile, lage))) job.ruftChecks = true;
  const angabe = ANGABE.exec(zeile);
  if (angabe) job.werte.push(...angabeWerte(zeilen, i, wertVon(angabe[1])));
}

/** Je Hauptversion eines Jobs eine Pruefmaschine; ohne Zahl eine mit Grund. */
function maschinenDesJobs(datei, { job, werte }) {
  if (werte.length === 0) return [{ datei, job, node: null, grund: t("grundKeineAngabe", { datei, job }) }];
  const ohneZahl = werte.find((w) => !HAUPTVERSION.test(w));
  if (ohneZahl !== undefined) return [{ datei, job, node: null, grund: t("grundAusdruck", { datei, job, wert: ohneZahl }) }];
  const versionen = [...new Set(werte.map((w) => HAUPTVERSION.exec(w)[1]))];
  return versionen.map((node) => ({ datei, job, node }));
}

/**
 * Die Pruefmaschinen des Build-Diensts unter `root`: `{ maschinen, grund }`. `maschinen` traegt je
 * Job mit `checks.mjs` und Hauptversion `{ datei, job, node }`, ohne ermittelbare Zahl dazu `grund`
 * und `node: null`. `grund` ist gesetzt, wenn es keine Pruefmaschine zu lesen gibt. `lesen` und
 * `auflisten` dienen der Pruefbarkeit.
 */
export function pruefmaschinenLesen(root, { codeHost = "github", lesen = (p) => readFileSync(p, "utf-8"), auflisten = readdirSync } = {}) {
  if ((codeHost ?? "github") !== "github") return { maschinen: [], grund: t("grundCodeHost", { codeHost }) };
  let namen;
  try {
    namen = auflisten(join(root, ORDNER)).filter((n) => /\.ya?ml$/.test(n)).sort(vergleicheText);
  } catch {
    namen = [];
  }
  if (namen.length === 0) return { maschinen: [], grund: t("grundKeinBuildDienst") };
  const maschinen = [];
  for (const name of namen) {
    const datei = `${ORDNER}/${name}`;
    let text;
    try {
      text = lesen(join(root, ORDNER, name));
    } catch (err) {
      maschinen.push({ datei, job: null, node: null, grund: t("grundUnlesbar", { datei, fehler: err.message }) });
      continue;
    }
    for (const job of jobsLesen(text).filter((j) => j.ruftChecks)) maschinen.push(...maschinenDesJobs(datei, job));
  }
  if (maschinen.length === 0) return { maschinen, grund: t("grundKeinJob") };
  return { maschinen, grund: null };
}

/**
 * Der Abgleich bei eingeschaltetem `nodeAbgleich`, sonst `null` ohne eine gelesene Datei:
 * `{ lokal, maschinen, abweichend, nichtErmittelt, rot }`. `abweichend` sind die Pruefmaschinen
 * mit anderer Hauptversion, `nichtErmittelt` die Gruende, warum eine Version nicht zu ermitteln
 * ist. Rot ist der Abgleich allein bei einer Abweichung (PO-Antwort 9).
 */
export function nodeAbgleich(config, { root, lokal = lokaleHauptversion(), lesen, auflisten } = {}) {
  if (config?.nodeAbgleich !== true) return null;
  const { maschinen, grund } = pruefmaschinenLesen(root, { codeHost: config.codeHost, lesen, auflisten });
  const abweichend = maschinen.filter((m) => m.node !== null && m.node !== lokal).map(({ datei, job, node }) => ({ datei, job, node }));
  const nichtErmittelt = grund === null ? maschinen.filter((m) => m.node === null).map((m) => m.grund) : [grund];
  return { lokal, maschinen, abweichend, nichtErmittelt, rot: abweichend.length > 0 };
}

/** Die Abweichungen als Text, je Hauptversion der Pruefmaschine einmal mit ihren Jobs. */
function abweichungenText(abweichend) {
  const je = new Map();
  for (const m of abweichend) je.set(m.node, [...(je.get(m.node) ?? []), t("maschine", m)]);
  return [...je].map(([node, maschinen]) => t("abweichung", { node, maschinen: maschinen.join("; ") })).join(", ");
}

/** Die Werte der Texte einer Abweichung: lokal, die Abweichungen, die Zielversion und die Liste der fernen. */
export function werteDerAbweichung(abgleich) {
  const fern = [...new Set(abgleich.abweichend.map((m) => m.node))];
  return { lokal: abgleich.lokal, abweichungen: abweichungenText(abgleich.abweichend), ziel: fern.join("/"), fern: fern.join(", ") };
}

/** Die Zeilen beim Abschluss einer Karte: die Abweichung und je nicht ermittelbarer Version eine. */
export function abgleichZeilen(abgleich) {
  if (!abgleich) return [];
  return [
    ...(abgleich.rot ? [t("weichtAb", werteDerAbweichung(abgleich))] : []),
    ...abgleich.nichtErmittelt.map((grund) => t("nichtZuErmitteln", { grund })),
  ];
}

/**
 * Der Vorflug des Runners: `{ halt, zeilen, meldung }`. `halt` ist der Text fuer den Stopp bei einer
 * Abweichung, sonst `null`; `zeilen` gehen ins Protokoll; `meldung` ist der Eintrag der Sammelmeldung.
 */
export function vorflugBefund(abgleich) {
  if (!abgleich) return { halt: null, zeilen: [], meldung: null };
  const zeilen = abgleich.nichtErmittelt.map((grund) => t("vorflugNichtZuErmitteln", { grund }));
  if (!abgleich.rot) return { halt: null, zeilen, meldung: null };
  const werte = werteDerAbweichung(abgleich);
  return {
    halt: t("vorflugWeichtAb", werte),
    zeilen,
    meldung: { regel: "node-abgleich", gegenstand: `node ${abgleich.lokal}`, text: t("meldungPo", werte), wert: `${werte.lokal} -> ${werte.fern}` },
  };
}
