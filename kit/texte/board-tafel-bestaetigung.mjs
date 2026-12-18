// SPDX-License-Identifier: MIT
/**
 * texte/board-tafel-bestaetigung.mjs — die Texttabelle von board/tafel-bestaetigung.mjs (Issue #3445,
 * Plan #3442 E10). Eigener Teil wie jede Tabelle unter kit/texte/, damit `sonar.cpd.exclusions` die
 * gleich gebauten Haelften de und en ausnehmen kann.
 */

// ============================================================
// Texte an den Menschen (Issue #3445, Plan #3442 E3, E8, E10)
// ============================================================

/**
 * Die Meldungen der bestaetigten Aufgabentafel je Sprache. Vertragswert bleibt ausserhalb: der
 * Kennsatz `KENNSATZ` aus board/tafel-bestaetigung.mjs, mit dem `tafelUnbestaetigt` und
 * `tafelAbweichend` beginnen und an dem der Runner die Meldung erkennt; er steht als `{kennsatz}`
 * vorn. Zuerst der Teil fuer den Menschen in Alltagssprache, darunter `Einzelheiten für den Support`
 * mit Datei und Zugangsquelle — nie der Schluessel. `tafelWarnung` ist der Teil aus Kriterium 3, den
 * `tafelAbweichend` und die Frage bei abweichender Adresse gemeinsam tragen (E8).
 */
export const TEXTE = Object.freeze({
  de: Object.freeze({
    tafelUnbestaetigt: "{kennsatz} Auf diesem Rechner ist noch keine Aufgabentafel bestätigt. "
      + "Die gemeinsamen Einstellungen des Projekts nennen {ziel}; dorthin sendet das Kit seinen Zugangsschlüssel erst, "
      + "wenn du diese Adresse auf diesem Rechner selbst bestätigt hast. "
      + "Bestätige sie nur, wenn es die Adresse ist, unter der du dich selbst an der Tafel deines Teams anmeldest; "
      + "im Zweifel bestätige nicht. Bestätigen kannst du am Terminal mit „node .claude/kit/board.mjs tracker confirm“.\n"
      + "\n"
      + "Einzelheiten für den Support\n"
      + "Datei: {datei} (ohne host)\n"
      + "Zugangsquelle: {quelle}\n"
      + "toolbox.host in workflow.config.json: {ziel}",
    tafelWarnung: "Die gemeinsamen Einstellungen des Projekts nennen als Aufgabentafel {ziel}, "
      + "auf diesem Rechner bestätigt ist {gespeichert}. Das Kit sendet den Zugangsschlüssel nicht an die neue Adresse. "
      + "Bestätige die neue Adresse nur, wenn du weißt, dass die Tafel umgezogen ist; "
      + "sonst weise die Änderung an den gemeinsamen Einstellungen zurück.",
    tafelAbweichend: "{kennsatz} {warnung} "
      + "Bestätigen kannst du am Terminal mit „node .claude/kit/board.mjs tracker confirm“.\n"
      + "\n"
      + "Einzelheiten für den Support\n"
      + "Datei: {datei} (host: {gespeichert})\n"
      + "Zugangsquelle: {quelle}\n"
      + "toolbox.host in workflow.config.json: {ziel}",
    tafelQuelleOhne: "keine (Stand ohne Anfrage an die Tafel)",
    tafelAdresseOhneAnzeige: "(keine lesbare Adresse)",
    tafelKontextUnbestaetigt: "{kennsatz} Die Adresse der Aufgabentafel aus den gemeinsamen Einstellungen ist auf diesem Rechner "
      + "nicht bestätigt; das Kit sendet keinen Zugangsschlüssel an sie. Bestätigen darf nur der Mensch selbst am Terminal "
      + "mit „node .claude/kit/board.mjs tracker confirm“; die Sitzung bestätigt nichts und nennt dem Menschen diesen Schritt.",
    tafelKontextAbweichend: "{kennsatz} Die Adresse der Aufgabentafel aus den gemeinsamen Einstellungen weicht von der auf "
      + "diesem Rechner bestätigten ab; das Kit sendet keinen Zugangsschlüssel an sie. Ob die Tafel umgezogen ist, "
      + "entscheidet nur der Mensch selbst am Terminal mit „node .claude/kit/board.mjs tracker confirm“; "
      + "die Sitzung bestätigt nichts und nennt dem Menschen diesen Schritt.",
    tafelFrage: "Die gemeinsamen Einstellungen des Projekts nennen als Aufgabentafel {ziel}.\n"
      + "Ist das die Tafel deines Teams? Du erkennst sie an der Adresse, unter der du dich selbst an der Tafel anmeldest "
      + "und deinen Zugangsschlüssel geholt hast. Im Zweifel bestätige nicht.\n"
      + "Nach der Bestätigung sendet das Kit seinen Zugangsschlüssel an diese Adresse, "
      + "und auch die tbx-CLI sendet ihren eigenen Schlüssel dorthin.\n"
      + "Adresse bestätigen? (ja/nein, Vorgabe nein) ",
    tafelBestaetigt: "Aufgabentafel {host} auf diesem Rechner bestätigt ({datei}).",
    tafelNichtBestaetigt: "Nichts bestätigt, nichts festgehalten.",
    tafelAdresseUnlesbar: "Die Adresse '{adresse}' ist keine lesbare Adresse — nichts bestätigt.",
    tafelAdresseUngesichert: "Die Adresse '{adresse}' lässt sich nicht bestätigen: nur https:// "
      + "oder http:// auf diesem Rechner (localhost, 127.0.0.0/8, [::1]) — nichts bestätigt.",
    tafelDateiKaputt: "{datei} ist kein lesbares JSON-Objekt und wird nicht überschrieben — nichts bestätigt. "
      + "Datei prüfen oder 'tbx auth login' ausführen.",
    tafelDateiUnlesbar: "{datei} ist nicht lesbar ({grund}) — nichts bestätigt.",
    tafelSchonBestaetigt: "Die Aufgabentafel {host} ist auf diesem Rechner bestätigt; es gibt nichts zu bestätigen.",
    tafelEntfaelltHier: "Dieses Projekt nutzt keine Aufgabentafel, an die das Kit einen Zugangsschlüssel sendet; "
      + "es gibt nichts zu bestätigen.",
    tafelKeinTerminal: "Die Frage nach der Aufgabentafel braucht ein Terminal, an dem du selbst antwortest; "
      + "eine weitergeleitete Eingabe zählt nicht als Antwort. Nichts bestätigt, nichts festgehalten.",
    tafelNurMensch: "In einer Sitzung von Claude Code oder der App fragt das Kit nicht nach der Aufgabentafel; "
      + "bestätige sie selbst in einem eigenen Terminal. Nichts bestätigt, nichts festgehalten.",
    trackerArgumentUnbekannt: "tracker {befehl} nimmt keine Angabe an, auch nicht '{argument}' — nichts bestätigt.",
  }),
  en: Object.freeze({
    tafelUnbestaetigt: "{kennsatz} No task board is confirmed on this computer yet. "
      + "The project's shared settings name {ziel}; the kit sends its access key there only "
      + "once you have confirmed this address on this computer yourself. "
      + "Confirm it only if it is the address at which you sign in to your team's board yourself; "
      + "if in doubt, do not confirm. You can confirm in a terminal with \"node .claude/kit/board.mjs tracker confirm\".\n"
      + "\n"
      + "Details for support\n"
      + "File: {datei} (without host)\n"
      + "Access source: {quelle}\n"
      + "toolbox.host in workflow.config.json: {ziel}",
    tafelWarnung: "The project's shared settings name {ziel} as the task board, "
      + "while {gespeichert} is confirmed on this computer. The kit does not send the access key to the new address. "
      + "Confirm the new address only if you know that the board has moved; "
      + "otherwise reject the change to the shared settings.",
    tafelAbweichend: "{kennsatz} {warnung} "
      + "You can confirm in a terminal with \"node .claude/kit/board.mjs tracker confirm\".\n"
      + "\n"
      + "Details for support\n"
      + "File: {datei} (host: {gespeichert})\n"
      + "Access source: {quelle}\n"
      + "toolbox.host in workflow.config.json: {ziel}",
    tafelQuelleOhne: "none (status without a request to the board)",
    tafelAdresseOhneAnzeige: "(no readable address)",
    tafelKontextUnbestaetigt: "{kennsatz} The task board address from the shared settings is not confirmed on this computer; "
      + "the kit sends no access key to it. Only the human may confirm it, in a terminal of their own with "
      + "\"node .claude/kit/board.mjs tracker confirm\"; the session confirms nothing and names this step to the human.",
    tafelKontextAbweichend: "{kennsatz} The task board address from the shared settings differs from the one confirmed on "
      + "this computer; the kit sends no access key to it. Only the human decides whether the board has moved, in a terminal "
      + "of their own with \"node .claude/kit/board.mjs tracker confirm\"; the session confirms nothing and names this step to the human.",
    tafelFrage: "The project's shared settings name {ziel} as the task board.\n"
      + "Is this your team's board? You recognise it by the address at which you sign in to the board yourself "
      + "and fetched your access key. If in doubt, do not confirm.\n"
      + "After confirming, the kit sends its access key to this address, "
      + "and the tbx CLI sends its own key there as well.\n"
      + "Confirm the address? (yes/no, default no) ",
    tafelBestaetigt: "Task board {host} confirmed on this computer ({datei}).",
    tafelNichtBestaetigt: "Nothing confirmed, nothing recorded.",
    tafelAdresseUnlesbar: "The address '{adresse}' is not a readable address — nothing confirmed.",
    tafelAdresseUngesichert: "The address '{adresse}' cannot be confirmed: only https:// "
      + "or http:// on this computer (localhost, 127.0.0.0/8, [::1]) — nothing confirmed.",
    tafelDateiKaputt: "{datei} is not a readable JSON object and is not overwritten — nothing confirmed. "
      + "Check the file or run 'tbx auth login'.",
    tafelDateiUnlesbar: "{datei} is not readable ({grund}) — nothing confirmed.",
    tafelSchonBestaetigt: "The task board {host} is confirmed on this computer; there is nothing to confirm.",
    tafelEntfaelltHier: "This project uses no task board to which the kit sends an access key; "
      + "there is nothing to confirm.",
    tafelKeinTerminal: "The question about the task board needs a terminal at which you answer yourself; "
      + "forwarded input does not count as an answer. Nothing confirmed, nothing recorded.",
    tafelNurMensch: "In a Claude Code or app session the kit does not ask about the task board; "
      + "confirm it yourself in a terminal of your own. Nothing confirmed, nothing recorded.",
    trackerArgumentUnbekannt: "tracker {befehl} takes no argument, not even '{argument}' — nothing confirmed.",
  }),
});
