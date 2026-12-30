// SPDX-License-Identifier: MIT
/**
 * board/ausgabe.mjs — die Grenze zwischen Community und Pro an einer Stelle (Issue #1867,
 * Plan #1866 E1 bis E4, E9, E14): welche Ausgabe eine Installation ist, die Pro-Meldung, die
 * Liste der Pro-Einstellungen und die Zeile der uebergangenen Einstellungen.
 *
 * Jede Verzweigung der Aufrufer greift nur bei `community`; fehlt die Angabe, gilt `pro`
 * (Kriterium 7). Aufrufer im Kit lesen diese Logik ueber kit/board/pro.mjs, das sie
 * weiterreicht und die Meldungen in der Projektsprache bildet.
 *
 * Dieser Teil importiert nur `node:*`. Der Installer laedt ihn ueber `ladeTeil` als `data:`-URL,
 * ohne Nachbarn; ein relativer Import liefe dort ins Leere. Meldungen liefert er darum als
 * Schluessel und Werte, die Texte stehen in kit/texte/board-pro.mjs. Englische Namen der
 * Einstellungen kennt er nur, wenn der Aufrufer die Config zuvor durch `mitEnglischenNamen`
 * aus kit/board/config-namen.mjs gereicht hat.
 *
 * QUELLE DER WAHRHEIT: Diese Datei wird im Kit-Repo (claude-workflow-kit) gepflegt.
 * Aenderungen ausschliesslich hier vornehmen, danach `node tools/sync-blobs.mjs`.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";

/** Die Seite zu Pro je Sprache (E14). */
const PRO_SEITE = Object.freeze({ de: "https://docs.mwolff.org/pro", en: "https://docs.mwolff.org/en/pro" });

/**
 * Die Pro-Funktionen, vor die ein Skript `edition gate` stellt (E4). Laeufe ohne Aufsicht `runner`,
 * die Auswertungen `effort`, `effectiveness` und `findings` und die Gespraeche zu den
 * Projektgrundlagen `grill` und `architecture` gehoeren zu Pro (Issue #3910, Plan #3905).
 * `doctor` und das eigene Aktualisieren `update` sind seit Issue #2014 Pro, das gleichzeitige Umsetzen `parallel` seit Issue #2015, die
 * Pruefplaetze je Rechner `check-slots` seit Issue #2016, die Uebernahme des Urteils des
 * Build-Diensts in `push main` `build-verdict` seit Issue #2017, `hotfix` und das Zurueckkehren
 * `rollback` seit Issue #2053 (Plan #2038 A5), der Taktgeber `pacer` seit Issue #2439 (Plan #2427 A10),
 * das selbsttaetige Code-Review `code-review-auto` seit Issue #2540 (Plan #2533 E11), der
 * Fernbetrieb `hosting` mit dem Dialog ueber das Board seit Issue #2526 (Plan #2521 E20), das Audit
 * ueber den Bestand `audit` seit Issue #3354 (Plan #3348 E1), die Aufnahme einer Fundliste `intake`
 * seit Issue #3631 (Plan #3395 E13).
 */
export const PRO_FUNKTIONEN = Object.freeze(["app", "doctor", "update", "parallel", "check-slots", "build-verdict", "hotfix", "rollback", "pacer", "code-review-auto", "hosting", "audit", "intake", "runner", "effort", "effectiveness", "findings", "grill", "architecture"]);

/**
 * Die Pro-Einstellungen (E3) mit englischem Namen, als Pfad in der Config oder als Name einer
 * Umgebungsvariable. Paarungen, Pruefstufen und `KIT_PLAN_REVIEWER` sind Community, ebenso
 * `night.models` und `night.stuckAfter`, die auch begleitete Schritte lesen; was nur Laeufe ohne
 * Aufsicht und die Auswertungen lesen, gehoert zu Pro (Issue #3910, Plan #3905 E1).
 * `night.concurrentPackages` gehoert seit Issue #2015 zum Pro-Teil `parallel`, `KIT_FULL_CHECKS_MAX` und `KIT_FULL_CHECKS_DIR` seit Issue
 * #2016 zum Pro-Teil `check-slots`, `hotfixMinutes` und `runsInstance` seit Issue #2050 zu Hotfix und
 * Zurueckkehren, `hosting` und `pacer.dialogMinutes` seit Issue #2524 zum Fernbetrieb (Plan #2521
 * E20), `pacer.preparation` und `pacer.preparationModel` seit Issue #3591 zur Vorarbeit des
 * Taktgebers. Weitere Namen, die eine Pro-Erweiterung uebergeht, reicht der Aufrufer als `zusaetzlich`.
 */
export const PRO_EINSTELLUNGEN = Object.freeze(["night.concurrentPackages", "KIT_FULL_CHECKS_MAX", "KIT_FULL_CHECKS_DIR", "hotfixMinutes", "runsInstance", "pacer", "hosting", "pacer.dialogMinutes", "pacer.preparation", "pacer.preparationModel",
  "night.chain", "night.model", "night.tiers", "night.tierRule", "night.status", "night.implementationNightMin", "night.implementationCostUsd",
  "night.goalImplementationMin", "night.logRetentionDays", "checkRun", "effectiveness", "findings"]);

/**
 * Die Pro-Einstellungen, die in einer eingelesenen Config deutsch heissen: englischer Pfad ->
 * deutscher Pfad. Dieser Teil kennt die Namenstabelle nicht (nur `node:*`); ein Test vergleicht die
 * Paare mit SCHLUESSEL aus kit/board/config-namen.mjs.
 */
export const PRO_EINSTELLUNGEN_DEUTSCH = Object.freeze({
  pacer: "taktgeber",
  hosting: "fernbetrieb",
  "pacer.dialogMinutes": "taktgeber.dialogMinuten",
  "pacer.preparation": "taktgeber.vorarbeit",
  "pacer.preparationModel": "taktgeber.vorarbeitModell",
  "night.chain": "night.kette",
  "night.model": "night.modell",
  "night.tiers": "night.stufen",
  "night.tierRule": "night.stufenRegel",
  "night.status": "night.stand",
  "night.goalImplementationMin": "night.zielUmsetzungMin",
  "night.logRetentionDays": "night.protokollFristTage",
  checkRun: "pruefLauf",
  effectiveness: "wirksamkeit",
  findings: "befunde",
});

/**
 * Die Pro-Teile (E1), Pfade relativ zum Repo des Kits. `dateien` sind feste Dateien, die erste
 * ist die Hauptdatei, an der `proVorhanden` den Teil erkennt; `muster` sind Verzeichnisse
 * (mit `/` am Ende) und Dateimuster mit `*`.
 * `installiert: false` kennzeichnet einen Teil ohne installierte Datei: Er kommt als Download
 * (`STAMPED_DOWNLOADS` in tools/sync-blobs.mjs), `proVorhanden` gilt fuer ihn nicht.
 *
 * Ein Pfad darf zu mehreren Teilen gehoeren: `runner` nennt kit/night/ und seine Texte als Ganzes,
 * `parallel`, `card-check`, `pacer` und `hosting` nennen daraus die Dateien, die sie einzeln laden.
 * `auswertung: true` kennzeichnet die Auswertungen, die `pro run` startet. `doctor` und das
 * eigene Aktualisieren samt Projektliste sind seit Issue #2014 Pro (Plan #2008 A2), das
 * gleichzeitige Umsetzen mehrerer Pakete in eigenen Arbeitskopien seit Issue #2015 (A3), die
 * Plaetze fuer volle Prueflaeufe je Rechner seit Issue #2016 (A3, E1), das Urteil des
 * Build-Diensts ueber den vorbereiteten Stand seit Issue #2017 (A2, A3, E2), der Produktionsstand
 * fuer Hotfix und Zurueckkehren seit Issue #2052 (Plan #2038 A5), die Pruefung je Karte seit Issue
 * #2149 (Plan #2145), der Taktgeber seit Issue #2439 (Plan #2427 A10), der Fernbetrieb seit Issue
 * #2526 (Plan #2521 E20), das Audit ueber den Bestand seit Issue #3354 (Plan #3348 E1),
 * die Aufnahme einer Fundliste seit Issue #3631 (Plan #3395 E13).
 */
export const PRO_TEILE = Object.freeze({
  settings: Object.freeze({
    dateien: Object.freeze(["kit/settings.mjs"]),
    muster: Object.freeze([]),
    installiert: false,
  }),
  deployment: Object.freeze({
    dateien: Object.freeze(["kit/deployment.mjs"]),
    muster: Object.freeze([]),
    installiert: false,
  }),
  // Die Achse `app` fuer die Desktop-App (Issue #1898, Plan #1895 A11), installiert mit Pro.
  app: Object.freeze({
    dateien: Object.freeze(["kit/board/app.mjs", "kit/board/app-karten.mjs", "kit/board/anbieter-app.mjs", "kit/board/kommentar-anzeige.mjs", "kit/board/vorhaben.mjs", "kit/texte/board-app.mjs"]),
    muster: Object.freeze([]),
  }),
  // Die Achse `doctor` (Issue #2014, Plan #2008 A2).
  doctor: Object.freeze({
    dateien: Object.freeze(["kit/board/doctor.mjs", "kit/texte/board-doctor.mjs"]),
    muster: Object.freeze([]),
  }),
  // Die Achse `update`: Projekt, alle Projekte und die Projektliste (Issue #2014, Plan #2008 A2).
  update: Object.freeze({
    dateien: Object.freeze(["kit/board/update.mjs", "kit/board/projektliste.mjs", "kit/texte/board-update.mjs"]),
    muster: Object.freeze([]),
  }),
  // Die Achse `runner`: Laeufe ohne Aufsicht mit ihren Texten und Startskripten (Issue #3912, Plan #3905 A1).
  // `kit/bin/checkrun.sh` gehoert nicht dazu, es startet nur den Prueflauf.
  runner: Object.freeze({
    dateien: Object.freeze(["kit/night.mjs", "kit/bin/runner.sh", "kit/bin/chain.sh", "kit/bin/check.sh", "kit/bin/pacer.sh", "kit/bin/publish-run.sh"]),
    muster: Object.freeze(["kit/night/", "kit/texte/night-*.mjs"]),
  }),
  // Die Auswertungen `effort`, `effectiveness` und `findings` (Issue #3913, Plan #3905 A1). Die Artenliste
  // der Funde braucht jedes Review; sie liegt in kit/board/arten.mjs und gehoert zu Community (E5).
  effort: Object.freeze({
    dateien: Object.freeze(["kit/effort.mjs", "kit/texte/effort.mjs"]),
    muster: Object.freeze([]),
    auswertung: true,
  }),
  effectiveness: Object.freeze({
    dateien: Object.freeze(["kit/effectiveness.mjs"]),
    muster: Object.freeze([]),
    auswertung: true,
  }),
  findings: Object.freeze({
    dateien: Object.freeze(["kit/findings.mjs", "kit/texte/findings.mjs"]),
    muster: Object.freeze([]),
    auswertung: true,
  }),
  // Das Gesamtbild aus Grobspezifikation und Architekturdokument fuer die Planung, `board.mjs overview` und der
  // Hinweis der Formpruefung (Issue #3914, Plan #3905 A1). Die Dateinamen der Dokumente stehen in
  // kit/board/grundlagen.mjs und gehoeren zu Community. Dazu die Gespraeche der Skills /grill und
  // /architecture, deren SKILL.md als Einstieg mit Tor in Community bleibt (Issue #3916, A6).
  foundations: Object.freeze({
    dateien: Object.freeze([
      "kit/board/gesamtbild.mjs", "kit/texte/board-gesamtbild.mjs",
      "skills/grill/conversation.de.md", "skills/grill/conversation.en.md", "skills/architecture/conversation.md",
    ]),
    muster: Object.freeze([]),
  }),
  // Die Achse `parallel`: das gleichzeitige Umsetzen im Runner (Issue #2015, Plan #2008 A3).
  parallel: Object.freeze({
    dateien: Object.freeze(["kit/night/gleichzeitig.mjs", "kit/texte/night-gleichzeitig.mjs"]),
    muster: Object.freeze([]),
  }),
  // Die Achse `check-slots`: die Plaetze fuer volle Prueflaeufe je Rechner (Issue #2016, Plan #2008 A3, E1).
  "check-slots": Object.freeze({
    dateien: Object.freeze(["kit/checks/pruefplaetze.mjs"]),
    muster: Object.freeze([]),
  }),
  // Die Achse `build-verdict`: das Urteil des Build-Diensts in `push main` (Issue #2017, Plan #2008 A2, A3, E2).
  "build-verdict": Object.freeze({
    dateien: Object.freeze(["kit/board/build-dienst.mjs"]),
    muster: Object.freeze([]),
  }),
  // Die Achse `card-check`: die Pruefung je fertiger Karte (Issue #2149, Plan #2145 E2 bis E5), geladen
  // ueber `proLaden` wie `build-verdict`. Dazu der Beleg der Release-Ableitung (Issue #2248, Plan #2242
  // E3), der `releaseCommit` der Pruefung je Karte mitbenutzt, die Ableitung des Pruefstands (Issue #2315)
  // und das selbsttaetige Code-Review, das nur mit der Pruefung je Karte laeuft (Issue #2540, Plan #2533 E11),
  // die Auswertung der Codeanalyse (Issue #2651, Plan #2645 A3), das Buch der Befunddichte (Issue #2768, Plan #2755 E4)
  // und die Messung der Funde aus Code-Review und Auftragstreue (Issue #3255, Plan #3219 E8).
  "card-check": Object.freeze({
    dateien: Object.freeze([
      "kit/night/kartenpruefung.mjs", "kit/texte/night-kartenpruefung.mjs", "kit/checks/release.mjs", "kit/texte/checks-release.mjs",
      "kit/night/pruefanzeige.mjs", "kit/texte/night-pruefanzeige.mjs", "kit/night/codereview.mjs", "kit/night/codeanalyse.mjs",
      "kit/night/befunddichte.mjs", "kit/board/fundmessung.mjs", "kit/texte/board-fundmessung.mjs",
    ]),
    muster: Object.freeze([]),
  }),
  // Die Achse `pacer`: der Taktgeber, der Pruefung und Planung von selbst anstoesst (Issue #2439, Plan #2427 A10),
  // dazu sein Eintrag im Zeitplan des Betriebssystems, `board.mjs pacer` (Issue #2443, A8), und der Zustand
  // der Vorarbeit mit seinen Texten (Issue #3594, Plan #3581 A2), und der Lauf
  // fuer „Gleich erledigen“ (Issue #3603, E10).
  pacer: Object.freeze({
    dateien: Object.freeze([
      "kit/night/taktgeber.mjs", "kit/texte/night-taktgeber.mjs", "kit/board/taktgeber-zeitplan.mjs",
      "kit/night/vorarbeit.mjs", "kit/texte/night-vorarbeit.mjs",
      "kit/night/sofort.mjs", "kit/texte/night-sofort.mjs",
      "kit/night/ruhelage.mjs",
      "kit/night/selbstveroeffentlichung.mjs", "kit/texte/night-selbstveroeffentlichung.mjs",
    ]),
    muster: Object.freeze([]),
  }),
  // Die Achse `publish-order`: die Bestaetigung des Veroeffentlichungsauftrags, den der Rechner des
  // Taktgebers ausfuehrt (Issue #3303, Plan #3293 E12), und ihr Befehl `board.mjs publish-order status`
  // (Issue #3315). In Community das Tor wie bei `pacer`.
  "publish-order": Object.freeze({
    dateien: Object.freeze(["kit/board/auftragsbestaetigung.mjs"]),
    muster: Object.freeze([]),
  }),
  // Die Achse `hosting`: der Fernbetrieb, zuerst der Dialog ueber das Board, `board.mjs issue dialog`
  // (Issue #2526, Plan #2521 E3, E20), dazu das Postfach des Rechenzentrums, die Dialog-Sitzung des
  // Taktgebers (Issue #2529, E5).
  hosting: Object.freeze({
    dateien: Object.freeze(["kit/board/dialog.mjs", "kit/texte/board-dialog.mjs", "kit/night/dialog.mjs", "kit/texte/night-dialog.mjs"]),
    muster: Object.freeze([]),
  }),
  // Der Produktionsstand fuer Hotfix und Zurueckkehren in `refs/kit/produktion` (Issue #2052, Plan #2038 A3, A5).
  production: Object.freeze({
    dateien: Object.freeze(["kit/board/produktion.mjs", "kit/texte/board-produktion.mjs"]),
    muster: Object.freeze([]),
  }),
  // Die Achse `audit`: das Audit ueber den Bestand mit eigenem Einstieg (Issue #3354, Plan #3348 E1, E15),
  // seine Bausteine unter kit/audit/ und seine Pruefrollen in beiden Sprachen. Der Skill gehoert nicht dazu.
  audit: Object.freeze({
    dateien: Object.freeze(["kit/audit.mjs", "kit/texte/audit.mjs"]),
    muster: Object.freeze(["kit/audit/", "kit/rollen/audit-*.md", "en/kit/rollen/audit-*.md"]),
  }),
  // Die Achse `intake`: die Aufnahme einer Fundliste, `board.mjs intake` (Issue #3631, Plan #3395 E13).
  // Der Einstieg prueft sie zusammen mit `audit`; `schwaerzen` liegt seit Issue #3649 E12 in Community (kit/board/geheimnisse.mjs).
  intake: Object.freeze({
    dateien: Object.freeze(["kit/board/aufnahme.mjs", "kit/texte/board-aufnahme.mjs"]),
    muster: Object.freeze([]),
  }),
});

/**
 * Die Einstiege, an deren Stelle Community die Ersatzdatei kit/pro-hinweis.mjs traegt, wenn der
 * Installer sie nicht mitbringt: Dateiname unter `.claude/kit/` -> Pro-Funktion der Meldung
 * (Issue #3911, Plan #3905 A4).
 */
export const PRO_EINSTIEGE = Object.freeze({
  "night.mjs": "runner",
  "effort.mjs": "effort",
  "effectiveness.mjs": "effectiveness",
  "findings.mjs": "findings",
});

/** Die Kennung der Ersatzdatei, ihre Zeile nach der Lizenzkennung. SYNC: Zeile 2 in kit/pro-hinweis.mjs. */
export const ERSATZ_KENNUNG = "// claude-workflow-kit pro-hinweis";

/** Die Beigaben, die allein Pro ausliefert: der Lizenztext von Pro (Plan #1918, E11). */
export const PRO_BEIGABEN = Object.freeze(["LICENSE-PRO"]);

const liesUtf8 = (pfad) => readFileSync(pfad, "utf-8");

/**
 * Die Ausgabe der Installation unter `wurzel`: `community` oder `pro`, gelesen an `KIT_AUSGABE` in
 * `<wurzel>/.claude/kit/board/fassung.mjs`. Fehlt Datei oder Konstante, gilt `pro`.
 *
 * SYNC: installierteAusgabe in kit/board/fassung.mjs.
 */
export function ausgabe({ wurzel, liesDatei = liesUtf8 } = {}) {
  let inhalt = "";
  try {
    inhalt = liesDatei(join(wurzel, ".claude", "kit", "board", "fassung.mjs"));
  } catch {
    // keine installierte Kopie: Vorgabe
  }
  return /^export const KIT_AUSGABE = "community";$/m.test(inhalt ?? "") ? "community" : "pro";
}

/** Die Adresse der Seite zu Pro in der Projektsprache, ohne Sprache deutsch. */
export function proSeite(sprache = "de") {
  return PRO_SEITE[sprache] ?? PRO_SEITE.de;
}

/**
 * Die Pro-Meldung zu einer Funktion (E14) als Textschluessel, Schluessel des Funktionsnamens und
 * Adresse in der Projektsprache. Eine unbekannte Funktion wirft.
 */
export function proMeldung(funktion, { sprache = "de" } = {}) {
  if (!PRO_FUNKTIONEN.includes(funktion)) {
    throw new Error(`ausgabe: keine Pro-Funktion "${funktion}" (bekannt: ${PRO_FUNKTIONEN.join(", ")})`);
  }
  return { schluessel: "poProMeldung", funktion: `funktion_${funktion}`, url: proSeite(sprache) };
}

const istObjekt = (wert) => typeof wert === "object" && wert !== null && !Array.isArray(wert);

/** Stellt der Wert etwas ein? Fehlend, `null` und leere Bloecke tun es nicht. */
function eingestellt(wert) {
  if (wert === undefined || wert === null || wert === "") return false;
  if (Array.isArray(wert)) return wert.length > 0;
  if (istObjekt(wert)) return Object.keys(wert).length > 0;
  return true;
}

/** Ein Name aus `PRO_EINSTELLUNGEN`, der eine Umgebungsvariable ist und kein Pfad in der Config. */
const UMGEBUNGS_NAME = /^[A-Z][A-Z0-9_]*$/;

/**
 * Die Pro-Einstellungen, die in `config` (englische Namen) oder in `env` (die Umgebung) stehen,
 * in der Reihenfolge von `PRO_EINSTELLUNGEN`, danach `zusaetzlich`. Ein Pfad, dessen Block schon
 * genannt ist (`pacer.dialogMinutes` unter `pacer`), steht nicht ein zweites Mal da. Ob sie
 * uebergangen werden, sagt die Ausgabe; diese Funktion fragt sie nicht.
 */
export function uebergangeneEinstellungen(config, { env = process.env, zusaetzlich = [] } = {}) {
  const wertAn = (pfad) => pfad.split(".").reduce((wert, teil) => (istObjekt(wert) ? wert[teil] : undefined), config);
  const ausUmgebung = (name) => (typeof env?.[name] === "string" ? env[name].trim() : undefined);
  const wert = (name) => (UMGEBUNGS_NAME.test(name) ? ausUmgebung(name) : wertAn(name));
  const gesetzt = PRO_EINSTELLUNGEN.filter((name) => eingestellt(wert(name)));
  const imBlock = (name) => gesetzt.some((block) => name.startsWith(`${block}.`));
  return [...gesetzt.filter((name) => !imBlock(name)), ...zusaetzlich];
}

/** Eine Kopie von `block` ohne den Wert am Pfad `teile`; ohne ihn `block` selbst. */
function ohnePfad(block, [name, ...rest]) {
  if (!istObjekt(block) || !Object.hasOwn(block, name)) return block;
  if (rest.length > 0) return { ...block, [name]: ohnePfad(block[name], rest) };
  const { [name]: _, ...uebrig } = block;
  return uebrig;
}

/**
 * Die Config, wie sie in dieser Ausgabe wirkt (Issue #3910, Plan #3905 E1, E2): in `community` ohne
 * die Pro-Einstellungen, gleich ob sie englisch (`night.tiers`) oder deutsch (`night.stufen`) da
 * stehen, sonst `config` unveraendert. Die Eingabe wird nicht veraendert.
 */
export function wirksameEinstellungen(config, art) {
  if (art !== "community") return config;
  return PRO_EINSTELLUNGEN.filter((name) => !UMGEBUNGS_NAME.test(name))
    .flatMap((name) => [name, PRO_EINSTELLUNGEN_DEUTSCH[name] ?? name])
    .reduce((rest, pfad) => ohnePfad(rest, pfad.split(".")), config);
}

/** Die Zeile der uebergangenen Einstellungen (E9): ohne Namen keine, sonst Schluessel und Namen. */
export function uebergangenZeile(namen) {
  if (!Array.isArray(namen) || namen.length === 0) return null;
  return { schluessel: "uebergangen", namen: namen.join(", ") };
}
