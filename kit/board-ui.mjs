#!/usr/bin/env node
// SPDX-License-Identifier: MIT
/**
 * board-ui.mjs — Lokale Kanban-GUI (eigenstaendiges board-ui-Projekt).
 * Startet einen HTTP-Server, der Issues aus issues/*.md als Board zeigt.
 *
 * Nutzung in diesem Repo:
 *   node src/board-ui.mjs [--port 3000] [--name <Board-Name>] [-h|--help]
 *
 * Nutzung als kopiertes Kit-Tool (in einem fremden Projekt, vom Projekt-Root aus):
 *   node .claude/kit/board-ui.mjs [--port 3000] [--name <Board-Name>] [-h|--help]
 *
 * Port-Vorrang: config.local.uiPort (workflow.config.json) > --port > 3000.
 */

import { createServer } from "node:http";
import {
  readFileSync, writeFileSync, existsSync, readdirSync, mkdirSync, realpathSync, lstatSync,
  openSync, closeSync, fstatSync, writeSync, ftruncateSync, constants,
} from "node:fs";
import { readdir, mkdir, rename } from "node:fs/promises";
import { resolve, join, basename } from "node:path";
import { setImmediate as atemPause } from "node:timers/promises";
import { execFileSync } from "node:child_process";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { fileURLToPath } from "node:url";

// Der Normalisierer der Einstellungsnamen aus dem Board-Teil config-namen (Issue #1436, Plan
// #1420 E10): Er bildet eine englisch benannte Config auf die deutschen Namen ab, die dieses
// Modul liest. Dynamisch und abgefangen, denn das Modul laeuft auch allein ohne den Board-Teil;
// fehlt er, bleibt die Config, wie sie gelesen wurde.
const { normalisiereConfig = (roh) => ({ config: roh, hinweise: [] }) } =
  await import(new URL("./board/config-namen.mjs", import.meta.url).href).catch(() => ({}));

// Der Texthelfer aus dem Board-Teil namen (Issue #1500, Plan #1420 E13): Er setzt die Werte
// ein und liest die Sprache des Prozesses aus der Config. Nach demselben Muster wie oben
// dynamisch und abgefangen; ohne den Board-Teil (etwa als einzeln geladene Datei) bleibt es
// bei Deutsch.
const {
  text: textAusTabelle = (tabelle, schluessel, werte = {}) =>
    tabelle.de[schluessel].replaceAll(/\{([A-Za-z_]\w*)\}/g, (_, name) => String(werte[name])),
  prozessSprache = () => "de",
} = await import(new URL("./board/namen.mjs", import.meta.url).href).catch(() => ({}));

// Versionskennung (x.y.z). Einzige Anzeige-Quelle — funktioniert auch fuer die
// standalone ins Kit synchronisierte board-ui.mjs (kein package.json noetig).
// Gepflegt von tools/bump-version.mjs (haelt package.json im Gleichschritt):
// "push main" erhoeht z (patch), "merge production" erhoeht y (minor), x nur manuell.
const VERSION = "1.0.2";

// --- Argument-Parser ---

function parseArgs(argv) {
  const result = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--port" && argv[i + 1]) {
      result.port = Number(argv[i + 1]);
      i++;
    } else if (argv[i] === "--name" && argv[i + 1]) {
      result.name = argv[i + 1];
      i++;
    } else if (argv[i] === "-h" || argv[i] === "--help") {
      result.help = true;
    }
  }
  return result;
}

// --- Texte (Issue #1500, Plan #1420 E13) ---
//
// Jede Ausgabe an den Menschen steht hier, je Sprache unter demselben Schluessel. Die Seite
// bekommt die Tabelle ihrer Sprache eingebettet (siehe `seite`). Vertrag bleibt (E14): die
// Feldnamen der Antworten, die Spaltenschluessel und der Kommentar-Marker `**Kommentar**`.
export const TEXTE = {
  de: {
    archiviert: "Archiviert: {datei}",
    titelLeer: "Titel darf nicht leer sein",
    statusUngueltig: "Ungueltiger Status '{status}'. Gueltig: {gueltig}",
    issueFehlt: "Issue {id} nicht gefunden",
    kommentarLeer: "Leerer Kommentar",
    bodyMitKommentarkopf: "Der Text von Issue {id} enthaelt einen Kommentarkopf ('---' und '**Kommentar** (…)'). Dort beginnt ein Kommentar — Text nicht gespeichert, Kommentare ueber das Kommentarfeld anhaengen.",
    idsKeinArray: "ids muss ein Array sein",
    idUngueltig: "Ungueltige Kartenkennung '{id}'",
    kartenordnerLink: "Kartenordner {pfad} ist ein symbolischer Link — keine Karte gelesen oder geschrieben",
    keineKartendatei: "'{pfad}' ist ein Verweis oder keine Datei des Kartenordners",
    goCommit: "GO: #{id} nach ready",
    goCommitFehler: "GO-Commit fehlgeschlagen (nicht kritisch): {fehler}",
    zugangFremd: "Zugriff abgewiesen: fremder Host oder Ursprung",
    zugangOhneToken: "Zugriff abgewiesen: Zugangstoken fehlt oder stimmt nicht",
    seitenTitel: "claude-workflow-kit Board",
    untertitel: "Lokaler Modus — Dateien in issues/",
    ansichtBoard: "Board",
    ansichtListe: "Liste",
    ansichtEpics: "Epics",
    neu: "+ Neu",
    // Seitenskript ab renderMarkdown und Start (Issue #1501).
    statusArchiv: "Archiv",
    keineIssues: "Keine Issues",
    kommentarKopf: "Kommentar · {ts}",
    bearbeiten: "Bearbeiten",
    schliessen: "Schliessen",
    kommentarPlatzhalter: "Kommentar schreiben...",
    senden: "Senden",
    feldTitel: "Titel",
    feldBeschreibung: "Beschreibung",
    speichern: "Speichern",
    abbrechen: "Abbrechen",
    feldKuerzel: "Kürzel",
    kuerzelPlatzhalter: "leer = aus Titel",
    feldFarbe: "Farbe",
    speichernFehler: "Speichern fehlgeschlagen: {fehler}",
    vorlageNeuesIssue: "\n## Kontext\n\n## Aufgabe\n\n## Akzeptanzkriterium\n\n## Abhaengigkeiten\n",
    neuesIssue: "Neues Issue",
    feldTyp: "Typ",
    feldEpic: "Epic",
    keinEpic: "(kein Epic)",
    titelPlatzhalter: "Kurzer, praeziser Titel",
    anlegen: "Anlegen",
    anlegenFehler: "Anlegen fehlgeschlagen: {fehler}",
    farbeAutomatisch: "automatisch",
    keineEpics: "Noch keine Epics. Lege über „+ Neu\" ein Issue vom Typ Epic an.",
    storiesFertig: "{done}/{total} Stories fertig",
    alleEpics: "← Alle Epics",
    neueStory: "+ Neue Story",
    keineStories: "Noch keine Stories in diesem Epic. Lege über „+ Neue Story“ eine an.",
    reihenfolgeAendern: "Reihenfolge ändern",
    spaltenbreiteZiehen: "Spaltenbreite ziehen",
    untertitelMitRoot: "Lokaler Modus — Dateien in issues/ — {root}",
    archivierungFehler: "Archivierung fehlgeschlagen: {fehler}",
    laeuftAuf: "Board läuft auf http://localhost:{port}",
    issuesVerzeichnis: "Issues-Verzeichnis: {pfad}",
  },
  en: {
    archiviert: "Archived: {datei}",
    titelLeer: "Title must not be empty",
    statusUngueltig: "Invalid status '{status}'. Valid: {gueltig}",
    issueFehlt: "Issue {id} not found",
    kommentarLeer: "Empty comment",
    bodyMitKommentarkopf: "The text of issue {id} contains a comment header ('---' and '**Kommentar** (…)'). A comment starts there — text not saved, add comments through the comment field.",
    idsKeinArray: "ids must be an array",
    idUngueltig: "Invalid card id '{id}'",
    kartenordnerLink: "Issues folder {pfad} is a symbolic link — no issue read or written",
    keineKartendatei: "'{pfad}' is a link or not a file of the card folder",
    goCommit: "GO: #{id} to ready",
    goCommitFehler: "GO commit failed (not critical): {fehler}",
    zugangFremd: "Access denied: foreign host or origin",
    zugangOhneToken: "Access denied: access token missing or wrong",
    seitenTitel: "claude-workflow-kit Board",
    untertitel: "Local mode — files in issues/",
    ansichtBoard: "Board",
    ansichtListe: "List",
    ansichtEpics: "Epics",
    neu: "+ New",
    statusArchiv: "Archive",
    keineIssues: "No issues",
    kommentarKopf: "Comment · {ts}",
    bearbeiten: "Edit",
    schliessen: "Close",
    kommentarPlatzhalter: "Write a comment...",
    senden: "Send",
    feldTitel: "Title",
    feldBeschreibung: "Description",
    speichern: "Save",
    abbrechen: "Cancel",
    feldKuerzel: "Short code",
    kuerzelPlatzhalter: "empty = from title",
    feldFarbe: "Colour",
    speichernFehler: "Saving failed: {fehler}",
    vorlageNeuesIssue: "\n## Context\n\n## Task\n\n## Acceptance criteria\n\n## Dependencies\n",
    neuesIssue: "New issue",
    feldTyp: "Type",
    feldEpic: "Epic",
    keinEpic: "(no epic)",
    titelPlatzhalter: "Short, precise title",
    anlegen: "Create",
    anlegenFehler: "Creating failed: {fehler}",
    farbeAutomatisch: "automatic",
    keineEpics: "No epics yet. Use \"+ New\" to create an issue of type Epic.",
    storiesFertig: "{done}/{total} stories done",
    alleEpics: "← All epics",
    neueStory: "+ New story",
    keineStories: "No stories in this epic yet. Use \"+ New story\" to create one.",
    reihenfolgeAendern: "Change order",
    spaltenbreiteZiehen: "Drag column width",
    untertitelMitRoot: "Local mode — files in issues/ — {root}",
    archivierungFehler: "Archiving failed: {fehler}",
    laeuftAuf: "Board running at http://localhost:{port}",
    issuesVerzeichnis: "Issues directory: {pfad}",
  },
};

/** Der Text zu `schluessel` in der Sprache des Prozesses, mit eingesetzten Werten. */
function t(schluessel, werte) {
  return textAusTabelle(TEXTE, schluessel, werte);
}

// Die Hilfe gibt es genau einmal, englisch, in jedem Projekt (Issue #1564, Plan #1548 E7).
export function helpText() {
  return `board-ui.mjs (v${VERSION}) — a simple viewer. This file is copied into the
project directory as .claude/kit/board-ui.mjs and run from there, from the
project root. It provides a simple Kanban board to visualise the local
issues (issues/*.md).

Usage (from the project root):
  node .claude/kit/board-ui.mjs [--port <Port>] [--name <Board-Name>] [-h|--help]

Options:
  --port <Port>       Port for the HTTP server (default: 3000)
  --name <Name>       Board title in the header
  -h, --help          Show this help and exit

Configuration (optional, .claude/workflow.config.json or workflow.config.json):
  local.uiPort        Overrides the port. Precedence: config.local.uiPort > --port > 3000.
  local.issuesDir     Directory with the issue files (default: issues)
`;
}

// --- Config laden ---

function loadConfig() {
  const candidates = [
    resolve(".claude", "workflow.config.json"),
    resolve("workflow.config.json"),
  ];
  for (const p of candidates) {
    if (existsSync(p)) {
      try {
        return normalisiereConfig(JSON.parse(readFileSync(p, "utf-8"))).config;
      } catch {
        // ignorieren, naechste Datei versuchen
      }
    }
  }
  return {};
}

// --- Frontmatter-Parser ---

// SYNC: bewusst dupliziert in kit/board.mjs UND kit/board-ui.mjs — beide Dateien
// sind eigenstaendig portable Single-File-Tools, ein gemeinsames Modul wuerde das
// brechen. Aenderungen immer in beiden Dateien identisch nachziehen.
// Bewusst minimal: nur flaches, einzeiliges YAML (reicht fuer das Issue-Format).
function parseFrontmatter(content) {
  const match = content.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  if (!match) return { meta: {}, body: content };
  const meta = {};
  for (const line of match[1].split("\n")) {
    const m = line.match(/^(\w+):\s*(.*)$/);
    if (m) meta[m[1]] = m[2].trim().replace(/^["']|["']$/g, "");
  }
  return { meta, body: match[2] };
}

function serializeFrontmatter(meta, body) {
  const lines = Object.entries(meta).map(([k, v]) => `${k}: ${v}`);
  return `---\n${lines.join("\n")}\n---\n${body}`;
}

// --- Zugriff auf Kartendateien (Issue #3554) ---
//
// Kartendateien koennen von aussen zugeliefert sein. Ein symbolischer Link darunter fuehrte
// Lesen und Schreiben an eine beliebige Datei des Rechners. Jeder Zugriff auf den Inhalt einer
// Karte laeuft darum ueber `mitKartendatei`, jeder auf den Archivordner ueber `kartenOrdner`.
// Auch der Kartenordner selbst darf kein Link sein, wie im Adapter von board.mjs (Issue #2948).

const ARCHIV = "archive";

function keineKartendatei(pfad) {
  return Object.assign(new Error(t("keineKartendatei", { pfad })), { keineKartendatei: true });
}

function lstatOderNull(pfad) {
  return lstatSync(pfad, { throwIfNoEntry: false, bigint: true }) ?? null;
}

// Aufgeloester Pfad des Kartenordners oder seines Archivs, null, wenn es ihn nicht gibt. Ist er
// ein Link, wirft die Funktion; beim Archiv auch, wenn er kein Ordner ist.
function kartenOrdner(issuesDir, unterordner = "") {
  const art = lstatOderNull(issuesDir);
  if (!art) return null;
  if (art.isSymbolicLink()) throw new Error(t("kartenordnerLink", { pfad: issuesDir }));
  const wurzel = realpathSync(issuesDir);
  if (!unterordner) return wurzel;
  const pfad = join(wurzel, unterordner);
  const st = lstatOderNull(pfad);
  if (!st) return null;
  if (!st.isDirectory()) throw keineKartendatei(unterordner);
  return pfad;
}

// Oeffnet eine Datei in einem Ordner aus `kartenOrdner` und uebergibt `arbeit` den Deskriptor;
// null, wenn es sie nicht gibt. Geprueft wird vor und nach dem Oeffnen, gelesen und geschrieben
// nur ueber den Deskriptor: Wer die Datei dazwischen gegen einen Link tauscht, lenkt nichts um.
// O_NOFOLLOW gibt es unter Windows nicht, dort traegt der Vergleich nach dem Oeffnen allein.
function mitKartendatei(ordner, name, flags, arbeit) {
  const pfad = join(ordner, name);
  const vorher = lstatOderNull(pfad);
  if (!vorher) return null;
  if (!vorher.isFile()) throw keineKartendatei(name);
  const fd = openSync(pfad, flags | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
  try {
    const offen = fstatSync(fd, { bigint: true });
    const gleich = offen.isFile() && offen.dev === vorher.dev && offen.ino === vorher.ino;
    if (!gleich || realpathSync(pfad) !== pfad) throw keineKartendatei(name);
    return arbeit(fd);
  } finally {
    closeSync(fd);
  }
}

function leseKartendatei(ordner, name) {
  return mitKartendatei(ordner, name, constants.O_RDONLY, (fd) => readFileSync(fd, "utf-8"));
}

// Dateiname einer Kennung aus einem Request: ohne Pfadanteil, sonst wirft die Funktion
// (Issue #2572).
function kartenName(id) {
  if (typeof id !== "string" || !KENNUNG.test(id)) {
    throw new Error(t("idUngueltig", { id: String(id) }));
  }
  return `${id}.md`;
}

// Schreibt `aendere(inhalt)` in die Karte zurueck; false, wenn es die Karte nicht gibt.
export function aendereKarte(issuesDir, id, aendere) {
  const name = kartenName(id);
  const ordner = kartenOrdner(issuesDir);
  if (!ordner) return false;
  return mitKartendatei(ordner, name, constants.O_RDWR, (fd) => {
    const neu = Buffer.from(aendere(readFileSync(fd, "utf-8")), "utf-8");
    let geschrieben = 0;
    while (geschrieben < neu.length) {
      geschrieben += writeSync(fd, neu, geschrieben, neu.length - geschrieben, geschrieben);
    }
    ftruncateSync(fd, neu.length);
    return true;
  }) ?? false;
}

// --- Issues lesen ---

// Ein Spaltenschluessel ist Status einer Karte, Klassenname und Attributwert der Seite; ein
// Schluessel aus der Projektkonfiguration in anderer Form faellt weg (Issue #3553).
const SPALTENSCHLUESSEL = /^[A-Za-z][A-Za-z0-9_]*$/;

function columnMap(config) {
  if (config.columns) {
    return Object.fromEntries(Object.entries(config.columns).filter(([key]) => SPALTENSCHLUESSEL.test(key)));
  }
  return {
    backlog: "Backlog", ready: "Ready",
    in_progress: "In Progress", in_review: "In Review", done: "Done",
  };
}

// Was eine Kartendatei als Kennung und Farbe traegt, landet in der Seite; nur diese Formen
// gehen hinaus, damit kein Wert dort zu HTML wird (Issue #2571). Die Kennung ist zugleich ein
// Dateiname ohne Pfadanteil (Issue #2572).
const KENNUNG = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;
const FARBE = /^#(?:[0-9A-Fa-f]{3,4}|[0-9A-Fa-f]{6}|[0-9A-Fa-f]{8})$/;

// Was keine eigene Datei des Kartenordners ist, erscheint nicht; die uebrigen Karten schon.
function ohneFremde(lies, ersatz) {
  try {
    return lies() ?? ersatz;
  } catch (e) {
    if (e.keineKartendatei) return ersatz;
    throw e;
  }
}

function readIssues(issuesDir, unterordner) {
  const ordner = ohneFremde(() => kartenOrdner(issuesDir, unterordner), null);
  if (!ordner) return [];
  return readdirSync(ordner)
    .filter((f) => f.endsWith(".md"))
    .sort()
    .map((f) => {
      const raw = ohneFremde(() => leseKartendatei(ordner, f), null);
      if (raw === null) return null;
      const { meta, body } = parseFrontmatter(raw);
      // Eine ungueltige Kennung weicht dem Dateinamen; taugt auch der nicht, bleibt die Karte weg.
      const id = [meta.id, basename(f, ".md")].find((k) => KENNUNG.test(k || ""));
      if (!id) return null;
      return {
        id,
        type: meta.type || "task",
        parent: meta.parent || "",
        color: FARBE.test(meta.color || "") ? meta.color : "",
        shortcode: meta.shortcode || "",
        title: meta.title || f,
        status: (meta.status || "backlog").replace(/-/g, "_"),
        created: meta.created || "",
        done_at: meta.done_at || "",
        priority: meta.priority ? Number(meta.priority) : null,
        body,
      };
    })
    .filter(Boolean);
}

// --- Issue bearbeiten ---

// SYNC: der Kommentarkopf, wie ihn `_kommentarBloecke` in kit/board/adapter.mjs erkennt —
// mit Zeitstempel in Klammern (Issue #1888). Der Adapter trennt Body und Kommentare an
// derselben Stelle (`_teile`); zwei Erkennungen trennten dieselbe Datei verschieden.
// parseIssueBody im Client-Script (unten im HTML-Template) traegt dasselbe Muster.
const KOMMENTARKOPF = /\n\n---\n\*\*Kommentar\*\* \([^)\n]*\)\n\n/;

// Reiner Text-Split (kein Rendering): trennt den Haupttext vor dem ersten Kommentarkopf
// vom unveraenderten Kommentar-Rohtext.
export function splitComments(body) {
  const idx = body.search(KOMMENTARKOPF);
  if (idx === -1) return { mainBody: body, commentsRaw: "" };
  return { mainBody: body.slice(0, idx), commentsRaw: body.slice(idx) };
}

// Der Inhalt nach dem Bearbeiten: der neue Text, dahinter die Kommentare der Datei Byte fuer
// Byte. Ein Kopf im neuen Text waere beim naechsten Lesen ein Kommentar — abgewiesen wie in
// `updateIssue` des Adapters, gezaehlt mit dem Zeichen davor und dem Anschluss danach.
export function bearbeiteterBody(id, issueBody, newBody) {
  if (KOMMENTARKOPF.test(`\n${newBody}\n\n`)) throw new Error(t("bodyMitKommentarkopf", { id }));
  return newBody + splitComments(issueBody).commentsRaw;
}

// --- Issue anlegen ---

// SYNC: ID-Vergabe (padId + nextId) und das Frontmatter-Format bewusst gespiegelt
// aus kit/board.mjs (padId/_nextId/createIssue). board-ui.mjs und board.mjs sind
// eigenstaendige Single-File-Tools ohne gemeinsames Modul — Aenderungen an der
// ID- oder Frontmatter-Logik immer in beiden Dateien identisch nachziehen.
function padId(n) {
  return String(n).padStart(4, "0");
}

// SYNC: Epic-Fortschritt aus den Kindern (parent-Zeiger). Gespiegelt aus board.mjs.
// Kinder = nicht-Epic-Issues mit parent == epicId; done = Kinder im Status "done".
function epicProgress(issues, epicId) {
  const children = issues.filter((i) => i.type !== "epic" && i.parent === epicId);
  const done = children.filter((i) => i.status === "done").length;
  return { total: children.length, done };
}

function nextId(issuesDir) {
  if (!existsSync(issuesDir)) return 1;
  const nums = readdirSync(issuesDir)
    .filter((f) => f.endsWith(".md"))
    .map((f) => parseInt(f, 10))
    .filter((n) => !isNaN(n));
  return nums.length > 0 ? Math.max(...nums) + 1 : 1;
}

function createIssue(issuesDir, { title, body, type, parent, color, shortcode }) {
  if (!kartenOrdner(issuesDir)) mkdirSync(issuesDir, { recursive: true });
  const id = padId(nextId(issuesDir));
  const today = new Date().toISOString().slice(0, 10);
  const t = type || "task";
  const meta = { id: `"${id}"`, type: t };
  if (parent) meta.parent = `"${parent}"`;
  if (color) meta.color = color;
  if (shortcode) meta.shortcode = shortcode;
  // Epics nehmen nicht am Spalten-Workflow teil (E5): kein status-Feld.
  if (t !== "epic") meta.status = "backlog";
  meta.title = title;
  meta.created = today;
  const content = serializeFrontmatter(
    meta,
    body || "\n## Kontext\n\n## Aufgabe\n\n## Akzeptanzkriterium\n\n## Abhaengigkeiten\n"
  );
  // "wx": nur eine neue Datei, nie das Ziel eines Links, der inzwischen so heisst.
  writeFileSync(join(issuesDir, `${id}.md`), content, { encoding: "utf-8", flag: "wx" });
  return { id };
}

// --- Archiv ---

// Asynchron, mit einer Pause je Karte, damit der stuendliche Lauf keine HTTP-Requests blockiert
async function archiveOldIssues(issuesDir) {
  const ordner = kartenOrdner(issuesDir);
  if (!ordner) return;
  const now = Date.now();
  const THREE_DAYS_MS = 3 * 24 * 60 * 60 * 1000;
  for (const f of await readdir(ordner)) {
    if (!f.endsWith(".md")) continue;
    await atemPause();
    const raw = ohneFremde(() => leseKartendatei(ordner, f), null);
    if (raw === null) continue;
    const { meta } = parseFrontmatter(raw);
    const status = (meta.status || "").replace(/-/g, "_");
    if (status !== "done" || !meta.done_at) continue;
    const doneTs = new Date(meta.done_at).getTime();
    if (isNaN(doneTs) || now - doneTs < THREE_DAYS_MS) continue;
    await mkdir(join(ordner, ARCHIV), { recursive: true });
    await rename(join(ordner, f), join(kartenOrdner(issuesDir, ARCHIV), f));
    process.stdout.write(t("archiviert", { datei: f }) + "\n");
  }
}

// --- HTTP-Handler ---

// Zugangstoken des laufenden Servers, gesetzt in `starten`; die Seite traegt es, jeder
// API-Aufruf schickt es zurueck (Issue #2571).
let zugangsToken = "";

function tokenStimmt(gesendet) {
  if (!zugangsToken || typeof gesendet !== "string") return false;
  const a = Buffer.from(gesendet);
  const b = Buffer.from(zugangsToken);
  return a.length === b.length && timingSafeEqual(a, b);
}

// Schluessel des Abweistexts, oder null, wenn der Request durchdarf (Issue #2571). Host und
// Origin muessen den eigenen Loopback-Port nennen — das haelt eine fremde Seite ab, auch
// ueber einen umgebogenen DNS-Namen. Die Seite selbst gibt es ohne Token, denn sie bringt es
// erst mit; jeder Zugriff unter /api/ braucht es.
function zugangVerweigert(req, pfad) {
  const port = req.socket.localPort;
  const hosts = [`localhost:${port}`, `127.0.0.1:${port}`];
  if (!hosts.includes(req.headers.host)) return "zugangFremd";
  const origin = req.headers.origin;
  if (origin !== undefined && !hosts.some((h) => origin === `http://${h}`)) return "zugangFremd";
  if (pfad.startsWith("/api/") && !tokenStimmt(req.headers["x-board-token"])) return "zugangOhneToken";
  return null;
}

// Die Richtlinie der Seite (Issue #3553): Es laeuft nur das eigene Seitenskript, erkannt an
// seinem Hash — eingeschleuste Skripte und Inline-Handler weist der Browser ab. Inline-Stile
// bleiben erlaubt, die Seite setzt Farben ueber `style`.
function inhaltsRichtlinie(html) {
  const skript = html.slice(html.indexOf("<script>") + "<script>".length, html.lastIndexOf("</script>"));
  const hash = createHash("sha256").update(skript, "utf-8").digest("base64");
  return [
    "default-src 'none'",
    `script-src 'sha256-${hash}'`,
    "style-src 'unsafe-inline'",
    "connect-src 'self'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
  ].join("; ");
}

function handleRequest(req, res, issuesDir) {
  const url = new URL(req.url, `http://localhost`);

  const verweigert = zugangVerweigert(req, url.pathname);
  if (verweigert) {
    res.writeHead(403, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: t(verweigert) }));
    return;
  }

  // GET /
  if (req.method === "GET" && url.pathname === "/") {
    const html = seite();
    res.writeHead(200, {
      "Content-Type": "text/html; charset=utf-8",
      "Content-Security-Policy": inhaltsRichtlinie(html),
    });
    res.end(html);
    return;
  }

  // GET /api/config
  if (req.method === "GET" && url.pathname === "/api/config") {
    const columns = Object.entries(columnMap(config)).map(([key, label]) => ({ key, label }));
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ columns, boardName: args.name || null, root: process.cwd(), version: VERSION }));
    return;
  }

  // GET /api/state — billige Signatur des issues/-Ordners (Dateianzahl + neuester mtime),
  // ohne volles Issue-JSON. Dient dem Client-Polling zum Erkennen externer Aenderungen.
  if (req.method === "GET" && url.pathname === "/api/state") {
    let count = 0;
    let maxMtime = 0;
    const ordner = kartenOrdner(issuesDir);
    if (ordner) {
      for (const f of readdirSync(ordner)) {
        if (!f.endsWith(".md")) continue;
        const st = lstatSync(join(ordner, f), { throwIfNoEntry: false });
        if (!st?.isFile()) continue;
        count++;
        if (st.mtimeMs > maxMtime) maxMtime = st.mtimeMs;
      }
    }
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ sig: count + ":" + maxMtime }));
    return;
  }

  // GET /api/issues  (optional: ?archive=1 für archivierte Issues)
  if (req.method === "GET" && url.pathname === "/api/issues") {
    if (url.searchParams.get("archive") === "1") {
      const archived = readIssues(issuesDir, ARCHIV).map((i) => ({ ...i, status: "archived" }));
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(archived));
    } else {
      const issues = readIssues(issuesDir);
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(issues));
    }
    return;
  }

  // GET /api/epics — Epics mit berechnetem Fortschritt (E5: keine Board-Karten)
  if (req.method === "GET" && url.pathname === "/api/epics") {
    const all = readIssues(issuesDir);
    const epics = all
      .filter((i) => i.type === "epic")
      .map((e) => ({ ...e, progress: epicProgress(all, e.id) }));
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify(epics));
    return;
  }

  // POST /api/issues  (neues Issue anlegen)
  if (req.method === "POST" && url.pathname === "/api/issues") {
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => {
      try {
        const { title, body: issueBody, type, parent, shortcode, color } = JSON.parse(body);
        if (!title || !title.trim()) {
          res.writeHead(400, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: t("titelLeer") }));
          return;
        }
        const created = createIssue(issuesDir, {
          title: title.trim(),
          body: issueBody,
          type,
          parent,
          shortcode: shortcode && shortcode.trim(),
          color: color && color.trim(),
        });
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: true, id: created.id }));
      } catch (e) {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: e.message }));
      }
    });
    return;
  }

  // POST /api/issues/:id/move
  const moveMatch = url.pathname.match(/^\/api\/issues\/([^/]+)\/move$/);
  if (req.method === "POST" && moveMatch) {
    const id = moveMatch[1];
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => {
      try {
        const { to } = JSON.parse(body);
        const valid = Object.keys(columnMap(config));
        if (!valid.includes(to)) {
          res.writeHead(400, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: t("statusUngueltig", { status: to, gueltig: valid.join(", ") }) }));
          return;
        }
        const gefunden = aendereKarte(issuesDir, id, (raw) => {
          const { meta, body: issueBody } = parseFrontmatter(raw);
          meta.status = to;
          if (to === "done") {
            meta.done_at = new Date().toISOString().slice(0, 10);
          } else {
            delete meta.done_at;
          }
          return serializeFrontmatter(meta, issueBody);
        });
        if (!gefunden) {
          res.writeHead(404, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: t("issueFehlt", { id }) }));
          return;
        }

        // GO-Commit: Drag nach ready erzeugt einen eigenen git-Commit
        if (to === "ready") {
          const file = join(issuesDir, `${id}.md`);
          try {
            execFileSync("git", ["add", "--", file], { stdio: "pipe" });
            // --only: nur die Issue-Datei committen, fremde gestagte Aenderungen bleiben im Index
            execFileSync("git", ["commit", "-o", "-m", t("goCommit", { id }), "--", file], { stdio: "pipe" });
          } catch (e) {
            process.stderr.write(t("goCommitFehler", { fehler: e.message }) + "\n");
          }
        }

        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: true, id, status: to }));
      } catch (e) {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: e.message }));
      }
    });
    return;
  }

  // POST /api/issues/:id/edit
  const editMatch = url.pathname.match(/^\/api\/issues\/([^/]+)\/edit$/);
  if (req.method === "POST" && editMatch) {
    const id = editMatch[1];
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => {
      try {
        const { title, body: newBody, shortcode, color } = JSON.parse(body);
        if (!title || !title.trim()) {
          res.writeHead(400, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: t("titelLeer") }));
          return;
        }
        const gefunden = aendereKarte(issuesDir, id, (raw) => {
          const { meta, body: issueBody } = parseFrontmatter(raw);
          const inhalt = bearbeiteterBody(id, issueBody, newBody || "");
          meta.title = title.trim();
          // shortcode/color nur anfassen, wenn das Feld mitgeschickt wurde (nur Epics tun das).
          // Leerer Wert entfernt das Feld → Titel-Initialen- bzw. Palette-Fallback greift wieder.
          if (shortcode !== undefined) {
            if (shortcode && shortcode.trim()) meta.shortcode = shortcode.trim();
            else delete meta.shortcode;
          }
          if (color !== undefined) {
            if (color && color.trim()) meta.color = color.trim();
            else delete meta.color;
          }
          return serializeFrontmatter(meta, inhalt);
        });
        if (!gefunden) {
          res.writeHead(404, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: t("issueFehlt", { id }) }));
          return;
        }
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: true }));
      } catch (e) {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: e.message }));
      }
    });
    return;
  }

  // POST /api/issues/:id/comment
  const commentMatch = url.pathname.match(/^\/api\/issues\/([^/]+)\/comment$/);
  if (req.method === "POST" && commentMatch) {
    const id = commentMatch[1];
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => {
      try {
        const { text } = JSON.parse(body);
        if (!text || !text.trim()) {
          res.writeHead(400, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: t("kommentarLeer") }));
          return;
        }
        const now = new Date();
        const ts = now.toISOString().slice(0, 16).replace("T", " ");
        const block = `\n\n---\n**Kommentar** (${ts})\n\n${text.trim()}`;
        if (!aendereKarte(issuesDir, id, (raw) => raw + block)) {
          res.writeHead(404, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: t("issueFehlt", { id }) }));
          return;
        }
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: true }));
      } catch (e) {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: e.message }));
      }
    });
    return;
  }

  // POST /api/issues/reorder
  if (req.method === "POST" && url.pathname === "/api/issues/reorder") {
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => {
      try {
        const { ids } = JSON.parse(body);
        if (!Array.isArray(ids)) throw new Error(t("idsKeinArray"));
        // Erst alle Kennungen pruefen, dann schreiben: ein abgewiesener Request aendert nichts.
        const namen = ids.map(kartenName);
        const ordner = kartenOrdner(issuesDir);
        if (ordner) namen.forEach((name) => leseKartendatei(ordner, name));
        ids.forEach((id, idx) => aendereKarte(issuesDir, id, (raw) => {
          const { meta, body: issueBody } = parseFrontmatter(raw);
          meta.priority = String(idx + 1);
          return serializeFrontmatter(meta, issueBody);
        }));
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: true }));
      } catch (e) {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: e.message }));
      }
    });
    return;
  }

  res.writeHead(404);
  res.end("Not found");
}

// --- HTML (eingebettet, kein Build-Step, keine externen Abhaengigkeiten) ---

// Je Aufruf gebaut, damit die Seite die Sprache des Prozesses traegt (Issue #1500).
export function seite() {
  const sprache = prozessSprache();
  // Die Tabelle der Seite; "<" maskiert, damit kein Text das Skript beendet.
  const texteSeite = JSON.stringify(TEXTE[sprache]).replaceAll("<", "\\u003c");
  return `<!DOCTYPE html>
<html lang="${sprache}">
<head>
<meta charset="utf-8">
<title>${t("seitenTitel")}</title>
<style>
  *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }

  body {
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    font-size: 14px;
    background: #f4f5f7;
    color: #172b4d;
    min-height: 100vh;
  }

  header {
    background: #fff;
    border-bottom: 1px solid #dfe1e6;
    padding: 12px 20px;
    display: flex;
    align-items: center;
    gap: 10px;
  }
  header h1 { font-size: 16px; font-weight: 600; }
  header .version {
    font-size: 11px; font-weight: 600; color: #5e6c84;
    background: #f4f5f7; border: 1px solid #dfe1e6;
    border-radius: 10px; padding: 1px 8px;
  }
  header .copyright { color: #6b778c; font-size: 12px; }
  header .subtitle { color: #6b778c; font-size: 12px; }

  .board {
    display: flex;
    gap: 12px;
    padding: 20px;
    overflow-x: auto;
    align-items: flex-start;
    min-height: calc(100vh - 53px);
  }

  .column {
    flex: 1 1 0;
    min-width: 220px;
    background: #ebecf0;
    border-radius: 8px;
    display: flex;
    flex-direction: column;
    min-height: calc(100vh - 93px);
  }

  .column-header {
    padding: 10px 12px 8px;
    border-radius: 8px 8px 0 0;
    font-weight: 600;
    font-size: 12px;
    letter-spacing: .04em;
    text-transform: uppercase;
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .column-header .dot {
    width: 10px; height: 10px;
    border-radius: 50%;
    flex-shrink: 0;
  }
  .column-header .count {
    margin-left: auto;
    font-size: 11px;
    opacity: .7;
  }

  .column-body {
    padding: 8px;
    overflow-y: auto;
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .column-body.drag-over {
    background: rgba(0,0,0,.05);
    border-radius: 0 0 8px 8px;
  }

  .card {
    background: #fff;
    border-radius: 6px;
    box-shadow: 0 1px 3px rgba(0,0,0,.12);
    cursor: grab;
    transition: box-shadow .15s;
  }
  .card:active { cursor: grabbing; }
  .card.dragging { opacity: .4; }
  .card:hover { box-shadow: 0 2px 8px rgba(0,0,0,.18); }

  .card-header {
    padding: 10px 12px;
    display: flex;
    align-items: flex-start;
    gap: 8px;
    cursor: pointer;
    user-select: none;
  }
  .card-id {
    font-size: 11px;
    color: #6b778c;
    flex-shrink: 0;
    padding-top: 1px;
  }
  .card-title { flex: 1; font-weight: 500; line-height: 1.4; }

  /* Modal */
  .modal-overlay {
    position: fixed;
    inset: 0;
    background: rgba(0,0,0,.45);
    z-index: 1000;
    display: flex;
    align-items: flex-start;
    justify-content: center;
    padding: 40px 16px;
    overflow-y: auto;
  }
  .modal-window {
    background: #fff;
    border-radius: 8px;
    width: 100%;
    max-width: 700px;
    max-height: 85vh;
    overflow-y: auto;
    box-shadow: 0 8px 32px rgba(0,0,0,.24);
    position: relative;
  }
  .modal-header {
    padding: 16px 48px 12px 20px;
    border-bottom: 1px solid #e8e8e8;
  }
  .modal-title {
    font-size: 18px;
    font-weight: 600;
    line-height: 1.3;
    margin-bottom: 6px;
  }
  .modal-meta {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 12px;
    color: #6b778c;
  }
  .modal-badge {
    display: inline-block;
    padding: 2px 8px;
    border-radius: 12px;
    font-size: 11px;
    font-weight: 600;
  }
  .modal-close {
    position: absolute;
    top: 12px;
    right: 14px;
    background: none;
    border: none;
    font-size: 20px;
    cursor: pointer;
    color: #6b778c;
    line-height: 1;
    padding: 4px 6px;
    border-radius: 4px;
  }
  .modal-close:hover { background: #f0f0f0; color: #172b4d; }
  .modal-edit-btn {
    margin-left: auto;
    padding: 3px 10px;
    border: 1px solid #dfe1e6;
    background: #fff;
    border-radius: 4px;
    font-size: 12px;
    cursor: pointer;
    color: #42526e;
  }
  .modal-edit-btn:hover { background: #f4f5f7; }
  .modal-edit-cancel-btn {
    margin-left: 8px;
    padding: 6px 14px;
    background: #fff;
    border: 1px solid #d0d7de;
    border-radius: 5px;
    font-size: 13px;
    cursor: pointer;
    color: #42526e;
  }
  .modal-edit-cancel-btn:hover { background: #f4f5f7; }
  .modal-body {
    padding: 20px;
  }
  .modal-body h2 { font-size: 14px; font-weight: 600; margin: 14px 0 5px; }
  .modal-body h3 { font-size: 13px; font-weight: 600; margin: 10px 0 4px; color: #344563; }
  .modal-body p { margin: 5px 0; line-height: 1.6; color: #344563; }
  .modal-body ul { margin: 5px 0 5px 18px; }
  .modal-body li { margin: 3px 0; line-height: 1.5; color: #344563; }
  .modal-body strong { font-weight: 600; }
  .modal-body code {
    background: #f4f5f7;
    padding: 1px 5px;
    border-radius: 3px;
    font-family: monospace;
    font-size: 12px;
  }
  .modal-body pre {
    background: #f4f5f7;
    padding: 10px 12px;
    border-radius: 5px;
    overflow-x: auto;
    margin: 8px 0;
  }
  .modal-body pre code { background: none; padding: 0; }

  .modal-comments { padding: 0 20px; }
  .modal-comment {
    background: #f8f8f8;
    border: 1px solid #e8e8e8;
    border-radius: 6px;
    padding: 10px 14px;
    margin-bottom: 10px;
  }
  .modal-comment-meta {
    font-size: 11px;
    color: #6b778c;
    margin-bottom: 6px;
    font-weight: 600;
  }
  .modal-comment-body p { margin: 3px 0; line-height: 1.5; color: #344563; }
  .modal-comment-body ul { margin: 3px 0 3px 16px; }
  .modal-comment-body li { margin: 2px 0; line-height: 1.5; color: #344563; }
  .modal-comment-body code {
    background: #efefef;
    padding: 1px 4px;
    border-radius: 3px;
    font-family: monospace;
    font-size: 12px;
  }

  .modal-comment-form {
    padding: 12px 20px 20px;
    border-top: 1px solid #e8e8e8;
    margin-top: 8px;
  }
  .modal-comment-form textarea {
    width: 100%;
    min-height: 80px;
    padding: 8px 10px;
    border: 1px solid #d0d7de;
    border-radius: 6px;
    font-family: inherit;
    font-size: 13px;
    resize: vertical;
    color: #172b4d;
  }
  .modal-comment-form textarea:focus { outline: none; border-color: #0075ca; }
  .modal-comment-send {
    margin-top: 8px;
    padding: 6px 14px;
    background: #0075ca;
    color: #fff;
    border: none;
    border-radius: 5px;
    font-size: 13px;
    cursor: pointer;
    font-weight: 500;
  }
  .modal-comment-send:disabled { background: #a0c4e4; cursor: default; }
  .modal-comment-send:not(:disabled):hover { background: #005fa3; }

  .empty {
    text-align: center;
    color: #97a0af;
    font-size: 12px;
    padding: 20px 8px;
  }

  /* View-Toggle */
  .view-toggle {
    display: flex;
    gap: 4px;
    margin-left: auto;
  }
  .view-btn {
    padding: 4px 12px;
    border: 1px solid #dfe1e6;
    background: #fff;
    border-radius: 4px;
    font-size: 13px;
    cursor: pointer;
    color: #42526e;
  }
  .view-btn.active {
    background: #0075ca;
    border-color: #0075ca;
    color: #fff;
  }

  /* Neues Issue */
  .new-issue-btn {
    padding: 6px 14px;
    background: #0e8a16;
    color: #fff;
    border: none;
    border-radius: 5px;
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
  }
  .new-issue-btn:hover { background: #0a6b11; }

  .new-issue-field { margin-bottom: 14px; }
  .new-issue-field label {
    display: block;
    font-size: 12px;
    font-weight: 600;
    color: #6b778c;
    margin-bottom: 4px;
  }
  .new-issue-field input,
  .new-issue-field textarea,
  .new-issue-field select {
    width: 100%;
    padding: 8px 10px;
    border: 1px solid #d0d7de;
    border-radius: 6px;
    font-family: inherit;
    font-size: 13px;
    color: #172b4d;
    background: #fff;
  }
  .new-issue-field textarea {
    min-height: 180px;
    resize: vertical;
    font-family: monospace;
  }
  .new-issue-field input:focus,
  .new-issue-field textarea:focus,
  .new-issue-field select:focus { outline: none; border-color: #0075ca; }
  .new-issue-create:not(:disabled) { cursor: pointer; }
  .epic-color-picker { display: flex; flex-wrap: wrap; gap: 6px; }
  .epic-swatch {
    width: 24px; height: 24px; padding: 0;
    border-radius: 6px; border: 2px solid transparent;
    cursor: pointer; box-sizing: border-box;
  }
  .epic-swatch.selected { border-color: #172b4d; box-shadow: 0 0 0 2px #fff inset; }
  .epic-swatch-auto {
    background: #f4f5f7; color: #6b778c;
    font-size: 11px; font-weight: 700; line-height: 1;
    border: 1px solid #d0d7de;
  }

  /* Listenansicht */
  .list-view {
    padding: 20px;
    --excerpt-w: 50%;
  }
  .list-view.resizing { cursor: col-resize; user-select: none; }
  .list-filter {
    display: flex;
    gap: 6px;
    flex-wrap: wrap;
    margin-bottom: 16px;
  }
  .list-filter-btn {
    padding: 4px 12px;
    border: 1px solid #dfe1e6;
    background: #fff;
    border-radius: 12px;
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
    color: #6b778c;
    transition: all .15s;
  }
  .list-filter-btn.active {
    background: #172b4d;
    border-color: #172b4d;
    color: #fff;
  }
  .list-row {
    display: flex;
    align-items: center;
    gap: 12px;
    background: #fff;
    border: 1px solid #e8e8e8;
    border-radius: 6px;
    padding: 10px 14px;
    margin-bottom: 6px;
    cursor: pointer;
    transition: box-shadow .15s;
    user-select: none;
  }
  .list-row:hover { box-shadow: 0 2px 8px rgba(0,0,0,.12); }
  .list-handle {
    color: #97a0af;
    font-size: 16px;
    cursor: grab;
    flex-shrink: 0;
    line-height: 1;
    user-select: none;
  }
  .list-handle.disabled { opacity: 0; cursor: default; pointer-events: none; }
  .list-id {
    font-size: 11px;
    color: #6b778c;
    flex-shrink: 0;
    width: 38px;
  }
  .list-badge {
    flex-shrink: 0;
  }
  .list-title {
    font-weight: 500;
    flex: 1;
    min-width: 0;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .list-excerpt {
    color: #6b778c;
    font-size: 12px;
    flex: 0 0 var(--excerpt-w);
    min-width: 0;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .list-resizer {
    align-self: stretch;
    width: 6px;
    flex-shrink: 0;
    cursor: col-resize;
    border-right: 2px solid #e8e8e8;
    transition: border-color .15s;
  }
  .list-row:hover .list-resizer { border-right-color: #c1c7d0; }
  .list-resizer:hover,
  .list-view.resizing .list-resizer { border-right-color: #0075ca; }
  .list-row.drag-target {
    border-top: 2px solid #0075ca;
  }

  /* Spalten-Farben */
  .col-backlog    .column-header { background: #dfe1e6; color: #42526e; }
  .col-backlog    .dot           { background: #6b7280; }
  .col-ready      .column-header { background: #deebff; color: #0747a6; }
  .col-ready      .dot           { background: #0075ca; }
  .col-in_progress .column-header { background: #fffae6; color: #7a6000; }
  .col-in_progress .dot          { background: #e4b400; }
  .col-in_review  .column-header { background: #ffedeb; color: #bf2600; }
  .col-in_review  .dot           { background: #d93f0b; }
  .col-done       .column-header { background: #e3fcef; color: #006644; }
  .col-done       .dot           { background: #0e8a16; }

  /* Epics-Ansicht */
  .epics-view { padding: 20px; display: flex; flex-direction: column; gap: 12px; max-width: 760px; }
  .epics-empty { color: #5e6c84; font-size: 14px; padding: 24px 4px; }
  .epic-card {
    background: #fff; border: 1px solid #dfe1e6; border-left: 4px solid #5e6c84;
    border-radius: 3px; padding: 14px 16px; cursor: pointer;
  }
  .epic-card:hover { border-color: #c1c7d0; box-shadow: 0 1px 3px rgba(9,30,66,.13); }
  .epic-card-head { display: flex; align-items: center; gap: 8px; margin-bottom: 6px; }
  .epic-dot { width: 10px; height: 10px; border-radius: 50%; flex: none; }
  .epic-code { font-size: 11px; font-weight: 700; letter-spacing: .4px; }
  .epic-name { font-size: 15px; font-weight: 600; color: #172b4d; }
  .epic-desc { font-size: 13px; color: #5e6c84; line-height: 1.5; margin-bottom: 10px; }
  .epic-progress { display: flex; align-items: center; gap: 10px; }
  .epic-progress-bar { flex: 1; height: 8px; background: #ebecf0; border-radius: 4px; overflow: hidden; }
  .epic-progress-fill { height: 100%; background: #5e6c84; border-radius: 4px; transition: width .2s; }
  .epic-progress-label { font-size: 12px; color: #5e6c84; white-space: nowrap; }

  /* Epic-Detailansicht */
  .epic-detail-head { display: flex; align-items: center; gap: 14px; margin-bottom: 16px; }
  .epic-back {
    border: 1px solid #dfe1e6; background: #fff; color: #42526e; font-size: 13px;
    padding: 6px 12px; border-radius: 3px; cursor: pointer;
  }
  .epic-back:hover { background: #f4f5f7; }
  .epic-detail-title { display: flex; align-items: center; gap: 8px; flex: 1; }
  .epic-add-story { margin-left: auto; }
  .epic-mini-board { display: flex; gap: 10px; align-items: flex-start; }
  .epic-mini-col { flex: 1; min-width: 0; background: #f4f5f7; border-radius: 4px; padding: 8px; }
  .epic-mini-colhead {
    display: flex; align-items: center; gap: 6px; font-size: 12px; font-weight: 700;
    text-transform: uppercase; letter-spacing: .4px; color: #5e6c84; padding: 2px 4px 8px;
  }
  .epic-mini-colhead .dot { width: 8px; height: 8px; border-radius: 50%; background: #97a0af; }
  .epic-mini-count { margin-left: auto; font-weight: 600; }
  .epic-mini-body { display: flex; flex-direction: column; gap: 6px; min-height: 8px; }
  .epic-mini-card {
    background: #fff; border: 1px solid #dfe1e6; border-radius: 3px; padding: 8px 10px;
    font-size: 13px; cursor: pointer; line-height: 1.4;
  }
  .epic-mini-card:hover { border-color: #c1c7d0; box-shadow: 0 1px 2px rgba(9,30,66,.13); }
  .epic-mini-card .card-id { color: #5e6c84; font-size: 12px; margin-right: 4px; }
  .epic-mini-card .card-title { color: #172b4d; }
  .epic-mini-col.col-ready .epic-mini-colhead .dot { background: #0747a6; }
  .epic-mini-col.col-in_progress .epic-mini-colhead .dot { background: #e4b400; }
  .epic-mini-col.col-in_review .epic-mini-colhead .dot { background: #d93f0b; }
  .epic-mini-col.col-done .epic-mini-colhead .dot { background: #0e8a16; }

  /* Epic-Badge auf Story-/Task-Karten (Board + Liste) */
  .card-epic {
    display: inline-flex; align-items: center; gap: 5px;
    padding: 2px 8px; border-radius: 10px;
    font-size: 10px; font-weight: 700; letter-spacing: .4px;
    width: fit-content;
  }
  .card-epic-dot { width: 6px; height: 6px; border-radius: 50%; flex: none; }
  .card > .card-epic { margin: 10px 12px 0; }
  .list-epic { margin-right: 2px; vertical-align: middle; }
</style>
</head>
<body>

<header>
  <h1 id="board-title">${t("seitenTitel")}</h1>
  <span class="copyright" id="board-copyright"></span>
  <span class="version" id="board-version"></span>
  <span class="subtitle" id="board-subtitle">${t("untertitel")}</span>
  <div class="view-toggle">
    <button class="view-btn active" id="btn-board">${t("ansichtBoard")}</button>
    <button class="view-btn" id="btn-list">${t("ansichtListe")}</button>
    <button class="view-btn" id="btn-epics">${t("ansichtEpics")}</button>
  </div>
  <button class="new-issue-btn" id="btn-new">${t("neu")}</button>
</header>

<div class="board" id="board"></div>
<div class="list-view" id="list-view" style="display:none"></div>
<div class="epics-view" id="epics-view" style="display:none"></div>

<script>
const TEXTE_SEITE = ${texteSeite};
const BOARD_TOKEN = ${JSON.stringify(zugangsToken)};

// Jeder Aufruf der Board-API traegt das Zugangstoken dieser Seite (Issue #2571).
function api(url, opts) {
  const o = opts || {};
  return fetch(url, Object.assign({}, o, { headers: Object.assign({}, o.headers, { "X-Board-Token": BOARD_TOKEN }) }));
}

// Nach derselben Regel wie der Texthelfer aus kit/board/namen.mjs: ein fehlender Text oder
// Wert wirft, nie still die andere Sprache.
function tx(schluessel, werte) {
  const vorlage = Object.prototype.hasOwnProperty.call(TEXTE_SEITE, schluessel) ? TEXTE_SEITE[schluessel] : undefined;
  if (typeof vorlage !== "string") throw new Error("kein Text \\"" + schluessel + "\\"");
  const w = werte || {};
  return vorlage.replace(/\\{([A-Za-z_]\\w*)\\}/g, function (_, name) {
    if (!Object.prototype.hasOwnProperty.call(w, name)) throw new Error("Text \\"" + schluessel + "\\" ohne Wert fuer {" + name + "}");
    return String(w[name]);
  });
}

let COLUMNS = [
  { key: "backlog",     label: "Backlog" },
  { key: "ready",       label: "Ready" },
  { key: "in_progress", label: "In Progress" },
  { key: "in_review",   label: "In Review" },
  { key: "done",        label: "Done" },
];

// --- Mini Markdown-Renderer ---
function renderMarkdown(text) {
  const lines = text.split("\\n");
  const out = [];
  let inList = false;

  for (const raw of lines) {
    let line = raw
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");

    // Inline: **bold**, \`code\`
    line = line
      .replace(/\`([^\`]+)\`/g, "<code>$1</code>")
      .replace(/\\*\\*([^*]+)\\*\\*/g, "<strong>$1</strong>")
      .replace(/\\*([^*]+)\\*/g, "<em>$1</em>");

    if (/^### /.test(raw)) {
      if (inList) { out.push("</ul>"); inList = false; }
      out.push("<h3>" + line.slice(4) + "</h3>");
    } else if (/^## /.test(raw)) {
      if (inList) { out.push("</ul>"); inList = false; }
      out.push("<h2>" + line.slice(3) + "</h2>");
    } else if (/^# /.test(raw)) {
      if (inList) { out.push("</ul>"); inList = false; }
      out.push("<h2>" + line.slice(2) + "</h2>");
    } else if (/^- /.test(raw)) {
      if (!inList) { out.push("<ul>"); inList = true; }
      out.push("<li>" + line.slice(2) + "</li>");
    } else if (raw.trim() === "") {
      if (inList) { out.push("</ul>"); inList = false; }
    } else {
      if (inList) { out.push("</ul>"); inList = false; }
      out.push("<p>" + line + "</p>");
    }
  }
  if (inList) out.push("</ul>");
  return out.join("\\n");
}

// --- Board rendern ---
// Kopf einer Spalte, in Board- und Epic-Ansicht. Der Spaltenname kommt aus der
// Projektkonfiguration und steht nur als Text da, nie als HTML (Issue #3553).
function spaltenKopf(klasse, name, klasseAnzahl, anzahl) {
  const kopf = document.createElement("div");
  kopf.className = klasse;
  const punkt = document.createElement("span");
  punkt.className = "dot";
  const text = document.createElement("span");
  text.textContent = name;
  const zahl = document.createElement("span");
  zahl.className = klasseAnzahl;
  zahl.textContent = String(anzahl);
  kopf.append(punkt, text, zahl);
  return kopf;
}

function buildBoard(issues) {
  const board = document.getElementById("board");
  board.innerHTML = "";

  const byStatus = {};
  for (const col of COLUMNS) byStatus[col.key] = [];
  for (const issue of issues) {
    if (issue.type === "epic") continue; // Epics sind keine Board-Karten (E5)
    const key = issue.status || "backlog";
    if (byStatus[key]) byStatus[key].push(issue);
    else byStatus["backlog"].push(issue);
  }

  for (const col of COLUMNS) {
    const colIssues = (byStatus[col.key] || []).sort((a, b) => {
      const pa = a.priority ?? Infinity, pb = b.priority ?? Infinity;
      if (pa !== pb) return pa - pb;
      return (a.id || '').localeCompare(b.id || '');
    });
    const colEl = document.createElement("div");
    colEl.className = "column col-" + col.key;
    colEl.dataset.status = col.key;

    const body = document.createElement("div");
    body.className = "column-body";
    body.dataset.status = col.key;
    colEl.append(spaltenKopf("column-header", col.label, "count", colIssues.length), body);

    if (colIssues.length === 0) {
      body.innerHTML = '<div class="empty">' + escHtml(tx("keineIssues")) + '</div>';
    } else {
      for (const issue of colIssues) {
        body.appendChild(buildCard(issue));
      }
    }

    // Drop-Zone
    body.addEventListener("dragover", (e) => {
      e.preventDefault();
      body.classList.add("drag-over");
    });
    body.addEventListener("dragleave", () => body.classList.remove("drag-over"));
    body.addEventListener("drop", async (e) => {
      e.preventDefault();
      body.classList.remove("drag-over");
      const id = e.dataTransfer.getData("text/plain");
      const to = body.dataset.status;
      await moveIssue(id, to);
    });

    board.appendChild(colEl);
  }
}

const STATUS_BADGE = {
  backlog:     { bg: "#dfe1e6", color: "#42526e", label: "Backlog" },
  ready:       { bg: "#deebff", color: "#0747a6", label: "Ready" },
  in_progress: { bg: "#fffae6", color: "#7a6000", label: "In Progress" },
  in_review:   { bg: "#ffedeb", color: "#bf2600", label: "In Review" },
  done:        { bg: "#e3fcef", color: "#006644", label: "Done" },
  archived:    { bg: "#f0f0f0", color: "#666", label: tx("statusArchiv") },
};

// SYNC: KOMMENTARKOPF oben im Modul, also _kommentarBloecke in kit/board/adapter.mjs.
function parseIssueBody(raw) {
  const parts = raw.split(/(?=\\n\\n---\\n\\*\\*Kommentar\\*\\* \\([^)\\n]*\\)\\n\\n)/);
  const mainBody = parts[0];
  const comments = parts.slice(1).map((block) => {
    const m = block.match(/\\n\\n---\\n\\*\\*Kommentar\\*\\* \\(([^)\\n]*)\\)\\n\\n([\\s\\S]*)/);
    return m ? { ts: m[1], text: m[2].trim() } : { ts: "", text: block.trim() };
  });
  return { mainBody, comments };
}

function openModal(issue) {
  const overlay = document.createElement("div");
  overlay.className = "modal-overlay";

  const badge = STATUS_BADGE[issue.status] || STATUS_BADGE.backlog;
  const badgeHtml = \`<span class="modal-badge" style="background:\${badge.bg};color:\${badge.color}">\${badge.label}</span>\`;

  const { mainBody, comments } = parseIssueBody(issue.body || "");

  const commentsHtml = comments.map(c =>
    \`<div class="modal-comment">
      <div class="modal-comment-meta">\${escHtml(tx("kommentarKopf", { ts: c.ts }))}</div>
      <div class="modal-comment-body">\${renderMarkdown(c.text)}</div>
    </div>\`
  ).join("");

  const window_ = document.createElement("div");
  window_.className = "modal-window";
  window_.innerHTML =
    \`<div class="modal-header">
      <div class="modal-title">\${escHtml(issue.title)}</div>
      <div class="modal-meta">\${badgeHtml}<span>#\${escHtml(issue.id)}</span><button class="modal-edit-btn" type="button">\${escHtml(tx("bearbeiten"))}</button></div>
      <button class="modal-close" aria-label="Schliessen">×</button>
    </div>
    <div class="modal-body">\${renderMarkdown(mainBody)}</div>
    \${comments.length ? \`<div class="modal-comments">\${commentsHtml}</div>\` : ""}
    <div class="modal-comment-form">
      <textarea placeholder="\${escAttr(tx("kommentarPlatzhalter"))}"></textarea>
      <button class="modal-comment-send" disabled>\${escHtml(tx("senden"))}</button>
    </div>\`;

  overlay.appendChild(window_);
  document.body.appendChild(overlay);

  // Kommentar-Formular
  const textarea = window_.querySelector("textarea");
  const sendBtn = window_.querySelector(".modal-comment-send");
  textarea.addEventListener("input", () => {
    sendBtn.disabled = !textarea.value.trim();
  });
  sendBtn.addEventListener("click", async () => {
    const text = textarea.value.trim();
    if (!text) return;
    sendBtn.disabled = true;
    await api(\`/api/issues/\${issue.id}/comment\`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
    });
    closeModal();
    const freshIssues = await (await api("/api/issues")).json();
    buildBoard(freshIssues);
    const fresh = freshIssues.find(i => i.id === issue.id);
    if (fresh) openModal(fresh);
  });

  // Bearbeiten
  window_.querySelector(".modal-edit-btn").addEventListener("click", () => {
    enterEditMode(window_, issue, mainBody);
  });

  // Schließen nur über × oder Escape — ein Klick neben das Modal schließt NICHT.
  // "Modal" heisst modal: kein versehentliches Zugehen bei Klick auf den Backdrop.
  window_.querySelector(".modal-close").addEventListener("click", closeModal);
  document.addEventListener("keydown", handleEsc);
}

function enterEditMode(window_, issue, mainBody) {
  // Overlay sperren: Backdrop-Klick und Escape schließen jetzt nicht mehr hart,
  // damit im Edit-Formular keine Eingaben verloren gehen.
  const overlay = window_.closest(".modal-overlay");
  if (overlay) {
    overlay.dataset.locked = "1";
    overlay._onCancel = cancelEdit;
  }

  const editBtn = window_.querySelector(".modal-edit-btn");
  if (editBtn) editBtn.style.display = "none";

  // Im Edit-Modus nur noch Speichern/Abbrechen — "×" ausblenden.
  const closeBtn = window_.querySelector(".modal-close");
  if (closeBtn) closeBtn.style.display = "none";

  function cancelEdit() {
    closeModal();
    openModal(issue);
  }

  const commentsEl = window_.querySelector(".modal-comments");
  const commentFormEl = window_.querySelector(".modal-comment-form");
  if (commentsEl) commentsEl.style.display = "none";
  if (commentFormEl) commentFormEl.style.display = "none";

  const bodyEl = window_.querySelector(".modal-body");
  bodyEl.innerHTML =
    \`<div class="new-issue-field">
      <label for="edit-issue-title">\${escHtml(tx("feldTitel"))}</label>
      <input id="edit-issue-title" type="text">
    </div>
    <div class="new-issue-field">
      <label for="edit-issue-body">\${escHtml(tx("feldBeschreibung"))}</label>
      <textarea id="edit-issue-body"></textarea>
    </div>
    <button class="modal-comment-send edit-save-btn">\${escHtml(tx("speichern"))}</button>
    <button class="modal-edit-cancel-btn" type="button">\${escHtml(tx("abbrechen"))}</button>\`;

  const titleInput = bodyEl.querySelector("#edit-issue-title");
  const bodyInput = bodyEl.querySelector("#edit-issue-body");
  titleInput.value = issue.title;
  bodyInput.value = mainBody;

  // Epics: Kuerzel + Farbe editierbar (per DOM eingefuegt, um verschachtelte Templates zu vermeiden).
  const isEpic = issue.type === "epic";
  let shortcodeInput = null;
  let getEpicColor = null;
  if (isEpic) {
    const field = document.createElement("div");
    field.className = "new-issue-field";
    field.innerHTML =
      '<label for="edit-issue-shortcode">' + escHtml(tx("feldKuerzel")) + '</label>' +
      '<input id="edit-issue-shortcode" type="text" maxlength="6" placeholder="' + escAttr(tx("kuerzelPlatzhalter")) + '">' +
      '<label style="margin-top:8px">' + escHtml(tx("feldFarbe")) + '</label>' +
      '<div class="epic-color-picker" id="edit-issue-color"></div>';
    titleInput.closest(".new-issue-field").after(field);
    shortcodeInput = field.querySelector("#edit-issue-shortcode");
    shortcodeInput.value = issue.shortcode || "";
    getEpicColor = buildColorPicker(field.querySelector("#edit-issue-color"), issue.color || "");
  }

  const saveBtn = bodyEl.querySelector(".edit-save-btn");
  saveBtn.addEventListener("click", async () => {
    const newTitle = titleInput.value.trim();
    if (!newTitle) return;
    saveBtn.disabled = true;
    const payload = { title: newTitle, body: bodyInput.value };
    if (isEpic) {
      payload.shortcode = shortcodeInput.value.trim();
      payload.color = getEpicColor();
    }
    const res = await api(\`/api/issues/\${issue.id}/edit\`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      alert(tx("speichernFehler", { fehler: err.error || res.status }));
      saveBtn.disabled = false;
      return;
    }
    closeModal();
    if (currentView === "list") loadList();
    else loadBoard();
  });

  bodyEl.querySelector(".modal-edit-cancel-btn").addEventListener("click", cancelEdit);

  titleInput.focus();
}

function handleEsc(e) {
  if (e.key !== "Escape") return;
  const overlay = document.querySelector(".modal-overlay");
  // Gesperrtes Formular: Escape wirkt als Abbrechen, nicht als harter Close.
  if (overlay && overlay.dataset.locked === "1") {
    if (typeof overlay._onCancel === "function") overlay._onCancel();
    return;
  }
  closeModal();
}

function closeModal() {
  const overlay = document.querySelector(".modal-overlay");
  if (overlay) overlay.remove();
  document.removeEventListener("keydown", handleEsc);
}

const NEW_ISSUE_TEMPLATE = tx("vorlageNeuesIssue");

async function openNewIssueModal(opts) {
  opts = opts || {};
  await loadEpicsMap();
  const epics = Object.values(epicsById);

  const overlay = document.createElement("div");
  overlay.className = "modal-overlay";

  const window_ = document.createElement("div");
  window_.className = "modal-window";
  window_.innerHTML =
    \`<div class="modal-header">
      <div class="modal-title">\${escHtml(tx("neuesIssue"))}</div>
      <button class="modal-close" aria-label="Schliessen">×</button>
    </div>
    <div class="modal-body">
      <div class="new-issue-field">
        <label for="new-issue-type">\${escHtml(tx("feldTyp"))}</label>
        <select id="new-issue-type">
          <option value="task">Task</option>
          <option value="story">Story</option>
          <option value="epic">Epic</option>
        </select>
      </div>
      <div class="new-issue-field" id="new-issue-parent-field">
        <label for="new-issue-parent">\${escHtml(tx("feldEpic"))}</label>
        <select id="new-issue-parent"></select>
      </div>
      <div class="new-issue-field" id="new-issue-epic-fields" style="display:none">
        <label for="new-issue-shortcode">\${escHtml(tx("feldKuerzel"))}</label>
        <input id="new-issue-shortcode" type="text" maxlength="6" placeholder="\${escAttr(tx("kuerzelPlatzhalter"))}">
        <label style="margin-top:8px">\${escHtml(tx("feldFarbe"))}</label>
        <div class="epic-color-picker" id="new-issue-color"></div>
      </div>
      <div class="new-issue-field">
        <label for="new-issue-title">\${escHtml(tx("feldTitel"))}</label>
        <input id="new-issue-title" type="text" placeholder="\${escAttr(tx("titelPlatzhalter"))}">
      </div>
      <div class="new-issue-field">
        <label for="new-issue-body">\${escHtml(tx("feldBeschreibung"))}</label>
        <textarea id="new-issue-body"></textarea>
      </div>
      <button class="modal-comment-send new-issue-create" disabled>\${escHtml(tx("anlegen"))}</button>
      <button class="modal-edit-cancel-btn new-issue-cancel" type="button">\${escHtml(tx("abbrechen"))}</button>
    </div>\`;

  overlay.appendChild(window_);
  document.body.appendChild(overlay);

  // Formular-Modal: von Anfang an gesperrt, damit Backdrop/Escape den Entwurf nicht verwerfen.
  overlay.dataset.locked = "1";
  overlay._onCancel = closeModal;

  const typeSelect = window_.querySelector("#new-issue-type");
  const parentField = window_.querySelector("#new-issue-parent-field");
  const parentSelect = window_.querySelector("#new-issue-parent");
  const titleInput = window_.querySelector("#new-issue-title");
  const bodyInput = window_.querySelector("#new-issue-body");
  const createBtn = window_.querySelector(".new-issue-create");
  const epicFields = window_.querySelector("#new-issue-epic-fields");
  const shortcodeInput = window_.querySelector("#new-issue-shortcode");
  const getEpicColor = buildColorPicker(window_.querySelector("#new-issue-color"), "");
  bodyInput.value = NEW_ISSUE_TEMPLATE;

  parentSelect.innerHTML = '<option value="">' + escHtml(tx("keinEpic")) + '</option>' +
    epics.map(function (e) {
      return '<option value="' + escHtml(e.id) + '">' + escHtml(epicShortcode(e)) + ' – ' + escHtml(e.title) + '</option>';
    }).join('');

  typeSelect.value = opts.type || "task";
  if (opts.parent) parentSelect.value = opts.parent;

  function syncTypeFields() {
    // Epics haben keinen Parent (E4/E5), dafuer Kuerzel + Farbe.
    const isEpic = typeSelect.value === "epic";
    parentField.style.display = isEpic ? "none" : "";
    epicFields.style.display = isEpic ? "" : "none";
  }
  syncTypeFields();
  typeSelect.addEventListener("change", syncTypeFields);

  titleInput.addEventListener("input", () => {
    createBtn.disabled = !titleInput.value.trim();
  });

  createBtn.addEventListener("click", async () => {
    const title = titleInput.value.trim();
    if (!title) return;
    createBtn.disabled = true;
    const type = typeSelect.value;
    const parent = type === "epic" ? "" : parentSelect.value;
    const payload = { title, body: bodyInput.value, type, parent };
    if (type === "epic") {
      payload.shortcode = shortcodeInput.value.trim();
      payload.color = getEpicColor();
    }
    const res = await api("/api/issues", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      alert(tx("anlegenFehler", { fehler: err.error || res.status }));
      createBtn.disabled = false;
      return;
    }
    closeModal();
    if (currentEpicDetail) openEpicDetail(currentEpicDetail);
    else if (currentView === "list") loadList();
    else if (currentView === "epics") loadEpics();
    else loadBoard();
  });

  titleInput.focus();
  // Schliessen nur ueber Abbrechen/Anlegen — "×" ausblenden, kein Backdrop-Schliessen.
  window_.querySelector(".modal-close").style.display = "none";
  window_.querySelector(".new-issue-cancel").addEventListener("click", closeModal);
  document.addEventListener("keydown", handleEsc);
}

function buildCard(issue) {
  const card = document.createElement("div");
  card.className = "card";
  card.draggable = true;
  card.dataset.id = issue.id;

  const epic = issue.parent ? epicsById[issue.parent] : null;
  let badgeHtml = "";
  if (epic) {
    const c = epicColor(epic);
    card.style.borderLeft = "4px solid " + c;
    badgeHtml =
      '<div class="card-epic" style="color:' + c + ';background:color-mix(in srgb,' + c + ' 13%,#fff)">' +
        '<span class="card-epic-dot" style="background:' + c + '"></span>' + escHtml(epicShortcode(epic)) +
      '</div>';
  }

  card.innerHTML =
    badgeHtml +
    \`<div class="card-header">
      <span class="card-id">#\${escHtml(issue.id)}</span>
      <span class="card-title">\${escHtml(issue.title)}</span>
    </div>\`;

  let dragging = false;
  card.addEventListener("dragstart", (e) => {
    dragging = true;
    e.dataTransfer.setData("text/plain", issue.id);
    card.classList.add("dragging");
  });
  card.addEventListener("dragend", () => {
    card.classList.remove("dragging");
    setTimeout(() => { dragging = false; }, 0);
  });

  card.querySelector(".card-header").addEventListener("click", () => {
    if (!dragging) openModal(issue);
  });

  return card;
}

function escHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

// Fuer Texte in Attributwerten (title, placeholder): zusaetzlich das Anfuehrungszeichen.
function escAttr(str) {
  return escHtml(str).replace(/"/g, "&quot;");
}

async function moveIssue(id, to) {
  const res = await api("/api/issues/" + id + "/move", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ to }),
  });
  if (res.ok) {
    await loadBoard();
  }
}

async function loadBoard() {
  await loadEpicsMap();
  const res = await api("/api/issues");
  const issues = await res.json();
  buildBoard(issues);
}

// --- View-Switching ---
let currentView = 'board';
const activeFilters = new Set(['backlog','ready','in_progress','in_review','done']);

function switchView(v) {
  currentView = v;
  document.getElementById('board').style.display = v === 'board' ? '' : 'none';
  document.getElementById('list-view').style.display = v === 'list' ? '' : 'none';
  document.getElementById('epics-view').style.display = v === 'epics' ? '' : 'none';
  document.getElementById('btn-board').classList.toggle('active', v === 'board');
  document.getElementById('btn-list').classList.toggle('active', v === 'list');
  document.getElementById('btn-epics').classList.toggle('active', v === 'epics');
  if (v === 'list') loadList();
  if (v === 'epics') loadEpics();
}

// --- Epic-Zuordnung, Farbe, Kürzel ---
let epicsById = {};
// Feste Palette (mittel-kräftige Töne, Light Mode) für Epics ohne eigenes color-Feld.
const EPIC_PALETTE = ['#534AB7','#1D9E75','#D4537E','#185FA5','#BA7517','#993C1D','#0F6E56','#0C447C'];

function hashId(id) {
  let h = 0; const s = String(id);
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h;
}
function epicColor(epic) {
  if (!epic) return '#5e6c84';
  // Nur eine Hex-Farbe geht in Stil und HTML; alles andere faellt auf die Palette (Issue #2571).
  const c = (epic.color || '').trim();
  return /^#[0-9A-Fa-f]{3,8}$/.test(c) ? c : EPIC_PALETTE[hashId(epic.id) % EPIC_PALETTE.length];
}
function epicShortcode(epic) {
  if (!epic) return '';
  const s = (epic.shortcode || '').trim();
  if (s) return s;
  const words = (epic.title || '').split(/\\s+/).filter(Boolean);
  const initials = words.map(w => w[0]).join('').slice(0, 3).toUpperCase();
  return initials || 'EPIC';
}
// Baut eine Farb-Swatch-Auswahl (Palette + "automatisch") in container und liefert
// einen Getter, der den gewaehlten Farbwert zurueckgibt ('' = automatisch/Fallback).
function buildColorPicker(container, initial) {
  let selected = (initial || '').trim();
  container.innerHTML = '';
  const swatches = [];
  const options = [''].concat(EPIC_PALETTE);
  options.forEach(function (val) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'epic-swatch' + (val === selected ? ' selected' : '');
    if (val) { b.style.background = val; b.title = val; }
    else { b.classList.add('epic-swatch-auto'); b.textContent = 'A'; b.title = tx('farbeAutomatisch'); }
    b.addEventListener('click', function () {
      selected = val;
      swatches.forEach(function (s) { s.el.classList.toggle('selected', s.val === selected); });
    });
    container.appendChild(b);
    swatches.push({ el: b, val: val });
  });
  return function () { return selected; };
}
async function loadEpicsMap() {
  try {
    const res = await api('/api/epics');
    const epics = await res.json();
    epicsById = {};
    for (const e of epics) epicsById[e.id] = e;
  } catch (e) { epicsById = {}; }
}

// --- Epics-Ansicht ---
let currentEpicDetail = null;

async function loadEpics() {
  currentEpicDetail = null;
  const res = await api('/api/epics');
  const epics = await res.json();
  buildEpics(epics);
}

function buildEpics(epics) {
  const container = document.getElementById('epics-view');
  container.innerHTML = '';
  if (!epics.length) {
    const empty = document.createElement('div');
    empty.className = 'epics-empty';
    empty.textContent = tx('keineEpics');
    container.appendChild(empty);
    return;
  }
  for (const epic of epics) {
    const total = epic.progress.total, done = epic.progress.done;
    const pct = total ? Math.round(done / total * 100) : 0;
    const color = epicColor(epic);
    const card = document.createElement('div');
    card.className = 'epic-card';
    card.style.borderLeftColor = color;
    const chip = '<span class="epic-code" style="color:' + escHtml(color) + '">' + escHtml(epicShortcode(epic)) + '</span>';
    card.innerHTML =
      '<div class="epic-card-head">' +
        '<span class="epic-dot" style="background:' + escHtml(color) + '"></span>' +
        chip +
        '<span class="epic-name">' + escHtml(epic.title) + '</span>' +
      '</div>' +
      '<div class="epic-desc">' + escHtml(bodyExcerpt(epic.body || '')) + '</div>' +
      '<div class="epic-progress">' +
        '<div class="epic-progress-bar"><div class="epic-progress-fill" style="width:' + pct + '%;background:' + escHtml(color) + '"></div></div>' +
        '<span class="epic-progress-label">' + escHtml(tx('storiesFertig', { done: done, total: total })) + '</span>' +
      '</div>';
    card.addEventListener('click', () => openEpicDetail(epic));
    container.appendChild(card);
  }
}

async function openEpicDetail(epic) {
  currentEpicDetail = epic;
  const res = await api('/api/issues');
  const all = await res.json();
  const children = all.filter(i => i.type !== 'epic' && i.parent === epic.id);

  const container = document.getElementById('epics-view');
  container.innerHTML = '';
  const color = epicColor(epic);
  const codeHtml = '<span class="epic-code" style="color:' + escHtml(color) + '">' + escHtml(epicShortcode(epic)) + '</span>';

  const head = document.createElement('div');
  head.className = 'epic-detail-head';
  head.innerHTML =
    '<button class="epic-back" type="button">' + escHtml(tx('alleEpics')) + '</button>' +
    '<div class="epic-detail-title"><span class="epic-dot" style="background:' + escHtml(color) + '"></span>' + codeHtml +
      '<span class="epic-name">' + escHtml(epic.title) + '</span></div>' +
    '<button class="new-issue-btn epic-add-story" type="button">' + escHtml(tx('neueStory')) + '</button>';
  container.appendChild(head);
  head.querySelector('.epic-back').addEventListener('click', () => loadEpics());
  head.querySelector('.epic-add-story').addEventListener('click', () => openNewIssueModal({ type: 'story', parent: epic.id }));

  if (!children.length) {
    const empty = document.createElement('div');
    empty.className = 'epics-empty';
    empty.textContent = tx('keineStories');
    container.appendChild(empty);
    return;
  }

  const byStatus = {};
  for (const col of COLUMNS) byStatus[col.key] = [];
  for (const c of children) { (byStatus[c.status] || byStatus['backlog']).push(c); }

  const mini = document.createElement('div');
  mini.className = 'epic-mini-board';
  for (const col of COLUMNS) {
    const items = byStatus[col.key] || [];
    const colEl = document.createElement('div');
    colEl.className = 'epic-mini-col col-' + col.key;
    colEl.appendChild(spaltenKopf('epic-mini-colhead', col.label, 'epic-mini-count', items.length));
    const bodyEl = document.createElement('div');
    bodyEl.className = 'epic-mini-body';
    for (const child of items) {
      const card = document.createElement('div');
      card.className = 'epic-mini-card';
      card.innerHTML = '<span class="card-id">#' + escHtml(child.id) + '</span> <span class="card-title">' + escHtml(child.title) + '</span>';
      card.addEventListener('click', () => openModal(child));
      bodyEl.appendChild(card);
    }
    colEl.appendChild(bodyEl);
    mini.appendChild(colEl);
  }
  container.appendChild(mini);
}

// --- Listenansicht ---
const LIST_STATUSES = [
  { key: 'backlog',     label: 'Backlog' },
  { key: 'ready',       label: 'Ready' },
  { key: 'in_progress', label: 'In Progress' },
  { key: 'in_review',   label: 'In Review' },
  { key: 'done',        label: 'Done' },
  { key: 'archived',    label: tx('statusArchiv') },
];

function bodyExcerpt(raw) {
  return raw.replace(/\\n/g, ' ').replace(/#+\\s*/g, '').replace(/[*_\`]/g, '').trim().slice(0, 240);
}

function buildList(issues) {
  const container = document.getElementById('list-view');
  container.innerHTML = '';
  container.style.setProperty('--excerpt-w', storedExcerptWidth() + '%');

  // Filter-Leiste
  const filterBar = document.createElement('div');
  filterBar.className = 'list-filter';
  for (const s of LIST_STATUSES) {
    const btn = document.createElement('button');
    btn.className = 'list-filter-btn' + (activeFilters.has(s.key) ? ' active' : '');
    btn.textContent = s.label;
    btn.dataset.key = s.key;
    btn.addEventListener('click', () => {
      if (activeFilters.has(s.key)) activeFilters.delete(s.key);
      else activeFilters.add(s.key);
      buildList(issues);
    });
    filterBar.appendChild(btn);
  }
  container.appendChild(filterBar);

  // Gefiltertes + sortiertes Issue-Array (Epics sind keine Listen-Karten, E5)
  const visible = issues
    .filter(i => i.type !== 'epic' && activeFilters.has(i.status))
    .sort((a, b) => {
      const pa = a.priority ?? Infinity, pb = b.priority ?? Infinity;
      if (pa !== pb) return pa - pb;
      return (a.id || '').localeCompare(b.id || '');
    });

  if (visible.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty';
    empty.textContent = tx('keineIssues');
    container.appendChild(empty);
    return;
  }

  for (const issue of visible) {
    const row = buildListRow(issue);
    container.appendChild(row);
  }

}

let listAllIssues = [];
let listDragId = null;
let listResizing = false;

const EXCERPT_WIDTH_KEY = 'stellwerk.listExcerptWidth';

function clampExcerptWidth(pct) {
  return Math.min(75, Math.max(25, pct));
}

function storedExcerptWidth() {
  const v = parseFloat(localStorage.getItem(EXCERPT_WIDTH_KEY));
  return isNaN(v) ? 50 : clampExcerptWidth(v);
}

function startListResize() {
  const container = document.getElementById('list-view');
  listResizing = true;
  container.classList.add('resizing');
  const onMove = (e) => {
    const rect = container.getBoundingClientRect();
    const pct = clampExcerptWidth(((rect.right - e.clientX) / rect.width) * 100);
    container.style.setProperty('--excerpt-w', pct + '%');
  };
  const onUp = () => {
    document.removeEventListener('mousemove', onMove);
    document.removeEventListener('mouseup', onUp);
    container.classList.remove('resizing');
    const current = parseFloat(container.style.getPropertyValue('--excerpt-w'));
    localStorage.setItem(EXCERPT_WIDTH_KEY, String(isNaN(current) ? 50 : current));
    // Flag erst nach dem Click-Event zuruecksetzen, damit kein Modal aufgeht
    setTimeout(() => { listResizing = false; }, 0);
  };
  document.addEventListener('mousemove', onMove);
  document.addEventListener('mouseup', onUp);
}

function buildListRow(issue) {
  const row = document.createElement('div');
  row.className = 'list-row';
  row.dataset.id = issue.id;
  const isArchived = issue.status === 'archived';

  const badge = STATUS_BADGE[issue.status] || { bg: '#e0e0e0', color: '#444', label: issue.status };
  const badgeEl = \`<span class="modal-badge list-badge" style="background:\${badge.bg};color:\${badge.color}">\${escHtml(badge.label)}</span>\`;

  const epic = issue.parent ? epicsById[issue.parent] : null;
  let epicEl = '';
  if (epic) {
    const c = epicColor(epic);
    row.style.borderLeft = '3px solid ' + c;
    epicEl = '<span class="list-epic card-epic" style="color:' + c + ';background:color-mix(in srgb,' + c + ' 13%,#fff)">' +
      '<span class="card-epic-dot" style="background:' + c + '"></span>' + escHtml(epicShortcode(epic)) + '</span>';
  }

  row.innerHTML =
    \`<span class="list-handle\${isArchived ? ' disabled' : ''}" title="\${escAttr(tx('reihenfolgeAendern'))}">⠿</span>
     <span class="list-id">#\${escHtml(issue.id)}</span>
     \${badgeEl}\${epicEl}
     <span class="list-title">\${escHtml(issue.title)}</span>
     <span class="list-resizer" title="\${escAttr(tx('spaltenbreiteZiehen'))}"></span>
     <span class="list-excerpt">\${escHtml(bodyExcerpt(issue.body || ''))}</span>\`;

  const resizer = row.querySelector('.list-resizer');
  resizer.addEventListener('mousedown', (e) => {
    e.preventDefault();
    e.stopPropagation();
    startListResize();
  });
  resizer.addEventListener('click', (e) => e.stopPropagation());

  if (!isArchived) {
    row.draggable = true;
    row.addEventListener('dragstart', (e) => {
      if (listResizing) { e.preventDefault(); return; }
      listDragId = issue.id;
      e.dataTransfer.setData('text/plain', issue.id);
      e.dataTransfer.effectAllowed = 'move';
      setTimeout(() => { row.style.opacity = '0.4'; }, 0);
    });
    row.addEventListener('dragend', () => {
      row.style.opacity = '';
      document.querySelectorAll('.list-row').forEach(r => r.classList.remove('drag-target'));
      listDragId = null;
    });
  }

  row.addEventListener('dragover', (e) => {
    if (!listDragId || listDragId === issue.id) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    document.querySelectorAll('.list-row').forEach(r => r.classList.remove('drag-target'));
    row.classList.add('drag-target');
  });
  row.addEventListener('drop', (e) => {
    e.preventDefault();
    row.classList.remove('drag-target');
    if (!listDragId || listDragId === issue.id) return;
    const container = document.getElementById('list-view');
    const draggedEl = container.querySelector(\`.list-row[data-id="\${listDragId}"]\`);
    if (draggedEl) container.insertBefore(draggedEl, row);
    listSaveOrder();
    listDragId = null;
  });

  let clicking = false;
  row.addEventListener('mousedown', () => { clicking = true; });
  row.addEventListener('dragstart', () => { clicking = false; });
  row.addEventListener('click', () => { if (clicking) openModal(issue); clicking = false; });
  return row;
}

async function listSaveOrder() {
  const container = document.getElementById('list-view');
  const orderedIds = [...container.querySelectorAll('.list-row')].map(r => r.dataset.id).filter(Boolean);
  const reorderIds = listAllIssues
    .filter(i => i.status !== 'archived')
    .sort((a, b) => {
      const ai = orderedIds.indexOf(a.id), bi = orderedIds.indexOf(b.id);
      return (ai === -1 ? 9999 : ai) - (bi === -1 ? 9999 : bi);
    })
    .map(i => i.id);
  await api('/api/issues/reorder', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ids: reorderIds }),
  });
  reorderIds.forEach((id, idx) => {
    const iss = listAllIssues.find(i => i.id === id);
    if (iss) iss.priority = idx + 1;
  });
}

async function loadList() {
  await loadEpicsMap();
  const [res, archRes] = await Promise.all([
    api('/api/issues'),
    activeFilters.has('archived') ? api('/api/issues?archive=1') : Promise.resolve(null),
  ]);
  const issues = await res.json();
  const archived = archRes ? await archRes.json() : [];
  listAllIssues = [...issues, ...archived];
  buildList(listAllIssues);
}

// --- Auto-Refresh: pollt /api/state und laedt die aktuelle Ansicht neu, wenn sich
// der issues/-Ordner extern geaendert hat (z.B. board.mjs verschiebt ein Issue).
let pollLastSig = null;
let pollPending = false;
let pollTimer = null;
let dragActive = false;
document.addEventListener('dragstart', function () { dragActive = true; });
document.addEventListener('dragend', function () { dragActive = false; });

function pollIsIdle() {
  // Kein Reload waehrend ein Modal offen ist oder ein Drag laeuft.
  return !document.querySelector('.modal-overlay') && !dragActive;
}
function pollRefreshView() {
  if (currentEpicDetail) return openEpicDetail(currentEpicDetail);
  if (currentView === 'list') return loadList();
  if (currentView === 'epics') return loadEpics();
  return loadBoard();
}
async function pollState() {
  let sig;
  try {
    const res = await api('/api/state');
    if (!res.ok) return;
    sig = (await res.json()).sig;
  } catch (e) { return; }
  if (pollLastSig === null) { pollLastSig = sig; return; }
  if (sig !== pollLastSig) { pollLastSig = sig; pollPending = true; }
  // Geaenderte Signatur nur anwenden, wenn idle — sonst gemerkt lassen und spaeter nachholen.
  if (pollPending && pollIsIdle()) {
    pollPending = false;
    await pollRefreshView();
  }
}
function pollStart() {
  if (pollTimer) return;
  pollTimer = setInterval(pollState, 3000);
}
function pollStop() {
  if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
}
document.addEventListener('visibilitychange', function () {
  // Bei verstecktem Tab pausieren, bei Rueckkehr sofort refreshen.
  if (document.hidden) pollStop();
  else { pollStart(); pollState(); }
});

async function init() {
  document.getElementById("board-copyright").textContent =
    "© " + new Date().getFullYear() + " Manfred Wolff";
  const res = await api("/api/config");
  const cfg = await res.json();
  if (cfg.columns && cfg.columns.length) COLUMNS = cfg.columns;
  if (cfg.boardName) {
    const title = cfg.boardName + " Board";
    document.getElementById("board-title").textContent = title;
    document.title = title;
  }
  if (cfg.root) {
    document.getElementById("board-subtitle").textContent =
      tx("untertitelMitRoot", { root: cfg.root });
  }
  if (cfg.version) {
    document.getElementById("board-version").textContent = "v" + cfg.version;
  }
  await loadBoard();
  await pollState(); // Signatur seeden (erster Aufruf laedt nicht neu)
  pollStart();
}

// Als Listener statt als onclick: Die Richtlinie der Seite weist Inline-Handler ab (Issue #3553).
document.getElementById("btn-board").addEventListener("click", () => switchView("board"));
document.getElementById("btn-list").addEventListener("click", () => switchView("list"));
document.getElementById("btn-epics").addEventListener("click", () => switchView("epics"));
document.getElementById("btn-new").addEventListener("click", () => openNewIssueModal());

init();
</script>
</body>
</html>`;
}

// --- Start ---

// Gesetzt erst beim Start als Kommando; handleRequest liest beides.
let args = {};
let config = {};

function starten(argv) {
  args = parseArgs(argv);
  if (args.help) {
    process.stdout.write(helpText());
    process.exit(0);
  }
  config = loadConfig();
  zugangsToken = randomBytes(32).toString("hex");
  const issuesDir = resolve(config.local?.issuesDir || "issues");
  // Vorrang: config.local.uiPort (workflow.config.json) > --port > Default 3000.
  const port = config.local?.uiPort ?? args.port ?? 3000;

  const server = createServer((req, res) => {
    try {
      handleRequest(req, res, issuesDir);
    } catch (e) {
      res.writeHead(500);
      res.end(e.message);
    }
  });

  const logArchiveError = (e) => process.stderr.write(`${t("archivierungFehler", { fehler: e.message })}\n`);
  archiveOldIssues(issuesDir).catch(logArchiveError);
  setInterval(() => archiveOldIssues(issuesDir).catch(logArchiveError), 60 * 60 * 1000);

  // Nur Loopback: ohne Host bindet Node an alle Netzadressen des Rechners (Issue #2571).
  server.listen(port, "127.0.0.1", () => {
    console.log(t("laeuftAuf", { port }));
    console.log(t("issuesVerzeichnis", { pfad: issuesDir }));
  });
}

// Nur als Kommando starten, nicht beim Import durch die Tests (Issue #1500).
// realpathSync statt resolve: Node loest fuer import.meta.url Symlinks auf (macOS:
// /var -> /private/var), ein nur normalisierter argv[1] wuerde dann nie passen.
let alsKommando = false;
if (process.argv[1]) {
  try {
    alsKommando = realpathSync(process.argv[1]) === fileURLToPath(import.meta.url);
  } catch { /* argv[1] nicht aufloesbar -> kein Start */ }
}
if (alsKommando) starten(process.argv.slice(2));
