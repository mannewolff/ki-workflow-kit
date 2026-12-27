// SPDX-License-Identifier: MIT
/**
 * texte/board-arbeitskopie.mjs — die Texttabelle von board/arbeitskopie.mjs (Issue #1858). Eigener
 * Teil, damit `sonar.cpd.exclusions` die gleich gebauten Haelften de und en ausnehmen kann, ohne
 * die Logik des Moduls aus der Duplikatsmessung zu nehmen. Das Modul importiert die Tabelle und
 * exportiert sie unter demselben Namen weiter.
 */

// --- Texte an den Menschen (Issue #1858, Plan #1853 E3) ---
//
// Verschoben aus kit/texte/night-kitstand.mjs und kit/texte/night-grundlagen.mjs, mit den
// Funktionen, die sie ausgeben. Vertrag bleibt: die Feldnamen der Rueckgaben, die Laufzeitpfade
// unter `.claude/` und der Name des Test-Hakens `kitstandAbhaengigkeiten`.
export const TEXTE = Object.freeze({
  de: Object.freeze({
    abhaengigkeitUnbekannt: "kitstandAbhaengigkeiten kennt keine Abhaengigkeit '{name}'",
    sperreGehalten: "{sperre} wird gehalten (Prozess {pid}) — in der Hauptkopie arbeitet ein Lauf des Runners",
    hauptkopieReste: "die Hauptkopie traegt unkommittierte Aenderungen: {reste}",
    keineVorbereitung: "keine vorbereitete Veroeffentlichung ({datei} fehlt oder ist unlesbar)",
    pruefzweigOffenUnlesbar: "{datei} ist unlesbar: {grund}",
    pruefzweigOffenUnvollstaendig: "{datei} nennt nicht zweig und commit",
    worktreeAddFehlgeschlagen: "git worktree add schlug fehl: {meldung}",
    installExitCode: "Exit-Code {status}",
    installSignal: "Signal {signal}",
    installFrist: "Ablauf der Frist von {sekunden} s, alle gestarteten Prozesse beendet",
    installRot: "installCommand '{kommando}' endete mit {code} — der Worktree wurde wieder abgebaut",
    paketstandWechselRot: "der Wechsel auf den Paketstand {ref} nach der Installation schlug fehl: {meldung} — der Worktree wurde wieder abgebaut",
    paketAbhaengigkeitenRot: "die Abhaengigkeitsdateien des Paketstands {ref} liessen sich nicht lesen: {meldung} — der Worktree wurde wieder abgebaut",
    spiegelZielVerweis: "{pfad} ist kein echtes Verzeichnis im Worktree, sondern ein Verweis oder eine Datei — .claude/ wird nicht gespiegelt, der Worktree wurde wieder abgebaut",
    kennungUnbekannt: "unbekannte Commit-Kennung: {commit}",
    paketeLogFehlgeschlagen: "git log fuer die Pakete schlug fehl: {meldung}",
    befundeNichtZurueck: "Hinweis: Befunde aus dem Worktree nicht zurueckgeholt ({ziel}): {fehler} — der Abbau geht weiter.",
    ausgabenNichtZurueck: "Hinweis: Abgelegte Ausgaben aus dem Worktree nicht zurueckgeholt ({ziel}): {fehler} — der Abbau geht weiter.",
    laufspurenGerettet: "Laufspuren aus dem Worktree in die Hauptkopie geholt: {dateien}",
    laufspurenUebersprungen: "Laufspuren uebersprungen, die Hauptkopie traegt schon eine Datei dieses Namens: {dateien}",
    laufspurNichtZurueck: "Hinweis: Laufspur {datei} aus dem Worktree nicht zurueckgeholt: {fehler} — der Abbau geht weiter.",
    gitStatusFehler: "git status schlug fehl — bin ich im Projekt-Root eines git-Repos?",
    loeschenGescheitert: "Ordner {pfad} nicht geloescht: {fehler}",
  }),
  en: Object.freeze({
    abhaengigkeitUnbekannt: "kitstandAbhaengigkeiten knows no dependency '{name}'",
    sperreGehalten: "{sperre} is held (process {pid}) — a run of the runner is working in the main copy",
    hauptkopieReste: "the main copy has uncommitted changes: {reste}",
    keineVorbereitung: "no prepared release ({datei} is missing or unreadable)",
    pruefzweigOffenUnlesbar: "{datei} is unreadable: {grund}",
    pruefzweigOffenUnvollstaendig: "{datei} does not name zweig and commit",
    worktreeAddFehlgeschlagen: "git worktree add failed: {meldung}",
    installExitCode: "exit code {status}",
    installSignal: "signal {signal}",
    installFrist: "the deadline of {sekunden} s running out, all started processes ended",
    installRot: "installCommand '{kommando}' ended with {code} — the worktree was torn down again",
    paketstandWechselRot: "switching to the package state {ref} after the installation failed: {meldung} — the worktree was torn down again",
    paketAbhaengigkeitenRot: "the dependency files of the package state {ref} could not be read: {meldung} — the worktree was torn down again",
    spiegelZielVerweis: "{pfad} is not a real directory in the worktree but a link or a file — .claude/ is not mirrored, the worktree was torn down again",
    kennungUnbekannt: "unknown commit id: {commit}",
    paketeLogFehlgeschlagen: "git log for the packages failed: {meldung}",
    befundeNichtZurueck: "Note: findings not brought back from the worktree ({ziel}): {fehler} — the teardown continues.",
    ausgabenNichtZurueck: "Note: stored outputs not brought back from the worktree ({ziel}): {fehler} — the teardown continues.",
    laufspurenGerettet: "Run traces brought back from the worktree into the main copy: {dateien}",
    laufspurenUebersprungen: "Run traces skipped, the main copy already holds a file of this name: {dateien}",
    laufspurNichtZurueck: "Note: run trace {datei} not brought back from the worktree: {fehler} — the teardown continues.",
    gitStatusFehler: "git status failed — am I in the project root of a git repository?",
    loeschenGescheitert: "directory {pfad} not deleted: {fehler}",
  }),
});
