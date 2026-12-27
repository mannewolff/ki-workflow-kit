// SPDX-License-Identifier: MIT
/**
 * board/hook.mjs — Hook gegen Pipe und Umleitung hinter ausgenommenen Kommandos im
 * Board-Werkzeug (Issue #1223, Plan #1199, E17): die Pruefungen `pruefeBashZeile` und
 * `pruefeHintergrund` und der Befehl `hook bash-check`; dazu der Befehl `hook write-check`
 * gegen Schreibwerkzeuge an geschuetzten Dateien (Issue #1740), der Befehl `hook agent-check`
 * gegen Helfer-Agenten im Hintergrund ohne Aufsicht (Issue #3832) und der Befehl
 * `hook session-start` fuer den Pruefstand zu Beginn der Sitzung (Issue #2316).
 *
 * Ein Teil von kit/board.mjs. Der Einstieg laedt ihn erst nach der Auskunft ueber
 * --version und --help und exportiert seine Namen unveraendert weiter. Dieser Teil
 * importiert nie aus dem Einstieg: Der Einstieg laedt die Teile, ein Rueckimport waere
 * ein Zyklus. Darum bekommt `dispatchHook` die Hilfe als Argument.
 *
 * Bewusst ohne eigene KIT_VERSION (Plan #1199, E19): Die Teile kommen im selben
 * Verzeichnis-Blob wie der Einstieg und werden nie einzeln verteilt.
 *
 * QUELLE DER WAHRHEIT: Diese Datei wird im Kit-Repo (claude-workflow-kit) gepflegt.
 * Aenderungen ausschliesslich hier vornehmen, danach `node tools/sync-blobs.mjs`.
 */

import { spawnSync } from "node:child_process";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { fremderServer } from "./dokumente.mjs";
import { fail, ladeConfigDatei } from "./grundlagen.mjs";
import { schreibSperrenPfade, tokenFormen, trifftGeschuetzt } from "./geschuetzt.mjs";
import { text } from "./namen.mjs";
import { normalisiereConfig } from "./config-namen.mjs";
import { kopieVorziehen, ZUSTAENDE } from "./serverstand.mjs";
import { strengeVergleich, abschwaechungText } from "./strenge.mjs";
import { tafelStand, kontextZeile } from "./tafel-bestaetigung.mjs";

// Die Texte an den Menschen liegen unter kit/texte/board-hook.mjs (Issue #1526).
import { TEXTE } from "../texte/board-hook.mjs";

export { TEXTE };

/** Ein Text dieses Teils in der Projektsprache (Issue #1481, E13). */
const t = (schluessel, werte) => text(TEXTE, schluessel, werte);

/** Ist eine Umgebungsvariable gesetzt? Unbeaufsichtigt heisst: `KIT_AGENT_MODEL` ist es. */
const gesetzt = (wert) => typeof wert === "string" && wert.trim() !== "";

// ============================================================
// Hook gegen Pipe und Umleitung hinter ausgenommenen Kommandos (Issue #995)
// ============================================================
//
// Seit Claude Code 2.1.277 nimmt `sandbox.excludedCommands` eine zusammengesetzte
// Zeile nur noch aus der Sandbox, wenn JEDER Teil zu einem Eintrag passt. Ein
// `node .claude/kit/board.mjs … | head` laeuft darum ganz in der Sandbox — ohne Netz,
// samt dem codex, das board.mjs startet (Lauf 2026-09-28, Issue #986). Eine
// Eingabeumleitung (`codex exec … < datei`) hebt die Ausnahme ebenfalls auf, auch
// wenn sonst nichts in der Zeile steht. Der Hook weist solche Zeilen ab, bevor sie
// laufen, und nennt die richtige Form.
//
// Die Muster kommen zur Laufzeit aus den Settings des Projekts, nicht aus einer festen
// Liste: Genau diese Eintraege verlieren ihre Wirkung, auch fremde wie `mvn *`.

/** Ein Muster aus `excludedCommands` als RegExp: `*` steht fuer einen beliebigen Rest. */
function bashMusterRegex(muster) {
  const quelle = muster.split("*").map((s) => s.replaceAll(/[.+?^${}()|[\]\\]/g, String.raw`\$&`)).join(".*");
  return new RegExp(`^${quelle}$`, "s");
}

// Ein Umlenken auf einen anderen Dateideskriptor (`2>&1`, `>&2`, `<&0`) — kein Dateiziel.
const BASH_FD_DUPLIKAT = /^[<>]&(\d+|-)/;
// Eine Umleitung in oder aus einer Datei, laengste Form zuerst.
const BASH_UMLEITUNG = /^(&>>|&>|<<-|<<|>>|>\||<|>)/;
// Zeichen, an denen das Wort hinter einer Umleitung (ihr Ziel) endet.
const BASH_OPERATOR_ZEICHEN = "|;&<>\n";
// Eine Umgebungszuweisung am Befehlsanfang (`VAR=wert `), der Wert auch in Anfuehrungszeichen.
const BASH_ZUWEISUNG = /^[A-Za-z_]\w*=(?:"[^"]*"|'[^']*'|\S*)\s+/;

/**
 * Zerlegt eine Bash-Zeile in ihre Befehle und merkt, ob sie in eine Datei oder aus
 * einer Datei umleitet. Operatoren zaehlen nur ausserhalb von Anfuehrungszeichen und
 * nicht hinter einem Backslash — `--text "a > b"` ist Text, kein Operator.
 *
 * Bewusst keine vollstaendige Shell: Befehlsersetzung (`$(…)`, Backticks) bleibt Teil
 * des Wortes. Im Zweifel faellt die Zeile damit nicht auf; abgewiesen wird nur, was
 * an der Oberflaeche sichtbar ist.
 */
class BashZerleger {
  pos = 0;
  teile = [];
  aktuell = "";
  quote = null;
  umleitung = false;
  // Das Wort hinter einer Umleitung ist ihr Ziel, kein Argument des Befehls:
  // null (kein Ziel offen), "davor" (Leerraum vor dem Ziel), "drin" (im Ziel).
  ziel = null;

  constructor(zeile) {
    this.zeile = zeile;
  }

  zerlege() {
    while (this.pos < this.zeile.length) this.schritt(this.zeile[this.pos]);
    this.schliessen();
    return { teile: this.teile.filter((t) => t.length > 0), umleitung: this.umleitung };
  }

  schreibe(text) {
    if (this.ziel) this.ziel = "drin";
    else this.aktuell += text;
    this.pos += text.length;
  }

  schliessen() {
    this.teile.push(this.aktuell.trim());
    this.aktuell = "";
    this.ziel = null;
  }

  schritt(c) {
    if (this.quote) return this.inAnfuehrung(c);
    if (c === "\\") return this.schreibe(this.zeile.slice(this.pos, this.pos + 2));
    if (c === "'" || c === '"') { this.quote = c; return this.schreibe(c); }
    if (this.imZiel(c)) { this.pos++; return; }
    if (this.trenner(c) || this.umlenkung()) return;
    this.aktuell += c;
    this.pos++;
  }

  inAnfuehrung(c) {
    if (c === "\\" && this.quote === '"') return this.schreibe(this.zeile.slice(this.pos, this.pos + 2));
    if (c === this.quote) this.quote = null;
    this.schreibe(c);
  }

  /** Verbraucht Zeichen des Umleitungsziels; `false`, wenn keines offen ist oder es endet. */
  imZiel(c) {
    if (!this.ziel) return false;
    if (c !== "\n" && /\s/.test(c)) {
      if (this.ziel === "drin") { this.ziel = null; this.aktuell += " "; }
      return true;
    }
    if (!BASH_OPERATOR_ZEICHEN.includes(c)) { this.ziel = "drin"; return true; }
    this.ziel = null;
    return false;
  }

  /** `|`, `||`, `|&`, `&&`, `&`, `;`, Zeilenumbruch: Ende eines Befehls. */
  trenner(c) {
    const zwei = this.zeile.slice(this.pos, this.pos + 2);
    let laenge = 0;
    if (zwei === "&&" || zwei === "||" || zwei === "|&") laenge = 2;
    else if ("\n;|".includes(c) || (c === "&" && zwei !== "&>")) laenge = 1;
    if (laenge === 0) return false;
    this.schliessen();
    this.pos += laenge;
    return true;
  }

  umlenkung() {
    const rest = this.zeile.slice(this.pos);
    const dup = BASH_FD_DUPLIKAT.exec(rest);
    if (dup) {
      this.aktuell += dup[0];
      this.pos += dup[0].length;
      return true;
    }
    const um = BASH_UMLEITUNG.exec(rest);
    if (!um) return false;
    this.umleitung = true;
    // Die Nummer des umgeleiteten Deskriptors (`2>/dev/null`) gehoert zur Umleitung.
    this.aktuell = this.aktuell.replace(/(^|\s)\d+$/, "$1");
    this.ziel = "davor";
    this.pos += um[0].length;
    return true;
  }
}

/**
 * Streift die vorangestellten Umgebungszuweisungen eines Befehlsteils ab (Issue #1881), samt
 * einem fuehrenden `env` davor. Ohne Zuweisung bleibt der Teil unveraendert, auch ein `env`
 * ohne folgende Zuweisung.
 */
function ohneZuweisungen(teil) {
  let rest = teil;
  const mitEnv = /^env\s+/.exec(rest);
  if (mitEnv && BASH_ZUWEISUNG.test(rest.slice(mitEnv[0].length))) rest = rest.slice(mitEnv[0].length);
  for (let z = BASH_ZUWEISUNG.exec(rest); z; z = BASH_ZUWEISUNG.exec(rest)) rest = rest.slice(z[0].length);
  return rest;
}

/**
 * Der Befehlsteil mit dem ersten Pfad unter `<wurzel>/` als projektrelativem Pfad (Issue #2436),
 * oder null, wenn der Teil keinen solchen Pfad am Anfang eines Worts traegt. Ein gleichnamiges
 * Skript unter einer fremden Wurzel bleibt so unberuehrt.
 */
function ohneWurzel(teil, wurzel) {
  if (typeof wurzel !== "string" || !wurzel.trim()) return null;
  let basis = wurzel.trim();
  while (basis.endsWith("/")) basis = basis.slice(0, -1);
  if (!basis) return null;
  const praefix = `${basis}/`;
  for (let i = teil.indexOf(praefix); i >= 0; i = teil.indexOf(praefix, i + 1)) {
    if (i === 0 || /\s/.test(teil[i - 1])) return teil.slice(0, i) + teil.slice(i + praefix.length);
  }
  return null;
}

/**
 * Weist eine Bash-Zeile ab, wenn ein Teil davon zu einem Muster aus
 * `sandbox.excludedCommands` passt, die Zeile die Ausnahme aber wieder aufhebt:
 * durch eine Umleitung in oder aus einer Datei, oder durch eine Pipe bzw. einen
 * weiteren Befehl (`&&`, `||`, `;`, Zeilenumbruch), dessen Teile nicht alle passen.
 *
 * MESSUNG zu `2>&1` (Claude Code 2.1.283, 2026-09-29, interaktive Session im
 * Auto-Modus mit aktiver Projekt-Sandbox dieses Repos; als Probe diente
 * `node .claude/kit/board.mjs issue get <n>`, ausgenommen und auf das Netz
 * angewiesen — in der Sandbox scheitert es mit "fetch failed"):
 *   - ohne Umleitung:  Board erreicht, laeuft ausserhalb der Sandbox.
 *   - mit `2>&1`:      Board erreicht, die Ausnahme bleibt bestehen.
 *   - mit `2>/dev/null`: nicht gemessen (die Messung wurde vom Auto-Modus
 *                      abgelehnt); faellt als Umleitung in eine Datei unter die
 *                      Grundregel und wird abgewiesen.
 * Die im Arbeitspaket vorgesehene headless Session (`claude -p`) wurde vom
 * Auto-Modus als neuer Agent abgelehnt; die Sandbox-Entscheidung liegt aber in
 * derselben Claude-Code-Fassung. Darum bleibt ein reines Umlenken auf einen anderen
 * Deskriptor (`2>&1`, `>&2`) erlaubt.
 *
 * Mit `wurzel` weist sie auch einen absoluten Pfad unter der Projektwurzel ab, der erst
 * ohne `<wurzel>/` zu einem Muster passt (Issue #2436): Die Ausnahme greift nur auf den
 * Wortlaut. Diese Meldung hat Vorrang vor Pipe und Zuweisung, weil sie die richtige Form nennt.
 *
 * @param {string} zeile  die Bash-Zeile aus `tool_input.command`
 * @param {string[]} muster  die Eintraege aus `excludedCommands`
 * @param {string} [wurzel]  die Projektwurzel; ohne sie bleibt ein absoluter Pfad unbeachtet
 * @returns {{ abweisen: boolean, grund: string|null }}
 */
export function pruefeBashZeile(zeile, muster, wurzel) {
  const erlaubt = { abweisen: false, grund: null };
  if (typeof zeile !== "string" || !Array.isArray(muster) || muster.length === 0) return erlaubt;
  const regexe = muster.filter((m) => typeof m === "string" && m.trim()).map((m) => [m, bashMusterRegex(m.trim())]);
  const { teile, umleitung } = new BashZerleger(zeile).zerlege();
  const passend = (teil) => regexe.find(([, re]) => re.test(teil))?.[0];

  for (const teil of teile.map(ohneZuweisungen)) {
    if (passend(teil)) continue;
    const form = ohneWurzel(teil, wurzel);
    const getroffen = form && passend(form);
    if (getroffen) return { abweisen: true, grund: t("absAbgewiesen", { muster: getroffen, form }) };
  }

  const treffer = teile.map(passend);
  const erstes = treffer.find(Boolean);
  if (!erstes) {
    // Eine vorangestellte Zuweisung hebt die Ausnahme auf wie eine Pipe (Issue #1881).
    const hinterZuweisung = teile.map((teil) => ohneZuweisungen(teil)).map(passend).find(Boolean);
    return hinterZuweisung ? { abweisen: true, grund: t("envAbgewiesen", { muster: hinterZuweisung }) } : erlaubt;
  }
  if (!umleitung && treffer.every(Boolean)) return erlaubt;

  return {
    abweisen: true,
    grund: t("pipeAbgewiesen", { muster: erstes }),
  };
}

/**
 * Hintergrundarbeit ohne Aufsicht (Issue #1081): Eine headless Session hat keinen
 * Folge-Zug. Startet sie einen Bash-Aufruf mit `run_in_background` und beendet dann ihren
 * Zug, ist die Sitzung zu Ende und das Ergebnis verloren — am 30.09.2026 bei
 * #1065, obwohl die Regel im Skilltext stand (#668, #754, #983). Unbeaufsichtigt heisst wie
 * ueberall im Kit: `KIT_AGENT_MODEL` ist gesetzt. Interaktiv bleibt Hintergrundarbeit
 * erlaubt, dort gibt es den Folge-Zug.
 */
export function pruefeHintergrund(toolInput, env = process.env) {
  if (!gesetzt(env.KIT_AGENT_MODEL) || toolInput?.run_in_background !== true) return { abweisen: false, grund: null };
  return {
    abweisen: true,
    grund: t("hintergrundAbgewiesen"),
  };
}

/**
 * Helfer-Agenten im Hintergrund ohne Aufsicht (Issue #3832), aus demselben Grund wie
 * `pruefeHintergrund`: Am 2026-12-21 startete die Umsetzung von #3795 drei Forks und beendete
 * ihren Zug, die CLI brach sie nach 10 Minuten ab. Ein Fork laeuft immer im Hintergrund, auch
 * ohne `run_in_background`. Ein Helfer im Vordergrund liefert im selben Zug und bleibt erlaubt.
 */
export function pruefeHelfer(toolInput, env = process.env) {
  const imHintergrund = toolInput?.run_in_background === true || toolInput?.subagent_type === "fork";
  if (!gesetzt(env.KIT_AGENT_MODEL) || !imHintergrund) return { abweisen: false, grund: null };
  return { abweisen: true, grund: t("helferAbgewiesen") };
}

/** Die Muster aus `sandbox.excludedCommands` und `sandbox.network.excludedCommands` einer Settings-Datei. */
function bashMusterAus(pfad) {
  if (!existsSync(pfad)) return [];
  const settings = JSON.parse(readFileSync(pfad, "utf-8"));
  const sandbox = settings?.sandbox ?? {};
  return [sandbox.excludedCommands, sandbox.network?.excludedCommands].flatMap((l) => (Array.isArray(l) ? l : []));
}

/**
 * `hook bash-check` — PreToolUse-Hook von Claude Code. Exit 2 mit Begruendung auf
 * stderr weist den Aufruf ab; bei eigenem Fehler laesst der Hook durch (Exit 0, eine
 * Zeile auf stderr): Ein kaputter Hook darf nicht jede Bash-Zeile einer Session sperren.
 *
 * Liefert `{ exitCode, stderr }` statt selbst zu schreiben; Hook-Rumpf, Umgebung und
 * Arbeitsverzeichnis kommen herein (Plan #1199, E6), damit der Beleg im selben Prozess
 * laeuft.
 */
export function hookBashPruefen({ eingabeLesen = () => readFileSync(0, "utf-8"), env = process.env, cwd = process.cwd() } = {}) {
  const durchlassen = (warum) => ({ exitCode: 0, stderr: `${t("durchgelassen", { warum })}\n` });
  const ohneBefund = { exitCode: 0, stderr: "" };
  let eingabe;
  try {
    eingabe = JSON.parse(eingabeLesen());
  } catch (e) {
    return durchlassen(t("eingabeUnlesbar", { grund: e.message }));
  }
  if (eingabe?.tool_name !== "Bash" || typeof eingabe?.tool_input?.command !== "string") return ohneBefund;
  const hintergrund = pruefeHintergrund(eingabe.tool_input, env);
  if (hintergrund.abweisen) return { exitCode: 2, stderr: hintergrund.grund + "\n" };

  const wurzel = env.CLAUDE_PROJECT_DIR || cwd;
  const muster = [];
  for (const datei of ["settings.json", "settings.local.json"]) {
    const pfad = join(wurzel, ".claude", datei);
    try {
      muster.push(...bashMusterAus(pfad));
    } catch (e) {
      return durchlassen(t("dateiUnlesbar", { pfad, grund: e.message }));
    }
  }
  const ergebnis = pruefeBashZeile(eingabe.tool_input.command, [...new Set(muster)], wurzel);
  return ergebnis.abweisen ? { exitCode: 2, stderr: ergebnis.grund + "\n" } : ohneBefund;
}

// Aeltere Fassungen von Claude Code nennen das Werkzeug `Task`.
const HELFER_WERKZEUGE = new Set(["Agent", "Task"]);

/**
 * `hook agent-check` — PreToolUse-Hook fuer das Werkzeug der Helfer-Agenten (Issue #3832).
 * Exit 2 mit Begruendung auf stderr weist den Aufruf ab; bei eigenem Fehler laesst er durch wie
 * `hook bash-check`, mit genau einer Zeile auf stderr, auch wenn der Fehlertext Umbrueche traegt
 * (Issue #3872).
 */
export function hookHelferPruefen({ eingabeLesen = () => readFileSync(0, "utf-8"), env = process.env } = {}) {
  let eingabe;
  try {
    eingabe = JSON.parse(eingabeLesen());
  } catch (e) {
    return { exitCode: 0, stderr: `${t("helferDurchgelassen", { warum: t("eingabeUnlesbar", { grund: einzeilig(e.message) }) })}\n` };
  }
  const { abweisen, grund } = pruefeHelfer(HELFER_WERKZEUGE.has(eingabe?.tool_name) ? eingabe.tool_input : null, env);
  return abweisen ? { exitCode: 2, stderr: `${grund}\n` } : { exitCode: 0, stderr: "" };
}

// ============================================================
// Hook gegen Schreibwerkzeuge an geschuetzten Dateien (Issue #1740)
// ============================================================
//
// Am 2026-10-15 hat eine Runner-Session im Modus auto `.claude/workflow.config.json` viermal
// mit `Edit` geaendert, obwohl `Edit(.claude/workflow.config.json)` unter `permissions.deny`
// stand. Der Hook prueft die Schreibwerkzeuge selbst gegen die Schreibsperren des Projekts,
// unabhaengig davon, wie Claude Code die Regel im jeweiligen Modus auswertet. Abgewiesen wird
// nur, was das Projekt selbst sperrt: Die Vorgabeliste (`.claude/settings.json`, Hooks) fragt
// Claude Code beim Menschen nach, und diese Rueckfrage nimmt der Hook ihm nicht weg.

const SCHREIB_WERKZEUGE = new Set(["Edit", "Write", "NotebookEdit"]);

/**
 * `hook write-check` — PreToolUse-Hook fuer `Edit`, `Write` und `NotebookEdit`. Trifft der
 * Pfad (`file_path`, bei `NotebookEdit` auch `notebook_path`) eine Schreibsperre aus
 * `permissions.deny`, absolut wie relativ zur Projektwurzel, endet er mit Exit 2 und nennt
 * Pfad, Sperre und den Halt. Bei eigenem Fehler laesst er durch wie `hook bash-check`.
 */
export function hookSchreibenPruefen({ eingabeLesen = () => readFileSync(0, "utf-8"), env = process.env, cwd = process.cwd() } = {}) {
  const ohneBefund = { exitCode: 0, stderr: "" };
  let eingabe;
  try {
    eingabe = JSON.parse(eingabeLesen());
  } catch (e) {
    return { exitCode: 0, stderr: `${t("schreibenDurchgelassen", { warum: t("eingabeUnlesbar", { grund: e.message }) })}\n` };
  }
  const pfad = eingabe?.tool_input?.file_path ?? eingabe?.tool_input?.notebook_path;
  if (!SCHREIB_WERKZEUGE.has(eingabe?.tool_name) || typeof pfad !== "string" || pfad === "") return ohneBefund;

  const wurzel = env.CLAUDE_PROJECT_DIR || cwd;
  const formen = tokenFormen(pfad, wurzel);
  const sperre = schreibSperrenPfade(wurzel).find((eintrag) => formen.some((f) => trifftGeschuetzt(f, eintrag)));
  if (sperre) return { exitCode: 2, stderr: `${t("schreibenAbgewiesen", { werkzeug: eingabe.tool_name, pfad, sperre })}\n` };
  if (!formen.includes(CONFIG_PFAD)) return ohneBefund;
  const grund = strengeAbgesenkt(eingabe, join(wurzel, CONFIG_PFAD));
  return grund ? { exitCode: 2, stderr: `${t(grund.schluessel, { werkzeug: eingabe.tool_name, pfad, ...grund.werte })}\n` } : ohneBefund;
}

// ============================================================
// Schutz der Strenge vor dem Absenken (Issue #2109, Plan #2102 A11)
// ============================================================
//
// Die Config ist bewusst schreibbar (geschuetzt.mjs). Damit eine Sitzung der KI die Strenge
// nicht senkt, prueft `hook write-check` den Inhalt einer Aenderung an ihr: Er baut aus dem
// Schreibwerkzeug den neuen Inhalt und vergleicht ihn mit `strengeVergleich`. Den Commit, der
// an diesem Hook vorbei per Bash entstanden ist, prueft `.githooks/gate.mjs commit-msg`.

const CONFIG_PFAD = ".claude/workflow.config.json";

/**
 * Der Inhalt der Config nach dem Schreibwerkzeug: bei `Write` `content`, bei `Edit` die Datei
 * mit `old_string` durch `new_string` ersetzt (bei `replace_all` jede Fundstelle). `null`,
 * wenn es keinen neuen Inhalt gibt — das Werkzeug passt nicht oder `old_string` fehlt in der
 * Datei; dann scheitert das Edit in Claude Code selbst.
 */
function neuerInhalt(werkzeug, eingabe, vorher) {
  if (werkzeug === "Write") return typeof eingabe.content === "string" ? eingabe.content : null;
  if (werkzeug !== "Edit") return null;
  const { old_string: alt, new_string: neu, replace_all: alle } = eingabe;
  if (typeof alt !== "string" || alt === "" || typeof neu !== "string" || !vorher.includes(alt)) return null;
  return alle === true ? vorher.replaceAll(alt, () => neu) : vorher.replace(alt, () => neu);
}

// Ohne Streichen (Plan #2593 E2, E5): Eine entfallene Uebersteuerung der Prueferzahl im alten Stand
// zaehlt, sonst saehe ihr Umzug nach reviewStages wie eine Absenkung aus.
const alsConfig = (inhalt) => normalisiereConfig(JSON.parse(inhalt), { streichen: false }).config;

/**
 * Senkt das Schreibwerkzeug die Strenge der Config unter `datei`? Liefert `null` oder den
 * Text-Schluessel mit seinen Werten. Ohne lesbare Config gibt es nichts zu schuetzen; ein neuer
 * Inhalt, der kein JSON ist, wird abgewiesen — sonst kaeme eine Absenkung ueber eine kaputte
 * Datei an der Pruefung vorbei.
 */
function strengeAbgesenkt(eingabe, datei) {
  let vorher;
  let alt;
  try {
    vorher = readFileSync(datei, "utf-8");
    alt = alsConfig(vorher);
  } catch {
    return null;
  }
  const inhalt = neuerInhalt(eingabe.tool_name, eingabe.tool_input, vorher);
  if (inhalt === null) return null;
  let neu;
  try {
    neu = alsConfig(inhalt);
  } catch (e) {
    return { schluessel: "strengeUnlesbar", werte: { grund: e.message } };
  }
  const { abschwaechungen } = strengeVergleich(alt, neu);
  if (abschwaechungen.length === 0) return null;
  return { schluessel: "strengeAbgewiesen", werte: { liste: abschwaechungen.map((a) => `  - ${abschwaechungText(a)}`).join("\n") } };
}

// ============================================================
// Pruefstand zu Beginn der Sitzung (Issue #2316, Plan #2309, E1, E13)
// ============================================================

// Unter dem `timeout` von 20 s des Hook-Eintrags: Der Abruf darf 10 s dauern, und ein Ueberschreiten
// endet hier mit Exit 0 statt im Abbruch durch Claude Code.
const SITZUNGSBEGINN_FRIST_MS = 15_000;
// Die Zeile des Taktgebers liest nur eine Datei; beide Fristen zusammen bleiben unter den 20 s.
const TAKTGEBER_FRIST_MS = 4_000;
// Mit der Zeile des Servers (Issue #3810) teilen sich Vorziehen und Pruefstand dieselbe Zeit.
const GESAMT_FRIST_MS = SITZUNGSBEGINN_FRIST_MS + TAKTGEBER_FRIST_MS;

/**
 * Die Meldung zur Aufgabentafel zu Sitzungsbeginn (Issue #3450, Plan #3442 E12; Fachplan #2763,
 * Kriterium 5): `{ anzeige, kontext }` aus `tafelStand` im eigenen Prozess, lokal, ohne Netz und ohne
 * Zugriff auf die Tafel; beide leer bei bestaetigter Tafel, anderem Tracker oder unlesbarer Team-Config.
 * `anzeige` ist die Zeile fuer den Menschen, mit den Adressen nur als Ursprung; `kontext` die feste
 * Zeile ohne Adresse fuer das Sprachmodell (Issue #3469): `toolbox.host` kann jeder Mitwirkende in den
 * gemeinsamen Einstellungen aendern, sein Text gelangt nie in `additionalContext`.
 */
function tafelZeilen(wurzel, env) {
  let cfg;
  try {
    const roh = JSON.parse(readFileSync(join(wurzel, CONFIG_PFAD), "utf-8"));
    if (roh?.provider && !roh.issueTracker) roh.issueTracker = roh.provider;
    cfg = alsConfig(JSON.stringify(roh));
  } catch {
    return { anzeige: "", kontext: "" }; // keine oder unlesbare Team-Config: nichts zu melden
  }
  const stand = tafelStand({ cfg, env });
  return { anzeige: stand.zeile, kontext: stand.zeile ? kontextZeile(stand) : "" };
}

const KARTENNUMMER = /^\d+$/;

/** Fremder Text in einer Zeile: ohne Steuerzeichen und Umbrueche, begrenzt. */
const einzeilig = (wert) => String(wert).replaceAll(/[\p{Cc}\s]+/gu, " ").trim().slice(0, 120);

/** Zustand, Karte und Zeit aus dem Stand des Servers als ein Satzteil; `mitTitel` nur fuer den Menschen. */
function standTeil(stand, mitTitel) {
  if (!stand) return null;
  const zustand = ZUSTAENDE.includes(stand.zustand) ? t(`server_${stand.zustand}`) : t("server_unbekannt");
  const karte = stand.karteInArbeit;
  const nummer = KARTENNUMMER.test(String(karte?.nummer ?? "")) ? `#${karte.nummer}` : null;
  const titel = mitTitel && karte?.titel ? ` ${einzeilig(karte.titel)}` : "";
  const arbeit = nummer ? t("serverAnKarte", { zustand, karte: `${nummer}${titel}` }) : zustand;
  const zeit = Date.parse(stand.zeit);
  return Number.isNaN(zeit) ? arbeit : t("serverGemeldet", { arbeit, zeit: `${new Date(zeit).toISOString().slice(0, 16).replace("T", " ")} UTC` });
}

/**
 * Die Zeile `Server:` am eigenen Rechner (Issue #3810, Plan #3796 E17, E20), nachdem die Kopie auf den
 * Stand des Servers vorgezogen wurde: `{ anzeige, kontext }`, `null` ohne Server als Rechner des Projekts
 * und auf ihm selbst. Der Titel einer Karte ist fremder Text und steht nur in `anzeige` (Issue #3506).
 */
function serverZeilen(wurzel, vorziehen) {
  let config;
  try {
    config = ladeConfigDatei(join(wurzel, CONFIG_PFAD));
  } catch {
    return null; // keine oder unlesbare Config: kein Server bekannt
  }
  if (fremderServer(config, wurzel) === null) return null;
  const { vorgezogen, grund, stand } = vorziehen({ config, cwd: wurzel });
  const zeile = (mitTitel) => t("serverZeile", {
    teile: [standTeil(stand, mitTitel), vorgezogen ? t("serverVorgezogen") : grund].filter(Boolean).join("; "),
  });
  return { anzeige: zeile(true), kontext: zeile(false) };
}

/**
 * Die Zeile des Servers und die Abrufe danach: `{ server, abrufe, stderr }`. Mit einem Server als Rechner
 * des Projekts entfaellt der Abruf des Taktgebers, und der Pruefstand bekommt die Zeit, die das Vorziehen liess.
 */
function sitzungsAbrufe(wurzel, vorziehen) {
  const beginn = Date.now();
  let server = { anzeige: null, kontext: null };
  let stderr = "";
  try {
    server = serverZeilen(wurzel, vorziehen);
  } catch (e) {
    stderr = `${t("serverFehler", { grund: e.message })}\n`;
  }
  const pruefstand = (frist) => [["card-check-state", "--fetch"], "sitzungsbeginnFehler", frist];
  if (server === null) {
    return { server, stderr, abrufe: [pruefstand(SITZUNGSBEGINN_FRIST_MS), [["pacer-state"], "taktgeberFehler", TAKTGEBER_FRIST_MS]] };
  }
  const rest = GESAMT_FRIST_MS - (Date.now() - beginn);
  return { server, stderr, abrufe: [pruefstand(Math.max(1_000, Math.min(SITZUNGSBEGINN_FRIST_MS, rest)))] };
}

/** Die JSON-Antwort eines Abrufs aus seiner letzten Zeile, sonst `{ ok: false, fehler }`. */
function abrufAntwort(res) {
  try {
    return JSON.parse(String(res.stdout ?? "").trim().split(/\r?\n/).at(-1));
  } catch {
    return { ok: false, fehler: res.error?.message || String(res.stderr ?? "").trim() || `Exit ${res.status}` };
  }
}

/**
 * `hook session-start` — SessionStart-Hook von Claude Code: die Zeile aus
 * `worktree.mjs card-check-state --fetch` als `systemMessage` fuer den Menschen und als
 * `additionalContext` fuer die Sitzung, darunter die Zeile aus `worktree.mjs pacer-state` (Issue #2444).
 * Die Zeile ist die der Anzeige des Pruefstands (kit/night/pruefanzeige.mjs) unveraendert: Sie traegt
 * „noch nicht voll geprüft“ mit den wartenden Karten ohne Fehler- oder Warnton und einen Konflikt der
 * Uebertragung mit beiden Karten wie einen Konflikt der Pruefung (Issue #3248, Plan #3219 E5, E6).
 * Die Meldung zur Aufgabentafel steht in `additionalContext` nur als feste Zeile ohne Adresse (Issue #3469).
 * Am eigenen Rechner mit einem Server als Rechner des Projekts steht statt der Zeile des Taktgebers die
 * Zeile `Server:`, und die Kopie wird vorher vorgezogen (`serverZeilen`, Issue #3810).
 * Der Runner (`KIT_AGENT_MODEL`) und die Desktop-App
 * (`KIT_APP_SESSION`, die App zeigt den Pruefstand selbst) bekommen nichts, auch keinen Abruf.
 * Exit immer 0: Ein Fehler hier darf keine Sitzung aufhalten, er steht nur auf stderr.
 */
export function hookSitzungsbeginn({ spawn = spawnSync, vorziehen = kopieVorziehen, env = process.env, cwd = process.cwd() } = {}) {
  const ohneAusgabe = { exitCode: 0, stdout: "", stderr: "" };
  if (gesetzt(env.KIT_AGENT_MODEL) || gesetzt(env.KIT_APP_SESSION)) return ohneAusgabe;

  const skript = fileURLToPath(new URL("../worktree.mjs", import.meta.url));
  const wurzel = env.CLAUDE_PROJECT_DIR || cwd;
  const zeilen = [];
  const kontextZeilen = [];
  // Zuerst vorziehen: Der Pruefstand danach gilt schon fuer den neuen Kopf.
  const { server, abrufe, stderr: serverFehler } = sitzungsAbrufe(wurzel, vorziehen);
  let stderr = serverFehler;
  // Der Pruefstand und die Zeile des Taktgebers (Issue #2444, Plan #2427, E9), je ein Abruf; ein
  // Fehler beim einen laesst den anderen stehen.
  for (const [args, fehlerText, timeout] of abrufe) {
    const antwort = abrufAntwort(spawn(process.execPath, [skript, ...args], { cwd: wurzel, encoding: "utf-8", env, timeout }));
    if (antwort?.ok === false) {
      stderr += `${t(fehlerText, { grund: antwort.fehler })}\n`;
      continue;
    }
    if (antwort?.zeile) zeilen.push(antwort.zeile);
    // Der Taktgeber liefert dem Sprachmodell eine eigene Fassung ohne freien Fehlertext (Issue #3506);
    // fehlt sie, bekommt das Modell von ihm nichts — seine Anzeige kann fremden Text tragen.
    const fuerModell = args[0] === "pacer-state" ? antwort?.kontext : antwort?.zeile;
    if (fuerModell) kontextZeilen.push(fuerModell);
  }
  if (server?.anzeige) {
    zeilen.push(server.anzeige);
    kontextZeilen.push(server.kontext);
  }
  const tafel = tafelZeilen(wurzel, env);
  const anzeige = tafel.anzeige ? [...zeilen, tafel.anzeige] : zeilen;
  const kontext = tafel.kontext ? [...kontextZeilen, tafel.kontext] : kontextZeilen;
  if (anzeige.length === 0) return { ...ohneAusgabe, stderr };
  const ausgabe = {
    systemMessage: anzeige.join("\n"),
    hookSpecificOutput: { hookEventName: "SessionStart", additionalContext: kontext.join("\n") },
  };
  return { ...ohneAusgabe, stdout: `${JSON.stringify(ausgabe)}\n`, stderr };
}

export async function dispatchHook(command, hilfe) {
  const pruefung = {
    "bash-check": hookBashPruefen, "agent-check": hookHelferPruefen, "write-check": hookSchreibenPruefen, "session-start": hookSitzungsbeginn,
  }[command];
  if (pruefung) {
    const { exitCode, stdout, stderr } = pruefung();
    if (stdout) process.stdout.write(stdout);
    if (stderr) process.stderr.write(stderr);
    process.exitCode = exitCode;
    return;
  }
  process.stdout.write(hilfe);
  fail(t("hookUnbekannt", { befehl: command }));
}
