// SPDX-License-Identifier: MIT
/**
 * texte/board-pruefer-erlaubnis.mjs — die Texttabelle von board/pruefer-erlaubnis.mjs (Issue #3690,
 * Plan #3687 E2). Eigener Teil wie jede Tabelle unter kit/texte/, damit `sonar.cpd.exclusions` die
 * gleich gebauten Haelften de und en ausnehmen kann.
 *
 * `ablageUnlesbar` und `ablageGesperrt` beginnen mit dem Teil fuer den Menschen in Alltagssprache,
 * darunter stehen die Einzelheiten. Die Texte `grund…` fuellen dort `{grund}`; keiner gibt Inhalt der
 * Datei wieder, denn ein erlaubter Aufruf kann einen Schluessel enthalten.
 *
 * Die Texte `po…` sind die Meldung je Stand (Issue #3692, E10, E12): Alltagssprache mit dem Schritt zum
 * Erlauben. `{aufruf}` und `{bisher}` kommen ohne Schluessel und Steuerzeichen herein.
 *
 * `poWeitergabeAbweichend`, `frageWeitergabeAbweichend`, `frageFamilie` und `weitergabe` nennen, was ein
 * Pruefer an Zugangsdaten bekommt, nur mit Namen, nie mit Inhalt (Issue #3729). `poWeitergabeAelter` steht
 * statt `poWeitergabeAbweichend`, wenn die bisherige Erlaubnis aus einem aelteren Stand des Kits stammt, der
 * die Weitergabe nicht kennt; `ablageNeuer` sagt `reviewer confirm`, dass ein neuerer Stand in die Ablage
 * geschrieben hat (Issue #3758). `{schritt}` ist der Aufruf, der zum Stand der laufenden Pruefung passt.
 *
 * `ausfall` ist der Satz der Sammelmeldung, `ausfallNichtGemeldet` geht nur ins Protokoll (Issue #3698, E11).
 *
 * Die Texte ab `frageNeu` gehoeren der Achse `reviewer` (Issue #3693, E8, E9). In `frageNeu`,
 * `frageAbweichend` und `zurueckgenommen` steht der volle Wortlaut: Sie erscheinen nur am Terminal des
 * Menschen und gehen nie auf eine Karte.
 */
export const TEXTE = Object.freeze({
  de: Object.freeze({
    ablageUnlesbar: "Das Kit kann auf diesem Rechner nicht sicher lesen, welche Prüfprogramme du erlaubt hast. "
      + "Bis das behoben ist, gilt keines als erlaubt, und an der Datei wird nichts geändert.\n"
      + "\n"
      + "Einzelheiten für den Support\n"
      + "Datei: {datei}\n"
      + "Grund: {grund}",
    ablageGesperrt: "Ein anderer Vorgang ändert gerade, welche Prüfprogramme auf diesem Rechner erlaubt sind. "
      + "Es wurde nichts geändert; versuche es gleich noch einmal.\n"
      + "\n"
      + "Einzelheiten für den Support\n"
      + "Sperre: {sperre}\n"
      + "Bleibt sie stehen, obwohl kein Vorgang mehr läuft, lösche sie von Hand.",
    grundKaputt: "Der Inhalt hat nicht die erwartete Form. Datei prüfen oder umbenennen und die Prüfprogramme neu erlauben.",
    grundNichtLesbar: "Die Datei lässt sich nicht lesen ({fehler}).",
    grundImProjekt: "Die Datei liegt im Projekt oder ein Verweis führt dorthin ({ort}). Sie muss außerhalb jeder Arbeitskopie des Projekts liegen.",
    grundArbeitskopien: "Die Arbeitskopien des Projekts unter {ort} lassen sich nicht ermitteln (git worktree list).",
    grundHeimatordner: "Das Betriebssystem nennt für den angemeldeten Benutzer keinen Heimatordner ({fehler}).",
    aufrufUngueltig: "Ein erlaubter Aufruf braucht den vollständigen Pfad des Programms und die Liste seiner Angaben — nichts festgehalten.",
    prueferFehlt: "Zum erlaubten Aufruf fehlt der Name des Prüfers — nichts festgehalten.",
    poErlaubt: "Das Prüfprogramm des Prüfers „{pruefer}“ ist auf diesem Rechner erlaubt.",
    poNichtErlaubt: "Das Prüfprogramm des Prüfers „{pruefer}“ ist auf diesem Rechner nicht erlaubt und startet darum nicht:\n"
      + "{aufruf}\n"
      + "Erlaube es nur, wenn du es selbst eingerichtet hast, im Zweifel nicht. Gib dazu auf diesem Rechner selbst {schritt} ein.",
    poAbweichend: "Die Einstellungen nennen für den Prüfer „{pruefer}“ einen anderen Aufruf als den, den du auf diesem Rechner erlaubt hast. "
      + "Das Prüfprogramm startet darum nicht.\n"
      + "Bisher erlaubt: {bisher}\n"
      + "Jetzt eingetragen: {aufruf}\n"
      + "Hast du diese Änderung an den Einstellungen nicht erwartet, weise sie zurück und erlaube nichts. "
      + "Hast du sie selbst gemacht, gib auf diesem Rechner selbst {schritt} ein.",
    poWeitergabeAbweichend: "Die Einstellungen reichen dem Prüfer „{pruefer}“ andere Zugangsdaten weiter, als du auf diesem Rechner erlaubt hast. "
      + "Das Prüfprogramm startet darum nicht.\n"
      + "Aufruf: {aufruf}\n"
      + "Bisher erlaubt: {weitergabeBisher}\n"
      + "Jetzt eingetragen: {weitergabe}\n"
      + "Hast du diese Änderung an den Einstellungen nicht erwartet, weise sie zurück und erlaube nichts. "
      + "Hast du sie selbst gemacht, gib auf diesem Rechner selbst {schritt} ein.",
    poWeitergabeAelter: "Du hast den Prüfer „{pruefer}“ auf diesem Rechner erlaubt mit einem älteren Stand des Kits, der die Weitergabe nicht kennt. "
      + "Diese Erlaubnis gibt die Prüfung nicht frei, das Prüfprogramm startet darum nicht.\n"
      + "Aufruf: {aufruf}\n"
      + "Bisher erlaubt: {weitergabeBisher}\n"
      + "Jetzt eingetragen: {weitergabe}\n"
      + "Erlaube es mit dem Stand des Kits, mit dem diese Prüfung läuft: Gib auf diesem Rechner selbst {schritt} ein.",
    weitergabe: "Variablen: {variablen}; Anmeldedaten der Modellfamilie: {familie}",
    keine: "keine",
    poImProjekt: "Das Prüfprogramm des Prüfers „{pruefer}“ lässt sich so nicht erlauben und startet nicht:\n"
      + "{aufruf}\n"
      + "{grund}\n"
      + "Ist das geändert, gib auf diesem Rechner selbst {schritt} ein.",
    poImProjektAbweichend: "Die Einstellungen nennen für den Prüfer „{pruefer}“ einen anderen Aufruf als den, den du auf diesem Rechner erlaubt hast. "
      + "Der neue lässt sich so nicht erlauben, und das Prüfprogramm startet nicht.\n"
      + "Bisher erlaubt: {bisher}\n"
      + "Jetzt eingetragen: {aufruf}\n"
      + "{grund}\n"
      + "Hast du diese Änderung an den Einstellungen nicht erwartet, weise sie zurück und erlaube nichts. "
      + "Hast du sie selbst gemacht, behebe den Grund und gib dann auf diesem Rechner selbst {schritt} ein.",
    poNichtGefunden: "Das Prüfprogramm des Prüfers „{pruefer}“ wurde auf diesem Rechner nicht gefunden ({programm}) und startet darum nicht. "
      + "Ist es eingerichtet, gib auf diesem Rechner selbst {schritt} ein.",
    poOhneLesegrenze: "Für das Prüfprogramm des Prüfers „{pruefer}“ steht nicht fest, mit welchen Angaben es nur liest. "
      + "Es startet darum nicht und lässt sich noch nicht erlauben. "
      + "Trage die Angaben in den Einstellungen ein ({feld}) und gib danach auf diesem Rechner selbst {schritt} ein.",
    poAblageUnlesbar: "Das Prüfprogramm des Prüfers „{pruefer}“ startet nicht. Ist der folgende Fehler behoben, gib auf diesem Rechner selbst {schritt} ein.",
    poGrundDatei: "Die Angabe „{wort}“ führt ins Projekt, zu {datei}. Das Prüfprogramm und jede Datei, die der Aufruf nennt, müssen außerhalb des Projekts liegen.",
    poGrundStarter: "Das Programm {starter} sucht im Projekt, was es startet. Installiere das Prüfprogramm außerhalb des Projekts und trage es direkt ein.",
    poGrundStartform: "Das Programm {programm} kann Code aus dem Projekt nachladen, den es über einen Namen findet. Trage dahinter als erste Angabe eine Programmdatei außerhalb des Projekts mit ihrem vollständigen Ort ein, ohne Schalter davor, oder trage das Prüfprogramm direkt ein.",
    poGrundVariable: "Der Eintrag reicht Variablen weiter, über die ein Programm fremden Code nachladen kann: {variablen}. Nimm sie aus den Einstellungen.",
    poGrundLage: "Es lässt sich nicht feststellen, ob der Aufruf außerhalb des Projekts liegt: {fehler}",
    ausfall: "Der Prüfer „{pruefer}“ fällt auf dem Rechner {rechner} aus, der Lauf geht ohne ihn weiter. {grund}",
    ausfallNichtGemeldet: "Der Ausfall des Prüfers „{pruefer}“ fehlt in der Sammelmeldung: {fehler}",
    einstellungenKaputt: "Die Einstellungen des Projekts lassen sich nicht lesen: {datei}. Welche Prüfprogramme sie nennen, bleibt offen.",
    frageNeu: "Der Prüfer „{pruefer}“ soll auf diesem Rechner dieses Programm starten:\n"
      + "{aufruf}",
    frageAbweichend: "Die Einstellungen nennen für den Prüfer „{pruefer}“ einen anderen Aufruf als den, den du bisher erlaubt hast.\n"
      + "Bisher erlaubt: {bisher}\n"
      + "Jetzt eingetragen: {aufruf}\n"
      + "Hast du diese Änderung an den Einstellungen nicht erwartet, weise sie zurück und antworte mit Nein.",
    frageVariablen: "Zusätzlich bekommt es den Inhalt dieser Variablen; hier stehen nur die Namen: {variablen}",
    frageFamilie: "Es gilt als Prüfer der Modellfamilie „{familie}“ und bekommt die Anmeldedaten ihres Anbieters.",
    frageWeitergabeAbweichend: "Die Einstellungen reichen dem Prüfer „{pruefer}“ andere Zugangsdaten weiter, als du bisher erlaubt hast.\n"
      + "Aufruf: {aufruf}\n"
      + "Bisher erlaubt: {weitergabeBisher}\n"
      + "Jetzt eingetragen: {weitergabe}\n"
      + "Hast du diese Änderung an den Einstellungen nicht erwartet, weise sie zurück und antworte mit Nein.",
    frageSchluss: "Das Programm läuft mit allen deinen Rechten. Erlaube es nur, wenn du es selbst eingerichtet hast, im Zweifel nicht.\n"
      + "Erlauben? (ja/nein, Vorgabe nein) ",
    festgehalten: "Dieser Aufruf ist jetzt auf diesem Rechner erlaubt, in jedem Projekt ({datei}).",
    nichtsFestgehalten: "Nicht erlaubt, nichts festgehalten.",
    lageGeaendert: "Der Aufruf hat sich während der Frage geändert. Es wurde nichts festgehalten.",
    schonAbgelehnt: "Der Prüfer „{pruefer}“ nennt denselben Aufruf; deine Antwort gilt auch für ihn.",
    listeErlaubt: "Auf diesem Rechner erlaubte Prüfprogramme:",
    nichtsErlaubt: "Auf diesem Rechner ist kein Prüfprogramm erlaubt.",
    keinPruefprogramm: "Die Einstellungen dieses Projekts nennen kein Prüfprogramm, das eine Erlaubnis braucht.",
    ablageNeuer: "Ein neuerer Stand des Kits hat hier schon Erlaubnisse eingetragen. Dieser Stand kennt nicht jede Angabe, die der neuere verlangt: "
      + "Was du hier erlaubst, gibt eine Prüfung mit dem neueren Stand vielleicht nicht frei. Erlaube dann mit dem Aufruf, den ihre Meldung nennt.",
    nichtAlleErlaubt: "Nicht jedes Prüfprogramm dieses Projekts ist erlaubt. Was nicht erlaubt ist, startet nicht.",
    frageZuruecknehmen: "Welche Erlaubnis willst du zurücknehmen? (Nummer, leer lässt alles, wie es ist) ",
    nummerUnbekannt: "Diese Nummer steht nicht in der Liste.",
    nichtsZurueckgenommen: "Nichts zurückgenommen.",
    zurueckgenommen: "Zurückgenommen. Dieser Aufruf startet erst wieder, wenn du ihn neu erlaubst:\n{aufruf}",
    nurMensch: "Ein Prüfprogramm erlauben oder eine Erlaubnis zurücknehmen kann nur der Mensch, der selbst an einem Terminal dieses Rechners antwortet. "
      + "In einer Sitzung der KI, in einem automatischen Lauf und mit weitergeleiteter Eingabe geht das nicht. Es wurde nichts geändert.\n"
      + "Gib dazu in einem eigenen Terminal selbst ein: {schritt}",
    argumentUnbekannt: "reviewer {befehl} nimmt die Angabe „{argument}“ nicht an — nichts geändert. "
      + "Ohne Frage lässt sich nichts erlauben; nur reviewer confirm kennt --program <absoluter Pfad>.",
    programmNichtAbsolut: "Hinter --program gehört der absolute Pfad des Programms — nichts geändert.",
    programmOhnePruefer: "Kein Prüfer in den Einstellungen nennt ein Programm mit dem Namen von {programm}, das der Rechner selbst suchen soll — nichts geändert.",
  }),
  en: Object.freeze({
    ablageUnlesbar: "The kit cannot safely read which review programs you have allowed on this computer. "
      + "Until this is fixed, none counts as allowed, and the file is not changed.\n"
      + "\n"
      + "Details for support\n"
      + "File: {datei}\n"
      + "Reason: {grund}",
    ablageGesperrt: "Another process is currently changing which review programs are allowed on this computer. "
      + "Nothing was changed; try again in a moment.\n"
      + "\n"
      + "Details for support\n"
      + "Lock: {sperre}\n"
      + "If it remains although no process is running any more, delete it by hand.",
    grundKaputt: "The content does not have the expected form. Check the file, or rename it and allow the review programs again.",
    grundNichtLesbar: "The file cannot be read ({fehler}).",
    grundImProjekt: "The file is in the project, or a link leads there ({ort}). It must be outside every working copy of the project.",
    grundArbeitskopien: "The working copies of the project at {ort} cannot be determined (git worktree list).",
    grundHeimatordner: "The operating system names no home directory for the signed-in user ({fehler}).",
    aufrufUngueltig: "An allowed call needs the full path of the program and the list of its arguments — nothing recorded.",
    prueferFehlt: "The name of the reviewer is missing for the allowed call — nothing recorded.",
    poErlaubt: "The review program of the reviewer “{pruefer}” is allowed on this computer.",
    poNichtErlaubt: "The review program of the reviewer “{pruefer}” is not allowed on this computer and therefore does not start:\n"
      + "{aufruf}\n"
      + "Allow it only if you set it up yourself; when in doubt, do not. To allow it, enter {schritt} yourself on this computer.",
    poAbweichend: "For the reviewer “{pruefer}”, the settings name a different call from the one you allowed on this computer. "
      + "The review program therefore does not start.\n"
      + "Allowed so far: {bisher}\n"
      + "Entered now: {aufruf}\n"
      + "If you did not expect this change to the settings, reject it and allow nothing. "
      + "If you made it yourself, enter {schritt} yourself on this computer.",
    poWeitergabeAbweichend: "The settings pass different access data to the reviewer “{pruefer}” from what you allowed on this computer. "
      + "The review program therefore does not start.\n"
      + "Call: {aufruf}\n"
      + "Allowed so far: {weitergabeBisher}\n"
      + "Entered now: {weitergabe}\n"
      + "If you did not expect this change to the settings, reject it and allow nothing. "
      + "If you made it yourself, enter {schritt} yourself on this computer.",
    poWeitergabeAelter: "You allowed the reviewer “{pruefer}” on this computer with an older state of the kit that does not know the passing on of access data. "
      + "This permission does not clear the check, so the review program does not start.\n"
      + "Call: {aufruf}\n"
      + "Allowed so far: {weitergabeBisher}\n"
      + "Entered now: {weitergabe}\n"
      + "Allow it with the state of the kit this check runs with: enter {schritt} yourself on this computer.",
    weitergabe: "variables: {variablen}; sign-in data of the model family: {familie}",
    keine: "none",
    poImProjekt: "The review program of the reviewer “{pruefer}” cannot be allowed like this and does not start:\n"
      + "{aufruf}\n"
      + "{grund}\n"
      + "Once that is changed, enter {schritt} yourself on this computer.",
    poImProjektAbweichend: "For the reviewer “{pruefer}”, the settings name a different call from the one you allowed on this computer. "
      + "The new one cannot be allowed like this, and the review program does not start.\n"
      + "Allowed so far: {bisher}\n"
      + "Entered now: {aufruf}\n"
      + "{grund}\n"
      + "If you did not expect this change to the settings, reject it and allow nothing. "
      + "If you made it yourself, fix the reason and then enter {schritt} yourself on this computer.",
    poNichtGefunden: "The review program of the reviewer “{pruefer}” was not found on this computer ({programm}) and therefore does not start. "
      + "Once it is set up, enter {schritt} yourself on this computer.",
    poOhneLesegrenze: "It is not known which arguments make the review program of the reviewer “{pruefer}” read only. "
      + "It therefore does not start and cannot be allowed yet. "
      + "Enter the arguments in the settings ({feld}), then enter {schritt} yourself on this computer.",
    poAblageUnlesbar: "The review program of the reviewer “{pruefer}” does not start. Once the following error is fixed, enter {schritt} yourself on this computer.",
    poGrundDatei: "The argument “{wort}” leads into the project, to {datei}. The review program and every file the call names must be outside the project.",
    poGrundStarter: "The program {starter} looks in the project for what it starts. Install the review program outside the project and enter it directly.",
    poGrundStartform: "The program {programm} can load code from the project that it finds by a name. As its first argument, enter a program file outside the project with its full location, without switches before it, or enter the review program directly.",
    poGrundVariable: "The entry passes on variables through which a program can load foreign code: {variablen}. Remove them from the settings.",
    poGrundLage: "It cannot be determined whether the call is outside the project: {fehler}",
    ausfall: "The reviewer “{pruefer}” drops out on the computer {rechner}; the run continues without it. {grund}",
    ausfallNichtGemeldet: "The failure of the reviewer “{pruefer}” is missing from the collective notice: {fehler}",
    einstellungenKaputt: "The settings of the project cannot be read: {datei}. Which review programs they name remains open.",
    frageNeu: "The reviewer “{pruefer}” is to start this program on this computer:\n"
      + "{aufruf}",
    frageAbweichend: "For the reviewer “{pruefer}”, the settings name a different call from the one you have allowed so far.\n"
      + "Allowed so far: {bisher}\n"
      + "Entered now: {aufruf}\n"
      + "If you did not expect this change to the settings, reject it and answer no.",
    frageVariablen: "It also receives the content of these variables; only their names are shown here: {variablen}",
    frageFamilie: "It counts as a reviewer of the model family “{familie}” and receives the sign-in data of its provider.",
    frageWeitergabeAbweichend: "The settings pass different access data to the reviewer “{pruefer}” from what you have allowed so far.\n"
      + "Call: {aufruf}\n"
      + "Allowed so far: {weitergabeBisher}\n"
      + "Entered now: {weitergabe}\n"
      + "If you did not expect this change to the settings, reject it and answer no.",
    frageSchluss: "The program runs with all your rights. Allow it only if you set it up yourself; when in doubt, do not.\n"
      + "Allow it? (yes/no, default no) ",
    festgehalten: "This call is now allowed on this computer, in every project ({datei}).",
    nichtsFestgehalten: "Not allowed, nothing recorded.",
    lageGeaendert: "The call changed while the question was open. Nothing was recorded.",
    schonAbgelehnt: "The reviewer “{pruefer}” names the same call; your answer applies to it as well.",
    listeErlaubt: "Review programs allowed on this computer:",
    nichtsErlaubt: "No review program is allowed on this computer.",
    keinPruefprogramm: "The settings of this project name no review program that needs permission.",
    ablageNeuer: "A newer state of the kit has already entered permissions here. This state does not know every detail the newer one requires: "
      + "what you allow here may not clear a check with the newer state. In that case allow with the call its message names.",
    nichtAlleErlaubt: "Not every review program of this project is allowed. What is not allowed does not start.",
    frageZuruecknehmen: "Which permission do you want to withdraw? (number, empty leaves everything as it is) ",
    nummerUnbekannt: "This number is not in the list.",
    nichtsZurueckgenommen: "Nothing withdrawn.",
    zurueckgenommen: "Withdrawn. This call starts again only once you allow it anew:\n{aufruf}",
    nurMensch: "Only the human who answers in person at a terminal of this computer can allow a review program or withdraw a permission. "
      + "It is not possible in a session of the AI, in an automatic run or with forwarded input. Nothing was changed.\n"
      + "To do so, enter this yourself in a terminal of your own: {schritt}",
    argumentUnbekannt: "reviewer {befehl} does not take the argument “{argument}” — nothing changed. "
      + "Nothing can be allowed without the question; only reviewer confirm knows --program <absolute path>.",
    programmNichtAbsolut: "--program needs the absolute path of the program — nothing changed.",
    programmOhnePruefer: "No reviewer in the settings names a program called like {programm} that the computer is to find itself — nothing changed.",
  }),
});
