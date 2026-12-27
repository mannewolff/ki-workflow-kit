// SPDX-License-Identifier: MIT
/**
 * texte/board-hook.mjs — die Texttabelle von board/hook.mjs (Issue #1526). Eigener Teil, damit
 * `sonar.cpd.exclusions` die gleich gebauten Haelften de und en ausnehmen kann, ohne die
 * Logik des Moduls aus der Duplikatsmessung zu nehmen. Das Modul importiert die Tabelle und
 * exportiert sie unter demselben Namen weiter.
 */

// ============================================================
// Texte an den Menschen (Issue #1481, Plan #1420 E13/E14)
// ============================================================

/**
 * Die Meldungen des Hooks je Sprache. Vertragswerte bleiben ausserhalb (E14): Exitcodes,
 * die Feldnamen `abweisen` und `grund`, die Befehlsnamen `bash-check`, `agent-check` und `write-check` und der
 * Anker `## Geschuetzte Datei`, den das Kit in jeder Sprache so liest.
 */
export const TEXTE = Object.freeze({
  de: Object.freeze({
    pipeAbgewiesen: "Abgewiesen: \"{muster}\" steht in sandbox.excludedCommands, aber eine Pipe, eine Umleitung "
      + "oder ein weiterer Befehl in derselben Zeile hebt diese Ausnahme auf (seit Claude Code 2.1.277) — "
      + "der Aufruf liefe in der Sandbox, ohne Netz. Richtige Form: das Kommando allein aufrufen, ohne Pipe, "
      + "Umleitung und Folgebefehl (2>&1 ist erlaubt). Eine grosse Ausgabe legt Claude Code selbst in einer "
      + "Datei ab; die filtert ein zweiter Aufruf.",
    envAbgewiesen: "Abgewiesen: \"{muster}\" steht in sandbox.excludedCommands, aber eine vorangestellte "
      + "Umgebungszuweisung (VAR=wert davor) hebt diese Ausnahme auf — der Aufruf liefe in der Sandbox, ohne Netz, "
      + "und scheitert oft erst Minuten spaeter statt sofort wie bei einer Pipe. Richtige Form: das Kommando ohne "
      + "Zuweisung aufrufen; eine dauerhaft noetige Variable gehoert ins Feld env der Settings, ein einzelner Lauf "
      + "mit Variable laeuft im Terminal des Menschen.",
    absAbgewiesen: "Abgewiesen: \"{muster}\" steht in sandbox.excludedCommands, aber der absolute Pfad passt "
      + "nicht zu dieser Ausnahme, die nur auf den Wortlaut greift — der Aufruf liefe in der Sandbox, ohne Netz "
      + "und ohne Schreibrecht ausserhalb des Projekts. Richtige Form, relativ zum Projekt und ohne Pipe und "
      + "Zuweisung (2>&1 ist erlaubt): {form}",
    hintergrundAbgewiesen: "Abgewiesen: run_in_background ist ohne Aufsicht gesperrt (KIT_AGENT_MODEL gesetzt). Eine "
      + "unbeaufsichtigte Session hat keinen Folge-Zug — beendet sie ihren Zug, waehrend der Befehl "
      + "noch laeuft, ist die Sitzung zu Ende und sein Ergebnis verloren. Richtige Form: denselben "
      + "Befehl im Vordergrund aufrufen und auf ihn warten; das Bash-Zeitlimit der Session reicht "
      + "bis knapp unter das Rundenlimit (Issue #668).",
    helferAbgewiesen: "Abgewiesen: Helfer-Agenten im Hintergrund sind ohne Aufsicht gesperrt (KIT_AGENT_MODEL gesetzt), "
      + "ein Fork laeuft immer im Hintergrund. Eine unbeaufsichtigte Session hat keinen Folge-Zug — beendet sie ihren "
      + "Zug, waehrend der Helfer noch laeuft, bricht Claude Code ihn ab und sein Ergebnis ist verloren. Richtige Form: "
      + "die Arbeit selbst erledigen oder einen Helfer im Vordergrund aufrufen (run_in_background: false, kein "
      + "subagent_type fork) und sein Ergebnis im selben Zug verwenden (Issue #3832).",
    durchgelassen: "board.mjs hook bash-check: {warum} — Aufruf durchgelassen",
    helferDurchgelassen: "board.mjs hook agent-check: {warum} — Aufruf durchgelassen",
    eingabeUnlesbar: "Eingabe nicht lesbar ({grund})",
    dateiUnlesbar: "{pfad} nicht lesbar ({grund})",
    hookUnbekannt: "Unbekannter hook-Befehl: '{befehl}'",
    sitzungsbeginnFehler: "board.mjs hook session-start: Pruefstand nicht gelesen ({grund})",
    taktgeberFehler: "board.mjs hook session-start: Zeile des Taktgebers nicht gelesen ({grund})",
    serverFehler: "board.mjs hook session-start: Zeile des Servers nicht gebildet ({grund})",
    serverZeile: "Server: {teile}.",
    server_arbeitet: "arbeitet",
    server_wartet: "wartet",
    server_bereit: "bereit",
    server_steht: "steht",
    server_unbekannt: "Zustand unbekannt",
    serverAnKarte: "{zustand} an {karte}",
    serverGemeldet: "{arbeit} (gemeldet {zeit})",
    serverVorgezogen: "die Kopie ist auf seinen Stand vorgezogen",
    schreibenAbgewiesen: "Abgewiesen: {werkzeug} auf {pfad} — der Pfad trifft die Schreibsperre \"{sperre}\" aus "
      + "permissions.deny. Diese Datei schreibt nur ein Mensch; der Schutz wird nicht umgangen, auch nicht ueber "
      + "die Shell. Das Paket haelt an, wie es die implement-Skills beschreiben: eigene Aenderungen namentlich "
      + "zuruecknehmen, die Karte nach Backlog, das Label kit:protected, dann den Kommentar aus "
      + "`node .claude/kit/board.mjs issue check-protected <id> --path {pfad}` (Anker ## Geschuetzte Datei) ans Issue.",
    schreibenDurchgelassen: "board.mjs hook write-check: {warum} — Aufruf durchgelassen",
    strengeAbgewiesen: "Abgewiesen: {werkzeug} auf {pfad} schwaecht die Strenge des Projekts ab:\n{liste}\n"
      + "Die Strenge und jede Einstellung, die eine von ihr verlangte Pruefung abschwaecht, aendert nur ein Mensch, "
      + "ueber die Einstellungen oder die App (Issue #2109). Die Config bleibt, wie sie ist; der Schutz wird nicht "
      + "umgangen, auch nicht ueber die Shell.",
    strengeUnlesbar: "Abgewiesen: {werkzeug} auf {pfad} hinterliesse kein gueltiges JSON ({grund}). Ob die Aenderung "
      + "die Strenge des Projekts abschwaecht, liesse sich so nicht pruefen.",
  }),
  en: Object.freeze({
    pipeAbgewiesen: "Rejected: \"{muster}\" is listed in sandbox.excludedCommands, but a pipe, a redirection "
      + "or another command on the same line lifts this exception (since Claude Code 2.1.277) — "
      + "the call would run inside the sandbox, without network. Correct form: call the command alone, without pipe, "
      + "redirection and follow-up command (2>&1 is allowed). Claude Code stores a large output in a file "
      + "itself; a second call filters it.",
    envAbgewiesen: "Rejected: \"{muster}\" is listed in sandbox.excludedCommands, but a leading "
      + "environment assignment (VAR=value in front) lifts this exception — the call would run inside the sandbox, "
      + "without network, and often fails minutes later instead of at once as with a pipe. Correct form: call the "
      + "command without the assignment; a variable needed permanently belongs in the env field of the settings, a "
      + "single run with a variable goes in the human's terminal.",
    absAbgewiesen: "Rejected: \"{muster}\" is listed in sandbox.excludedCommands, but the absolute path does not "
      + "match this exception, which only applies to the literal wording — the call would run inside the sandbox, "
      + "without network and without write access outside the project. Correct form, relative to the project and "
      + "without pipe and assignment (2>&1 is allowed): {form}",
    hintergrundAbgewiesen: "Rejected: run_in_background is blocked without supervision (KIT_AGENT_MODEL set). An "
      + "unsupervised session has no follow-up turn — if it ends its turn while the command is "
      + "still running, the session is over and its result is lost. Correct form: call the same "
      + "command in the foreground and wait for it; the session's Bash time limit reaches "
      + "just below the round limit (Issue #668).",
    helferAbgewiesen: "Rejected: helper agents in the background are blocked without supervision (KIT_AGENT_MODEL set), "
      + "and a fork always runs in the background. An unsupervised session has no follow-up turn — if it ends its "
      + "turn while the helper is still running, Claude Code stops it and its result is lost. Correct form: do the "
      + "work yourself or call a helper in the foreground (run_in_background: false, no subagent_type fork) and use "
      + "its result in the same turn (Issue #3832).",
    durchgelassen: "board.mjs hook bash-check: {warum} — call let through",
    helferDurchgelassen: "board.mjs hook agent-check: {warum} — call let through",
    eingabeUnlesbar: "input not readable ({grund})",
    dateiUnlesbar: "{pfad} not readable ({grund})",
    hookUnbekannt: "Unknown hook command: '{befehl}'",
    sitzungsbeginnFehler: "board.mjs hook session-start: check state not read ({grund})",
    taktgeberFehler: "board.mjs hook session-start: pacer line not read ({grund})",
    serverFehler: "board.mjs hook session-start: server line not built ({grund})",
    serverZeile: "Server: {teile}.",
    server_arbeitet: "working",
    server_wartet: "waiting",
    server_bereit: "ready",
    server_steht: "stopped",
    server_unbekannt: "state unknown",
    serverAnKarte: "{zustand} on {karte}",
    serverGemeldet: "{arbeit} (reported {zeit})",
    serverVorgezogen: "the copy was moved forward to its state",
    schreibenAbgewiesen: "Rejected: {werkzeug} on {pfad} — the path matches the write lock \"{sperre}\" from "
      + "permissions.deny. Only a human writes this file; the protection is not bypassed, not via the shell "
      + "either. The package stops as the implement skills describe: revert your own changes by name, move the "
      + "card to Backlog, add the label kit:protected, then post the comment from "
      + "`node .claude/kit/board.mjs issue check-protected <id> --path {pfad}` (anchor ## Geschuetzte Datei) to the issue.",
    schreibenDurchgelassen: "board.mjs hook write-check: {warum} — call let through",
    strengeAbgewiesen: "Rejected: {werkzeug} on {pfad} weakens the project's strictness:\n{liste}\n"
      + "Only a human changes the strictness and any setting that weakens a check it requires, "
      + "through the settings or the app (Issue #2109). The config stays as it is; the protection is not "
      + "bypassed, not via the shell either.",
    strengeUnlesbar: "Rejected: {werkzeug} on {pfad} would leave no valid JSON ({grund}). Whether the change "
      + "weakens the project's strictness could not be checked that way.",
  }),
});
