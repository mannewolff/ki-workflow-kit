// SPDX-License-Identifier: MIT
/**
 * texte/board-adapter.mjs — die Texttabelle von board/adapter.mjs (Issue #1526). Eigener Teil, damit
 * `sonar.cpd.exclusions` die gleich gebauten Haelften de und en ausnehmen kann, ohne die
 * Logik des Moduls aus der Duplikatsmessung zu nehmen. Das Modul importiert die Tabelle und
 * exportiert sie unter demselben Namen weiter.
 */

// ============================================================
// Texte an den Menschen (Issue #1480, Plan #1420 E13/E14)
// ============================================================

/**
 * Die Meldungen der Adapter je Sprache. Vertragswerte bleiben ausserhalb (E14): Feldnamen,
 * Rueckmeldungen, HTTP-Status und die Meldungen, die gh, glab und der Server selbst liefern.
 */
export const TEXTE = Object.freeze({
  de: Object.freeze({
    projektAutomatisch: "Hinweis: github.projectNumber fehlt in workflow.config.json, verwende automatisch "
      + "erkanntes einziges GitHub Project #{num} ('{titel}') fuer Owner '{owner}'. "
      + "Zur dauerhaften Fixierung ergaenzen: '\"github\": { \"projectNumber\": {num} }'",
    projektKeines: "github.projectNumber fehlt in workflow.config.json, und Owner '{owner}' hat kein GitHub Project. "
      + "Bitte erganzen: '\"github\": { \"projectNumber\": <N> }'",
    projektMehrere: "github.projectNumber fehlt in workflow.config.json, Owner '{owner}' hat mehrere Projects: {liste}. "
      + "Bitte erganzen: '\"github\": { \"projectNumber\": <N> }'",
    projektNichtGefunden: "GitHub Project #{num} nicht gefunden fuer Owner '{owner}'",
    statusFeldFehlt: "Kein 'Status'-Feld in GitHub Project #{num} gefunden",
    spalteSchreibweise: "Hinweis: workflow.config.json konfiguriert fuer Status '{status}' das Label '{label}', "
      + "das GitHub Project verwendet tatsaechlich '{option}' (Gross-/Kleinschreibung weicht ab). "
      + "Aktuell noch per Fallback erkannt — zur Vermeidung stiller Folgefehler bitte in "
      + "workflow.config.json anpassen: '\"columns\": { \"{status}\": \"{option}\" }'",
    issueNichtImRepo: "Issue #{id} nicht in Repo '{repo}' gefunden",
    issueNichtImBoard: "Issue #{id} nicht im Project Board #{num} gefunden",
    ghUrlUnlesbar: "Konnte Issue-URL aus gh-Ausgabe nicht lesen: {ausgabe}",
    boardZuordnungFehlgeschlagen: "Hinweis: Board-Zuordnung fehlgeschlagen: {grund}",
    keinStatusFilter: "Hinweis: Kein eindeutiges GitHub Project bestimmbar, kein Board-Status-Filter moeglich. Liste alle offenen Issues.",
    statusOhneOption: "Status '{status}' hat keine Entsprechung im GitHub Project",
    labelsNichtNachgeschlagen: "Hinweis: Labels konnten nicht nachgeschlagen werden ({grund}). Liste ohne Labels.",
    statusUpdateFehlgeschlagen: "Status-Update fehlgeschlagen (auch nach Cache-Refresh): {grund} (urspruenglicher Fehler: {erster})",
    keinJson: "{aufruf} lieferte kein gueltiges JSON: {auszug}",
    enforcementUnbekannt: "enforcement '{wert}' unbekannt. Erwartet: active | disabled",
    rulesetFremd: "Ruleset '{name}' gehoert nicht dem Kit (Name ohne '{praefix}') — es wird nicht angefasst.",
    rulesetFehlt: "Ruleset '{name}' in '{repo}' nicht gefunden.",
    glabIdUnlesbar: "Konnte Issue-ID aus glab-Ausgabe nicht lesen: {ausgabe}",
    backlogLabelFehlgeschlagen: "Hinweis: Backlog-Label konnte nicht gesetzt werden: {grund}",
    kommentareNichtAbrufbar: "Hinweis: Kommentare nicht abrufbar: {grund}",
    gitlabOhneLabel: "Status '{status}' hat kein GitLab-Label-Mapping",
    deleteRefOhneLease: "Pruefzweig '{zweig}' wird nicht geloescht: Ohne den eigenen Commit als Lease koennte ein fremder Stand verschwinden.",
    sicherungZielGesperrt: "Push auf '{zweig}' abgelehnt: Haupt-, Veroeffentlichungs- und Pruefzweig sind nie Ziel des Sicherns.",
    sicherungZielFremd: "Push auf '{zweig}' abgelehnt: Erlaubt ist nur der eigene Sicherungszweig '{erlaubt}'.",
    nichtGemergt: "Pull Request {nummer} ist nicht gemergt (Stand {stand})",
    kopfFehlt: "Pull Request {nummer} wird ohne geprueften Kopf nicht gemergt",
    kopfAbweichend: "Pull Request {nummer} wurde mit Kopf {kopf} gemergt, geprueft war {geprueft}",
    neustartOhneBuildDienst: "Ohne Build-Dienst gibt es keinen Lauf, dessen Jobs das Kit neu starten könnte.",
    ciPfadFehlt: "GitLab nennt ci_config_path des Projekts nicht (fehlen Rechte?)",
    schutzGitlab: "Bei GitLab richtet das Kit keinen Schutz ein: Haupt- und Veroeffentlichungszweig "
      + "bleiben ungeschuetzt und nehmen auch einen ungeprueften Push an push main vorbei an.",
    schutzLocal: "Bei codeHost local gibt es keinen Code-Host, der einen Push abweisen koennte: "
      + "Haupt- und Veroeffentlichungszweig bleiben ungeschuetzt.",
    issueDateiFehlt: "Issue {id} nicht gefunden: {pfad}",
    issueKennungUngueltig: "Issue-Kennung {id} ist kein Dateiname im Kartenordner",
    issueDateiLink: "Kartendatei {pfad} ist keine gewoehnliche Datei (etwa ein symbolischer Link) — nicht gelesen und nicht geschrieben",
    kartenordnerLink: "Kartenordner {pfad} ist ein symbolischer Link — keine Karte gelesen oder geschrieben",
    kommentarFehlt: "Kommentar {kommentar} an Issue {id} nicht gefunden.",
    kommentarOhneLaufzeile: "Kommentar {kommentar} an Issue {id} traegt nicht die Zeile '{zeile}' — kein Ersetzen.",
    bodyMitKommentarkopf: "Der neue Body von Issue {id} enthaelt einen Kommentarkopf ('---' und '**Kommentar** (…)'). Im lokalen Tracker beginnt dort ein Kommentar — Body nicht geschrieben, Kommentare per 'issue comment' anhaengen.",
    zugangHost: "Die Adresse des Leitstands ist kein reiner HTTPS-Ursprung (https://<host>) — keine Anfrage gesendet.",
    zugangToken: "Der uebergebene Zugang zum Leitstand fehlt oder ist unlesbar — keine Anfrage gesendet.",
    zugangNurLesen: "Mit dem uebergebenen Zugang wird nur gelesen: {methode} {pfad} nicht gesendet.",
    klartextToken: "kein Klartext-Token in workflow.config.json — nutze TBX_TOKEN oder toolbox.tokenFile.",
    tokenDateiUnlesbar: "toolbox.tokenFile '{datei}' nicht lesbar: {grund}",
    tokenDateiLeer: "toolbox.tokenFile '{datei}' ist leer.",
    tokenDateiGeteilt: "toolbox.tokenFile '{datei}' steht in der gemeinsamen workflow.config.json und gilt dort nicht: Der Schluessel bestimmt, "
      + "an welches Projekt der Aufgabentafel das Kit schreibt, und die gemeinsame Datei kann jeder im Team aendern. Das Kit fragt die Tafel nicht. "
      + "Stammt der Eintrag von dir, trag ihn in .claude/workflow.config.local.json ein und nimm ihn aus der gemeinsamen Datei.",
    keinToken: "Kein Toolbox-Token gefunden. Drei Wege: TBX_TOKEN als Umgebungsvariable setzen, "
      + "toolbox.tokenFile in workflow.config.local.json auf eine Token-Datei zeigen lassen, "
      + "oder Token in der Web-UI erzeugen und 'tbx auth login' ausfuehren.",
    quelleLogin: "Der globale tbx-Login",
    quelleUmgebung: "TBX_TOKEN",
    quelleDatei: "Das Token aus toolbox.tokenFile",
    quelleKit: "Der Zugang des Kits (kit-token.json)",
    quelleKitProjekt: "Der Zugang des Kits für dieses Projekt",
    kitDateiKaputt: "Der Zugang des Kits für dieses Projekt in '{datei}' ist nicht lesbar, leer oder kaputt. Das Kit fragt die Aufgabentafel nicht, "
      + "damit es nicht an eine fremde schreibt. Den Zugang als {\"token\": \"…\"} neu ablegen oder die Datei entfernen.",
    createAntwortUnerwartet: "Unerwartete Create-Response der Kanban-API (weder 'number' noch 'id'): {antwort}",
    keinHost: "Kein Toolbox-Host gefunden. toolbox.host in workflow.config.json setzen oder 'tbx auth login' ausfuehren.",
    tokenUngueltig: "Token ungueltig oder widerrufen. Bitte 'tbx auth login' erneut ausfuehren.",
    labelsRouteFehlt: "Dieser kanban-kit bietet die Labelliste noch nicht an (GET /api/kanban/labels antwortet mit 404); ein neuerer Stand liefert sie.",
    wiederholZeile: "board: {methode} {pfad} — Versuch {versuch} endete mit {grund}, erneut in {warte} ms (Frist {frist} s)",
    apiNichtErreichbar: "Toolbox-API nicht erreichbar ({host}): {grund}",
    apiFehler: "Toolbox-API-Fehler: {grund}",
    netzfehler: "Netzfehler ({name}: {meldung})",
    unklarKopf: "Ausgang unklar: {methode} {pfad} ging hinaus, blieb aber ohne verwertbare Antwort — "
      + "die Wirkung kann eingetreten sein.",
    unklarOhneSchluessel: "Der Aufruf lief ohne Idempotenz-Schluessel; eine blinde Wiederholung "
      + "kann ihn ein zweites Mal ausfuehren. Erst am Board nachsehen.",
    unklarMitSchluessel: "Schluessel: {schluessel}. Mit genau diesem Schluessel wiederholen — derselbe "
      + "Schluessel fuehrt die Wirkung hoechstens einmal aus:",
    statusUngueltig: "Ungueltiger Status '{status}'. Gueltig: {gueltig}",
    issueFehlt: "Issue {id} nicht gefunden",
    direktOhneNummer: "Direktes Anlegen lieferte keine Board-Nummer — die Instanz kennt 'direct' offenbar nicht. "
      + "Die Toolbox-Instanz aktualisieren; dann legt sie direkt ins Backlog an.",
    startauftragZugang: "Startaufträge zählen nur mit einem Zugang des Kits an der Aufgabentafel; dieser Rechner hat keinen, oder die Tafel nannte seine Art nicht. Den Pfad der Datei nennt `node .claude/kit/board.mjs doctor` unter „Zugang des Kits“.",
    startauftragKonto: "Startaufträge zählen nur vom eigenen Konto; die Anmeldung auf diesem Rechner nannte keines.",
    routeUnbekannt: "Die Toolbox-Instanz kennt die Route PATCH {pfad} nicht (HTTP {status}) — Kommentare lassen sich dort nicht ersetzen.",
    labelNichtDefiniert: "Label '{name}' ist am Board nicht definiert. Die Definition muss einmal je Board angelegt werden "
      + "({route}), danach setzt und entfernt die Automatik sie.",
    auftragFehler: "Veroeffentlichungsauftrag an der Tafel: {methode} {pfad} gescheitert — {grund}",
    auftragAntwortUnerwartet: "Veroeffentlichungsauftrag an der Tafel: POST {pfad} lieferte keine 'id': {antwort}",
    anhangGrenzenUnerwartet: "Grenzen für Anhänge an der Tafel: GET {pfad} lieferte maxBytes oder maxPerCard nicht oder nicht lesbar.",
    zustimmungAntwortUnerwartet: "Dauerhafte Zustimmung an der Tafel: GET {pfad} lieferte das Feld '{feld}' nicht oder nicht lesbar.",
    dialogAntwortUnerwartet: "Karten im Backlog von der Tafel: GET {pfad} lieferte keine Liste 'items'.",
    trackerUnbekannt: "Unbekannter issueTracker: '{name}'. Erwartet: github | gitlab | local | toolbox",
    codeHostUnbekannt: "Unbekannter codeHost: '{name}'. Erwartet: github | gitlab | local",
  }),
  en: Object.freeze({
    projektAutomatisch: "Note: github.projectNumber is missing in workflow.config.json, using the automatically "
      + "detected only GitHub Project #{num} ('{titel}') for owner '{owner}'. "
      + "To pin it permanently, add: '\"github\": { \"projectNumber\": {num} }'",
    projektKeines: "github.projectNumber is missing in workflow.config.json, and owner '{owner}' has no GitHub Project. "
      + "Please add: '\"github\": { \"projectNumber\": <N> }'",
    projektMehrere: "github.projectNumber is missing in workflow.config.json, owner '{owner}' has several Projects: {liste}. "
      + "Please add: '\"github\": { \"projectNumber\": <N> }'",
    projektNichtGefunden: "GitHub Project #{num} not found for owner '{owner}'",
    statusFeldFehlt: "No 'Status' field found in GitHub Project #{num}",
    spalteSchreibweise: "Note: workflow.config.json configures the label '{label}' for status '{status}', "
      + "the GitHub Project actually uses '{option}' (case differs). "
      + "Still recognised by fallback for now — to avoid silent follow-up errors, please adjust "
      + "workflow.config.json: '\"columns\": { \"{status}\": \"{option}\" }'",
    issueNichtImRepo: "Issue #{id} not found in repo '{repo}'",
    issueNichtImBoard: "Issue #{id} not found in Project Board #{num}",
    ghUrlUnlesbar: "Could not read the issue URL from the gh output: {ausgabe}",
    boardZuordnungFehlgeschlagen: "Note: adding to the board failed: {grund}",
    keinStatusFilter: "Note: no unique GitHub Project could be determined, no board status filter possible. Listing all open issues.",
    statusOhneOption: "Status '{status}' has no counterpart in the GitHub Project",
    labelsNichtNachgeschlagen: "Note: labels could not be looked up ({grund}). Listing without labels.",
    statusUpdateFehlgeschlagen: "Status update failed (even after cache refresh): {grund} (original error: {erster})",
    keinJson: "{aufruf} returned no valid JSON: {auszug}",
    enforcementUnbekannt: "enforcement '{wert}' unknown. Expected: active | disabled",
    rulesetFremd: "Ruleset '{name}' does not belong to the kit (name without '{praefix}') — it is left untouched.",
    rulesetFehlt: "Ruleset '{name}' not found in '{repo}'.",
    glabIdUnlesbar: "Could not read the issue ID from the glab output: {ausgabe}",
    backlogLabelFehlgeschlagen: "Note: the backlog label could not be set: {grund}",
    kommentareNichtAbrufbar: "Note: comments not available: {grund}",
    gitlabOhneLabel: "Status '{status}' has no GitLab label mapping",
    deleteRefOhneLease: "Check branch '{zweig}' is not deleted: without the own commit as lease a foreign state could disappear.",
    sicherungZielGesperrt: "Push to '{zweig}' refused: the main, release and check branches are never a backup target.",
    sicherungZielFremd: "Push to '{zweig}' refused: only the own backup branch '{erlaubt}' is allowed.",
    nichtGemergt: "Pull request {nummer} is not merged (state {stand})",
    kopfFehlt: "Pull request {nummer} is not merged without a checked head",
    kopfAbweichend: "Pull request {nummer} was merged with head {kopf}, the checked one was {geprueft}",
    neustartOhneBuildDienst: "Without a build service there is no run whose jobs the kit could restart.",
    ciPfadFehlt: "GitLab does not name ci_config_path of the project (missing permissions?)",
    schutzGitlab: "With GitLab the kit sets up no protection: the main and release branches "
      + "stay unprotected and also accept an unchecked push that bypasses push main.",
    schutzLocal: "With codeHost local there is no code host that could reject a push: "
      + "the main and release branches stay unprotected.",
    issueDateiFehlt: "Issue {id} not found: {pfad}",
    issueKennungUngueltig: "Issue id {id} is not a file name in the issues folder",
    issueDateiLink: "Issue file {pfad} is not a regular file (for example a symbolic link) — neither read nor written",
    kartenordnerLink: "Issues folder {pfad} is a symbolic link — no issue read or written",
    kommentarFehlt: "Comment {kommentar} on issue {id} not found.",
    kommentarOhneLaufzeile: "Comment {kommentar} on issue {id} does not carry the line '{zeile}' — not replaced.",
    bodyMitKommentarkopf: "The new body of issue {id} contains a comment header ('---' and '**Kommentar** (…)'). In the local tracker a comment starts there — body not written, add comments with 'issue comment'.",
    zugangHost: "The address of the control centre is not a plain HTTPS origin (https://<host>) — no request sent.",
    zugangToken: "The access passed for the control centre is missing or unreadable — no request sent.",
    zugangNurLesen: "The access passed is for reading only: {methode} {pfad} not sent.",
    klartextToken: "no plain-text token in workflow.config.json — use TBX_TOKEN or toolbox.tokenFile.",
    tokenDateiUnlesbar: "toolbox.tokenFile '{datei}' not readable: {grund}",
    tokenDateiLeer: "toolbox.tokenFile '{datei}' is empty.",
    tokenDateiGeteilt: "toolbox.tokenFile '{datei}' is set in the shared workflow.config.json and does not apply there: the key decides "
      + "which project on the task board the kit writes to, and anyone on the team can change the shared file. The kit does not contact the board. "
      + "If the entry is yours, put it into .claude/workflow.config.local.json and remove it from the shared file.",
    keinToken: "No Toolbox token found. Three ways: set TBX_TOKEN as an environment variable, "
      + "point toolbox.tokenFile in workflow.config.local.json to a token file, "
      + "or create a token in the web UI and run 'tbx auth login'.",
    quelleLogin: "The global tbx login",
    quelleUmgebung: "TBX_TOKEN",
    quelleDatei: "The token from toolbox.tokenFile",
    quelleKit: "The kit's access (kit-token.json)",
    quelleKitProjekt: "The kit's access for this project",
    kitDateiKaputt: "The kit's access for this project in '{datei}' is unreadable, empty or broken. The kit does not contact the task board, "
      + "so that it does not write to someone else's. Store the access again as {\"token\": \"…\"} or remove the file.",
    createAntwortUnerwartet: "Unexpected create response of the Kanban API (neither 'number' nor 'id'): {antwort}",
    keinHost: "No Toolbox host found. Set toolbox.host in workflow.config.json or run 'tbx auth login'.",
    tokenUngueltig: "Token invalid or revoked. Please run 'tbx auth login' again.",
    labelsRouteFehlt: "This kanban-kit does not offer the label list yet (GET /api/kanban/labels answers 404); a newer version provides it.",
    wiederholZeile: "board: {methode} {pfad} — attempt {versuch} ended with {grund}, retrying in {warte} ms (deadline {frist} s)",
    apiNichtErreichbar: "Toolbox API not reachable ({host}): {grund}",
    apiFehler: "Toolbox API error: {grund}",
    netzfehler: "network error ({name}: {meldung})",
    unklarKopf: "Outcome unclear: {methode} {pfad} went out but got no usable response — "
      + "the effect may have taken place.",
    unklarOhneSchluessel: "The call ran without an idempotency key; a blind retry "
      + "may execute it a second time. Check the board first.",
    unklarMitSchluessel: "Key: {schluessel}. Retry with exactly this key — the same "
      + "key executes the effect at most once:",
    statusUngueltig: "Invalid status '{status}'. Valid: {gueltig}",
    issueFehlt: "Issue {id} not found",
    direktOhneNummer: "Direct creation returned no board number — the instance apparently does not know 'direct'. "
      + "Update the Toolbox instance; it then creates straight into the backlog.",
    startauftragZugang: "Start requests count only with the kit's access to the task board; this computer has none, or the board did not name its kind. `node .claude/kit/board.mjs doctor` names the path of the file under the kit's access.",
    startauftragKonto: "Start requests count only from the own account; the login on this computer named none.",
    routeUnbekannt: "The Toolbox instance does not know the route PATCH {pfad} (HTTP {status}) — comments cannot be replaced there.",
    labelNichtDefiniert: "Label '{name}' is not defined on the board. The definition must be created once per board "
      + "({route}); after that the automation sets and removes it.",
    auftragFehler: "Publish order on the board: {methode} {pfad} failed — {grund}",
    auftragAntwortUnerwartet: "Publish order on the board: POST {pfad} returned no 'id': {antwort}",
    anhangGrenzenUnerwartet: "Limits for attachments on the board: GET {pfad} returned maxBytes or maxPerCard missing or unreadable.",
    zustimmungAntwortUnerwartet: "Standing consent on the board: GET {pfad} returned the field '{feld}' missing or unreadable.",
    dialogAntwortUnerwartet: "Backlog cards from the board: GET {pfad} returned no list 'items'.",
    trackerUnbekannt: "Unknown issueTracker: '{name}'. Expected: github | gitlab | local | toolbox",
    codeHostUnbekannt: "Unknown codeHost: '{name}'. Expected: github | gitlab | local",
  }),
});
