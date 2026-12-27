// SPDX-License-Identifier: MIT
/**
 * board/geheimnisse.mjs — der Wert eines Zugangsschluessels erreicht keine Ausgabe des Kits
 * (Issue #3357, Plan #3348 E7, E8, Kriterium 11 von #3345).
 *
 * Herkunft: Die Musterliste entstand im Pro-Teil `audit` und liegt seit Issue #3649 E12 hier, in
 * Community und unter MIT, damit auch die Sicherheitspruefung sie nutzen kann. Das Audit und die
 * Aufnahme einer Fundliste importieren sie von hier; eine zweite Musterliste gibt es nicht.
 *
 * Die Rollen verbieten das Zitat; dieser Baustein ist die zweite Sicherung. `schwaerzen(text)`
 * ersetzt in jedem Text, bevor er in Zustand, Fundliste, Zusammenfassung, Meldung oder Protokoll
 * geht, diese Formen durch den festen Platzhalter `PLATZHALTER`:
 *
 * - private Schluesselbloecke (`-----BEGIN … PRIVATE KEY-----`), auch ohne Endzeile;
 * - bekannte Schluesselformen von Cloud- und Code-Diensten (AWS, GitHub, GitLab, Slack, Stripe,
 *   Google, Anthropic und OpenAI, npm) und JSON Web Tokens;
 * - der Wert einer Zuweisung an einen Namen, der auf Kennwort, Geheimnis, Token oder einen
 *   benannten Schluessel endet — in Anfuehrungszeichen immer, ohne sie nur mit einer Ziffer darin,
 *   damit `token: someVariable` gewoehnlicher Code bleibt;
 * - lange Zufallsfolgen ab 32 Zeichen: Hex mit genug Streuung, sonst Gross- und Kleinbuchstaben mit
 *   Ziffern und hoher Streuung. Eine Commit-Kennung (40 Zeichen Hex, klein) bleibt stehen, denn das
 *   Audit nennt seinen Stand.
 *
 * `schluesselformAn(zeile)` sagt allein, ob in einer Zeile ein Wert in Schluesselform steht; den Wert
 * gibt es nie zurueck (die Belegprobe eines Funds zu einem Zugangsschluessel, E7).
 *
 * QUELLE DER WAHRHEIT: Diese Datei wird im Kit-Repo (claude-workflow-kit) gepflegt.
 * Aenderungen ausschliesslich hier vornehmen, danach `node tools/sync-blobs.mjs`.
 */

/** Der feste Platzhalter fuer einen geschwaerzten Wert. */
export const PLATZHALTER = "[geschwärzt]";

/** Ein privater Schluesselblock mit Endzeile. */
const PRIVAT_BLOCK = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY(?: BLOCK)?-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY(?: BLOCK)?-----/g;
/** Der Anfang eines Blocks ohne Endzeile, mit den Zeilen in Base64 darunter. */
const PRIVAT_OFFEN = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY(?: BLOCK)?-----(?:\r?\n[A-Za-z0-9+/=]{16,})*/g;

/** Bekannte Schluesselformen; jede steht zwischen Zeichen, die nicht zu ihr gehoeren koennen. */
const FORMEN = Object.freeze([
  /(?:AKIA|ASIA|AGPA|AIDA|AROA|ANPA|ANVA|AIPA)[A-Z0-9]{16}/g,
  /gh[pousr]_[A-Za-z0-9]{30,}/g,
  /github_pat_\w{20,}/g,
  /glpat-[\w-]{20,}/g,
  /xox[abposr]-[A-Za-z0-9-]{10,}/g,
  /[sr]k_(?:live|test)_[A-Za-z0-9]{16,}/g,
  /AIza[\w-]{35}/g,
  /sk-(?:ant-|proj-)?[\w-]{20,}/g,
  /npm_[A-Za-z0-9]{36}/g,
  /eyJ[\w-]{8,}\.eyJ[\w-]{8,}\.[\w-]{8,}/g,
]);
const RAND_VOR = "(?<![A-Za-z0-9_-])";
const RAND_NACH = "(?![A-Za-z0-9_-])";
const FORMEN_MIT_RAND = Object.freeze(FORMEN.map((f) => new RegExp(`${RAND_VOR}${f.source}${RAND_NACH}`, "g")));

/** Die Enden eines Namens, dessen Wert geheim ist. */
const NAMEN_ENDEN = [
  "password", "passwort", "passwd", "pwd", "kennwort", "secret", "geheimnis", "token",
  "credentials?", "schluessel", "schlüssel", "(?:api|access|secret|private|signing|master|encryption)[_-]?key",
].join("|");
/**
 * Eine Zuweisung `<name> <op> <wert>`: Der Name endet auf eines der Enden, auch in Anfuehrungszeichen;
 * der Operator ist `=`, `:`, `:=` oder `=>`, nie ein Vergleich; der Wert steht in Anfuehrungszeichen
 * oder ohne sie bis zum Ende der Zeile, einem Komma, Semikolon oder Kommentar.
 */
const ZUWEISUNG = new RegExp(
  // eslint-disable-next-line regexp/no-super-linear-move -- quadratisch nur an langen Folgen aus `-` und `.`; ein engerer Anfang liesse Namen in Anfuehrungszeichen ungeschwaerzt
  String.raw`(?<![\p{L}\p{N}_])(?<kopf>(?<anf>["']?)[\p{L}\p{N}_.-]*?(?:${NAMEN_ENDEN})\k<anf>\s*(?<![=!<>:])(?:=>|:=|=|:)(?![=>])\s*)` +
    String.raw`(?:(?<q>["'\x60])(?<inhalt>(?:\\.|(?!\k<q>)[^\\\n])+)\k<q>|(?<bar>[^\s"'\x60$(){}\[\];,<>#]+)(?=[ \t]*(?:[#;,]|$)))`,
  "gimu",
);

/** Eine Folge, die eine Zufallsfolge sein kann. */
const KANDIDAT = /(?<![\w+/-])[\w+/-]{32,}={0,3}(?![\w+/=-])/g;
const HEX = /^(?:[0-9a-f]+|[0-9A-F]+)$/;
const COMMIT = /^[0-9a-f]{40}$/;

/** Die Streuung einer Folge in Bit je Zeichen (Shannon). */
function streuung(folge) {
  const anzahl = new Map();
  for (const z of folge) anzahl.set(z, (anzahl.get(z) ?? 0) + 1);
  let summe = 0;
  for (const n of anzahl.values()) {
    const p = n / folge.length;
    summe -= p * Math.log2(p);
  }
  return summe;
}

/** Die Folge ohne Trennzeichen am Anfang und ohne Trenn- und Fuellzeichen am Ende. */
function ohneRand(folge) {
  let anfang = 0;
  let ende = folge.length;
  while (anfang < ende && "-_/+".includes(folge[anfang])) anfang += 1;
  while (ende > anfang && "-_/+=".includes(folge[ende - 1])) ende -= 1;
  return folge.slice(anfang, ende);
}

/** Ob eine Folge ab 32 Zeichen eine Zufallsfolge ist. */
function zufaellig(folge) {
  const kern = ohneRand(folge);
  if (kern.length < 32) return false;
  if (HEX.test(kern)) return !COMMIT.test(kern) && streuung(kern) >= 3;
  const gemischt = /[a-z]/.test(kern) && /[A-Z]/.test(kern) && /\d/.test(kern);
  return gemischt && streuung(kern) >= 4;
}

/** Der Text mit dem Platzhalter an jeder Stelle, an der ein Wert in Schluesselform steht. */
export function schwaerzen(text) {
  let aus = text === null || text === undefined ? "" : String(text);
  aus = aus.replaceAll(PRIVAT_BLOCK, PLATZHALTER).replaceAll(PRIVAT_OFFEN, PLATZHALTER);
  for (const form of FORMEN_MIT_RAND) aus = aus.replaceAll(form, PLATZHALTER);
  aus = aus.replaceAll(ZUWEISUNG, (ganz, ...rest) => {
    const g = rest.at(-1);
    if (g.inhalt !== undefined) return g.inhalt === PLATZHALTER ? ganz : `${g.kopf}${g.q}${PLATZHALTER}${g.q}`;
    return /\d/.test(g.bar) ? `${g.kopf}${PLATZHALTER}` : ganz;
  });
  return aus.replaceAll(KANDIDAT, (folge) => (zufaellig(folge) ? PLATZHALTER : folge));
}

/** Ob in der Zeile ein Wert in Schluesselform steht; nur ja oder nein, nie der Wert. */
export function schluesselformAn(zeile) {
  const text = zeile === null || zeile === undefined ? "" : String(zeile);
  return text !== "" && schwaerzen(text) !== text;
}
