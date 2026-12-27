// SPDX-License-Identifier: MIT
/**
 * board/festgeschrieben.mjs — die Suche nach festgeschriebenem Verhalten (Issue #2984, Plan #2669
 * A3, Regel `R-pinned-behavior`). Aendert ein Plan bewusst, wie die Software sich verhaelt, nennt
 * er die bestehenden Tests, Texte und Verweise, die das alte Verhalten festschreiben. Diese Suche
 * liefert ihm die Kandidaten; welche davon das Verhalten wirklich festschreiben, urteilt die
 * Sitzung.
 *
 * Vier Fundwege, je Fundstelle Pfad, Art (`test`, `text`, `verweis`) und Bezug:
 *
 *   - Baustein: die Tests, die eine Datei laden oder nennen, ueber die Verflechtung
 *     (`laedt` und `nennt` aus `kit/checks/verflechtung.mjs`).
 *   - Einstellung: ihr deutscher und ihr englischer Name (`kit/board/config-namen.mjs`) in Tests,
 *     `docs/` und `templates/` — als ganzer Pfad (`night.models`) oder, wie in einem
 *     Config-Objekt, jedes Glied als Schluessel (`night: { models: … }`).
 *   - Meldung: ihr Schluessel und ihr Wortlaut beider Sprachen aus den Texttabellen unter
 *     `kit/texte/` in Tests. Vom Wortlaut zaehlen die festen Stuecke zwischen den Platzhaltern
 *     ab `WORTLAUT_MINDESTLAENGE` Zeichen.
 *   - Anker: `<seite>#<anker>` in `docs/`, `kit/` und Tests, dazu `(#anker)` auf der Seite selbst.
 *
 * Dazu der Unterabschnitt im Plan und seine Zuordnung zu den Paketen (Issue #2985, Plan #2669 A2,
 * A4, A5, E1, E3): `festgeschriebenLesen` liest ihn, `pruefeFestgeschrieben` ist Gate P15, und
 * `festgeschriebenAbgleich` gleicht seine Stellen mit den Zeilen `Festgeschrieben:` der Pakete ab
 * — die Grundlage von `issue pinned-coverage`.
 *
 * Die Suche irrt bewusst in die sichere Richtung: Ein Kandidat zu viel kostet die Sitzung einen
 * Blick, eine fehlende Stelle eine Reparaturkarte (Kriterium 3 der Quelle #2657).
 *
 * QUELLE DER WAHRHEIT: Diese Datei wird im Kit-Repo (claude-workflow-kit) gepflegt.
 * Aenderungen ausschliesslich hier vornehmen, danach `node tools/sync-blobs.mjs`.
 */

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { SCHLUESSEL, deutscherPfad } from "./config-namen.mjs";
import { abschnittsTitel, kontextGrenzen, normalisiereZeilenenden, zerlegeAbschnitte } from "./dokumente.mjs";
import { erkenneMarker, erkennePflicht, leseMarker, markerName, pflichtWort, prozessSprache, ueberschriftName,
  ueberschriftZeile } from "./namen.mjs";

// Die Texte an den Menschen liegen unter kit/texte/board-festgeschrieben.mjs.
import { TEXTE } from "../texte/board-festgeschrieben.mjs";

export { TEXTE };

/** Ein festes Stueck eines Meldungstexts zaehlt erst ab dieser Laenge — kuerzere treffen zu viel. */
export const WORTLAUT_MINDESTLAENGE = 12;

const PLATZHALTER = /\{[A-Za-z_]\w*\}/g;

/** Der Text zu `schluessel` in `sprache`, Platzhalter ersetzt. */
function tIn(sprache, schluessel, werte = {}) {
  return TEXTE[sprache][schluessel].replaceAll(/\{([A-Za-z_]\w*)\}/g, (_, name) => String(werte[name]));
}

const t = (schluessel, werte) => tIn(prozessSprache(), schluessel, werte);

/** Ein Pfad in der Schreibweise der Config: Posix-Trenner, ohne fuehrendes `./`. */
function posix(pfad) {
  return pfad.replaceAll("\\", "/").replace(/^(?:\.\/)+/, "");
}

/** Ein Wert als Teil eines regulaeren Ausdrucks. */
function wortwoertlich(wert) {
  return wert.replaceAll(/[.*+?^${}()|[\]\\/]/g, String.raw`\$&`);
}

/** Eine Testdatei: `*.test.*` oder `*.spec.*`, gleich wo — Testhilfen zaehlen nicht. */
function istTest(pfad) {
  return /\.(?:test|spec)\.[cm]?[jt]sx?$/.test(pfad);
}

/** Die Dateien des Arbeitsstands: versioniert und uncommittet neu angelegt, wie die Verflechtung sie liest. */
async function arbeitsstand(wurzel) {
  const { imArbeitsstand } = await import("../checks/verflechtung.mjs");
  return imArbeitsstand(wurzel);
}

/** Die Zeilennummern (ab 1), in denen `regex` trifft. */
function trefferZeilen(text, regexe) {
  const zeilen = [];
  text.split("\n").forEach((zeile, i) => {
    if (regexe.some((regex) => regex.test(zeile))) zeilen.push(i + 1);
  });
  return zeilen;
}

/**
 * Prueft die Angaben, bevor gesucht wird. Liefert die erste Abweisung als Text oder `null`.
 *
 * @param {{ dateien?: string[], schluessel?: string[], meldungen?: string[], anker?: string[] }} angaben
 */
export function angabenPruefen({ dateien = [], schluessel = [], meldungen = [], anker = [] } = {}) {
  if (dateien.length + schluessel.length + meldungen.length + anker.length === 0) return t("ohneAngabe");
  const ohneSeite = anker.find((a) => !/^[^#\s]+#[^#\s]+$/.test(a));
  return ohneSeite === undefined ? null : t("ankerOhneSeite", { wert: ohneSeite });
}

// --- Einstellungen --------------------------------------------------------------------

/** Der englische Pfad zu einem deutschen Pfad der Tabelle; `null`, wenn er nicht darin steht. */
function englischerPfad(deutsch) {
  if (!Object.hasOwn(SCHLUESSEL, deutsch)) return null;
  const teile = deutsch.split(".");
  return teile.map((teil, i) => {
    const englisch = SCHLUESSEL[teile.slice(0, i + 1).join(".")] ?? teil.replace("[]", "");
    return teil.endsWith("[]") && !englisch.endsWith("[]") ? `${englisch}[]` : englisch;
  }).join(".");
}

/** Beide Namen einer Einstellung, der gegebene zuerst; ein unbekannter Name bleibt allein. */
export function einstellungsNamen(name) {
  const englisch = englischerPfad(name);
  if (englisch !== null) return [...new Set([name, englisch])];
  const deutsch = deutscherPfad(name);
  return deutsch === null ? [name] : [...new Set([name, deutsch])];
}

/**
 * Die Ausdruecke zu einem Namen: der ganze Pfad — ab zwei Gliedern frei im Text, ein einzelnes
 * Glied nur in Backticks, sonst traefe jedes gleichlautende Wort — und, je Glied, das Glied als
 * Schluessel eines Objekts. Eine Datei trifft, wenn der Pfad trifft oder jedes Glied als
 * Schluessel vorkommt.
 */
function einstellungsMuster(name) {
  const glieder = name.split(".").map((g) => g.replace("[]", ""));
  const pfad = glieder.length > 1
    ? new RegExp(String.raw`(?<![\w$])${wortwoertlich(name)}(?![\w$])`)
    : new RegExp(String.raw`\`${wortwoertlich(name)}\``);
  const alsSchluessel = glieder.map((g) => new RegExp(String.raw`(?<![\w$])["'\`]?${wortwoertlich(g)}["'\`]?\s*:`));
  return { pfad, alsSchluessel };
}

function trifftEinstellung(text, muster) {
  return muster.some(({ pfad, alsSchluessel }) => pfad.test(text) || alsSchluessel.every((regex) => regex.test(text)));
}

// --- Meldungen ------------------------------------------------------------------------

/** Der Ordner der Texttabellen: `kit/texte/` der Quelle, sonst die installierte Kopie. */
function texteOrdner(wurzel) {
  for (const ordner of ["kit/texte", ".claude/kit/texte"]) {
    if (existsSync(join(wurzel, ordner))) return ordner;
  }
  return null;
}

// --- Texttabellen statisch lesen (Issue #3010) ------------------------------------------
//
// Die Tabellen unter `kit/texte/` gehoeren zum untersuchten Projekt, und `kit/texte/` der Quelle
// hat Vorrang vor der installierten Kopie: Ein fremder Branch kann dort jede `.mjs`-Datei ablegen.
// Darum wird keine davon importiert. Gelesen wird ihr Quelltext, und nur Literale zaehlen:
// `export const NAME = <Wert>` mit Objekten, `Object.freeze(<Wert>)`, Zeichenketten in `"`, `'`
// oder Backticks ohne Platzhalter und deren Verkettung mit `+`. Jeder andere Ausdruck wird
// uebersprungen, nie ausgewertet.

const ESCAPES = { n: "\n", t: "\t", r: "\r", b: "\b", f: "\f", v: "\v", 0: "\0" };

/** Die Ziffern einer `\x`- oder `\u`-Folge ab `i`, oder `null`. */
function hexFolge(quelle, i, zeichen) {
  if (zeichen === "x") return /^[\da-fA-F]{2}/.exec(quelle.slice(i, i + 2));
  if (zeichen === "u") return /^(?:[\da-fA-F]{4}|\{[\da-fA-F]{1,6}\})/.exec(quelle.slice(i, i + 8));
  return null;
}

/** Der Wert einer Escape-Folge ab `i` (hinter dem Backslash) und die Stelle danach. */
function escapeLesen(quelle, i) {
  const zeichen = quelle[i];
  if (zeichen === "\n") return { text: "", weiter: i + 1 };
  if (zeichen === "\r") return { text: "", weiter: quelle[i + 1] === "\n" ? i + 2 : i + 1 };
  const hex = hexFolge(quelle, i + 1, zeichen);
  if (hex) return { text: String.fromCodePoint(Number.parseInt(hex[0].replaceAll(/[{}]/g, ""), 16)), weiter: i + 1 + hex[0].length };
  return { text: ESCAPES[zeichen] ?? zeichen, weiter: i + 1 };
}

/** Die Stelle hinter dem `}`, das den Platzhalter einer Vorlage ab `i` (hinter `${`) schliesst. */
function platzhalterEnde(quelle, i) {
  let tiefe = 1;
  for (let j = i; j < quelle.length; j += 1) {
    if (quelle[j] === "{") tiefe += 1;
    if (quelle[j] === "}") tiefe -= 1;
    if (tiefe === 0) return j + 1;
  }
  return quelle.length;
}

/**
 * Eine Zeichenkette ab dem oeffnenden `ende`-Zeichen an `start`. `wert` ist `null` bei einer
 * Vorlage mit Platzhalter; `weiter` ist `-1`, wenn die Zeichenkette nicht schliesst.
 */
function zeichenketteLesen(quelle, start, ende) {
  let wert = "";
  let platzhalter = false;
  let i = start + 1;
  while (i < quelle.length) {
    const zeichen = quelle[i];
    if (zeichen === ende) return { wert: platzhalter ? null : wert, weiter: i + 1 };
    if (zeichen === "\n" && ende !== "`") break;
    if (zeichen === "\\") {
      const escape = escapeLesen(quelle, i + 1);
      wert += escape.text;
      i = escape.weiter;
    } else if (ende === "`" && quelle.startsWith("${", i)) {
      platzhalter = true;
      i = platzhalterEnde(quelle, i + 2);
    } else {
      wert += zeichen;
      i += 1;
    }
  }
  return { wert: null, weiter: -1 };
}

/** Das Ende eines Kommentars ab `i`, oder `i`, wenn dort keiner beginnt. */
function kommentarEnde(quelle, i) {
  if (quelle.startsWith("//", i)) {
    const ende = quelle.indexOf("\n", i);
    return ende === -1 ? quelle.length : ende;
  }
  if (quelle.startsWith("/*", i)) {
    const ende = quelle.indexOf("*/", i + 2);
    return ende === -1 ? quelle.length : ende + 2;
  }
  return i;
}

/** Die Tokens des Quelltexts: `str` (Wert oder `null`), `name` und `zeichen`. Endet an einer offenen Zeichenkette. */
function tokens(quelle) {
  const liste = [];
  let i = 0;
  while (i < quelle.length) {
    const nachKommentar = kommentarEnde(quelle, i);
    const zeichen = quelle[i];
    if (nachKommentar !== i) {
      i = nachKommentar;
    } else if (/\s/.test(zeichen)) {
      i += 1;
    } else if (zeichen === "\"" || zeichen === "'" || zeichen === "`") {
      const { wert, weiter } = zeichenketteLesen(quelle, i, zeichen);
      if (weiter === -1) break;
      liste.push({ art: "str", wert });
      i = weiter;
    } else {
      const name = /^[\w$]+/.exec(quelle.slice(i, i + 200));
      liste.push(name ? { art: "name", wert: name[0] } : { art: "zeichen", wert: zeichen });
      i += name ? name[0].length : 1;
    }
  }
  return liste;
}

const UNLESBAR = Symbol("unlesbar");
const OEFFNEND = new Set(["(", "[", "{"]);
const SCHLIESSEND = new Set([")", "]", "}"]);

const istZeichen = (token, wert) => token?.art === "zeichen" && token.wert === wert;

/** Ueberspringt einen Ausdruck bis zum naechsten `,` oder zur schliessenden Klammer auf seiner Ebene. */
function ueberspringen(liste, ab) {
  let tiefe = 0;
  for (let i = ab; i < liste.length; i += 1) {
    const token = liste[i];
    if (token.art !== "zeichen") continue;
    if (tiefe === 0 && (token.wert === "," || SCHLIESSEND.has(token.wert))) return { wert: UNLESBAR, weiter: i };
    if (OEFFNEND.has(token.wert)) tiefe += 1;
    if (SCHLIESSEND.has(token.wert)) tiefe -= 1;
  }
  return { wert: UNLESBAR, weiter: -1 };
}

/** Zeichenketten, verkettet mit `+`; ein anderer Summand macht den Ausdruck unlesbar. */
function verkettungLesen(liste, i) {
  let wert = "";
  let j = i;
  for (;;) {
    if (liste[j]?.art !== "str" || liste[j].wert === null) return ueberspringen(liste, i);
    wert += liste[j].wert;
    j += 1;
    if (!istZeichen(liste[j], "+")) return { wert, weiter: j };
    j += 1;
  }
}

/** Ein Objektliteral ab `{` an `i`; Eintraege mit unlesbarem Wert fehlen. */
function objektLesen(liste, i) {
  const objekt = {};
  let j = i + 1;
  while (j < liste.length && !istZeichen(liste[j], "}")) {
    const schluessel = liste[j];
    const lesbar = (schluessel.art === "name" || (schluessel.art === "str" && schluessel.wert !== null)) && istZeichen(liste[j + 1], ":");
    const eintrag = lesbar ? wertLesen(liste, j + 2) : ueberspringen(liste, j);
    if (eintrag.weiter === -1) return eintrag;
    if (eintrag.wert !== UNLESBAR) {
      Object.defineProperty(objekt, schluessel.wert, { value: eintrag.wert, enumerable: true, writable: true, configurable: true });
    }
    j = eintrag.weiter;
    if (istZeichen(liste[j], ",")) j += 1;
    else if (!istZeichen(liste[j], "}")) return { wert: UNLESBAR, weiter: -1 };
  }
  return j < liste.length ? { wert: objekt, weiter: j + 1 } : { wert: UNLESBAR, weiter: -1 };
}

/** Ein Wert ab `i`: Objekt, `Object.freeze(<Wert>)` oder Zeichenkette; sonst `UNLESBAR`. */
function wertLesen(liste, i) {
  const token = liste[i];
  if (token === undefined) return { wert: UNLESBAR, weiter: -1 };
  if (istZeichen(token, "{")) return objektLesen(liste, i);
  if (token.art === "str") return verkettungLesen(liste, i);
  const freeze = token.wert === "Object" && istZeichen(liste[i + 1], ".") && liste[i + 2]?.wert === "freeze" && istZeichen(liste[i + 3], "(");
  if (!freeze) return ueberspringen(liste, i);
  const innen = wertLesen(liste, i + 4);
  if (innen.weiter === -1 || !istZeichen(liste[innen.weiter], ")")) return ueberspringen(liste, i);
  return { wert: innen.wert, weiter: innen.weiter + 1 };
}

/**
 * Die Werte der `export const`-Deklarationen einer Texttabelle, aus ihrem Quelltext gelesen und
 * nie ausgefuehrt. Je Deklaration ein Objekt oder eine Zeichenkette, `null`, wenn ihr Wert kein
 * Literal ist oder der Quelltext abbricht.
 *
 * @param {string} quelle
 * @returns {(object|string|null)[]}
 */
export function texttabellenLesen(quelle) {
  const liste = tokens(quelle);
  const werte = [];
  for (let i = 0; i + 3 < liste.length; i += 1) {
    const deklaration = liste[i].art === "name" && liste[i].wert === "export" && liste[i + 1].wert === "const"
      && liste[i + 2].art === "name" && istZeichen(liste[i + 3], "=");
    if (!deklaration) continue;
    const { wert, weiter } = wertLesen(liste, i + 4);
    werte.push(wert === UNLESBAR || weiter === -1 ? null : wert);
    if (weiter === -1) break;
  }
  return werte;
}

/** Der eigene Eintrag `name` eines gelesenen Objekts; `undefined` bei allem anderen. */
function eigenerEintrag(wert, name) {
  return wert !== null && typeof wert === "object" && Object.hasOwn(wert, name) ? wert[name] : undefined;
}

/** Je Sprache der Wortlaut des Schluessels aus allen Texttabellen des Ordners, statisch gelesen. */
function wortlauteVon(wurzel, ordner, schluessel) {
  const wortlaute = [];
  for (const name of readdirSync(join(wurzel, ordner)).filter((n) => n.endsWith(".mjs")).sort((x, y) => x.localeCompare(y))) {
    const quelle = leseText(wurzel, join(ordner, name));
    if (quelle === null) continue;  // eine Tabelle, die sich nicht lesen laesst, traegt keinen Wortlaut bei
    for (const tabelle of texttabellenLesen(quelle)) {
      for (const sprache of ["de", "en"]) {
        const vorlage = eigenerEintrag(eigenerEintrag(tabelle, sprache), schluessel);
        if (typeof vorlage === "string") wortlaute.push(vorlage);
      }
    }
  }
  return wortlaute;
}

const RANDZEICHEN = new Set(" \t\n.,:;!?—–-");

/** Ein Stueck ohne Leerraum und Satzzeichen an beiden Raendern. */
function ohneRand(stueck) {
  let anfang = 0;
  let ende = stueck.length;
  while (anfang < ende && RANDZEICHEN.has(stueck[anfang])) anfang += 1;
  while (ende > anfang && RANDZEICHEN.has(stueck[ende - 1])) ende -= 1;
  return stueck.slice(anfang, ende);
}

/** Die festen Stuecke eines Wortlauts ab der Mindestlaenge, ohne Satzzeichen am Rand. */
export function wortlautStuecke(vorlage) {
  return vorlage.split(PLATZHALTER).map(ohneRand).filter((stueck) => stueck.length >= WORTLAUT_MINDESTLAENGE);
}

// --- Die Suche ------------------------------------------------------------------------

/** Liest eine Datei als Text; `null`, wenn sie fehlt oder binaer ist. */
function leseText(wurzel, pfad) {
  try {
    const text = readFileSync(join(wurzel, pfad), "utf-8");
    return text.includes("\u0000") ? null : text;
  } catch {
    return null;
  }
}

/** Der Zustand einer Suche: Arbeitsstand, gelesene Texte, Stellen, Gesuchtes, Hinweise. */
function sucheBeginnen(wurzel, alle) {
  const texte = new Map();
  const stellen = new Map();
  const suche = {
    wurzel,
    alle,
    tests: alle.filter(istTest),
    gesucht: [],
    hinweise: [],
    stellen,
    text(pfad) {
      if (!texte.has(pfad)) texte.set(pfad, leseText(wurzel, pfad));
      return texte.get(pfad);
    },
    eintragen(pfad, art, bezug, zeilen) {
      const kennung = `${pfad}\u0000${bezug.art}\u0000${bezug.wert}`;
      if (!stellen.has(kennung)) stellen.set(kennung, { pfad, art, bezug, ...(zeilen ? { zeilen } : {}) });
    },
    /** Durchsucht `pfade` zeilenweise nach `regexe` und traegt jeden Treffer ein. */
    zeilenSuche(pfade, regexe, bezug, artVon) {
      for (const pfad of pfade) {
        const inhalt = suche.text(pfad);
        const zeilen = inhalt === null ? [] : trefferZeilen(inhalt, regexe);
        if (zeilen.length > 0) suche.eintragen(pfad, artVon(pfad), bezug, zeilen);
      }
    },
  };
  return suche;
}

/** Bausteine: die Tests, die eine Datei laden oder nennen, ueber die Verflechtung. */
async function bausteineSuchen(suche, dateien) {
  if (dateien.length === 0) return;
  const { verflechtungErheben } = await import("../checks/verflechtung.mjs");
  const tabelle = verflechtungErheben({ repoRoot: suche.wurzel });
  for (const baustein of dateien.map(posix)) {
    suche.gesucht.push({ art: "baustein", wert: baustein, begriffe: [baustein] });
    for (const [testdatei, { laedt, nennt }] of tabelle) {
      if (testdatei !== baustein && (laedt.includes(baustein) || nennt.includes(baustein))) {
        suche.eintragen(testdatei, "test", { art: "baustein", wert: baustein });
      }
    }
  }
}

/** Einstellungen: beide Namen in Tests, `docs/` und `templates/`. */
function einstellungenSuchen(suche, schluessel) {
  const orte = suche.alle.filter((p) => istTest(p) || /^(?:docs|templates|en\/templates)\//.test(p));
  for (const name of schluessel) {
    const namen = einstellungsNamen(name);
    suche.gesucht.push({ art: "einstellung", wert: name, begriffe: namen });
    const muster = namen.map(einstellungsMuster);
    const regexe = muster.flatMap(({ pfad, alsSchluessel }) => [pfad, ...alsSchluessel]);
    const treffend = orte.filter((pfad) => {
      const inhalt = suche.text(pfad);
      return inhalt !== null && trifftEinstellung(inhalt, muster);
    });
    suche.zeilenSuche(treffend, regexe, { art: "einstellung", wert: name }, (p) => (istTest(p) ? "test" : "text"));
  }
}

/** Meldungen: Schluessel und Wortlaut beider Sprachen, in Tests. */
function meldungenSuchen(suche, meldungen) {
  if (meldungen.length === 0) return;
  const ordner = texteOrdner(suche.wurzel);
  if (ordner === null) suche.hinweise.push(t("keineTexte"));
  for (const name of meldungen) {
    const wortlaute = ordner === null ? [] : wortlauteVon(suche.wurzel, ordner, name);
    if (ordner !== null && wortlaute.length === 0) suche.hinweise.push(t("meldungUnbekannt", { schluessel: name, ordner: `${ordner}/` }));
    const stuecke = [...new Set(wortlaute.flatMap(wortlautStuecke))];
    suche.gesucht.push({ art: "meldung", wert: name, begriffe: [name, ...stuecke] });
    const regexe = [
      new RegExp(String.raw`(?<![\w$])${wortwoertlich(name)}(?![\w$])`),
      ...stuecke.map((s) => new RegExp(wortwoertlich(s))),
    ];
    suche.zeilenSuche(suche.tests, regexe, { art: "meldung", wert: name }, () => "test");
  }
}

/** Anker: `<seite>#<anker>` in `docs/`, `kit/` und Tests, dazu `(#anker)` auf der Seite selbst. */
function ankerSuchen(suche, anker) {
  const orte = suche.alle.filter((p) => istTest(p) || /^(?:docs|kit)\//.test(p));
  const artVon = (p) => (istTest(p) ? "test" : "verweis");
  for (const roh of anker) {
    const [seite, marke] = roh.split("#");
    suche.gesucht.push({ art: "anker", wert: roh, begriffe: [roh] });
    const bezug = { art: "anker", wert: roh };
    const fremd = new RegExp(String.raw`(?<![\w.-])${wortwoertlich(seite)}(?:\.md|\.html)?#${wortwoertlich(marke)}(?![\w-])`);
    const eigen = new RegExp(String.raw`["(]#${wortwoertlich(marke)}(?![\w-])`);
    const eigeneSeite = `docs/${seite}.md`;
    suche.zeilenSuche(orte.filter((p) => p !== eigeneSeite), [fremd], bezug, artVon);
    suche.zeilenSuche(orte.filter((p) => p === eigeneSeite), [fremd, eigen], bezug, artVon);
  }
}

/**
 * Die Stellen, die ein Verhalten festschreiben, ueber die vier Wege aus Plan #2669 A3.
 *
 * @param {{ dateien?: string[], schluessel?: string[], meldungen?: string[], anker?: string[] }} angaben
 * @param {{ wurzel?: string }} [optionen]
 * @returns {Promise<{ stellen: { pfad: string, art: "test"|"text"|"verweis", bezug: { art: string, wert: string }, zeilen?: number[] }[],
 *   gesucht: { art: string, wert: string, begriffe: string[] }[], hinweise: string[] }>}
 */
export async function festgeschriebeneStellen({ dateien = [], schluessel = [], meldungen = [], anker = [] } = {}, { wurzel = process.cwd() } = {}) {
  const suche = sucheBeginnen(wurzel, await arbeitsstand(wurzel));
  await bausteineSuchen(suche, dateien);
  einstellungenSuchen(suche, schluessel);
  meldungenSuchen(suche, meldungen);
  ankerSuchen(suche, anker);
  const stellen = [...suche.stellen.values()].sort((a, b) =>
    a.pfad.localeCompare(b.pfad) || a.bezug.art.localeCompare(b.bezug.art) || a.bezug.wert.localeCompare(b.bezug.wert));
  return { stellen, gesucht: suche.gesucht, hinweise: suche.hinweise };
}

const ART_SCHLUESSEL = Object.freeze({ test: "artTest", text: "artText", verweis: "artVerweis" });
const BEZUG_SCHLUESSEL = Object.freeze({
  baustein: "bezugBaustein", einstellung: "bezugEinstellung", meldung: "bezugMeldung", anker: "bezugAnker",
});

/**
 * Die Zeilen fuer den Unterabschnitt `### Festgeschriebenes Verhalten` (Regel
 * `R-pinned-behavior`): zuerst `Gesucht nach:`, dann je Stelle eine Stellenzeile, deren letzter
 * Teil `<was gilt>` die Sitzung ausfuellt — oder `Keine Stelle gefunden.`.
 *
 * @param {{ stellen: object[], gesucht: { wert: string }[] }} ergebnis
 * @param {"de"|"en"} [sprache]
 */
export function stellenZeilen({ stellen, gesucht }, sprache = prozessSprache()) {
  const begriffe = gesucht.map((g) => g.wert).join("; ");
  const zeilen = [tIn(sprache, "gesuchtNach", { begriffe })];
  if (stellen.length === 0) return [...zeilen, tIn(sprache, "keineStelle")];
  for (const s of stellen) {
    zeilen.push(tIn(sprache, "stellenzeile", {
      pfad: s.pfad,
      art: tIn(sprache, ART_SCHLUESSEL[s.art]),
      bezug: tIn(sprache, BEZUG_SCHLUESSEL[s.bezug.art]),
      wert: s.bezug.wert,
    }));
  }
  return zeilen;
}

// --- Der Unterabschnitt im Plan (Issue #2985, Plan #2669 A2, A4) ----------------------

const [BETROFFENE_BEREICHE, AUFGABE] = abschnittsTitel("betroffeneBereiche", "aufgabe");
const FESTGESCHRIEBEN_KOPF = ueberschriftZeile("festgeschriebenesVerhalten", 3);
const VORGESCHICHTE_KOPF = ueberschriftZeile("vorgeschichte", 3);
const UNTERKOPF = /^ {0,3}###(?!#)/;
const LISTENZEILE = /^[ \t]*[-*+][ \t](.*)$/;
// Die Teile einer Zeile trennt ` — ` (auch ` – `), je mit genau einem Leerzeichen, wie das Kit sie schreibt.
const TRENNER = / [—–] /;
// Ein Dateipfad unter den Backtick-Token: mit Schraegstrich oder Dateiendung, wie I7 in geschuetzt.mjs.
const DATEIPFAD = /(?:\/)|(?:\.[a-z0-9]+$)/i;
const ART_WORT = /\b(test|text|verweis|reference)\b/gi;
const BEZUG_ANFANG = /^(?:bezug|concerns):\s*/i;
const BEZUG_ART = /^(?:baustein|einstellung|meldung|anker|building block|setting|message|anchor)\b\s*/i;

/** Ein Pfad ohne Backticks und ohne angehaengte Zeilennummer (`docs/prozess.md:443`). */
export function stellenPfad(roh) {
  return String(roh).trim().replaceAll("`", "").replace(/:\d+(?:[-–]\d+)?$/, "");
}

/** Die Backtick-Token eines Texts. */
function backtickToken(text) {
  return [...String(text).matchAll(/`([^`]+)`/g)].map((m) => m[1].trim()).filter(Boolean);
}

/** Die Pfade aus dem ersten Teil einer Stellenzeile: Backtick-Token, sonst durch Komma oder `und` getrennt. */
function pfadeAus(teil) {
  const token = backtickToken(teil);
  const roh = token.length > 0 ? token : teil.split(/,| und | and /);
  return [...new Set(roh.map(stellenPfad).filter((p) => p !== "" && !/\s/.test(p) && DATEIPFAD.test(p)))];
}

/** Die Werte des Bezugs, die eine Aufgabe woertlich nennen kann: Backtick-Token, sonst der Text hinter der Art. */
function bezugswerteAus(bezug) {
  const token = backtickToken(bezug);
  if (token.length > 0) return token;
  const rest = bezug.replace(BEZUG_ART, "").trim();
  return rest === "" ? [] : [rest];
}

/**
 * Eine Stellenzeile `- <Pfad> — <Test|Text|Verweis> — Bezug: <…> — <was gilt>` als Liste ihrer
 * Stellen, je Pfad eine; `null`, wenn ihr Pfad, Art oder Bezug fehlt. Nennt die Art mehrere
 * Woerter (`Text und Test`), gilt fuer eine Testdatei `test`, sonst die erste andere Art.
 */
export function stellenzeileLesen(zeile) {
  const inhalt = LISTENZEILE.exec(zeile)?.[1]?.trim();
  if (inhalt === undefined) return null;
  const teile = inhalt.split(TRENNER);
  if (teile.length < 3 || !BEZUG_ANFANG.test(teile[2])) return null;
  const pfade = pfadeAus(teile[0]);
  const arten = [...teile[1].matchAll(ART_WORT)].map((m) => (/^ref/i.test(m[1]) ? "verweis" : m[1].toLowerCase()));
  if (pfade.length === 0 || arten.length === 0) return null;
  const bezug = teile[2].replace(BEZUG_ANFANG, "").trim();
  const was = teile.slice(3).join(" — ").trim();
  const sonst = arten.find((a) => a !== "test") ?? "test";
  return pfade.map((pfad) => ({
    pfad,
    art: arten.includes("test") && (istTest(pfad) || arten.length === 1) ? "test" : sonst,
    bezug,
    bezugswerte: bezugswerteAus(bezug),
    was,
  }));
}

/** Die Zeilen des Unterabschnitts in den Betroffenen Bereichen, `null` ohne ihn; dazu, ob er vor der Vorgeschichte steht. */
function unterabschnitt(abschnitte) {
  const zeilen = abschnitte.find((a) => a.titel === BETROFFENE_BEREICHE)?.zeilen ?? [];
  const start = zeilen.findIndex((z) => FESTGESCHRIEBEN_KOPF.test(z));
  if (start < 0) return null;
  const ende = zeilen.findIndex((z, i) => i > start && UNTERKOPF.test(z));
  const vorgeschichte = zeilen.findIndex((z) => VORGESCHICHTE_KOPF.test(z));
  return { zeilen: zeilen.slice(start + 1, ende < 0 ? zeilen.length : ende), davor: vorgeschichte < 0 || start < vorgeschichte };
}

/**
 * Liest `### Festgeschriebenes Verhalten` aus den Abschnitten eines Plans (A2). `form` ist
 * `stellen`, `keineStelle`, `keineAenderung`, `fehlt` (kein Unterabschnitt) oder `ungueltig`
 * (keine der drei Formen); `stellen` traegt je Pfad eine Stelle, `falsch` die Listenzeilen, die
 * keine Stellenzeile sind, `davor`, ob er vor `### Vorgeschichte` steht.
 */
export function festgeschriebenLesen(abschnitte) {
  const teil = unterabschnitt(abschnitte);
  if (teil === null) return { form: "fehlt", stellen: [], falsch: [], davor: true };
  const zeilen = teil.zeilen.map((z) => z.trim()).filter((z) => z !== "");
  const marker = new Set(zeilen.map((z) => erkenneMarker(z)).filter(Boolean));
  const listen = zeilen.filter((z) => LISTENZEILE.test(z));
  const gelesen = listen.map((z) => ({ zeile: z, stellen: stellenzeileLesen(z) }));
  const stellen = gelesen.flatMap((g) => g.stellen ?? []);
  const falsch = gelesen.filter((g) => g.stellen === null).map((g) => g.zeile);
  let form = "ungueltig";
  if (marker.has("keineVerhaltensaenderung") && listen.length === 0 && !marker.has("keineStelle")) form = "keineAenderung";
  else if (marker.has("keineStelle") && marker.has("gesuchtNach") && listen.length === 0) form = "keineStelle";
  else if (marker.has("gesuchtNach") && stellen.length > 0 && !marker.has("keineStelle") && !marker.has("keineVerhaltensaenderung")) form = "stellen";
  return { form, stellen, falsch: form === "stellen" ? falsch : [], davor: teil.davor };
}

/**
 * Gate P15 (A4): die Verstoesse gegen `### Festgeschriebenes Verhalten`. Ob das Gate gilt — eine
 * Datei immer, eine Karte ab dem Stichtag —, entscheidet der Aufrufer wie bei F12.
 */
export function pruefeFestgeschrieben(abschnitte, sprache = prozessSprache()) {
  const namen = {
    bereiche: ueberschriftName("betroffeneBereiche", sprache),
    ueberschrift: ueberschriftName("festgeschriebenesVerhalten", sprache),
    vorgeschichte: ueberschriftName("vorgeschichte", sprache),
  };
  const formen = tIn(sprache, "p15Formen");
  const p15 = (meldung) => ({ gate: "P15", meldung });
  const gelesen = festgeschriebenLesen(abschnitte);
  if (gelesen.form === "fehlt") return [p15(tIn(sprache, "p15Fehlt", { ...namen, formen }))];
  const verstoesse = [];
  if (gelesen.form === "ungueltig") verstoesse.push(p15(tIn(sprache, "p15KeineForm", { ...namen, formen })));
  for (const zeile of gelesen.falsch) verstoesse.push(p15(tIn(sprache, "p15Zeile", { ...namen, zeile })));
  if (!gelesen.davor) verstoesse.push(p15(tIn(sprache, "p15Lage", namen)));
  return verstoesse;
}

// --- Die Zuordnung zu den Paketen (Issue #2985, Plan #2669 A5, E1, E3) ----------------

/** Die Zeilen `Festgeschrieben: <Pfad> — <Pflicht> — <was>` eines Pakets, je `{ pfad, pflicht, was }`. */
export function festgeschriebenZeilen(body) {
  const grenzen = kontextGrenzen(normalisiereZeilenenden(body));
  if (grenzen === null) return [];
  const kontext = normalisiereZeilenenden(body).slice(grenzen.start, grenzen.ende);
  return zerlegeAbschnitte(kontext).abschnitte.flatMap((a) => a.zeilen)
    .map((z) => leseMarker(z.trim()))
    .filter((m) => m?.sache === "festgeschrieben")
    .map((m) => {
      const [pfad = "", pflicht = "", ...was] = m.rest.trim().split(TRENNER);
      return { pfad: stellenPfad(pfad), pflicht: erkennePflicht(pflicht), was: was.join(" — ").trim() };
    })
    .filter((z) => z.pfad !== "");
}

/** Der Text unter `## Aufgabe`, Codebloecke eingeschlossen. */
function aufgabeText(body) {
  return zerlegeAbschnitte(body, { mitCode: true }).abschnitte.filter((a) => a.titel === AUFGABE).flatMap((a) => a.zeilen).join("\n");
}

/** Ob die Aufgabe den Pfad der Stelle oder einen ihrer Bezugswerte woertlich nennt. */
function nenntStelle(aufgabe, stelle) {
  return [stelle.pfad, ...stelle.bezugswerte].some((wert) => wert !== "" && aufgabe.includes(wert));
}

/** Das `<was>` einer neuen Zeile: der erste Satz von `<was gilt>`, sonst die Art. */
function wasKurz(stelle) {
  const satz = stelle.was.split(/(?<=\.)\s/)[0].trim();
  return satz === "" ? stelle.art : satz;
}

/**
 * Gleicht die Stellen des Plans mit den Zeilen `Festgeschrieben:` seiner Pakete ab (A5, E3).
 * `pakete` sind `{ id, body }`, aufsteigend nach Nummer. Eine Stelle gilt als vergeben, sobald ein
 * Paket ihren Pfad traegt. Fuer jede fehlende Stelle steht unter `vergabe`, was `--fix` schreibt:
 * `ändern` an das erste Paket, dessen Aufgabe Pfad oder Bezugswert woertlich nennt, `läuft mit` an
 * jedes weitere; ein Test ohne Treffer als `läuft mit` an jedes Paket, eine Text- oder
 * Verweis-Stelle ohne Treffer an keines (`ohneTreffer`).
 */
export function festgeschriebenAbgleich(planBody, pakete) {
  const gelesen = festgeschriebenLesen(zerlegeAbschnitte(planBody).abschnitte);
  const getragen = pakete.map((p) => ({ id: String(p.id), zeilen: festgeschriebenZeilen(p.body ?? ""), aufgabe: aufgabeText(p.body ?? "") }));
  const stellen = [];
  const vergabe = [];
  const ohneTreffer = [];
  const gesehen = new Set();
  for (const stelle of gelesen.stellen) {
    if (gesehen.has(stelle.pfad)) continue;
    gesehen.add(stelle.pfad);
    const traeger = getragen.flatMap((p) => p.zeilen.filter((z) => z.pfad === stelle.pfad).map((z) => ({ id: p.id, pflicht: z.pflicht })));
    stellen.push({ pfad: stelle.pfad, art: stelle.art, bezug: stelle.bezug, pakete: traeger });
    if (traeger.length > 0) continue;
    const treffer = getragen.filter((p) => nenntStelle(p.aufgabe, stelle));
    const was = wasKurz(stelle);
    if (treffer.length > 0) {
      treffer.forEach((p, i) => vergabe.push({ id: p.id, pfad: stelle.pfad, pflicht: i === 0 ? "aendern" : "laeuftMit", was }));
    } else if (stelle.art === "test") {
      getragen.forEach((p) => vergabe.push({ id: p.id, pfad: stelle.pfad, pflicht: "laeuftMit", was }));
    } else {
      ohneTreffer.push({ pfad: stelle.pfad, art: stelle.art, bezug: stelle.bezug });
    }
  }
  const ohnePaket = stellen.filter((s) => s.pakete.length === 0).map(({ pfad, art, bezug }) => ({ pfad, art, bezug }));
  return { form: gelesen.form, stellen, ohnePaket, vergabe, ohneTreffer };
}

/** Die Zeile `Festgeschrieben:` in der Sprache. */
export function festgeschriebenZeile({ pfad, pflicht, was }, sprache = prozessSprache()) {
  return `${markerName("festgeschrieben", sprache)} ${pfad} — ${pflichtWort(pflicht, sprache)} — ${was}`;
}

/**
 * Der Body mit den neuen Zeilen am Ende von `## Kontext`, nach einer Leerzeile, wenn die letzte
 * Zeile dort keine Zeile `Festgeschrieben:` ist. Ohne Kontext bleibt der Body, wie er ist (`null`).
 */
export function festgeschriebenEinfuegen(body, zeilen) {
  const text = normalisiereZeilenenden(body);
  const grenzen = kontextGrenzen(text);
  if (grenzen === null || zeilen.length === 0) return null;
  const kontext = text.slice(grenzen.start, grenzen.ende).trimEnd();
  const letzte = kontext.split("\n").at(-1);
  const trenner = erkenneMarker(letzte.trim()) === "festgeschrieben" ? "\n" : "\n\n";
  const rest = text.slice(grenzen.ende);
  return `${text.slice(0, grenzen.start)}${kontext}${trenner}${zeilen.join("\n")}\n${rest === "" ? "" : "\n"}${rest}`;
}
