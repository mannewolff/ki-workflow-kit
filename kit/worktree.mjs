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
 *   node .claude/kit/worktree.mjs publish-state
 *   node .claude/kit/worktree.mjs code-review-state --commit <sha>
 *   node .claude/kit/worktree.mjs card-check-state [--fetch]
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
 * Runner, seit Issue #2012 ein Community-Nachbar (Plan #2008 A1); sie kommt ueber einen
 * abgefangenen `import()` von `night.mjs`. Fehlt er, hat ihn auch niemand vorbereitet:
 * `check-preparation` meldet keine Vorbereitung, und `record-preparation` haelt nichts fest.
 * `clean-check-branch` dagegen
 * braucht den Runner nicht (Plan #1965, E8, E13): Es liest `.claude/pruefzweig-offen.json`
 * ueber `board/arbeitskopie.mjs` und laeuft in Community und Pro. `night.mjs` seinerseits kennt
 * diese Datei nicht; der Runner bleibt ohne sie vollstaendig.
 *
 * AUSGABE: eine Zeile JSON auf stdout, immer als LETZTE Zeile — der Rueckweg kann ihr einen
 * Hinweis des Runners voranstellen (`befundeZurueck` protokolliert ein gescheitertes
 * Anhaengen, statt daran zu scheitern). Bei einem Fehler steht `{"ok":false,"fehler":…}`
 * und der Exitcode ist 1.
 */

import { spawnSync } from "node:child_process";
import { existsSync, copyFileSync, mkdirSync, readFileSync, appendFileSync, realpathSync, statSync, rmSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

// Der Normalisierer der Einstellungsnamen aus dem Board-Teil config-namen (Issue #1436, Plan
// #1420 E10): Er bildet eine englisch benannte Config auf die deutschen Namen ab, die dieses
// Modul liest. Dynamisch und abgefangen, denn das Modul laeuft auch allein ohne den Board-Teil;
// fehlt er, bleibt die Config, wie sie gelesen wurde.
const { normalisiereConfig = (roh) => ({ config: roh, hinweise: [] }) } =
  await import(new URL("./board/config-namen.mjs", import.meta.url).href).catch(() => ({}));

// Die Ableitung der Strenge (Issue #2534), abgefangen wie oben: Ohne den Board-Teil gilt eine
// entfallene Sicherheitspruefung nicht als gruen.
const { strengeVorgaben = () => ({}) } =
  await import(new URL("./board/strenge.mjs", import.meta.url).href).catch(() => ({}));

import {
  worktreeAnlegen, worktreeEntfernen, worktreesAufraeumen, befundeZurueck, nachziehenPruefen, ohneVorbereitung,
  configVonPlatte, pruefzweigOffenLesen, PRUEFZWEIG_OFFEN_DATEI, gitIm,
} from "./board/arbeitskopie.mjs";
import { meldungBauen, TEXTE as TEXTE_MELDUNG } from "./board/meldung.mjs";
import { TEXTE } from "./texte/worktree.mjs";

// Kit-Stand, aus dem diese Datei stammt (Issue #170). Bewusst KEINE eigene
// Versionsachse: der Wert ist die Kit-Version aus install.mjs und wird von
// tools/sync-blobs.mjs eingestempelt. Nicht von Hand aendern.
const KIT_VERSION = "6.3.0";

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

const SUPPORT = "poSupportFragen";

/**
 * Die Meldung fuer den PO zu einem Rot oder Abbruch beim Veroeffentlichen (Issue #2300, Plan #2238
 * A3, A9; Fachplan #1821, Kriterium 5): `satz` sagt, dass nichts veroeffentlicht wurde, `aussage`
 * ist genau eine der drei aus board/meldung.mjs. Der Support ist selbst die Handlung, die beiden
 * anderen stehen im Satz; ohne `handlung` ist nichts zu tun. Nennt der Support-Fall eine `handlung`
 * (Issue #2312), steht sie an seiner Stelle und bringt den Weg zum Support selbst mit.
 */
function poMeldung({ satz, aussage, handlung, einzelheiten }) {
  const sagt = namen.text(TEXTE_MELDUNG, aussage);
  const beiSupport = aussage === SUPPORT;
  return meldungBauen({
    was: beiSupport ? t(satz) : `${t(satz)} ${sagt}`,
    handlungen: beiSupport && !handlung ? [sagt] : [handlung && t(handlung)].filter(Boolean),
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
 * Das Installationskommando der Hauptkopie — der Weg zu den Abhaengigkeiten (Issue #964).
 *
 * Gelesen wird NUR die geteilte `workflow.config.json`: Das Feld gilt teamweit, genau wie
 * `formatFixCommand`, und eine persoenliche Datei darf es nicht abweichend setzen. Keine
 * oder unlesbare Config ist ein normaler Zustand und heisst "nichts tun" — dieselbe Regel
 * wie in `configVonPlatte` (night.mjs).
 */
function installKommando(repoRoot) {
  try {
    const { config: cfg } = normalisiereConfig(JSON.parse(readFileSync(join(repoRoot, ".claude", "workflow.config.json"), "utf-8")));
    return (cfg.installCommand || "").trim();
  } catch {
    return "";
  }
}

/**
 * Stellt die Abhaengigkeiten IM Worktree her (Issue #964).
 *
 * Ein frischer Worktree traegt nur Versioniertes plus das gespiegelte `.claude/` — weder
 * `node_modules` noch `.venv` oder `vendor/`. Bis #964 stand nur als Text in zwei Skills,
 * dass sie herzustellen sind; am 2026-09-27 brach darum in einem Worktree ein Test nach
 * 43 ms mit ERR_MODULE_NOT_FOUND ab und die Messung war still zu niedrig. Der Schaden ist
 * nicht der rote Lauf, sondern der falsche Messwert — deshalb steht die Vorgabe jetzt hier
 * und nicht mehr nur im Text.
 *
 * Das Kommando kommt aus der Config und braucht deshalb die Shell der Plattform — derselbe
 * Weg, den `night.mjs` fuer `buildChecks` und `formatFixCommand` nimmt (Issue #199). Seine
 * Ausgabe geht VOR der JSON-Zeile auf stdout: Sie ist bei einem Fehlschlag die Diagnose,
 * und die letzte Zeile bleibt JSON.
 *
 * Ein roter Lauf laesst keinen halbfertigen Worktree zurueck — genau aus dem entstand der
 * stille Fehlmesswert.
 */
function installiereIn(pfad, repoRoot, configWurzel = repoRoot) {
  const kommando = installKommando(configWurzel);
  if (!kommando) return null;

  // PATH-Aufloesung bewusst, wie bei den uebrigen Config-Kommandos (S4036, Issue #183).
  const res = spawnSync(kommando, { cwd: pfad, encoding: "utf-8", shell: true });
  const ausgabe = `${res.stdout || ""}${res.stderr || ""}`;
  if (ausgabe.trim() !== "") process.stdout.write(ausgabe.endsWith("\n") ? ausgabe : `${ausgabe}\n`);
  if (res.status === 0) return kommando;

  worktreeEntfernen(pfad, repoRoot);
  const code = res.status === null ? t("signal", { signal: res.signal }) : t("exitCode", { status: res.status });
  throw abbruch(t("installRot", { kommando, code }));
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

function anlegen(repoRoot, cliArgs) {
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
  const installation = installiereIn(pfad, repoRoot, unberuehrt ? pfad : repoRoot);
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

  const quelle = pfadIn(pfad, ZUSAMMENFASSUNG);
  const ziel = pfadIn(repoRoot, ZUSAMMENFASSUNG);
  let zusammenfassung = false;
  if (existsSync(quelle)) {
    mkdirSync(dirname(ziel), { recursive: true });
    copyFileSync(quelle, ziel);
    zusammenfassung = true;
  }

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

/**
 * Der Runner als Community-Nachbar (Issue #2012, Plan #2008 A1), `null`, wenn `night.mjs` fehlt
 * oder sich nicht laden laesst.
 */
const runnerLaden = () => import(new URL("./night.mjs", import.meta.url)).catch(() => null);

/**
 * Der Pro-Teil `card-check` (Issue #2154, Plan #2145, E12) fuer die Installation unter `repoRoot`,
 * `null` ohne ihn: in Community, wenn kit/night/kartenpruefung.mjs fehlt oder wenn kit/board/pro.mjs
 * neben worktree.mjs fehlt. Ein Fehler beim Laden einer vorhandenen Datei geht weiter: Fehlen ist
 * erlaubt, kaputt sein nicht.
 */
async function kartenpruefungLaden(repoRoot) {
  const pro = await import(new URL("./board/pro.mjs", import.meta.url).href).catch(() => null);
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
  const runner = await runnerLaden();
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
 * einer Veroeffentlichung zusammen. Angehaengt, nie ersetzt: Die Datei ist Buchhaltung.
 */
function anlaufFesthalten(repoRoot, cliArgs) {
  const werte = Object.keys(ANLAUF_WERTE).join("|");
  const basis = flagWert(cliArgs, "--base");
  const kennung = flagWert(cliArgs, "--commit");
  const getippt = flagWert(cliArgs, "--result");
  if ([basis, kennung, getippt].some((w) => w === null || w.startsWith("--"))) throw new Error(t("anlaufForm", { werte }));
  const ausgang = internerWert(ANLAUF_WERTE, "--result", getippt);
  const grund = flagWert(cliArgs, "--reason") ?? "";
  const zeitpunkt = new Date().toISOString();
  const datei = pfadIn(repoRoot, VEROEFFENTLICHUNGEN);
  mkdirSync(dirname(datei), { recursive: true });
  appendFileSync(datei, `${[zeitpunkt, basis, kennung, ausgang, grund].map(tsvFeld).join("\t")}\n`, "utf-8");
  const meldung = Object.hasOwn(PO_ANLAUF, ausgang)
    ? poMeldung({ ...PO_ANLAUF[ausgang], einzelheiten: [t("anlaufEinzelStand", { commit: kurz(kennung) }), grund].filter(Boolean).join("\n") })
    : null;
  return { ok: true, datei: VEROEFFENTLICHUNGEN, zeitpunkt, basis, commit: kennung, ausgang, grund, meldung };
}

/**
 * Das Urteil von `vorbereitungPruefen` des Runners, ohne Uebernahme mit `grund` in genau vier
 * Werten (nie-geprueft, stand-geaendert, rot, laeuft) und dem Satz dazu in `detail` (Issue #2134,
 * Plan #2131, E3). Ohne den Runner (Issue #1858) gibt es
 * keine Vorbereitung: dasselbe Urteil wie ohne `.claude/push-vorbereitung.json`, und
 * `--discard` findet weder Datei noch Referenz. Community und Pro urteilen gleich (Issue #2012).
 *
 * Das Feld `buildDienst` ist `null`, in Community wie in Pro (Issue #2154, Plan #2145, E14): In
 * Pro liest `push main` den geprueften Stand aus `publish-state`, das Urteil einer Vorbereitung
 * uebernimmt es nicht mehr. Bis Issue #2154 trug das Feld in Pro das Urteil des Pro-Teils
 * `build-verdict` (Issue #1976, #2017).
 */
async function vorbereitungPruefenAufruf(repoRoot, verwerfen) {
  const runner = await runnerLaden();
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

/** Holt `origin` mit Zeitlimit und ohne Rueckfrage an das Terminal (E5); Rueckgabe, ob es gelang. */
function abrufVersuchen(repoRoot) {
  return spawnSync("git", ["fetch", "-q", "--prune", "origin"], {
    encoding: "utf-8", cwd: repoRoot, timeout: ABRUF_VERSUCH_MS, env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
  }).status === 0;
}

/**
 * Der Abruf von `origin` nach `u.abruf` (E4, E5). Rueckgabe `{ ursache }`, wenn `pflicht` nicht lesen
 * konnte, `{ gescheitert: true }`, wenn `versuch` scheiterte, sonst `{}`.
 */
function abrufFahren(repoRoot, u) {
  if (u.abruf === "ohne") return {};
  if (u.abruf === "versuch") return abrufVersuchen(repoRoot) ? {} : { gescheitert: true };
  if (u.env.SANDBOX_RUNTIME === "1") return { ursache: t("psSandbox") };
  const abruf = gitIm(repoRoot, ["fetch", "-q", "--prune", "origin"]);
  return abruf.status === 0 ? {} : { ursache: t("psAbruf", { fehler: (abruf.stderr || "").trim().split("\n").at(-1) }) };
}

/**
 * Die Commits von `ref`, deren Patch `oben` nicht traegt (`git cherry <oben> <ref>` mit `+`), ohne
 * Release-Commits (E5): `[{ commit, betreff }]`.
 */
function fehlendePatches(repoRoot, teil, oben, ref) {
  const fehlend = [];
  for (const zeile of gitOk(repoRoot, ["cherry", oben, ref]).split("\n")) {
    if (!zeile.startsWith("+")) continue;
    const commit = zeile.slice(1).trim();
    const nachricht = gitOk(repoRoot, ["show", "-s", "--format=%B", commit]);
    if (!teil.istReleaseCommit(nachricht)) fehlend.push({ commit, betreff: nachricht.split(/\r?\n/)[0].trim() });
  }
  return fehlend;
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
    return { ergebnis: "rot", ursache: t("psRot", { rot: rot.join(", ") }), jobs, adresse, rot };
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

/** Das Urteil einer Pruefung auf diesem Rechner (ohne Build-Dienst, E17) aus der Statusdatei. */
function urteilLokal({ repoRoot, teil, pruefung, u }) {
  const felder = { jobs: [], adresse: null, rot: pruefung.rot ?? [] };
  // Ein Abbruch durch den Menschen ist kein Urteil: nicht geprueft, mit seinem Grund (Plan #2503, E8).
  if (pruefung.ergebnis === "abgebrochen") return { ergebnis: "nicht-geprueft", ursache: pruefung.ursache || t("psAbgebrochenMensch"), ...felder };
  if (pruefung.ergebnis === "gruen") return { ergebnis: "gruen", ursache: null, ...felder };
  if (pruefung.ergebnis === "rot") return { ergebnis: "rot", ursache: t("psRot", { rot: felder.rot.join(", ") }), ...felder };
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
  const werte = { push, sicherheit: sicherheit?.ergebnis ?? t("psKeineSicherheit"), codeReview: codeReviewText(codeReview) };
  if (ohneSicherheit && ohneReview) return t("psSchrittOhneBeide", werte);
  if (ohneReview) return t("psSchrittOhneCodeReview", werte);
  if (ohneSicherheit) return t("psSchrittOhneSicherheit", werte);
  return sicherheit.ergebnis === "entfallen" ? t("psSchrittSicherheitEntfallen", { push, strenge: sicherheit.strenge ?? "?" }) : push;
}

/** Der naechste Schritt zu einem Ergebnis; ein Umgebungsfund hat genau einen, den Handgriff (E9). */
function naechsterSchritt({ ergebnis, commit, mainBranch, sicherheit, codeReview, handgriff, reparatur, reparaturAngehalten, nurCodeReview, kommando, grund }) {
  if (handgriff) return handgriff;
  if (grund === "ohne-karte") return t("psSchrittOhneKarte", { kommando });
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
// entfallen, weil die Strenge die Pruefung vor die Auslieferung legt (Issue #2534).
const SICHERHEIT_FREI = Object.freeze(["gruen", "entfallen"]);

// Die Ergebnisse des Code-Reviews, mit denen ein gruener Stand ohne Ja des Menschen veroeffentlicht:
// gruen, oder entfallen, weil die Strenge es ausschaltet (Issue #2541, Plan #2533 E8, E10).
const CODE_REVIEW_FREI = Object.freeze(["gruen", "entfallen"]);

// Die Stufen eines Funds in der Zaehlung je Lauf (Plan #2533 E9), wie in kit/night/codereview.mjs.
const FUND_STUFEN = Object.freeze(["KRITISCH", "WICHTIG", "HINWEIS"]);

/** Die Funde KRITISCH des Code-Reviews, die der Mensch nicht abgewiesen hat, als `Kennung (Fundstelle)`. */
function kritischeFunde(cr) {
  const abgewiesen = new Set(cr.abgewiesen ?? []);
  return (cr.befunde ?? []).filter((b) => b.schweregrad === "KRITISCH" && !abgewiesen.has(b.kennung))
    .map((b) => (b.fundstelle ? `${b.kennung} (${b.fundstelle})` : b.kennung));
}

/** Das Ergebnis des Code-Reviews fuer den naechsten Schritt: Ergebnis mit Fund oder Grund. */
function codeReviewText(codeReview) {
  if (!codeReview?.ergebnis) return t("psKeinCodeReview");
  const was = codeReview.ergebnis === "rot" ? codeReview.kritisch?.join("; ") : codeReview.grund;
  return was ? `${codeReview.ergebnis}: ${was}` : codeReview.ergebnis;
}

/**
 * Die Laeufe des Code-Reviews seit dem letzten Veroeffentlichen (Plan #2533 E9): die Eintraege in
 * `codeReviewLaeufe`, deren `basis` der heutige `origin/<mainBranch>` ist. Ein entfallener Lauf ist
 * keiner und zaehlt nur unter `entfallen`.
 */
function codeReviewLaeufe(status, basisCommit) {
  const alle = (Array.isArray(status.codeReviewLaeufe) ? status.codeReviewLaeufe : []).filter((l) => basisCommit && l?.basis === basisCommit);
  const gelaufen = alle.filter((l) => l.ergebnis !== "entfallen");
  const summe = (feld) => gelaufen.reduce((n, l) => n + (Number.isFinite(l[feld]) ? l[feld] : 0), 0);
  return {
    anzahl: gelaufen.length,
    je: gelaufen.map((l) => ({ commit: l.commit ?? null, pruefer: l.pruefer ?? null, autoren: l.autoren ?? [], funde: l.funde ?? {}, ergebnis: l.ergebnis ?? null })),
    funde: Object.fromEntries(FUND_STUFEN.map((stufe) => [stufe, gelaufen.reduce((n, l) => n + (l.funde?.[stufe] ?? 0), 0)])),
    dauerMs: summe("dauerMs"),
    kostenUsd: Math.round(summe("kostenUsd") * 100) / 100,
    kostenNichtGemessen: gelaufen.filter((l) => typeof l.kostenUsd !== "number").length,
    entfallen: alle.length - gelaufen.length,
  };
}

/** Ein Text mit Zahl: `eins` fuer genau eins, sonst `mehr` mit `{n}`. */
const mitZahl = (n, eins, mehr) => (n === 1 ? t(eins) : t(mehr, { n }));

/** Die Zeile des Berichts zum Veroeffentlichen (Plan #2533 E9; Fachplan #2329, Kriterien 5 und 9). */
function codeReviewZeile(cr, laeufe) {
  if (laeufe.anzahl === 0) return cr.ergebnis === "entfallen" ? t("crZeileEntfallen", { grund: cr.grund }) : t("crZeileKeiner");
  const n = laeufe.kostenNichtGemessen;
  const kosten = [
    n < laeufe.anzahl ? t("crKosten", { usd: laeufe.kostenUsd.toFixed(2) }) : null,
    n > 0 ? mitZahl(n, "crKostenOffenEins", "crKostenOffen") : null,
  ].filter(Boolean).join(", ");
  return t("crZeile", {
    anzahl: mitZahl(laeufe.anzahl, "crLaufEins", "crLaeufe"),
    je: laeufe.je.map((l) => t("crJe", { pruefer: l.pruefer ?? "?", autoren: l.autoren.join(", ") || "?" })).join("; "),
    kritisch: laeufe.funde.KRITISCH, wichtig: laeufe.funde.WICHTIG, hinweis: laeufe.funde.HINWEIS,
    sekunden: Math.round(laeufe.dauerMs / 1000), kosten,
  });
}

/**
 * Das Feld `codeReview` von `publish-state` und `code-review-state` (Issue #2541, Plan #2533 E9, E10,
 * E13): das Ergebnis fuer `commit` nur, wenn das der Statusdatei diesem Commit gilt, wie bei der
 * Sicherheitspruefung; `entfallen`, solange die Strenge das Code-Review ausschaltet, sonst nie. Dazu
 * die Funde KRITISCH, die Laeufe seit dem letzten Veroeffentlichen und die Zeile des Berichts.
 */
export function codeReviewFeld({ status, commit, config, basisCommit }) {
  const s = status.codeReview?.commit === commit ? status.codeReview : null;
  const vorgaben = strengeVorgaben(config ?? {});
  const entfaellt = vorgaben.codeReview === "aus";
  const gilt = s && (s.ergebnis !== "entfallen" || entfaellt);
  let cr = { ergebnis: null, commit, grund: t("psKeinCodeReview"), befunde: [], pruefer: null };
  if (gilt) {
    cr = { ergebnis: s.ergebnis, commit, grund: s.grund ?? null, befunde: s.befunde ?? [], pruefer: s.pruefer ?? null, ...(s.strenge ? { strenge: s.strenge } : {}) };
  } else if (entfaellt) {
    // Schaltet die Strenge das Code-Review aus, laeuft keines, auch ohne Eintrag fuer diesen Commit (E8).
    cr = { ...cr, ergebnis: "entfallen", strenge: vorgaben.strenge };
  }
  if (cr.ergebnis === "entfallen") cr.grund = t("crEntfallen", { strenge: cr.strenge ?? "?" });
  cr.kritisch = gilt ? kritischeFunde(s) : [];
  cr.laeufe = codeReviewLaeufe(status, basisCommit);
  cr.zeile = codeReviewZeile(cr, cr.laeufe);
  return cr;
}

/**
 * Das Sicherheitsurteil der Statusdatei fuer `commit`, oder `null`. Ein `entfallen` gilt nur, solange
 * die Strenge die Pruefung weiter vor die Auslieferung legt, wie in der Vorbereitung (Issue #2534).
 */
function sicherheitFuer(status, commit, config) {
  const s = status.sicherheit;
  if (s?.commit !== commit) return null;
  if (s.ergebnis === "entfallen" && strengeVorgaben(config ?? {}).sicherheit !== "vor-auslieferung") return null;
  return { ergebnis: s.ergebnis, ursache: s.ursache ?? null, befunde: s.befunde ?? [], ...(s.strenge ? { strenge: s.strenge } : {}) };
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
function poAusgang({ ergebnis, handgriff, reparatur, reparaturAngehalten, sicherheit, codeReview, nurCodeReview }) {
  if (ergebnis === "gruen" || (nurCodeReview && !handgriff)) return wortAusgang({ sicherheit, codeReview });
  if (ergebnis === "nicht-lesbar") return { satz: "poNichtLesbar", aussage: SUPPORT, handlung: "poNichtLesbarHandlung" };
  if (ergebnis !== "rot" && !Object.hasOwn(PO_ERGEBNIS, ergebnis)) return null;
  if (handgriff) return { satz: "poUmgebung", aussage: SUPPORT };
  if (ergebnis !== "rot") return { satz: PO_ERGEBNIS[ergebnis], aussage: SUPPORT };
  if (!reparatur?.length) return { satz: "poRotOhne", aussage: SUPPORT };
  return reparaturAngehalten ? { satz: "poRotAngehalten", aussage: SUPPORT } : { satz: "poRotSelbst", aussage: "poKitVersuchtSelbst" };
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

/**
 * Beurteilt den geprueften Commit, der alle lokalen Commits schon enthaelt (E12): Konflikt, ein
 * Stand, der nie uebertragen wurde, fehlende fremde Koepfe, kein Fast-Forward, sonst das Urteil des
 * Build-Diensts. Rueckgabe `[ergebnis, felder]`.
 */
async function geprueftenCommitBeurteilen({ repoRoot, config, teil, status, commit, fremde, basis, mainBranch, u }) {
  const pruefung = status.pruefung;
  const sicherheit = sicherheitFuer(status, commit, config);
  const codeReview = codeReviewFeld({ status, commit, config, basisCommit: gitOk(repoRoot, ["rev-parse", basis]) });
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
  if (pruefung.ergebnis === "nicht-geprueft" && !pruefung.gepusht) {
    return ["nicht-geprueft", { ...kopf, ursache: pruefung.ursache ?? t("psKeinePruefung") }];
  }
  for (const ref of fremde) {
    const fehlt = fehlendePatches(repoRoot, teil, commit, ref);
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
    handgriff: urteil.ergebnis === "nicht-lesbar" ? null : kopf.handgriff,
    reparatur: urteil.ergebnis === "rot" ? pruefung.reparatur : null,
    reparaturAngehalten: urteil.ergebnis === "rot" ? pruefung.reparaturAngehalten : null,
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
 * `teil` ist der Pro-Teil `card-check`, `kit` der Runner fuer den Kit-Stand (oder `null`);
 * `umgebung` ersetzt ausserdem Code-Host, Uhr, Lebenspruefung, Rechner und Umgebungsvariablen fuer Tests.
 */
export async function veroeffentlichungsStand({ repoRoot, config, teil, kit = null, umgebung = {} }) {
  const u = {
    codeHost: async (cfg) => (await import(new URL("./board/adapter.mjs", import.meta.url).href)).resolveCodeHost(cfg),
    jetzt: Date.now, lebt: undefined, rechner: undefined, env: process.env, abruf: "pflicht", nurStatus: false, ...umgebung,
  };
  const mainBranch = config?.mainBranch || "main";
  const basis = `origin/${mainBranch}`;
  const kommando = teil.ERNEUT_KOMMANDO;
  const kitStand = kitStandMelden(repoRoot, mainBranch, kit);
  // Der eigene Pruefzweig: `push main` loescht nach dem Push nur ihn, mit Lease auf `commit` (Issue #2157).
  const zweig = teil.eigenerPruefzweig(config, u.rechner ? { rechner: u.rechner } : {});
  const anzeige = u.nurStatus ? { status: teil.statusLesen(repoRoot), lauf: teil.pruefungLaeuft(repoRoot, { lebt: u.lebt }) } : {};
  let abrufGescheitert = false;
  let offen = { eigeneOffen: null, ungeprueft: null, ohneKarte: [], ungeprueftOhneKarte: [], juengsterCommit: null, juengsterCommitZeit: null };
  let abbruch = anzeige.status?.abbruch ?? null;
  const melden = (ergebnis, felder = {}) => {
    const stand = {
      ok: true, ergebnis, commit: null, zweig, karten: [], jobs: [], adresse: null, sicherheit: null, codeReview: null, kitStand, handgriff: null, ursache: null,
      grund: null, abrufGescheitert, ...offen, abbruch, ...anzeige, ...felder,
    };
    stand.naechsterSchritt = naechsterSchritt({ ...stand, mainBranch, kommando });
    stand.meldung = standMeldung(stand);
    delete stand.reparatur;
    delete stand.reparaturAngehalten;
    delete stand.nurCodeReview;
    return stand;
  };

  const abruf = abrufFahren(repoRoot, u);
  abrufGescheitert = abruf.gescheitert === true;
  if (abruf.ursache) return melden("nicht-lesbar", { ursache: abruf.ursache });
  if (gitIm(repoRoot, ["rev-parse", "--verify", "-q", basis]).status !== 0) return melden("nicht-geprueft", { ursache: t("psBasisFehlt", { haupt: mainBranch }) });

  const fremde = teil.fremdeZweige(repoRoot, config?.pushPruefung?.zweig, zweig)
    .filter((ref) => fehlendePatches(repoRoot, teil, basis, ref).length > 0);
  const eigeneOffen = fehlendePatches(repoRoot, teil, basis, mainBranch);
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
  const eigeneFehlen = commit ? fehlendePatches(repoRoot, teil, commit, mainBranch) : eigeneOffen;
  offen.ungeprueft = eigeneFehlen.length;
  const { ohneKarte: ungeprueftOhneKarte, grund } = ungeprueftOhneKarteErmitteln({ repoRoot, teil, commit, eigeneFehlen, fremde, basis });
  offen.ungeprueftOhneKarte = ungeprueftOhneKarte;
  if (eigeneFehlen.length > 0) {
    const lauf = teil.pruefungLaeuft(repoRoot, { lebt: u.lebt });
    if (lauf.laeuft) return melden("laeuft", { commit, karten, ursache: t("psNachlauf", { pid: lauf.pid, commits: commitListe(eigeneFehlen) }) });
    return melden("nicht-geprueft", { commit, karten, grund, ursache: t("psUngeprueft", { commits: commitListe(eigeneFehlen) }) });
  }

  const [ergebnis, felder] = await geprueftenCommitBeurteilen({ repoRoot, config, teil, status, commit, fremde, basis, mainBranch, u });
  return melden(ergebnis, GRUND_ERGEBNISSE.includes(ergebnis) ? { ...felder, grund } : felder);
}

// Die Ergebnisse, an denen eine wartende Aenderung ohne Karte als `grund` steht (E12).
const GRUND_ERGEBNISSE = Object.freeze(["nicht-geprueft", "unvollstaendig"]);

/**
 * Die ungeprueften Commits ohne Karte (E12, E13): aus `eigeneFehlen`, den fremden Pruefzweigen und
 * `basis`, jeweils was der gepruefte `commit` nicht enthaelt (ohne ihn: was `basis` nicht enthaelt).
 * `grund` ist `"ohne-karte"`, wenn es ungepruefte Commits gibt und keiner eine Karte nennt.
 */
function ungeprueftOhneKarteErmitteln({ repoRoot, teil, commit, eigeneFehlen, fremde, basis }) {
  const oben = commit ?? basis;
  const alle = new Map();
  for (const c of [
    ...eigeneFehlen,
    ...fremde.flatMap((ref) => fehlendePatches(repoRoot, teil, oben, ref)),
    ...(commit ? fehlendePatches(repoRoot, teil, commit, basis) : []),
  ]) if (!alle.has(c.commit)) alle.set(c.commit, c);
  const ohneKarte = [...alle.values()].filter(({ betreff }) => teil.karteAusBetreff(betreff) === null);
  return { ohneKarte, grund: alle.size > 0 && ohneKarte.length === alle.size ? "ohne-karte" : null };
}

/**
 * Der Aufruf `publish-state`: laedt den Pro-Teil `card-check` und den Runner fuer den Kit-Stand.
 * In Community gibt es keinen geprueften Stand (`ergebnis: null`), und `push main` prueft selbst.
 * Den Kit-Stand nennt das Kommando zusaetzlich als Zeile vor der JSON-Zeile (E16).
 */
async function veroeffentlichungsStandAufruf(repoRoot) {
  const teil = await kartenpruefungLaden(repoRoot);
  if (!teil) {
    return {
      ok: true, ergebnis: null, commit: null, zweig: null, karten: [], jobs: [], adresse: null, sicherheit: null, codeReview: null, kitStand: null, handgriff: null,
      ursache: null, naechsterSchritt: t("poCommunity"), meldung: null,
    };
  }
  const runner = await runnerLaden();
  const stand = await veroeffentlichungsStand({ repoRoot, config: configVonPlatte(repoRoot) ?? {}, teil, kit: runner });
  if (stand.kitStand?.zeile) process.stdout.write(`${stand.kitStand.zeile}\n`);
  return stand;
}

/**
 * Der Aufruf `code-review-state --commit <sha>` (Issue #2541, Plan #2533 E13): das Feld `codeReview`
 * wie in `publish-state` fuer den Stand, den der volle Weg von `push main` veroeffentlicht (Pro ohne
 * Build-Dienst, `/push-main full`). Liest nur die Statusdatei und `origin/<mainBranch>`, ohne Abruf.
 * In Community `codeReview: null`.
 */
async function codeReviewStandAufruf(repoRoot, cliArgs) {
  const angabe = flagWert(cliArgs, "--commit");
  if (!angabe) throw new Error(t("crOhneCommit"));
  const teil = await kartenpruefungLaden(repoRoot);
  if (!teil) return { ok: true, codeReview: null };
  const config = configVonPlatte(repoRoot) ?? {};
  const commit = gitOk(repoRoot, ["rev-parse", "--verify", `${angabe}^{commit}`]);
  const basis = gitIm(repoRoot, ["rev-parse", "--verify", "-q", `origin/${config.mainBranch || "main"}`]);
  const basisCommit = basis.status === 0 ? basis.stdout.trim() : null;
  return { ok: true, codeReview: codeReviewFeld({ status: teil.statusLesen(repoRoot), commit, config, basisCommit }) };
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
  const config = configVonPlatte(repoRoot) ?? {};
  const jetzt = Date.now();
  try {
    const abruf = cliArgs.includes("--fetch") && !teil.pruefungLaeuft(repoRoot).laeuft ? "versuch" : "ohne";
    const stand = await veroeffentlichungsStand({ repoRoot, config, teil, umgebung: { abruf, nurStatus: true } });
    return { ok: true, ...teil.pruefanzeigeBauen({ stand, jetzt }) };
  } catch (err) {
    if (statusLesbar(teil, repoRoot)) throw err;
    const stand = { ergebnis: "nicht-geprueft", zweig: teil.eigenerPruefzweig(config), ursache: err.message, statusUnlesbar: true };
    return { ok: true, ...teil.pruefanzeigeBauen({ stand, status: {}, lauf: { laeuft: false }, jetzt }) };
  }
}

/**
 * Der Aufruf `pacer-state` (Issue #2444, Plan #2427, E9): die Zeile des Taktgebers zu Sitzungsbeginn
 * aus `sitzungszeile` des Pro-Teils `pacer`. Ohne den Teil `{ ok: true, zeile: null }`.
 */
async function taktgeberZeileAufruf() {
  const repoRoot = repoWurzel();
  const pro = await import(new URL("./board/pro.mjs", import.meta.url).href).catch(() => null);
  const teil = pro ? await pro.proLaden("pacer", undefined, repoRoot) : null;
  return { ok: true, zeile: teil ? teil.sitzungszeile(repoRoot) : null };
}

function statusLesbar(teil, repoRoot) {
  try {
    teil.statusLesen(repoRoot);
    return true;
  } catch {
    return false;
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

  const stand = spawnSync("git", ["ls-remote", "origin", `refs/heads/${zweig}`], { cwd: repoRoot, encoding: "utf-8" });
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

async function fuehreAus(kommando, cliArgs) {
  altnameAbweisen(ALTE_BEFEHLE, kommando);
  for (const arg of cliArgs) altnameAbweisen(ALTE_OPTIONEN, arg);
  if (kommando === "catch-up-check") return { ok: true, ...nachziehenPruefen(repoWurzel()) };
  if (kommando === "create") return anlegen(repoWurzel(), cliArgs);
  if (kommando === "remove") return entfernen(repoWurzel(), cliArgs);
  if (kommando === "return") return rueckweg(repoWurzel(), cliArgs);
  if (kommando === "record-preparation") return vorbereitungFesthaltenAufruf(repoWurzel(), cliArgs);
  // Das Urteil traegt das Feld `mutation` mit (Issue #1673, Plan #1671, E4): `/push-main`
  // nennt bei einer Uebernahme den Mutationstest der Vorbereitung, statt ihn neu zu fahren.
  if (kommando === "check-preparation") return vorbereitungPruefenAufruf(repoWurzel(), cliArgs.includes("--discard"));
  if (kommando === "clean-check-branch") return pruefzweigBereinigen(repoWurzel());
  if (kommando === "attempt") return anlaufFesthalten(repoWurzel(), cliArgs);
  if (kommando === "publish-state") return veroeffentlichungsStandAufruf(repoWurzel());
  if (kommando === "code-review-state") return codeReviewStandAufruf(repoWurzel(), cliArgs);
  if (kommando === "card-check-state") return pruefstandAufruf(cliArgs);
  if (kommando === "pacer-state") return taktgeberZeileAufruf();
  throw new Error(t("unbekannt", { kommando }));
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
  publish-state                                         The checked state for push main (Pro):
                                                        fetches, then JSON with ergebnis,
                                                        commit, zweig, karten, jobs, adresse,
                                                        sicherheit, codeReview, kitStand,
                                                        handgriff, ursache, naechsterSchritt,
                                                        meldung (text for the PO if nothing is
                                                        published); checks and starts nothing
                                                        itself
  code-review-state --commit <sha>                      The code review for <sha> (Pro), for the
                                                        full way of push main: JSON with the
                                                        field codeReview as in publish-state:
                                                        result, reason, critical findings, the
                                                        runs since the last publication and the
                                                        line for the report; reads the status
                                                        file, no fetch; without Pro null
  card-check-state [--fetch]                            The state of the card check for session
                                                        line and desktop app (Pro): JSON with
                                                        zustand, ergebnis, stand, karten,
                                                        ohneKarte, seit, gelesen, reparatur,
                                                        frueher, geprueft, veroeffentlichen,
                                                        zeile, meldung, ende; reads the status
                                                        file, --fetch also fetches origin unless
                                                        a check holds the lock; without Pro
                                                        zustand: null and no git call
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
