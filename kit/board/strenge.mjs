// SPDX-License-Identifier: MIT
/**
 * board/strenge.mjs — die Strenge eines Projekts und was sie vorgibt (Issue #2105, Plan #2102
 * A1 bis A4, A11).
 *
 * Jedes Projekt hat eine Strenge `leicht`, `normal` oder `streng` (in der Datei `strictness`
 * mit `light`, `normal`, `strict`). Was sie beim Veroeffentlichen bedeutet, steht allein hier
 * (A2): `strengeVorgaben` liefert die wirksamen Schalter samt der Liste, wo das Projekt von
 * seiner Strenge abweicht. `checks.mjs`, `board.mjs`, die Skills, die Einrichtung und die App
 * lesen diese Ableitung, statt die Strenge selbst auszulegen. Intern heisst die Groesse
 * `strenge`, nie `stufe` — `stufe` ist die Pruefstufe paket/push/merge (A1).
 *
 * Erwartet wird die Config, wie der Bestand sie liest: mit deutschen Schluesseln und Werten
 * (`normalisiereConfig` aus config-namen.mjs).
 *
 * Dieses Modul importiert nur Node-Bordmittel, damit tools/sync-blobs.mjs es in
 * kit/settings.mjs einbetten kann wie config-namen.mjs.
 *
 * QUELLE DER WAHRHEIT: Diese Datei wird im Kit-Repo (claude-workflow-kit) gepflegt.
 * Aenderungen ausschliesslich hier vornehmen, danach `node tools/sync-blobs.mjs`.
 */

/** Die Strengen, von der mildesten zur strengsten. */
export const STRENGEN = Object.freeze(["leicht", "normal", "streng"]);

/** Die Strenge eines Projekts ohne Eintrag (Kriterium 9 aus #2100: bestehende Projekte). */
export const STRENGE_VORGABE = "normal";

/**
 * Je Schalter seine Werte, vom schwaechsten zum strengsten; daran misst `strengeVergleich` eine
 * Abschwaechung. `pruefer` (Zahl je Pruefstufe oder `null` fuer unveraendert) und
 * `auslieferungNachholen` (bool) stehen nicht darin: Die Prueferzahl vergleicht der Vergleich je
 * Stufe an ihrer wirksamen Zahl, `auslieferungNachholen` eigens.
 */
export const SCHALTER_WERTE = Object.freeze({
  pushUmfang: Object.freeze(["bereiche", "voll"]),
  mutation: Object.freeze(["aus", "bericht", "halt"]),
  guete: Object.freeze(["wie-eingerichtet", "pflicht"]),
  sicherheit: Object.freeze(["vor-auslieferung", "vor-push"]),
  codeReview: Object.freeze(["aus", "an"]),
});

const SCHALTER = ["pushUmfang", "mutation", "guete", "sicherheit", "codeReview", "pruefer", "auslieferungNachholen"];

/**
 * Die Schalter, die `strengeUebersteuerung` setzen kann. `pruefer` ist entfallen (Plan #2593 E5):
 * Die Prueferzahl steht nur noch bei der Pruefstufe, `reviewStufen.<stufe>.reviewer`.
 */
const UEBERSTEUERBAR = SCHALTER.filter((name) => name !== "pruefer");

/** Die Pruefstufen, deren Prueferzahl die Strenge vorgeben kann. */
const PRUEFER_STUFEN = ["fachlich", "plan"];

// SYNC: die Prueferzahlen aus REVIEW_STUFEN_DEFAULT in kit/board/issue-review.mjs — die
// Besetzung einer Stufe, die weder `reviewStufen` noch die Strenge setzt.
export const REVIEWER_VORGABE = Object.freeze({ fachlich: 2, plan: 2, issue: 1 });

/** Vorgaben je Strenge (A4). `mutation bericht` wirkt nur, wenn ein Mutationstest eingerichtet ist. */
const VORGABEN = Object.freeze({
  leicht: Object.freeze({
    pushUmfang: "bereiche",
    mutation: "aus",
    guete: "wie-eingerichtet",
    sicherheit: "vor-auslieferung",
    codeReview: "aus",
    pruefer: Object.freeze({ fachlich: 1, plan: 1 }),
    auslieferungNachholen: true,
  }),
  normal: Object.freeze({
    pushUmfang: "voll",
    mutation: "bericht",
    guete: "wie-eingerichtet",
    sicherheit: "vor-push",
    codeReview: "an",
    pruefer: null,
    auslieferungNachholen: false,
  }),
  streng: Object.freeze({
    pushUmfang: "voll",
    mutation: "halt",
    guete: "pflicht",
    sicherheit: "vor-push",
    codeReview: "an",
    pruefer: null,
    auslieferungNachholen: false,
  }),
});

const istObjekt = (w) => w !== null && typeof w === "object" && !Array.isArray(w);
const gleich = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const istPrueferzahl = (w) => Number.isInteger(w) && w >= 1;

/** Der Wert eines Uebersteuerungs-Schalters, wenn er gueltig ist; sonst `undefined`. */
function uebersteuert(name, wert) {
  if (name === "auslieferungNachholen") return typeof wert === "boolean" ? wert : undefined;
  return SCHALTER_WERTE[name].includes(wert) ? wert : undefined;
}

/** Die in `reviewStufen.<stufe>.reviewer` gesetzte Prueferzahl; sonst `null`. */
function gesetztePrueferzahl(config, stufe) {
  const zahl = config.reviewStufen?.[stufe]?.reviewer;
  return istPrueferzahl(zahl) ? zahl : null;
}

/**
 * Die wirksamen Vorgaben der Strenge eines Projekts (A2): `strenge`, `quelle` (`datei` oder
 * `vorgabe`), die Schalter `pushUmfang`, `mutation`, `guete`, `sicherheit`, `codeReview` (das
 * selbsttaetige Code-Review, Plan #2533 E8), `pruefer`, `auslieferungNachholen` und `abweichungen` — je Schalter, der von der Vorgabe der Strenge
 * abweicht, `{ schalter, vorgabe, wert, quelle }`. Ein unbekannter Wert gilt als Normal und steht
 * in `unbekannt`.
 *
 * Uebersteuerung nach A3: `reviewStufen.<stufe>.reviewer` setzt die Prueferzahl seiner Stufe, auch
 * in einem Block, der andere Stufen auslaesst (Plan #2593 E5); `pruefer` traegt dann je Stufe die
 * wirksame Zahl, Quelle `reviewStufen`. Ein `guete`-Eintrag an einem buildCheck misst, wie er
 * eingerichtet ist, in jeder Strenge. Mutationstest, Sicherheitspruefung und Code-Review schaltet in
 * Leicht allein ein Eintrag in `strengeUebersteuerung` wieder ein, nicht schon ein eingerichteter
 * `mutationCommand`. Ein Eintrag in `strengeUebersteuerung` schlaegt jede andere Quelle; ein
 * ungueltiger wirkt nicht, `strengeUebersteuerung.pruefer` gar nicht mehr (E5).
 */
export function strengeVorgaben(config) {
  const c = istObjekt(config) ? config : {};
  const roh = c.strenge;
  const bekannt = STRENGEN.includes(roh);
  const strenge = bekannt ? roh : STRENGE_VORGABE;
  const vorgabe = VORGABEN[strenge];
  const wirksam = { ...vorgabe };
  const quellen = {};

  if (vorgabe.pruefer !== null && PRUEFER_STUFEN.some((s) => gesetztePrueferzahl(c, s) !== null)) {
    wirksam.pruefer = Object.fromEntries(PRUEFER_STUFEN.map((s) => [s, gesetztePrueferzahl(c, s) ?? vorgabe.pruefer[s]]));
    quellen.pruefer = "reviewStufen";
  }
  const ueber = istObjekt(c.strengeUebersteuerung) ? c.strengeUebersteuerung : {};
  for (const name of UEBERSTEUERBAR) {
    const wert = uebersteuert(name, ueber[name]);
    if (wert === undefined) continue;
    wirksam[name] = wert;
    quellen[name] = "strengeUebersteuerung";
  }

  const abweichungen = SCHALTER.filter((name) => quellen[name] && !gleich(wirksam[name], vorgabe[name])).map((name) =>
    Object.freeze({ schalter: name, vorgabe: vorgabe[name], wert: wirksam[name], quelle: quellen[name] })
  );
  return Object.freeze({
    strenge,
    quelle: bekannt ? "datei" : "vorgabe",
    ...(roh !== undefined && !bekannt ? { unbekannt: roh } : {}),
    ...wirksam,
    pruefer: wirksam.pruefer === null ? null : Object.freeze({ ...wirksam.pruefer }),
    abweichungen: Object.freeze(abweichungen),
  });
}

/**
 * Die wirksame Prueferzahl einer Pruefstufe nach der Regel aus E5 (Plan #2593): gesetzt in
 * `reviewStufen.<stufe>.reviewer`, sonst die Zahl der Strenge, sonst `REVIEWER_VORGABE`.
 *
 * Fuer den Vergleich zaehlt dazwischen eine entfallene `strengeUebersteuerung.pruefer`, wie ein
 * alter Stand sie ungestrichen traegt: Bis zum Update galt sie, und ihr Umzug nach `reviewStufen`
 * mit derselben Zahl darf nicht als Absenkung erscheinen. Gelesen wird sie nur hier, nie in
 * `strengeVorgaben`. Sie senkte die Zahl nur, ueber `REVIEWER_VORGABE` wirkte sie nicht; so
 * uebertraegt sie auch das Update (Issue #2607).
 */
export function wirksamePrueferzahl(config, vorgaben, stufe) {
  const alt = istObjekt(config.strengeUebersteuerung?.pruefer) ? config.strengeUebersteuerung.pruefer[stufe] : undefined;
  return gesetztePrueferzahl(config, stufe)
    ?? (istPrueferzahl(alt) ? Math.min(alt, REVIEWER_VORGABE[stufe]) : null)
    ?? VORGABEN[vorgaben.strenge].pruefer?.[stufe]
    ?? REVIEWER_VORGABE[stufe];
}

function kommando(eintrag) {
  if (typeof eintrag === "string") return eintrag;
  return istObjekt(eintrag) ? eintrag.cmd : undefined;
}
const pruefungen = (config) => (Array.isArray(config.buildChecks) ? config.buildChecks : []).filter((e) => typeof kommando(e) === "string");
/** Das `kind` einer Pruefung unter seinem deutschen Namen `art`; ein bloßes Kommando hat keines. */
const artVon = (eintrag) => (istObjekt(eintrag) ? eintrag.art : undefined);
// SYNC: WERTE["buildChecks[].art"] in kit/board/config-namen.mjs — die Schreibweise der Art in der Datei.
const ART_DATEI = Object.freeze({ hinweis: "hint", mutation: "mutation" });
/** Die Art in der Schreibweise der Datei; keine Art ist `null`, eine unbekannte bleibt, wie sie ist. */
const artDatei = (art) => (art === undefined ? null : (ART_DATEI[art] ?? art));
/**
 * Haelt eine Pruefung dieser Art das Veroeffentlichen an? Nur `hinweis` nicht: Die Laufzeit wertet
 * einen Eintrag mit `art: "hinweis"` immer als bestanden (`bewerten` in kit/checks.mjs), gleich
 * welche Art er vorher trug. Jede andere Art, auch `mutation` und keine, haelt an (Issue #3467).
 */
const haeltAn = (art) => art !== "hinweis";
const marke = (block) =>(istObjekt(block) && typeof block.marke === "number" ? block.marke : null);

/** Hat der Stand noch etwas, das vor der Auslieferung nachzuholen waere? */
const nachzuholen = (v) => v.pushUmfang === "bereiche" || v.sicherheit === "vor-auslieferung" || v.mutation === "aus";

function schalterAbschwaechungen(alt, neu) {
  const liste = [];
  const quelleVon = (name) => neu.abweichungen.find((a) => a.schalter === name)?.quelle ?? "strenge";
  for (const [name, werte] of Object.entries(SCHALTER_WERTE)) {
    if (werte.indexOf(neu[name]) < werte.indexOf(alt[name])) {
      liste.push({ feld: name, alt: alt[name], neu: neu[name], quelle: quelleVon(name) });
    }
  }
  if (alt.auslieferungNachholen && !neu.auslieferungNachholen && nachzuholen(neu)) {
    liste.push({ feld: "auslieferungNachholen", alt: true, neu: false, quelle: quelleVon("auslieferungNachholen") });
  }
  return liste;
}

/** Je Pruefstufe eine Abschwaechung, wenn ihre wirksame Zahl sinkt, gleich aus welcher Quelle (E5). */
function besetzungsAbschwaechungen(altC, neuC, alt, neu) {
  const liste = [];
  for (const stufe of Object.keys(REVIEWER_VORGABE)) {
    const vorher = wirksamePrueferzahl(altC, alt, stufe);
    const nachher = wirksamePrueferzahl(neuC, neu, stufe);
    if (nachher < vorher) liste.push({ feld: `reviewStufen.${stufe}`, alt: vorher, neu: nachher });
  }
  return liste;
}

function pruefungsAbschwaechungen(altC, neuC) {
  const liste = [];
  const neuePruefungen = new Map(pruefungen(neuC).map((e) => [kommando(e), e]));
  for (const eintrag of pruefungen(altC)) {
    const cmd = kommando(eintrag);
    const nachher = neuePruefungen.get(cmd);
    if (!nachher) {
      liste.push({ feld: "buildChecks", alt: cmd, neu: null });
      continue;
    }
    // Von „haelt an“ auf „gibt nur einen Hinweis“ (Issue #3384, Plan #3376 E8), aus jeder
    // anhaltenden Art, auch aus `mutation` (Issue #3467): Die Oberflaeche verhindert diesen Wechsel,
    // eine direkte Aenderung der Datei nicht. Der Rueckweg schwaecht nichts ab. Genannt in der
    // Schreibweise der Datei.
    if (haeltAn(artVon(eintrag)) && !haeltAn(artVon(nachher))) {
      liste.push({ feld: "buildChecks[].kind", cmd, alt: artDatei(artVon(eintrag)), neu: artDatei(artVon(nachher)) });
    }
    const vorher = marke(eintrag.guete);
    if (vorher === null) continue;
    const jetzt = marke(nachher.guete);
    if (jetzt === null) liste.push({ feld: "buildChecks[].guete", cmd, alt: vorher, neu: null });
    else if (jetzt < vorher) liste.push({ feld: "buildChecks[].guete.marke", cmd, alt: vorher, neu: jetzt });
  }
  return liste;
}

const hatMutation = (c) => typeof c.mutationCommand === "string" && c.mutationCommand.trim() !== "";

function mutationsAbschwaechungen(altC, neuC) {
  const liste = [];
  const vorher = marke(altC.mutationGuete);
  const jetzt = marke(neuC.mutationGuete);
  if (vorher !== null && jetzt === null) liste.push({ feld: "mutationGuete", alt: vorher, neu: null });
  else if (vorher !== null && jetzt < vorher) liste.push({ feld: "mutationGuete.marke", alt: vorher, neu: jetzt });
  if (hatMutation(altC) && !hatMutation(neuC)) liste.push({ feld: "mutationCommand", alt: altC.mutationCommand, neu: neuC.mutationCommand ?? null });
  return liste;
}

/** Der Block `pacer` der normalisierten Config, leer ohne. */
export const taktgeberVon = (c) => (istObjekt(c?.taktgeber) ? c.taktgeber : {});

/** Ob das Vorhaben beim Anbieter laeuft (`hosting.mode: "provider"`, normalisiert `fernbetrieb.art`). */
export const istBeimAnbieter = (config) => config?.fernbetrieb?.art === "provider";

/**
 * Ob die Vorarbeit des Taktgebers im Projekt gilt (Issue #3591, Regel `R-pacer-preparation`), ueber
 * der normalisierten Config: nur mit dem Tracker `toolbox`, und dann beim Anbieter
 * (`hosting.mode: "provider"`) immer, sonst mit der Zustimmung `pacer.preparation`. Allein `true`
 * ist eine Zustimmung. Ob der Pro-Teil geladen ist, fragt der Aufrufer.
 */
export function vorarbeitGilt(config) {
  if (config?.issueTracker !== "toolbox") return false;
  return istBeimAnbieter(config) || taktgeberVon(config).vorarbeit === true;
}

/** Die Zustimmungen des Taktgebers, die nur ein Mensch erteilt. */
const ZUSTIMMUNGEN = Object.freeze(["stufe3", "vorarbeit", "nacharbeiten", "veroeffentlichen"]);

/**
 * Die Grenzen des Veroeffentlichens von selbst (Issue #4003, Plan #4000 E16): je Feld seine Vorgabe
 * und ob ein neuer Wert lockerer ist als der bisherige.
 */
// SYNC: die Vorgaben (`default`) dieser Felder in templates/workflow.config.schema.json.
const VEROEFFENTLICHEN_GRENZEN = Object.freeze({
  veroeffentlichenHoechstzahl: Object.freeze({ vorgabe: 2, lockerer: (alt, neu) => neu > alt }),
  veroeffentlichenRuheMinuten: Object.freeze({ vorgabe: 10, lockerer: (alt, neu) => neu < alt }),
});

/**
 * Die Zustimmungen zum selbsttaetigen Umsetzen freigegebener Aufgaben (`pacer.stage3`, intern
 * `taktgeber.stufe3`, Issue #3506) und zur Vorarbeit (`pacer.preparation`, intern
 * `taktgeber.vorarbeit`, Issue #3591) und dazu, technische Nacharbeiten selbst freizugeben
 * (`pacer.followUps`, intern `taktgeber.nacharbeiten`, Issue #3784), und zum Veroeffentlichen von
 * selbst (`pacer.publish`, intern `taktgeber.veroeffentlichen`, Issue #4003) gibt nur ein Mensch: Das Kit
 * nimmt allein `true` als Zustimmung. Ihr Einschalten zaehlt darum wie eine Abschwaechung — der Hook write-check und das
 * Commit-Gate halten es an, die Einstellungen verlangen eine Bestaetigung. Das Ausschalten ist keine.
 * Ebenso zaehlt jedes Vorverlegen des Zeitpunkts der Zustimmung (`vorverlegung`) und jedes Lockern
 * der Grenzen des Veroeffentlichens (`gelockerteGrenzen`).
 */
function zustimmungsAbschwaechungen(altC, neuC) {
  const alt = taktgeberVon(altC);
  const neu = taktgeberVon(neuC);
  return [
    ...ZUSTIMMUNGEN.filter((z) => alt[z] !== true && neu[z] === true).map((z) => ({ feld: `taktgeber.${z}`, alt: false, neu: true })),
    ...vorverlegung(alt, neu),
    ...gelockerteGrenzen(alt, neu),
  ];
}

/**
 * Eine hoehere Hoechstzahl je Tag und eine kuerzere Wartezeit, solange das Veroeffentlichen von selbst
 * vorher und nachher eingeschaltet ist (Issue #4003, Plan #4000 E16): Beide bremsen den Kreis aus
 * Nacharbeit und Veroeffentlichen. Ein fehlender Wert gilt als seine Vorgabe. Schaltet dieselbe
 * Aenderung erst ein, steht schon die Zustimmung als Abschwaechung.
 */
function gelockerteGrenzen(alt, neu) {
  if (alt.veroeffentlichen !== true || neu.veroeffentlichen !== true) return [];
  return Object.entries(VEROEFFENTLICHEN_GRENZEN).flatMap(([name, { vorgabe, lockerer }]) => {
    const wert = (t) => (typeof t[name] === "number" ? t[name] : vorgabe);
    return lockerer(wert(alt), wert(neu)) ? [{ feld: `taktgeber.${name}`, alt: wert(alt), neu: wert(neu) }] : [];
  });
}

/**
 * Das Vorverlegen von `pacer.preparationSince` (Issue #3591, Plan #3581 E1, E17): Es machte aeltere
 * Ideen zu neuen, die der Taktgeber von selbst klaert. Fehlt der bisherige Wert, gilt der erste
 * Durchgang mit Zustimmung; ein nachgetragener Zeitpunkt liegt davor und zaehlt ebenso. Ausgenommen
 * ist der Zeitpunkt, den das Einschalten selbst mitbringt: Dort steht schon die Zustimmung als
 * Abschwaechung.
 */
function vorverlegung(alt, neu) {
  const zeit = (t) => (typeof t.vorarbeitSeit === "string" ? Date.parse(t.vorarbeitSeit) : Number.NaN);
  const vorher = zeit(alt);
  const jetzt = zeit(neu);
  if (Number.isNaN(jetzt) || jetzt >= vorher) return [];
  const eingeschaltet = alt.vorarbeit !== true && neu.vorarbeit === true;
  if (Number.isNaN(vorher) && eingeschaltet) return [];
  return [{ feld: "taktgeber.vorarbeitSeit", alt: alt.vorarbeitSeit ?? null, neu: neu.vorarbeitSeit }];
}

/**
 * Vergleicht zwei Stande der Config (A11):`richtung` (`steigt`, `sinkt` oder `gleich`, nach der
 * Strenge allein) und `abschwaechungen` — je Abschwaechung `{ feld, alt, neu }`, bei einem
 * Schalter dazu `quelle`. Abgeschwaecht sind eine gesunkene Strenge, ein milderer wirksamer
 * Schalter (gleich ob ueber die Strenge oder `strengeUebersteuerung`), eine Pruefstufe mit
 * weniger wirksamen Pruefern (`reviewStufen.<stufe>`, Plan #2593 E5), eine
 * gesenkte oder entfernte Marke (`buildChecks[].guete`, `mutationGuete`), ein entfernter
 * `mutationCommand`, jede entfernte Pruefung aus `buildChecks` und jede Pruefung, die von „haelt
 * an“ — ohne `kind` oder mit `mutation` — auf „gibt nur einen Hinweis“ wechselt
 * (`buildChecks[].kind`, Issue #3384, #3467), dazu das Einschalten der Zustimmung zum
 * selbsttaetigen Umsetzen (`taktgeber.stufe3`, Issue #3506) oder zur Vorarbeit
 * (`taktgeber.vorarbeit`) und das Vorverlegen ihres Zeitpunkts (`taktgeber.vorarbeitSeit`, Issue #3591)
 * sowie das Einschalten der Nacharbeiten (`taktgeber.nacharbeiten`, Issue #3784) und des
 * Veroeffentlichens von selbst (`taktgeber.veroeffentlichen`) und das Lockern seiner Grenzen
 * (`taktgeber.veroeffentlichenHoechstzahl`, `taktgeber.veroeffentlichenRuheMinuten`, Issue #4003).
 */
export function strengeVergleich(alt, neu) {
  const altC = istObjekt(alt) ? alt : {};
  const neuC = istObjekt(neu) ? neu : {};
  const vorher = strengeVorgaben(altC);
  const nachher = strengeVorgaben(neuC);
  const rang = STRENGEN.indexOf(nachher.strenge) - STRENGEN.indexOf(vorher.strenge);
  let richtung = "gleich";
  if (rang > 0) richtung = "steigt";
  else if (rang < 0) richtung = "sinkt";
  const abschwaechungen = [
    ...(rang < 0 ? [{ feld: "strenge", alt: vorher.strenge, neu: nachher.strenge }] : []),
    ...schalterAbschwaechungen(vorher, nachher),
    ...besetzungsAbschwaechungen(altC, neuC, vorher, nachher),
    ...pruefungsAbschwaechungen(altC, neuC),
    ...mutationsAbschwaechungen(altC, neuC),
    ...zustimmungsAbschwaechungen(altC, neuC),
  ];
  return { richtung, abschwaechungen };
}

/**
 * Eine Abschwaechung aus `strengeVergleich` als Zeile, etwa `strenge: streng -> leicht` oder
 * `buildChecks[].guete.marke (npm test): 80 -> 50`; Hook und Commit-Gate nennen sie so (A11).
 */
export function abschwaechungText({ feld, cmd, alt, neu }) {
  const wert = (w) => (w !== null && typeof w === "object" ? JSON.stringify(w) : String(w));
  const kommando = cmd === undefined ? "" : ` (${cmd})`;
  return `${feld}${kommando}: ${wert(alt)} -> ${wert(neu)}`;
}

// SYNC: WERTE.strenge in kit/board/config-namen.mjs — die Schreibweise der Strenge in der Datei.
const DATEI_WERT = Object.freeze({ leicht: "light", normal: "normal", streng: "strict" });

/**
 * Der Vermerk eines Wechsels fuer die Commit-Nachricht (A10): `Strenge: <alt> -> <neu> (<Urheber>)`,
 * die Strenge in der Schreibweise der Datei. `null`, wenn sich die Strenge nicht aendert und nichts
 * abgeschwaecht wird; eine Abschwaechung bei gleicher Strenge traegt die Zeile ebenfalls, weil das
 * Commit-Gate sie fuer jede Abschwaechung verlangt (A11). Ohne Urheber steht `?` in der Klammer.
 */
export function strengeVermerk(alt, neu, urheber) {
  const { richtung, abschwaechungen } = strengeVergleich(alt, neu);
  if (richtung === "gleich" && abschwaechungen.length === 0) return null;
  const wert = (c) => DATEI_WERT[strengeVorgaben(c).strenge];
  const name = String(urheber ?? "").trim() || "?";
  return `Strenge: ${wert(alt)} -> ${wert(neu)} (${name})`;
}

const ZEILE = Object.freeze({
  de: Object.freeze({ titel: "Strenge", leicht: "Leicht", normal: "Normal", streng: "Streng" }),
  en: Object.freeze({ titel: "Strictness", leicht: "Light", normal: "Normal", streng: "Strict" }),
});

/** Die Anzeigezeile der Strenge, `Strenge: Leicht` oder `Strictness: Light`; sonst Deutsch. */
export function strengeZeile(vorgaben, sprache) {
  const texte = ZEILE[sprache] ?? ZEILE.de;
  return `${texte.titel}: ${texte[vorgaben?.strenge] ?? texte[STRENGE_VORGABE]}`;
}
