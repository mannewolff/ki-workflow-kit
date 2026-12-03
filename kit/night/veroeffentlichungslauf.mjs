// SPDX-License-Identifier: MIT
/**
 * night/veroeffentlichungslauf.mjs — das Grundgeruest des Veroeffentlichungslaufs (Issue #2702,
 * Plan #2642, A2, A3, E5, E13, E14): Auftrag, Zustand, Abbruch und Voraussetzungen, noch ohne die
 * Schleife aus Pruefen und Reparieren.
 *
 * - Auftrag (A3): ein leerer Commit auf dem Zweig `publish-run/<pushCheck.branch>` am Code-Host, mit
 *   den Zeilen `Publish-Run: <id>`, `Merge-Production: yes|no`, `Requested-On: <rechner>` und
 *   `Requested-At: <zeit>`. Sein Elternteil ist der Stand wie bei der Pruefung je Karte:
 *   `origin/<mainBranch>`, darauf die fremden Pruefzweige, darauf die eigenen unveroeffentlichten
 *   Commits. Der Zweig liegt bewusst ausserhalb des Musters `<pushCheck.branch>-*`: `fremdeZweige`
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
 *   Elternteil des Auftrags-Commits und den Reparatur-Commits des Laufs bauen, vor jeder Pruefung auf
 *   das neue `origin/<mainBranch>` setzen, ueber `standPruefen` auf dem Pruefzweig des Rechners
 *   pruefen, jedes Ergebnis nach seiner Art einordnen (`artVon`), warten und den Abbruch pruefen.
 *   Ein echter Fehler geht als offene Ursache an die Phase `reparieren`. Solange der Lauf prueft,
 *   haelt er die Sperre der Pruefung je Karte; ein Start dort setzt nur den Nachlauf.
 *
 * - Reparieren (Issue #2705, A2, E6, E11): alle offenen Ursachen eines echten Fehlers in einer Runde
 *   ueber die Reparaturkarten mit `kit:repair` und den Reparaturlauf `--repair` wie am Tag
 *   (`einVersuch` aus kit/night/kartenpruefung.mjs), danach eine volle Pruefung. Je Ursache zaehlt
 *   der Zustand des Laufs die Versuche und vergleicht Schluessel und Fingerabdruck des Funds: Bewegt
 *   sich nichts, folgt genau ein Versuch mit dem Modell der Stufe `schwer`; bleibt es unbewegt, ist
 *   die Ursache nicht reparierbar und geht an die Phase `herausnehmen`. Eine feste Hoechstzahl gibt
 *   es nicht.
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
import { familieVon, MODELLVORGABE, VEROEFFENTLICHUNGSLAUF_VORGABEN } from "../board/config-arten.mjs";
import { mitEnglischenNamen } from "../board/config-namen.mjs";
import { eintragFamilie } from "../board/issue-review.mjs";
import { meldungBauen, prueferFuerBoard } from "../board/meldung.mjs";
import { leseMarker, markerName, markerWerte, prozessSprache, text } from "../board/namen.mjs";
import { rechnerKennung } from "../board/rechner.mjs";
import { strengeVorgaben } from "../board/strenge.mjs";
import {
  REGEL_ANMELDUNG, REGEL_AUSFALL, RECHNER, VORFLUG_ENGPASS_MUSTER, VORFLUG_ENGPASS_WARTEZEIT_MS, anmeldungAbgelaufen, mitPuls,
  veroeffentlichungsPulsLebt, veroeffentlichungsPulsStarten,
} from "./laufstand.mjs";
import { eintragen, sammelmeldungSchreiben, schluessel as eintragSchluessel } from "./meldungen.mjs";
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
 * Pruefzweige, eigene Commits, ihre noch offenen Reparaturen, ohne die Commits herausgenommener
 * Karten in Backlog) und liefert `{ commit }` oder `{ konflikt }` / `{ fehler }`. Ein Konflikt mit einem fremden Pruefzweig ist
 * ein Konflikt des Auftrags: Ohne ihn fehlten dessen Karten (Issue #2820).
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
 * `--request`: legt den Auftrag an. Rueckgabe `{ ergebnis }` mit `angelegt` (samt `id`, `kopf`,
 * `basis`), `offen` (samt `id` des offenen Auftrags), `voraussetzung` (samt `gruende`), `konflikt`
 * oder `fehler` (samt `grund`).
 */
export async function auftragAnlegen({ repoRoot, config, mergeProduction = false, rechner = RECHNER, jetzt = () => new Date(), melden = zeileAus, tracker = null }) {
  const fehlt = voraussetzungen(config, { wurzel: repoRoot });
  if (fehlt.length > 0) return { ergebnis: "voraussetzung", gruende: fehlt };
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
  return { ergebnis: "angelegt", id, kopf, basis: stand.commit, zweig, mergeProduction };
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

/** Der Inhalt der Merkdatei als `{ ids, konto, laufKonten }`; ohne Datei oder unlesbar leer. */
function merkdateiLesen(repoRoot) {
  try {
    const roh = JSON.parse(readFileSync(join(repoRoot, ...LAUF_IDS_DATEI.split("/")), "utf-8"));
    return { ids: liste(roh?.ids).filter(textMitInhalt), konto: textMitInhalt(roh?.konto) ? roh.konto : null, laufKonten: laufKontenAus(roh?.laufKonten) };
  } catch {
    return { ids: [], konto: null, laufKonten: {} };
  }
}

/** Schreibt die Merkdatei atomar. Ein Schreibfehler wird geschluckt: Die Meldung fehlt dann, falsch wird nichts. */
function merkdateiSchreiben(repoRoot, { ids, konto, laufKonten = {} }) {
  try {
    const pfad = join(repoRoot, ...LAUF_IDS_DATEI.split("/"));
    mkdirSync(dirname(pfad), { recursive: true });
    const zwischen = `${pfad}.${process.pid}.tmp`;
    // Ein angesagtes Konto bleibt nur, solange seine Lauf-ID gemerkt ist.
    const behalten = Object.fromEntries(Object.entries(laufKonten).filter(([id]) => ids.includes(id)));
    const daten = { ids, ...(konto ? { konto } : {}), ...(Object.keys(behalten).length > 0 ? { laufKonten: behalten } : {}) };
    writeFileSync(zwischen, `${JSON.stringify(daten, null, 2)}\n`, "utf-8");
    renameSync(zwischen, pfad);
  } catch {
    // Ohne Merken bleibt die Meldung dieses Laufs auf diesem Rechner unsichtbar.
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

/** Die gemerkten Herausnahmen, relativ zur Hauptkopie. */
export const HERAUSNAHMEN_DATEI = ".claude/publish-run-removed.json";

/** So viele Herausnahmen bleiben gemerkt; die aeltesten fallen heraus. */
const HERAUSNAHMEN_HOECHSTENS = 200;

/** Ein Eintrag `{ laufId, karte, patches }` mit Text-Werten, sonst `null`. */
function herausnahmeEintrag(roh) {
  const laufId = typeof roh?.laufId === "string" ? roh.laufId.trim() : "";
  const karte = roh?.karte === undefined || roh?.karte === null ? "" : String(roh.karte).trim();
  const patches = liste(roh?.patches).filter((p) => typeof p === "string" && p.trim() !== "").map((p) => p.trim());
  return laufId && karte ? { laufId, karte, patches } : null;
}

/** Die gemerkten Herausnahmen `[{ laufId, karte, patches }]` in Merkfolge; ohne Datei oder unlesbar keine. */
export function gemerkteHerausnahmen(repoRoot) {
  try {
    const roh = JSON.parse(readFileSync(join(repoRoot, ...HERAUSNAHMEN_DATEI.split("/")), "utf-8"));
    return liste(roh?.eintraege).map(herausnahmeEintrag).filter(Boolean);
  } catch {
    return [];
  }
}

/**
 * Merkt die Herausnahmen `eintraege` (`[{ karte, patches }]`) des Laufs `laufId`, bevor sie ans Board
 * gehen. Nur fuer Herausnahmen, die dieser Rechner selbst vornimmt. Ein Schreibfehler wird
 * geschluckt: Die Herausnahme zaehlt dann beim naechsten Auftrag nicht, der Commit wird erneut geprueft.
 */
export function herausnahmenMerken(repoRoot, laufId, eintraege) {
  const neu = liste(eintraege).map((e) => herausnahmeEintrag({ ...e, laufId })).filter(Boolean);
  if (neu.length === 0) return;
  const schluessel = (e) => `${e.laufId}\u0000${e.karte}`;
  const ersetzt = new Set(neu.map(schluessel));
  const alle = [...gemerkteHerausnahmen(repoRoot).filter((e) => !ersetzt.has(schluessel(e))), ...neu].slice(-HERAUSNAHMEN_HOECHSTENS);
  try {
    const pfad = join(repoRoot, ...HERAUSNAHMEN_DATEI.split("/"));
    mkdirSync(dirname(pfad), { recursive: true });
    const zwischen = `${pfad}.${process.pid}.tmp`;
    writeFileSync(zwischen, `${JSON.stringify({ eintraege: alle }, null, 2)}\n`, "utf-8");
    renameSync(zwischen, pfad);
  } catch {
    // Ohne Merken zaehlt die Herausnahme beim naechsten Auftrag nicht; falsch wird nichts.
  }
}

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
const auftragImZustand = (a) => ({ id: a.id, zweig: a.zweig, kopf: a.kopf, basis: a.basis, mergeProduction: a.mergeProduction, rechner: a.rechner, zeit: a.zeit });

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
 * Zweig bleibt stehen; die ID gilt trotzdem als beendet, der naechste Start raeumt den Rest.
 * Rueckgabe `{ geloescht }`.
 */
export function laufBeenden({ repoRoot, config, auftrag, melden = zeileAus, phase = null, grund = null }) {
  const zweig = auftrag.zweig ?? auftragZweig(config);
  const res = gitNetz(repoRoot, null, "push", "-q", `--force-with-lease=refs/heads/${zweig}:${auftrag.kopf}`, "origin", `:refs/heads/${zweig}`);
  const geloescht = res.status === 0;
  if (geloescht) git(repoRoot, "update-ref", "-d", verfolgungsRef(zweig));
  melden(geloescht ? t("zweigGeloescht", { zweig }) : t("zweigBewegt", { zweig, kopf: String(auftrag.kopf).slice(0, 12) }));
  const zustand = zustandLesen(repoRoot);
  const beendet = zustand.beendet.includes(auftrag.id) ? zustand.beendet : [...zustand.beendet, auftrag.id];
  zustandSchreiben(repoRoot, { ...zustand, beendet, ...(phase ? { phase } : {}), ...(grund ? { grund } : {}) });
  return { geloescht };
}

// --- Uebernehmen (E14: Phase `uebernommen`) ---

/**
 * `--resume`: uebernimmt den offenen Auftrag oder setzt ihn fort. Rueckgabe `{ ergebnis, zustand }`
 * mit `kein-auftrag`, `beendet` (die ID ist schon beendet; der Rest des Zweigs wird geraeumt),
 * `abgebrochen` (der Lauf endet), `nicht-begonnen` (eine Voraussetzung fehlt, samt `gruende`),
 * `unlesbar`, `lebt` (derselbe Auftrag laeuft noch: sein Puls ist juenger als 3 Minuten), `fortgesetzt`
 * (derselbe Auftrag steht schon im Zustand; der Neustart steht in `neustarts`) oder `uebernommen` (mit
 * der Endzeit im Zustand).
 */
export function auftragUebernehmen({ repoRoot, config, jetzt = () => new Date(), melden = zeileAus, rechner = RECHNER }) {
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
  // Ein lebender Lauf wird nicht ein zweites Mal gefahren (E9): `--resume` endet sofort.
  if (gleicherAuftrag && !auftrag.abbruch && veroeffentlichungsPulsLebt(vorher.puls, jetzt().getTime())) {
    melden(t("laufLebt", { id: auftrag.id, puls: vorher.puls }));
    return { ergebnis: "lebt", zustand: vorher };
  }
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
  const start = jetzt();
  const neu = { ...zustand, phase: "uebernommen", uebernommenAm: start.toISOString(), endzeit: endzeitBerechnen(laufGrenzen(config).endzeit, start).toISOString() };
  zustandSchreiben(repoRoot, neu);
  melden(t("auftragUebernommen", { id: auftrag.id, rechner: auftrag.rechner ?? "?", zeit: auftrag.zeit ?? "?", phase: neu.phase, merge: t(auftrag.mergeProduction ? "ja" : "nein") }));
  melden(t("grenzenGesetzt", { endzeit: neu.endzeit, deckel: laufGrenzen(config).kostenUsd }));
  return { ergebnis: "uebernommen", zustand: neu };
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

/**
 * Baut den Stand des Laufs (E8): ein Worktree auf `origin/<mainBranch>` nach dem Abruf, darauf per
 * Cherry-Pick die Commits aus dem Elternteil des Auftrags-Commits, die `origin/<mainBranch>` noch nicht
 * traegt (schon veroeffentlichte fallen ueber die Patch-Gleichheit weg), dann die Reparatur-Commits
 * des Laufs, zuletzt der Release-Commit wie bei der Pruefung je Karte. Rueckgabe `{ stand, quelle,
 * entfernen }`, `{ konflikt }` (mit Commit und Dateien) oder `{ fehler }`. `quelle` ist der
 * Fingerabdruck dessen, was gebaut wurde: gleich bei gleichem Stand, auch wenn der Commit neu ist.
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
  const kopf = gitOk(repoRoot, "rev-parse", basisRef);
  const reparaturen = liste(zustand.reparaturCommits).filter((c) => kp.commitDa(repoRoot, c));
  // Was die Phase `herausnehmen` aus dem Stand genommen hat, bleibt draussen (Issue #2706, E7).
  const eigene = await ohneHerausgenommene(repoRoot, [...kp.zuUebernehmen(repoRoot, basisRef, auftrag.basis), ...reparaturen], zustand);
  const raus = liste(zustand.herausgenommen).map((h) => h.karte);
  const quelle = [
    `${basisRef}=${kopf}`, `auftrag=${auftrag.basis}`, ...(reparaturen.length > 0 ? [`reparatur=${reparaturen.join(",")}`] : []), ...(raus.length > 0 ? [`raus=${raus.join(",")}`] : []),
  ].join(" ");
  worktreesAufraeumen(repoRoot, PRUEF_WORKTREE_PRAEFIX);
  const pfad = worktreeAnlegen({ repoRoot, stempel: `${Date.now()}-${process.pid}`, praefix: PRUEF_WORKTREE_PRAEFIX, ref: basisRef, spiegeln: false });
  const entfernen = () => worktreeEntfernen(pfad, repoRoot);
  try {
    const { eigenerKonflikt } = kp.zusammenfuehren(pfad, { repoRoot, basis: kopf, fremde: [], eigene, reparaturen: [], melden });
    if (eigenerKonflikt) {
      entfernen();
      const grund = eigenerKonflikt.fehler ?? t("konfliktDateien", { commit: String(eigenerKonflikt.commit).slice(0, 12), dateien: eigenerKonflikt.dateien.join(", ") });
      return { konflikt: t("standKonflikt", { haupt: mainBranch, grund }) };
    }
    const { release, fehler } = kp.releaseCommit(pfad, config?.release?.commands, { melden });
    if (fehler) {
      entfernen();
      return { fehler };
    }
    const commit = gitOk(pfad, "rev-parse", "HEAD");
    melden(t("standGebaut", { commit: commit.slice(0, 12), haupt: mainBranch, basis: kopf.slice(0, 12), n: eigene.length }));
    return { stand: { pfad, commit, basis: kopf, zweig: kp.eigenerPruefzweig(config, { rechner }), konflikt: [], release }, quelle, entfernen };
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

/** Startet die Pruefung je Karte, die waehrend des Laufs angefordert wurde, losgeloest (A2). */
function nachlaufStarten(repoRoot) {
  const night = fileURLToPath(new URL("../night.mjs", import.meta.url));
  const kind = spawn(nodeBinaer(), [night, "--card-check"], { cwd: repoRoot, detached: true, stdio: "ignore" });
  kind.on("error", () => {});
  kind.unref();
}

/** Die Umgebung der Schleife; fuer Tests ersetzbar. */
function schleifenUmgebung(umgebung, { repoRoot, config, melden, kp }) {
  const u = {
    jetzt: Date.now,
    schlafe: (ms) => new Promise((weiter) => setTimeout(weiter, ms)),
    pulsSchlafe: (ms) => new Promise((weiter) => setTimeout(weiter, ms).unref()),
    pulsMs: PULS_MS, sperreTakt: SPERRE_TAKT_MS, stoerungMs: STOERUNG_WARTEN_MS, kontingentMs: VORFLUG_ENGPASS_WARTEZEIT_MS,
    pid: process.pid, lebt: undefined, pruefUmgebung: {},
    nachlaufStarten: () => nachlaufStarten(repoRoot),
    teileBeenden: () => kp.laufendeTeileBeenden({ repoRoot, config, melden }),
    // Das Board der Phase herausnehmen (Issue #2706): Karten lesen, kommentieren, nach Backlog ziehen.
    tracker: async (cfg) => (await import("../board/adapter.mjs")).resolveTracker(cfg),
    ...umgebung,
  };
  // Beim Pruefen entsteht keine Reparaturkarte: Reparieren ist die Phase `reparieren` des Laufs.
  u.pruefen ??= (stand, { again }) => kp.standPruefen({ repoRoot, config, stand, melden, again, umgebung: { reparatur: async () => [], ...u.pruefUmgebung } });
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
    const { nachlauf } = kp.sperreDesLaufsFreigeben(repoRoot, u.pid);
    if (!nachEnde || !nachlauf) return;
    melden(t("nachlaufStartet"));
    u.nachlaufStarten();
  };
  const ende = (ausgangRoh, detailRoh) => {
    // Nach dem Veroeffentlichen endet jeder andere Ausgang ohne Pull Request (Issue #2710): veroeffentlicht ist schon.
    const nachher = ausgangRoh !== "veroeffentlicht" && ausgangRoh !== OHNE_PR && Boolean(zustandLesen(repoRoot).veroeffentlicht);
    const ausgang = nachher ? OHNE_PR : ausgangRoh;
    const detail = nachher ? `${benannt("ausgang", ausgangRoh)}: ${detailRoh ?? ""}`.trim() : detailRoh;
    schreiben({ phase: "beendet", ausgang, ausgangDetail: detail ?? null, endeAm: iso() });
    melden(endeZeile(ausgang, detail));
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
    if (gebaut.konflikt) return ende("konflikt", gebaut.konflikt);
    let ergebnis;
    try {
      ergebnis = gebaut.fehler
        ? { pruefung: { ergebnis: "nicht-geprueft", ursache: gebaut.fehler, rot: [] }, art: "stoerung" }
        : await pruefenUndWiederholen(gebaut.stand);
    } finally {
      gebaut.entfernen?.();
    }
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
// des Tages. Je Ursache zaehlen Schluessel und Fingerabdruck (E6): Gleich nach einer Reparatur heisst
// unbewegt, und genau ein weiterer Versuch laeuft mit dem Modell der Stufe `schwer`; ist auch er
// unbewegt, ist die Ursache nicht reparierbar und geht an die Phase `herausnehmen`.

/** Die Restzeit eines Reparaturlaufs in Minuten; jeder Versuch beginnt mit vollem Rahmen. */
export const REPARATUR_FRIST_MIN = 60;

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
    const meldung = eintragBewerten(eintrag, offen);
    if (meldung) meldungen.push(meldung);
    (eintrag.abbruch === "unbewegt" ? nichtReparierbar : zuReparieren).push({ offen, eintrag });
  }
  return { eintraege: neu, zuReparieren, nichtReparierbar, meldungen };
}

/**
 * Bewertet den Eintrag `eintrag` gegen den Fund `offen` (E6) und aendert ihn: Fingerabdruck, und
 * nach einem Versuch bewegt, unbewegt oder nicht reparierbar (`abbruch: "unbewegt"`). Rueckgabe die
 * Protokollzeile, ohne Versuch davor `null`.
 */
function eintragBewerten(eintrag, offen) {
  const vorher = eintrag.nachVersuch ?? null;
  eintrag.fingerabdruck = fingerabdruck(offen);
  if (eintrag.abbruch === "unbewegt") return null;
  eintrag.abbruch = null;
  if (vorher === null) return null;
  if (vorher !== eintrag.fingerabdruck) {
    Object.assign(eintrag, { stark: false, staerkerFaellig: false });
    return t("repBewegt", { ursache: offen.ursache, vorher, nachher: eintrag.fingerabdruck });
  }
  if (!eintrag.stark) {
    eintrag.staerkerFaellig = true;
    return t("repUnbewegt", { ursache: offen.ursache, fingerabdruck: eintrag.fingerabdruck });
  }
  Object.assign(eintrag, { abbruch: "unbewegt", staerkerFaellig: false });
  return t("repNichtReparierbar", { ursache: offen.ursache, versuche: versucheText(eintrag.versuche) });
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
 * zurueck: Die Runde des Laufs zaehlt nicht in den Rahmen des Tages. Rueckgabe die Kosten der Runde in USD.
 */
function statusZurueck(kp, repoRoot, vorher) {
  const nach = kp.statusLesen(repoRoot);
  const neu = { ...nach, kreislauf: { ...nach.kreislauf, zeitMs: vorher.kreislauf?.zeitMs ?? 0, laeuft: null } };
  for (const feld of ["reparaturCommits", "kosten"]) {
    if (vorher[feld] === undefined) delete neu[feld];
    else neu[feld] = vorher[feld];
  }
  kp.statusSchreiben(repoRoot, neu);
  return Math.max(0, (Number(nach.kosten?.kostenSumme) || 0) - (Number(vorher.kosten?.kostenSumme) || 0));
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
    kosten = statusZurueck(kp, repoRoot, vorher);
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
  versuche: eintrag.versuche, fingerabdruck: eintrag.fingerabdruck, abbruch: "unbewegt", ...(offen.codeanalyse ? { codeanalyse: offen.codeanalyse } : {}),
});

/**
 * Die Phase `reparieren` (Issue #2705, Plan #2642, A2, E6, E11): Runde um Runde die offenen Ursachen
 * aus dem Zustand bewerten, ihre Reparaturkarten anlegen und mit `einVersuch` reparieren, bis die
 * volle Pruefung gruen ist, eine Ursache nicht reparierbar ist oder die Pruefung etwas anderes als
 * einen echten Fehler zeigt. Eine bewegte Ursache wird ohne feste Hoechstzahl weiter repariert.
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
  // Ein Fund KRITISCH wird nicht repariert, sondern herausgenommen (E4, Fachplan #2635, Kriterium 6) —
  // nur vor dem Veroeffentlichen: Danach wird nichts mehr herausgenommen, auch er wird repariert (E12).
  const nachher = Boolean(zustand.veroeffentlicht);
  const kritisch = nachher ? [] : offene.filter(kritischVon);
  if (kritisch.length > 0) return kritischHeraus(repoRoot, kritisch, melden);
  const b = bewerten(zustand.ursachen, offene);
  for (const zeile of b.meldungen) melden(zeile);
  zustandSchreiben(repoRoot, { ...zustand, ursachen: b.eintraege });
  if (b.nichtReparierbar.length > 0 && nachher) return ende(OHNE_PR, t("grundAuslieferungUnbewegt", { funde: fundeText(b.nichtReparierbar.map(({ offen }) => offen)) }));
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
 * Die Karten der Befunde KRITISCH der Sicherheitspruefung (`KRITISCH: <Klasse> in <Datei>`): je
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
  return t("rausUnbewegt", { ursache: e.ursache, versuche: versucheText(e.versuche) });
}

/**
 * Probiert in `pfad`, ob `commits` auf `basis` passen: `null`, sonst die Rueckgabe des Konflikts aus
 * `zusammenfuehren` (`{ commit, dateien }` oder `{ fehler }`). Der Worktree steht danach wieder auf `basis`.
 */
function probe(kp, pfad, { repoRoot, basis, commits, melden }) {
  const { eigenerKonflikt } = kp.zusammenfuehren(pfad, { repoRoot, basis, fremde: [], eigene: commits, reparaturen: [], melden });
  gitOk(pfad, "reset", "-q", "--hard", basis);
  return eigenerKonflikt;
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
 * `{ konflikt }`, wenn ein Commit ohne Karte nicht passt.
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
      const konflikt = probe(kp, pfad, { repoRoot, basis, commits: kandidaten.filter((c) => !weg.includes(c)), melden });
      if (!konflikt) return { raus, weg, kartenJe };
      const betroffen = konflikt.commit ? (kartenJe.get(konflikt.commit) ?? []) : [];
      if (betroffen.length === 0) {
        const grund = konflikt.fehler ?? t("konfliktDateien", { commit: String(konflikt.commit).slice(0, 12), dateien: konflikt.dateien.join(", ") });
        return { konflikt: t("standKonflikt", { haupt: mainBranch, grund }) };
      }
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
 * Die Verursacher-Karten aller Eintraege mit ihrem Grund und die Reparaturkarten der Eintraege:
 * `{ raus }` (Karte -> Grund), oder `{ ohne }` mit dem ersten Eintrag, der keiner Karte zuzuordnen ist.
 */
function verursacherRaus(repoRoot, zustand, eintraege) {
  const raus = new Map();
  const zuerst = new Map();
  for (const e of eintraege) {
    const karten = verursacherVon(repoRoot, zustand, e);
    if (!karten) return { ohne: e };
    zuerst.set(e, karten[0]);
    for (const k of karten) if (!raus.has(k)) raus.set(k, verursacherGrund(e));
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
  zustandSchreiben(repoRoot, {
    ...zustandLesen(repoRoot), phase: "pruefen", herausgenommen: [...liste(zustand.herausgenommen), ...neu], nichtReparierbar: [], offeneUrsachen: [],
    reparaturCommits: liste(zustand.reparaturCommits).filter((c) => !ohne.has(c)), ursachen,
  });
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
  if (bestimmt.konflikt) return ende("konflikt", bestimmt.konflikt);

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
// Frist (10 Minuten) und Kostenzaehler gelten ueber alle Versuche des Anlaufs; die Kosten zaehlen auch
// zu `kosten.usd` des Laufs. Der Zustand traegt `codeReview` mit dem Ergebnis des juengsten Versuchs,
// `anlauf` (`kennung`, `commit`, `beginn`, `kosten`, `versuche`) und `laeufe` (je Versuch ein Eintrag).

/** Die Frist des Code-Reviews je Anlauf; SYNC: CODE_REVIEW_FRIST_MIN in kit/night/codereview.mjs. */
export const CODE_REVIEW_FRIST_MS = 10 * 60_000;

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
  const versuch = { repoRoot, config, melden, u, kp, wache, stand: { commit, basis: basis.stdout.trim() }, anlauf, fristEnde: Date.parse(anlauf.beginn) + CODE_REVIEW_FRIST_MS };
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

/**
 * Die Phase `veroeffentlichen` (Issue #2709): haelt `enthalten` und `spaeterFertig` fest, ruft
 * `publish-run` und beendet den Lauf, mit `merge production` weiter mit `auslieferung` (Phase
 * `auslieferung`, Issue #2710). Rueckgabe `{ ergebnis }` mit `beendet` (samt `ausgang`:
 * `veroeffentlicht`, `urteil` fuer ein Urteil am Endstand, das nicht `gruen` ist, `umgebung` fuer
 * einen abgewiesenen Push, `abbruch`), `pruefen` (Phase `pruefen`: der Hauptzweig ist weitergegangen
 * oder der Stand ist nicht mehr gruen) oder `kein-auftrag`.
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
  // Das Code-Review laeuft einmal je Anlauf am Endstand, unmittelbar vor `publish-run` (Issue #2845, Plan #2837 E8).
  const review = await codeReviewAmEndstand({ repoRoot, config, melden, u, kp, wache });
  if (review) return review;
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
async function fortsetzen({ repoRoot, config, melden, jetzt, rechner, umgebung, phasen: { schleife, ...phasen }, wachhalten, zeitplan }) {
  const { ergebnis, zustand } = auftragUebernehmen({ repoRoot, config, jetzt, melden, rechner });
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
 * ein lebender Lauf behaelt ihn. Rueckgabe der Exit-Code.
 */
async function ohneLauf(ergebnis, eigener, a) {
  if (eigener && ergebnis !== "lebt") await zeitplanEntfernen(eigener, a);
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
 * beruehrt der Lauf keinen Zeitplan, `night.mjs` reicht `ZEITPLAN_ECHT` herein.
 * Liefert den Exit-Code: 0 bei Erfolg, nach dem Veroeffentlichen und ohne Auftrag, 1 bei einem
 * offenen Auftrag neben `--request`, einer fehlenden Voraussetzung, einem Konflikt, einem Ende ohne
 * Veroeffentlichung ausser dem Abbruch, oder einem Fehler.
 */
export async function veroeffentlichungslauf(args, {
  repoRoot, config, melden = zeileAus, jetzt = () => new Date(), rechner = RECHNER, schleife = pruefSchleife, reparierenPhase = reparieren,
  herausnehmenPhase = herausnehmen, veroeffentlichenPhase = veroeffentlichen, auslieferungPhase = ausliefern, wachhalten = wachhaltenStarten, umgebung = {},
  zeitplan = null,
}) {
  try {
    // Abbruch, Uebernehmen, Abbruchpruefung und Ende lesen und uebertragen synchron (Issue #2910).
    await netzBereit();
    if (args.abbrechen) return abbruchSetzen({ repoRoot, config, jetzt, melden }).ergebnis === "fehler" ? 1 : 0;
    if (args.fortsetzen) {
      const phasen = { schleife, reparieren: reparierenPhase, herausnehmen: herausnehmenPhase, gruen: veroeffentlichenPhase, auslieferung: auslieferungPhase };
      return await fortsetzen({ repoRoot, config, melden, jetzt, rechner, umgebung, phasen, wachhalten, zeitplan });
    }
    const r = await auftragAnlegen({ repoRoot, config, mergeProduction: Boolean(args.mergeProduction), rechner, jetzt, melden });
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
// `ausgangDetail`, `veroeffentlicht` (der Commit), `enthalten` und `spaeterFertig` (Karten),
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
    if (ausgang === OHNE_PR) {
      was.push(t("poOhnePullRequest"));
      handlungen.push(t("poSchritt_ohnePullRequest"));
    } else if (zustand.pullRequest) {
      was.push(t("poProduktionBereit"));
      handlungen.push(t("poProduktionBestaetigen"));
    }
  } else {
    was.push(t(`poNicht_${ausgang}`));
    handlungen.push(t(`poSchritt_${ausgang}`));
  }
  return { was: was.join(" "), handlungen };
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
 * Autor-Modelle, Dauer und Kosten des letzten Versuchs, fruehere Versuche als Zahl. Ohne Code-Review keine.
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
  return z;
}

/** Die Zeile `Ergebnis:` der Einzelheiten. */
function ergebnisZeile(ausgang) {
  if (ausgang === "veroeffentlicht") return t("kErgebnisVeroeffentlicht");
  if (ausgang === OHNE_PR) return t("kErgebnisOhnePullRequest");
  return t("kErgebnisNicht", { ausgang: benannt("ausgang", ausgang) });
}

/** Die Einzelheiten fuer den Support an `karte`. */
function meldungEinzelheiten(karte, zustand, ausgang, { haupt }) {
  const auftrag = zustand.auftrag ?? {};
  const veroeffentlicht = ausgang === "veroeffentlicht" || ausgang === OHNE_PR;
  const z = [ergebnisZeile(ausgang)];
  const grund = zustand.ausgangDetail ?? (veroeffentlicht ? null : zustand.grund);
  if (grund) z.push(t("kGrund", { grund }));
  if (veroeffentlicht && zustand.veroeffentlicht) z.push(t("kStand", { commit: zustand.veroeffentlicht }));
  if (zustand.laufRechner) z.push(t("kRechner", { rechner: zustand.laufRechner }));
  if (auftrag.id) z.push(`${markerName("laufId", prozessSprache())} ${auftrag.id}`);
  if (auftrag.rechner || auftrag.zeit) z.push(t("kAuftrag", { rechner: auftrag.rechner ?? "?", zeit: auftrag.zeit ?? "?" }));
  const enthalten = sortiert(liste(zustand.enthalten));
  z.push(t("kEnthalten", { karten: kartenListe(enthalten) }), ...herausgenommenZeilen(karte, zustand));
  const spaeter = sortiert(liste(zustand.spaeterFertig)).filter((k) => !enthalten.includes(k));
  if (spaeter.length > 0) z.push(t("kSpaeter", { karten: kartenListe(spaeter) }));
  z.push(t("kRunden", { runden: Number(zustand.runde) || 0 }), t("kReparaturen", { karten: kartenListe(sortiert(liste(zustand.reparaturen))) }));
  const dauer = dauerText(zustand.uebernommenAm, zustand.endeAm);
  if (dauer) z.push(t("kDauer", { dauer }));
  z.push(t("kKosten", { usd: (Number(zustand.kosten?.usd) || 0).toFixed(2) }), ...codeReviewZeilen(zustand), ...verlaufZeilen(zustand));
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

/** Die Bestaetigung der Uebernahme (E10): Rechner und Lauf-ID, fuer den PO nichts zu tun. */
export function uebernahmeText({ id, rechner, karten = [], zeit = null, auftragRechner = null, auftragZeit = null }) {
  const z = [t("kRechner", { rechner }), `${markerName("laufId", prozessSprache())} ${id}`];
  if (auftragRechner || auftragZeit) z.push(t("kAuftrag", { rechner: auftragRechner ?? "?", zeit: auftragZeit ?? "?" }));
  if (zeit) z.push(t("kUebernommen", { zeit }));
  z.push(t("kEnthalten", { karten: kartenListe(sortiert(karten)) }));
  return meldungBauen({
    kopf: markerName("veroeffentlichungslauf", prozessSprache()),
    was: t("poUebernommen", { rechner }),
    handlungen: [],
    einzelheiten: z.join("\n"),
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
 * Kommentar derselben Lauf-ID wird ersetzt, sonst angelegt — nie ein zweiter. Rueckgabe
 * `unveraendert`, `ersetzt` oder `angelegt`.
 */
async function laufKommentarSchreiben(tracker, karte, id, body) {
  const vorhanden = (await tracker.kommentareStreng(karte)).filter((c) => istLaufKommentar(c.body, id));
  if (vorhanden.some((c) => vergleichbar(c.body) === vergleichbar(body))) return { ergebnis: "unveraendert" };
  if (vorhanden.length > 0 && vorhanden.at(-1).id != null) {
    await tracker.ersetzeKommentar(karte, vorhanden.at(-1).id, body);
    return { ergebnis: "ersetzt" };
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
 * Bestaetigt die Uebernahme eines Auftrags an den enthaltenen Karten (E10): ein Kommentar
 * `## Veröffentlichungslauf` mit Rechner und Lauf-ID, den die Abschlussmeldung spaeter ersetzt.
 * Rueckgabe wie `meldungSchreiben`.
 */
export async function uebernahmeBestaetigen(tracker, angaben) {
  return anKarten(tracker, sortiert(liste(angaben.karten)), angaben.id, () => uebernahmeText(angaben));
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
