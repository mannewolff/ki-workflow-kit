// SPDX-License-Identifier: MIT
/**
 * board/testhinweise.mjs — Testhinweise fuer Plaene im Board-Werkzeug (Issue #1220, Plan #1199,
 * E17): die Test-Ablagen, die Aufloesung genannter Dateien und die Hinweise auf Tests, die ein
 * Plan zu seinen Bausteinen nicht nennt, samt dem Bestand der versionierten Dateien.
 *
 * Ein Teil von kit/board.mjs. Der Einstieg laedt ihn erst nach der Auskunft ueber
 * --version und --help und exportiert seine Namen unveraendert weiter. Dieser Teil
 * importiert nie aus dem Einstieg: Der Einstieg laedt die Teile, ein Rueckimport waere
 * ein Zyklus. Seit Issue #1235 steht hier auch `pruefeForm`: Es braucht die Formgates aus
 * geschuetzt, die Stufe ueber `stufeAusTitel` aus issue-review und die Testhinweise dieses
 * Teils, und ein Test der Formpruefung importiert es so aus einem Teil statt aus dem
 * Einstieg (Plan #1199, E18).
 *
 * Bewusst ohne eigene KIT_VERSION (Plan #1199, E19): Die Teile kommen im selben
 * Verzeichnis-Blob wie der Einstieg und werden nie einzeln verteilt.
 *
 * QUELLE DER WAHRHEIT: Diese Datei wird im Kit-Repo (claude-workflow-kit) gepflegt.
 * Aenderungen ausschliesslich hier vornehmen, danach `node tools/sync-blobs.mjs`.
 */

import { basename, extname } from "node:path";
import { spawnSync } from "node:child_process";

import { escapeRegex, pruefeFachlich, pruefePlan, pruefeIssue, pruefeStapel } from "./geschuetzt.mjs";
import { zerlegeAbschnitte, abschnittsTitel, normalisiereZeilenenden, herkunftNummern, istStapel } from "./dokumente.mjs";
import { stufeAusTitel } from "./issue-review.mjs";
import { erkennePraefix, erkenneUeberschrift, leseMarker, text, ueberschriftZeile } from "./namen.mjs";
import { vorgeschichteAktiv } from "./vorgeschichte.mjs";
import { stichtagHinweis as stichtagText } from "./szenarien.mjs";

// Die Texte an den Menschen liegen unter kit/texte/board-testhinweise.mjs (Issue #1526).
import { TEXTE } from "../texte/board-testhinweise.mjs";

export { TEXTE };

// ------------------------------------------------------------
// Testhinweise fuer Plaene (Issue #1031, Plan #1029)
// ------------------------------------------------------------

/**
 * Die Test-Ablagen, die ohne Einstellung gelten (A5): TypeScript mit `.test`/`.spec`
 * neben der Quelle, Java nach Maven-Gliederung. `{pfad}` steht fuer null oder mehr
 * Verzeichnisse, `{name}` fuer den Dateinamen ohne Endung, `*` im Test-Muster fuer
 * beliebige Zeichen innerhalb eines Segments.
 */
export const TEST_ABLAGEN_VORGABE = Object.freeze([
  { quelle: "{pfad}/{name}.ts", test: "{pfad}/{name}.test.ts" },
  { quelle: "{pfad}/{name}.ts", test: "{pfad}/{name}.spec.ts" },
  { quelle: "{pfad}/{name}.tsx", test: "{pfad}/{name}.test.tsx" },
  { quelle: "{pfad}/{name}.tsx", test: "{pfad}/{name}.spec.tsx" },
  { quelle: "src/main/java/{pfad}/{name}.java", test: "src/test/java/{pfad}/{name}Test.java" },
]);

/**
 * Die Ablagen eines Projekts aus `config.testAblagen`: fehlt das Feld, gelten die
 * Vorgaben; ein Array ersetzt sie; ein Eintrag `{ "vorgaben": true }` fuegt die
 * Vorgaben an dieser Stelle ein; `[]` schaltet die Pruefung ab. Die Form des Feldes
 * prueft das Schema — hier zaehlt nur, was als Paar lesbar ist.
 */
export function testAblagen(config) {
  const feld = config?.testAblagen;
  if (!Array.isArray(feld)) return [...TEST_ABLAGEN_VORGABE];
  return feld.flatMap((eintrag) => (eintrag?.vorgaben === true ? TEST_ABLAGEN_VORGABE : ablagePaar(eintrag)));
}

/** Ein Eintrag von `testAblagen` als Paar, oder keines, wenn er sich nicht als Paar lesen laesst. */
function ablagePaar(eintrag) {
  const gueltig = typeof eintrag?.quelle === "string" && eintrag.quelle !== ""
    && typeof eintrag?.test === "string" && eintrag.test !== "";
  return gueltig ? [{ quelle: eintrag.quelle, test: eintrag.test }] : [];
}

const ABLAGE_TEIL = /\{pfad\}\/|\{pfad\}|\{name\}|\*/g;

/**
 * Ein Ablage-Muster als verankerter Ausdruck (A4). Ohne `feste` fangen die benannten
 * Gruppen `pfad` und `name` die Werte ein — `{pfad}/` darf dabei leer sein, die Gruppe
 * fehlt dann. Mit `feste` stehen dieselben Werte woertlich im Ausdruck: So findet das
 * Test-Muster genau die Tests, die zu der gefangenen Quelle gehoeren, ohne dass ein `*`
 * neben `{name}` die Grenze verschieben koennte.
 */
export function ablageAlsAusdruck(muster, feste = null) {
  const gesehen = new Set();
  const gruppe = (name, ausdruck) => {
    if (gesehen.has(name)) return String.raw`\k<${name}>`;
    gesehen.add(name);
    return `(?<${name}>${ausdruck})`;
  };
  const text = String(muster);
  let quelle = "";
  let letzte = 0;
  for (const m of text.matchAll(ABLAGE_TEIL)) {
    quelle += escapeRegex(text.slice(letzte, m.index)) + ablageTeilAlsAusdruck(m[0], feste, gruppe);
    letzte = m.index + m[0].length;
  }
  return new RegExp(`^${quelle}${escapeRegex(text.slice(letzte))}$`);
}

const ABLAGE_PFAD = "[^/]+(?:/[^/]+)*";

/** Ein Platzhalter der Ablage: gefangen (`gruppe`) oder mit dem festen Wert woertlich. */
function ablageTeilAlsAusdruck(teil, feste, gruppe) {
  if (teil === "*") return "[^/]*";
  if (teil === "{name}") return feste ? escapeRegex(feste.name) : gruppe("name", "[^/]+");
  if (teil === "{pfad}") return feste ? escapeRegex(feste.pfad) : gruppe("pfad", ABLAGE_PFAD);
  if (!feste) return `(?:${gruppe("pfad", ABLAGE_PFAD)}/)?`;
  return feste.pfad === "" ? "" : escapeRegex(`${feste.pfad}/`);
}

/** Der Dateiname ohne seine letzte Endung. */
function dateiStamm(datei) {
  const name = basename(datei);
  const ext = extname(name);
  return ext ? name.slice(0, -ext.length) : name;
}

/**
 * Das Verzeichnis, gegen das Nennungen aufgeloest werden (A8): jedes Pfad-Endstueck ab
 * einer Segmentgrenze und jeder Dateiname ohne Endung, beide auf die Dateien, die sie
 * bezeichnen. Eindeutig ist eine Nennung, wenn ihr Eintrag genau eine Datei traegt.
 */
export function nennungsVerzeichnis(dateien) {
  const endstuecke = new Map();
  const staemme = new Map();
  const eintragen = (karte, schluessel, datei) => {
    const liste = karte.get(schluessel);
    if (liste) liste.push(datei);
    else karte.set(schluessel, [datei]);
  };
  for (const datei of dateien) {
    const segmente = datei.split("/");
    for (let i = 0; i < segmente.length; i += 1) eintragen(endstuecke, segmente.slice(i).join("/"), datei);
    eintragen(staemme, dateiStamm(datei), datei);
  }
  return { endstuecke, staemme };
}

const NENNUNG_TOKEN = /[\w./-]+/g;

/** Punkt, Bindestrich und Schraegstrich am Tokenende gehoeren zum Satz, nicht zur Datei. */
function ohneSatzzeichenAmEnde(token) {
  let ende = token.length;
  while (ende > 0 && "./-".includes(token[ende - 1])) ende -= 1;
  return token.slice(0, ende);
}

/**
 * Die Dateien, die ein Text eindeutig nennt: Tokens aus Pfadzeichen, Satzzeichen am Ende
 * abgeschnitten, aufgeloest ueber das Endstueck und mit `stamm` auch ueber den Dateinamen
 * ohne Endung. Eine mehrdeutige Nennung zaehlt fuer keine der Dateien.
 */
export function genannteDateien(text, verzeichnis, { stamm = false } = {}) {
  const genannt = new Set();
  for (const [roh] of String(text).matchAll(NENNUNG_TOKEN)) {
    const token = ohneSatzzeichenAmEnde(roh.startsWith("./") ? roh.slice(2) : roh);
    if (token === "") continue;
    const treffer = verzeichnis.endstuecke.get(token) ?? (stamm ? verzeichnis.staemme.get(token) : undefined);
    if (treffer?.length === 1) genannt.add(treffer[0]);
  }
  return genannt;
}

// Nur hier fuehrt ein Plan seine Bausteine (A6); Ziel und Verifizierung erwaehnen nur.
// Ueber das Register unter beiden Namen (Issue #1460).
const BAUSTEIN_ABSCHNITTE = new Set(abschnittsTitel("betroffeneBereiche", "geplanteAenderungen"));

/**
 * Die Testhinweise eines Plans (A6 bis A9). Bausteine sind die Dateien, die
 * `## Betroffene Bereiche` und `## Geplante Aenderungen` ausserhalb von Codebloecken
 * mindestens mit Dateiname und Endung nennen. Je Baustein ergeben die Ablagen seine
 * eigenen Tests — nur existierende Dateien, die Quelle selbst nicht, keine Import-Analyse.
 * Ein Test gilt als genannt, wenn der ganze Body ihn eindeutig nennt, auch im Kopf und in
 * Codebloecken, auch nur mit seinem Stamm.
 */
export function pruefeTestNennung(abschnitte, body, dateien, config) {
  const ablagen = testAblagen(config);
  if (ablagen.length === 0 || dateien.length === 0) return [];
  const verzeichnis = nennungsVerzeichnis(dateien);
  const bausteinText = abschnitte.filter((a) => BAUSTEIN_ABSCHNITTE.has(a.titel)).flatMap((a) => a.zeilen).join("\n");
  const bausteine = genannteDateien(bausteinText, verzeichnis);
  if (bausteine.size === 0) return [];
  const genannt = genannteDateien(body, verzeichnis, { stamm: true });
  const hinweise = [];
  const gemeldet = new Set();
  for (const baustein of bausteine) {
    for (const ablage of ablagen) {
      const m = ablageAlsAusdruck(ablage.quelle).exec(baustein);
      if (!m) continue;
      const feste = { pfad: m.groups?.pfad ?? "", name: m.groups?.name ?? "" };
      const testAusdruck = ablageAlsAusdruck(ablage.test, feste);
      for (const test of dateien.filter((d) => testAusdruck.test(d))) {
        const schluessel = `${baustein}\n${test}`;
        if (test === baustein || genannt.has(test) || gemeldet.has(schluessel)) continue;
        gemeldet.add(schluessel);
        hinweise.push({
          baustein,
          test,
          meldung: text(TEXTE, "testNichtGenannt", { baustein, test }),
        });
      }
    }
  }
  return hinweise;
}

/**
 * Die versionierten Dateien des Projekts als Bestand der Testhinweise (A3, E5):
 * `git ls-files --full-name` liefert Pfade ab der Repo-Wurzel, auch aus einem
 * Unterverzeichnis. Ohne Repo gibt es keinen Bestand und damit keine Hinweise.
 */
export function versionierteDateien() {
  const res = spawnSync("git", ["ls-files", "--full-name", "-z"], {
    cwd: process.cwd(), encoding: "utf-8", maxBuffer: 256 * 1024 * 1024,
  });
  if (res.error || res.status !== 0) return [];
  return res.stdout.split("\0").filter((d) => d !== "");
}

/**
 * Prueft ein Dokument gegen die maschinellen Formgates seiner Stufe (Issue #628).
 *
 * fachlich: F1 F2 F6 F7 F9 F11 aus CLAUDE-Fachplan.md. plan: P1 P2 P3 P6 P12 aus
 * CLAUDE-Plan.md (P4 braucht eine zweite Karte und bleibt Sache des Reviewers).
 * Arbeitspaket: I1 bis I10 — Abschnitte, Autor-Modell, Abhaengigkeiten als `#N`
 * oder `Keine.`, keine Herkunftszeile im Abhaengigkeiten-Abschnitt, bei verbindlicher
 * Vorlage ein Bildschirmfoto im Akzeptanzkriterium, keine Guetemessung im
 * Akzeptanzkriterium und keine Entscheidung im Kontext, die diese Konvention aufhebt;
 * dazu eine Datei als Backtick-Pfad in der Aufgabe (I7), keine geschuetzte Datei in
 * Aufgabe oder Kriterium (I8) und nicht die installierte Kopie in der Aufgabe (I9) —
 * ein `[Mensch]`-Paket besteht I7 bis I9. Die `[Urteil]`-Gates bleiben beim Reviewer.
 *
 * `config` braucht I6 — fuer die Guetekommandos des Projekts — und beim Plan die
 * Test-Ablagen (`testAblagen`). `wurzel` ist die Projektwurzel, deren Einstellungen I8
 * nach Schreibsperren liest; die Kommandozeile reicht die Wurzel der Config.
 *
 * Beim Plan kommen die Testhinweise dazu (Issue #1031): je eigener Test eines
 * gefuehrten Bausteins, den der Plan nicht nennt, ein Eintrag in `hinweise`, gegen den
 * Bestand `dateien`. Sie sind **kein Gate** — `ok` haengt allein an `verstoesse`, und
 * der Schluessel `hinweise` steht nur bei mindestens einem Treffer im Ergebnis.
 *
 * Beim Arbeitspaket haengt `issue check-form` die Hinweise zum Abschnitt
 * `## Abhaengigkeiten` an (`abhaengigkeitsHinweise`, Issue #1060) — nicht hier, weil sie
 * das Board nachschlagen und `pruefeForm` rein bleibt. Auch sie sind kein Gate.
 *
 * Bei gesetztem Schalter `vorgeschichte` meldet ein Fachplan ohne `## Vorgeschichte` und ein
 * Plan ohne `### Vorgeschichte` einen Hinweis `{ art: "vorgeschichte", meldung }` (Issue #1542,
 * Plan #1534 A11) — kein Gate, und ohne `baustein` und `test`, damit der Runner ihn
 * nicht vermerkt.
 *
 * Zwei Schalter fuer die Szenarien beim Fachplan (Issue #1590, Plan #1588 A4, A6; getrennt seit
 * Issue #1606): `szenarien` sagt, ob Gate F12 prueft; `stichtagHinweis` meldet den Hinweis
 * `{ art: "szenarien-stichtag", meldung }` — ebenfalls ohne `baustein` und `test`. Beide sind
 * Booleans; den dritten Wert der Pflicht (ohne Stichtag) loest der Aufrufer in `issue check-form` auf.
 *
 * Beim Plan reicht `config.vertragsRepos` an Gate P14 durch (Issue #1612, Plan #1611 E14).
 *
 * Der Schalter `umfang` sagt, ob Gate I10 am Arbeitspaket prueft (Issue #2391, Plan #2386, E12);
 * wann er gilt, entscheidet der Aufrufer in `issue check-form`.
 *
 * Liegt in `wurzel` die Grobspezifikation oder das Architekturdokument und traegt das Dokument
 * keinen Block zum Gesamtbild, kommt `{ art: "gesamtbild", meldung }` dazu (Issue #3004, Plan
 * #2999 E12) — kein Gate, ohne `baustein` und `test`. Ob sie liegen, sagt die Option `gesamtbild`,
 * die Funktion aus dem Pro-Teil `foundations` (Issue #3914): Der Aufrufer laedt sie, weil diese
 * Pruefung synchron bleibt. Ohne sie, wie in Community, liest die Pruefung keines der Dokumente
 * und meldet keinen fehlenden Block.
 */
export function pruefeForm(body, title, config = {}, dateien = [], wurzel = ".", { szenarien = false, stichtagHinweis = false, umfang = false, festgeschrieben = false, gesamtbild = null } = {}) {
  // Die Karte eines Stapels hat ihre eigene Stufe (Issue #3629, Plan #3395 E17); stufeAusTitel
  // bleibt bei den Stufen der Pruefrunden, die Karte des Stapels wird nicht geprueft.
  const stufe = istStapel(title) ? "stapel" : stufeAusTitel(title);
  const { kopf, abschnitte } = zerlegeAbschnitte(body);
  const alleZeilen = [...kopf, ...abschnitte.flatMap((a) => a.zeilen)];
  let verstoesse;
  if (stufe === "fachlich") verstoesse = pruefeFachlich(abschnitte, alleZeilen, { szenarien });
  else if (stufe === "stapel") verstoesse = pruefeStapel(alleZeilen);
  else if (stufe === "plan") verstoesse = pruefePlan(kopf, abschnitte, alleZeilen, { vertragsRepos: config?.vertragsRepos, festgeschrieben });
  else verstoesse = pruefeIssue(abschnitte, config, title, wurzel, { umfang });
  const ergebnis = { ok: verstoesse.length === 0, stufe, verstoesse };
  const hinweise = stufe === "plan" ? pruefeTestNennung(abschnitte, normalisiereZeilenenden(body), dateien, config) : [];
  const vorgeschichte = vorgeschichteHinweis(body, stufe, config);
  if (vorgeschichte) hinweise.push(vorgeschichte);
  const gesamtbildFehlt = gesamtbild === null ? null : gesamtbildHinweis(body, title, stufe, () => gesamtbild(wurzel));
  if (gesamtbildFehlt) hinweise.push(gesamtbildFehlt);
  if (stufe === "fachlich" && stichtagHinweis) hinweise.push({ art: "szenarien-stichtag", meldung: stichtagText() });
  if (hinweise.length > 0) ergebnis.hinweise = hinweise;
  return ergebnis;
}

/** Der Hinweis auf einen fehlenden Abschnitt zur Vorgeschichte, oder null (Issue #1542). */
function vorgeschichteHinweis(body, stufe, config) {
  if (!vorgeschichteAktiv(config) || (stufe !== "fachlich" && stufe !== "plan")) return null;
  const ebene = stufe === "plan" ? 3 : 2;
  const kopf = ueberschriftZeile("vorgeschichte", ebene);
  if (normalisiereZeilenenden(body).split("\n").some((zeile) => kopf.test(zeile))) return null;
  return { art: "vorgeschichte", meldung: text(TEXTE, stufe === "plan" ? "vorgeschichtePlan" : "vorgeschichteFachlich") };
}

// Eine Kopfzeile jeder Ebene; schliessende Rauten (`### Gesamtbild ###`) nimmt `kopfTitel` ab.
const KOPFZEILE = /^ {0,3}#{1,6}(?=\s|$)(.*)$/;

/** Der Titel einer Kopfzeile ohne schliessende Rauten, oder null, wenn die Zeile keine ist. */
function kopfTitel(zeile) {
  const kopf = KOPFZEILE.exec(zeile);
  if (kopf === null) return null;
  let titel = kopf[1].trimEnd();
  while (titel.endsWith("#")) titel = titel.slice(0, -1);
  return titel;
}

/**
 * Ob die Karte den Hinweis zum Gesamtbild bekommen kann (Plan #2999 E12): Fachplan und Plan
 * immer, ein Arbeitspaket nur mit `Plan:`-Zeile, `[Task]` immer, eine Idee erst mit
 * `## Geklärter Stand`, `[Human]` und die Karte eines Stapels (`[Intake]`, Issue #3629) nie.
 */
function gesamtbildPflicht(body, title, stufe) {
  if (stufe === "stapel") return false;
  if (stufe !== "issue") return true;
  const art = erkennePraefix(title);
  if (art === "task") return true;
  if (art === "idee") return body.split("\n").some((zeile) => ueberschriftZeile("geklaerterStand", 2).test(zeile));
  if (art !== null) return false;
  return herkunftNummern(body, "Plan").length > 0;
}

/** Ob der Body den Block traegt: eine Ueberschrift `Gesamtbild` jeder Ebene oder eine Zeile `Gesamtbild:`, beide Sprachen (E4, E13). */
function traegtGesamtbild(body) {
  return body.split("\n").some((zeile) => {
    if (leseMarker(zeile)?.sache === "gesamtbild") return true;
    const titel = kopfTitel(zeile);
    return titel !== null && erkenneUeberschrift(titel) === "gesamtbild";
  });
}

/**
 * Der Hinweis auf einen fehlenden Block zum Gesamtbild, oder null (Issue #3004, Plan #2999 E12):
 * nur, wenn laut `lies`, das erst hier die Dokumente liest, mindestens eines der beiden liegt — sie sind freiwillig.
 */
function gesamtbildHinweis(body, title, stufe, lies) {
  const inhalt = normalisiereZeilenenden(body);
  if (!gesamtbildPflicht(inhalt, title, stufe) || traegtGesamtbild(inhalt)) return null;
  const { grobspezifikation, architektur } = lies();
  if (!grobspezifikation.vorhanden && !architektur.vorhanden) return null;
  return { art: "gesamtbild", meldung: text(TEXTE, "gesamtbildFehlt") };
}
