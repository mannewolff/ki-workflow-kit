#!/usr/bin/env node
// SPDX-License-Identifier: MIT
/**
 * claude-workflow-kit Worktree fuer die Release-Skills (Issue #929)
 *
 * `/push-main` und `/merge-production` erzeugen Release-Dateien, fahren ihren Prueflauf und
 * committen — bis v3.3.2 im Haupt-Working-Tree. Dort baut unter Variante B aber auch die
 * Umsetzungsstufe des Runners. Am 2026-09-25 riss das in kanban-kit zweimal
 * dieselbe Kette ab: Beide Seiten committeten korrekt nur ihre eigenen Dateien, danach fand
 * der Runner die Release-Dateien als unkommittierte Reste und stoppte hart. Dazu kam, dass
 * fremde, halbfertige Dateien den Release-Prueflauf verfaelscht haetten.
 *
 * Seither laufen beide Skills in einem eigenen Worktree ausserhalb des Repos, und diese
 * Datei ist ihre Tuer dorthin:
 *
 *   node .claude/kit/worktree.mjs create [--prefix release] [--ref <ref>] [--issue <n>] [--pristine]
 *   node .claude/kit/worktree.mjs remove <pfad>
 *   node .claude/kit/worktree.mjs catch-up-check
 *   node .claude/kit/worktree.mjs return <pfad>
 *   node .claude/kit/worktree.mjs record-preparation <pfad> --result <e> [--open "<Text>"]... [--fetch <f>] [--security <s>]
 *   node .claude/kit/worktree.mjs check-preparation [--discard]
 *   node .claude/kit/worktree.mjs attempt --base <sha> --commit <sha> --result <e> [--reason <text>]
 *   node .claude/kit/worktree.mjs clean-check-branch
 *   node .claude/kit/worktree.mjs fetch
 *   node .claude/kit/worktree.mjs push [--in <pfad>] [--commit <sha>] --to main [--with-human-word]
 *   node .claude/kit/worktree.mjs push [--in <pfad>] [--commit <sha>] --to check-branch|full-check-branch
 *   node .claude/kit/worktree.mjs push --delete check-branch|full-check-branch --lease <sha>
 *   node .claude/kit/worktree.mjs publish-state [--no-fetch]
 *   node .claude/kit/worktree.mjs publish-run --run <id>
 *   node .claude/kit/worktree.mjs code-review-run --commit <sha> [--full | --published-with-yes]
 *   node .claude/kit/worktree.mjs card-check-state [--fetch]
 *   node .claude/kit/worktree.mjs merge-evidence --commit <sha>
 *   node .claude/kit/worktree.mjs in <pfad> -- <kommando> [argumente]
 *
 * KEIN ZWEITER WEG (Entscheidung des Pakets): Angelegt, gespiegelt und abgeraeumt wird mit
 * denselben Funktionen, die die Kette benutzt — `worktreeAnlegen`,
 * `worktreeEntfernen`, `worktreesAufraeumen` und `befundeZurueck` aus dem Community-Teil
 * `board/arbeitskopie.mjs` (Issue #1858, Plan #1853, E3; bis dahin `night/kitstand.mjs`).
 * Diese Datei traegt darum bewusst eine Nachbar-Abhaengigkeit und ist keine fuer sich portable
 * Einzeldatei wie `effort.mjs` oder `findings.mjs` (Muster #440): Zwei Wege, einen Worktree
 * vorzubereiten, laufen beim ersten Unterschied auseinander — und der Spiegel von
 * `.claude/` ist genau der Teil, den ein Skill nicht nebenbei nachbaut. Einen Pfad unter
 * `night/` importiert sie nicht: `push main` und `merge production` laufen ohne den Runner.
 * Die vorbereitete Veroeffentlichung (`record-preparation`, `check-preparation`) gehoert dem
 * Pro-Teil `runner` (Issue #3912, Plan #3905 A5). Ihn und den Teil `card-check` laedt diese Datei
 * nur, wenn die Ausgabe der Installation sie erlaubt: In einem Community-Projekt kann ein altes
 * `night/` liegen geblieben sein. Ohne den Runner hat auch niemand vorbereitet:
 * `check-preparation` meldet keine Vorbereitung, und `record-preparation` haelt nichts fest.
 * `clean-check-branch` dagegen
 * braucht den Runner nicht (Plan #1965, E8, E13): Es liest `.claude/pruefzweig-offen.json`
 * ueber `board/arbeitskopie.mjs` und laeuft in Community und Pro. `night.mjs` seinerseits kennt
 * diese Datei nicht; der Runner bleibt ohne sie vollstaendig.
 *
 * NETZ-SCHRITTE (Issue #2685, Plan #2579, E8, E9): `fetch`, `push` und `clean-check-branch` nimmt
 * die Einrichtung von der Sandbox aus. Sie nehmen kein freies Argument, `push` kennt nur die Ziele
 * `main`, `check-branch` und `full-check-branch`, kein `--force` und loescht nur mit Lease. Liegt im wirksamen
 * Hook-Verzeichnis ein ausfuehrbarer `pre-push` oder `reference-transaction`, weisen sie ab, und der
 * Abruf von `publish-state` nennt ihn als Ursache: Ein Hook des Projekts ist ein fremder Befehl.
 *
 * NACHWEIS (Issue #3661, Plan #3649, E10): `push --to main` uebertraegt nur, wenn fuer den Baum des
 * Commits ein Nachweis gilt (`nachweisErmitteln`), oder mit `--with-human-word` nach dem ausdruecklichen
 * Wort des Menschen. Das haelt einen Fehlgriff auf, keine Absicht: Wer die Dateien schreiben oder den
 * Schalter setzen kann, kommt vorbei. Der harte Schutz bleibt der des Hauptzweigs beim Code-Host.
 *
 * AUSGABE: eine Zeile JSON auf stdout, immer als LETZTE Zeile — der Rueckweg kann ihr einen
 * Hinweis des Runners voranstellen (`befundeZurueck` protokolliert ein gescheitertes
 * Anhaengen, statt daran zu scheitern). Bei einem Fehler steht `{"ok":false,"fehler":…}`
 * und der Exitcode ist 1.
 */

import { spawnSync } from "node:child_process";
import { existsSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, appendFileSync, realpathSync, statSync, rmSync, renameSync, writeFileSync } from "node:fs";
import { join, dirname, resolve, basename, delimiter, isAbsolute, sep } from "node:path";
import { homedir, tmpdir, userInfo } from "node:os";
import { fileURLToPath } from "node:url";

// Die Ableitung der Strenge (Issue #2534), dynamisch und abgefangen: Ohne den Board-Teil gilt eine
// entfallene Sicherheitspruefung nicht als gruen.
const { strengeVorgaben = () => ({}) } =
  await import(new URL("./board/strenge.mjs", import.meta.url).href).catch(() => ({}));

import {
  worktreeAnlegen, worktreeEntfernen, worktreesAufraeumen, befundeZurueck, nachziehenPruefen, ohneVorbereitung,
  configVonPlatte, pruefzweigOffenLesen, PRUEFZWEIG_OFFEN_DATEI, gitIm, gitReste, installiereIn as installiereInArbeitskopie,
} from "./board/arbeitskopie.mjs";
import { versuchLesen } from "./board/auslieferung.mjs";
import { codeReviewFristMs } from "./board/config-arten.mjs";
import { ladeConfigDatei } from "./board/grundlagen.mjs";
import { meldungBauen, prueferFuerBoard, TEXTE as TEXTE_MELDUNG } from "./board/meldung.mjs";
import { UEBERTRAGUNG_PRAEFIX, rechnerErmitteln } from "./board/rechner.mjs";
import { TEXTE } from "./texte/worktree.mjs";

// Kit-Stand, aus dem diese Datei stammt (Issue #170). Bewusst KEINE eigene
// Versionsachse: der Wert ist die Kit-Version aus install.mjs und wird von
// tools/sync-blobs.mjs eingestempelt. Nicht von Hand aendern.
const KIT_VERSION = "6.8.0";

// Die Texttabelle liegt im Teil texte/ (Issue #1524); exportiert bleibt sie unter ihrem Namen.
export { TEXTE };

// Der Texthelfer aus dem Board-Teil namen (Plan #1420 E13), abgefangen wie der Normalisierer:
// Fehlt board/namen.mjs neben worktree.mjs, bleiben die Texte deutsch.
const namen = await import(new URL("./board/namen.mjs", import.meta.url).href).catch(() => null);

/** Der Text zu `schluessel` aus `TEXTE` in der Sprache des Prozesses; ohne Register deutsch. */
function t(schluessel, werte = {}) {
  if (namen) return namen.text(TEXTE, schluessel, werte);
  return TEXTE.de[schluessel].replaceAll(/\{([A-Za-z_]\w*)\}/g, (_, name) => String(werte[name]));
}

/** Die Dateien, die der Rueckweg ANHAENGT (Buchhaltung, nie ersetzen). */
const ANGEHAENGT = ".claude/ausfuehrungen.tsv";
/** Die Datei, die der Rueckweg ERSETZT: Sie bezeugt genau einen Stand. */
const ZUSAMMENFASSUNG = ".claude/checks-summary.json";
/** Das Urteil der Sicherheitspruefung mit seinem Baum, ebenso ersetzt; SYNC: kit/board/sicherheit.mjs schreibt es. */
const SICHERHEIT_NACHWEIS = ".claude/sicherheit-nachweis.json";

const SUPPORT = "poSupportFragen";

/**
 * Die Meldung fuer den PO zu einem Rot oder Abbruch beim Veroeffentlichen (Issue #2300, Plan #2238
 * A3, A9; Fachplan #1821, Kriterium 5): `satz` sagt, dass nichts veroeffentlicht wurde, `aussage`
 * ist genau eine der drei aus board/meldung.mjs. Der Support ist selbst die Handlung, die beiden
 * anderen stehen im Satz; ohne `handlung` ist nichts zu tun. Nennt der Support-Fall eine `handlung`
 * (Issue #2312), steht sie an seiner Stelle: den Weg zum Support bringt sie selbst mit, oder sie
 * ersetzt ihn, wie der Neustart bei angehaltener Reparatur (Issue #2783).
 */
function poMeldung({ satz, aussage, handlung, werte = {}, einzelheiten }) {
  // Ohne `aussage` traegt allein die leere Liste der Handlungen den Satz, dass nichts zu tun ist (Issue #3246).
  const sagt = aussage ? namen.text(TEXTE_MELDUNG, aussage) : null;
  const beiSupport = aussage === SUPPORT;
  return meldungBauen({
    was: beiSupport ? t(satz, werte) : [t(satz, werte), sagt].filter(Boolean).join(" "),
    handlungen: beiSupport && !handlung ? [sagt] : [handlung && t(handlung, werte)].filter(Boolean),
    einzelheiten, ziel: "konsole",
  });
}

/** Ein Fehler, der den Weg zur Veroeffentlichung abbricht: `fehler` bleibt, `meldung` kommt dazu. */
function abbruch(einzelheiten) {
  return Object.assign(new Error(einzelheiten), { meldung: poMeldung({ satz: "poVorbereitung", aussage: SUPPORT, einzelheiten }) });
}

function pfadIn(root, relativ) {
  return join(root, ...relativ.split("/"));
}

/**
 * Die Hauptkopie des Repos — nicht das aktuelle Verzeichnis.
 *
 * `git rev-parse --show-toplevel` taugt hier nicht: In einem Worktree liefert es DEN
 * WORKTREE, und ein `entfernen` von dort aus zielte auf sich selbst. Der erste Eintrag von
 * `git worktree list --porcelain` ist immer die Hauptkopie — damit darf jedes Kommando auch
 * aus dem Worktree heraus gerufen werden, ohne dass der Skill vorher zuruecklaufen muss.
 */
function repoWurzel() {
  const res = spawnSync("git", ["worktree", "list", "--porcelain"], { encoding: "utf-8" });
  if (res.status !== 0) throw new Error(t("keinRepo", { ausgabe: (res.stderr || res.stdout || "").trim() }));
  const erste = res.stdout.split(/\r?\n/).find((z) => z.startsWith("worktree "));
  if (!erste) throw new Error(t("keineHauptkopie", { ausgabe: res.stdout.trim() }));
  return erste.slice("worktree ".length).trim();
}

/**
 * Die frueheren deutschen Namen der Unterkommandos, Optionen und Werte, je Eintrag deutsch ->
 * englisch (Issue #1564, Plan #1548 E5). Seit Version 5 nimmt worktree.mjs nur die englischen
 * an; diese Tabellen dienen allein der Meldung, die einen deutschen Namen abweist und den
 * englischen nennt — zum Ausfuehren werden sie nie benutzt.
 */
const ALTE_BEFEHLE = Object.freeze({
  anlegen: "create",
  entfernen: "remove",
  im: "in",
  "nachziehen-pruefen": "catch-up-check",
  rueckweg: "return",
  "vorbereitung-festhalten": "record-preparation",
  "vorbereitung-pruefen": "check-preparation",
});
const ALTE_OPTIONEN = Object.freeze({
  "--praefix": "--prefix",
  "--ergebnis": "--result",
  "--offen": "--open",
  "--verwerfen": "--discard",
});
const ALTE_WERTE = Object.freeze({ gruen: "green", "gruen-offen": "green-open", rot: "red", fehlgeschlagen: "failed" });

/**
 * Die getippten Werte von --result und --fetch zum internen Schluessel (E5): Getippt wird
 * englisch, festgehalten wird weiter der Wert, den `vorbereitungFesthalten` und der Leser
 * der Vorbereitungsdatei kennen.
 */
const ERGEBNIS_WERTE = Object.freeze({ green: "gruen", "green-open": "gruen-offen", red: "rot" });
const FETCH_WERTE = Object.freeze({ ok: "ok", failed: "fehlgeschlagen" });
/**
 * Die Werte von --result in `attempt` (Issue #2137, Plan #2131, A12): getippt englisch, in
 * `.claude/veroeffentlichungen.tsv` steht der interne Schluessel, den kit/effort.mjs liest.
 */
const ANLAUF_WERTE = Object.freeze({ green: "gruen", red: "rot", aborted: "abgebrochen", pushed: "veroeffentlicht" });
/** Das Register der Anlaeufe; es bleibt in der Hauptkopie (`bleibtInHauptkopie`, Issue #2132). */
const VEROEFFENTLICHUNGEN = ".claude/veroeffentlichungen.tsv";
/**
 * Die Werte von --security (Plan #1988, E8; Issue #1993): getippt wird das `ergebnis` von
 * `issue-review security-result`, wie es ist, und so steht es auch in der Datei.
 */
const SICHERHEIT_WERTE = Object.freeze(["gruen", "kritisch", "ausfall"]);

/** Wirft die Abweisung, wenn `name` ein frueherer deutscher Name aus `tabelle` ist. */
function altnameAbweisen(tabelle, name) {
  if (typeof name === "string" && Object.hasOwn(tabelle, name)) {
    throw new Error(t("altname", { name, englisch: tabelle[name] }));
  }
}

/** Ein Wert hinter einem Flag; `null`, wenn das Flag fehlt. */
function flagWert(cliArgs, name) {
  const i = cliArgs.indexOf(name);
  return i !== -1 && i + 1 < cliArgs.length ? cliArgs[i + 1] : null;
}

/** Der interne Schluessel zum getippten Wert `wert` der Option `option` aus `tabelle`. */
function internerWert(tabelle, option, wert) {
  altnameAbweisen(ALTE_WERTE, wert);
  if (!Object.hasOwn(tabelle, wert)) {
    throw new Error(t("unbekannterWert", { option, wert, werte: Object.keys(tabelle).join(", ") }));
  }
  return tabelle[wert];
}

/** Der Zeitstempel im Ordnernamen — dieselbe Form wie im Protokollnamen des Runners. */
function stempel() {
  return new Date().toISOString().replaceAll(/[:.]/g, "-");
}

/**
 * Stellt die Abhaengigkeiten im Worktree her (Issue #964). Der Schritt liegt seit Issue #2868 in
 * board/arbeitskopie.mjs, damit auch die Paket-Arbeitskopie des Runners ihn faehrt; hier bekommt
 * sein Fehlschlag die Meldung fuer den PO.
 */
async function installiereIn(pfad, repoRoot, configWurzel = repoRoot) {
  try {
    return await installiereInArbeitskopie(pfad, repoRoot, configWurzel);
  } catch (err) {
    throw abbruch(err.message);
  }
}

/**
 * Setzt jede versionierte Datei im Worktree auf `<ref>` zurueck und raeumt, was der Spiegel
 * unversioniert und nicht ignoriert hinzugelegt hat (Issue #2126). Ignoriertes bleibt — die
 * Werkzeuge und die persoenlichen Dateien unter `.claude/`. Scheitert git, baut die Funktion
 * den Worktree ab und wirft: Ein Hotfix-Worktree mit Dateien der Hauptkopie ist genau der
 * Zustand, den sie verhindert.
 */
function aufRefZuruecksetzen(pfad, repoRoot) {
  for (const befehl of [["reset", "-q", "--hard", "HEAD"], ["clean", "-q", "-f", "-d"]]) {
    const res = spawnSync("git", befehl, { cwd: pfad, encoding: "utf-8" });
    if (res.status === 0) continue;
    worktreeEntfernen(pfad, repoRoot);
    throw abbruch(t("unberuehrtRot", { befehl: befehl[0], meldung: (res.stderr || res.stdout || "").trim() }));
  }
}

async function anlegen(repoRoot, cliArgs) {
  const praefix = flagWert(cliArgs, "--prefix") ?? "release";
  const ref = flagWert(cliArgs, "--ref") ?? "HEAD";
  const issueId = flagWert(cliArgs, "--issue");
  // `--pristine` (Issue #2126): Der Worktree traegt genau `<ref>`. Der Spiegel von `.claude/`
  // ueberschriebe sonst die versionierte `workflow.config.json` mit der der Hauptkopie, und deren
  // `installCommand` liefe hier, deren `buildChecks` im Prueflauf — Befehle eines Stands, der
  // weder ausgeliefert noch geprueft ist. Der Hotfix liest darum auch das `installCommand` aus
  // dem Worktree, also aus `<ref>`.
  const unberuehrt = cliArgs.includes("--pristine");
  // Erst abraeumen, dann anlegen: Ein harter Abbruch laesst Ordner und Eintrag liegen, und
  // der naechste Lauf legte sonst einen zweiten Worktree neben einen toten. Geraeumt wird
  // NUR der uebergebene Praefix — `kette` und `pruefung` koennen gerade laufen.
  const aufgeraeumt = worktreesAufraeumen(repoRoot, praefix);
  const pfad = worktreeAnlegen({ repoRoot, issueId, stempel: stempel(), praefix, ref });
  if (unberuehrt) aufRefZuruecksetzen(pfad, repoRoot);
  const installation = await installiereIn(pfad, repoRoot, unberuehrt ? pfad : repoRoot);
  return { ok: true, pfad, ref, praefix, aufgeraeumt, installation, unberuehrt };
}

function entfernen(repoRoot, cliArgs) {
  const pfad = cliArgs.find((a) => !a.startsWith("--"));
  if (!pfad) throw new Error(t("entfernenPfad"));
  worktreeEntfernen(pfad, repoRoot);
  return { ok: true, entfernt: pfad };
}

/**
 * Holt aus dem Worktree, was in der Hauptkopie weiterzaehlt (Issue #929, Aufgabe 4).
 *
 * Drei Dateien, zwei Arten: Die Zusammenfassung des Prueflaufs bezeugt genau einen Stand
 * und wird darum ERSETZT — sie ist der frischere Nachweis. Ausfuehrungsprotokoll und
 * Befunde sind Buchhaltung und werden ANGEHAENGT; der Spiegel traegt sie gar nicht erst in
 * den Worktree, dort stehen also ausschliesslich die Zeilen dieses Laufs. Fuer die Befunde
 * macht das `befundeZurueck` der Kette — samt Schwellenpruefung am Gesamtstand, deren
 * Ergebnis der Skill in je einen `findings.mjs suggest --kind <a>` uebersetzt.
 */
function rueckweg(repoRoot, cliArgs) {
  const pfad = cliArgs.find((a) => !a.startsWith("--"));
  if (!pfad) throw new Error(t("rueckwegPfad"));

  const ersetzen = (datei) => {
    const quelle = pfadIn(pfad, datei);
    if (!existsSync(quelle)) return false;
    const ziel = pfadIn(repoRoot, datei);
    mkdirSync(dirname(ziel), { recursive: true });
    copyFileSync(quelle, ziel);
    return true;
  };
  const zusammenfassung = ersetzen(ZUSAMMENFASSUNG);
  // Das Urteil der Sicherheitspruefung gehoert zum selben Nachweis (Issue #3661).
  ersetzen(SICHERHEIT_NACHWEIS);

  let ausfuehrungen = 0;
  const protokoll = pfadIn(pfad, ANGEHAENGT);
  if (existsSync(protokoll)) {
    const zeilen = readFileSync(protokoll, "utf-8").split(/\r?\n/).filter((z) => z !== "");
    if (zeilen.length > 0) {
      const protokollZiel = pfadIn(repoRoot, ANGEHAENGT);
      mkdirSync(dirname(protokollZiel), { recursive: true });
      appendFileSync(protokollZiel, zeilen.map((z) => `${z}\n`).join(""), "utf-8");
      ausfuehrungen = zeilen.length;
    }
  }

  return { ok: true, zusammenfassung, ausfuehrungen, befundeArten: befundeZurueck(pfad, repoRoot) };
}

/** Alle Werte eines wiederholbaren Flags, in Reihenfolge. */
function flagWerte(cliArgs, name) {
  const werte = [];
  for (let i = 0; i < cliArgs.length - 1; i += 1) if (cliArgs[i] === name) werte.push(cliArgs[i + 1]);
  return werte;
}

/** Der Lader der Pro-Teile, `null`, wenn kit/board/pro.mjs neben worktree.mjs fehlt. */
const proLader = () => import(new URL("./board/pro.mjs", import.meta.url).href).catch(() => null);

/** Darf der Pro-Teil `teil` in der Installation unter `repoRoot` wirken? In Community nie, gleich welche Datei liegt. */
async function proTeilVerfuegbar(teil, repoRoot) {
  return (await proLader())?.proVerfuegbar(teil, undefined, repoRoot) ?? false;
}

/**
 * Der Pro-Teil `runner` (Issue #3912, Plan #3905 A5) fuer die Installation unter `repoRoot`, `null`
 * in Community, ohne `night.mjs` oder wenn es sich nicht laden laesst.
 */
async function runnerLaden(repoRoot) {
  const pro = await proLader();
  return pro ? pro.proLaden("runner", undefined, repoRoot).catch(() => null) : null;
}

/**
 * Der Pro-Teil `card-check` (Issue #2154, Plan #2145, E12) fuer die Installation unter `repoRoot`,
 * `null` ohne ihn: in Community, wenn kit/night/kartenpruefung.mjs fehlt oder wenn kit/board/pro.mjs
 * neben worktree.mjs fehlt. Ein Fehler beim Laden einer vorhandenen Datei geht weiter: Fehlen ist
 * erlaubt, kaputt sein nicht.
 */
async function kartenpruefungLaden(repoRoot) {
  const pro = await proLader();
  return pro ? pro.proLaden("card-check", undefined, repoRoot) : null;
}

/**
 * Ruft nur `vorbereitungFesthalten` des Runners auf (Plan #1243, Plan-Review Runde 2, Fund 7).
 * Ohne den Runner (Issue #1858) wird nichts festgehalten — Exitcode 0.
 */
async function vorbereitungFesthaltenAufruf(repoRoot, cliArgs) {
  const pfad = cliArgs[0];
  if (!pfad || pfad.startsWith("--")) throw new Error(t("festhaltenPfad"));
  const getippt = flagWert(cliArgs, "--result");
  if (getippt === null) throw new Error(t("festhaltenErgebnis", { werte: Object.keys(ERGEBNIS_WERTE).join("|") }));
  const ergebnis = internerWert(ERGEBNIS_WERTE, "--result", getippt);
  const fetch = internerWert(FETCH_WERTE, "--fetch", flagWert(cliArgs, "--fetch") ?? "ok");
  const sicherheit = flagWert(cliArgs, "--security");
  if (sicherheit !== null && !SICHERHEIT_WERTE.includes(sicherheit)) {
    throw new Error(t("unbekannterWert", { option: "--security", wert: sicherheit, werte: SICHERHEIT_WERTE.join(", ") }));
  }
  const runner = await runnerLaden(repoRoot);
  if (!runner) return { ok: true, festgehalten: false };
  return { ok: true, ...runner.vorbereitungFesthalten({ repoRoot, pfad, ergebnis, offen: flagWerte(cliArgs, "--open"), fetch, sicherheit }) };
}

/** Ein Feld der TSV-Zeile: Backslash, Tab und Zeilenumbrueche maskiert wie in `.claude/ausfuehrungen.tsv`. */
function tsvFeld(wert) {
  return wert.replaceAll("\\", "\\\\").replaceAll("\t", String.raw`\t`).replaceAll("\n", String.raw`\n`).replaceAll("\r", String.raw`\r`);
}

// Die Anlaeufe, die nichts veroeffentlicht haben, und was sie dem PO sagen (Issue #2300).
const PO_ANLAUF = Object.freeze({
  rot: { satz: "poAnlaufRot", aussage: SUPPORT },
  abgebrochen: { satz: "poAnlaufAbgebrochen", aussage: "poDuEntscheidest", handlung: "poAnlaufHandlung" },
});

/**
 * `attempt` (Issue #2137, Plan #2131, A12; Fachplan #2130, Kriterium 6): haelt einen Anlauf von
 * `push main` fest, eine Zeile je Aufruf in `.claude/veroeffentlichungen.tsv` der Hauptkopie —
 * Zeitpunkt, Basis, Kennung, Ausgang, Grund. Die Basis ist der Stand des Hauptzweigs am Server,
 * auf den die Veroeffentlichung zielt; Anlaeufe mit derselben Basis zaehlt kit/effort.mjs zu
 * einer Veroeffentlichung zusammen. Angehaengt, nie ersetzt: Die Datei ist Buchhaltung. Nur diese
 * Auswertung liest sie, ein Pro-Teil: In Community entsteht keine Zeile, `datei` ist `null`, alles
 * andere bleibt gleich (Issue #3913).
 */
export async function anlaufFesthalten(repoRoot, cliArgs, umgebung = {}) {
  const werte = Object.keys(ANLAUF_WERTE).join("|");
  const basis = flagWert(cliArgs, "--base");
  const kennung = flagWert(cliArgs, "--commit");
  const getippt = flagWert(cliArgs, "--result");
  if ([basis, kennung, getippt].some((w) => w === null || w.startsWith("--"))) throw new Error(t("anlaufForm", { werte }));
  const ausgang = internerWert(ANLAUF_WERTE, "--result", getippt);
  const grund = flagWert(cliArgs, "--reason") ?? "";
  const zeitpunkt = new Date().toISOString();
  const festhalten = (await proLader())?.ausgabe({ wurzel: repoRoot }) !== "community";
  if (festhalten) {
    const datei = pfadIn(repoRoot, VEROEFFENTLICHUNGEN);
    mkdirSync(dirname(datei), { recursive: true });
    appendFileSync(datei, `${[zeitpunkt, basis, kennung, ausgang, grund].map(tsvFeld).join("\t")}\n`, "utf-8");
  }
  const meldung = Object.hasOwn(PO_ANLAUF, ausgang)
    ? poMeldung({ ...PO_ANLAUF[ausgang], einzelheiten: [t("anlaufEinzelStand", { commit: kurz(kennung) }), grund].filter(Boolean).join("\n") })
    : null;
  const ergebnis = { ok: true, datei: festhalten ? VEROEFFENTLICHUNGEN : null, zeitpunkt, basis, commit: kennung, ausgang, grund, meldung };
  if (ausgang !== ANLAUF_WERTE.pushed) return ergebnis;
  const hinweise = await messungNachVeroeffentlichung(repoRoot, { basis, commit: kennung, zeitpunkt }, umgebung);
  return hinweise.length > 0 ? { ...ergebnis, hinweise } : ergebnis;
}

/**
 * Schliesst nach `attempt --result pushed` die Messung der Befunddichte ab (Issue #2771, Plan #2755,
 * E7, E9, E12): nur in Pro mit Build-Dienst (`pushPruefung.ort` `buildDienst`), ueber den Pro-Teil
 * `card-check`. Das Buch wird nach E7 geleert, die Messung kommt in die Warteliste, danach geht die
 * Warteliste an den Leitstand. Liefert die Hinweise fuer die Ausgabe und wirft nie: Der Anlauf ist
 * schon festgehalten, und die Messung haelt nichts an. `umgebung` ersetzt `teil` und `tracker` fuer Tests.
 */
async function messungNachVeroeffentlichung(repoRoot, { basis, commit, zeitpunkt }, umgebung) {
  try {
    const teil = umgebung.teil === undefined ? await kartenpruefungLaden(repoRoot) : umgebung.teil;
    if (!teil?.messungAbschliessen) return [];
    const config = configMitPersoenlichem(repoRoot);
    if (config?.pushPruefung?.ort !== "buildDienst") return [];
    const karteHatCommit = await kartenZwischen(repoRoot);
    teil.messungAbschliessen(repoRoot, { publishedAt: zeitpunkt, publishedCommit: commit, baseCommit: basis, kitVersion: KIT_VERSION, karteHatCommit });
    const tracker = umgebung.tracker === undefined ? await trackerFuer(config) : umgebung.tracker;
    return await teil.wartelisteSenden(repoRoot, tracker);
  } catch (err) {
    return [t("anlaufMessungGescheitert", { commit: kurz(commit), fehler: err?.message ?? String(err) })];
  }
}

/** Der Tracker des Projekts, `null` ohne `issueTracker`. */
async function trackerFuer(config) {
  if (!config?.issueTracker) return null;
  return (await import(new URL("./board/adapter.mjs", import.meta.url).href)).resolveTracker(config);
}

/**
 * `karteHatCommit(karte, von, bis)` fuer die Messung (E5): Nennt ein Commit zwischen `von` und `bis`
 * die Karte (`(Issue #N)` im Betreff oder `Refs #N`)? Die Antwort je Bereich wird einmal gelesen.
 * Nur mit dem Pro-Teil `card-check` erreicht, darum laedt der Import ungefragt.
 */
async function kartenZwischen(repoRoot) {
  const { kartenJeCommit } = await import(new URL("./night/integration.mjs", import.meta.url).href);
  const bereiche = new Map();
  return (karte, von, bis) => {
    const schluessel = `${von}..${bis}`;
    if (!bereiche.has(schluessel)) {
      const commits = gitOk(repoRoot, ["rev-list", schluessel]).split("\n").filter(Boolean);
      bereiche.set(schluessel, new Set([...kartenJeCommit(repoRoot, commits).values()].flat()));
    }
    return bereiche.get(schluessel).has(String(karte));
  };
}

/**
 * Das Urteil von `vorbereitungPruefen` des Runners, ohne Uebernahme mit `grund` in genau vier
 * Werten (nie-geprueft, stand-geaendert, rot, laeuft) und dem Satz dazu in `detail` (Issue #2134,
 * Plan #2131, E3). Ohne den Runner (Issue #1858) gibt es
 * keine Vorbereitung: dasselbe Urteil wie ohne `.claude/push-vorbereitung.json`, und
 * `--discard` findet weder Datei noch Referenz. Community und Pro ohne Vorbereitung urteilen gleich.
 *
 * Das Feld `buildDienst` ist `null`, in Community wie in Pro (Issue #2154, Plan #2145, E14): In
 * Pro liest `push main` den geprueften Stand aus `publish-state`, das Urteil einer Vorbereitung
 * uebernimmt es nicht mehr. Bis Issue #2154 trug das Feld in Pro das Urteil des Pro-Teils
 * `build-verdict` (Issue #1976, #2017).
 */
async function vorbereitungPruefenAufruf(repoRoot, verwerfen) {
  const runner = await runnerLaden(repoRoot);
  if (verwerfen) {
    return runner ? { ok: true, ...runner.vorbereitungPruefen({ repoRoot, verwerfen }) } : { ok: true, verworfen: { datei: false, referenz: false } };
  }
  const lebt = typeof runner?.laufIdLebt === "function" ? (laufId) => runner.laufIdLebt(repoRoot, laufId) : null;
  const urteil = runner ? runner.vorbereitungPruefen({ repoRoot, lebt }) : ohneVorbereitung();
  return { ok: true, ...urteil, buildDienst: null };
}

// --- publish-state (Issue #2154, Plan #2145, E1, E12, E16, E18) ---
//
// `push main` prueft in Pro mit Build-Dienst nichts mehr selbst: Es liest hier den geprueften Stand
// und schiebt genau den gruen geprueften Commit, oder es nennt den Grund. Der gepruefte Commit
// entsteht in der Pruefung je Karte per cherry-pick auf `origin/<mainBranch>`; "enthalten" heisst
// darum Patch-Gleichheit ueber `git cherry`, nicht Vorfahrenschaft. Die Wahrheit ueber das Urteil
// ist der Pruefstatus am Commit im Build-Dienst; die Statusdatei der Pruefung je Karte nennt den
// Commit, seinen Pruefzweig, den Zeitpunkt des Uebertragens und was die Pruefung daneben fand.

/** Die Werte von `ergebnis`; `nichts`, wenn es nichts zu veroeffentlichen gibt. */
export const PUBLISH_ERGEBNISSE = Object.freeze(["gruen", "rot", "laeuft", "nicht-geprueft", "nicht-lesbar", "konflikt", "unvollstaendig", "nichts"]);

// Der naechste Schritt, wenn nur das Ablesen scheiterte (Issue #2312): derselbe Aufruf noch einmal.
const ABLESE_KOMMANDO = "node .claude/kit/worktree.mjs publish-state";

// Zeitlimit des Abrufs `versuch` (Plan #2309, E5): Die Anzeige wartet nicht auf ein haengendes Netz.
const ABRUF_VERSUCH_MS = 10_000;

const kurz = (commit) => String(commit ?? "").slice(0, 12);

/** git in `repoRoot` mit Exit 0 erwartet; sonst wirft der Aufruf mit der Meldung von git. */
function gitOk(repoRoot, args) {
  const res = gitIm(repoRoot, args);
  if (res.status !== 0) throw new Error(`git ${args.join(" ")}: ${(res.stderr || res.stdout || "").trim()}`);
  return (res.stdout ?? "").trim();
}

const commitDa = (repoRoot, commit) => Boolean(commit) && gitIm(repoRoot, ["cat-file", "-e", `${commit}^{commit}`]).status === 0;

/** Holt `origin` mit Zeitlimit in der Umgebung `env` aus `netzVorbereiten` (E5); Rueckgabe, ob es gelang. */
function abrufVersuchen(repoRoot, env) {
  return spawnSync("git", ["fetch", "-q", "--prune", "origin"], {
    encoding: "utf-8", cwd: repoRoot, timeout: ABRUF_VERSUCH_MS, env,
  }).status === 0;
}

/**
 * Der Abruf von `origin` nach `u.abruf` (E4, E5). Rueckgabe `{ ursache }`, wenn `pflicht` nicht lesen
 * konnte, `{ gescheitert: true }`, wenn `versuch` scheiterte, sonst `{}`.
 */
function abrufFahren(repoRoot, u) {
  if (u.abruf === "ohne") return {};
  // Ein Hook oder Hilfsprogramm des Projekts laeuft im ausgenommenen Abruf nicht (Issue #2685, E9;
  // Issue #2749): `versuch` gilt als gescheitert, `pflicht` nennt den Befund als Ursache wie die Sandbox.
  const netz = netzVorbereiten(repoRoot);
  if (u.abruf === "versuch") return !netz.befund && abrufVersuchen(repoRoot, netz.env) ? {} : { gescheitert: true };
  if (u.env.SANDBOX_RUNTIME === "1") return { ursache: t("psSandbox") };
  if (netz.befund) return { ursache: netz.befund };
  const abruf = spawnSync("git", ["fetch", "-q", "--prune", "origin"], { cwd: repoRoot, encoding: "utf-8", env: netz.env });
  return abruf.status === 0 ? {} : { ursache: t("psAbruf", { fehler: (abruf.stderr || "").trim().split("\n").at(-1) }) };
}

/**
 * Die Commits von `ref`, deren Patch `oben` nicht traegt (`git cherry <oben> <ref>` mit `+`), ohne
 * Release-Commits (E5) und ohne die Commits herausgenommener Karten unter `aus` (Issue #2701):
 * `[{ commit, betreff }]`.
 */
function fehlendePatches(repoRoot, teil, oben, ref, aus = new Set()) {
  const fehlend = [];
  for (const zeile of gitOk(repoRoot, ["cherry", oben, ref]).split("\n")) {
    if (!zeile.startsWith("+")) continue;
    const commit = zeile.slice(1).trim();
    if (aus.has(commit)) continue;
    const nachricht = gitOk(repoRoot, ["show", "-s", "--format=%B", commit]);
    if (!teil.istReleaseCommit(nachricht)) fehlend.push({ commit, betreff: nachricht.split(/\r?\n/)[0].trim() });
  }
  return fehlend;
}

/**
 * Die Commits seit `basis` auf `mainBranch` und den fremden Pruefzweigen, die `publish-state`
 * auslaesst, weil der Veroeffentlichungslauf ihre Karte herausgenommen hat (Issue #2701, Plan #2642,
 * E7). Das Board wird nur beim Abruf `pflicht` gelesen, einmal; die Anzeige (`nurStatus`), ein
 * anderer Abruf, ein Projekt ohne Board und ein Board, das nicht antwortet, nehmen die Liste
 * `herausgenommen` der Statusdatei, die die Pruefung je Karte nach jedem Board-Abruf schreibt.
 * Am Board zaehlt nur eine belegte Herausnahme (`belegteFunde`, Issue #3953).
 * Rueckgabe ein `Set` der Commits.
 */
async function ausgelasseneCommits({ repoRoot, config, teil, basis, mainBranch, u, status }) {
  const ausStatus = () => {
    try {
      return (status ?? teil.statusLesen(repoRoot)).herausgenommen ?? [];
    } catch {
      return [];
    }
  };
  const vomBoard = u.abruf === "pflicht" && !u.nurStatus;
  // Ohne Board-Abruf und ohne Liste bleibt die Anzeige ohne weiteren git-Aufruf (Plan #2309, E5).
  if (!vomBoard && ausStatus().length === 0) return new Set();
  const refs = [mainBranch, ...teil.fremdeZweige(repoRoot, config?.pushPruefung?.zweig, teil.eigenerPruefzweig(config, u.rechner ? { rechner: u.rechner } : {}))];
  const kandidaten = [...new Set(refs.flatMap((ref) => gitOk(repoRoot, ["rev-list", "--no-merges", `${basis}..${ref}`]).split("\n").filter(Boolean)))];
  if (kandidaten.length === 0) return new Set();
  const h = await import(new URL("./night/integration.mjs", import.meta.url).href);
  let liste = null;
  if (vomBoard) {
    try {
      const board = await u.tracker(config);
      if (board) {
        const { alleGemerktenHerausnahmen } = await import(new URL("./night/herausnahmen.mjs", import.meta.url).href);
        const karten = [...new Set([...h.kartenJeCommit(repoRoot, kandidaten).values()].flat())];
        liste = await h.herausgenommenLesen(board, karten, { gemerkt: alleGemerktenHerausnahmen(repoRoot) });
      }
    } catch {
      liste = null;
    }
  }
  return h.herausgenommeneCommits(repoRoot, kandidaten, liste ?? ausStatus());
}

/**
 * Die Commits unter `aus`, deren Patch der gepruefte Stand `commit` seit `basis` schon traegt (Issue #2814):
 * Ein Stand, der vor dem Herausnehmen geprueft wurde, enthaelt die Karte noch und ist nicht zu
 * veroeffentlichen. Verglichen wird ueber die Patch-Kennung, wie beim Herausnehmen (E7), denn die
 * Zusammenfuehrung uebernimmt Commits per cherry-pick. Rueckgabe `[{ commit, betreff }]`.
 */
async function enthalteneAusgelassene({ repoRoot, commit, basis, aus }) {
  if (!commit || aus.size === 0) return [];
  const geprueft = gitOk(repoRoot, ["rev-list", "--no-merges", `${basis}..${commit}`]).split("\n").filter(Boolean);
  if (geprueft.length === 0) return [];
  const { patchKennungen } = await import(new URL("./night/integration.mjs", import.meta.url).href);
  const kennungen = patchKennungen(repoRoot, [...geprueft, ...aus]);
  const imStand = new Set(geprueft.map((c) => kennungen.get(c)).filter(Boolean));
  return [...aus].filter((c) => geprueft.includes(c) || imStand.has(kennungen.get(c)))
    .map((c) => ({ commit: c, betreff: gitOk(repoRoot, ["show", "-s", "--format=%s", c]) }));
}

const commitListe = (fehlend) => fehlend.map(({ commit, betreff }) => `${kurz(commit)} ${betreff}`).join("; ");

/**
 * Der Kit-Stand, mit dem `push main` arbeitet (E16): im Kit-Repo der lokale `<mainBranch>`, wie in
 * der Pruefung je Karte; in jedem anderen Projekt `null`. `kit` sind `kitStandErmitteln` und
 * `kitStandZeile` des Runners; ohne ihn `null`.
 */
function kitStandMelden(repoRoot, mainBranch, kit) {
  if (typeof kit?.kitStandErmitteln !== "function") return null;
  try {
    const stand = kit.kitStandErmitteln(repoRoot, mainBranch, "card-check");
    return stand ? { commit: stand.commit, ref: stand.ref, zeile: kit.kitStandZeile(stand) } : null;
  } catch (err) {
    return { commit: null, ref: null, zeile: null, fehler: err.message };
  }
}

/** Ein rotes Urteil allein aus abgebrochenen Jobs ist kein Urteil (E18). */
function nurAbgebrochen(jobs) {
  const rote = jobs.filter((j) => j.ergebnis === "rot");
  return rote.length > 0 && rote.every((j) => j.abgebrochen === true);
}

/**
 * Das Urteil des Build-Diensts ueber `commit` (E12, E18), mit den Fristen der Pruefung je Karte
 * nachgerechnet ab dem Uebertragen, ohne festgehaltenes Uebertragen ab der Commit-Zeit: Auch wenn
 * der Pruefprozess nicht mehr lebt, bleibt ein Stand ohne Lauf oder Ergebnis nie `laeuft`.
 * Rueckgabe `{ ergebnis, ursache, jobs, adresse, rot }`.
 */
async function urteilAmCommit({ repoRoot, config, teil, pruefung, commit, u }) {
  const nicht = (ursache, felder = {}) => ({ ergebnis: "nicht-geprueft", ursache, jobs: [], adresse: pruefung.adresse ?? null, rot: [], ...felder });
  // Ein gescheitertes Ablesen sagt nichts ueber den Stand (Issue #2312).
  const nichtLesbar = (err) => nicht(t("psAbfrage", { fehler: err.message.split("\n")[0] }), { ergebnis: "nicht-lesbar" });
  let host;
  try {
    host = await u.codeHost(config);
  } catch (err) {
    return nichtLesbar(err);
  }
  if (typeof host?.getCiStatus !== "function") return nicht(t("psOhneHost", { host: config?.codeHost ?? "?" }));
  let ci;
  try {
    ci = await host.getCiStatus(commit, pruefung.zweig);
  } catch (err) {
    return nichtLesbar(err);
  }
  const jobs = Array.isArray(ci?.jobs) ? ci.jobs : [];
  const adresse = ci?.adresse ?? pruefung.adresse ?? null;
  const seit = Date.parse(pruefung.gepusht ?? gitOk(repoRoot, ["show", "-s", "--format=%cI", commit]));
  const vergangen = u.jetzt() - seit;
  const minuten = (ms) => Math.round(ms / 60_000);
  const roteJobs = jobs.filter((j) => j.ergebnis === "rot" && j.abgebrochen !== true);
  if (roteJobs.length > 0) {
    const rot = pruefung.commit === commit && pruefung.rot?.length ? pruefung.rot : roteJobs.map((j) => j.name);
    return { ergebnis: "rot", ursache: rotUrsache(pruefung, commit, rot), jobs, adresse, rot };
  }
  if (jobs.length === 0) {
    if (vergangen >= teil.FRIST_LAUF_MS) return nicht(t("psKeinLauf", { zweig: pruefung.zweig, minuten: minuten(teil.FRIST_LAUF_MS) }), { adresse });
    return { ergebnis: "laeuft", ursache: t("psWartetAufLauf", { zweig: pruefung.zweig }), jobs, adresse, rot: [] };
  }
  if (jobs.some((j) => j.ergebnis === "laeuft")) {
    if (vergangen >= teil.FRIST_ABSCHLUSS_MS) return nicht(t("psKeinErgebnis", { minuten: minuten(teil.FRIST_ABSCHLUSS_MS) }), { jobs, adresse });
    return { ergebnis: "laeuft", ursache: t("psLaeuft", { commit: kurz(commit) }), jobs, adresse, rot: [] };
  }
  if (nurAbgebrochen(jobs)) return nicht(t("psAbgebrochen"), { jobs, adresse });
  return { ergebnis: "gruen", ursache: null, jobs, adresse, rot: [] };
}

/**
 * Die Ursache eines Rots; nennt die Pruefung je Karte fuer diesen Commit einen Einrichtungsfehler, steht
 * er beim Namen (Issue #3068, Plan #3056, E8).
 */
function rotUrsache(pruefung, commit, rot) {
  const einrichtung = pruefung.commit === commit ? (pruefung.ursachen ?? []).filter((x) => x.art === EINRICHTUNGSFEHLER).map((x) => x.cmd) : [];
  return einrichtung.length > 0 ? t("psRotEinrichtung", { rot: rot.join(", "), pruefungen: einrichtung.join(", ") }) : t("psRot", { rot: rot.join(", ") });
}

// Die Art einer Ursache an der Einrichtung einer Pruefung, `ART_EINRICHTUNG` in kit/night/kartenpruefung.mjs.
const EINRICHTUNGSFEHLER = "einrichtungsfehler";

/** Das Urteil einer Pruefung auf diesem Rechner (ohne Build-Dienst, E17) aus der Statusdatei. */
function urteilLokal({ repoRoot, teil, pruefung, u }) {
  const felder = { jobs: [], adresse: null, rot: pruefung.rot ?? [] };
  // Ein Abbruch durch den Menschen ist kein Urteil: nicht geprueft, mit seinem Grund (Plan #2503, E8).
  if (pruefung.ergebnis === "abgebrochen") return { ergebnis: "nicht-geprueft", ursache: pruefung.ursache || t("psAbgebrochenMensch"), ...felder };
  if (pruefung.ergebnis === "gruen") return { ergebnis: "gruen", ursache: null, ...felder };
  if (pruefung.ergebnis === "rot") return { ergebnis: "rot", ursache: rotUrsache(pruefung, pruefung.commit, felder.rot), ...felder };
  if (teil.pruefungLaeuft(repoRoot, { lebt: u.lebt }).laeuft) {
    return { ergebnis: "laeuft", ursache: pruefung.zweig ? t("psLaeuft", { commit: kurz(pruefung.commit) }) : t("psLaeuftLokal"), ...felder };
  }
  return { ergebnis: "nicht-geprueft", ursache: pruefung.ursache ?? t("psLokalOhne"), ...felder };
}

/**
 * Ob das Urteil aus der Statusdatei kommt statt vom Build-Dienst. Ohne Pruefzweig immer; mit
 * `nurStatus` (Plan #2309, E4) auch dann, ausser die Datei kann ueberholt sein, weil der Lauf im
 * Build-Dienst den Pruefprozess ueberdauert: `laeuft` bei totem Prozess und `nicht-geprueft`
 * (dieses hier immer mit `gepusht`, ohne endete die Beurteilung schon vorher).
 */
function urteilAusStatus({ repoRoot, teil, pruefung, u }) {
  if (!pruefung.zweig) return true;
  if (!u.nurStatus || pruefung.ergebnis === "nicht-geprueft") return false;
  return pruefung.ergebnis !== "laeuft" || teil.pruefungLaeuft(repoRoot, { lebt: u.lebt }).laeuft;
}

/**
 * Der Schritt zu einem gruenen Stand: der Push; ohne gruene Sicherheitspruefung oder ohne gruenes
 * Code-Review mit dem ausdruecklichen Wort des Menschen, fuer beide in einem Satz (Issue #2541,
 * Plan #2533 E10).
 */
function pushSchritt({ commit, mainBranch, sicherheit, codeReview }) {
  const push = t("psSchrittGruen", { commit, haupt: mainBranch });
  const ohneSicherheit = !SICHERHEIT_FREI.includes(sicherheit?.ergebnis);
  const ohneReview = !CODE_REVIEW_FREI.includes(codeReview?.ergebnis);
  const werte = { push, sicherheit: sicherheitText(sicherheit), codeReview: codeReviewText(codeReview) };
  if (ohneSicherheit && ohneReview) return t("psSchrittOhneBeide", werte);
  if (ohneReview) return t("psSchrittOhneCodeReview", werte);
  if (ohneSicherheit) return t("psSchrittOhneSicherheit", werte);
  return sicherheit.ergebnis === "entfallen" ? t("psSchrittSicherheitEntfallen", { push, strenge: sicherheit.strenge ?? "?" }) : push;
}

/** Der naechste Schritt zu einem Ergebnis; ein Umgebungsfund hat genau einen, den Handgriff (E9). */
function naechsterSchritt({ ergebnis, commit, mainBranch, sicherheit, codeReview, handgriff, reparatur, reparaturAngehalten, nurCodeReview, kommando, grund, wartend }) {
  if (handgriff) return handgriff;
  if (grund === "ohne-karte") return t("psSchrittOhneKarte", { kommando });
  if (grund === VOLLE_PRUEFUNG_STEHT_AUS) return t("psSchrittVollePruefung", { kommando, karten: kartenListe(wartend.karten), dauer: wartend.dauer });
  // Rot allein durch das Code-Review haelt wie ein gruener Stand ohne gruenes Code-Review an (E10).
  if (ergebnis === "gruen" || nurCodeReview) return pushSchritt({ commit, mainBranch, sicherheit, codeReview });
  if (ergebnis === "rot") {
    if (reparatur?.length && !reparaturAngehalten) return t("psSchrittReparatur", { karten: reparatur.map((r) => `#${r.karte}`).join(", ") });
    return t("psSchrittRot", { kommando });
  }
  if (ergebnis === "laeuft") return t("psSchrittLaeuft");
  if (ergebnis === "nichts") return t("psSchrittNichts");
  if (ergebnis === "nicht-lesbar") return ABLESE_KOMMANDO;
  if (ergebnis === "konflikt") return t("psSchrittKonflikt", { kommando });
  return kommando;
}

// Die Sicherheitsurteile, mit denen ein gruener Stand ohne Ja des Menschen veroeffentlicht: gruen, oder
// entfallen, weil die Strenge die Pruefung vor die Auslieferung legt (Issue #2534). `nicht-gelaufen`
// nach einem Ausfall der Pruefung gehoert nicht dazu (Issue #2731, Plan #2727 E8).
const SICHERHEIT_FREI = Object.freeze(["gruen", "entfallen"]);

/** Das Ergebnis von `publish-state` zum Code-Review: Es laeuft erst unmittelbar vor dem Push (Plan #2837 E11). */
const CODE_REVIEW_VOR_PUSH = "vor-push";

// Die Ergebnisse des Code-Reviews, mit denen ein gruener Stand ohne Ja des Menschen veroeffentlicht:
// gruen, oder entfallen, weil die Strenge es ausschaltet (Issue #2541, Plan #2533 E8, E10); wie bei
// der Sicherheitspruefung nicht `nicht-gelaufen` (Issue #2731). `vor-push` meldet `publish-state`:
// Das Code-Review laeuft erst in `code-review-run`, und die Frage stellt allein der Schritt danach
// (Issue #2844, Plan #2837 E11).
const CODE_REVIEW_FREI = Object.freeze(["gruen", "entfallen", CODE_REVIEW_VOR_PUSH]);

/** Das Sicherheitsurteil fuer den naechsten Schritt; `nicht-gelaufen` als „nicht gelaufen, Grund: Ausfall“ (Issue #2731). */
function sicherheitText(sicherheit) {
  if (sicherheit?.ergebnis === "nicht-gelaufen") return t("psNichtGelaufen");
  return sicherheit?.ergebnis ?? t("psKeineSicherheit");
}

// Die Stufen eines Funds in der Zaehlung je Lauf (Plan #2533 E9), wie in kit/night/codereview.mjs.
const FUND_STUFEN = Object.freeze(["KRITISCH", "WICHTIG", "HINWEIS"]);

/** Die Funde KRITISCH des Code-Reviews, die der Mensch nicht abgewiesen hat, als `Kennung (Fundstelle)`. */
function kritischeFunde(cr) {
  const abgewiesen = new Set(cr.abgewiesen ?? []);
  // Ein durchgefallener oder ungeklaerter Fund gilt nicht (Issue #3257, Plan #3219 E8).
  return (cr.befunde ?? []).filter((b) => b.schweregrad === "KRITISCH" && !abgewiesen.has(b.kennung) && !["durchgefallen", "ungeklaert"].includes(b.ausgang))
    .map((b) => (b.fundstelle ? `${b.kennung} (${b.fundstelle})` : b.kennung));
}

/** Das Ergebnis des Code-Reviews fuer den naechsten Schritt: Ergebnis mit Fund oder Grund; `nicht-gelaufen` wie bei der Sicherheitspruefung. */
function codeReviewText(codeReview) {
  if (!codeReview?.ergebnis) return t("psKeinCodeReview");
  if (codeReview.ergebnis === "nicht-gelaufen") return t("psNichtGelaufen");
  const was = codeReview.ergebnis === "rot" ? codeReview.kritisch?.join("; ") : codeReview.grund;
  return was ? `${codeReview.ergebnis}: ${was}` : codeReview.ergebnis;
}

/**
 * Die Laeufe des Code-Reviews seit dem letzten Veroeffentlichen (Plan #2533 E9): die Eintraege in
 * `codeReviewLaeufe`, deren `basis` der heutige `origin/<mainBranch>` ist; mit `anlauf` nur die
 * dieses Anlaufs (Issue #2843). Ein entfallener Lauf ist keiner und zaehlt nur unter `entfallen`.
 */
function codeReviewLaeufe(status, basisCommit, anlauf = null) {
  const alle = (Array.isArray(status.codeReviewLaeufe) ? status.codeReviewLaeufe : [])
    .filter((l) => basisCommit && l?.basis === basisCommit && (anlauf === null || l.anlauf === anlauf));
  const gelaufen = alle.filter((l) => l.ergebnis !== "entfallen");
  const summe = (feld) => gelaufen.reduce((n, l) => n + (Number.isFinite(l[feld]) ? l[feld] : 0), 0);
  return {
    anzahl: gelaufen.length,
    je: gelaufen.map((l) => ({ commit: l.commit ?? null, pruefer: prueferFuerBoard(l.pruefer), autoren: l.autoren ?? [], funde: l.funde ?? {}, ergebnis: l.ergebnis ?? null })),
    funde: Object.fromEntries(FUND_STUFEN.map((stufe) => [stufe, gelaufen.reduce((n, l) => n + (l.funde?.[stufe] ?? 0), 0)])),
    // Die Funde der Auftragstreue je Stufe, getrennt von denen des Code-Reviews (Issue #2588).
    treueFunde: Object.fromEntries(FUND_STUFEN.map((stufe) => [stufe, gelaufen.reduce((n, l) => n + (l.auftragstreue?.funde?.[stufe] ?? 0), 0)])),
    dauerMs: summe("dauerMs"),
    kostenUsd: Math.round(summe("kostenUsd") * 100) / 100,
    kostenNichtGemessen: gelaufen.filter((l) => typeof l.kostenUsd !== "number").length,
    entfallen: alle.length - gelaufen.length,
  };
}

/** Ein Text mit Zahl: `eins` fuer genau eins, sonst `mehr` mit `{n}`. */
const mitZahl = (n, eins, mehr) => (n === 1 ? t(eins) : t(mehr, { n }));

/** Die Funde der Auftragstreue in der Zeile, ohne Funde leer, damit die Zeile wie heute lautet (Issue #2588). */
function treueTeil(funde) {
  if (!FUND_STUFEN.some((stufe) => funde[stufe] > 0)) return "";
  return t("crTreue", { kritisch: funde.KRITISCH, wichtig: funde.WICHTIG, hinweis: funde.HINWEIS });
}

/** Die Zeile des Berichts zum Veroeffentlichen (Plan #2533 E9; Fachplan #2329, Kriterien 5 und 9; Issue #2588). */
function codeReviewZeile(cr, laeufe) {
  if (cr.ergebnis === CODE_REVIEW_VOR_PUSH) return t("crZeileVorPush");
  if (laeufe.anzahl === 0) return cr.ergebnis === "entfallen" ? t("crZeileEntfallen", { grund: cr.grund }) : t("crZeileKeiner");
  const n = laeufe.kostenNichtGemessen;
  const kosten = [
    n < laeufe.anzahl ? t("crKosten", { usd: laeufe.kostenUsd.toFixed(2) }) : null,
    n > 0 ? mitZahl(n, "crKostenOffenEins", "crKostenOffen") : null,
  ].filter(Boolean).join(", ");
  return t("crZeile", {
    anzahl: mitZahl(laeufe.anzahl, "crLaufEins", "crLaeufe"),
    je: laeufe.je.map((l) => t("crJe", { pruefer: l.pruefer ?? "?", autoren: l.autoren.join(", ") || "?" })).join("; "),
    kritisch: laeufe.funde.KRITISCH, wichtig: laeufe.funde.WICHTIG, hinweis: laeufe.funde.HINWEIS, treue: treueTeil(laeufe.treueFunde),
    sekunden: Math.round(laeufe.dauerMs / 1000), kosten,
  });
}

/**
 * Das Feld `codeReview` von `publish-state` und `code-review-run` (Issue #2541, Plan #2533 E9, E10,
 * E13): das Ergebnis fuer `commit` nur, wenn das der Statusdatei diesem Commit gilt, wie bei der
 * Sicherheitspruefung; `entfallen`, solange die Strenge das Code-Review ausschaltet, sonst nie. Dazu
 * die Funde KRITISCH, die Laeufe seit dem letzten Veroeffentlichen — mit `anlauf` nur die dieses
 * Anlaufs (Issue #2843) — und die Zeile des Berichts.
 */
export function codeReviewFeld({ status, commit, config, basisCommit, anlauf = null, vorPush = false }) {
  const s = status.codeReview?.commit === commit ? status.codeReview : null;
  const vorgaben = strengeVorgaben(config ?? {});
  const entfaellt = vorgaben.codeReview === "aus";
  const gilt = s && (s.ergebnis !== "entfallen" || entfaellt);
  let cr = { ergebnis: null, commit, grund: t("psKeinCodeReview"), befunde: [], pruefer: null };
  if (gilt) {
    cr = { ergebnis: s.ergebnis, commit, grund: s.grund ?? null, befunde: s.befunde ?? [], pruefer: prueferFuerBoard(s.pruefer), ...gespeicherteFelder(s) };
  } else if (entfaellt) {
    // Schaltet die Strenge das Code-Review aus, laeuft keines, auch ohne Eintrag fuer diesen Commit (E8).
    cr = { ...cr, ergebnis: "entfallen", strenge: vorgaben.strenge };
  }
  if (cr.ergebnis === "entfallen") cr.grund = t("crEntfallen", { strenge: cr.strenge ?? "?" });
  // In `publish-state` laeuft das Code-Review erst danach; ein Ergebnis aus der Statusdatei zaehlt nicht (Plan #2837 E11).
  else if (vorPush) cr = { ergebnis: CODE_REVIEW_VOR_PUSH, commit, grund: t("crVorPush"), befunde: [], pruefer: null };
  cr.kritisch = gilt && !vorPush ? kritischeFunde(s) : [];
  cr.laeufe = codeReviewLaeufe(status, basisCommit, anlauf);
  // Vor dem Push traegt `cr` keine vermerkten Funde; sonst haengt die Zeile sie an (Issue #2992).
  const vermerkt = vermerktListe(cr);
  cr.zeile = codeReviewZeile(cr, cr.laeufe) + (vermerkt ? t("crVermerkt", { funde: vermerkt }) : "");
  if (cr.messung) cr.messungZeilen = messungZeilen(cr.messung);
  return cr;
}

/**
 * Die Zeilen der Messung im Ergebnis (Issue #3257, Plan #3219 E16; Fachplan #3217, Kriterium 14): die
 * Zahlen — Funde, bestanden, durchgefallen, ungeklaert, bestaetigt offen — mit der Zahl der
 * ungemessenen Sicherheitsfunde daneben, darunter je durchgefallenem und je ungeklaertem Fund Kennung
 * und Grund und je offener Karte ihre Nummer. „Behoben“ steht hier nie: `code-review-run` behebt nichts.
 */
function messungZeilen(m) {
  const offen = Array.isArray(m.offen) ? m.offen : [];
  return [
    t("crMessung", { funde: m.funde ?? 0, bestanden: m.bestanden ?? 0, durchgefallen: m.durchgefallen ?? 0, ungeklaert: m.ungeklaert ?? 0, offen: offen.length, ungemessen: m.ungemessen ?? 0 }),
    ...(Array.isArray(m.liste) ? m.liste : []).map((f) => t(`crMessung_${f.ausgang === "durchgefallen" ? "durchgefallen" : "ungeklaert"}`, { kennung: f.kennung ?? "?", grund: f.grund ?? "?" })),
    ...offen.filter((o) => o.karte).map((o) => t("crMessungOffen", { kennung: o.kennung ?? "?", karte: o.karte })),
  ];
}

/** Die Felder des gespeicherten Ergebnisses `s`, die `codeReviewFeld` uebernimmt, soweit sie gesetzt sind. */
function gespeicherteFelder(s) {
  return {
    ...(s.strenge ? { strenge: s.strenge } : {}),
    // Die Eintraege fuer die Sammelmeldung statt einer Frage (Issue #2894, Plan #2858 E10).
    ...nichtLeereListe(s, "gemeldet"),
    // Die vermerkten Funde statt Karten (Issue #2992, Plan #2669 A11).
    ...nichtLeereListe(s, "vermerkt"),
    // Der Ausgang je Vermerk und die Suche danach (Issue #2993, Plan #2669 A12).
    ...nichtLeereListe(s, "vermerke"),
    ...(s.vermerkSuche ? { vermerkSuche: s.vermerkSuche } : {}),
    // Die Messung der Funde vor der Buchung (Issue #3257, Plan #3219 E16).
    ...(s.messung ? { messung: s.messung } : {}),
    ...fundzaehlungFeld(s),
  };
}

/** `{ fundzaehlung }` aus `quelle`, wenn die Zaehlung der Funde dort steht, sonst `{}` (Issue #3775, Plan #3768 E7). */
const fundzaehlungFeld = (quelle) => (quelle.fundzaehlung && typeof quelle.fundzaehlung === "object" ? { fundzaehlung: quelle.fundzaehlung } : {});

/** `{ [feld]: liste }`, wenn `quelle[feld]` eine nicht leere Liste ist, sonst `{}`. */
const nichtLeereListe = (quelle, feld) => (Array.isArray(quelle[feld]) && quelle[feld].length > 0 ? { [feld]: quelle[feld] } : {});

/**
 * Das Sicherheitsurteil der Statusdatei fuer `commit`, oder `null`. Ein `entfallen` gilt nur, solange
 * die Strenge die Pruefung weiter vor die Auslieferung legt, wie in der Vorbereitung (Issue #2534).
 * `kitBefunde` nennt Befunde zu unveraenderten Teilen des Kits; sie halten nichts an (Issue #3658).
 * `fundzaehlung` ist die Zaehlung ihrer Funde, wie bei `codeReviewFeld` (Issue #3775).
 */
export function sicherheitFuer(status, commit, config) {
  const s = status.sicherheit;
  if (s?.commit !== commit) return null;
  if (s.ergebnis === "entfallen" && strengeVorgaben(config ?? {}).sicherheit !== "vor-auslieferung") return null;
  return { ergebnis: s.ergebnis, ursache: s.ursache ?? null, befunde: s.befunde ?? [], ...(s.strenge ? { strenge: s.strenge } : {}), ...nichtLeereListe(s, "kitBefunde"), ...fundzaehlungFeld(s) };
}

// Der Satz fuer den PO zu den Ergebnissen ohne eigene Unterscheidung (Issue #2300).
const PO_ERGEBNIS = Object.freeze({ konflikt: "poKonflikt", unvollstaendig: "poUnvollstaendig", "nicht-geprueft": "poNichtGeprueft" });

/**
 * Die Frage nach dem ausdruecklichen Wort, wenn Sicherheitspruefung oder Code-Review nicht gruen
 * sind; sind es beide nicht, eine gemeinsame (Issue #2541, Plan #2533 E10). Sonst `null`.
 */
function wortAusgang({ sicherheit, codeReview }) {
  const ohneSicherheit = !SICHERHEIT_FREI.includes(sicherheit?.ergebnis);
  const ohneReview = !CODE_REVIEW_FREI.includes(codeReview?.ergebnis);
  if (!ohneSicherheit && !ohneReview) return null;
  let satz = "poSicherheitCodeReview";
  if (!ohneReview) satz = "poSicherheit";
  else if (!ohneSicherheit) satz = "poCodeReview";
  return { satz, aussage: "poDuEntscheidest", handlung: "poSicherheitHandlung" };
}

/**
 * Was dem PO zu einem Ergebnis gesagt wird; `null`, wenn nichts anhaelt. Ein Rot haengt an der
 * Reparatur, wie in der Pruefung je Karte; ein Rot allein durch das Code-Review entscheidet der
 * Mensch wie einen gruenen Stand ohne gruenes Code-Review, auch nach drei Nachpruefungen (E10).
 */
function poAusgang({ ergebnis, handgriff, reparatur, reparaturAngehalten, reparaturMensch, sicherheit, codeReview, nurCodeReview, grund, wartend }) {
  if (ergebnis === "gruen" || (nurCodeReview && !handgriff)) return wortAusgang({ sicherheit, codeReview });
  if (ergebnis === "nicht-lesbar") return { satz: "poNichtLesbar", aussage: SUPPORT, handlung: "poNichtLesbarHandlung" };
  if (ergebnis !== "rot" && !Object.hasOwn(PO_ERGEBNIS, ergebnis)) return null;
  if (handgriff) return { satz: "poUmgebung", aussage: SUPPORT };
  // Kein Fehler und keine Warnung: Die volle Pruefung steht nur noch aus (Fachplan #3217, Kriterium 12; Plan #3219 E6).
  if (grund === VOLLE_PRUEFUNG_STEHT_AUS) return { satz: "poVollePruefungStehtAus", aussage: null, werte: { karten: kartenListe(wartend.karten), dauer: wartend.dauer } };
  if (ergebnis !== "rot") return { satz: PO_ERGEBNIS[ergebnis], aussage: SUPPORT };
  if (!reparatur?.length) return { satz: "poRotOhne", aussage: SUPPORT };
  // Ein Fehler an der Einrichtung einer Pruefung, den das Kit selbst korrigiert (Issue #3068, Plan #3056, E8).
  if (!reparaturAngehalten && reparatur.every((r) => r.art === EINRICHTUNGSFEHLER)) return { satz: "poRotEinrichtung", aussage: "poNichtsZuTun" };
  if (!reparaturAngehalten) return { satz: "poRotSelbst", aussage: "poKitVersuchtSelbst" };
  // An [Human]-Karten uebergeben, hebt kein Neustart den Halt auf: Die Handlung nennt die Karten (Issue #2796).
  if (reparaturMensch?.length) return { satz: "poRotAngehalten", aussage: SUPPORT, handlung: "poRotMenschHandlung", werte: { karten: reparaturMensch.map((k) => `#${k}`).join(", ") } };
  // Angehalten ist der Neustart der Pruefung die Handlung, nicht der Support (Issue #2783).
  return { satz: "poRotAngehalten", aussage: SUPPORT, handlung: "poRotAngehaltenHandlung" };
}

/** Die Meldung fuer den PO zu einem Stand; darunter Ursache, die roten Jobs mit Adresse und der naechste Schritt. */
function standMeldung(stand) {
  const ausgang = poAusgang(stand);
  if (!ausgang) return null;
  const jobs = stand.ergebnis === "rot"
    ? [t("psEinzelJobs", { jobs: stand.jobs.filter((j) => j.ergebnis === "rot").map((j) => j.name).join(", ") }), t("psEinzelAdresse", { adresse: stand.adresse ?? t("psKeineAdresse") })]
    : [];
  return poMeldung({ ...ausgang, einzelheiten: [stand.ursache, ...jobs, stand.naechsterSchritt].filter(Boolean).join("\n") });
}

/** Reparatur, ihr Halt und die [Human]-Karten der Pruefung, nur bei einem Rot (Issue #2783, #2796). */
function reparaturFelder(ergebnis, pruefung) {
  if (ergebnis !== "rot") return { reparatur: null, reparaturAngehalten: null, reparaturMensch: null };
  return { reparatur: pruefung.reparatur, reparaturAngehalten: pruefung.reparaturAngehalten, reparaturMensch: pruefung.reparaturMensch ?? null };
}

/**
 * Beurteilt den geprueften Commit, der alle lokalen Commits schon enthaelt (E12): Konflikt, ein
 * Stand, der nie uebertragen wurde, fehlende fremde Koepfe, kein Fast-Forward, sonst das Urteil des
 * Build-Diensts. Rueckgabe `[ergebnis, felder]`.
 */
async function geprueftenCommitBeurteilen({ repoRoot, config, teil, status, commit, fremde, basis, mainBranch, u, aus }) {
  const pruefung = status.pruefung;
  const sicherheit = sicherheitFuer(status, commit, config);
  const codeReview = codeReviewFeld({ status, commit, config, basisCommit: gitOk(repoRoot, ["rev-parse", basis]), vorPush: true });
  const kopf = { commit, karten: pruefung.karten ?? [], adresse: pruefung.adresse ?? null, sicherheit, codeReview, handgriff: pruefung.handgriff ?? null };
  if (pruefung.ergebnis === "konflikt" || pruefung.konflikt?.length) {
    const konflikte = (pruefung.konflikt ?? []).map(({ zweig, commit, dateien }) => {
      const liste = (dateien ?? []).join(", ");
      return commit ? t("psKonfliktCommit", { commit, dateien: liste }) : t("psKonflikt", { zweig, dateien: liste });
    });
    return ["konflikt", { ...kopf, ursache: [pruefung.ursache, ...konflikte].filter(Boolean).join("; ") }];
  }
  // Der Abbruch gilt vor fremden Zweigen und vor dem Build-Dienst, der den Lauf noch anders melden kann (Plan #2503, E8).
  if (pruefung.ergebnis === "abgebrochen") {
    const { ergebnis, ursache } = urteilLokal({ repoRoot, teil, pruefung, u });
    return [ergebnis, { ...kopf, ursache }];
  }
  // Ein Ausfall vor dem Urteil (Issue #2731, Plan #2727 E8): nicht geprueft, auch wenn der Build-Dienst inzwischen urteilt.
  if (pruefung.ergebnis === "nicht-geprueft" && pruefung.ausfall) return ["nicht-geprueft", { ...kopf, ursache: pruefung.ursache ?? t("psKeinePruefung") }];
  if (pruefung.ergebnis === "nicht-geprueft" && !pruefung.gepusht) {
    return ["nicht-geprueft", { ...kopf, ursache: pruefung.ursache ?? t("psKeinePruefung") }];
  }
  for (const ref of fremde) {
    const fehlt = fehlendePatches(repoRoot, teil, commit, ref, aus);
    if (fehlt.length > 0) return ["unvollstaendig", { ...kopf, ursache: t("psFremdFehlt", { commit: kurz(commit), zweig: ref, commits: commitListe(fehlt) }) }];
  }
  if (gitIm(repoRoot, ["merge-base", "--is-ancestor", basis, commit]).status !== 0) {
    return ["nicht-geprueft", { ...kopf, ursache: t("psKeinFastForward", { commit: kurz(commit), haupt: mainBranch }) }];
  }
  const urteil = urteilAusStatus({ repoRoot, teil, pruefung, u })
    ? urteilLokal({ repoRoot, teil, pruefung, u })
    : await urteilAmCommit({ repoRoot, config, teil, pruefung, commit, u });
  return [urteil.ergebnis, {
    ...kopf, jobs: urteil.jobs, adresse: urteil.adresse ?? kopf.adresse, ursache: urteil.ursache,
    // Der gespeicherte Handgriff gehoert zum roten Stand; meldet der Build-Dienst inzwischen anders
    // (etwa nach einer Wiederholung der roten Jobs), ist er nicht mehr der Weg nach vorn (Issue #3197).
    handgriff: urteil.ergebnis === "rot" ? kopf.handgriff : null,
    ...reparaturFelder(urteil.ergebnis, pruefung),
    nurCodeReview: urteil.ergebnis === "rot" && urteil.rot?.length === 1 && urteil.rot[0] === teil.CODE_REVIEW_PRUEFUNG,
  }];
}

/**
 * `publish-state` (E12): fetcht und meldet den Stand, den `push main` veroeffentlichen darf.
 * `gruen` nur, wenn der Build-Dienst den Commit gruen meldet, der Commit jeden lokalen Commit und
 * den Kopf jedes fremden Pruefzweigs als Patch enthaelt (Release-Commits ausgenommen) und ein
 * Fast-Forward von `origin/<mainBranch>` ist. Unveroeffentlichte Commits ohne Pruefung sind
 * `nicht-geprueft` mit dem Weg `--card-check --again` (E1): Ohne eingehaengtes Commit-Gate startet
 * kein Hook eine Pruefung. Prueft nichts selbst und startet nichts.
 *
 * `nicht-lesbar` (Issue #2312): Das Ergebnis liess sich gerade nicht abrufen, weil `git fetch` oder
 * die Abfrage des Build-Diensts scheiterte oder der Aufruf aus einer Sandbox kam
 * (`SANDBOX_RUNTIME=1`, dort endet er vor dem Abruf). Das sagt nichts ueber den Stand; der naechste
 * Schritt ist derselbe Aufruf, keine neue Pruefung.
 *
 * Die Anzeige des Pruefstands (Issue #2314, Plan #2309, E3, E4, E5) waehlt ueber `umgebung`, wie viel
 * Netz sie braucht. `abruf`: `pflicht` (Vorgabe, wie `push main`), `versuch` (Zeitlimit, ein Scheitern
 * laesst die zuletzt geholten Staende gelten und setzt `abrufGescheitert`) oder `ohne`. `nurStatus`
 * nimmt das Urteil aus der Statusdatei (`urteilAusStatus`) und legt `status` und `lauf` in jedes
 * Ergebnis, weil die Anzeige sie nur von hier bekommt. Die Sandbox-Sperre gilt nur fuer `pflicht`.
 *
 * `unveroeffentlicht` (nur mit `nurStatus`, Issue #4120) nennt die Karten und Zweige, die gegen
 * `origin/<mainBranch>` noch unveroeffentlichte Commits haben (`unveroeffentlichtErmitteln`), auch bei
 * `nichts`; `null`, wenn der Aufruf vor dem Lesen endete. Daran misst die Anzeige einen gemerkten Konflikt.
 *
 * `eigeneOffen`, `ungeprueft`, `ohneKarte`, `juengsterCommit` und `juengsterCommitZeit` beschreiben die eigenen
 * unveroeffentlichten Commits; `null` (`ohneKarte`: leer), wenn der Aufruf vor dem Lesen endete.
 *
 * `ungeprueftOhneKarte` (Issue #2514, Plan #2503, E12, E13) nennt jeden ungeprueften Commit ohne
 * `(Issue #N)` als `{ commit, betreff }`: die eigenen, die der gepruefte Commit nicht enthaelt, die
 * der fremden Pruefzweige und die auf `origin/<mainBranch>`, die er nicht enthaelt. Sind alle
 * ungeprueften Commits ohne Karte, traegt ein `nicht-geprueft` oder `unvollstaendig` dazu
 * `grund: "ohne-karte"`, sonst ist `grund` `null`. `abbruch` ist der Abbruchstand aus der
 * Statusdatei, unveraendert, `null` ohne ihn (E11).
 *
 * In Pro mit Build-Dienst (Issue #3246, Plan #3219, E6, E7) traegt ein `nicht-geprueft` oder `unvollstaendig`
 * statt dessen `grund: "volle-pruefung-steht-aus"`, sobald Karten des Hauptzweigs oder der fremden Pruef- und
 * Uebertragungszweige fehlen, die der gepruefte Stand nicht traegt; `wartend` nennt dann ihre Karten und die
 * voraussichtliche Dauer aus der Schaetzung der Statusdatei, sonst ist es `null`. In Community und in Pro
 * ohne Build-Dienst entsteht der Grund nie.
 *
 * `mitBuildDienst` ist wahr genau in Pro mit Build-Dienst (Issue #3427): Dort startet die volle Pruefung
 * nicht von selbst, sondern beim Veroeffentlichen; Anzeige und App waehlen danach ihre Saetze.
 *
 * Commits herausgenommener Karten (Issue #2701, Plan #2642, E7) fehlen nicht: `ausgelasseneCommits`
 * liest sie beim Abruf `pflicht` am Board, sonst aus der Statusdatei.
 *
 * `teil` ist der Pro-Teil `card-check`, `kit` der Runner fuer den Kit-Stand (oder `null`);
 * `umgebung` ersetzt ausserdem Code-Host, Board (`tracker`), Uhr, Lebenspruefung, Rechner und Umgebungsvariablen fuer Tests.
 */
export async function veroeffentlichungsStand({ repoRoot, config, teil, kit = null, umgebung = {} }) {
  const u = {
    codeHost: async (cfg) => (await import(new URL("./board/adapter.mjs", import.meta.url).href)).resolveCodeHost(cfg),
    tracker: async (cfg) => (cfg?.issueTracker ? (await import(new URL("./board/adapter.mjs", import.meta.url).href)).resolveTracker(cfg) : null),
    jetzt: Date.now, lebt: undefined, rechner: undefined, env: process.env, abruf: "pflicht", nurStatus: false, ...umgebung,
  };
  const mainBranch = config?.mainBranch || "main";
  const basis = `origin/${mainBranch}`;
  const kommando = teil.ERNEUT_KOMMANDO;
  const kitStand = kitStandMelden(repoRoot, mainBranch, kit);
  // Der eigene Pruefzweig: `push main` loescht nach dem Push nur ihn, mit Lease auf `commit` (Issue #2157).
  const zweig = teil.eigenerPruefzweig(config, u.rechner ? { rechner: u.rechner } : {});
  // Pro mit Build-Dienst: Die volle Pruefung startet nicht von selbst, sondern beim Veroeffentlichen (Issue #3427).
  const mitBuildDienst = !vollePruefungVonSelbstIn(teil, config, repoRoot);
  const anzeige = u.nurStatus ? { status: teil.statusLesen(repoRoot), lauf: teil.pruefungLaeuft(repoRoot, { lebt: u.lebt }), unveroeffentlicht: null } : {};
  let abrufGescheitert = false;
  let offen = { eigeneOffen: null, ungeprueft: null, ohneKarte: [], ungeprueftOhneKarte: [], juengsterCommit: null, juengsterCommitZeit: null };
  let abbruch = anzeige.status?.abbruch ?? null;
  const melden = (ergebnis, felder = {}) => {
    const stand = {
      ok: true, ergebnis, commit: null, zweig, mitBuildDienst, karten: [], jobs: [], adresse: null, sicherheit: null, codeReview: null, kitStand, handgriff: null, ursache: null,
      grund: null, wartend: null, abrufGescheitert, ...offen, abbruch, ...PRUEFSTAND_LEER, ...anzeige, ...felder,
    };
    stand.naechsterSchritt = naechsterSchritt({ ...stand, mainBranch, kommando });
    stand.meldung = standMeldung(stand);
    delete stand.reparatur;
    delete stand.reparaturAngehalten;
    delete stand.reparaturMensch;
    delete stand.nurCodeReview;
    return stand;
  };

  const abruf = abrufFahren(repoRoot, u);
  abrufGescheitert = abruf.gescheitert === true;
  if (abruf.ursache) return melden("nicht-lesbar", { ursache: abruf.ursache });
  if (gitIm(repoRoot, ["rev-parse", "--verify", "-q", basis]).status !== 0) return melden("nicht-geprueft", { ursache: t("psBasisFehlt", { haupt: mainBranch }) });

  // Herausgenommene Karten fehlen nicht (Issue #2701, E7).
  const aus = await ausgelasseneCommits({ repoRoot, config, teil, basis, mainBranch, u, status: anzeige.status });
  const offenJeFremdem = teil.fremdeZweige(repoRoot, config?.pushPruefung?.zweig, zweig)
    .map((ref) => ({ ref, commits: fehlendePatches(repoRoot, teil, basis, ref, aus) }));
  const fremde = offenJeFremdem.filter(({ commits }) => commits.length > 0).map(({ ref }) => ref);
  const eigeneOffen = fehlendePatches(repoRoot, teil, basis, mainBranch, aus);
  if (u.nurStatus) anzeige.unveroeffentlicht = unveroeffentlichtErmitteln({ repoRoot, teil, basis, aus, offen: [{ ref: mainBranch, commits: eigeneOffen }, ...offenJeFremdem] });
  const { karten, ohneKarte } = teil.buendelErmitteln(repoRoot, { basis, commit: mainBranch });
  const juengster = eigeneOffen.at(-1)?.commit;
  offen = {
    eigeneOffen: eigeneOffen.length, ungeprueft: eigeneOffen.length, ohneKarte, juengsterCommit: juengster ?? null,
    juengsterCommitZeit: juengster ? gitOk(repoRoot, ["show", "-s", "--format=%cI", juengster]) : null,
  };
  if (eigeneOffen.length === 0 && fremde.length === 0) return melden("nichts", { ursache: t("psNichts", { haupt: mainBranch }) });

  const status = anzeige.status ?? teil.statusLesen(repoRoot);
  abbruch = status.abbruch ?? null;
  const pruefung = status.pruefung ?? null;
  const commit = commitDa(repoRoot, pruefung?.commit) ? pruefung.commit : null;
  const eigeneFehlen = commit ? fehlendePatches(repoRoot, teil, commit, mainBranch, aus) : eigeneOffen;
  offen.ungeprueft = eigeneFehlen.length;
  const { ohneKarte: ungeprueftOhneKarte, grund } = ungeprueftOhneKarteErmitteln({ repoRoot, teil, commit, eigeneFehlen, fremde, basis, aus });
  offen.ungeprueftOhneKarte = ungeprueftOhneKarte;
  // Der Grund an `nicht-geprueft` und `unvollstaendig`: ohne Karte, sonst in Pro mit Build-Dienst die ausstehende volle Pruefung (Issue #3246).
  // Wartend sind die Karten, die der gepruefte Stand nicht traegt; ein Ausfall oder Abbruch an ihm behaelt seine Meldung.
  const grundFelder = () => {
    if (grund === "ohne-karte" || vollePruefungVonSelbstIn(teil, config, repoRoot)) return { grund };
    const wartendeKarten = wartendeKartenErmitteln({ repoRoot, teil, oben: commit ?? basis, refs: [mainBranch, ...fremde], aus });
    return wartendeKarten.length > 0 ? { grund: VOLLE_PRUEFUNG_STEHT_AUS, wartend: { karten: wartendeKarten, dauer: dauerText(pruefung) } } : { grund };
  };
  const neuPruefen = (commits, felder) => {
    const lauf = teil.pruefungLaeuft(repoRoot, { lebt: u.lebt });
    if (lauf.laeuft) return melden("laeuft", { commit, karten, ursache: t("psNachlauf", { pid: lauf.pid, commits: commitListe(commits) }) });
    return melden("nicht-geprueft", { commit, karten, ...felder, ...grundFelder() });
  };
  if (eigeneFehlen.length > 0) return neuPruefen(eigeneFehlen, { ursache: t("psUngeprueft", { commits: commitListe(eigeneFehlen) }) });

  // Traegt der gepruefte Stand einen inzwischen herausgenommenen Patch, gilt er nicht mehr (Issue #2814).
  const enthalten = await enthalteneAusgelassene({ repoRoot, commit, basis, aus });
  if (enthalten.length > 0) return neuPruefen(enthalten, { ursache: t("psHerausgenommenEnthalten", { commit: kurz(commit), commits: commitListe(enthalten) }) });

  const [ergebnis, felder] = await geprueftenCommitBeurteilen({ repoRoot, config, teil, status, commit, fremde, basis, mainBranch, u, aus });
  const mitPruefstand = { ...felder, ...pruefstandFelder(teil, status, pruefung?.zweig ?? zweig) };
  return melden(ergebnis, GRUND_ERGEBNISSE.includes(ergebnis) ? { ...mitPruefstand, ...grundFelder() } : mitPruefstand);
}

// Die Felder des Berichts zum Veroeffentlichen ohne Pruefung (Issue #3068, `ohneMessdaten` seit Issue #3141): leer.
const PRUEFSTAND_LEER = Object.freeze({ herkunft: [], abdeckung: null, einrichtungsfehler: [], ohneMessdaten: [], wiederholung: null, entscheidung: null, pruefstandZeilen: [] });

/**
 * Herkunft je Pruefung, die zusammengesetzte Testabdeckung, Einrichtungsfehler, Wiederholung und, waehrend
 * die Pruefung laeuft, was neu laeuft und was behaelt (Issue #3068, Plan #3056, E6 bis E9), aus dem
 * Pro-Teil `pruefstandBericht`; ein Pro-Teil ohne ihn liefert die leeren Felder.
 */
function pruefstandFelder(teil, status, zweig) {
  if (typeof teil.pruefstandBericht !== "function") return {};
  const laeufe = Array.isArray(status.laeufe?.[zweig]) ? status.laeufe[zweig] : [];
  const { zeilen, ...bericht } = teil.pruefstandBericht({ pruefung: status.pruefung ?? null, laeufe });
  return { ...bericht, pruefstandZeilen: zeilen };
}

// Die Ergebnisse, an denen eine wartende Aenderung ohne Karte (E12) oder die ausstehende volle Pruefung
// (Issue #3246, Plan #3219 E6) als `grund` steht.
const GRUND_ERGEBNISSE = Object.freeze(["nicht-geprueft", "unvollstaendig"]);

/**
 * Der Grund, solange fertige Karten in Pro mit Build-Dienst ohne gruenes volles Urteil warten (Fachplan
 * #3217, Kriterium 12; Plan #3219 E6): kein neuntes Ergebnis, sondern ein Grund an `nicht-geprueft` und
 * `unvollstaendig`. Dazu steht `wartend` mit den Karten und der voraussichtlichen Dauer.
 */
export const VOLLE_PRUEFUNG_STEHT_AUS = "volle-pruefung-steht-aus";

/** Die Karten als `#11, #12`. */
const kartenListe = (karten) => karten.map((k) => `#${k}`).join(", ");

/**
 * Startet die volle Pruefung je Karte von selbst (Plan #3219 E1)? Nur in Pro mit Build-Dienst nicht;
 * ein Pro-Teil ohne die Frage gilt wie bisher als ja. Pro oder Community liest es an `repoRoot`.
 */
function vollePruefungVonSelbstIn(teil, config, repoRoot) {
  if (typeof teil.vollePruefungVonSelbst !== "function") return true;
  return teil.vollePruefungVonSelbst(config ?? {}, { wurzel: repoRoot }) !== false;
}

/** Die Karten aus den Betreffen von `commits`, je einmal, nach Nummer. */
function kartenDerCommits(teil, commits) {
  const karten = new Set(commits.map(({ betreff }) => teil.karteAusBetreff(betreff)).filter((karte) => karte !== null).map(String));
  return [...karten].sort((a, b) => Number(a) - Number(b) || a.localeCompare(b));
}

/**
 * Was gegen `basis` noch unveroeffentlicht ist, als `{ karten, zweige }` (Issue #4120): aus `offen`, je
 * Zweig `{ ref, commits }`. Die Commits herausgenommener Karten unter `aus` fehlen dort, sind aber nicht
 * veroeffentlicht; nur mit ihnen wird neu gelesen, sonst kostet die Anzeige keinen weiteren git-Aufruf.
 */
function unveroeffentlichtErmitteln({ repoRoot, teil, basis, aus, offen }) {
  const alle = aus.size === 0 ? offen : offen.map(({ ref }) => ({ ref, commits: fehlendePatches(repoRoot, teil, basis, ref) }));
  return {
    karten: kartenDerCommits(teil, alle.flatMap(({ commits }) => commits)),
    zweige: alle.filter(({ commits }) => commits.length > 0).map(({ ref }) => ref),
  };
}

/**
 * Die Karten der Commits von `refs`, deren Patch `oben` nicht traegt (Release-Commits und herausgenommene
 * Karten unter `aus` ausgenommen), je Karte einmal, nach Nummer: die eigenen Karten im Hauptzweig und die
 * des anderen Rechners aus seinen Pruef- und Uebertragungszweigen (`fremdeZweige`, Plan #3219 E3).
 */
function wartendeKartenErmitteln({ repoRoot, teil, oben, refs, aus }) {
  return kartenDerCommits(teil, refs.flatMap((ref) => fehlendePatches(repoRoot, teil, oben, ref, aus)));
}

/**
 * Die voraussichtliche Dauer der vollen Pruefung aus der bestehenden Schaetzung `erwarteteDauer` der
 * Statusdatei (Plan #3219 E7, wie `push main` sie bei `laeuft` zeigt); ohne Wert „Dauer noch unbekannt“.
 */
function dauerText(pruefung) {
  const schaetzung = pruefung?.entscheidung?.erwarteteDauer;
  if (typeof schaetzung?.dauer !== "string" || schaetzung.dauer === "") return t("psDauerUnbekannt");
  return schaetzung.unvollstaendig === true ? t("psDauerUnvollstaendig", { dauer: schaetzung.dauer }) : schaetzung.dauer;
}

/**
 * Die ungeprueften Commits ohne Karte (E12, E13): aus `eigeneFehlen`, den fremden Pruefzweigen und
 * `basis`, jeweils was der gepruefte `commit` nicht enthaelt (ohne ihn: was `basis` nicht enthaelt).
 * `grund` ist `"ohne-karte"`, wenn es ungepruefte Commits gibt und keiner eine Karte nennt.
 */
function ungeprueftOhneKarteErmitteln({ repoRoot, teil, commit, eigeneFehlen, fremde, basis, aus }) {
  const oben = commit ?? basis;
  const alle = new Map();
  for (const c of [
    ...eigeneFehlen,
    ...fremde.flatMap((ref) => fehlendePatches(repoRoot, teil, oben, ref, aus)),
    ...(commit ? fehlendePatches(repoRoot, teil, commit, basis, aus) : []),
  ]) if (!alle.has(c.commit)) alle.set(c.commit, c);
  const ohneKarte = [...alle.values()].filter(({ betreff }) => teil.karteAusBetreff(betreff) === null);
  return { ohneKarte, grund: alle.size > 0 && ohneKarte.length === alle.size ? "ohne-karte" : null };
}

/**
 * Der Aufruf `publish-state`: laedt den Pro-Teil `card-check` und den Runner fuer den Kit-Stand.
 * In Community gibt es keinen geprueften Stand (`ergebnis: null`), und `push main` prueft selbst.
 * Den Kit-Stand nennt das Kommando zusaetzlich als Zeile vor der JSON-Zeile (E16).
 */
async function veroeffentlichungsStandAufruf(repoRoot, cliArgs = []) {
  // `--no-fetch` (Issue #2686, Plan #2579, E9): Nach einem Hook des Projekts hat der Skill `origin`
  // mit git in der Sandbox geholt; der Stand wird dann ohne eigenen Abruf gelesen.
  if (cliArgs.some((a) => a !== "--no-fetch")) throw new Error(t("publishStateForm"));
  const umgebung = cliArgs.includes("--no-fetch") ? { abruf: "ohne" } : {};
  const teil = await kartenpruefungLaden(repoRoot);
  if (!teil) {
    return {
      ok: true, ergebnis: null, commit: null, zweig: null, karten: [], jobs: [], adresse: null, sicherheit: null, codeReview: null, kitStand: null, handgriff: null,
      ursache: null, naechsterSchritt: t("poCommunity"), meldung: null,
    };
  }
  const runner = await runnerLaden(repoRoot);
  const stand = await veroeffentlichungsStand({ repoRoot, config: configMitPersoenlichem(repoRoot), teil, kit: runner, umgebung });
  if (stand.kitStand?.zeile) process.stdout.write(`${stand.kitStand.zeile}\n`);
  return stand;
}

// --- Das Code-Review vor dem Push (Issue #2843, Plan #2837 E2, E3, E13) ---

/** Die Ablage von `code-review-run`; SYNC: CODE_REVIEW_DATEI in kit/night/codereview.mjs. */
const CODE_REVIEW_ABLAGE = [".claude", "code-review.json"];

/**
 * `push main` samt Code-Review dauert hoechstens so lange (Fachplan #2834, Kriterium 12; #2142):
 * `checkLimits.codeReviewMin`, Vorgabe 30 Minuten (Issue #2955).
 */
const pushMainFristMs = (config) => codeReviewFristMs(config);

/** Die Reserve fuer Push und Folgeschritte, die das Code-Review in `push main` nicht verbraucht (E3). */
const PUSH_RESERVE_MS = 60_000;

/** Die eigene Frist des Code-Reviews auf dem vollen Weg (E3): dieselbe Einstellung (Issue #2955). */
const vollerWegFristMs = (config) => codeReviewFristMs(config);

/** Der Inhalt der Ablage; fehlt sie oder ist sie unlesbar, ein leeres Objekt. */
function codeReviewAblageLesen(pfad) {
  try {
    const daten = JSON.parse(readFileSync(pfad, "utf-8"));
    return daten && typeof daten === "object" && !Array.isArray(daten) ? daten : {};
  } catch {
    return {};
  }
}

/** Setzt `anlauf` in der Ablage, die uebrigen Felder bleiben; ueber eine Zwischendatei geschrieben. */
function anlaufSchreiben(pfad, anlauf) {
  const neu = { ...codeReviewAblageLesen(pfad), anlauf };
  mkdirSync(dirname(pfad), { recursive: true });
  const zwischen = `${pfad}.${process.pid}.tmp`;
  writeFileSync(zwischen, `${JSON.stringify(neu, null, 2)}\n`, "utf-8");
  renameSync(zwischen, pfad);
}

/**
 * Der Anlauf dieses Aufrufs (E13): Ein Anlauf ist ein `code delivery begin` von `push main`; seine
 * Kennung ist die der Freigabe. Traegt die Ablage schon einen Anlauf mit dieser Kennung, ist das ein
 * weiterer Versuch desselben Anlaufs, mit dessen Beginn und Kosten; sonst beginnt ein neuer. Ohne
 * Freigabe ist jeder Aufruf ein eigener Anlauf.
 */
function anlaufBestimmen({ vorher, versuch, jetzt }) {
  const beginn = new Date(jetzt).toISOString();
  const kennung = versuch?.versuch ?? `${beginn}-code-review`;
  if (vorher?.kennung === kennung) return { ...vorher };
  return { kennung, beginn, frist: null, kosten: 0, versuche: 0 };
}

/**
 * Das Ende der Frist in Millisekunden (E3; einstellbar seit Issue #2955): mit `voll` die Frist
 * `checkLimits.codeReviewMin` (Vorgabe 30 Minuten) ab dem Beginn des Anlaufs; sonst dieselbe Frist
 * nach dem Zeitpunkt aus `code delivery begin`, abzueglich einer Minute fuer Push und Folgeschritte.
 * Ohne lesbare Freigabe gilt der Beginn des Anlaufs als Beginn von `push main`. Liegt das gruene
 * Urteil der Pruefung je Karte fuer den Commit (`urteilMs`) spaeter, zaehlt die Frist ab ihm: Dann
 * hat `push main` die volle Pruefung selbst gestartet und auf sie gewartet (Issue #3322).
 */
function fristEnde({ anlauf, versuch, voll, config, urteilMs = null }) {
  if (voll) return Date.parse(anlauf.beginn) + vollerWegFristMs(config);
  const begonnen = Date.parse(versuch?.zeitpunkt ?? "");
  const beginn = Number.isNaN(begonnen) ? Date.parse(anlauf.beginn) : begonnen;
  const bezug = Number.isFinite(urteilMs) ? Math.max(beginn, urteilMs) : beginn;
  return bezug + pushMainFristMs(config) - PUSH_RESERVE_MS;
}

/**
 * Der Zeitpunkt des juengsten gruenen Urteils der Pruefung je Karte fuer `commit` in Millisekunden,
 * aus `pruefungen[]` der Statusdatei, die auch `publish-state` liest (Issue #3322): das Feld `ende`
 * eines Eintrags mit `ergebnis: "gruen"` und genau diesem Commit. Ohne Pro-Teil, ohne lesbare
 * Statusdatei oder ohne lesbaren Zeitpunkt `null`; dann gilt allein der Beginn von `push main`.
 */
async function gruenesUrteilMs(repoRoot, commit) {
  const teil = await kartenpruefungLaden(repoRoot);
  let pruefungen;
  try {
    pruefungen = teil?.statusLesen(repoRoot).pruefungen;
  } catch {
    return null;
  }
  const zeiten = (Array.isArray(pruefungen) ? pruefungen : [])
    .filter((p) => p?.ergebnis === "gruen" && p.commit === commit)
    .map((p) => Date.parse(p.ende ?? ""))
    .filter(Number.isFinite);
  return zeiten.length > 0 ? Math.max(...zeiten) : null;
}

/**
 * Das Urteil der Pruefung fuer den Auftrag der Auftragstreue (Issue #3197): so frisch wie in
 * `publish-state` vom Build-Dienst am Commit gelesen, als `{ pruefung }` fuer `stand`. Nach einer
 * Wiederholung der roten Jobs im Build-Dienst bleibt die Statusdatei rot; ihr Urteil gilt dann nicht
 * mehr. Liefert der Build-Dienst kein `gruen` oder `rot` (nicht lesbar, laufend), ist `pruefung`
 * `null`, und der Auftrag nennt „kein Urteil“. Ohne Build-Dienst — ohne Pro-Teil, ohne lesbare
 * Statusdatei oder ohne Pruefzweig — `{}`: Dann greift der Rueckgriff auf die Statusdatei in
 * `pruefungZumStand` (kit/night/codereview.mjs).
 */
async function pruefungFuerCodeReview({ repoRoot, config, commit, u }) {
  const teil = await kartenpruefungLaden(repoRoot);
  if (!teil) return {};
  let gespeichert;
  try {
    gespeichert = teil.statusLesen(repoRoot).pruefung;
  } catch {
    return {};
  }
  if (!gespeichert?.zweig) return {};
  const urteil = await urteilAmCommit({ repoRoot, config, teil, pruefung: gespeichert, commit, u });
  if (!["gruen", "rot"].includes(urteil.ergebnis)) return { pruefung: null };
  return { pruefung: { urteil: urteil.ergebnis, commit, adresse: urteil.adresse ?? null } };
}

/** Board, Code-Host, Pruefer und Uhr des Code-Reviews; fuer Tests ersetzbar. */
async function codeReviewUmgebung(teil, umgebung) {
  return {
    tracker: async (cfg) => (await import(new URL("./board/adapter.mjs", import.meta.url).href)).resolveTracker(cfg),
    codeHost: async (cfg) => (await import(new URL("./board/adapter.mjs", import.meta.url).href)).resolveCodeHost(cfg),
    issueReview: teil?.issueReviewStarten,
    sicherheitMaxZeichen: teil?.SICHERHEIT_MAX_ZEICHEN,
    jetzt: Date.now,
    melden: (zeile) => process.stderr.write(`${zeile}\n`),
    ...umgebung,
  };
}

/**
 * Das Code-Review vor dem Push (Issue #2843, Plan #2837 E2, E3, E13): `codeReviewPruefen` auf
 * `commit` ab dem Commit von `origin/<mainBranch>`, mit der Frist nach E3 und dem Kostenzaehler des
 * Anlaufs gegen `night.chain.costUsd`. Ablage `.claude/code-review.json` mit `codeReview`, `anlauf`
 * (`kennung`, `beginn`, `frist` als Zeitpunkt, `kosten`, `versuche`) und `laeufe`, jeder Eintrag mit
 * der Kennung seines Anlaufs. Rueckgabe `{ ok, codeReview, anlauf }`; `codeReview` wie in
 * `publish-state`, seine Laeufe nur die dieses Anlaufs.
 */
export async function codeReviewAnlauf({ repoRoot, config, commit, voll = false, mitJa = false, umgebung = {} }) {
  const u = await codeReviewUmgebung(null, umgebung);
  // Ein Pro-Teil: In Community und ohne ihn gibt es kein Code-Review (test/kit-ohne-pro-importe.test.mjs).
  if (!(await proTeilVerfuegbar("card-check", repoRoot))) return { ok: true, codeReview: null };
  const pro = await import(new URL("./night/codereview.mjs", import.meta.url).href).catch(() => null);
  if (!pro) return { ok: true, codeReview: null };
  const { codeReviewPruefen } = pro;
  const mainBranch = config?.mainBranch || "main";
  const basis = gitIm(repoRoot, ["rev-parse", "--verify", "-q", `origin/${mainBranch}^{commit}`]);
  if (basis.status !== 0) throw new Error(t("crBasisFehlt", { haupt: mainBranch }));
  const basisCommit = basis.stdout.trim();
  const pfad = join(repoRoot, ...CODE_REVIEW_ABLAGE);
  if (mitJa) return mitJaVermerken({ repoRoot, config, commit, basisCommit, pfad, u });
  const versuch = versuchLesen(repoRoot);
  const anlauf = anlaufBestimmen({ vorher: codeReviewAblageLesen(pfad).anlauf, versuch: versuch?.stage === "push" ? versuch : null, jetzt: u.jetzt() });
  const urteilMs = voll ? null : await gruenesUrteilMs(repoRoot, commit);
  const ende = fristEnde({ anlauf, versuch: versuch?.stage === "push" ? versuch : null, voll, config, urteilMs });
  anlauf.frist = new Date(ende).toISOString();
  anlauf.versuche += 1;
  anlaufSchreiben(pfad, anlauf);
  const urteil = await pruefungFuerCodeReview({ repoRoot, config, commit, u });
  const ergebnis = await codeReviewPruefen({
    repoRoot, config, stand: { commit, basis: basisCommit, ...urteil }, melden: u.melden, u,
    fristMs: ende - u.jetzt(), kosten: { verbraucht: anlauf.kosten }, ablage: CODE_REVIEW_ABLAGE.join("/"),
    laufFeld: "laeufe", laufZusatz: { anlauf: anlauf.kennung },
  });
  anlauf.kosten = Math.round((ergebnis.kosten?.verbraucht ?? anlauf.kosten) * 1e6) / 1e6;
  anlaufSchreiben(pfad, anlauf);
  const ablage = codeReviewAblageLesen(pfad);
  const status = { codeReview: ablage.codeReview, codeReviewLaeufe: ablage.laeufe };
  const codeReview = codeReviewFeld({ status, commit, config, basisCommit, anlauf: anlauf.kennung });
  const kommentar = await anKartenMelden({ repoRoot, config, commit, basisCommit, ablage, codeReview, u });
  return { ok: true, codeReview, anlauf, ...kommentar, ...gemeldetSchreiben({ repoRoot, codeReview, u }) };
}

/**
 * Schreibt die Eintraege `codeReview.gemeldet` in die Sammelmeldung des Laufs, ueber
 * `node .claude/kit/board.mjs notice add --file <json>` (Issue #2894, Plan #2858 E10): Ein Fund
 * KRITISCH, der nicht die Sicherheit betrifft, und ein Ausfall fragen nicht, sie werden gemeldet.
 * Ein Fehler dabei haelt nichts an und wird gemeldet. `u.notieren` ersetzt den Aufruf in Tests.
 * Rueckgabe `{ gemeldet }` mit der Zahl der geschriebenen Eintraege, ohne Eintraege `{}`.
 */
function gemeldetSchreiben({ repoRoot, codeReview, u }) {
  const eintraege = Array.isArray(codeReview?.gemeldet) ? codeReview.gemeldet : [];
  if (eintraege.length === 0) return {};
  const notieren = u.notieren ?? ((liste) => noticeAdd(repoRoot, liste));
  let r;
  try {
    r = notieren(eintraege);
  } catch (err) {
    r = { ok: false, zeile: ersteZeileVon(err.message) };
  }
  if (r?.ok) return { gemeldet: eintraege.length };
  u.melden(t("crNoticeFehler", { n: eintraege.length, fehler: r?.zeile || "?" }));
  return { gemeldet: 0 };
}

/** `board.mjs notice add` mit den Eintraegen in einer Datei ausserhalb des Projekts; Rueckgabe wie `kitKommando`. */
function noticeAdd(repoRoot, eintraege) {
  const ordner = mkdtempSync(join(tmpdir(), "kit-code-review-"));
  try {
    const datei = join(ordner, "eintraege.json");
    writeFileSync(datei, `${JSON.stringify(eintraege, null, 2)}\n`, "utf-8");
    return kitKommando(repoRoot, "board.mjs", ["notice", "add", "--file", datei]);
  } finally {
    rmSync(ordner, { recursive: true, force: true });
  }
}

/**
 * Der Vermerk nach einem Veroeffentlichen mit `ja` (Issue #2844, Plan #2837 E10): `veroeffentlichtMitJa`
 * in der Ablage mit dem Ergebnis, gegen das veroeffentlicht wurde, und der Kommentar an den gelesenen
 * Karten mit dem Vermerk. Startet kein Code-Review.
 */
async function mitJaVermerken({ repoRoot, config, commit, basisCommit, pfad, u }) {
  const vorher = codeReviewAblageLesen(pfad);
  const status = { codeReview: vorher.codeReview, codeReviewLaeufe: vorher.laeufe };
  const kennung = vorher.anlauf?.kennung ?? null;
  const codeReview = codeReviewFeld({ status, commit, config, basisCommit, anlauf: kennung });
  const vermerk = { ergebnis: codeReview.ergebnis, commit, anlauf: kennung, zeitpunkt: new Date(u.jetzt()).toISOString() };
  const neu = { ...vorher, veroeffentlichtMitJa: vermerk };
  mkdirSync(dirname(pfad), { recursive: true });
  const zwischen = `${pfad}.${process.pid}.tmp`;
  writeFileSync(zwischen, `${JSON.stringify(neu, null, 2)}\n`, "utf-8");
  renameSync(zwischen, pfad);
  const kommentar = await anKartenMelden({ repoRoot, config, commit, basisCommit, ablage: neu, codeReview, u, mitJa: vermerk });
  return { ok: true, codeReview, anlauf: vorher.anlauf ?? null, veroeffentlichtMitJa: vermerk, ...kommentar };
}

/** Der Satz fuer den PO zum Ergebnis des Code-Reviews vor dem Veroeffentlichen. */
const KOMMENTAR_SATZ = Object.freeze({ gruen: "ckGruen", rot: "ckRot", ausfall: "ckAusfall", entfallen: "ckEntfallen" });

/**
 * Der Kommentar `## Code-Review vor dem Veroeffentlichen` (Issue #2844, Plan #2837 E10; Fachplan
 * #2834, Kriterium 5): fuer den PO das Ergebnis in einem Satz, nach einem `ja` der Vermerk dazu;
 * in den Einzelheiten Ergebnis und Grund, Funde je Stufe, Pruefer, Autor-Modelle, Dauer und Kosten
 * des juengsten Laufs dieses Anlaufs, fruehere Versuche des Anlaufs als Zahl und der gelesene Stand.
 */
export function codeReviewKommentar({ codeReview, lauf, anlauf, karten, basisCommit, mitJa = null }) {
  const ergebnis = codeReview?.ergebnis ?? null;
  const was = [t(KOMMENTAR_SATZ[ergebnis] ?? "ckKeines"), mitJa ? t("ckMitJa") : null].filter(Boolean).join(" ");
  const funde = lauf?.funde ?? {};
  const z = [
    t("ckErgebnis", { ergebnis: ergebnis ?? t("ckKeinesErgebnis") }),
    codeReview?.grund && ergebnis !== "gruen" ? t("ckGrund", { grund: codeReview.grund }) : null,
    lauf ? t("ckFunde", { kritisch: funde.KRITISCH ?? 0, wichtig: funde.WICHTIG ?? 0, hinweis: funde.HINWEIS ?? 0 }) : null,
    codeReview?.kritisch?.length ? t("ckKritisch", { funde: codeReview.kritisch.join("; ") }) : null,
    ...(lauf ? laufZeilen(lauf) : []),
    t("ckVersuche", { n: Math.max(0, (anlauf?.versuche ?? 1) - 1) }),
    t("ckGelesen", { commit: kurz(codeReview?.commit), basis: kurz(basisCommit), karten: karten.map((k) => `#${k}`).join(", ") || "-" }),
    mitJa ? t("ckVermerkMitJa", { ergebnis: mitJa.ergebnis ?? t("ckKeinesErgebnis") }) : null,
    vermerktListe(codeReview) ? t("ckVermerkt", { funde: vermerktListe(codeReview) }) : null,
    ...vermerkeZeilen(codeReview),
  ].filter(Boolean);
  const kopf = namen ? namen.markerName("codeReviewVorVeroeffentlichen", namen.prozessSprache()) : "## Code-Review vor dem Veröffentlichen";
  return meldungBauen({ kopf, was, handlungen: [], einzelheiten: z.join("\n"), ziel: "board" });
}

/**
 * Der Ausgang je Vermerk als `Vermerkte Funde: <kennung> an #N: <ausgang>; …` (Issue #2993, Plan #2669
 * A12) und, bleibt einer offen, weil die Suche nichts lieferte, fehlt oder scheiterte, eine Zeile dazu.
 */
function vermerkeZeilen(codeReview) {
  const vermerke = Array.isArray(codeReview?.vermerke) ? codeReview.vermerke : [];
  if (vermerke.length === 0) return [];
  const funde = vermerke.map((v) => t("vermerkAusgang", { kennung: v.kennung ?? "?", baut: v.baut ?? "?", ausgang: v.ausgang ?? "?" })).join("; ");
  const suche = codeReview.vermerkSuche?.ergebnis;
  const offen = vermerke.some((v) => v.ausgang === "offen") && suche && suche !== "treffer";
  return [t("ckVermerke", { funde }), offen ? t(`ckVermerkSuche_${suche}`, { grund: codeReview.vermerkSuche.grund ?? "?" }) : null];
}

/**
 * Die vermerkten Funde eines Ergebnisses als `<kennung> — vermerkt, baut #N; …` (Issue #2992, Plan
 * #2669 A11); ohne vermerkten Fund `null`.
 */
function vermerktListe(codeReview) {
  const vermerkt = Array.isArray(codeReview?.vermerkt) ? codeReview.vermerkt : [];
  return vermerkt.length > 0 ? vermerkt.map((v) => t("vermerktFund", { kennung: v.kennung ?? "?", baut: v.baut ?? "?" })).join("; ") : null;
}

/** Pruefer, Autor-Modelle, Dauer und Kosten eines Laufs fuer den Kommentar. */
const laufZeilen = (lauf) => [
  // Ein aelterer Eintrag der Ablage kann den Aufruf aus `reviewCommand` tragen (Issue #2853).
  t("ckPruefer", { pruefer: prueferFuerBoard(lauf.pruefer) ?? "?" }),
  t("ckAutoren", { autoren: (lauf.autoren ?? []).join(", ") || "?" }),
  t("ckDauer", { sekunden: Math.round((lauf.dauerMs ?? 0) / 1000) }),
  typeof lauf.kostenUsd === "number" ? t("ckKosten", { usd: lauf.kostenUsd.toFixed(2) }) : t("ckKostenOffen"),
];

/**
 * Schreibt den Kommentar `## Code-Review vor dem Veroeffentlichen` an jede Karte, deren Stand das
 * Code-Review gelesen hat: die Karten der Commits von `basisCommit` bis `commit`, wie im Auftrag des
 * Pruefers. Ein Fehler am Board haelt nichts an; er steht in `kommentarFehler` und wird gemeldet.
 * Rueckgabe `{ kommentiert, kommentarFehler }`.
 */
async function anKartenMelden({ repoRoot, config, commit, basisCommit, ablage, codeReview, u, mitJa = null }) {
  const fehler = [];
  const kommentiert = [];
  if (!(await proTeilVerfuegbar("card-check", repoRoot))) return { kommentiert, kommentarFehler: fehler };
  const teil = await import(new URL("./night/kartenpruefung.mjs", import.meta.url).href).catch(() => null);
  if (!teil) return { kommentiert, kommentarFehler: fehler };
  let karten;
  try {
    karten = teil.buendelErmitteln(repoRoot, { basis: basisCommit, commit }).karten.map(String);
  } catch (err) {
    fehler.push({ karte: null, fehler: ersteZeileVon(err.message) });
    return { kommentiert, kommentarFehler: fehler };
  }
  if (karten.length === 0) return { kommentiert, kommentarFehler: fehler };
  const kennung = ablage.anlauf?.kennung ?? null;
  const laeufe = (Array.isArray(ablage.laeufe) ? ablage.laeufe : []).filter((l) => l?.commit === commit && (kennung === null || l.anlauf === kennung));
  const text = codeReviewKommentar({ codeReview, lauf: laeufe.at(-1) ?? null, anlauf: ablage.anlauf, karten, basisCommit, mitJa });
  const kopf = text.split("\n")[0];
  let tracker;
  try {
    tracker = await u.tracker(config);
  } catch (err) {
    tracker = null;
    fehler.push({ karte: null, fehler: ersteZeileVon(err.message) });
  }
  for (const karte of karten) {
    if (!tracker) break;
    try {
      await tracker.commentIssue(karte, text);  // eslint-disable-line no-await-in-loop -- NOSONAR S9382: Board-Schreibzugriffe nacheinander, die API drosselt
      kommentiert.push(karte);
    } catch (err) {
      fehler.push({ karte, fehler: ersteZeileVon(err.message) });
    }
  }
  for (const f of fehler) u.melden(t("ckBoard", { kopf, karte: f.karte ?? karten.join(", #"), fehler: f.fehler }));
  return { kommentiert, kommentarFehler: fehler };
}

const ersteZeileVon = (text) => String(text ?? "").split("\n")[0];

/**
 * Der Aufruf `code-review-run --commit <sha> [--full]` (Issue #2843): laedt den Pro-Teil
 * `card-check`, in Community `codeReview: null` ohne jeden Start. `--full` ist der volle Weg von
 * `push main` mit eigenen 10 Minuten. Die Config traegt die erlaubten persoenlichen Felder aus
 * `workflow.config.local.json`, darunter `toolbox.tokenFile` (Issue #2859). `ersatz` ersetzt Board,
 * Pruefer und Uhr fuer Tests.
 */
export async function codeReviewAnlaufAufruf(repoRoot, cliArgs, ersatz = {}) {
  const angabe = flagWert(cliArgs, "--commit");
  if (!angabe || angabe.startsWith("--")) throw new Error(t("crOhneCommit"));
  const rest = cliArgs.filter((a, i) => !["--full", "--published-with-yes", "--commit"].includes(a) && cliArgs[i - 1] !== "--commit");
  if (rest.length > 0) throw new Error(t("crRunForm", { argumente: rest.join(" ") }));
  const teil = await kartenpruefungLaden(repoRoot);
  if (!teil) return { ok: true, codeReview: null };
  const commit = gitOk(repoRoot, ["rev-parse", "--verify", `${angabe}^{commit}`]);
  const umgebung = await codeReviewUmgebung(teil, ersatz);
  return codeReviewAnlauf({
    repoRoot, config: configMitPersoenlichem(repoRoot), commit, voll: cliArgs.includes("--full"), mitJa: cliArgs.includes("--published-with-yes"), umgebung,
  });
}

/**
 * Der letzte Veroeffentlichungslauf fuer die Anzeige neben „Veröffentlichen möglich“ (Issue #3565), wenn er
 * ohne Veroeffentlichung endete, aus `.claude/publish-run.json`; nur zu einem gruenen Stand, sonst `null`.
 * Er ergaenzt die Anzeige nur: Ein Fehler beim Lesen laesst sie, wie sie ohne ihn waere.
 */
async function letzterLaufLesen(repoRoot, stand) {
  if (stand.ergebnis !== "gruen" || !stand.commit) return null;
  try {
    return (await laufLaden(repoRoot))?.laufOhneVeroeffentlichung(repoRoot, { commit: stand.commit, zeitpunkt: stand.status?.pruefung?.zeitpunkt ?? null }) ?? null;
  } catch {
    return null;
  }
}

/**
 * Der Aufruf `card-check-state [--fetch]` (Issue #2315, Plan #2309, E3 bis E5): der Pruefstand fuer
 * Sitzungszeile und Desktop-App, immer aus der Statusdatei. Ohne Pro-Teil endet er vor jedem
 * Git-Aufruf. `--fetch` holt `origin` mit Zeitlimit, ausser eine lebende Pruefung haelt die Sperre:
 * Ein paralleler Abruf koennte ihren stoeren. Eine unlesbare Statusdatei ist „nicht geprueft“; jeder
 * andere Fehler geht weiter.
 */
async function pruefstandAufruf(cliArgs) {
  const teil = await kartenpruefungLaden();
  if (!teil) return { ok: true, zustand: null };
  const repoRoot = repoWurzel();
  const config = configMitPersoenlichem(repoRoot);
  const jetzt = Date.now();
  try {
    const abruf = cliArgs.includes("--fetch") && !teil.pruefungLaeuft(repoRoot).laeuft ? "versuch" : "ohne";
    const stand = await veroeffentlichungsStand({ repoRoot, config, teil, umgebung: { abruf, nurStatus: true } });
    return { ok: true, ...teil.pruefanzeigeBauen({ stand, letzterLauf: await letzterLaufLesen(repoRoot, stand), jetzt }) };
  } catch (err) {
    if (statusLesbar(teil, repoRoot)) throw err;
    const stand = { ergebnis: "nicht-geprueft", zweig: teil.eigenerPruefzweig(config), ursache: err.message, statusUnlesbar: true };
    return { ok: true, ...teil.pruefanzeigeBauen({ stand, status: {}, lauf: { laeuft: false }, jetzt }) };
  }
}

/**
 * Der Nachweis eines Stands fuer `merge production` (Issue #3070, Plan #3056 E6): Ist die Pruefung
 * je Karte der Statusdatei gruen und traegt der uebernommene `commit` ihren Stand (`enthaelt`, beim
 * Aufruf `gleicherGepruefterStand`: abstammend und mit demselben Dateibaum, Issue #3096),
 * gilt er als gruen geprueft, auch wenn der Nachweis aus mehreren Prueflaeufen zusammengesetzt ist;
 * dann nennen `prueflaeufe` und `zeile` jeden beteiligten Prueflauf einmal. Bei einem Prueflauf,
 * auch wenn alle Ergebnisse aus demselben Lauf behalten sind (Issue #3106), bleibt `zeile` null. Belegt die Statusdatei den Stand nicht, ist `gruenGeprueft` null: Dann
 * urteilt allein `code ci-status`.
 */
export function mergeNachweis({ teil, status, commit, enthaelt }) {
  const leer = { commit, gruenGeprueft: null, zusammengesetzt: false, prueflaeufe: [], zeile: null };
  const pruefung = status?.pruefung;
  if (!teil || pruefung?.ergebnis !== "gruen" || !pruefung.commit || !enthaelt(pruefung.commit)) return leer;
  const { abdeckung = null } = pruefstandFelder(teil, status, pruefung.zweig);
  const prueflaeufe = [...new Set((abdeckung?.teile ?? []).map((x) => x.lauf ?? t("mnLaufUnbekannt")))];
  // Zusammengesetzt erst ab zwei verschiedenen Prueflaeufen (Issue #3106): Behaltene Ergebnisse
  // aus demselben Lauf wie alle anderen lassen die Ausgabe unveraendert.
  if (prueflaeufe.length < 2) return { ...leer, gruenGeprueft: true };
  return { commit, gruenGeprueft: true, zusammengesetzt: true, prueflaeufe, zeile: t("mnZeile", { n: prueflaeufe.length, laeufe: prueflaeufe.join(", ") }) };
}

/**
 * Der Aufruf `merge-evidence --commit <sha>` (Issue #3070): `mergeNachweis` aus der Statusdatei.
 * Ohne Pro-Teil und bei unlesbarer Statusdatei der leere Nachweis; an der Pruefung aendert er nichts.
 */
async function mergeNachweisAufruf(repoRoot, cliArgs) {
  const angabe = flagWert(cliArgs, "--commit");
  if (!angabe || angabe.startsWith("--") || cliArgs.length !== 2) throw new Error(t("mnForm"));
  const commit = gitOk(repoRoot, ["rev-parse", "--verify", `${angabe}^{commit}`]);
  const teil = await kartenpruefungLaden(repoRoot);
  const status = teil && statusLesbar(teil, repoRoot) ? teil.statusLesen(repoRoot) : null;
  const enthaelt = (geprueft) => gleicherGepruefterStand(repoRoot, geprueft, commit);
  return { ok: true, ...mergeNachweis({ teil, status, commit, enthaelt }) };
}

/**
 * Traegt `commit` den Nachweis des gruen geprueften `geprueft` (Issue #3096)? Nur wenn er von ihm
 * abstammt und denselben Dateibaum hat: Abstammung allein belegt keine Inhaltsgleichheit, ein
 * Nachfolger mit weiteren, ungeprueften Aenderungen gilt nicht als gruen geprueft. Ein unbekannter
 * Commit ist kein Nachweis.
 */
export function gleicherGepruefterStand(repoRoot, geprueft, commit) {
  if (gitIm(repoRoot, ["merge-base", "--is-ancestor", geprueft, commit]).status !== 0) return false;
  const baum = (c) => gitIm(repoRoot, ["rev-parse", "--verify", "--quiet", `${c}^{tree}`]);
  const a = baum(geprueft);
  const b = baum(commit);
  return a.status === 0 && b.status === 0 && a.stdout.trim() === b.stdout.trim();
}

/**
 * Der Aufruf `pacer-state` (Issue #2444, Plan #2427, E9): die Zeile des Taktgebers zu Sitzungsbeginn
 * aus `sitzungszeilen` des Pro-Teils `pacer`: `zeile` fuer den Menschen, `kontext` fuer das Sprachmodell
 * ohne freien Fehlertext (Issue #3506). Ohne den Teil `{ ok: true, zeile: null, kontext: null }`.
 */
async function taktgeberZeileAufruf() {
  const repoRoot = repoWurzel();
  const pro = await proLader();
  const teil = pro ? await pro.proLaden("pacer", undefined, repoRoot) : null;
  const { anzeige, kontext } = teil ? teil.sitzungszeilen(repoRoot) : { anzeige: null, kontext: null };
  return { ok: true, zeile: anzeige, kontext };
}

function statusLesbar(teil, repoRoot) {
  try {
    teil.statusLesen(repoRoot);
    return true;
  } catch {
    return false;
  }
}

// --- Netz-Schritte ausserhalb der Sandbox (Issue #2685, Plan #2579, E8, E9, E12) ---
//
// Die Einrichtung nimmt `fetch`, `push` und `clean-check-branch` von der Sandbox aus. Darum nimmt
// keiner dieser Schritte ein freies Argument: Der Zweig kommt aus der Config, das Ziel ist nur
// symbolisch (`main`, `check-branch` oder `full-check-branch`), `--force` gibt es nicht, geloescht
// wird nur mit Lease.
// Ein Hook des Projekts ist ein fremder Befehl; ihn ausserhalb der Sandbox laufen zu lassen oder zu
// umgehen verletzte W2. Darum weist jeder dieser Schritte ab, wenn git ihn ausfuehren wuerde.

/** Die Hooks, die git beim Holen oder Uebertragen ausfuehrt (E9). */
const NETZ_HOOKS = Object.freeze(["pre-push", "reference-transaction"]);

/**
 * Die symbolischen Ziele von `push --to` (E8): `main`, der eigene Pruefzweig `check-branch` der
 * Pruefung je Karte und `full-check-branch`, der Pruefzweig `pushCheck.branch` des vollen Laufs
 * (Issue #2754).
 */
const PUSH_ZIELE = Object.freeze(["main", "check-branch", "full-check-branch"]);

/** Der Schalter fuer `push --to main` nach dem ausdruecklichen Wort des Menschen (Issue #3661, Plan #3649, E10). */
const MENSCHENWORT = "--with-human-word";

/** Die Pruefzweige, die `push --delete` mit Lease loescht (E8, Issue #2754). */
const LOESCH_ZIELE = Object.freeze(["check-branch", "full-check-branch"]);

/** Ob `pfad` eine Datei ist, die git als Hook ausfuehrt; unter Windows zaehlt das Ausfuehrungsrecht nicht. */
function alsHookAusfuehrbar(pfad) {
  try {
    const s = statSync(pfad);
    return s.isFile() && (process.platform === "win32" || (s.mode & 0o111) !== 0);
  } catch {
    return false;
  }
}

/**
 * Der erste ausfuehrbare `pre-push` oder `reference-transaction` im wirksamen Hook-Verzeichnis von
 * `cwd` (`git rev-parse --git-path hooks`, also auch `core.hooksPath`), sonst `null`. Scheitert git
 * hier, ist `cwd` kein Repo, und der Netz-Schritt danach scheitert an derselben Stelle.
 */
export function netzHookFinden(cwd) {
  const res = gitIm(cwd, ["rev-parse", "--git-path", "hooks"]);
  if (res.status !== 0) return null;
  const verzeichnis = resolve(cwd, String(res.stdout ?? "").trim());
  return NETZ_HOOKS.map((name) => join(verzeichnis, name)).find(alsHookAusfuehrbar) ?? null;
}

// --- Hilfsprogramme von git (Issue #2749) ---
//
// Ausser Hooks startet git beim Holen und Uebertragen Programme, die Config und Umgebung benennen
// (`core.sshCommand`, `credential.helper`, `GIT_SSH_COMMAND`, ein `ssh` aus `PATH`). Setzt das
// Projekt so ein Programm selbst (Config des Repos) oder liegt es im Projekt, liefe Projektcode
// ausserhalb der Sandbox. Zugelassen sind nur Hilfsprogramme ausserhalb des Projekts aus der Config
// des Rechners (global, system); alles Uebrige setzt der Netz-Schritt selbst fest. Ein Programm aus
// der Umgebung reicht er nie an git weiter (Issue #2929): Wer die Aufrufumgebung beeinflusst, setzte
// sonst einen Shell-Befehl mit Pfaden nur ausserhalb des Projekts, und git startete ihn.

/** Config-Schluessel (klein, wie `git config --list` sie nennt), ueber die git ein Programm startet. */
const NETZ_PROGRAMM_SCHLUESSEL = Object.freeze([
  /^core\.(sshcommand|gitproxy|askpass)$/,
  /^credential\.(.+\.)?helper$/,
  /^remote\..+\.(uploadpack|receivepack|vcs)$/,
]);

/**
 * Umgebungsvariablen, die ein Programm fuer git benennen. Der Netz-Schritt laesst sie fallen
 * (Issue #2929); nennt eine davon ein Programm im Projekt, weist er zusaetzlich mit ihrem Namen ab.
 */
const NETZ_PROGRAMM_UMGEBUNG = Object.freeze(["GIT_SSH", "GIT_SSH_COMMAND", "GIT_ASKPASS", "SSH_ASKPASS", "GIT_PROXY_COMMAND", "GIT_EXEC_PATH"]);

/** Umgebungsvariablen, die Config, Repo, Protokolle oder Ausgaben von git umlenken; der Netz-Schritt laesst sie fallen. */
const NETZ_UMLENKUNG = Object.freeze(new Set([
  "GIT_CONFIG", "GIT_CONFIG_PARAMETERS", "GIT_CONFIG_COUNT", "GIT_DIR", "GIT_WORK_TREE", "GIT_COMMON_DIR",
  "GIT_INDEX_FILE", "GIT_OBJECT_DIRECTORY", "GIT_ALTERNATE_OBJECT_DIRECTORIES", "GIT_NAMESPACE", "GIT_TEMPLATE_DIR",
  "GIT_EDITOR", "GIT_SEQUENCE_EDITOR", "GIT_PAGER", "GIT_EXTERNAL_DIFF", "GIT_ALLOW_PROTOCOL", "GIT_PROTOCOL_FROM_USER",
]));

/**
 * Umgebungsvariablen, ueber die git die Dateien seiner globalen und System-Config findet (Issue #2935).
 * Kaemen sie aus der Aufrufumgebung, schoebe eine Datei ausserhalb des Projekts ein `core.sshCommand`
 * als Config des Rechners unter. Der Netz-Schritt laesst sie fallen und setzt `HOME` selbst auf das
 * Heimatverzeichnis, das das Betriebssystem fuer den Benutzer fuehrt (`vertrauensHeim`).
 */
const NETZ_CONFIG_QUELLEN = Object.freeze(["GIT_CONFIG_GLOBAL", "GIT_CONFIG_SYSTEM", "XDG_CONFIG_HOME", "HOME"]);

/**
 * Das Heimatverzeichnis des Benutzers laut Betriebssystem (Benutzerdatenbank, nicht `HOME`), sonst
 * `null`: Ohne es liest git keine globale Config.
 */
function vertrauensHeim() {
  try {
    const heim = userInfo().homedir;
    return typeof heim === "string" && isAbsolute(heim) ? heim : null;
  } catch {
    return null;
  }
}

/** Ob git die Umgebungsvariable `name` als Umlenkung liest: aus `NETZ_UMLENKUNG`, Config-Paare, Spuren und Umleitungen. */
const umlenkung = (name) => NETZ_UMLENKUNG.has(name) || /^GIT_CONFIG_(KEY|VALUE)_\d+$/.test(name) || /^GIT_(TRACE|REDIRECT_)/.test(name);

/**
 * Config, die der Netz-Schritt fest setzt: keine Untermodule (sie laesen ihre eigene Config), keine
 * Signatur (`gpg.program`), keine Wartung nach dem Holen (`pre-auto-gc`), kein `core.fsmonitor`.
 */
const NETZ_FESTE_CONFIG = Object.freeze([
  ["submodule.recurse", "false"], ["fetch.recurseSubmodules", "false"], ["push.recurseSubmodules", "no"],
  ["push.gpgSign", "false"], ["core.fsmonitor", "false"], ["maintenance.auto", "false"], ["gc.auto", "0"],
]);

/** Die Transporte, die der Netz-Schritt zulaesst; `ext::` und fremde Remote-Helfer starten Programme. */
const NETZ_PROTOKOLLE = Object.freeze(["file", "git", "http", "https", "ssh"]);

/** `pfad` ohne Symlinks; existiert er nicht, wenigstens sein Verzeichnis. */
function echterPfad(pfad) {
  try {
    return realpathSync(pfad);
  } catch {
    try {
      return join(realpathSync(dirname(pfad)), basename(pfad));
    } catch {
      return pfad;
    }
  }
}

/** Die Wurzeln des Projekts von `cwd`: Arbeitsbaum und gemeinsames Git-Verzeichnis samt Hauptkopie. */
function projektWurzeln(cwd, env) {
  const lesen = (args) => {
    const res = spawnSync("git", args, { cwd, env, encoding: "utf-8" });
    return res.status === 0 ? String(res.stdout).trim() : "";
  };
  const wurzeln = new Set([echterPfad(resolve(cwd))]);
  const top = lesen(["rev-parse", "--show-toplevel"]);
  if (top) wurzeln.add(echterPfad(top));
  const gemeinsam = lesen(["rev-parse", "--path-format=absolute", "--git-common-dir"]);
  if (gemeinsam) {
    wurzeln.add(echterPfad(gemeinsam));
    if (basename(gemeinsam) === ".git") wurzeln.add(echterPfad(dirname(gemeinsam)));
  }
  return [...wurzeln];
}

/** Ob `pfad` (absolut) in einer der `wurzeln` liegt. */
function imProjekt(pfad, wurzeln) {
  const echt = echterPfad(pfad);
  return wurzeln.some((w) => echt === w || echt.startsWith(w.endsWith(sep) ? w : w + sep));
}

/**
 * Ob der Befehlstext `wert` einen Pfad ins Projekt nennt: jedes Wort mit `/` oder `.` vorn,
 * aufgeloest gegen `cwd` (dort startet git das Programm), `~/` gegen `heim`, das `HOME` des Netz-Schritts.
 * Ein Wort ohne `/` sucht die Shell in `PATH`, und den setzt der Netz-Schritt selbst.
 */
function verweistInsProjekt(wert, cwd, wurzeln, heim) {
  for (const roh of String(wert).split(/[\s"'`;|&()<>=,:]+/)) {
    let wort = roh.replace(/^!+/, "");
    if (wort.startsWith("~/")) wort = join(heim ?? homedir(), wort.slice(2));
    if (!wort.includes("/") && !wort.startsWith(".")) continue;
    if (imProjekt(resolve(cwd, wort), wurzeln)) return true;
  }
  return false;
}

/**
 * Die Umgebung des Netz-Schritts: ohne Umlenkungen, ohne Hilfsprogramme aus `NETZ_PROGRAMM_UMGEBUNG`, `PATH` ohne relative Eintraege und ohne
 * Eintraege im Projekt, die Config-Quellen aus `NETZ_CONFIG_QUELLEN` nur aus `heim` (ohne `heim` keine
 * globale Config), nur die Transporte aus `NETZ_PROTOKOLLE`, die feste Config ueber
 * `GIT_CONFIG_COUNT` (gilt auch fuer git, das ein Code-Host-Adapter startet) und ohne Rueckfrage
 * an das Terminal.
 */
function netzUmgebung(basis, wurzeln, heim) {
  const env = {};
  for (const [name, wert] of Object.entries(basis)) {
    if (umlenkung(name) || NETZ_PROGRAMM_UMGEBUNG.includes(name) || NETZ_CONFIG_QUELLEN.includes(name.toUpperCase())) continue;
    env[name] = /^path$/i.test(name)
      ? String(wert ?? "").split(delimiter).filter((e) => isAbsolute(e) && !imProjekt(e, wurzeln)).join(delimiter)
      : wert;
  }
  const erlaubt = basis.GIT_ALLOW_PROTOCOL === undefined ? NETZ_PROTOKOLLE : NETZ_PROTOKOLLE.filter((p) => String(basis.GIT_ALLOW_PROTOCOL).split(":").includes(p));
  env.GIT_ALLOW_PROTOCOL = erlaubt.join(":");
  if (heim) env.HOME = heim;
  env.GIT_TERMINAL_PROMPT = "0";
  env.GIT_CONFIG_COUNT = String(NETZ_FESTE_CONFIG.length);
  NETZ_FESTE_CONFIG.forEach(([schluessel, wert], i) => {
    env[`GIT_CONFIG_KEY_${i}`] = schluessel;
    env[`GIT_CONFIG_VALUE_${i}`] = wert;
  });
  return env;
}

/**
 * Der erste Config-Eintrag, ueber den git ein Programm des Projekts starten wuerde, als
 * `<schluessel> (<herkunft>)`, sonst `null`. Vom Projekt gesetzt ist ein Eintrag aus der Config
 * des Repos oder des Arbeitsbaums, von der Befehlszeile oder aus einer Datei im Projekt; ein
 * Eintrag aus der Config des Rechners zaehlt, wenn sein Befehl ein Programm im Projekt nennt.
 * Ein leerer Wert leert nur die Liste der Helfer. Ist die Config nicht lesbar, wirft der Aufruf.
 */
function netzConfigBefund(cwd, env, wurzeln, heim) {
  const res = spawnSync("git", ["config", "--list", "--show-scope", "--show-origin", "-z"], { cwd, env, encoding: "utf-8" });
  if (res.status !== 0) throw new Error(t("netzConfigUnlesbar", { meldung: (res.stderr || res.error?.message || "").trim() }));
  const teile = String(res.stdout).split("\0");
  for (let i = 0; i + 2 < teile.length; i += 3) {
    const [bereich, herkunft, eintrag] = [teile[i], teile[i + 1], teile[i + 2]];
    const umbruch = eintrag.indexOf("\n");
    const schluessel = umbruch < 0 ? eintrag : eintrag.slice(0, umbruch);
    const wert = umbruch < 0 ? "" : eintrag.slice(umbruch + 1);
    if (wert.trim() === "" || !NETZ_PROGRAMM_SCHLUESSEL.some((m) => m.test(schluessel.toLowerCase()))) continue;
    const datei = herkunft.startsWith("file:") ? resolve(cwd, herkunft.slice("file:".length)) : null;
    const vomProjekt = ["local", "worktree", "command"].includes(bereich) || (datei !== null && imProjekt(datei, wurzeln));
    if (vomProjekt || verweistInsProjekt(wert, cwd, wurzeln, heim)) return `${schluessel} (${herkunft})`;
  }
  return null;
}

/**
 * Prueft einen Netz-Schritt in `cwd`, bevor git ein Programm startet (Issue #2685, E9; Issue #2749):
 * Hook, Hilfsprogramme aus Umgebung und Config. Die Config des Rechners kommt nur aus `heim`, nie aus
 * der Aufrufumgebung (Issue #2935). Rueckgabe `{ befund }` mit der Meldung, sonst `{ env }`, die
 * Umgebung fuer jeden git-Aufruf des Schritts.
 */
export function netzVorbereiten(cwd, basis = process.env, heim = vertrauensHeim()) {
  const hook = netzHookFinden(cwd);
  if (hook) return { befund: t("netzHook", { hook }) };
  const wurzeln = projektWurzeln(cwd, netzUmgebung(basis, [], heim));
  const name = NETZ_PROGRAMM_UMGEBUNG.find((n) => basis[n] && verweistInsProjekt(basis[n], cwd, wurzeln, heim));
  if (name) return { befund: t("netzHilfsprogramm", { quelle: name }) };
  const env = netzUmgebung(basis, wurzeln, heim);
  try {
    const quelle = netzConfigBefund(cwd, env, wurzeln, heim);
    return quelle ? { befund: t("netzHilfsprogramm", { quelle }) } : { env };
  } catch (err) {
    return { befund: err.message };
  }
}

/** Wirft die Abweisung nach `netzVorbereiten`; Rueckgabe die Umgebung fuer git. */
function netzAbsichern(cwd) {
  const { befund, env } = netzVorbereiten(cwd);
  if (befund) throw new Error(befund);
  return env;
}

/**
 * Der eine Git-Aufruf von `fetch` und `push` (E12): erst die Pruefung nach `netzVorbereiten`,
 * dann git in deren Umgebung. Ein Scheitern wirft mit der Meldung von git.
 */
function netzGit(cwd, args) {
  const env = netzAbsichern(cwd);
  const res = spawnSync("git", args, { cwd, encoding: "utf-8", env });
  if (res.status !== 0) {
    throw new Error(t("netzGitRot", { befehl: `git ${args.join(" ")}`, meldung: (res.stderr || res.stdout || res.error?.message || "").trim() }));
  }
  return res.stdout ?? "";
}

/** Wirft, wenn `zweig` kein Zweigname ist, den git annimmt; ein Name mit `-` vorn waere eine Option. */
function zweignamePruefen(repoRoot, zweig) {
  if (typeof zweig !== "string" || zweig === "" || zweig.startsWith("-")
    || gitIm(repoRoot, ["check-ref-format", `refs/heads/${zweig}`]).status !== 0) {
    throw new Error(t("pushZweigname", { zweig: String(zweig) }));
  }
}

/** `<mainBranch>` aus der Config, als Zweigname geprueft. */
function hauptzweig(repoRoot, cfg) {
  const zweig = cfg.mainBranch || "main";
  zweignamePruefen(repoRoot, zweig);
  return zweig;
}

/**
 * `fetch` (E8): `git fetch origin <mainBranch>` in der Hauptkopie, der Zweig aus der Config, kein
 * freies Argument. Die Refspec ist ausgeschrieben, damit `origin/<mainBranch>` sicher nachzieht.
 */
function holen(repoRoot, cliArgs) {
  if (cliArgs.length > 0) throw new Error(t("fetchForm"));
  const zweig = hauptzweig(repoRoot, configVonPlatte(repoRoot) ?? {});
  netzGit(repoRoot, ["fetch", "-q", "origin", `refs/heads/${zweig}:refs/remotes/origin/${zweig}`]);
  const commit = gitOk(repoRoot, ["rev-parse", `refs/remotes/origin/${zweig}`]);
  return { ok: true, zweig, commit, grund: t("fetchFertig", { zweig, commit: kurz(commit) }) };
}

/**
 * Die Optionen von `push`, streng gelesen: jede hoechstens einmal, jede mit einem Wert, der nicht
 * mit `-` beginnt, ausser `--with-human-word`, das keinen nimmt; jedes andere Argument weist ab,
 * `--force` und `-f` mit eigener Meldung.
 */
function pushOptionen(cliArgs) {
  const bekannt = new Set(["--in", "--commit", "--to", "--delete", "--lease"]);
  const optionen = {};
  for (let i = 0; i < cliArgs.length; i += 2) {
    const name = cliArgs[i];
    if (name === "-f" || name.startsWith("--force")) throw new Error(t("pushForce", { arg: name }));
    // Der einzige Schalter ohne Wert (Issue #3661).
    if (name === MENSCHENWORT && !Object.hasOwn(optionen, name)) {
      optionen[name] = true;
      i -= 1;
      continue;
    }
    const wert = cliArgs[i + 1];
    if (!bekannt.has(name) || Object.hasOwn(optionen, name) || wert === undefined || wert.startsWith("-")) throw new Error(t("pushForm"));
    optionen[name] = wert;
  }
  return optionen;
}

/** Das Verzeichnis, in dem git laeuft: die Hauptkopie oder, mit `--in`, ein Worktree dieses Repos. */
function pushOrt(repoRoot, inPfad) {
  if (inPfad === undefined) return repoRoot;
  const echt = (p) => {
    try {
      return realpathSync(p);
    } catch {
      return null;
    }
  };
  const ziel = echt(inPfad);
  const liste = gitIm(repoRoot, ["worktree", "list", "--porcelain"]);
  const bekannt = String(liste.stdout ?? "").split(/\r?\n/).filter((z) => z.startsWith("worktree ")).map((z) => echt(z.slice("worktree ".length).trim()));
  if (!ziel || !bekannt.includes(ziel)) throw new Error(t("pushIn", { pfad: inPfad }));
  return ziel;
}

/** Die volle Kennung von `angabe` in `cwd`; sonst wirft der Aufruf mit `schluessel`. */
function commitIn(cwd, angabe, schluessel) {
  const res = gitIm(cwd, ["rev-parse", "--verify", "-q", `${angabe}^{commit}`]);
  if (res.status !== 0) throw new Error(t(schluessel, { commit: angabe, pfad: cwd }));
  return String(res.stdout).trim();
}

/**
 * Der eigene Pruefzweig dieses Rechners aus dem Pro-Teil `card-check` (keine zweite Ableitung, E12),
 * als Zweigname geprueft; ohne Teil oder ohne `pushCheck.branch` wirft der Aufruf. `publish-run` reicht
 * den Teil herein, den es schon geladen hat (Issue #2708).
 */
async function eigenerPruefzweigFuerPush(repoRoot, cfg, geladen = null) {
  const teil = geladen ?? await kartenpruefungLaden(repoRoot);
  const zweig = teil ? teil.eigenerPruefzweig(cfg, { rechner: cfg.pushPruefung?.machine ?? rechnerErmitteln({ repoRoot }) }) : null;
  if (!zweig) throw new Error(t("pushOhnePruefzweig"));
  zweignamePruefen(repoRoot, zweig);
  return zweig;
}

/**
 * Der Pruefzweig des vollen Laufs ueber den Build-Dienst (Issue #2754): `pushCheck.branch` selbst,
 * getrennt von den Pruefzweigen je Rechner `<pushCheck.branch>-<rechner>`. Auf dem eigenen liegt nach
 * der Pruefung je Karte ihr Release-Commit; der Release-Commit des vollen Laufs entsteht auf dem
 * lokalen Hauptzweig und folgt nicht vorwaerts darauf. Die Pruefung je Karte nimmt nur
 * `<pushCheck.branch>-*` als fremde Zweige, diesen also nicht. Ohne `pushCheck.branch` wirft der Aufruf.
 */
function vollerPruefzweigFuerPush(repoRoot, cfg) {
  const pp = cfg.pushPruefung;
  const zweig = pp && typeof pp === "object" && typeof pp.zweig === "string" ? pp.zweig : null;
  if (!zweig) throw new Error(t("pushOhneVollenPruefzweig"));
  zweignamePruefen(repoRoot, zweig);
  return zweig;
}

/** Der Zweig zu einem symbolischen Ziel von `push` (E8, Issue #2754). */
async function zweigZumZiel(repoRoot, cfg, ziel, mainBranch, teil = null) {
  if (ziel === "main") return mainBranch;
  if (ziel === "full-check-branch") return vollerPruefzweigFuerPush(repoRoot, cfg);
  return eigenerPruefzweigFuerPush(repoRoot, cfg, teil);
}

/**
 * Die Config der Hauptkopie samt den erlaubten persoenlichen Feldern aus `workflow.config.local.json`
 * (Issue #2748): `pushCheck.machine` darf dort stehen, und die Pruefung je Karte liest es mit — ohne
 * die persoenliche Datei saehen Push und Loeschen einen anderen Pruefzweig. Ohne oder mit unlesbarer
 * geteilter Config ein leeres Objekt, wie `configVonPlatte(repoRoot) ?? {}`.
 */
function configMitPersoenlichem(repoRoot) {
  const pfad = join(repoRoot, ".claude", "workflow.config.json");
  if (!existsSync(pfad)) return {};
  try {
    return ladeConfigDatei(pfad);
  } catch {
    return {};
  }
}

/**
 * `push` (E8): `push [--in <pfad>] [--commit <sha>] --to main|check-branch|full-check-branch`
 * uebertraegt ohne `--force` nach `mainBranch`, auf den eigenen Pruefzweig oder auf den Pruefzweig
 * des vollen Laufs (Issue #2754); `push --delete check-branch|full-check-branch --lease <sha>`
 * loescht den genannten Pruefzweig nur, solange er auf `<sha>` steht, mit `check-branch` danach den
 * eigenen Uebertragungszweig (Issue #3246). Nach `mainBranch` nur mit Nachweis fuer den Baum des
 * Commits oder mit `--with-human-word` (Issue #3661). `productionBranch` ist nie ein Ziel, auch wenn er wie
 * `mainBranch` heisst.
 */
async function uebertragen(repoRoot, cliArgs) {
  const o = pushOptionen(cliArgs);
  const cfg = configMitPersoenlichem(repoRoot);
  const k = { repoRoot, cfg, o, mainBranch: hauptzweig(repoRoot, cfg), produktion: cfg.productionBranch || "production", cwd: pushOrt(repoRoot, o["--in"]) };
  return o["--delete"] === undefined ? zielUebertragen(k) : pruefzweigLoeschen(k);
}

/** Das Objekt der Nachweisdatei `nachweisDatei`, `null` ohne lesbare Datei. */
function nachweisLesen(nachweisDatei) {
  try {
    return JSON.parse(readFileSync(nachweisDatei, "utf-8"));
  } catch {
    return null;
  }
}

/**
 * Das Urteil der Pruefung je Karte fuer genau `commit` (Pro). Ein gruenes Ergebnis in der Statusdatei
 * gilt ohne weitere Abfrage; sonst liest der Aufruf wie `publish-state` am Build-Dienst nach, der einen
 * Lauf nach einer Wiederholung anders melden kann. `null`, wenn die Pruefung einem anderen Commit gilt.
 */
async function kartenpruefungFuer({ repoRoot, cfg, commit, teil, u }) {
  const status = teil?.statusLesen(repoRoot);
  const pruefung = status?.pruefung;
  if (pruefung?.commit !== commit) return null;
  const urteil = pruefung.zweig && pruefung.ergebnis !== "gruen" ? await urteilAmCommit({ repoRoot, config: cfg, teil, pruefung, commit, u }) : urteilLokal({ repoRoot, teil, pruefung, u });
  return { gruen: urteil.ergebnis === "gruen", sicherheit: sicherheitFuer(status, commit, cfg) };
}

/** Ob der Build-Dienst `commit` auf dem Pruefzweig des vollen Laufs gruen meldet; ein Fehler beim Abfragen ist kein Gruen. */
async function buildDienstGruen({ cfg, commit, u }) {
  const pp = cfg.pushPruefung;
  if (pp?.ort !== "buildDienst" || typeof pp.zweig !== "string") return false;
  try {
    return (await (await u.codeHost(cfg)).getCiStatus(commit, pp.zweig))?.status === "gruen";
  } catch {
    return false;
  }
}

/**
 * Das Urteil der Sicherheitspruefung fuer `baum` aus `.claude/sicherheit-nachweis.json` in `cwd`;
 * `entfallen` ohne Urteil nur, solange die Strenge die Pruefung vor die Auslieferung legt, sonst `null`.
 */
function sicherheitAmBaum(cwd, baum, cfg) {
  const s = nachweisLesen(pfadIn(cwd, SICHERHEIT_NACHWEIS));
  if (s?.baum === baum) return { ergebnis: s.ergebnis };
  return strengeVorgaben(cfg).sicherheit === "vor-auslieferung" ? { ergebnis: "entfallen" } : null;
}

/**
 * Der Nachweis fuer `push --to main` (Issue #3661, Plan #3649, E10): `{ weg, fehlt }`, `weg` `null`
 * ohne Nachweis, `fehlt` dann die Saetze dazu. Es gilt der erste Weg:
 * - `kartenpruefung`: die gruene Pruefung je Karte fuer genau diesen Commit samt Sicherheitspruefung (Pro);
 * - `vorbereitung`: die Vorbereitung, die `check-preparation` fuer genau diesen Commit uebernimmt;
 * - `prueflauf`: der ganze gruene Lauf der Stufe `push` in `cwd` fuer den Baum des Commits;
 * - `build-dienst`: das gruene Urteil des Build-Diensts fuer genau diesen Commit, der Weg von
 *   `/push-main full`, dessen Nachweislauf im Worktree die Paketstufe faehrt.
 * Die letzten beiden verlangen dazu ein freies Urteil der Sicherheitspruefung fuer denselben Baum. Ein
 * rotes Code-Review fuer den Commit nimmt jeden Weg; sein Ausfall nicht, denn `push main` geht nach ihm
 * ohne Frage weiter (Plan #2858, E10). `umgebung` ersetzt Pro-Teil, Runner, Code-Host und Uhr fuer Tests.
 */
export async function nachweisErmitteln({ repoRoot, cwd, cfg, commit, umgebung = {} }) {
  const u = {
    codeHost: async (c) => (await import(new URL("./board/adapter.mjs", import.meta.url).href)).resolveCodeHost(c),
    jetzt: Date.now, lebt: undefined, ...umgebung,
  };
  const teil = u.teil === undefined ? await kartenpruefungLaden(repoRoot) : u.teil;
  const review = nachweisLesen(join(repoRoot, ...CODE_REVIEW_ABLAGE))?.codeReview;
  const reviewRot = review?.commit === commit && review.ergebnis === "rot" ? [t("nachweisCodeReview")] : [];
  const mitReview = (weg) => ({ weg: reviewRot.length > 0 ? null : weg, fehlt: reviewRot });
  const frei = (sicherheit) => SICHERHEIT_FREI.includes(sicherheit?.ergebnis);
  const ohne = (gruen, sicherheit) => ({
    weg: null,
    fehlt: [
      ...(gruen ? [] : [t("nachweisPrueflauf")]),
      ...(frei(sicherheit) ? [] : [t("nachweisSicherheit", { sicherheit: sicherheitText(sicherheit) })]),
      ...reviewRot,
    ],
  });

  const karte = await kartenpruefungFuer({ repoRoot, cfg, commit, teil, u });
  if (karte?.gruen && frei(karte.sicherheit)) return mitReview("kartenpruefung");

  const runner = u.runner === undefined ? await runnerLaden(repoRoot) : u.runner;
  const vorbereitung = runner?.vorbereitungPruefen({ repoRoot });
  if (vorbereitung?.uebernehmen === true && vorbereitung.commit === commit) return mitReview("vorbereitung");

  const baum = gitOk(cwd, ["rev-parse", `${commit}^{tree}`]);
  const { ganzerPushLauf, zusammenfassungBezeugt } = await import(new URL("./checks.mjs", import.meta.url).href);
  const daten = nachweisLesen(pfadIn(cwd, ZUSAMMENFASSUNG));
  const lokal = daten?.baum === baum && ganzerPushLauf(daten) && zusammenfassungBezeugt(cwd, []).ergebnis === "gruen";
  const sicherheit = sicherheitAmBaum(cwd, baum, cfg);
  const gruen = lokal || await buildDienstGruen({ cfg, commit, u });
  if (gruen && frei(sicherheit)) return mitReview(lokal ? "prueflauf" : "build-dienst");
  // Ist die Pruefung je Karte gruen und nur ihre Sicherheitspruefung nicht frei, fehlt allein diese.
  return karte?.gruen && !gruen ? ohne(true, karte.sicherheit) : ohne(gruen, sicherheit);
}

/** Der Satz zum Weg im Ergebnis von `push --to main`. */
const NACHWEIS_WEGE = Object.freeze({
  kartenpruefung: "nachweisWegKarte", vorbereitung: "nachweisWegVorbereitung", prueflauf: "nachweisWegPrueflauf",
  "build-dienst": "nachweisWegBuildDienst", "wort-des-menschen": "nachweisWegWort", "veroeffentlichungslauf": "nachweisWegLauf",
});

/**
 * `push --to <ziel>`: ohne `--force`, nie auf `productionBranch`, einen Pruefzweig nie gleich `mainBranch`.
 * Nach `main` nur mit Nachweis (`nachweisErmitteln`) oder nach dem Wort des Menschen; das Ergebnis nennt
 * den Weg in `nachweis` und `grund`. `nachweis` setzt `publish-run`, der die Urteile selbst und strenger
 * geprueft hat. Hook und Hilfsprogramm des Projekts weisen vorher ab, damit ihr Rueckfall greift.
 */
async function zielUebertragen({ repoRoot, cfg, o, mainBranch, produktion, cwd, nachweis = null }) {
  if (o["--lease"] !== undefined) throw new Error(t("pushForm"));
  if (o[MENSCHENWORT] && o["--to"] !== "main") throw new Error(t("pushWortNurMain"));
  if (!PUSH_ZIELE.includes(o["--to"])) throw new Error(o["--to"] === undefined ? t("pushForm") : t("pushZiel", { ziel: o["--to"] }));
  const zweig = await zweigZumZiel(repoRoot, cfg, o["--to"], mainBranch);
  if (zweig === produktion || (o["--to"] !== "main" && zweig === mainBranch)) throw new Error(t("pushProduktion", { zweig }));
  const commit = commitIn(cwd, o["--commit"] ?? "HEAD", "pushCommit");
  const uebertragen = () => netzGit(cwd, ["push", "-q", "origin", `${commit}:refs/heads/${zweig}`]);
  const fertig = t("pushFertig", { zweig, commit: kurz(commit) });
  if (o["--to"] !== "main") {
    uebertragen();
    return { ok: true, zweig, commit, geloescht: false, grund: fertig };
  }
  netzAbsichern(cwd);
  let weg = nachweis ?? (o[MENSCHENWORT] ? "wort-des-menschen" : null);
  if (weg === null) {
    const ermittelt = await nachweisErmitteln({ repoRoot, cwd, cfg, commit });
    if (ermittelt.weg === null) throw new Error(t("pushOhneNachweis", { commit: kurz(commit), zweig, fehlt: ermittelt.fehlt.join("; ") }));
    weg = ermittelt.weg;
  }
  uebertragen();
  return { ok: true, zweig, commit, geloescht: false, nachweis: weg, grund: `${fertig} — ${t(NACHWEIS_WEGE[weg])}` };
}

/** `push --delete check-branch|full-check-branch --lease <sha>`: loescht den Pruefzweig nur mit Lease (E8, Issue #2754). */
async function pruefzweigLoeschen({ repoRoot, cfg, o, mainBranch, produktion, cwd, teil = null }) {
  if (o[MENSCHENWORT]) throw new Error(t("pushWortNurMain"));
  if (o["--to"] !== undefined || o["--commit"] !== undefined) throw new Error(t("pushForm"));
  if (!LOESCH_ZIELE.includes(o["--delete"])) throw new Error(t("pushLoeschZiel", { ziel: o["--delete"] }));
  if (o["--lease"] === undefined) throw new Error(t("pushOhneLease"));
  const zweig = await zweigZumZiel(repoRoot, cfg, o["--delete"], mainBranch, teil);
  if (zweig === mainBranch || zweig === produktion) throw new Error(t("pushProduktion", { zweig }));
  const lease = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/i.test(o["--lease"]) ? o["--lease"] : commitIn(cwd, o["--lease"], "pushLease");
  netzGit(cwd, ["push", "-q", `--force-with-lease=refs/heads/${zweig}:${lease}`, "origin", `:refs/heads/${zweig}`]);
  const geloescht = { ok: true, zweig, commit: lease, geloescht: true, grund: t("loeschFertig", { zweig, commit: kurz(lease) }) };
  // Nach dem Push geht neben dem eigenen Pruefzweig der eigene Uebertragungszweig (Issue #3246, Plan #3219 E3).
  return o["--delete"] === "check-branch" ? { ...geloescht, uebertragungszweig: uebertragungszweigFreigeben(cwd, `${UEBERTRAGUNG_PRAEFIX}${zweig}`, lease) } : geloescht;
}

/**
 * Gibt den eigenen Uebertragungszweig `zweig` nach dem Push von `veroeffentlicht` frei (Issue #3246,
 * Plan #3219 E3): mit Lease auf den Stand, den `git ls-remote` am Server liest, und nur, wenn jeder
 * seiner Commits als Patch in `veroeffentlicht` steht. Traegt er eine Karte, die nach der Pruefung
 * fertig wurde, bleibt er stehen; der zweite Rechner arbeitet sonst ohne sie. Ein Scheitern ist ein
 * Grund, kein Abbruch: Der Pruefzweig ist dann schon frei. Rueckgabe `{ zweig, geloescht, grund }`.
 */
function uebertragungszweigFreigeben(cwd, zweig, veroeffentlicht) {
  const ergebnis = (geloescht, grund) => ({ zweig, geloescht, grund });
  try {
    const amServer = netzGit(cwd, ["ls-remote", "origin", `refs/heads/${zweig}`]).trim().split(/\s+/)[0] || null;
    if (!amServer) return ergebnis(false, t("uebertragungszweigFehlt", { zweig }));
    netzGit(cwd, ["fetch", "-q", "origin", `+refs/heads/${zweig}:refs/remotes/origin/${zweig}`]);
    const offen = gitOk(cwd, ["cherry", veroeffentlicht, amServer]).split("\n").filter((z) => z.startsWith("+"))
      .map((z) => gitOk(cwd, ["show", "-s", "--format=%s", z.slice(1).trim()]));
    if (offen.length > 0) return ergebnis(false, t("uebertragungszweigBleibt", { zweig, commits: offen.join("; ") }));
    netzGit(cwd, ["push", "-q", `--force-with-lease=refs/heads/${zweig}:${amServer}`, "origin", `:refs/heads/${zweig}`]);
    return ergebnis(true, t("loeschFertig", { zweig, commit: kurz(amServer) }));
  } catch (err) {
    return ergebnis(false, err.message);
  }
}

/**
 * `clean-check-branch` (Issue #1973, Plan #1965, E8): holt die Freigabe des Pruefzweigs nach,
 * die dem Runner nicht gelang. Geloescht wird nur mit Lease auf den Commit aus
 * `PRUEFZWEIG_OFFEN_DATEI` — steht am Server ein fremder Stand, laeuft dort womoeglich ein
 * fremder Prueflauf, und der Zweig bleibt unveraendert. Der Stand am Server wird vorher mit
 * `git ls-remote` gelesen, damit die Ausgabe den fremden Stand nennen kann; die Lease beim
 * Loeschen schuetzt auch dann, wenn er sich dazwischen aendert. mainBranch und
 * productionBranch loescht es nie (Exit 1). Ohne Datei ist nichts offen, und es pusht nichts.
 *
 * Rueckgabe: `{ ok, bereinigt, zweig, grund }`. Die Datei verschwindet nur, wenn der Zweig
 * danach frei ist; sonst bleibt die Bereinigung offen und Exitcode 0 — das Urteil steht in
 * `bereinigt`.
 */
async function pruefzweigBereinigen(repoRoot) {
  const offen = pruefzweigOffenLesen(repoRoot);
  if (!offen) return { ok: true, bereinigt: false, zweig: null, grund: t("pruefzweigNichtsOffen") };
  const { zweig, commit } = offen;
  const cfg = configVonPlatte(repoRoot) ?? {};
  if ([cfg.mainBranch || "main", cfg.productionBranch].includes(zweig)) throw new Error(t("pruefzweigGeschuetzt", { zweig }));
  const nichtBereinigt = (grund) => ({ ok: true, bereinigt: false, zweig, grund: t("pruefzweigServer", { zweig, grund }) });
  const frei = (grund) => {
    rmSync(pfadIn(repoRoot, PRUEFZWEIG_OFFEN_DATEI), { force: true });
    return { ok: true, bereinigt: true, zweig, grund };
  };

  // Vor dem ersten Netz-Aufruf (Issue #2685, E9; Issue #2749): Das Loeschen ueber den Code-Host
  // pusht mit git, das seine Umgebung aus `process.env` erbt — darum gilt sie ab hier fuer den Prozess.
  const env = netzAbsichern(repoRoot);
  for (const name of Object.keys(process.env)) if (!Object.hasOwn(env, name)) delete process.env[name];
  Object.assign(process.env, env);
  const stand = spawnSync("git", ["ls-remote", "origin", `refs/heads/${zweig}`], { cwd: repoRoot, encoding: "utf-8", env });
  if (stand.status !== 0) return nichtBereinigt((stand.stderr || stand.error?.message || "").trim());
  const amServer = stand.stdout.trim().split(/\s+/)[0] || null;
  if (!amServer) return frei(t("pruefzweigSchonFrei", { zweig }));
  if (amServer !== commit) {
    return { ok: true, bereinigt: false, zweig, grund: t("pruefzweigFremd", { zweig, fremd: amServer.slice(0, 12), commit: commit.slice(0, 12) }) };
  }

  const { resolveCodeHost } = await import(new URL("./board/adapter.mjs", import.meta.url).href);
  const host = resolveCodeHost(cfg);
  if (typeof host.deleteRef !== "function") return nichtBereinigt(t("pruefzweigOhneHost", { host: cfg.codeHost }));
  // deleteRef pusht im aktuellen Verzeichnis; das Kommando darf auch im Worktree laufen.
  process.chdir(repoRoot);
  try {
    await host.deleteRef(zweig, commit);
  } catch (err) {
    return nichtBereinigt(err.message);
  }
  return frei(t("pruefzweigBereinigt", { zweig, commit: commit.slice(0, 12) }));
}

// --- publish-run (Issue #2708, Plan #2642, A4, E15) ---
//
// Der Veroeffentlichungslauf veroeffentlicht ohne Sitzung, auf demselben Weg wie
// `skills/push-main/publish-state.md`, mit drei Abweichungen: Geprueft wird gegen den Zustand des Laufs
// statt gegen `veroeffentlichungsStand` — das verlangt jeden lokalen Commit und den Kopf jedes fremden
// Pruefzweigs im geprueften Commit und hielte den Lauf an, sobald nach der Phrase eine weitere Karte
// fertig wird (Fachplan #2635, Kriterium 14). Den Nach-Push-Schritt aus RELEASING.md faehrt es nicht:
// Auf dem Rechner des Taktgebers ist die Hauptkopie nicht die des Menschen. `code delivery end` traegt
// das Modell des Laufs. Ohne `gruen` von Sicherheitspruefung und Code-Review am Endstand wird nicht
// veroeffentlicht, auch nicht bei `entfallen` (E15): Im Lauf gibt es kein Wort des Menschen, das ein
// fehlendes Urteil ersetzt.

/** Die Werte von `ergebnis` in `publish-run`. */
export const PUBLISH_RUN_ERGEBNISSE = Object.freeze(["veroeffentlicht", "nicht-gruen", "kein-fast-forward", "abgewiesen"]);

/** Der Veroeffentlichungslauf (Zustand, Modell des Laufs) aus dem Pro-Teil `runner`; `null` in Community oder wenn er fehlt. */
async function laufLaden(repoRoot) {
  if (!(await proTeilVerfuegbar("runner", repoRoot))) return null;
  return import(new URL("./night/veroeffentlichungslauf.mjs", import.meta.url).href).catch(() => null);
}

/** Startet ein Kit-Werkzeug neben dieser Datei in `repoRoot`; Rueckgabe `{ ok, zeile }` mit der letzten Ausgabezeile. */
function kitKommando(repoRoot, skript, args) {
  const res = spawnSync(process.execPath, [fileURLToPath(new URL(`./${skript}`, import.meta.url)), ...args], { cwd: repoRoot, encoding: "utf-8" });
  const zeile = `${res.stdout ?? ""}${res.stderr ?? ""}`.trim().split(/\r?\n/).at(-1) ?? "";
  return { ok: res.status === 0, zeile: res.error?.message ?? zeile };
}

/**
 * Zieht die Hauptkopie des laufenden Rechners nach, nur wenn `catch-up-check` es erlaubt (A4): holen,
 * dann `git rebase origin/<mainBranch>` wie in publish-state.md; ein gescheitertes Rebase wird
 * abgebrochen. Rueckgabe `{ nachgezogen, grund }`. Vor jeder Umsetzung ruft es `hauptzweigPruefen`
 * (Issue #3806, Plan #3796, E20; Issue #3955).
 */
export function hauptkopieNachziehen(repoRoot, mainBranch, pruefen) {
  const erlaubt = pruefen(repoRoot);
  if (!erlaubt.nachziehen) return { nachgezogen: false, grund: erlaubt.grund ?? null };
  try {
    netzGit(repoRoot, ["fetch", "-q", "origin", `refs/heads/${mainBranch}:refs/remotes/origin/${mainBranch}`]);
  } catch (err) {
    return { nachgezogen: false, grund: err.message };
  }
  const res = gitIm(repoRoot, ["rebase", `origin/${mainBranch}`]);
  if (res.status === 0) return { nachgezogen: true, grund: null };
  gitIm(repoRoot, ["rebase", "--abort"]);
  return { nachgezogen: false, grund: t("prRebaseRot", { haupt: mainBranch, meldung: (res.stderr || res.stdout || "").trim().split("\n")[0] }) };
}

/**
 * Wie viele Commits von `origin/<mainBranch>` dem lokalen `<mainBranch>` fehlen (Issue #3955): der zuletzt
 * geholte Stand, ohne Netz. `null`, wenn einer der beiden Zweige fehlt — ein unbekannter Rueckstand.
 */
export function hauptzweigRueckstand(repoRoot, mainBranch) {
  const res = gitIm(repoRoot, ["rev-list", "--count", `refs/heads/${mainBranch}..refs/remotes/origin/${mainBranch}`]);
  return res.status === 0 ? Number(String(res.stdout).trim()) : null;
}

/** Holt `origin/<mainBranch>`, ohne die Hauptkopie zu beruehren; Rueckgabe der Fehlertext oder `null`. */
function hauptzweigHolen(repoRoot, mainBranch) {
  try {
    netzGit(repoRoot, ["fetch", "-q", "origin", `refs/heads/${mainBranch}:refs/remotes/origin/${mainBranch}`]);
    return null;
  } catch (err) {
    return err.message;
  }
}

/** Die offenen Dateien der Hauptkopie; nicht lesbar gilt als keine, der Grund steht dann beim Nachziehen. */
function offeneDateien(repoRoot) {
  try {
    return gitReste(repoRoot, configVonPlatte(repoRoot), { pfade: true });
  } catch {
    return [];
  }
}

/**
 * Die Pruefung vor jedem Umsetzungslauf (Issue #3955, Regel `R-main-branch-current`), gemeinsam fuer
 * Taktgeber, Start von Hand und Kette: die Hauptkopie mit `hauptkopieNachziehen` nachziehen, dann den
 * Rueckstand messen. Auf einem anderen Zweig wird nicht nachgezogen, aber gemessen. Lehnt `pruefen` das
 * Nachziehen ab, wird `origin/<mainBranch>` trotzdem geholt: Sonst bliebe ein Rueckstand unbemerkt, der
 * seit dem letzten Abruf entstand. Offene Dateien bewegt das Kit nie. Ohne `origin` geschieht nichts.
 *
 * Mit `nurMessen` (Trockenlauf) wird nichts geholt und nichts bewegt, mit `nurBeiRueckstand` (ein Lauf,
 * den der Taktgeber gestartet hat) nur, wenn schon einer bekannt ist.
 *
 * Rueckgabe `{ rueckstand, grund, dateien }`: `rueckstand` die fehlenden Commits oder `null`, wenn
 * unbekannt, `grund` warum das Nachziehen nicht gelang, `dateien` die offenen Dateien bei Rueckstand.
 */
export function hauptzweigPruefen(repoRoot, mainBranch, pruefen = nachziehenPruefen, { nurMessen = false, nurBeiRueckstand = false } = {}) {
  const messen = (grund) => {
    const rueckstand = hauptzweigRueckstand(repoRoot, mainBranch);
    return { rueckstand, grund, dateien: rueckstand > 0 ? offeneDateien(repoRoot) : [] };
  };
  if (nurMessen || gitIm(repoRoot, ["remote", "get-url", "origin"]).status !== 0) return messen(null);
  if (nurBeiRueckstand && (hauptzweigRueckstand(repoRoot, mainBranch) ?? 0) === 0) return messen(null);
  if (String(gitIm(repoRoot, ["symbolic-ref", "--quiet", "--short", "HEAD"]).stdout ?? "").trim() !== mainBranch) {
    const fehler = hauptzweigHolen(repoRoot, mainBranch);
    return messen([t("hauptzweigAndererZweig", { haupt: mainBranch }), fehler].filter(Boolean).join(" "));
  }
  let abgelehnt = false;
  const { nachgezogen, grund } = hauptkopieNachziehen(repoRoot, mainBranch, (root) => {
    const urteil = pruefen(root);
    abgelehnt = !urteil.nachziehen;
    return urteil;
  });
  const fehler = abgelehnt ? hauptzweigHolen(repoRoot, mainBranch) : null;
  return messen(nachgezogen ? null : [grund, fehler].filter(Boolean).join(" "));
}

/**
 * Der Halt zum Ergebnis von `hauptzweigPruefen`, `null` ohne bekannten Rueckstand: `meldung` ist der
 * Eintrag der Sammelmeldung mit festem Schluessel, damit derselbe Rueckstand nur einmal gemeldet wird
 * (Dateien und Befehl stehen in seinem Bericht), `karte` der gleichbleibende Satz fuer eine wartende
 * Karte und `zeile` die eine Zeile fuer Protokoll und Abbruch.
 */
export function hauptzweigHalt(mainBranch, { rueckstand, grund, dateien = [] }) {
  if ((rueckstand ?? 0) === 0) return null;
  const einzeilig = String(grund ?? "").replaceAll(/\s+/g, " ").trim();
  const zeilen = [
    t("hauptzweigFehlen", { anzahl: rueckstand, haupt: mainBranch }),
    ...(einzeilig ? [t("hauptzweigGrund", { grund: einzeilig })] : []),
    ...(dateien.length > 0 ? [t("hauptzweigDateien", { dateien: dateien.join(", ") })] : []),
  ];
  return {
    meldung: {
      regel: "hauptzweig-rueckstand", gegenstand: t("hauptzweigGegenstand"), text: t("poHauptzweigRueckstand"),
      bericht: [...zeilen, t("hauptzweigSchritt", { haupt: mainBranch })].join("\n"),
    },
    karte: t("poHauptzweigKarte"),
    zeile: `${t("hauptzweigHalt")} ${zeilen.join(" ")}`,
  };
}

/** Loescht den eigenen Pruefzweig mit Lease auf `commit`; ein Scheitern ist ein Grund, kein Abbruch. */
async function eigenenPruefzweigFreigeben({ repoRoot, config, mainBranch, commit, teil }) {
  try {
    const r = await pruefzweigLoeschen({
      repoRoot, cfg: config, o: { "--delete": "check-branch", "--lease": commit }, mainBranch, produktion: config.productionBranch || "production", cwd: repoRoot, teil,
    });
    return { geloescht: true, zweig: r.zweig, grund: r.grund };
  } catch (err) {
    return { geloescht: false, zweig: null, grund: err.message };
  }
}

/**
 * `publish-run --run <id>` (Issue #2708, Plan #2642, A4, E15): veroeffentlicht den Kopf des Laufstands
 * `zustand.geprueft`, wenn die Phase `gruen` ist, Sicherheitspruefung und Code-Review an genau diesem
 * Commit `gruen` sind und er als Fast-Forward auf `origin/<mainBranch>` folgt. Das Code-Review liest es
 * aus `codeReview` im Zustand des Laufs: Es laeuft in der Phase `veroeffentlichen` (Issue #2845). Spaeter fertige Karten
 * (lokale Commits, fremde Pruefzweige) halten es nicht an. Danach `attempt`, `integration --pushed`,
 * `code delivery end --model <Modell des Laufs>`, das Nachziehen der Hauptkopie nur nach
 * `catch-up-check` und das Loeschen des eigenen Pruefzweigs mit Lease; kein Nach-Push-Schritt.
 *
 * Rueckgabe `{ ok: true, ergebnis, id, commit, basis, zweig, grund, sicherheit, codeReview, ... }` mit
 * `ergebnis` aus `PUBLISH_RUN_ERGEBNISSE`; nach dem Push dazu `nachziehen`, `pruefzweig`, `hinweise`
 * (je gescheitertem Folgeschritt eine Zeile; der Push ist dann schon geschehen) und `naechsterSchritt`.
 * Eine unbekannte Lauf-ID wirft (Exit 1). `teil` ist der Pro-Teil `card-check` (ohne Angabe geladen),
 * `lauf` der Veroeffentlichungslauf; `umgebung` ersetzt `kommando` (die Kit-Werkzeuge) und
 * `nachziehenPruefen` fuer Tests.
 */
export async function laufVeroeffentlichen({ repoRoot, config, id, teil, lauf = null, umgebung = {} }) {
  const u = { kommando: (skript, args) => kitKommando(repoRoot, skript, args), nachziehenPruefen, ...umgebung };
  const l = lauf ?? await laufLaden(repoRoot);
  if (!l) throw new Error(t("prOhneLauf"));
  const zustand = l.zustandLesen(repoRoot);
  if (!id || zustand.auftrag?.id !== id) {
    throw new Error(t("prUnbekannt", { id: String(id), datei: l.ZUSTAND_DATEI, aktuell: zustand.auftrag?.id ?? t("prKeinLauf") }));
  }
  const kp = teil === undefined ? await kartenpruefungLaden(repoRoot) : teil;
  if (!kp) throw new Error(t("prOhnePro"));
  const mainBranch = hauptzweig(repoRoot, config);
  const commit = zustand.geprueft ?? null;
  const ende = (ergebnis, grund, felder = {}) => ({ ok: true, ergebnis, id, commit, basis: null, zweig: mainBranch, grund, sicherheit: null, codeReview: null, ...felder });
  if (zustand.phase !== "gruen" || !commit) return ende("nicht-gruen", t("prNichtGruen", { phase: zustand.phase ?? "?" }));
  if (!commitDa(repoRoot, commit)) return ende("nicht-gruen", t("prKeinCommit", { commit: kurz(commit) }));

  netzGit(repoRoot, ["fetch", "-q", "origin", `refs/heads/${mainBranch}:refs/remotes/origin/${mainBranch}`]);
  const basis = gitOk(repoRoot, ["rev-parse", `refs/remotes/origin/${mainBranch}`]);
  const status = kp.statusLesen(repoRoot);
  const sicherheit = sicherheitFuer(status, commit, config);
  // Das Code-Review am Endstand steht im Zustand des Laufs, nicht in der Statusdatei der Pruefung je Karte (Issue #2845, Plan #2837 E8).
  const laufReview = { codeReview: zustand.codeReview ?? null, codeReviewLaeufe: zustand.codeReview?.laeufe ?? [] };
  const codeReview = codeReviewFeld({ status: laufReview, commit, config, basisCommit: basis });
  const urteil = { basis, sicherheit, codeReview };
  const hinweise = [];
  const folgeschritt = (schritt, r) => {
    if (!r.ok) hinweise.push(t("prSchrittGescheitert", { schritt, meldung: r.zeile }));
  };
  const auslieferung = (ausgang) => folgeschritt("code delivery end", u.kommando("board.mjs", [
    "code", "delivery", "end", "--base", basis, "--commit", commit, "--way", "build-dienst", "--build", "gruen", "--outcome", ausgang, "--model", l.laufModellName(config),
  ]));
  const nichtUebertragen = (ergebnis, grund) => {
    auslieferung("nicht-uebertragen");
    return ende(ergebnis, grund, { ...urteil, hinweise });
  };
  const anlauf = async (args) => {
    try {
      const r = await anlaufFesthalten(repoRoot, ["--base", basis, "--commit", commit, ...args], { teil: kp });
      hinweise.push(...(r.hinweise ?? []));
    } catch (err) {
      hinweise.push(t("prSchrittGescheitert", { schritt: "attempt", meldung: err.message }));
    }
  };

  // E15: nur `gruen` fuer beide; `entfallen`, `ausfall`, `rot` und ein fehlendes Urteil halten an.
  if (sicherheit?.ergebnis !== "gruen" || codeReview.ergebnis !== "gruen") {
    return nichtUebertragen("nicht-gruen", t("prUrteil", { commit: kurz(commit), sicherheit: sicherheitText(sicherheit), codeReview: codeReviewText(codeReview) }));
  }
  if (gitIm(repoRoot, ["merge-base", "--is-ancestor", basis, commit]).status !== 0) {
    return nichtUebertragen("kein-fast-forward", t("prKeinFastForward", { commit: kurz(commit), haupt: mainBranch, basis: kurz(basis) }));
  }
  try {
    await zielUebertragen({ repoRoot, cfg: config, o: { "--to": "main", "--commit": commit }, mainBranch, produktion: config.productionBranch || "production", cwd: repoRoot, nachweis: "veroeffentlichungslauf" });
  } catch (err) {
    await anlauf(["--result", "aborted", "--reason", err.message]);
    return nichtUebertragen("abgewiesen", t("prAbgewiesen", { commit: kurz(commit), haupt: mainBranch, meldung: err.message }));
  }

  await anlauf(["--result", "pushed"]);
  folgeschritt("integration --pushed", u.kommando("checks.mjs", ["integration", "--pushed", commit]));
  auslieferung("uebertragen");
  const nachziehen = hauptkopieNachziehen(repoRoot, mainBranch, u.nachziehenPruefen);
  const pruefzweig = await eigenenPruefzweigFreigeben({ repoRoot, config, mainBranch, commit, teil: kp });
  return ende("veroeffentlicht", t("prFertig", { commit: kurz(commit), haupt: mainBranch, basis: kurz(basis) }), {
    ...urteil, nachziehen, pruefzweig, hinweise, naechsterSchritt: t("prNachziehenEigenerRechner", { haupt: mainBranch }),
  });
}

/** Der Aufruf `publish-run --run <id>` mit der Config der Hauptkopie samt persoenlichen Feldern. */
async function laufVeroeffentlichenAufruf(repoRoot, cliArgs) {
  const id = flagWert(cliArgs, "--run");
  if (cliArgs.length !== 2 || cliArgs[0] !== "--run" || !id || id.startsWith("-")) throw new Error(t("prForm"));
  return laufVeroeffentlichen({ repoRoot, config: configMitPersoenlichem(repoRoot), id, teil: undefined });
}

/**
 * `im <pfad> -- <kommando> [argumente]` (Issue #1372): Die Release-Skills fahren die
 * Schritte aus RELEASING.md im Worktree, ohne `cd`. Claude Code setzt das
 * Arbeitsverzeichnis ausserhalb der erlaubten Verzeichnisse nach jedem Aufruf zurueck, und
 * `cd <pfad> && …` fiele nicht mehr unter `sandbox.excludedCommands`. Gestartet wird ohne
 * Shell — die Argumente gehen woertlich durch —, mit geerbter Ausgabe; der Rueckgabewert
 * ist der Exitcode des Kommandos.
 */
function imWorktree(cliArgs) {
  const [pfad, trenner, programm, ...argumente] = cliArgs;
  if (!pfad || pfad === "--" || trenner !== "--" || !programm) {
    throw new Error(t("imForm"));
  }
  if (!existsSync(pfad) || !statSync(pfad).isDirectory()) throw new Error(t("imKeinVerzeichnis", { pfad }));
  const res = spawnSync(programm, argumente, { cwd: pfad, stdio: "inherit" });
  if (res.error) throw new Error(t("imStart", { programm, grund: res.error.message }));
  return res.status ?? 1;
}

/**
 * Die Unterkommandos (ausser `in`) mit ihrem Aufruf; als Tabelle, damit ein weiteres die
 * Verzweigung in `fuehreAus` nicht laenger macht (Issue #2708).
 */
const UNTERKOMMANDOS = Object.freeze({
  "catch-up-check": () => ({ ok: true, ...nachziehenPruefen(repoWurzel()) }),
  create: (cliArgs) => anlegen(repoWurzel(), cliArgs),
  remove: (cliArgs) => entfernen(repoWurzel(), cliArgs),
  return: (cliArgs) => rueckweg(repoWurzel(), cliArgs),
  "record-preparation": (cliArgs) => vorbereitungFesthaltenAufruf(repoWurzel(), cliArgs),
  // Das Urteil traegt das Feld `mutation` mit (Issue #1673, Plan #1671, E4): `/push-main`
  // nennt bei einer Uebernahme den Mutationstest der Vorbereitung, statt ihn neu zu fahren.
  "check-preparation": (cliArgs) => vorbereitungPruefenAufruf(repoWurzel(), cliArgs.includes("--discard")),
  "clean-check-branch": () => pruefzweigBereinigen(repoWurzel()),
  fetch: (cliArgs) => holen(repoWurzel(), cliArgs),
  push: (cliArgs) => uebertragen(repoWurzel(), cliArgs),
  attempt: (cliArgs) => anlaufFesthalten(repoWurzel(), cliArgs),
  "publish-state": (cliArgs) => veroeffentlichungsStandAufruf(repoWurzel(), cliArgs),
  "publish-run": (cliArgs) => laufVeroeffentlichenAufruf(repoWurzel(), cliArgs),
  "code-review-run": (cliArgs) => codeReviewAnlaufAufruf(repoWurzel(), cliArgs),
  "card-check-state": (cliArgs) => pruefstandAufruf(cliArgs),
  "merge-evidence": (cliArgs) => mergeNachweisAufruf(repoWurzel(), cliArgs),
  "pacer-state": () => taktgeberZeileAufruf(),
});

async function fuehreAus(kommando, cliArgs) {
  altnameAbweisen(ALTE_BEFEHLE, kommando);
  for (const arg of cliArgs) altnameAbweisen(ALTE_OPTIONEN, arg);
  if (!Object.hasOwn(UNTERKOMMANDOS, kommando)) throw new Error(t("unbekannt", { kommando }));
  return UNTERKOMMANDOS[kommando](cliArgs);
}

// Die Hilfe gibt es genau einmal, englisch, in jedem Projekt (Issue #1564, Plan #1548 E7).
function hilfe() {
  return `worktree.mjs (claude-workflow-kit v${KIT_VERSION}) — worktree for the release skills

  create [--prefix <p>] [--ref <ref>] [--issue <n>]     Worktree on <ref> (default HEAD),
      [--pristine]                                      then the installCommand of the config
                                                        --pristine: every versioned file as in
                                                        <ref>, installCommand from <ref>, not
                                                        from the main copy
  remove <path>                                         Tear down the worktree
  catch-up-check                                        May the local main be rebased?
  return <path>                                         Summary, executions, findings back
  record-preparation <path> --result <${Object.keys(ERGEBNIS_WERTE).join("|")}>
      [--open "<text>"]... [--fetch <${Object.keys(FETCH_WERTE).join("|")}>]
      [--security <result>]
                                                        Records the push preparation:
                                                        reference refs/kit/push-vorbereitet on
                                                        HEAD of the worktree, file
                                                        .claude/push-vorbereitung.json;
                                                        --security: the field ergebnis of
                                                        issue-review security-result as it is,
                                                        valid for exactly that commit
  check-preparation [--discard]                         May /push-main take over the prepared
                                                        state? No git fetch of its own.
                                                        Field mutation: the mutation test of
                                                        the preparation run, or null
                                                        Reason sicherheit: no green security
                                                        review for the prepared commit
                                                        --discard deletes file and reference
  attempt --base <sha> --commit <sha>                   Records one attempt of push main in
      --result <${Object.keys(ANLAUF_WERTE).join("|")}>
      [--reason <text>]                                 .claude/veroeffentlichungen.tsv of the
                                                        main copy: time, base, commit, result,
                                                        reason; attempts with the same base
                                                        count as one publication up to the
                                                        first pushed; field meldung: text for
                                                        the PO after red or aborted
  clean-check-branch                                    Catches up on the release of the check
                                                        branch from .claude/pruefzweig-offen.json:
                                                        deletes it on origin only with lease on
                                                        the recorded commit, never mainBranch or
                                                        productionBranch; fields bereinigt,
                                                        zweig, grund
  fetch                                                 git fetch origin <mainBranch> in the main
                                                        copy, the branch from the config; no
                                                        free argument; fields zweig, commit, grund
  push [--in <path>] [--commit <sha>]                   Pushes <sha> (default HEAD of <path>, a
      --to main|check-branch|full-check-branch          worktree of this repo, or of the main
      [--with-human-word]                               copy) to mainBranch, to the own check
                                                        branch of the card check or to
                                                        pushCheck.branch for the full run; never
                                                        productionBranch, no --force. To main only
                                                        with evidence for the tree of <sha>: green
                                                        check and cleared security review, no red
                                                        code review; otherwise only with
                                                        --with-human-word, set solely after the
                                                        explicit word of the human. The fields
                                                        nachweis and grund name the way taken
  push --delete check-branch|full-check-branch          Deletes that check branch on origin
      --lease <sha>                                     only while it stands on <sha>; never
                                                        without --lease. With check-branch also
                                                        the own transfer branch
                                                        transfer/<check branch>, with lease and
                                                        only when <sha> carries all its
                                                        commits. fetch, push and
                                                        clean-check-branch refuse when an
                                                        executable pre-push or
                                                        reference-transaction hook is in effect
                                                        (also via core.hooksPath); publish-state
                                                        then names it as the cause
  publish-state [--no-fetch]                            The checked state for push main (Pro):
                                                        fetches (not with --no-fetch, after a
                                                        fetch with git), then JSON with ergebnis,
                                                        commit, zweig, karten, jobs, adresse,
                                                        sicherheit, codeReview, kitStand,
                                                        handgriff, ursache, grund, wartend
                                                        (cards waiting for the full check and
                                                        expected duration), naechsterSchritt,
                                                        meldung (text for the PO if nothing is
                                                        published); checks and starts nothing
                                                        itself
  publish-run --run <id>                                Publishes the head of publish run <id>
                                                        (Pro) without asking: only when the run
                                                        state is checked green, with security
                                                        review and code review green at that
                                                        commit and as a fast-forward on
                                                        origin/<mainBranch>, no --force; then
                                                        attempt, integration --pushed, code
                                                        delivery end with the run's model, catch-up
                                                        of the main copy only if catch-up-check
                                                        allows it, no post-push step, deletes only
                                                        the own check branch with lease. JSON with
                                                        ergebnis and grund; unknown run id: exit 1
  code-review-run --commit <sha> [--full]              Runs the code review for <sha> (Pro)
                                                        immediately before the push: reads the
                                                        state since origin/<mainBranch>; deadline
                                                        is the time left until 10 minutes after
                                                        code delivery begin minus one minute,
                                                        with --full 10 minutes of its own; cost
                                                        per attempt against night.chain.costUsd.
                                                        File .claude/code-review.json (codeReview,
                                                        anlauf, laeufe). JSON with the field
                                                        codeReview as in publish-state and
                                                        anlauf; no fetch; without Pro null.
                                                        Afterwards the comment "## Code-Review
                                                        vor dem Veröffentlichen" on every card
                                                        read
  code-review-run --commit <sha> --published-with-yes  Records that <sha> was published with yes
                                                        (veroeffentlichtMitJa in
                                                        .claude/code-review.json) and notes it on
                                                        the cards read; starts no code review
  card-check-state [--fetch]                            The state of the card check for session
                                                        line and desktop app (Pro): JSON with
                                                        zustand, ergebnis, stand, karten,
                                                        ohneKarte, seit, gelesen, reparatur,
                                                        frueher, geprueft, veroeffentlichen,
                                                        zeile, meldung, ende; reads the status
                                                        file, --fetch also fetches origin unless
                                                        a check holds the lock; without Pro
                                                        zustand: null and no git call
  merge-evidence --commit <sha>                         The evidence of <sha> for merge production
                                                        (Pro): JSON with prueflaeufe and zeile,
                                                        set only when the evidence is composed
                                                        of several check runs; runs no check
  pacer-state                                           The pacer's line at session start (Pro):
                                                        JSON with zeile (daily limit reached,
                                                        failed cards) or null; without Pro null
  in <path> -- <command> [arguments]                    Starts <command> with <path> as
                                                        working directory, without a shell; output
                                                        and exit code of the command pass through

The last line of the output is always JSON — except for 'in', which passes the output of
the command through and writes JSON only on an error of its own.
`;
}

async function main() {
  const [kommando, ...cliArgs] = process.argv.slice(2);
  if (!kommando || kommando === "--help" || kommando === "-h") {
    process.stdout.write(hilfe());
    return;
  }
  try {
    if (kommando === "in") {
      process.exitCode = imWorktree(cliArgs);
      return;
    }
    process.stdout.write(`${JSON.stringify(await fuehreAus(kommando, cliArgs))}\n`);
  } catch (err) {
    process.stdout.write(`${JSON.stringify({ ok: false, fehler: err.message, ...(err.meldung ? { meldung: err.meldung } : {}) })}\n`);
    process.exit(1);
  }
}

// Nur als CLI ausfuehren, nicht beim Import (z. B. durch die node:test-Suite).
// realpathSync statt resolve: Node loest fuer import.meta.url Symlinks auf (macOS:
// /var -> /private/var), ein nur normalisierter argv[1] wuerde dann nie matchen.
let runAsCli = false;
if (process.argv[1]) {
  try {
    runAsCli = realpathSync(process.argv[1]) === fileURLToPath(import.meta.url);
  } catch { /* argv[1] nicht aufloesbar -> kein CLI-Start */ }
}
if (runAsCli) await main();
