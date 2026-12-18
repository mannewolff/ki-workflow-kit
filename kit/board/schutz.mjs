// SPDX-License-Identifier: MIT
/**
 * board/schutz.mjs — der Schutz von Haupt- und Veroeffentlichungszweig ohne Host-Details
 * (Issue #1407, Plan #1405): Zustand ableiten, Ruleset-Soll, Anleitung, Notfall-Gate und
 * Sperre ohne Aufsicht; dazu die Probe auf dem Pruefzweig, `einrichten` und `nachpruefen`
 * (Issue #1408), die `code protection` im Einstieg ruft.
 *
 * Ein Teil von kit/board.mjs. Der Einstieg laedt ihn erst nach der Auskunft ueber
 * --version und --help und exportiert seine Namen unveraendert weiter. Dieser Teil
 * importiert nie aus dem Einstieg: Der Einstieg laedt die Teile, ein Rueckimport waere
 * ein Zyklus.
 *
 * Alles, was den Code-Host betrifft, geht ueber die Operationen des Adapters (Issue #1406):
 * `schutzUnterstuetzt`, `getRulesets`, `getCiStatus`, `hatAdminRecht`, `upsertRuleset`,
 * `pushRef`, `deleteRef`. Nur ob der Pruefzweig auf origin schon steht und wo
 * `origin/<mainBranch>` steht, fragt dieser Teil `git` selbst. Das Notfall-Gate laedt
 * `kit/checks.mjs` erst beim Aufruf: Jeder andere Aufruf von board.mjs braucht es nicht, und es
 * liegt in jeder Installation neben board.mjs, auch ohne Runner (Issue #1857).
 *
 * Bewusst ohne eigene KIT_VERSION (Plan #1199, E19): Die Teile kommen im selben
 * Verzeichnis-Blob wie der Einstieg und werden nie einzeln verteilt.
 *
 * QUELLE DER WAHRHEIT: Diese Datei wird im Kit-Repo (claude-workflow-kit) gepflegt.
 * Aenderungen ausschliesslich hier vornehmen, danach `node tools/sync-blobs.mjs`.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

import { BoardError } from "./grundlagen.mjs";
import { rulesetName } from "./adapter.mjs";
import { text } from "./namen.mjs";

// Die Texte an den Menschen liegen unter kit/texte/board-schutz.mjs (Issue #1526).
import { TEXTE } from "../texte/board-schutz.mjs";

export { TEXTE };

/** Ein Text dieses Teils in der Projektsprache (Issue #1482, E13). */
const t = (schluessel, werte) => text(TEXTE, schluessel, werte);

// Der Satz aus Plan #1405, E10: Bis das Ruleset wieder steht, sagt `status`, was fehlt. Die
// Konstante bleibt der deutsche Wortlaut; `status` meldet ihn in der Projektsprache.
export const SCHUTZ_AUSGESETZT = TEXTE.de.schutzAusgesetzt;
// A7: Ein Stand auf dem Hauptzweig ohne Nachweis des Build-Dienstes wird hiermit nachgeprueft.
export const NACHPRUEFEN_KOMMANDO = "node .claude/kit/board.mjs code protection verify";
// E8: Diese Aktionen pushen oder aendern den Code-Host — ein unbeaufsichtigter Lauf pusht nur
// zum Sichern auf `sicherung/<rechner>` (Plan #2461 E9).
export const NACHT_GESPERRT = Object.freeze(["setup", "suspend", "verify"]);

const ARTEN = Object.freeze(["haupt", "veroeffentlichung"]);

/**
 * Das Soll eines Rulesets (A2, A8) im Format, das `upsertRuleset` annimmt. Beide Arten
 * verlangen die Jobs als Pflichtpruefung, verbieten Force-Push und Loeschen; der
 * Veroeffentlichungszweig nimmt zusaetzlich nur einen Pull Request an, ohne Freigabe.
 * Umgehungen gibt es keine (A6): `bypass_actors` ist leer.
 */
export function rulesetSoll(zweig, jobs, art) {
  if (!ARTEN.includes(art)) throw new BoardError(t("artUnbekannt", { art, arten: ARTEN.join(" | ") }));
  const regeln = [
    {
      type: "required_status_checks",
      parameters: {
        required_status_checks: jobs.map((context) => ({ context })),
        strict_required_status_checks_policy: false,
      },
    },
    { type: "non_fast_forward" },
    { type: "deletion" },
  ];
  if (art === "veroeffentlichung") {
    regeln.push({
      type: "pull_request",
      parameters: {
        required_approving_review_count: 0,
        dismiss_stale_reviews_on_push: false,
        require_code_owner_review: false,
        require_last_push_approval: false,
        required_review_thread_resolution: false,
      },
    });
  }
  return { name: rulesetName(zweig), zweig, art, enforcement: "active", regeln, bypass_actors: [] };
}

/**
 * Was an einem stehenden Ruleset vom Soll abweicht, als Liste kurzer Merkmale. Geprueft
 * werden dieselben Merkmale, die `einrichten` setzt (A9): Regeln des Solls vorhanden,
 * Pflichtjobs, keine Umgehung, keine Freigabe am Pull Request. Zusaetzliche Regeln eines
 * Menschen sind strenger und keine Abweichung. `enforcement` beurteilt der Aufrufer.
 */
function abweichungen(stehend, soll) {
  const befund = [];
  const typen = new Set((stehend.regeln || []).map((r) => r.type));
  for (const regel of soll.regeln) {
    if (!typen.has(regel.type)) befund.push(t("regelFehlt", { typ: regel.type }));
  }
  const sollJobs = soll.regeln.find((r) => r.type === "required_status_checks")
    .parameters.required_status_checks.map((c) => c.context);
  if (sollJobs.length === 0 || !gleicheMenge(stehend.requiredStatusChecks || [], sollJobs)) {
    befund.push(t("pflichtjobs", { ist: liste(stehend.requiredStatusChecks), soll: liste(sollJobs) }));
  }
  if ((stehend.bypassActors || []).length > 0) befund.push(t("bypassNichtLeer"));
  if (soll.art === "veroeffentlichung") {
    const pr = (stehend.regeln || []).find((r) => r.type === "pull_request");
    const freigaben = pr?.parameters?.required_approving_review_count;
    if (pr && freigaben !== 0) befund.push(t("freigaben", { anzahl: freigaben }));
  }
  return befund;
}

function gleicheMenge(a, b) {
  return a.length === b.length && b.every((x) => a.includes(x));
}

function liste(werte) {
  return Array.isArray(werte) && werte.length > 0 ? werte.join(", ") : t("keine");
}

/** Der Kopf von `origin/<zweig>` im lokalen Repository, oder `null`. */
function kopfAusGit(zweig) {
  const res = spawnSync("git", ["rev-parse", "--verify", "--quiet", `refs/remotes/origin/${zweig}`], { encoding: "utf-8" });
  return res.status === 0 ? res.stdout.trim() : null;
}

/**
 * Der Zustand des Schutzes (E1): `{ geschuetzt, fehlt: [...], ungeprueft: null | { commit, kommando },
 * hauptRuleset }`.
 *
 * `fehlt` nennt: einen Code-Host ohne Schutz mit seinem Grund, eine Pruefung vor dem Push
 * ausserhalb des Build-Dienstes, fehlende oder abweichende Rulesets je Zweig und das
 * ausgesetzte Ruleset des Hauptzweigs (E10). Geschuetzt ist das Projekt, wenn nichts fehlt.
 * Das Admin-Recht fragt der Zustand nicht ab (A9): Stehen die Rulesets nach Soll, hat sie
 * jemand eingerichtet, und wer, ist gleich.
 *
 * `ungeprueft` nennt den Kopf von `origin/<mainBranch>`, wenn ein Pflichtjob aus dem
 * Ruleset des Hauptzweigs dort nicht gruen ist (A7). Fremde Laeufe am Commit (SonarQube)
 * zaehlen nicht. Es aendert `geschuetzt` nicht: Der Schutz steht, nur dieser eine Stand kam
 * am Nachweis vorbei.
 *
 * `hauptRuleset` sagt dem Notfallweg, ob er etwas auszusetzen hat (Issue #3531): `fehlt` ohne
 * Ruleset auf `mainBranch`, `ausgesetzt` bei `enforcement` ungleich `active`, sonst `aktiv`;
 * ohne Schutzfunktion des Code-Hosts `null`. Es kommt aus demselben `getRulesets`-Ergebnis
 * wie `fehlt` und aendert `geschuetzt` nicht.
 *
 * `abh.kopfVon(zweig)` liefert den Kopf; Vorgabe ist `git rev-parse` im aktuellen Verzeichnis.
 */
export async function schutzZustand(host, config, { kopfVon = kopfAusGit } = {}) {
  const unterstuetzt = typeof host.schutzUnterstuetzt === "function"
    ? host.schutzUnterstuetzt()
    : { ja: false, grund: t("keinSchutz") };
  if (!unterstuetzt.ja) return { geschuetzt: false, fehlt: [unterstuetzt.grund], ungeprueft: null, hauptRuleset: null };

  const mainBranch = config?.mainBranch || "main";
  const productionBranch = config?.productionBranch || "production";
  const fehlt = [];
  if (config?.pushPruefung?.ort !== "buildDienst") {
    fehlt.push(t("pushPruefung"));
  }

  const rulesets = await host.getRulesets();
  const haupt = rulesets.find((r) => r.zweig === mainBranch) || null;
  // Das Soll beider Zweige traegt die Pflichtjobs des Hauptzweigs: Sie stammen aus der Probe
  // (A3), und der Veroeffentlichungszweig verlangt dieselben (A8).
  const jobs = haupt?.requiredStatusChecks || [];
  fehlt.push(...rulesetBefunde(rulesets, jobs, [[mainBranch, "haupt"], [productionBranch, "veroeffentlichung"]]));

  const kopf = haupt && jobs.length > 0 ? kopfVon(mainBranch) : null;
  const ungeprueft = kopf && !(await pflichtjobsGruen(host, kopf, jobs))
    ? { commit: kopf, kommando: NACHPRUEFEN_KOMMANDO }
    : null;
  return { geschuetzt: fehlt.length === 0, fehlt, ungeprueft, hauptRuleset: hauptRulesetZustand(haupt) };
}

/** Der Zustand des Rulesets auf dem Hauptzweig fuer den Notfallweg (Issue #3531). */
function hauptRulesetZustand(haupt) {
  if (!haupt) return "fehlt";
  return haupt.enforcement === "active" ? "aktiv" : "ausgesetzt";
}

/** Was an den Rulesets der Zweige fehlt: fehlend, ausgesetzt (E10) oder abweichend. */
function rulesetBefunde(rulesets, jobs, zweige) {
  const fehlt = [];
  for (const [zweig, art] of zweige) {
    const stehend = rulesets.find((r) => r.zweig === zweig);
    if (!stehend) {
      fehlt.push(t("rulesetFehlt", { name: rulesetName(zweig) }));
      continue;
    }
    if (stehend.enforcement !== "active") {
      fehlt.push(art === "haupt" ? t("schutzAusgesetzt") : t("rulesetAusgesetzt", { name: rulesetName(zweig) }));
    }
    const befund = abweichungen(stehend, rulesetSoll(zweig, jobs, art));
    if (befund.length > 0) fehlt.push(t("rulesetAbweichung", { name: rulesetName(zweig), befund: befund.join("; ") }));
  }
  return fehlt;
}

/** Ob jeder Pflichtjob am Commit gruen ist; fremde Laeufe (SonarQube) zaehlen nicht (A7). */
async function pflichtjobsGruen(host, commit, jobs) {
  const ci = await host.getCiStatus(commit);
  const gruen = new Set((ci?.jobs || []).filter((j) => j.ergebnis === "gruen" || j.ergebnis === "uebersprungen").map((j) => j.name));
  return jobs.every((job) => gruen.has(job));
}

const REGEL_TEXT = Object.freeze({
  required_status_checks: "Require status checks to pass",
  non_fast_forward: "Block force pushes",
  deletion: "Restrict deletions",
  pull_request: "Require a pull request before merging (Required approvals: 0)",
});

/**
 * Die Anleitung fuer den Menschen, wenn das Kit nichts einrichten darf (A9): je Ruleset die
 * Schritte mit ihrem Ort beim Code-Host. `soll` ist ein Soll aus `rulesetSoll` oder eine
 * Liste davon.
 */
export function anleitung(soll) {
  const abschnitte = [soll].flat().map((s) => {
    const jobs = s.regeln.find((r) => r.type === "required_status_checks")
      .parameters.required_status_checks.map((c) => c.context);
    const zeilen = [
      `Ruleset '${s.name}':`,
      "1. Settings → Rules → Rulesets → New branch ruleset",
      `2. Ruleset Name: ${s.name}, Enforcement status: Active`,
      t("anleitungZiel", { zweig: s.zweig }),
      t("anleitungBypass"),
      t("anleitungRegeln"),
      ...s.regeln.map((r) => `   - ${REGEL_TEXT[r.type] || r.type}`),
      t("anleitungJobs", { jobs: jobs.join(", ") }),
      "7. Create",
    ];
    return zeilen.join("\n");
  });
  return abschnitte.join("\n\n");
}

/**
 * Das Gate des Notfallwegs (E9): gruen nur nach einem zu Ende gefahrenen, gruenen Lauf der
 * Stufe push, dessen gepruefte Dateien im Worktree `pfad` noch denselben Stand haben.
 * Ergebnis und Stufe liest `zusammenfassungBezeugt`, den Stand vergleichen `blobHashes`
 * und `hashesGleich` — dieselben Funktionen, die schon festlegen, wann ein Lauf gruen ist
 * und wann ein Stand derselbe ist. Die Zusammenfassung traegt keinen Commit; ein
 * Release-Commit nach dem Lauf aendert keine gepruefte Datei und haelt das Gate nicht auf.
 *
 * Liefert `{ ok: true }` oder `{ ok: false, grund }`.
 */
export async function notfallGate(pfad) {
  const { zusammenfassungBezeugt, blobHashes, hashesGleich } = await import("../checks.mjs");

  const bezeugt = zusammenfassungBezeugt(pfad, []);
  if (bezeugt.ergebnis !== "gruen") {
    const warum = bezeugt.rot?.hinweis || (bezeugt.rot?.pruefung ? t("rotPruefung", { pruefung: bezeugt.rot.pruefung }) : t("keinGruenerLauf"));
    return { ok: false, grund: t("keinVollerLauf", { warum }) };
  }
  if (bezeugt.stufe !== "push") {
    return { ok: false, grund: t("falscheStufe", { stufe: bezeugt.stufe ?? t("stufeUnbekannt") }) };
  }
  let hashes = null;
  try {
    hashes = JSON.parse(readFileSync(join(pfad, ".claude", "checks-summary.json"), "utf-8")).hashes ?? null;
  } catch {
    // oben schon als gruen gelesen; faellt hier nur bei einem Wettlauf weg — unten abgelehnt
  }
  if (hashes === null || typeof hashes !== "object") {
    return { ok: false, grund: t("keineHashes") };
  }
  let jetzt;
  try {
    jetzt = blobHashes(Object.keys(hashes), pfad);
  } catch (e) {
    return { ok: false, grund: t("standUnlesbar", { fehler: e.message }) };
  }
  if (!hashesGleich(hashes, jetzt)) {
    const geaendert = Object.keys(hashes).filter((d) => hashes[d] !== jetzt[d]);
    return { ok: false, grund: t("seitLaufGeaendert", { dateien: geaendert.join(", ") }) };
  }
  return { ok: true };
}

/**
 * Die Sperre ohne Aufsicht (E8): Mit gesetztem `KIT_AGENT_MODEL` brechen `setup`, `suspend` und
 * `verify` von `code protection` ab; `status`, `restore` und das lesende `gate` (Issue #3531)
 * bleiben erlaubt.
 */
export function nachtSperre(aktion, env = process.env) {
  if (env.KIT_AGENT_MODEL && NACHT_GESPERRT.includes(aktion)) {
    throw new BoardError(t("nachtGesperrt", { aktion }));
  }
}

// --- Probe, Einrichten, Nachpruefen (Issue #1408) ---

// E6: Takt und Fristen der Probe. Der Takt gleicht dem Warten in /push-main; die Frist bis zum
// Abschluss bleibt bei 60 Minuten, auch seit /push-main bis zu 120 Minuten wartet (Issue #2003):
// Die Probe laeuft einmal beim Einrichten ueber einen kleinen Stand.
const PROBE_TAKT_MS = 30_000;
const PROBE_FRIST_LAUF_MS = 5 * 60_000;
const PROBE_FRIST_ABSCHLUSS_MS = 60 * 60_000;
const MINUTE_MS = 60_000;

/**
 * Ob `zweig` auf origin schon steht. `git ls-remote --exit-code` endet mit 2, wenn kein
 * Ref passt; jeder andere Fehlschlag ist ein Fehler und kein „frei" — sonst ueberschriebe
 * die Probe einen laufenden `push main` (E7).
 */
function zweigAufOrigin(zweig) {
  const res = spawnSync("git", ["ls-remote", "--exit-code", "--heads", "origin", zweig], { encoding: "utf-8" });
  if (res.status === 0) return true;
  if (res.status === 2) return false;
  throw new BoardError(`git ls-remote --heads origin ${zweig}: ${(res.stderr || res.error?.message || "").trim()}`);
}

function vorgaben(optionen) {
  return {
    takt: PROBE_TAKT_MS,
    fristLauf: PROBE_FRIST_LAUF_MS,
    fristAbschluss: PROBE_FRIST_ABSCHLUSS_MS,
    jetzt: Date.now,
    schlafe: (ms) => new Promise((fertig) => setTimeout(fertig, ms)),
    melde: (zeile) => process.stderr.write(`${zeile}\n`),
    zweigBelegt: zweigAufOrigin,
    kopfVon: kopfAusGit,
    ...optionen,
  };
}

/** Ein Lauf ist abgeschlossen, wenn er Jobs hat und keiner mehr laeuft. */
function abgeschlossen(ci) {
  const jobs = ci?.jobs || [];
  return jobs.length > 0 && jobs.every((j) => j.ergebnis !== "laeuft");
}

/**
 * Der Zweig der Probe: `<pushCheck.branch>-probe` (Issue #2148, Plan #2145 E3, E22). Auf
 * dem Rechnerzweig `<pushCheck.branch>-<rechner>` kollidierte sie mit einer laufenden
 * Kartenpruefung; der Build-Dienst loest auf `<pushCheck.branch>-*` aus.
 */
export function probeZweig(pruefzweig) {
  return `${pruefzweig}-probe`;
}

/**
 * Die Probe (A3, E6, E7): pusht den Kopf von `origin/<mainBranch>` auf ihren Zweig
 * `probeZweig(pruefzweig)` und
 * wartet, ob der Build-Dienst dort laeuft — hoechstens `fristLauf` auf den ersten Lauf, bis
 * `fristAbschluss` auf dessen Abschluss, im Takt `takt` mit einer Fortschrittszeile je
 * Minute. Gefragt wird mit Zweigfilter: Laeufe anderer Ausloeser am selben Commit zaehlen
 * nicht. Der Pruefzweig wird danach geloescht, auch bei einem Fehler. Ein schon stehender
 * Pruefzweig bricht ab, ohne Push und ohne Ueberschreiben.
 *
 * Liefert `{ commit, gefunden, abgeschlossen, jobs: [Namen], ci }`; `jobs` nennt nur die
 * Jobs eines abgeschlossenen Laufs, gruen wie rot (A4). Takt, Fristen, Uhr, Schlaf,
 * Meldung, Zweig- und Kopfabfrage sind fuer die Tests in `optionen` ersetzbar.
 */
export async function probe(host, config, pruefzweig, optionen = {}) {
  const o = vorgaben(optionen);
  const zweig = probeZweig(pruefzweig);
  const mainBranch = config?.mainBranch || "main";
  const commit = o.kopfVon(mainBranch);
  if (!commit) throw new BoardError(t("originFehltLokal", { zweig: mainBranch }));
  if (o.zweigBelegt(zweig)) {
    const fehler = new BoardError(t("pruefzweigBelegt", { zweig }));
    fehler.pruefzweigBelegt = true;
    throw fehler;
  }
  await host.pushRef(commit, zweig);
  try {
    const ci = await warteAufLauf(host, commit, zweig, o);
    const fertig = abgeschlossen(ci);
    return {
      commit,
      gefunden: (ci?.jobs || []).length > 0,
      abgeschlossen: fertig,
      jobs: fertig ? ci.jobs.map((j) => j.name) : [],
      ci,
    };
  } finally {
    await host.deleteRef(zweig, commit);
  }
}

/**
 * Fragt `host.getCiStatus(commit, zweig)` im Takt `takt`, bis der Lauf abgeschlossen ist,
 * ohne Lauf `fristLauf` vergangen ist oder `fristAbschluss` erreicht ist, und liefert das
 * letzte Ergebnis. Fristen, Takt, Uhr, Schlaf und Meldung kommen aus `optionen`; ohne
 * Angabe gelten die Werte der Probe, 5 Minuten bis zum Start und 60 bis zum Ende
 * (Plan #1965, E5). `name` steht in der Fortschrittszeile, ohne Angabe der Zweig.
 */
export async function warteAufLauf(host, commit, zweig, optionen = {}) {
  const o = vorgaben(optionen);
  const start = o.jetzt();
  let minuten = 0;
  for (;;) {
    const ci = await host.getCiStatus(commit, zweig);  // eslint-disable-line no-await-in-loop -- NOSONAR S9382: fragt, bis der Lauf abgeschlossen ist
    const vergangen = o.jetzt() - start;
    if (abgeschlossen(ci)) return ci;
    const gefunden = (ci?.jobs || []).length > 0;
    if (!gefunden && vergangen >= o.fristLauf) return ci;
    if (vergangen >= o.fristAbschluss) return ci;
    await o.schlafe(o.takt);  // eslint-disable-line no-await-in-loop -- NOSONAR S9382: Takt der Abfrage, bis der Lauf abgeschlossen ist
    const jetzt = Math.floor((o.jetzt() - start) / MINUTE_MS);
    if (jetzt > minuten) {
      minuten = jetzt;
      o.melde(t(gefunden ? "probeLaeuft" : "probeOhneLauf", { zweig: o.name ?? zweig, minuten }));
    }
  }
}

/** Der Schritt, der offen bleibt, wenn der Build-Dienst auf dem Pruefzweig nicht laeuft (A4). */
function offenerSchritt(mainBranch, zweig) {
  const kommando = `node .claude/kit/checks.mjs run --stage push --since "$(git merge-base HEAD origin/${mainBranch})"`;
  return t("offenerSchritt", { zweig, kommando });
}

/**
 * Richtet den Schutz ein (A3, A4, A9). Liefert eines von vier Ergebnissen:
 * - `nicht moeglich` mit `grund`: Code-Host ohne Schutz, `origin/<mainBranch>` fehlt oder
 *   `gh` schlaegt fehl — ohne Aenderung am Code-Host;
 * - `offen` mit `schritt`: Der Build-Dienst lief auf dem Pruefzweig nicht (zu Ende);
 * - `anleitung` mit `anleitung`: ohne Admin-Recht oder bei 403 — der Mensch richtet ein;
 * - `scharf`: Rulesets fuer `mainBranch` und, falls gesetzt, `productionBranch` stehen.
 * Eine rote Probe schaltet ebenfalls scharf: Gefragt ist, ob der Build-Dienst laeuft, nicht
 * ob der Stand gruen ist (A4). Ein schon stehender Pruefzweig bricht mit BoardError ab (E7).
 */
export async function einrichten(host, config, zweig, optionen = {}) {
  const unterstuetzt = typeof host.schutzUnterstuetzt === "function"
    ? host.schutzUnterstuetzt()
    : { ja: false, grund: t("keinSchutz") };
  if (!unterstuetzt.ja) return { ergebnis: "nicht moeglich", grund: unterstuetzt.grund };

  const o = vorgaben(optionen);
  const mainBranch = config?.mainBranch || "main";
  if (!o.kopfVon(mainBranch)) {
    return { ergebnis: "nicht moeglich", grund: t("originFehlt", { zweig: mainBranch }) };
  }

  let admin;
  let ergebnis;
  try {
    admin = await host.hatAdminRecht();
    ergebnis = await probe(host, config, zweig, o);
  } catch (e) {
    if (e.pruefzweigBelegt) throw e;
    return { ergebnis: "nicht moeglich", grund: e.message };
  }
  if (!ergebnis.abgeschlossen) {
    const grund = t(ergebnis.gefunden ? "nichtZuEnde" : "keinLauf", { zweig: probeZweig(zweig) });
    return { ergebnis: "offen", grund, schritt: offenerSchritt(mainBranch, probeZweig(zweig)) };
  }

  return scharfSchalten(host, config, ergebnis.jobs, admin);
}

/**
 * Der Schluss von `einrichten` nach einer abgeschlossenen Probe: Rulesets fuer `mainBranch`
 * und, falls gesetzt, `productionBranch` — oder die Anleitung, wenn das Admin-Recht fehlt
 * oder der Code-Host mit 403 abweist (A9).
 */
async function scharfSchalten(host, config, jobs, admin) {
  const soll = [rulesetSoll(config?.mainBranch || "main", jobs, "haupt")];
  if (config?.productionBranch) soll.push(rulesetSoll(config.productionBranch, jobs, "veroeffentlichung"));
  const zurAnleitung = (grund) => ({ ergebnis: "anleitung", grund, jobs, anleitung: anleitung(soll) });
  if (!admin) return zurAnleitung(t("ohneAdmin"));
  const rulesets = [];
  for (const s of soll) {
    try {
      rulesets.push(await host.upsertRuleset(s));  // eslint-disable-line no-await-in-loop -- NOSONAR S9382: eine 403 beim ersten Ruleset endet ohne das zweite
    } catch (e) {
      if (e.httpStatus === 403) return zurAnleitung(t("abgewiesen403", { fehler: e.message }));
      throw e;
    }
  }
  return { ergebnis: "scharf", jobs, rulesets };
}

/**
 * Prueft einen Stand auf dem Hauptzweig nach, der ohne Nachweis des Build-Dienstes dorthin
 * kam (A7): derselbe Weg wie die Probe — Kopf erneut auf den Pruefzweig, warten mit
 * Zweigfilter, Zweig loeschen. Liefert `{ commit, zweig, status, jobs }`; `status` ist das
 * Urteil des Build-Dienstes oder `offen`, wenn kein Lauf zu Ende kam.
 */
export async function nachpruefen(host, config, zweig, optionen = {}) {
  const ergebnis = await probe(host, config, zweig, optionen);
  return {
    commit: ergebnis.commit,
    zweig: probeZweig(zweig),
    status: ergebnis.abgeschlossen ? ergebnis.ci.status : "offen",
    jobs: ergebnis.ci?.jobs || [],
  };
}
