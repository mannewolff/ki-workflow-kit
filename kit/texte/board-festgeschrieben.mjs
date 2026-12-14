// SPDX-License-Identifier: MIT
/**
 * texte/board-festgeschrieben.mjs — die Texttabelle von board/festgeschrieben.mjs (Issue #2984,
 * Plan #2669 A3). Eigener Teil, damit `sonar.cpd.exclusions` die gleich gebauten Haelften de und
 * en ausnehmen kann. Das Modul importiert die Tabelle und exportiert sie unter demselben Namen
 * weiter.
 *
 * Dazu die Meldungen von Gate P15 (Issue #2985, Plan #2669 A2, A4, A5).
 *
 * Die Woerter der Stellenzeile folgen Regel `R-pinned-behavior`: deutsch `Test|Text|Verweis` und
 * `Bezug: <Baustein|Einstellung|Meldung|Anker>`, englisch `Test|Text|Reference` und
 * `Concerns: <building block|setting|message|anchor>`.
 */

export const TEXTE = Object.freeze({
  de: Object.freeze({
    artTest: "Test",
    artText: "Text",
    artVerweis: "Verweis",
    bezugBaustein: "Baustein",
    bezugEinstellung: "Einstellung",
    bezugMeldung: "Meldung",
    bezugAnker: "Anker",
    stellenzeile: "- {pfad} — {art} — Bezug: {bezug} {wert} — <was gilt>",
    gesuchtNach: "Gesucht nach: {begriffe}",
    keineStelle: "Keine Stelle gefunden.",
    ohneAngabe: "code pinned-behavior braucht mindestens eine Angabe: --files, --key, --message oder --anchor.",
    ankerOhneSeite: "--anchor erwartet <seite#anker>, bekommen: {wert}",
    meldungUnbekannt: "Keine Meldung mit dem Schlüssel {schluessel} in den Texttabellen unter {ordner} — nur der Schlüssel selbst wurde gesucht.",
    keineTexte: "Keine Texttabellen gefunden (kit/texte/ oder .claude/kit/texte/) — Meldungen nur über ihren Schlüssel gesucht.",
    p15Formen: "Er trägt genau eine von drei Formen:\n- `Gesucht nach: <Begriffe>` und je Stelle `- <Pfad> — <Test|Text|Verweis> — Bezug: <Baustein|Einstellung|Meldung|Anker> — <was gilt>`\n- `Keine Stelle gefunden.` mit der Zeile `Gesucht nach:`\n- `Keine bewusste Verhaltensänderung.`\nDie Stellen liefert `node .claude/kit/board.mjs code pinned-behavior` (Regel `R-pinned-behavior`).",
    p15Fehlt: "Unter `## {bereiche}` fehlt der Unterabschnitt `### {ueberschrift}` vor `### {vorgeschichte}`. {formen}",
    p15KeineForm: "`### {ueberschrift}` trägt keine der drei Formen. {formen}",
    p15Zeile: "`### {ueberschrift}`: Die Stellenzeile nennt keinen Pfad, keine Art (Test, Text, Verweis) oder kein `Bezug:`: {zeile}",
    p15Lage: "`### {ueberschrift}` steht hinter `### {vorgeschichte}`; er gehört davor.",
  }),
  en: Object.freeze({
    artTest: "Test",
    artText: "Text",
    artVerweis: "Reference",
    bezugBaustein: "building block",
    bezugEinstellung: "setting",
    bezugMeldung: "message",
    bezugAnker: "anchor",
    stellenzeile: "- {pfad} — {art} — Concerns: {bezug} {wert} — <what holds>",
    gesuchtNach: "Searched for: {begriffe}",
    keineStelle: "No location found.",
    ohneAngabe: "code pinned-behavior needs at least one of --files, --key, --message or --anchor.",
    ankerOhneSeite: "--anchor expects <page#anchor>, got: {wert}",
    meldungUnbekannt: "No message with the key {schluessel} in the text tables under {ordner} — only the key itself was searched.",
    keineTexte: "No text tables found (kit/texte/ or .claude/kit/texte/) — messages searched by their key only.",
    p15Formen: "It carries exactly one of three forms:\n- `Searched for: <terms>` and per location `- <path> — <Test|Text|Reference> — Concerns: <building block|setting|message|anchor> — <what holds>`\n- `No location found.` with the line `Searched for:`\n- `No deliberate change in behaviour.`\n`node .claude/kit/board.mjs code pinned-behavior` finds the locations (rule `R-pinned-behavior`).",
    p15Fehlt: "Under `## {bereiche}` the subsection `### {ueberschrift}` before `### {vorgeschichte}` is missing. {formen}",
    p15KeineForm: "`### {ueberschrift}` carries none of the three forms. {formen}",
    p15Zeile: "`### {ueberschrift}`: The location line names no path, no kind (Test, Text, Reference) or no `Concerns:`: {zeile}",
    p15Lage: "`### {ueberschrift}` stands after `### {vorgeschichte}`; it belongs before it.",
  }),
});
