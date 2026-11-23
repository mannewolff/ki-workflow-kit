// SPDX-License-Identifier: MIT
/**
 * board/reviewer-kopf.mjs — der Leser der Reviewer-Koepfe (Issue #2482, Plan #2481 E8). Der Kopf,
 * wie /issue-review ihn schreibt, deutsch wie englisch: '### Reviewer <n>: <rolle>, <modell>'.
 * kit/findings.mjs bucht daraus die Rolle der Funde, der Runner meldet je Kopf einen Vorgang
 * mit dem Modell. Liegt im Community-Teil, weil die Teile des Runners nur aus kit/night/ und
 * kit/board/ importieren; das Modul importiert nichts.
 *
 * QUELLE DER WAHRHEIT: Diese Datei wird im Kit-Repo (claude-workflow-kit) gepflegt.
 * Aenderungen ausschliesslich hier vornehmen, danach `node tools/sync-blobs.mjs`.
 */

// Der Kopf bis zum Doppelpunkt: das Wort, dann die Nummer. Die beiden Laeufe darin
// akzeptieren Verschiedenes und koennen einander darum nicht in die Quere kommen.
const REVIEWER_KOPF_RE = /^Reviewer[^\S\n]+\d+$/;

// Markdown-Dekoration, wie kit/findings.mjs sie abzieht: Listenmarke, Raute, Fett, Zitat.
const LISTE_VORN_RE = /^\s*(?:[-+*]|\d+[.)])\s+/;
const DEKO_VORN_RE = /^[\s>#*_]+/;
const DEKO_HINTEN_ZEICHEN = /[\s*_#]/;

/** Der Zeilentext ohne Markdown-Dekoration an beiden Enden. */
function kern(zeile) {
  let vorn = zeile;
  for (;;) {
    const kuerzer = vorn.replace(LISTE_VORN_RE, "").replace(DEKO_VORN_RE, "");
    if (kuerzer === vorn) break;
    vorn = kuerzer;
  }
  let ende = vorn.length;
  while (ende > 0 && DEKO_HINTEN_ZEICHEN.test(vorn[ende - 1])) ende -= 1;
  return vorn.slice(0, ende);
}

/**
 * Rolle und Modell eines Kopfs ohne Dekoration — `null`, wenn die Zeile keiner ist; ohne Komma
 * ist `modell` null, hinter einem Komma ohne Namen leer.
 */
function reviewerKopf(zeile) {
  const trenner = zeile.indexOf(":");
  if (trenner === -1) return null;
  if (!REVIEWER_KOPF_RE.test(zeile.slice(0, trenner).trimEnd())) return null;
  const rest = zeile.slice(trenner + 1);
  const komma = rest.indexOf(",");
  if (komma === -1) return { rolle: rest.trim(), modell: null };
  return { rolle: rest.slice(0, komma).trim(), modell: rest.slice(komma + 1).trim() };
}

/**
 * Die Rolle aus einem Reviewer-Kopf — `null`, wenn die Zeile keiner ist oder kein Komma traegt.
 *
 * In zwei Schritten statt in einem Ausdruck (S8786, Issue #877): In
 * `^Reviewer\s+\d+\s*:\s*([^,]+),` ueberlappten sich `\s*` und `[^,]+` hinter dem
 * Doppelpunkt — ein Leerzeichen ist kein Komma —, sodass eine Zeile ohne Komma jede
 * Aufteilung durchprobierte.
 */
export function reviewerRolle(zeile) {
  const kopf = reviewerKopf(zeile);
  return kopf === null || kopf.modell === null ? null : kopf.rolle;
}

/**
 * Die Reviewer-Koepfe eines Texts mit Zeilennummer, Rolle und Modell, in Textreihenfolge. Ein
 * Kopf ohne Modell steht mit `modell: null` da; ob er zaehlt, entscheidet der Aufrufer.
 */
export function reviewerKoepfe(text) {
  const koepfe = [];
  for (const [i, zeile] of text.split("\n").entries()) {
    const kopf = reviewerKopf(kern(zeile));
    if (kopf !== null) koepfe.push({ zeile: i + 1, ...kopf });
  }
  return koepfe;
}
