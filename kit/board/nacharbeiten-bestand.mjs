// SPDX-License-Identifier: MIT
/**
 * board/nacharbeiten-bestand.mjs — der Bestand der Auftragstreue bekommt nach dem Update sein neues
 * Label (Issue #3786, Plan #3782, Anforderung #3421 Kriterium 12).
 *
 * `ordneBestandUm(tracker)` liest die offenen Karten (Backlog, Ready, In progress, In review; nicht
 * Done, nicht archiviert) und ordnet um:
 * - Titel `Auftragstreue: …` (nach dem Art-Praefix) mit `kit:review-finding` bekommt `kit:fidelity-finding`
 *   statt des alten Labels — zuerst das neue, dann wird das alte abgenommen, damit eine Karte nach einem
 *   Fehler nie ohne Kennzeichen dasteht;
 * - `[Task]` mit Titel `Sicherheit: …` ohne `kit:security-finding` bleibt, wie sie ist, und steht mit
 *   Grund unter `uebersprungen` (Issue #3816): Das Label ist der Nachweis, mit dem der Taktgeber eine
 *   Nacharbeit selbst freigibt. Titel und Text kann jeder mit Schreibrecht an der Karte setzen, und einen
 *   Buchungsnachweis der Sicherheitspruefung samt gepruefter Fassung gibt es fuer Altkarten nicht. Das
 *   Label setzt nur die Buchung selbst (kit/board/sicherheit.mjs); eine Altkarte gibt der Mensch frei.
 * Eine Karte, die das neue Label schon traegt, wird uebersprungen; ein zweiter Aufruf aendert nichts.
 * Ein Fehler am Board bricht nicht ab, er steht im Ergebnis `{ umgeordnet, uebersprungen, fehler }`.
 *
 * Der Installer ruft das Kommando `issue relabel-findings` der eben eingespielten Kopie auf, in
 * Community wie in Pro: Code in kit/board/update.mjs liefe im ausliefernden Update noch in der alten
 * Kopie und in Community gar nicht.
 *
 * QUELLE DER WAHRHEIT: Diese Datei wird im Kit-Repo (claude-workflow-kit) gepflegt.
 * Aenderungen ausschliesslich hier vornehmen, danach `node tools/sync-blobs.mjs`.
 */

import { erkenneLabel, erkennePraefix, labelName } from "./namen.mjs";

/** Die offenen Spalten; Done und archivierte Karten liest der Bestand nicht. */
const OFFEN = ["backlog", "ready", "in_progress", "in_review"];

/** Die Titelanfaenge ohne Art-Praefix (befundTitel, Kennung der Auftragstreue); sie waehlen aus und belegen keine Herkunft. */
const SICHERHEIT = "Sicherheit:";
const AUFTRAGSTREUE = "Auftragstreue:";

const ohneArtPraefix = (titel) => String(titel ?? "").replace(/^\s*\[[^\]]+\]\s*/, "");
const labelsAus = (karte) => (karte?.labels ?? []).map((l) => (typeof l === "string" ? l : l?.name)).filter(Boolean);
const mitSache = (labels, sache) => labels.find((l) => erkenneLabel(l) === sache) ?? null;
const grundAus = (e) => String(e?.message ?? e).trim().split("\n").pop() || "unbekannter Fehler";

/**
 * Was mit einer Karte geschehen soll: `null` (nicht betroffen), `{ uebersprungen: grund }` oder
 * `{ setzen, abnehmen? }`.
 */
export function umordnung(karte) {
  const titel = ohneArtPraefix(karte?.title);
  const labels = labelsAus(karte);
  if (titel.startsWith(AUFTRAGSTREUE)) {
    if (mitSache(labels, "fidelityFinding")) return { uebersprungen: `traegt schon ${labelName("fidelityFinding")}` };
    const alt = mitSache(labels, "reviewFinding");
    return alt ? { setzen: labelName("fidelityFinding"), abnehmen: alt } : null;
  }
  if (titel.startsWith(SICHERHEIT) && erkennePraefix(karte?.title) === "task") {
    if (mitSache(labels, "securityFinding")) return { uebersprungen: `traegt schon ${labelName("securityFinding")}` };
    // Nie setzen: Aus einem frei schreibbaren Titel wuerde sonst eine Freigabeberechtigung (Issue #3816).
    return { uebersprungen: `Herkunft nicht belegt, der Titel allein genuegt nicht fuer ${labelName("securityFinding")}` };
  }
  return null;
}

/** Setzt das neue Label und nimmt das alte ab; ein Fehler steht als `{ fehler }`, sonst der Eintrag fuer `umgeordnet`. */
async function zugAusfuehren(tracker, karte, zug) {
  const id = String(karte.id);
  const schritte = [[zug.setzen, "add"], ...(zug.abnehmen ? [[zug.abnehmen, "remove"]] : [])];
  for (const [name, aktion] of schritte) {
    try {
      await tracker.labelIssue(id, name, aktion); // eslint-disable-line no-await-in-loop -- NOSONAR: erst das neue Label, dann das alte
    } catch (e) {
      return { fehler: { id, grund: `${name}: ${grundAus(e)}` } };
    }
  }
  return { umgeordnet: { id, titel: karte.title, gesetzt: zug.setzen, ...(zug.abnehmen ? { entfernt: zug.abnehmen } : {}) } };
}

/** Ordnet die offenen Fundkarten um; wirft nie, ein Fehler am Board steht unter `fehler`. */
export async function ordneBestandUm(tracker) {
  const ergebnis = { umgeordnet: [], uebersprungen: [], fehler: [] };
  const karten = [];
  try {
    for (const status of OFFEN) karten.push(...((await tracker.listIssues(status)) ?? [])); // eslint-disable-line no-await-in-loop -- NOSONAR: eine Spalte nach der anderen, wie issue list
  } catch (e) {
    ergebnis.fehler.push({ grund: grundAus(e) });
    return ergebnis;
  }
  for (const karte of karten) {
    const zug = umordnung(karte);
    if (zug === null) continue;
    if (zug.uebersprungen) {
      ergebnis.uebersprungen.push({ id: String(karte.id), grund: zug.uebersprungen });
      continue;
    }
    const { fehler, umgeordnet } = await zugAusfuehren(tracker, karte, zug); // eslint-disable-line no-await-in-loop -- NOSONAR: Karte fuer Karte, ein Fehler haelt die uebrigen nicht auf
    if (fehler) ergebnis.fehler.push(fehler);
    else ergebnis.umgeordnet.push(umgeordnet);
  }
  return ergebnis;
}
