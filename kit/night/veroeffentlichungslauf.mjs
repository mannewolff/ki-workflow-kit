// SPDX-License-Identifier: MIT
/**
 * night/veroeffentlichungslauf.mjs — das Grundgeruest des Veroeffentlichungslaufs (Issue #2702,
 * Plan #2642, A2, A3, E5, E13, E14): Auftrag, Zustand, Abbruch und Voraussetzungen, noch ohne die
 * Schleife aus Pruefen und Reparieren.
 *
 * - Auftrag (A3): ein leerer Commit auf dem Zweig `publish-run/<pushCheck.branch>` am Code-Host, mit
 *   den Zeilen `Publish-Run: <id>`, `Merge-Production: yes|no`, `Requested-On: <rechner>` und
 *   `Requested-At: <zeit>`. Sein Elternteil ist der Stand wie bei der Pruefung je Karte:
 *   `origin/<mainBranch>`, darauf die fremden Pruef- und Uebertragungszweige, darauf die eigenen
 *   unveroeffentlichten Commits (Issue #3247). Der Zweig liegt bewusst ausserhalb des Musters `<pushCheck.branch>-*`: `fremdeZweige`
 *   sammelt ihn nicht ein, und der Build-Dienst startet fuer ihn nicht. Er liegt am Code-Host, weil
 *   der Rechner des Taktgebers Auftraege eines anderen Rechners sonst nicht uebernehmen kann.
 *   Angelegt wird er mit `--force-with-lease` auf „nicht vorhanden“: Ein zweiter Auftrag neben einem
 *   offenen entsteht nicht.
 * - Abbruch (E13): ein leerer Commit mit `Publish-Run-Abort: <zeit>` auf dem Auftragszweig, von jedem
 *   Rechner aus; `auftragLesen` meldet ihn als `abbruch`.
 * - Zustand: `.claude/publish-run.json` auf dem Rechner des Laufs, atomar ueber eine Zwischendatei
 *   geschrieben — Auftrag, Phase, Runde, Ursachen, herausgenommene Karten, Wiederholungen, Kosten und
 *   die beendeten IDs. Eine beendete ID startet nicht neu.
 * - Ende: `laufBeenden` loescht den Zweig mit `--force-with-lease` auf den zuletzt gelesenen Kopf; ein
 *   inzwischen bewegter Zweig bleibt stehen. Die ID gilt danach als beendet.
 * - Voraussetzungen (E5): Pro, Build-Dienst, `pushCheck.branch`, eine Strenge mit eingeschaltetem
 *   Code-Review und dazu `reviewCommand` oder ein Pruefer anderer Familie in `issueReview.reviewers`;
 *   geprueft beim Anlegen und beim Uebernehmen, je fehlender ein Grund.
 *
 * - Abschlussmeldung (Issue #2703, E14): ein Kommentar `## Veröffentlichungslauf` an allen
 *   enthaltenen und herausgenommenen Karten, gebaut aus dem Zustand; ein Kommentar derselben Lauf-ID
 *   wird ersetzt. Die Bestaetigung der Uebernahme (E10) ist ein Kommentar derselben Form an den
 *   enthaltenen Karten und wird von der Abschlussmeldung ersetzt.
 *
 * - Pruefschleife (Issue #2704, A2, E4, E5, E8, E13): ab der Phase `uebernommen` den Stand aus dem
 *   Elternteil des Auftrags-Commits und den Reparatur-Commits des Laufs bauen: auf dem Kopf der letzten
 *   Korrektur weiter, nach einem neuen `origin/<mainBranch>` oder einer Herausnahme neu zusammengesetzt
 *   (Issue #3564), ueber `standPruefen` auf dem Pruefzweig des Rechners
 *   pruefen, jedes Ergebnis nach seiner Art einordnen (`artVon`), warten und den Abbruch pruefen.
 *   Ein echter Fehler geht als offene Ursache an die Phase `reparieren`. Solange der Lauf prueft,
 *   haelt er die Sperre der Pruefung je Karte; ein Start dort setzt nur den Nachlauf.
 *
 * - Reparieren (Issue #2705, A2, E6, E11): alle offenen Ursachen eines echten Fehlers in einer Runde
 *   ueber die Reparaturkarten mit `kit:repair` und den Reparaturlauf `--repair` wie am Tag
 *   (`einVersuch` aus kit/night/kartenpruefung.mjs), danach eine volle Pruefung. Je Ursache zaehlt
 *   der Zustand des Laufs die Versuche und vergleicht Schluessel und Fingerabdruck des Funds: Bewegt
 *   sich nichts oder kehrt ein frueherer Fund des Laufs wieder, folgt genau ein Versuch mit dem Modell
 *   der Stufe `schwer`; bleibt es unbewegt, ist die Ursache nicht reparierbar und geht an die Phase
 *   `herausnehmen`. Nach `REPARATUR_VERSUCHE_MAX` Versuchen je Ursache ebenso (Issue #3534).
 *
 * - Herausnehmen (Issue #2706, E4, E6, E7): eine nicht reparierbare Ursache und ein Fund KRITISCH
 *   der Sicherheitspruefung nehmen ihre Verursacher-Karten aus dem Stand (ein Fund des Code-Reviews
 *   nimmt seit Issue #2845 keine Karte heraus), mit
 *   den Karten, deren `## Abhaengigkeiten` sie nennen, ihren Reparaturkarten und jeder Karte, deren
 *   Cherry-Pick ohne sie scheitert. Jede geht mit `Herausgenommen: <Grund>` und den Patch-Kennungen
 *   ihrer Commits nach Backlog; der Rest wird erneut geprueft. Eine Ursache ohne Karte beendet den
 *   Lauf ohne Veroeffentlichung.
 *
 * - Grenzen und Fortsetzen (Issue #2707, E3, E9): die Endzeit `publishRun.deadline` (beim Uebernehmen
 *   in der Zeitzone des Rechners berechnet und im Zustand festgehalten), der Kostendeckel
 *   `publishRun.costUsd` ueber die Kosten aller Sitzungen des Laufs, auch ueber Neustarts. Beide melden
 *   nur (Issue #2944, Plan #2858, E6, E7): je Lauf ein Eintrag der Sammelmeldung mit Grenze und Wert,
 *   begonnene Arbeit — Pruefen, Reparieren, Veroeffentlichen — laeuft zu Ende. Hart bleibt die Endzeit
 *   beim Warten auf die Sperre der Pruefung je Karte. `--resume` endet sofort, solange der Puls des Laufs juenger als 3 Minuten ist,
 *   sonst setzt es an der Phase fort und vermerkt den Neustart. Waehrend des Laufs haelt
 *   `caffeinate` (macOS) oder `systemd-inhibit` (Linux) den Rechner wach.
 *
 * - Veroeffentlichen (Issue #2709, A4, E14, E15): ist der Stand gruen, veroeffentlicht die Phase
 *   `veroeffentlichen` ueber `worktree.mjs publish-run` nur mit `gruen` von Sicherheitspruefung und
 *   Code-Review am Endstand (`entfallen` zaehlt nicht) und als Fast-Forward; danach endet der Lauf, und
 *   die Meldung geht an die enthaltenen und herausgenommenen Karten, mit den spaeter fertigen Karten.
 *   Das Code-Review laeuft dort einmal je Anlauf vor `publish-run` (Issue #2845, Plan #2837 E8, E13):
 *   rot endet ohne Veroeffentlichen mit den Funden, ein vorübergehender Ausfall wird ohne Wartezeit
 *   wiederholt, solange Frist (10 Minuten) und Kostendeckel des Anlaufs reichen; die Pruefschleife
 *   prueft ohne Code-Review.
 *
 * - Funde (Issue #3258, Plan #3219 E9, E13): Nach dem ersten Code-Review am Endstand setzt der Lauf die
 *   Karten der bestaetigten Funde im eigenen Worktree um wie eine Reparaturkarte (`--repair <N>`), ohne
 *   Zug nach Ready, und kehrt mit ihren Commits als Reparaturcommits in die Phase `pruefen` zurueck. Das
 *   Code-Review des naechsten Anlaufs ist die zweite Runde: Ihre bestaetigten Funde bleiben im Backlog,
 *   und der Lauf veroeffentlicht. Die Runde steht unter `funde.runde`. Ungemessene Funde behebt er nie.
 *   Scheitert eine Behebung (Issue #3259, E14), bleibt die Fundkarte ohne Commit im Backlog; macht ihr
 *   Commit die Pruefung unbewegt rot, nimmt die Phase `herausnehmen` nur ihn heraus, die Fundkarte geht
 *   ins Backlog, und die urspruengliche Karte bleibt im Stand. Beides zaehlt als bestaetigt, offen.
 *
 * - Auslieferung (Issue #2710, A4, E12): mit `Merge-Production: yes` startet nach dem Veroeffentlichen
 *   die Phase `auslieferung` eine Sitzung `/merge-production` mit `KIT_PUBLISH_RUN` und liest ihr
 *   Ergebnis aus `.claude/publish-run-merge.json`. Bei Rot geht der Lauf zurueck in `reparieren` und
 *   `veroeffentlichen` und startet die Sitzung danach noch einmal; herausgenommen wird nach dem
 *   Veroeffentlichen nichts, eine unbewegte Ursache endet ohne Pull Request. Zusammengefuehrt wird er nie.
 *
 * - Zeitplan (Issue #2711, E9, E10): Auf einem Rechner ohne `pacer.machine` legt der Lauf beim
 *   Uebernehmen selbst den Eintrag an, der alle 10 Minuten `--publish-run --resume` ruft, und entfernt
 *   ihn an seinem Ende — nicht die Sitzung der Phrase, die aus einer abgeschirmten Sitzung den Zeitplan
 *   nicht schreiben kann. Scheitert das Anlegen, steht `zeitplan: "fehlt"` im Zustand, und Ausgabe wie
 *   Abschlussmeldung sagen, dass ein Neustart den Lauf beendet. Nach einem Absturz bleibt der Eintrag
 *   stehen; findet ein Aufruf keinen offenen Auftrag mehr, entfernt er ihn. Mit `pacer.machine` legt
 *   `board.mjs pacer install` ihn dauerhaft an, und der Lauf beruehrt ihn nicht.
 *
 * Die Zusammenfuehrung liegt im Pro-Teil `card-check` (kit/night/kartenpruefung.mjs); geladen wird er
 * erst, wenn die Voraussetzungen erfuellt sind, also nie in Community.
 *
 * QUELLE DER WAHRHEIT: Diese Datei wird im Kit-Repo (claude-workflow-kit) gepflegt.
 * Aenderungen ausschliesslich hier vornehmen, danach `node tools/sync-blobs.mjs`.
 */

import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { nodeBinaer } from "./node-pfad.mjs";
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { gitIm, worktreeAnlegen, worktreeEntfernen, worktreesAufraeumen } from "../board/arbeitskopie.mjs";
import { ausgabe } from "../board/ausgabe.mjs";
// SYNC: Die Vorgaben von Endzeit und Kostendeckel stehen in kit/board/config-arten.mjs (Issue #2697, E3).
import { CODE_REVIEW_FRIST_VORGABE_MIN, codeReviewFristMs, familieVon, MODELLVORGABE, VEROEFFENTLICHUNGSLAUF_VORGABEN } from "../board/config-arten.mjs";
import { mitEnglischenNamen } from "../board/config-namen.mjs";
import { kommentarErsetzenOderAnlegen } from "../board/grundlagen.mjs";
import { eintragFamilie } from "../board/issue-review.mjs";
import { meldungBauen, prueferFuerBoard } from "../board/meldung.mjs";
import { leseMarker, markerName, markerWerte, prozessSprache, text } from "../board/namen.mjs";
import { rechnerKennung } from "../board/rechner.mjs";
import { strengeVorgaben } from "../board/strenge.mjs";
import { tafelVorpruefung } from "../board/tafel-bestaetigung.mjs";
import {
  REGEL_ANMELDUNG, REGEL_AUSFALL, RECHNER, VORFLUG_ENGPASS_MUSTER, VORFLUG_ENGPASS_WARTEZEIT_MS, anmeldungAbgelaufen, mitPuls,
  veroeffentlichungsPulsLebt, veroeffentlichungsPulsStarten,
} from "./laufstand.mjs";
import { eintragen, sammelmeldungSchreiben, schluessel as eintragSchluessel } from "./meldungen.mjs";
import { gemerkteHerausnahmen, herausnahmeEintrag, herausnahmenMerken } from "./herausnahmen.mjs";
import { baumBeendenAufruf, laufModell, leseKennzahlen, sessionStart, stufenEinstellung } from "./session.mjs";

import { TEXTE } from "../texte/night-veroeffentlichungslauf.mjs";

const t = (schluessel, werte = {}) => text(TEXTE, schluessel, werte);

/** Der Praefix des Auftragszweigs (A3). */
export const AUFTRAG_PRAEFIX = "publish-run/";

/** Der Zustand des Laufs auf seinem Rechner, relativ zur Hauptkopie. */
export const ZUSTAND_DATEI = ".claude/publish-run.json";

/** Der Worktree-Praefix fuer den Stand des Auftrags. */
export const AUFTRAG_WORKTREE_PRAEFIX = "veroeffentlichungslauf";

/** Das Ergebnis der Sitzung `/merge-production` im Lauf (Issue #2710), relativ zur Hauptkopie. */
export const AUSLIEFERUNG_DATEI = ".claude/publish-run-merge.json";

// Die Zeilen des Auftrags-Commits und des Abbruchs.
const ZEILE_ID = "Publish-Run";
const ZEILE_MERGE = "Merge-Production";
const ZEILE_RECHNER = "Requested-On";
const ZEILE_ZEIT = "Requested-At";
const ZEILE_ABBRUCH = "Publish-Run-Abort";
/** Die Ansage des Kit-Kontos des ausfuehrenden Rechners (Issue #2922). */
const ZEILE_KONTO = "Publish-Run-Account";

/** So weit liest `auftragLesen` vom Kopf zurueck, um den Auftrags-Commit zu finden. */
const LESETIEFE = 50;

const zeileAus = (z) => process.stdout.write(`${z}\n`);
const git = (dir, ...args) => gitIm(dir, args);

/**
 * Die Pruefung der Netz-Schritte aus kit/worktree.mjs (Issue #2861). `netzBereit` laedt sie einmal;
 * danach haben sie auch die synchronen Leser (Issue #2910). Ein Top-Level-`await` ginge nicht:
 * kit/worktree.mjs laedt diese Datei aus seinem eigenen Einstieg (`publish-run --run`), beide warteten
 * aufeinander. Solange sie nicht geladen ist oder sich nicht laden liess, endet jeder Netz-Schritt mit
 * dem Befund `netzSperreFehlt` — ohne Pruefung startet git keinen Schritt.
 */
let netzWerkzeug = null;
let netzLaden = null;

/** Laedt die Pruefung der Netz-Schritte; jeder Einstieg, der den Auftrag liest oder uebertraegt, wartet darauf. */
export function netzBereit() {
  netzLaden ??= import("../worktree.mjs").then((w) => { netzWerkzeug = w; }, (err) => { netzWerkzeug = { ladefehler: err }; });
  return netzLaden;
}

/**
 * git in der Umgebung `env` aus `netzVorbereiten` (Issue #2900); ohne sie holt der Aufruf die Umgebung
 * selbst ueber `netzUmgebung` (Issue #2910), nie die des Prozesses. Jeder Netz-Schritt des Auftrags
 * laeuft so — Anlegen, Lesen, Uebernehmen, Abbruch, Ende, Stand in der App: Mit der Umgebung des
 * Aufrufers lenkte etwa ein `GIT_CONFIG_*` mit `url.<x>.insteadOf` `origin` auf einen `ext::`-Transport,
 * dessen Programm ausserhalb der Sandbox liefe.
 */
const gitNetz = (dir, env, ...args) => spawnSync("git", args, { encoding: "utf-8", cwd: dir, env: env ?? netzUmgebung(dir) });
const ersteZeile = (ausgabe) => String(ausgabe ?? "").trim().split(/\r?\n/).find(Boolean) ?? "";

/** git mit Exit 0 erwartet; sonst wirft der Aufruf mit der Meldung von git. */
function gitOk(dir, ...args) {
  const res = git(dir, ...args);
  if (res.status !== 0) {
    const meldung = ersteZeile(res.stderr || res.stdout) || `Exit ${res.status}`;
    throw new Error(`git ${args.join(" ")}: ${meldung}`);
  }
  return String(res.stdout ?? "").trim();
}

/** Der Auftragszweig `publish-run/<pushCheck.branch>` nach der Config (interne Namen), `null` ohne Pruefzweig. */
export function auftragZweig(config) {
  const zweig = config?.pushPruefung?.zweig;
  return typeof zweig === "string" && zweig.trim() !== "" ? `${AUFTRAG_PRAEFIX}${zweig.trim()}` : null;
}

// --- Voraussetzungen (E5) ---

/**
 * Die fehlenden Voraussetzungen nach E5 als `[{ schluessel, grund }]`, leer, wenn der Lauf beginnen
 * darf. Pro liest die Ausgabe der Installation unter `wurzel`. Die Familie des Autors ist die des
 * Modells, das im Lauf schreibt: `night.modell`, sonst die Modellvorgabe.
 */
export function voraussetzungen(config, { wurzel } = {}) {
  const fehlt = [];
  const nein = (schluessel, werte = {}) => fehlt.push({ schluessel, grund: t(`v${schluessel[0].toUpperCase()}${schluessel.slice(1)}`, werte) });
  if (ausgabe({ wurzel }) !== "pro") nein("pro");
  const pp = config?.pushPruefung;
  if (pp === null || typeof pp !== "object" || pp.ort !== "buildDienst") nein("buildDienst");
  if (auftragZweig(config) === null) nein("pruefzweig");
  const strenge = strengeVorgaben(config);
  if (strenge.codeReview === "aus") {
    nein("codeReview", { strenge: strenge.strenge });
  } else if (!prueferDa(config)) {
    nein("pruefer", { familie: autorFamilie(config) ?? "?" });
  }
  return fehlt;
}

const autorFamilie = (config) => familieVon(config?.night?.modell || MODELLVORGABE);

/** `reviewCommand` oder ein Eintrag in `issueReview.reviewers` mit bestimmbarer, anderer Familie als der Autor. */
function prueferDa(config) {
  if (typeof config?.reviewCommand === "string" && config.reviewCommand.trim() !== "") return true;
  const autor = autorFamilie(config);
  const eintraege = Array.isArray(config?.issueReview?.reviewers) ? config.issueReview.reviewers : [];
  return eintraege.some((e) => {
    if (!e || typeof e !== "object") return false;
    const familie = eintragFamilie(e);
    return familie !== null && familie !== autor;
  });
}

// --- Auftrag lesen ---

/** Der Wert einer Zeile `<name>: <wert>` in einer Commit-Nachricht, `null` ohne sie. */
function zeilenWert(nachricht, name) {
  const treffer = String(nachricht ?? "").split(/\r?\n/).map((z) => z.trim()).find((z) => z.startsWith(`${name}:`));
  return treffer === undefined ? null : treffer.slice(name.length + 1).trim();
}

/** Die Nachricht des Auftrags-Commits. */
export function auftragNachricht({ id, mergeProduction, rechner, zeit }) {
  return [
    `Publish run ${id}`, "",
    `${ZEILE_ID}: ${id}`, `${ZEILE_MERGE}: ${mergeProduction ? "yes" : "no"}`, `${ZEILE_RECHNER}: ${rechner}`, `${ZEILE_ZEIT}: ${zeit}`, "",
  ].join("\n");
}

/**
 * Der Kopf des Auftragszweigs am Code-Host, `null` ohne ihn. Ein nicht erreichbares `origin` wirft.
 * `env` ist die Umgebung des Netz-Schritts (Issue #2900), ohne sie die aus `netzUmgebung` (Issue #2910).
 */
function kopfAmHost(repoRoot, zweig, env) {
  const res = gitNetz(repoRoot, env, "ls-remote", "origin", `refs/heads/${zweig}`);
  if (res.status !== 0) throw new Error(t("abrufGescheitert", { fehler: ersteZeile(res.stderr) || `Exit ${res.status}` }));
  const zeile = ersteZeile(res.stdout);
  return zeile === "" ? null : zeile.split(/\s+/)[0];
}

const verfolgungsRef = (zweig) => `refs/remotes/origin/${zweig}`;

/**
 * Der offene Auftrag am Code-Host: `{ zweig, kopf, auftragCommit, basis, id, mergeProduction,
 * rechner, zeit, abbruch, konto }`, `null` ohne Auftragszweig. `abbruch` ist die Zeit des juengsten
 * `Publish-Run-Abort` ueber dem Auftrags-Commit, sonst `null`; `konto` ebenso das juengste
 * `Publish-Run-Account`, das Konto, unter dem der ausfuehrende Rechner schreibt (Issue #2922). Traegt der Zweig keinen lesbaren
 * Auftrags-Commit, sind `id` und die Felder des Auftrags `null`. Liest ohne Arbeitskopie: Der Zweig
 * wird nur nach `refs/remotes/origin/<zweig>` geholt. `env` ist die Umgebung aus `netzVorbereiten`
 * fuer `ls-remote` und `fetch` (Issue #2900); ohne sie holt der Leser sie selbst und wirft mit dem
 * Befund der Pruefung, bevor git startet (Issue #2910).
 */
export function auftragLesen({ repoRoot, config, env }) {
  const zweig = auftragZweig(config);
  if (zweig === null) return null;
  // Ohne uebergebene Umgebung (Uebernehmen, Abbruch, Abbruchpruefung, Stand in der App) die
  // abgesicherte, einmal fuer beide Netz-Schritte (Issue #2910); ein Befund wirft vor dem ersten git.
  env ??= netzUmgebung(repoRoot);
  const kopf = kopfAmHost(repoRoot, zweig, env);
  if (kopf === null) {
    git(repoRoot, "update-ref", "-d", verfolgungsRef(zweig));
    return null;
  }
  const holen = ["fetch", "-q", "origin", `+refs/heads/${zweig}:${verfolgungsRef(zweig)}`];
  const abruf = gitNetz(repoRoot, env, ...holen);
  if (abruf.status !== 0) {
    const meldung = ersteZeile(abruf.stderr || abruf.stdout) || `Exit ${abruf.status}`;
    throw new Error(`git ${holen.join(" ")}: ${meldung}`);
  }
  const eintraege = gitOk(repoRoot, "log", `-n${LESETIEFE}`, "--format=%H%x1f%P%x1f%B%x1e", kopf)
    .split("\x1e").map((e) => e.trim()).filter(Boolean).map((e) => {
      const [commit, eltern, nachricht] = e.split("\x1f");
      return { commit, eltern: eltern.split(" ").filter(Boolean), nachricht };
    });
  let abbruch = null;
  let konto = null;
  for (const { commit, eltern, nachricht } of eintraege) {
    abbruch ??= zeilenWert(nachricht, ZEILE_ABBRUCH);
    konto ??= zeilenWert(nachricht, ZEILE_KONTO) || null;
    const id = zeilenWert(nachricht, ZEILE_ID);
    if (id) {
      return {
        zweig, kopf, auftragCommit: commit, basis: eltern[0] ?? null, id, mergeProduction: zeilenWert(nachricht, ZEILE_MERGE) === "yes",
        rechner: zeilenWert(nachricht, ZEILE_RECHNER), zeit: zeilenWert(nachricht, ZEILE_ZEIT), abbruch, konto,
      };
    }
  }
  return { zweig, kopf, auftragCommit: null, basis: null, id: null, mergeProduction: false, rechner: null, zeit: null, abbruch, konto };
}

// --- Auftrag anlegen (A3) ---

/** Die ID eines Auftrags: Zeit ohne Trenner und der Rechner, etwa `20261127T213000Z-macbook`. */
const auftragId = (zeit, rechner) => `${zeit.replaceAll(/[-:]/g, "").replace(/\.\d+Z$/, "Z")}-${rechner}`;

/**
 * Baut im eigenen Worktree den Stand wie die Pruefung je Karte (`origin/<mainBranch>`, fremde
 * Pruefzweige und ueber `fremdeZweige` die fremden Uebertragungszweige, eigene Commits, ihre noch
 * offenen Reparaturen, ohne die Commits herausgenommener Karten in Backlog) und liefert `{ commit }`
 * oder `{ konflikt }` / `{ fehler }`. So traegt der Stand die fertigen Karten beider Rechner, auch
 * ungepruefte (Issue #3247, Plan #3219, E3). Ein Konflikt mit einem fremden Pruef- oder
 * Uebertragungszweig ist ein Konflikt des Auftrags: Ohne ihn fehlten dessen Karten (Issue #2820).
 */
async function standBauen({ repoRoot, config, rechner, jetzt, melden, tracker, env }) {
  // Abgefangen: In Community fehlt der Teil; die Voraussetzungen haben das dann schon gemeldet.
  const kp = await import("./kartenpruefung.mjs").catch(() => null);
  if (!kp) return { fehler: t("vPro") };
  const mainBranch = config?.mainBranch ?? "main";
  const basis = `origin/${mainBranch}`;
  const abruf = gitNetz(repoRoot, env, "fetch", "-q", "--prune", "origin");
  if (abruf.status !== 0) return { fehler: t("abrufGescheitert", { fehler: ersteZeile(abruf.stderr) || `Exit ${abruf.status}` }) };
  if (git(repoRoot, "rev-parse", "--verify", "-q", basis).status !== 0) return { fehler: t("basisFehlt", { haupt: mainBranch }) };
  // Die abgeschlossenen Reparaturen der Pruefung je Karte liegen nur in ihrer Statusdatei und auf dem
  // eigenen Pruefzweig, der hier nicht eingeht; ohne sie fehlten sie im Auftrag (Issue #2821).
  // Herausgenommen ist ein Commit nur, soweit ein Kommentar eine Herausnahme nennt, die dieser Rechner
  // selbst festgehalten hat (Lauf-ID, Karte, Patch), nicht durch jeden Kartenkommentar (Issues #2860, #2901).
  const { fremde, eigene, reparaturen } = await kp.auswahlBauen({
    repoRoot, config, zweig: kp.eigenerPruefzweig(config, { rechner }), reparaturen: kp.offeneReparaturenLesen(repoRoot, basis, mainBranch), melden,
    vertraut: vertrauteHerausnahmen(repoRoot), ...(tracker ? { tracker } : {}),
  });
  worktreesAufraeumen(repoRoot, AUFTRAG_WORKTREE_PRAEFIX);
  const pfad = worktreeAnlegen({ repoRoot, stempel: String(jetzt().getTime()), praefix: AUFTRAG_WORKTREE_PRAEFIX, ref: basis, spiegeln: false });
  try {
    const { konflikt, eigenerKonflikt, reparaturFehler } = kp.zusammenfuehren(pfad, { repoRoot, basis: gitOk(pfad, "rev-parse", "HEAD"), fremde, eigene, reparaturen, melden });
    if (eigenerKonflikt) {
      const grund = eigenerKonflikt.fehler ?? eigenerKonflikt.dateien.join(", ");
      return { konflikt: t("auftragKonflikt", { haupt: mainBranch, grund }) };
    }
    if (konflikt.length > 0) {
      const grund = konflikt.map(({ zweig, dateien, fehler }) => `${zweig}: ${fehler ?? dateien.join(", ")}`).join("; ");
      return { konflikt: t("auftragKonfliktFremd", { grund }) };
    }
    if (reparaturFehler) return { fehler: t("auftragReparaturGescheitert", { commit: reparaturFehler.commit.slice(0, 12), fehler: reparaturFehler.fehler }) };
    return { commit: gitOk(pfad, "rev-parse", "HEAD") };
  } finally {
    worktreeEntfernen(pfad, repoRoot);
  }
}

/**
 * Die Sperre der Netz-Schritte aus kit/worktree.mjs (Issue #2861): `--request` laeuft ueber das von
 * der Sandbox ausgenommene `night.mjs` und holt und uebertraegt mit git. Ein ausfuehrbarer `pre-push`
 * oder `reference-transaction` im wirksamen Hook-Verzeichnis des Projekts oder ein Hilfsprogramm, das
 * das Projekt setzt, liefe dabei mit den Rechten des Benutzers ausserhalb der Sandbox, vor
 * Sicherheitspruefung und Code-Review. Rueckgabe `{ befund }`, sonst `{ env }`: die abgesicherte
 * Umgebung, in der jeder Netz-Schritt des Auftrags laeuft (Issue #2900). Laesst sich die Pruefung
 * nicht laden oder liefert sie keine Umgebung, gilt das als Befund: Ohne Pruefung startet git keinen Schritt.
 */
function netzSperre(repoRoot) {
  const werkzeug = netzWerkzeug ?? { ladefehler: new Error(t("netzNichtGeladen")) };
  if (typeof werkzeug.netzVorbereiten !== "function") return { befund: t("netzSperreFehlt", { fehler: werkzeug.ladefehler?.message ?? "netzVorbereiten" }) };
  const { befund, env } = werkzeug.netzVorbereiten(repoRoot);
  if (befund) return { befund };
  if (!env || typeof env !== "object") return { befund: t("netzSperreFehlt", { fehler: "netzVorbereiten" }) };
  return { env };
}

/** Die Umgebung aus `netzSperre` fuer `dir`; ein Befund wirft, bevor git startet (Issue #2910). */
function netzUmgebung(dir) {
  const { befund, env } = netzSperre(dir);
  if (befund) throw new Error(befund);
  return env;
}

/**
 * Braucht der Auftrag, den dieser Rechner gerade anlegt, eine Bestaetigung an der Tafel (Plan #3293,
 * E3)? Rueckgabe `{ noetig, ab }` mit dem geladenen Baustein `ab` (kit/board/auftragsbestaetigung.mjs),
 * in Community `{ fehler }`. Die ID des neuen Auftrags steht vor dem Anlegen noch nicht fest; dass er
 * hier angelegt ist, gilt aber schon, darum steht ein Platzhalter fuer sie in `angelegt`. Es entscheiden
 * damit allein `pacer.machine` und die lokale Marke des Taktgebers.
 */
async function bestaetigungFuerNeuen(repoRoot, config) {
  const ab = await import("../board/auftragsbestaetigung.mjs").catch(() => null);
  if (!ab) return { fehler: t("vPro") };
  const neu = { id: "neuer-auftrag" };
  const lokal = { taktgeber: taktgeberMarke(repoRoot), angelegt: [neu.id] };
  return { noetig: ab.bestaetigungNoetig(mitEnglischenNamen(config ?? {}), lokal, neu), ab };
}

/**
 * Legt nach dem Push den Eintrag des Auftrags an der Tafel an (Plan #3293, E1, E5): Lauf-ID, der
 * Auftrags-Commit, `mergeProduction`, Rechner und Zeit des Auftrags und `expiresAt` aus
 * `publishRun.deadline` ab der Zeit des Auftrags. `tafel` ist der Adapter der Tafel des Kits, ohne
 * ihn der aus der Config. Scheitert das Anlegen, setzt sie den Abbruch auf den Auftragszweig.
 * Rueckgabe `{ eintrag: { id, expiresAt } }` oder `{ grund }`.
 */
async function eintragFuerAuftrag({ ab, tafel, repoRoot, config, jetzt, melden, felder }) {
  const expiresAt = endzeitBerechnen(laufGrenzen(config).endzeit, new Date(felder.requestedAt)).toISOString();
  try {
    const adapter = tafel ?? (await import("../board/adapter.mjs")).resolveTracker(config);
    const { id } = await ab.eintragAnlegen(adapter, { ...felder, expiresAt });
    return { eintrag: { id, expiresAt } };
  } catch (err) {
    const fehler = ersteZeile(String(err?.message ?? err)) || "?";
    const abbruch = abbruchSetzen({ repoRoot, config, jetzt, melden });
    return { grund: t(abbruch.ergebnis === "gesetzt" ? "tafelEintragGescheitert" : "tafelEintragOhneAbbruch", { id: felder.runId, fehler }) };
  }
}

/**
 * `--request`: legt den Auftrag an. Rueckgabe `{ ergebnis }` mit `angelegt` (samt `id`, `kopf`,
 * `basis`, mit Bestaetigung auch `eintrag` `{ id, expiresAt }`), `offen` (samt `id` des offenen
 * Auftrags), `voraussetzung` (samt `gruende`), `andereTafel` (samt `grund`), `abgeschirmt` (samt
 * `grund`), `konflikt` oder `fehler` (samt `grund`). Braucht der Auftrag eine Bestaetigung (Plan #3293,
 * E3), entsteht er nur mit der Tafel des Kits (`issueTracker: toolbox`, E9), und nach dem Push liegt
 * sein Eintrag an der Tafel; ohne Bestaetigung geht kein Aufruf an die Tafel. `tafel` ersetzt den
 * Adapter der Tafel (Tests). `abgeschirmt` (Issue #3529): Der Zusatz `merge production` aus einer
 * abgeschirmten Sitzung (`umgebung.SANDBOX_RUNTIME` ist `1`) wird nur abgelehnt, wenn der Lauf ohne
 * Bestaetigung auf diesem Rechner starten wuerde; dann entsteht weder Zweig noch Commit noch Eintrag.
 */
export async function auftragAnlegen({ repoRoot, config, mergeProduction = false, rechner = RECHNER, jetzt = () => new Date(), melden = zeileAus, tracker = null, tafel = null, umgebung = process.env }) {
  const fehlt = voraussetzungen(config, { wurzel: repoRoot });
  if (fehlt.length > 0) return { ergebnis: "voraussetzung", gruende: fehlt };
  const bestaetigung = await bestaetigungFuerNeuen(repoRoot, config);
  if (bestaetigung.fehler) return { ergebnis: "fehler", grund: bestaetigung.fehler };
  if (bestaetigung.noetig && config?.issueTracker !== "toolbox") {
    return { ergebnis: "andereTafel", grund: t("andereTafel", { tafel: config?.issueTracker ?? "?" }) };
  }
  if (mergeProduction && umgebung?.SANDBOX_RUNTIME === "1" && !bestaetigung.noetig) {
    return { ergebnis: "abgeschirmt", grund: t("abgeschirmtMerge") };
  }
  await netzBereit();
  const { befund: netzBefund, env } = netzSperre(repoRoot);
  if (netzBefund) return { ergebnis: "fehler", grund: netzBefund };
  const zweig = auftragZweig(config);
  const offen = auftragLesen({ repoRoot, config, env });
  if (offen) return { ergebnis: "offen", id: offen.id, kopf: offen.kopf, zweig };

  const stand = await standBauen({ repoRoot, config, rechner, jetzt, melden, tracker, env });
  if (stand.fehler) return { ergebnis: "fehler", grund: stand.fehler };
  if (stand.konflikt) return { ergebnis: "konflikt", grund: stand.konflikt };

  const zeit = jetzt().toISOString();
  const kennung = rechnerKennung(rechner);
  const id = auftragId(zeit, kennung);
  const baum = gitOk(repoRoot, "rev-parse", `${stand.commit}^{tree}`);
  const kopf = gitOk(repoRoot, "commit-tree", baum, "-p", stand.commit, "-m", auftragNachricht({ id, mergeProduction, rechner: kennung, zeit }));
  // Leerer Erwartungswert: Der Zweig darf noch nicht bestehen — ein gleichzeitiger zweiter Auftrag scheitert hier.
  const push = gitNetz(repoRoot, env, "push", "-q", `--force-with-lease=refs/heads/${zweig}:`, "origin", `${kopf}:refs/heads/${zweig}`);
  if (push.status !== 0) {
    const inzwischen = auftragLesen({ repoRoot, config, env });
    if (inzwischen) return { ergebnis: "offen", id: inzwischen.id, kopf: inzwischen.kopf, zweig };
    return { ergebnis: "fehler", grund: t("pushGescheitert", { zweig, fehler: ersteZeile(push.stderr) || `Exit ${push.status}` }) };
  }
  git(repoRoot, "update-ref", verfolgungsRef(zweig), kopf);
  laufIdMerken(repoRoot, id);
  angelegtMerken(repoRoot, id, { auftragCommit: kopf, mergeProduction });
  if (!bestaetigung.noetig) return { ergebnis: "angelegt", id, kopf, basis: stand.commit, zweig, mergeProduction };
  const felder = { runId: id, commit: kopf, mergeProduction, requestedOn: kennung, requestedAt: zeit };
  const { eintrag, grund } = await eintragFuerAuftrag({ ab: bestaetigung.ab, tafel, repoRoot, config, jetzt, melden, felder });
  if (!eintrag) return { ergebnis: "fehler", grund };
  melden(t("tafelEintragAngelegt", { id, eintrag: eintrag.id, verfall: eintrag.expiresAt }));
  return { ergebnis: "angelegt", id, kopf, basis: stand.commit, zweig, mergeProduction, eintrag };
}

// --- Abbruch (E13) ---

/**
 * Der Abbruch (E13): setzt einen leeren Commit mit `Publish-Run-Abort: <zeit>` auf den Auftragszweig.
 * Rueckgabe `{ ergebnis }` mit `gesetzt` (samt `id`, `kopf`), `kein-auftrag` oder `fehler` (samt `grund`).
 */
export function abbruchSetzen({ repoRoot, config, jetzt = () => new Date(), melden = zeileAus }) {
  const auftrag = auftragLesen({ repoRoot, config });
  const zweig = auftragZweig(config);
  if (!auftrag) {
    melden(t("keinAuftrag", { zweig: zweig ?? AUFTRAG_PRAEFIX }));
    return { ergebnis: "kein-auftrag" };
  }
  const zeit = jetzt().toISOString();
  const baum = gitOk(repoRoot, "rev-parse", `${auftrag.kopf}^{tree}`);
  const kopf = gitOk(repoRoot, "commit-tree", baum, "-p", auftrag.kopf, "-m", `Publish run ${auftrag.id ?? ""} cancelled\n\n${ZEILE_ABBRUCH}: ${zeit}\n`);
  const push = gitNetz(repoRoot, null, "push", "-q", `--force-with-lease=refs/heads/${zweig}:${auftrag.kopf}`, "origin", `${kopf}:refs/heads/${zweig}`);
  if (push.status !== 0) {
    const grund = t("abbruchGescheitert", { fehler: ersteZeile(push.stderr) || `Exit ${push.status}` });
    melden(grund);
    return { ergebnis: "fehler", grund };
  }
  git(repoRoot, "update-ref", verfolgungsRef(zweig), kopf);
  melden(t("abbruchGesetzt", { id: auftrag.id ?? "?", zeit }));
  return { ergebnis: "gesetzt", id: auftrag.id, kopf };
}

// --- Zustand ---

const zustandPfad = (repoRoot) => join(repoRoot, ...ZUSTAND_DATEI.split("/"));

/** Der leere Zustand: kein Auftrag, keine Phase, nichts gezaehlt. */
const leererZustand = () => ({ auftrag: null, phase: null, runde: 0, ursachen: [], herausgenommen: [], wiederholungen: [], kosten: { usd: 0 }, beendet: [] });

/** Der Zustand aus `.claude/publish-run.json`; ohne Datei oder unlesbar der leere Zustand. */
export function zustandLesen(repoRoot) {
  try {
    const roh = JSON.parse(readFileSync(zustandPfad(repoRoot), "utf-8"));
    return { ...leererZustand(), ...(roh && typeof roh === "object" ? roh : {}) };
  } catch {
    return leererZustand();
  }
}

/** Schreibt den Zustand atomar: erst eine Zwischendatei, dann `rename` ueber die Datei. */
export function zustandSchreiben(repoRoot, daten) {
  const pfad = zustandPfad(repoRoot);
  mkdirSync(dirname(pfad), { recursive: true });
  const zwischen = `${pfad}.${process.pid}.tmp`;
  writeFileSync(zwischen, `${JSON.stringify(daten, null, 2)}\n`, "utf-8");
  renameSync(zwischen, pfad);
}

// --- Bekannte Lauf-IDs und das Konto des Kits (Issue #2866, #2907) ---
//
// Eine Abschlussmeldung am Board gilt nur mit einer Lauf-ID, die dieser Rechner aus vertrauenswuerdiger
// Quelle kennt: aus dem eigenen Zustand oder aus einem Auftrags-Commit am Code-Host, den nur anlegt,
// wer pushen darf. Ein Kartenkommentar allein ist keine solche Quelle. Die Lauf-ID weist aber keinen
// Verfasser aus — wer den Auftragszweig lesen kann, kennt sie. Deshalb gilt eine Meldung zusaetzlich nur
// vom Konto, mit dem das Kit auf diesem Rechner seine Meldungen schreibt; der Lauf lernt es an einem
// Kommentar, den er eben selbst angelegt hat (Issue #2907). Ein Rechner, der den Lauf nur beauftragt
// oder beobachtet, merkt sich zur Lauf-ID das Konto, das der ausfuehrende Rechner am Auftragszweig
// angesagt hat (Issue #2922).

/** Die gemerkten Lauf-IDs und das Konto des Kits, relativ zur Hauptkopie. */
export const LAUF_IDS_DATEI = ".claude/publish-run-ids.json";

/** So viele Lauf-IDs bleiben gemerkt; die aeltesten fallen heraus. */
const LAUF_IDS_HOECHSTENS = 50;

const textMitInhalt = (wert) => typeof wert === "string" && wert.trim() !== "";

/** Die angesagten Konten je Lauf-ID aus der Merkdatei; nur Text-Werte. */
function laufKontenAus(roh) {
  const ein = roh !== null && typeof roh === "object" && !Array.isArray(roh) ? roh : {};
  return Object.fromEntries(Object.entries(ein).filter(([id, konto]) => textMitInhalt(id) && textMitInhalt(konto)));
}

/**
 * Der Inhalt der Merkdatei als `{ ids, konto, laufKonten, taktgeber, angelegt }`; ohne Datei oder
 * unlesbar leer. `taktgeber` ist die lokale Marke „dieser Rechner ist Taktgeber“, nur ein echtes
 * `true` zaehlt; `angelegt` sind die Lauf-IDs der Auftraege, die dieser Rechner selbst angelegt hat
 * (Issue #3299, Plan #3293, E3).
 */
function merkdateiLesen(repoRoot) {
  try {
    const roh = JSON.parse(readFileSync(join(repoRoot, ...LAUF_IDS_DATEI.split("/")), "utf-8"));
    return {
      ids: liste(roh?.ids).filter(textMitInhalt),
      konto: textMitInhalt(roh?.konto) ? roh.konto : null,
      laufKonten: laufKontenAus(roh?.laufKonten),
      taktgeber: roh?.taktgeber === true,
      angelegt: liste(roh?.angelegt).filter(textMitInhalt),
      bindungen: bindungenAus(roh?.bindungen),
    };
  } catch {
    return { ids: [], konto: null, laufKonten: {}, taktgeber: false, angelegt: [], bindungen: {} };
  }
}

/**
 * Schreibt die Merkdatei atomar. Jeder Aufrufer reicht den gelesenen Inhalt weiter, so bleiben
 * `taktgeber` und `angelegt` bei jedem Schreiben erhalten (Issue #3299). Rueckgabe `{ ok, fehler? }`;
 * die Merk-Funktionen der Lauf-IDs und Konten uebergehen einen Fehler: Die Meldung fehlt dann, falsch
 * wird nichts.
 */
function merkdateiSchreiben(repoRoot, { ids, konto, laufKonten = {}, taktgeber = false, angelegt = [], bindungen = {} }) {
  try {
    const pfad = join(repoRoot, ...LAUF_IDS_DATEI.split("/"));
    mkdirSync(dirname(pfad), { recursive: true });
    const zwischen = `${pfad}.${process.pid}.tmp`;
    // Ein angesagtes Konto bleibt nur, solange seine Lauf-ID gemerkt ist.
    const behalten = Object.fromEntries(Object.entries(laufKonten).filter(([id]) => ids.includes(id)));
    // Eine Bindung bleibt nur, solange ihre Lauf-ID unter `angelegt` steht (Issue #3327).
    const gebunden = Object.fromEntries(Object.entries(bindungen).filter(([id]) => angelegt.includes(id)));
    const daten = {
      ids,
      ...(konto ? { konto } : {}),
      ...(Object.keys(behalten).length > 0 ? { laufKonten: behalten } : {}),
      ...(taktgeber === true ? { taktgeber: true } : {}),
      ...(angelegt.length > 0 ? { angelegt } : {}),
      ...(Object.keys(gebunden).length > 0 ? { bindungen: gebunden } : {}),
    };
    writeFileSync(zwischen, `${JSON.stringify(daten, null, 2)}\n`, "utf-8");
    renameSync(zwischen, pfad);
    return { ok: true };
  } catch (err) {
    // Ohne Merken bleibt die Meldung dieses Laufs auf diesem Rechner unsichtbar.
    return { ok: false, fehler: String(err?.message ?? err).split("\n")[0] };
  }
}

/** Die gemerkten Lauf-IDs in Merkfolge; ohne Datei oder unlesbar keine. */
export function gemerkteLaufIds(repoRoot) {
  return merkdateiLesen(repoRoot).ids;
}

/**
 * Merkt `id` als Lauf-ID eines echten Auftrags. Nur fuer IDs aus einem Auftrags-Commit am Code-Host
 * oder aus `auftragAnlegen`.
 */
export function laufIdMerken(repoRoot, id) {
  if (!textMitInhalt(id)) return;
  const vorher = merkdateiLesen(repoRoot);
  if (vorher.ids.includes(id)) return;
  merkdateiSchreiben(repoRoot, { ...vorher, ids: [...vorher.ids, id].slice(-LAUF_IDS_HOECHSTENS) });
}

/**
 * Merkt `id` als Auftrag, den dieser Rechner selbst angelegt hat (Issue #3299), samt seiner Bindung
 * `{ auftragCommit, mergeProduction }` (Issue #3327): Die Ausnahme von der Bestaetigung gilt nur fuer
 * genau diesen Auftrags-Commit mit genau diesem Zusatz. Allein `auftragAnlegen` ruft das; eine ID vom
 * Code-Host (`app run-status`) steht nur in `ids`.
 */
function angelegtMerken(repoRoot, id, { auftragCommit, mergeProduction }) {
  const vorher = merkdateiLesen(repoRoot);
  const angelegt = vorher.angelegt.includes(id) ? vorher.angelegt : [...vorher.angelegt, id].slice(-LAUF_IDS_HOECHSTENS);
  merkdateiSchreiben(repoRoot, { ...vorher, angelegt, bindungen: { ...vorher.bindungen, [id]: { auftragCommit, mergeProduction: mergeProduction === true } } });
}

/** Die Bindungen der selbst angelegten Auftraege aus der Merkdatei; nur vollstaendige Eintraege. */
function bindungenAus(roh) {
  const ein = roh !== null && typeof roh === "object" && !Array.isArray(roh) ? roh : {};
  return Object.fromEntries(Object.entries(ein).filter(([id, b]) => textMitInhalt(id) && textMitInhalt(b?.auftragCommit) && typeof b?.mergeProduction === "boolean")
    .map(([id, b]) => [id, { auftragCommit: b.auftragCommit, mergeProduction: b.mergeProduction }]));
}

/** Die Lauf-IDs der Auftraege, die dieser Rechner selbst angelegt hat, in Merkfolge (Issue #3299). */
export function angelegteLaufIds(repoRoot) {
  return merkdateiLesen(repoRoot).angelegt;
}

/** Ob dieser Rechner die lokale Marke des Taktgebers traegt (Issue #3299, Plan #3293, E3). */
export function taktgeberMarke(repoRoot) {
  return merkdateiLesen(repoRoot).taktgeber;
}

/**
 * Setzt (`wert === true`) oder loescht die lokale Marke des Taktgebers; die uebrigen Felder bleiben.
 * Allein `pacer install|uninstall` ruft das, nie `publish-run install|uninstall`, das der Lauf selbst
 * ruft. Rueckgabe `{ ok, fehler? }`.
 */
export function taktgeberMarkeSetzen(repoRoot, wert) {
  const vorher = merkdateiLesen(repoRoot);
  return merkdateiSchreiben(repoRoot, { ...vorher, taktgeber: wert === true });
}

/** Das Konto, mit dem das Kit auf diesem Rechner seine Meldungen schreibt, sonst `null` (Issue #2907). */
export function gemerktesKonto(repoRoot) {
  return merkdateiLesen(repoRoot).konto;
}

/**
 * Die Konten, die ausfuehrende Rechner am Auftragszweig angesagt haben, als `Map` Lauf-ID -> Konto
 * (Issue #2922); ohne Datei oder unlesbar leer.
 */
export function gemerkteLaufKonten(repoRoot) {
  return new Map(Object.entries(merkdateiLesen(repoRoot).laufKonten));
}

/**
 * Merkt `konto` als das Konto, unter dem der Lauf `id` seine Meldungen schreibt (Issue #2922). Nur fuer
 * ein Konto aus `Publish-Run-Account` am Auftragszweig desselben Auftrags; `id` wird dabei als Lauf-ID
 * gemerkt. Ein Konto ueber mehrere Zeilen wird nicht gemerkt.
 */
export function laufKontoMerken(repoRoot, id, konto) {
  if (!textMitInhalt(id) || !textMitInhalt(konto) || /[\r\n]/.test(konto)) return;
  const vorher = merkdateiLesen(repoRoot);
  if (vorher.ids.includes(id) && vorher.laufKonten[id] === konto) return;
  const ids = vorher.ids.includes(id) ? vorher.ids : [...vorher.ids, id].slice(-LAUF_IDS_HOECHSTENS);
  merkdateiSchreiben(repoRoot, { ...vorher, ids, laufKonten: { ...vorher.laufKonten, [id]: konto } });
}

/**
 * Merkt `konto` als Konto des Kits auf diesem Rechner. Nur fuer den Verfasser eines Kommentars, den
 * das Kit eben selbst angelegt hat; ein neueres ersetzt das alte.
 */
export function kontoMerken(repoRoot, konto) {
  if (!textMitInhalt(konto)) return;
  const vorher = merkdateiLesen(repoRoot);
  if (vorher.konto === konto) return;
  merkdateiSchreiben(repoRoot, { ...vorher, konto });
}

// --- Gemerkte Herausnahmen (Issue #2901) ---
//
// Die Lauf-ID steht sichtbar an jeder Karte des Laufs und laesst sich abschreiben. Ein
// Herausnahme-Kommentar zaehlt beim Auftrag darum nur, soweit Lauf-ID, Karte und Patch-Kennung einem
// Eintrag entsprechen, den dieser Rechner beim Herausnehmen selbst festgehalten hat. Ein fremder
// Kommentar nimmt so nichts heraus und hebt nichts auf.

export { HERAUSNAHMEN_DATEI, gemerkteHerausnahmen, herausnahmenMerken } from "./herausnahmen.mjs";

/**
 * Die Herausnahmen, denen dieser Rechner traut: die gemerkten und die des laufenden Auftrags aus
 * `.claude/publish-run.json`, als `[{ laufId, karte, patches }]`.
 */
export function vertrauteHerausnahmen(repoRoot) {
  const zustand = zustandLesen(repoRoot);
  const laufend = zustand.auftrag?.id ? liste(zustand.herausgenommen).map((e) => herausnahmeEintrag({ ...e, laufId: zustand.auftrag.id })) : [];
  return [...gemerkteHerausnahmen(repoRoot), ...laufend.filter(Boolean)];
}

/** Der Auftrag, wie er im Zustand steht. */
const auftragImZustand = (a) => ({
  id: a.id, zweig: a.zweig, kopf: a.kopf, auftragCommit: a.auftragCommit ?? null, basis: a.basis, mergeProduction: a.mergeProduction, rechner: a.rechner, zeit: a.zeit,
});

/**
 * Steht `auftrag` am Zweig noch so, wie `gebunden` ihn festhaelt (Issue #3327)? Verglichen werden der
 * Auftrags-Commit und der Zusatz `merge production`, nicht der Kopf des Zweigs, der mit
 * `Publish-Run-Account` weiterwandert. Ohne festgehaltenen Auftrags-Commit passt nichts: Eine Bindung,
 * die sich nicht pruefen laesst, gilt nicht.
 */
function bindungPasst(gebunden, auftrag) {
  return textMitInhalt(gebunden?.auftragCommit) && gebunden.auftragCommit === auftrag.auftragCommit
    && typeof gebunden.mergeProduction === "boolean" && gebunden.mergeProduction === (auftrag.mergeProduction === true);
}

// --- Grenzen: Endzeit und Kostendeckel (Issue #2707, Plan #2642, E3; Fachplan #2635, Kriterium 2) ---

/** So nah darf die Endzeit beim Start liegen; naeher gilt die des Folgetags (E3). */
export const ENDZEIT_MINDESTABSTAND_MS = 60 * 60_000;

const UHRZEIT = /^([01]?\d|2[0-3]):([0-5]\d)$/;

/** Endzeit (`HH:MM`) und Kostendeckel (USD) aus `publishRun`, sonst die Vorgaben aus config-arten.mjs. */
export function laufGrenzen(config) {
  const eigene = config?.veroeffentlichungsLauf ?? {};
  const endzeit = typeof eigene.endzeit === "string" && UHRZEIT.test(eigene.endzeit.trim()) ? eigene.endzeit.trim() : VEROEFFENTLICHUNGSLAUF_VORGABEN.deadline;
  const kosten = Number(eigene.kostenUsd);
  return { endzeit, kostenUsd: Number.isFinite(kosten) && kosten > 0 ? kosten : VEROEFFENTLICHUNGSLAUF_VORGABEN.costUsd };
}

/**
 * Die Endzeit zur Uhrzeit `uhrzeit` (`HH:MM`) nach dem Start `start`, in der Zeitzone des laufenden
 * Rechners: heute, liegt sie weniger als 60 Minuten entfernt oder schon vorbei, die des Folgetags. Eine
 * unlesbare Uhrzeit nimmt die Vorgabe.
 */
export function endzeitBerechnen(uhrzeit, start) {
  const [, h, m] = UHRZEIT.exec(String(uhrzeit ?? "").trim()) ?? UHRZEIT.exec(VEROEFFENTLICHUNGSLAUF_VORGABEN.deadline);
  const ende = new Date(start.getTime());
  ende.setHours(Number(h), Number(m), 0, 0);
  if (ende.getTime() - start.getTime() < ENDZEIT_MINDESTABSTAND_MS) ende.setDate(ende.getDate() + 1);
  return ende;
}

/** Die Endzeit des Laufs aus dem Zustand; ein Zustand ohne sie rechnet ab der Uebernahme. */
function endzeitVon(zustand, config) {
  if (zustand?.endzeit) return Date.parse(zustand.endzeit);
  return zustand?.uebernommenAm ? endzeitBerechnen(laufGrenzen(config).endzeit, new Date(zustand.uebernommenAm)).getTime() : Number.NaN;
}

/**
 * Ob eine Grenze erreicht ist (Fachplan #2635, Kriterium 2): `{ ausgang: "endzeit" | "kostendeckel",
 * detail, eintrag }`, sonst `null`; `eintrag` ist der Eintrag der Sammelmeldung mit Grenze und
 * gemessenem Wert (Issue #2944). `nur` prueft allein die genannte Grenze. Die Kosten sind die aller
 * Sitzungen des Laufs aus dem Zustand, auch ueber Neustarts hinweg.
 */
export function grenzeErreicht(zustand, { jetzt = Date.now(), config, nur = null } = {}) {
  const grenzen = laufGrenzen(config);
  const ende = endzeitVon(zustand, config);
  if (nur !== "kostendeckel" && Number.isFinite(ende) && jetzt >= ende) {
    return {
      ausgang: "endzeit", detail: t("grundEndzeit", { endzeit: new Date(ende).toISOString() }),
      eintrag: { regel: "zeit-veroeffentlichungslauf", gegenstand: t("meldungLaufGegenstand"), text: t("meldungEndzeit"), grenze: grenzen.endzeit, wert: t("wertEndzeit", { minuten: Math.floor((jetzt - ende) / 60_000) }) },
    };
  }
  if (nur === "endzeit") return null;
  const usd = Number(zustand?.kosten?.usd) || 0;
  if (usd >= grenzen.kostenUsd) {
    return {
      ausgang: "kostendeckel", detail: t("grundKostendeckel", { deckel: grenzen.kostenUsd, usd: usd.toFixed(2) }),
      eintrag: { regel: "kosten-veroeffentlichungslauf", gegenstand: t("meldungLaufGegenstand"), text: t("meldungKostendeckel"), grenze: `${grenzen.kostenUsd} USD`, wert: `${usd.toFixed(2)} USD` },
    };
  }
  return null;
}

// --- Wachhalten (Issue #2707, Plan #2642, E9; Fachplan #2635, Kriterium 7) ---

/** Ob ein Befehl auf diesem Rechner aufrufbar ist. */
const befehlDa = (befehl) => spawnSync("sh", ["-c", `command -v ${befehl}`], { stdio: "ignore" }).status === 0;

/** Startet ein Kind, das mit dem Lauf endet, losgeloest und ohne Ausgabe. */
function kindLoesen(befehl, args) {
  const kind = spawn(befehl, args, { detached: true, stdio: "ignore" });
  kind.on("error", () => {});
  kind.unref();
}

/**
 * Haelt den Rechner wach, solange der Prozess `pid` lebt: unter macOS `caffeinate -i -w <pid>`, unter
 * Linux `systemd-inhibit`, wenn vorhanden. Fehlt beides, laeuft der Lauf ohne und meldet das; schlaeft
 * der Rechner trotzdem ein, greift der Zeitplan nach dem Aufwachen. Rueckgabe `{ werkzeug }`, ohne `null`.
 */
export function wachhaltenStarten({ plattform = process.platform, pid = process.pid, vorhanden = befehlDa, starten = kindLoesen, melden = zeileAus } = {}) {
  if (plattform === "darwin" && vorhanden("caffeinate")) {
    starten("caffeinate", ["-i", "-w", String(pid)]);
    return { werkzeug: "caffeinate" };
  }
  if (plattform === "linux" && vorhanden("systemd-inhibit")) {
    starten("systemd-inhibit", ["--what=sleep:idle", "--who=claude-workflow-kit", `--why=${t("wachGrund")}`, "--mode=block", "tail", `--pid=${pid}`, "-f", "/dev/null"]);
    return { werkzeug: "systemd-inhibit" };
  }
  melden(t("wachOhne", { plattform }));
  return { werkzeug: null };
}

// --- Der Eintrag im Zeitplan (Issue #2711, Plan #2642, E9, E10; Fachplan #2635, Kriterium 7 und 13) ---

/** Ob der Lauf seinen Eintrag selbst pflegt: nur ohne `pacer.machine`, deutsche wie englische Namen. */
export function eigenerZeitplan(config) {
  const machine = mitEnglischenNamen(config ?? {})?.pacer?.machine;
  return typeof machine !== "string" || machine.trim() === "";
}

/**
 * Der echte Zeitplan ueber den Pro-Teil `pacer` (kit/board/taktgeber-zeitplan.mjs): `anlegen` und
 * `entfernen` liefern `{ ok, ort?, fehler? }`. `night.mjs --publish-run` reicht ihn herein; ohne ihn
 * (Vorgabe `null`) beruehrt der Lauf keinen Zeitplan.
 */
export const ZEITPLAN_ECHT = Object.freeze({
  anlegen: ({ repoRoot }) => zeitplanAufruf("install", repoRoot),
  entfernen: ({ repoRoot }) => zeitplanAufruf("uninstall", repoRoot),
});

async function zeitplanAufruf(befehl, repoRoot) {
  const teil = await import("../board/taktgeber-zeitplan.mjs").catch(() => null);
  if (!teil) return { ok: false, fehler: t("zeitplanOhneTeil") };
  return (await teil.publishRunBefehl(befehl, { repoRoot })).ergebnis;
}

/** Legt den Eintrag an und haelt das Ergebnis im Zustand fest; ein Fehlschlag haelt den Lauf nicht an. */
async function zeitplanAnlegen(zeitplan, { repoRoot, config, melden }) {
  const r = await Promise.resolve().then(() => zeitplan.anlegen({ repoRoot, config })).catch((err) => ({ ok: false, fehler: err.message }));
  if (r?.ok) {
    zustandSchreiben(repoRoot, { ...zustandLesen(repoRoot), zeitplan: "eingetragen" });
    melden(t("zeitplanEingetragen", { ort: r.ort ?? "?" }));
    return;
  }
  const fehler = ersteZeile(r?.fehler) || "?";
  zustandSchreiben(repoRoot, { ...zustandLesen(repoRoot), zeitplan: "fehlt", zeitplanFehler: fehler });
  melden(t("zeitplanFehlt", { fehler }));
}

/** Entfernt den Eintrag; ein Fehlschlag wird gemeldet und aendert nichts am Ausgang. */
async function zeitplanEntfernen(zeitplan, { repoRoot, config, melden }) {
  const r = await Promise.resolve().then(() => zeitplan.entfernen({ repoRoot, config })).catch((err) => ({ ok: false, fehler: err.message }));
  if (r?.ok === false) melden(t("zeitplanNichtEntfernt", { fehler: ersteZeile(r.fehler) || "?" }));
  else if (r?.entfernt) melden(t("zeitplanEntfernt"));
}

// --- Ende eines Laufs ---

/**
 * Sagt das gemerkte Konto des Kits auf diesem Rechner am Auftragszweig an (Issue #2922): ein leerer
 * Commit mit `Publish-Run-Account: <konto>` ueber dem Kopf, mit Lease auf ihn. Ein Rechner, der den
 * Lauf nur beauftragt oder beobachtet, kennt das Konto sonst nicht und liest dann keine Abschlussmeldung;
 * am Zweig steht nur, was mit Push-Recht geschrieben wurde. Nur fuer den Auftrag im Zustand dieses
 * Rechners, nicht ohne gemerktes Konto, nicht fuer ein Konto ueber mehrere Zeilen und nicht, wenn der
 * Zweig dasselbe schon nennt. Den neuen Kopf traegt der Zustand fuer das Ende mit Lease. Ein Fehler
 * haelt den Lauf nicht auf, er wird gemeldet. Rueckgabe `{ ergebnis }` mit `angesagt`, `unveraendert`,
 * `ohne-konto`, `kein-auftrag` oder `fehler`.
 */
export function kontoAnsagen({ repoRoot, config, melden = zeileAus }) {
  const konto = gemerktesKonto(repoRoot);
  if (konto === null || /[\r\n]/.test(konto)) return { ergebnis: "ohne-konto" };
  const zustand = zustandLesen(repoRoot);
  let auftrag;
  try {
    auftrag = auftragLesen({ repoRoot, config });
  } catch (err) {
    melden(t("kontoNichtAngesagt", { fehler: ersteZeile(err.message) }));
    return { ergebnis: "fehler" };
  }
  if (!auftrag?.id || auftrag.id !== zustand.auftrag?.id) return { ergebnis: "kein-auftrag" };
  if (auftrag.konto === konto.trim()) return { ergebnis: "unveraendert" };
  let kopf;
  let push;
  try {
    const baum = gitOk(repoRoot, "rev-parse", `${auftrag.kopf}^{tree}`);
    kopf = gitOk(repoRoot, "commit-tree", baum, "-p", auftrag.kopf, "-m", `Publish run ${auftrag.id} account\n\n${ZEILE_KONTO}: ${konto.trim()}\n`);
    push = gitNetz(repoRoot, null, "push", "-q", `--force-with-lease=refs/heads/${auftrag.zweig}:${auftrag.kopf}`, "origin", `${kopf}:refs/heads/${auftrag.zweig}`);
  } catch (err) {
    push = { status: 1, stderr: String(err?.message ?? err) };
  }
  if (push.status !== 0) {
    melden(t("kontoNichtAngesagt", { fehler: ersteZeile(push.stderr) || `Exit ${push.status}` }));
    return { ergebnis: "fehler" };
  }
  git(repoRoot, "update-ref", verfolgungsRef(auftrag.zweig), kopf);
  zustandSchreiben(repoRoot, { ...zustand, auftrag: { ...zustand.auftrag, kopf } });
  return { ergebnis: "angesagt", kopf };
}

/**
 * Beendet den Lauf zu `auftrag`: loescht den Auftragszweig mit `--force-with-lease` auf `auftrag.kopf`
 * und traegt die ID als beendet ein, mit `phase` und `grund`, wenn genannt. Ein inzwischen bewegter
 * Zweig bleibt stehen; die ID gilt trotzdem als beendet, der naechste Start raeumt den Rest. Ohne
 * Veroeffentlichung haelt er die Korrekturen des Laufs fest (`korrekturenFesthalten`, Issue #3564).
 * Rueckgabe `{ geloescht }`.
 */
export function laufBeenden({ repoRoot, config, auftrag, melden = zeileAus, phase = null, grund = null }) {
  const zweig = auftrag.zweig ?? auftragZweig(config);
  const res = gitNetz(repoRoot, null, "push", "-q", `--force-with-lease=refs/heads/${zweig}:${auftrag.kopf}`, "origin", `:refs/heads/${zweig}`);
  const geloescht = res.status === 0;
  if (geloescht) git(repoRoot, "update-ref", "-d", verfolgungsRef(zweig));
  melden(geloescht ? t("zweigGeloescht", { zweig }) : t("zweigBewegt", { zweig, kopf: String(auftrag.kopf).slice(0, 12) }));
  const zustand = zustandLesen(repoRoot);
  const schonBeendet = zustand.beendet.includes(auftrag.id);
  const beendet = schonBeendet ? zustand.beendet : [...zustand.beendet, auftrag.id];
  const korrekturen = schonBeendet ? {} : korrekturenFesthalten(repoRoot, zustand, auftrag, melden);
  zustandSchreiben(repoRoot, { ...zustand, ...korrekturen, beendet, ...(phase ? { phase } : {}), ...(grund ? { grund } : {}) });
  return { geloescht };
}

// --- Uebernehmen (E14: Phase `uebernommen`) ---

/**
 * `--resume`: uebernimmt den offenen Auftrag oder setzt ihn fort. Rueckgabe `{ ergebnis, zustand }`
 * mit `kein-auftrag`, `beendet` (die ID ist schon beendet; der Rest des Zweigs wird geraeumt),
 * `abgebrochen` (der Lauf endet), `nicht-begonnen` (eine Voraussetzung fehlt, samt `gruende`),
 * `unlesbar`, `lebt` (derselbe Auftrag laeuft noch: sein Puls ist juenger als 3 Minuten), `fortgesetzt`
 * (derselbe Auftrag steht schon im Zustand; der Neustart steht in `neustarts`), `wartet` (der Auftrag
 * braucht eine Bestaetigung und hat keine gueltige, samt `grund`; Issue #3310) oder `uebernommen` (mit
 * der Endzeit im Zustand, mit Bestaetigung auch `bestaetigung`). Passt der Eintrag nicht zum Auftrag
 * oder arbeitet das Projekt mit einer anderen Tafel, endet der Auftrag sofort als `nicht-begonnen`
 * (samt `gruende` und `grund`: `confirmation-mismatch` bzw. `other-board`; Issue #3312, E4, E9). Ist
 * die Endzeit des Auftrags erreicht und er nicht gestartet, endet er als `verfallen` (samt `grund`
 * `expired`; Issue #3313, E5), vor jeder Bewertung der Bestaetigung, auch einer gueltigen.
 *
 * Bestaetigt wird einmal, vor dem ersten Start (Plan #3293, E2): nur im Zweig der neuen Uebernahme,
 * nach `voraussetzungen` und vor dem Schreiben der Phase `uebernommen`; der Zweig `fortgesetzt` fragt
 * die Tafel nicht. `tafel` ersetzt den Adapter der Tafel (Tests), ohne ihn der aus der Config.
 */
export async function auftragUebernehmen({ repoRoot, config, jetzt = () => new Date(), melden = zeileAus, rechner = RECHNER, tafel = null }) {
  const auftrag = auftragLesen({ repoRoot, config });
  if (!auftrag) {
    melden(t("keinAuftrag", { zweig: auftragZweig(config) ?? AUFTRAG_PRAEFIX }));
    return { ergebnis: "kein-auftrag", zustand: zustandLesen(repoRoot) };
  }
  if (auftrag.id === null) {
    melden(t("auftragUnlesbar", { zweig: auftrag.zweig, kopf: auftrag.kopf.slice(0, 12) }));
    return { ergebnis: "unlesbar", zustand: zustandLesen(repoRoot) };
  }
  const vorher = zustandLesen(repoRoot);
  if (vorher.beendet.includes(auftrag.id)) {
    melden(t("auftragBeendet", { id: auftrag.id }));
    laufBeenden({ repoRoot, config, auftrag, melden });
    return { ergebnis: "beendet", zustand: zustandLesen(repoRoot) };
  }
  const gleicherAuftrag = vorher.auftrag?.id === auftrag.id;
  const hindernis = gleicherAuftrag ? gleicheIdPruefen({ repoRoot, config, auftrag, vorher, jetzt, melden }) : null;
  if (hindernis) return hindernis;
  const basisZustand = gleicherAuftrag ? vorher : { ...leererZustand(), beendet: vorher.beendet };
  const zustand = { ...basisZustand, auftrag: { ...auftragImZustand(auftrag), kopf: auftrag.kopf }, laufRechner: rechnerKennung(rechner) };
  if (auftrag.abbruch) {
    zustandSchreiben(repoRoot, { ...zustand, phase: "abgebrochen", abbruch: auftrag.abbruch });
    melden(t("auftragAbgebrochen", { id: auftrag.id, zeit: auftrag.abbruch }));
    laufBeenden({ repoRoot, config, auftrag, melden });
    return { ergebnis: "abgebrochen", zustand: zustandLesen(repoRoot) };
  }
  const fehlt = voraussetzungen(config, { wurzel: repoRoot });
  if (fehlt.length > 0) {
    melden(t("voraussetzungFehlt"));
    for (const { grund } of fehlt) melden(`- ${grund}`);
    zustandSchreiben(repoRoot, zustand);
    laufBeenden({ repoRoot, config, auftrag, melden, phase: "nicht-begonnen", grund: fehlt.map((f) => f.grund).join(" ") });
    return { ergebnis: "nicht-begonnen", gruende: fehlt, zustand: zustandLesen(repoRoot) };
  }
  if (gleicherAuftrag) {
    // Der Puls ist alt: Der vorige Prozess ist abgestuerzt, der Rechner neu gestartet oder eingeschlafen.
    const zeit = jetzt().toISOString();
    const weiter = { ...zustand, neustarts: [...liste(zustand.neustarts), zeit] };
    zustandSchreiben(repoRoot, weiter);
    melden(t("neustartErkannt", { id: auftrag.id, puls: vorher.puls ?? t("keine"), phase: weiter.phase }));
    melden(t("auftragFortgesetzt", { id: auftrag.id, phase: weiter.phase, runde: weiter.runde }));
    return { ergebnis: "fortgesetzt", zustand: weiter };
  }
  const pruefung = await bestaetigungPruefen({ repoRoot, config, auftrag, vorher, melden, tafel, jetzt });
  if (!pruefung.gueltig) return ohneBestaetigung({ repoRoot, config, auftrag, zustand, pruefung, melden });
  const start = jetzt();
  const neu = {
    ...zustand, phase: "uebernommen", uebernommenAm: start.toISOString(), endzeit: endzeitBerechnen(laufGrenzen(config).endzeit, start).toISOString(),
    ...(pruefung.bestaetigung ? { bestaetigung: pruefung.bestaetigung } : {}),
  };
  zustandSchreiben(repoRoot, neu);
  if (pruefung.bestaetigung) {
    melden(t("auftragBestaetigt", { id: auftrag.id, person: pruefung.bestaetigung.person ?? "?", zeit: pruefung.bestaetigung.zeit ?? "?" }));
    await standSetzen(pruefung, { state: "started", reason: null, text: null }, melden);
  }
  melden(t("auftragUebernommen", { id: auftrag.id, rechner: auftrag.rechner ?? "?", zeit: auftrag.zeit ?? "?", phase: neu.phase, merge: t(auftrag.mergeProduction ? "ja" : "nein") }));
  melden(t("grenzenGesetzt", { endzeit: neu.endzeit, deckel: laufGrenzen(config).kostenUsd }));
  return { ergebnis: "uebernommen", zustand: neu };
}

// --- Bestaetigung vor dem ersten Start (Issue #3310, #3312, Plan #3293, E2, E3, E4, E5, E8, E9) ---

/**
 * Steht der Auftrag mit der ID des Zustands erneut an (`auftragUebernehmen`), haelt ihn zweierlei auf:
 * Ein lebender Lauf wird nicht ein zweites Mal gefahren (E9), `--resume` endet sofort mit `lebt`. Und
 * gleiche ID heisst nicht gleicher Auftrag (Issue #3327): Wer den Zweig ueberschreiben kann, kann
 * dieselbe ID auf einen anderen Stand oder mit anderem Zusatz legen. Das Fortsetzen fragt die Tafel
 * nicht, darum bindet es an den beim ersten Start festgehaltenen Auftrags-Commit. Rueckgabe das
 * Ergebnis fuer `auftragUebernehmen`, ohne Hindernis `null`.
 */
function gleicheIdPruefen({ repoRoot, config, auftrag, vorher, jetzt, melden }) {
  if (!auftrag.abbruch && veroeffentlichungsPulsLebt(vorher.puls, jetzt().getTime())) {
    melden(t("laufLebt", { id: auftrag.id, puls: vorher.puls }));
    return { ergebnis: "lebt", zustand: vorher };
  }
  return bindungPasst(vorher.auftrag, auftrag) ? null : auftragGeaendertBeenden({ repoRoot, config, auftrag, melden });
}

/**
 * Der Auftrag am Zweig weicht vom festgehaltenen ab (Issue #3327): Er laeuft nicht, die ID gilt als
 * beendet, und der Zweig wird geraeumt. Der Zustand behaelt den festgehaltenen Auftrag; was am Zweig
 * steht, wird nicht uebernommen.
 */
function auftragGeaendertBeenden({ repoRoot, config, auftrag, melden }) {
  const satz = t("auftragAbgelehnt", { id: auftrag.id, satz: t("abgelehnt_order-changed") });
  melden(satz);
  laufBeenden({ repoRoot, config, auftrag, melden, phase: "nicht-begonnen", grund: satz });
  return { ergebnis: "nicht-begonnen", grund: "order-changed", gruende: [{ grund: satz }], zustand: zustandLesen(repoRoot) };
}

/**
 * Das Ergebnis von `auftragUebernehmen` ohne gueltige Bestaetigung: Ein unpassender Auftrag oder einer
 * an einer anderen Tafel (`pruefung.beenden`) laeuft gar nicht und endet als `nicht-begonnen`
 * (Plan #3293, E4, E9); jeder andere wartet.
 */
function ohneBestaetigung({ repoRoot, config, auftrag, zustand, pruefung, melden }) {
  if (!pruefung.beenden) {
    melden(t("auftragWartet", { id: auftrag.id, grund: pruefung.grund }));
    return { ergebnis: "wartet", grund: pruefung.grund, zustand: zustandLesen(repoRoot) };
  }
  melden(pruefung.satz);
  zustandSchreiben(repoRoot, zustand);
  // Ein verfallener Auftrag endet wie ein nicht begonnener, nur unter eigener Phase (Issue #3313, E5).
  const phase = pruefung.verfallen ? "verfallen" : "nicht-begonnen";
  laufBeenden({ repoRoot, config, auftrag, melden, phase, grund: pruefung.satz });
  return { ergebnis: phase, grund: pruefung.grund, gruende: [{ grund: pruefung.satz }], zustand: zustandLesen(repoRoot) };
}

/**
 * Prueft vor der neuen Uebernahme, ob `auftrag` eine Bestaetigung braucht und ob sie gilt. Rueckgabe
 * `{ gueltig: true }` ohne Pflicht (kein Aufruf an die Tafel), `{ gueltig: true, bestaetigung: { person,
 * zeit }, ab, adapter, eintrag }` mit gueltiger Bestaetigung, `{ gueltig: false, beenden: true, grund,
 * satz }`, wenn der Auftrag sofort endet, sonst `{ gueltig: false, grund }`.
 *
 * - Andere Tafel (E9): Ist `issueTracker` nicht `toolbox`, endet der Auftrag mit dem Grund
 *   `other-board`, ohne Aufruf an eine Tafel. `tafel` steht in Tests fuer die Tafel des Kits.
 * - Kein Eintrag (V3 antwortet `404`, E4, E5): Der Rechner des Taktgebers legt ihn nach V2 selbst an,
 *   mit den Feldern des Auftrags auf dem Zweig und `expiresAt` aus `Requested-At`; geurteilt wird wie
 *   ohne Eintrag, der Auftrag wartet.
 * - Verfall (Issue #3313, E5): Ist `expiresAt` des Eintrags erreicht (ohne Eintrag oder ohne lesbares
 *   `expiresAt` die Endzeit aus `Requested-At` und `publishRun.deadline`) oder steht der Eintrag schon
 *   auf `expired`, geht der Stand `expired` mit dem Grund `expired` an den Eintrag, und der Auftrag
 *   endet (`verfallen: true`). Das gilt vor jeder Bewertung der Bestaetigung; ohne Eintrag entsteht
 *   keiner mehr.
 * - Unpassender Eintrag (E4): Der Stand `rejected` mit `confirmation-mismatch` geht an den Eintrag,
 *   der Auftrag endet.
 *
 * Ohne gueltige Bestaetigung geht der Grund mit dem Stand `open` und seinem Satz an den Eintrag, aber
 * nur einmal je Wechsel des Grunds; der Zustand fuehrt dafuer `wartet` (`{ id, grund, gemeldet }`),
 * ohne `auftrag` zu setzen, damit der naechste Abholversuch nicht als Fortsetzen gilt. Ein Fehler beim
 * Lesen oder Anlegen wirft: Der Lauf beginnt dann nicht.
 */
async function bestaetigungPruefen({ repoRoot, config, auftrag, vorher, melden, tafel, jetzt = () => new Date() }) {
  const ab = await import("../board/auftragsbestaetigung.mjs").catch(() => null);
  if (!ab) return wartenVermerken({ repoRoot, vorher, auftrag, grund: "confirmation-missing" });
  const merk = merkdateiLesen(repoRoot);
  const lokal = { taktgeber: merk.taktgeber, angelegt: merk.angelegt };
  if (!ab.bestaetigungNoetig(mitEnglischenNamen(config ?? {}), lokal, auftrag)) {
    // Die Ausnahme fuer einen selbst angelegten Auftrag gilt nur fuer den Auftrags-Commit und den Zusatz,
    // die beim Anlegen festgehalten wurden (Issue #3327); eine Abweichung endet wie ein unpassender Eintrag.
    if (bindungPasst(merk.bindungen[auftrag.id], auftrag)) return { gueltig: true };
    return { gueltig: false, beenden: true, grund: "order-changed", satz: t("auftragAbgelehnt", { id: auftrag.id, satz: t("abgelehnt_order-changed") }) };
  }
  if (!tafel && config?.issueTracker !== "toolbox") {
    return { gueltig: false, beenden: true, grund: "other-board", satz: t("andereTafelVorgefunden", { id: auftrag.id, tafel: config?.issueTracker ?? "?" }) };
  }
  const adapter = tafel ?? (await import("../board/adapter.mjs")).resolveTracker(config);
  const gelesen = await ab.eintragLesen(adapter, auftrag.id);
  const verfall = verfallVon(gelesen, auftrag, config, jetzt);
  if (verfall) {
    const satz = t("verfallenSatz", { verfall: verfall.expiresAt ?? "?" });
    if (gelesen?.id && gelesen.state !== "expired") await standSetzen({ ab, adapter, eintrag: gelesen }, { state: "expired", reason: "expired", text: satz }, melden);
    return { gueltig: false, beenden: true, verfallen: true, grund: "expired", satz: t("auftragVerfallen", { id: auftrag.id, satz }) };
  }
  const zugang = await adapter.zugangArt();
  const urteil = ab.bestaetigungBewerten(gelesen, auftrag, zugang);
  if (urteil.gueltig) return { gueltig: true, bestaetigung: { person: urteil.person, zeit: urteil.zeit }, ab, adapter, eintrag: gelesen };
  if (urteil.grund === "confirmation-mismatch") {
    const satz = t("abgelehnt_confirmation-mismatch");
    await standSetzen({ ab, adapter, eintrag: gelesen }, { state: "rejected", reason: urteil.grund, text: satz }, melden);
    return { gueltig: false, beenden: true, grund: urteil.grund, satz: t("auftragAbgelehnt", { id: auftrag.id, satz }) };
  }
  const eintrag = gelesen ?? await eintragNachholen({ ab, adapter, config, auftrag, jetzt, melden });
  return wartenVermerken({ repoRoot, vorher, auftrag, grund: urteil.grund, ab, adapter, eintrag, melden });
}

/**
 * Ist der Auftrag verfallen (Issue #3313, Plan #3293, E5)? Massgeblich ist `expiresAt` des Eintrags,
 * ohne Eintrag oder ohne lesbares `expiresAt` die Endzeit aus `Requested-At` und
 * `publishRun.deadline`; ohne lesbare Zeit des Auftrags verfaellt er nicht. Ein Eintrag im Stand
 * `expired` gilt als verfallen. Rueckgabe `{ expiresAt }` (ISO-Zeit oder `null`) oder `null`.
 */
function verfallVon(eintrag, auftrag, config, jetzt) {
  let grenze = Date.parse(eintrag?.expiresAt ?? "");
  if (!Number.isFinite(grenze)) {
    const angefragt = new Date(auftrag.zeit ?? Number.NaN);
    grenze = Number.isNaN(angefragt.getTime()) ? Number.NaN : endzeitBerechnen(laufGrenzen(config).endzeit, angefragt).getTime();
  }
  const expiresAt = Number.isFinite(grenze) ? new Date(grenze).toISOString() : null;
  if (eintrag?.state === "expired") return { expiresAt };
  return expiresAt !== null && jetzt().getTime() >= grenze ? { expiresAt } : null;
}

/**
 * Legt den fehlenden Eintrag zum Auftrag an der Tafel an (V2; Plan #3293, E4, E5): `runId`, der
 * Auftrags-Commit, `mergeProduction`, `Requested-On` und `Requested-At` vom Zweig, `expiresAt` aus
 * `publishRun.deadline` ab `Requested-At` (unlesbar: ab jetzt). Rueckgabe `{ id, expiresAt }`.
 */
async function eintragNachholen({ ab, adapter, config, auftrag, jetzt, melden }) {
  const angefragt = new Date(auftrag.zeit ?? Number.NaN);
  const beginn = Number.isNaN(angefragt.getTime()) ? jetzt() : angefragt;
  const expiresAt = endzeitBerechnen(laufGrenzen(config).endzeit, beginn).toISOString();
  const felder = {
    runId: auftrag.id, commit: auftrag.auftragCommit, mergeProduction: auftrag.mergeProduction === true,
    requestedOn: auftrag.rechner, requestedAt: auftrag.zeit, expiresAt,
  };
  const { id } = await ab.eintragAnlegen(adapter, felder);
  melden(t("tafelEintragNachgeholt", { id: auftrag.id, eintrag: id, verfall: expiresAt }));
  return { id, expiresAt };
}

/**
 * Vermerkt den Grund des Wartens im Zustand und meldet ihn an den Eintrag, wenn er sich gegenueber dem
 * zuletzt gemeldeten geaendert hat.
 */
async function wartenVermerken({ repoRoot, vorher, auftrag, grund, ab = null, adapter = null, eintrag = null, melden = zeileAus }) {
  const bisher = vorher.wartet?.id === auftrag.id ? vorher.wartet : null;
  let gemeldet = bisher?.grund === grund && bisher.gemeldet === true;
  if (!gemeldet && eintrag?.id) {
    const satz = t(`wartet_${grund}`, { adresse: eintrag.approversUrl || t("approversOrt") });
    gemeldet = await standSetzen({ ab, adapter, eintrag }, { state: "open", reason: grund, text: satz }, melden);
  }
  // Eintrag und Verfall nennt `app run-status` beim wartenden Auftrag (Issue #3313).
  const wartet = { id: auftrag.id, grund, gemeldet, eintrag: eintrag?.id ?? null, expiresAt: eintrag?.expiresAt ?? null };
  zustandSchreiben(repoRoot, { ...zustandLesen(repoRoot), wartet });
  return { gueltig: false, grund };
}

/** Setzt den Stand am Eintrag; ein Fehlschlag wird gemeldet und haelt nicht an. Rueckgabe, ob er gesetzt ist. */
async function standSetzen({ ab, adapter, eintrag }, stand, melden) {
  try {
    await ab.standMelden(adapter, eintrag.id, stand);
    return true;
  } catch (err) {
    melden(t("tafelStandGescheitert", { eintrag: eintrag.id, fehler: ersteZeile(String(err?.message ?? err)) || "?" }));
    return false;
  }
}

// --- Die Pruefschleife (Issue #2704, Plan #2642, A2, E4, E5, E8, E13) ---
//
// Der Stand entsteht allein aus dem Auftrag und den Reparatur-Commits des Laufs, nie ueber
// `pruefDurchgang`: Das naehme den lokalen Hauptzweig des laufenden Rechners und alle fremden
// Pruefzweige zum Zeitpunkt des Aufrufs. Zaehler, Wiederholungen und Wartezeiten stehen im Zustand
// des Laufs (`.claude/publish-run.json`), nie in der Statusdatei der Pruefung je Karte.

/** Die Wartezeit nach einer Stoerung und nach dem Ausfall einer Pruefung des Urteils. */
export const STOERUNG_WARTEN_MS = 10 * 60_000;

/** Der Takt des Pulses: Lebenszeichen im Zustand und Blick auf den Abbruch (E13). */
export const PULS_MS = 60_000;

/** Der Takt, in dem der Lauf auf das Ende einer laufenden Pruefung je Karte wartet (A2). */
const SPERRE_TAKT_MS = 30_000;

/** Der Worktree-Praefix fuer den Stand einer Pruefung des Laufs. */
export const PRUEF_WORKTREE_PRAEFIX = "veroeffentlichungslauf-pruefen";

const ausgefallen = (teil) => teil?.ergebnis === "ausfall";
const istKontingent = (text) => VORFLUG_ENGPASS_MUSTER.some((m) => m.test(String(text ?? "")));

/**
 * Die Art eines Pruefergebnisses aus `standPruefen` (E4): `stoerung` (kein Urteil: `nicht-geprueft`
 * oder abgebrochen), `hindernis` (ein Fund mit `handgriff`, auch ein Quality Gate ohne lesbare
 * Bedingung neben anderen Ursachen), `echt` (rot mit Ursache, Quality Gate mit Bedingung, Fund
 * KRITISCH), `kontingent` (Sicherheitspruefung oder Code-Review fielen an einem Engpass des
 * Modells aus), `urteil` (sie fielen anders aus) oder `gruen`.
 */
export function artVon(pruefung) {
  const p = pruefung ?? {};
  if (!["gruen", "rot"].includes(p.ergebnis)) return "stoerung";
  if (p.handgriff || p.gateHandgriff) return "hindernis";
  if (p.ergebnis === "rot" || p.sicherheit?.ergebnis === "rot") return "echt";
  const ausfaelle = [
    ...(ausgefallen(p.sicherheit) ? [p.sicherheit.ursache] : []),
    ...(ausgefallen(p.codeReview) ? [p.codeReview.grund] : []),
  ];
  if (ausfaelle.length === 0) return "gruen";
  return ausfaelle.some(istKontingent) ? "kontingent" : "urteil";
}

/** Der Grund eines Ergebnisses in einem Satz: die Ursache, sonst die Texte der Ursachen. */
function grundVon(p) {
  if (p?.ursache) return p.ursache;
  const texte = liste(p?.ursachen).map((u) => u.text ?? u.cmd).filter(Boolean);
  if (texte.length > 0) return texte.join("; ");
  if (ausgefallen(p?.sicherheit)) return p.sicherheit.ursache ?? null;
  if (ausgefallen(p?.codeReview)) return p.codeReview.grund ?? null;
  if (p?.sicherheit?.ergebnis === "rot") return liste(p.sicherheit.befunde).join("; ") || null;
  return null;
}

/** Welche Pruefung wiederholt wird, als Name fuer die Morgenmeldung. */
function pruefungVon(p, art) {
  if (art === "urteil" || art === "kontingent") return ausgefallen(p?.sicherheit) ? t("pruefungSicherheit") : t("pruefungCodeReview");
  const rot = liste(p?.rot);
  return rot.length > 0 ? rot.join(", ") : t("pruefungStand");
}

/** Der Schluessel der Ursache aus einem Fund KRITISCH der Sicherheitspruefung. */
const SICHERHEIT_URSACHE = "sicherheit";

/**
 * Ob eine offene Ursache ein Fund KRITISCH ist, der ohne Reparatur herausgenommen wird (Issue #2706,
 * Fachplan #2635, Kriterium 6): `sicherheit` oder `null`. Ein Fund des Code-Reviews nimmt keine Karte
 * heraus: Das Code-Review laeuft erst in der Phase `veroeffentlichen` (Issue #2845, Plan #2837 E8).
 */
function kritischVon(o) {
  if (o?.kritisch === "sicherheit" || o?.ursache === SICHERHEIT_URSACHE) return "sicherheit";
  return null;
}

/**
 * Die offenen Ursachen eines echten Fehlers fuer die Phase `reparieren`: `{ ursache, text?, karte?,
 * codeReview?, codeanalyse? }`.
 */
function ursachenVon(p) {
  const ursachen = liste(p?.ursachen).map(({ cmd, text, karte, codeReview, codeanalyse }) => {
    const o = {
      ursache: cmd, ...(text ? { text } : {}), ...(karte ? { karte: String(karte) } : {}),
      // Fuer Reparaturkarte und Fingerabdruck (Issue #2705): Funde des Code-Reviews und der Codeanalyse.
      ...(codeReview ? { codeReview } : {}), ...(codeanalyse ? { codeanalyse } : {}),
    };
    const art = kritischVon(o);
    return art ? { ...o, kritisch: art } : o;
  });
  if (p?.sicherheit?.ergebnis === "rot") ursachen.push({ ursache: SICHERHEIT_URSACHE, text: liste(p.sicherheit.befunde).join("; ") || t("pruefungSicherheit"), kritisch: "sicherheit" });
  if (ursachen.length === 0) ursachen.push({ ursache: liste(p?.rot).join(", ") || t("pruefungStand"), ...(p?.ursache ? { text: p.ursache } : {}) });
  return ursachen;
}

// --- Der Stand und die eigenen Korrekturen (Issue #3564, Regel `R-publish-run-state`) ---
//
// Korrekturen sind die Commits der Reparaturen und Fundkarten (`reparaturCommits`). Sie entstehen auf
// dem geprueften Stand, also auf dessen Release-Commit, und aendern oft dieselben Zeilen wie er (im
// Kit die eingebetteten Dateien in install.mjs). Ohne ihn passen sie nicht: Der Lauf baut darum auf dem
// Kopf der letzten Korrektur weiter oder uebernimmt beim Neubau den Release-Commit vor ihnen.

/** Der Anfang der lokalen Referenz auf die Korrekturen eines Laufs, der nicht veroeffentlicht hat. */
const KORREKTUR_REF_PRAEFIX = "refs/kit/publish-run/";

/** git-Optionen ohne die Hooks des Projekts, die der Worktree sonst erbt. */
const OHNE_HOOKS = ["-c", "core.hooksPath=/dev/null"];

/** Die Release-Commits von `basis..ref`, der aelteste zuerst. */
function releaseCommitsBis(kp, dir, basis, ref) {
  return gitOk(dir, "log", "--reverse", "--topo-order", "--no-merges", "--format=%H%x1f%B%x1e", `${basis}..${ref}`)
    .split("\x1e").map((e) => e.trim().split("\x1f")).filter(([commit, nachricht]) => commit && kp.istReleaseCommit(nachricht)).map(([commit]) => commit);
}

/**
 * Wendet einen Release-Commit im Index von `pfad` an (`cherry-pick`) oder nimmt ihn zurueck (`revert`),
 * ohne festzuschreiben. Wo er dem Stand widerspricht, gilt der Stand: Ein Release-Commit traegt nur
 * Erzeugtes, das die Release-Befehle danach neu schreiben, und ist darum nie selbst ein Konflikt.
 */
function releaseAnwenden(pfad, art, commit) {
  const res = git(pfad, ...OHNE_HOOKS, art, "--no-commit", "-X", "ours", commit);
  if (res.status !== 0) {
    const offen = gitOk(pfad, "diff", "--name-only", "--diff-filter=U", "-z").split("\0").filter(Boolean);
    if (offen.length === 0) throw new Error(`git ${art} ${commit} (Exit ${res.status}): ${ersteZeile(res.stderr || res.stdout)}`);
    for (const datei of offen) {
      if (git(pfad, "cat-file", "-e", `HEAD:${datei}`).status === 0) gitOk(pfad, "--literal-pathspecs", "checkout", "-q", "HEAD", "--", datei);
      else gitOk(pfad, "--literal-pathspecs", "rm", "-q", "-f", "--", datei);
    }
  }
  git(pfad, art, "--quit");
}

/** Uebernimmt einen frueheren Release-Commit des Laufs in `pfad`; aendert er dort nichts mehr, entsteht keiner. */
function releaseAufnehmen(pfad, commit) {
  releaseAnwenden(pfad, "cherry-pick", commit);
  if (git(pfad, "diff", "--cached", "--quiet").status !== 0) gitOk(pfad, ...OHNE_HOOKS, "commit", "-q", "-C", commit);
}

/**
 * Setzt `commits` im Worktree `pfad` auf `basis` zusammen: die des Auftrags, dann die Korrekturen
 * (`korrekturen`), vor jeder die Release-Commits, auf denen sie entstand und die noch fehlen.
 * Rueckgabe `null`, sonst der Konflikt aus `zusammenfuehren` (`{ commit, dateien }` oder `{ fehler }`).
 */
function zusammensetzen(kp, pfad, { repoRoot, basis, commits, korrekturen, melden }) {
  const aufgenommen = new Set();
  let folge = [];
  const uebernehmen = () => {
    const { eigenerKonflikt } = kp.zusammenfuehren(pfad, { repoRoot, basis, fremde: [], eigene: folge, reparaturen: [], melden });
    folge = [];
    return eigenerKonflikt;
  };
  for (const commit of commits) {
    const releases = korrekturen.includes(commit) ? releaseCommitsBis(kp, repoRoot, basis, commit).filter((c) => !aufgenommen.has(c)) : [];
    if (releases.length > 0) {
      const konflikt = uebernehmen();
      if (konflikt) return konflikt;
      for (const release of releases) {
        releaseAufnehmen(pfad, release);
        aufgenommen.add(release);
      }
    }
    folge.push(commit);
  }
  return uebernehmen();
}

/**
 * Der Commit, auf dem der Lauf weiterbaut: der Kopf seiner letzten Korrektur, solange `basis` die des
 * gebauten Stands ist (`zustand.gebauterStand`), seit dessen Bau keine Karte herausgenommen wurde und
 * der Kopf diesen Stand und jede Korrektur traegt. Sonst `null`: Der Stand wird neu zusammengesetzt.
 */
function weiterbauKopf(repoRoot, zustand, basis, korrekturen) {
  const gebaut = zustand.gebauterStand;
  const kopf = korrekturen.at(-1);
  if (!gebaut || !kopf || gebaut.basis !== basis || gebaut.herausgenommen !== liste(zustand.herausgenommen).length) return null;
  const traegt = (commit) => git(repoRoot, "merge-base", "--is-ancestor", commit, kopf).status === 0;
  return traegt(gebaut.commit) && korrekturen.every((c) => liste(gebaut.korrekturen).includes(c) || traegt(c)) ? kopf : null;
}

/**
 * Legt den Release-Commit obenauf (`releaseCommit` der Pruefung je Karte). Traegt der Stand schon
 * Release-Commits des Laufs, stiege die Version sonst ein zweites Mal: Die Befehle laufen dann auf
 * demselben Stand ohne sie, voruebergehend festgeschrieben, weil ein Versionsbefehl ab dem
 * festgeschriebenen Stand zaehlen darf (im Kit tools/version.mjs). Das Ergebnis liegt als ein Commit auf
 * dem unveraenderten Kopf. Rueckgabe wie `releaseCommit`: `{ release }` oder `{ fehler }`.
 */
function releaseObenauf(kp, pfad, { basis, befehle, melden }) {
  const fruehere = liste(befehle).length > 0 ? releaseCommitsBis(kp, pfad, basis, "HEAD") : [];
  if (fruehere.length === 0) return kp.releaseCommit(pfad, befehle, { melden });
  const kopf = gitOk(pfad, "rev-parse", "HEAD");
  for (const commit of fruehere.toReversed()) releaseAnwenden(pfad, "revert", commit);
  // Geaendert statt angehaengt: Ein Befehl, der die Historie liest (Changelog), sieht keinen Commit mehr.
  gitOk(pfad, ...OHNE_HOOKS, "commit", "-q", "--amend", "--no-edit", "--allow-empty");
  const meldungen = [];
  const { release, fehler } = kp.releaseCommit(pfad, befehle, { melden: (z) => meldungen.push(z) });
  if (fehler) return { fehler };
  gitOk(pfad, "reset", "-q", "--soft", kopf);
  if (git(pfad, "diff", "--cached", "--quiet").status === 0) return { release: null };
  gitOk(pfad, ...OHNE_HOOKS, "commit", "-q", "-m", `${kp.RELEASE_BETREFF}\n\n${kp.RELEASE_ZEILE}`);
  const commit = gitOk(pfad, "rev-parse", "HEAD");
  for (const zeile of meldungen) melden(release ? zeile.replaceAll(release.commit.slice(0, 12), commit.slice(0, 12)) : zeile);
  return { release: { commit, version: release?.version ?? null } };
}

/**
 * Haelt die Korrekturen eines Laufs fest, der ohne Veroeffentlichung endet: Sie haengen an keinem
 * Zweig, und git raeumte sie sonst auf. Die lokale Referenz `refs/kit/publish-run/<Lauf-ID>` zeigt auf
 * die letzte. Rueckgabe `{ korrekturRef: { ref, commit } }` fuer den Zustand, sonst `{}`.
 */
function korrekturenFesthalten(repoRoot, zustand, auftrag, melden) {
  const commit = zustand.auftrag?.id === auftrag.id && !zustand.veroeffentlicht ? liste(zustand.reparaturCommits).at(-1) : null;
  if (!commit) return {};
  const ref = `${KORREKTUR_REF_PRAEFIX}${auftrag.id}`;
  const res = git(repoRoot, "update-ref", ref, commit);
  if (res.status !== 0) {
    melden(t("korrekturenNichtFestgehalten", { ref, commit, fehler: ersteZeile(res.stderr) || `Exit ${res.status}` }));
    return {};
  }
  melden(t("korrekturenFestgehalten", { ref, commit: commit.slice(0, 12) }));
  return { korrekturRef: { ref, commit } };
}

/**
 * Hat `origin/<mainBranch>` (`basis`) sich seit dem letzten gebauten Stand bewegt (Issue #3565)? Daran
 * unterscheidet der Lauf den Konflikt mit neuen Aenderungen vom Scheitern an seinem eigenen Stand. Vor dem
 * ersten eigenen Bau gilt der Stand des Auftrags; was der Lauf selbst veroeffentlicht hat, zaehlt nicht.
 */
function hauptzweigHatSichBewegt(repoRoot, zustand, basis) {
  if (basis === zustand.veroeffentlicht) return false;
  if (zustand.gebauterStand?.basis) return zustand.gebauterStand.basis !== basis;
  return git(repoRoot, "merge-base", "--is-ancestor", basis, zustand.auftrag.basis).status !== 0;
}

/** Das Ergebnis zu einem Stand, der sich nicht zusammensetzen laesst: `{ konflikt, hauptzweigBewegt }` mit dem Grund als Text. */
function standKonfliktVon(repoRoot, { zustand, basis, mainBranch, konflikt }) {
  const hauptzweigBewegt = hauptzweigHatSichBewegt(repoRoot, zustand, basis);
  const grund = konflikt.fehler ?? t("konfliktDateien", { commit: String(konflikt.commit).slice(0, 12), dateien: konflikt.dateien.join(", ") });
  const text = hauptzweigBewegt ? t("standKonflikt", { haupt: mainBranch, grund }) : t("standKonfliktEigen", { haupt: mainBranch, basis: basis.slice(0, 12), grund });
  return { konflikt: text, hauptzweigBewegt };
}

/**
 * Baut den Stand des Laufs (E8) in einem Worktree nach dem Abruf: auf dem Kopf der letzten Korrektur,
 * solange der Lauf darauf weiterbauen kann (`weiterbauKopf`), sonst auf `origin/<mainBranch>` mit den
 * Commits aus dem Elternteil des Auftrags-Commits, die `origin/<mainBranch>` noch nicht traegt (schon
 * veroeffentlichte fallen ueber die Patch-Gleichheit weg), und den Korrekturen des Laufs
 * (`zusammensetzen`); zuletzt der Release-Commit. Rueckgabe `{ stand, gebauterStand, entfernen }`,
 * `{ konflikt, hauptzweigBewegt }` (mit Commit und Dateien) oder `{ fehler }`. `gebauterStand` gehoert in den Zustand:
 * der zuletzt neu zusammengesetzte Stand mit Basis, Korrekturen und Zahl der herausgenommenen Karten.
 */
async function laufStandBauen({ repoRoot, config, zustand, rechner, melden }) {
  // Abgefangen wie in `standBauen`: In Community fehlt der Teil.
  const kp = await import("./kartenpruefung.mjs").catch(() => null);
  if (!kp) return { fehler: t("vPro") };
  const mainBranch = config?.mainBranch ?? "main";
  const basisRef = `origin/${mainBranch}`;
  const netz = netzSperre(repoRoot);
  if (netz.befund) return { fehler: netz.befund };
  const abruf = gitNetz(repoRoot, netz.env, "fetch", "-q", "--prune", "origin");
  if (abruf.status !== 0) return { fehler: t("abrufGescheitert", { fehler: ersteZeile(abruf.stderr) || `Exit ${abruf.status}` }) };
  if (git(repoRoot, "rev-parse", "--verify", "-q", basisRef).status !== 0) return { fehler: t("basisFehlt", { haupt: mainBranch }) };
  const auftrag = zustand.auftrag;
  if (!kp.commitDa(repoRoot, auftrag.basis)) {
    gitNetz(repoRoot, netz.env, "fetch", "-q", "origin", `+refs/heads/${auftrag.zweig}:${verfolgungsRef(auftrag.zweig)}`);
    if (!kp.commitDa(repoRoot, auftrag.basis)) return { fehler: t("auftragsstandFehlt", { commit: String(auftrag.basis).slice(0, 12) }) };
  }
  const basis = gitOk(repoRoot, "rev-parse", basisRef);
  const korrekturen = liste(zustand.reparaturCommits).filter((c) => kp.commitDa(repoRoot, c));
  // Was die Phase `herausnehmen` aus dem Stand genommen hat, bleibt draussen (Issue #2706, E7).
  const commits = await ohneHerausgenommene(repoRoot, [...kp.zuUebernehmen(repoRoot, basisRef, auftrag.basis), ...korrekturen], zustand);
  const weiter = weiterbauKopf(repoRoot, zustand, basis, korrekturen);
  worktreesAufraeumen(repoRoot, PRUEF_WORKTREE_PRAEFIX);
  const pfad = worktreeAnlegen({ repoRoot, stempel: `${Date.now()}-${process.pid}`, praefix: PRUEF_WORKTREE_PRAEFIX, ref: weiter ?? basis, spiegeln: false });
  const entfernen = () => worktreeEntfernen(pfad, repoRoot);
  try {
    const konflikt = weiter ? null : zusammensetzen(kp, pfad, { repoRoot, basis, commits, korrekturen, melden });
    if (konflikt) {
      entfernen();
      return standKonfliktVon(repoRoot, { zustand, basis, mainBranch, konflikt });
    }
    const { release, fehler } = releaseObenauf(kp, pfad, { basis, befehle: config?.release?.commands, melden });
    if (fehler) {
      entfernen();
      return { fehler };
    }
    const commit = gitOk(pfad, "rev-parse", "HEAD");
    if (weiter) melden(t("standWeitergebaut", { commit: commit.slice(0, 12), korrektur: weiter.slice(0, 12) }));
    else melden(t("standGebaut", { commit: commit.slice(0, 12), haupt: mainBranch, basis: basis.slice(0, 12), n: commits.length }));
    const gebauterStand = weiter ? zustand.gebauterStand : { commit, basis, korrekturen, herausgenommen: liste(zustand.herausgenommen).length };
    return { stand: { pfad, commit, basis, zweig: kp.eigenerPruefzweig(config, { rechner }), konflikt: [], release }, gebauterStand, entfernen };
  } catch (err) {
    entfernen();
    throw err;
  }
}

/** `commits` ohne die, deren Patch-Kennung ein Eintrag aus `zustand.herausgenommen` nennt (E7). */
async function ohneHerausgenommene(repoRoot, commits, zustand) {
  const eintraege = liste(zustand.herausgenommen);
  if (eintraege.length === 0) return commits;
  const { herausgenommeneCommits } = await import("./integration.mjs");
  const aus = herausgenommeneCommits(repoRoot, commits, eintraege);
  return commits.filter((c) => !aus.has(c));
}

/**
 * Die Zusammenfassung fuer `issue repair` aus den Ursachen einer roten Pruefung, die bei der
 * Wiederholung gruen wurde (Issue #3138, Plan #3123, E14): je rotem Pruefkommando ein Eintrag mit
 * `gewackelt` und den Testdateien aus seiner Zeile der roten Testdateien. Ursachen aus Einrichtung,
 * Codeanalyse und Code-Review sind keine Tests und ergeben keinen Eintrag; die Sicherheitspruefung
 * steht nicht unter `ursachen`.
 */
export function wacklerSumme(pruefung) {
  const laufen = [];
  for (const u of liste(pruefung?.ursachen)) {
    if (typeof u?.cmd !== "string" || u.cmd === "" || u.art || u.codeanalyse || u.codeReview) continue;
    const testdateien = liste(u.testdateien).filter((d) => /^test\/\S+$/.test(String(d)));
    const da = laufen.find((e) => e.cmd === u.cmd);
    if (da) da.gewackelt.testdateien = [...new Set([...da.gewackelt.testdateien, ...testdateien])];
    else laufen.push({ cmd: u.cmd, ergebnis: "gruen", gewackelt: { protokoll: null, testdateien } });
  }
  return { laufen, verursacher: [] };
}

/**
 * Legt ueber `issue repair` (kit/board/reparatur.mjs, der eine Anlegeweg, E13) die Karten zu einem
 * Wackler an, mit der Liste des Runners unter der Art `wackler`. `board` ersetzt den Aufruf von
 * board.mjs. Ein Fehler wird gemeldet und haelt den Lauf nicht auf: Der Stand ist gruen.
 */
async function wacklerKartenAnlegen({ repoRoot, pruefung, board, melden }) {
  const summe = wacklerSumme(pruefung);
  if (summe.laufen.length === 0) return;
  try {
    const { boardAufruf, reparaturKarten, reparaturlisteLesen, reparaturlisteSchreiben } = await import("../board/reparatur.mjs");
    const eigene = {
      eintrag: (id, art) => reparaturlisteLesen(repoRoot).find((e) => e.karte === String(id) && e.art === art) ?? null,
      eintragen: (neu) => reparaturlisteSchreiben([...reparaturlisteLesen(repoRoot).filter((e) => e.karte !== neu.karte), neu], repoRoot),
    };
    const erg = await reparaturKarten(summe, { board: board ?? boardAufruf(repoRoot), liste: eigene });
    for (const k of erg.wackler?.angelegt ?? []) melden(t("wacklerKarte", { ursache: k.ursache, karte: k.id }));
    for (const k of erg.wackler?.kommentiert ?? []) melden(t("wacklerKommentiert", { ursache: k.ursache, karte: k.id }));
  } catch (err) {
    melden(t("wacklerKarteGescheitert", { ursachen: summe.laufen.map((e) => e.cmd).join(", "), fehler: String(err?.message ?? err).split("\n")[0] }));
  }
}

/**
 * Die Argumente fuer `night.mjs` im Nachlauf (A2; Issue #3247, Plan #3219, E2): in Pro mit
 * Build-Dienst die Uebertragung (`--card-transfer --detach`), sonst die Pruefung je Karte wie bisher.
 * Die Entscheidung trifft `vollePruefungVonSelbst` des Pro-Teils `kp`.
 */
export function nachlaufArgumente(kp, config, { wurzel } = {}) {
  return kp.vollePruefungVonSelbst(config ?? {}, { wurzel }) ? ["--card-check"] : UEBERTRAGUNG_NACHLAUF;
}

/** Die Argumente des Nachlaufs, der die Uebertragung startet (Issue #3247, #3280). */
const UEBERTRAGUNG_NACHLAUF = Object.freeze(["--card-transfer", "--detach"]);

/** Startet den Nachlauf mit `args` aus `nachlaufArgumente` losgeloest (A2). */
function nachlaufStarten(repoRoot, args) {
  const night = fileURLToPath(new URL("../night.mjs", import.meta.url));
  const kind = spawn(nodeBinaer(), [night, ...args], { cwd: repoRoot, detached: true, stdio: "ignore" });
  kind.on("error", () => {});
  kind.unref();
}

/**
 * Sammelt die Befunde zu unveraenderten Teilen des Kits aus jeder Pruefung des Laufs in `kitBefunde` des
 * Zustands, jeden einmal, fuer die Abschlussmeldung; sie halten nichts an (Issue #3658, Plan #3649 E5).
 */
function kitBefundeMerken(repoRoot, pruefung) {
  const neu = liste(pruefung?.sicherheit?.kitBefunde);
  if (neu.length === 0) return;
  const zustand = zustandLesen(repoRoot);
  zustandSchreiben(repoRoot, { ...zustand, kitBefunde: [...new Set([...liste(zustand.kitBefunde), ...neu])] });
}

/** Die Umgebung der Schleife; fuer Tests ersetzbar. */
function schleifenUmgebung(umgebung, { repoRoot, config, melden, kp }) {
  const u = {
    jetzt: Date.now,
    schlafe: (ms) => new Promise((weiter) => setTimeout(weiter, ms)),
    pulsSchlafe: (ms) => new Promise((weiter) => setTimeout(weiter, ms).unref()),
    pulsMs: PULS_MS, sperreTakt: SPERRE_TAKT_MS, stoerungMs: STOERUNG_WARTEN_MS, kontingentMs: VORFLUG_ENGPASS_WARTEZEIT_MS,
    pid: process.pid, lebt: undefined, pruefUmgebung: {},
    nachlaufStarten: (args) => nachlaufStarten(repoRoot, args),
    teileBeenden: () => kp.laufendeTeileBeenden({ repoRoot, config, melden }),
    // Das Board der Phase herausnehmen (Issue #2706): Karten lesen, kommentieren, nach Backlog ziehen.
    tracker: async (cfg) => (await import("../board/adapter.mjs")).resolveTracker(cfg),
    ...umgebung,
  };
  // Beim Pruefen entsteht keine Reparaturkarte: Reparieren ist die Phase `reparieren` des Laufs.
  // Ohne Urteil wiederholt hier der Lauf selbst (Fachplan #2855, Kriterium 8), nicht die Pruefung je Karte (Issue #3067, E9).
  u.pruefen ??= (stand, { again }) => kp.standPruefen({ repoRoot, config, stand, melden, again, wiederholen: false, umgebung: { reparatur: async () => [], ...u.pruefUmgebung } });
  const { pruefen } = u;
  u.pruefen = async (...args) => {
    const pruefung = await pruefen(...args);
    kitBefundeMerken(repoRoot, pruefung);
    return pruefung;
  };
  // Die Phase veroeffentlichen (Issue #2709): `worktree.mjs publish-run` im selben Prozess; `publishUmgebung` ersetzt dort die Folgeaufrufe.
  u.veroeffentlichen ??= async ({ id, teil }) => (await import("../worktree.mjs")).laufVeroeffentlichen({ repoRoot, config, id, teil, umgebung: u.publishUmgebung ?? {} });
  // Das Code-Review am Endstand (Issue #2845): `codeReviewPruefen` aus kit/night/codereview.mjs.
  // Abgefangen wie `kp`: In Community fehlt der Teil; ohne ihn ist der Ausfall dauerhaft (`ausfallDauerhaft`).
  u.codeReview ??= async (a) => {
    const pro = await import("./codereview.mjs").catch(() => null);
    return pro ? pro.codeReviewPruefen(a) : { ergebnis: "ausfall", commit: a.stand.commit, grund: t("vPro"), befunde: [], pruefer: null };
  };
  // Die Phase auslieferung (Issue #2710): die Sitzung `/merge-production` mit `KIT_PUBLISH_RUN`.
  u.auslieferungSitzung ??= (a) => auslieferungSitzungStarten({ repoRoot, ...a });
  return u;
}

/**
 * Wache, Puls und Ende eines Laufs fuer Pruefschleife und Phase `reparieren` (Issue #2704, #2705):
 * `abbruchDa` liest den Auftragszweig (ein nicht lesbarer Host ist kein Abbruch), `mitTakt` schlaegt
 * waehrend einer Arbeit den Puls und beendet nach einem Abbruch die laufenden Teile, `freigeben` gibt
 * die Sperre frei (nach dem Ende samt Nachlauf), `ende` beendet den Lauf ohne Veroeffentlichung.
 * `lage.gesperrt` sagt, ob der Lauf die Sperre haelt. `grenzenMelden` prueft Endzeit und Kostendeckel
 * (Issue #2707) und traegt jede erreichte je Lauf einmal in die Sammelmeldung ein (Issue #2944, Plan
 * #2858, E6, E7): Begonnene Arbeit — Pruefen, Reparieren, Veroeffentlichen — laeuft zu Ende, der Puls
 * beendet laufende Teile nur nach einem Abbruch. `anEndzeit` beendet den Lauf an der Endzeit; nur das
 * Warten auf die Sperre ruft es.
 */
function laufWache({ repoRoot, config, auftrag, melden, u, kp }) {
  const iso = () => new Date(u.jetzt()).toISOString();
  const schreiben = (felder) => zustandSchreiben(repoRoot, { ...zustandLesen(repoRoot), ...felder });
  const lage = { abbruch: null, teileBeendet: false, kopf: auftrag.kopf, gesperrt: false };
  const abbruchDa = () => {
    if (lage.abbruch) return true;
    let gelesen;
    try {
      gelesen = auftragLesen({ repoRoot, config });
    } catch {
      return false;
    }
    if (gelesen === null || gelesen.id !== auftrag.id) lage.abbruch = t("auftragFort");
    else if (gelesen.abbruch) lage.abbruch = gelesen.abbruch;
    if (gelesen) lage.kopf = gelesen.kopf;
    return lage.abbruch !== null;
  };
  const grenzenMelden = () => grenzenEintragen({ repoRoot, config, auftrag, melden, jetzt: u.jetzt() });
  const schlag = async () => {
    schreiben({ puls: iso(), pid: u.pid });
    grenzenMelden();
    if (!abbruchDa() || lage.teileBeendet) return;
    lage.teileBeendet = true;
    melden(t("abbruchErkannt", { zeit: lage.abbruch }));
    const r = await u.teileBeenden();
    if (r?.ursache) melden(t("teileNichtBeendet", { ursache: r.ursache }));
  };
  const mitTakt = (arbeit) => mitPuls(arbeit, { schlag, taktMs: u.pulsMs, schlafe: u.pulsSchlafe });
  const freigeben = (nachEnde) => {
    if (!lage.gesperrt) return;
    lage.gesperrt = false;
    const { nachlauf, uebertragungNachlauf } = kp.sperreDesLaufsFreigeben(repoRoot, u.pid);
    if (!nachEnde || !(nachlauf || uebertragungNachlauf)) return;
    // In Pro mit Build-Dienst startet die volle Pruefung nicht von selbst, an ihre Stelle tritt die Uebertragung (Issue #3247);
    // eine neben dem Lauf gesperrte Uebertragung startet in jedem Fall als Uebertragung (Issue #3280).
    const args = nachlauf ? nachlaufArgumente(kp, config, { wurzel: repoRoot }) : UEBERTRAGUNG_NACHLAUF;
    melden(t(args[0] === "--card-check" ? "nachlaufStartet" : "nachlaufUebertragungStartet"));
    u.nachlaufStarten(args);
  };
  const ende = (ausgangRoh, detailRoh, felder = {}) => {
    // Nach dem Veroeffentlichen endet jeder andere Ausgang ohne Pull Request (Issue #2710): veroeffentlicht ist schon.
    const nachher = ausgangRoh !== "veroeffentlicht" && ausgangRoh !== OHNE_PR && Boolean(zustandLesen(repoRoot).veroeffentlicht);
    const ausgang = nachher ? OHNE_PR : ausgangRoh;
    const detail = nachher ? `${benannt("ausgang", ausgangArt(ausgangRoh, felder))}: ${detailRoh ?? ""}`.trim() : detailRoh;
    schreiben({ phase: "beendet", ausgang, ausgangDetail: detail ?? null, endeAm: iso(), ...felder });
    melden(endeZeile(ausgangArt(ausgang, felder), detail));
    laufBeenden({ repoRoot, config, auftrag: { ...auftrag, kopf: lage.kopf }, melden, phase: "beendet" });
    freigeben(true);
    return { ergebnis: "beendet", ausgang, zustand: zustandLesen(repoRoot) };
  };
  const anEndzeit = () => {
    const grenze = grenzeErreicht(zustandLesen(repoRoot), { jetzt: u.jetzt(), config, nur: "endzeit" });
    return grenze ? ende(grenze.ausgang, grenze.detail) : null;
  };
  const ausfall = (a) => ausfallWarten({ repoRoot, config, auftrag, melden, u, mitTakt, ende, ...a });
  return { lage, abbruchDa, grenzenMelden, anEndzeit, mitTakt, freigeben, ende, ausfall };
}

/**
 * Ein Ausfall der Umgebung (Issue #2946, Plan #2858, E13; Fachplan #2855, Kriterium 8): eine Pruefung
 * oder Sitzung ohne Ergebnis, ein ausgefallenes Urteil, ein erschoepftes Kontingent. Eine abgelaufene
 * Anmeldung endet sofort mit dem Eintrag `anmeldung-abgelaufen`. Sonst wartet der Lauf `ms` und
 * versucht es erneut, laengstens bis zur Endzeit des Laufs — die letzte Pause endet genau an ihr,
 * wie in `zweiterVersuch` (kit/night/laufstand.mjs); ist sie erreicht, endet er mit genau einem
 * Eintrag `ausfall-umgebung` fuer den Lauf. `wiederholung` haelt den Versuch im Zustand fest.
 * Rueckgabe das Ende des Laufs oder `null` nach der Pause.
 */
async function ausfallWarten({ repoRoot, config, auftrag, melden, u, mitTakt, ende, ausgang, art, grund, ausgabe, ms, wiederholung }) {
  const zeile = grund ?? "?";
  const eintrag = (regel, text) => laufEintrag(repoRoot, auftrag, { regel, gegenstand: t("meldungLaufGegenstand"), text: t(text), wert: ersteZeile(zeile).slice(0, 200) }, melden);
  if (anmeldungAbgelaufen(grund) || anmeldungAbgelaufen(ausgabe)) {
    eintrag(REGEL_ANMELDUNG, "meldungAnmeldung");
    return ende(ausgang, t("grundAnmeldung", { grund: zeile }));
  }
  const jetzt = u.jetzt();
  const zustand = zustandLesen(repoRoot);
  const bis = Number.isFinite(endzeitVon(zustand, config)) ? endzeitVon(zustand, config) : endzeitBerechnen(laufGrenzen(config).endzeit, new Date(jetzt)).getTime();
  if (jetzt >= bis) {
    eintrag(REGEL_AUSFALL, "meldungAusfall");
    const versuche = liste(zustand.wiederholungen).filter((w) => w.art === art).length + 1;
    return ende(ausgang, t("grundAusfallEndzeit", { endzeit: new Date(bis).toISOString(), versuche, grund: zeile }));
  }
  const warte = Math.min(ms, bis - jetzt);
  zustandSchreiben(repoRoot, { ...zustand, wiederholungen: [...liste(zustand.wiederholungen), { art, ...wiederholung, grund: grund ?? null, wartezeitS: Math.round(warte / 1000) }] });
  melden(t("warten", { art: benannt("art", art), s: Math.round(warte / 1000), grund: zeile }));
  await mitTakt(u.schlafe(warte));
  return null;
}

/**
 * Traegt Endzeit und Kostendeckel, sobald erreicht, je Lauf einmal als Eintrag der Sammelmeldung ein
 * (Issue #2944, Plan #2858, E6, E7; Fachplan #2855, Kriterien 3 bis 5), mit Grenze und gemessenem
 * Wert. Welche schon eingetragen sind, steht im Zustand (`grenzenGemeldet`), damit jede Phase und
 * jeder Neustart sie nur einmal meldet. Der Lauf geht weiter.
 */
function grenzenEintragen({ repoRoot, config, auftrag, melden, jetzt }) {
  const zustand = zustandLesen(repoRoot);
  const gemeldet = liste(zustand.grenzenGemeldet);
  const neu = ["endzeit", "kostendeckel"].filter((art) => !gemeldet.includes(art))
    .map((art) => grenzeErreicht(zustand, { jetzt, config, nur: art })).filter(Boolean);
  if (neu.length === 0) return;
  zustandSchreiben(repoRoot, { ...zustandLesen(repoRoot), grenzenGemeldet: [...gemeldet, ...neu.map((g) => g.ausgang)] });
  for (const g of neu) {
    melden(t("grenzeErkannt", { grund: g.detail }));
    laufEintrag(repoRoot, auftrag, g.eintrag, melden);
  }
}

/** Der Ausgang nach dem Veroeffentlichen ohne Pull Request zum Produktionszweig (Issue #2710). */
const OHNE_PR = "ohnePullRequest";

/** Die Protokollzeile am Ende des Laufs. */
function endeZeile(ausgang, detail) {
  if (ausgang === "veroeffentlicht") return t("laufVeroeffentlicht");
  if (ausgang === OHNE_PR) return t("laufOhnePullRequest", { grund: detail ?? "" });
  return t("laufEndet", { ausgang: benannt("ausgang", ausgang), grund: detail ?? "" });
}

/**
 * Wartet im Takt, bis der Lauf die Sperre der Pruefung je Karte haelt (A2). Rueckgabe `null`, sobald er
 * sie haelt, sonst das Ende des Laufs an einem Abbruch oder an der Endzeit (Issue #2707): Beim Warten
 * bleibt die Endzeit hart, der Kostendeckel wird nur eingetragen (Issue #2944, E6, E13).
 */
async function sperreAbwarten({ repoRoot, auftrag, melden, u, kp, wache }) {
  const { lage, abbruchDa, grenzenMelden, anEndzeit, ende } = wache;
  let gemeldet = false;
  while (!kp.sperreFuerLauf(repoRoot, { id: auftrag.id, pid: u.pid, ...(u.lebt ? { lebt: u.lebt } : {}), jetzt: new Date(u.jetzt()) })) {
    if (abbruchDa()) return ende("abbruch", t("grundAbbruch", { zeit: lage.abbruch }));
    grenzenMelden();
    const endzeit = anEndzeit();
    if (endzeit) return endzeit;
    if (!gemeldet) melden(t("wartetAufKartenpruefung", { pid: kp.statusLesen(repoRoot).pid }));
    gemeldet = true;
    await u.schlafe(u.sperreTakt);  // eslint-disable-line no-await-in-loop -- NOSONAR S9382: wartet im Takt auf das Ende der Pruefung je Karte
  }
  return null;
}

/**
 * Die Pruefschleife ab der Phase `uebernommen` (Issue #2704): Voraussetzungen (E5), Sperre der
 * Pruefung je Karte (A2), dann je Runde Abbruch pruefen, Stand bauen, pruefen, einordnen und nach der
 * Art handeln — warten und erneut versuchen, beenden, oder mit offenen Ursachen an `reparieren`
 * uebergeben. Rueckgabe `{ ergebnis }` mit `gruen` (Phase `gruen`, der Stand ist grün geprueft),
 * `reparieren` (Phase `reparieren`, `offeneUrsachen` im Zustand), `beendet` (samt `ausgang`) oder
 * `kein-auftrag`. Nach `gruen` und `reparieren` haelt der Lauf die Sperre weiter.
 */
export async function pruefSchleife({ repoRoot, config, melden = zeileAus, rechner = RECHNER, umgebung = {} }) {
  // Abgefangen: In Community fehlt der Teil, und der Lauf beginnt nicht (E5).
  const kp = await import("./kartenpruefung.mjs").catch(() => null);
  const u = schleifenUmgebung(umgebung, { repoRoot, config, melden, kp });
  const iso = () => new Date(u.jetzt()).toISOString();
  const auftrag = zustandLesen(repoRoot).auftrag;
  if (!auftrag?.id) return { ergebnis: "kein-auftrag" };
  const schreiben = (felder) => zustandSchreiben(repoRoot, { ...zustandLesen(repoRoot), ...felder });
  const eintragen = (w) => schreiben({ wiederholungen: [...liste(zustandLesen(repoRoot).wiederholungen), w] });
  const wache = laufWache({ repoRoot, config, auftrag, melden, u, kp });
  const { lage, abbruchDa, grenzenMelden, mitTakt, freigeben, ende, ausfall } = wache;
  // Stoerung, Ausfall des Urteils und Kontingent warten bis zur Endzeit (Issue #2946, E13).
  const warten = (art, pruefung, ms) => ausfall({ ausgang: "umgebung", art, grund: grundVon(pruefung), ms, wiederholung: { pruefung: pruefungVon(pruefung, art) } });

  // Rot einmal auf demselben Kopf wiederholen (E4): gruen danach ist ein Wackler.
  const pruefenUndWiederholen = async (stand) => {
    const erste = await mitTakt(u.pruefen(stand, { again: false }));
    const art = artVon(erste);
    if (art !== "echt" || lage.abbruch) return { pruefung: erste, art };
    melden(t("echtWiederholen", { commit: stand.commit.slice(0, 12) }));
    const zweite = await mitTakt(u.pruefen(stand, { again: true }));
    const danach = artVon(zweite);
    eintragen({ art: danach === "gruen" ? "wackler" : "echt", pruefung: pruefungVon(erste, "echt"), grund: grundVon(erste), wartezeitS: 0 });
    // Neben dem Eintrag eine Karte je Kommando und roter Testdatei der ersten Pruefung (Issue #3138, E13, E14).
    if (danach === "gruen") await wacklerKartenAnlegen({ repoRoot, pruefung: erste, board: u.wacklerBoard, melden });
    return { pruefung: zweite, art: danach };
  };

  const handeln = async ({ pruefung, art }, gebaut) => {
    const z = zustandLesen(repoRoot).zaehler ?? {};
    const commit = pruefung?.commit ?? gebaut.stand?.commit ?? null;
    melden(t("eingeordnet", { ergebnis: pruefung?.ergebnis ?? "?", art: benannt("art", art) }));
    if (art === "gruen") {
      schreiben({ phase: "gruen", geprueft: commit, offeneUrsachen: [], zaehler: {} });
      melden(t("standGruen", { commit: String(commit ?? "").slice(0, 12) }));
      return { ergebnis: "gruen", zustand: zustandLesen(repoRoot) };
    }
    if (art === "echt") {
      const offeneUrsachen = ursachenVon(pruefung);
      schreiben({
        phase: "reparieren", geprueft: commit, offeneUrsachen, zaehler: z,
        geprueftKarten: liste(pruefung?.karten).map(String), geprueftBasis: gebaut.stand?.basis ?? null, geprueftAdresse: pruefung?.adresse ?? null,
      });
      melden(t("zuReparieren", { ursachen: offeneUrsachen.map((o) => o.ursache).join(", ") }));
      return { ergebnis: "reparieren", zustand: zustandLesen(repoRoot) };
    }
    if (art === "hindernis") {
      return ende("umgebung", t("grundHindernis", { ursache: grundVon(pruefung) ?? "?", handgriff: pruefung.handgriff ?? pruefung.gateHandgriff }));
    }
    if (art === "stoerung" || art === "urteil") return warten(art, pruefung, u.stoerungMs);
    return warten("kontingent", pruefung, u.kontingentMs);
  };

  const runde = async () => {
    if (abbruchDa()) return ende("abbruch", t("grundAbbruch", { zeit: lage.abbruch }));
    // Endzeit und Kostendeckel werden eingetragen und halten die Pruefung nicht auf (Issue #2944, E6, E7).
    grenzenMelden();
    schreiben({ phase: "pruefen", runde: (Number(zustandLesen(repoRoot).runde) || 0) + 1 });
    const gebaut = await laufStandBauen({ repoRoot, config, zustand: zustandLesen(repoRoot), rechner, melden });
    if (gebaut.konflikt) return ende("konflikt", gebaut.konflikt, { hauptzweigBewegt: gebaut.hauptzweigBewegt });
    if (gebaut.gebauterStand) schreiben({ gebauterStand: gebaut.gebauterStand });
    let ergebnis;
    try {
      ergebnis = gebaut.fehler
        ? { pruefung: { ergebnis: "nicht-geprueft", ursache: gebaut.fehler, rot: [] }, art: "stoerung" }
        : await pruefenUndWiederholen(gebaut.stand);
    } finally {
      gebaut.entfernen?.();
    }
    // Eine Pruefung, die nur Texte liest und ohne Messdaten gruen blieb, wird ein Eintrag der
    // Sammelmeldung dieses Laufs (Issue #3141, Plan #3123, E4); ein offener Schluessel entsteht nicht neu.
    for (const eintrag of kp.ohneMessdatenEintraege?.(ergebnis.pruefung) ?? []) laufEintrag(repoRoot, auftrag, eintrag, melden);
    // Ein Abbruch waehrend der Pruefung beendet den Lauf vor dem naechsten Schritt (E13).
    if (abbruchDa()) return ende("abbruch", t("grundAbbruch", { zeit: lage.abbruch }));
    return handeln(ergebnis, gebaut);
  };

  const fehlt = kp ? voraussetzungen(config, { wurzel: repoRoot }) : [{ schluessel: "pro", grund: t("vPro") }];
  if (fehlt.length > 0) {
    melden(t("voraussetzungFehlt"));
    for (const { grund } of fehlt) melden(`- ${grund}`);
    return ende("voraussetzung", fehlt.map((f) => f.grund).join(" "));
  }
  const ohneSperre = await sperreAbwarten({ repoRoot, auftrag, melden, u, kp, wache });
  if (ohneSperre) return ohneSperre;
  lage.gesperrt = true;
  schreiben({ pid: u.pid, puls: iso() });
  try {
    for (;;) {
      const r = await runde();  // eslint-disable-line no-await-in-loop -- NOSONAR S9382: eine Runde nach der anderen
      if (r) return r;
    }
  } catch (err) {
    freigeben(false);
    throw err;
  }
}

// --- Die Phase reparieren (Issue #2705, Plan #2642, A2, E6, E11; Fachplan #2635, Kriterien 4 und 5) ---
//
// Repariert wird ueber dieselben Reparaturkarten mit `kit:repair` und denselben Reparaturlauf
// `--repair` wie am Tag: `einVersuch` aus kit/night/kartenpruefung.mjs repariert alle Ursachen der
// Runde nacheinander im selben Worktree, je mit Einzelnachweis, und prueft danach einmal voll. Die
// Steuerung liegt hier, ohne `NACHPRUEFUNGEN_MAX`: Zaehler und Versuche stehen nur im Zustand des
// Laufs (`ursachen`), und die Statusdatei der Pruefung je Karte behaelt Reparaturen, Zeit und Kosten
// des Tages. Je Ursache zaehlen Schluessel und Fingerabdruck (E6): Gleich einem Fund, auf den in diesem
// Lauf schon ein Versuch lief, heisst unbewegt (Issue #3534), und genau ein weiterer Versuch laeuft mit
// dem Modell der Stufe `schwer`; ist auch er unbewegt, ist die Ursache nicht reparierbar und geht an die
// Phase `herausnehmen`. Ebenso nach `REPARATUR_VERSUCHE_MAX` Versuchen im ganzen Lauf.

/** Die Restzeit eines Reparaturlaufs in Minuten; jeder Versuch beginnt mit vollem Rahmen. */
export const REPARATUR_FRIST_MIN = 60;

/**
 * Die Versuche je Ursache im ganzen Lauf (Issue #3534), auch ueber ein zwischenzeitliches Behoben und
 * die Phase `auslieferung` hinweg; der letzte laeuft mit dem staerksten Modell.
 */
export const REPARATUR_VERSUCHE_MAX = 5;

/** Die Abbruchbedingungen einer nicht reparierbaren Ursache: derselbe Fehler kehrt wieder, oder die Hoechstzahl ist erreicht. */
const NICHT_REPARIERBAR = new Set(["unbewegt", "hoechstzahl"]);

// Was ein Fund bei jedem Lauf anders traegt: Zeitstempel, Commits, Zeilennummern und Messwerte.
const ZEITSTEMPEL = /\d{4}-\d\d-\d\d[T ][\d:.,]+[Z\d:+-]*/g;
const COMMIT_KENNUNG = /\b[0-9a-f]{7,40}\b/g;
const ZEILE_WORT = /\b(?:Zeilen?|lines?)\s*\d+(?:\s*[-–]\s*\d+)?/gi;
const ZEILENANGABE = /(?<=\S):\d+(?::\d+)?\b/g;
const EINHEIT = /(?<=\d)\s*(?:%|(?:ms|sek|sec|min|[kKMG]i?B|[sBh])\b)/g;
const MESSWERT = /(?<![#\w.])\d+(?:[.,]\d+)?/g;

/** Ein Text ohne Zeitstempel, Commit-Kennungen, Zeilennummern und Messwerte; `#N` bleibt. */
function fundNormal(text) {
  return String(text ?? "")
    .replaceAll(ZEITSTEMPEL, "").replaceAll(COMMIT_KENNUNG, "").replaceAll(ZEILE_WORT, "Zeile").replaceAll(ZEILENANGABE, "")
    .replaceAll(EINHEIT, "").replaceAll(MESSWERT, "#").replaceAll(/\s+/g, " ").trim();
}

/**
 * Die Zeilen, ueber die der Fingerabdruck einer Ursache laeuft (E6): beim `Quality Gate` die
 * sortierten Zeilen `Gate verletzt:` ohne Messwert und `Befund:` ohne Zeilennummer, beim Code-Review
 * die Fundtexte, sonst die Verursacher-Zeilen — jeweils normalisiert.
 */
function fundZeilen(ursache) {
  const analyse = ursache?.codeanalyse;
  if (analyse) {
    return [
      ...liste(analyse.bedingungen).map((b) => `Gate verletzt: ${b?.metrik ? [b.metrik, b.vergleich, b.schwelle].filter(Boolean).join(" ") : fundNormal(b?.text)}`),
      ...liste(analyse.funde).map((f) => `Befund: ${[f?.datei, f?.regel, f?.schwere, f?.art].map((w) => w ?? "-").join(" ")} — ${fundNormal(f?.text)}`),
    ].sort((a, b) => a.localeCompare(b));
  }
  const review = liste(ursache?.codeReview?.funde).map((f) => fundNormal(f?.grund)).filter(Boolean);
  if (review.length > 0) return review.sort((a, b) => a.localeCompare(b));
  return String(ursache?.text ?? "").split(/\r?\n/).map(fundNormal).filter(Boolean).sort((a, b) => a.localeCompare(b));
}

/** Der Fingerabdruck einer offenen Ursache (E6): SHA-256 ueber Schluessel und Fundzeilen, 16 Zeichen. */
export function fingerabdruck(ursache) {
  return createHash("sha256").update([String(ursache?.ursache ?? ""), ...fundZeilen(ursache)].join("\n")).digest("hex").slice(0, 16);
}

/** Das Modell des Laufs: `night.modell`, sonst die Modellvorgabe. */
export const laufModellName = (config) => laufModell({}, config).modell ?? MODELLVORGABE;

/** Das staerkste Modell (E6): das der Stufe `schwer` aus `night.stufen`, ohne sie das des Laufs. */
export function starkesModell(config) {
  return stufenEinstellung(config).stufen.schwer?.modell ?? laufModellName(config);
}

const versucheText = (n) => (Number(n) === 1 ? t("kVersuch") : t("kVersuche", { n: Number(n) || 0 }));

/**
 * Bewertet die offenen Ursachen `offene` gegen die Eintraege aus `zustand.ursachen` (E6): Ein offener
 * Eintrag, dessen Ursache fehlt, ist behoben. Je offener Ursache: nach einem Versuch mit anderem
 * Fingerabdruck bewegt (der Versuch zaehlt neu), mit gleichem unbewegt (der naechste Versuch mit dem
 * staerksten Modell), nach dem Versuch mit dem staerksten Modell unbewegt nicht reparierbar.
 * Rueckgabe `{ eintraege, zuReparieren: [{ offen, eintrag }], nichtReparierbar: [{ offen, eintrag }],
 * meldungen }`; die Eintraege sind Kopien.
 */
function bewerten(eintraege, offene) {
  const neu = liste(eintraege).map((e) => ({ ...e }));
  const meldungen = [];
  const offenSchluessel = new Set(offene.map((o) => o.ursache));
  for (const e of neu.filter((x) => !x.abbruch && !offenSchluessel.has(x.ursache))) {
    Object.assign(e, { abbruch: "behoben", nachVersuch: null, staerkerFaellig: false });
    meldungen.push(t("repBehoben", { ursache: e.ursache, versuche: versucheText(e.versuche) }));
  }
  const zuReparieren = [];
  const nichtReparierbar = [];
  for (const offen of offene) {
    // Ein Eintrag, dessen Karten schon herausgenommen sind, zaehlt nicht weiter: Die Ursache ist neu.
    let eintrag = neu.find((x) => x.ursache === offen.ursache && !x.herausgenommen);
    if (!eintrag) {
      eintrag = { ursache: offen.ursache, versuche: 0, abbruch: null, nachVersuch: null, stark: false, staerkerFaellig: false };
      neu.push(eintrag);
    }
    meldungen.push(...eintragBewerten(eintrag, offen));
    (NICHT_REPARIERBAR.has(eintrag.abbruch) ? nichtReparierbar : zuReparieren).push({ offen, eintrag });
  }
  return { eintraege: neu, zuReparieren, nichtReparierbar, meldungen };
}

/**
 * Die Fingerabdruecke, auf die in diesem Lauf schon ein Versuch an der Ursache lief (Issue #3534):
 * `fruehere`, und aus einem Zustand vor dem Update `nachVersuch`.
 */
const fruehereVon = (eintrag) => [...new Set([...liste(eintrag.fruehere), ...(eintrag.nachVersuch ? [eintrag.nachVersuch] : [])])];

/**
 * Bewertet den Eintrag `eintrag` gegen den Fund `offen` (E6, Issue #3534) und aendert ihn:
 * Fingerabdruck, und nach einem Versuch bewegt, unbewegt oder nicht reparierbar. Unbewegt ist ein
 * Fund, auf den in diesem Lauf schon ein Versuch lief, nicht nur der letzte; nach dem Versuch mit
 * dem staerksten Modell ist er nicht reparierbar (`abbruch: "unbewegt"`). Nach
 * `REPARATUR_VERSUCHE_MAX` Versuchen ist die Ursache nicht reparierbar (`abbruch: "hoechstzahl"`),
 * der letzte erlaubte laeuft mit dem staerksten Modell. Rueckgabe die Protokollzeilen.
 */
function eintragBewerten(eintrag, offen) {
  const vorher = eintrag.nachVersuch ?? null;
  const fruehere = fruehereVon(eintrag);
  const fp = fingerabdruck(offen);
  eintrag.fingerabdruck = fp;
  if (NICHT_REPARIERBAR.has(eintrag.abbruch)) return [];
  eintrag.abbruch = null;
  const versuche = Number(eintrag.versuche) || 0;
  const wieder = fruehere.includes(fp);
  if (wieder && eintrag.stark) {
    Object.assign(eintrag, { abbruch: "unbewegt", staerkerFaellig: false });
    return [t("repNichtReparierbar", { ursache: offen.ursache, versuche: versucheText(versuche) })];
  }
  if (versuche >= REPARATUR_VERSUCHE_MAX) {
    Object.assign(eintrag, { abbruch: "hoechstzahl", staerkerFaellig: false });
    return [t("repHoechstzahl", { ursache: offen.ursache, n: versuche })];
  }
  if (wieder) {
    eintrag.staerkerFaellig = true;
    return [t(vorher === fp ? "repUnbewegt" : "repWiederkehr", { ursache: offen.ursache, fingerabdruck: fp })];
  }
  const letzter = versuche === REPARATUR_VERSUCHE_MAX - 1;
  Object.assign(eintrag, { stark: false, staerkerFaellig: letzter });
  return [
    ...(vorher === null ? [] : [t("repBewegt", { ursache: offen.ursache, vorher, nachher: fp })]),
    ...(letzter ? [t("repLetzterVersuch", { ursache: offen.ursache, versuch: versuche + 1, max: REPARATUR_VERSUCHE_MAX })] : []),
  ];
}

/** Eine offene Ursache als Ursache der Pruefung je Karte: `{ cmd, text, codeReview?, codeanalyse? }`. */
const alsPruefUrsache = (o) => ({ cmd: o.ursache, text: o.text ?? null, ...(o.codeReview ? { codeReview: o.codeReview } : {}), ...(o.codeanalyse ? { codeanalyse: o.codeanalyse } : {}) });

/**
 * Legt je Ursache aus `zuReparieren` die Reparaturkarte an oder kommentiert die offene derselben
 * Ursache (`reparaturkartenJeUrsache`, wie am Tag). Rueckgabe je Ursache mit Karte `{ ursache, karte,
 * anlass }`; eine ohne Karte oder mit angehaltener Karte wird gemeldet und bekommt keinen Versuch.
 */
async function reparaturkartenFuer({ kp, u, config, repoRoot, zustand, zuReparieren, melden }) {
  const anlegen = u.reparaturkarten ?? (async (a) => (await import("./integration.mjs")).reparaturkartenJeUrsache({ ...a, grund: kp.fehlerGrund }));
  let eintraege;
  try {
    eintraege = await anlegen({
      commit: zustand.geprueft, ursachen: zuReparieren.map(({ offen }) => alsPruefUrsache(offen)), karten: liste(zustand.geprueftKarten).map(String),
      adresse: zustand.geprueftAdresse ?? null, modell: laufModellName(config), root: repoRoot,
    });
  } catch (err) {
    melden(t("repKartenGescheitert", { fehler: ersteZeile(err.message) }));
    return [];
  }
  const mitKarte = [];
  for (const e of liste(eintraege)) {
    if (e?.karte === undefined || e.halt) {
      melden(t("repOhneKarte", { ursache: e?.ursache ?? "?", grund: e?.fehler ? ersteZeile(String(e.fehler)) : t("repKarteAngehalten") }));
    } else {
      mitKarte.push({ ursache: e.ursache, karte: String(e.karte), anlass: e.anlass ?? null });
    }
  }
  return mitKarte;
}

/**
 * Stellt Reparaturen, Zeit und Kosten in der Statusdatei der Pruefung je Karte auf den Stand `vorher`
 * zurueck: Die Runde des Laufs zaehlt nicht in den Rahmen des Tages. Rueckgabe die Kosten der Runde in
 * USD, gezaehlt im Prozess seit `kostenVorher`: Ein Gruen der Nachpruefung setzt den Rahmen der
 * Statusdatei auf null (Issue #3090).
 */
function statusZurueck(kp, repoRoot, vorher, kostenVorher) {
  const nach = kp.statusLesen(repoRoot);
  const neu = { ...nach, kreislauf: { ...nach.kreislauf, zeitMs: vorher.kreislauf?.zeitMs ?? 0, laeuft: null } };
  for (const feld of ["reparaturCommits", "kosten"]) {
    if (vorher[feld] === undefined) delete neu[feld];
    else neu[feld] = vorher[feld];
  }
  kp.statusSchreiben(repoRoot, neu);
  return Math.round(Math.max(0, kp.kostenStand().summe - kostenVorher) * 1e6) / 1e6;
}

/**
 * Eine Runde (E11): alle Ursachen aus `plan` (`{ offen, eintrag, karte, modell }`) nacheinander im
 * selben Worktree auf `zustand.geprueft`, jede mit ihrem Modell, danach eine volle Pruefung. Rueckgabe
 * `{ runde, kosten }` mit der Rueckgabe von `einVersuch`.
 */
async function rundeFahren({ kp, u, repoRoot, config, rechner, melden, zustand, plan }) {
  const modellJeKarte = new Map(plan.map((p) => [p.karte, p.modell]));
  const umsetzen = u.pruefUmgebung.umsetzen ?? kp.reparaturLaufen;
  // Die Nachpruefung legt keine Karte an: Das tut die Phase vor der naechsten Runde.
  const umgebung = { ...u.pruefUmgebung, reparatur: async () => [], umsetzen: (a) => umsetzen({ ...a, modell: modellJeKarte.get(String(a.karte)) ?? null }) };
  const aktuell = {
    ergebnis: "rot", commit: zustand.geprueft, ort: "buildDienst", zweig: kp.eigenerPruefzweig(config, { rechner }),
    karten: liste(zustand.geprueftKarten).map(String), adresse: zustand.geprueftAdresse ?? null, rot: [...new Set(plan.map((p) => p.offen.ursache))],
    ursachen: plan.map((p) => alsPruefUrsache(p.offen)), reparatur: plan.map((p) => ({ ursache: p.offen.ursache, karte: p.karte })),
  };
  const kontext = kp.reparaturKontext({
    repoRoot, config, durchgang: { folge: aktuell, basis: zustand.geprueftBasis ?? null }, melden, umgebung,
    budget: { reviewMin: REPARATUR_FRIST_MIN, kostenUsd: Number.POSITIVE_INFINITY },
  });
  const versuchJe = new Map(plan.map((p) => [p.offen.ursache, (Number(p.eintrag.versuche) || 0) + 1]));
  const vorher = kp.statusLesen(repoRoot);
  const kostenVorher = kp.kostenStand().summe;
  const vorDemVersuch = async (ursache) => {
    // Jeder Versuch beginnt mit vollem Rahmen; zurueckgestellt wird nach der Runde.
    const status = kp.statusLesen(repoRoot);
    kp.statusSchreiben(repoRoot, { ...status, kreislauf: { ...status.kreislauf, zeitMs: 0 } });
    return { aktion: "reparieren", versuch: versuchJe.get(ursache) };
  };
  let runde;
  let kosten;
  try {
    runde = await kp.einVersuch(kontext, plan.map((p) => ({ ursache: p.offen.ursache, karte: p.karte })), { vorher: vorDemVersuch });
  } finally {
    kosten = statusZurueck(kp, repoRoot, vorher, kostenVorher);
  }
  return { runde, kosten };
}

/** Traegt die Versuche der Runde in die Eintraege ein und liefert sie mit den Reparaturcommits. */
function versucheEintragen({ zustand, plan, runde, melden }) {
  const eintraege = liste(zustand.ursachen).map((e) => ({ ...e }));
  for (const v of runde.versuche) {
    const p = plan.find((x) => x.offen.ursache === v.ursache);
    const e = eintraege.find((x) => x.ursache === v.ursache && !x.herausgenommen);
    if (!p || !e) continue;
    Object.assign(e, {
      versuche: v.versuch, stark: Boolean(e.staerkerFaellig), staerkerFaellig: false, nachVersuch: e.fingerabdruck,
      fruehere: [...new Set([...fruehereVon(e), ...(e.fingerabdruck ? [e.fingerabdruck] : [])])],
      modell: p.modell, ausgang: v.ausgang, reparaturkarte: p.karte, anlass: e.anlass ?? p.anlass ?? null,
    });
    const ausgang = t(`repAusgang_${v.ausgang}`, { commit: String(v.commit ?? "").slice(0, 12) });
    melden(t("repVersuch", { versuch: v.versuch, ursache: v.ursache, karte: p.karte, ausgang }));
  }
  const commits = runde.versuche.filter((v) => v.ausgang === "commit").map((v) => v.commit);
  const karten = runde.versuche.map((v) => String(v.karte));
  return { eintraege, commits, karten };
}

/** Der Eintrag einer nicht reparierbaren Ursache fuer die Phase `herausnehmen`. */
const herauszunehmen = ({ offen, eintrag }) => ({
  ursache: eintrag.ursache, karte: offen.karte ?? eintrag.anlass ?? null, text: offen.text ?? null, reparaturkarte: eintrag.reparaturkarte ?? null,
  versuche: eintrag.versuche, fingerabdruck: eintrag.fingerabdruck, abbruch: eintrag.abbruch, ...(offen.codeanalyse ? { codeanalyse: offen.codeanalyse } : {}),
});

/**
 * Die Phase `reparieren` (Issue #2705, Plan #2642, A2, E6, E11): Runde um Runde die offenen Ursachen
 * aus dem Zustand bewerten, ihre Reparaturkarten anlegen und mit `einVersuch` reparieren, bis die
 * volle Pruefung gruen ist, eine Ursache nicht reparierbar ist oder die Pruefung etwas anderes als
 * einen echten Fehler zeigt. Eine bewegte Ursache wird weiter repariert, hoechstens bis
 * `REPARATUR_VERSUCHE_MAX` Versuche je Ursache im ganzen Lauf (Issue #3534).
 * Rueckgabe `{ ergebnis }` mit `gruen` (Phase `gruen`), `herausnehmen` (Phase `herausnehmen`,
 * `nichtReparierbar` im Zustand), `pruefen` (Phase `pruefen`: die Pruefschleife prueft den Stand mit
 * den Reparaturen neu), `beendet` (samt `ausgang`) oder `kein-auftrag`. Ausser nach `beendet` haelt
 * der Lauf die Sperre weiter.
 */
export async function reparieren({ repoRoot, config, melden = zeileAus, rechner = RECHNER, umgebung = {} }) {
  const auftrag = zustandLesen(repoRoot).auftrag;
  if (!auftrag?.id) return { ergebnis: "kein-auftrag" };
  const schreiben = (felder) => zustandSchreiben(repoRoot, { ...zustandLesen(repoRoot), ...felder });
  const zurPruefung = () => {
    schreiben({ phase: "pruefen" });
    return { ergebnis: "pruefen", zustand: zustandLesen(repoRoot) };
  };
  // Ohne Pro-Teil oder ohne Sperre prueft zuerst die Schleife: Sie beendet den Lauf oder wartet auf die Sperre.
  const kp = await import("./kartenpruefung.mjs").catch(() => null);
  if (!kp) return zurPruefung();
  const u = schleifenUmgebung(umgebung, { repoRoot, config, melden, kp });
  if (!kp.sperreFuerLauf(repoRoot, { id: auftrag.id, pid: u.pid, ...(u.lebt ? { lebt: u.lebt } : {}), jetzt: new Date(u.jetzt()) })) return zurPruefung();
  const wache = laufWache({ repoRoot, config, auftrag, melden, u, kp });
  wache.lage.gesperrt = true;
  const lauf = { kp, u, repoRoot, config, rechner, melden, wache, zurPruefung, modelle: { lauf: laufModellName(config), stark: starkesModell(config) } };
  for (;;) {
    const r = await reparaturRunde(lauf);  // eslint-disable-line no-await-in-loop -- NOSONAR S9382: jede Runde baut auf der Pruefung der vorigen auf
    if (r) return r;
  }
}

/**
 * Eine Runde der Phase `reparieren`: Abbruch pruefen, bewerten, Reparaturkarten, `einVersuch`,
 * festhalten und auswerten. Rueckgabe die Rueckgabe der Phase, `null`, wenn die naechste Runde folgt.
 */
async function reparaturRunde({ kp, u, repoRoot, config, rechner, melden, wache, zurPruefung, modelle }) {
  const { lage, abbruchDa, grenzenMelden, mitTakt, ende } = wache;
  if (abbruchDa()) return ende("abbruch", t("grundAbbruch", { zeit: lage.abbruch }));
  // Vor jeder Runde: Endzeit und Kostendeckel ueber alle Sitzungen des Laufs eintragen (Issue #2707, #2944).
  grenzenMelden();
  const zustand = zustandLesen(repoRoot);
  const offene = liste(zustand.offeneUrsachen);
  if (offene.length === 0 || !zustand.geprueft) return zurPruefung();
  // Ein Fund KRITISCH der Sicherheitspruefung wird nicht repariert, sondern herausgenommen (E4, Fachplan
  // #2635, Kriterium 6) — nur vor dem Veroeffentlichen: Danach wird nichts mehr herausgenommen, auch er
  // wird repariert (E12). Funde des Code-Reviews kommen nicht hierher: Die bestaetigten der ersten Runde
  // behebt der Schritt nach dem Code-Review am Endstand (`fundeBeheben`, Issue #3258).
  const nachher = Boolean(zustand.veroeffentlicht);
  const kritisch = nachher ? [] : offene.filter(kritischVon);
  if (kritisch.length > 0) return kritischHeraus(repoRoot, kritisch, melden);
  const b = bewerten(zustand.ursachen, offene);
  for (const zeile of b.meldungen) melden(zeile);
  zustandSchreiben(repoRoot, { ...zustand, ursachen: b.eintraege });
  if (b.nichtReparierbar.length > 0 && nachher) return ende(OHNE_PR, auslieferungNichtReparierbar(b.nichtReparierbar));
  if (b.nichtReparierbar.length > 0) return zumHerausnehmen(repoRoot, b.nichtReparierbar, melden);
  const karten = await reparaturkartenFuer({ kp, u, config, repoRoot, zustand, zuReparieren: b.zuReparieren, melden });
  if (karten.length === 0) return ende("umgebung", t("grundOhneReparaturkarte"));
  const plan = rundePlanen(b.zuReparieren, karten, modelle);
  melden(t("repRunde", {
    commit: String(zustand.geprueft).slice(0, 12),
    ursachen: plan.map((p) => t("repRundeEintrag", { ursache: p.offen.ursache, karte: p.karte, versuch: (Number(p.eintrag.versuche) || 0) + 1, modell: p.modell })).join(", "),
  }));
  const { runde, kosten } = await mitTakt(rundeFahren({ kp, u, repoRoot, config, rechner, melden, zustand, plan }));
  const commits = rundeFesthalten({ repoRoot, plan, runde, kosten, melden });
  if (abbruchDa()) return ende("abbruch", t("grundAbbruch", { zeit: lage.abbruch }));
  return rundeAuswerten({ repoRoot, runde, commits, melden, ende, zurPruefung });
}

/**
 * Der Grund, mit dem der Lauf nach dem Veroeffentlichen ohne Pull Request endet: je Abbruchbedingung
 * (derselbe Fehler kehrt wieder, nach `REPARATUR_VERSUCHE_MAX` Versuchen nicht behoben) die Funde.
 */
function auslieferungNichtReparierbar(nichtReparierbar) {
  const schluessel = { unbewegt: "grundAuslieferungUnbewegt", hoechstzahl: "grundAuslieferungHoechstzahl" };
  return Object.entries(schluessel)
    .map(([abbruch, text]) => ({ text, offene: nichtReparierbar.filter(({ eintrag }) => eintrag.abbruch === abbruch).map(({ offen }) => offen) }))
    .filter(({ offene }) => offene.length > 0)
    .map(({ text, offene }) => t(text, { funde: fundeText(offene), max: REPARATUR_VERSUCHE_MAX }))
    .join(" ");
}

/** Uebergibt die nicht reparierbaren Ursachen an die Phase `herausnehmen`. */
function zumHerausnehmen(repoRoot, nichtReparierbar, melden) {
  // Herausnehmen aendert den Stand: Weitere Reparaturen auf ihm koennten vergeblich sein.
  zustandSchreiben(repoRoot, { ...zustandLesen(repoRoot), phase: "herausnehmen", nichtReparierbar: nichtReparierbar.map(herauszunehmen) });
  melden(t("repHerausnehmen", { ursachen: nichtReparierbar.map(({ eintrag }) => eintrag.ursache).join(", ") }));
  return { ergebnis: "herausnehmen", zustand: zustandLesen(repoRoot) };
}

/** Uebergibt die Funde KRITISCH ohne Reparatur an die Phase `herausnehmen`; die uebrigen Ursachen zeigt die naechste Pruefung wieder. */
function kritischHeraus(repoRoot, kritisch, melden) {
  const eintraege = kritisch.map((o) => ({ ursache: o.ursache, karte: o.karte ?? null, text: o.text ?? null, versuche: 0, abbruch: "kritisch", kritisch: kritischVon(o) }));
  zustandSchreiben(repoRoot, { ...zustandLesen(repoRoot), phase: "herausnehmen", nichtReparierbar: eintraege });
  melden(t("repHerausnehmen", { ursachen: eintraege.map((e) => e.ursache).join(", ") }));
  return { ergebnis: "herausnehmen", zustand: zustandLesen(repoRoot) };
}

/** Der Plan der Runde: je Ursache mit Karte `{ offen, eintrag, karte, anlass, modell }`, nach Unbewegt mit dem staerksten Modell. */
function rundePlanen(zuReparieren, karten, modelle) {
  return zuReparieren.flatMap(({ offen, eintrag }) => {
    const k = karten.find((x) => x.ursache === offen.ursache);
    return k ? [{ offen, eintrag, karte: k.karte, anlass: k.anlass, modell: eintrag.staerkerFaellig ? modelle.stark : modelle.lauf }] : [];
  });
}

/**
 * Haelt Versuche, Reparaturcommits, Reparaturkarten und Kosten der Runde im Zustand fest; Rueckgabe die
 * Reparaturcommits.
 */
function rundeFesthalten({ repoRoot, plan, runde, kosten, melden }) {
  const vorher = zustandLesen(repoRoot);
  const { eintraege, karten, commits } = versucheEintragen({ zustand: vorher, plan, runde, melden });
  zustandSchreiben(repoRoot, {
    ...vorher, ursachen: eintraege, reparaturCommits: [...liste(vorher.reparaturCommits), ...commits], reparaturen: sortiert([...liste(vorher.reparaturen), ...karten]),
    kosten: { ...vorher.kosten, usd: Math.round(((Number(vorher.kosten?.usd) || 0) + kosten) * 1e6) / 1e6 },
  });
  return commits;
}

/**
 * Das Ergebnis einer Runde: ohne Versuch endet der Lauf; ohne volle Pruefung wird nach Reparaturcommits
 * neu geprueft und ohne sie derselbe Stand erneut bewertet; gruen und ein anderer Ausgang als ein echter
 * Fehler beenden die Phase; ein echter Fehler traegt die neuen offenen Ursachen ein. Rueckgabe die
 * Rueckgabe der Phase, `null`, wenn die naechste Runde folgt.
 */
function rundeAuswerten({ repoRoot, runde, commits, melden, ende, zurPruefung }) {
  if (runde.versuche.length === 0) return ende("umgebung", t("grundReparaturOhneVersuch"));
  if (runde.nach === null) {
    // Nichts uebernommen: Der Stand ist derselbe, die Ursachen werden erneut bewertet (unbewegt).
    if (commits.length > 0) return zurPruefung();
    melden(t("repUnveraendert"));
    return null;
  }
  kitBefundeMerken(repoRoot, runde.nach);
  const art = artVon(runde.nach);
  melden(t("repNachpruefung", { art: benannt("art", art) }));
  const zustand = zustandLesen(repoRoot);
  if (art === "gruen") {
    const { eintraege, meldungen } = bewerten(zustand.ursachen, []);
    for (const zeile of meldungen) melden(zeile);
    zustandSchreiben(repoRoot, { ...zustand, phase: "gruen", geprueft: runde.nach.commit, offeneUrsachen: [], ursachen: eintraege });
    melden(t("standGruen", { commit: String(runde.nach.commit).slice(0, 12) }));
    return { ergebnis: "gruen", zustand: zustandLesen(repoRoot) };
  }
  if (art !== "echt") return zurPruefung();
  zustandSchreiben(repoRoot, {
    ...zustand, geprueft: runde.nach.commit, offeneUrsachen: ursachenVon(runde.nach), geprueftKarten: liste(runde.nach.karten).map(String),
    geprueftAdresse: runde.nach.adresse ?? null,
  });
  return null;
}

// --- Die Phase herausnehmen (Issue #2706, Plan #2642, E4, E6, E7; Fachplan #2635, Kriterium 6) ---
//
// Eine nicht reparierbare Ursache und ein Fund KRITISCH der Sicherheitspruefung oder des
// Code-Reviews nehmen ihre Verursacher-Karten aus dem Stand. Mit ihnen gehen die Karten, deren
// `## Abhaengigkeiten` eine von ihnen nennt (ueber die ganze Kette), ihre Reparaturkarten und jede
// Karte, deren Cherry-Pick ohne sie scheitert. Jede geht einzeln begruendet nach Backlog, mit
// `Herausgenommen: <Grund>` und je Commit `Herausgenommen-Patch: <patch-id>`; danach prueft die
// Schleife den Rest. Laesst sich eine Ursache keiner Karte zuordnen, endet der Lauf ohne
// Veroeffentlichung.

/** Der Worktree-Praefix fuer die Probe, ob der Rest ohne die herausgenommenen Karten zusammenpasst. */
export const RAUS_WORKTREE_PRAEFIX = "veroeffentlichungslauf-herausnehmen";

const KARTE_IN_TEXT = /^Issue #(\d+)$/;
const BETREFF_KARTE = /\(Issue #(\d+)\)/;

/** Ein Text ohne Geklammertes: Die Commits je Eintrag einer Zeile `Verursacher` stehen in Klammern. */
const ohneKlammern = (text) => String(text ?? "").replaceAll(/\([^()]*\)/g, "");

/**
 * Die Karten eines Verursacher-Texts (`Issue #3 (abc), Issue #5`): jede genannte, wenn jeder
 * Eintrag eine Karte ist, sonst `null` — ein Hinweis oder ein Commit ohne Karte ist ungeklaert.
 */
function kartenAusText(text) {
  const eintraege = ohneKlammern(text).split(",").map((e) => e.trim()).filter(Boolean);
  if (eintraege.length === 0) return null;
  const karten = eintraege.map((e) => KARTE_IN_TEXT.exec(e)?.[1] ?? null);
  return karten.includes(null) ? null : [...new Set(karten)];
}

/**
 * Die Karten der Befunde KRITISCH der Sicherheitspruefung zum Projekt (`KRITISCH: <Klasse> in <Datei>`;
 * die zum unveraenderten Kit stehen nie darunter, Issue #3658): je
 * Datei die Karten der Commits des geprueften Stands, die sie aendern. Bleibt eine Datei ohne
 * Karte, ist die Ursache ungeklaert (`null`).
 */
function kartenDerSicherheit(repoRoot, zustand, text) {
  if (!zustand.geprueft || !zustand.geprueftBasis) return null;
  const dateien = String(text ?? "").split(";").map((b) => /\sin\s(\S.*)$/.exec(b.trim())?.[1]?.trim()).filter(Boolean);
  if (dateien.length === 0) return null;
  const karten = new Set();
  for (const datei of dateien) {
    const res = git(repoRoot, "log", "--format=%s", `${zustand.geprueftBasis}..${zustand.geprueft}`, "--", datei);
    const gefunden = String(res.stdout ?? "").split("\n").map((s) => BETREFF_KARTE.exec(s)?.[1]).filter(Boolean);
    if (res.status !== 0 || gefunden.length === 0) return null;
    for (const k of gefunden) karten.add(k);
  }
  return [...karten];
}

/**
 * Die Verursacher-Karten eines Eintrags aus `nichtReparierbar`, sonst `null` (ungeklaert): beim
 * `Quality Gate` die Anlaesse aller Funde und Bedingungen (E6, E7) — ein `Anlass ungeklärt` macht
 * die Ursache ungeklaert —, sonst die Karte des Eintrags, sonst die Karten seines Texts, bei der
 * Sicherheitspruefung die Karten der Dateien ihrer Befunde.
 */
function verursacherVon(repoRoot, zustand, e) {
  const analyse = e.codeanalyse;
  if (analyse) {
    const anlaesse = [...liste(analyse.funde), ...liste(analyse.bedingungen)].map((x) => String(x?.anlass ?? ""));
    const karten = anlaesse.map((a) => KARTE_IN_TEXT.exec(a)?.[1] ?? null);
    return karten.length === 0 || karten.includes(null) ? null : [...new Set(karten)];
  }
  if (e.karte) return [karteNr(e.karte)];
  if (e.kritisch === "sicherheit") return kartenDerSicherheit(repoRoot, zustand, e.text);
  return kartenAusText(e.text);
}

/** Der Grund fuer `Herausgenommen:` an einer Verursacher-Karte. */
function verursacherGrund(e) {
  if (e.abbruch === "kritisch") return t("rausKritisch", { pruefung: t("pruefungSicherheit"), ursache: e.text ?? e.ursache });
  return t(e.abbruch === "hoechstzahl" ? "rausHoechstzahl" : "rausUnbewegt", { ursache: e.ursache, versuche: versucheText(e.versuche), n: Number(e.versuche) || 0 });
}

/**
 * Probiert in `pfad`, ob `commits` auf `basis` passen, zusammengesetzt wie der Stand des Laufs:
 * Rueckgabe wie `zusammensetzen`. Der Worktree steht danach wieder auf `basis`.
 */
function probe(kp, pfad, { repoRoot, basis, commits, korrekturen, melden }) {
  const konflikt = zusammensetzen(kp, pfad, { repoRoot, basis, commits, korrekturen, melden });
  gitOk(pfad, "reset", "-q", "--hard", basis);
  return konflikt;
}

/** Body und Labels der Karten `ids` vom Board, je Karte ein Abruf; ein Fehler des Boards wirft. */
async function kartenLesen(tracker, ids) {
  const karten = [];
  for (const id of ids) {
    const k = await tracker.getIssue(id);  // eslint-disable-line no-await-in-loop -- NOSONAR S9382: Board-Abrufe nacheinander, die API drosselt
    karten.push({ id, body: k?.body ?? "", labels: k?.labels ?? [] });
  }
  return karten;
}

/** Eine Kartenkennung ist eine Nummer; alles andere (etwa ein Pfad aus dem Frontmatter einer lokalen Karte) nicht (Issue #2947). */
const KARTEN_KENNUNG = /^\d+$/;

/**
 * Nimmt die Karten des Boards in Backlog, Ready, In progress und In review zu `karten` dazu (Plan #2858, E8):
 * Eine abhaengige Karte geht mit heraus, auch wenn sie nicht im Stand liegt. Ein Fehler des Boards wirft.
 * Eine Karte, deren Kennung keine Nummer ist, bleibt draussen: Sie wuerde sonst als Ziel von Kommentar
 * und Zug zum Schreibpfad (Issue #2947).
 */
async function boardKartenDazu(tracker, karten) {
  const bekannt = new Set(karten.map((k) => String(k.id)));
  for (const spalte of ["backlog", "ready", "in_progress", "in_review"]) {
    const liste = await tracker.listIssues(spalte);  // eslint-disable-line no-await-in-loop -- NOSONAR S9382: Board-Abrufe nacheinander, die API drosselt
    for (const k of liste ?? []) {
      if (!KARTEN_KENNUNG.test(String(k.id)) || bekannt.has(String(k.id))) continue;
      bekannt.add(String(k.id));
      karten.push({ id: String(k.id), body: k.body ?? "", labels: k.labels ?? [] });
    }
  }
}

/** Erweitert `raus` ueber Abhaengigkeiten und Reparaturkarten, bis nichts mehr dazukommt. */
function huelle(integ, raus, karten, hinzu) {
  let gewachsen = true;
  while (gewachsen) {
    gewachsen = false;
    for (const k of raus.keys()) {
      const neu = [
        ...integ.abhaengigeKarten(k, karten).map((d) => [d, t("rausAufbauend", { karte: k })]),
        ...integ.reparaturkartenVon(k, karten).map((r) => [r, t("rausReparatur", { karte: k })]),
      ];
      // Neu eingetragene Karten besucht derselbe Durchlauf noch: Die Iteration einer Map sieht sie.
      for (const [karte, grund] of neu) gewachsen = hinzu(karte, grund) || gewachsen;
    }
  }
}

/**
 * Bestimmt, was herausgeht (E7): ausgehend von `raus` (Karte -> Grund) die Huelle ueber
 * Abhaengigkeiten und Reparaturkarten, dann die Probe ohne ihre Commits; scheitert ein Cherry-Pick,
 * gilt dessen Karte als aufbauend, und es geht von vorn. Rueckgabe `{ raus, weg, kartenJe }` oder
 * `{ konflikt, hauptzweigBewegt }`, wenn ein Commit ohne Karte nicht passt.
 */
async function rausBestimmen({ kp, integ, repoRoot, config, zustand, raus, tracker, melden }) {
  const mainBranch = config?.mainBranch ?? "main";
  const basisRef = `origin/${mainBranch}`;
  const reparaturen = liste(zustand.reparaturCommits).filter((c) => kp.commitDa(repoRoot, c));
  const kandidaten = await ohneHerausgenommene(repoRoot, [...kp.zuUebernehmen(repoRoot, basisRef, zustand.auftrag.basis), ...reparaturen], zustand);
  const kartenJe = integ.kartenJeCommit(repoRoot, kandidaten);
  const karten = await kartenLesen(tracker, sortiert([...[...kartenJe.values()].flat(), ...liste(zustand.reparaturen), ...raus.keys()]));
  await boardKartenDazu(tracker, karten);
  const hinzu = (karte, grund) => {
    if (raus.has(karte)) return false;
    raus.set(karte, grund);
    return true;
  };
  const verursacher = [...raus.keys()];
  const basis = gitOk(repoRoot, "rev-parse", basisRef);
  worktreesAufraeumen(repoRoot, RAUS_WORKTREE_PRAEFIX);
  const pfad = worktreeAnlegen({ repoRoot, stempel: `${Date.now()}-${process.pid}`, praefix: RAUS_WORKTREE_PRAEFIX, ref: basis, spiegeln: false });
  try {
    for (;;) {
      huelle(integ, raus, karten, hinzu);
      const weg = kandidaten.filter((c) => (kartenJe.get(c) ?? []).some((k) => raus.has(k)));
      const konflikt = probe(kp, pfad, { repoRoot, basis, commits: kandidaten.filter((c) => !weg.includes(c)), korrekturen: reparaturen, melden });
      if (!konflikt) return { raus, weg, kartenJe };
      const betroffen = konflikt.commit ? (kartenJe.get(konflikt.commit) ?? []) : [];
      if (betroffen.length === 0) return standKonfliktVon(repoRoot, { zustand, basis, mainBranch, konflikt });
      const grund = t("rausKonflikt", { karten: kartenListe(verursacher), commit: String(konflikt.commit).slice(0, 12), dateien: konflikt.dateien.join(", ") });
      for (const k of betroffen) hinzu(k, grund);
    }
  } finally {
    worktreeEntfernen(pfad, repoRoot);
  }
}

/**
 * Der Kommentar an einer herausgenommenen Karte waehrend des Laufs (E7): `## Veröffentlichungslauf`,
 * fuer den PO der Grund und die Reparatur, in den Einzelheiten `Herausgenommen:`, je Commit
 * `Herausgenommen-Patch:` und die Lauf-ID — die Abschlussmeldung ersetzt ihn.
 */
export function herausnahmeText({ grund, patches }, zustand) {
  const sprache = prozessSprache();
  const z = [`${markerName("herausgenommen", sprache)} ${grund}`, ...liste(patches).map((p) => `${markerName("herausgenommenPatch", sprache)} ${p}`)];
  if (zustand.laufRechner) z.push(t("kRechner", { rechner: zustand.laufRechner }));
  z.push(`${markerName("laufId", sprache)} ${zustand.auftrag?.id ?? "?"}`);
  return meldungBauen({
    kopf: markerName("veroeffentlichungslauf", sprache),
    was: `${t("poDieseKarte")} ${t("poLaufGehtWeiter")}`,
    handlungen: [t("poDieseKarteReparieren")],
    einzelheiten: z.join("\n"),
    ziel: "board",
  });
}

/** Kommentiert und zieht jede herausgenommene Karte nach Backlog; ein Fehler je Karte wird gemeldet und haelt die anderen nicht auf. */
async function rausAmBoard(tracker, eintraege, zustand, melden) {
  for (const e of eintraege) {
    try {
      await laufKommentarSchreiben(tracker, e.karte, zustand.auftrag.id, herausnahmeText(e, zustand));  // eslint-disable-line no-await-in-loop -- NOSONAR S9382: Board-Schreibzugriffe nacheinander, die API drosselt
      await tracker.moveIssue(e.karte, "backlog");  // eslint-disable-line no-await-in-loop -- NOSONAR S9382: Board-Schreibzugriffe nacheinander, die API drosselt
    } catch (err) {
      melden(t("rausBoardGescheitert", { karte: e.karte, fehler: ersteZeile(err.message) }));
    }
  }
}

/**
 * Die Fundkarten der ersten Runde, deren Commit noch im Stand des Laufs liegt (Issue #3259): `Map`
 * Karte -> Commit, in der Reihenfolge der Behebung.
 */
function fundeImStand(zustand) {
  const imStand = new Set(liste(zustand.reparaturCommits));
  return new Map(liste(zustand.funde?.karten).filter((k) => k.stand === "behoben" && k.commit && imStand.has(k.commit)).map((k) => [karteNr(k.karte), k.commit]));
}

/**
 * Die Verursacher, wenn Fundcommits im Stand liegen (Issue #3259, Plan #3219 E14): Der Stand vor ihnen
 * war gruen, das unbewegte Rot kommt also aus ihnen. Nennt `karten` Fundkarten, sind es diese, sonst —
 * die urspruengliche Karte, eine andere oder keine — alle Fundkarten im Stand. Eine Karte, an der ein
 * Fund hing, geht nie wegen ihres Funds heraus: Ein Fund des Code-Reviews nimmt keine Karte heraus.
 */
function fundVerursacher(funde, karten) {
  const eigene = liste(karten).map(karteNr).filter((k) => funde.has(k));
  return eigene.length > 0 ? [...new Set(eigene)] : [...funde.keys()];
}

/**
 * Die Verursacher-Karten aller Eintraege mit ihrem Grund und die Reparaturkarten der Eintraege:
 * `{ raus }` (Karte -> Grund), oder `{ ohne }` mit dem ersten Eintrag, der keiner Karte zuzuordnen ist.
 */
function verursacherRaus(repoRoot, zustand, eintraege) {
  const raus = new Map();
  const zuerst = new Map();
  const funde = fundeImStand(zustand);
  for (const e of eintraege) {
    const fund = funde.size > 0 ? fundVerursacher(funde, verursacherVon(repoRoot, zustand, e)) : null;
    const karten = fund ?? verursacherVon(repoRoot, zustand, e);
    if (!karten) return { ohne: e };
    zuerst.set(e, karten[0]);
    const grund = fund ? t("rausFund", { grund: verursacherGrund(e) }) : verursacherGrund(e);
    for (const k of karten) if (!raus.has(k)) raus.set(k, grund);
  }
  for (const e of eintraege.filter((x) => x.reparaturkarte && !raus.has(karteNr(x.reparaturkarte)))) {
    raus.set(karteNr(e.reparaturkarte), t("rausReparatur", { karte: zuerst.get(e) }));
  }
  return { raus };
}

/**
 * Haelt das Herausnehmen im Zustand fest: die neuen Eintraege in `herausgenommen`, die Reparaturen
 * ohne die herausgenommenen Commits, die Ursachen als herausgenommen markiert — eine, die danach
 * wieder rot ist, zaehlt neu —, die Funde KRITISCH als eigene Ursache; weiter mit `pruefen`.
 */
function rausFesthalten(repoRoot, { zustand, eintraege, neu, weg }) {
  const unbewegt = new Set(eintraege.filter((e) => e.abbruch !== "kritisch").map((e) => e.ursache));
  const ursachen = [
    ...liste(zustand.ursachen).map((e) => (unbewegt.has(e.ursache) && !e.herausgenommen ? { ...e, herausgenommen: true } : e)),
    ...eintraege.filter((e) => e.abbruch === "kritisch").map((e) => ({ ursache: e.ursache, versuche: 0, abbruch: "kritisch", herausgenommen: true })),
  ];
  const ohne = new Set(weg);
  const aktuell = zustandLesen(repoRoot);
  zustandSchreiben(repoRoot, {
    ...aktuell, phase: "pruefen", herausgenommen: [...liste(zustand.herausgenommen), ...neu], nichtReparierbar: [], offeneUrsachen: [],
    reparaturCommits: liste(zustand.reparaturCommits).filter((c) => !ohne.has(c)), ursachen,
    ...(aktuell.funde ? { funde: fundeOhne(aktuell.funde, neu.map((e) => e.karte), ohne) } : {}),
  });
}

/**
 * Die Funde nach einer Herausnahme (Issue #3259): Jede behobene Fundkarte unter `karten` oder mit einem
 * Commit unter `ohne` ist wieder `offen` mit dem Ausgang `herausgenommen`; `kopf` ist der Commit der
 * zuletzt behobenen, die noch im Stand liegt, sonst `null`. Wiederholt aendert es nichts mehr.
 */
function fundeOhne(funde, karten, ohne) {
  const raus = new Set(karten.map(karteNr));
  const neu = liste(funde.karten).map((k) => (k.stand === "behoben" && (raus.has(karteNr(k.karte)) || ohne.has(k.commit)) ? { ...k, stand: "offen", ausgang: "herausgenommen" } : k));
  const kopf = neu.findLast((k) => k.stand === "behoben" && k.commit)?.commit ?? null;
  return { ...funde, karten: neu, kopf };
}

/** Eine Zeile ohne Zeilenumbruch und ohne den Trenner ` — `, den die Zeile der Sammelmeldung braucht. */
const meldeZeile = (wert) => String(wert ?? "").split(/\r?\n/).map((z) => z.trim()).filter(Boolean).join(" ").replaceAll(" — ", " - ");

/**
 * Schreibt einen Eintrag `{ regel, gegenstand, text, wert, grenze }` der Sammelmeldung dieses Laufs
 * (Issue #2943, Plan #2858, E19; Regel `R-collective-report`): Lauf ist die Auftrags-ID, die Ablage
 * liegt im Repo des Laufs, damit ein Neustart sie wiederfindet. Ein Fehlschlag wird gemeldet und
 * haelt den Lauf nicht auf.
 */
function laufEintrag(repoRoot, auftrag, eintrag, melden) {
  const sauber = { ...eintrag, gegenstand: meldeZeile(eintrag.gegenstand), text: meldeZeile(eintrag.text) };
  try {
    eintragen({ id: auftrag.id, root: repoRoot }, sauber);
  } catch (err) {
    melden(t("eintragGescheitert", { schluessel: eintragSchluessel(sauber), fehler: ersteZeile(err.message) }));
  }
}

/**
 * Die Phase `herausnehmen` (Issue #2706, Plan #2642, E4, E6, E7; Fachplan #2635, Kriterium 6): aus
 * `nichtReparierbar` die Verursacher bestimmen, mit aufbauenden Karten und Reparaturkarten aus dem
 * Stand nehmen, je Karte kommentieren und nach Backlog ziehen, die herausgenommenen Karten samt
 * Patch-Kennungen im Zustand festhalten. Rueckgabe `{ ergebnis }` mit `pruefen` (Phase `pruefen`:
 * die Schleife prueft den Rest), `beendet` (samt `ausgang`: `ohneKarte`, `konflikt` oder `abbruch`)
 * oder `kein-auftrag`.
 */
export async function herausnehmen({ repoRoot, config, melden = zeileAus, umgebung = {} }) {
  const auftrag = zustandLesen(repoRoot).auftrag;
  if (!auftrag?.id) return { ergebnis: "kein-auftrag" };
  const zurPruefung = () => {
    zustandSchreiben(repoRoot, { ...zustandLesen(repoRoot), phase: "pruefen" });
    return { ergebnis: "pruefen", zustand: zustandLesen(repoRoot) };
  };
  // Ohne Pro-Teil oder ohne Sperre prueft zuerst die Schleife, wie in der Phase reparieren.
  const kp = await import("./kartenpruefung.mjs").catch(() => null);
  if (!kp) return zurPruefung();
  const u = schleifenUmgebung(umgebung, { repoRoot, config, melden, kp });
  if (!kp.sperreFuerLauf(repoRoot, { id: auftrag.id, pid: u.pid, ...(u.lebt ? { lebt: u.lebt } : {}), jetzt: new Date(u.jetzt()) })) return zurPruefung();
  const { lage, abbruchDa, grenzenMelden, ende } = laufWache({ repoRoot, config, auftrag, melden, u, kp });
  lage.gesperrt = true;
  if (abbruchDa()) return ende("abbruch", t("grundAbbruch", { zeit: lage.abbruch }));
  grenzenMelden();
  const zustand = zustandLesen(repoRoot);
  const eintraege = liste(zustand.nichtReparierbar);
  if (eintraege.length === 0) return zurPruefung();

  const { raus, ohne } = verursacherRaus(repoRoot, zustand, eintraege);
  if (ohne) {
    const grund = t("grundOhneKarte", { ursache: ohne.ursache, text: ohne.text ?? t("keine") });
    laufEintrag(repoRoot, auftrag, { regel: "roter-stand", gegenstand: ohne.ursache, text: t("meldungOhneKarte", { grund }) }, melden);
    return ende("ohneKarte", grund);
  }
  const integ = await import("./integration.mjs");
  const tracker = await u.tracker(config);
  const bestimmt = await rausBestimmen({ kp, integ, repoRoot, config, zustand, raus, tracker, melden });
  if (bestimmt.konflikt) return ende("konflikt", bestimmt.konflikt, { hauptzweigBewegt: bestimmt.hauptzweigBewegt });

  const kennungen = integ.patchKennungen(repoRoot, bestimmt.weg);
  const neu = sortiert([...bestimmt.raus.keys()]).map((karte) => ({
    karte, grund: bestimmt.raus.get(karte),
    patches: [...new Set(bestimmt.weg.filter((c) => (bestimmt.kartenJe.get(c) ?? []).includes(karte)).map((c) => kennungen.get(c)).filter(Boolean))],
  }));
  // Erst merken, dann ans Board: Nur gemerkte Herausnahmen zaehlen beim naechsten Auftrag (Issue #2901).
  herausnahmenMerken(repoRoot, auftrag.id, neu);
  await rausAmBoard(tracker, neu, zustand, melden);
  for (const e of neu) {
    laufEintrag(repoRoot, auftrag, {
      regel: "roter-stand", gegenstand: t("meldungKarteGegenstand", { karte: e.karte }), text: t("meldungHerausgenommen", { karte: e.karte, grund: e.grund }),
    }, melden);
  }
  rausFesthalten(repoRoot, { zustand, eintraege, neu, weg: bestimmt.weg });
  melden(t("rausGemeldet", { karten: kartenListe(neu.map((e) => e.karte)) }));
  const wiederOffen = [...fundeImStand(zustand).keys()].filter((k) => bestimmt.raus.has(k));
  if (wiederOffen.length > 0) melden(t("fundeHerausgenommen", { karten: kartenListe(wiederOffen) }));
  return { ergebnis: "pruefen", zustand: zustandLesen(repoRoot) };
}

// --- Die Phase veroeffentlichen (Issue #2709, Plan #2642, A4, E14, E15; Fachplan #2635, Kriterien 1, 9 und 14) ---
//
// Ist der Stand gruen, veroeffentlicht der Lauf ueber `worktree.mjs publish-run` (Issue #2708): nur
// mit `gruen` von Sicherheitspruefung und Code-Review am Endstand, `entfallen` zaehlt nicht (E15),
// und nur als Fast-Forward auf `origin/<mainBranch>`. Ist der Hauptzweig inzwischen weitergegangen,
// prueft die Schleife den Stand auf ihm neu. Danach endet der Lauf: Auftragszweig loeschen, ID als
// beendet eintragen, Meldung an die Karten (`laufMelden` in `fortsetzen`).

/** Die Karten aus `(Issue #N)` im Betreff der Commits `von..bis`, sortiert; ohne lesbaren Bereich keine. */
function kartenImBereich(repoRoot, von, bis) {
  const res = git(repoRoot, "log", "--format=%s", `${von}..${bis}`);
  if (res.status !== 0) return [];
  return sortiert(String(res.stdout ?? "").split("\n").map((s) => BETREFF_KARTE.exec(s)?.[1]).filter(Boolean));
}

/** Die Commits `basis..ref` als `{ zeit, nachricht }` mit der Zeit des Committers. */
function commitsMitZeit(repoRoot, basis, ref) {
  const res = git(repoRoot, "log", "--format=%cI%x1f%s%x1e", `${basis}..${ref}`);
  if (res.status !== 0) return [];
  return String(res.stdout ?? "").split("\x1e").map((e) => e.trim()).filter(Boolean).map((e) => {
    const [zeit, nachricht] = e.split("\x1f");
    return { zeit, nachricht };
  });
}

/**
 * Was die Meldung ueber den Stand nennt, gelesen, solange `origin/<mainBranch>` den Stand noch nicht
 * traegt (E14; Fachplan #2635, Kriterium 14): `enthalten` sind die Karten des Auftrags ohne die
 * herausgenommenen, `spaeterFertig` die Karten, die auf dem Hauptzweig dieses Rechners oder einem
 * fremden Pruefzweig nach `Requested-At` fertig wurden und nicht im Auftrag stehen.
 */
async function standAngaben({ repoRoot, config, zustand, rechner }) {
  const basisRef = `origin/${config?.mainBranch ?? "main"}`;
  const raus = new Set(liste(zustand.herausgenommen).map((h) => karteNr(h.karte)));
  const imAuftrag = kartenImBereich(repoRoot, basisRef, zustand.auftrag.basis);
  const enthalten = imAuftrag.filter((k) => !raus.has(k));
  const kp = await import("./kartenpruefung.mjs").catch(() => null);
  const fremde = kp ? kp.fremdeZweige(repoRoot, config?.pushPruefung?.zweig, kp.eigenerPruefzweig(config, { rechner })) : [];
  const commits = [config?.mainBranch ?? "main", ...fremde].flatMap((ref) => commitsMitZeit(repoRoot, basisRef, ref));
  const spaeterFertig = spaeterFertigeKarten(commits, { seit: zustand.auftrag.zeit, enthalten: [...imAuftrag, ...liste(zustand.reparaturen)] });
  return { enthalten, spaeterFertig };
}

/**
 * Der Grund, wenn ein Urteil am Endstand nicht `gruen` ist (E15): der Satz von `publish-run`, bei
 * `entfallen` dazu die Strenge — nur der Mensch senkt sie, und sein Wort fehlt im Lauf.
 */
function urteilGrund(r, config) {
  const entfallen = [r.sicherheit, r.codeReview].filter((u) => u?.ergebnis === "entfallen");
  if (entfallen.length === 0) return r.grund;
  const strenge = entfallen.map((u) => u.strenge).find(Boolean) ?? strengeVorgaben(config ?? {}).strenge;
  return `${r.grund} ${t("grundStrenge", { strenge })}`;
}

// --- Das Code-Review am Endstand (Issue #2845, Plan #2837 E8, E10, E13; Fachplan #2834, Kriterien 2, 8, 10, 12) ---
//
// Die Pruefschleife prueft ohne Code-Review; es laeuft einmal je Anlauf in der Phase `veroeffentlichen`
// am Endstand, vor `publish-run`. Ein Anlauf ist der Versuch, genau den gruen geprueften Commit zu
// veroeffentlichen: Gleicher Commit heisst gleicher Anlauf, auch nach einem Neustart; ein neuer Stand,
// etwa nach Rot in `merge production`, ist ein neuer Anlauf ab dem dann aktuellen `origin/<mainBranch>`.
// Frist (`checkLimits.codeReviewMin`, Vorgabe 30 Minuten) und Kostenzaehler gelten ueber alle Versuche des Anlaufs; die Kosten zaehlen auch
// zu `kosten.usd` des Laufs. Der Zustand traegt `codeReview` mit dem Ergebnis des juengsten Versuchs,
// `anlauf` (`kennung`, `commit`, `beginn`, `kosten`, `versuche`) und `laeufe` (je Versuch ein Eintrag).

/**
 * Die Vorgabe der Frist des Code-Reviews je Anlauf (Issue #2955); gelesen wird sie mit
 * `codeReviewFristMs(config)` aus `checkLimits.codeReviewMin`.
 */
export const CODE_REVIEW_FRIST_MS = CODE_REVIEW_FRIST_VORGABE_MIN * 60_000;

/** Die Liste, in die `codeReviewPruefen` seinen Lauf schreibt; danach wandert er nach `codeReview.laeufe`. */
const CR_LAEUFE_ROH = "codeReviewLaeufe";

/** Die Ausfaelle des Pruefers, die kein weiterer Versuch behebt (Texte von kit/night/codereview.mjs). */
const PRUEFER_FEHLT = Object.freeze(["codeReviewOhneKommando", "codeReviewKeinPruefer", "codeReviewPrueferArt"]);

const RE_ZEICHEN = /[.*+?^${}()|[\]\\]/g;

/** Ob `grund` einer der Texte `schluessel` aus `texte` ist, in jeder Sprache, mit beliebigen Werten. */
function textGleich(texte, schluessel, grund) {
  return Object.values(texte ?? {}).some((sprache) => schluessel.some((s) => {
    const vorlage = sprache?.[s];
    if (typeof vorlage !== "string") return false;
    const muster = vorlage.split(/\{\w+\}/).map((teil) => teil.replaceAll(RE_ZEICHEN, String.raw`\$&`)).join(".*");
    return new RegExp(`^${muster}$`, "s").test(String(grund ?? ""));
  }));
}

/**
 * Ob ein Ausfall dauerhaft ist (E8): die Frist des Anlaufs aufgebraucht, der Kostendeckel
 * ueberschritten oder kein Pruefer, der den Code nicht selbst geschrieben hat. Rueckgabe der Grund
 * `frist`, `kosten` oder `pruefer`; ein vorübergehender Ausfall (kein Start, kein auswertbares
 * Ergebnis, Board, Kontingent) ist `null`.
 */
export function ausfallDauerhaft(r, { jetzt, fristEnde, texte }) {
  if (jetzt >= fristEnde) return "frist";
  const deckel = r?.kosten?.deckel;
  if (typeof deckel === "number" && Number(r.kosten.verbraucht) > deckel) return "kosten";
  return r?.grund === t("vPro") || textGleich(texte, PRUEFER_FEHLT, r?.grund) ? "pruefer" : null;
}

/** Die Funde KRITISCH eines Ergebnisses, die der Mensch nicht abgewiesen hat, als `Kennung (Fundstelle)`. */
function kritischeFunde(cr) {
  const abgewiesen = new Set(liste(cr?.abgewiesen));
  return liste(cr?.befunde).filter((b) => b?.schweregrad === "KRITISCH" && !abgewiesen.has(b.kennung))
    .map((b) => (b.fundstelle ? `${b.kennung} (${b.fundstelle})` : b.kennung));
}

/**
 * Der Anlauf zum Commit `commit` (E13): der gespeicherte, wenn er demselben Commit gilt, sonst ein neuer
 * mit Beginn jetzt, ohne Kosten und ohne Versuche.
 */
function anlaufZu(codeReview, commit, jetzt) {
  if (codeReview?.anlauf?.commit === commit) return { ...codeReview.anlauf };
  const beginn = new Date(jetzt).toISOString();
  return { kennung: `${beginn}-${String(commit).slice(0, 12)}`, commit, beginn, kosten: 0, versuche: 0 };
}

/**
 * Haelt `codeReview` im Zustand fest: das Ergebnis `ergebnis` (ohne den Zaehler `kosten`), den Anlauf
 * und die Laeufe — `bisher` und die, die `codeReviewPruefen` unter `CR_LAEUFE_ROH` abgelegt hat.
 * `zusatzUsd` zaehlt zu `kosten.usd` des Laufs.
 */
function codeReviewFesthalten(repoRoot, { ergebnis, anlauf, bisher, zusatzUsd = 0 }) {
  const { [CR_LAEUFE_ROH]: roh, ...z } = zustandLesen(repoRoot);
  const { kosten: _zaehler, ...felder } = ergebnis ?? {};
  const codeReview = { ...felder, anlauf, laeufe: [...liste(bisher), ...liste(roh)] };
  const usd = Math.round(((Number(z.kosten?.usd) || 0) + zusatzUsd) * 1e6) / 1e6;
  zustandSchreiben(repoRoot, { ...z, codeReview, kosten: { ...z.kosten, usd } });
  return codeReview;
}

/**
 * Das Code-Review am Endstand `zustand.geprueft` ab `origin/<mainBranch>` (Issue #2845, E8, E13):
 * Rueckgabe `null`, wenn `publish-run` folgen darf (`gruen`, oder `entfallen` — das weist `publish-run`
 * selbst ab, E15), sonst das Ende des Laufs. Rot endet mit den Funden; ein vorübergehender Ausfall
 * wird ohne Wartezeit wiederholt, solange Frist und Kostendeckel des Anlaufs reichen; ein dauerhafter
 * Ausfall endet sofort. Ein Ergebnis `gruen` desselben Anlaufs aus einem frueheren Aufruf gilt.
 */
async function codeReviewAmEndstand({ repoRoot, config, melden, u, kp, wache }) {
  const { lage, abbruchDa, grenzenMelden, ende } = wache;
  const commit = zustandLesen(repoRoot).geprueft;
  // Ein Lauf aus einem abgebrochenen Aufruf, der noch unter CR_LAEUFE_ROH liegt, wandert nach `laeufe`.
  const offen = zustandLesen(repoRoot);
  if (Array.isArray(offen[CR_LAEUFE_ROH])) {
    codeReviewFesthalten(repoRoot, { ergebnis: offen.codeReview ?? null, anlauf: offen.codeReview?.anlauf ?? null, bisher: offen.codeReview?.laeufe });
  }
  const gespeichert = zustandLesen(repoRoot).codeReview;
  if (gespeichert?.anlauf?.commit === commit && gespeichert.commit === commit && ["gruen", "entfallen"].includes(gespeichert.ergebnis)) return null;
  const basis = git(repoRoot, "rev-parse", "--verify", "-q", `origin/${config?.mainBranch ?? "main"}^{commit}`);
  if (basis.status !== 0) return ende("umgebung", t("basisFehlt", { haupt: config?.mainBranch ?? "main" }));
  const anlauf = anlaufZu(gespeichert, commit, u.jetzt());
  const versuch = { repoRoot, config, melden, u, kp, wache, stand: { commit, basis: basis.stdout.trim() }, anlauf, fristEnde: Date.parse(anlauf.beginn) + codeReviewFristMs(config) };
  for (;;) {
    if (abbruchDa()) return ende("abbruch", t("grundAbbruch", { zeit: lage.abbruch }));
    grenzenMelden();
    const r = await codeReviewVersuch(versuch);  // eslint-disable-line no-await-in-loop -- NOSONAR S9382: ein Versuch nach dem anderen
    if (r !== undefined) return r;
  }
}

/**
 * Ein Versuch des Code-Reviews im Anlauf `anlauf` (E8, E13): Rueckgabe `null` (gruen oder entfallen,
 * `publish-run` folgt), das Ende des Laufs (rot oder dauerhafter Ausfall) oder `undefined` fuer einen
 * vorübergehenden Ausfall, nach dem der naechste Versuch ohne Wartezeit folgt.
 */
async function codeReviewVersuch({ repoRoot, config, melden, u, kp, wache, stand, anlauf, fristEnde }) {
  anlauf.versuche += 1;
  // Der Anlauf steht vor dem Start im Zustand: Ein Neustart setzt ihn mit Frist und Kosten fort.
  const bisher = liste(zustandLesen(repoRoot).codeReview?.laeufe);
  zustandSchreiben(repoRoot, { ...zustandLesen(repoRoot), codeReview: { ...zustandLesen(repoRoot).codeReview, anlauf } });
  melden(t("crBeginnt", { commit: String(stand.commit).slice(0, 12), versuch: anlauf.versuche, anlauf: anlauf.kennung }));
  const crU = { ...u, issueReview: u.issueReview ?? kp.issueReviewStarten, sicherheitMaxZeichen: u.sicherheitMaxZeichen ?? kp.SICHERHEIT_MAX_ZEICHEN };
  const r = await wache.mitTakt(u.codeReview({
    repoRoot, config, stand, melden, u: crU,
    fristMs: fristEnde - u.jetzt(), kosten: { verbraucht: anlauf.kosten }, ablage: ZUSTAND_DATEI, laufFeld: CR_LAEUFE_ROH, laufZusatz: { anlauf: anlauf.kennung },
  }));
  const verbraucht = Number(r?.kosten?.verbraucht);
  const neu = Number.isFinite(verbraucht) ? Math.max(0, verbraucht - anlauf.kosten) : 0;
  anlauf.kosten = Math.round((anlauf.kosten + neu) * 1e6) / 1e6;
  codeReviewFesthalten(repoRoot, { ergebnis: r, anlauf, bisher, zusatzUsd: neu });
  // Was das Code-Review nicht anhaelt, geht in die Sammelmeldung (Issue #2943, Plan #2858, E10).
  if (r?.ergebnis === "gruen") for (const eintrag of liste(r.gemeldet)) laufEintrag(repoRoot, zustandLesen(repoRoot).auftrag, eintrag, melden);
  if (r?.ergebnis === "gruen" || r?.ergebnis === "entfallen") return null;
  if (r?.ergebnis === "rot") return wache.ende("codeReview", t("grundCodeReviewRot", { funde: kritischeFunde(r).join("; ") || "?" }));
  const dauerhaft = ausfallDauerhaft(r, { jetzt: u.jetzt(), fristEnde, texte: kp.TEXTE });
  if (dauerhaft) return wache.ende("codeReview", t(`grundCodeReviewAusfall_${dauerhaft}`, { grund: r?.grund ?? "?" }));
  melden(t("crWiederholen", { grund: r?.grund ?? "?" }));
  return undefined;
}

// --- Die bestaetigten Funde der ersten Runde (Issue #3258, Plan #3219 E9, E13; Regel `R-publish-run-findings`) ---
//
// Nach dem ersten Code-Review am Endstand setzt der Lauf die Karten der bestaetigten Funde (`messung.offen`
// des Code-Reviews, Issue #3257) nacheinander im eigenen Worktree um wie eine Reparaturkarte
// (`--repair <N>`), ohne sie nach Ready zu ziehen, und kehrt mit ihren Commits als Reparaturcommits in
// die Phase `pruefen` zurueck. Das Code-Review des naechsten Anlaufs ist die zweite Runde: Ihre
// bestaetigten Funde bleiben Karten im Backlog, und der Lauf veroeffentlicht. Der Zustand `funde`
// traegt `{ runde, anlauf, kopf, karten: [{ kennung, karte, stand: offen|behoben, versucht?, commit?,
// ausgang? }], spaeter: [karte], messungen: [{ anlauf, …messung }] }`: die Runde zum Anlauf des
// Code-Reviews, damit ein Fortsetzen sie nicht neu zaehlt, den juengsten Commit einer Fundkarte im
// Stand, die bestaetigten, aber offenen Karten spaeterer Runden und je Runde die Messung des
// Code-Reviews fuer die Abschlussmeldung (Issue #3260). `ausgang` sagt nach dem Versuch, wie es ausging (Issue #3259): `behoben`,
// `ohneCommit` (offen, die Sitzung schrieb nichts fest) oder `herausgenommen` (offen, die Pruefung
// blieb durch ihren Commit rot, und die Phase `herausnehmen` nahm nur ihn aus dem Stand).

/** Der Worktree-Praefix fuer die Umsetzung der Fundkarten. */
export const FUNDE_WORKTREE_PRAEFIX = "veroeffentlichungslauf-funde";

/** Eine Kennung der Art `sicherheit`: Solche Funde behebt der Lauf nie, auch nicht als bestaetigte (E9). */
const SICHERHEIT_KENNUNG = /^`?sicherheit`?\s+in\s/i;

/**
 * Die bestaetigten Funde eines Code-Reviews mit Karte (`messung.offen`, Issue #3257), je Karte einer,
 * ohne die der Art Sicherheit: `[{ kennung, karte }]`. Durchgefallene, ungeklaerte und ungemessene
 * Funde stehen dort nicht.
 */
function bestaetigteFunde(codeReview) {
  const gesehen = new Set();
  return liste(codeReview?.messung?.offen)
    .filter((f) => f?.karte != null && !SICHERHEIT_KENNUNG.test(String(f.kennung ?? "")))
    .map((f) => ({ kennung: String(f.kennung ?? "?"), karte: karteNr(f.karte) }))
    .filter((f) => !gesehen.has(f.karte) && gesehen.add(f.karte));
}

/**
 * Die Runde der Funde zum Code-Review im Zustand: ohne `funde.runde` die erste mit den bestaetigten
 * Funden als offenen Karten; zum selben Anlauf die gespeicherte (ein Fortsetzen zaehlt nicht neu); zu
 * einem neuen Anlauf die naechste, deren bestaetigte Funde unter `spaeter` kommen. Rueckgabe `{ funde, neu, erneut }`
 * mit `neu` den bestaetigten Karten einer spaeteren Runde, die dieser Aufruf erstmals sieht, und `erneut`
 * denen darunter, die eine fruehere Runde behoben hatte: Ihre Behebung ist aufgehoben, sie sind wieder
 * `offen` mit dem Ausgang `erneutBestaetigt` (Issue #3282).
 */
function fundeRunde(zustand) {
  const cr = zustand.codeReview;
  const anlauf = cr?.anlauf?.kennung ?? null;
  const funde = zustand.funde ?? {};
  // Die Messung der Runde bleibt fuer die Abschlussmeldung stehen, auch wenn ein spaeterer Anlauf `codeReview` ersetzt (Issue #3260).
  const messungen = [...liste(funde.messungen), ...(cr?.messung ? [{ anlauf, ...cr.messung }] : [])];
  if (!funde.runde) return { funde: { runde: 1, anlauf, kopf: null, karten: bestaetigteFunde(cr).map((f) => ({ ...f, stand: "offen" })), spaeter: [], messungen }, neu: [], erneut: [] };
  if (funde.anlauf === anlauf) return { funde, neu: [], erneut: [] };
  const neu = bestaetigteFunde(cr).map((f) => f.karte);
  const wieder = new Set(neu);
  const istErneut = (k) => k?.stand === "behoben" && wieder.has(karteNr(k.karte));
  const erneut = liste(funde.karten).filter(istErneut).map((k) => karteNr(k.karte));
  const karten = liste(funde.karten).map((k) => (istErneut(k) ? { ...k, stand: "offen", ausgang: "erneutBestaetigt" } : k));
  const kopf = karten.findLast((k) => k.stand === "behoben" && k.commit)?.commit ?? null;
  return {
    funde: { ...funde, runde: (Number(funde.runde) || 1) + 1, anlauf, kopf, karten, spaeter: sortiert([...liste(funde.spaeter), ...neu]), messungen },
    neu,
    erneut,
  };
}

/** Das Code-Review am Endstand und danach der Schritt fuer die bestaetigten Funde: das erste Ende oder `null`. */
async function codeReviewUndFunde(a) {
  return (await codeReviewAmEndstand(a)) ?? fundeBeheben(a);
}

/**
 * Der Schritt fuer die bestaetigten Funde nach dem Code-Review am Endstand (Issue #3258): In der ersten
 * Runde setzt er jede noch nicht versuchte Fundkarte im Worktree um, auf dem Commit der zuletzt
 * behobenen oder dem geprueften Stand, und kehrt in die Phase `pruefen` zurueck, sobald eine Karte der
 * Runde behoben ist. Rueckgabe `null`, wenn `publish-run` folgt (spaetere Runde, keine bestaetigten
 * Funde, keine Behebung mit Commit), `{ ergebnis: "pruefen" }` oder das Ende des Laufs an einem Abbruch.
 */
async function fundeBeheben({ repoRoot, config, melden, u, kp, wache }) {
  const { funde, neu, erneut } = fundeRunde(zustandLesen(repoRoot));
  zustandSchreiben(repoRoot, { ...zustandLesen(repoRoot), funde });
  if (funde.runde > 1) {
    if (neu.length > 0) melden(t("fundeSpaeter", { runde: funde.runde, karten: kartenListe(neu) }));
    if (erneut.length > 0) await erneutInsBacklog({ config, melden, u, runde: funde.runde, karten: erneut });
    return null;
  }
  const offen = funde.karten.filter((k) => k.stand !== "behoben" && !k.versucht);
  if (offen.length > 0) {
    const ende = await fundkartenUmsetzen({ repoRoot, config, melden, u, kp, wache, offen: offen.map((k) => k.karte) });
    if (ende) return ende;
  }
  const behoben = zustandLesen(repoRoot).funde.karten.filter((k) => k.stand === "behoben");
  if (behoben.length === 0) return null;
  zustandSchreiben(repoRoot, { ...zustandLesen(repoRoot), phase: "pruefen" });
  melden(t("fundeNeuPruefen", { karten: kartenListe(behoben.map((k) => k.karte)) }));
  return { ergebnis: "pruefen", zustand: zustandLesen(repoRoot) };
}

/**
 * Die erneut bestaetigten Fundkarten einer spaeteren Runde (Issue #3282): Ihre Behebung hat den Fund
 * nicht beseitigt, sie gehen aus In review zurueck ins Backlog. Ein Fehler des Boards wird gemeldet und
 * haelt nicht auf.
 */
async function erneutInsBacklog({ config, melden, u, runde, karten }) {
  melden(t("fundeErneut", { runde, karten: kartenListe(karten) }));
  for (const karte of karten) {
    try {
      await (await u.tracker(config)).moveIssue(karte, "backlog");  // eslint-disable-line no-await-in-loop -- NOSONAR S9382: Board-Schreibzugriffe nacheinander, die API drosselt
    } catch (err) {
      melden(t("fundeBacklogGescheitert", { karte: `#${karte}`, fehler: ersteZeile(err.message) }));
    }
  }
}

/**
 * Setzt die Fundkarten `offen` nacheinander in einem Worktree um (wie `einVersuch` den Reparaturlauf
 * `--repair <N>`, Issue #2705), ohne Nachpruefung dazwischen und ohne Zug nach Ready. Nach jeder Karte
 * steht ihr Ausgang im Zustand: mit Commit `behoben` samt Commit, Reparaturcommit des Laufs und Zug nach
 * In review; ohne Commit bleibt sie `offen` und im Backlog. Rueckgabe das Ende des Laufs an einem
 * Abbruch, sonst `null`.
 */
async function fundkartenUmsetzen({ repoRoot, config, melden, u, kp, wache, offen }) {
  const { lage, abbruchDa, ende, mitTakt } = wache;
  const umsetzen = u.pruefUmgebung?.umsetzen ?? kp.reparaturLaufen;
  const start = zustandLesen(repoRoot).funde.kopf ?? zustandLesen(repoRoot).geprueft;
  melden(t("fundeBeginnt", { karten: kartenListe(offen), commit: String(start).slice(0, 12) }));
  worktreesAufraeumen(repoRoot, FUNDE_WORKTREE_PRAEFIX);
  const pfad = worktreeAnlegen({ repoRoot, stempel: `${u.jetzt()}-${u.pid}`, praefix: FUNDE_WORKTREE_PRAEFIX, ref: start, spiegeln: true });
  try {
    for (const karte of offen) {
      if (abbruchDa()) return ende("abbruch", t("grundAbbruch", { zeit: lage.abbruch }));
      const commit = await mitTakt(fundkarteUmsetzen({ repoRoot, config, melden, kp, pfad, karte, umsetzen }));  // eslint-disable-line no-await-in-loop -- NOSONAR S9382: eine Fundkarte nach der anderen im selben Worktree
      await fundAusgangFesthalten({ repoRoot, config, melden, u, karte, commit });  // eslint-disable-line no-await-in-loop -- NOSONAR S9382: der Ausgang steht vor der naechsten Karte im Zustand
    }
  } finally {
    worktreeEntfernen(pfad, repoRoot);
  }
  return null;
}

/**
 * Eine Fundkarte im Worktree `pfad`: der Reparaturlauf `--repair <karte>` mit dem Modell des Laufs.
 * Rueckgabe der neue Commit (der Kopf des Worktrees steht danach auf ihm) oder `null`, wenn der Lauf
 * nichts festgeschrieben hat, scheiterte oder sein gemeldeter Commit nicht zu finden ist. Die Kosten
 * zaehlen zum Lauf.
 */
async function fundkarteUmsetzen({ repoRoot, config, melden, kp, pfad, karte, umsetzen }) {
  const vorher = gitOk(pfad, "rev-parse", "HEAD");
  let ergebnis;
  try {
    ergebnis = await umsetzen({ repoRoot, pfad, karte, restMin: REPARATUR_FRIST_MIN, melden, modell: laufModellName(config) });
  } catch (err) {
    melden(t("fundeFehler", { karte: `#${karte}`, fehler: ersteZeile(err.message) }));
    return null;
  } finally {
    laeuftZuruecksetzen(kp, repoRoot, karte);
  }
  const usd = Number(ergebnis?.kennzahlen?.kostenUsd);
  if (Number.isFinite(usd) && usd > 0) {
    const z = zustandLesen(repoRoot);
    zustandSchreiben(repoRoot, { ...z, kosten: { ...z.kosten, usd: Math.round(((Number(z.kosten?.usd) || 0) + usd) * 1e6) / 1e6 } });
  }
  const neu = kp.reparaturCommit(pfad, vorher, ergebnis?.commit ?? null);
  if (neu === null || neu === vorher) return null;
  if (neu !== gitOk(pfad, "rev-parse", "HEAD")) gitOk(pfad, "checkout", "-q", "--detach", neu);
  return neu;
}

/** Nimmt die Markierung des laufenden Reparaturlaufs fuer `karte` aus der Statusdatei der Pruefung je Karte. */
function laeuftZuruecksetzen(kp, repoRoot, karte) {
  try {
    const status = kp.statusLesen(repoRoot);
    if (String(status?.kreislauf?.laeuft?.karte ?? "") !== String(karte)) return;
    kp.statusSchreiben(repoRoot, { ...status, kreislauf: { ...status.kreislauf, laeuft: null } });
  } catch {
    // Eine unlesbare Statusdatei traegt keine Markierung, die stehen bliebe.
  }
}

/**
 * Haelt den Ausgang einer Fundkarte im Zustand fest: mit `commit` `behoben`, der Commit als
 * Reparaturcommit des Laufs und als `funde.kopf`, die Karte nach In review (ein Fehler des Boards wird
 * gemeldet und haelt nicht auf); ohne `versucht` und `offen` mit dem Ausgang `ohneCommit`, die Karte
 * bleibt, wo sie ist (Issue #3259).
 */
async function fundAusgangFesthalten({ repoRoot, config, melden, u, karte, commit }) {
  const z = zustandLesen(repoRoot);
  const ausgang = commit ? "behoben" : "ohneCommit";
  const karten = z.funde.karten.map((k) => (k.karte === karte ? { ...k, versucht: true, stand: commit ? "behoben" : "offen", ausgang, ...(commit ? { commit } : {}) } : k));
  if (!commit) {
    zustandSchreiben(repoRoot, { ...z, funde: { ...z.funde, karten } });
    melden(t("fundeOhneCommit", { karte: `#${karte}` }));
    return;
  }
  zustandSchreiben(repoRoot, { ...z, funde: { ...z.funde, karten, kopf: commit }, reparaturCommits: [...liste(z.reparaturCommits), commit] });
  melden(t("fundeBehoben", { karte: `#${karte}`, commit: commit.slice(0, 12) }));
  try {
    await (await u.tracker(config)).moveIssue(karte, "in_review");
  } catch (err) {
    melden(t("fundeZugGescheitert", { karte: `#${karte}`, fehler: ersteZeile(err.message) }));
  }
}

/**
 * Die Phase `veroeffentlichen` (Issue #2709): haelt `enthalten` und `spaeterFertig` fest, ruft
 * `publish-run` und beendet den Lauf, mit `merge production` weiter mit `auslieferung` (Phase
 * `auslieferung`, Issue #2710). Rueckgabe `{ ergebnis }` mit `beendet` (samt `ausgang`:
 * `veroeffentlicht`, `urteil` fuer ein Urteil am Endstand, das nicht `gruen` ist, `umgebung` fuer
 * einen abgewiesenen Push, `abbruch`), `pruefen` (Phase `pruefen`: der Hauptzweig ist weitergegangen,
 * der Stand ist nicht mehr gruen, oder bestaetigte Funde der ersten Runde sind behoben, Issue #3258)
 * oder `kein-auftrag`.
 */
export async function veroeffentlichen({ repoRoot, config, melden = zeileAus, rechner = RECHNER, umgebung = {} }) {
  const zustand = zustandLesen(repoRoot);
  const auftrag = zustand.auftrag;
  if (!auftrag?.id) return { ergebnis: "kein-auftrag" };
  const schreiben = (felder) => zustandSchreiben(repoRoot, { ...zustandLesen(repoRoot), ...felder });
  const zurPruefung = () => {
    schreiben({ phase: "pruefen" });
    return { ergebnis: "pruefen", zustand: zustandLesen(repoRoot) };
  };
  // Ohne Pro-Teil, ohne Sperre oder ohne gruenen Stand prueft zuerst die Schleife, wie in den Phasen davor.
  const kp = await import("./kartenpruefung.mjs").catch(() => null);
  if (!kp) return zurPruefung();
  const u = schleifenUmgebung(umgebung, { repoRoot, config, melden, kp });
  if (!kp.sperreFuerLauf(repoRoot, { id: auftrag.id, pid: u.pid, ...(u.lebt ? { lebt: u.lebt } : {}), jetzt: new Date(u.jetzt()) })) return zurPruefung();
  const wache = laufWache({ repoRoot, config, auftrag, melden, u, kp });
  const { lage, abbruchDa, ende } = wache;
  lage.gesperrt = true;
  if (abbruchDa()) return ende("abbruch", t("grundAbbruch", { zeit: lage.abbruch }));
  if (zustand.phase !== "gruen" || !zustand.geprueft) return zurPruefung();
  // Endzeit und Kostendeckel halten einen gruen geprueften Stand nicht auf; das Code-Review traegt sie ein.
  // Gelesen nur vor dem ersten Veroeffentlichen; danach traegt origin/<mainBranch> die Karten schon (Issue #2710).
  if (!zustand.veroeffentlicht) schreiben(await standAngaben({ repoRoot, config, zustand, rechner }));
  // Das Code-Review laeuft einmal je Anlauf am Endstand, unmittelbar vor `publish-run` (Issue #2845, Plan #2837 E8);
  // die bestaetigten Funde seiner ersten Runde behebt der Lauf danach selbst und prueft neu (Issue #3258, Plan #3219 E13).
  const vorher = await codeReviewUndFunde({ repoRoot, config, melden, u, kp, wache });
  if (vorher) return vorher;
  melden(t("veroeffentlichenBeginnt", { commit: String(zustand.geprueft).slice(0, 12) }));
  const r = await u.veroeffentlichen({ id: auftrag.id, teil: kp });
  for (const hinweis of liste(r.hinweise)) melden(hinweis);
  if (r.ergebnis === "veroeffentlicht") {
    schreiben({ veroeffentlicht: r.commit });
    if (!auftrag.mergeProduction) return ende("veroeffentlicht", null);
    // Mit dem Zusatz folgt die Pruefung vor der Auslieferung (Issue #2710, Kriterium 8).
    schreiben({ phase: "auslieferung", zaehler: {} });
    return { ergebnis: "auslieferung", zustand: zustandLesen(repoRoot) };
  }
  // Ohne Urteil am Endstand ist der Stand selbst nicht mehr gruen (Phase, Commit): neu pruefen.
  if (r.ergebnis === "kein-fast-forward" || (r.ergebnis === "nicht-gruen" && !r.codeReview)) {
    melden(t("veroeffentlichenNeuPruefen", { grund: r.grund }));
    return zurPruefung();
  }
  if (r.ergebnis === "nicht-gruen") return ende("urteil", urteilGrund(r, config));
  return ende("umgebung", r.grund);
}

/**
 * Die Meldung am Ende des Laufs (E14; Fachplan #2635, Kriterium 9): an allen enthaltenen und
 * herausgenommenen Karten, auch ohne Veroeffentlichung. Fehlen `enthalten` und `spaeterFertig` (ein
 * Ende vor der Phase veroeffentlichen), werden sie jetzt gelesen. Ein Fehler des Boards haelt das
 * Ende nicht auf; er wird gemeldet.
 */
async function laufMelden({ repoRoot, config, melden, rechner, umgebung }) {
  try {
    const zustand = zustandLesen(repoRoot);
    if (!zustand.auftrag?.id) return;
    if (!Array.isArray(zustand.enthalten) && zustand.auftrag.basis) {
      zustandSchreiben(repoRoot, { ...zustand, ...(await standAngaben({ repoRoot, config, zustand, rechner })) });
    }
    const tracker = await trackerDesLaufs(umgebung, config);
    const { geschrieben, gescheitert } = await meldungSchreiben(tracker, zustandLesen(repoRoot), { haupt: config?.mainBranch ?? "main", repoRoot });
    melden(t("meldungGeschrieben", { karten: kartenListe(Object.keys(geschrieben)) }));
    for (const { karte, fehler } of gescheitert) melden(t("meldungGescheitert", { karte: `#${karte}`, fehler }));
  } catch (err) {
    melden(t("meldungNichtGeschrieben", { fehler: ersteZeile(err.message) }));
  }
}

/** Der Tracker des Laufs: aus der Umgebung, sonst der des Projekts. */
const trackerDesLaufs = async (umgebung, config) => (umgebung.tracker ?? (async (cfg) => (await import("../board/adapter.mjs")).resolveTracker(cfg)))(config);

/**
 * Schreibt am Ende des Laufs seine Sammelmeldung (Issue #2943, Plan #2858, E19; Fachplan #2855,
 * Kriterium 9): hoechstens eine Karte mit den neuen Eintraegen unter der Auftrags-ID, ohne neuen
 * Eintrag keine. Ein Fehlschlag wird gemeldet und haelt das Ende nicht auf.
 */
async function sammelmeldungLauf({ repoRoot, config, melden, umgebung }) {
  try {
    const auftrag = zustandLesen(repoRoot).auftrag;
    if (!auftrag?.id) return;
    const r = await sammelmeldungSchreiben({ id: auftrag.id, root: repoRoot }, await trackerDesLaufs(umgebung, config));
    if (r.karte) melden(t("sammelmeldungGeschrieben", { karte: r.karte, n: r.neu.length }));
  } catch (err) {
    melden(t("sammelmeldungGescheitert", { fehler: ersteZeile(err.message) }));
  }
}

// --- Die Phase auslieferung (Issue #2710, Plan #2642, A4, E12; Fachplan #2635, Kriterium 8) ---
//
// Mit `Merge-Production: yes` folgt dem Veroeffentlichen die Pruefung vor der Auslieferung: eine
// Sitzung `/merge-production` mit gesetztem `KIT_PUBLISH_RUN`, ohne getippte Phrase und ohne
// Rueckfragen (Skill, Abschnitt „Im Veroeffentlichungslauf“). Ihr Ergebnis steht in
// `.claude/publish-run-merge.json`: `pull-request` beendet den Lauf mit der Adresse, `rot` geht mit
// den Ursachen in die Phase `reparieren` und danach ueber `veroeffentlichen` hierher zurueck, ohne
// Herausnehmen; eine Sitzung ohne lesbares Ergebnis oder mit `fehler` ist eine Stoerung. Den Pull
// Request fuehrt der Lauf nie zusammen.

/** So lange darf die Sitzung `/merge-production` laufen; der Lauf beendet sie danach. */
export const AUSLIEFERUNG_FRIST_MIN = 120;

/** So viel Ausgabe der Sitzung behaelt der Lauf, um ihre Kosten zu lesen; die Zeile `result` steht am Ende. */
const AUSGABE_REST = 2 * 1024 * 1024;

/** Die Ergebnisse, die die Sitzung in die Datei schreibt. */
const AUSLIEFERUNG_ERGEBNISSE = Object.freeze(["pull-request", "rot", "fehler"]);

/** Die Nachfrist zwischen SIGTERM und SIGKILL an die Prozessgruppe der Sitzung (wie `runProcess` in session.mjs). */
export const AUSLIEFERUNG_NACHFRIST_MS = 5000;

/**
 * Beendet die Sitzung `kind` samt allem, was sie gestartet hat (Issue #2830): SIGTERM an ihre
 * Prozessgruppe, nach `nachfristMs` SIGKILL an dieselbe Gruppe — ein Signal an die PID erreichte nur
 * den unmittelbaren Prozess, und ein Enkel, der SIGTERM ignoriert, arbeitete nach Frist oder Abbruch
 * weiter. Das harte Nachsetzen geschieht auch dann, wenn der unmittelbare Prozess schon geendet hat.
 * Eine Gruppe, die es nicht mehr gibt, ist kein Fehler; ohne Kind geschieht nichts.
 */
export function auslieferungSitzungBeenden(kind, { nachfristMs = AUSLIEFERUNG_NACHFRIST_MS, killen = (pid, signal) => process.kill(pid, signal) } = {}) {
  if (!kind?.pid) return;
  const signal = (art) => {
    const aufruf = baumBeendenAufruf(kind.pid, art);
    try {
      killen(aufruf.pid, aufruf.signal);
    } catch {
      // Prozessgruppe bereits beendet
    }
  };
  signal("SIGTERM");
  setTimeout(() => signal("SIGKILL"), nachfristMs);
}

/**
 * Startet die Sitzung `/merge-production` im Lauf `id` in der Hauptkopie: `claude -p` wie im Runner,
 * ersetzbar ueber `NIGHT_CLAUDE_CMD` (eine Zeile fuer die Shell, Tests), mit `KIT_PUBLISH_RUN=<id>`,
 * `KIT_AGENT_MODEL=<modell>` und `NIGHT_PROMPT`. Die Sitzung bekommt eine eigene Prozessgruppe;
 * `aufStart` bekommt den Kindprozess, damit ein Abbruch ihn mit `auslieferungSitzungBeenden` samt
 * seinen Kindern beenden kann; nach `fristMin` Minuten endet die Gruppe auf demselben Weg von selbst.
 * Rueckgabe `{ status, kostenUsd, ausgabe }`.
 */
export function auslieferungSitzungStarten({
  repoRoot, id, modell, env = process.env, fristMin = AUSLIEFERUNG_FRIST_MIN, nachfristMs = AUSLIEFERUNG_NACHFRIST_MS, aufStart = () => {},
}) {
  const prompt = "/merge-production";
  const { cmd, cmdArgs } = env.NIGHT_CLAUDE_CMD
    ? { cmd: "sh", cmdArgs: ["-c", env.NIGHT_CLAUDE_CMD] }
    : sessionStart({ prompt, modell, args: { verbose: true }, opts: {} });
  return new Promise((fertig) => {
    let ausgabe = "";
    let gemeldet = false;
    // detached: true gibt der Sitzung eine eigene Prozessgruppe, die Frist und Abbruch ganz beenden.
    const kind = spawn(cmd, cmdArgs, {
      cwd: repoRoot, detached: true, stdio: ["ignore", "pipe", "pipe"], env: { ...env, KIT_PUBLISH_RUN: String(id), KIT_AGENT_MODEL: String(modell), NIGHT_PROMPT: prompt },
    });
    const uhr = setTimeout(() => auslieferungSitzungBeenden(kind, { nachfristMs }), fristMin * 60_000);
    const ende = (status, zusatz = "") => {
      if (gemeldet) return;
      gemeldet = true;
      clearTimeout(uhr);
      ausgabe += zusatz;
      fertig({ status, kostenUsd: Number(leseKennzahlen(ausgabe)?.kostenUsd) || 0, ausgabe });
    };
    const sammeln = (teil) => {
      ausgabe += teil;
      if (ausgabe.length > 2 * AUSGABE_REST) ausgabe = ausgabe.slice(-AUSGABE_REST);
    };
    kind.stdout.setEncoding("utf-8").on("data", sammeln);
    kind.stderr.setEncoding("utf-8").on("data", sammeln);
    kind.on("error", (err) => ende(null, `\n${err.message}`));
    kind.on("close", (status) => ende(status));
    aufStart(kind);
  });
}

/** Das Ergebnis der Sitzung aus `datei`, nur fuer den Lauf `id` und mit bekanntem `ergebnis`; sonst `null`. */
function auslieferungsErgebnis(datei, id) {
  try {
    const daten = JSON.parse(readFileSync(datei, "utf-8"));
    if (daten && typeof daten === "object" && String(daten.lauf) === String(id) && AUSLIEFERUNG_ERGEBNISSE.includes(daten.ergebnis)) return daten;
  } catch {
    // keine oder keine lesbare Datei: kein Ergebnis
  }
  return null;
}

/** Die offenen Funde als Text: je Ursache ihr Schluessel und ihr Fund. */
const fundeText = (offene) => offene.map((o) => (o.text ? `${o.ursache} (${o.text})` : o.ursache)).join("; ");

/**
 * Die Eintraege aus `zustand.ursachen`, an denen eine Ursache der Auslieferung wieder rot ist: Ein
 * behobener Eintrag zaehlt weiter, mit dem Fingerabdruck vor seiner letzten Reparatur als Vergleich —
 * sonst saehe die unbewegte Ursache nach jedem Veroeffentlichen neu aus (E12, nach den Regeln aus E6).
 */
function ursachenWiederOffen(eintraege, offene) {
  const schluessel = new Set(offene.map((o) => o.ursache));
  return liste(eintraege).map((e) => (e.abbruch === "behoben" && !e.herausgenommen && schluessel.has(e.ursache) && e.fingerabdruck
    ? { ...e, abbruch: null, nachVersuch: e.fingerabdruck }
    : e));
}

/**
 * Die Phase `auslieferung` (Issue #2710): je Runde Abbruch und Grenzen pruefen, die Sitzung
 * `/merge-production` starten und ihr Ergebnis lesen. Rueckgabe `{ ergebnis }` mit `beendet` (samt
 * `ausgang`: `veroeffentlicht` mit Pull Request, sonst `ohnePullRequest`), `reparieren` (Phase
 * `reparieren` mit den Ursachen der Pruefung vor der Auslieferung), `pruefen` (der Stand ist nicht
 * veroeffentlicht) oder `kein-auftrag`.
 */
export async function ausliefern({ repoRoot, config, melden = zeileAus, umgebung = {} }) {
  const zustand = zustandLesen(repoRoot);
  const auftrag = zustand.auftrag;
  if (!auftrag?.id) return { ergebnis: "kein-auftrag" };
  const schreiben = (felder) => zustandSchreiben(repoRoot, { ...zustandLesen(repoRoot), ...felder });
  const zurPruefung = () => {
    schreiben({ phase: "pruefen" });
    return { ergebnis: "pruefen", zustand: zustandLesen(repoRoot) };
  };
  // Ohne Pro-Teil oder ohne veroeffentlichten Stand prueft zuerst die Schleife, wie in den Phasen davor.
  const kp = await import("./kartenpruefung.mjs").catch(() => null);
  if (!kp || !zustand.veroeffentlicht) return zurPruefung();
  const laufend = { kind: null };
  const basis = schleifenUmgebung(umgebung, { repoRoot, config, melden, kp });
  // Ein Abbruch beendet auch die laufende Sitzung; Endzeit und Kostendeckel beenden sie nicht (Issue #2944).
  const u = { ...basis, teileBeenden: async () => { auslieferungSitzungBeenden(laufend.kind); return basis.teileBeenden(); } };
  const wache = laufWache({ repoRoot, config, auftrag, melden, u, kp });
  const ohneSperre = await sperreAbwarten({ repoRoot, auftrag, melden, u, kp, wache });
  if (ohneSperre) return ohneSperre;
  wache.lage.gesperrt = true;
  const lauf = { repoRoot, config, auftrag, melden, u, wache, schreiben, laufend };
  for (;;) {
    const r = await auslieferungRunde(lauf);  // eslint-disable-line no-await-in-loop -- NOSONAR S9382: nach einer Stoerung wartet die naechste Runde
    if (r) return r;
  }
}

/** Eine Runde der Phase `auslieferung`; Rueckgabe die der Phase, `null`, wenn nach einer Wartezeit die naechste folgt. */
async function auslieferungRunde({ repoRoot, config, auftrag, melden, u, wache, schreiben, laufend }) {
  const { lage, abbruchDa, grenzenMelden, mitTakt, ende } = wache;
  if (abbruchDa()) return ende("abbruch", t("grundAbbruch", { zeit: lage.abbruch }));
  grenzenMelden();
  const datei = join(repoRoot, ...AUSLIEFERUNG_DATEI.split("/"));
  rmSync(datei, { force: true });
  melden(t("auslieferungStartet", { commit: String(zustandLesen(repoRoot).veroeffentlicht).slice(0, 12) }));
  const sitzung = await mitTakt(u.auslieferungSitzung({ id: auftrag.id, datei, modell: laufModellName(config), aufStart: (kind) => { laufend.kind = kind; } }));
  laufend.kind = null;
  const vorher = zustandLesen(repoRoot);
  schreiben({ kosten: { ...vorher.kosten, usd: Math.round(((Number(vorher.kosten?.usd) || 0) + (Number(sitzung?.kostenUsd) || 0)) * 1e6) / 1e6 } });
  const ergebnis = auslieferungsErgebnis(datei, auftrag.id);
  rmSync(datei, { force: true });
  if (abbruchDa()) return ende("abbruch", t("grundAbbruch", { zeit: lage.abbruch }));
  if (ergebnis?.ergebnis === "pull-request") {
    const adresse = typeof ergebnis.adresse === "string" && ergebnis.adresse.trim() !== "" ? ergebnis.adresse.trim() : t("kPrOhneAdresse");
    schreiben({ pullRequest: adresse });
    melden(t("auslieferungPullRequest", { adresse }));
    return ende("veroeffentlicht", null);
  }
  if (ergebnis?.ergebnis === "rot") return auslieferungRot({ repoRoot, ergebnis, melden, ende });
  return auslieferungStoerung({ sitzung, ergebnis, u, wache });
}

/** Rot vor der Auslieferung: die Ursachen in die Phase `reparieren`, ohne Herausnehmen (E12). */
function auslieferungRot({ repoRoot, ergebnis, melden, ende }) {
  const roh = liste(ergebnis.ursachen).filter((u) => u && typeof u === "object" && typeof u.cmd === "string" && u.cmd.trim() !== "");
  if (roh.length === 0) return ende(OHNE_PR, t("grundAuslieferungOhneUrsache", { grund: ergebnis.grund ?? t("keine") }));
  // Ein Fund KRITISCH wird nach dem Veroeffentlichen repariert, nicht herausgenommen.
  const offene = ursachenVon({ ergebnis: "rot", ursachen: roh, rot: roh.map((u) => u.cmd) }).map(({ kritisch, ...o }) => o);
  const zustand = zustandLesen(repoRoot);
  zustandSchreiben(repoRoot, {
    ...zustand, phase: "reparieren", geprueft: zustand.veroeffentlicht, offeneUrsachen: offene, geprueftKarten: liste(zustand.enthalten).map(String),
    ursachen: ursachenWiederOffen(zustand.ursachen, offene), zaehler: {},
  });
  melden(t("auslieferungRot", { ursachen: offene.map((o) => o.ursache).join(", ") }));
  return { ergebnis: "reparieren", zustand: zustandLesen(repoRoot) };
}

/**
 * Eine Sitzung ohne lesbares Ergebnis oder mit `fehler` (E4): am Modellkontingent warten wie der
 * Vorflug, sonst eine Stoerung; gewartet wird bis zur Endzeit, danach endet der Lauf ohne Pull
 * Request, eine abgelaufene Anmeldung sofort (Issue #2946, E13).
 */
function auslieferungStoerung({ sitzung, ergebnis, u, wache }) {
  const grund = ergebnis?.grund ?? t("auslieferungOhneErgebnis", { datei: AUSLIEFERUNG_DATEI, status: sitzung?.status ?? "?" });
  const kontingent = istKontingent(sitzung?.ausgabe) || istKontingent(grund);
  return wache.ausfall({
    ausgang: OHNE_PR, art: kontingent ? "kontingent" : "stoerung", grund, ausgabe: sitzung?.ausgabe,
    ms: kontingent ? u.kontingentMs : u.stoerungMs, wiederholung: { pruefung: t("pruefungAuslieferung") },
  });
}

// --- Der Einstieg ---

/**
 * Die Vorpruefung der Aufgabentafel (Issue #3453, Plan #3442 E11), lokal und ohne Netz: Ist sie auf
 * diesem Rechner nicht bestaetigt, traegt `.claude/publish-run.json` `tafel: { grund, zeile }`, die
 * Meldung geht hinaus, und der Lauf endet vor jedem Zugriff auf die Tafel; der Auftrag bleibt, wie er
 * ist. Ist sie bestaetigt, faellt ein frueherer Eintrag weg. Rueckgabe `true`, wenn der Lauf endet.
 */
function tafelVorab(repoRoot, config, melden, env) {
  const sperre = tafelVorpruefung({ cfg: config, env });
  const { tafel: frueher, ...zustand } = zustandLesen(repoRoot);
  if (!sperre) {
    if (frueher !== undefined) zustandSchreiben(repoRoot, zustand);
    return false;
  }
  zustandSchreiben(repoRoot, { ...zustand, tafel: { grund: sperre.grund, zeile: sperre.zeile } });
  melden(t("tafelGesperrt", { kennung: sperre.grund, zeile: sperre.zeile }));
  return true;
}

/** Meldet das Ergebnis von `auftragAnlegen`. */
function anlegenMelden(r, melden) {
  if (r.ergebnis === "angelegt") {
    melden(t("auftragAngelegt", { id: r.id, zweig: r.zweig, kopf: r.kopf.slice(0, 12), basis: r.basis.slice(0, 12), merge: t(r.mergeProduction ? "ja" : "nein") }));
  } else if (r.ergebnis === "offen") {
    melden(r.id ? t("auftragOffen", { id: r.id, zweig: r.zweig }) : t("auftragOffenUnlesbar", { zweig: r.zweig, kopf: r.kopf.slice(0, 12) }));
  } else if (r.ergebnis === "voraussetzung") {
    melden(t("voraussetzungFehlt"));
    for (const { grund } of r.gruende) melden(`- ${grund}`);
  } else {
    melden(t("auftragNichtAngelegt", { grund: r.grund }));
  }
}

/**
 * `--resume`: uebernimmt den Auftrag und faehrt ab der Phase `uebernommen` Pruefschleife (Issue #2704),
 * Reparieren (Issue #2705) und Herausnehmen (Issue #2706) im Wechsel, nach `gruen` die Phase
 * `veroeffentlichen` (Issue #2709) und mit `merge production` `auslieferung` (Issue #2710); endet eine
 * Phase mit `beendet`, geht die Meldung an die Karten.
 * Ein lebender Lauf (Puls juenger als 3 Minuten) wird nicht ein zweites Mal gefahren. Waehrend der
 * Phasen schlaegt der Puls im Zustand und haelt `wachhalten` den Rechner wach (Issue #2707, E9). Jede
 * Phase bekommt `umgebung`. Rueckgabe der Exit-Code.
 */
async function fortsetzen({ repoRoot, config, melden, jetzt, rechner, umgebung, phasen: { schleife, ...phasen }, wachhalten, zeitplan, tafel }) {
  const { ergebnis, zustand } = await auftragUebernehmen({ repoRoot, config, jetzt, melden, rechner, tafel });
  // Den Eintrag pflegt der Lauf nur ohne `pacer.machine` (Issue #2711, E9, E10).
  const eigener = zeitplan && eigenerZeitplan(config) ? zeitplan : null;
  if (!["uebernommen", "fortgesetzt"].includes(ergebnis) || !["uebernommen", ...SCHLEIFEN_PHASEN].includes(zustand.phase)) {
    return ohneLauf(ergebnis, eigener, { repoRoot, config, melden });
  }
  // Das Konto des Kits fuer Rechner, die den Lauf nur beauftragen oder beobachten (Issue #2922).
  kontoAnsagen({ repoRoot, config, melden });
  // Nur beim Uebernehmen: Ein Fortsetzen kam ueber den Eintrag, und ihn neu anzulegen beendete unter
  // launchd den eigenen Prozess.
  if (eigener && ergebnis === "uebernommen") await zeitplanAnlegen(eigener, { repoRoot, config, melden });
  const schreiben = (felder) => zustandSchreiben(repoRoot, { ...zustandLesen(repoRoot), ...felder });
  const pulsStoppen = veroeffentlichungsPulsStarten(() => schreiben({ puls: new Date().toISOString(), pid: process.pid }), { taktMs: PULS_MS });
  let ende;
  try {
    const { werkzeug } = wachhalten({ melden });
    schreiben({ wachhalten: werkzeug ?? "ohne" });
    ende = await phasenFahren(zustand.phase, { schleife, phasen, repoRoot, config, melden, rechner, umgebung });
    if (ende?.ergebnis === "beendet") {
      await laufMelden({ repoRoot, config, melden, rechner, umgebung });
      await sammelmeldungLauf({ repoRoot, config, melden, umgebung });
    }
  } finally {
    pulsStoppen();
  }
  if (ende?.ergebnis !== "beendet") return 0;
  // Zuletzt: Unter launchd endet mit dem Eintrag auch dieser Prozess.
  if (eigener) await zeitplanEntfernen(eigener, { repoRoot, config, melden });
  return ["abbruch", "veroeffentlicht"].includes(ende.ausgang) ? 0 : 1;
}

/**
 * Kein Lauf zum Fortsetzen: Ein uebriger eigener Eintrag hat nichts mehr zu tun und geht (Issue #2711);
 * ein lebender Lauf behaelt ihn, ein wartender Auftrag ebenso: Der naechste Abholversuch prueft seine
 * Bestaetigung erneut (Issue #3310). Ein verfallener Auftrag zaehlt wie ein beendeter: Der Eintrag geht,
 * der Exit-Code ist 0, und eine Abschlussmeldung entsteht nicht (Issue #3313). Rueckgabe der Exit-Code.
 */
async function ohneLauf(ergebnis, eigener, a) {
  if (eigener && !["lebt", "wartet"].includes(ergebnis)) await zeitplanEntfernen(eigener, a);
  return ["nicht-begonnen", "unlesbar"].includes(ergebnis) ? 1 : 0;
}

/** Faehrt die Phasen ab `phase`, bis eine in keine weitere fuehrt; Rueckgabe deren Ergebnis. */
async function phasenFahren(phase, { schleife, phasen, ...a }) {
  let aktuell = phase;
  for (;;) {
    const r = await (phasen[aktuell] ?? schleife)(a);  // eslint-disable-line no-await-in-loop -- NOSONAR S9382: eine Phase nach der anderen
    if (!SCHLEIFEN_PHASEN.includes(r?.ergebnis)) return r;
    aktuell = r.ergebnis;
  }
}

/** Die Phasen, zwischen denen `fortsetzen` wechselt; `gruen` fuehrt in die Phase veroeffentlichen. */
const SCHLEIFEN_PHASEN = Object.freeze(["pruefen", "reparieren", "herausnehmen", "gruen", "auslieferung"]);

/**
 * `night.mjs --publish-run` mit genau einer Geste (`auftrag`, `fortsetzen` oder `abbrechen` aus den
 * Argumenten). `fortsetzen` faehrt nach dem Uebernehmen die Pruefschleife (`schleife`, Issue #2704)
 * und die Phasen `reparieren` (`reparierenPhase`, Issue #2705) und `herausnehmen` (`herausnehmenPhase`,
 * Issue #2706) im Wechsel, nach gruen `veroeffentlichen` (`veroeffentlichenPhase`, Issue #2709), mit
 * `merge production` danach `auslieferung` (`auslieferungPhase`, Issue #2710);
 * `wachhalten` haelt dabei den Rechner wach (Issue #2707), `umgebung` geht an jede Phase. `zeitplan`
 * (`{ anlegen, entfernen }`, Issue #2711) pflegt ohne `pacer.machine` den Eintrag des Laufs; ohne ihn
 * beruehrt der Lauf keinen Zeitplan, `night.mjs` reicht `ZEITPLAN_ECHT` herein. `tafel` ersetzt beim
 * Uebernehmen den Adapter der Tafel (Tests, Issue #3310).
 * Liefert den Exit-Code: 0 bei Erfolg, nach dem Veroeffentlichen und ohne Auftrag, 1 bei einem
 * offenen Auftrag neben `--request`, einer fehlenden Voraussetzung, einem Konflikt, einem Ende ohne
 * Veroeffentlichung ausser dem Abbruch, oder einem Fehler.
 */
export async function veroeffentlichungslauf(args, {
  repoRoot, config, melden = zeileAus, jetzt = () => new Date(), rechner = RECHNER, schleife = pruefSchleife, reparierenPhase = reparieren,
  herausnehmenPhase = herausnehmen, veroeffentlichenPhase = veroeffentlichen, auslieferungPhase = ausliefern, wachhalten = wachhaltenStarten, umgebung = {},
  zeitplan = null, tafel = null, env = process.env,
}) {
  try {
    // Abbruch, Uebernehmen, Abbruchpruefung und Ende lesen und uebertragen synchron (Issue #2910).
    await netzBereit();
    if (args.abbrechen) return abbruchSetzen({ repoRoot, config, jetzt, melden }).ergebnis === "fehler" ? 1 : 0;
    // Vor dem Eintrag des Auftrags, beim Anlegen wie beim Uebernehmen (Issue #3453, Plan #3442 E11).
    if (tafelVorab(repoRoot, config, melden, env)) return 1;
    if (args.fortsetzen) {
      const phasen = { schleife, reparieren: reparierenPhase, herausnehmen: herausnehmenPhase, gruen: veroeffentlichenPhase, auslieferung: auslieferungPhase };
      return await fortsetzen({ repoRoot, config, melden, jetzt, rechner, umgebung, phasen, wachhalten, zeitplan, tafel });
    }
    const r = await auftragAnlegen({ repoRoot, config, mergeProduction: Boolean(args.mergeProduction), rechner, jetzt, melden, umgebung: env });
    anlegenMelden(r, melden);
    return r.ergebnis === "angelegt" ? 0 : 1;
  } catch (err) {
    melden(t("fehler", { fehler: err.message }));
    return 1;
  }
}

// --- Abschlussmeldung und Bestaetigung der Uebernahme (Issue #2703, E2, E10, E14) ---
//
// Der Zustand traegt dafuer neben den Feldern aus `leererZustand`: `ausgang` (`veroeffentlicht`,
// `endzeit`, `kostendeckel`, `abbruch`, `umgebung`, `konflikt`, `ohneKarte`, `voraussetzung`, `urteil`,
// `codeReview` (rot oder dauerhaft ausgefallen am Endstand, Issue #2845), nach dem Veroeffentlichen ohne Pull Request `ohnePullRequest`) samt
// `ausgangDetail`, bei `konflikt` dazu `hauptzweigBewegt` (Issue #3565), `veroeffentlicht` (der Commit), `enthalten` und `spaeterFertig` (Karten),
// `reparaturen` (Karten), `uebernommenAm` und `endeAm`, `neustarts` (Zeiten), `pullRequest` (Adresse),
// je Eintrag von `herausgenommen` `{ karte, grund, patches }`, je Ursache `{ ursache, versuche,
// abbruch }` und je Wiederholung `{ art, pruefung, wartezeitS }`. Die Schleife und das Veroeffentlichen
// fuellen sie; fehlt ein Feld, entfaellt seine Zeile oder sie nennt „keine“.

/** Die Ausgaenge ohne Veroeffentlichung, je mit Satz und naechstem Schritt fuer den PO. */
export const AUSGAENGE_OHNE = Object.freeze(["endzeit", "kostendeckel", "abbruch", "umgebung", "konflikt", "ohneKarte", "voraussetzung", "urteil", "codeReview"]);

const karteNr = (k) => String(k).replace(/^#/, "");
const kartenListe = (karten) => (karten.length > 0 ? karten.map((k) => `#${karteNr(k)}`).join(", ") : t("keine"));
const liste = (wert) => (Array.isArray(wert) ? wert : []);
const sortiert = (karten) => [...new Set(karten.map(karteNr))].sort((a, b) => Number(a) - Number(b));

/**
 * Der Ausgang des Laufs: das Feld `ausgang`, sonst aus der Phase (`abgebrochen` und `nicht-begonnen`
 * aus `auftragUebernehmen`), sonst `veroeffentlicht`, wenn ein Commit veroeffentlicht ist, sonst `null`.
 */
export function ausgangVon(zustand) {
  if (zustand?.ausgang) return zustand.ausgang;
  if (zustand?.phase === "abgebrochen") return "abbruch";
  if (zustand?.phase === "nicht-begonnen") return "voraussetzung";
  return zustand?.veroeffentlicht ? "veroeffentlicht" : null;
}

/**
 * Der Ausgang, nach dem sich Satz, Schritt und Name richten (Issue #3565): `konflikt` nur, wenn der
 * Hauptzweig sich bewegt hat (`hauptzweigBewegt`), sonst `konfliktEigen` — der Lauf scheiterte an
 * seinem eigenen Stand, und von verschiedenen Rechnern ist keine Rede.
 */
const ausgangArt = (ausgang, { hauptzweigBewegt } = {}) => (ausgang === "konflikt" && hauptzweigBewegt !== true ? "konfliktEigen" : ausgang);

/** Die behobenen Fundkarten des Laufs als `[{ karte, commit }]`, je Karte einmal, nach Nummer (Issue #3565). */
function behobeneFunde(zustand) {
  const commits = new Map(liste(zustand.funde?.karten).filter((k) => k?.stand === "behoben" && k.karte != null).map((k) => [karteNr(k.karte), k.commit ?? null]));
  return sortiert([...commits.keys()]).map((karte) => ({ karte, commit: commits.get(karte) }));
}

/**
 * Der Hinweis der Pruefanzeige, wenn der letzte Lauf dieses Rechners ohne Veroeffentlichung endete
 * (Issue #3565): `{ ausgang, fehlend }` mit dem Ausgang aus `ausgangArt` und den behobenen Maengeln
 * `[{ karte, commit }]`, die der gepruefte Stand `commit` nicht enthaelt. Enthalten ist eine Korrektur
 * als Vorfahr oder, neu aufgesetzt, ueber ihre Karte im Betreff eines Commits nach dem Stand des Auftrags.
 * `null` ohne lesbaren Zustand, nach einer Veroeffentlichung, waehrend eines Laufs und sobald der Stand
 * jede Korrektur enthaelt. Hatte der Lauf keine, gilt der Hinweis bis zur naechsten Pruefung nach
 * seinem Ende (`zeitpunkt`).
 */
export function laufOhneVeroeffentlichung(repoRoot, { commit, zeitpunkt = null }) {
  const zustand = zustandLesen(repoRoot);
  const ausgang = ausgangVon(zustand);
  if (!zustand.auftrag?.id || !AUSGAENGE_OHNE.includes(ausgang)) return null;
  const behoben = behobeneFunde(zustand);
  const art = ausgangArt(ausgang, zustand);
  if (behoben.length === 0) {
    const neuerGeprueft = Date.parse(zeitpunkt) > Date.parse(zustand.endeAm ?? zustand.auftrag.zeit);
    return neuerGeprueft ? null : { ausgang: art, fehlend: [] };
  }
  const karten = new Set(kartenImBereich(repoRoot, zustand.auftrag.basis, commit));
  const enthalten = (k) => karten.has(k.karte) || (Boolean(k.commit) && git(repoRoot, "merge-base", "--is-ancestor", k.commit, commit).status === 0);
  const fehlend = behoben.filter((k) => !enthalten(k));
  return fehlend.length > 0 ? { ausgang: art, fehlend } : null;
}

/** Die Dauer zwischen zwei Zeiten als `2 h 25 min` oder `45 min`; ohne beide `null`. */
function dauerText(von, bis) {
  const ms = Date.parse(bis) - Date.parse(von);
  if (!Number.isFinite(ms) || ms < 0) return null;
  const minuten = Math.round(ms / 60_000);
  const stunden = Math.floor(minuten / 60);
  return stunden > 0 ? `${stunden} h ${String(minuten % 60).padStart(2, "0")} min` : `${minuten} min`;
}

/** Ein Text nach Schluessel, oder der Wert selbst, wenn die Tabelle ihn nicht kennt. */
function benannt(praefix, wert) {
  try {
    return t(`${praefix}_${wert}`);
  } catch {
    return String(wert);
  }
}

/** Der Teil fuer den PO an `karte`: was passiert ist und je wartende Sache eine Handlung. */
function poTeilMeldung(karte, zustand, ausgang, eigene) {
  const was = [];
  const handlungen = [];
  if (eigene) {
    was.push(t("poDieseKarte"));
    handlungen.push(t("poDieseKarteReparieren"));
  }
  if (ausgang === "veroeffentlicht" || ausgang === OHNE_PR) {
    was.push(t(eigene ? "poVeroeffentlichtUebrige" : "poVeroeffentlicht"));
    const andere = liste(zustand.herausgenommen).map((h) => karteNr(h.karte)).filter((k) => k !== karte);
    if (andere.length > 0) was.push(t("poHerausgenommenAndere", { karten: kartenListe(sortiert(andere)) }));
    handlungen.push(t("poNachziehen"));
    fundeImPoTeil(zustand, was, handlungen);
    if (ausgang === OHNE_PR) {
      was.push(t("poOhnePullRequest"));
      handlungen.push(t("poSchritt_ohnePullRequest"));
    } else if (zustand.pullRequest) {
      was.push(t("poProduktionBereit"));
      handlungen.push(t("poProduktionBestaetigen"));
    }
  } else {
    nichtVeroeffentlichtImPoTeil(zustand, ausgangArt(ausgang, zustand), was, handlungen);
  }
  return { was: was.join(" "), handlungen };
}

/** Ein Lauf ohne Veroeffentlichung im Teil fuer den PO: Grund, Schritt, Funde und was darum noch nicht hinausging (Issue #3565). */
function nichtVeroeffentlichtImPoTeil(zustand, art, was, handlungen) {
  was.push(t(`poNicht_${art}`));
  handlungen.push(t(`poSchritt_${art}`));
  fundeImPoTeil(zustand, was, handlungen);
  const { length: n } = behobeneFunde(zustand);
  if (n > 0) was.push(n === 1 ? t("poKorrekturNicht") : t("poKorrekturenNicht", { n }));
  if (art === "konfliktEigen" && zustand.korrekturRef) was.push(t("poKorrekturenErhalten"));
}

/**
 * Die Funde des Code-Reviews im Teil fuer den PO (Issue #3260; Fachplan #3217, Kriterien 8, 11 und
 * 13): ein Satz mit den Zahlen, wenn es etwas zu zaehlen gibt, und je wartende Sache eine Handlung —
 * die offenen Fundkarten warten auf das GO, ueber die ungeklaerten entscheidet der Mensch. Kennungen
 * und Gruende stehen nur in den Einzelheiten.
 */
function fundeImPoTeil(zustand, was, handlungen) {
  const bilanz = fundeBilanz(zustand);
  if (!bilanz) return;
  const { zahlen, offen } = bilanz;
  const anzahl = (n) => (n === 1 ? t("poFundEins") : t("poFundeViele", { n }));
  if (zahlen.funde + zahlen.behoben + zahlen.offen > 0) was.push(t("poFunde", { ...zahlen, funde: anzahl(zahlen.funde) }));
  if (zahlen.ungemessen > 0) was.push(t("poFundeUngemessen", { funde: anzahl(zahlen.ungemessen) }));
  if (offen.length > 0) handlungen.push(t("poFundeOffen", { karten: kartenListe(offen) }));
  if (zahlen.ungeklaert > 0) handlungen.push(zahlen.ungeklaert === 1 ? t("poFundUngeklaertEins") : t("poFundeUngeklaert", { n: zahlen.ungeklaert }));
}

/** Die Zeilen der herausgenommenen Karten: an ihr selbst die festen Zeilen (E7), sonst ein Eintrag der Liste. */
function herausgenommenZeilen(karte, zustand) {
  const eintraege = liste(zustand.herausgenommen);
  const sprache = prozessSprache();
  const z = [];
  const eigene = eintraege.find((h) => karteNr(h.karte) === karte);
  if (eigene) {
    z.push(`${markerName("herausgenommen", sprache)} ${eigene.grund}`);
    for (const patch of liste(eigene.patches)) z.push(`${markerName("herausgenommenPatch", sprache)} ${patch}`);
  }
  const andere = eintraege.filter((h) => karteNr(h.karte) !== karte)
    .sort((a, b) => Number(karteNr(a.karte)) - Number(karteNr(b.karte)))
    .map((h) => `#${karteNr(h.karte)} (${h.grund})`);
  if (andere.length > 0) z.push(t("kHerausgenommen", { karten: andere.join(", ") }));
  return z;
}

/** Die Zeilen je Ursache, je Wiederholung und je Neustart. */
function verlaufZeilen(zustand) {
  return [
    ...liste(zustand.ursachen).map((u) => t("kUrsache", {
      ursache: u.ursache,
      versuche: Number(u.versuche) === 1 ? t("kVersuch") : t("kVersuche", { n: Number(u.versuche) || 0 }),
      abbruch: benannt("abbruch", u.abbruch),
    })),
    ...liste(zustand.wiederholungen).map((w) => t("kWiederholung", {
      art: benannt("art", w.art),
      pruefung: w.pruefung,
      warten: Number(w.wartezeitS) > 0 ? t("kWartezeit", { s: Number(w.wartezeitS) }) : t("kOhneWartezeit"),
    })),
    ...liste(zustand.neustarts).map((zeit) => t("kNeustart", { zeit })),
  ];
}

/**
 * Die Zeilen zum Code-Review des juengsten Anlaufs (Issue #2845, Plan #2837 E10; Fachplan #2834,
 * Kriterium 5): Ergebnis und gelesener Stand, Grund, Funde je Stufe, die Funde KRITISCH, Pruefer,
 * Autor-Modelle, Dauer und Kosten des letzten Versuchs, fruehere Versuche als Zahl, die vermerkten Funde
 * mit „vermerkt, baut #N“ (Issue #2992). Ohne Code-Review keine.
 */
function codeReviewZeilen(zustand) {
  const cr = zustand.codeReview;
  if (!cr?.anlauf) return [];
  const versuche = liste(cr.laeufe).filter((l) => l?.anlauf === cr.anlauf.kennung);
  const lauf = versuche.at(-1) ?? null;
  const z = [t("kCodeReview", { ergebnis: cr.ergebnis ?? t("kCodeReviewOffen"), commit: String(cr.anlauf.commit ?? "").slice(0, 12) })];
  if (cr.grund && cr.ergebnis !== "gruen") z.push(t("kCodeReviewGrund", { grund: cr.grund }));
  if (lauf) {
    const funde = lauf.funde ?? {};
    z.push(t("kCodeReviewFunde", { kritisch: funde.KRITISCH ?? 0, wichtig: funde.WICHTIG ?? 0, hinweis: funde.HINWEIS ?? 0 }));
  }
  const kritisch = kritischeFunde(cr);
  if (kritisch.length > 0) z.push(t("kCodeReviewKritisch", { funde: kritisch.join("; ") }));
  if (lauf) {
    z.push(t("kCodeReviewLauf", {
      pruefer: prueferFuerBoard(lauf.pruefer) ?? "?", autoren: liste(lauf.autoren).join(", ") || "?", sekunden: Math.round((Number(lauf.dauerMs) || 0) / 1000),
      kosten: typeof lauf.kostenUsd === "number" ? t("kCodeReviewKosten", { usd: lauf.kostenUsd.toFixed(2) }) : t("kCodeReviewKostenOffen"),
    }));
  }
  z.push(t("kCodeReviewVersuche", { n: Math.max(0, versuche.length - 1) }));
  // Die vermerkten Funde: keine Karte, der Fund steht an der bauenden (Issue #2992, Plan #2669 A11).
  const vermerkt = liste(cr.vermerkt).map((v) => t("kVermerktFund", { kennung: v?.kennung ?? "?", baut: v?.baut ?? "?" }));
  if (vermerkt.length > 0) z.push(t("kCodeReviewVermerkt", { funde: vermerkt.join("; ") }));
  return z;
}

/**
 * Die Messungen des Code-Reviews dieses Laufs (Issue #3260): je Runde die unter `funde.messungen`
 * festgehaltene, dazu die des juengsten Anlaufs, solange sie dort noch nicht steht — etwa nach einem
 * Halt am Code-Review, der keine Runde zaehlt.
 */
function fundMessungen(zustand) {
  const gespeichert = liste(zustand.funde?.messungen);
  const cr = zustand.codeReview;
  const kennung = cr?.anlauf?.kennung ?? null;
  const juengste = cr?.messung && !gespeichert.some((m) => m?.anlauf === kennung) ? [{ anlauf: kennung, ...cr.messung }] : [];
  return [...gespeichert, ...juengste];
}

/**
 * Die Bilanz der Funde des Laufs (Issue #3260, Plan #3219 E16; Fachplan #3217, Kriterium 11): ohne
 * Code-Review `null`, sonst `{ zahlen, liste, behoben, offen }`. `zahlen` summiert die Messungen
 * aller Runden (Funde, bestanden, durchgefallen, ungeklaert, ungemessen) und zaehlt die Fundkarten:
 * behoben sind die mit Commit im Zustand `funde`, offen jede andere bestaetigte Karte, auch die einer
 * spaeteren Runde und die nach gescheiterter Behebung. `liste` traegt je durchgefallenem und
 * ungeklaertem Fund Kennung, Ausgang und Grund.
 */
function fundeBilanz(zustand) {
  if (!zustand.codeReview?.anlauf) return null;
  const messungen = fundMessungen(zustand);
  const summe = (feld) => messungen.reduce((n, m) => n + (Number(m?.[feld]) || 0), 0);
  const fundkarten = liste(zustand.funde?.karten);
  const behoben = sortiert([...new Set(fundkarten.filter((k) => k?.stand === "behoben").map((k) => karteNr(k.karte)))]);
  const bestaetigt = [
    ...messungen.flatMap((m) => liste(m?.offen).map((f) => f?.karte)), ...fundkarten.map((k) => k?.karte), ...liste(zustand.funde?.spaeter),
  ].filter((k) => k != null).map(karteNr);
  const offen = sortiert([...new Set(bestaetigt)].filter((k) => !behoben.includes(k)));
  return {
    zahlen: {
      funde: summe("funde"), bestanden: summe("bestanden"), durchgefallen: summe("durchgefallen"), ungeklaert: summe("ungeklaert"),
      ungemessen: summe("ungemessen"), behoben: behoben.length, offen: offen.length,
    },
    liste: messungen.flatMap((m) => liste(m?.liste)).filter((f) => ["durchgefallen", "ungeklaert"].includes(f?.ausgang)),
    behoben,
    offen,
  };
}

/**
 * Die Zeilen der Funde in den Einzelheiten (Issue #3260): die Zahlen, je durchgefallenem und
 * ungeklaertem Fund Kennung und Grund im Wortlaut der Messung — bei einem widerlegten Urteil sagt der
 * Grund, dass das Urteil des Build-Diensts den Fund widerlegt —, dann die behobenen und die offenen
 * Fundkarten. Ohne Code-Review keine.
 */
function fundeZeilen(zustand) {
  const bilanz = fundeBilanz(zustand);
  if (!bilanz) return [];
  const z = [t("kFunde", bilanz.zahlen)];
  for (const f of bilanz.liste) z.push(t(`kFund_${f.ausgang}`, { kennung: f.kennung ?? "?", grund: f.grund ?? "?" }));
  if (bilanz.behoben.length > 0) z.push(t("kFundkartenBehoben", { karten: kartenListe(bilanz.behoben) }));
  if (bilanz.offen.length > 0) z.push(t("kFundkartenOffen", { karten: kartenListe(bilanz.offen) }));
  return z;
}

/** Die Zeile `Ergebnis:` der Einzelheiten; `ausgang` wie aus `ausgangArt`. */
function ergebnisZeile(ausgang) {
  if (ausgang === "veroeffentlicht") return t("kErgebnisVeroeffentlicht");
  if (ausgang === OHNE_PR) return t("kErgebnisOhnePullRequest");
  return t("kErgebnisNicht", { ausgang: benannt("ausgang", ausgang) });
}

/** Je behobener Fundkarte eines Laufs ohne Veroeffentlichung ihr Commit (Issue #3565). */
const unveroeffentlichtZeilen = (zustand, veroeffentlicht) => (veroeffentlicht ? [] : behobeneFunde(zustand)).map(({ karte, commit }) => t("kFundNichtVeroeffentlicht", { karte, commit: commit ?? "?" }));

/** Die Befunde der Sicherheitspruefung zu unveraenderten Teilen des Kits in einer Zeile, ohne sie keine (Issue #3658). */
function kitBefundeZeilen(zustand) {
  const befunde = liste(zustand.kitBefunde);
  return befunde.length > 0 ? [t("kSicherheitKit", { befunde: befunde.join("; ") })] : [];
}

/** Die Einzelheiten fuer den Support an `karte`. */
function meldungEinzelheiten(karte, zustand, ausgang, { haupt }) {
  const auftrag = zustand.auftrag ?? {};
  const veroeffentlicht = ausgang === "veroeffentlicht" || ausgang === OHNE_PR;
  const z = [ergebnisZeile(ausgangArt(ausgang, zustand))];
  const grund = zustand.ausgangDetail ?? (veroeffentlicht ? null : zustand.grund);
  if (grund) z.push(t("kGrund", { grund }));
  if (veroeffentlicht && zustand.veroeffentlicht) z.push(t("kStand", { commit: zustand.veroeffentlicht }));
  if (zustand.laufRechner) z.push(t("kRechner", { rechner: zustand.laufRechner }));
  if (auftrag.id) z.push(`${markerName("laufId", prozessSprache())} ${auftrag.id}`);
  if (auftrag.rechner || auftrag.zeit) z.push(t("kAuftrag", { rechner: auftrag.rechner ?? "?", zeit: auftrag.zeit ?? "?" }));
  if (zustand.bestaetigung) z.push(t("kBestaetigt", { person: zustand.bestaetigung.person ?? "?", zeit: zustand.bestaetigung.zeit ?? "?" }));
  const enthalten = sortiert(liste(zustand.enthalten));
  z.push(t("kEnthalten", { karten: kartenListe(enthalten) }), ...herausgenommenZeilen(karte, zustand));
  const spaeter = sortiert(liste(zustand.spaeterFertig)).filter((k) => !enthalten.includes(k));
  if (spaeter.length > 0) z.push(t("kSpaeter", { karten: kartenListe(spaeter) }));
  z.push(t("kRunden", { runden: Number(zustand.runde) || 0 }), t("kReparaturen", { karten: kartenListe(sortiert(liste(zustand.reparaturen))) }));
  const dauer = dauerText(zustand.uebernommenAm, zustand.endeAm);
  if (dauer) z.push(t("kDauer", { dauer }));
  z.push(t("kKosten", { usd: (Number(zustand.kosten?.usd) || 0).toFixed(2) }), ...kitBefundeZeilen(zustand), ...codeReviewZeilen(zustand), ...fundeZeilen(zustand), ...verlaufZeilen(zustand), ...unveroeffentlichtZeilen(zustand, veroeffentlicht));
  if (zustand.korrekturRef) z.push(t("kKorrekturen", zustand.korrekturRef));
  if (zustand.wachhalten === "ohne") z.push(t("kWachOhne"));
  if (zustand.zeitplan === "fehlt") z.push(t("kZeitplanFehlt", { fehler: zustand.zeitplanFehler ?? "?" }));
  if (zustand.pullRequest) z.push(t("kPullRequest", { adresse: zustand.pullRequest }));
  if (veroeffentlicht) z.push(t("kNachziehen", { haupt }));
  return z.join("\n");
}

/**
 * Die Abschlussmeldung an `karte` aus dem Zustand (E14; Fachplan #2635, Kriterium 9): unter
 * `## Veröffentlichungslauf` der Teil fuer den PO, darunter die Einzelheiten fuer den Support. An einer
 * herausgenommenen Karte stehen `Herausgenommen: <Grund>` und je Commit `Herausgenommen-Patch:`;
 * an den uebrigen Karten steht sie nur in der Liste. `haupt` ist der `mainBranch` fuer das Nachziehen.
 */
export function meldungText(karte, zustand, { haupt = "main" } = {}) {
  const nr = karteNr(karte);
  const ausgang = ausgangVon(zustand) ?? "abbruch";
  const eigene = liste(zustand.herausgenommen).some((h) => karteNr(h.karte) === nr);
  return meldungBauen({
    kopf: markerName("veroeffentlichungslauf", prozessSprache()),
    ...poTeilMeldung(nr, zustand, ausgang, eigene),
    einzelheiten: meldungEinzelheiten(nr, zustand, ausgang, { haupt }),
    ziel: "board",
  });
}

/**
 * Ist der Kommentar einer dieses Laufs? Erste Zeile `## Veröffentlichungslauf` (gleich in welcher
 * Sprache) und eine Zeile `Lauf-ID:` mit `id`.
 */
export function istLaufKommentar(body, id) {
  const zeilen = String(body ?? "").replaceAll("\r", "").trimStart().split("\n");
  const kopf = leseMarker(zeilen[0]);
  if (kopf?.sache !== "veroeffentlichungslauf" || kopf.rest.trim() !== "") return false;
  return markerWerte(zeilen.join("\n"), "laufId", { eingerueckt: false }).some((w) => w.trim() === String(id));
}

const vergleichbar = (body) => String(body ?? "").replaceAll("\r\n", "\n").trim();

/**
 * Schreibt `body` an `karte` wie `issue run-state` seinen Laufstand: gleicher Inhalt bleibt, ein
 * Kommentar derselben Lauf-ID wird ersetzt, sonst angelegt — nie ein zweiter. Weist das Board
 * das Ersetzen eines fremden Kommentars mit 403 ab, loest ein neuer ihn ab (Issue #3436).
 * Rueckgabe `unveraendert`, `ersetzt` oder `angelegt`.
 */
export async function laufKommentarSchreiben(tracker, karte, id, body) {
  const vorhanden = (await tracker.kommentareStreng(karte)).filter((c) => istLaufKommentar(c.body, id));
  // Massgeblich ist allein der juengste: Nach einem 403 steht der alte daneben (Issue #3472).
  if (vorhanden.length > 0 && vergleichbar(vorhanden.at(-1).body) === vergleichbar(body)) return { ergebnis: "unveraendert" };
  if (vorhanden.length > 0 && vorhanden.at(-1).id != null) {
    return kommentarErsetzenOderAnlegen(tracker, karte, vorhanden.at(-1).id, body);
  }
  const kennung = await tracker.commentIssue(karte, body);
  return { ergebnis: "angelegt", kennung: kennung ?? null };
}

/**
 * Der Verfasser des eben an `karte` angelegten Kommentars (Issue #2907), allein ueber die Kennung aus
 * der Schreibantwort. Ohne Kennung `null` (Issue #2918): Den Text kann jeder mit Kommentarrecht
 * abschreiben, er weist kein Konto nach. Ein Lesefehler ergibt ebenfalls `null`.
 */
async function eigenerVerfasser(tracker, karte, kennung) {
  if (kennung == null || String(kennung).trim() === "") return null;
  try {
    const eigen = (await tracker.kommentareStreng(karte)).find((c) => String(c.id) === String(kennung));
    return textMitInhalt(eigen?.author) ? String(eigen.author) : null;
  } catch {
    return null;
  }
}

/**
 * Schreibt je Karte ihren Text; ein Fehler je Karte wird gesammelt und haelt die anderen nicht auf.
 * Mit `repoRoot` merkt es das Konto des Kits am ersten Kommentar, den es selbst anlegt (Issue #2907) —
 * nie an einem ersetzten oder vorgefundenen, die von einem Fremden stammen koennen, und nur, wenn das
 * Board die Kennung des angelegten Kommentars liefert (Issue #2918).
 */
async function anKarten(tracker, karten, id, textFuer, { repoRoot = null } = {}) {
  const geschrieben = {};
  const gescheitert = [];
  let kontoGelernt = repoRoot === null;
  for (const karte of karten) {
    try {
      const body = textFuer(karte);
      const { ergebnis, kennung } = await laufKommentarSchreiben(tracker, karte, id, body);  // eslint-disable-line no-await-in-loop -- NOSONAR S9382: Board-Schreibzugriffe nacheinander, die API drosselt
      geschrieben[karte] = ergebnis;
      if (!kontoGelernt && ergebnis === "angelegt") {
        const konto = await eigenerVerfasser(tracker, karte, kennung);  // eslint-disable-line no-await-in-loop -- NOSONAR S9382: einmal je Lauf, nach dem eigenen Schreiben
        if (konto !== null) {
          kontoMerken(repoRoot, konto);
          kontoGelernt = true;
        }
      }
    } catch (err) {
      gescheitert.push({ karte, fehler: ersteZeile(err.message) });
    }
  }
  return { geschrieben, gescheitert };
}

/**
 * Schreibt die Abschlussmeldung an alle enthaltenen und herausgenommenen Karten (E14); die nach
 * `Requested-At` fertig gewordenen Karten nennt sie nur. Rueckgabe `{ geschrieben, gescheitert }`:
 * je Karte `unveraendert`, `ersetzt` oder `angelegt`, je gescheiterter Karte `{ karte, fehler }`.
 * Mit `repoRoot` merkt es dort das Konto, unter dem es schreibt (Issue #2907).
 */
export async function meldungSchreiben(tracker, zustand, { haupt = "main", repoRoot = null } = {}) {
  const karten = sortiert([...liste(zustand.enthalten), ...liste(zustand.herausgenommen).map((h) => h.karte)]);
  return anKarten(tracker, karten, zustand.auftrag?.id, (karte) => meldungText(karte, zustand, { haupt }), { repoRoot });
}

/**
 * Die Karten, die nach `seit` (`Requested-At`) fertig wurden und nicht im Auftrag stehen (E14;
 * Fachplan #2635, Kriterium 14): je Commit `{ nachricht, zeit }` mit `(Issue #N)` im Betreff und
 * einer Zeit nach `seit`, ohne die Karten aus `enthalten`. Als Text, sortiert, ohne Doppelte.
 */
export function spaeterFertigeKarten(commits, { seit, enthalten = [] }) {
  const grenze = Date.parse(seit);
  const drin = new Set(liste(enthalten).map(karteNr));
  const karten = liste(commits).filter((c) => Date.parse(c.zeit) > grenze)
    .map((c) => /\(Issue #(\d+)\)/.exec(String(c.nachricht ?? "").split(/\r?\n/)[0])?.[1])
    .filter((k) => k && !drin.has(k));
  return sortiert(karten);
}
