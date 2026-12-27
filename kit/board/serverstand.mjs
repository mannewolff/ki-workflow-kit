// SPDX-License-Identifier: MIT
/**
 * board/serverstand.mjs — der Stand des Servers auf eigenen Kennungen im Repository des Projekts
 * (Issue #3801, Plan #3796 E13, E14, E15, E19).
 *
 * Der Server schreibt seinen Stand als Datei `serverstand.json` in einen Commit ohne Eltern und
 * schiebt ihn mit Ersetzen auf `refs/kit/server/<rechner>/status`, den Kopf seines `mainBranch`
 * daneben auf `refs/kit/server/<rechner>/stand`. Kennungen ausserhalb von `refs/heads` stossen
 * keinen Workflow an; ein Zweig wird nie beschrieben. Der eigene Rechner und die App holen und
 * lesen den Stand mit demselben Modul und berechnen daraus, ob der Server stumm ist.
 *
 * Kit, Hook und App nutzen dieses Modul (E19): Es laedt nur `node:*`, die Rechnerkennung aus
 * `./rechner.mjs`, die Pruefungen der Hauptkopie aus `./arbeitskopie.mjs` und die Texte; kein
 * Pro-Teil, nichts aus kit/night/. Eine Ablehnung durch das Repository ist kein Abbruch (E14):
 * `standSchreiben` meldet `{ ok: false, grund }` und wirft nie.
 *
 * `kopieVorziehen` (Issue #3810, E17, E20) zieht die Hauptkopie am eigenen Rechner auf den Stand des
 * Servers vor, nur als Fast-Forward: Es ueberschreibt nichts und schreibt keinen Commit neu. Die
 * Kennungen beschreibt jeder mit Schreibrecht am Repository; uebernommen wird darum nur ein Stand, den
 * der Server unterschrieben hat oder der auf dem Hauptzweig von `origin` liegt (Issue #3859).
 *
 * Ein Teil von kit/board.mjs. Dieser Teil importiert nie aus dem Einstieg: Der Einstieg laedt
 * die Teile, ein Rueckimport waere ein Zyklus.
 *
 * QUELLE DER WAHRHEIT: Diese Datei wird im Kit-Repo (claude-workflow-kit) gepflegt.
 * Aenderungen ausschliesslich hier vornehmen, danach `node tools/sync-blobs.mjs`.
 */

import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";

import { GIT_OHNE_HOOKS, gitReste, hauptkopieVonWorktree, KARTENPRUEFUNG_DATEI, lockPid, prozessLaeuft, UMSETZUNG_LOCK } from "./arbeitskopie.mjs";
import { mitEnglischenNamen } from "./config-namen.mjs";
import { text } from "./namen.mjs";
import { rechnerErmitteln, rechnerKennung } from "./rechner.mjs";

// Die Texte an den Menschen liegen unter kit/texte/board-serverstand.mjs.
import { TEXTE } from "../texte/board-serverstand.mjs";

export { TEXTE };

/** Ein Text dieses Teils in der Projektsprache. */
const t = (schluessel, werte) => text(TEXTE, schluessel, werte);

/** Der Name der Datei im Baum des Stand-Commits. */
export const STAND_DATEI = "serverstand.json";

/** Die Zustaende des Servers (E13). */
export const ZUSTAENDE = Object.freeze(["arbeitet", "wartet", "bereit", "steht"]);

/**
 * Der Vermerk des letzten Schreibens (Issue #3802, E14): `{ ok, grund, zeit, rechner }` aus der Probe von
 * `pacer install` und aus jedem Schreiben des Taktgebers. `doctor` liest ihn und nennt eine Ablehnung
 * als Mangel; lokaler Zustand wie `.claude/taktgeber.json`, nie im Repository.
 */
export const ERGEBNIS_DATEI = ".claude/serverstand-ergebnis.json";

// Ein git-Aufruf des Stands wartet nie auf eine Eingabe und haengt nicht laenger als eine Minute: Er
// laeuft im Durchgang und im Puls eines Laufs, an denen niemand sitzt (Issue #3802).
const GIT_FRIST_MS = 60_000;

/** So lange darf das Holen vor einer Sitzung hoechstens dauern (Issue #3810): Ein haengendes Netz haelt sie nicht auf. */
export const VORZIEHEN_FRIST_MS = 10_000;

/** Der Zuschlag zur doppelten Taktlaenge, ab dem der Server als stumm gilt (E15). */
const STUMM_ZUSCHLAG_MIN = 10;

/**
 * Die Einstellungen von git zur Unterschrift (Issue #3859), nur in der git-Config des Rechners, nie im
 * Repository: auf dem Server der Pfad seines privaten SSH-Schluessels, am eigenen Rechner der Abdruck
 * (`SHA256:…`) des Schluessels, dem er vertraut.
 */
const SCHLUESSEL_EINSTELLUNG = "kit.serverSigningKey";
const VERTRAUT_EINSTELLUNG = "kit.serverSigner";

// Der Stand-Commit traegt eine feste Kennung: Ein Server ohne eingerichtete git-Identitaet
// schreibt sonst nicht, und der Commit gehoert dem Kit, nicht dem Menschen am Rechner.
const KIT_IDENTITAET = Object.freeze({
  GIT_AUTHOR_NAME: "claude-workflow-kit",
  GIT_AUTHOR_EMAIL: "kit@localhost",
  GIT_COMMITTER_NAME: "claude-workflow-kit",
  GIT_COMMITTER_EMAIL: "kit@localhost",
});

/**
 * git im Verzeichnis `cwd`, mit optionaler Eingabe und Umgebung: gibt die Ausgabe zurueck, wirft
 * bei einem Exitcode ungleich 0 mit der Fehlerausgabe von git. `bis` (Millisekunden der Uhr) begrenzt
 * alle Aufrufe zusammen; danach scheitert jeder weitere sofort.
 */
function gitAufruf(cwd, { bis = Infinity } = {}) {
  return (args, { eingabe, umgebung } = {}) => {
    const res = spawnSync("git", args, {
      cwd,
      encoding: "utf-8",
      input: eingabe,
      timeout: Math.max(1, Math.min(GIT_FRIST_MS, bis - Date.now())),
      env: { ...process.env, GIT_TERMINAL_PROMPT: "0", ...umgebung },
    });
    if (res.error) throw res.error;
    if (res.status !== 0) throw new Error((res.stderr || res.stdout || "").trim() || `git ${args[0]}: Exitcode ${res.status}`);
    return res.stdout ?? "";
  };
}

/** Der Rechner, dessen Stand gemeint ist: `pacer.machine`, sonst dieser Rechner. */
function rechnerFuer(config, cwd) {
  const machine = mitEnglischenNamen(config ?? {})?.pacer?.machine;
  if (typeof machine === "string" && machine.trim() !== "") return machine.trim();
  return rechnerErmitteln({ repoRoot: cwd });
}

/** Die beiden eigenen Kennungen eines Rechners, in der Form des Zweignamens (`rechnerKennung`). */
export function serverKennungen(rechner) {
  const basis = `refs/kit/server/${rechnerKennung(rechner)}`;
  return { status: `${basis}/status`, stand: `${basis}/stand` };
}

/** Ein Wert oder `null`, wenn er fehlt. */
const oderNull = (wert) => wert ?? null;

/**
 * Der Stand des Servers (E13): Zeit, Takt in Minuten, Zustand, Karte in Arbeit, zuletzt
 * abgeschlossene Karte mit Ergebnis, letztes Ergebnis der Pruefung je Karte, Wartegrund mit
 * Zeitpunkt und naechstem Versuch, Projekte des Rechners. Fehlende Angaben sind `null`, die
 * Projekte eine leere Liste. Ein unbekannter Zustand ist ein Fehler des Aufrufers und wirft.
 */
export function standBauen({
  jetzt = new Date(),
  takt = null,
  zustand,
  karteInArbeit,
  zuletztAbgeschlossen,
  kartenpruefung,
  warten,
  projekte = [],
} = {}) {
  if (!ZUSTAENDE.includes(zustand)) throw new TypeError(`serverstand: unbekannter Zustand ${JSON.stringify(zustand)}`);
  return {
    zeit: new Date(jetzt).toISOString(),
    takt: oderNull(takt),
    zustand,
    karteInArbeit: oderNull(karteInArbeit),
    zuletztAbgeschlossen: oderNull(zuletztAbgeschlossen),
    kartenpruefung: oderNull(kartenpruefung),
    warten: oderNull(warten),
    projekte: [...projekte],
  };
}

/**
 * Das letzte Ergebnis der Pruefung je Karte auf diesem Rechner fuer den Stand (Issue #3811, E13), aus
 * ihrer Statusdatei: `{ nummer, ergebnis, zeit }` der juengsten beendeten Pruefung, `nummer` die letzte
 * ihrer Karten oder `null`. Ohne lesbare Datei oder ohne Ergebnis `null`.
 */
export function kartenpruefungLesen(cwd) {
  try {
    const { pruefungen } = JSON.parse(readFileSync(join(cwd, ...KARTENPRUEFUNG_DATEI.split("/")), "utf-8"));
    const letzte = pruefungen.findLast((p) => p?.ergebnis && p.ende);
    return letzte ? { nummer: letzte.pakete?.at(-1) ?? null, ergebnis: letzte.ergebnis, zeit: letzte.ende } : null;
  } catch {
    return null;
  }
}

/** Eine Einstellung aus der git-Config des Rechners, `null`, wenn sie fehlt. */
function gitEinstellung(git, name, ...art) {
  try {
    return git(["config", ...art, "--get", name]).trim() || null;
  } catch {
    return null;
  }
}

/** Das Ende des Commit-Texts: Es bindet die Unterschrift an den Rechner und an den Kopf, den er meldet. */
const herkunftsZeilen = (kennung, kopf) => `Rechner: ${kennung}\nKopf: ${kopf}`;

/**
 * Legt den Stand als Commit ohne Eltern an, im Baum nur `serverstand.json`; gibt seinen Hash. Mit
 * `kit.serverSigningKey` ist er unterschrieben; ein unbrauchbarer Schluessel laesst ihn scheitern.
 */
function standCommit(git, stand, { kennung, kopf }) {
  const blob = git(["hash-object", "-w", "--stdin"], { eingabe: `${JSON.stringify(stand, null, 2)}\n` }).trim();
  const baum = git(["mktree"], { eingabe: `100644 blob ${blob}\t${STAND_DATEI}\n` }).trim();
  const schluessel = gitEinstellung(git, SCHLUESSEL_EINSTELLUNG, "--type=path");
  const [vorweg, unterschrift] = schluessel ? [["-c", "gpg.format=ssh", "-c", `user.signingkey=${schluessel}`], "-S"] : [[], "--no-gpg-sign"];
  const nachricht = [`serverstand ${stand.zeit}`, ...(kopf ? [herkunftsZeilen(kennung, kopf)] : [])].join("\n\n");
  return git([...vorweg, "commit-tree", unterschrift, baum, "-m", nachricht], { umgebung: KIT_IDENTITAET }).trim();
}

/** Der Kopf von `zweig`, oder `null`, wenn es ihn hier nicht gibt. */
function kopfVon(git, zweig) {
  try {
    return git(["rev-parse", "--verify", "--quiet", `refs/heads/${zweig}^{commit}`]).trim();
  } catch {
    return null;
  }
}

/**
 * Schreibt `stand` auf `refs/kit/server/<rechner>/status` und den Kopf von `mainBranch` auf
 * `refs/kit/server/<rechner>/stand`, beide mit Ersetzen und in einem Push; kein Zweig unter
 * `refs/heads` wird beruehrt. Rueckgabe `{ ok: true, rechner, status, kopf }` oder
 * `{ ok: false, rechner, grund }`; geworfen wird nie (E14).
 */
export function standSchreiben({ stand, config, cwd = process.cwd(), rechner, git = gitAufruf(cwd) } = {}) {
  const name = rechner ?? rechnerFuer(config, cwd);
  const kennungen = serverKennungen(name);
  const kennung = rechnerKennung(name);
  const abgelehnt = (grund) => ({ ok: false, rechner: kennung, grund });
  // Nur an der Wurzel eines Repositories (Issue #3802): Ein Ordner darin, etwa ein Wegwerf-Ordner unter
  // einem fremden Projekt, schriebe sonst in das Repository darueber.
  // Ohne Repository auf einem Server gibt es nichts abzulehnen: `ohneOrigin` haelt den Fall aus dem Vermerk.
  if (!istWurzel(git, cwd)) return { ...abgelehnt(t("keineWurzel")), ohneOrigin: true };
  try {
    git(["remote", "get-url", "origin"]);
  } catch {
    return { ...abgelehnt(t("keinOrigin")), ohneOrigin: true };
  }
  const kopf = kopfVon(git, config?.mainBranch || "main");
  let status;
  try {
    status = standCommit(git, stand, { kennung, kopf });
  } catch (e) {
    return abgelehnt(t("nichtGebaut", { fehler: e.message }));
  }
  const refspecs = [`+${status}:${kennungen.status}`];
  if (kopf) refspecs.push(`+${kopf}:${kennungen.stand}`);
  try {
    git(["push", "--quiet", "origin", ...refspecs]);
  } catch (e) {
    return abgelehnt(t("abgelehnt", { ref: kennungen.status, fehler: e.message }));
  }
  // Dieselben Kennungen auch hier (Issue #3802): `pacer status` liest den Stand auf dem Server lokal.
  try {
    git(["update-ref", kennungen.status, status]);
    if (kopf) git(["update-ref", kennungen.stand, kopf]);
  } catch {
    // Der Stand liegt auf origin; die lokale Kopie holt `standHolen` beim naechsten Mal.
  }
  return { ok: true, rechner: kennung, status, kopf };
}

/** Ist `cwd` die Wurzel seines Repositories? Ohne Repository nein. */
function istWurzel(git, cwd) {
  try {
    return realpathSync(git(["rev-parse", "--show-toplevel"]).trim()) === realpathSync(cwd);
  } catch {
    return false;
  }
}

/**
 * Vermerkt das Ergebnis eines Schreibens in `ERGEBNIS_DATEI` (Issue #3802, E14), ueber eine
 * Zwischendatei ersetzt. Ein Fehler beim Vermerken haelt nichts an. Rueckgabe der Vermerk, `null` ohne
 * Versuch.
 */
export function ergebnisVermerken(cwd, ergebnis, jetzt = new Date()) {
  // Ohne origin oder ausserhalb der Wurzel eines Repositories wurde nichts versucht: kein Vermerk.
  if (ergebnis?.ohneOrigin) return null;
  const vermerk = { ok: ergebnis?.ok === true, grund: ergebnis?.ok === true ? null : (ergebnis?.grund ?? null), zeit: new Date(jetzt).toISOString(), rechner: ergebnis?.rechner ?? null };
  const ziel = join(cwd, ...ERGEBNIS_DATEI.split("/"));
  try {
    mkdirSync(dirname(ziel), { recursive: true });
    writeFileSync(`${ziel}.${process.pid}.tmp`, `${JSON.stringify(vermerk, null, 2)}\n`, "utf-8");
    renameSync(`${ziel}.${process.pid}.tmp`, ziel);
  } catch {
    // ohne Vermerk: doctor nennt dann nichts, der Stand selbst ist davon unberuehrt
  }
  return vermerk;
}

/** Der Vermerk aus `ERGEBNIS_DATEI`, `null` ohne Datei oder bei unlesbarem Inhalt. */
export function ergebnisLesen(cwd, liesDatei = (pfad) => readFileSync(pfad, "utf-8")) {
  try {
    const vermerk = JSON.parse(liesDatei(join(cwd, ...ERGEBNIS_DATEI.split("/"))));
    return vermerk && typeof vermerk === "object" && typeof vermerk.ok === "boolean" ? vermerk : null;
  } catch {
    return null;
  }
}

/**
 * Der Schreiber des Taktgebers und seiner Laeufe (Issue #3802): `(felder, jetzt)` baut aus den Feldern
 * des Stands mit Takt aus `pacer.intervalMinutes` und dem Projekt den Stand, schreibt ihn und vermerkt
 * das Ergebnis in `ERGEBNIS_DATEI`. Rueckgabe das Ergebnis von `standSchreiben`; geworfen wird nie.
 */
export function standSchreiber({ cwd = process.cwd(), config, rechner } = {}) {
  const takt = mitEnglischenNamen(config ?? {})?.pacer?.intervalMinutes ?? null;
  const projekte = [basename(cwd)];
  return (felder, jetzt = new Date()) => {
    let stand;
    try {
      stand = standBauen({ projekte, kartenpruefung: kartenpruefungLesen(cwd), ...felder, jetzt, takt });
    } catch (e) {
      return { ok: false, rechner: null, grund: t("nichtGebaut", { fehler: e.message }) };
    }
    const ergebnis = standSchreiben({ stand, config, cwd, rechner });
    ergebnisVermerken(cwd, ergebnis, jetzt);
    return ergebnis;
  };
}

/**
 * Probe fuer `pacer install` (E14): schreibt einmal einen Stand `bereit` mit dem Takt aus
 * `pacer.intervalMinutes` und meldet `{ ok, grund }`, ohne origin dazu `ohneOrigin`.
 */
export function standSchreibenProbe({ config, cwd = process.cwd(), rechner, jetzt = new Date(), git } = {}) {
  const takt = mitEnglischenNamen(config ?? {})?.pacer?.intervalMinutes ?? null;
  const stand = standBauen({ jetzt, takt, zustand: "bereit" });
  const ergebnis = standSchreiben({ stand, config, cwd, rechner, ...(git ? { git } : {}) });
  return { ok: ergebnis.ok, grund: ergebnis.ok ? null : ergebnis.grund, ...(ergebnis.ohneOrigin ? { ohneOrigin: true } : {}) };
}

/**
 * Liest den zuletzt geholten bzw. geschriebenen Stand aus der lokalen Kennung; `null`, wenn es
 * keine gibt oder ihre Datei nicht lesbar ist.
 */
export function standLesen({ config, cwd = process.cwd(), rechner, git = gitAufruf(cwd) } = {}) {
  const { status } = serverKennungen(rechner ?? rechnerFuer(config, cwd));
  try {
    return JSON.parse(git(["show", `${status}:${STAND_DATEI}`]));
  } catch {
    return null;
  }
}

/** Welche der beiden Kennungen `origin` fuehrt; wirft, wenn es nicht erreichbar ist. */
function kennungenAufOrigin(git, kennungen) {
  const zeilen = git(["ls-remote", "origin", kennungen.status, kennungen.stand]).split("\n").filter(Boolean);
  return new Set(zeilen.map((zeile) => zeile.split("\t")[1]));
}

/** Holt die Kennungen `vorhanden` von `origin` auf dieselben Namen; wirft, wenn es scheitert. */
function kennungenHolen(git, kennungen, vorhanden) {
  const refspecs = [kennungen.status, kennungen.stand].filter((ref) => vorhanden.has(ref)).map((ref) => `+${ref}:${ref}`);
  git(["fetch", "--quiet", "--no-tags", "origin", ...refspecs]);
}

/**
 * Holt Stand und Kopf des Servers von `origin` auf dieselben Kennungen und gibt `{ erreicht, stand }`
 * zurueck. Fuehrt `origin` keinen Stand, ist `stand` `null`; ist `origin` nicht erreichbar, ist
 * `erreicht` falsch, und es gilt die zuletzt geholte Kopie (`standLesen`). Wer fragt, ob der Server
 * schweigt, braucht den Unterschied: Ohne Netz altert die Kopie, ohne dass er schweigt (Issue #3811).
 */
export function standAbrufen({ config, cwd = process.cwd(), rechner, git = gitAufruf(cwd) } = {}) {
  const name = rechner ?? rechnerFuer(config, cwd);
  const kennungen = serverKennungen(name);
  let vorhanden;
  try {
    vorhanden = kennungenAufOrigin(git, kennungen);
  } catch {
    return { erreicht: false, stand: standLesen({ cwd, rechner: name, git }) };
  }
  if (!vorhanden.has(kennungen.status)) return { erreicht: true, stand: null };
  let erreicht = true;
  try {
    kennungenHolen(git, kennungen, vorhanden);
  } catch {
    erreicht = false;
  }
  return { erreicht, stand: standLesen({ cwd, rechner: name, git }) };
}

/** Der jüngste Stand aus `standAbrufen`, ohne `origin` die zuletzt geholte Kopie, sonst `null`. */
export function standHolen(angaben) {
  return standAbrufen(angaben).stand;
}

/**
 * Was dem Vorziehen der Hauptkopie im Weg steht, als `{ art, technik }`, sonst `null` (E17): ein anderer
 * Zweig, eine laufende Umsetzung oder offene Arbeit. Gemessen wird wie in `nachziehenPruefen`.
 */
function vorziehenGehindert(git, haupt, zweig, config) {
  let aktuell = "";
  try {
    aktuell = git(["symbolic-ref", "--quiet", "--short", "HEAD"]).trim();
  } catch {
    // losgeloester Kopf, etwa mitten in einem Rebase
  }
  if (aktuell !== zweig) return { art: "anderer-zweig", technik: aktuell || "HEAD" };
  const pid = lockPid(join(haupt, ...UMSETZUNG_LOCK.split("/")));
  if (pid !== null && prozessLaeuft(pid)) return { art: "sperre", technik: `${UMSETZUNG_LOCK} (${pid})` };
  const reste = gitReste(haupt, config);
  return reste.length > 0 ? { art: "geaendert", technik: reste.join(", ") } : null;
}

/**
 * Hat der Server, dem dieser Rechner vertraut (`kit.serverSigner`), `ziel` als seinen Kopf gemeldet (Issue
 * #3859)? Der Status-Commit traegt dann eine gueltige Unterschrift mit genau diesem Schluessel, hat keine
 * Eltern und nennt Rechner und Kopf. Verglichen wird der Abdruck des Schluessels statt einer Vertrauensliste
 * von git: In ihr stehen auch die Schluessel anderer Mitglieder. `U` heisst gueltig, ohne Eintrag in der Liste.
 */
function vomServerUnterschrieben(git, { kennung, status, ziel }) {
  const vertraut = gitEinstellung(git, VERTRAUT_EINSTELLUNG);
  if (vertraut === null) return false;
  const angaben = git(["-c", "gpg.ssh.allowedSignersFile=/dev/null", "log", "-1", "--no-show-signature", "--format=%G?%n%GF%n%P%n%B", status]);
  const [pruefung, abdruck, eltern, ...nachricht] = angaben.split("\n");
  return ["G", "U"].includes(pruefung) && abdruck === vertraut && eltern === ""
    && nachricht.join("\n").trimEnd().endsWith(`\n\n${herkunftsZeilen(kennung, ziel)}`);
}

/** Liegt `ziel` auf `zweig` von `origin`, also hinter dem Freigaberecht des Hauptzweigs? Der Zweig wird dafuer geholt. */
function aufHauptzweigVonOrigin(git, zweig, ziel) {
  const ref = `refs/remotes/origin/${zweig}`;
  git(["fetch", "--quiet", "--no-tags", "origin", `+refs/heads/${zweig}:${ref}`]);
  return git(["rev-list", "--count", `${ref}..${ziel}`]).trim() === "0";
}

/** Ist die Herkunft von `ziel` belegt? Scheitert eine der beiden Pruefungen, belegt sie nichts. */
function herkunftBelegt(git, { zweig, ziel, kennung, status }) {
  return [() => vomServerUnterschrieben(git, { kennung, status, ziel }), () => aufHauptzweigVonOrigin(git, zweig, ziel)].some((pruefung) => {
    try {
      return pruefung();
    } catch {
      return false;
    }
  });
}

/**
 * Zieht `zweig` in der Hauptkopie auf den Commit `ziel` vor, wenn nichts dagegen steht: `{ vorgezogen }` oder
 * `{ art, … }`. `belegt` sagt, ob die Herkunft von `ziel` nachgewiesen ist; gefragt wird nur, wenn es etwas
 * vorzuziehen gibt.
 */
function aufStandZiehen(git, haupt, { zweig, ziel, config, belegt }) {
  const kopf = kopfVon(git, zweig);
  if (kopf === null) return { art: "anderer-zweig", technik: zweig };
  if (kopf === ziel) return {};
  if (git(["rev-list", "--count", `${ziel}..${kopf}`]).trim() !== "0") {
    // Schrieb der Server seine Commits beim Nachziehen neu, traegt er ihren Inhalt schon: Sie sind keine eigenen.
    const eigeneCommits = Number(git(["rev-list", "--count", "--cherry-pick", "--right-only", `${ziel}...${kopf}`]).trim());
    return { art: eigeneCommits > 0 ? "eigene-commits" : "auseinander", eigeneCommits };
  }
  if (!belegt()) return { art: "unbelegt", technik: ziel };
  const gehindert = vorziehenGehindert(git, haupt, zweig, config);
  if (gehindert) return gehindert;
  // `--no-overwrite-ignore`: Ohne es ersetzte git eine ignorierte Datei des Menschen ohne Rueckfrage.
  // Ohne Hooks: Bei relativem `core.hooksPath` liefe sonst der eben uebernommene `post-merge` (Issue #3859).
  git([...GIT_OHNE_HOOKS, "merge", "--ff-only", "--no-autostash", "--no-overwrite-ignore", "--quiet", ziel]);
  return { vorgezogen: true };
}

/**
 * Zieht die Hauptkopie am eigenen Rechner auf den Stand des Servers vor (Issue #3810, Plan #3796 E17,
 * E20): holt in hoechstens `fristMs` seine Kennungen und bewegt `mainBranch` nur als Fast-Forward, nur
 * wenn die Herkunft des Stands belegt ist (`herkunftBelegt`), die Hauptkopie sauber auf ihm steht und keine
 * Umsetzung laeuft. Aus einem Worktree gilt seine
 * Hauptkopie. Ob dieser Rechner der eigene ist, entscheidet der Aufrufer (`fremderServer`).
 *
 * Rueckgabe `{ vorgezogen, grund, eigeneCommits, art, technik, stand }`: `grund` ist ein Satz ohne Pfade
 * und fremden Text, `null`, wenn vorgezogen wurde oder nichts vorzuziehen war; `art` sein Schluessel;
 * `technik` Pfade und Meldungen von git; `eigeneCommits` die Zahl der Commits, die der Server noch
 * nicht hat; `stand` sein eben geholter Stand oder `null`. Geworfen wird nie.
 */
export function kopieVorziehen({ config, cwd = process.cwd(), rechner, fristMs = VORZIEHEN_FRIST_MS } = {}) {
  const ergebnis = ({ vorgezogen = false, art = null, technik = null, eigeneCommits = 0 }, stand = null) => ({
    vorgezogen, grund: art === null ? null : t(`kopie_${art}`, { anzahl: eigeneCommits }), eigeneCommits, art, technik, stand,
  });
  let haupt;
  let ziel;
  let stand;
  let belegt;
  const zweig = config?.mainBranch || "main";
  try {
    haupt = hauptkopieVonWorktree(cwd) ?? cwd;
    const git = gitAufruf(haupt, { bis: Date.now() + fristMs });
    if (!istWurzel(git, haupt)) throw new Error(t("keineWurzelLesen"));
    const name = rechner ?? rechnerFuer(config, haupt);
    const kennungen = serverKennungen(name);
    const vorhanden = kennungenAufOrigin(git, kennungen);
    if (!vorhanden.has(kennungen.status) || !vorhanden.has(kennungen.stand)) return ergebnis({ art: "kein-stand" });
    kennungenHolen(git, kennungen, vorhanden);
    stand = standLesen({ cwd: haupt, rechner: name });
    ziel = gitAufruf(haupt)(["rev-parse", "--verify", "--quiet", `${kennungen.stand}^{commit}`]).trim();
    belegt = () => herkunftBelegt(git, { zweig, ziel, kennung: rechnerKennung(name), status: kennungen.status });
  } catch (e) {
    return ergebnis({ art: "nicht-geholt", technik: e.message });
  }
  try {
    return ergebnis(aufStandZiehen(gitAufruf(haupt), haupt, { zweig, ziel, config, belegt }), stand);
  } catch (e) {
    return ergebnis({ art: "gescheitert", technik: e.message }, stand);
  }
}

/** Die Minuten des Takts fuer die Frage, ob der Server stumm ist: `pacer.intervalMinutes`, sonst der Takt im Stand. */
export function taktMinuten(config, stand) {
  const minuten = mitEnglischenNamen(config ?? {})?.pacer?.intervalMinutes ?? stand?.takt;
  return Number.isFinite(minuten) && minuten > 0 ? minuten : 60;
}

/**
 * Ist der Server stumm (E15)? Wahr, wenn sein jüngster Stand aelter ist als zweimal
 * `intervalMinutes` plus 10 Minuten, oder wenn es keinen lesbaren Stand gibt.
 */
export function stumm(stand, jetzt, intervalMinutes) {
  const zeit = Date.parse(stand?.zeit);
  if (Number.isNaN(zeit)) return true;
  const grenzeMs = (2 * intervalMinutes + STUMM_ZUSCHLAG_MIN) * 60_000;
  return new Date(jetzt).getTime() - zeit > grenzeMs;
}
