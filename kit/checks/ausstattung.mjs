// SPDX-License-Identifier: MIT
/**
 * checks/ausstattung.mjs — die feste Liste der Programme, deren Fehlen ein Test als fehlende
 * Ausstattung meldet (Issue #3132, Plan #3123, E8; Fachplan #3091, Kriterium 2).
 *
 * Ein Test, der ein Programm braucht, prueft es mit `test/helpers/ausstattung.mjs` vor seinem Lauf
 * und scheitert ohne es mit der festen Zeile `Fehlende Ausstattung: <Programm>`. Er wird nicht
 * uebersprungen: Der Pruefstand ist dann nicht gruen, nennt das aber als fehlende Ausstattung und
 * nicht als Fehler am Stand.
 *
 * Erkannt wird die Zeile nur mit einem Namen aus `AUSSTATTUNG` (wie die festen Kennungen des
 * Einrichtungsfehlers, Issue #3080, fremder-text-steuert): Die Ausgabe eines Tests bestimmt, wer
 * einen Test beitraegt, und mit freiem Text koennte sie einen echten Fehler von der Reparaturkarte
 * zum Handgriff umleiten. Aus der Ausgabe kommt deshalb nie mehr als ein Name dieser Liste.
 *
 * Die Vorpruefung (Issue #3160): `node kit/checks/ausstattung.mjs --check` sucht jedes Programm der Liste
 * im PATH, ohne eines auszufuehren, und nennt je fehlendem die feste Zeile `Fehlende Ausstattung:
 * <Programm>` (Exit 1); fehlt nichts, Exit 0 ohne Ausgabe. Der Build-Dienst des Kits faehrt sie als
 * Schritt `VORPRUEFUNG_SCHRITT` im Job `kurzweg`, bevor etwas Zeit kostet.
 *
 * QUELLE DER WAHRHEIT: Diese Datei wird im Kit-Repo (claude-workflow-kit) gepflegt.
 * Aenderungen ausschliesslich hier vornehmen, danach `node tools/sync-blobs.mjs`.
 */

import { existsSync, realpathSync, statSync } from "node:fs";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Die Programme, die Tests des Kits ausser node und git heute brauchen: `gh` und `glab`
 * (test/cli-grammar.test.mjs), `npm` (test/night-paket-install.test.mjs), `rm`
 * (test/arbeitskopie-abbau-zeitgrenze.test.mjs) und `sh` (test/ablauf-night-guards.test.mjs).
 */
export const AUSSTATTUNG = Object.freeze(["gh", "glab", "npm", "rm", "sh"]);

/** Der feste Anfang der Zeile, die der Helfer als Fehlermeldung des Tests wirft. */
export const AUSSTATTUNG_PRAEFIX = "Fehlende Ausstattung: ";

/**
 * Der Name des Schritts der Vorpruefung im Build-Dienst des Kits (`.github/workflows/blob-sync-check.yml`,
 * Job `kurzweg`). Die Pruefung je Karte liest die Zeile `Fehlende Ausstattung: <Programm>` nur aus einem
 * Schritt dieses Namens (Issue #3160, fremder-text-steuert): Den Namen setzt der Workflow, kein Test.
 */
export const VORPRUEFUNG_SCHRITT = "Ausstattung prüfen";

/** Ob `programm` ein Name der festen Liste ist. */
export const istAusstattung = (programm) => AUSSTATTUNG.includes(programm);

/** Die feste Zeile zu `programm`; ein Name ausserhalb der Liste wird abgewiesen. */
export function ausstattungZeile(programm) {
  if (!istAusstattung(programm)) {
    throw new Error(`Programm ausserhalb der festen Liste in kit/checks/ausstattung.mjs: ${JSON.stringify(programm)}`);
  }
  return `${AUSSTATTUNG_PRAEFIX}${programm}`;
}

// Die Meldung eines gescheiterten Tests im Block `✖ failing tests:` des Spec-Reporters: die feste
// Zeile allein, wahlweise mit dem `Error: `, das der Reporter vor die Meldung setzt.
const MELDUNG = /^(?:Error: )?Fehlende Ausstattung: (\S+)$/;

/** Der Name aus der festen Zeile `zeile`, wenn er in der Liste steht, sonst `null`. */
export function programmDerZeile(zeile) {
  const treffer = MELDUNG.exec(String(zeile ?? "").trim());
  return treffer && istAusstattung(treffer[1]) ? treffer[1] : null;
}

// Der Ort eines fehlgeschlagenen Tests im Block `✖ failing tests:` (wie `TESTORT` in kit/checks.mjs)
// und die Testdatei darin ab `test/` (wie `TESTDATEI` dort).
const TESTORT = /^\s*test at (\S+?):\d+:\d+\s*$/;
const TESTDATEI = /(?:^|[\s(/'"`])(test\/[^\s:'"`()]+)/;
// Die Kopfzeile eines gescheiterten Tests im Block: `✖ <Name> (<Dauer>)`.
const TESTKOPF = /^\s*✖ /;

/**
 * Die gescheiterten Tests im Block `✖ failing tests:` von `zeilen`: je Test `{ testdatei, meldung }`,
 * `meldung` die erste Zeile nach der Kopfzeile des Tests. Ohne Block oder ohne Ort leer.
 */
function gescheiterteTests(zeilen) {
  const kopf = zeilen.findIndex((z) => z.trim() === "✖ failing tests:");
  if (kopf < 0) return [];
  const tests = [];
  let datei = null;
  let wartet = false;
  for (const zeile of zeilen.slice(kopf + 1)) {
    const ort = TESTORT.exec(zeile);
    if (ort) {
      datei = TESTDATEI.exec(ort[1])?.[1] ?? null;
      wartet = false;
    } else if (TESTKOPF.test(zeile)) {
      wartet = datei !== null;
    } else if (wartet) {
      tests.push({ testdatei: datei, meldung: zeile });
      wartet = false;
    }
  }
  return tests;
}

/**
 * Die Testdateien einer Ausgabe, die nur an fehlender Ausstattung gescheitert sind (Plan #3123, E8):
 * `[{ testdatei, programm }]` in der Reihenfolge der Ausgabe. Gewertet wird je Testdatei: Sie zaehlt
 * nur, wenn jeder ihrer gescheiterten Tests die feste Zeile mit einem Namen aus der Liste traegt;
 * scheitert daneben ein Test derselben Datei anders, bleibt sie ein gewoehnlicher roter Test. Bei
 * mehreren Programmen einer Datei zaehlt das erste.
 */
export function ausstattungJeTestdatei(zeilen) {
  const jeDatei = new Map();
  for (const { testdatei, meldung } of gescheiterteTests([...(zeilen ?? [])].map(String))) {
    const programm = programmDerZeile(meldung);
    const bisher = jeDatei.get(testdatei);
    if (bisher === null) continue;
    jeDatei.set(testdatei, programm === null ? null : bisher ?? programm);
  }
  return [...jeDatei].filter(([, programm]) => programm !== null).map(([testdatei, programm]) => ({ testdatei, programm }));
}

/** Ob `programm` in einem Ordner von `PATH` aus `env` als Datei liegt (unter Windows mit einer Endung aus `PATHEXT`). */
export function imPfad(programm, env = process.env) {
  const ordner = String(env.PATH ?? env.Path ?? "").split(delimiter).filter(Boolean);
  const endungen = process.platform === "win32" ? ["", ...String(env.PATHEXT ?? ".EXE;.CMD;.BAT").split(";")] : [""];
  return ordner.some((o) => endungen.some((e) => {
    const pfad = join(o, `${programm}${e}`);
    return existsSync(pfad) && statSync(pfad).isFile();
  }));
}

/**
 * Die Programme der Liste, die im `PATH` aus `env` fehlen, in der Reihenfolge der Liste (Issue #3160).
 * Gesucht wird nur nach der Datei; kein Programm wird ausgefuehrt.
 */
export function fehlendeAusstattung({ env = process.env } = {}) {
  return AUSSTATTUNG.filter((programm) => !imPfad(programm, env));
}

/** Die Vorpruefung ueber die Kommandozeile: je fehlendem Programm die feste Zeile, dann Exit 1; sonst Exit 0. */
function vorpruefung(argv) {
  if (argv.length !== 1 || argv[0] !== "--check") {
    process.stderr.write("Aufruf: node kit/checks/ausstattung.mjs --check\n");
    return 2;
  }
  const fehlend = fehlendeAusstattung();
  for (const programm of fehlend) process.stdout.write(`${ausstattungZeile(programm)}\n`);
  return fehlend.length > 0 ? 1 : 0;
}

// Direkt gestartet: die Vorpruefung. realpath auf beiden Seiten, weil macOS /var -> /private/var
// aufloest (wie in kit/findings.mjs).
let alsKommando = false;
if (process.argv[1]) {
  try {
    alsKommando = realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch { /* argv[1] nicht aufloesbar -> kein Start als Kommando */ }
}
if (alsKommando) process.exitCode = vorpruefung(process.argv.slice(2));
