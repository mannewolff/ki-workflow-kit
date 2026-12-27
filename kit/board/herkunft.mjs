// SPDX-License-Identifier: MIT
/**
 * board/herkunft.mjs — ob ein Kommentar der Tafel vom Kit stammt (Issue #3934, Plan #3875 E4, E6).
 *
 * Kommentieren darf an der Tafel jeder. Handelt das Kit nach einem Kommentar, braucht es deshalb einen
 * Nachweis, dass er vom Kit stammt; diese Datei ist die eine Stelle dafuer. Den Nachweis fuehrt eine
 * Funktion `belegt(kommentar)`. Die des Trackers liefert `startauftragHerkunft()` (Issue #3860, #3862);
 * ohne sie gilt allein `vonKi: true`, das Feld der Aufgabentafel.
 *
 * Ohne Nachweis gilt ein Kommentar nie als Kommentar des Kits. Einen Rueckfall „kennzeichnet die Tafel
 * nichts, zaehlt jeder“ gibt es hier mit Absicht nicht: Auf GitHub und GitLab steuerte damit jeder das Kit.
 *
 * Eine Antwort, eine Freigabe oder ein Gespraechszug braucht mehr als „nicht vom Kit“: den Nachweis eines
 * berechtigten Menschen (`berechtigtBelegt`). Ihn fuehrt nur die Aufgabentafel.
 *
 * Ein Teil von kit/board.mjs. Er importiert nichts und fragt die Tafel nie selbst.
 *
 * QUELLE DER WAHRHEIT: Diese Datei wird im Kit-Repo (claude-workflow-kit) gepflegt.
 * Aenderungen ausschliesslich hier vornehmen, danach `node tools/sync-blobs.mjs`.
 */

/** Der Nachweis ohne Tracker: Die Tafel selbst schreibt den Kommentar dem Kit zu. */
export const vonKiBelegt = (kommentar) => kommentar?.vonKi === true;

/** Nur ein `true` belegt: Ein Nachweis, der versehentlich ein Promise liefert, liesse sonst jeden Kommentar gelten. */
const istVomKit = (kommentar, belegt) => belegt(kommentar) === true;

/** Die Kommentare, die nachweislich vom Kit stammen, in ihrer Folge; ohne Liste keiner. */
export const nurVomKit = (kommentare, belegt = vonKiBelegt) => (kommentare ?? []).filter((k) => istVomKit(k, belegt));

/** Die uebrigen Kommentare, also auch die ohne Angabe der Herkunft, in ihrer Folge; ohne Liste keiner. */
export const nichtVomKit = (kommentare, belegt = vonKiBelegt) => (kommentare ?? []).filter((k) => !istVomKit(k, belegt));

/**
 * Der Nachweis, dass ein berechtigter Mensch schrieb (Issue #3945, #4039): Die Tafel schreibt den Kommentar nicht
 * dem Kit zu, und eines von beidem gilt:
 *
 * - Sie nennt als Zugang den der App. Ihn haelt nur, wer im Projekt Kunde, Verwalter oder Eigentuemer ist; die
 *   Tafel prueft das bei jedem Schreiben.
 * - Der Kommentar entstand im Browser (`zugangArt` fehlt), und die Tafel belegt mit `verfasserBerechtigt: true`,
 *   dass ein solcher Mensch den vorliegenden Text schrieb. Kommentieren darf dort jedes Mitglied: Jeder andere
 *   Wert, ein fehlendes Feld und der Anzeigename belegen nichts.
 *
 * Bei einem anderen Zugang (`STANDARD`) zaehlt das Feld nicht: Darueber schreibt auch ein Programm im Namen des Menschen.
 */
export const berechtigtBelegt = (kommentar) => kommentar?.vonKi === false
  && (kommentar.zugangArt === "APP" || ((kommentar.zugangArt ?? null) === null && kommentar.verfasserBerechtigt === true));

/**
 * Was die Tafel an einem Kommentar zur Herkunft nennt, zum Durchreichen: `vonKi` und `verfasserBerechtigt` nur als
 * Wahrheitswert, `zugangArt` nur als Text; sonst fehlt das Feld. Ist die Art des Zugangs unlesbar, fehlt auch
 * `verfasserBerechtigt`: Der Kommentar gaelte sonst als im Browser geschrieben.
 */
export function herkunftAngaben(kommentar) {
  const { vonKi, zugangArt, verfasserBerechtigt } = kommentar ?? {};
  const zugangLesbar = typeof (zugangArt ?? "") === "string";
  return {
    ...(typeof vonKi === "boolean" ? { vonKi } : {}),
    ...(typeof zugangArt === "string" ? { zugangArt } : {}),
    ...(zugangLesbar && typeof verfasserBerechtigt === "boolean" ? { verfasserBerechtigt } : {}),
  };
}

/** Die Kommentare, die nachweislich ein berechtigter Mensch schrieb, in ihrer Folge; ohne Liste keiner. */
export const nurVomBerechtigten = (kommentare) => (kommentare ?? []).filter(berechtigtBelegt);

/**
 * Ob die Tafel an `kommentare` kennzeichnet, was das Kit schrieb (Issue #3898); ohne einen Kommentar sagt es die Art
 * des Zugangs, die nur eine solche Tafel nennt.
 */
export const herkunftGekennzeichnet = (tracker, kommentare) => (kommentare.length === 0 ? typeof tracker.zugangArt === "function" : kommentare.some((k) => typeof k.vonKi === "boolean"));
