// SPDX-License-Identifier: MIT
/**
 * board/workflow-ausloeser.mjs — die Ausloeser der Workflows unter `.github/workflows/`, aus dem
 * Text gelesen (Issue #2464, Plan #2461 E2, E3).
 *
 * Der Parser stand bis Issue #2464 im Pro-Teil `./doctor.mjs` (Issue #2234, Plan #2231 E1) und
 * ist unveraendert hierher umgezogen: `push sicherung` ist Community und darf keinen Pro-Teil
 * laden (#1814). `doctor.mjs` importiert ihn von hier. Neu sind die Ausloeser, die das Sichern
 * zusaetzlich als Luecke zaehlt: `create`, ein Handstart ohne Zweigbedingung und ein
 * Pull-Request-Ausloeser, der den Zweig nicht als Quellzweig ausschliesst (Issue #3268).
 *
 * Der Teil liest nur Text, er liest keine Datei und ruft kein git; welche Fassung einer Datei
 * gilt, entscheidet der Aufrufer.
 *
 * Ein Teil von kit/board.mjs. Dieser Teil importiert nie aus dem Einstieg: Der Einstieg laedt
 * die Teile, ein Rueckimport waere ein Zyklus.
 *
 * QUELLE DER WAHRHEIT: Diese Datei wird im Kit-Repo (claude-workflow-kit) gepflegt.
 * Aenderungen ausschliesslich hier vornehmen, danach `node tools/sync-blobs.mjs`.
 */

/** Das Verzeichnis der Workflows, vom Projektverzeichnis aus. */
export const WORKFLOWS = ".github/workflows";

/** Eine Zeile ohne Kommentar: `#` am Anfang oder nach Leerraum, nicht in Anfuehrungszeichen. */
function ohneKommentar(zeile) {
  let quote = null;
  for (let i = 0; i < zeile.length; i += 1) {
    const z = zeile[i];
    if (quote) {
      if (z === quote) quote = null;
    } else if (z === '"' || z === "'") {
      quote = z;
    } else if (z === "#" && (i === 0 || /\s/.test(zeile[i - 1]))) {
      return zeile.slice(0, i).trimEnd();
    }
  }
  return zeile.trimEnd();
}

const einrueckung = (zeile) => zeile.length - zeile.trimStart().length;
const ohneQuotes = (wert) => (/^(["']).*\1$/.test(wert) ? wert.slice(1, -1) : wert);

/** Ein Skalar, der in YAML leer ist. */
const LEER = new Set(["", "null", "~"]);

/** Die Zeilen ohne Kommentare und Leerzeilen, je `{ einzug, inhalt }`. */
function zeilenVon(text) {
  return String(text).split(/\r?\n/).map(ohneKommentar).filter((z) => z.trim() !== "")
    .map((z) => ({ einzug: einrueckung(z), inhalt: z.trim() }));
}

/** Die Zeilen nach `start`, die tiefer eingerueckt sind als `einzug`. */
function unterblock(zeilen, start, einzug) {
  const block = [];
  for (let i = start + 1; i < zeilen.length && zeilen[i].einzug > einzug; i += 1) block.push(zeilen[i]);
  return block;
}

/** Eine Liste in Klammern; `null`, wenn der Wert keine ist. */
function klammerListe(wert) {
  if (!/^\[.*\]$/.test(wert)) return null;
  const innen = wert.slice(1, -1).trim();
  return innen === "" ? [] : innen.split(",").map((e) => ohneQuotes(e.trim()));
}

/** Ein schlichter Skalar, ohne Zeichen, die YAML anders liest (Anker, Mapping, Block). */
const schlicht = (wert) => !/^[&*{[|>!%@`]/.test(wert) && !/:\s/.test(wert);

/**
 * Der Wert eines Schluessels als Liste: in Klammern, als `- `-Zeilen darunter (auf gleicher oder
 * tieferer Einrueckung) oder als einzelner Wert. Wirft, wenn der Wert anders aussieht.
 */
function listeLesen(wert, folgende, einzug) {
  if (!LEER.has(wert)) {
    const liste = klammerListe(wert);
    if (liste) return { liste, verbraucht: 0 };
    if (schlicht(wert)) return { liste: [ohneQuotes(wert)], verbraucht: 0 };
    throw new Error("unlesbar");
  }
  const liste = [];
  let i = 0;
  while (i < folgende.length && folgende[i].einzug >= einzug && folgende[i].inhalt.startsWith("- ")) {
    const eintrag = folgende[i].inhalt.slice(2).trim();
    if (!schlicht(eintrag)) throw new Error("unlesbar");
    liste.push(ohneQuotes(eintrag));
    i += 1;
  }
  if (i < folgende.length && folgende[i].einzug > einzug) throw new Error("unlesbar");
  return { liste, verbraucht: i };
}

const FILTER = Object.freeze({ branches: "branches", "branches-ignore": "ignore", tags: "tags", "tags-ignore": "tagsIgnore" });

/** Der Unterblock von `push:`: die Filter, die anderen Schluessel (etwa `paths`) bleiben draussen. */
function pushFilter(block) {
  const push = { branches: null, ignore: null, tags: null, tagsIgnore: null };
  if (block.length === 0) return push;
  const einzug = block[0].einzug;
  for (let i = 0; i < block.length; i += 1) {
    const { einzug: e, inhalt } = block[i];
    // Tiefere Zeilen und `- `-Zeilen gehoeren zu einem Schluessel, den der Punkt nicht liest.
    if (e !== einzug || inhalt.startsWith("- ")) continue;
    const doppelpunkt = inhalt.indexOf(":");
    const schluessel = inhalt.slice(0, Math.max(doppelpunkt, 0)).trim();
    if (doppelpunkt < 0 || !/^[\w-]+$/.test(schluessel)) throw new Error("unlesbar");
    const wert = inhalt.slice(doppelpunkt + 1).trim();
    if (!Object.hasOwn(FILTER, schluessel)) continue;
    const { liste, verbraucht } = listeLesen(wert, block.slice(i + 1), einzug);
    push[FILTER[schluessel]] = liste;
    i += verbraucht;
  }
  return push;
}

const ALLE = Object.freeze({ branches: null, ignore: null, tags: null, tagsIgnore: null });

/**
 * Der Push-Ausloeser eines Workflows, zeilenweise gelesen (E1): `on: push`, `on: [push, …]`,
 * `on:`/`"on":` mit Unterblock `push:` oder als Liste von `- `-Zeilen, die Filter in Klammern
 * oder als `- `-Zeilen. `push` ist null, wenn der Workflow nicht beim Push ausloest, sonst je
 * Filter eine Liste oder null. Nennt der Block `on:` einen Push in einer anderen Form, ist er
 * nicht lesbar.
 */
export function pushAusloeser(text) {
  const zeilen = zeilenVon(text);
  const start = zeilen.findIndex((z) => z.einzug === 0 && /^(?:on|"on"|'on')\s*:/.test(z.inhalt));
  if (start < 0) return { lesbar: true, push: null };
  const wert = zeilen[start].inhalt.replace(/^(?:on|"on"|'on')\s*:\s*/, "");
  const block = unterblock(zeilen, start, 0);
  if (!/\bpush\b/.test([wert, ...block.map((z) => z.inhalt)].join("\n"))) return { lesbar: true, push: null };
  try {
    if (LEER.has(wert)) return { lesbar: true, push: pushImBlock(block) };
    const liste = klammerListe(wert) ?? (schlicht(wert) ? [wert] : null);
    if (!liste) throw new Error("unlesbar");
    return { lesbar: true, push: liste.includes("push") ? { ...ALLE } : null };
  } catch {
    return { lesbar: false, push: null };
  }
}

/** Der Push im Unterblock von `on:`, als `- `-Liste der Ereignisse oder als `push:` mit Filtern. */
function pushImBlock(block) {
  const einzug = block[0]?.einzug;
  const ereignisse = block.filter((z) => z.einzug === einzug);
  if (ereignisse.every((z) => z.inhalt.startsWith("- "))) {
    return ereignisse.some((z) => ohneQuotes(z.inhalt.slice(2).trim()) === "push") ? { ...ALLE } : null;
  }
  const i = block.findIndex((z) => z.einzug === einzug && /^push\s*:/.test(z.inhalt));
  if (i < 0) return null;
  const rest = block[i].inhalt.replace(/^push\s*:\s*/, "");
  if (rest === "{}") return { ...ALLE };
  if (!LEER.has(rest)) throw new Error("unlesbar");
  return pushFilter(unterblock(block, i, einzug));
}

/** Ein Muster von GitHub als regulaerer Ausdruck: `*` ohne `/`, `**` mit `/`, `?`, `+`, `[]` wie dort. */
function musterAusdruck(muster) {
  const quelle = muster.replaceAll(/[.^${}()|\\]/g, String.raw`\$&`).replaceAll(/\*\*|\*/g, (stern) => (stern === "**" ? ".*" : "[^/]*"));
  return new RegExp(`^${quelle}$`);
}

/** Trifft die Musterliste den Zweig? Das spaetere Muster gewinnt, ein fuehrendes `!` nimmt aus. */
function trifft(muster, zweig) {
  let ergebnis = false;
  for (const m of muster) {
    const aus = m.startsWith("!");
    if (musterAusdruck(aus ? m.slice(1) : m).test(zweig)) ergebnis = !aus;
  }
  return ergebnis;
}

/**
 * Loest ein Push auf `zweig` den Workflow aus? Ein Push-Block nur mit `tags`/`tagsIgnore`
 * erfasst keinen Zweig (A2).
 */
export function erfasst(push, zweig) {
  if (!push) return false;
  if (push.branches) return trifft(push.branches, zweig);
  if (push.ignore) return !trifft(push.ignore, zweig);
  return push.tags === null && push.tagsIgnore === null;
}

/** Steht der Zweig beim Namen in `branches` (A3)? Dann loest er dort mit Absicht aus. */
export function ausdruecklich(push, zweig) {
  return Array.isArray(push?.branches) && push.branches.includes(zweig);
}

// --- Ausloeser des Sicherns (Issue #2464, Plan #2461 E2) -------------------------------

/** Der Ausloeser einer Datei, die der Parser nicht lesen kann. */
export const UNLESBAR = "unlesbar";

/** Der Schluessel `name:` auf oberster Ebene, auch in Anfuehrungszeichen; `null`, wenn er fehlt. */
function obersterBlock(zeilen, name) {
  const muster = new RegExp(String.raw`^(["']?)${name}\1\s*:\s*`);
  const start = zeilen.findIndex((z) => z.einzug === 0 && muster.test(z.inhalt));
  if (start < 0) return null;
  return { wert: zeilen[start].inhalt.replace(muster, ""), block: unterblock(zeilen, start, 0) };
}

/** Der Name eines Schluessels in der Zeile, auch in Anfuehrungszeichen. Wirft, wenn sie keinen nennt. */
function schluesselVon(inhalt) {
  const treffer = /^(["']?)([\w-]+)\1\s*:/.exec(inhalt);
  if (!treffer) throw new Error("unlesbar");
  return treffer[2];
}

/**
 * Die Ereignisse des Blocks `on:`: als Einzelwert, in Klammern, als `- `-Zeilen oder als
 * Schluessel des Unterblocks. Ohne `on:` keine. Wirft, wenn der Block anders aussieht.
 */
function ereignisse(text) {
  const on = obersterBlock(zeilenVon(text), "on");
  if (!on) return [];
  if (!LEER.has(on.wert)) {
    const liste = klammerListe(on.wert) ?? (schlicht(on.wert) ? [ohneQuotes(on.wert)] : null);
    if (!liste) throw new Error("unlesbar");
    return liste;
  }
  const einzug = on.block[0]?.einzug;
  const oben = on.block.filter((z) => z.einzug === einzug);
  if (oben.every((z) => z.inhalt.startsWith("- "))) return oben.map((z) => ohneQuotes(z.inhalt.slice(2).trim()));
  return oben.map((z) => schluesselVon(z.inhalt));
}

/** Ein Block-Skalar (`|`, `>`, mit Zusatz `+`/`-`) als Wert. */
const BLOCK_SKALAR = /^[|>][+-]?$/;

/**
 * Die Bedingung `if:` je Job unter `jobs:`, `null` fuer einen Job ohne. Ohne `jobs:` oder mit
 * `jobs: {}` keine. Wirft, wenn der Block anders aussieht.
 */
function jobBedingungen(text) {
  return jobsVon(text).map((job) => job.bedingung);
}

/**
 * Die Bedingung `if:` eines Blocks auf der Ebene `tiefe` (eines Jobs oder eines Schritts), als
 * Einzelwert oder Block-Skalar; `null`, wenn sie fehlt oder leer ist.
 */
function bedingungIm(block, tiefe) {
  const j = block.findIndex((z) => z.einzug === tiefe && /^if\s*:/.test(z.inhalt));
  if (j < 0) return null;
  const wert = block[j].inhalt.replace(/^if\s*:\s*/, "");
  const roh = BLOCK_SKALAR.test(wert) ? unterblock(block, j, tiefe).map((z) => z.inhalt).join(" ") : ohneQuotes(wert);
  return roh.trim() === "" ? null : roh;
}

/**
 * Die Jobs unter `jobs:`, je `{ bedingung, block }` mit der Bedingung `if:` (`null` ohne) und den
 * Zeilen des Jobs. Ohne `jobs:` oder mit `jobs: {}` keine. Wirft, wenn der Block anders aussieht.
 */
function jobsVon(text) {
  const jobs = obersterBlock(zeilenVon(text), "jobs");
  if (!jobs || jobs.wert === "{}") return [];
  if (!LEER.has(jobs.wert)) throw new Error("unlesbar");
  const einzug = jobs.block[0]?.einzug;
  const liste = [];
  jobs.block.forEach((zeile, i) => {
    if (zeile.einzug !== einzug) return;
    schluesselVon(zeile.inhalt);
    const block = unterblock(jobs.block, i, einzug);
    liste.push({ bedingung: bedingungIm(block, block[0]?.einzug), block });
  });
  return liste;
}

/**
 * Die Teile eines Ausdrucks, getrennt am Operator `op` (`&&` oder `||`) auf oberster Ebene:
 * nicht in Klammern, nicht in Anfuehrungszeichen.
 */
function obersteTeile(ausdruck, op) {
  const teile = [];
  let tiefe = 0;
  let quote = false;
  let anfang = 0;
  for (let i = 0; i < ausdruck.length; i += 1) {
    const z = ausdruck[i];
    if (z === "'") quote = !quote;
    else if (!quote && z === "(") tiefe += 1;
    else if (!quote && z === ")") tiefe -= 1;
    else if (!quote && tiefe === 0 && ausdruck.startsWith(op, i)) {
      teile.push(ausdruck.slice(anfang, i).trim());
      anfang = i + op.length;
      i += op.length - 1;
    }
  }
  teile.push(ausdruck.slice(anfang).trim());
  return teile;
}

/** Ein Ausdruck ohne die Huelle `${{ … }}`. */
const ohneHuelle = (bedingung) => bedingung.trim().replace(/^\$\{\{([\s\S]*)\}\}$/, "$1").trim();

/** Ein Vergleich `github.ref == '<wert>'` oder `github.ref_name == '<wert>'`, in beiden Richtungen. */
const REF_VERGLEICH = /^(?:(github\.ref(?:_name)?)\s*==\s*'([^']*)'|'([^']*)'\s*==\s*(github\.ref(?:_name)?))$/;

/**
 * Legt die Bedingung `github.ref` oder `github.ref_name` auf einen der `zweige` fest? Das gilt
 * nur fuer ein reines Und auf oberster Ebene, von dem ein Glied genau so ein Vergleich ist; ein
 * Oder, eine Verneinung oder ein Vergleich in einer Funktion legt nichts fest.
 */
function legtZweigFest(bedingung, zweige) {
  const ausdruck = ohneHuelle(bedingung);
  if (obersteTeile(ausdruck, "||").length > 1) return false;
  return obersteTeile(ausdruck, "&&").some((glied) => {
    const treffer = REF_VERGLEICH.exec(glied);
    if (!treffer) return false;
    const feld = treffer[1] ?? treffer[4];
    const wert = treffer[2] ?? treffer[3];
    return zweige.some((zweig) => wert === (feld === "github.ref" ? `refs/heads/${zweig}` : zweig));
  });
}

// --- Pull-Request-Ausloeser (Issue #3268) -------------------------------------------------
//
// GitHub startet `pull_request` und `pull_request_target` bei jeder Aktualisierung des
// Quellzweigs eines offenen Pull Requests. Die Filter des Ereignisses (`branches`, `paths`,
// `types`) betreffen den Zielzweig, die Pfade und die Art; den Quellzweig nimmt keiner aus. Wer
// einen Pull Request vom Sicherungs- oder Uebertragungszweig anlegt, startet so den Workflow bei
// jedem weiteren Push dorthin auf ungeprueftem Stand. Ausgenommen ist der Zweig nur, wenn jeder Job
// eine Bedingung traegt, die ihn als Quellzweig ausschliesst.

/** Die Ereignisse, die bei einer Aktualisierung des Quellzweigs eines Pull Requests starten. */
const PR_EREIGNISSE = Object.freeze(["pull_request", "pull_request_target"]);

/** Der Quellzweig eines Pull Requests im Ausdruck. */
const QUELLZWEIG = String.raw`(?:github\.head_ref|github\.event\.pull_request\.head\.ref)`;
/** `<quellzweig> != '<wert>'`, in beiden Richtungen. */
const QUELL_UNGLEICH = new RegExp(String.raw`^(?:${QUELLZWEIG}\s*!=\s*'([^']*)'|'([^']*)'\s*!=\s*${QUELLZWEIG})$`);
/** `!startsWith(<quellzweig>, '<praefix>')`. */
const QUELL_PRAEFIX = new RegExp(String.raw`^!\s*startsWith\(\s*${QUELLZWEIG}\s*,\s*'([^']*)'\s*\)$`);

/**
 * Schliesst die Bedingung `zweig` als Quellzweig aus? Das gilt nur fuer ein reines Und auf oberster
 * Ebene, von dem ein Glied `github.head_ref != '<zweig>'` oder `!startsWith(github.head_ref,
 * '<praefix>')` mit einem Praefix des Zweigs ist (auch mit `github.event.pull_request.head.ref`).
 * GitHub vergleicht Zeichenketten ohne Ruecksicht auf Gross- und Kleinschreibung, darum auch hier.
 */
function nimmtQuellzweigAus(bedingung, zweig) {
  const ausdruck = ohneHuelle(bedingung);
  if (obersteTeile(ausdruck, "||").length > 1) return false;
  const klein = zweig.toLowerCase();
  return obersteTeile(ausdruck, "&&").some((glied) => {
    const ungleich = QUELL_UNGLEICH.exec(glied);
    if (ungleich) return (ungleich[1] ?? ungleich[2]).toLowerCase() === klein;
    const praefix = QUELL_PRAEFIX.exec(glied);
    return praefix !== null && klein.startsWith(praefix[1].toLowerCase());
  });
}

// --- Ein Pflichtjob, der laeuft und ablehnt (Issue #3466) -----------------------------------
//
// Ein uebersprungener Pflichtjob gilt bei GitHub als bestanden: Nimmt der Sammeljob, den die Regeln
// des Zielzweigs verlangen, den Quellzweig per Bedingung aus, umgeht ein Pull Request aus einem
// Zweig mit passendem Namen die Pruefung. Ein solcher Job laeuft darum immer und lehnt den Zweig in
// einem Schritt ab. Ausgenommen ist der Zweig dann, wenn jeder Schritt ihn per Bedingung ausnimmt
// oder nur ablehnt: ein `run:` aus nichts als `echo "<text>"` ohne `$`, Backtick, Backslash und
// `"` im Text und `exit <n>`, ohne weitere Schluessel als `name`, `id` und `if`. Was einen solchen
// Schritt Code laden lassen koennte, schliesst den Weg aus: `container`, `services`, `uses`, `env`
// und `defaults` am Job, `env` und `defaults` am Workflow.

/** Die Schluessel, die ein ablehnender Schritt tragen darf. */
const ABLEHNUNG_SCHLUESSEL = new Set(["name", "id", "if", "run"]);
/** Die Schluessel eines Jobs und des Workflows, die den Weg ueber die Schritte ausschliessen. */
const JOB_SPERREN = Object.freeze(["container", "services", "uses", "env", "defaults"]);
const WORKFLOW_SPERREN = Object.freeze(["env", "defaults"]);
/** Eine Zeile eines ablehnenden `run:`. */
const ABLEHNUNG_ZEILE = /^(?:echo\s+"[^"$`\\]*"|exit\s+\d+)$/;

/** Der Schluessel einer Zeile, `null` ohne. */
const schluesselOder = (inhalt) => /^(["']?)([\w-]+)\1\s*:/.exec(inhalt)?.[2] ?? null;

/**
 * Die Schritte unter `steps:` des Jobs (`block`, Schluessel auf `tiefe`), je als Zeilen mit dem
 * Schluessel des Eintrags auf eigener Zeile; `null`, wenn der Job keine Schritte als `- `-Liste traegt.
 */
function schritteVon(block, tiefe) {
  const s = block.findIndex((z) => z.einzug === tiefe && /^steps\s*:/.test(z.inhalt));
  if (s < 0 || !LEER.has(block[s].inhalt.replace(/^steps\s*:\s*/, ""))) return null;
  const zeilen = unterblock(block, s, tiefe);
  const kopf = zeilen[0]?.einzug;
  if (kopf === undefined || !zeilen[0].inhalt.startsWith("- ")) return null;
  const schritte = [];
  for (const zeile of zeilen) {
    if (zeile.einzug === kopf && zeile.inhalt.startsWith("- ")) {
      const rest = zeile.inhalt.slice(2).trim();
      schritte.push([{ einzug: kopf + 2, inhalt: rest }]);
    } else if (zeile.einzug > kopf) {
      schritte.at(-1).push(zeile);
    } else {
      return null;
    }
  }
  return schritte.map((zeilenDesSchritts) => ({ zeilen: zeilenDesSchritts, tiefe: kopf + 2 }));
}

/** Fuehrt der Schritt nur `echo "<text>"` und `exit <n>` aus, ohne weitere Schluessel? */
function lehntNurAb({ zeilen, tiefe }) {
  const oben = zeilen.filter((z) => z.einzug === tiefe);
  if (!oben.every((z) => ABLEHNUNG_SCHLUESSEL.has(schluesselOder(z.inhalt)))) return false;
  const r = zeilen.findIndex((z) => z.einzug === tiefe && schluesselOder(z.inhalt) === "run");
  if (r < 0) return false;
  const wert = zeilen[r].inhalt.replace(/^(["']?)run\1\s*:\s*/, "");
  const befehle = BLOCK_SKALAR.test(wert) ? unterblock(zeilen, r, tiefe).map((z) => z.inhalt) : [wert];
  return befehle.length > 0 && befehle.every((befehl) => ABLEHNUNG_ZEILE.test(befehl));
}

/**
 * Nimmt der Job `zweig` als Quellzweig aus? Am Job per Bedingung, oder ueber seine Schritte: Jeder
 * nimmt ihn per Bedingung aus oder lehnt nur ab, und weder Job noch Workflow (`sperrenOben`) tragen
 * einen Schluessel, der dabei Code laden koennte.
 */
function jobNimmtAus({ bedingung, block }, zweig, sperrenOben) {
  if (bedingung !== null && nimmtQuellzweigAus(bedingung, zweig)) return true;
  if (sperrenOben) return false;
  const tiefe = block[0]?.einzug;
  if (block.some((z) => z.einzug === tiefe && JOB_SPERREN.includes(schluesselOder(z.inhalt)))) return false;
  const schritte = schritteVon(block, tiefe);
  if (!schritte || schritte.length === 0) return false;
  return schritte.every((schritt) => {
    const wenn = bedingungIm(schritt.zeilen, schritt.tiefe);
    return (wenn !== null && nimmtQuellzweigAus(wenn, zweig)) || lehntNurAb(schritt);
  });
}

/**
 * Die Pull-Request-Ereignisse der `liste`, die `zweig` als Quellzweig starten koennen: jedes, solange
 * nicht jeder Job unter `jobs:` den Zweig ausschliesst, am Job oder ueber seine Schritte (Issue
 * #3466). Wirft, wenn der Text nicht lesbar ist.
 */
function pullRequestOffen(text, liste, zweig) {
  const offen = PR_EREIGNISSE.filter((ereignis) => liste.includes(ereignis));
  if (offen.length === 0) return [];
  const zeilen = zeilenVon(text);
  const sperrenOben = WORKFLOW_SPERREN.some((name) => obersterBlock(zeilen, name) !== null);
  const ausgenommen = jobsVon(text).every((job) => jobNimmtAus(job, zweig, sperrenOben));
  return ausgenommen ? [] : offen;
}

/** Wie `handstartOhneZweigbedingung`, wirft aber, wenn der Text nicht lesbar ist. */
function handstartOffen(text, zweige) {
  if (!ereignisse(text).includes("workflow_dispatch")) return false;
  return !jobBedingungen(text).every((bedingung) => bedingung !== null && legtZweigFest(bedingung, zweige));
}

/**
 * Springt der Workflow auf `create` an (als Schluessel, in der Liste `on: [push, create]` oder
 * als Einzelwert)? `create` kennt keinen Zweigfilter. Ein unlesbarer Block `on:` gilt als ja.
 */
export function createAusloeser(text) {
  try {
    return ereignisse(text).includes("create");
  } catch {
    return true;
  }
}

/**
 * Ist `workflow_dispatch` ein Ausloeser und traegt nicht jeder Job unter `jobs:` eine Bedingung
 * `if:`, die `github.ref` oder `github.ref_name` auf einen der `zweige` (Haupt- oder
 * Veroeffentlichungszweig) festlegt? Dann laesst sich der Workflow von Hand fuer jeden Zweig
 * starten. Ein unlesbarer Text gilt als ja.
 */
export function handstartOhneZweigbedingung(text, zweige) {
  try {
    return handstartOffen(text, zweige);
  } catch {
    return true;
  }
}

/** Die Luecken eines lesbaren Workflows; wirft, wenn er nicht lesbar ist. */
function lueckenVon(text, zweig, zweige) {
  const { lesbar, push } = pushAusloeser(text);
  if (!lesbar) throw new Error("unlesbar");
  const liste = ereignisse(text);
  const luecken = [];
  if (erfasst(push, zweig)) luecken.push("push");
  if (liste.includes("create")) luecken.push("create");
  if (handstartOffen(text, zweige)) luecken.push("workflow_dispatch");
  luecken.push(...pullRequestOffen(text, liste, zweig));
  return luecken;
}

/**
 * Die Workflows, die auf einen Push des Sicherungszweigs `zweig` anspringen oder ihn ausliefern
 * koennen (Plan #2461 E2): je `{ datei, text }` aus `dateien` (`text` null heisst unlesbar) und
 * je Luecke ein Eintrag `{ datei, ausloeser }`. Eine Luecke ist ein `push`, der den Zweig erfasst,
 * auch ohne Filter, ein `create`, ein `workflow_dispatch` ohne Zweigbedingung auf `ziele.main`
 * oder `ziele.production`, ein `pull_request` oder `pull_request_target`, solange nicht jeder Job
 * den Zweig als Quellzweig ausschliesst (Issue #3268), und eine unlesbare Datei (`UNLESBAR`). Jedes
 * andere Ereignis zaehlt nicht. Dieselbe Pruefung gilt fuer den Uebertragungszweig `transfer/<pushCheck.branch>-<rechner>`
 * (Issue #3241, Plan #3219 E3): Auf ihm liegen fertige, aber ungepruefte Karten, und ein
 * `branches-ignore` nur mit Haupt- und Veroeffentlichungszweig erfasst ihn.
 */
export function sicherungsLuecken(dateien, zweig, ziele) {
  const zweige = [ziele?.main, ziele?.production].filter(Boolean);
  return dateien.flatMap(({ datei, text }) => {
    try {
      if (text === null) throw new Error("unlesbar");
      return lueckenVon(text, zweig, zweige).map((ausloeser) => ({ datei, ausloeser }));
    } catch {
      return [{ datei, ausloeser: UNLESBAR }];
    }
  });
}
