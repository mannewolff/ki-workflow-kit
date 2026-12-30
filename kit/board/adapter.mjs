// SPDX-License-Identifier: MIT
/**
 * board/adapter.mjs — die Adapter des Board-Werkzeugs (Issue #1217, Plan #1199, E17):
 * GitHub, CI-Status, GitLab, Local, Toolbox und die Adapter-Auswahl.
 *
 * Ein Teil von kit/board.mjs. Der Einstieg laedt ihn erst nach der Auskunft ueber
 * --version und --help und exportiert seine Namen unveraendert weiter. Dieser Teil
 * importiert nie aus dem Einstieg: Der Einstieg laedt die Teile, ein Rueckimport waere
 * ein Zyklus.
 *
 * Der Runner laedt diesen Teil als Nachbarn ueber einen nicht literalen Pfad
 * (NACHBAR_DIR, #498) fuer TOOLBOX_BUDGET_NACHT_MS. Die Importanalyse sieht das nicht;
 * die Kopplung steht darum von Hand in den `areas` der Pruefkommandos (E3).
 *
 * Bewusst ohne eigene KIT_VERSION (Plan #1199, E19): Die Teile kommen im selben
 * Verzeichnis-Blob wie der Einstieg und werden nie einzeln verteilt.
 *
 * QUELLE DER WAHRHEIT: Diese Datei wird im Kit-Repo (claude-workflow-kit) gepflegt.
 * Aenderungen ausschliesslich hier vornehmen, danach `node tools/sync-blobs.mjs`.
 */

import { readFileSync, writeFileSync, existsSync, readdirSync, mkdirSync, lstatSync, openSync, closeSync, constants as fsKonstanten } from "node:fs";
import { resolve, join, dirname, basename } from "node:path";
import { homedir } from "node:os";
import { randomUUID } from "node:crypto";

import { VALID_STATUSES, columnLabels, isStateColumn, execJSON, exec, gitRemoteUrl, normalizeRepoName,
  RUECKMELDUNG, BoardError, fail, sleep, labelNamesFrom, labelMapFrom, withLabels, normalizeComments,
  labelToStatus, createdFrom, configWurzel } from "./grundlagen.mjs";
import { kitTokenDateiFuer } from "./arbeitskopie.mjs";
import { toolboxBudgetMs, toolboxVersuchMs, proxyGesetzt, proxyHinweis, netzfehlerArt, darfWiederholen,
  rueckmeldungFuer, wartezeitMs, VERLAUF_GLEICHZEITIG, hoechstensGleichzeitig, wiederholKommando } from "./wiederholung.mjs";
import { projektSprache, spracheVorgeben, text } from "./namen.mjs";
import { tafelStand, pruefeTafel } from "./tafel-bestaetigung.mjs";
import { normalisiereConfig } from "./config-namen.mjs";
import { strengeVorgaben } from "./strenge.mjs";

// Das Budget unbeaufsichtigter Board-Aufrufe steht im Teil wiederholung. Der Runner
// holt es von hier (Issue #1217): Fuer ihn ist dieser Teil die Adresse der Adapter.
export { TOOLBOX_BUDGET_NACHT_MS } from "./wiederholung.mjs";

// Die Texte an den Menschen liegen unter kit/texte/board-adapter.mjs (Issue #1526).
import { TEXTE } from "../texte/board-adapter.mjs";

export { TEXTE };

/** Ein Text dieses Teils in der Projektsprache (Issue #1480, E13). */
const t = (schluessel, werte) => text(TEXTE, schluessel, werte);

// ============================================================
// Fehlende Labels (Issue #1428, Plan #1420 E6; ohne Rueckfall seit Issue #1552, Plan #1548 E2)
// ============================================================

/**
 * Ein Label fehlt als Definition am Board — der Tracker hat nichts gesetzt. GitHub und das
 * Toolbox-Board melden das so; GitLab legt ein unbekanntes Label beim Setzen selbst an, der
 * lokale Tracker kennt keine Definitionen. Die Meldung bleibt die des Trackers.
 */
export class LabelFehltError extends BoardError {}

// ============================================================
// Einrichtung lesen (Issue #1776, Plan #1767, E5, E8)
// ============================================================

/**
 * `einrichtung()` je Tracker liefert `{ adresse, erreichbar, angemeldet, spalten, labels }`,
 * bei einem Mangel dazu `grund`. Ein Feld traegt seinen Wert, `EINRICHTUNG_ENTFAELLT` (gilt
 * fuer dieses Board nicht) oder `{ nichtPruefbar: <grund> }`. Die Bewertung liegt beim Aufruf
 * `doctor`, nicht hier. Keine der Methoden schreibt, auch nicht in einen Cache.
 */
export const EINRICHTUNG_ENTFAELLT = "entfaellt";

const nichtPruefbar = (grund) => ({ nichtPruefbar: grund });

/** Ein Fehlschlag von `auth status`, der am Weg zum Server liegt und nicht an der Anmeldung (E8). */
const NETZFEHLER_TEXT = /error connecting|could not resolve|no such host|dial tcp|connection (refused|reset)|network is unreachable|timed? ?out|deadline exceeded|ENOTFOUND|ECONNREFUSED|ETIMEDOUT|EAI_AGAIN/i;

function einrichtungUnerreichbar(adresse, grund) {
  const offen = nichtPruefbar(grund);
  return { adresse, erreichbar: false, angemeldet: offen, spalten: offen, labels: offen, grund };
}

function einrichtungOhneAnmeldung(adresse, grund, erreichbar = true) {
  const offen = nichtPruefbar(grund);
  return { adresse, erreichbar, angemeldet: false, spalten: offen, labels: offen, grund };
}

/** `<cli> auth status`: null, wenn angemeldet, sonst die fertige Antwort mit dem Mangel. */
function cliAnmeldung(datei, adresse) {
  try {
    exec(datei, ["auth", "status"]);
    return null;
  } catch (e) {
    return NETZFEHLER_TEXT.test(e.message)
      ? einrichtungUnerreichbar(adresse, e.message)
      : einrichtungOhneAnmeldung(adresse, e.message);
  }
}

/** Ein Lesezugriff nach bestandener Anmeldung: sein Wert, oder bei einem Fehlschlag nicht pruefbar. */
function gelesen(lesen) {
  try {
    return lesen();
  } catch (e) {
    return nichtPruefbar(e.message);
  }
}

// ============================================================
// GitHub-Adapter
// ============================================================

// `gh issue list` blaettert selbst, bis `--limit` erreicht ist, und kennt keinen Wert fuer „alle“: die
// groesste 32-Bit-Zahl liegt ueber jedem Bestand (Issue #3720).
const GITHUB_ALLE = "2147483647";
// Alle Karten mit Body sprengen die 1 MiB, die Node ohne `maxBuffer` puffert (Issue #3720).
const GITHUB_LISTE_PUFFER = 256 * 1024 * 1024;

export class GitHubIssueTracker {
  _repoName = null;
  _projectId = null;
  _statusField = null; // { id, options: { [status]: optionId } }
  _projectNumberCache = null;

  constructor(config) {
    this._cfg = config;
  }

  _repo() {
    if (!this._repoName) {
      this._repoName = exec("gh", ["repo", "view", "--json", "nameWithOwner", "-q", ".nameWithOwner"]);
    }
    return this._repoName;
  }

  _owner() {
    return this._repo().split("/")[0];
  }

  // Ohne konfigurierte github.projectNumber wird versucht, die Nummer automatisch zu
  // erkennen: gibt es fuer den Owner genau ein GitHub Project, wird dieses verwendet
  // (mit Hinweis, kein stiller Schreibzugriff auf workflow.config.json). Bei keinem
  // oder mehreren Projects bleibt es beim harten Fehler mit Projekt-Liste. Ergebnis
  // wird pro Prozess memoisiert und die Auto-Erkennung zusaetzlich prozessuebergreifend
  // gecacht (siehe _readAutoProjectNumberCache), damit nicht jeder Aufruf ohne
  // konfigurierte Nummer erneut gh project list kostet.
  _projectNumber() {
    if (this._projectNumberCache) return this._projectNumberCache;

    const configured = this._cfg.github?.projectNumber;
    if (configured) {
      this._projectNumberCache = configured;
      return configured;
    }

    const owner = this._owner();
    const cachedAuto = this._readAutoProjectNumberCache(owner);
    if (cachedAuto) {
      this._projectNumberCache = cachedAuto;
      return cachedAuto;
    }

    const projekt = this._einzigesProjekt(owner);
    const num = projekt.number;
    process.stderr.write(`${t("projektAutomatisch", { num, titel: projekt.title, owner })}\n`);
    this._writeAutoProjectNumberCache(owner, num);
    this._projectNumberCache = num;
    return num;
  }

  /** Das einzige GitHub Project des Owners; bei keinem oder mehreren ein harter Fehler. Schreibt nichts. */
  _einzigesProjekt(owner) {
    const projects = execJSON("gh", ["project", "list", "--owner", owner, "--format", "json"]).projects || [];
    if (projects.length === 1) return projects[0];
    if (projects.length === 0) {
      throw new BoardError(t("projektKeines", { owner }));
    }
    const list = projects.map((p) => `#${p.number} (${p.title})`).join(", ");
    throw new BoardError(t("projektMehrere", { owner, liste: list }));
  }

  /**
   * Die Projektnummer wie `_projectNumber`, aber ohne Cache zu schreiben und ohne Hinweis
   * (Issue #1776, E5): `einrichtung()` darf nichts veraendern.
   */
  _projektNummerLesend() {
    const configured = this._cfg.github?.projectNumber;
    if (configured) return configured;
    const owner = this._owner();
    return this._readAutoProjectNumberCache(owner) || this._einzigesProjekt(owner).number;
  }

  /** Anmeldung, Spalten aus dem Feld Status und Labels des Repos, rein lesend (Issue #1776, E5, E8). */
  async einrichtung() {
    const adresse = gitRemoteUrl();
    const mangel = cliAnmeldung("gh", adresse);
    if (mangel) return mangel;
    return {
      adresse,
      erreichbar: true,
      angemeldet: true,
      spalten: gelesen(() => Object.keys(this._statusFeld(this._projektNummerLesend()).options)),
      labels: gelesen(() => labelNamesFrom(execJSON("gh", ["label", "list", "--json", "name", "--limit", "1000"]))),
    };
  }

  _autoCacheKey(owner) {
    return `${owner}#auto`;
  }

  _readAutoProjectNumberCache(owner) {
    const p = this._metaCachePath();
    if (!existsSync(p)) return null;
    try {
      const all = JSON.parse(readFileSync(p, "utf-8"));
      return all[this._autoCacheKey(owner)]?.projectNumber || null;
    } catch {
      return null;
    }
  }

  _writeAutoProjectNumberCache(owner, num) {
    const p = this._metaCachePath();
    let all = {};
    if (existsSync(p)) {
      try { all = JSON.parse(readFileSync(p, "utf-8")); } catch { all = {}; }
    }
    all[this._autoCacheKey(owner)] = { projectNumber: num };
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, JSON.stringify(all, null, 2) + "\n");
  }

  // Project-ID, Status-Field-ID und Option-IDs aendern sich praktisch nie. Sie werden
  // deshalb persistent gecacht (.claude/board-meta-cache.json), damit nicht jeder
  // board.mjs-Aufruf zwei GraphQL-Abfragen (gh project list / field-list) kostet — der
  // In-Memory-Cache haelt nur innerhalb eines Prozesses, jeder CLI-Aufruf ist aber neu.
  _metaCachePath() {
    return resolve(".claude", "board-meta-cache.json");
  }

  _metaCacheKey() {
    return `${this._owner()}#${this._projectNumber()}`;
  }

  _readMetaCache() {
    const p = this._metaCachePath();
    if (!existsSync(p)) return null;
    let all;
    try {
      all = JSON.parse(readFileSync(p, "utf-8"));
    } catch {
      return null; // korrupte Cache-Datei wie Cache-Miss behandeln
    }
    const entry = all[this._metaCacheKey()];
    if (!entry?.projectId || !entry?.statusField) return null;
    // Bei geaenderten Spalten-Labels ist die Option-Zuordnung veraltet — neu aufbauen.
    if (JSON.stringify(entry.columnLabels) !== JSON.stringify(columnLabels(this._cfg))) return null;
    return entry;
  }

  _writeMetaCache() {
    const p = this._metaCachePath();
    let all = {};
    if (existsSync(p)) {
      try { all = JSON.parse(readFileSync(p, "utf-8")); } catch { all = {}; }
    }
    all[this._metaCacheKey()] = {
      projectId: this._projectId,
      statusField: this._statusField,
      columnLabels: columnLabels(this._cfg),
    };
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, JSON.stringify(all, null, 2) + "\n");
  }

  _invalidateMetaCache() {
    this._projectId = null;
    this._statusField = null;
    const p = this._metaCachePath();
    if (!existsSync(p)) return;
    try {
      const all = JSON.parse(readFileSync(p, "utf-8"));
      delete all[this._metaCacheKey()];
      writeFileSync(p, JSON.stringify(all, null, 2) + "\n");
    } catch {
      // korrupte Datei: der naechste _writeMetaCache ueberschreibt sie ohnehin
    }
  }

  _ensureProjectMeta() {
    if (this._projectId && this._statusField) return;

    const cached = this._readMetaCache();
    if (cached) {
      this._projectId = cached.projectId;
      this._statusField = cached.statusField;
      return;
    }

    this._loadProjectMetaFromApi();
    this._writeMetaCache();
  }

  _loadProjectMetaFromApi() {
    const owner = this._owner();
    const num = this._projectNumber();

    // Project-ID
    const projectList = execJSON("gh", ["project", "list", "--owner", owner, "--format", "json"]);
    const project = (projectList.projects || []).find((p) => p.number === num);
    if (!project) throw new BoardError(t("projektNichtGefunden", { num, owner }));
    this._projectId = project.id;
    this._statusField = this._statusFeld(num);
  }

  /** Das Feld Status des Projects mit seinen Optionen je Kit-Status. Schreibt nichts. */
  _statusFeld(num) {
    const owner = this._owner();
    const fields = execJSON("gh", ["project", "field-list", String(num), "--owner", owner, "--format", "json"]);
    const statusField = (fields.fields || []).find((f) => f.name === "Status");
    if (!statusField) throw new BoardError(t("statusFeldFehlt", { num }));

    const optionMap = {};
    for (const opt of statusField.options || []) {
      // Normalisiere den Option-Namen auf den Status-Enum
      const labels = columnLabels(this._cfg);
      const key = Object.keys(labels).find(
        (k) => labels[k].toLowerCase() === opt.name.toLowerCase()
      );
      if (key) {
        if (labels[key] !== opt.name) {
          process.stderr.write(`${t("spalteSchreibweise", { status: key, label: labels[key], option: opt.name })}\n`);
        }
        optionMap[key] = opt.id;
      }
    }
    return { id: statusField.id, options: optionMap };
  }

  // Gezielter Lookup der Project-Item-ID fuer genau dieses eine Issue via GraphQL-
  // Einzelabfrage (repository -> issue -> projectItems). Kostet ~1 Kontingentpunkt
  // unabhaengig von der Boardgroesse — statt eines paginierten `gh project item-list`
  // ueber alle bis zu 1000 Items, das je nach Board zweistellige Punktzahlen verbraucht.
  _getProjectItemId(issueNumber) {
    const owner = this._owner();
    const repoName = this._repo().split("/")[1];
    const num = this._projectNumber();
    const number = Number(issueNumber);

    const query = [
      "query($owner:String!,$repo:String!,$number:Int!){",
      "  repository(owner:$owner,name:$repo){",
      "    issue(number:$number){",
      "      projectItems(first:20){",
      "        nodes{",
      "          id",
      "          project{ number owner{ ... on User{ login } ... on Organization{ login } } }",
      "        }",
      "      }",
      "    }",
      "  }",
      "}",
    ].join("\n");

    const data = execJSON("gh", [
      "api", "graphql",
      "-f", `query=${query}`,
      "-f", `owner=${owner}`,
      "-f", `repo=${repoName}`,
      "-F", `number=${number}`,
    ]);

    const issue = data?.data?.repository?.issue;
    if (!issue) throw new BoardError(t("issueNichtImRepo", { id: issueNumber, repo: this._repo() }));

    const nodes = issue.projectItems?.nodes || [];
    const item = nodes.find(
      (n) => n.project?.number === num && n.project?.owner?.login === owner
    );
    if (!item) throw new BoardError(t("issueNichtImBoard", { id: issueNumber, num }));
    return item.id;
  }

  async createIssue({ title, body }) {
    const repo = this._repo();
    const output = exec("gh", ["issue", "create", "--repo", repo, "--title", title, "--body", body || ""]);
    // gh gibt ggf. Hinweiszeilen vor der URL aus — URL und ID per Regex extrahieren
    const match = output.match(/(https?:\/\/\S+\/issues\/(\d+))/);
    if (!match) throw new BoardError(t("ghUrlUnlesbar", { ausgabe: output }));
    const url = match[1];
    const id = match[2];

    // Ans Project Board haengen. _projectNumber() wirft, wenn weder konfiguriert
    // noch eindeutig automatisch erkennbar — dann bleibt die Zuordnung aus (Hinweis).
    try {
      const owner = this._owner();
      const num = this._projectNumber();
      exec("gh", ["project", "item-add", String(num), "--owner", owner, "--url", url]);
      // Status auf backlog setzen. item-list zeigt frisch hinzugefuegte Items
      // teils verzoegert (Eventual Consistency) — daher kurzer Retry.
      let lastErr = null;
      for (let attempt = 1; attempt <= 3; attempt++) {
        if (attempt > 1) await sleep(2500);  // eslint-disable-line no-await-in-loop -- NOSONAR S9382: ein Versuch wartet per Definition auf den vorigen
        try {
          await this.moveIssue(id, "backlog");  // eslint-disable-line no-await-in-loop -- NOSONAR S9382: ein Versuch wartet per Definition auf den vorigen
          lastErr = null;
          break;
        } catch (e) {
          lastErr = e;
        }
      }
      if (lastErr) throw lastErr;
    } catch (e) {
      process.stderr.write(`${t("boardZuordnungFehlgeschlagen", { grund: e.message })}\n`);
    }
    return { id, url };
  }

  async getIssue(id) {
    const repo = this._repo();
    // createdAt muss ausdruecklich angefordert werden — gh liefert nur die Felder aus
    // dieser Liste, ein Weglassen waere still zu "kein Anlagedatum" geworden (#457).
    const data = execJSON("gh", ["issue", "view", String(id), "--repo", repo, "--json", "number,title,body,state,comments,labels,createdAt"]);
    return {
      id: String(data.number),
      title: data.title,
      body: data.body,
      status: null, // Board-Status nicht im Issue-Objekt, erfordert Project-Abfrage
      labels: labelNamesFrom(data.labels),
      comments: normalizeComments(data.comments),
      ...createdFrom(data.createdAt),
    };
  }

  async listIssues(status) {
    const repo = this._repo();

    if (!status) {
      // `gh issue list` liefert Labels direkt mit, sobald das Feld angefordert wird
      // (verifiziert 2026-07-29, Issue #180).
      const items = execJSON("gh", ["issue", "list", "--repo", repo, "--state", "open", "--json", "number,title,body,labels"]);
      return items.map((i) => ({
        id: String(i.number), title: i.title, body: i.body, status: null, labels: labelNamesFrom(i.labels),
      }));
    }

    // Filterung nach Board-Status via Project
    let num;
    try {
      num = this._projectNumber();
    } catch {
      process.stderr.write(`${t("keinStatusFilter")}\n`);
      return this.listIssues(undefined);
    }

    this._ensureProjectMeta();
    const items = this._eigeneProjectItems(num);

    const optionId = this._statusField.options[status];
    if (!optionId) throw new BoardError(t("statusOhneOption", { status }));

    const wantedStatus = githubStatusName(status, this._cfg).toLowerCase();
    // Kein ID-Re-Sort: gh project item-list liefert die manuelle Projekt-Reihenfolge,
    // gefiltert auf eine Spalte ist das die Board-Reihenfolge (oben zuerst, #128).
    const gefiltert = items
      .filter((i) => (i.status || "").toLowerCase() === wantedStatus)
      .map((i) => ({
        id: String(i.content.number),
        title: i.content.title,
        body: null,
        status,
        labels: [],
      }));

    return this._mitLabels(gefiltert, repo);
  }

  /**
   * Die Eintraege des Projects, die zu Issues dieses Repositorys gehoeren, in Board-Reihenfolge (Issue #3926).
   * Ein Project darf Karten mehrerer Repositories tragen, und eine Nummer ist nur je Repository eindeutig:
   * Ohne diesen Filter gaelte der Status einer fremden Karte fuer die eigene gleicher Nummer. Ein Eintrag
   * ohne Nummer (Entwurf) oder ohne Herkunft zaehlt nicht als eigener. Auch ein Pull Request ist keine Karte
   * (Issue #3927): Er traegt eine Nummer, fehlt aber in `gh issue list` und kaeme darum ohne seine Labels an.
   */
  _eigeneProjectItems(num) {
    const repo = this._repo().toLowerCase();
    const liste = execJSON("gh", ["project", "item-list", String(num), "--owner", this._owner(), "--format", "json", "--limit", "1000"]);
    return (liste.items || []).filter((i) => i.content?.number != null && i.content.type !== "PullRequest"
      && String(i.content.repository ?? "").toLowerCase() === repo);
  }

  /**
   * Alle Karten des Projects mit Spalte, Body und Labels in Board-Reihenfolge (Issue #3865).
   * `listIssues()` kennt die Spalte nicht, und `listIssues(status)` je Spalte laedt jedes Mal das
   * ganze Project; das ueberstiege im kurzen Durchgang des Taktgebers das Kontingent der API.
   * Streng: Ohne Project oder Labels wirft es, denn an den Labels haengen die Sperren einer Karte.
   */
  async listIssuesMitSpalte() {
    const num = this._projectNumber();
    const spalten = new Map(VALID_STATUSES.map((s) => [githubStatusName(s, this._cfg).toLowerCase(), s]));
    const karten = this._eigeneProjectItems(num)
      .filter((i) => spalten.has((i.status || "").toLowerCase()))
      .map((i) => ({
        id: String(i.content.number), title: i.content.title, body: i.content.body ?? null, status: spalten.get(i.status.toLowerCase()), labels: [],
      }));
    return karten.length === 0 ? karten : this._labelsDazu(karten, this._repo());
  }

  /**
   * Alle Issues jedes Zustands mit Body, ohne Spalte (Issue #1024). `listIssues()` liefert
   * nur offene, `listIssues(status)` keinen Body — `issue auftrag` braucht fuer die
   * Geschwister eines Plans beides und legt die Spalte selbst aus den Spaltenlisten daneben.
   * Die Liste ist vollstaendig: `issue search` schliesst aus ihr, dass es eine Karte nicht gibt (Issue #3720).
   */
  async listAlleMitBody() {
    const items = execJSON("gh", ["issue", "list", "--repo", this._repo(), "--state", "all", "--json", "number,title,body", "--limit", GITHUB_ALLE], { maxBuffer: GITHUB_LISTE_PUFFER });
    return (Array.isArray(items) ? items : []).map((i) => ({ id: String(i.number), title: i.title, body: i.body ?? "" }));
  }

  // `gh project item-list` liefert keine Labels (Issue #180) — sie werden ueber einen
  // zweiten Aufruf nachgeschlagen. Schlaegt der fehl, bleibt es bei labels: [] und die
  // Liste selbst ueberlebt: Ein Netzwerkschluckauf darf einen automatischen Lauf nicht kippen.
  _mitLabels(items, repo) {
    if (items.length === 0) return items;
    try {
      return this._labelsDazu(items, repo);
    } catch (e) {
      process.stderr.write(`${t("labelsNichtNachgeschlagen", { grund: e.message })}\n`);
      return items;
    }
  }

  _labelsDazu(items, repo) {
    const raw = execJSON("gh", ["issue", "list", "--repo", repo, "--state", "all", "--json", "number,labels", "--limit", "1000"]);
    return withLabels(items, labelMapFrom(raw));
  }

  async moveIssue(id, to) {
    this._ensureProjectMeta();
    const itemId = this._getProjectItemId(id);
    this._optionIdFor(to); // wirft frueh, falls Status unbekannt

    try {
      this._editItemStatus(itemId, to);
    } catch (firstErr) {
      // Gecachte IDs koennten veraltet sein (z.B. Option-ID im Project entfernt) —
      // Cache verwerfen, Meta frisch aus der API laden und einmal wiederholen.
      this._invalidateMetaCache();
      this._ensureProjectMeta();
      try {
        this._editItemStatus(itemId, to);
      } catch (retryErr) {
        throw new BoardError(t("statusUpdateFehlgeschlagen", { grund: retryErr.message, erster: firstErr.message }));
      }
    }
  }

  _optionIdFor(status) {
    const optionId = this._statusField.options[status];
    if (!optionId) throw new BoardError(t("statusOhneOption", { status }));
    return optionId;
  }

  _editItemStatus(itemId, status) {
    exec("gh", [
      "project", "item-edit",
      "--id", itemId,
      "--project-id", this._projectId,
      "--field-id", this._statusField.id,
      "--single-select-option-id", this._optionIdFor(status),
    ]);
  }

  async commentIssue(id, text) {
    const repo = this._repo();
    exec("gh", ["issue", "comment", String(id), "--repo", repo, "--body", text]);
    return null; // Die Kennung des Kommentars liefert nur der Toolbox-Tracker (Issue #2526).
  }

  /** Der Herkunftsnachweis fuer Startauftraege (Issue #3860), eine Funktion je Kommentar: geschrieben vom eigenen Konto. */
  async startauftragHerkunft() {
    return vomKonto(execJSON("gh", ["api", "user"])?.login);
  }

  // Strenges Lesen fuer `issue report` (Issue #1021): Ein Fehler von gh wirft. Hier
  // war schon `getIssue` streng — die eigene Methode gibt es, damit alle vier
  // Adapter dieselbe Schnittstelle haben.
  async kommentareStreng(id) {
    const repo = this._repo();
    const data = execJSON("gh", ["issue", "view", String(id), "--repo", repo, "--json", "comments"]);
    return normalizeComments(data.comments);
  }

  // `kommentarId` ist die numerische REST-ID aus normalizeComments, nicht die
  // Knoten-ID. Der Pfad steht vor den Flags, weil gh nur so ihn als Positions-
  // argument liest.
  async ersetzeKommentar(id, kommentarId, text) {
    const repo = this._repo();
    exec("gh", ["api", `repos/${repo}/issues/comments/${kommentarId}`, "-X", "PATCH", "-f", `body=${text}`]);
  }

  async updateIssue(id, { body }) {
    const repo = this._repo();
    exec("gh", ["issue", "edit", String(id), "--repo", repo, "--body", body]);
  }

  // gh setzt und entfernt Labels namentlich und additiv: Die uebrigen Labels des
  // Issues bleiben unberuehrt, und beide Richtungen sind von sich aus idempotent.
  // Eine unbekannte Labeldefinition meldet gh mit Exit != 0 — das schlaegt bewusst
  // durch, damit eine nie gesetzte Zeichnung nicht als gesetzt gilt.
  // Das fehlende Label meldet gh als `'<name>' not found` (Issue #1428).
  async labelIssue(id, name, aktion) {
    const repo = this._repo();
    const flag = aktion === "add" ? "--add-label" : "--remove-label";
    try {
      exec("gh", ["issue", "edit", String(id), "--repo", repo, flag, name]);
    } catch (e) {
      if (aktion === "add" && e.message.includes(`'${name}' not found`)) throw new LabelFehltError(e.message);
      throw e;
    }
  }
}

function githubStatusName(status, config) {
  return columnLabels(config)[status] || status;
}

// ============================================================
// CI-Status (Achse `code ci-status`, Issue #316)
// ============================================================

// Ein lokal gruener Lauf sagt nichts ueber die CI: Die CI kann Jobs fahren, die lokal nicht
// laufen, und ein solcher Job war rot, als v1.37.0 und v1.38.0 nach production gingen.
// Die Auskunft gehoert in den Adapter und nicht als `gh`-Aufruf
// in einen Skill-Text — die Skills sind provider-unabhaengig, und `gh run list` gibt es
// bei GitLab und im lokalen Modus nicht.

const GITHUB_CI_GRUEN = new Set(["success", "neutral"]);
const GITHUB_CI_ROT = new Set(["failure", "timed_out", "cancelled", "startup_failure", "action_required"]);
const GITLAB_CI_GRUEN = new Set(["success"]);
// Ein uebersprungener Job heisst in der Jobliste `uebersprungen` und zaehlt fuer Gesamturteil
// und Pflichtjobs wie `gruen`, so wie der Host einen uebersprungenen Pflichtcheck wertet (Issue #2230).
const CI_UEBERSPRUNGEN = "skipped";
const GITLAB_CI_ROT = new Set(["failed", "canceled"]);
// Ein abgebrochener Job bleibt rot, traegt aber `abgebrochen: true` (Issue #2150, Plan #2145 E18):
// Die Pruefung je Karte wertet einen Lauf, dessen rote Jobs alle abgebrochen sind, als nicht
// geprueft. Das Feld steht nur an solchen Jobs, alle anderen bleiben wortgleich.
const CI_ABGEBROCHEN = new Set(["cancelled", "canceled"]);
const abgebrochenFeld = (wert) => (CI_ABGEBROCHEN.has(wert) ? { abgebrochen: true } : {});
// Die Endzeit eines beendeten Jobs (Issue #3064, Plan #3056, E7): aus ihr und der Startzeit
// entsteht die erwartete Dauer eines Jobs ohne eigene Pruefung. Wie `abgebrochen` steht das Feld
// nur an Jobs, die eine haben; ein laufender Job bleibt wortgleich wie zuvor.
const endzeitFeld = (wert) => {
  const endzeit = ciStartzeit(wert);
  return endzeit === null ? {} : { endzeit };
};
// Der Job, der vor den Testteilen entscheidet, was neu laeuft und was behaelt (Plan #3056, E7).
const ENTSCHEIDUNG_JOB = "entscheidung";
// Die Zustaende eines beendeten GitLab-Jobs; jeder andere (`created`, `pending`, `running`,
// `manual`, …) heisst fuer die Entscheidung „noch nicht beendet“.
const GITLAB_CI_BEENDET = new Set(["success", "failed", "canceled", "skipped"]);

// Ein unbekannter oder fehlender Zustand ist `laeuft`: Die Zustandslisten der beiden
// Hosts wachsen, und ein neuer Wert stillschweigend als `gruen` zu werten hiesse, ein
// Release auf eine Auskunft zu stuetzen, die es nicht gibt.
function ciErgebnis(wert, gruen, rot) {
  if (gruen.has(wert)) return "gruen";
  if (wert === CI_UEBERSPRUNGEN) return "uebersprungen";
  if (rot.has(wert)) return "rot";
  return "laeuft";
}

/**
 * Startzeit eines Jobs als ISO-Zeichenkette oder `null`, solange er nicht gestartet ist
 * (Issue #1151). Ab ihr zaehlt die Frist, mit der `push main` auf einen CI-Job wartet
 * (Plan #1150, E4). gh gibt fuer einen nie gestarteten Job die Null-Zeit
 * `0001-01-01T00:00:00Z` aus — sie ist kein Start.
 */
function ciStartzeit(wert) {
  if (typeof wert !== "string" || wert === "" || wert.startsWith("0001-01-01")) return null;
  return wert;
}

/**
 * Ob `name` ein Pruefzweig zu `zweig` (`pushPruefung.zweig`) ist: der Zweig selbst oder
 * `<zweig>-*` (Issue #2247). Ein blosses Praefix wie `<zweig>en` zaehlt nicht.
 */
function istPruefzweig(name, zweig) {
  return typeof name === "string" && (name === zweig || name.startsWith(`${zweig}-`));
}

/**
 * Das Gesamturteil aus den Einzeljobs: rot vor laeuft vor gruen; `uebersprungen` zaehlt wie
 * `gruen`, auch in einer Liste nur aus uebersprungenen Jobs (Issue #2230).
 *
 * Eine LEERE Jobliste ist `laeuft`, nicht `gruen`: Unmittelbar nach einem Push ist der
 * Lauf fuer einige Sekunden unsichtbar, und ein `gruen` an dieser Stelle risse genau die
 * Luecke wieder auf, die diese Achse schliesst. `keine` gibt es nur bei codeHost `local`
 * — dort ist die Abwesenheit von CI der Dauerzustand und kein Zwischenschritt.
 */
function ciGesamturteil(jobs) {
  if (jobs.some((j) => j.ergebnis === "rot")) return "rot";
  if (jobs.length === 0 || jobs.some((j) => j.ergebnis === "laeuft")) return "laeuft";
  return "gruen";
}

/**
 * Wie execJSON, aber jeder Fehlweg endet als abfangbarer BoardError mit Klartext:
 * fehlendes CLI, fehlende Authentifizierung, Netzfehler und ungueltiges JSON. Ohne das
 * traegt die Meldung „Unerwarteter Fehler" und sieht aus wie ein Defekt des Adapters.
 */
function ciJSON(datei, args) {
  let roh;
  try {
    roh = exec(datei, args);
  } catch (e) {
    throw new BoardError(`${datei} ${args.join(" ")}: ${e.message}`);
  }
  try {
    return JSON.parse(roh);
  } catch {
    throw new BoardError(t("keinJson", { aufruf: `${datei} ${args.join(" ")}`, auszug: roh.slice(0, 200) }));
  }
}

class GitHubCodeHost {
  constructor(config) { this._cfg = config; }

  async getRepoName() {
    try {
      return exec("gh", ["repo", "view", "--json", "nameWithOwner", "-q", ".nameWithOwner"]);
    } catch {
      // Frueher eine POSIX-Kommandozeile mit || und $(pwd) — unter cmd.exe gibt es
      // beides nicht (Issue #196). Dieselbe Logik in JavaScript.
      //
      // normalizeRepoName ist hier nicht optional: Ohne sie lieferte dieser Zweig die
      // volle Remote-URL statt owner/repo, und zwar still (Issue #214). Sichtbar wurde
      // das nur, wenn gh nicht durchkommt — etwa unter einer Sandbox, die die
      // TLS-Pruefung blockiert.
      return normalizeRepoName(gitRemoteUrl()) || basename(resolve("."));
    }
  }

  supportsPullRequests() { return true; }

  async createPullRequest({ from, to, title }) {
    const t = title || `${from} → ${to}`;
    const url = exec("gh", ["pr", "create", "--base", to, "--head", from, "--title", t, "--body", ""]);
    return { url };
  }

  // Der Hotfix merged seinen PR selbst (Issue #2054, Plan #2038, A6). `gh pr merge` endet
  // auch dann mit 0, wenn es bei ausstehenden Pflichtpruefungen still auf Auto-Merge
  // umschaltet — erst der Stand danach sagt, ob gemergt ist. Wirft mit dem Grund.
  //
  // `head` ist der gepruefte Kopf (Issue #2084): `--match-head-commit` laesst GitHub den
  // Merge atomar abweisen, wenn jemand den Quellzweig nach der Pruefung weitergeschoben
  // hat. Der Abgleich danach faengt eine CLI, die die Option still uebergeht.
  async mergePullRequest({ number, head }) {
    if (!head) throw new Error(t("kopfFehlt", { nummer: number }));
    exec("gh", ["pr", "merge", String(number), "--merge", "--match-head-commit", head]);
    const pr = execJSON("gh", ["pr", "view", String(number), "--json", "state,mergeCommit,headRefOid"]);
    const commit = pr.mergeCommit?.oid;
    if (pr.state !== "MERGED" || !commit) throw new Error(t("nichtGemergt", { nummer: number, stand: pr.state }));
    if (pr.headRefOid !== head) {
      throw new Error(t("kopfAbweichend", { nummer: number, kopf: pr.headRefOid, geprueft: head }));
    }
    return { commit };
  }

  // Das Urteil entsteht ausschliesslich aus jobs[]: `gh run list --json name` liefert den
  // WORKFLOW-Namen, nicht den Job — damit waere der rote Job nicht zu benennen, und genau
  // sein Name ist es, den das Gate in `/merge-production` ausgibt.
  //
  // Mit `zweig` zaehlen nur die Laeufe dieses Zweigs (Plan #1405, A3): Am Kopf von
  // `origin/main` haengen Laeufe anderer Ausloeser (SonarQube), die die Probe sonst zur
  // Pflichtpruefung machte. `--branch` filtert schon bei gh, `headBranch` noch einmal hier.
  // Ohne `zweig` bleibt der Aufruf wortgleich wie zuvor.
  //
  // `adresse` ist die Seite des Laufs (Plan #1965, E7): bei mehreren Laeufen die des roten,
  // sonst die des ersten, ohne Lauf `null`. Die Job-`id` ist die `databaseId` des Laufs —
  // `getVerursacher` liest das Protokoll laufweise (E6). Beide Felder sind additiv.
  //
  // Mit `pruefzweige` zaehlen nur die Laeufe der Pruefzweige `<pruefzweige>` und
  // `<pruefzweige>-*` (Issue #2247, Plan #2242 A7): Die Messung der Codeanalyse auf `main`
  // ist Verlauf und haelt nicht an. gh filtert nicht nach Praefix, darum `headBranch` hier.
  //
  // `laeufe` sind die `databaseId` der gezaehlten Laeufe, je Lauf einmal (Issue #2511, Plan
  // #2503 E6): Mit ihnen bricht `cancelRun` eine Pruefung je Karte ab. Das Feld ist additiv.
  async getCiStatus(commit, zweig, { pruefzweige } = {}) {
    const laeufe = zweig || pruefzweige
      ? ciJSON("gh", [
        "run", "list", ...(zweig ? ["--branch", zweig] : []), "--commit", commit,
        "--json", "databaseId,workflowName,headBranch,conclusion,status,url",
      ])
      : ciJSON("gh", [
        "run", "list", "--commit", commit, "--json", "databaseId,workflowName,conclusion,status,url",
      ]);
    const passend = (Array.isArray(laeufe) ? laeufe : [])
      .filter((l) => !zweig || l.headBranch === zweig)
      .filter((l) => !pruefzweige || istPruefzweig(l.headBranch, pruefzweige));
    const jobs = [];
    let adresse = null;
    let roteAdresse = null;
    for (const lauf of passend) {
      const detail = ciJSON("gh", ["run", "view", String(lauf.databaseId), "--json", "jobs"]);
      const eigene = (Array.isArray(detail.jobs) ? detail.jobs : []).map((job) => ({
        name: job.name,
        ergebnis: ciErgebnis(job.conclusion, GITHUB_CI_GRUEN, GITHUB_CI_ROT),
        gestartet: ciStartzeit(job.startedAt),
        id: lauf.databaseId,
        ...abgebrochenFeld(job.conclusion),
        ...endzeitFeld(job.completedAt),
      }));
      jobs.push(...eigene);
      adresse ??= lauf.url ?? null;
      if (!roteAdresse && eigene.some((j) => j.ergebnis === "rot")) roteAdresse = lauf.url ?? null;
    }
    const kennungen = [...new Set(passend.map((l) => l.databaseId))];
    return { status: ciGesamturteil(jobs), adresse: roteAdresse ?? adresse, jobs, laeufe: kennungen };
  }

  /** Bricht den Lauf `kennung` ab (Issue #2511, Plan #2503 E6); ein Fehler von gh wird zum BoardError. */
  async cancelRun(kennung) {
    ciText("gh", ["run", "cancel", String(kennung)]);
    return { abgebrochen: true };
  }

  /**
   * Startet die nicht gruenen Jobs des Laufs `kennung` neu, wie `gh run rerun <id> --failed`
   * (Issue #3064, Plan #3056, E9): Die gruenen behalten ihr Ergebnis im selben Lauf. Antwort
   * `{ angenommen: true }`, sonst `{ angenommen: false, grund }` mit der Meldung von gh.
   */
  async rerunFailedJobs(kennung) {
    return neustartAntwort(() => ciText("gh", ["run", "rerun", String(kennung), "--failed"]));
  }

  /**
   * Die Zeilen des Jobs `entscheidung` im Lauf `kennung` (Issue #3064, Plan #3056, E7), sobald dieser
   * Job beendet ist, auch wenn der Lauf noch arbeitet: Darum das Protokoll des einen Jobs ueber die
   * API und nicht `gh run view --log`, das erst nach dem Ende des ganzen Laufs liest. Ohne den Job
   * `null`, solange er arbeitet `{ beendet: false }`, sonst die Felder aus `entscheidungAusProtokoll`.
   */
  async getEntscheidung(kennung) {
    const detail = ciJSON("gh", ["run", "view", String(kennung), "--json", "jobs"]);
    const job = (Array.isArray(detail.jobs) ? detail.jobs : []).findLast((j) => j.name === ENTSCHEIDUNG_JOB);
    if (!job) return null;
    if (job.status !== "completed") return { beendet: false };
    return entscheidungAusProtokoll(ghProtokoll(`repos/{owner}/{repo}/actions/jobs/${job.databaseId}/logs`));
  }

  /**
   * Die Zeilen `Verursacher (<cmd>): …` und die des Quality Gates aus dem vollen Protokoll des Laufs
   * `id` (E6, Issue #2362). Voll, nicht `--log-failed`: Nennt das Gate nur verletzte Bedingungen,
   * bleibt der Schritt gruen, und seine Zeilen `Gate verletzt:` stehen nur dort (Issue #2893, Plan
   * #2858, E17). Die Herkunft einer Zeile der Codeanalyse ist der Schritt, den gh vor die Zeile setzt
   * (Issue #2677).
   */
  async getVerursacher(id) {
    return verursacherZeilen(ciText("gh", ["run", "view", String(id), "--log"]), (roh) => GH_PRAEFIX.exec(roh)?.[1] ?? null, { jeJob: true });
  }

  /**
   * Die Berichtszeilen `gelaufen: <cmd> → <ergebnis>` aus dem vollen Protokoll des Laufs `id` (Issue
   * #2994, Plan #2669 E8): auch aus einem roten Lauf, denn dort stehen die gruenen Pruefkommandos neben
   * dem roten.
   */
  async getGelaufen(id) {
    return gelaufenZeilen(ciText("gh", ["run", "view", String(id), "--log"]), { jeJob: true });
  }

  /**
   * Die Zeilen des Messschritts der Codeanalyse aus dem vollen Protokoll des Laufs `id` (Issue #2767,
   * Plan #2755, E1). `getCiStatus` nennt je Job nur die Kennung des Laufs, darum ohne `--job`; voll,
   * nicht `--log-failed`, denn der Messschritt endet gruen. Es zaehlt nur ein Schritt, dessen Name
   * im Praefix von gh in `MESSUNG_HERKUNFT` steht.
   */
  async getCodeanalyseMessung(id) {
    return messungZeilen(ciText("gh", ["run", "view", String(id), "--log"]), (roh) => GH_PRAEFIX.exec(roh)?.[1] ?? null);
  }

  /**
   * Die roten Eintraege aus dem Protokoll des Laufs `id` (Issue #2094); `adresse` ist die aus
   * `getCiStatus`, der Link zeigt auf den Lauf `id`.
   */
  async getFunde(id, adresse) {
    const link = jobLink(adresse, /\/actions\/runs\/\d+/, `/actions/runs/${id}`);
    return fundeAusProtokoll(ciText("gh", ["run", "view", String(id), "--log-failed"]), link, { jeJob: true });
  }

  // --- Schutz von Haupt- und Veroeffentlichungszweig (Issue #1406, Plan #1405) ---

  schutzUnterstuetzt() { return { ja: true }; }

  _repo() {
    if (!this._repoName) {
      try {
        this._repoName = exec("gh", ["repo", "view", "--json", "nameWithOwner", "-q", ".nameWithOwner"]);
      } catch (e) {
        throw new BoardError(`gh repo view: ${e.message}`);
      }
    }
    return this._repoName;
  }

  /**
   * Die Rulesets des Kits — nur die mit dem Namen `claude-workflow-kit: <zweig>` (A1).
   * Fremde Rulesets werden nicht einmal im Detail gelesen: Was das Kit nicht liest, kann
   * es auch nicht versehentlich aendern.
   */
  async getRulesets() {
    const repo = this._repo();
    const liste = ghApi(`repos/${repo}/rulesets`);
    const eigene = (Array.isArray(liste) ? liste : []).filter((r) => istKitRuleset(r.name));
    return eigene.map((r) => {
      const d = ghApi(`repos/${repo}/rulesets/${r.id}`);
      const regeln = Array.isArray(d.rules) ? d.rules : [];
      const ziel = d.conditions?.ref_name?.include?.[0] || "";
      const pruefregel = regeln.find((x) => x.type === "required_status_checks");
      return {
        id: d.id,
        name: d.name,
        zweig: ziel.replace(/^refs\/heads\//, ""),
        enforcement: d.enforcement,
        regeln,
        requiredStatusChecks: (pruefregel?.parameters?.required_status_checks || []).map((c) => c.context),
        bypassActors: Array.isArray(d.bypass_actors) ? d.bypass_actors : [],
      };
    });
  }

  /**
   * Legt das Ruleset des Zweigs an (POST) oder ersetzt das gleichnamige (PUT).
   * `soll` ist `{ zweig, regeln, enforcement? }`; `regeln` sind Regeln im Format der
   * Rulesets-API. Name und Zielzweig setzt der Adapter selbst. `bypass_actors` geht immer
   * leer mit (A6): Auch eine von Hand eingetragene Umgehung faellt beim Aendern weg, und
   * eine im Soll mitgegebene erreicht GitHub nie.
   */
  async upsertRuleset(soll) {
    const repo = this._repo();
    const name = rulesetName(soll.zweig);
    const koerper = {
      name,
      target: "branch",
      enforcement: soll.enforcement || "active",
      conditions: { ref_name: { include: [`refs/heads/${soll.zweig}`], exclude: [] } },
      rules: soll.regeln,
      bypass_actors: [],
    };
    const vorhanden = this._eigenesRuleset(repo, name);
    if (vorhanden) {
      ghApi(`repos/${repo}/rulesets/${vorhanden.id}`, { methode: "PUT", koerper });
      return { id: vorhanden.id, name, angelegt: false };
    }
    const neu = ghApi(`repos/${repo}/rulesets`, { methode: "POST", koerper });
    return { id: neu.id, name, angelegt: true };
  }

  /** Setzt ein Ruleset des Kits auf `active` oder `disabled` (A6). */
  async setRulesetEnforcement(name, wert) {
    if (wert !== "active" && wert !== "disabled") {
      throw new BoardError(t("enforcementUnbekannt", { wert }));
    }
    if (!istKitRuleset(name)) {
      throw new BoardError(t("rulesetFremd", { name, praefix: RULESET_PRAEFIX }));
    }
    const repo = this._repo();
    const vorhanden = this._eigenesRuleset(repo, name);
    if (!vorhanden) throw new BoardError(t("rulesetFehlt", { name, repo }));
    ghApi(`repos/${repo}/rulesets/${vorhanden.id}`, { methode: "PUT", koerper: { enforcement: wert } });
    return { id: vorhanden.id, name, enforcement: wert };
  }

  /** Ob der angemeldete Nutzer Admin-Rechte am Repository hat (A9). */
  async hatAdminRecht() {
    const daten = ghApi(`repos/${this._repo()}`);
    return daten?.permissions?.admin === true;
  }

  async pushRef(sha, zweig) { pushRefAufOrigin(sha, zweig); }

  async deleteRef(zweig, sha) { deleteRefMitLease(zweig, sha); }

  _eigenesRuleset(repo, name) {
    const liste = ghApi(`repos/${repo}/rulesets`);
    return (Array.isArray(liste) ? liste : []).find((r) => r.name === name) || null;
  }
}

// Am Namen erkennt das Kit seine Rulesets (Plan #1405, A1) — fremde fasst es nie an.
export const RULESET_PRAEFIX = "claude-workflow-kit: ";

export function rulesetName(zweig) { return `${RULESET_PRAEFIX}${zweig}`; }

function istKitRuleset(name) {
  return typeof name === "string" && name.startsWith(RULESET_PRAEFIX);
}

/**
 * Ein Aufruf von `gh api` mit JSON-Antwort; ein Koerper geht ueber die Standardeingabe.
 * Jeder Fehlweg endet wie bei ciJSON als BoardError im Klartext. Nennt gh einen HTTP-Status
 * (`(HTTP 403)`), steht er zusaetzlich in `httpStatus`: Aus einer 403 macht die
 * Schutz-Logik die Anleitung (A9) statt einer Fehlermeldung.
 */
function ghApi(endpunkt, { methode, koerper } = {}) {
  const args = ["api", endpunkt];
  if (methode) args.push("--method", methode);
  if (koerper !== undefined) args.push("--input", "-");
  let roh;
  try {
    roh = exec("gh", args, koerper === undefined ? {} : { input: JSON.stringify(koerper) });
  } catch (e) {
    const fehler = new BoardError(`gh ${args.join(" ")}: ${e.message}`);
    const status = /\(HTTP (\d{3})\)/.exec(e.message);
    if (status) fehler.httpStatus = Number(status[1]);
    throw fehler;
  }
  if (roh === "") return null;
  try {
    return JSON.parse(roh);
  } catch {
    throw new BoardError(t("keinJson", { aufruf: `gh ${args.join(" ")}`, auszug: roh.slice(0, 200) }));
  }
}

function gitPush(ziel, optionen = []) {
  const args = ["push", ...optionen, "origin", ...ziel];
  try {
    exec("git", args);
  } catch (e) {
    throw new BoardError(`git ${args.join(" ")}: ${e.message}`);
  }
}

/** Pusht `sha` auf `zweig` von origin, nie erzwungen (Plan #1965, E10). */
function pushRefAufOrigin(sha, zweig) {
  gitPush([`${sha}:refs/heads/${zweig}`]);
}

/**
 * Pusht `sha` auf den Sicherungszweig `zweig` von origin (Issue #2467, Plan #2461 E5). Ziel ist
 * ausschliesslich `erlaubt`, der eigene Sicherungszweig; Haupt-, Veroeffentlichungs- und
 * Pruefzweig (`pushPruefung.zweig` und `<zweig>-*`) und jeder andere Zweig werden abgelehnt,
 * bevor git laeuft. Mit `erwartet` geht der Push mit Lease auf genau diesen Stand und ersetzt
 * nur ihn; ohne ist er gewoehnlich, nie erzwungen. `ausfuehren(args)` ruft git.
 */
export function pushRefMitLease(sha, zweig, erwartet, { erlaubt, config, ausfuehren = (args) => exec("git", args) } = {}) {
  const pruefzweig = config?.pushPruefung?.zweig || "kit-pruefung";
  const gesperrt = (name) => name === (config?.mainBranch || "main") || name === (config?.productionBranch || "production")
    || istPruefzweig(name, pruefzweig);
  if (typeof zweig !== "string" || zweig === "" || gesperrt(zweig) || gesperrt(erlaubt)) {
    throw new BoardError(t("sicherungZielGesperrt", { zweig }));
  }
  if (typeof erlaubt !== "string" || zweig !== erlaubt) {
    throw new BoardError(t("sicherungZielFremd", { zweig, erlaubt: String(erlaubt) }));
  }
  const lease = erwartet ? [`--force-with-lease=refs/heads/${zweig}:${erwartet}`] : [];
  const args = ["push", ...lease, "origin", `${sha}:refs/heads/${zweig}`];
  try {
    ausfuehren(args);
  } catch (e) {
    throw new BoardError(`git ${args.join(" ")}: ${e.message}`);
  }
}

/**
 * Loescht `zweig` auf origin nur, solange er auf `sha` steht (Plan #1965, E8): Mit Lease
 * loescht nur, wer den Zweig angelegt hat, ein fremder Stand bleibt unberuehrt. Ohne `sha`
 * wird nicht geloescht.
 */
function deleteRefMitLease(zweig, sha) {
  if (!sha) throw new BoardError(t("deleteRefOhneLease", { zweig }));
  gitPush([`:refs/heads/${zweig}`], [`--force-with-lease=refs/heads/${zweig}:${sha}`]);
}

// Das Protokoll eines roten Jobs sprengt die 1 MiB, die Node ohne `maxBuffer` puffert (Issue #2381).
const CI_PROTOKOLL_PUFFER = 256 * 1024 * 1024;

/** Wie ciJSON, aber fuer eine Textausgabe (Protokoll eines Jobs). */
function ciText(datei, args) {
  try {
    return exec(datei, args, { maxBuffer: CI_PROTOKOLL_PUFFER });
  } catch (e) {
    throw new BoardError(`${datei} ${args.join(" ")}: ${e.message}`);
  }
}

// Der Schalter, den gh nennt, wenn es eine Antwort mit Terminal-Steuerfolgen nicht ausgibt.
const GH_STEUERFOLGEN_SCHALTER = "--allow-escape-sequences";

/**
 * Ein Protokoll ueber `gh api` (Issue #3163). Der Aufruf laeuft zuerst ohne Schalter, damit eine
 * Fassung von gh, die ihn nicht kennt, nicht an ihm scheitert. Weist gh die Antwort mit dem Hinweis
 * auf den Schalter ab, folgt genau ein zweiter Aufruf mit ihm; jeder andere Fehler bleibt der Fehler.
 * Die Steuerfolgen entfernt, wer das Protokoll liest (`ANSI`).
 */
function ghProtokoll(endpunkt) {
  try {
    return ciText("gh", ["api", endpunkt]);
  } catch (e) {
    if (!(e instanceof BoardError) || !e.message.includes(GH_STEUERFOLGEN_SCHALTER)) throw e;
    return ciText("gh", ["api", endpunkt, GH_STEUERFOLGEN_SCHALTER]);
  }
}

// Die Zeile schreibt `checks.mjs` im Build-Dienst in der Sprache des Projekts
// (`verursacherZeile`). gh setzt Job, Schritt und Zeitstempel davor, GitLab Farbcodes. Sie zaehlt
// nur am Zeilenanfang nach diesem Praefix: Mitten in fremdem Text, etwa der Beschreibung eines
// Sonar-Funds, ist sie Daten und keine Steuerzeile (Issue #2670, fremder-text-steuert).
const VERURSACHER_ZEILE = /^(?:Verursacher|Causers) \(.*?\): .*$/;
// Die roten Testdateien je Pruefung (`testdateienZeile` in checks.mjs, Issue #3024), ebenso nur am
// Zeilenanfang: Aus ihr entsteht je Testdatei eine Ursache der Pruefung je Karte. Zeilenanfang und
// Form pruefen keine Herkunft; darum zaehlt sie nur fuer ein Kommando, das der letzte Berichtsblock
// von checks.mjs desselben Jobs als rot gelaufen nennt (`roteImBerichtsblock`, Issue #3051,
// befehl-aus-text). Sonst ist sie fremde Programmausgabe und faellt weg.
const TESTDATEIEN_ZEILE = /^(?:Rote Testdateien|Red test files) \((.*?)\): .*$/;
// Je Testdatei mit fehlender Ausstattung (`ausstattungZeile` in checks.mjs, Issue #3132, Plan #3123, E8).
// Sie nimmt eine rote Testdatei aus den Reparaturursachen und zaehlt darum nur aus dem letzten
// Berichtsblock von checks.mjs ihres Jobs, fuer ein Kommando, das der Block rot nennt (Issue #3159,
// befehl-aus-text): Davor steht die Ausgabe der Pruefkommandos, und dort kann ein Test sie selbst
// geschrieben haben. Den Namen prueft die Pruefung je Karte.
const AUSSTATTUNG_ZEILE = /^(?:Fehlende Ausstattung|Missing equipment) \((.*?)\): .*$/;
// Die Zeile der Vorpruefung der Ausstattung (`node kit/checks/ausstattung.mjs --check`, Issue #3160):
// `Fehlende Ausstattung: <Programm>` ohne Pruefkommando. Sie zaehlt nur aus dem Schritt
// `VORPRUEFUNG_SCHRITT` (gh) bzw. dem Job dieses Namens (GitLab); dieselbe Zeile aus einem Test an
// anderer Stelle des Protokolls ist Daten (fremder-text-steuert, wie Issue #3080 und #3132). Ob der
// Name in der festen Liste steht, prueft die Pruefung je Karte.
const VORPRUEFUNG_ZEILE = /^Fehlende Ausstattung: \S+$/;
// Derselbe Name wie `VORPRUEFUNG_SCHRITT` in kit/checks/ausstattung.mjs und im Workflow; der Teil board
// wird auch ohne kit/checks/ installiert, darum steht er hier selbst (test/checks-ausstattung-vorpruefung).
const VORPRUEFUNG_SCHRITT = "Ausstattung prüfen";
// Die Zeilen, die nicht aus jeder Stelle des Protokolls zaehlen, sondern nur aus ihrer eigenen Quelle.
const EIGENE_QUELLE = [AUSSTATTUNG_ZEILE, VORPRUEFUNG_ZEILE];
// Die Zeile des Sonar-Scanners bei durchgefallenem Quality Gate (Issue #2362), mit der Adresse des
// Dashboards; der Scanner setzt Uhrzeit und `ERROR` davor.
const QUALITY_GATE_ZEILE = /QUALITY GATE STATUS: FAILED\b.*$/;
// Die Zeile eines Fehlers an der Einrichtung einer Pruefung (`einrichtungsfehler` in
// tools/abdeckung.mjs, Issue #3064, Plan #3056, E8), deutsch und englisch; wie die
// Verursacher-Zeile nur am Zeilenanfang nach dem Praefix von gh bzw. den Farbcodes von GitLab.
const EINRICHTUNGSFEHLER_ZEILE = /^(?:Einrichtungsfehler|Setup error): \S.*$/;
// Die Zeile einer gruenen Pruefung, die nur Texte liest und darum ohne Messdaten bleibt (`ohneMessdaten`
// in tools/abdeckung.mjs, Issue #3141, Plan #3123, E4), deutsch und englisch, wie die Zeile des
// Einrichtungsfehlers. Ob ihr Name eine Pruefung aus `buildChecks` ist, prueft die Pruefung je Karte.
const OHNE_MESSDATEN_ZEILE = /^(?:Ohne Messdaten|Without coverage data): \S.*$/;
// Terminal-Steuerfolgen in einem Protokoll (Issue #3163): OSC bis BEL oder ESC \, CSI mit Parametern
// und Zwischenzeichen, jede andere Folge nach ESC und ein ESC, das allein steht. Das Protokoll ist
// fremder Text; eine Steuerfolge soll weder eine Zeile verdecken noch in eine Meldung gelangen.
const ESC_ZEICHEN = String.fromCodePoint(0x1b);
const BEL_ZEICHEN = String.fromCodePoint(0x07);
const ANSI = new RegExp(
  [
    String.raw`${ESC_ZEICHEN}\][^${BEL_ZEICHEN}${ESC_ZEICHEN}\n]*(?:${BEL_ZEICHEN}|${ESC_ZEICHEN}\\)?`,
    String.raw`${ESC_ZEICHEN}\[[0-?]*[ -/]*[@-~]`,
    `${ESC_ZEICHEN}[ -/]*[0-~]`,
    ESC_ZEICHEN,
  ].join("|"),
  "g",
);
// Die Zeilen der Codeanalyse aus `tools/sonar-gate-zeilen.mjs` (Issue #2650, Plan #2645, A2, E4, E9,
// E13), deutsch und englisch. Sie zaehlen nur am Zeilenanfang nach dem Praefix von gh bzw. den
// Farbcodes von GitLab, damit ein „Befund:“ in der Ausgabe eines roten Tests kein Fund wird.
// `Befund:` nur in fester Form `<datei>:<zeile|-> <regel> <schwere> [<art>] — <text>`.
// Zeilenanfang und Form pruefen keine Herkunft: Die Ausgabe eines Testschritts bestimmt, wer einen
// Test beitraegt oder eine Abhaengigkeit kompromittiert. Darum zaehlen sie nur aus dem Schritt (gh)
// bzw. Job (GitLab) mit einem dieser Namen; aus jedem anderen sind sie Daten (Issue #2677,
// fremder-text-steuert).
// Dazu die Zeile `Analyse:` einer eigenen Analyse (Issue #4044, Plan #4040, E8), in derselben Herkunft:
// Aus einem anderen Schritt koennte ein Test die Herkunft des Urteils vortaeuschen.
const ANALYSE_ZEILE = String.raw`^(?:Analyse: own, seit|Analysis: own, since) \d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])$`;
const CODEANALYSE_HERKUNFT = new Set(["Verletzte Gate-Bedingungen nennen", "Name violated gate conditions"]);
const CODEANALYSE_ZEILE = new RegExp([
  String.raw`^(?:Gate verletzt|Gate violated): \S.*$`,
  String.raw`^(?:Befund|Finding): \S+:(?:\d+|-) \S+ \S+(?: \S+)? — \S.*$`,
  String.raw`^(?:Befunde unvollständig|Findings incomplete): \S.*$`,
  "^WARNUNG: Gate-Status nicht abrufbar$",
  ANALYSE_ZEILE,
].join("|"));

/**
 * Die Zeilen `Verursacher (<cmd>): …`, `Rote Testdateien (<cmd>): …`, `Fehlende Ausstattung (<cmd>): …` (Issue #3132), `Einrichtungsfehler: …` (Issue #3064), `Ohne Messdaten: …` (Issue #3141),
 * `Fehlende Ausstattung: <Programm>` allein aus dem Schritt der Vorpruefung (Issue #3160),
 * `QUALITY GATE STATUS: FAILED …` und die der Codeanalyse eines Protokolls, ohne Praefix; ohne Treffer leer. Eine Zeile der Codeanalyse kommt zuerst und
 * ganz: Was in ihrer Beschreibung steht, liefert die Codeanalyse und wird nicht zur Steuerzeile
 * (Issue #2670). Sie zaehlt nur, wenn `herkunft(roh)` einen Namen aus `CODEANALYSE_HERKUNFT`
 * nennt; sonst faellt die Zeile ganz weg (Issue #2677). Eine Zeile `Rote Testdateien (<cmd>)` zaehlt nur,
 * wenn der letzte Berichtsblock ihres Jobs `<cmd>` rot nennt (Issue #3051); eine Zeile `Fehlende Ausstattung
 * (<cmd>)` zaehlt nur, wenn sie selbst in diesem Block steht (Issue #3159). `jeJob` wie bei `gelaufenZeilen`.
 */
function verursacherZeilen(protokoll, herkunft, { jeJob = false } = {}) {
  const zeilen = [];
  const rot = roteImBerichtsblock(protokoll, { jeJob });
  for (const roh of String(protokoll).replaceAll(ANSI, "").split(/\r?\n/)) {
    const zeile = roh.replace(GH_PRAEFIX, "").trimEnd();
    const analyse = CODEANALYSE_ZEILE.exec(zeile);
    if (analyse && !CODEANALYSE_HERKUNFT.has(herkunft(roh))) continue;
    // Die Zeile der fehlenden Ausstattung kommt nur aus dem Berichtsblock (Issue #3159), die der
    // Vorpruefung nur aus ihrem Schritt (Issue #3160); beide unten.
    if (EIGENE_QUELLE.some((muster) => muster.test(zeile))) continue;
    const testdateien = TESTDATEIEN_ZEILE.exec(zeile);
    if (testdateien && !rot(roh, testdateien[1])) continue;
    const treffer = analyse ?? VERURSACHER_ZEILE.exec(zeile) ?? testdateien ?? EINRICHTUNGSFEHLER_ZEILE.exec(zeile)
      ?? OHNE_MESSDATEN_ZEILE.exec(zeile) ?? QUALITY_GATE_ZEILE.exec(zeile);
    if (treffer) zeilen.push(treffer[0].trimEnd());
  }
  return [...zeilen, ...ausstattungImBerichtsblock(protokoll, { jeJob }), ...vorpruefungImSchritt(protokoll, herkunft)];
}

/**
 * Die Zeilen `Fehlende Ausstattung: <Programm>` allein aus dem Schritt `VORPRUEFUNG_SCHRITT` (Issue #3160,
 * fremder-text-steuert); dieselbe Zeile aus einem anderen Schritt ist Programmausgabe und faellt weg.
 */
function vorpruefungImSchritt(protokoll, herkunft) {
  return String(protokoll).replaceAll(ANSI, "").split(/\r?\n/)
    .filter((roh) => herkunft(roh) === VORPRUEFUNG_SCHRITT)
    .map((roh) => roh.replace(GH_PRAEFIX, "").trimEnd())
    .filter((zeile) => VORPRUEFUNG_ZEILE.test(zeile));
}

/**
 * Die Zeilen `Fehlende Ausstattung (<cmd>): …` aus dem letzten Berichtsblock von checks.mjs je Job, nur
 * fuer ein Kommando, das derselbe Block rot nennt (Issue #3159, befehl-aus-text). Eine solche Zeile
 * vor dem Block ist Programmausgabe und faellt weg.
 */
function ausstattungImBerichtsblock(protokoll, { jeJob }) {
  return [...berichtsbloeckeJeJob(protokoll, { jeJob }).values()].flatMap((block) => {
    const rot = new Set(block.map((zeile) => GELAUFEN_ROT.exec(zeile)?.[1]).filter(Boolean));
    return block.map((zeile) => AUSSTATTUNG_ZEILE.exec(zeile)).filter((treffer) => treffer && rot.has(treffer[1])).map((treffer) => treffer[0].trimEnd());
  });
}

// Was vor einer Zeile im Protokoll eines Jobs steht, das gh ueber die API liest: eine Byte-Order-Mark
// am Anfang und der Zeitstempel (ohne Job und Schritt, anders als `gh run view --log`).
const JOB_PROTOKOLL_PRAEFIX = /^\uFEFF?(?:\d{4}-\d{2}-\d{2}T[\d:.]+Z ?)?/;
// Die festen Zeilen des Jobs `entscheidung` (`entscheidungZeilen` in kit/checks.mjs, Plan #3056, E7),
// deutsch und englisch, nur am Zeilenanfang nach dem Praefix von gh bzw. den Farbcodes von GitLab.
const ENTSCHEIDUNG_ZEILE = /^(Behalten|Kept|Läuft neu|Runs again|Wiederholung|Repeat|Erwartete Dauer|Expected duration): (\S.*)$/;
const ENTSCHEIDUNG_ART = {
  Behalten: "behalten", Kept: "behalten", "Läuft neu": "neu", "Runs again": "neu",
  Wiederholung: "wiederholung", Repeat: "wiederholung", "Erwartete Dauer": "summe", "Expected duration": "summe",
};
const BEHALTEN_LAUF = /^(?:Lauf|run) (\S+)$/;
const NEU_DAUER = /^(?:erwartet|expected) (\S.*)$/;
const DAUER_UNBEKANNT = new Set(["Dauer noch unbekannt", "duration not yet known"]);
const SUMME_UNVOLLSTAENDIG = [" (unvollständig)", " (incomplete)"];
const TRENNER = " — ";

/** `Behalten: <cmd> — Lauf <id>` als `{ cmd, lauf }`, sonst `null`. */
function behaltenEintrag(text) {
  const teile = text.split(TRENNER);
  const lauf = teile.length >= 2 ? BEHALTEN_LAUF.exec(teile.at(-1)) : null;
  return lauf ? { cmd: teile.slice(0, -1).join(TRENNER), lauf: lauf[1] } : null;
}

/** `Läuft neu: <cmd> — <grund> — erwartet <dauer>` als `{ cmd, grund, dauer }`, ohne Dauer `null`. */
function neuEintrag(text) {
  const teile = text.split(TRENNER);
  if (teile.length < 3) return null;
  const letzter = teile.at(-1);
  const dauer = NEU_DAUER.exec(letzter);
  if (!dauer && !DAUER_UNBEKANNT.has(letzter)) return null;
  return { cmd: teile[0], grund: teile.slice(1, -1).join(TRENNER), dauer: dauer ? dauer[1] : null };
}

/** `Erwartete Dauer: <dauer>` mit oder ohne Kennzeichen „unvollständig“. */
function summeEintrag(text) {
  const kennzeichen = SUMME_UNVOLLSTAENDIG.find((k) => text.endsWith(k));
  return kennzeichen ? { dauer: text.slice(0, -kennzeichen.length), unvollstaendig: true } : { dauer: text, unvollstaendig: false };
}

/**
 * Die Entscheidung aus dem Protokoll des beendeten Jobs `entscheidung` (Issue #3064, Plan #3056, E7):
 * `behalten` je Zeile `Behalten:`, `neu` je Zeile `Läuft neu:` (Dauer `null`, wenn noch unbekannt),
 * `wiederholung` aus der ersten Zeile `Wiederholung:` und `erwarteteDauer` aus der Summenzeile, je
 * ohne solche Zeile leer bzw. `null`. Eine Zeile zaehlt nur am Zeilenanfang.
 */
function entscheidungAusProtokoll(protokoll) {
  const antwort = { beendet: true, behalten: [], neu: [], wiederholung: null, erwarteteDauer: null };
  for (const roh of String(protokoll).replaceAll(ANSI, "").split(/\r?\n/)) {
    const treffer = ENTSCHEIDUNG_ZEILE.exec(roh.replace(JOB_PROTOKOLL_PRAEFIX, "").trimEnd());
    if (!treffer) continue;
    const [, kopf, text] = treffer;
    const art = ENTSCHEIDUNG_ART[kopf];
    if (art === "behalten") {
      const eintrag = behaltenEintrag(text);
      if (eintrag) antwort.behalten.push(eintrag);
    } else if (art === "neu") {
      const eintrag = neuEintrag(text);
      if (eintrag) antwort.neu.push(eintrag);
    } else if (art === "wiederholung") {
      antwort.wiederholung ??= text;
    } else {
      antwort.erwarteteDauer = summeEintrag(text);
    }
  }
  return antwort;
}

/**
 * Die Antwort auf einen Neustart (Issue #3064): angenommen, wenn das CLI ohne Fehler endet, sonst
 * nicht angenommen mit seiner Meldung als Grund. Nur ein BoardError ist eine Ablehnung.
 */
function neustartAntwort(aufruf) {
  try {
    aufruf();
  } catch (e) {
    if (!(e instanceof BoardError)) throw e;
    return { angenommen: false, grund: e.message };
  }
  return { angenommen: true };
}

// Der Messschritt der Codeanalyse (Issue #2767, Plan #2755, E1, E13), deutsch und englisch: Er schreibt
// bei jedem Urteil die Funde des neuen Codes und die Zahl geaenderter Zeilen. Wie bei
// `CODEANALYSE_HERKUNFT` zaehlen seine Zeilen nur aus dem Schritt (gh) bzw. Job (GitLab) dieses
// Namens; die des Reparaturschritts sind fuer die Messung Daten.
const MESSUNG_HERKUNFT = new Set(["Funde der Codeanalyse messen", "Measure code analysis findings"]);
const MESSUNG_ZEILE = new RegExp([
  String.raw`^(?:Befund|Finding): \S+:(?:\d+|-) \S+ \S+(?: \S+)? — \S.*$`,
  String.raw`^(?:Befunde unvollständig|Findings incomplete): \S.*$`,
  String.raw`^(?:Geänderte Zeilen|Changed lines): \d+$`,
  ANALYSE_ZEILE,
].join("|"));

/** Die Zeilen des Messschritts eines Protokolls, ohne Praefix; nur aus einer Herkunft in `MESSUNG_HERKUNFT`. */
function messungZeilen(protokoll, herkunft) {
  const zeilen = [];
  for (const roh of String(protokoll).replaceAll(ANSI, "").split(/\r?\n/)) {
    if (!MESSUNG_HERKUNFT.has(herkunft(roh))) continue;
    const treffer = MESSUNG_ZEILE.exec(roh.replace(GH_PRAEFIX, "").trimEnd());
    if (treffer) zeilen.push(treffer[0]);
  }
  return zeilen;
}

// Die Berichtszeile `gelaufen: <cmd> → <ergebnis>, …` (`berichtGelaufen` in kit/checks.mjs), deutsch
// und englisch (Issue #2994, Plan #2669 E8). Wie die Verursacher-Zeile nur am Zeilenanfang nach dem
// Praefix von gh bzw. den Farbcodes von GitLab.
const GELAUFEN_ZEILE = /^(?:gelaufen|ran): \S.*? → \S.*$/;

// Die Kopfzeile des Berichtsblocks von checks.mjs (`berichtKopf` in kit/checks.mjs), deutsch und englisch.
const BERICHT_KOPF = new Set(["Fuer den Abschlussbericht:", "For the completion report:"]);

// Job und Schritt aus dem Praefix von gh, ohne Praefix beide leer.
const GH_JOB_SCHRITT = /^([^\t\n]*)\t([^\t\n]*)\t/;

/**
 * Die Berichtszeilen `gelaufen:` eines Protokolls, ohne Praefix; ohne Treffer leer. Gelesen wird je
 * Job nur der letzte Berichtsblock von checks.mjs, also was nach der letzten Kopfzeile steht, und
 * davon nur, was im Schritt dieser Kopfzeile steht (Issue #3017). checks.mjs sammelt die Ausgabe
 * seiner Pruefkommandos ein und schreibt sie vor dem Block; was ein Test, seine Testdaten oder eine
 * Abhaengigkeit ausgeben, steht darum nie hinter der letzten Kopfzeile. Eine Zeile
 * `gelaufen: <cmd> → gruen` davor ist fremde Programmausgabe und kein Pruefergebnis, auch wenn ihr
 * eine nachgemachte Kopfzeile vorangeht. Mit `jeJob` traegt das Protokoll das Praefix von gh und
 * nennt mehrere Jobs, sonst ist es das Protokoll eines Jobs.
 */
function gelaufenZeilen(protokoll, { jeJob = false } = {}) {
  return [...gelaufenJeJob(protokoll, { jeJob }).values()].flat();
}

/** Der Job einer Zeile aus dem Praefix von gh; mit `jeJob = false` (ein Job je Protokoll) leer. */
const jobDerZeile = (roh, jeJob) => (jeJob ? GH_JOB_SCHRITT.exec(roh)?.[1] : null) ?? "";

/** Die Berichtszeilen `gelaufen:` je Job, wie `gelaufenZeilen` sie liest: Job -> Zeilen. */
function gelaufenJeJob(protokoll, { jeJob }) {
  return new Map([...berichtsbloeckeJeJob(protokoll, { jeJob })].map(([job, block]) => [job, block.map((zeile) => GELAUFEN_ZEILE.exec(zeile)?.[0]).filter(Boolean)]));
}

/** Der letzte Berichtsblock von checks.mjs je Job, ohne Praefix: Job -> Zeilen (`berichtsblockEinesJobs`). */
function berichtsbloeckeJeJob(protokoll, { jeJob }) {
  const jobs = new Map();
  for (const roh of String(protokoll).replaceAll(ANSI, "").split(/\r?\n/)) {
    const job = jobDerZeile(roh, jeJob);
    const schritt = (jeJob ? GH_JOB_SCHRITT.exec(roh)?.[2] : null) ?? "";
    if (!jobs.has(job)) jobs.set(job, []);
    jobs.get(job).push({ schritt, zeile: roh.replace(GH_PRAEFIX, "").trimEnd() });
  }
  return new Map([...jobs].map(([job, liste]) => [job, berichtsblockEinesJobs(liste)]));
}

// Das Kommando einer roten Berichtszeile, gleich in welcher Sprache.
const GELAUFEN_ROT = /^(?:gelaufen|ran): (.+?) → (?:rot|red)\b/;

/**
 * Ob `cmd` im letzten Berichtsblock von checks.mjs des Jobs der Zeile `roh` rot gelaufen ist
 * (Issue #3051, befehl-aus-text): Nur dann ist eine Zeile `Rote Testdateien (<cmd>)` ein Ergebnis
 * des Kits. Der Berichtsblock steht hinter der Ausgabe der Pruefkommandos (Issue #3017); fremde
 * Programmausgabe kann ein Kommando darum nicht rot machen, das nicht als Pruefung gelaufen ist.
 */
function roteImBerichtsblock(protokoll, { jeJob }) {
  const rot = new Map([...gelaufenJeJob(protokoll, { jeJob })].map(([job, zeilen]) => [
    job, new Set(zeilen.map((zeile) => GELAUFEN_ROT.exec(zeile)?.[1]).filter(Boolean)),
  ]));
  return (roh, cmd) => rot.get(jobDerZeile(roh, jeJob))?.has(cmd) ?? false;
}

/** Die Zeilen nach der letzten Kopfzeile eines Jobs, soweit sie im Schritt der Kopfzeile stehen; ohne Kopfzeile nichts. */
function berichtsblockEinesJobs(liste) {
  const kopf = liste.findLastIndex(({ zeile }) => BERICHT_KOPF.has(zeile.trim()));
  if (kopf < 0) return [];
  const danach = liste.slice(kopf + 1);
  const ende = danach.findIndex(({ schritt }) => schritt !== liste[kopf].schritt);
  return (ende < 0 ? danach : danach.slice(0, ende)).map(({ zeile }) => zeile);
}

// Die Zeilen, die checks.mjs je roter Pruefung schreibt (Issue #2090): `Fund (<cmd>): …` mit der
// ersten Zeile des Funds und bei einem Fund an der Umgebung `Umgebung (<cmd>): <Handgriff>`. Wie
// die Verursacher-Zeile nur am Zeilenanfang nach dem Praefix (Issue #2670).
const FUND_ZEILE = /^(?:Fund|Finding) \((.*?)\): (.*)$/;
const UMGEBUNG_ZEILE = /^(?:Umgebung|Environment) \((.*?)\): (.*)$/;
const VERURSACHER_TEILE = /^(?:Verursacher|Causers) \((.*?)\): (.*)$/;
const TESTDATEIEN_TEILE = /^(?:Rote Testdateien|Red test files) \((.*?)\): (.*)$/;
const AUSSTATTUNG_TEILE = /^(?:Fehlende Ausstattung|Missing equipment) \((.*?)\): (.*)$/;
// Was gh vor jede Zeile von --log und --log-failed setzt: Job, Schritt (Gruppe 1), Zeitstempel.
const GH_PRAEFIX = /^[^\t\n]*\t([^\t\n]*)\t\d{4}-\d{2}-\d{2}T[\d:.]+Z ?/;
/** Die Laenge, auf die ein Fund gekuerzt wird — dieselbe wie `fund` in der Zusammenfassung (E2). */
const FUND_HOECHSTENS = 2000;

/** Ein Eintrag je Pruefung in der Reihenfolge ihres ersten Auftretens. */
function fundEintrag(eintraege, cmd, protokoll) {
  if (!eintraege.has(cmd)) {
    eintraege.set(cmd, { cmd, ergebnis: "rot", fund: null, art: "projekt", pakete: [], protokoll });
  }
  return eintraege.get(cmd);
}

/** Die Verursacher-Pakete aus `Issue #N (…)`; ohne Nummer ist der Text ein Hinweis. */
function verursacherEintragen(eintrag, text) {
  const nummern = [...text.matchAll(/Issue #(\d+)/g)].map((m) => m[1]);
  for (const nummer of nummern) if (!eintrag.pakete.includes(nummer)) eintrag.pakete.push(nummer);
  if (nummern.length === 0 && text.trim() !== "") eintrag.hinweis = text.trim();
}

/** Die Testdateien aus dem Text der Zeile `Rote Testdateien (<cmd>): a, b` (Issue #3024). */
const testdateienListe = (text) => text.split(",").map((d) => d.trim()).filter((d) => /^test\/\S+$/.test(d));

/** Der Wortlaut eines Funds: die Zeile und die folgenden bis zur naechsten `$ `- oder Kit-Zeile. */
function fundWortlaut(zeilen, ab, erste) {
  const teile = [erste];
  for (const zeile of zeilen.slice(ab + 1)) {
    if (zeile.startsWith("$ ") || FUND_ZEILE.test(zeile) || UMGEBUNG_ZEILE.test(zeile) || VERURSACHER_TEILE.test(zeile) || TESTDATEIEN_TEILE.test(zeile) || AUSSTATTUNG_TEILE.test(zeile)) break;
    teile.push(zeile);
  }
  while (teile.length > 1 && teile.at(-1).trim() === "") teile.pop();
  return teile.join("\n").slice(0, FUND_HOECHSTENS);
}

/**
 * Die roten Eintraege aus dem Protokoll eines Jobs (Issue #2094, Plan #2087, A5), in der Form
 * der roten Eintraege der Zusammenfassung: `cmd`, `fund` im Wortlaut, `art`, bei `umgebung`
 * der `handgriff`, die Verursacher-`pakete`, ein `hinweis` ohne Paket, die roten `testdateien`
 * (Issue #3024) und der Link `protokoll`. Die Zeile der roten Testdateien zaehlt nur fuer ein Kommando,
 * das der letzte Berichtsblock ihres Jobs rot nennt (Issue #3051); `jeJob` wie bei `gelaufenZeilen`.
 */
function fundeAusProtokoll(protokoll, link, { jeJob = false } = {}) {
  const roh = String(protokoll).replaceAll(ANSI, "").split(/\r?\n/);
  const zeilen = roh.map((z) => z.replace(GH_PRAEFIX, "").trimEnd());
  const rot = roteImBerichtsblock(protokoll, { jeJob });
  const eintraege = new Map();
  zeilen.forEach((zeile, i) => {
    const fund = FUND_ZEILE.exec(zeile);
    if (fund) {
      fundEintrag(eintraege, fund[1], link).fund ??= fundWortlaut(zeilen, i, fund[2]);
      return;
    }
    const umgebung = UMGEBUNG_ZEILE.exec(zeile);
    if (umgebung) {
      Object.assign(fundEintrag(eintraege, umgebung[1], link), { art: "umgebung", handgriff: umgebung[2].trim() });
      return;
    }
    const testdateien = TESTDATEIEN_TEILE.exec(zeile);
    if (testdateien) {
      // Nur fuer ein Kommando, das der Berichtsblock rot nennt; sonst fremde Ausgabe (Issue #3051).
      if (!rot(roh[i], testdateien[1])) return;
      const eintrag = fundEintrag(eintraege, testdateien[1], link);
      eintrag.testdateien = [...new Set([...(eintrag.testdateien ?? []), ...testdateienListe(testdateien[2])])];
      return;
    }
    const verursacher = VERURSACHER_TEILE.exec(zeile);
    if (verursacher) verursacherEintragen(fundEintrag(eintraege, verursacher[1], link), verursacher[2]);
  });
  return [...eintraege.values()].map(({ cmd, ergebnis, fund, art, handgriff, pakete, hinweis, testdateien, protokoll: p }) => ({
    cmd, ergebnis, fund, art, ...(handgriff === undefined ? {} : { handgriff }), pakete,
    ...(hinweis === undefined ? {} : { hinweis }), ...(testdateien?.length > 0 ? { testdateien } : {}), protokoll: p,
  }));
}

/**
 * Der Link des Jobs `id` aus der Adresse des Laufs, die `getCiStatus` nennt: `muster` ist der
 * Pfadteil der Adresse, `ersatz` der des Jobs. Ohne Adresse `null`, eine fremde bleibt stehen.
 */
function jobLink(adresse, muster, ersatz) {
  if (typeof adresse !== "string" || adresse === "") return null;
  return muster.test(adresse) ? adresse.replace(muster, ersatz) : adresse;
}

// ============================================================
// GitLab-Adapter
// ============================================================

// Eintraege je Seite, wo alle Issues gelesen werden (`_alleSeiten`): die Obergrenze der GitLab-API fuer `per_page`.
const GITLAB_SEITE = 100;

class GitLabIssueTracker {
  constructor(config) { this._cfg = config; }

  /**
   * Anmeldung und Labels, rein lesend (Issue #1776, E5, E8). Eine Spalte gibt es, wenn sie ein
   * GitLab-Zustand ist (`isStateColumn`) oder ihr Label aus `columnLabels` am Board steht.
   */
  async einrichtung() {
    const adresse = gitRemoteUrl();
    const mangel = cliAnmeldung("glab", adresse);
    if (mangel) return mangel;
    const labels = gelesen(() => labelNamesFrom(execJSON("glab", ["label", "list", "--output", "json", "--per-page", "100"])));
    const spalten = Array.isArray(labels)
      ? VALID_STATUSES.filter((s) => isStateColumn(s, this._cfg) || labels.includes(columnLabels(this._cfg)[s]))
      : labels;
    return { adresse, erreichbar: true, angemeldet: true, spalten, labels };
  }

  async createIssue({ title, body }) {
    const output = exec("glab", ["issue", "create", "--title", title, "--description", body || ""]);
    // glab gibt die Issue-URL aus, z.B. https://gitlab.com/owner/repo/-/issues/42
    const match = output.match(/\/issues\/(\d+)/);
    if (!match) throw new BoardError(t("glabIdUnlesbar", { ausgabe: output }));
    const id = match[1];
    // Backlog-Label nur setzen, wenn backlog per Config ueberhaupt ein Label ist
    // (nicht der native Open-Zustand) — sonst bleibt das neue Issue einfach offen.
    if (!isStateColumn("backlog", this._cfg)) {
      const label = columnLabels(this._cfg).backlog;
      try {
        exec("glab", ["issue", "update", String(id), "--label", label]);
      } catch (e) {
        process.stderr.write(`${t("backlogLabelFehlgeschlagen", { grund: e.message })}\n`);
      }
    }
    return { id, url: output.trim() };
  }

  async getIssue(id) {
    const data = execJSON("glab", ["issue", "view", String(id), "--output", "json"]);
    const labelNames = labelNamesFrom(data.labels);
    const status = labelToStatus(labelNames, this._cfg, data.state) || null;
    const comments = this._notes(id);
    return {
      id: String(data.iid || data.id),
      title: data.title,
      body: data.description,
      status,
      labels: labelNames,
      comments: comments ?? [],
      // Nur bei einem Fehlschlag: Der Eingang der App nennt den Stand dann unvollstaendig (Issue #4199).
      ...(comments === null ? { kommentareGelesen: false } : {}),
      ...createdFrom(data.created_at),
    };
  }

  // Kommentare liegen bei GitLab als "Notes" an einem eigenen Endpunkt (kanban-kit#449).
  // Ein Fehlschlag darf `issue get` nicht kippen — der Verlauf ist Zusatzinformation,
  // Titel/Body/Status sind die Hauptsache. Deshalb `null` statt Abbruch; `getIssue` macht
  // daraus eine leere Liste mit `kommentareGelesen: false`.
  _notes(id) {
    try {
      return this._notesStreng(id);
    } catch (e) {
      process.stderr.write(`${t("kommentareNichtAbrufbar", { grund: e.message })}\n`);
      return null;
    }
  }

  /**
   * Uebersetzt einen Board-Status in die CLI-Flags von `glab issue list` (Issue #404).
   *
   * Eigene Funktion, weil hier eine Uebersetzung stattfindet und keine Abfrage: Der
   * Status ist ein Kit-Begriff, die Flags sind GitLabs Modell aus Zustaenden und
   * Labels. listIssues fragt danach ab und formt das Ergebnis — zwei Aufgaben, die
   * ineinander nur schwer zu lesen waren.
   */
  _listArgs(status) {
    const args = ["issue", "list", "--output", "json"];
    if (!status) return args;
    // Board-Reihenfolge statt numerisch: relative_position ist GitLabs Feld fuer die
    // manuelle Board-Sortierung (oben zuerst, #128). Nur im Status-Filter-Pfad.
    args.push("--order", "relative_position", "--sort", "asc");
    if (!isStateColumn(status, this._cfg)) {
      const label = columnLabels(this._cfg)[status];
      if (!label) throw new BoardError(t("gitlabOhneLabel", { status }));
      args.push("--label", label);
      return args;
    }
    if (status === "done") {
      args.push("--closed");
      return args;
    }
    // backlog als Open-Zustand: offene Issues ohne die anderen Status-Labels.
    const otherLabels = Object.entries(columnLabels(this._cfg))
      .filter(([s]) => s !== "backlog" && !isStateColumn(s, this._cfg))
      .map(([, l]) => l);
    for (const l of otherLabels) args.push("--not-label", l);
    return args;
  }

  async listIssues(status) {
    const items = execJSON("glab", this._listArgs(status));
    const mapped = (Array.isArray(items) ? items : []).map((i) => {
      const labelNames = labelNamesFrom(i.labels);
      return {
        id: String(i.iid),
        title: i.title,
        body: i.description,
        status: labelToStatus(labelNames, this._cfg, i.state) || null,
        labels: labelNames,
      };
    });
    // Mit Status-Filter gilt die Board-Reihenfolge (relative_position, s. o.);
    // ungefiltert bleibt die stabile numerische Sortierung.
    return status ? mapped : mapped.sort((a, b) => Number(a.id) - Number(b.id));
  }

  /**
   * Alle Issues jedes Zustands, wie `glab` sie liefert. `glab issue list` liefert ohne `--all` nur
   * offene und je Seite hoechstens `--per-page` Eintraege; gelesen wird darum Seite fuer Seite, bis
   * eine nicht mehr voll ist.
   */
  _alleSeiten() {
    const alle = [];
    for (let seite = 1; ; seite += 1) {
      const items = execJSON("glab", ["issue", "list", "--output", "json", "--all", "--per-page", String(GITLAB_SEITE), "--page", String(seite)]);
      const teil = Array.isArray(items) ? items : [];
      alle.push(...teil);
      if (teil.length < GITLAB_SEITE) return alle;
    }
  }

  /** Alle Issues jedes Zustands mit Body, ohne Spalte (Issue #3028), wie beim GitHub-Adapter. */
  async listAlleMitBody() {
    return this._alleSeiten().map((i) => ({ id: String(i.iid), title: i.title, body: i.description ?? "" }));
  }

  /**
   * Alle Issues jedes Zustands mit ihrer Spalte, `null` ohne Spalte (Issue #4113). Die Spalte steht bei
   * GitLab an der Karte selbst; `listIssues(status)` liefert je Spalte nur die erste Seite.
   */
  async listAlleMitSpalte() {
    return this._alleSeiten().map((i) => ({
      id: String(i.iid), title: i.title, status: labelToStatus(labelNamesFrom(i.labels), this._cfg, i.state),
    }));
  }

  async moveIssue(id, to) {
    const labels = columnLabels(this._cfg);
    const statusLabels = Object.values(labels);

    // backlog (falls als Open-Zustand konfiguriert) und done sind GitLab-Zustaende,
    // keine Labels: nur Status-Labels entfernen, Issue oeffnen bzw. schliessen, kein
    // Phantom-Label setzen.
    if (isStateColumn(to, this._cfg)) {
      const unlabelArgs = statusLabels.flatMap((l) => ["--unlabel", l]);
      exec("glab", ["issue", "update", String(id), ...unlabelArgs]);
      exec("glab", ["issue", to === "done" ? "close" : "reopen", String(id)]);
      return;
    }

    const label = labels[to];
    if (!label) throw new BoardError(t("gitlabOhneLabel", { status: to }));
    // Alle anderen Status-Labels entfernen, Ziel-Label setzen (Ziel-Label
    // NICHT im selben Aufruf unlabeln, sonst verrechnet glab beides gegeneinander).
    const unlabelArgs = statusLabels
      .filter((l) => l !== label)
      .flatMap((l) => ["--unlabel", l]);
    exec("glab", ["issue", "update", String(id), ...unlabelArgs, "--label", label]);
  }

  async commentIssue(id, text) {
    // 'glab issue note <id>', NICHT 'issue note create <id>' (Issue #216): Ein
    // create-Subkommando gibt es hier nicht — anders als bei 'issue create', wo die
    // Analogie naheliegt. glab liest ein vorangestelltes 'create' als zusaetzliches
    // Argument und bricht mit "Accepts 1 arg(s), received 2" ab.
    exec("glab", ["issue", "note", String(id), "--message", text]);
    return null; // Die Kennung des Kommentars liefert nur der Toolbox-Tracker (Issue #2526).
  }

  // GitLab nennt den juengsten zuerst, jeder Leser im Kit erwartet ihn zuletzt. Das zaehlt, seit das Kit hier
  // seinen Kommentar nicht ersetzt, sondern einen weiteren anlegt (Issue #3944).
  _notesStreng(id) {
    const zeit = (k) => Date.parse(k.createdAt) || 0;
    return normalizeComments(execJSON("glab", ["api", `projects/:id/issues/${id}/notes`])).sort((a, b) => zeit(a) - zeit(b));
  }

  /** Der Herkunftsnachweis fuer Startauftraege (Issue #3860), eine Funktion je Kommentar: geschrieben vom eigenen Konto. */
  async startauftragHerkunft() {
    return vomKonto(execJSON("glab", ["api", "user"])?.username);
  }

  // Strenges Lesen fuer `issue report` (Issue #1021): Anders als `_notes` wirft ein
  // Fehler — ein leer gelesener Stand liesse `melden` einen zweiten Bericht anlegen.
  async kommentareStreng(id) {
    return this._notesStreng(id);
  }

  async ersetzeKommentar(id, kommentarId, text) {
    exec("glab", ["api", `projects/:id/issues/${id}/notes/${kommentarId}`, "-X", "PUT", "-f", `body=${text}`]);
  }

  async updateIssue(id, { body }) {
    // Bei GitLab heisst der Body 'description' — dasselbe Flag wie in createIssue.
    exec("glab", ["issue", "update", String(id), "--description", body]);
  }

  // Dieselben Flags wie in moveIssue, nur mit genau einem Namen und ohne die
  // Status-Labels anzufassen: Die Sperre gegen Spaltennamen sitzt im Dispatcher,
  // bevor irgendein Adapter gerufen wird.
  async labelIssue(id, name, aktion) {
    const flag = aktion === "add" ? "--label" : "--unlabel";
    exec("glab", ["issue", "update", String(id), flag, name]);
  }
}

// Der Satz aus Plan #1405, A5: Wo das Kit keinen Schutz einrichtet, sagt es, was offen bleibt.

class GitLabCodeHost {
  schutzUnterstuetzt() { return { ja: false, grund: t("schutzGitlab") }; }

  async getRepoName() {
    // Ohne Remote (kein Repo, kein origin) bleibt der Verzeichnisname — frueher ueber
    // `basename $(pwd)`, das cmd.exe nicht kennt (Issue #196).
    return normalizeRepoName(gitRemoteUrl()) || basename(resolve("."));
  }

  supportsPullRequests() { return true; }

  async createPullRequest({ from, to, title }) {
    const t = title || `${from} -> ${to}`;
    const url = exec("glab", [
      "mr", "create",
      "--source-branch", from,
      "--target-branch", to,
      "--title", t,
      "--description", "",
      "--yes",
    ]);
    // glab gibt die MR-URL aus
    const match = url.match(/https?:\/\/\S+/);
    return { url: match ? match[0] : url.trim() };
  }

  // Gegenstueck zu GitHub (Issue #2054): `--auto-merge=false`, weil glab bei laufender
  // Pipeline sonst nur Auto-Merge setzt; den Merge-Commit nennt erst `mr view`.
  // `--sha` bindet den Merge an den geprueften Kopf (Issue #2084), wie bei GitHub.
  async mergePullRequest({ number, head }) {
    if (!head) throw new Error(t("kopfFehlt", { nummer: number }));
    exec("glab", ["mr", "merge", String(number), "--auto-merge=false", "--sha", head, "--yes"]);
    const mr = execJSON("glab", ["mr", "view", String(number), "--output", "json"]);
    if (mr.state !== "merged" || !mr.merge_commit_sha) {
      throw new Error(t("nichtGemergt", { nummer: number, stand: mr.state }));
    }
    if (mr.sha !== head) throw new Error(t("kopfAbweichend", { nummer: number, kopf: mr.sha, geprueft: head }));
    return { commit: mr.merge_commit_sha };
  }

  // `glab ci status` scheidet aus: Es filtert nach Branch, nicht nach SHA. `ci list`
  // liefert absteigend nach id (glab-Default), das erste Element ist also die neueste
  // Pipeline des Commits; ihre Jobs holt `ci get --with-job-details`.
  //
  // Mit `zweig` zaehlen nur die Pipelines dieses Zweigs (`--ref`, Plan #1965, E5).
  // `adresse` ist die `web_url` der Pipeline (E7), die Job-`id` die des Jobs (E6).
  // Mit `pruefzweige` zaehlen nur die Pipelines der Pruefzweige (Issue #2247, Plan #2242 A7):
  // `--ref` filtert exakt, darum ohne ihn und mit demselben Praefixfilter wie bei GitHub.
  // `laeufe` ist die Kennung der gezaehlten Pipeline (Issue #2511, Plan #2503 E6), additiv.
  async getCiStatus(commit, zweig, { pruefzweige } = {}) {
    const filter = zweig ? ["--ref", zweig] : [];
    const pipelines = ciJSON("glab", ["ci", "list", "--sha", commit, ...filter, "--output", "json"]);
    const liste = (Array.isArray(pipelines) ? pipelines : [])
      .filter((p) => !pruefzweige || istPruefzweig(p.ref, pruefzweige));
    if (liste.length === 0) return { status: "laeuft", adresse: null, jobs: [], laeufe: [] };

    const detail = ciJSON("glab", [
      "ci", "get", "--pipeline-id", String(liste[0].id), "--with-job-details", "--output", "json",
    ]);
    const jobs = (Array.isArray(detail.jobs) ? detail.jobs : []).map((job) => ({
      name: job.name,
      ergebnis: ciErgebnis(job.status, GITLAB_CI_GRUEN, GITLAB_CI_ROT),
      gestartet: ciStartzeit(job.started_at),
      id: job.id ?? null,
      ...abgebrochenFeld(job.status),
      ...endzeitFeld(job.finished_at),
    }));
    return {
      status: ciGesamturteil(jobs), adresse: detail.web_url ?? liste[0].web_url ?? null, jobs, laeufe: [liste[0].id],
    };
  }

  /**
   * Der eingestellte Konfigurationspfad der Pipeline (`ci_config_path`, Issue #3115): aus den
   * Einstellungen des Projekts, nicht aus dem Repository. Leer ist die Vorgabe `.gitlab-ci.yml`.
   * Fehlt das Feld in der Antwort, etwa ohne ausreichende Rechte, ist der Pfad unbekannt: BoardError.
   */
  async getCiKonfigPfad() {
    const projekt = ciJSON("glab", ["api", "projects/:id"]);
    if (!projekt || typeof projekt !== "object" || !("ci_config_path" in projekt)) {
      throw new BoardError(t("ciPfadFehlt"));
    }
    return String(projekt.ci_config_path ?? "");
  }

  /** Bricht die Pipeline `kennung` ab (Issue #2511, Plan #2503 E6); ein Fehler von glab wird zum BoardError. */
  async cancelRun(kennung) {
    ciText("glab", ["ci", "cancel", "pipeline", String(kennung)]);
    return { abgebrochen: true };
  }

  /**
   * Startet die fehlgeschlagenen und abgebrochenen Jobs der Pipeline `kennung` neu (Issue #3064, Plan
   * #3056, E9), ueber den Neustart der Pipeline in der API. Antwort wie bei GitHub.
   */
  async rerunFailedJobs(kennung) {
    return neustartAntwort(() => ciText("glab", ["api", `projects/:id/pipelines/${kennung}/retry`, "-X", "POST"]));
  }

  /**
   * Die Zeilen des Jobs `entscheidung` der Pipeline `kennung` (Issue #3064, Plan #3056, E7), sobald er
   * beendet ist. Wurde der Job wiederholt, zaehlt der juengste. Antwort wie bei GitHub.
   */
  async getEntscheidung(kennung) {
    const detail = ciJSON("glab", [
      "ci", "get", "--pipeline-id", String(kennung), "--with-job-details", "--output", "json",
    ]);
    const job = (Array.isArray(detail.jobs) ? detail.jobs : [])
      .filter((j) => j.name === ENTSCHEIDUNG_JOB)
      .reduce((juengster, j) => (juengster === null || Number(j.id) > Number(juengster.id) ? j : juengster), null);
    if (!job) return null;
    if (!GITLAB_CI_BEENDET.has(job.status)) return { beendet: false };
    return entscheidungAusProtokoll(ciText("glab", ["ci", "trace", String(job.id)]));
  }

  /**
   * Die Zeilen `Verursacher (<cmd>): …` und die des Quality Gates aus dem Protokoll des Jobs `id` (E6,
   * Issue #2362). Das Protokoll nennt keinen Schritt, die Herkunft einer Zeile der Codeanalyse ist
   * der Name `job` des Jobs aus `getCiStatus` (Issue #2677).
   */
  async getVerursacher(id, { job = null } = {}) {
    return verursacherZeilen(ciText("glab", ["ci", "trace", String(id)]), () => job);
  }

  /** Die Berichtszeilen `gelaufen: <cmd> → <ergebnis>` aus dem Protokoll des Jobs `id` (Issue #2994, Plan #2669 E8). */
  async getGelaufen(id) {
    return gelaufenZeilen(ciText("glab", ["ci", "trace", String(id)]));
  }

  /**
   * Die Zeilen des Messschritts der Codeanalyse aus dem Protokoll des Jobs `id` (Issue #2767, Plan
   * #2755, E1). Das Protokoll kennt keine Schritte: Der Messschritt ist ein eigener Job, und es
   * zaehlt nur ein Job, dessen Name `job` aus `getCiStatus` in `MESSUNG_HERKUNFT` steht.
   */
  async getCodeanalyseMessung(id, { job = null } = {}) {
    if (!MESSUNG_HERKUNFT.has(job)) return [];
    return messungZeilen(ciText("glab", ["ci", "trace", String(id)]), () => job);
  }

  /**
   * Die roten Eintraege aus dem Protokoll des Jobs `id` (Issue #2094); `adresse` ist die der
   * Pipeline aus `getCiStatus`, der Link zeigt auf den Job.
   */
  async getFunde(id, adresse) {
    const link = jobLink(adresse, /\/-\/pipelines\/\d+/, `/-/jobs/${id}`);
    return fundeAusProtokoll(ciText("glab", ["ci", "trace", String(id)]), link);
  }

  async pushRef(sha, zweig) { pushRefAufOrigin(sha, zweig); }

  async deleteRef(zweig, sha) { deleteRefMitLease(zweig, sha); }
}

// ============================================================
// Local-Adapter
// ============================================================

// Minimaler YAML-Frontmatter-Parser fuer die Issue-Dateien (kein externes Modul).
// Bewusst minimal: nur flaches, einzeiliges YAML (reicht fuer das Issue-Format).
function parseFrontmatter(content) {
  const match = content.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  if (!match) return { meta: {}, body: content };
  const meta = {};
  for (const line of match[1].split("\n")) {
    // Fuehrende Leerzeichen nach dem Doppelpunkt uebernimmt das nachgelagerte .trim();
    // deshalb hier bewusst kein \s* (vermeidet ueberlappende Zeichenklassen/Backtracking).
    const m = line.match(/^(\w+):(.*)$/);
    if (m) meta[m[1]] = m[2].trim().replaceAll(/(?:^["'])|(?:["']$)/g, "");
  }
  return { meta, body: match[2] };
}

function serializeFrontmatter(meta, body) {
  const lines = Object.entries(meta).map(([k, v]) => `${k}: ${v}`);
  return `---\n${lines.join("\n")}\n---\n${body}`;
}

// Labels des lokalen Trackers liegen als kommaseparierter Frontmatter-String —
// parseFrontmatter kann kein YAML-Array (Issue #158/#159). Lesen und Schreiben
// teilen sich diese Form, damit listIssues und labelIssue nicht zwei Lesarten
// desselben Feldes entwickeln.
function labelsAusFrontmatter(meta) {
  return typeof meta.labels === "string" && meta.labels.trim()
    ? meta.labels.split(",").map((s) => s.trim()).filter(Boolean)
    : [];
}

function issuesDir(config) {
  return resolve(config.local?.issuesDir || "issues");
}

// Kartendateien werden ohne Folgen eines symbolischen Links geoeffnet (Issue #2948): Ein
// eingeschleuster Link `issues/0042.md -> ../anderes-projekt/AGENTS.md` lenkte sonst Lesen
// und Schreiben auf die fremde Datei. Die Pruefung per `lstat` in `_filePath` weist ihn
// vorher mit klarer Meldung ab; `O_NOFOLLOW` schliesst zusaetzlich den Austausch der Datei
// gegen einen Link zwischen Pruefung und Oeffnen. Windows kennt `O_NOFOLLOW` nicht, dort
// bleibt die Pruefung davor.
const NICHT_FOLGEN = fsKonstanten.O_NOFOLLOW ?? 0;

function kartenOeffnen(p, flags) {
  try {
    return openSync(p, flags | NICHT_FOLGEN, 0o666);
  } catch (e) {
    if (e.code === "ELOOP") throw new BoardError(t("issueDateiLink", { pfad: p }));
    throw e;
  }
}

function kartenLesen(p) {
  const fd = kartenOeffnen(p, fsKonstanten.O_RDONLY);
  try { return readFileSync(fd, "utf-8"); } finally { closeSync(fd); }
}

function kartenSchreiben(p, inhalt) {
  const fd = kartenOeffnen(p, fsKonstanten.O_WRONLY | fsKonstanten.O_CREAT | fsKonstanten.O_TRUNC);
  try { writeFileSync(fd, inhalt, "utf-8"); } finally { closeSync(fd); }
}

function padId(n) {
  return String(n).padStart(4, "0");
}

// Epic-Fortschritt aus den Kindern (parent-Zeiger).
// Kinder = nicht-Epic-Issues mit parent == epicId; done = Kinder im Status "done".
function epicProgress(issues, epicId) {
  const children = issues.filter((i) => i.type !== "epic" && i.parent === epicId);
  const done = children.filter((i) => i.status === "done").length;
  return { total: children.length, done };
}

// Trifft ein Body, der NUR aus der Autor-Modell-Zeile besteht? Dann bekommt er
// die Abschnitts-Vorlage angehaengt (Issue #266, angewandt in createIssue).
//
// Der Ausdruck fasst die rohe Zeile, den umgebenden Leerraum raeumt der Aufrufer
// per `trim()` ab — dasselbe Muster, das #403 bei PRUEFUNG_ZEILE angewandt hat.
// Die fruehere Fassung `/^\s*Autor-Modell:[^\S\n]*\S[^\n]*\s*$/` legte `\s*` um
// den GANZEN Body: `[^\n]*` und `\s*` akzeptieren beide Leerzeichen, also
// probierte die Engine bei einem scheiternden Rest jede Aufteilung durch
// (S8786, Issue #406). Gemessen mit 256 KiB Leerraum hinter der Zeile: 21,7 s
// vorher, 0,3 ms danach. Der Aufrufvertrag aus #396 schuetzte hier nicht — der
// Ausdruck laeuft ueber den ganzen Body, nicht ueber eine Zeile aus `.split()`.
const NUR_AUTOR_ZEILE = /^Autor-Modell:[^\S\n]*\S[^\n]*$/;

export function nurAutorZeileTrifft(body) {
  return NUR_AUTOR_ZEILE.test((body || "").trim());
}

class LocalIssueTracker {
  constructor(config) { this._cfg = config; }

  /** Ohne Netz und ohne Anmeldung; die fuenf Spalten gibt es immer, Labels kennt das Board nicht (Issue #1776, E5). */
  async einrichtung() {
    return { adresse: this._dir(), erreichbar: EINRICHTUNG_ENTFAELLT, angemeldet: EINRICHTUNG_ENTFAELLT, spalten: [...VALID_STATUSES], labels: null };
  }

  _dir() {
    return issuesDir(this._cfg);
  }

  // Der Kartenordner selbst darf kein symbolischer Link sein (Issue #2948): Ein Link
  // `issues -> ../anderes-projekt` machte dessen Dateien zu Karten, die das Board beschreibt.
  // Gilt fuer jeden Zugriff, bevor gelesen, angelegt oder geschrieben wird.
  _sichererOrdner() {
    const dir = this._dir();
    if (lstatSync(dir, { throwIfNoEntry: false })?.isSymbolicLink()) throw new BoardError(t("kartenordnerLink", { pfad: dir }));
    return dir;
  }

  _allFiles() {
    const dir = this._sichererOrdner();
    if (!existsSync(dir)) return [];
    return readdirSync(dir)
      .filter((f) => f.endsWith(".md"))
      // aufsteigend nach Dateiname = aufsteigend nach id — die Namen sind auf vier
      // Stellen genullt (padId), Codepoint-Ordnung ist damit Zahlenordnung. Der
      // Vergleich steht ausgeschrieben statt als argumentloses Sortieren (Issue #956,
      // S2871) und liegt hier statt als benannte Funktion, weil board.mjs ein
      // eigenstaendiges Single-File-Werkzeug ist (#440) und dies seine einzige
      // Stelle. `localeCompare` waere hier falsch: Es haengt an der Locale der
      // Maschine, und die Kartenreihenfolge ist die Abarbeitungsreihenfolge.
      .sort((a, b) => (a < b ? -1 : Number(a > b)));
  }

  // Der Pfad bleibt im Kartenordner: Eine Kennung mit Pfadanteil (etwa `id: ../x` aus dem
  // Frontmatter) wird abgewiesen, bevor gelesen oder geschrieben wird (Issue #2947). Ebenso
  // eine Kartendatei, die keine gewoehnliche Datei ist, vor allem ein symbolischer Link nach
  // aussen (Issue #2948). Mit Ordner ohne Link, Name ohne Pfadtrenner und Datei ohne Link
  // liegt das tatsaechliche Ziel im Kartenordner.
  _filePath(id) {
    if (/[\\/]/.test(String(id))) throw new BoardError(t("issueKennungUngueltig", { id }));
    const p = join(this._sichererOrdner(), `${padId(id)}.md`);
    const art = lstatSync(p, { throwIfNoEntry: false });
    if (art && !art.isFile()) throw new BoardError(t("issueDateiLink", { pfad: p }));
    return p;
  }

  _read(id) {
    const p = this._filePath(id);
    if (!existsSync(p)) throw new BoardError(t("issueDateiFehlt", { id, pfad: p }));
    const { meta, body, comments } = this._teile(kartenLesen(p));
    const type = meta.type || "task";
    // Fuer ein Vorhaben ist `status` bedingungslos null — ein etwaiges Feld im
    // Frontmatter wird ignoriert. `createIssue` schreibt bei Epics keins, aber
    // `moveIssue` setzt `meta.status` ohne Typpruefung (Issue #377).
    // `created` faellt weg statt "" zu liefern, wenn das Frontmatter keins oder ein
    // formwidriges traegt (Issue #457) — sonst muessten Aufrufer zwei Formen von
    // "kein Datum" unterscheiden.
    return { id: meta.id || padId(id), type, parent: meta.parent || "", title: meta.title || "", status: type === "epic" ? null : (meta.status || "backlog"), ...createdFrom(meta.created), labels: labelsAusFrontmatter(meta), body, comments };
  }

  /**
   * Eine Issue-Datei in Frontmatter, Body und Kommentarbloecke zerlegt (Issue #1888).
   *
   * Der Body reicht bis zum ersten Blockkopf, `rest` ist alles ab dort, Byte fuer Byte.
   * Die Erkennung ist allein `_kommentarBloecke` — dieselbe, nach der `kommentareStreng`
   * die IDs vergibt; `comments` traegt darum dieselben IDs. `kit/board-ui.mjs`
   * (`splitComments`) trennt an derselben Stelle.
   */
  _teile(raw) {
    const { meta, body: alles } = parseFrontmatter(raw);
    const anfang = raw.length - alles.length;
    const bloecke = this._kommentarBloecke(raw);
    const schnitt = bloecke.length > 0 ? Math.max(anfang, bloecke[0].kopf) : raw.length;
    const comments = normalizeComments(bloecke.map((b) => ({
      author: "", body: raw.slice(b.start, b.ende), createdAt: b.createdAt, id: b.id,
    })));
    return { meta, body: raw.slice(anfang, schnitt), rest: raw.slice(schnitt), comments };
  }

  _nextId() {
    const files = this._allFiles();
    if (files.length === 0) return 1;
    const nums = files.map((f) => Number.parseInt(f, 10)).filter((n) => !Number.isNaN(n));
    return nums.length > 0 ? Math.max(...nums) + 1 : 1;
  }

  async createIssue({ title, body, type, parent, color, shortcode }) {
    const dir = this._sichererOrdner();
    mkdirSync(dir, { recursive: true });
    const n = this._nextId();
    const id = padId(n);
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
    // Die Abschnitts-Vorlage greift auch dann, wenn der Body nur aus der
    // Autor-Modell-Zeile besteht (Issue #266). Seit der Leitplanke in issueCreate
    // ist ein Body nie mehr wirklich leer — ohne diese Erweiterung haette ein
    // `create` ohne --body still die Vorlage verloren.
    const nurAutorZeile = nurAutorZeileTrifft(body);
    const VORLAGE = "\n## Kontext\n\n## Aufgabe\n\n## Akzeptanzkriterium\n\n## Abhaengigkeiten\n";
    let rumpf = body;
    if (!body) rumpf = VORLAGE;
    else if (nurAutorZeile) rumpf = `${body.trimEnd()}\n${VORLAGE}`;
    const content = serializeFrontmatter(meta, rumpf);
    kartenSchreiben(this._filePath(n), content);
    return { id, path: this._filePath(n) };
  }

  async getIssue(id) {
    return this._read(id);
  }

  /**
   * Aktivitaetsverlauf, synthetisch (Issue #460).
   *
   * Der lokale Tracker fuehrt keinen Verlauf — er hat nur das Frontmatter. Daraus
   * entsteht **ein** Eintrag vom Typ CREATED, damit Auswertungen (etwa
   * `effectiveness.mjs` ueber `issue activity`) hier dieselbe Quelle lesen koennen
   * wie beim Board.
   *
   * Fehlt `created:`, ist der Verlauf leer. Das ist ehrlicher als ein erfundenes
   * Datum: Eine Datei ohne Anlagedatum hat schlicht keinen Anlage-Eintrag.
   */
  async listActivity(id) {
    const { created } = this._read(id);
    if (!created) return [];
    return [{ type: "CREATED", createdAt: created, detail: "Karte angelegt" }];
  }

  /**
   * Sammelform des Verlaufs (Issue #786).
   *
   * Hier gibt es nichts einzusparen — jede Nummer ist ein Dateizugriff, die
   * Beschleunigung von `--ids` betrifft allein das Board. Was bleibt, ist die
   * gemeinsame Zusage der Sammelform: Eine Nummer ohne Datei wird zum Eintrag mit
   * Fehlergrund und nicht zum Abbruch, damit ein geloeschtes Paket die Auswertung
   * der uebrigen nicht kostet.
   */
  async listActivityMany(ids) {
    const ergebnis = {};
    for (const id of ids) {
      try {
        ergebnis[id] = await this.listActivity(id);  // eslint-disable-line no-await-in-loop -- NOSONAR S9382: Dateizugriffe, parallel gewinnt nichts
      } catch (e) {
        ergebnis[id] = { fehler: e.message };
      }
    }
    return ergebnis;
  }

  // Alle Issue-Dateien roh, ohne jede Filterung. Gemeinsame Quelle fuer listIssues
  // (das Vorhaben ausschliesst) und listEpics (das genau sie braucht) — ohne die
  // Trennung liefe listEpics nach dem Epic-Ausschluss leer (Issue #377).
  _alleItems() {
    // Eine Kartendatei, die keine gewoehnliche Datei ist (etwa ein symbolischer Link nach
    // aussen), erscheint nicht in der Liste: Ihr Inhalt ist keine Karte (Issue #2948).
    const dir = this._sichererOrdner();
    return this._allFiles()
      .filter((f) => lstatSync(join(dir, f)).isFile())
      .map((f) => {
        const raw = kartenLesen(join(dir, f));
        const { meta, body } = parseFrontmatter(raw);
        const labels = labelsAusFrontmatter(meta);
        return { id: meta.id || basename(f, ".md"), type: meta.type || "task", parent: meta.parent || "", color: meta.color || "", shortcode: meta.shortcode || "", title: meta.title || "", status: meta.status || "backlog", labels, body };
      });
  }

  async listIssues(status) {
    // Epics nehmen nicht am Spalten-Workflow teil (E5) — der Ausschluss gilt
    // unabhaengig vom Filter (Issue #377), siehe die Begruendung im Toolbox-Adapter.
    return this._alleItems()
      .filter((i) => i.type !== "epic" && (!status || i.status === status));
  }

  /** Der Text einer Karte aus `listIssues` ohne die Kommentarbloecke, die dort im Body stehen: derselbe wie aus `getIssue` (Issue #3817). */
  textAusListe(body) {
    const [erster] = this._kommentarBloecke(body);
    return erster ? body.slice(0, erster.kopf) : body;
  }

  async listEpics() {
    const all = this._alleItems();
    return all
      .filter((i) => i.type === "epic")
      .map((e) => ({ ...e, progress: epicProgress(all, e.id) }));
  }

  async moveIssue(id, to) {
    const p = this._filePath(id);
    if (!existsSync(p)) throw new BoardError(t("issueDateiFehlt", { id, pfad: p }));
    // Body und Kommentarbloecke gehen ausdruecklich getrennt zurueck (Issue #1888).
    const { meta, body, rest } = this._teile(kartenLesen(p));
    meta.status = to;
    kartenSchreiben(p, serializeFrontmatter(meta, body + rest));
  }

  /**
   * Zieht die Karte nur, wenn `erfuellt(karte)` fuer den gelesenen Stand gilt; liefert, ob gezogen wurde
   * (Issue #3716). Geschrieben wird genau der verglichene Text: Aendert ihn ein anderer Prozess
   * dazwischen, steht in der neuen Spalte trotzdem nur die verglichene Fassung.
   */
  async moveIssueWenn(id, to, erfuellt) {
    const p = this._filePath(id);
    if (!existsSync(p)) throw new BoardError(t("issueDateiFehlt", { id, pfad: p }));
    const { meta, body, rest } = this._teile(kartenLesen(p));
    if (!erfuellt({ title: meta.title || "", body, status: meta.status || "backlog", labels: labelsAusFrontmatter(meta) })) return false;
    meta.status = to;
    kartenSchreiben(p, serializeFrontmatter(meta, body + rest));
    return true;
  }

  async commentIssue(id, text) {
    const p = this._filePath(id);
    if (!existsSync(p)) throw new BoardError(t("issueDateiFehlt", { id, pfad: p }));
    const raw = kartenLesen(p);
    const timestamp = new Date().toISOString().replace("T", " ").slice(0, 16);
    const comment = `\n\n---\n**Kommentar** (${timestamp})\n\n${text}`;
    kartenSchreiben(p, raw + comment);
    return null; // Die Kennung des Kommentars liefert nur der Toolbox-Tracker (Issue #2526).
  }

  /**
   * Die angehaengten `**Kommentar**`-Bloecke einer Karte (Issue #1021).
   *
   * Der lokale Tracker fuehrt Kommentare nicht getrennt, `commentIssue` haengt sie an
   * die Datei. Die ID ist darum die laufende Nummer des Blocks, ab 1 — sie aendert
   * sich nicht, weil kein Weg mehr einen Block entfernt: `updateIssue`, `moveIssue` und
   * `labelIssue` schreiben die Bloecke ueber `_teile` unveraendert zurueck, und
   * `updateIssue` weist einen Body mit eigenem Kopf ab (Issue #1888). Jeder Block
   * reicht bis zum naechsten Blockkopf oder zum Dateiende; `kopf` ist die Stelle, an
   * der sein Kopf beginnt.
   */
  _kommentarBloecke(raw) {
    const kopf = /\n\n---\n\*\*Kommentar\*\* \(([^)\n]*)\)\n\n/g;
    const koepfe = [...raw.matchAll(kopf)];
    return koepfe.map((m, i) => ({
      id: String(i + 1),
      kopf: m.index,
      createdAt: m[1],
      start: m.index + m[0].length,
      ende: i + 1 < koepfe.length ? koepfe[i + 1].index : raw.length,
    }));
  }

  /** Der Herkunftsnachweis fuer Startauftraege (Issue #3860), eine Funktion je Kommentar: Wer die Datei schreibt, darf auch das Projekt aendern; fremde Kommentare gibt es hier nicht. */
  async startauftragHerkunft() {
    return () => true;
  }

  async kommentareStreng(id) {
    const p = this._filePath(id);
    if (!existsSync(p)) throw new BoardError(t("issueDateiFehlt", { id, pfad: p }));
    const raw = kartenLesen(p);
    return this._kommentarBloecke(raw).map((b) => ({
      author: "", body: raw.slice(b.start, b.ende), createdAt: b.createdAt, id: b.id,
    }));
  }

  // Ersetzt den Text eines Blocks; Blockkopf, alles davor und alles danach bleiben
  // Byte fuer Byte. Traegt der neue Text eine `Bericht-Lauf:`-Zeile, muss der Block
  // dieselbe tragen — sonst waere es der Bericht eines anderen Laufs.
  async ersetzeKommentar(id, kommentarId, text) {
    const p = this._filePath(id);
    if (!existsSync(p)) throw new BoardError(t("issueDateiFehlt", { id, pfad: p }));
    const raw = kartenLesen(p);
    const block = this._kommentarBloecke(raw).find((b) => b.id === String(kommentarId));
    if (!block) throw new BoardError(t("kommentarFehlt", { kommentar: kommentarId, id }));
    const lauf = text.match(/^Bericht-Lauf:.*$/m)?.[0];
    if (lauf && !raw.slice(block.start, block.ende).split(/\r?\n/).includes(lauf)) {
      throw new BoardError(t("kommentarOhneLaufzeile", { kommentar: kommentarId, id, zeile: lauf }));
    }
    kartenSchreiben(p, raw.slice(0, block.start) + text + raw.slice(block.ende));
  }

  async updateIssue(id, { body }) {
    const p = this._filePath(id);
    if (!existsSync(p)) throw new BoardError(t("issueDateiFehlt", { id, pfad: p }));
    // Ein Kopf im neuen Body waere beim naechsten Lesen ein Kommentar. Gezaehlt wird
    // mit dem Zeichen davor und dem Anschluss danach: Ein Body, der auf `… (x)\n` endet,
    // wird mit dem naechsten Block zum vollstaendigen Kopf (Issue #1888).
    if (this._kommentarBloecke(`\n${body}\n\n`).length > 0) throw new BoardError(t("bodyMitKommentarkopf", { id }));
    const { meta, rest } = this._teile(kartenLesen(p));
    // Nur der Body wird ersetzt; Status, Titel und Labels gehoeren anderen Kommandos,
    // die Kommentarbloecke der Datei gehen Byte fuer Byte dahinter zurueck.
    kartenSchreiben(p, serializeFrontmatter(meta, body + rest));
  }

  // Nur das Feld `labels` wird angefasst — alle uebrigen Metadaten, der Body und die
  // Kommentarbloecke gehen unveraendert durch serializeFrontmatter zurueck. Bleibt kein Label uebrig,
  // verschwindet das Feld ganz: `labels: ` waere beim naechsten Lesen zwar ebenfalls
  // ein leeres Array, aber eine Zeile, die etwas zu behaupten scheint.
  async labelIssue(id, name, aktion) {
    const p = this._filePath(id);
    if (!existsSync(p)) throw new BoardError(t("issueDateiFehlt", { id, pfad: p }));
    const { meta, body, rest } = this._teile(kartenLesen(p));
    const vorhanden = labelsAusFrontmatter(meta);
    const ergaenzt = vorhanden.includes(name) ? vorhanden : [...vorhanden, name];
    const neu = aktion === "add" ? ergaenzt : vorhanden.filter((l) => l !== name);
    if (neu.length > 0) meta.labels = neu.join(", ");
    else delete meta.labels;
    kartenSchreiben(p, serializeFrontmatter(meta, body + rest));
  }
}

class LocalCodeHost {
  schutzUnterstuetzt() { return { ja: false, grund: t("schutzLocal") }; }

  async getRepoName() {
    // Frueher mit 2>/dev/null — die Umleitung gibt es unter cmd.exe nicht (#196);
    // gitRemoteUrl liefert stattdessen null, wenn kein Remote da ist.
    //
    // Liefert seit Issue #214 owner/repo statt nur repo: Alle drei Code-Hosts geben
    // dieselbe Form zurueck, sonst beantwortet dasselbe Kommando je nach Projekt etwas
    // anderes. Ohne Remote bleibt es beim Verzeichnisnamen — dokumentiertes Verhalten
    // des lokalen Modus.
    return normalizeRepoName(gitRemoteUrl()) || basename(resolve("."));
  }

  // Kein createPullRequest und kein mergePullRequest: codePr() und codeMergePr() brechen
  // schon an supportsPullRequests() ab und geben den Hinweis auf den lokalen git-Merge
  // aus. Eine Methode hier waere unerreichbar
  // (entfernt in Issue #188) — und ein zweiter, abweichender Wortlaut fuer denselben Fall.
  supportsPullRequests() { return false; }

  // `keine` liefert ausschliesslich dieser Host: Ein Projekt ohne CI darf nicht
  // releaseunfaehig werden, deshalb Exit 0 und kein Fehler.
  async getCiStatus() {
    return { status: "keine", adresse: null, jobs: [], laeufe: [] };
  }

  // Ohne Build-Dienst laeuft dort nichts, das abzubrechen waere (Issue #2511, Plan #2503 E6).
  async cancelRun() { return { abgebrochen: true }; }

  // Ebenso nichts, das neu zu starten waere (Issue #3064): kein Fehler, aber nicht angenommen.
  async rerunFailedJobs() { return { angenommen: false, grund: t("neustartOhneBuildDienst") }; }

  // Ebenso kein Job `entscheidung` (Issue #3064).
  async getEntscheidung() { return null; }

  // Ohne Build-Dienst gibt es kein Protokoll, also keine Verursacher.
  async getVerursacher() { return []; }

  // Ebenso keine Berichtszeilen (Issue #2994).
  async getGelaufen() { return []; }

  // Ebenso keine Messung der Codeanalyse (Issue #2767).
  async getCodeanalyseMessung() { return []; }

  // Ebenso keine Funde aus einem Build-Dienst (Issue #2094).
  async getFunde() { return []; }
}

// ============================================================
// Toolbox-Adapter (eigenes Kanban-Board als Issue-Tracker, #368)
// ============================================================

// Kit-Status <-> KanbanColumn (Backend). Simple Uppercase-Abbildung.
const TOOLBOX_STATUS_TO_COLUMN = {
  backlog:     "BACKLOG",
  ready:       "READY",
  in_progress: "IN_PROGRESS",
  in_review:   "IN_REVIEW",
  done:        "DONE",
};
const TOOLBOX_COLUMN_TO_STATUS = Object.fromEntries(
  Object.entries(TOOLBOX_STATUS_TO_COLUMN).map(([s, c]) => [c, s])
);

/**
 * Die rechnerweite Datei mit einem Zugang des Kits im Ordner des globalen Logins (Issue #3300, Plan
 * #3293 E8), in derselben Form wie `tokens.json`. Ihr Schluessel gehoert zu genau einem Projekt an der
 * Tafel; den Zugang je Projekt nennt `kitTokenDateiFuer` (Issue #3563). SYNC: KIT_TOKEN_DATEI in kit/board/doctor.mjs, der den
 * Adapter nur dynamisch laedt.
 */
export const KIT_TOKEN_DATEI = "kit-token.json";

/**
 * Loest das kanban-kit-Token pro App auf (#135). Reine Funktion: cfg, env und readFile werden
 * injiziert, damit die Precedence ohne Dateisystem testbar ist. Erste Fundstelle gewinnt:
 *   1. env.TBX_TOKEN (getrimmt)
 *   2. <TBX_CONFIG_DIR | ~/.config/toolbox-cli>/kit-token.<ordnername>-<kennung>.json .token — der
 *      Zugang des Kits fuer dieses Projekt (Issue #3563). Ist die Datei da, aber unlesbar, leer oder
 *      kaputt, bricht der Aufruf ab: Die naechste Quelle schriebe womoeglich an ein fremdes Board.
 *   3. cfg.toolbox.tokenFile — Datei lesen, Inhalt trimmen (Pfad relativ zum cwd). Der Pfad stammt
 *      immer aus der persoenlichen Datei: Steht er nur in der versionierten, traegt ihn die gemischte
 *      Config als cfg.toolbox.tokenFileGeteilt (`zugangNurPersoenlich`), und der Aufruf bricht hier ab,
 *      ohne ihn zu lesen und ohne 4 oder 5 zu nehmen (Issue #3582).
 *   4. <TBX_CONFIG_DIR | ~/.config/toolbox-cli>/kit-token.json .token — der rechnerweite Zugang des
 *      Kits, getrennt vom Login des Menschen (Issue #3300, Plan #3293 E8); leer oder kaputt zaehlt
 *      wie fehlend.
 *   5. <TBX_CONFIG_DIR | ~/.config/toolbox-cli>/tokens.json .token (globaler tbx-Login, #367)
 * Die Dateien aus 2 und 4 werden nur gelesen, wenn `vorhanden` sie meldet (Vorgabe existsSync).
 * `projektDatei(ordner)` liefert den Pfad aus 2; die Vorgabe rechnet ihn fuer das Projekt, dessen
 * Config gilt, im verknuepften Worktree fuer dessen Hauptkopie.
 * Den Zugang der App aus `KIT_APP_TOKEN` gibt es nicht mehr (Issue #3304, Plan #3293 E7): Sein
 * Wert ist fuer keinen Aufruf ein Zugang.
 * Fail-fast: ein Klartext-Token in der Config (cfg.toolbox.token) bricht immer ab —
 * Secrets gehoeren nicht ins eingecheckte Repo.
 *
 * `host` ist das Ziel der Anfrage. Jedes Token, gleich aus welcher Quelle, geht nur an den Host
 * aus der config.json des globalen tbx-Logins (Issue #2573, fuer alle Quellen Issue #2873): Sie
 * liegt ausserhalb des Projekts, `toolbox.host` dagegen kommt aus der Projektkonfiguration und
 * darf kein Token umlenken. Die Pruefung laeuft vor dem Lesen der Token-Datei, deren Pfad aus
 * derselben Projektkonfiguration stammt, und vor dem Lesen des Zugangs fuer dieses Projekt. Ohne `host` (nur die Frage, ob ein Token da ist)
 * entfaellt sie; jede Anfrage ans Board gibt ihn mit.
 */
export function resolveToolboxToken({
  cfg, env, readFile, host, vorhanden = existsSync, projektDatei = (ordner) => kitTokenDateiFuer(ordner, configWurzel()),
}) {
  if (cfg?.toolbox?.token) {
    throw new BoardError(t("klartextToken"));
  }
  const dir = env?.TBX_CONFIG_DIR || join(homedir(), ".config", "toolbox-cli");
  const gebunden = (quelle, token) => {
    if (host !== undefined) pruefeBestaetigtenHost(dir, readFile, host, quelle);
    return token;
  };

  const envToken = (env?.TBX_TOKEN || "").trim();
  if (envToken) return gebunden("quelleUmgebung", envToken);

  const eigene = projektDatei(dir);
  if (vorhanden(eigene)) {
    gebunden("quelleKitProjekt");
    const projektToken = gespeichertesToken(readFile, eigene);
    if (!projektToken) throw new BoardError(t("kitDateiKaputt", { datei: eigene }));
    return projektToken;
  }

  const tokenFile = cfg?.toolbox?.tokenFile;
  if (tokenFile) {
    gebunden("quelleDatei");
    let content;
    try {
      content = readFile(resolve(tokenFile));
    } catch (e) {
      throw new BoardError(t("tokenDateiUnlesbar", { datei: tokenFile, grund: e.message }));
    }
    const fileToken = (content || "").trim();
    if (!fileToken) throw new BoardError(t("tokenDateiLeer", { datei: tokenFile }));
    return fileToken;
  }
  const geteilt = cfg?.toolbox?.tokenFileGeteilt;
  if (geteilt) throw new BoardError(t("tokenDateiGeteilt", { datei: geteilt }));

  const kitToken = vorhanden(join(dir, KIT_TOKEN_DATEI)) ? gespeichertesToken(readFile, join(dir, KIT_TOKEN_DATEI)) : "";
  if (kitToken) return gebunden("quelleKit", kitToken);

  const storedToken = gespeichertesToken(readFile, join(dir, "tokens.json"));
  if (storedToken) return gebunden("quelleLogin", storedToken);

  throw new BoardError(t("keinToken"));
}

/**
 * Das Feld `token` einer Datei der Form von `tokens.json`, getrimmt; fehlt sie, ist sie kaputt oder
 * leer, ein leerer Text. Derselbe Leser fuer den Login des Menschen und jeden Zugang des Kits (Issue
 * #3300, #3563). Der Grund eines Fehlschlags bleibt weg: Der von JSON.parse zitiert den Inhalt.
 */
function gespeichertesToken(readFile, pfad) {
  try {
    const tokens = JSON.parse(readFile(pfad));
    return typeof tokens?.token === "string" ? tokens.token.trim() : "";
  } catch {
    return ""; // keine oder kaputte Datei — der Aufrufer nimmt die naechste Quelle oder bricht ab
  }
}

/**
 * Wirft, wenn `host` nicht der Host aus `<dir>/config.json` ist, dem einzigen Ursprung ausserhalb
 * des Projekts (Issue #2573, #2873). `quelle` ist der Textschluessel der Zugangsquelle. Stand,
 * Vergleich und Meldung kommen aus dem Baustein kit/board/tafel-bestaetigung.mjs (Issue #3446,
 * Plan #3442 E6, E10): Ziel ist `host`, die Adresse, an die die Anfrage ginge — als Projektadresse
 * eingesetzt, damit jede Anfrage geprueft wird, gleich woher `host` stammt.
 */
function pruefeBestaetigtenHost(dir, readFile, host, quelle) {
  const stand = tafelStand({
    cfg: { issueTracker: "toolbox", toolbox: { host } },
    env: { TBX_CONFIG_DIR: dir },
    readFile,
  });
  pruefeTafel(stand, t(quelle));
}

/**
 * Interpretiert die Response von POST /api/kanban/items (#141, Bug #140). Reine Funktion,
 * damit die drei Vertragsfaelle ohne Netz testbar sind:
 *   1. { number } vorhanden — alter Vertrag (Original-Toolbox, kanban-kit vor #373):
 *      die angelegte Board-Karte traegt sofort eine Anzeigenummer.
 *   2. nur { id } — neuer Pool-Vertrag (kanban-kit >= 1.5): der Create landet als board-lose
 *      Idee im Projekt-Ideen-Pool; die Board-Nummer entsteht erst beim menschlichen Einplanen.
 *   3. weder number noch id — harter Fehler mit Response-Auszug, nie stilles "undefined".
 */
export function interpretToolboxCreateResponse(created) {
  if (created?.number != null) return { id: String(created.number) };
  if (created?.id != null) return { id: null, ideaId: String(created.id), pending: true };
  throw new BoardError(t("createAntwortUnerwartet", { antwort: JSON.stringify(created) }));
}

/**
 * Modell-Selbstauskunft fuer Board-Requests (#193). Reine Funktion ueber der Umgebung:
 * Ist KIT_AGENT_MODEL gesetzt (der Runner setzt es auf den Wert von --model und
 * vererbt es ueber die Claude-Session bis in diesen Prozess), tragen die Requests den
 * Header X-Agent-Model. Ohne die Variable — also in jeder interaktiven Session — bleibt
 * er weg; keine Angabe ist ehrlicher als eine geratene.
 *
 * Ausdruecklich eine Selbstauskunft des Clients, kein Nachweis: Der Server kann Session
 * und Token verifizieren, das Modell nicht. Die Board-Seite kennzeichnet den Wert
 * entsprechend ("lt. Angabe").
 */
export function agentModelHeader(env = process.env) {
  const model = (env.KIT_AGENT_MODEL || "").trim();
  return model ? { "X-Agent-Model": model } : {};
}

/**
 * Laufkennung fuer Board-Requests (Issue #1194). Reine Funktion ueber der Umgebung wie
 * agentModelHeader: Ist KIT_NIGHT_RUN gesetzt (der Runner setzt es auf den `start`
 * seines Ergebnisstands, denselben Wert, den die Laufmeldung als `startedAt` sendet),
 * tragen die Requests den Header `X-Night-Run`. Daran ordnet das Board jede Aktivitaet
 * ihrem Lauf zu, auch wenn zwei Laeufe mit demselben Token gleichzeitig schreiben.
 * Ohne die Variable — in jeder interaktiven Session — bleibt er weg.
 */
export function nightRunHeader(env = process.env) {
  const lauf = (env.KIT_NIGHT_RUN || "").trim();
  return lauf ? { "X-Night-Run": lauf } : {};
}

/** Die Strenge im Header-Wert von V1 (Plan #2102). */
const STRENGE_HEADER = Object.freeze({ leicht: "light", normal: "normal", streng: "strict" });

/**
 * Die Strenge des Projekts fuer jede Board-Anfrage (Issue #2113, Plan #2102, V1, E1): Header
 * X-Kit-Strictness mit `light`, `normal` oder `strict`, abgeleitet ueber strengeVorgaben, damit
 * der Leitstand sie an jedem Projekt zeigt, auch ohne Runner. Ohne Schluessel `normal`.
 */
export function strictnessHeader(config) {
  return { "X-Kit-Strictness": STRENGE_HEADER[strengeVorgaben(normalisiereConfig(config ?? {}).config).strenge] };
}

/**
 * Ob das Projekt eine Pruefung vor Ready verlangt, fuer jede Board-Anfrage (Issue #2382): Header
 * X-Kit-Review-Before-Ready mit `true` oder `false`, dieselbe Auswertung wie das Gate im Runner,
 * damit der Leitstand das Glied Issue-Review richtig zeigt. Ohne Eintrag `false`.
 */
export function reviewBeforeReadyHeader(config) {
  return { "X-Kit-Review-Before-Ready": normalisiereConfig(config ?? {}).config.issueReview?.requiredBeforeReady ? "true" : "false" };
}

/** Die Kennung aus der Antwort auf einen angelegten Kommentar (`id`, sonst `comment.id`), als String oder null. */
function kommentarKennung(daten) {
  const id = daten?.id ?? daten?.comment?.id;
  return typeof id === "string" || typeof id === "number" ? String(id) : null;
}

/**
 * Prueft den Zugang, den ein Aufrufer als Argument hereinreicht (Issue #3977, Plan #3974 E19), und
 * liefert `{ host, token }` mit dem reinen Ursprung. Der Vergleich mit dem bestaetigten Host aus
 * `config.json` entfaellt hier, weil es die Datei beim Kunden nicht gibt; darum gilt nur ein
 * HTTPS-Ursprung. Die Meldungen nennen weder Adresse noch Token: In beiden kann ein Geheimnis stehen.
 */
function gepruefterZugang(config, zugang) {
  if (config?.toolbox?.token) throw new BoardError(t("klartextToken"));
  const { host, token } = zugang ?? {};
  const url = typeof host === "string" && URL.canParse(host) ? new URL(host) : null;
  if (url?.protocol !== "https:" || url.href !== `${url.origin}/`) throw new BoardError(t("zugangHost"));
  // Nur sichtbares ASCII: Einen anderen Wert zitierte `fetch` in seiner Fehlermeldung.
  if (typeof token !== "string" || !/^[\x21-\x7e]+$/.test(token)) throw new BoardError(t("zugangToken"));
  return Object.freeze({ host: url.origin, token });
}

/**
 * Die Felder, mit denen die Aufgabentafel eine Karte anlegt (`POST /api/kanban/items`); beim Anbieter sendet sie die
 * App (Issue #3979, Plan #3974 V15). Neu angelegte Issues gehen immer DIREKT ins Backlog und tragen sofort ihre
 * Board-Nummer (Issue #313). Den Ideen-Speicher gibt es nicht mehr, sein Schalter `toolbox.ideaStored` ist entfallen
 * und wirkt nicht (Issue #1726, Plan #1710 A11). Das Wire-Feld heisst `direct` (Issue #295); Backends ohne `direct`
 * ignorieren es und legen wie bisher an.
 */
export const toolboxAnlage = ({ title, body }) => ({ title, body: body || "", column: "BACKLOG", direct: true });

/**
 * Issue-Tracker gegen das eigene Toolbox-Kanban-Board. Zwei-Achsen-Modell (#368): der Code liegt
 * weiter auf GitHub (codeHost bleibt github), nur der Issue-Tracker ist das Board.
 *
 * Auth: Token per resolveToolboxToken() (TBX_TOKEN > Zugang des Kits fuer dieses Projekt >
 * toolbox.tokenFile > rechnerweite kit-token.json > globaler tbx-Login, #135, #3300, #3563); Host aus ~/.config/toolbox-cli/config.json (dieselbe Quelle wie das tbx-CLI, #367),
 * per config.toolbox.host ueberschreibbar; jedes Token geht nur an den Host dieser config.json
 * (#2573, #2873), und keiner Weiterleitung wird gefolgt (#2573). Alle Aufrufe tragen den Header X-Kanban-Token,
 * unbeaufsichtigt zusaetzlich X-Agent-Model als Selbstauskunft (siehe agentModelHeader) und
 * `X-Night-Run` als Laufkennung (siehe nightRunHeader).
 *
 * Mit dem dritten Argument `{ host, token }` (Issue #3977, Plan #3974 E4, E19) gilt der hereingereichte
 * Zugang, fuer die App des Kunden ohne Projekt auf dem Rechner: nur `GET` an einen HTTPS-Ursprung, genau
 * ein Versuch je Anfrage, nichts auf stderr, weder Umgebung noch Dateien gelesen und keiner der Header
 * `X-Kit-Strictness`, `X-Kit-Review-Before-Ready`, `X-Agent-Model` und `X-Night-Run` (V12: Sie ueberschrieben am
 * Leitstand die Einstellungen des Anbieters). Er kommt nie aus der Config. Nur `undefined` heisst „ohne
 * Argument“; jeder andere unbrauchbare Wert wirft, statt auf den Login dieses Rechners auszuweichen.
 *
 * number vs. DB-id: Der Workflow adressiert Issues ueber die Board-Anzeigenummer (#N). Move/Comment
 * brauchen die DB-id aus der Item-Response; sie wird intern per Board-Fetch aufgeloest.
 */
export class ToolboxIssueTracker {
  /** Der hereingereichte Zugang oder null; privat, damit keine Ausgabe des Trackers ihn zeigt. */
  #zugang = null;

  /**
   * `uhr` haelt alles, was die Wiederholschleife aus der Umwelt braucht (Issue #834):
   * Zeitquelle, Schlafen, Zufall und die Meldespur. Injizierbar, damit die Tests die
   * Schleife ohne echtes Warten durchlaufen — eine Schleife, die real bis zu zwei
   * Minuten braucht, waere sonst nur durch Warten belegbar und bliebe ungeprueft.
   */
  constructor(config, uhr = {}, zugang = undefined) {
    this._cfg = config;
    if (zugang !== undefined) {
      // Vor dem ersten Text: Sonst laese er die Sprache aus der Config im Arbeitsverzeichnis.
      spracheVorgeben(projektSprache(config));
      this.#zugang = gepruefterZugang(config, zugang);
    }
    // Nummer -> { id, title } je Instanz (Plan #1638, E2, E3): Interne ID und Titel
    // aendert das Kit innerhalb eines Aufrufs nie; alles andere wird frisch gelesen.
    this._zuordnung = new Map();
    this._jetzt = uhr.jetzt ?? Date.now;
    this._schlaf = uhr.schlaf ?? sleep;
    this._zufall = uhr.zufall ?? Math.random;
    this._melde = uhr.melde ?? ((zeile) => process.stderr.write(`${zeile}\n`));
  }

  _auth() {
    return { host: this._host(), token: this._token() };
  }

  _host() {
    if (this.#zugang) return this.#zugang.host;
    const dir = process.env.TBX_CONFIG_DIR || join(homedir(), ".config", "toolbox-cli");
    const stored = this._readJson(join(dir, "config.json"));
    const host = this._cfg.toolbox?.host || stored?.host;
    if (!host) {
      throw new BoardError(t("keinHost"));
    }
    return host;
  }

  _token() {
    if (this.#zugang) return this.#zugang.token;
    return resolveToolboxToken({
      cfg: this._cfg,
      env: process.env,
      readFile: (path) => readFileSync(path, "utf-8"),
      host: this._host(),
      // Je Instanz einmal gerechnet: Die Suche nach der Hauptkopie startet git, und jede Anfrage fragt hier.
      projektDatei: (ordner) => (this._projektDatei ??= kitTokenDateiFuer(ordner, configWurzel())),
    });
  }

  /**
   * Anmeldung, Spalten und Labels, rein lesend (Issue #1776, E5, E8, E16): Spalten aus den
   * Schluesseln von `GET /api/kanban/items`, Labels aus `GET /api/kanban/labels`, beide mit
   * hoechstens zwei Versuchen. Keine Route mit Board-ID, die kennt der Adapter nicht.
   */
  async einrichtung() {
    let host;
    try {
      host = this._host();
    } catch (e) {
      const offen = nichtPruefbar(e.message);
      return { adresse: null, erreichbar: offen, angemeldet: offen, spalten: offen, labels: offen, grund: e.message };
    }
    try {
      this._token();
    } catch (e) {
      return einrichtungOhneAnmeldung(host, e.message, nichtPruefbar(e.message));
    }
    const lies = async (pfad) => (await this._fetch(pfad, { hoechstensVersuche: 2 })).json();
    let spalten;
    try {
      const gruppen = await lies("/api/kanban/items");
      spalten = VALID_STATUSES.filter((s) => Object.hasOwn(gruppen, TOOLBOX_STATUS_TO_COLUMN[s]));
    } catch (e) {
      const mangel = this._einrichtungsMangel(host, e);
      if (mangel) return mangel;
      spalten = nichtPruefbar(e.message);
    }
    let labels;
    try {
      labels = labelNamesFrom(await lies("/api/kanban/labels"));
    } catch (e) {
      const mangel = this._einrichtungsMangel(host, e);
      if (mangel) return mangel;
      // Rueckfall aus E16: Ein kanban-kit ohne die Route antwortet mit 404.
      labels = nichtPruefbar(e.status === 404 ? t("labelsRouteFehlt") : e.message);
    }
    return { adresse: host, erreichbar: true, angemeldet: true, spalten, labels };
  }

  /** Die Fehlerart eines Wurfs aus `_fetch` (E8): 401 und 403 Anmeldung, 5xx und Netzfehler unerreichbar. */
  _einrichtungsMangel(host, e) {
    if (e.status === 401 || e.status === 403) return einrichtungOhneAnmeldung(host, e.message);
    if (e.netz || e.status >= 500) return einrichtungUnerreichbar(host, e.message);
    return null;
  }

  _readJson(path) {
    if (!existsSync(path)) return null;
    try { return JSON.parse(readFileSync(path, "utf-8")); } catch { return null; }
  }

  /** Was das Kit je Anfrage ueber Modell, Lauf und Einstellungen meldet; mit hereingereichtem Zugang nichts (V12). */
  _meldeHeader() {
    if (this.#zugang) return {};
    return { ...agentModelHeader(), ...nightRunHeader(), ...strictnessHeader(this._cfg), ...reviewBeforeReadyHeader(this._cfg) };
  }

  /**
   * Die Optionen einer Anfrage samt `budget` in Millisekunden. Mit hereingereichtem Zugang (Issue #3977)
   * wirft jede Methode ausser `GET`, und es bleibt bei einem Versuch, auch gegen die Angabe des Aufrufers.
   */
  _grenzen(path, options) {
    if (!this.#zugang) return { ...options, budget: toolboxBudgetMs() };
    const methode = (options.method || "GET").toUpperCase();
    if (methode !== "GET") throw new BoardError(t("zugangNurLesen", { methode, pfad: path }));
    return { ...options, hoechstensVersuche: 1, budget: 0 };
  }

  /**
   * Der eine Weg ans Board — mit Zeitgrenze, Wiederholung und Idempotenz-Schluessel
   * (Issue #834). Die Regeln stehen ueber den reinen Funktionen darueber
   * (darfWiederholen, rueckmeldungFuer, wartezeitMs); hier steht nur ihre Reihenfolge.
   *
   * `options.idempotencyKey` traegt den Schluessel fuer die beiden Endpunkte, die ihn
   * serverseitig auswerten. Er entsteht je Auftrag und bleibt ueber ALLE Versuche
   * gleich — sonst waere jede Wiederholung ein neuer Auftrag, und genau das soll der
   * Schluessel verhindern.
   *
   * `options.hoechstensVersuche` begrenzt die Zahl der Versuche zusaetzlich zum Budget
   * (Issue #1681); ohne die Option wird bis zum Budget wiederholt.
   *
   * Mit hereingereichtem Zugang (Issue #3977) geht nur `GET` hinaus, ohne Budget und mit genau
   * einem Versuch: Die App zeigt sofort, dass der Leitstand nicht erreichbar ist.
   */
  async _fetch(path, options = {}) {
    const { host, token } = this._auth();
    const { idempotencyKey, hoechstensVersuche, budget, ...rest } = this._grenzen(path, options);
    const method = (rest.method || "GET").toUpperCase();
    const headers = { ...rest.headers, "X-Kanban-Token": token, ...this._meldeHeader() };
    if (idempotencyKey) headers["Idempotency-Key"] = idempotencyKey;
    const frist = this._jetzt() + budget;
    const versuchMs = toolboxVersuchMs(budget);

    for (let versuch = 1; ; versuch++) {
      let res = null;
      let wurf = null;
      try {
        // Keiner Weiterleitung folgen (Issue #2573): Sie truege X-Kanban-Token an ein anderes Ziel.
        res = await fetch(`${host}${path}`, { ...rest, headers, redirect: "manual", signal: AbortSignal.timeout(versuchMs) });  // eslint-disable-line no-await-in-loop -- NOSONAR S9382: ein Versuch wartet per Definition auf den vorigen
      } catch (e) {
        wurf = e;
      }
      if (res?.ok) return res;
      // Die 401-Sonderbehandlung steht vor allem anderen und wird nie wiederholt:
      // Ein widerrufener Token wird durch Warten nicht gueltig, und die Meldung
      // nennt den einzigen Ausweg.
      if (res?.status === 401) {
        const abgewiesen = new BoardError(t("tokenUngueltig"));
        abgewiesen.status = 401;
        throw abgewiesen;
      }

      const status = res?.status ?? null;
      const netz = wurf ? netzfehlerArt(wurf) : null;
      const { grund, typ, retryAfter } = await this._fehlerlage(res, wurf);  // eslint-disable-line no-await-in-loop -- NOSONAR S9382: ein Versuch wartet per Definition auf den vorigen
      const warte = wartezeitMs(versuch, retryAfter, this._zufall);
      const nochmal = darfWiederholen({ method, status, typ, hatSchluessel: Boolean(idempotencyKey), netz })
        && this._jetzt() + warte <= frist
        && (hoechstensVersuche === undefined || versuch < hoechstensVersuche);
      if (!nochmal) throw this._fehler({ status, netz, wurf, grund, retryAfter, method, path, idempotencyKey, host });

      // Eine Zeile je Wiederholung, nicht je Aufruf: Wer einem automatischen Lauf zusieht,
      // soll Warten von Haengen unterscheiden koennen. Eine Zeile auch im
      // Erfolgsfall ertraenkte genau dieses Signal.
      this._melde(t("wiederholZeile", { methode: method, pfad: path, versuch, grund, warte, frist: Math.round(budget / 1000) }));
      await this._schlaf(warte);  // eslint-disable-line no-await-in-loop -- NOSONAR S9382: ein Versuch wartet per Definition auf den vorigen
    }
  }

  /** Namensaufloesung oder Verbindung scheiterte hinter einem Proxy: die Abhilfe nennen (Issue #998). */
  _proxyZusatz(netz) {
    if (this.#zugang || netz === "zeitablauf" || !netz || !proxyGesetzt(process.env)) return "";
    return `\n${proxyHinweis()}`;
  }

  /**
   * Der Fehler am Ende der Schleife — mit Rueckmeldung und, wo noetig, dem Weg zurueck.
   * `status` traegt den HTTP-Status der letzten Antwort, ohne Antwort `null` (Issue #1248,
   * Plan #1243, E13): Ein Aufrufer erkennt eine Abweisung daran, nicht am Meldungstext.
   * `retryAfter` traegt die Sekunden aus `Retry-After`, sonst `null`: Die Aufnahme einer
   * Fundliste wartet eine Drosselung ab, die laenger dauert als das Budget (Issue #3635).
   */
  _fehler({ status, netz, wurf, grund, retryAfter = null, method, path, idempotencyKey, host }) {
    const rueckmeldung = rueckmeldungFuer({ status, netz, method });
    const basis = wurf
      ? t("apiNichtErreichbar", { host, grund: wurf.message }) + this._proxyZusatz(netz)
      : t("apiFehler", { grund });
    const text = rueckmeldung === RUECKMELDUNG.AUSGANG_UNKLAR
      ? `${basis}\n${this._unklarHinweis(method, path, idempotencyKey)}`
      : basis;
    const fehler = new BoardError(text, rueckmeldung);
    fehler.status = status;
    fehler.retryAfter = retryAfter;
    // Ohne Status die Art des Netzfehlers aus netzfehlerArt (Issue #1776, E8), sonst null.
    fehler.netz = netz;
    return fehler;
  }

  /**
   * Liest die Lage eines fehlgeschlagenen Versuchs aus: Klartext-Grund, Problem-`type`
   * und `Retry-After`. Der Rumpf wird genau einmal gelesen — ein zweiter Zugriff auf
   * denselben Stream liefert nichts mehr.
   *
   * Der Status bleibt im Grund stehen, auch wenn der Server eine eigene Meldung
   * schickt (Issue #460): Fuer den Aufrufer ist der Unterschied zwischen 404 und 500
   * die Diagnose — "Route gibt es nicht" gegen "Route ist kaputt".
   */
  async _fehlerlage(res, wurf) {
    if (!res) return { grund: t("netzfehler", { name: wurf.name, meldung: wurf.message }), typ: null, retryAfter: null };
    let grund = `HTTP ${res.status}`;
    let typ = null;
    try {
      const body = await res.json();
      if (body?.message) grund = `${grund}: ${body.message}`;
      if (typeof body?.type === "string") typ = body.type;
    } catch { /* kein JSON-Body */ }
    const roh = res.headers?.get?.("retry-after");
    const sek = roh === null || roh === undefined || roh === "" ? null : Number(roh);
    return { grund, typ, retryAfter: Number.isFinite(sek) ? sek : null };
  }

  /** Der Zusatz zur Meldung "Ausgang unklar": was passiert sein kann und wie es weitergeht. */
  _unklarHinweis(method, path, schluessel) {
    const kopf = t("unklarKopf", { methode: method, pfad: path });
    if (!schluessel) return `${kopf} ${t("unklarOhneSchluessel")}`;
    return `${kopf} ${t("unklarMitSchluessel", { schluessel })}\n  ${wiederholKommando(schluessel)}`;
  }

  _toColumn(status) {
    const column = TOOLBOX_STATUS_TO_COLUMN[status];
    if (!column) throw new BoardError(t("statusUngueltig", { status, gueltig: VALID_STATUSES.join(", ") }));
    return column;
  }

  _toStatus(column) {
    return TOOLBOX_COLUMN_TO_STATUS[column] || null;
  }

  /** Liest das gruppierte Board und liefert eine flache Liste inkl. abgeleitetem Status. */
  async _boardItems() {
    const res = await this._fetch("/api/kanban/items");
    const grouped = await res.json();
    return Object.values(grouped)
      .flat()
      .map((item) => ({ ...item, status: this._toStatus(item.column) }));
  }

  _findByNumber(items, number) {
    return items.find((i) => i.number === number) || null;
  }

  /**
   * Eine Karte per Einzelabruf statt ueber die ganze Kartenliste (Issue #1650, Plan #1638,
   * E1). 404 und eine archivierte Karte melden `issueFehlt` wie eine Nummer, die in der
   * Liste fehlt (E5, E6) und nehmen den Eintrag der Zuordnung mit (Issue #1668); jeder
   * andere Fehler aus `_fetch` geht unveraendert durch. Die Kommentare kommen aus derselben
   * Antwort (E7).
   */
  async _karte(n) {
    const num = Number(n);
    const fehlt = () => {
      this._zuordnung.delete(num);
      // `karteFehlt` trennt die geloeschte Karte von einer Tafel, die nicht antwortet (Issue #3596).
      return Object.assign(new BoardError(t("issueFehlt", { id: num })), { karteFehlt: true });
    };
    let res;
    try {
      res = await this._fetch(`/api/kanban/items/by-number/${num}`);
    } catch (e) {
      if (e instanceof BoardError && e.status === 404) throw fehlt();
      throw e;
    }
    const detail = await res.json();
    if (detail.archived) throw fehlt();
    const item = { ...detail.item, status: this._toStatus(detail.item.column) };
    this._zuordnung.set(num, { id: item.id, title: item.title });
    // Die Kommentare gehen roh in normalizeComments, samt `vonKi` (Issue #3513, Plan #3510 A9, V2).
    return { item, comments: normalizeComments(detail.comments ?? []), createdAt: zeitpunkt(item.createdAt) ?? zeitpunkt(detail.createdAt) };
  }

  /** Interne ID und Titel: aus der Zuordnung, sonst per `_karte` (E2). Ein Eintrag gilt als nicht archiviert (E5). */
  async _kartenRef(n) {
    const num = Number(n);
    return this._zuordnung.get(num) ?? (await this._karte(num)).item;
  }

  async createIssue({ title, body, derivedFrom, idempotencyKey }) {
    const { host } = this._auth();
    const payload = toolboxAnlage({ title, body });
    // Die Herkunft geht nur beim Anlegen mit (Issue #356). Ein Nachtragen gibt es
    // nicht: Eine board-lose Pool-Idee ist fuer den Adapter unerreichbar, und der
    // idempotente Wiederholungs-Ingest verwirft ein spaeter mitgeschicktes Feld.
    //
    // Instanzen, die `derivedFrom` nicht kennen, ignorieren den Schluessel still —
    // die Karte entsteht, die Herkunft fehlt, nichts weist darauf hin. Anders als
    // bei `direct` daneben gibt es hier bewusst KEINEN Waechter: Er braeuchte ein
    // Echo in der Antwort, und genau die Pool-Idee liefert keines. Eine Absicherung,
    // die im wichtigsten Fall nicht greift, waere schlechter als die benannte
    // Luecke — sie steht in docs/dokumentation.md.
    if (derivedFrom !== undefined) payload.derivedFrom = derivedFrom;
    // Einer der beiden Endpunkte, die den Idempotenz-Schluessel auswerten (Issue #834).
    // Ohne Vorgabe von aussen entsteht er hier, einmal je Auftrag: Alle Versuche
    // desselben _fetch tragen ihn, eine spaetere Wiederholung von Hand bekommt ihn
    // ueber `--idempotency-key` aus der Fehlermeldung.
    const res = await this._fetch("/api/kanban/items", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      idempotencyKey: idempotencyKey || randomUUID(),
    });
    const created = await res.json();
    const result = interpretToolboxCreateResponse(created);
    // interpretToolboxCreateResponse wertet nur die Antwort aus und kennt den
    // gesendeten Modus nicht — deshalb sitzt die Pruefung hier. Ohne sie meldete ein
    // direkt angefordertes Anlegen, das nur eine ideaId zurueckbringt, faelschlich
    // eine Idee ohne Nummer: Der Aufruf saehe erfolgreich aus, die Karte haette
    // keine Nummer, und niemand bemerkt es.
    if (result.pending) {
      throw new BoardError(t("direktOhneNummer"));
    }
    return { ...result, url: `${host}/kanban` };
  }

  async getIssue(number) {
    const { item, comments } = await this._karte(number);
    const type = item.type || "task";
    return {
      id: String(item.number),
      title: item.title,
      body: item.body,
      // Ein Vorhaben hat keinen Status: `CardService.move` laesst es gar nicht auf
      // dem Board positionieren, die Compat-API liefert BACKLOG nur als Fallback.
      // `null` heisst "hat keinen" — das ist die Wahrheit (Issue #377).
      status: type === "epic" ? null : item.status,
      labels: labelNamesFrom(item.labels),
      type,
      comments,
      // Das obere `createdAt` der Detailantwort bleibt ungelesen (Plan #1638, E8).
      // Der Feldname der Karten-API ist nicht gegen die Live-Instanz belegt (#457,
      // manueller Pruefpunkt). Darum drei Kandidaten statt eines geratenen Namens:
      // createdAt fuehrt der Kommentar-Endpunkt derselben API bereits, created_at
      // ist die REST-uebliche Form, created die knappe. Liefert die Instanz keins
      // davon, fehlt `created` — #450/#451 muessen damit rechnen.
      ...createdFrom(item.createdAt, item.created_at, item.created),
    };
  }

  /**
   * Aktivitaetsverlauf einer Karte (Issue #460).
   *
   * Die Route ist `/api/kanban/items/{id}/activity` (Issue #670) und adressiert die
   * **interne** ID — dieselbe Falle wie bei move, comments und labels (Befund vom
   * 2026-08-29). Daher `_kartenRef`. Sie gibt es seit kanban-kit v1.43.0: Dort
   * bleibt ein board-gebundenes Token auf `/api/kanban/**` beschraenkt (kanban-kit
   * #877), und der Verlauf ist innerhalb dieser Grenze lesbar (#876). Die fruehere
   * Karten-Route ausserhalb der Grenze beantwortet ein solches Token mit 403.
   *
   * **Ein Fehler wird nicht geschluckt**; eine leere Liste waere hier falsch. Der Verlauf ist die Quelle des Anlagedatums — eine
   * leere Liste hiesse „Karte ohne Geschichte" und liesse das Gate ein altes Paket fuer
   * neu halten. Der Aufrufer soll den Fehler sehen, samt HTTP-Status.
   */
  async listActivity(number) {
    const item = await this._kartenRef(number);
    const res = await this._fetch(`/api/kanban/items/${item.id}/activity`);
    return await res.json();
  }

  /**
   * Die Anhaenge einer Karte (Issue #1681): `GET /api/kanban/items/{id}/attachments` mit der
   * internen ID, ein nacktes Array je `{ id, cardId, filename, contentType, size, createdAt }`.
   * Rein lesend; bei einer Drosselung genau ein zweiter Versuch.
   */
  async listAttachments(number) {
    const item = await this._kartenRef(number);
    const res = await this._fetch(`/api/kanban/items/${item.id}/attachments`, { hoechstensVersuche: 2 });
    return await res.json();
  }

  /** Der Inhalt eines Anhangs als Bytes (Issue #1681); ein fehlender Anhang ergibt 404. */
  async downloadAttachment(number, attachmentId) {
    const item = await this._kartenRef(number);
    const res = await this._fetch(`/api/kanban/items/${item.id}/attachments/${encodeURIComponent(attachmentId)}`, { hoechstensVersuche: 2 });
    return Buffer.from(await res.arrayBuffer());
  }

  /**
   * Die Grenzen der Tafel fuer Anhaenge (Issue #4139, Plan #4134 V4): `{ maxBytes, maxAnzahl }`, `null` bei
   * 404, dann kennt die Tafel kein Hochladen mit Token. Jede andere Stoerung und jede unlesbare Antwort wirft:
   * Sie ist keine Auskunft. Die anderen Tracker kennen keine Grenzen und tragen diese Methode nicht.
   */
  async anhangGrenzen() {
    const pfad = "/api/kanban/attachments/limits";
    let res;
    try {
      res = await this._fetch(pfad, { hoechstensVersuche: 2 });
    } catch (e) {
      if (e instanceof BoardError && e.status === 404) return null;
      throw e;
    }
    const antwort = await res.json().catch(() => null);
    const grenzen = { maxBytes: antwort?.maxBytes, maxAnzahl: antwort?.maxPerCard };
    if (!Object.values(grenzen).every((wert) => Number.isSafeInteger(wert) && wert > 0)) {
      throw new BoardError(t("anhangGrenzenUnerwartet", { pfad }));
    }
    return grenzen;
  }

  /**
   * Sammelform des Verlaufs (Issue #786).
   *
   * Der Grund fuer diese Methode steht in EINER Zeile: `_boardItems()` laeuft genau
   * einmal. Die Einzelform holt die vollstaendige Kartenliste bei jedem Aufruf mit;
   * die Ruecklaeuferquote fragt Dutzende Karten ab und haette sie sonst Dutzende Male
   * geholt — gegen eine API, die drosselt.
   *
   * Eine nicht auffindbare Nummer wird zum Eintrag mit Fehlergrund. Ein TRANSPORTFEHLER
   * dagegen — 403, 404 auf die Verlaufs-Route, Netz weg — reisst den Aufruf rot ab, wie
   * in der Einzelform: Er betrifft nicht eine Karte, sondern den Zugang. Still
   * weitergezaehlt ergaebe er eine Quote, die nach Null aussieht und in Wahrheit nichts
   * gemessen hat.
   *
   * Die Verlaeufe kommen gleichzeitig, hoechstens VERLAUF_GLEICHZEITIG auf einmal
   * (Issue #1095): Nacheinander addierten sich Dutzende Wartezeiten, alle auf einmal
   * liefen in die Drosselung.
   */
  async listActivityMany(numbers) {
    const items = await this._boardItems();
    const eintraege = await hoechstensGleichzeitig(VERLAUF_GLEICHZEITIG, numbers, async (number) => {
      const item = this._findByNumber(items, Number(number));
      if (!item) return { fehler: t("issueFehlt", { id: number }) };
      const res = await this._fetch(`/api/kanban/items/${item.id}/activity`);
      return await res.json();
    });
    const ergebnis = {};
    numbers.forEach((number, i) => { ergebnis[number] = eintraege[i]; });
    return ergebnis;
  }

  // Ohne eigene Status-Validierung: issueList() im Dispatch prueft den Wert gegen
  // VALID_STATUSES, bevor irgendein Tracker ihn sieht — die Pruefung hier war
  // unerreichbar (entfernt in Issue #188) und als einzige der vier Tracker doppelt.
  async listIssues(status) {
    const items = await this._boardItems();
    const filtered = items
      // Epics nehmen nicht am Spalten-Workflow teil: bei Status-Filter ausschliessen.
      // Vorhaben sind nie Arbeitspakete — der Ausschluss gilt unabhaengig vom Filter
      // (Issue #377). Die frueher fuehrende Bedingung `!status ||` schaltete ihn ab,
      // sobald ungefiltert gelistet wurde. Sie ersatzlos zu streichen waere falsch:
      // ohne Filter ist `status` undefined, und `i.status === undefined` trifft auf
      // keine echte Karte zu — die Liste kaeme leer zurueck.
      .filter((i) => i.type !== "epic" && (!status || i.status === status));
    // Mit Status-Filter liegen alle Items in derselben Spalte: die API-Reihenfolge
    // (positionInColumn) ist die Board-/Listen-Reihenfolge und bleibt erhalten (#128);
    // ungefiltert bleibt die stabile numerische Sortierung.
    if (!status) filtered.sort((a, b) => a.number - b.number);
    // Die Karten-API liefert Labels — gegen die Live-Instanz belegt am 2026-08-12
    // (Issue #312). Eine aeltere Antwort ohne das Feld bleibt bei [], deshalb der
    // Normalisierer statt eines direkten Zugriffs. Der Schreibpfad steht seit
    // Issue #375 daneben (siehe labelIssue) — dieser Adapter kann Labels lesen
    // und schreiben.
    // `type` wird durchgereicht wie beim lokalen Tracker, samt dessen Default: ein
    // Item ohne das Feld liefert "task" statt undefined, das JSON.stringify auslassen
    // wuerde (Issue #377).
    return filtered.map(listenKarte);
  }

  /**
   * Die Karten im Backlog mit Kommentaren, Anlagezeit und der Art des Zugangs in einem Abruf
   * (Issue #3590, Plan #3581, E3, V1): `GET /api/kanban/dialog-items`. Nur ein 404 heisst, dass die
   * Tafel ihn noch nicht kennt; dann folgen die Einzelabrufe. Jeder andere Fehler wirft.
   *
   * Rueckgabe `{ zugang, karten, kommentare }`: `zugang` wie `zugangArt()`, `karten` wie
   * `listIssues()` (nach Nummer, ohne Vorhaben) mit `createdAt` als Zeitpunkt der Tafel oder
   * `null`, `kommentare` je Karten-ID wie `kommentareStreng()`.
   */
  async dialogKarten() {
    const pfad = "/api/kanban/dialog-items";
    let res;
    try {
      res = await this._fetch(pfad);
    } catch (e) {
      if (e instanceof BoardError && e.status === 404) return this._dialogKartenEinzeln();
      throw e;
    }
    const antwort = await res.json().catch(() => null);
    // Eine unlesbare Antwort ist keine leere Tafel: Der Aufrufer hielte sonst nichts fuer faellig.
    if (!Array.isArray(antwort?.items)) throw new BoardError(t("dialogAntwortUnerwartet", { pfad }));
    const items = antwort.items
      .map((item) => ({ ...item, status: this._toStatus(item.column) }))
      .filter((i) => i.type !== "epic" && i.status === "backlog")
      .sort((a, b) => a.number - b.number);
    // `access` ist nach V1 die Art als Text; ein Objekt `{ kind }` bleibt lesbar (Issue #3677).
    const { access } = antwort;
    return {
      zugang: bekannteZugangArt(typeof access === "string" ? { kind: access } : access),
      karten: items.map((i) => ({ ...listenKarte(i), createdAt: zeitpunkt(i.createdAt) })),
      kommentare: new Map(items.map((i) => [String(i.number), normalizeComments(i.comments ?? [])])),
    };
  }

  /** Dasselbe Ergebnis ueber Liste, Einzelabrufe und Zugang, fuer eine Tafel ohne den Sammelabruf. */
  async _dialogKartenEinzeln() {
    const zugang = await this.zugangArt();
    const liste = (await this.listIssues()).filter((k) => k.status === "backlog");
    const einzeln = await hoechstensGleichzeitig(VERLAUF_GLEICHZEITIG, liste, async ({ id }) => {
      const { comments, createdAt } = await this._karte(id);
      return { comments, createdAt: createdAt ?? await this._anlageAusVerlauf(id) };
    });
    return {
      zugang,
      karten: liste.map((karte, i) => ({ ...karte, createdAt: einzeln[i].createdAt })),
      kommentare: new Map(liste.map((karte, i) => [karte.id, einzeln[i].comments])),
    };
  }

  /** Die Anlagezeit aus dem Verlauf, wenn weder Karte noch Detailantwort sie tragen; sonst `null`. */
  async _anlageAusVerlauf(id) {
    const verlauf = await this.listActivity(id);
    return zeitpunkt(Array.isArray(verlauf) ? verlauf.find((e) => e?.type === "CREATED")?.createdAt : null);
  }

  async listEpics() {
    const res = await this._fetch("/api/kanban/epics");
    const epics = await res.json();
    return (Array.isArray(epics) ? epics : []).map((e) => ({
      id: String(e.number ?? e.id),
      title: e.title,
      shortcode: e.shortcode || "",
      progress: e.progress || { total: 0, done: 0 },
    }));
  }

  async moveIssue(number, to) {
    const column = this._toColumn(to);
    // Immer frisch: Spalte und Position stehen nie in der Zuordnung (E2).
    const { item } = await this._karte(number);
    // Gleiche Spalte: aktuelle Position halten. Sonst der groesste Java-`int`, den
    // kanban-kit ans Ende der Zielspalte klemmt (E4) — ohne Kartenliste fuer die Laenge.
    const targetPosition = item.column === column ? item.position : 2147483647;
    await this._fetch(`/api/kanban/items/${item.id}/move`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ column, position: targetPosition }),
    });
  }

  async commentIssue(number, text, idempotencyKey) {
    const item = await this._kartenRef(number);
    // Der zweite Endpunkt mit Idempotenz-Schluessel (Issue #834) — und der, bei dem
    // eine Doppelung am meisten weh tut: ein zweimal angelegter Abschlussbericht.
    const res = await this._fetch(`/api/kanban/items/${item.id}/comments`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ body: text }),
      idempotencyKey: idempotencyKey || randomUUID(),
    });
    // Die Kennung des angelegten Kommentars (Issue #2526, Plan #2521 E3): `issue dialog post`
    // meldet sie, damit zwei Rueckfragen kurz nacheinander zu unterscheiden sind. Eine Antwort
    // ohne lesbare Kennung ist kein Fehler, der Kommentar steht ja.
    return kommentarKennung(await res.json().catch(() => null));
  }

  // Strenges Lesen fuer `issue report` (Issue #1021): Ein Fehler wirft — ein leer
  // gelesener Stand liesse `melden` einen zweiten Bericht anlegen. Immer frisch ueber
  // `_karte`, weil sich die Kommentare im selben Aufruf aendern (Plan #1638, E7).
  async kommentareStreng(number) {
    return (await this._karte(number)).comments;
  }

  // Die Route ist juenger als der Lesepfad. Eine Instanz ohne sie antwortet mit
  // 404/405; die Meldung nennt dann die Route, damit klar ist, dass die Instanz und
  // nicht der Kommentar fehlt.
  async ersetzeKommentar(number, kommentarId, text) {
    const item = await this._kartenRef(number);
    const pfad = `/api/kanban/items/${item.id}/comments/${kommentarId}`;
    try {
      await this._fetch(pfad, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body: text }),
      });
    } catch (e) {
      const status = e.message.match(/HTTP (40[45])\b/)?.[1];
      if (!status) throw e;
      throw new BoardError(t("routeUnbekannt", { pfad, status }));
    }
  }

  // `title` benennt die Karte um (Issue #3958); ohne ihn bleibt ihr Titel.
  async updateIssue(number, { title, body }) {
    // Frisch gelesen, nicht aus der Zuordnung: Deren Titel kann seit dem ersten Zugriff
    // veraltet sein, und das PUT schriebe ihn zurueck (Issue #1668).
    const { item } = await this._karte(number);
    await this._fetch(`/api/kanban/items/${item.id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      // Der Titel wird mitgeschickt, auch wenn er sich nicht aendert: Behandelt das
      // Backend das PUT als Vollersatz, ginge er sonst verloren.
      body: JSON.stringify({ title: title ?? item.title, body }),
    });
  }

  // Diese Stelle hat lange geworfen, mit Verweis auf mannewolff/kanban-kit#457: die
  // API biete kein atomares Setzen per Name, und eine listenersetzende Route waere
  // unbrauchbar. Seit kanban-kit#574 stimmt beides nicht mehr — POST ergaenzt genau
  // ein Label, DELETE entfernt genau eines, die uebrige Liste bleibt unangetastet
  // (Issue #375).
  //
  // Zwei Eigenheiten der Routen zaehlen hier:
  //  - Adressiert wird die INTERNE Karten-ID, nicht die Kartennummer — wie bei
  //    /move und /comments. Daher der Umweg ueber _kartenRef — ausserhalb von
  //    `uebersetze`, damit eine fehlende Karte nicht als fehlendes Label gilt.
  //  - Beim Entfernen steht der Name im QUERY, nicht im Pfad. Der Server trimmt ihn
  //    nur und lehnt allein Leerstrings ab; jedes andere Zeichen ist gueltig, auch
  //    `/`. Ein Pfadsegment truege das nicht, weil Tomcat kodierte Slashes per
  //    Default ablehnt — deshalb encodeURIComponent statt Interpolation.
  async labelIssue(number, name, aktion) {
    const ausZuordnung = this._zuordnung.has(Number(number));
    const item = await this._kartenRef(number);
    // Der Server antwortet mit 404, wenn das Board keine Definition dieses Namens
    // fuehrt (LabelNotFoundException) — absichtlich hart, damit ein Tippfehler im
    // automatischen Lauf keinen Label-Muell erzeugt. Roh durchgereicht ist dieser 404 aber
    // nicht zu deuten: Er nennt weder den Namen noch den Ausweg (Issue #384).
    const uebersetze = async (fn) => {
      try {
        return await fn();
      } catch (e) {
        if (e instanceof BoardError && /HTTP 404|nicht gefunden/i.test(e.message)) {
          throw new LabelFehltError(t("labelNichtDefiniert", { name, route: "POST /api/boards/{boardId}/labels" }));
        }
        throw e;
      }
    };
    const aufruf = aktion === "add"
      ? () => this._fetch(`/api/kanban/items/${item.id}/labels`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      })
      : () => this._fetch(`/api/kanban/items/${item.id}/labels?name=${encodeURIComponent(name)}`, {
        method: "DELETE",
      });
    try {
      await uebersetze(aufruf);
    } catch (e) {
      // Ein Eintrag der Zuordnung ist ungeprueft: Fehlt die Karte inzwischen, antwortet
      // die Label-Route ebenfalls 404. `_karte` klaert das und wirft dann `issueFehlt`
      // (Issue #1668); nur der Fehlerfall kostet den zweiten Aufruf.
      if (e instanceof LabelFehltError && ausZuordnung) await this._karte(number);
      throw e;
    }
  }

  // Die drei lesenden Archiv-Aufrufe fuer `issue vorgeschichte` (Issue #1538, Plan #1534).
  // Sie erreichen auch archivierte Karten des gebundenen Boards (kanban-kit, Anforderung
  // 1571). Ein Fehlschlag wirft wie jeder andere Aufruf; erst das Kommando bildet ihn auf
  // `archiv-nicht-erreichbar` ab, damit die Regel „Ende beim ersten Fehlschlag“ an einer
  // Stelle sitzt.

  /**
   * Suche ueber Titel, Text und Kommentare, archivierte Karten eingeschlossen. Ohne
   * `kind`-Parameter (E8): Was ein Fachplan ist, entscheidet das Kommando. Gelesen wird
   * ueber `nextCursor` in Teilen, bis keiner mehr kommt oder `limit` Treffer da sind;
   * `mehr` sagt, ob hinter dem Schnitt noch Treffer lagen.
   */
  async sucheFachplaene(begriff, { limit }) {
    const treffer = [];
    let cursor = null;
    for (;;) {
      const query = new URLSearchParams({ q: begriff });
      if (cursor) query.set("cursor", cursor);
      const res = await this._fetch(`/api/kanban/search?${query}`);  // eslint-disable-line no-await-in-loop -- NOSONAR S9382: der naechste Teil braucht den Cursor des vorigen
      const teil = await res.json();  // eslint-disable-line no-await-in-loop -- NOSONAR S9382: der naechste Teil braucht den Cursor des vorigen
      for (const hit of teil.hits || []) {
        if (treffer.length === limit) return { treffer, mehr: true };
        treffer.push({ nummer: hit.number, titel: hit.title, archiviert: Boolean(hit.archived) });
      }
      cursor = teil.nextCursor || null;
      if (!cursor) return { treffer, mehr: false };
      if (treffer.length === limit) return { treffer, mehr: true };
    }
  }

  /**
   * Eine Karte nach Nummer, auch archiviert, mit ihren Kommentaren (Issue #2614); `null`, wenn der
   * Server sie mit 404 nicht kennt.
   */
  async karteNachNummer(n) {
    let res;
    try {
      res = await this._fetch(`/api/kanban/items/by-number/${Number(n)}`);
    } catch (e) {
      // Papierkorb, fremdes Board und eine Instanz ohne die Route sehen hier gleich aus
      // (E7): Fuer das Kommando fehlt die Karte, das Archiv selbst ist erreichbar.
      if (e instanceof BoardError && e.status === 404) return null;
      throw e;
    }
    const detail = await res.json();
    return { nummer: detail.item?.number, titel: detail.item?.title, body: detail.item?.body ?? "", archiviert: Boolean(detail.archived), comments: normalizeComments(detail.comments ?? []) };
  }

  /**
   * Die Herkunft einer Karte: ihre Vorfahren in der Reihenfolge des Servers, von der
   * Karte aufwaerts. Ein Glied, das fehlt oder im Papierkorb liegt, bleibt als `gap: true`
   * stehen — die Kette soll zeigen, dass dort etwas war.
   */
  async herkunftskette(n) {
    const res = await this._fetch(`/api/kanban/items/by-number/${Number(n)}/lineage`);
    const kette = await res.json();
    return (kette.ancestors || []).map((g) => ({
      nummer: g.number,
      titel: g.title ?? null,
      archiviert: Boolean(g.archived),
      gap: Boolean(g.gap),
    }));
  }

  /**
   * Meldet die Messung der Codeanalyse einer Veroeffentlichung an den Leitstand (Issue #2769,
   * Plan #2755, E8, V1): `POST /api/kanban/code-analysis-measurements`, der Rumpf unveraendert,
   * der veroeffentlichte Commit als `Idempotency-Key` — eine zweite Meldung desselben Commits
   * aendert dort nichts. Ein Fehler kommt als `{ ok: false, status, fehler }` zurueck und wird
   * nicht geworfen: Die Warteliste (E9) behaelt die Messung und sendet sie beim naechsten Mal.
   */
  async codeanalyseMessungMelden(body) {
    try {
      await this._fetch("/api/kanban/code-analysis-measurements", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        idempotencyKey: body?.publishedCommit,
      });
      return { ok: true };
    } catch (e) {
      return { ok: false, status: e?.status ?? null, fehler: e?.message ?? String(e) };
    }
  }

  // ------------------------------------------------------------
  // Der Veroeffentlichungsauftrag an der Tafel (Issue #3301, Plan #3293, E1, E8, E11)
  // ------------------------------------------------------------
  // Vier Aufrufe gegen den Wortlaut der Vertraege V1, V2, V3 und V5, alle ueber `_fetch` und
  // damit an den bestaetigten Host gebunden. V4, die Bestaetigung selbst, gehoert dem Menschen
  // und der App: Das Kit kennt sie nicht. Dazu kommt das Lesen der dauerhaften Zustimmung (Issue #4004);
  // auch sie erteilt, aendert und widerruft allein der Mensch. Die anderen Tracker haben diese Methoden nicht; ein
  // Aufrufer fragt vorher `issueTracker` ab.

  /**
   * Die Art des eigenen Zugangs (V1, `GET /api/kanban/access`): `"KIT"`, `"STANDARD"` oder
   * `"APP"`, bei jeder anderen Antwort und bei jedem Fehler `null`, ohne Ausnahme — der
   * Aufrufer laesst den Auftrag dann mit `shared-login` warten (E8).
   */
  async zugangArt() {
    try {
      const res = await this._fetch("/api/kanban/access", { hoechstensVersuche: 2 });
      return bekannteZugangArt(await res.json());
    } catch {
      return null;
    }
  }

  /**
   * Der Herkunftsnachweis fuer Startauftraege (Issue #3860), eine Funktion je Kommentar: Die Tafel schreibt
   * ihn mit `vonKi: true` dem Zugang des Kits zu. Ist der eigene Zugang keiner der Art `KIT`, wirft es:
   * Auftrag oder Antwort dieses Rechners waeren selbst nicht belegt, und eine Antwort schloesse nichts.
   */
  async startauftragHerkunft() {
    this._zugang ??= await this.zugangArt();
    if (this._zugang !== "KIT") throw new BoardError(t("startauftragZugang"));
    return (kommentar) => kommentar?.vonKi === true;
  }

  /** Legt den Eintrag des Auftrags an (V2) und sendet genau die sechs Felder des Vertrags; liefert `{ id }`. */
  async auftragAnlegen(felder) {
    const rumpf = Object.fromEntries(AUFTRAG_FELDER.map((name) => [name, felder?.[name]]));
    const pfad = "/api/kanban/publish-orders";
    const res = await this._auftragAufruf("POST", pfad, () => this._fetch(pfad, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(rumpf),
    }));
    const antwort = await res.json().catch(() => null);
    const id = antwort?.id;
    if (typeof id !== "string" && typeof id !== "number") {
      throw new BoardError(t("auftragAntwortUnerwartet", { pfad, antwort: JSON.stringify(antwort) }));
    }
    return { id: String(id) };
  }

  /** Der Eintrag des Auftrags zur `runId` (V3), wie die Tafel ihn liefert; ohne Eintrag (`404`) `null`. */
  async auftragLesen(runId) {
    const pfad = `/api/kanban/publish-orders/${encodeURIComponent(runId)}`;
    try {
      const res = await this._fetch(pfad);
      return await res.json();
    } catch (e) {
      if (e instanceof BoardError && e.status === 404) return null;
      throw auftragFehler(e, "GET", pfad);
    }
  }

  /** Setzt den Stand des Eintrags `id` (V5): `state`, `reason` (ohne Grund `null`) und `text`. */
  async auftragStand(id, { state, reason = null, text } = {}) {
    const pfad = `/api/kanban/publish-orders/${encodeURIComponent(id)}/state`;
    await this._auftragAufruf("POST", pfad, () => this._fetch(pfad, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ state, reason, text }),
    }));
  }

  /**
   * Die dauerhafte Zustimmung zum Veroeffentlichen fuer das Board des Zugangs (Issue #4004, Plan #4000,
   * E14): `{ approversDefined, consent }`, `consent` ohne Zustimmung `null`. Eine Tafel, die die Route
   * nicht kennt, antwortet mit 404; dann ist das Ergebnis `null` und gilt als keine Zustimmung. Jede
   * andere Stoerung und jede unlesbare oder unvollstaendige Antwort wirft: Sie ist keine Auskunft.
   */
  async dauerzustimmungLesen() {
    const pfad = "/api/kanban/publish-standing-consent";
    let antwort;
    try {
      const res = await this._fetch(pfad);
      antwort = await res.json();
    } catch (e) {
      if (e instanceof BoardError && e.status === 404) return null;
      throw auftragFehler(e, "GET", pfad);
    }
    const feld = dauerzustimmungMangel(antwort);
    if (feld !== null) throw new BoardError(t("zustimmungAntwortUnerwartet", { pfad, feld }));
    return antwort;
  }

  /** Ein Aufruf zum Auftrag; ein Fehler nennt Methode und Adresse (siehe auftragFehler). */
  async _auftragAufruf(methode, pfad, aufruf) {
    try {
      return await aufruf();
    } catch (e) {
      throw auftragFehler(e, methode, pfad);
    }
  }
}

/** Ob ein Kommentar vom Konto `konto` stammt (Issue #3860); ohne lesbares Konto wirft es, statt jeden gelten zu lassen. */
function vomKonto(konto) {
  if (typeof konto !== "string" || konto === "") throw new BoardError(t("startauftragKonto"));
  return (kommentar) => kommentar?.author === konto;
}

/** Die Arten des Zugangs, die V1 kennt (Plan #3293, E8). */
const ZUGANG_ARTEN = Object.freeze(["KIT", "STANDARD", "APP"]);

/** Die Art aus einer Antwort in der Form von V1 (`{ kind }`), jede unbekannte als `null`. */
const bekannteZugangArt = (antwort) => (ZUGANG_ARTEN.includes(antwort?.kind) ? antwort.kind : null);

/** Ein Zeitpunkt im Wortlaut der Tafel, sonst `null` — nie ein erfundener. */
const zeitpunkt = (wert) => (typeof wert === "string" && !Number.isNaN(Date.parse(wert)) ? wert : null);

const textMitInhalt = (wert) => typeof wert === "string" && wert.trim() !== "";

/** Die Kennung einer Person: Die Tafel liefert eine Zahl, der Vertrag laesst auch Text zu (Issue #4154). */
const personKennung = (wert) => textMitInhalt(wert) || (Number.isInteger(wert) && wert > 0);

/** Je Feld einer dauerhaften Zustimmung, wann sein Wert lesbar ist (Issue #4004). */
const ZUSTIMMUNG_FELDER = Object.freeze({
  userId: personKennung,
  name: textMitInhalt,
  at: (wert) => zeitpunkt(wert) !== null,
  access: (wert) => ["SESSION", "APP", "KIT"].includes(wert),
  eligible: (wert) => typeof wert === "boolean",
});

/** Das erste fehlende oder unlesbare Feld der Antwort zur dauerhaften Zustimmung, sonst `null`. */
function dauerzustimmungMangel(antwort) {
  if (typeof antwort?.approversDefined !== "boolean") return "approversDefined";
  const { consent } = antwort;
  if (consent === null) return null;
  if (typeof consent !== "object") return "consent";
  const feld = Object.keys(ZUSTIMMUNG_FELDER).find((name) => !ZUSTIMMUNG_FELDER[name](consent[name]));
  return feld === undefined ? null : `consent.${feld}`;
}

/** Eine Karte der Tafel in der Form, die `listIssues` liefert. */
const listenKarte = (i) => ({ id: String(i.number), title: i.title, body: i.body, status: i.status, labels: labelNamesFrom(i.labels), type: i.type || "task" });

/** Die sechs Felder, die V2 annimmt, in der Reihenfolge des Vertrags (Plan #3293). */
const AUFTRAG_FELDER = Object.freeze(["runId", "commit", "mergeProduction", "requestedOn", "requestedAt", "expiresAt"]);

/**
 * Ein Fehler eines Aufrufs zum Auftrag mit Methode und Adresse davor; Status, Netzfehler und
 * Rueckmeldung bleiben, damit der Aufrufer eine Abweisung daran erkennt (wie `_fehler`).
 */
function auftragFehler(e, methode, pfad) {
  const fehler = new BoardError(t("auftragFehler", { methode, pfad, grund: e?.message ?? String(e) }), e?.rueckmeldung);
  fehler.status = e?.status ?? null;
  fehler.netz = e?.netz ?? null;
  return fehler;
}


// ============================================================
// Adapter-Auswahl
// ============================================================

export function resolveTracker(config) {
  switch (config.issueTracker) {
    case "github": return new GitHubIssueTracker(config);
    case "gitlab": return new GitLabIssueTracker(config);
    case "local":  return new LocalIssueTracker(config);
    case "toolbox": return new ToolboxIssueTracker(config);
    default: fail(t("trackerUnbekannt", { name: config.issueTracker }));
  }
}

export function resolveCodeHost(config) {
  switch (config.codeHost) {
    case "github": return new GitHubCodeHost(config);
    case "gitlab": return new GitLabCodeHost();
    case "local":  return new LocalCodeHost();
    default: fail(t("codeHostUnbekannt", { name: config.codeHost }));
  }
}
