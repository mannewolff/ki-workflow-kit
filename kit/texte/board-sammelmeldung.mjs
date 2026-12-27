// SPDX-License-Identifier: MIT
/**
 * texte/board-sammelmeldung.mjs — die Texttabelle von board/sammelmeldung.mjs (Issue #2882, Plan #2858
 * E2, E20). Eigener Teil, damit `sonar.cpd.exclusions` die gleich gebauten Haelften de und en
 * ausnehmen kann. Das Modul importiert die Tabelle und exportiert sie unter demselben Namen weiter.
 *
 * `titelAnfang` und `zeilenMarker` sind Erkennungszeilen: Das Modul liest offene Eintraege an
 * ihnen, in beiden Sprachen. Wer sie aendert, macht jede bestehende Sammelmeldung unsichtbar.
 */

export const TEXTE = Object.freeze({
  de: Object.freeze({
    titelAnfang: "Meldungen des Laufs",
    titel: "Meldungen des Laufs {lauf} vom {datum}",
    zeilenMarker: "Meldung:",
    eintragZeile: "- [ ] Meldung: {schluessel} — {text}",
    eintragGrenze: "  Grenze: {grenze}, gemessen: {wert}.",
    eintragWert: "  Gemessen: {wert}.",
    eintragWege: "  Wege: „beheben“ (eine Karte zum Beheben anlegen) oder „Grenze anheben“ (für den nächsten Lauf).",
    poWas: "Dieser Lauf hat {anzahl} Sache(n) bemerkt, die ihn nicht angehalten haben. Jede steht unten unter „Aufgabe“ als eigener Eintrag.",
    poWasErledigt: "Dieser Lauf hat nur gemeldet, was schon erledigt ist. Es steht unten unter „Aufgabe“ zum Nachlesen.",
    poErledigtDabei: "Abgehakte Einträge sind schon erledigt.",
    poHandlungEntscheiden: "Entscheide je Eintrag, ob er behoben werden soll oder ob die Grenze für den nächsten Lauf höher liegen soll.",
    poHandlungAbhaken: "Hake einen Eintrag ab, sobald er erledigt ist. Solange er offen ist, meldet das Kit ihn nicht noch einmal.",
    einzelheitenLauf: "Lauf: {lauf}",
    einzelheitenAutor: "Autor-Modell: {modell}",
    aufgabe: "## Aufgabe",
    akzeptanz: "## Akzeptanzkriterium\n- Jeder Eintrag unter „Aufgabe“ ist abgehakt: behoben, Grenze angehoben oder mit Begründung geschlossen.",
    abhaengigkeiten: "## Abhaengigkeiten\nKeine.",
    fehlerFeld: "Meldung: {feld} fehlt oder ist leer.",
    fehlerEinzeilig: "Meldung: {feld} muss genau eine Zeile sein.",
    fehlerTrenner: "Meldung: {feld} darf „{trenner}“ nicht enthalten.",
    fehlerWert: "Meldung: {feld} muss eine Zahl oder ein Text in einer Zeile sein.",
    fehlerBericht: "Meldung: {feld} muss ein Text mit Inhalt sein.",
    fehlerErledigt: "Meldung: {feld} darf nur wahr oder falsch sein (true oder false).",
    fehlerOhneDatei: "notice add braucht --file <json> mit einem Eintrag oder einer Liste von Einträgen.",
    fehlerDatei: "notice add: {datei} ist nicht lesbar oder kein JSON ({grund}).",
    fehlerBefehl: "notice kennt nur add und flush, nicht „{befehl}“.",
    fehlerAblage: "Die Ablage der Meldungen {datei} ist nicht lesbar ({grund}).",
  }),
  en: Object.freeze({
    titelAnfang: "Notices of the run",
    titel: "Notices of the run {lauf} from {datum}",
    zeilenMarker: "Notice:",
    eintragZeile: "- [ ] Notice: {schluessel} — {text}",
    eintragGrenze: "  Limit: {grenze}, measured: {wert}.",
    eintragWert: "  Measured: {wert}.",
    eintragWege: "  Ways: \"fix\" (create a card to fix it) or \"raise the limit\" (for the next run).",
    poWas: "This run noticed {anzahl} thing(s) that did not stop it. Each one is listed below under \"Task\" as an entry of its own.",
    poWasErledigt: "This run only noticed things that are already done. They are listed below under \"Task\" for you to read.",
    poErledigtDabei: "Ticked entries are already done.",
    poHandlungEntscheiden: "Decide for each entry whether it should be fixed or whether the limit should be higher for the next run.",
    poHandlungAbhaken: "Tick an entry as soon as it is done. As long as it is open, the kit will not report it again.",
    einzelheitenLauf: "Run: {lauf}",
    einzelheitenAutor: "Author-Model: {modell}",
    aufgabe: "## Task",
    akzeptanz: "## Acceptance criteria\n- Every entry under \"Task\" is ticked: fixed, limit raised or closed with a reason.",
    abhaengigkeiten: "## Dependencies\nNone.",
    fehlerFeld: "Notice: {feld} is missing or empty.",
    fehlerEinzeilig: "Notice: {feld} must be exactly one line.",
    fehlerTrenner: "Notice: {feld} must not contain \"{trenner}\".",
    fehlerWert: "Notice: {feld} must be a number or a text on one line.",
    fehlerBericht: "Notice: {feld} must be a text with content.",
    fehlerErledigt: "Notice: {feld} must be true or false.",
    fehlerOhneDatei: "notice add needs --file <json> with one entry or a list of entries.",
    fehlerDatei: "notice add: {datei} is not readable or not JSON ({grund}).",
    fehlerBefehl: "notice only knows add and flush, not \"{befehl}\".",
    fehlerAblage: "The store of the notices {datei} is not readable ({grund}).",
  }),
});
