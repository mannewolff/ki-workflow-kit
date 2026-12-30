#!/usr/bin/env node
// SPDX-License-Identifier: MIT
/**
 * board.mjs — Provider-agnostischer Einstiegspunkt fuer alle Board-Operationen.
 * Liest .claude/workflow.config.json, waehlt anhand issueTracker/codeHost den Adapter
 * und fuehrt die angeforderte Operation aus.
 *
 * QUELLE DER WAHRHEIT: Diese Datei wird im Kit-Repo (claude-workflow-kit) gepflegt.
 * Aenderungen ausschliesslich hier vornehmen, danach `node tools/sync-blobs.mjs`
 * (aktualisiert den eingebetteten Blob in install.mjs).
 *
 * Ausgabe: JSON auf stdout. Einzige Ausnahme: `issue brief` ohne --json schreibt
 * Markdown (Issue #1023). Fehler: Meldung auf stderr, Exit-Code 1.
 *
 * Nutzung:
 *   node board.mjs issue create --title "..." --body "..." [--author-model <modell>]
      Body braucht eine Zeile "Autor-Modell: <modell>"; --author-model oder
      KIT_AGENT_MODEL setzen sie, sonst Abbruch. [--author-model <modell>]
 *       Der Body braucht eine Zeile "Autor-Modell: <modell>" (Issue #266);
 *       --author-model oder KIT_AGENT_MODEL setzen sie, sonst bricht der Aufruf ab.
 *       [--derived-from <nummer>] schickt die Kartennummer des naechsten Vorfahren
 *       mit (Issue #356). Nur der kanbancompat-Tracker wertet sie aus.
 *   node board.mjs issue get <id>
 *   node board.mjs issue activity <id> | issue activity --ids <n,n,...>
 *   node board.mjs issue list [--status <status>]
 *   node board.mjs issue move <id> <status> [--if-content <abdruck>]
 *       '--if-content' zieht nur, solange Titel und Body den Abdruck aus 'app inbox' tragen (Issue #3675);
 *       nach ready haelt die Karte ihn fest, und keine Umsetzung beginnt eine andere Fassung (Issue #3715).
 *   node board.mjs issue update <id> --body "..." | --body-file <pfad> | --body -
 *   node board.mjs issue comment <id> --text "..." | --text-file <pfad> | --text -
 *       '-' liest von stdin, gut fuer kurze Texte. Fuer lange (Review-Befunde) ist
 *       '--text-file' der Weg: eine stueckweise per Shell erzeugte Datei ausserhalb
 *       des Projektverzeichnisses (Issue #584).
 *       '--idempotency-key <wert>' wiederholt 'issue create' und 'issue comment'
 *       gefahrlos, wenn der Ausgang unklar blieb (Issue #834).
 *   node board.mjs issue report <id> --text '<bericht>' | --text-file <pfad> [--without-commit '<begruendung>'] [--author-model <modell>]
 *   node board.mjs issue report <id> --part <n> --text '<stueck>'
 *   node board.mjs issue report <id> [--without-commit '<begruendung>'] [--no-move] [--author-model <modell>]
 *       Legt den Abschlussbericht ab und zieht nach In review, je Lauf idempotent
 *       (Issue #1022): gleicher Bericht desselben Laufs -> nichts, geaenderter ->
 *       ersetzt. --part schreibt Stueck n nach .claude/berichte/, der Aufruf ohne
 *       --text setzt die Stuecke zusammen und schliesst ab. Gezogen wird nur, wenn ein
 *       Commit seit dem Zug nach In progress "Issue #<N>" nennt (Issue #1584); ausgenommen
 *       sind [Mensch]-Karten, und --without-commit '<begruendung>' meldet ohne Commit,
 *       die Begruendung steht als Zeile im Bericht. --no-move (Issue #1786) legt nur den
 *       Bericht ab und zieht nicht; Laufzeile und Commit-Suche beziehen sich dann auf den
 *       Commit in KIT_PACKAGE_BASE (Start der Paket-Arbeitskopie), ohne ihn bricht es ab.
 *       Eine Zeile, die nur aus [[checks]] besteht, ersetzt das Kit durch den Block
 *       'Fuer den Abschlussbericht:' aus .claude/berichte/<id>.checks.md, den
 *       'checks.mjs run --finish <id>' schreibt, und raeumt die Datei mit den Stuecken
 *       (Issue #3401); fehlt sie, bricht es ab und nennt den Aufruf. Ohne die Zeile wie bisher.
 *       Mit Commit traegt der Schwanz des Berichts die Zeilen Commit:, Prüflauf: und
 *       Umgesetzt von: (Issue #1835); --author-model nennt das Modell, Vorgabe
 *       KIT_AGENT_MODEL, fehlt beides, steht "nicht erfasst".
 *   node board.mjs issue run-state <id> --state running|aborted|waiting|done --text-file <pfad>
 *       Label und Kommentar '## Laufstand' einer Karte in einem Zug, wiederholbar
 *       (Issue #1083). Labelnamen aus night.stand.labels.
 *   node board.mjs issue brief <id> [--column ready|in_progress] [--hotfix] [--json]
 *       Aufgabe, Voraussetzungen und das Urteil "darf beginnen" in einem Zug, rein
 *       lesend (Issue #1023). Ausgabe Markdown, mit --json als JSON. Ohne --column
 *       erwartet es mit KIT_FINDING_FIX=1 die Karte in In progress (Issue #3281), ebenso mit
 *       KIT_SESSION_RESUME=1 ausserhalb einer Paket-Arbeitskopie (Issue #3800); liegt sie dann
 *       noch in Ready, darf sie von dort beginnen (Issue #3849). Am eigenen
 *       Rechner nennt es mit pacer.projectMachine den Server (Folge aufDemServer, Issue #3804),
 *       ausser mit --hotfix.
 *   node board.mjs issue start-request <id> [--kind ready|list|chain|repair] [--if-content <abdruck>]
 *       Schreibt den Kommentar '## Startauftrag' an eine Karte in Ready, damit die Umsetzung
 *       auf dem Rechner des Projekts beginnt (Issue #3804, Plan #3796 E2, E6).
 *   node board.mjs issue pinned-coverage <plan> [--fix]
 *       Gleicht die Stellen unter '### Festgeschriebenes Verhalten' des Plans mit den Zeilen
 *       'Festgeschrieben:' seiner Pakete ab (Issue #2985, Plan #2669 A5, E3); --fix vergibt
 *       die fehlenden. Ausgabe JSON.
 *   node board.mjs issue origin <plan>
 *       Ist der Plan durch, und welche Ursprungsdokumente wandern nach In review
 *       (Issue #1285)? Rein lesend, Ausgabe JSON.
 *   node board.mjs issue origin <plan>
      Stand der Ursprungsdokumente eines Plans (Issue #1285, Plan #1283): durch heisst,
      mindestens ein Paket ('Plan: Issue #M') liegt in In review oder Done und keines in
      Backlog, Ready oder In progress. Je Dokument (Plan, fachliche Anforderung aus
      'Fachliche Quelle:') die Aktion wandert | lag bereits in In review | lag bereits
      in Done | bleibt, mit Grund. Rein lesend, bewegt nichts. Ausgabe: { plan, durch,
      grund, fehlend: [{ id, titel, spalte }], dokumente: [{ id, art, spalte, aktion, grund }] }.
  node board.mjs issue label add <id> <name>
 *   node board.mjs issue label remove <id> <name>
 *       Zeichnet ein Issue (z. B. kit:klaeren). Nicht fuer Status-Labels — die
 *       aendert `issue move` (Issue #249).
 *   node board.mjs issue hold <id> --reason "<grund>" | --lift
 *       Warten eines Fachplans auf ein Ereignis setzen oder heben, Zeile und Label in
 *       einem Zug (Issue #1662).
 *   node board.mjs issue stop-question <id> --file <json>
 *       Schreibt einen Halt an einer Entscheidung in der festen Form (Issue #2337, Plan #2310
 *       A2, E10); bei einem Formfehler Exit 1 mit `verstoesse` und kein Kommentar.
 *   node board.mjs issue dialog post <id> --file <datei> [--ersetzt <kennung>]
 *   node board.mjs issue dialog read <id>
 *   node board.mjs issue dialog answer <id> [--begin | --done]
 *   node board.mjs issue dialog approval --commit <sha> --cards <id,…>
 *       Der Dialog ueber das Board im Fernbetrieb (Issue #2526, Plan #2521 E3): Rueckfrage
 *       ablegen, ihre Lage lesen, Antworten nach V1 pruefen und zusammenfuehren. approval
 *       (Issue #2528, E19) prueft die Freigabe, die im Fernbetrieb push main und merge
 *       production ersetzt. Pro-Teil hosting, in Community die Pro-Meldung wie edition gate
 *       hosting und Exit 3.
 *   node board.mjs issue relabel-findings
 *       Ordnet den Bestand nach dem Update um (Issue #3786, Anforderung #3421 Kriterium 12):
 *       offene Karten 'Auftragstreue: …' mit kit:review-finding bekommen kit:fidelity-finding
 *       statt des alten Labels. Offene [Task]-Karten 'Sicherheit: …' ohne kit:security-finding
 *       bleiben ohne es und stehen unter uebersprungen: Ein Titel belegt keine Herkunft (Issue #3816).
 *       Done bleibt, wie es ist; ein zweiter Aufruf aendert nichts. JSON { umgeordnet,
 *       uebersprungen, fehler }, Exit 1 bei einem Fehler. In Community wie Pro; der Installer
 *       ruft es nach dem Update auf.
 *   node board.mjs issue repair --summary <datei> | --ci <sha> [--author-model <modell>]
 *       Reparaturkarten aus einem roten Prueflauf (Issue #2092, Plan #2087 A7, A8): je
 *       roter Pruefung und Plan eine [Task]-Karte im Backlog mit der Zeile
 *       'Reparatur: <cmd>' und jedem Fund im Wortlaut; eine vorhandene Karte derselben
 *       Pruefung und desselben Plans bekommt einen Kommentar, aus In review dazu den Zug
 *       nach Backlog. Ein Fund an der Umgebung wird keine Karte, sondern ein Handgriff.
 *       --ci <sha> liest die Funde statt aus der Zusammenfassung aus dem Protokoll der
 *       roten Jobs des Build-Diensts zu diesem Commit (Issue #2094, A5); ein roter Job
 *       ohne Pruefzeile wird ein Handgriff. --summary und --ci zusammen: Exit 1.
 *       Ein Eintrag, der erst bei der Wiederholung gruen wurde (Feld 'gewackelt', Issue
 *       #3138), wird je Kommando und roter Testdatei des Erstlaufs eine Karte 'Wackler:'
 *       im Backlog ohne kit:repair; eine offene Karte derselben Ursache bekommt einen
 *       Kommentar.
 *       Ausgabe: { angelegt, kommentiert, zurueck, handgriffe[, wackler] }.
 *   node board.mjs code repo-name
 *   node board.mjs code pr --from <branch> --to <branch>
 *   node board.mjs code merge-pr --number <n> --head <sha>
 *   node board.mjs code ci-status --commit <sha> [--branch <branch>] [--check-branches]
 *       Zustand der CI fuer genau diesen Commit (Issue #316), mit --branch nur die
 *       Laeufe dieses Zweigs, samt Adresse des Laufs (Issue #1972), mit --check-branches
 *       nur die Laeufe der Pruefzweige <pushPruefung.zweig> und <pushPruefung.zweig>-*
 *       (Issue #2247); ohne pushPruefung mit ort buildDienst ein Fehler. Dispatcht ueber
 *       resolveCodeHost — die Achse haengt am codeHost, nicht am issueTracker. Eine kurze
 *       Kennung wird im Repo zur vollen aufgeloest, eine unbekannte endet mit Exit 1 (Issue #2132).
 *   node board.mjs code ci-wait --commit <sha> --timeout-min <n> [--branch <branch>] [--check-branches]
 *       Wartet auf das Urteil des Build-Diensts und endet immer (Issue #2132): ergebnis
 *       gruen|rot, keine ohne Build-Dienst, "kein Lauf" nach 5 Minuten ohne sichtbaren
 *       Lauf, frist nach <n> Minuten mit dem erreichten Schritt. Kurze Kennungen loest es
 *       wie ci-status zur vollen auf; eine unbekannte endet mit Exit 1.
 *   node board.mjs code delivery begin --stage push|merge
 *   node board.mjs code delivery end --commit <sha> --base <sha> --outcome <ausgang> [--way <weg>]
 *                              [--build <ergebnis>] [--in <pfad>] [--pr <url>] [--model <m>]
 *       Uebertragung und Veroeffentlichung melden sich an jedem Paket aus den Betreffen
 *       (Issue #N) zwischen Basis und Stand (Issue #1836, Plan #1831 A3, A4). Ausgabe von end:
 *       { ok, versuch, pakete, gemeldet, nichtGemeldet }.
 *   node board.mjs code delivery begin --stage push|merge
  node board.mjs code delivery end --commit <sha> --base <sha> --outcome <ausgang> [--way <weg>] [--build <ergebnis>] [--in <pfad>] [--pr <url>] [--model <m>]
      Meldet Uebertragung (push) und Veroeffentlichung (merge) an jedes Paket aus den
      Betreffen (Issue #N) zwischen --base und --commit (Issue #1836). begin haelt Freigabe
      und Zeitpunkt in .claude/auslieferung-versuch.json fest, end schreibt den Kommentar je
      Paket und loescht die Datei; ein wiederholtes end legt keinen zweiten Kommentar an.
      --outcome: uebertragen | nicht-uebertragen | pr-angelegt | nicht-veroeffentlicht.
      --way (nur push): lokal | build-dienst | notfall | vorbereitet. --build: gruen | rot.
      --in: Worktree mit dem Pruefungslauf (lokal, notfall). --model, Vorgabe
      KIT_AGENT_MODEL. Ausgabe: { ok, versuch, pakete, gemeldet, nichtGemeldet }; eine Karte,
      die nicht zu melden war, steht in nichtGemeldet, Exit 0.
  node board.mjs code contract-repo <name>
 *       Gebauter Stand des Partnerrepos aus vertragsRepos (Issue #1615, Plan #1611 E7),
 *       flach geklont nach <tmpdir>/kit-contract-repos/<name>-<commit12>.
 *   node board.mjs code pinned-behavior [--files <pfad>] [--key <einstellung>] [--message <schluessel>]
 *                                       [--anchor <seite#anker>]
 *       Sucht die Tests, Texte und Verweise, die ein Verhalten festschreiben (Issue #2984, Plan
 *       #2669 A3, Regel R-pinned-behavior); jede Option darf mehrfach stehen. Ausgabe:
 *       { ok, stellen, gesucht, hinweise, zeilen }.
 *   node board.mjs code kit-parts --commit <sha>
 *       Die Dateien, deren Inhalt im Commit dem ausgelieferten Stand des Kits gleicht (Issue #3653,
 *       Plan #3649 E1, E2, E4), ohne Einstellungsdateien. Ausgabe: { ok, commit, dateien, grund }.
 *   node board.mjs code backup [--commit <sha>] [--json]
 *       Sichert den Kopf des lokalen mainBranch (nie HEAD), mit --commit genau diesen Stand, auf
 *       den eigenen Sicherungszweig sicherung/<rechner> (Issue #2468, Plan #2461 E1). Exit 0
 *       gesichert, 1 abgelehnt oder gescheitert; --json gibt das Ergebnis von sichern aus.
 *   node board.mjs code protection status | setup [--branch <z>] | suspend --in <pfad>
 *                              | restore | verify [--branch <z>] | gate --in <pfad>
 *       Schutz von Haupt- und Veroeffentlichungszweig (Issue #1408, Plan #1405). status
 *       meldet { geschuetzt, fehlt, ungeprueft, hauptRuleset }, einrichten schaltet nach der
 *       Probe auf dem Pruefzweig scharf, aussetzen ist der Notfallweg hinter dem Notfall-Gate.
 *       gate fuehrt nur das Notfall-Gate aus, fuer den Notfallweg ohne Ruleset auf dem
 *       Hauptzweig (hauptRuleset fehlt): { ok: true }, sonst Exit 1 (Issue #3531).
 *       einrichten, aussetzen und nachpruefen sind mit KIT_AGENT_MODEL gesperrt.
 *   node board.mjs context paths [--project <name>] [--date JJJJ-MM-TT]
  node board.mjs context last-log [--project <name>] [--before JJJJ-MM-TT]
  node board.mjs issue-review reviewers --author <modell>
  node board.mjs issue-review check [--path-only] [--reviewer <name>]
      Probelauf je Pruefer, gestartet wie von 'start'; bestanden bei Exit 0 und einer Zeile OK.
      --reviewer: nur dieser Eintrag; ein unbekannter Name ist ein Aufruffehler (Issue #3689).
  node board.mjs issue-review matrix
  node board.mjs issue-review kinds
      Die Mangel-Arten der Funde mit je einem Satz als JSON, in Community und Pro (Issue #3913).
  node board.mjs issue-review resume <id>
      Ob die juengste Pruefrunde liegengeblieben ist (Issue #2666, Regel R-review-resume): JSON
      { zustand einarbeiten|nachschreiben|neu|null, runde, stufe, grund }.
  node board.mjs issue-review roles --stage <requirement|plan|issue> --author <model>
  node board.mjs issue-review review-brief --role <rolle> --file <ziel> (--id <N> | --material-file <pfad> [--source-ref <commit>]) [--cards-from <commit> [--cards-only <N,M>] [--check-verdict <gruen|rot> --check-commit <commit> [--check-run <adresse>]]] [--open-cards <plan>[,<plan>…]] [--grenze-pruefen]
      Montiert den Pruefauftrag eines Pruefers aus kit/rollen/<rolle>.md (Issue #1380).
      --source-ref: Blob-Quellen aus dem Baum dieses Commits statt aus dem Arbeitsbaum;
      unbekannter Commit: Fehler commit-unbekannt, keine Datei (Issue #2181).
      --cards-from: Karten der Commits ab diesem Commit bis --source-ref (sonst HEAD) mit
      Akzeptanzkriterium und Patches fuer die Rolle auftragstreue; Antwort mit karten,
      ohneKriterium, ohneKarte. Nur mit --role auftragstreue entfaellt --material-file;
      ohne --cards-from weist die Rolle mit platzhalter-offen ab (Issue #2584).
      --cards-only: nur diese Karten pruefen (das Buendel des Code-Reviews), je Karte
      alle ihre Commits ab --cards-from; leer: keine Karte (Issue #2720).
      --check-verdict, --check-commit, --check-run: das Urteil der Pruefung fuer den gelesenen
      Stand, sein Commit und die Adresse des Laufs im Build-Dienst; jeder Auftrag der Rolle
      auftragstreue nennt es in einer festen Zeile, ohne sie 'kein Urteil' (Issue #3186).
      --open-cards: fuer code-review und auftragstreue der Block OFFENE KARTEN mit den Karten
      dieser Plaene in Backlog, Ready, In progress, je Titel und Aufgabe; nur dann nimmt die
      Auswertung 'Baut: #N' an (Issue #2992).
      --grenze-pruefen: misst den fertigen Auftrag gegen die Grenze der Sicherheitspruefung;
      darueber ursache zuVielMaterial mit grund, zeichen, grenze, Exit 1, keine Datei (Issue #3656).
      --role mehrfach: je Rolle ein Teil hinter '--- ROLLE <name> ---' (Issue #1869).
      Nicht zu verwechseln mit 'issue brief <id>', dem Umsetzungsauftrag einer Karte.
  node board.mjs issue-review start --reviewer <name> | --code-review --brief <datei> --output <datei> [--timeout-min <n>]
      Startet einen fremden Pruefer ohne Shell mit angehaengter Lesegrenze (Issue #1381).
      Kann das Kit Familie oder Lesegrenze nicht bestimmen, startet nichts: fehler keine-familie oder
      keine-lesegrenze mit dem fehlenden Feld in feld (Issue #2602); roles endet dann mit Exit 1.
      --timeout-min: beendet ihn nach n Minuten, Antwort fehler zeitgrenze ohne Ausgabedatei (Issue #1991).
  node board.mjs issue-review security-state
      Haelt den Stand des Arbeitsverzeichnisses vor der Sicherheitspruefung als Commit fest, ohne HEAD, Index
      oder Dateien zu aendern (Issue #3713): JSON { commit, baum }; ohne offene Aenderung ist es HEAD.
  node board.mjs issue-review security-result --file <antwort> --base <anker> [--commit <sha>] [--cards] [--without-proof]
      Wertet die Antwort der Sicherheitspruefung aus (Issue #1992): JSON { ergebnis gruen|kritisch|ausfall,
      befunde }; KRITISCH/WICHTIG ohne Angreifer, Grenze oder Folge wird HINWEIS. --cards legt je Befund
      KRITISCH/WICHTIG eine [Task]-Karte mit kit:security-finding im Backlog an oder kommentiert die
      offene mit demselben Titel (Issue #3616). --commit nennt den geprueften Stand, ohne die Option HEAD;
      nur dessen Baum bescheinigt der Nachweis, nie das Arbeitsverzeichnis (Issue #3713). --without-proof
      schreibt keinen Nachweis, fuer die Antwort zu einem Teil des Materials (Issue #3714):
      Befunde an unveraenderten Teilen des Kits stehen in kitBefunde, halten nicht an und bekommen mit
      --cards einmal eine [Human]-Karte mit einem Text an den Anbieter; kitZeilen nennt je schon
      gemeldetem Befund die fruehere Karte (Issue #3659); ohne feststellbaren Lieferstand nennt lieferstandGrund den Weg (Issue #3658).
  node board.mjs issue-review review-result --file <antwort> [--base <anker> --cards] [--reviewer <modell>] [--brief <auftrag>] [--open-cards <plan>[,<plan>…]]
      Wertet die Antwort der Rolle code-review aus, das nachgeholte Review nach einem Hotfix (Issue #2055):
      JSON { ergebnis ok|kritisch|ausfall, befunde }; ein Fund KRITISCH haelt an. Je Befund datei aus
      der Zeile Fundstelle (ohne sie ?) und kennung '<Art> in <Datei>' (Issue #2538). --cards legt je
      Fund KRITISCH oder WICHTIG eine [Task]-Karte 'Code-Review: <kennung>' mit kit:review-finding an,
      auch fuer einen Folgefund (Issue #2841), bei gleichem Titel mit der Fundstelle als Zusatz.
      Die Zeile 'Bekannt: #N' gilt nur, wenn der Auftrag --brief #N als Fundkarte nennt: Dann bekommt
      #N einen Kommentar, oder der Fund ist abgewiesen, wenn #N in Done mit der Zeile 'Abgewiesen:'
      im Text beginnt oder das Kit sie dort kommentiert hat (Issue #3943); je Befund stehen bekannt und abgewiesen (Issue #2842). --reviewer nennt das Autor-Modell der Karten.
      'Baut: #N' gilt nur mit --open-cards, den Plaenen getrennt vom Auftrag, wenn --brief #N unter OFFENE KARTEN
      nennt und #N am Board in Backlog, Ready oder In progress mit 'Plan: Issue #M' eines dieser Plaene steht (Issue #3013).
  node board.mjs issue-review fidelity-result --file <antwort> [--expect-cards <N,M>] [--cards --base <anker>] [--reviewer <modell>] [--brief <auftrag>] [--open-cards <plan>[,<plan>…]]
      Wertet den Teil auftragstreue einer Antwort aus (Issue #2585): JSON { ergebnis ok|kritisch|ausfall,
      befunde } mit karte, abweichung, anforderung, datei, kennung; die Stufe folgt der Abweichung
      (fehlt KRITISCH, unbelegt und ungefragt WICHTIG). --cards legt je Fund KRITISCH oder WICHTIG
      eine [Task]-Karte mit kit:review-finding an (Issue #2841), bucht 'Bekannt: #N' mit --brief
      und 'Baut: #N' mit --open-cards wie review-result (Issue #2842, #3013); ein Fund unbelegt wird Kommentar an der offenen Karte 'Code-Review: test in <Datei>',
      die seine Karte als Verursacher nennt. review-result laesst den Teil auftragstreue ausser Betracht.
      --expect-cards nennt die Karten des Auftrags: Hat eine davon weder Fund noch die Zeile
      'Karte #N: keine Abweichung', ist das Ergebnis ausfall (Issue #2759).
  node board.mjs issue-review code-reviewer --authors <modell,modell>
      Pruefer des selbsttaetigen Code-Reviews (Issue #2538): JSON { reviewer } mit dem eingestellten,
      wenn seine Modellfamilie keiner Autorfamilie entspricht, sonst dem ersten Eintrag der Art command
      anderer Familie; ohne ihn { ausfall, grund }.
  node board.mjs doctor [--report]   prueft die Einrichtung, aendert nichts; Klartext, Exit 0 nur bei "alles bereit" (Issue #1777).
      --report legt zusaetzlich einen Bericht fuer den Support als Datei ab, meist unter .claude/doctor/ (Issue #1893).
      doctor und update sind Pro-Teile: in Community die Pro-Meldung wie edition gate und Exit 3 (Issue #2014).
  node board.mjs update check   vergleicht die Kopie mit der veroeffentlichten Fassung; JSON { ok, installiert,
      veroeffentlicht, veraltet, hinweis? }, wartet hoechstens 5 s, Exit 0 auch ohne Netz (Issue #1845).
  node board.mjs update run [--edition community|pro]   bringt das Projekt auf die veroeffentlichte Fassung: startet
      deren Installer ohne Rueckfragen; endet ohne Aenderung im Kit-Repo, bei laufendem Runner und ohne Config
      (Issue #1850). Geholt wird die installierte Ausgabe, unter 6.0.0 Community; --edition waehlt sie
      ausdruecklich. Pro kommt mit KIT_PRO_TOKEN oder ueber ein angemeldetes gh (Issue #1926).
  node board.mjs update all   aktualisiert alle Projekte der Projektliste des Rechners wie update run; streicht
      fehlende Ordner, ueberspringt Projekte mit laufendem Runner, Exit 1, wenn eines fehlschlug (Issue #1851).
  node board.mjs release state | target | check-return-point [--version <v>]
  node board.mjs release checkout-return-point --commit <sha>
  node board.mjs release record-rollback --to <v> --success true|false [--from <v>] [--duration-ms <n>]
  node board.mjs release record-hotfix --version <v> --fix-commit <sha> [--issue <n>] [--deferred <pruefung>]... [--durations <json>] [--reason <satz>]
  node board.mjs release pending [--range <bereich>] | verified --version <v>
  node board.mjs release attach-card --version <v> --issue <n>
      Der Produktionsstand in refs/kit/produktion fuer Hotfix und Zurueckkehren (Issue #2053, Plan #2038 A5), je JSON.
      state: laufende Version, naechste Hotfix-Version, offene Hotfixes, Hotfixes ohne Karte, Zurueckkehren seit der
      Auslieferung. target: laufende Version und Vorversion. check-return-point: Rueckkehrpunkt der laufenden oder der
      genannten Version, Exit 0 auch ohne; halt: ob merge production anhaelt (nie bei runsInstance: false).
      checkout-return-point: legt einen unveraenderten Checkout des ausgelieferten Commits an (nur quelle.commit
      aus check-return-point), JSON { verzeichnis, commit, ref }; dort laufen die Befehle des Zurueckkehrens.
      pending: Hotfixes ohne Zeile Hotfix: im Bereich (Vorgabe origin/<mainBranch>..HEAD).
      verified: Hotfix nachgeprueft; attach-card: Karte eines Hotfix ohne Board (E10), --reason dessen Fehler in einem
      Satz. Pro-Teil: in Community die
      Pro-Meldung wie edition gate hotfix bzw. rollback und Exit 3.
  node board.mjs pro run <effort|effectiveness|findings> -- <argumente>   startet die Auswertung (Pro-Teil,
      Issue #3913), stdout, stderr und Exit-Code unveraendert; in Community genau eine Zeile zu Pro und Exit 0, auch
      wenn die Datei liegt. Fehlt sie in Pro, eine Zeile "<Auswertung>: nicht installiert" und Exit 0.
  node board.mjs pro list   JSON: welche Pro-Teile neben board.mjs liegen; settings und deployment gesondert.
  node board.mjs config strictness   JSON { strenge, vorgaben, abweichungen, zeile }: die Strenge des Projekts (leicht |
      normal | streng), die wirksamen Schalter aus strengeVorgaben, wo das Projekt abweicht, und die Anzeigezeile
      in der Projektsprache (Issue #2110, Plan #2102 A12, A16). Nur lesend.
  node board.mjs tracker status   JSON { zustand, projekt, bestaetigt, zeile }: der Stand der bestaetigten
      Aufgabentafel auf diesem Rechner, lokal und ohne Netz, Exit 0 (Issue #3447, Plan #3442 E2).
  node board.mjs tracker confirm   fragt den Menschen am Terminal nach der Adresse aus toolbox.host und haelt sie
      bei Ja fest; nur in unbestaetigt und abweichend, ohne Option und ohne Weg ueber die Umgebung (E3 bis E5).
      Exit 0, wenn die Tafel danach bestaetigt ist oder nichts zu bestaetigen war, sonst Exit 1, nichts geschrieben.
  node board.mjs reviewer status   JSON { ablage, gekuerzt, pruefprogramme, erlaubt }: die Pruefprogramme des Projekts
      mit Stand und die auf diesem Rechner erlaubten Aufrufe, nur lesend und ohne Netz (Issue #3693, Plan #3687 E8).
  node board.mjs reviewer confirm [--program <absoluter Pfad>]   fragt den Menschen am Terminal nach jedem noch nicht
      erlaubten Pruefprogramm und bietet am Ende das Zuruecknehmen an; nie in einer Sitzung der KI (E9).
  node board.mjs reviewer revoke   nimmt am Terminal des Menschen eine Erlaubnis zurueck.
  node board.mjs edition show   JSON { ausgabe, version, uebergangen, zeile }: die Ausgabe der Installation (community | pro),
      die Version des Kits (Issue #2014) und in Community die uebergangenen Pro-Einstellungen mit englischem Namen
      (Issue #1867, Plan #1866 E4).
  node board.mjs edition gate <funktion>   in Community die Pro-Meldung auf stdout und Exit 3, in Pro still mit Exit 0. Funktionen:
      app, doctor, update, parallel, check-slots, build-verdict, hotfix, rollback, pacer, code-review-auto, hosting, audit, intake,
      runner (Laeufe ohne Aufsicht, auch vor issue start-request und issue run-state), effort, effectiveness, findings, grill und
      architecture (Issue #3910).
  node board.mjs pacer install|uninstall|status   der Taktgeber im festen Abstand (Issue #2443, Plan #2427 A8, A9):
      install traegt ihn in den Zeitplan des Betriebssystems ein (macOS LaunchAgent, Linux und WSL2 crontab-Zeile mit
      Marker), mit absolutem node und Projektordner im Abstand pacer.intervalMinutes; uninstall entfernt ihn; status
      nennt die Pfade, meldet einen fehlenden und zeigt den letzten Durchgang aus .claude/taktgeber.log. JSON. Pro-Teil
      pacer: in Community die Pro-Meldung wie edition gate pacer und Exit 3. Auf dem Rechner aus pacer.machine traegt
      install dazu den Eintrag des Veroeffentlichungslaufs ein, uninstall entfernt ihn mit (Issue #2711). install
      probiert einmal, den Stand des Servers auf refs/kit/server/<rechner>/status zu schreiben, und meldet Erfolg oder
      Grund (serverstand); status zeigt den zuletzt geschriebenen Stand (Issue #3802).
  node board.mjs pacer server   holt am eigenen Rechner den Stand des Servers aus pacer.machine von origin und zeigt
      ihn (Issue #3802, Plan #3796 E13): JSON { ok, rechner, stand, stumm, zeilen }; ohne Stand die Zeile „Der Server
      meldet keinen Stand.“, ohne pacer.machine Exit 1. Tor wie pacer.
  node board.mjs pacer access   fehlt dem Taktgeber ein eigener Zugang zur Aufgabentafel (Issue #3598, Plan #3581 E15)?
      JSON { fehlt, grund, karte } aus dem offenen Eintrag der Sammelmeldung, auf jedem Rechner gleich; grund ist der
      Satz fuer den Menschen. Nur lesend; mit einer anderen Tafel als der des Kits fehlt nie einer. Tor wie pacer.
  node board.mjs publish-run install|uninstall   der Eintrag des Veroeffentlichungslaufs im Zeitplan (Issue #2711, Plan
      #2642 E9, E10): alle 10 Minuten publish-run.sh, im Kit-Repo node .claude/kit/night.mjs --publish-run --resume,
      mit absolutem node und dem PATH dieses Aufrufs; uninstall entfernt ihn. JSON. Tor wie pacer.
  node board.mjs publish-order status   die Lage des offenen Veroeffentlichungsauftrags (Issue #3315, Plan #3293 E3,
      E5): JSON { offen, runId, bestaetigungNoetig, stand (wartet | gestartet | verfallen | keiner), grund, expiresAt,
      eintrag, approversUrl } aus Auftragszweig, Merkdatei und Eintrag an der Tafel. Nur lesend. Tor wie pacer.
  node board.mjs intake prepare --findings <json> --list <datei> [--output <datei>]   bereitet eine Fundliste vor (Issue #3631, Plan #3395
      E3 bis E8): JSON { fundliste, stapel, nichtBelegt, vorhanden, geplant, karten }. Je Fund nummer, titel, stelle
      (datei, von, bis), beleg, schwere, aufgabe, kriterium, art (aufgabe | idee), sicherheit. Legt nichts an.
      Mit --output steht das JSON in der Datei und auf stdout { ausgabe, stapel } mit den Zahlen je Teil (Issue #3637).
  node board.mjs intake overview --plan <json> [--matches <json>] [--strike <zeilen>]   die Uebersicht vor dem Ja als
      Text (Issue #3632, Plan #3395 E3, E4, E9, E14): --plan ist die Ausgabe von prepare, --matches eine Liste aus nummer,
      karte, urteil (derselbe Mangel | unsicher | nein), --strike die Zeilennummern mit Komma. Ohne Tafel; Formverstoss Exit 1.
  node board.mjs intake create --plan <json> [--matches <json>] [--strike <zeilen>] --author-model <wert>   legt nach dem
      Ja an (Issue #3635, Plan #3395 E2, E8, E9, E17): die Karte des Stapels, Aufgaben nach Schwere, Ideen; Antwort ist
      die Abschlussmeldung als Text. Bleibt ein Teil aus, Exit 1 mit angelegt und fehlend; derselbe Weg ab prepare
      legt den Rest an. prepare schreibt dabei nur den Stand an eine vorhandene Karte des Stapels.
      Alle drei nur mit einem Menschen: Bei gesetztem KIT_AGENT_MODEL Exit 1. Pro-Teil intake: in Community die Pro-Meldung wie edition gate intake, Exit 3.
  node board.mjs consolidate prepare --output <datei>   bereitet das Aufraeumen des Backlogs vor (Issue #3741, Plan
      #3737 E1, E5, E6, E8, E9, E13, E20): liest die Aufgaben [Task] im Backlog, misst am frisch geholten
      origin/<mainBranch> und schreibt in die Datei { stand, aufgaben, abdeckung, gruppen, zusammengefuehrt },
      je Aufgabe Schutz mit Grund, erlaubte Wege und Messungen; auf stdout nur Zahlen. Bewegt nichts, ausser ein
      Aufraeumen brach vorher ab: Das fuehrt es zuerst zu Ende (Issue #3744), die Zahl steht in nachgeholt, der
      Bericht von apply nennt es getrennt. Laesst sich Stand oder Tafel nicht lesen oder laeuft schon ein Aufraeumen,
      Exit 1 ohne Datei. Auch in Community und ohne Aufsicht.
  node board.mjs consolidate prepare --human --output <datei>   dasselbe fuer die Karten fuer einen Menschen (Issue #3887,
      Plan #3884 A2, A3, A5, A9, A11): liest die offenen [Human]-Karten in Backlog, Ready und In progress und schreibt in
      die Datei { karten, ausgelassen, unlesbar }, je offenem Eintrag Schluessel, Klasse, Fassung, Kommentare, Stand,
      Sperren mit Grund und die erlaubten Wege entschieden | aufgabe | frage | handgriff; auf stdout nur Zahlen.
      Ein Eintrag, aus dem schon eine Aufgabe entstand, nennt sie in aufgabe und aufgabeStand. An die Tafel schreibt es nur
      zweierlei (Issue #3890, A7 bis A9): Es fuehrt ein abgebrochenes Aufraeumen zu Ende, der Bericht von apply nennt das
      getrennt, und es leert an einer zurueckgeholten Karte einmal die Kaestchen, die die KI abgehakt hatte, und vermerkt an
      der entstandenen Aufgabe „Entscheidung wieder offen“. Laesst sich die Tafel nicht lesen oder laeuft schon ein
      Aufraeumen, Exit 1 ohne Datei. read kennt --human nicht: Exit 1.
  node board.mjs consolidate read --plan <json> --task <nummer>   liest fuer das Urteil die Dateien einer Karte am Stand des
      Plans (Issue #3762): JSON { stand, nummer, dateien: [{ datei, inhalt, verlauf: [{ commit, datum, betreff }] } |
      { datei, grund }] }. Die Karte ist eine Aufgabe des Plans oder eine abdeckende Karte aus abdeckung; Commit und
      Pfade kommen aus Plan und Karte, nie aus der Befehlszeile, und git laeuft ohne Shell. Andere Nummer: Exit 1.
  node board.mjs consolidate apply --plan <json> --verdicts <json>   raeumt auf (Issue #3742, #3743, Plan #3737 E2 bis E13,
      E16, E19, E20): --plan ist die Ausgabe von prepare, --verdicts { aufgaben: [{ nummer, grund, heutige:
      [{ datei, passage }], durch, sicherheitsfolge }], gruppen }, grund einer von schon behoben | Gegenstand entfallen |
      anderswo abgedeckt | unter der Schwelle | bleibt, sicherheitsfolge nein | ja | unsicher. Prueft jedes Urteil
      selbst nach, kommentiert und zieht nur Belegtes nach Done; Antwort ist der Bericht als Text. Stand, Schritte und
      Bericht stehen in .claude/konsolidierung.json. Laeuft schon eines oder bricht es ab, Exit 1.
      gruppen: [{ ursache, behebung, aufgaben: [{ nummer, sicherheitsfolge, stellen: [{ datei, passage }] }] }] fuehrt
      gleichartige Aufgaben zu einer neuen im Backlog zusammen oder ergaenzt die liegende derselben Ursache.
  node board.mjs consolidate apply --human --plan <json> --verdicts <json>   dasselbe fuer die Karten fuer einen Menschen
      (Issue #3888, #3889, Plan #3884 A2, A4 bis A8): --plan ist die Ausgabe von prepare --human, --verdicts { urteile: [{ karte,
      eintrag, weg, satz, grund, rueckweg, beruehrt, durch, entwurf, vorlage, ausserhalb }] }, eintrag der Schluessel oder null an einer
      einzelnen Karte, weg entschieden | aufgabe | frage | handgriff, beruehrt mit sicherheit, datenverlust, geld,
      vertraege, bestelltes und erleben, je nein | ja | unsicher, durch die Aufgabe hinter einem Befund, ausserhalb nein |
      ja | unsicher nur an einer einzelnen Karte, entwurf { titel, aufgabe, akzeptanzkriterium, umfang, stufe } nur beim
      Weg aufgabe: Daraus entsteht je Eintrag genau eine nicht freigegebene Aufgabe im Backlog; der Eintrag wird mit
      Verweis auf sie abgehakt, an einer ueberschrittenen Grenze bleibt er offen beim Menschen.
      vorlage (Issue #3892, A10, A11, E9) ist Pflicht zu frage, handgriff und zur aufgabe an einer Grenze, sonst die Frage fuer
      den Fall, dass die Entscheidung nicht traegt: { frage, moeglichkeiten: [{ name, folge, wirkung schliessen | aufgabe,
      entwurf }], empfehlung { nummer, grund } oder keineEmpfehlung, einzelheiten } oder { anlass, schritte, eingabe,
      einzelheiten }. Daraus entsteht je Eintrag ein Kommentar ## Rueckfrage an der Karte; ohne den Pro-Teil hosting
      steht die Frage nur im Bericht. Eine Vorlage mit Entwicklerbegriff oder ohne Folge weist es ab. Prueft gegen die Sperren von jetzt, schreibt je Entscheidung Kommentar
      und Haken und zieht eine Karte ohne offenen Eintrag nach Done; alles andere bleibt offen beim Menschen. Antwort ist
      der Bericht als Text, Schritte und Bericht stehen in .claude/konsolidierung-mensch.json. Bricht es ab, Exit 1.
      Nennt der Plan zu einem Eintrag antwort { kennungen, text }, hat der Mensch in eigenen Worten geantwortet (Issue
      #3893): entschieden und aufgabe sind dann ueberall erlaubt, brauchen nur satz (aufgabe dazu entwurf) und
      schliessen den Eintrag als Antwort des Menschen.
  node board.mjs consolidate answers   arbeitet die Antworten auf die Fragen an den Karten fuer einen Menschen ohne KI ein
      (Issue #3893, Plan #3884 A12, A13, E2, E5); prepare --human tut es zu Beginn auch. Je gewaehlter Moeglichkeit:
      Aufgabe anlegen, falls die Frage eine vorsieht (nicht freigegeben, nie eine zweite), Kommentar ## Einarbeitung der
      Antwort, Haken, und ohne offenen Eintrag geht die Karte nach Done. Scheitert ein Schritt, bleibt der Eintrag offen,
      der Kommentar nennt den Grund, und der naechste Aufruf holt nach. Hat der Mensch die Sache an der Tafel selbst
      erledigt, wird die offene Rueckfrage zu ## Erledigte Frage. Eigene Worte warten auf das naechste Aufraeumen.
      Belegt die Tafel die Berechtigung zu einer Antwort nicht, zaehlt sie nicht; ## Hinweis zur Antwort sagt das je Rueckfrage einmal (Issue #4032).
      JSON { eingearbeitet, aufgaben, gescheitert, eigeneWorte, erledigteFragen, ohneNachweis }; ohne den Pro-Teil hosting und auf
      Tafeln ohne Herkunft (GitHub, GitLab, lokal) geschieht nichts, hinweis sagt es. Laesst sich die Tafel nicht
      lesen oder laeuft schon ein Aufraeumen, Exit 1.
  node board.mjs app projects [--root <pfad>] [--settings <pfad>]   JSON: die Projekte fuer die Projektauswahl der
      Desktop-App, mit --root die Suche der Einstellungs-Oberflaeche, sonst die Projektliste des Rechners (Issue #1898,
      Plan #1895 E3). --settings nennt die settings.mjs fuer die Suche, wenn neben dem Kit keine liegt (Issue #1994).
  node board.mjs app session-args   JSON: die Rechte der Gespraechssitzungen der App, permissionArgs() (E2).
  node board.mjs app inbox   JSON: der Eingang der App — wartet (Karten mit Label klaeren, Fachplaene mit offener
      Frage, Pakete im Backlog mit geprueftem Plan, Commits vor push main und merge production), fachplaene und
      ideen mit ihrem Stand; Labelnamen in der Projektsprache (Issue #1899, Plan #1895 E4), dazu das Pruef-Label
      und die Trigger fuer push main und merge production (Issue #1911); kartenAdresse ist die Adresse einer Karte
      am Board mit dem Platzhalter {nummer}, sonst null (Issue #2031); prioritaeten ordnet jeder Kartennummer,
      auch in Done, ihre Prioritaet { name, stufe } nach app.priorities zu (Issue #2073); vorarbeit { gilt, grund }
      sagt, welcher Weg im Projekt gilt — gilt mit hosting.mode provider oder pacer.preparation, nur mit Tracker
      toolbox und Pro-Teil hosting, sonst grund zustimmung|tracker|pro-teil, ohne Fernbetrieb auch
      zugang, solange dem Taktgeber ein eigener Zugang fehlt (Issue #3606); gilt er, traegt jede Idee, Anforderung
      und jeder Plan dialog (die Lage des Dialogs), mit geladenem Teil dazu warten { grund, weiter } mit grund
      abgeschaltet|zustimmung|tagesgrenze|nicht-erreichbar|fehlgeschlagen|umsetzung-laeuft|offene-dateien|
      pruefung-rot|zustimmung-zurueck|zugang|unbekannt, im Fernbetrieb beim-anbieter mit seit (Issue #3515, #3592);
      beimAnbieter sagt, ob das Vorhaben beim Anbieter laeuft (hosting.mode provider, Issue #4084), form nennt
      dasselbe als provider oder local (Issue #3980). nacharbeiten.karten traegt je Karte folge, den Satz, was
      schiefgehen kann, sonst null; vollstaendig ist nur wahr, wenn sich alles lesen liess, sonst nennt nichtGeladen je
      Teil { teil, id?, kacheln } (Issue #4199).
  node board.mjs app cards   JSON: alle nicht archivierten Karten des Projekts fuer die Suche der App, { karten: [{ id,
      titel, art, stand }] } nach Nummer — titel wie an der Tafel, art idee|anforderung|plan|stapel|mensch|aufgabe|
      vorhaben, stand die Spalte, bei einem Vorhaben und ohne Spalte null. Liest nur; laesst sich etwas nicht lesen
      und mit hosting.mode provider Exit 1 ohne Liste (Issue #4084, Plan #4082 E1, E6).
  node board.mjs app card <id>   JSON: eine Karte fuer die Kartenseite der App, { id, titel, art, stand, text,
      kommentierbar, kommentare: [{ kennung, verfasser, zeit, vomKit, zaehlt, offen, technik }], herkunftBekannt };
      offen ist der Teil in Alltagssprache, technik der Rest, je null ohne Inhalt; geteilt wird nur ein Kommentar des
      Kits. Archiviert oder unbekannt { ok: false, grund: "nicht-gefunden", id, meldung }; ein Lesefehler und
      hosting.mode provider Exit 1 ohne Ausgabe. Liest nur (Issue #4086, Plan #4082 E6, E8, E9).
  node board.mjs app attachments [<id>]   JSON: der Rahmen fuer Anhaenge einer Idee, ohne <id> einer neuen, { ok, ort
      tafel|ablage|keine, grund anbieter|kein-rechner|anderer-rechner|null, arten, maxBytes, maxAnzahl, nachgebbar,
      wegGesperrt (ein angekuendigter Anhang ist ungelesen, Issue #4180),
      anhaenge: [{ ort, kennung, name, lesestand gelesen|nicht-gelesen|ungelesen, grund }] }; keine Idee oder unbekannt
      { ok: false, id, grund, meldung }, ein Lesefehler Exit 1. Liest nur (Issue #4140, Plan #4134 A1, A2, A10).
  node board.mjs app attach <id> --file <pfad>   JSON: legt die Datei in die Ablage .claude/ideas/<id>/ und traegt sie in
      .lesestand.json als ungelesen ein, { ok, id, name }; nur bei ort ablage und vor dem gewaehlten Weg, nach Art, Inhalt,
      Groesse und Anzahl geprueft, sonst { ok: false, id, grund, meldung }. Ein gleicher Name bekommt den Zusatz (2),
      Vorhandenes bleibt (Issue #4140, Plan #4134 A6, E2).
  node board.mjs app run-status   JSON: der Laufstand der App — laeuft (ein Runner lebt), laeufe (die letzten fuenf
      Laeufe aus Journal und Puls je { lauf, art, lebt, karten: [{ id, titel, stufe, ausgang }], beginn, ende,
      protokoll, kostenUsd, angehalten }, der juengste zuerst; kostenUsd aus dem Ergebnisstand, angehalten am
      Kostenbudget oder mit abgebrochener Karte, Issue #1957) und board (Karten mit Label run:*) (Issue #1900,
      Plan #1895 E11); pruefprogramme nennt die auf diesem Rechner nicht erlaubten Pruefprogramme je { pruefer,
      stand, aufruf, bisher, grund, meldung }, ohne Schluessel, bisher nur bei abweichend, grund und meldung nur bei
      im-projekt (Issue #3733); das Feld fehlt, wenn nichts offen ist,
      und mit hosting.mode provider (Issue #3694).
  node board.mjs app outgoing --to <main|production>   JSON: was mit push main (origin/<main>..<main>) oder merge
      production (<production>..<main>) hinausgeht — commits je { sha, titel, pakete }, pakete aus den Zeilen
      Issue #N und ci, der Pruefstand aus code ci-status (Issue #1902, Plan #1895 A8); jeder rote Schritt
      in ci.jobs traegt aufgaben (Pakete im geprueften Stand) und naechsterSchritt ki|mensch (Issue #1944).
  node board.mjs app settings-commit   JSON: committet genau .claude/workflow.config.json mit der Nachricht
      "Einstellungen übernommen (App)" auf den aktuellen Zweig, ohne Push; ohne Aenderung kein Commit (E9).
  node board.mjs app version   JSON: die veroeffentlichte App-Fassung aus dem Asset app.json des juengsten
      Releases von PRO_REPO, { ok: true, version, url } mit dem Paket der laufenden Plattform oder
      { ok: false, grund }; ohne Zugang oder ohne Asset app.json grund "nicht-pruefbar" mit meldung
      (Issue #1903, #1928, Plan #1918 E16); karten: 1 sagt der App, dass das Kit app cards und app card kennt (Issue #4086),
      anhaenge: 1 dasselbe fuer app attachments und app attach (Issue #4140).
  node board.mjs app brand   JSON: die Marke der App aus app.brand — name, logo (data-URL, hoechstens 512 KB, sonst
      null mit Hinweis), akzent, akzentDunkel —, veroeffentlichen { team, betrieb } aus app.publish, leitstand aus
      app.controlCenterUrl und hinweise (Issue #1941, Plan #1939 E3).
  node board.mjs app card-check-state [--fetch]   JSON: der Pruefstand aus worktree.mjs card-check-state (Issue #2315), dazu feste Felder unter angaben (Issue #3069).
  node board.mjs app decide <id> --question <n> --choice <n> | --text-file <pfad> [--kind requirement]   JSON: schreibt die
      Entscheidung eines Menschen an die Karte des Halts; ohne Aufsicht gesperrt (Issue #2340).
  node board.mjs app continue <id> [--clear-halt] [--set-chain]   JSON: „Durchlauf fortsetzen“ der App, hebt den Halt auf
      und setzt kit:night, je nach Option; ohne Aufsicht gesperrt (Issue #2345).
  node board.mjs app answer <id> --file <json>   JSON: rechnet die Antwort des Menschen als Kommentar ## Antwort mit Block
      kit-antwort aus und gibt ihn unter schreiben zurueck, ohne zu schreiben; an einer Idee nie ja: true, den Weg nur als
      eigene Antwort nach dem Einarbeiten und ohne ungelesenen Anhang (sonst grund anhang-ungelesen, Issue #4142); ueberholte Rueckfrage: ok: false, grund ueberholt; ohne Aufsicht gesperrt (Issue #3516). An einer Karte fuer einen
      Menschen gilt die Rueckfrage des Eintrags, zu der vorlage gehoert, oder die des Felds eintrag (Issue #3899).
  node board.mjs app done <id> [--entry <schluessel>]   JSON: meldet einen Handgriff einer Karte fuer einen Menschen als
      erledigt; an einer Sammelmeldung mit --entry ein Haken und nach dem letzten offenen Eintrag der Zug nach Done, an
      einer Einzelkarte nur der Zug. Gibt die Schritte unter schreiben zurueck, ohne zu schreiben; geht es nicht, ok:
      false mit grund und meldung und eine leere Liste. Ohne Aufsicht gesperrt, wie support und reopen (Issue #3899).
  node board.mjs app support <id> [--entry <schluessel>]   JSON: der Kommentar ## An den Support weitergegeben unter
      schreiben und unter text der fertige, geschwaerzte Text zum Kopieren; die Sache bleibt offen (Issue #3899).
  node board.mjs app reopen <id> [--entry <schluessel>]   JSON: holt eine Entscheidung der KI zurueck: aus Done der Zug ins
      Backlog, an einer Sammelmeldung das leere Kaestchen, an der entstandenen aufgabe einmal der Kommentar
      „Entscheidung wieder offen“ (Issue #3899).
  node board.mjs app talk <id> --text-file <pfad>   JSON: rechnet den Beitrag des Menschen als Kommentar ## Gespräch aus,
      ohne Zeile Von: KI, und gibt ihn unter schreiben zurueck, ohne zu schreiben (Issue #3516).
  node board.mjs app mark <id> --goal plan|implementation   JSON: merkt eine Sache aus der App vor, nimmt das andere
      Ziel ab, setzt ziel:plan bzw. ziel:umsetzung und das Kettenlabel aus night.chain.label; weist ein weiter
      reichendes Ziel ab und legt kein fehlendes Label an (ok: false mit grund); ohne Aufsicht gesperrt (Issue #2452).
  node board.mjs app unmark <id>   JSON: nimmt Kettenlabel und Ziel ab, solange die Karte vorgemerkt ist, kein
      Laufstand-Label traegt und keine Aufgabe entstanden ist, sonst ok: false mit grund; ohne Aufsicht gesperrt.
  node board.mjs app defer <id>   JSON: stellt eine Idee mit kit:deferred zurueck, auch mit offenen Fragen; keine Idee
      oder kein solches Label am Board ergibt ok: false mit grund; ohne Aufsicht gesperrt (Issue #4198).
  node board.mjs app resume <id>   JSON: nimmt eine zurueckgestellte Idee wieder auf, sonst ok: false mit grund;
      ohne Aufsicht gesperrt (Issue #4198).
  node board.mjs app start-target --kind ready|list|chain   JSON: server (Rechner des Projekts, null, wenn der Start hier
      beginnt), karten je mit einem Startauftrag an ihn und hier, die Durchlaeufe, die vor der Umsetzung enden (Issue #3807).
  node board.mjs app local-copy   JSON: zieht die Hauptkopie am eigenen Rechner auf den Stand des Servers vor, nur als
      Fast-Forward; server (null, wenn keiner der Rechner des Projekts ist), vorgezogen, art des Hindernisses,
      eigeneCommits und technik; ohne Aufsicht geschieht nichts (Issue #3810).
  node board.mjs app server-status   JSON: holt den Stand des Servers; server (null, wenn keiner der Rechner des
      Projekts ist), erreicht, stand und stumm, ob er laenger schweigt, als der Takt erwarten laesst (Issue #3811).
  node board.mjs app team   JSON: rahmen je Start (durchlauf, umsetzung, gleichErledigen) mit zeitMin und kostenUsd,
      pruefer aus issueReview.reviewers und pruefungen aus buildChecks (Issue #1941); prioritaeten ist die wirksame
      Liste aus app.priorities, sonst die Vorgabe (Issue #2073).
      Die Achse ist der Pro-Teil app; fehlt er, die Pro-Meldung wie edition gate app und Exit 3.
 */

import { readFileSync, readdirSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

// Kit-Stand, aus dem diese Datei stammt (Issue #170). Bewusst KEINE eigene
// Versionsachse: der Wert ist die Kit-Version aus install.mjs und wird von
// tools/sync-blobs.mjs eingestempelt. Nicht von Hand aendern.
const KIT_VERSION = "6.8.0";

// Die Hilfe gibt es je Kommando genau einmal, englisch, in jedem Projekt (Issue #1557, Plan
// #1548 E7). Sie antwortet, bevor ein Teil geladen ist (Plan #1199, E2).
const HELP = `board.mjs — board adapter for the claude-workflow-kit

Usage:
  node board.mjs issue create --title "..." --body "..." | --body-file <path> | --body -
                             [--author-model <model>] [--derived-from <number>]
                             [--idempotency-key <value>] [--art requirement|plan|idea|human|task|intake]
      --art puts the English title prefix of the kind in front, such
      as '[Requirement]' (Issue #1427); --art intake gives '[Intake]', the card of a batch
      from /intake (Issue #3629). A title with a prefix stays
      valid; --art next to it is an error. Without --art the title stays as it is.
      --derived-from carries the card number of the nearest ancestor to the board
      (Issue #356). Only kanbancompat evaluates it; the other trackers accept it
      without effect. It cannot be added later — it only works on creation.
      --idempotency-key repeats a call whose outcome stayed unclear without running
      it a second time (Issue #834). Without the switch the key is made per call; the
      error message names it together with the command.
      If the body has a section '## Dependencies', the output carries its 'hinweise'
      as with 'check-form' (Issue #1060); they do not affect the creation.
      A requirement (--art requirement or its title prefix) without a complete
      scenario fails gate F12 as with 'check-form --body-file': nothing is created,
      the message names what is missing, exit 1 (Issue #1590).
  node board.mjs issue get <id>
  node board.mjs issue activity <id>      activity history (local, toolbox)
  node board.mjs issue activity --ids <n,n,...>
      History of several cards as an object {"<number>": [...]}. Resolves the card
      list exactly once; an unknown number appears with its error reason (Issue #786).
  node board.mjs issue list [--status <status>]
  node board.mjs issue move <id> <status> [--if-content <digest>]
      --if-content moves the card only while its title and body still carry the digest
      from 'app inbox' (sammelfreigaben[].frei[].abdruck), otherwise exit 1 (Issue #3675).
      With ready the card keeps the digest: no implementation starts another version (Issue #3715).
  node board.mjs issue update <id> --body "..." | --body-file <path> | --body -
      Output { ok, id }, plus 'hinweise' on the section '## Dependencies' as with
      'issue create' (Issue #1060).
  node board.mjs issue comment <id> --text "..." | --text-file <path> | --text -
                             [--idempotency-key <value>]
      '-' reads from stdin, good for short texts; for long ones '--text-file' (Issue #584).
      --idempotency-key as with 'issue create' (Issue #834).
  node board.mjs issue report <id> --text '<report>' | --text-file <path> [--without-commit '<reason>'] [--author-model <model>]
  node board.mjs issue report <id> --part <n> --text '<piece>'
  node board.mjs issue report <id> [--without-commit '<reason>'] [--no-move] [--author-model <model>]
      Files the completion report and then moves the card to In review (Issue #1022).
      The report gets a run stamp line as its last line (the card's latest move to
      in_progress from .claude/bewegungen.tsv). Idempotent per run: same content ->
      nothing written, changed -> replaced, reports of other runs stay. A ' in the
      report is written in the shell as '\\''.
      --part <n> only writes piece n to .claude/berichte/<id>.<n>.md (no board); the
      call without --text joins the pieces in numeric order, completes and only then
      clears them. If it fails, the retry is the same call.
      A line consisting only of [[checks]] is replaced by the block 'Fuer den
      Abschlussbericht:' from .claude/berichte/<id>.checks.md, written by
      'checks.mjs run --finish <id>'; the file is cleared with the pieces (Issue #3401).
      If it is missing, the call aborts and names that command. Without the line as before.
      It only moves the card if a commit since the move to in_progress names
      "Issue #<N>" (Issue #1584); [Human] cards are exempt. --without-commit '<reason>'
      reports without a commit, the reason stands as a line in the report.
      --no-move (Issue #1786) files the report without moving the card; run stamp
      and commit search then refer to the commit in KIT_PACKAGE_BASE (start of the
      package worktree), the commit is the latest in <base>..HEAD naming "Issue #<N>".
      Without KIT_PACKAGE_BASE it aborts. Output then carries bewegt: false
      instead of status.
      With a commit the end of the report carries the lines Commit:, the check run
      covering it and the implementing model (Issue #1835). --author-model names the
      model, default KIT_AGENT_MODEL; without either it reads "not recorded".
      Output: { ok, id, bericht: angelegt|ersetzt|unveraendert, status: in_review,
               commit: <short hash>|ohne|mensch }.
  node board.mjs issue run-state <id> --state running|aborted|waiting|done --text-file <path>
      Run status of a card in one go (Issue #1083): sets the label of the state and
      removes the other two (done: all three), plus exactly one run status
      comment, replaced on every call. The label names come from
      night.stand.labels in the config. Comments are read strictly; unreadable ->
      exit 1, nothing written. Output: { ok, id, zustand, kommentar: angelegt|ersetzt|unveraendert }.
  node board.mjs issue brief <id> [--column ready|in_progress] [--hotfix] [--json]
      Everything an implementation needs before it starts, in one call (Issue #1023):
      verdict (may start | may not start) with consequence (beginnen | bleibt |
      backlog with the literal comment text | geschuetzt: the package names a
      protected file and is not released — backlog, label add kit:protected, then
      the halt comment from issue check-protected plus label line; the label
      kit:protected itself results in backlog, Issue #1052), task (title, body,
      labels, column, comments), plan decisions verbatim (selection from the line
      'Plan-Decisions:', without it all of them), business reason (goal and business
      acceptance criteria of the 'Requirement:'), siblings of the plan with column
      (Issue #1024) and prerequisites from '## Dependencies' (met from In review on).
      What cannot be determined is listed under gaps. Read-only. --column in_progress
      expects the card in In progress instead of Ready; without --column so does
      KIT_FINDING_FIX=1, set by the runner for a review finding card (Issue #3281),
      and KIT_SESSION_RESUME=1 outside a package working copy, set by the runner
      when it continues a task after the exhausted quota (Issue #3800); a card still in
      Ready, because the previous session ended before the move, may start from there (Issue #3849).
      With pacer.projectMachine (Pro) on any machine but the server the consequence is
      aufDemServer, the field server names the server (Issue #3804): from Ready call
      issue start-request, from In progress put the card back to Ready. --hotfix skips
      this verdict, a hotfix stays on the own machine.
      Output: Markdown with seven '##' parts -- the only exception to JSON on stdout;
      --json returns the same parts as fields. Exit 0 also on 'may not start', exit 1
      only if the package is not readable.
  node board.mjs issue start-request <id> [--kind ready|list|chain|repair] [--if-content <digest>]
      Writes the comment '## Startauftrag' ('## Start request') to a card in Ready, so that
      the implementation begins on the server that is the machine of the project (Issue
      #3804, Plan #3796 E2, E6). Below the details line four fixed lines, the same in every
      language: 'Abdruck:' digest of the approved version, 'Art:' ready | liste | kette |
      reparatur (from --kind, default ready), 'Von:' machine, 'Zeit:' ISO time. --kind chain
      goes to the marked card of a chain and expects it in Backlog. An open request with the
      same digest is not written twice: vorhanden true. --if-content hands over only the
      version with this digest, the one confirmed at the start (Issue #3807). Output { ok, vorhanden, id, server,
      art, abdruck }; exit 1 with the reason if the card is in another column, is a document,
      waits for a human, was changed since its approval, or the project has no such server.
  node board.mjs issue origin <plan>
      State of the origin documents of a plan (Issue #1285, Plan #1283): done means at
      least one package ('Plan: Issue #M') is in In review or Done and none in Backlog,
      Ready or In progress. Per document (plan, requirement from 'Requirement:') the
      action wandert | lag bereits in In review | lag bereits in Done | bleibt, with a
      reason. Read-only, moves nothing. Output: { plan, durch, grund, fehlend: [{ id,
      titel, spalte }], dokumente: [{ id, art, spalte, aktion, grund }] }.
  node board.mjs issue history [--terms <term>]... [--files <path>]... [--without <number>]... [--bodies]
      Earlier requirements of the own board, archived ones included (Issue #1539, Plan
      #1534): per term via the search (only titles with [Requirement]), per file via the
      card numbers of the last 30 commits and their lineage. Merged by number, ordered by
      the number of matched terms, then number descending, at most 20. Output: { ok,
      suchbegriffe, dateien, treffer: [{ nummer, titel, archiviert, weg, auszug }],
      weitere }; --bodies adds the body of each hit. Without archive { ok: false, grund:
      archiv-nicht-erreichbar | tracker-ohne-suche | abgeschaltet }, exit 0 even then; the
      first failure at the board ends the search.
  node board.mjs issue search --terms <term>
      Cards of any kind matching the term, done and archived ones included (Issue #3659).
      Read-only. Output: { ok, treffer: [{ nummer, titel, archiviert }] }; when the board does
      not answer { ok: false, grund: archiv-nicht-erreichbar, meldung }, exit 0 even then.
  node board.mjs issue questions <id> [--body-file <path>] [--compare <path>]
      Grooming state of a requirement for /groom (Issue #1513, Plan #1510): einstieg
      ({ start, grund, meldung }), fragen ({ vermerk, fragen, ungegliedert, offen }),
      stoppKommentar (only with kit:clarify: { kommentar, grund }, otherwise null) and
      vermerkVorschlag (the note 'Keine' with today's date, only without an open
      question). --body-file checks a new body against the card's (pruefung: { ok,
      verstoesse }), exit 1 on violations. --compare lists the changed criteria and
      non-goals between the file and the card's body (aenderungen).
      Read-only: changes neither body nor labels.
  node board.mjs issue triage <id> [--body-file <path>]
      State of an idea for /triage (Issue #1628, Plan #1623): einstieg ({ start, grund,
      meldung }; grund keine-idee or unbeaufsichtigt), ablage ({ pfad, vorhanden, dateien:
      [{ name, gelesen, vorlageZiel, herkunft }] } for .claude/ideas/<id>/) and stand
      ({ punkte, offen, bahn, vorlage, ergebnis } from '## Clarified state', ergebnis from
      the 'Result:' line or a comment 'Fortsetzung: ...'). --body-file checks a new body
      against the card's (pruefung: { ok, verstoesse }), exit 1 if the text of the idea
      changed or a confirmed point lost its answer line. Never changes the card. On a
      kanban-kit card without --body-file and --finish, and only with start: true, it first
      loads the card's attachments into .claude/ideas/<id>/ (Issue #1681): a file already
      there stays unchanged; ablage.anhaenge ({ geladen, vorhanden, fehlgeschlagen: [{ name,
      grund, meldung }], fehler }) reports it, herkunft is karte or ablage. Other trackers
      never create the folder, and ablage.anhaenge is missing. ausDerApp is true for an idea put in
      through the app; ungelesen ([{ ort, kennung, name }], ort tafel or ablage, missing with --finish alone)
      lists the attachments still to be read. While there is one, --body-file rejects a body that sets
      the lane anew with the rule anhang-ungelesen (Issue #4141).
  node board.mjs issue triage <id> --attachments-read <file>
      Notes what the session has read (Issue #4141, Plan #4134 A7, E2, E8). <file> is JSON
      [{ "name", "gelesen", "grund"? }] with exactly one entry per name in ablage.dateien, per
      attachment that could not be loaded and per one left in ungelesen. gelesen true means read in
      full; false needs a grund: kennwort, art, fehlt, zu-gross, nicht-ladbar, teilweise or unlesbar.
      Attachments of the card go into the comment '## Attachments read', files from the app into
      .lesestand.json in the folder; if the board does not credit the comment to the kit, the
      attachments of the card go there as well. Adds lesevermerk: { ok, verstoesse: [{ regel, meldung
      }], kommentar } to the output; on a violation exit 1 and nothing is written. Not together with
      --body-file or --finish.
  node board.mjs issue triage <id> --finish [--template <file>]
      Closes the attachments folder of an idea once the chosen path has begun (Issue #1629,
      Plan #1623 A13, E2): --template first moves that file from .claude/ideas/<id>/ to
      design/ideas/<id>/<file>, then the folder is deleted. abschluss: { ok, pfad,
      geloescht, vorlage, meldung }. Exit 1 if einstieg says start: false or the template
      is not a file in the folder; then nothing is moved or deleted. Never touches the card.
      With KIT_DIALOG=board the folder of an idea with a template stays as it is (Issue #3601).
  node board.mjs issue label add <id> <name>
  node board.mjs issue label remove <id> <name>
      Marks an issue (e.g. kit:clarify). Status labels are changed by \`issue move\`.
  node board.mjs issue relabel-findings
      Relabels the existing cards after the update (Issue #3786, requirement #3421 criterion 12):
      open cards 'Auftragstreue: …' with kit:review-finding get kit:fidelity-finding instead of
      the old label. Open [Task] cards 'Sicherheit: …' without kit:security-finding stay without
      it and are listed under uebersprungen: a title proves no origin (Issue #3816). Done stays as it
      is; a second call changes nothing. JSON { umgeordnet, uebersprungen, fehler }, exit 1 on an
      error. In Community and Pro; the installer calls it after the update.
  node board.mjs issue repair --summary <file> | --ci <sha> [--author-model <model>]
      Repair cards from a red check run (Issue #2092, Plan #2087 A7, A8): per red check
      and plan one [Task] card in Backlog with the line 'Repair: <cmd>' and every finding
      verbatim; an existing card of the same check and plan gets a comment, and from In
      review also the move back to Backlog. A finding in the environment becomes no card
      but a manual step. --ci <sha> reads the findings from the log of the red jobs of
      the build service for this commit instead of a summary (Issue #2094, A5); a red job
      without a check line becomes a manual step. --summary and --ci together: exit 1.
      An entry that only turned green when repeated (field 'gewackelt', Issue #3138)
      becomes a 'Flaky:' card per command and red test file of the first run, in
      Backlog without kit:repair; an open card of the same cause gets a comment.
      Output: { angelegt, kommentiert, zurueck, handgriffe[, wackler] }.
  node board.mjs issue hold <id> --reason "<reason>"
  node board.mjs issue hold <id> --lift
      Wait of a requirement for an external event (Issue #1662, Plan #1624 E2 to E4):
      --reason writes or replaces the line 'Waiting for event: <reason>' in '## Goal' and
      sets kit:on-hold, --lift removes every such line there and takes the label off. Only
      for requirements; a plan or a work package is rejected with exit 1. Never touches
      kit:clarify or the open questions to the PO. If the label is missing on the board,
      the line is written anyway: label null, labelFehler with the adapter's message,
      exit 0. Output { ok, id, wartet: <reason> | null, label: "gesetzt" | "abgenommen" |
      null, labelFehler }. The kit never calls --lift itself.
  node board.mjs issue stop-question <id> --file <json>
      Writes a halt at a decision in the fixed form (Issue #2337, Plan #2310 A2, E10).
      <json> is { kopf?, worum, fragen: [{ frage, moeglichkeiten: [{ name, folge }],
      empfehlung: { nummer, grund } | keineEmpfehlung }], einzelheiten? }. Checks form and
      wording of the part for the PO; on a work package the follow-up sentence goes into
      the technical part as a line of its own, the runner recognises the halt by it.
      Output { ok: true, id }; on a violation { ok: false, verstoesse }, exit 1, no comment.
  node board.mjs issue dialog post <id> --file <file> [--ersetzt <id>]
  node board.mjs issue dialog read <id>
  node board.mjs issue dialog answer <id> [--begin | --done]
      The dialog over the board in remote operation (Issue #2526, Plan #2521 E3, contract V1).
      post files the question as a comment with the head '## Rückfrage' ('## Question') in the
      project language and the text of <file> unchanged, its kit-vorlage block included;
      --ersetzt writes the line 'Ersetzt: <id>' ('Replaces:') right under the head, which
      closes the named question. Output { ok, id, kennung }; kennung is the id of the new
      comment where the tracker returns it (toolbox), otherwise null. A point with neither
      empfehlung nor grund, or with a developer term in question, recommendation, reason or
      option, is rejected: { ok: false, grund: "form", verstoesse, meldung }, exit 1 (Issue
      #3593). With KIT_DIALOG=board read remembers the text of the card in
      .claude/dialog-abdruck.json (not versioned); if a human changed it since, post, issue
      update and --body-file of issue triage and issue questions write nothing and answer
      { ok: false, grund: "ueberholt", id, meldung }, exit 1. read names the youngest
      question not replaced that is still open or carries an unprocessed answer: { rueckfrage:
      { kennung, ersetzt, offen, punkteOffen } | null, antwortUnverarbeitet, unverarbeitet,
      frueher }. An answer counts as processed when .claude/dialog-stand.json of this machine or
      the comment written by --done names it, never by --begin alone (Issue #3592). frueher lists
      the answers to replaced questions: [{ vorlage, von, nr, frage, ergebnis, antwort,
      verarbeitet, gilt, nrJetzt | regel, grund }]; gilt is true only where the new question has
      the same wording and the same options, nrJetzt is its number there.
      answer checks every '## Antwort' ('## Answer') on it against V1 and merges them in the
      order of the comments, per point the youngest answer that does not defer it: { rueckfrage,
      offen, punkte: [{ nr, ergebnis: uebernommen | gewaehlt | eigeneAntwort | zurueckgestellt
      | offen, ... }], punkteOffen, weg, commit, antworten, formVerletzt, verarbeitet }. For an
      adopted recommendation (ja: true, its option or its text) antwort is the prepared text
      einarbeitung of the point, not the short recommendation (Issue #3592). A block
      outside the form is listed as status form-verletzt with regel and grund and counts as no
      answer. --begin writes the comment '## Einarbeitung der Antwort' ('## Answer being
      processed') with the lines 'Antworten: <ids>' ('Answers:') and 'Stand: begonnen'
      ('Updated:') when processing starts; --done replaces it with 'Stand: eingearbeitet', or
      creates it when no --begin came first, and marks the answers as processed in
      .claude/dialog-stand.json (not versioned) for the pacer. The comment is for the app,
      which sees only the board (Issue #3513). Without an answer to the question neither
      writes anything. Output adds einarbeitung: { stand, kommentar: angelegt | ersetzt } | null.
  node board.mjs issue dialog approval --commit <sha> --cards <id,...>
      The approval that replaces push main and merge production in remote operation (Issue
      #2528, Plan #2521 E19, rule R-remote-approval). Looks at the named cards (commas, '#'
      allowed) for an answer whose field commit names <sha>, at full length or as a prefix of
      at least 12 characters; per question not replaced the youngest answer naming a commit
      counts. Output { ok, commit, freigegeben, karte, kommentar, grund }; grund is null,
      anderer-commit, keine-freigabe or, without hosting.mode "provider" and KIT_DIALOG=board,
      kein-fernbetrieb, then the typed phrase applies. Exit 0 in every case.
      Pro part hosting: in Community the pro message like edition gate hosting and exit 3.
  node board.mjs issue check-form <id> [--art requirement|plan|idea|human|task|intake]
  node board.mjs issue check-form --body-file <path> --title "<titel>" [--art ...]
      Form check against the machine gates of the stage (Issue #628): requirement
      F1 F2 F6 F7 F9 F11 F12, plan P1 P2 P3 P6 P12 P14 P15, work package I1 to I10, intake card
      (stage 'stapel') only S1 'Findings list:' and S2 'Author-Model:' (Issue #3629). The stage comes
      from the title prefix, with --art from the kind as with 'issue create'
      (Issue #1427); --art next to a title with a prefix rejects the call. I7 to I9
      (Issue #1044): '## Task' names a file as a backtick path, no named file is
      protected (locks from the settings of the project root), '## Task' does not name
      the installed copy; a [Human] package passes all three. Always JSON ({ ok, stufe,
      verstoesse }), exit 1 on violations; a rejected call carries 'fehler'. Never
      writes to the board.
      F12 (Issue #1590): the section '## Scenarios' stands between the acceptance
      criteria and the non-goals and holds at least one complete scenario. It applies
      to --body-file always, to <id> only from 'scenariosFrom' on; without that field
      a hint { art: "szenarien-stichtag", meldung } instead.
      P15 (Issue #2985, rule R-pinned-behavior): under '## Affected areas' before
      '### History' the subsection '### Pinned behavior' carries one of its three forms.
      It applies to --body-file always, to <id> only for plans created on 2026-12-03 or
      later; a card without a creation date counts as existing stock.
      For [Plan] additionally 'hinweise' ([{ baustein, test, meldung }], Issue #1031):
      own tests of listed building blocks that the plan does not name, by the
      locations from 'testAblagen' against 'git ls-files'; they affect neither ok nor
      the exit code.
      For a work package 'hinweise' on the section '## Dependencies' ([{ art, nummer,
      stelle, meldung }], Issue #1060): 'schreibweise' per #N outside a reference line
      ('Issue #N' at the start of the line), 'dokument' per #N to a [Plan], [Requirement]
      or [Idea] card. The runner reads both as a dependency; they too affect neither
      ok nor the exit code. A card that cannot be looked up stays silent.
  node board.mjs issue pinned-coverage <plan> [--fix]
      Matches the location lines under '### Pinned behavior' of the plan with the lines
      'Pinned:' in '## Context' of its packages (Issue #2985, Plan #2669 A5, E3) and names
      every location without a package. Packages are the cards with 'Plan: Issue #<plan>',
      without documents and [Human]. --fix writes the missing ones: 'change' to the first
      package whose '## Task' names the path or the reference literally, 'runs along' to
      every further one; a test without a match as 'runs along' to every package, a text
      or reference without a match to none (ohneTreffer). Output { ok, plan, pakete, form,
      stellen, ohnePaket, ohneTreffer, vorschlag | geschrieben, vergeben }; exit 0 also
      with locations without a package, exit 1 if the card is not a plan.
  node board.mjs issue check-protected <id> [--path <path>]
      Protected files of a package (Issue #1045, Plan #987): hits from task and
      acceptance criteria against the locks of the project root; --path (also
      repeated, Issue #1053) adds a path rejected on writing, if it is protected, with
      the line 'beim Schreiben abgewiesen' — for the fallback halt when the task does
      not name it. Plus the label kit:protected and the release — a halt comment
      '## Geschuetzte Datei' with the line 'Label kit:protected gesetzt', the label
      removed and every hit named there. Output: { ok, treffer, label, freigegeben,
      handlung, kommentar }; 'kommentar' is the halt text without the label line.
      Exit 1 on ok false, also for a label without hits. Read-only.
  node board.mjs code repo-name
  node board.mjs code pr --from <branch> --to <branch>
  node board.mjs code merge-pr --number <n> --head <sha>
      Merges pull request <n> (GitLab: merge request) at once, without auto-merge
      (Issue #2054), and only while its head is the checked commit <sha> (full SHA,
      Issue #2084). Output: { ok: true, number, commit } with the merge commit; a
      failed merge or a PR not merged afterwards gives { ok: false, number, grund } and
      exit 1. A codeHost without pull requests aborts like code pr.
  node board.mjs code ci-status --commit <sha> [--branch <branch>] [--check-branches]
      State of the CI for exactly this commit (Issue #316):
      { status: gruen|rot|laeuft|keine, adresse, jobs: [{ name, ergebnis, gestartet, id }] }.
      'ergebnis' is gruen|rot|laeuft|uebersprungen; uebersprungen counts like gruen
      for the verdict (Issue #2230).
      Precedence rot over laeuft over gruen; 'keine' only with codeHost local, a run
      not yet visible at the host is 'laeuft'. 'gestartet' is the start time of the
      job (ISO) or null as long as it has not started (Issue #1151). --branch counts
      only the runs of that branch; 'adresse' is the page of the run at the code host
      (of the red one among several), null without a run; 'id' identifies the job's
      log at the host (Issue #1972). A short id is resolved to the full one in the
      repository; an unknown id ends with exit 1 instead of 'laeuft' (Issue #2132).
      --check-branches counts only the runs of the check branches
      <pushCheck.branch> and <pushCheck.branch>-* (default kit-pruefung), so a
      measurement on main does not count (Issue #2247); without pushCheck as an
      object with location buildService it is an error.
  node board.mjs code ci-wait --commit <sha> --timeout-min <n> [--branch <branch>] [--check-branches]
      Waits for the verdict of the build service and always ends (Issue #2132):
      { commit, ergebnis, schritt, status, adresse, jobs, wartezeitMs }. ergebnis is
      gruen|rot, keine without a build service, 'kein Lauf' when no run is visible
      after 5 minutes, frist after <n> minutes with the step reached in schritt
      (suche|laeuft|urteil). Short ids are resolved to the full one like ci-status;
      an unknown id ends with exit 1. --branch and --check-branches filter like
      in ci-status. KIT_CI_WAIT_FRIST_LAUF_MS and
      KIT_CI_WAIT_TAKT_MS shorten the deadline and the poll interval for tests.
  node board.mjs code delivery begin --stage push|merge
  node board.mjs code delivery end --commit <sha> --base <sha> --outcome <ausgang> [--way <weg>] [--build <ergebnis>] [--in <path>] [--pr <url>] [--model <m>]
      Reports a push (push) or a release (merge) to every package from the subjects
      (Issue #N) between --base and --commit (Issue #1836). begin records the approval and
      its time in .claude/auslieferung-versuch.json, end writes the comment per package and
      deletes the file; a repeated end adds no second comment.
      --outcome: uebertragen | nicht-uebertragen | pr-angelegt | nicht-veroeffentlicht.
      --way (push only): lokal | build-dienst | notfall | vorbereitet. --build: gruen | rot.
      --in: worktree with the check run (lokal, notfall). --model, default KIT_AGENT_MODEL.
      Output: { ok, versuch, pakete, gemeldet, nichtGemeldet }; a card that could not be
      reported is listed in nichtGemeldet, exit 0.
  node board.mjs code contract-repo <name>
      Built state of the partner repo <name> from vertragsRepos (Issue #1615):
      git ls-remote on its branch (default main), then a shallow clone to
      <tmpdir>/kit-contract-repos/<name>-<commit12>, cached per commit; older states
      of the same name are removed. Output: { ok: true, name, url, branch, commit,
      date, path }, on failure { ok: false, name, reason }, exit 0 in both cases.
      An unknown name aborts with the known names.
  node board.mjs code pinned-behavior [--files <path>] [--key <setting>] [--message <key>] [--anchor <page#anchor>]
      Searches the existing tests, texts and references that pin a behaviour (Issue #2984,
      rule R-pinned-behavior); each option may repeat, at least one is required.
      --files: tests that load or name the file (verflechtung). --key: a setting by its German
      and English name in tests, docs/ and templates/. --message: a message of kit/texte/ by
      its key and its wording in both languages, in tests. --anchor: <page>#<anchor> in docs/,
      kit/ and tests. Output: { ok, stellen: [{ pfad, art, bezug: { art, wert }, zeilen }],
      gesucht, hinweise, zeilen }; zeilen holds the lines for ### Pinned behavior.
  node board.mjs code kit-parts --commit <sha>
      Lists the files whose content in the commit equals the delivered state of the kit
      (Issue #3653), without settings files. The delivered state is recorded by installer and
      update outside the project, under ~/.cache/claude-workflow-kit/worktrees/lieferstand/.
      Output: { ok, commit, dateien, grund }. If it is missing, unreadable or belongs to another
      version than the installed kit, ok is false, dateien is empty (everything counts as
      project) and grund names the reason and the way: run the kit update. Exit 0 in both
      cases, exit 1 for an unknown commit.
  node board.mjs code backup [--commit <sha>] [--json]
      Backs up the head of the local mainBranch, never HEAD, to this computer's own backup
      branch sicherung/<computer> (backup/<computer> in an English project), without any
      check run (Issue #2468). --commit <sha> backs up exactly that state. Before pushing it
      checks the workflows at the state and refuses if one could start or deliver the backup
      branch; it only pushes to its own branch and replaces it only with a lease. Changes not
      committed and another checked-out branch are not backed up; the message names the
      former. Exit 0 backed up, 1 refused or failed. --json prints the result of sichern:
      { ok, zweig, commit, ersetzt, grund, luecken }.
  node board.mjs code protection status
  node board.mjs code protection setup --branch <b>
  node board.mjs code protection suspend --in <path>
  node board.mjs code protection restore
  node board.mjs code protection verify [--branch <b>]
  node board.mjs code protection gate --in <path>
      Protection of main and publishing branch by ruleset (Issue #1408).
      status: { geschuetzt, fehlt, ungeprueft, hauptRuleset }, exit 0 also on geschuetzt
      false. hauptRuleset: aktiv | ausgesetzt | fehlt for the ruleset of the main branch,
      null when the code host has no protection.
      setup: probe — the head of origin/<mainBranch> goes to the check branch
      (default pushPruefung.zweig, otherwise kit-pruefung; an existing one aborts),
      waits in 30 s steps up to 5 min for the run and 60 min for its completion,
      branch deleted afterwards. Result scharf | offen | anleitung | nicht moeglich.
      suspend: emergency path, only after a green run of stage push in the worktree
      <path>; sets the ruleset of the main branch to disabled. restore: active again,
      if it fails exit 1 with the command to repeat. verify: head again to the check
      branch, result of the build service. gate: only the check of suspend, for the
      emergency path without a ruleset on the main branch (hauptRuleset fehlt);
      { ok: true }, otherwise exit 1, nothing on the code host (Issue #3531).
      setup, suspend, verify are locked with KIT_AGENT_MODEL.
  node board.mjs context paths [--project <name>] [--date YYYY-MM-DD]
  node board.mjs context last-log [--project <name>] [--before YYYY-MM-DD]
  node board.mjs issue-review reviewers --author <model>
  node board.mjs issue-review check [--path-only] [--reviewer <name>]
      Probe run per reviewer, started the way 'start' does; passed with exit 0 and a line OK.
      'erlaubnis' names per foreign reviewer whether you allowed exactly this call on this
      computer (reviewer confirm); without it no probe runs, with --path-only too (Issue #3695).
      --reviewer: only this entry; an unknown name is a usage error (Issue #3689).
      The read boundary per reviewer; kind command without it is not available
      ('keine Lesegrenze'). 'rollen' names the missing role files of all stages.
  node board.mjs issue-review matrix
  node board.mjs issue-review kinds
      The defect kinds of findings with one sentence each as JSON, in Community and Pro (Issue #3913).
  node board.mjs issue-review resume <id>
      Whether the latest review round was left lying (Issue #2666, rule R-review-resume): JSON
      { zustand einarbeiten|nachschreiben|neu|null, runde, stufe, grund }.
  node board.mjs issue-review roles --stage <requirement|plan|issue> --author <model>
      'rollenDateien' names pfad and rolleVorhanden per role.
      Cast and roles of the stage from reviewStufen; the author drops out.
      With --stage plan, KIT_PLAN_REVIEWER (1 or 2) sets the reviewer count ahead of reviewStufen.
  node board.mjs issue-review review-brief --role <role> --file <target> (--id <N> | --material-file <path> [--source-ref <commit>]) [--cards-from <commit> [--cards-only <N,M>] [--check-verdict <gruen|rot> --check-commit <commit> [--check-run <address>]]] [--open-cards <plan>[,<plan>…]] [--grenze-pruefen]
      Review brief for a reviewer, not the implementation brief of 'issue brief <id>'.
      Puts kit/rollen/<role>.md with the list of kinds and the document (--id: from
      the board, with 'Requirement:' and 'Template:') or material (--material-file;
      for code-review with .claude/checks-summary.json) into the file --file. Output
      { ok, rolle, datei, zeichen }; errors (exit 1) rolle-fehlt with pfad,
      platzhalter-offen, material-fehlt, dokument-nicht-lesbar. --role more than once:
      one part per role after '--- ROLLE <name> ---', output with rollen (Issue #1869).
      --source-ref: blob sources from the tree of this commit instead of the working
      tree; an unknown commit is an error, no file is written (Issue #2181).
      --cards-from: the cards of the commits from this commit to --source-ref (else
      HEAD) with acceptance criteria and patches for the role auftragstreue; output
      with karten, ohneKriterium, ohneKarte. With --role auftragstreue alone,
      --material-file is not needed; without --cards-from the role is rejected with
      platzhalter-offen (Issue #2584).
      --cards-only: check only these cards (the bundle of the code review), each with
      all its commits from --cards-from; empty: no card (Issue #2720).
      --check-verdict, --check-commit, --check-run: the verdict of the check for the state
      read, its commit and the address of the run in the build service; each brief of the
      role auftragstreue names it in a fixed line, without them 'no verdict' (Issue #3186).
      --open-cards: for code-review and auftragstreue the block OFFENE KARTEN with the cards
      of these plans in Backlog, Ready, In progress, each with title and task; only then does
      the evaluation accept 'Baut: #N' (Issue #2992).
      --grenze-pruefen: measures the finished brief against the limit of the security check;
      above it ursache zuVielMaterial with grund, zeichen, grenze, exit 1, no file (Issue #3656).
  node board.mjs issue-review start --reviewer <name> | --code-review --brief <file> --output <file> [--timeout-min <n>]
      --timeout-min: stops it after n minutes, answer fehler zeitgrenze without output file (Issue #1991).
  node board.mjs issue-review security-state
      Records the state of the working directory as a commit before the security check, without changing
      HEAD, index or files (Issue #3713): JSON { commit, baum }; without an open change it is HEAD.
  node board.mjs issue-review security-result --file <answer> --base <anchor> [--commit <sha>] [--cards] [--without-proof]
      Evaluates the answer of the security check (Issue #1992): JSON { ergebnis gruen|kritisch|ausfall,
      befunde }; KRITISCH/WICHTIG without attacker, boundary or consequence becomes HINWEIS. --cards creates
      one [Task] card with kit:security-finding in the backlog per KRITISCH/WICHTIG finding or comments
      on the open one with that title (Issue #3616). --commit names the checked state, HEAD without it;
      the proof covers only its tree, never the working directory (Issue #3713). --without-proof
      writes no proof, for the answer on a part of the material (Issue #3714):
      findings at unchanged parts of the kit are listed in kitBefunde, do not stop and with --cards get one
      [Human] card with a text for the vendor; kitZeilen names the earlier card per finding already
      reported (Issue #3659);
      without a determinable delivered state lieferstandGrund names the way (Issue #3658).
  node board.mjs issue-review review-result --file <answer> [--base <anchor> --cards] [--reviewer <model>] [--brief <brief>] [--open-cards <plan>[,<plan>…]]
      Evaluates the answer of the code-review role, the review made up after a hotfix (Issue #2055):
      JSON { ergebnis ok|kritisch|ausfall, befunde }; a KRITISCH finding stops. Each finding carries datei
      from the Fundstelle line (without it ?) and kennung '<Art> in <file>' (Issue #2538). --cards creates
      one [Task] card 'Code-Review: <kennung>' with kit:review-finding per KRITISCH or WICHTIG finding,
      also for a follow-up finding (Issue #2841), with the location added when the title is taken.
      The line 'Bekannt: #N' only counts when the brief --brief names #N as a finding card: then #N
      gets a comment, or the finding is abgewiesen when the text of #N in Done begins with the line 'Rejected:'
      or the kit has commented it there (Issue #3943);
      each finding carries bekannt and abgewiesen (Issue #2842). --reviewer names the author model of the cards.
      'Baut: #N' only counts with --open-cards, the plans apart from the brief, when --brief names #N under OFFENE KARTEN
      and #N stands on the board in Backlog, Ready or In progress with 'Plan: Issue #M' of one of these plans (Issue #3013).
  node board.mjs issue-review fidelity-result --file <answer> [--expect-cards <N,M>] [--cards --base <anchor>] [--reviewer <model>] [--brief <brief>] [--open-cards <plan>[,<plan>…]]
      Evaluates the auftragstreue part of an answer (Issue #2585): JSON { ergebnis ok|kritisch|ausfall,
      befunde } with karte, abweichung, anforderung, datei, kennung; the severity follows the deviation
      (fehlt KRITISCH, unbelegt and ungefragt WICHTIG). --cards creates one [Task] card with
      kit:review-finding per KRITISCH or WICHTIG finding (Issue #2841), books 'Bekannt: #N' with --brief
      and 'Baut: #N' with --open-cards like review-result (Issue #2842, #3013); an unbelegt finding becomes a comment on the open card 'Code-Review: test in <file>'
      that names its card as causer. review-result leaves the auftragstreue part out of account.
      --expect-cards names the cards of the brief: if one of them has neither a finding nor the line
      'Karte #N: keine Abweichung', the result is ausfall (Issue #2759).
  node board.mjs issue-review code-reviewer --authors <model,model>
      Reviewer of the automatic code review (Issue #2538): JSON { reviewer } with the configured one if
      its model family matches no author family, otherwise the first entry of kind command of another
      family; without one { ausfall, grund }.
      Starts an outside reviewer (kind command; --code-review: reviewCommand) without
      a shell: brief via stdin, stdout into --output. The read boundary is the last
      argument — from lesegrenze or reviewLesegrenze, otherwise from the table (codex:
      --sandbox read-only). Needs 'node .claude/kit/board.mjs*' in
      sandbox.excludedCommands. Output { ok, reviewer, lesegrenze, ausgabe, zeichen };
      errors (exit 1) keine-familie and keine-lesegrenze with the missing field in feld (Issue #2602;
      roles then ends with exit 1), lesegrenze-aufgehoben with schalter
      (--full-auto, --dangerously-bypass-approvals-and-sandbox, --sandbox/-s except
      read-only, -c sandbox_mode, --profile/-p), auftrag-fehlt, nicht-im-path, nicht-erlaubt
      (the human has not allowed this call on this computer, see reviewer confirm;
      Issue #3695), ausfall with exit and an excerpt of stderr.
  node board.mjs nightrun report --file <result.json>
      Delivers a result state of the runner to POST /api/kanban/night-runs
      (issueTracker toolbox only); the same run is replaced on every report. If the
      state carries a preparation of the release, the report carries
      releasePreparation; if the board rejects it with HTTP 400, the command reports
      exactly once more without the field and notes the fallback in the answer
      ('rueckfall').
  node board.mjs session report [--transcript <path>] [--complete]
      Reports the usage of the running interactive session to the same route
      (kind/mode INTERACTIVE, Issue #734), split by the waypoints from
      .claude/wegmarken.tsv. Without --transcript the path comes as 'transcript_path'
      from the hook body on stdin. --complete reports the end of the session and
      clears the waypoints; without the flag it reports at most every five minutes.
      Stays silent without error when KIT_AGENT_MODEL is set (the runner
      reports itself) and without a toolbox token.
  node board.mjs hook bash-check
      PreToolUse hook for Bash (Issue #995): reads the hook body of Claude Code on
      stdin and rejects with exit 2 when a pipe, redirection or a further command
      takes the exception away from a command in sandbox.excludedCommands, when a
      leading assignment does (Issue #1881), or when an absolute path under the
      project root names an excepted script (Issue #2436). Patterns from
      .claude/settings.json and .claude/settings.local.json.
  node board.mjs hook agent-check
      PreToolUse hook for Agent and Task (Issue #3832): when KIT_AGENT_MODEL is set,
      rejects with exit 2 a helper agent with run_in_background and every fork, which
      always runs in the background. A helper in the foreground passes.
  node board.mjs hook write-check
      PreToolUse hook for Edit, Write and NotebookEdit (Issue #1740): rejects with
      exit 2 when file_path (or notebook_path) matches an Edit(...)/Write(...) rule
      under permissions.deny in .claude/settings.json or .claude/settings.local.json,
      absolute or relative to the project root, regardless of the permission mode.
  node board.mjs hook session-start
      SessionStart hook (Issue #2316): shows the line from worktree.mjs card-check-state
      --fetch as systemMessage and hands it to the session as additionalContext. If another
      machine is the machine of the project, it first moves the main copy forward to the state
      of the server and shows a line Server: instead of the pacer line (Issue #3810). Silent
      without a call when KIT_AGENT_MODEL or KIT_APP_SESSION is set, silent without a
      line; always exit 0.

  node board.mjs scenarios baseline
      The cut-off for the scenario duty (Issue #1591, Plan #1588 E3): lists every
      card without a status once and prints { ab: <highest number + 1> }, numeric
      also for the padded numbers of the local tracker. Writes nothing; the
      installer enters the value as 'scenariosFrom' when the field is missing.

  node board.mjs names
      The fixed lines of the skills in the project language (Issue #1558, Plan #1548):
      headings, markers, review and incorporation heads. Output: { language, lines:
      { "<German line>": "<line in the project language>" }, contract: { "<key>":
      "<word>" }, delivery: { "<key>": "<word>" }, begriffe: [ "<term>" ] } from the registers
      MARKER and UEBERSCHRIFTEN; a heading is listed with '## ' in front. 'contract' holds the
      fixed words of a contract entry in a plan from the table VERTRAG (Issue #1612). 'delivery'
      holds the values behind the lines about commit, push and release from the table
      MELDUNG_WERTE (Issue #1833). 'begriffe' lists the developer terms a message for the PO
      must not use, in the project language (Issue #2292). Read-only.

  node board.mjs overview
      The big picture of the project for planning (Issue #3001, Plan #2999 E1, E3, E10): whether
      the project brief CLAUDE-project.md and the architecture document CLAUDE-architecture.md
      lie in the project directory. Output: { grobspezifikation, architektur, zeile }, per
      document { datei, vorhanden, abschnitte: { erkannt, fehlend, reihenfolge } | null,
      woerter | null }, the brief also 'ueberGrenze' (true above 800 words, counted like wc -w).
      Only a regular file is read, never a link, and at most 1 MiB (Issue #3019): anything else
      counts as not present and carries 'abgewiesen' (link, keine-datei or nicht-lesbar); a
      longer document carries 'gekuerzt' and counts as above the limit.
      Headings are recognised in German and English. 'zeile' is the one hint line for the
      planning in the project language: both missing, one line naming both with /grill and
      /architecture; one missing, the line for that one; none missing, empty. Read-only, no
      network, no board; always exit 0. Part of Pro (Issue #3914): in Community the output is
      { "ausgabe": "community", "zeile": "" }, and neither document is read.

  node board.mjs operating-model
      How the project works (Issue #3838, Plan #3837 E1 to E6): who starts the work and where the
      AI works, seen from this computer. Output: { anstoss: { art, stufen, vorarbeit, text },
      ort: { art, text }, beimAnbieter, rechner, taktgeberRechner, hinweis, zeile }. anstoss.art
      is von-hand or taktgeber, ort.art is dieser-rechner, anderer-rechner or anbieter. hinweis
      is null, or { art, text } when the pacer is switched on but starts nothing: kein-rechner
      (no pacer.machine) or community. zeile holds both answers in the project language, at the
      provider only the location. Read-only, no board.

  node board.mjs tracker status
      The state of the confirmed task board on this computer (Issue #3447, Plan #3442 E2):
      JSON { zustand, projekt, bestaetigt, zeile }. zustand is bestaetigt, unbestaetigt
      (toolbox.host set, nothing confirmed), abweichend (both set, different origin),
      ohne-adresse (neither) or entfaellt (another issueTracker); projekt is toolbox.host,
      bestaetigt the address in <TBX_CONFIG_DIR | ~/.config/toolbox-cli>/config.json, zeile the
      message for the human, empty when there is nothing to report. Read-only, no network; exit 0.
  node board.mjs tracker confirm
      Asks the human in a terminal whether toolbox.host is their team's board and, on yes, records
      it as the confirmed board (E3, E4, E5): only the field host of config.json changes, file
      0600, folder 0700. Asks only in unbestaetigt and abweichend (with the warning in front), only
      when stdin and stdout are a terminal and neither KIT_AGENT_MODEL nor KIT_APP_SESSION is set;
      default is no. There is no option such as --yes, forwarded input never counts as an answer,
      and KIT_INSTALL_TTY unlocks nothing. Only https:// or http:// on this machine can be
      confirmed; a broken config.json is named, never overwritten. Exit 0 when the board is
      confirmed afterwards or there is nothing to confirm, otherwise exit 1 with the message and
      nothing written. Never sends a key.

  node board.mjs reviewer status
      The review programs of this project and what is allowed on this computer (Issue #3693, Plan
      #3687 E8, E12): JSON { ablage, gekuerzt, pruefprogramme, erlaubt }. Each entry of
      pruefprogramme carries pruefer, quelle, verdraengt, stand (erlaubt, nicht-erlaubt,
      abweichend, im-projekt, ablage-unlesbar), grund, aufruf, bisher and meldung. The full
      wording of a call is shown only in a terminal of the human; otherwise gekuerzt is true and
      keys are blacked out. Read-only, no network, no board; exit 0.
  node board.mjs reviewer confirm [--program <absolute path>]
      Shows the allowed calls, asks the human about each call that is not allowed yet, and finally
      offers to withdraw one. Default is no. A call already allowed from another project only gets
      this project assigned. --program takes a program that a run finds in another place than this
      terminal, and still asks. Only when stdin and stdout are a terminal and none of
      KIT_AGENT_MODEL, KIT_APP_SESSION and CLAUDECODE is set; otherwise nothing is written. Any
      other argument, such as --yes, is rejected. Exit 0 when every review program of the project
      is allowed afterwards, otherwise exit 1.
  node board.mjs reviewer revoke
      Lists the allowed calls and withdraws the one the human picks, under the same conditions.

  node board.mjs notice add --file <json> [--run <id>]
  node board.mjs notice flush [--run <id>]
      The collective notice of a run (Issue #2882, Plan #2858 E2, E3, E4): add enters one
      entry { regel, gegenstand, text, wert?, grenze? } or a list of them into the store of
      the run under .claude/lauf/ (not versioned); the same 'regel | gegenstand' in one run
      stays one entry, the latest value wins. flush writes the new entries into at most one
      [Human] card per run in Backlog, titled 'Notices of the run <run> from <date>' (German
      'Meldungen des Laufs …'), one line '- [ ] Notice: <regel> | <gegenstand> — <text>' per
      entry under '## Task'. An entry whose key stands with an empty box on an open card of
      that title is left out; a card in Done counts as done. No new entry, no card. An entry
      with erledigt: true is written with a ticked box; a new card of only such entries goes to
      Done, and once the card of the run is there, open entries get a new one. The run
      is --run, else KIT_NIGHT_RUN, else every call up to the next flush. Output: add
      { lauf, eintraege, schluessel }, flush { lauf, karte, neu, ausgelassen }.

  node board.mjs doctor [--report]   checks the setup, changes nothing; plain text, exit 0 only when all set (Issue #1777).
      --report also saves a report for support as a file, usually under .claude/doctor/ (Issue #1893).
      doctor and update are pro parts: in Community the pro message like edition gate and exit 3 (Issue #2014).

  node board.mjs update check   compares the copy with the published version; JSON { ok, installiert,
      veroeffentlicht, veraltet, hinweis? }, waits at most 5 s, exit 0 even without network (Issue #1845).

  node board.mjs update run [--edition community|pro]   brings the project to the published version: starts
      its installer without questions; ends without change in the kit repo, with a running runner and without
      config (Issue #1850). It fetches the installed edition, Community below 6.0.0; --edition chooses it
      explicitly. Pro comes with KIT_PRO_TOKEN or through a signed-in gh (Issue #1926).

  node board.mjs update all   updates every project in this computer's project list like update run; removes
      missing folders, skips projects with a running runner, exit 1 if one failed (Issue #1851).

  node board.mjs release state | target | check-return-point [--version <v>]
  node board.mjs release checkout-return-point --commit <sha>
  node board.mjs release record-rollback --to <v> --success true|false [--from <v>] [--duration-ms <n>]
  node board.mjs release record-hotfix --version <v> --fix-commit <sha> [--issue <n>] [--deferred <check>]... [--durations <json>] [--reason <sentence>]
  node board.mjs release pending [--range <range>] | verified --version <v>
  node board.mjs release attach-card --version <v> --issue <n>
      The production state in refs/kit/produktion for hotfix and rollback (Issue #2053, Plan #2038 A5), JSON each.
      state: running version, next hotfix version, open hotfixes, hotfixes without a card, rollbacks since the last
      delivery. target: running version and previous version. check-return-point: return point of the running or the
      named version, exit 0 also without one; halt: whether merge production stops (never with runsInstance: false).
      checkout-return-point: creates an unchanged checkout of the delivered commit (only quelle.commit from
      check-return-point), JSON { verzeichnis, commit, ref }; the rollback commands run there.
      pending: hotfixes without a line Hotfix: in the range (default
      origin/<mainBranch>..HEAD). verified: hotfix rechecked; attach-card: card of a hotfix made without the board
      (E10), --reason its error in one sentence. Pro part: in Community the pro message like edition gate hotfix or rollback and exit 3.

  node board.mjs pro run <effort|effectiveness|findings> -- <arguments>
      Starts the evaluation (pro part, Issue #3913) with inherited stdout and stderr and passes its
      exit code on unchanged. In Community exactly one line about Pro and exit 0, even if the file is
      there. If it is missing in Pro, one line "<evaluation>: not installed" and exit 0. Any other name
      ends with exit 1 and names the allowed ones.

  node board.mjs pro list   JSON: which pro parts lie next to board.mjs; settings and deployment
      appear separately as not installable (installiert: false).

  node board.mjs config strictness   JSON { strenge, vorgaben, abweichungen, zeile }: the strictness of the
      project (leicht | normal | streng), the effective switches from strengeVorgaben (pushUmfang, mutation,
      guete, sicherheit, codeReview, pruefer, auslieferungNachholen), where the project deviates from them, and the
      display line in the project language, such as 'Strictness: Light' (Issue #2110, Plan #2102 A12, A16).
      Read-only; skills and the session start read it instead of interpreting the strictness themselves.

  node board.mjs edition show   JSON { ausgabe, version, uebergangen, zeile }: the edition of the installation
      (community | pro), the version of the kit (Issue #2014) and, in Community only, the pro
      settings passed over, with their English names; 'zeile' is the line naming them, null
      without any (Issue #1867, Plan #1866 E4).

  node board.mjs edition gate <function>
      The gate of the scripts in front of a pro function: in Community the pro message on stdout
      and exit 3, in Pro silent with exit 0. Any other function ends with exit 1. Functions: app,
      doctor, update, parallel, check-slots, build-verdict, hotfix, rollback, pacer,
      code-review-auto, hosting, audit, intake, runner (unattended runs, also in front of
      issue start-request and issue run-state), effort, effectiveness, findings, grill and
      architecture (Issue #3910).

  node board.mjs pacer install|uninstall|status
      The pacer at a fixed interval (Issue #2443, Plan #2427 A8, A9): install enters it in the
      operating system's schedule (macOS LaunchAgent, Linux and WSL2 crontab line with a marker),
      with absolute node and project folder at the interval pacer.intervalMinutes; uninstall
      removes it; status names the paths, reports a missing one and shows the last pass from
      .claude/taktgeber.log. JSON. Pro part pacer: in Community the pro message like edition gate
      pacer and exit 3. On the machine from pacer.machine install also enters the publish run,
      uninstall removes it as well (Issue #2711). install tries once to write the server state
      to refs/kit/server/<machine>/status and reports success or the reason (serverstand); status
      shows the state written last (Issue #3802).

  node board.mjs pacer server
      Fetches the state of the server from pacer.machine from origin on your own machine and
      shows it (Issue #3802, Plan #3796 E13): JSON { ok, rechner, stand, stumm, zeilen }; without
      a state the line "The server reports no state.", without pacer.machine exit 1. Gate like pacer.

  node board.mjs pacer access
      Does the pacer lack an access of its own to the task board (Issue #3598, Plan #3581 E15)? JSON
      { fehlt, grund, karte } from the open entry of the collective notice, the same on every
      computer; grund is the sentence for the human. Read only; with a board other than the kit's
      none is ever missing. Gate like pacer.

  node board.mjs publish-run install|uninstall
      The publish run in the schedule (Issue #2711, Plan #2642 E9, E10): every 10 minutes
      publish-run.sh, in the kit repo node .claude/kit/night.mjs --publish-run --resume, with
      absolute node and the PATH of this call; uninstall removes it. JSON. Gate like pacer.

  node board.mjs publish-order status
      The state of the open publish request (Issue #3315, Plan #3293 E3, E5): JSON { offen, runId,
      bestaetigungNoetig, stand (wartet | gestartet | verfallen | keiner), grund, expiresAt, eintrag,
      approversUrl } from the request branch, the memo file and the entry on the board. Read only.
      Gate like pacer.

  node board.mjs intake prepare --findings <json> --list <file> [--output <file>]
      Prepares a findings list (Issue #3631, Plan #3395 E3 to E8): JSON { fundliste, stapel,
      nichtBelegt, vorhanden, geplant, karten }. Each finding has nummer, titel, stelle (datei, von,
      bis), beleg, schwere, aufgabe, kriterium, art (aufgabe | idee), sicherheit. Creates
      nothing; if the list already has its intake card, the status on that card is brought up to date.
      With --output the JSON goes to that file and stdout gets { ausgabe, stapel } with the counts (Issue #3637).

  node board.mjs intake overview --plan <json> [--matches <json>] [--strike <rows>]
      The overview before the yes, as text (Issue #3632, Plan #3395 E3, E4, E9, E14): --plan is the
      output of prepare, --matches a list of nummer, karte, urteil (derselbe Mangel | unsicher |
      nein), --strike the row numbers separated by commas. Without the board; a task that violates
      the form ends with exit 1.

  node board.mjs intake create --plan <json> [--matches <json>] [--strike <rows>] --author-model <value>
      Creates the cards after the yes (Issue #3635, Plan #3395 E2, E8, E9, E17): the intake card, the
      tasks by severity, then the ideas, one by one with a pause. Answers with the closing message as
      text; if a part is missing, exit 1 with what was created and what is missing, and the same list
      from prepare on creates the rest. All three only with a human: with KIT_AGENT_MODEL set exit 1. Pro part intake: in Community the pro message like edition gate
      intake and exit 3.

  node board.mjs consolidate prepare --output <file>
      Prepares the clean-up of the backlog (Issue #3741, Plan #3737 E1, E5, E6, E8, E9, E13, E20): reads
      the [Task] cards in Backlog, measures at the freshly fetched origin/<mainBranch> and writes
      { stand, aufgaben, abdeckung, gruppen, zusammengefuehrt } to the file, each task with its
      protection and reason, the allowed ways and the measurements; stdout gets counts only. Moves nothing,
      unless an earlier clean-up stopped early: it completes that one first (Issue #3744), counts it as
      nachgeholt, and the report of apply names it separately. If the state or the board cannot be read
      or a clean-up is already running, exit 1 without a file. Available in Community and unattended.
  node board.mjs consolidate prepare --human --output <file>
      The same for the cards for a human (Issue #3887, Plan #3884 A2, A3, A5, A9, A11): reads the open
      [Human] cards in Backlog, Ready and In progress and writes { karten, ausgelassen, unlesbar } to
      the file, each open entry with key, class, version, comments, state, locks with reason and the
      allowed ways entschieden | aufgabe | frage | handgriff; stdout gets counts only. An entry
      that already led to a task names it in aufgabe and aufgabeStand. It writes only two things to the
      board (Issue #3890, A7 to A9): it completes a clean-up that stopped early, which the report of
      apply names separately, and on a card the human brought back it clears once the checkboxes the AI
      had ticked and notes "Decision open again" on the task that came out of it. If the board cannot
      be read or a clean-up is already running, exit 1 without a file. read does not know --human: exit 1.
  node board.mjs consolidate read --plan <json> --task <number>
      Reads the files of one card at the state of the plan for the verdict (Issue #3762): JSON { stand,
      nummer, dateien: [{ datei, inhalt, verlauf: [{ commit, datum, betreff }] } | { datei, grund }] }.
      The card is a task of the plan or a covering card from abdeckung; commit and paths come from plan
      and card, never from the command line, and git runs without a shell. Any other number: exit 1.
  node board.mjs consolidate apply --plan <json> --verdicts <json>
      Cleans up (Issue #3742, #3743, Plan #3737 E2 to E13, E16, E19, E20): --plan is the
      output of prepare, --verdicts { aufgaben: [{ nummer, grund, heutige: [{ datei, passage }],
      durch, sicherheitsfolge }], gruppen }, grund one of schon behoben | Gegenstand entfallen |
      anderswo abgedeckt | unter der Schwelle | bleibt, sicherheitsfolge nein | ja | unsicher. Checks
      every verdict itself, comments and moves only what is proven to Done; answers with the report
      as text. State, steps and report are in .claude/konsolidierung.json. Exit 1 if one is already
      running or it stops early. gruppen: [{ ursache, behebung, aufgaben: [{ nummer, sicherheitsfolge,
      stellen: [{ datei, passage }] }] }] merges tasks of the same cause into a new one in Backlog or
      extends the one already lying there.
  node board.mjs consolidate apply --human --plan <json> --verdicts <json>
      The same for the cards for a human (Issue #3888, #3889, Plan #3884 A2, A4 to A8): --plan is the output of
      prepare --human, --verdicts { urteile: [{ karte, eintrag, weg, satz, grund, rueckweg, beruehrt,
      durch, entwurf, vorlage, ausserhalb }] }, eintrag the key, or null on a single card, weg one of entschieden | aufgabe |
      frage | handgriff, beruehrt with sicherheit, datenverlust, geld, vertraege, bestelltes and erleben,
      each nein | ja | unsicher, durch the task behind a finding, ausserhalb nein | ja | unsicher only on
      a single card, entwurf { titel, aufgabe, akzeptanzkriterium, umfang, stufe } only with the way
      aufgabe: it becomes exactly one task per entry in Backlog, not released; the entry is ticked with
      a reference to it, at an exceeded limit it stays open with the human. vorlage (Issue #3892,
      A10, A11, E9) is required with frage, handgriff and with aufgabe at a limit, otherwise it is the
      question in case the decision does not hold: { frage, moeglichkeiten: [{ name, folge, wirkung
      schliessen | aufgabe, entwurf }], empfehlung { nummer, grund } or keineEmpfehlung, einzelheiten } or
      { anlass, schritte, eingabe, einzelheiten }. It becomes one comment ## Question per entry on the
      card; without the Pro part hosting the question is only in the report. A developer term or an
      option without a consequence is rejected. Checks against the locks of now, writes comment and tick per decision and moves a
      card without an open entry to Done; everything else stays open with the human. Answers with the
      report as text; steps and report are in .claude/konsolidierung-mensch.json. Exit 1 if it stops early.
      If the plan carries antwort { kennungen, text } for an entry, the human answered in their own words
      (Issue #3893): entschieden and aufgabe are then allowed everywhere, need only satz (aufgabe also
      entwurf) and settle the entry as the human's answer.
  node board.mjs consolidate answers
      Processes the answers to the questions on the cards for a human without AI (Issue #3893, Plan #3884
      A12, A13, E2, E5); prepare --human does so at its start too. Per chosen option: create the task if
      the question provides one (not released, never a second one), comment ## Answer being processed,
      tick, and a card without an open entry moves to Done. If a step fails, the entry stays open, the
      comment names the reason and the next call catches up. If the human settled the matter on the
      board, the open question becomes ## Settled question. Answers in own words wait for the next
      clean-up. An answer whose authority the board does not prove does not count; ## Note on the answer says so
      once per question (Issue #4032).
      JSON { eingearbeitet, aufgaben, gescheitert, eigeneWorte, erledigteFragen, ohneNachweis }; without the
      Pro part hosting and on boards that do not mark the origin (GitHub, GitLab, local) nothing happens
      and hinweis says so. Exit 1 if the board cannot be read or a clean-up is already running.

  node board.mjs app projects [--root <path>] [--settings <path>]
      JSON for the project picker of the desktop app: with --root the folder and its direct
      subfolders that carry a config, as in the settings UI; without it this computer's project
      list with the parent folders of its projects (Issue #1898, Plan #1895 E3). --settings names
      the settings.mjs for the search when none lies next to the kit (Issue #1994).

  node board.mjs app session-args
      JSON array: the permission arguments of the app's conversation sessions, the same as the
      runner's sessions (Plan #1895 E2).

  node board.mjs app inbox
      JSON for the app's inbox (Plan #1895 E4): 'wartet' lists cards with the clarify label,
      requirements with an open question, packages in Backlog whose plan carries Plan-Review:,
      and the commits ahead of push main (origin/<main>..<main>) and merge production
      (<production>..<main>); 'fachplaene' and 'ideen' list the open requirements and ideas
      with their state. Label names follow the project language (Issue #1899); 'labels.pruefen'
      and 'triggers' give the check label and the push and merge phrases (Issue #1911); the
      backup phrase is not part of it, it stands in the config as triggers.backup (default
      'push sicherung', 'push backup' in an English project) and runs code backup (Issue #2468);
      'kartenAdresse' is the address of a card on the board with the placeholder {nummer},
      otherwise null (Issue #2031); 'prioritaeten' maps every card number, also in Done, to its
      priority { name, stufe } after app.priorities (Issue #2073); 'beimAnbieter' is true with
      hosting.mode provider (Issue #4084), 'form' says the same as provider or local (Issue #3980).
      Each card in nacharbeiten.karten carries 'folge', the sentence on what can go wrong, otherwise null; 'vollstaendig'
      is true only if everything could be read, otherwise 'nichtGeladen' names each part { teil, id?, kacheln } (Issue #4199).

  node board.mjs app cards
      JSON with every card of the project that is not archived, for the app's search:
      { karten: [{ id, titel, art, stand }] } by number. titel is the raw title, art is
      idee|anforderung|plan|stapel|mensch|aufgabe|vorhaben, stand is the column, null for an epic
      and for a card without a column. Reads only; a failed read and hosting.mode provider end
      with exit 1 and without a list (Issue #4084).

  node board.mjs app card <id>
      JSON with one card and its comments, for the card page of the app: { id, titel, art, stand,
      text, kommentierbar, kommentare: [{ kennung, verfasser, zeit, vomKit, zaehlt, offen, technik }],
      herkunftBekannt }. offen is the part in everyday language, technik the rest, null when empty;
      only a comment proven to be from the kit is split, any other is offen unchanged. zaehlt says
      whether an authorised person wrote it, herkunftBekannt whether the board marks what the kit
      wrote, kommentierbar whether the app can comment there. An archived or unknown card gives
      { ok: false, grund: "nicht-gefunden", id, meldung }; a failed read and hosting.mode provider
      end with exit 1 and without output. Reads only (Issue #4086).

  node board.mjs app attachments [<id>]
      JSON with the frame for attachments of an idea, without <id> of a new one: { ok, ort, grund,
      arten, maxBytes, maxAnzahl, nachgebbar, wegGesperrt, anhaenge: [{ ort, kennung, name,
      lesestand, grund }] }. wegGesperrt is true while an announced attachment is unread (Issue #4180).
      ort is tafel (the board takes them), ablage (the folder of the idea on this machine) or keine
      with grund anbieter, kein-rechner or anderer-rechner; nachgebbar is false once the way is
      chosen; lesestand is gelesen, nicht-gelesen with grund, or ungelesen. An unknown card or one
      that is no idea gives { ok: false, id, grund, meldung }; a failed read ends with exit 1.
      Reads only (Issue #4140).

  node board.mjs app attach <id> --file <path>
      Puts the file into .claude/ideas/<id>/ on this machine and enters it as unread in
      .lesestand.json there. Checks the frame, kind, first bytes, size and number itself; only with
      ort ablage and before the way is chosen. Never overwrites: a name that exists on the card or in
      the folder, ignoring case, gets the suffix (2). JSON: { ok: true, id, name }, otherwise
      { ok: false, id, grund, meldung }; an unreadable file ends with exit 1 (Issue #4140).

  node board.mjs app run-status
      JSON for the app's run view (Plan #1895 E11): 'laeuft' says whether a runner is alive,
      'laeufe' lists the last five runs from journal and pulse under .claude/lauf/, newest first,
      each as { lauf, art, lebt, karten: [{ id, titel, stufe, ausgang }], beginn, ende,
      protokoll, kostenUsd, angehalten }; a run without a live pulse is not alive. 'kostenUsd' is the
      usage from the run's result file, 'angehalten' marks a run that is no longer alive and stopped at
      its cost budget or with an aborted card (Issue #1957). 'board' lists the cards carrying a
      run state label (run:*) with their state (Issue #1900). 'pruefprogramme' lists the review
      programs not allowed on this computer, each as { pruefer, stand, aufruf, bisher, grund, meldung }
      without secrets, 'bisher' only for the state abweichend, 'grund' and 'meldung' only for
      im-projekt (Issue #3733); the field is missing when nothing is open
      and with hosting.mode provider (Issue #3694).

  node board.mjs app outgoing --to <main|production>
      JSON for the step before push main and merge production (Plan #1895 A8): the commits that go
      out (origin/<main>..<main> or <production>..<main>), newest first, each with the packages
      from its lines Issue #N, the packages with their commits, and 'ci', the check state of the
      build service from code ci-status (before the push of origin/<main>, before the merge of
      the head of <main>). Every red step in ci.jobs carries 'aufgaben' (the packages with a commit
      in the checked state) and 'naechsterSchritt': ki while a live run works on one of them, else
      mensch (Issue #1944). Any other target ends with exit 1 (Issue #1902).

  node board.mjs app settings-commit
      Commits exactly .claude/workflow.config.json with the message "Einstellungen übernommen
      (App)" on the current branch, without pushing; other changes and the personal layer
      .claude/workflow.config.local.json stay untouched. Without a change no commit, and the
      JSON says there is nothing to commit (Plan #1895 E9).

  node board.mjs app card-check-state [--fetch]
      JSON from worktree.mjs card-check-state, the state of the card check for the app
      (Issue #2315); --fetch fetches origin first. Fixed fields under angaben: checks that run
      again with reason, kept checks with their run, expected duration, setup errors, repeat
      (Issue #3069).

  node board.mjs app decide <id> --question <n> --choice <n> | --text-file <path> [--kind requirement]
      Writes a human's decision on one open question to the card of the halt, as the comment
      "## Halt entschieden: Frage <n>" with author and date, and lifts the halt after the last
      open question; --kind requirement leaves it standing. A second call changes nothing.
      JSON: geschrieben, entscheidung, urheber, offen, aufgehoben, and aufhebenGesperrt if the
      board refuses (Issue #2340). Rejected while KIT_AGENT_MODEL is set.

  node board.mjs app continue <id> [--clear-halt] [--set-chain]
      "Continue run" in the app: --clear-halt lifts the halt by removing the label of the open
      question, --set-chain then sets kit:night; nothing else changes. At least one option is
      required. JSON: haltAufgehoben, ketteGesetzt (Issue #2345). Rejected while KIT_AGENT_MODEL
      is set.

  node board.mjs app answer <id> --file <json>
      Computes the human's answer to the shown question as one comment "## Answer" with a
      json kit-antwort block (vorlage, ja, antworten, weg; never commit) and returns it under
      schreiben without writing; the app writes it with the human's access. Input: vorlage, ja,
      antworten with nr, fragetext and one of wahl, text, zurueckgestellt; for the way of an idea
      weg alone. On an idea never ja: true; the way only as its own answer once it is
      selectable; with an unread attachment grund "anhang-ungelesen" and meldung (Issue #4142). An outdated question writes nothing: ok: false, grund "ueberholt" with the new
      points and geaendert, without an open question lage (Issue #3516). On a card for a human the
      question of the entry that vorlage belongs to counts, or that of the field eintrag
      (Issue #3899). Rejected while KIT_AGENT_MODEL is set.

  node board.mjs app done <id> [--entry <key>]
      Reports a manual step on a card for a human as done. On a collective report --entry names the
      entry: its box is ticked, and after the last open entry the card moves to Done; on a single
      card just the move. Returns the steps under schreiben without writing; if it is not possible,
      ok: false with grund and meldung and an empty list (Issue #3899). Rejected while
      KIT_AGENT_MODEL is set, like support and reopen.

  node board.mjs app support <id> [--entry <key>]
      Returns the comment "## Passed on to support" under schreiben and the finished, redacted text
      to copy under text. The item stays open and can still be answered (Issue #3899).

  node board.mjs app reopen <id> [--entry <key>]
      Takes back a decision of the AI: from Done the move to Backlog, on a collective report the
      emptied box, and once the comment "Decision open again" on the task that came from it, named
      in aufgabe (Issue #3899).

  node board.mjs app talk <id> --text-file <path>
      Computes the human's message as one comment "## Conversation", blank line, text, without
      the line "From: AI", and returns it under schreiben without writing (Issue #3516).

  node board.mjs app mark <id> --goal plan|implementation
      Marks an item from the app: removes the other goal, sets goal:plan or goal:implementation
      and then the chain label from night.chain.label. A card carrying goal:packages or
      goal:push-prepared is refused unchanged; a label missing on the board is not created.
      JSON: ok, gesetzt, abgenommen, and grund with ok: false (Issue #2452). Rejected while
      KIT_AGENT_MODEL is set.

  node board.mjs app start-target --kind ready|list|chain
      Where a start of the app begins, read-only. JSON: server, the machine of the project
      (pacer.projectMachine) if it is another one, else null and the board is not read;
      karten, the cards that get one issue start-request each, in board order; hier, the runs
      that end before the implementation and stay on this machine (Issue #3807).

  node board.mjs app local-copy
      Moves the main copy on your own machine forward to the state of the server, fast-forward
      only. JSON: server (null if no other machine is the machine of the project), vorgezogen,
      art (what stood in the way), eigeneCommits (commits the server does not have yet) and
      technik. Does nothing while KIT_AGENT_MODEL is set (Issue #3810).

  node board.mjs app server-status
      Fetches the state of the server, read-only. JSON: server (null if no other machine is the
      machine of the project), erreicht (false: the repository was not reachable, stand is the
      last fetched copy), stand and stumm, true if the state is older than twice
      pacer.intervalMinutes plus 10 minutes (Issue #3811).

  node board.mjs app unmark <id>
      Takes marking back: removes the chain label and the goal while the card is marked, carries
      no run-state label and no task has been created; otherwise ok: false with grund. JSON: ok,
      abgenommen (Issue #2452). Rejected while KIT_AGENT_MODEL is set.

  node board.mjs app defer <id>
      Defers an idea with kit:deferred, also with open questions; questions and lane stay. A card
      that is no idea or a label missing on the board gives ok: false with grund and changes
      nothing. JSON: ok, schreiben (Issue #4198). Rejected while KIT_AGENT_MODEL is set.

  node board.mjs app resume <id>
      Resumes a deferred idea by removing kit:deferred; otherwise ok: false with grund. JSON: ok,
      schreiben (Issue #4198). Rejected while KIT_AGENT_MODEL is set.

  node board.mjs app version
      JSON with the published app version from the asset app.json of the latest release of
      PRO_REPO (Plan #1918 E16): { ok: true, version, url } with the package of the running
      platform, otherwise { ok: false, grund }; without access or without the asset app.json
      grund "nicht-pruefbar" with a meldung (Issue #1903, #1928); karten: 1 tells the app that this
      kit knows app cards and app card (Issue #4086), anhaenge: 1 the same for app attachments and
      app attach (Issue #4140).

  node board.mjs app brand
      JSON with the customer brand from app.brand: name, logo as a data URL (at most 512 KB;
      otherwise null with a hint), akzent and akzentDunkel, the sentences veroeffentlichen
      { team, betrieb } from app.publish, leitstand from app.controlCenterUrl and hinweise
      (Issue #1941).

  node board.mjs app team
      JSON with the frame per start, rahmen: durchlauf (night.chain.implementationMin, costs
      per chain target), umsetzung (night.implementationNightMin, night.implementationCostUsd)
      and gleichErledigen (app.quickFix), each with zeitMin and kostenUsd; pruefer from
      issueReview.reviewers and pruefungen from buildChecks (Issue #1941); prioritaeten is the
      effective list from app.priorities, otherwise the default (Issue #2073).
      The app axis is the pro part app. Without it every app command prints the pro message
      like edition gate app and ends with exit 3.

  node board.mjs --version

Valid status values: backlog | ready | in_progress | in_review | done

Configuration: .claude/workflow.config.json (issueTracker, codeHost)
For the context axis additionally: ~/.claude/kontext.config.json and
.claude/kontext.config.json (merged, local fields win).
For GitHub board integration: set github.projectNumber in the config. If it is
missing and the owner has exactly one GitHub Project, its number is used.
`;

// Die Texttabelle liegt im Teil texte/ (Issue #1524) und laedt mit den uebrigen Teilen weiter
// unten. Die Hilfe steht nicht darin: Sie antwortet, bevor ein Teil geladen ist.

// Auskunft vor den Teilen (Plan #1199, E2): --version und --help antworten, bevor ein Teil
// geladen ist. Nur so beantwortet board.mjs sie auch als einzeln kopierte Datei, ohne
// kit/board/ daneben (Issue #170) — und genau dort fragt man danach.
const runAsCli = alsCliGestartet();
if (runAsCli) auskunftOhneTeile(process.argv.slice(2));

// Die Teile, mit literalem dynamischem Import und nie als `export { … } from`: Das liesse den
// Teil vor der ersten Codezeile laden. Was bisher exportiert war, bleibt unter demselben
// Namen exportiert.
export const { VALID_STATUSES, COLUMN_DEFAULTS, columnLabels, isStateColumn, exec, execJSON,
  gitRemoteUrl, normalizeRepoName, RUECKMELDUNG, BoardError, fail, out, sleep,
  mergeWorkflowConfig, configWurzel, readWorkflowConfig, loadConfig, labelNamesFrom,
  labelMapFrom, withLabels, normalizeComments, createdFrom, labelToStatus, findeImPath,
  umgebungsWert } = await import("./board/grundlagen.mjs");
export const { TOOLBOX_UEBERLAST_TYPE, TOOLBOX_BUDGET_NACHT_MS, toolboxBudgetMs, toolboxVersuchMs,
  proxyNeustartNoetig, proxyGesetzt, PROXY_HINWEIS, netzfehlerArt, darfWiederholen, rueckmeldungFuer,
  wartezeitMs, VERLAUF_GLEICHZEITIG, hoechstensGleichzeitig, wiederholKommando } = await import("./board/wiederholung.mjs");
export const { nurAutorZeileTrifft, resolveToolboxToken, interpretToolboxCreateResponse, agentModelHeader,
  nightRunHeader, ToolboxIssueTracker, resolveTracker } = await import("./board/adapter.mjs");
// Dispatch braucht dazu die Auswahl des Code-Hosts; der Einstieg exportierte sie nie und tut es
// weiter nicht.
const { resolveCodeHost } = await import("./board/adapter.mjs");
export const { mergeKontextConfig, resolveKontextPaths, pickNoteFile, pickLatestLog, AUTOR_MODELL_ZEILE,
  autorModellSicherstellen, FACHLICH_PRAEFIX, PLAN_PRAEFIX, IDEE_PRAEFIX, MENSCH_PRAEFIX, istFachlich, istPlan,
  istIdee, istMensch, istStapel, FENCE_ZEILE, fenceLauf, kontextGrenzen, leseTextQuelle, kitStandZeileFuer,
  STAND_LABEL_VORGABEN, AUFTRAG_BACKLOG_TEXTE, abhaengigkeitenLesen, abhaengigkeitenMitHerkunft,
  abhaengigkeitsHinweise, ABSCHNITT_ZEILE } = await import("./board/dokumente.mjs");
// Die Handler der issue-Befehle, die Kontext-Achse und die Abschnittszerlegung braucht der
// Einstieg fuer Dispatch und Formpruefung; exportiert waren sie nie und bleiben es nicht.
const { KONTEXT_DEFAULTS, loadKontextConfig, kontextRepoName, heute, issueCreate,
  issueGet, issueList, issueEpics, issueActivity, issueMove, issueLabel,
  issueComment, issueMelden, issueStand, issueAuftrag, issueStartauftrag, issueUrsprung, issueUpdate, checkFormWege,
  titelMitArt } = await import("./board/dokumente.mjs");
// Die Pakete eines Plans fuer `issue pinned-coverage` (Issue #2985); exportiert waren sie nie.
const { auftragAlleKarten, herkunftNummern } = await import("./board/dokumente.mjs");
export const { GESCHUETZTE_PFADE, KOPIE_PFADE, geschuetztePfade, schreibSperrenPfade, trifftGeschuetzt, pfadTokens, tokenFormen,
  geschuetzteTreffer, GESCHUETZT_ANKER, GESCHUETZT_LABEL, GESCHUETZT_LABEL_GESETZT, GESCHUETZT_LABEL_NICHT_GESETZT,
  GESCHUETZT_ABGEWIESEN, abgewieseneTreffer, geschuetztKommentar, geschuetztFreigabe } = await import("./board/geschuetzt.mjs");
// Erkennt ein Label unter jedem seiner Namen (Issue #1424); exportiert war es nie.
const { traegtLabel, p15Pflicht } = await import("./board/geschuetzt.mjs");
export const { TEST_ABLAGEN_VORGABE, testAblagen, ablageAlsAusdruck, nennungsVerzeichnis, genannteDateien,
  pruefeTestNennung, pruefeForm } = await import("./board/testhinweise.mjs");
// Den Bestand fuer `issue check-form` braucht nur der Einstieg; exportiert war er nie.
const { versionierteDateien } = await import("./board/testhinweise.mjs");
// Ob eine Karte die Szenarien-Pflicht traegt, braucht nur `issue check-form` (Issue #1590).
const { szenarienLesen, szenarienPflicht, stichtagHinweis } = await import("./board/szenarien.mjs");
export const { pickReviewers, kommandoVerfuegbar, stufeAusTitel } = await import("./board/issue-review.mjs");
// Den Befehlsverteiler der Achse braucht nur Dispatch; exportiert war er nie.
const { dispatchIssueReview } = await import("./board/issue-review.mjs");
export const { nachtlaufAbbruchGrund, nachtlaufMeldung, sitzungProtokoll, wegmarkenAbschnitte,
  sitzungMeldung } = await import("./board/melder.mjs");
// Die Befehlsverteiler der beiden Melder braucht nur Dispatch; exportiert waren sie nie.
const { dispatchNightrun, dispatchSitzung } = await import("./board/melder.mjs");
export const { pruefeBashZeile, pruefeHintergrund, pruefeHelfer, hookSchreibenPruefen } = await import("./board/hook.mjs");
// Den Befehlsverteiler des Hooks braucht nur Dispatch; exportiert war er nie.
const { dispatchHook } = await import("./board/hook.mjs");
export const { SCHUTZ_AUSGESETZT, NACHPRUEFEN_KOMMANDO, NACHT_GESPERRT, rulesetSoll, schutzZustand, anleitung,
  notfallGate, nachtSperre, probe, einrichten, nachpruefen } = await import("./board/schutz.mjs");
// Das Warten auf den Build-Dienst braucht nur `code ci-wait` (Issue #2132); exportiert war es nie.
const { warteAufLauf } = await import("./board/schutz.mjs");
// Den Namen eines Rulesets braucht nur `code schutz aussetzen|wiederherstellen`; exportiert war er nie.
const { rulesetName } = await import("./board/adapter.mjs");
// `issue hold` und das Feld `wartet` von `issue check-form` (Issue #1662); exportiert war es nie.
const { issueHold, ereignisGrund } = await import("./board/ereignis.mjs");
// `issue vorgeschichte` (Issue #1539); exportiert war es nie.
const { issueSuche, issueVorgeschichte } = await import("./board/vorgeschichte.mjs");
// `code contract-repo` (Issue #1615); exportiert war es nie.
const { vertragsRepoHolen } = await import("./board/vertraege.mjs");
// Englisch benannte Config auf die deutschen Namen (Issue #1436, Plan #1420 E10).
const { normalisiereConfig } = await import("./board/config-namen.mjs");
// Die Meldung zu einem frueheren deutschen Namen (Issue #1557, Plan #1548).
const { altnameHinweis, EINGABEWERTE, text, projektSprache, festeZeilen, vertragWoerter, meldungWoerter, markerName, prozessSprache, erkennePraefix } = await import("./board/namen.mjs");
const { haltFormFehler, haltMeldungBauen } = await import("./board/meldung.mjs");
// Die Texte des Einstiegs an den Menschen (Issue #1524: im Teil texte/).
export const { TEXTE } = await import("./texte/board.mjs");
// Die Entwicklerbegriffe je Projektsprache (Issue #2292, Plan #2238 E1).
const { BEGRIFFE } = await import("./texte/entwicklerbegriffe.mjs");

/** Ein Text des Einstiegs in der Projektsprache (Issue #1477, E13). */
const t = (schluessel, werte) => text(TEXTE, schluessel, werte);
/** Die Achsen von board.mjs, englisch wie jeder Name, den das Kommando annimmt (Issue #1557). */
const ACHSEN = ["issue", "code", "context", "issue-review", "nightrun", "session", "hook", "scenarios", "names", "overview", "operating-model", "notice", "doctor", "update", "release", "pro", "edition", "app", "config", "pacer", "publish-run", "publish-order", "tracker", "reviewer", "intake", "consolidate"];
/**
 * Bricht mit einer Meldung ab wie `fail` aus den Grundlagen, das Praefix in der Projektsprache.
 * `fail` selbst stellen die Grundlagen um (Issue #1483).
 */
function abbruch(meldung) {
  process.stderr.write(`${t("fehler")}: ${meldung}\n`);
  process.exit(1);
}
/** Weist einen unbekannten Befehl einer Achse ab, nach der Hilfe. */
function unbekannterBefehl(achse, befehl) {
  process.stdout.write(HELP);
  abbruch(t("unbekannterBefehl", { achse, befehl }));
}

// --- Argument-Parser ---

function parseArgs(argv) {
  const result = { _: [] };
  // Alle Werte einer mehrfach genannten Option (`--path a --path b`); `result[key]` traegt
  // weiter den letzten. Nicht aufzaehlbar, damit es kein Optionsname werden kann.
  const werte = {};
  Object.defineProperty(result, "werte", { value: werte, enumerable: false });
  let i = 0;
  while (i < argv.length) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith("--")) {
        result[key] = next;
        werte[key] = [...(werte[key] ?? []), next];
        i += 1;  // der Wert gehoert zur Option
      } else {
        result[key] = true;
      }
    } else {
      result._.push(a);
    }
    i += 1;
  }
  return result;
}

// ============================================================
// Dispatch
// ============================================================

// Ein Handler je issue-Subbefehl: haelt die Argument-Validierung flach (auf Funktionsebene
// statt tief in verschachtelten switch-cases) und damit die kognitive Komplexitaet niedrig.

/** Weist einen Aufruf ab — mit JSON auf stdout, damit ein Aufrufer die Abweisung lesen kann. */
function checkFormAbweisen(meldung) {
  out({ ok: false, stufe: null, verstoesse: [], fehler: meldung });
  process.stderr.write(`${t("fehler")}: ${meldung}\n`);
  process.exit(1);
}

/** Der Datei-Weg: Body aus --body-file, Titel aus --title. */
function checkFormAusDatei(datei, titel) {
  if (datei === true || datei === "") checkFormAbweisen(t("checkFormOhnePfad", { wege: checkFormWege() }));
  if (typeof titel !== "string" || titel.trim() === "") {
    checkFormAbweisen(t("checkFormOhneTitel", { wege: checkFormWege() }));
  }
  try {
    return { body: readFileSync(datei, "utf-8"), title: titel };
  } catch (e) {
    return checkFormAbweisen(t("checkFormUnlesbar", { datei, grund: e.code || e.message, wege: checkFormWege() }));
  }
}

/** Der Board-Weg: Body und Titel der Karte; eine unbekannte Nummer weist den Aufruf ab. */
async function checkFormVomBoard(tracker, id) {
  try {
    const issue = await tracker.getIssue(String(id));
    return { body: issue.body || "", title: issue.title || "", created: issue.created };
  } catch (e) {
    if (e instanceof BoardError && /HTTP 404|nicht gefunden|not found/i.test(e.message)) return checkFormAbweisen(e.message);
    throw e;
  }
}

/** I10 gilt beim Schnitt, also nur fuer eine Datei, und nie fuer `[Task]` und `[Human]` (Plan #2386, E12, E13). */
const umfangPflicht = (hatDatei, title) => hatDatei && !["task", "mensch"].includes(erkennePraefix(title));

async function issueCheckForm(tracker, config, args) {
  const id = args._[0];
  const hatDatei = args["body-file"] !== undefined;
  if (id !== undefined && hatDatei) checkFormAbweisen(t("checkFormBeides", { wege: checkFormWege() }));
  if (id === undefined && !hatDatei) checkFormAbweisen(t("checkFormNichts", { wege: checkFormWege() }));

  const eingabe = hatDatei ? checkFormAusDatei(args["body-file"], args.title) : await checkFormVomBoard(tracker, id);
  const body = eingabe.body;
  // --art waehlt die Stufe ueber den Titel, wie `issue create` ihn anlegt (Issue #1427, E6).
  const { titel: title, fehler } = titelMitArt(eingabe.title, args.art);
  if (fehler) checkFormAbweisen(t("checkFormArt", { fehler, wege: checkFormWege() }));
  const dateien = stufeAusTitel(title) === "plan" ? versionierteDateien() : [];
  // F12: eine Datei ist ein neuer Fachplan, eine Karte erst ab dem Stichtag (Issue #1590, A4, A6).
  // Die Pflicht hat drei Werte; an pruefeForm gehen zwei Booleans (Issue #1606).
  const pflicht = hatDatei ? true : szenarienPflicht(id, config);
  // P15: eine Datei immer, eine Karte ab dem Stichtag ihres Anlagedatums (Issue #2985, Plan #2669 A4).
  const festgeschrieben = p15Pflicht({ datei: hatDatei, angelegt: eingabe.created });
  // Der Hinweis auf einen fehlenden Block zum Gesamtbild gehoert zum Pro-Teil `foundations` (Issue #3914).
  const { proLaden } = await import("./board/pro.mjs");
  const gesamtbild = (await proLaden("foundations"))?.gesamtbild ?? null;
  const ergebnis = pruefeForm(body, title, config, dateien, configWurzel(),
    { szenarien: pflicht === true, stichtagHinweis: pflicht === "ohne-stichtag", umfang: umfangPflicht(hatDatei, title), festgeschrieben, gesamtbild });
  // E9 (Issue #1662): das Warten als Feld neben ok, ohne Verstoss und ohne Einfluss auf den Exit.
  if (ergebnis.stufe === "fachlich") {
    const wartet = ereignisGrund(body);
    if (wartet !== null) ergebnis.wartet = wartet;
  }
  if (ergebnis.stufe === "issue") {
    // Angehaengt, nicht ersetzt: pruefeForm kann schon Hinweise tragen (Issue #3004).
    const hinweise = [...(ergebnis.hinweise ?? []), ...await abhaengigkeitsHinweise(body, tracker)];
    if (hinweise.length > 0) ergebnis.hinweise = hinweise;
  }
  out(ergebnis);
  if (!ergebnis.ok) process.exit(1);
}

/**
 * `issue pinned-coverage <plan> [--fix]` (Issue #2985, Plan #2669 A5, E1, E3): gleicht die
 * Stellenzeilen unter `### Festgeschriebenes Verhalten` des Plans mit den Zeilen
 * `Festgeschrieben:` im Kontext seiner Pakete ab und nennt jede Stelle ohne Paket. Pakete sind
 * die Karten mit der Zeile `Plan: Issue #<plan>`, ohne Dokumente und ohne `[Human]`. Mit `--fix`
 * schreibt es die fehlenden Stellen nach A5 und E3 an die Pakete; eine Text- oder Verweis-Stelle,
 * die keine Aufgabe nennt, bleibt ohne Paket und steht unter `ohneTreffer`. Exit 0 auch mit
 * Stellen ohne Paket — `ok` sagt, ob jede vergeben ist; Exit 1 nur, wenn die Karte kein Plan ist.
 */
async function issueFestgeschriebenAbgleich(tracker, args) {
  const planId = args._[0];
  if (planId === undefined) abbruch(t("pinnedCoverageOhnePlan"));
  const { festgeschriebenAbgleich, festgeschriebenEinfuegen, festgeschriebenZeile } = await import("./board/festgeschrieben.mjs");
  const plan = await tracker.getIssue(String(planId));
  if (erkennePraefix(plan.title) !== "plan") abbruch(t("pinnedCoverageKeinPlan", { id: planId }));
  const nummer = String(Number(planId));
  const pakete = (await auftragAlleKarten(tracker, new Map()))
    .filter((k) => k.id !== nummer && herkunftNummern(k.body, "Plan").includes(nummer))
    .filter((k) => !["plan", "fachlich", "idee", "mensch"].includes(erkennePraefix(k.titel)))
    .sort((a, b) => Number(a.id) - Number(b.id));
  let abgleich = festgeschriebenAbgleich(plan.body ?? "", pakete);
  const geschrieben = [];
  if (args.fix === true && abgleich.vergabe.length > 0) {
    for (const paket of pakete) {
      const zeilen = abgleich.vergabe.filter((v) => v.id === paket.id).map((v) => festgeschriebenZeile(v));
      const neu = festgeschriebenEinfuegen(paket.body, zeilen);
      if (neu === null) continue;
      await tracker.updateIssue(paket.id, { body: neu });  // eslint-disable-line no-await-in-loop -- NOSONAR S9382: je Paket ein Schreibzugriff, der Reihe nach
      paket.body = neu;
      geschrieben.push(paket.id);
    }
    const vergeben = abgleich.vergabe;
    abgleich = { ...festgeschriebenAbgleich(plan.body ?? "", pakete), vergeben };
  }
  const { vergabe, ...rest } = abgleich;
  out({
    ok: rest.ohnePaket.length === 0,
    plan: nummer,
    pakete: pakete.map((p) => p.id),
    ...rest,
    ...(args.fix === true ? { geschrieben, vergeben: abgleich.vergeben ?? [] } : { vorschlag: vergabe }),
  });
}

/**
 * `issue check-geschuetzt <id> [--pfad <pfad>]...` (Issue #1045, Plan #987, E6): Treffer, Label,
 * Freigabe und Halt-Kommentar eines Pakets — die eine Quelle fuer Runner, Auftrag und Skills.
 * `--pfad` nimmt einen beim Schreiben abgewiesenen Pfad mit auf (Issue #1053, E13). Rein lesend.
 * Ein Label ohne Treffer ist ein Befund (Karte aus dem Rueckfall-Halt): Der Runner
 * ueberspringt sie, das Kommando gibt dieselbe Auskunft.
 */
async function issueCheckGeschuetzt(tracker, args) {
  const id = args._[0];
  if (id === undefined) abbruch(t("checkGeschuetztOhneId", { befehl: "issue check-protected" }));
  const issue = await tracker.getIssue(String(id));
  // Kommentar-Herkunft: geprueft in geschuetztFreigabe -- sie zaehlt nur Vermerke, die nurVomKit dem Kit zuschreibt
  const kommentare = await tracker.kommentareStreng(String(id));
  const labels = issue.labels || [];
  const treffer = [
    ...geschuetzteTreffer(issue.body || "", issue.title || "", configWurzel()),
    ...abgewieseneTreffer(args.werte?.path ?? [], configWurzel()),
  ];
  const label = traegtLabel(labels, "geschuetzt");
  const freigegeben = geschuetztFreigabe(treffer, kommentare, labels);
  const ok = freigegeben || (treffer.length === 0 && !label);
  out({ ok, treffer, label, freigegeben, handlung: geschuetztHandlung(treffer, label, freigegeben), kommentar: treffer.length > 0 ? geschuetztKommentar(treffer) : null });
  if (!ok) process.exit(1);
}

/** Der Satz fuer den Menschen zum Ergebnis von `issue check-geschuetzt`. */
function geschuetztHandlung(treffer, label, freigegeben) {
  if (freigegeben) return t("handlungFreigegeben");
  if (treffer.length === 0 && !label) return t("handlungKeineDatei");
  if (treffer.length === 0) return t("handlungNurLabel", { label: GESCHUETZT_LABEL });
  const pfade = [...new Set(treffer.map((e) => e.pfad))].join(", ");
  if (label) return t("handlungMitLabel", { pfade, label: GESCHUETZT_LABEL });
  return t("handlungAnhalten", { pfade });
}

/**
 * `issue questions <id> [--body-file <pfad>] [--compare <pfad>]` (Issue #1513, Plan #1510 A2,
 * A3, A4, E9), englisch `issue questions` mit `--compare` (Issue #1555, Plan #1548 E8): der
 * Grooming-Stand eines Fachplans fuer `/groom`, dazu der Stand der Szenarien (Issue #1592,
 * Plan #1588 A6, A8), auch eines Umsetzungsplans mit `## Offene Fragen` (Issue #1946, Plan #1939
 * A8a). Rein lesend — geschrieben
 * wird ueber `issue update --body-file` (A3), Labels bleiben unberuehrt (A4). Die Kommentare
 * liest der Aufruf nur bei `kit:klaeren`: Nur dort gibt es eine Stopp-Frage. Exit 1 allein,
 * wenn `--body-file` gegen den Body der Karte verstoesst.
 */
async function issueFragen(tracker, config, args) {
  const id = args._[0];
  if (id === undefined) abbruch(t("fragenOhneId"));
  const { groomEinstieg, groomArt, fragenSache, fragenLesen, stoppKommentar, vermerkZeile, koerperPruefen, kriterienVergleich,
    szenarienVollstaendig } = await import("./board/grooming.mjs");
  const neu = optionDatei(args, "body-file");
  const start = optionDatei(args, "compare");
  const issue = await tracker.getIssue(String(id));
  const body = issue.body || "";
  await gelesenenText(id, body, neu);
  const art = groomArt(issue.title);
  const fragen = fragenLesen(body, fragenSache(issue.title));
  const klaeren = traegtLabel(issue.labels, "klaeren");
  // Kommentar-Herkunft: geprueft in stoppKommentar -- es zaehlen nur Kommentare, die die Tafel dem Kit zuschreibt
  const ausgabe = {
    einstieg: groomEinstieg({ ...issue, id: String(id) }, process.env, config),
    fragen,
    stoppKommentar: klaeren ? stoppKommentar(await kartenKommentare(tracker, String(id), issue)) : null,
    vermerkVorschlag: fragen.offen === 0 && fragen.fragen.length > 0 ? vermerkZeile(fragen.fragen.length, heute(), art) : null,
    szenarien: szenarienStand(id, body, config, szenarienVollstaendig, art),
  };
  if (neu !== null) ausgabe.pruefung = koerperPruefen(body, neu, art);
  if (start !== null) ausgabe.aenderungen = kriterienVergleich(start, body, String(id));
  out(ausgabe);
  if (ausgabe.pruefung && !ausgabe.pruefung.ok) process.exit(1);
}

/**
 * `issue triage <id> [--body-file <pfad>] [--attachments-read <datei>] [--finish [--template <datei>]]` (Issue #1628, #1629,
 * Plan #1623 A2, A3, A11, A13, E2, E5): Einstieg, Ablage und geklaerter Stand einer Idee fuer
 * `/triage`. Den Text der Karte aendert der Aufruf nie — geschrieben wird ueber `issue update --body-file`.
 * `--attachments-read` haelt fest, was die Sitzung gelesen hat (Issue #4141, `anhaengeVermerken`), in
 * einem Kommentar der Karte und im Lesestand der Ablage, nur bei `start: true`.
 * Die Ablage legt er nur an, wenn er beim Einstieg die Anhaenge einer kanban-kit-Karte laedt
 * (Issue #1681, `anhaengeLaden`); dann steht `ablage.anhaenge` in der Ausgabe, sonst fehlt das
 * Feld. `--finish` schliesst die Ablage ab, nur wenn der Einstieg
 * `start: true` meldet (A3); die Karte beruehrt es nie. Exit 1, wenn `--body-file` gegen den Body
 * der Karte verstoesst, die Angaben zu den Anhaengen nicht passen oder der Abschluss nicht stattfand.
 */
async function issueTriage(tracker, config, args) {
  const id = args._[0];
  if (id === undefined) abbruch(t("triageOhneId"));
  if (args.template !== undefined && args.finish === undefined) abbruch(t("triageVorlageOhneFinish"));
  if (args.template === true) abbruch(t("optionOhneWert", { option: "template" }));
  const { triageEinstieg, ablageLesen, ablageAbschliessen, standLesen, triageKoerperPruefen, anhaengeLaden, anhaengeHolen, ausDerApp } =
    await import("./board/triage.mjs");
  const neu = optionDatei(args, "body-file");
  const angaben = leseAngaben(args);
  const issue = await tracker.getIssue(String(id));
  const body = issue.body || "";
  // Der Lesevermerk kommt mitten in der Sitzung: Er darf den Text, den sie gelesen hat, nicht neu merken.
  if (angaben === undefined) await gelesenenText(id, body, neu);
  const einstieg = triageEinstieg({ ...issue, id: String(id) }, process.env);
  const anhaenge = angaben === undefined && anhaengeLaden({ einstieg, bodyFile: neu, finish: args.finish, tracker })
    ? await anhaengeHolen(configWurzel(), String(id), tracker)
    : null;
  const ablage = ablageLesen(configWurzel(), String(id), new Set(anhaenge?.geladen ?? []));
  if (anhaenge !== null) ablage.anhaenge = anhaenge;
  // Kommentar-Herkunft: geprueft in standLesen -- ergebnisAusKommentaren dahinter nimmt `Fortsetzung:` nur vom Kit (nurVomKit); triageAnhaenge zaehlt Ankuendigungen nur von Berechtigten, Lesevermerke nur vom Kit
  const gelesen = await kartenKommentare(tracker, String(id), issue);
  // Der Abschluss loescht die Ablage; ein unlesbarer Lesestand darin haelt ihn nicht auf.
  const zaehlen = args.finish === undefined || neu !== null;
  const { kommentare, ungelesen, felder } = await triageAnhaenge(String(id), { tracker, config, einstieg, angaben, kommentare: gelesen, zaehlen });
  const ausgabe = { einstieg, ablage, stand: standLesen(body, kommentare), ausDerApp: ausDerApp(body), ...felder };
  if (neu !== null) ausgabe.pruefung = triageKoerperPruefen(body, neu, ungelesen);
  if (args.finish !== undefined) {
    ausgabe.abschluss = einstieg.start
      ? ablageAbschliessen(configWurzel(), String(id), args.template ?? null,
        { boardDialog: process.env.KIT_DIALOG === "board", standVorlage: ausgabe.stand.vorlage })
      : { ok: false, pfad: ausgabe.ablage.pfad, geloescht: false, vorlage: null, meldung: einstieg.meldung };
  }
  out(ausgabe);
  if ([ausgabe.pruefung, ausgabe.lesevermerk, ausgabe.abschluss].some((teil) => teil?.ok === false)) process.exit(1);
}

/** Die Angaben aus der Datei hinter `--attachments-read`, `undefined` ohne die Option; sie steht allein (Issue #4141). */
function leseAngaben(args) {
  const inhalt = optionDatei(args, "attachments-read");
  if (inhalt === null) return undefined;
  if (args["body-file"] !== undefined || args.finish !== undefined) return abbruch(t("triageLesevermerkAllein"));
  try {
    return JSON.parse(inhalt);
  } catch (e) {
    return abbruch(t("triageLesevermerkKeinJson", { datei: args["attachments-read"], grund: e.message }));
  }
}

/**
 * Der Lesestand der Anhaenge fuer `issue triage` (Issue #4141): Mit `angaben` haelt es sie zuerst fest, wenn der
 * Einstieg `start: true` meldet; sonst nennt `lesevermerk` dessen Grund als Regel. `{ kommentare, ungelesen, felder }`:
 * die Kommentare danach, die ungelesenen Anhaenge (leer ohne `zaehlen`) und die Felder der Ausgabe.
 */
async function triageAnhaenge(id, { tracker, config, einstieg, angaben, kommentare, zaehlen }) {
  const { anhaengeVermerken, ungeleseneVon } = await import("./board/triage.mjs");
  const selbstBesprechen = async () => {
    const { proLaden } = await import("./board/pro.mjs");
    // Ohne den Pro-Teil bereitet niemand Ideen vor: Es gilt „Selbst besprechen“.
    return await (await proLaden("app"))?.selbstBesprechenGilt(tracker, config) ?? true;
  };
  const felder = {};
  let danach = kommentare;
  if (angaben !== undefined && !einstieg.start) {
    felder.lesevermerk = { ok: false, verstoesse: [{ regel: einstieg.grund, meldung: einstieg.meldung }], kommentar: false };
  } else if (angaben !== undefined) {
    ({ kommentare: danach, ...felder.lesevermerk } = await anhaengeVermerken(configWurzel(), id, { angaben, tracker, kommentare, selbstBesprechen }));
  }
  if (!zaehlen) return { kommentare: danach, ungelesen: [], felder };
  const ungelesen = await ungeleseneVon(configWurzel(), id, { kommentare: danach, selbstBesprechen });
  felder.ungelesen = ungelesen.map((a) => ({ ort: a.ort, kennung: a.id, name: a.name }));
  return { kommentare: danach, ungelesen, felder };
}

/**
 * Der Stand der Szenarien fuer `issue questions`: `{ pflicht, vorhanden, vollstaendig }`,
 * `pflicht` wie `szenarienPflicht`; fehlt der Stichtag, dazu `hinweis` (A6). Ein Umsetzungsplan
 * (`art` `plan`) braucht keine Szenarien: `pflicht` false, ohne Hinweis (Issue #1946).
 */
function szenarienStand(id, body, config, vollstaendig, art = "fachlich") {
  const pflicht = art === "plan" ? false : szenarienPflicht(id, config);
  const stand = { pflicht, vorhanden: szenarienLesen(body).vorhanden, vollstaendig: vollstaendig(body) };
  if (pflicht === "ohne-stichtag") stand.hinweis = stichtagHinweis();
  return stand;
}

/** Die Kommentare einer Karte: mit der Karte geliefert, sonst streng vom Tracker gelesen. */
async function kartenKommentare(tracker, id, issue) {
  // Kommentar-Herkunft: weitergereicht
  if (Array.isArray(issue.comments)) return issue.comments;
  // Kommentar-Herkunft: weitergereicht
  return tracker.kommentareStreng(id);
}

/** Der Inhalt der Datei hinter `--<name> <pfad>`, null ohne die Option. */
function optionDatei(args, name) {
  if (args[name] === undefined) return null;
  if (args[name] === true) abbruch(t("optionOhneWert", { option: name }));
  try {
    return readFileSync(args[name], "utf-8");
  } catch (e) {
    return abbruch(t("optionDateiUnlesbar", { option: name, datei: args[name], grund: e.code || e.message }));
  }
}

// Was das Urteil von `issue auftrag` aus dem Abschnitt "Geschuetzte Pfade" braucht. Der Teil
// dokumente importiert nie aus dem Einstieg; der Einstieg reicht es ihm herein (Issue #1218).
const AUFTRAG_GESCHUETZT = Object.freeze({ geschuetzteTreffer, geschuetztFreigabe, geschuetztKommentar,
  GESCHUETZT_LABEL, GESCHUETZT_LABEL_GESETZT, GESCHUETZT_LABEL_NICHT_GESETZT });

/** Die Angaben aus der JSON-Datei; `{ fehler }`, wenn sie kein gueltiges JSON ist. */
function haltAngabenLesen(inhalt) {
  try {
    return { daten: JSON.parse(inhalt) };
  } catch (e) {
    return { fehler: t("stopQuestionKeinJson", { grund: e.message }) };
  }
}

/** Was neben `haltFormFehler` die Lesbarkeit des Kommentars traegt: Ueberschrift und Einzelheiten. */
function haltRahmenFehler({ kopf, einzelheiten }) {
  return [
    ...(kopf == null || (typeof kopf === "string" && /^## \S.*$/.test(kopf)) ? [] : [t("stopQuestionKopf")]),
    ...(einzelheiten == null || typeof einzelheiten === "string" ? [] : [t("stopQuestionEinzelheiten")]),
  ];
}

/**
 * `issue stop-question <id> --file <json>` (Issue #2337, Plan #2310 A2, E2, E10): schreibt einen
 * Halt an einer Entscheidung in der einen Form. Der Folgesatz steht nur bei einer Aufgabe, denn
 * allein dort liest ihn der Runner als Kennzeichen eines Halts.
 */
async function issueStopQuestion(tracker, args) {
  const id = args._[0];
  if (id === undefined) abbruch(t("checkGeschuetztOhneId", { befehl: "issue stop-question" }));
  const inhalt = optionDatei(args, "file");
  if (inhalt === null) abbruch(t("optionErforderlich", { option: "file" }));
  const { daten, fehler } = haltAngabenLesen(inhalt);
  const verstoesse = fehler ? [fehler] : [...haltFormFehler(daten), ...haltRahmenFehler(daten ?? {})];
  if (verstoesse.length > 0) {
    out({ ok: false, verstoesse });
    process.exit(1);
  }
  const { title } = await tracker.getIssue(String(id));
  // Die Karte eines Stapels ist keine Aufgabe (Issue #3629, Plan #3395 E1).
  const istAufgabe = ![istFachlich, istPlan, istIdee, istMensch, istStapel].some((ist) => ist(title ?? ""));
  const folgesatz = istAufgabe ? markerName("haltFolgesatz", prozessSprache()) : undefined;
  return issueComment(tracker, { _: [id], text: haltMeldungBauen({ ...daten, folgesatz, ziel: "board" }) });
}

/**
 * `issue relabel-findings` (Issue #3786, Plan #3782): der Bestand der Auftragstreue bekommt sein
 * neues Label. Das Ergebnis steht immer als JSON auf stdout, auch bei
 * einem Fehler am Board, damit der Installer es lesen kann; dann Exit 1.
 */
async function issueBestandUmordnen(tracker) {
  const { ordneBestandUm } = await import("./board/nacharbeiten-bestand.mjs");
  const ergebnis = await ordneBestandUm(tracker);
  out(ergebnis);
  if (ergebnis.fehler.length > 0) process.exitCode = 1;
}

/**
 * `issue repair --summary <datei> | --ci <sha>` (Issue #2092, #2094): Reparaturkarten aus einem
 * roten Prueflauf. `--ci` liest das Protokoll des Build-Diensts ueber den Code-Host, unter der
 * vollen Kennung des Commits wie `code ci-status`. Beides zusammen weist issueRepair ab.
 */
async function issueReparatur(args) {
  const { issueRepair } = await import("./board/reparatur.mjs");
  const abhaengigkeiten = {};
  let eingabe = args;
  if (args.ci !== undefined && args.summary === undefined) {
    if (args.ci === true) abbruch(t("optionOhneWert", { option: "ci" }));
    const { volleKennung } = await import("./board/arbeitskopie.mjs");
    try {
      eingabe = { ...args, ci: volleKennung(configWurzel(), String(args.ci)) };
    } catch (e) {
      abbruch(e.message);
    }
    abhaengigkeiten.host = resolveCodeHost(loadConfig());
  }
  try {
    out(await issueRepair(eingabe, abhaengigkeiten));
  } catch (e) {
    if (e instanceof BoardError) return abbruch(e.message);
    throw e;
  }
}

/**
 * Der Dialog-Teil, wenn diese Sitzung im Board-Dialog laeuft (Issue #3593), sonst `null` — auch in
 * Community, dort ohne Pro-Meldung: `issue update`, `triage` und `questions` gehoeren nicht zu Pro.
 */
async function boardDialogTeil() {
  if (process.env.KIT_DIALOG !== "board") return null;
  const { proLaden } = await import("./board/pro.mjs");
  return proLaden("hosting");
}

/**
 * Im Board-Dialog: Mit `--body-file` (`neu`) prueft der Aufruf, ob ein Mensch den gelesenen Text
 * inzwischen geaendert hat, sonst beginnt das Lesen die Sitzung.
 */
async function gelesenenText(id, body, neu) {
  const teil = await boardDialogTeil();
  if (teil === null) return;
  const angaben = { id, body, wurzel: configWurzel() };
  if (neu === null) teil.gelesenenTextMerken(angaben);
  else teil.gelesenenTextPruefen(angaben);
}

/** `issue update`; im Board-Dialog mit dem Vergleich, ob ein Mensch den Text inzwischen geaendert hat. */
async function issueTextSchreiben(tracker, args) {
  const teil = await boardDialogTeil();
  if (teil === null) return issueUpdate(tracker, args);
  return issueUpdate(tracker, args, (id, neu) => teil.textSchreiben(tracker, { id, neu, wurzel: configWurzel() }));
}

/** Ein `issue`-Befehl; eine Abweisung aus dem Board-Dialog steht als JSON mit `grund` auf stdout, Exit 1. */
async function issueAchse(command, args) {
  try {
    await dispatchIssue(command, args);
  } catch (e) {
    if (e?.ausgabe === undefined) throw e;
    out(e.ausgabe);
    process.exitCode = 1;
  }
}

async function dispatchIssue(command, args) {
  const config = loadConfig();
  const tracker = resolveTracker(config);
  switch (command) {
    case "create":  return issueCreate(tracker, args);
    case "get":     return issueGet(tracker, args);
    case "list":    return issueList(tracker, args);
    case "epics":   return issueEpics(tracker);
    case "activity": return issueActivity(tracker, config, args);
    case "move":    return issueMove(tracker, args);
    case "update":  return issueTextSchreiben(tracker, args);
    case "comment": return issueComment(tracker, args);
    case "report":  return issueMelden(tracker, args);
    case "run-state": return issueStand(tracker, config, args);
    case "brief":   return issueAuftrag(tracker, args, AUFTRAG_GESCHUETZT);
    case "start-request": return issueStartauftrag(tracker, args);
    case "origin":  return issueUrsprung(tracker, args);
    case "questions": return issueFragen(tracker, config, args);
    case "triage":  return issueTriage(tracker, config, args);
    case "label":   return issueLabel(tracker, config, args, HELP);
    case "check-form": return issueCheckForm(tracker, config, args);
    case "pinned-coverage": return issueFestgeschriebenAbgleich(tracker, args);
    case "check-protected": return issueCheckGeschuetzt(tracker, args);
    case "hold":    return out(await issueHold(tracker, config, args));
    case "stop-question": return issueStopQuestion(tracker, args);
    case "dialog":  return issueDialog(tracker, config, args);
    case "history": return issueVorgeschichte(tracker, config, args, HELP);
    case "search":  return issueSuche(tracker, args);
    case "repair":  return issueReparatur(args);
    case "relabel-findings": return issueBestandUmordnen(tracker);
    default:
      unbekannterBefehl("issue", command);
  }
}

/**
 * `issue dialog post|read|answer <id>` und `issue dialog approval` (Issue #2526, #2528, Plan #2521
 * E3, E19, E20): der Dialog ueber das
 * Board, Pro-Teil `hosting` hinter dem Tor wie `edition gate hosting`. Den Stand der
 * Verarbeitung haelt der Teil im Projektordner.
 */
async function issueDialog(tracker, config, args) {
  const teil = await proTeilLaden("hosting");
  if (teil === null) return;
  const [befehl, ...rest] = args._;
  out(await teil.dispatchDialog(befehl, { ...args, _: rest }, { tracker, wurzel: configWurzel(), sprache: projektSprache(config), config, env: process.env }));
}

async function codeRepoName(host) {
  out({ repoName: await host.getRepoName() });
}

async function codePr(host, args) {
  if (!args.from) abbruch(t("optionErforderlich", { option: "from" }));
  if (!args.to) abbruch(t("optionErforderlich", { option: "to" }));
  if (!host.supportsPullRequests()) {
    abbruch(t("keinePullRequests"));
  }
  out(await host.createPullRequest({ from: args.from, to: args.to, title: args.title }));
}

/**
 * `code merge-pr --number <n> --head <sha>` (Issue #2054, Plan #2038, A6): Der Hotfix merged
 * seinen PR selbst. Ohne Pull Requests derselbe Abbruch wie `code pr`; ein gescheiterter
 * Merge ist `{ ok: false, number, grund }` mit Exit 1, damit der Aufrufer den Grund lesen kann.
 *
 * `--head` ist Pflicht (Issue #2084): Die Freigabe gilt dem geprueften Kopf, nicht dem, den
 * jemand mit Schreibrecht auf den Quellzweig danach nachschiebt.
 */
async function codeMergePr(host, args) {
  if (args.number === undefined) abbruch(t("optionErforderlich", { option: "number" }));
  if (args.number === true) abbruch(t("optionOhneWert", { option: "number" }));
  if (!/^\d+$/.test(String(args.number))) abbruch(t("nummerKeineZahl", { wert: args.number }));
  if (args.head === undefined) abbruch(t("optionErforderlich", { option: "head" }));
  if (args.head === true) abbruch(t("optionOhneWert", { option: "head" }));
  if (!/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/i.test(String(args.head))) abbruch(t("kopfKeinSha", { wert: args.head }));
  if (!host.supportsPullRequests()) abbruch(t("keinePullRequests"));
  const number = Number(args.number);
  try {
    const { commit } = await host.mergePullRequest({ number, head: String(args.head).toLowerCase() });
    out({ ok: true, number, commit });
  } catch (e) {
    out({ ok: false, number, grund: e.message });
    process.exitCode = 1;
  }
}

/**
 * `--commit` als volle Kennung des Repos (Issue #2132): Der Build-Dienst kennt Laeufe nur unter
 * ihr, eine verkuerzte fand keinen und blieb ohne Ende bei `laeuft`. Eine unbekannte bricht ab.
 */
async function commitOption(args) {
  if (args.commit === undefined) abbruch(t("optionErforderlich", { option: "commit" }));
  if (args.commit === true) abbruch(t("optionOhneWert", { option: "commit" }));
  if (args.branch === true) abbruch(t("optionOhneWert", { option: "branch" }));
  const { volleKennung } = await import("./board/arbeitskopie.mjs");
  try {
    return volleKennung(configWurzel(), String(args.commit));
  } catch (e) {
    abbruch(e.message);
  }
}

/**
 * `--check-branches` (Issue #2247, Plan #2242 A7): der Name der Pruefzweige, deren Laeufe allein
 * zaehlen, ohne die Option `undefined`. Pruefzweige gibt es nur mit dem Build-Dienst.
 */
function pruefzweigeOption(config, args) {
  if (args["check-branches"] === undefined) return undefined;
  const pruefung = config.pushPruefung;
  if (pruefung === null || typeof pruefung !== "object" || pruefung.ort !== "buildDienst") {
    abbruch(t("pruefzweigeOhneBuildDienst"));
  }
  return pruefung.zweig || "kit-pruefung";
}

/** Der Code-Host, bei `pruefzweige` mit dem Filter auf die Pruefzweige in jedem `getCiStatus`. */
function ciQuelle(host, pruefzweige) {
  return pruefzweige ? { getCiStatus: (commit, zweig) => host.getCiStatus(commit, zweig, { pruefzweige }) } : host;
}

async function codeCiStatus(host, config, args) {
  const pruefzweige = pruefzweigeOption(config, args);
  const commit = await commitOption(args);
  out(await ciQuelle(host, pruefzweige).getCiStatus(commit, args.branch === undefined ? undefined : String(args.branch)));
}

// `code ci-wait` (Issue #2132, Kriterium 5 von #2130): 5 Minuten bis zum sichtbaren Lauf, im
// Takt der Probe. Beide sind fuer Tests ueber die Umgebung verkuerzbar.
const CI_WAIT_FRIST_LAUF_MS = 5 * 60_000;
const CI_WAIT_TAKT_MS = 30_000;

/** Eine positive Zahl aus der Umgebungsvariable `name`, sonst `vorgabe`. */
function msAusUmgebung(name, vorgabe) {
  const wert = Number(process.env[name]);
  return Number.isFinite(wert) && wert > 0 ? wert : vorgabe;
}

/**
 * Wartet ueber `warteAufLauf` auf das Urteil des Build-Diensts zu `--commit` und endet immer:
 * `ergebnis` ist das Urteil (`gruen`, `rot`), `keine` ohne Build-Dienst, `kein Lauf`, wenn nach
 * 5 Minuten kein Lauf sichtbar ist, und `frist` nach `--timeout-min` — dann nennt `schritt`
 * den erreichten Schritt und `jobs` den Stand je Job.
 */
async function codeCiWait(host, config, args) {
  const pruefzweige = pruefzweigeOption(config, args);
  const commit = await commitOption(args);
  if (args["timeout-min"] === undefined) abbruch(t("optionErforderlich", { option: "timeout-min" }));
  const minuten = Number(args["timeout-min"]);
  if (args["timeout-min"] === true || Number.isNaN(minuten) || minuten <= 0) abbruch(t("optionOhneWert", { option: "timeout-min" }));
  const zweig = args.branch === undefined ? undefined : String(args.branch);
  const start = Date.now();
  const ci = await warteAufLauf(ciQuelle(host, pruefzweige), commit, zweig, {
    takt: msAusUmgebung("KIT_CI_WAIT_TAKT_MS", CI_WAIT_TAKT_MS),
    fristLauf: Math.min(msAusUmgebung("KIT_CI_WAIT_FRIST_LAUF_MS", CI_WAIT_FRIST_LAUF_MS), minuten * 60_000),
    fristAbschluss: minuten * 60_000,
    name: zweig ?? commit.slice(0, 12),
  });
  const jobs = ci?.jobs ?? [];
  const fertig = jobs.length > 0 && jobs.every((j) => j.ergebnis !== "laeuft");
  let ergebnis;
  let schritt;
  if (ci?.status === "keine") [ergebnis, schritt] = ["keine", "urteil"];
  else if (fertig) [ergebnis, schritt] = [ci.status, "urteil"];
  else if (jobs.length === 0) [ergebnis, schritt] = ["kein Lauf", "suche"];
  else [ergebnis, schritt] = ["frist", "laeuft"];
  out({ commit, ergebnis, schritt, status: ci?.status ?? null, adresse: ci?.adresse ?? null, jobs, wartezeitMs: Date.now() - start });
}

const SCHUTZ_AKTIONEN = ["status", "setup", "suspend", "restore", "verify", "gate"];
const WIEDERHERSTELLEN_KOMMANDO = "node .claude/kit/board.mjs code protection restore";

/** Der Pruefzweig der Probe (E5): `--branch`, sonst `pushPruefung.zweig`, sonst `kit-pruefung`. */
function schutzZweig(config, args) {
  if (args.branch === true) abbruch(t("optionOhneWert", { option: "branch" }));
  return args.branch || config.pushPruefung?.zweig || "kit-pruefung";
}

/** Aussetzen und Wiederherstellen brauchen einen Code-Host mit Schutz. */
function schutzVerlangen(host) {
  const unterstuetzt = typeof host.schutzUnterstuetzt === "function"
    ? host.schutzUnterstuetzt()
    : { ja: false, grund: t("keinSchutz") };
  if (!unterstuetzt.ja) abbruch(unterstuetzt.grund);
}

/**
 * `code protection <aktion>` (Issue #1408, Plan #1405, A10). `setup`, `suspend` und `verify`
 * pushen oder aendern den Code-Host und laufen darum durch die Sperre ohne Aufsicht (E8); `status`
 * und `restore` nicht, ebenso wenig `gate` (Issue #3531): Es fuehrt nur das Notfall-Gate aus,
 * fuer den Notfallweg ohne Ruleset auf dem Hauptzweig, und fragt den Code-Host nicht.
 */
async function codeSchutz(host, config, args) {
  const aktion = args._[0];
  if (!SCHUTZ_AKTIONEN.includes(aktion)) {
    process.stdout.write(HELP);
    abbruch(t("unbekannteSchutzAktion", {
      schutz: "protection",
      aktion: aktion ?? "",
      erwartet: SCHUTZ_AKTIONEN.join(" | "),
    }));
  }
  nachtSperre(aktion);
  const mainBranch = config.mainBranch || "main";
  switch (aktion) {
    case "status": return out(await schutzZustand(host, config));
    case "setup":  return out(await einrichten(host, config, schutzZweig(config, args)));
    case "verify": return out(await nachpruefen(host, config, schutzZweig(config, args)));
    case "gate": {
      if (typeof args.in !== "string") abbruch(t("aussetzenOhneIn"));
      const gate = await notfallGate(args.in);
      if (!gate.ok) abbruch(t("notfallVerweigert", { grund: gate.grund }));
      return out(gate);
    }
    case "suspend": {
      if (typeof args.in !== "string") abbruch(t("aussetzenOhneIn"));
      schutzVerlangen(host);
      const gate = await notfallGate(args.in);
      if (!gate.ok) abbruch(t("notfallVerweigert", { grund: gate.grund }));
      return out(await host.setRulesetEnforcement(rulesetName(mainBranch), "disabled"));
    }
    default: {
      schutzVerlangen(host);
      try {
        return out(await host.setRulesetEnforcement(rulesetName(mainBranch), "active"));
      } catch (e) {
        // E10: Der Schutz bleibt ausgesetzt, bis dieser Aufruf gelingt — `status` nennt es.
        abbruch(t("wiederherstellenGescheitert", { grund: e.message, kommando: WIEDERHERSTELLEN_KOMMANDO }));
      }
    }
  }
}

/**
 * `code contract-repo <name>` (Issue #1615, Plan #1611 E7): der gebaute Stand des Partnerrepos
 * im Zwischenspeicher. Exit 0 auch bei `ok: false` wie `issue history`; ein unbekannter oder
 * ungueltiger Name bricht mit den bekannten Namen ab.
 */
function codeVertragsRepo(config, args) {
  try {
    return out(vertragsRepoHolen(config, args._[0]));
  } catch (e) {
    abbruch(e.message);
  }
}

/** Der Wert einer Option oder `undefined`; eine Option ohne Wert bricht ab. */
function optionWert(args, name) {
  if (args[name] === true) abbruch(t("optionOhneWert", { option: name }));
  return args[name] === undefined ? undefined : String(args[name]);
}

function pflichtWert(args, name) {
  return optionWert(args, name) ?? abbruch(t("optionErforderlich", { option: name }));
}

/** `code delivery begin|end` (Issue #1836, Plan #1831 A3). Der Teil laedt erst hier. */
async function codeDelivery(host, config, args) {
  const { deliveryBegin, deliveryEnd } = await import("./board/auslieferung.mjs");
  const schritt = args._[0];
  try {
    if (schritt === "begin") return out(await deliveryBegin({ stage: pflichtWert(args, "stage"), tracker: resolveTracker(config), host, config }));
    if (schritt === "end") {
      return out(await deliveryEnd({
        commit: pflichtWert(args, "commit"),
        base: pflichtWert(args, "base"),
        outcome: pflichtWert(args, "outcome"),
        way: optionWert(args, "way"),
        buildResult: optionWert(args, "build"),
        inPath: optionWert(args, "in"),
        pr: optionWert(args, "pr"),
        model: optionWert(args, "model"),
        tracker: resolveTracker(config),
        host,
        config,
      }));
    }
  } catch (e) {
    if (e instanceof BoardError) return abbruch(e.message);
    throw e;
  }
  return unbekannterBefehl("code delivery", schritt);
}

/**
 * `code backup [--commit <sha>] [--json]` (Issue #2468, Plan #2461 E1): ohne `--commit` der Kopf
 * des lokalen `mainBranch`, nie `HEAD`. Exit 0 gesichert, 1 abgelehnt oder gescheitert. Der Teil
 * laedt erst hier.
 */
async function codeSicherung(host, config, args) {
  const { sichern, sicherungsMeldung, offeneAenderungen } = await import("./board/sicherung.mjs");
  const commit = optionWert(args, "commit") ?? `refs/heads/${config.mainBranch || "main"}`;
  const ergebnis = await sichern({ commit, config, host });
  if (args.json) out(ergebnis);
  else if (ergebnis.ok) process.stdout.write(`${sicherungsMeldung(ergebnis, { offen: offeneAenderungen() })}\n`);
  else process.stderr.write(`${sicherungsMeldung(ergebnis)}\n`);
  if (!ergebnis.ok) process.exit(1);
}

/**
 * `code pinned-behavior` (Issue #2984, Plan #2669 A3): die Stellen, die ein Verhalten
 * festschreiben. Braucht weder Config noch Code-Host. Exit 1 ohne Angabe oder bei einem Anker
 * ohne Seite. Der Teil laedt erst hier.
 */
async function codeFestgeschrieben(args) {
  const { angabenPruefen, festgeschriebeneStellen, stellenZeilen } = await import("./board/festgeschrieben.mjs");
  const angaben = {
    dateien: args.werte.files ?? [],
    schluessel: args.werte.key ?? [],
    meldungen: args.werte.message ?? [],
    anker: args.werte.anchor ?? [],
  };
  const abweisung = angabenPruefen(angaben);
  if (abweisung !== null) return abbruch(abweisung);
  const ergebnis = await festgeschriebeneStellen(angaben);
  out({ ok: true, ...ergebnis, zeilen: stellenZeilen(ergebnis) });
}

/**
 * `code kit-parts --commit <sha>` (Issue #3653, Plan #3649 E4): die unveraenderten Dateien des Kits
 * im Commit. Braucht weder Config noch Code-Host. Ohne feststellbaren Lieferstand eine leere Liste
 * und in `grund` der Grund mit dem Weg. Der Teil laedt erst hier.
 */
async function codeKitParts(args) {
  const { kitTeile, lieferstandLesen } = await import("./board/lieferstand.mjs");
  const commit = await commitOption(args);
  const wurzel = configWurzel();
  const stand = lieferstandLesen(wurzel);
  out({ ok: stand.ok, commit, dateien: kitTeile(commit, { wurzel }), grund: stand.ok ? null : t(`lieferstand_${stand.grund}`) });
}

async function dispatchCode(command, args) {
  // Braucht weder Config noch Code-Host: gesucht wird im Arbeitsstand.
  if (command === "pinned-behavior") return codeFestgeschrieben(args);
  if (command === "kit-parts") return codeKitParts(args);
  const config = loadConfig();
  // Braucht keinen Code-Host: Der Abruf geht ueber git an die URL aus der Config.
  if (command === "contract-repo") return codeVertragsRepo(config, args);
  const host = resolveCodeHost(config);
  switch (command) {
    case "repo-name": return codeRepoName(host);
    case "pr":        return codePr(host, args);
    case "merge-pr":  return codeMergePr(host, args);
    case "ci-status": return codeCiStatus(host, config, args);
    case "ci-wait":   return codeCiWait(host, config, args);
    case "protection": return codeSchutz(host, config, args);
    case "delivery":  return codeDelivery(host, config, args);
    case "backup":    return codeSicherung(host, config, args);
    default:
      unbekannterBefehl("code", command);
  }
}

// Ein Flag ohne Wert wird von parseArgs zu true. Fuer --project/--date waere das ein
// stiller Fehlgriff (falscher Projektname, heutiges statt gemeintem Datum) — deshalb
// Abbruch mit Meldung statt Rueckfall auf den Default.
function kontextOption(args, name) {
  if (args[name] === true) abbruch(t("optionOhneWert", { option: name }));
  return args[name];
}

/**
 * Liest die Dateinamen eines Notizordners (Issue #286).
 *
 * Ein fehlender Ordner ist der Normalfall der Erstanlage und liefert []. Jeder
 * ANDERE Fehler — der Pfad ist eine Datei, das Verzeichnis ist nicht lesbar —
 * bricht ab: Ihn wie einen leeren Ordner zu behandeln hiesse, still auf den
 * konstruierten Namen zurueckzufallen und genau die zweite Notiz anzulegen, die
 * dieses Issue verhindert.
 */
function leseNotizOrdner(ordner) {
  try {
    return readdirSync(ordner);
  } catch (e) {
    if (e.code === "ENOENT") return [];
    abbruch(t("notizordnerUnlesbar", { ordner, grund: e.code || e.message }));
  }
}

// Macht aus einer Mehrdeutigkeit einen Abbruch. Ein stiller Griff ins Ungewisse
// waere genau der Fehler, den Issue #286 behebt — deshalb Exit 1 mit beiden Namen,
// statt eine der beiden Dateien zu raten.
export function waehleNotiz(dateien, notizName, ordner, alleinstehend) {
  const { name, kollision } = pickNoteFile(dateien, notizName, { alleinstehend });
  if (kollision) {
    abbruch(t("notizMehrdeutig", { ordner, dateien: kollision.join(", ") }));
  }
  return name;
}

// Praezedenz des Projektnamens: --project > cfg.project > Repo-Name > basename(cwd).
//
// Der Dateisystem-Zugriff liegt hier und nicht in resolveKontextPaths: Die Funktion
// traegt den Vertrag "rein, ohne Dateisystem" und bleibt damit ohne vorhandenen
// Vault aufrufbar — dieselbe Naht wie bei pickLatestLog/kontextLastLog (Issue #286).
async function kontextPaths(args) {
  const cfg = loadKontextConfig();
  const project = kontextOption(args, "project") || cfg.project || await kontextRepoName();
  const date = kontextOption(args, "date") || heute();
  const basis = resolveKontextPaths({ cfg, project, date });
  if (basis.mode === "degraded") return out(basis);

  // Mit parentProject liegen Dach- und Service-Notiz im selben Ordner; er wird
  // einmal gelesen und beide Namen daraus aufgeloest.
  const parent = basis.parentProject;
  const ordner = join(basis.vault, "Projekte", parent || basis.project);
  const dateien = leseNotizOrdner(ordner);
  out(resolveKontextPaths({
    cfg, project, date,
    projectNoteFile: waehleNotiz(dateien, `${basis.project}.md`, ordner, !parent),
    parentNoteFile: parent ? waehleNotiz(dateien, `${parent}.md`, ordner, false) : null,
  }));
}

// Der juengste vorhandene Log-Eintrag desselben Projekts, als Anknuepfung fuer /document.
// Kein Vault, kein Log-Verzeichnis oder kein Treffer sind alle derselbe Normalfall
// (erster Eintrag eines Projekts) und liefern path: null — kein Fehler.
async function kontextLastLog(args) {
  const cfg = loadKontextConfig();
  if (!cfg.vault) return out({ path: null });

  const project = kontextOption(args, "project") || cfg.project || await kontextRepoName();
  const template = cfg.logPath || KONTEXT_DEFAULTS.logPath;
  const ordner = join(cfg.vault, ...template.split("/").slice(0, -1));

  let dateien;
  try {
    dateien = readdirSync(ordner);
  } catch {
    return out({ path: null });
  }

  const treffer = pickLatestLog(dateien, {
    template,
    project,
    before: kontextOption(args, "before") || heute(),
  });
  out(treffer ? { path: join(ordner, treffer.name), date: treffer.date } : { path: null });
}

async function dispatchKontext(command, args) {
  switch (command) {
    case "paths": return kontextPaths(args);
    case "last-log": return kontextLastLog(args);
    default:
      unbekannterBefehl("context", command);
  }
}

/**
 * `scenarios baseline` (Issue #1591, Plan #1588 E3): die hoechste Nummer aller Karten plus eins.
 * Ein Aufruf ohne Status, damit auch Karten ohne Spalte zaehlen; `Number(id)` macht aus den
 * gepolsterten lokalen Nummern Zahlen. Schreibt nichts — das Feld setzt der Installer.
 */
async function dispatchSzenarien(command) {
  if (command !== "baseline") unbekannterBefehl("scenarios", command);
  const karten = await resolveTracker(loadConfig()).listIssues();
  const nummern = karten.map((k) => Number(k.id)).filter(Number.isFinite);
  out({ ab: Math.max(0, ...nummern) + 1 });
}

/**
 * Weist einen frueheren deutschen Namen ab (Issue #1557, Plan #1548, Entscheidung „Abweisung
 * statt Uebergang“): Achse, Befehl, Aktion von `code protection`, Option oder Auswahlwert von
 * `--art`, `--state` und `--stage`. Exit 1 mit der Meldung, die den englischen Namen nennt —
 * vor jedem Zugriff aufs Board, so bleibt alles unberuehrt.
 */
function altnamenAbweisen(axis, command, rest) {
  const abweisen = (hinweis) => {
    if (hinweis !== null) abbruch(hinweis);
  };
  abweisen(altnameHinweis("achse", axis));
  abweisen(altnameHinweis("befehl", command, axis));
  if (axis === "code" && command === "protection") abweisen(altnameHinweis("schutz", rest[0]));
  rest.forEach((wort, i) => {
    if (!wort.startsWith("--")) return;
    const option = wort.slice(2);
    abweisen(altnameHinweis("option", option));
    if (Object.hasOwn(EINGABEWERTE, option)) abweisen(altnameHinweis("wert", rest[i + 1], option));
  });
}

/**
 * Die Hilfe zu einem Befehl (Issue #3513): Ist die erste Option `--help` oder `-h`
 * (`issue dialog answer --help`), die Abschnitte der Hilfe, deren Aufrufzeile mit den Woertern
 * davor beginnt. Trifft keiner oder steht vorher eine andere Option (dann ist `--help` ihr Wert),
 * bleibt es beim Befehl (`null`). Gerufen nur fuer `issue dialog`: Andere Befehle tragen ihre
 * eigene Hilfe (`issue history --help`) oder weisen einen frueheren Namen ab.
 */
export function hilfeZuBefehl(argv, hilfe = HELP) {
  const erste = argv.findIndex((wort) => wort.startsWith("-"));
  if (erste <= 0 || !["--help", "-h"].includes(argv[erste])) return null;
  const befehl = `node board.mjs ${argv.slice(0, erste).join(" ")}`;
  const abschnitte = [];
  let aktuell = null;
  for (const zeile of hilfe.split("\n")) {
    const aufruf = /^ {2}node board\.mjs /.test(zeile);
    if (aufruf && (aktuell === null || aktuell.beschrieben)) {
      aktuell = { zeilen: [], beschrieben: false, trifft: false };
      abschnitte.push(aktuell);
    } else if (!aufruf && !/^ {4,}\S/.test(zeile)) {
      aktuell = null;
    }
    if (aktuell === null) continue;
    aktuell.zeilen.push(zeile);
    if (aufruf) aktuell.trifft ||= `${zeile.trim()} `.startsWith(`${befehl} `);
    else aktuell.beschrieben = true;
  }
  const treffer = abschnitte.filter((a) => a.trifft);
  return treffer.length === 0 ? null : `${treffer.map((a) => a.zeilen.join("\n")).join("\n")}\n`;
}

// Hilfe und --version, beendet den Prozess. Laeuft vor dem Laden der Teile (Plan #1199, E2)
// und vor jedem Config-Zugriff: --version muss auch in einem Projekt ohne
// .claude/workflow.config.json antworten — genau dort fragt man danach.
function auskunftOhneTeile(argv) {
  if (argv.length === 0 || argv[0] === "--help" || argv[0] === "-h") {
    process.stdout.write(HELP);
    process.exit(0);
  }
  const hilfe = argv[0] === "issue" && argv[1] === "dialog" ? hilfeZuBefehl(argv) : null;
  if (hilfe !== null) {
    process.stdout.write(hilfe);
    process.exit(0);
  }
  if (argv[0] === "--version") {
    process.stdout.write(`board.mjs (claude-workflow-kit v${KIT_VERSION})\n`);
    process.exit(0);
  }
}

/**
 * Spricht der Tracker dieses Projekts selbst ueber fetch (Issue #1259)? Nur der
 * Toolbox-Adapter tut das; GitHub und GitLab gehen ueber ihre CLIs, der lokale Tracker
 * liest Dateien. Gelesen wird allein das Feld aus der geteilten Config, ohne Overrides und
 * Hinweise: Der volle Weg schriebe seine Hinweise sonst vor und nach dem Neustart.
 *
 * Fehlt die Config oder laesst sie sich nicht lesen, bleibt es beim Neustart wie vor
 * #1259 — die sichere Richtung, denn ein unnoetiger Neustart kostet nur Zeit. Der
 * Gewinn: In der Sandbox zahlte jeder Board-Aufruf zwei Prozessstarts, im Lastbeleg mehr
 * als die Haelfte der Zeit einer Ablauf-Pruefung des Runners.
 */
function trackerSprichtFetch() {
  try {
    const { config: roh } = normalisiereConfig(JSON.parse(readFileSync(join(configWurzel(), ".claude", "workflow.config.json"), "utf-8")));
    return (roh.issueTracker ?? roh.provider) === "toolbox";
  } catch {
    return true;
  }
}

/** Die Achsen, die vor Proxy-Neustart und Config-Zwang antworten, mit ihrem Verteiler in board/pro.mjs. */
const FRUEHE_ACHSEN = Object.freeze({ pro: "dispatchPro", edition: "dispatchEdition" });

/**
 * Die Achsen, die ein Pro-Teil gleichen Namens tragen: `app` (Issue #1898, Plan #1895 A11),
 * `doctor` und `update` (Issue #2014, Plan #2008 A2).
 */
const PRO_ACHSEN = Object.freeze(["app", "doctor", "update"]);

/**
 * Die Achse `release` und ihr Pro-Teil `production` (Issue #2053, Plan #2038 A5): je Befehl die
 * Pro-Funktion, deren Meldung er in Community gibt, wie `edition gate hotfix` bzw. `rollback`.
 */
const RELEASE_FUNKTION = Object.freeze({
  state: "hotfix", target: "rollback", "check-return-point": "rollback", "checkout-return-point": "rollback",
  "record-rollback": "rollback",
  "record-hotfix": "hotfix", pending: "hotfix", verified: "hotfix", "attach-card": "hotfix",
});

/** Die Pro-Meldung zum Teil auf stdout und Exit 3, wie `edition gate <teil>`. */
function proMeldungAusgeben(teil, proMeldungText) {
  process.stdout.write(`${proMeldungText(teil)}\n`);
  process.exitCode = 3;
}

/**
 * Laedt den Pro-Teil einer Achse ueber `proLaden`. Fehlt er oder ist die Installation
 * Community, die Pro-Meldung und Exit 3, Rueckgabe `null`; das Projekt bleibt unveraendert.
 */
async function proTeilLaden(teil) {
  const { proLaden, proMeldungText } = await import("./board/pro.mjs");
  const modul = await proLaden(teil);
  if (modul === null) proMeldungAusgeben(teil, proMeldungText);
  return modul;
}

/**
 * Die Achse `pacer` (Issue #2443, Plan #2427 A8, A10): der Eintrag des Taktgebers im Zeitplan des
 * Betriebssystems, hinter dem Tor von `edition gate pacer`. Ohne den Pro-Teil die Pro-Meldung und
 * Exit 3, das Projekt bleibt unveraendert. Die Hauptdatei des Teils reicht `pacerBefehl` aus
 * kit/board/taktgeber-zeitplan.mjs weiter. Ohne Netz: Der Zeitplan liegt auf diesem Rechner.
 */
async function taktgeberZeitplan(command) {
  const teil = await proTeilLaden("pacer");
  if (teil === null) return;
  const { exit, ergebnis } = await teil.pacerBefehl(command, { repoRoot: configWurzel(), config: readWorkflowConfig() ?? {} });
  if (exit !== 0) abbruch(ergebnis.fehler);
  out(ergebnis);
}

/**
 * `pacer access` (Issue #3598, Plan #3581 E15): Fehlt dem Taktgeber ein eigener Zugang zur Tafel? Anders
 * als die uebrigen Befehle der Achse liest er die Tafel und laeuft darum nach dem Proxy-Neustart.
 */
async function taktgeberZugang() {
  const teil = await proTeilLaden("pacer");
  if (teil === null) return;
  const config = loadConfig();
  out(await teil.zugangLage(config.issueTracker === "toolbox" ? resolveTracker(config) : null));
}

/**
 * Die Achse `publish-run` (Issue #2711, Plan #2642, E9, E10): der Eintrag des Veroeffentlichungslaufs
 * im Zeitplan, alle 10 Minuten `night.mjs --publish-run --resume`. Hinter demselben Tor wie `pacer`:
 * Der Eintrag liegt im Pro-Teil des Taktgebers.
 */
async function laufZeitplan(command) {
  const teil = await proTeilLaden("pacer");
  if (teil === null) return;
  const { exit, ergebnis } = await teil.publishRunBefehl(command, { repoRoot: configWurzel() });
  if (exit !== 0) abbruch(ergebnis.fehler);
  out(ergebnis);
}

/**
 * Die Achse `publish-order` (Issue #3315, Plan #3293 E12): `publish-order status`, die Lage des offenen
 * Veroeffentlichungsauftrags fuer Skill und App, nur lesend. Pro-Teil `publish-order`; in Community das
 * Tor wie bei `pacer` mit dessen Pro-Meldung und Exit 3.
 */
async function auftragStatus(command) {
  const { proLaden, proMeldungText } = await import("./board/pro.mjs");
  const teil = await proLaden("publish-order");
  if (teil === null) return proMeldungAusgeben("pacer", proMeldungText);
  const { exit, ergebnis } = await teil.publishOrderBefehl(command, { repoRoot: configWurzel(), config: loadConfig() });
  if (exit !== 0) abbruch(ergebnis.fehler);
  out(ergebnis);
}

/**
 * Die Achse `intake` (Issue #3631, Plan #3395 E13): die Aufnahme einer Fundliste. Der Teil setzt den
 * Pro-Teil `audit` voraus; fehlt einer von beiden oder ist die Installation Community, die Pro-Meldung
 * und Exit 3, schon vor Proxy-Neustart und Config-Zwang.
 */
async function aufnahmeFrueh() {
  const { proVerfuegbar, proMeldungText } = await import("./board/pro.mjs");
  if (["intake", "audit"].every((teil) => proVerfuegbar(teil))) return false;
  proMeldungAusgeben("intake", proMeldungText);
  return true;
}

/** Die Antwort von `intake <befehl>`; dass der Teil da ist, hat `aufnahmeFrueh` geprueft. */
async function aufnahme(command, args) {
  const teil = await proTeilLaden("intake");
  if (!teil.INTAKE_BEFEHLE.includes(command)) unbekannterBefehl("intake", command);
  return teil.dispatchIntake(command, args, { env: process.env, wurzel: configWurzel(), config: loadConfig, tracker: () => resolveTracker(loadConfig()) });
}

/**
 * Die Achse `consolidate` (Issue #3741 bis #3744, Plan #3737 E17): das Aufraeumen des Backlogs, in Community wie
 * in Pro und mit wie ohne Aufsicht.
 */
async function aufraeumen(command, args) {
  const { CONSOLIDATE_BEFEHLE, dispatchConsolidate } = await import("./board/konsolidierung.mjs");
  if (!CONSOLIDATE_BEFEHLE.includes(command)) unbekannterBefehl("consolidate", command);
  return dispatchConsolidate(command, args, { wurzel: configWurzel(), config: loadConfig, tracker: () => resolveTracker(loadConfig()) });
}

/**
 * Die Achse `tracker` (Issue #3447, Plan #3442 E2, E3): `status` und `confirm` fuer die bestaetigte
 * Aufgabentafel, lokal und ohne Netz, darum vor Proxy-Neustart und Config-Zwang. Die Arbeit tut
 * `trackerBefehl` aus kit/board/tafel-bestaetigung.mjs; `confirm` fragt nur am Terminal des Menschen.
 */
async function trackerAntwort(command, zusatz) {
  const { trackerBefehl } = await import("./board/tafel-bestaetigung.mjs");
  const antwort = await trackerBefehl(command, zusatz, { cfg: readWorkflowConfig() ?? {} });
  fruehAusgeben("tracker", command, antwort);
}

/** Gibt `{ exit, stdout, stderr }` einer fruehen Achse aus; `null` heisst: diesen Befehl kennt sie nicht. */
function fruehAusgeben(achse, command, antwort) {
  if (antwort === null) return unbekannterBefehl(achse, command);
  if (antwort.stdout) process.stdout.write(`${antwort.stdout}\n`);
  if (antwort.stderr) process.stderr.write(`${antwort.stderr}\n`);
  process.exitCode = antwort.exit;
}

/**
 * Die Achse `reviewer` (Issue #3693, Plan #3687 E8, E9): die erlaubten Pruefprogramme dieses Rechners,
 * ohne Netz und ohne Tafel, darum ebenso frueh wie `tracker`. Die Arbeit tut `reviewerBefehl` aus
 * kit/board/pruefer-erlaubnis.mjs; gefragt wird nur am Terminal des Menschen.
 */
async function reviewerAntwort(command, zusatz) {
  const { reviewerBefehl } = await import("./board/pruefer-erlaubnis.mjs");
  fruehAusgeben("reviewer", command, await reviewerBefehl(command, zusatz, { wurzel: configWurzel() }));
}

/**
 * Die Achse `pacer` vor dem Proxy-Neustart. `access` liest die Tafel und braucht ihn: Dann `false`;
 * in Community antwortet auch dafuer schon hier das Tor (Issue #3598).
 */
async function taktgeberFrueh(command) {
  if (command === "access" && (await import("./board/pro.mjs")).proVerfuegbar("pacer")) return false;
  await taktgeberZeitplan(command);
  return true;
}

/** Die Befehle der Achse `issue`, die nur Laeufen ohne Aufsicht dienen (Issue #3910, Plan #3905 E6). */
const LAUF_BEFEHLE = Object.freeze(["start-request", "run-state"]);

/**
 * Das Tor `runner` vor den Befehlen aus `LAUF_BEFEHLE`: in Community die Pro-Meldung und Exit 3, bevor
 * die Tafel gelesen ist — Karte und Kommentare bleiben unberuehrt. In Pro antwortet der Befehl selbst.
 * `KIT_RUNNER_CALL` setzt allein der Runner an seinen eigenen Aufrufen (`boardAufruf` in
 * kit/night/grundlagen.mjs): Er arbeitet bis Issue #3912 auch in Community und schreibt seinen Laufstand.
 */
async function laufBefehlFrueh(command) {
  if (!LAUF_BEFEHLE.includes(command) || process.env.KIT_RUNNER_CALL === "1") return false;
  const { ausgabe, proMeldungText } = await import("./board/pro.mjs");
  if (ausgabe({ wurzel: configWurzel() }) !== "community") return false;
  proMeldungAusgeben("runner", proMeldungText);
  return true;
}

/** Die Achsen, die ohne Netz und ohne Tafel antworten; sie nehmen ihre Argumente roh. */
const LOKALE_ACHSEN = Object.freeze({ tracker: trackerAntwort, reviewer: reviewerAntwort });

/** Die Achsen, deren Tor frueh antwortet und deren uebrige Befehle die Tafel lesen. */
const ACHSEN_MIT_TOR = Object.freeze({ pacer: taktgeberFrueh, intake: aufnahmeFrueh, issue: laufBefehlFrueh });

/**
 * Antwortet fuer die Achsen vor Proxy-Neustart und Config-Zwang; `true`, wenn eine geantwortet hat.
 *
 * `pro run` reicht seine Argumente roh an die Auswertung weiter, die selbst entscheidet, was
 * sie braucht — so bleibt der Aufruf byte-gleich zum direkten (Issue #1855, Plan #1853 E2).
 * Ebenso `edition` (Issue #1867, Plan #1866 E4): ohne Netz und ohne Config-Zwang, damit
 * Skripte das Tor fragen koennen, bevor sie eine Pro-Funktion starten. Ebenso `app`, ohne Netz.
 * `doctor` und `update` brauchen das Netz; ist ihr Teil nicht verfuegbar, antworten sie hier
 * mit der Pro-Meldung, ohne Neustart fuer den Proxy (Issue #2014). Ebenso `release` ohne den
 * Pro-Teil `production` (Issue #2053).
 */
async function fruehAntworten(argv) {
  if (argv[0] === "app") {
    const app = await proTeilLaden("app");
    if (app !== null) await app.dispatchApp(argv[1], argv.slice(2), HELP);
    return true;
  }
  if (argv[0] === "release") {
    const { proVerfuegbar, proMeldungText } = await import("./board/pro.mjs");
    if (proVerfuegbar("production")) return false;
    proMeldungAusgeben(RELEASE_FUNKTION[argv[1]] ?? "hotfix", proMeldungText);
    return true;
  }
  if (Object.hasOwn(ACHSEN_MIT_TOR, argv[0])) return ACHSEN_MIT_TOR[argv[0]](argv[1]);
  if (argv[0] === "publish-run") {
    await laufZeitplan(argv[1]);
    return true;
  }
  if (Object.hasOwn(LOKALE_ACHSEN, argv[0])) {
    await LOKALE_ACHSEN[argv[0]](argv[1], argv.slice(2));
    return true;
  }
  if (PRO_ACHSEN.includes(argv[0])) {
    const { proVerfuegbar, proMeldungText } = await import("./board/pro.mjs");
    if (proVerfuegbar(argv[0])) return false;
    proMeldungAusgeben(argv[0], proMeldungText);
    return true;
  }
  if (!Object.hasOwn(FRUEHE_ACHSEN, argv[0])) return false;
  const teil = await import("./board/pro.mjs");
  if (argv[0] === "edition") teil.dispatchEdition(argv[1], argv.slice(2), HELP, { version: KIT_VERSION });
  else await teil[FRUEHE_ACHSEN[argv[0]]](argv[1], argv.slice(2), HELP);
  return true;
}

/**
 * Die Achsen `doctor` und `update`, Pro-Teile seit Issue #2014: geladen ueber `proLaden`, in
 * Community die Pro-Meldung. Beide antworten vor jedem Config-Zwang.
 */
async function doctorOderUpdate(argv, command, args) {
  const teil = await proTeilLaden(argv[0]);
  if (teil === null) return;
  if (argv[0] === "doctor") {
    // Fehlt die Config, prueft doctor die Gruppen, die keine brauchen, statt ueber loadConfig()
    // abzubrechen (Issue #1777, Plan #1767 E21). Nur `--report` wirkt; jedes andere Argument
    // bleibt wirkungslos (Plan #1889 E15).
    process.exit(await teil.doctorAusfuehren({ config: teil.configLesen(), kitVersion: KIT_VERSION, bericht: argv.slice(1).includes("--report") }));
  }
  // Die Kopie fragt nur das Netz (Issue #1845, Plan #1830 E3).
  await teil.dispatchUpdate(command, { ...args, kitVersion: KIT_VERSION });
}

/**
 * Die Achse `release` (Issue #2053, Plan #2038 A5), Pro-Teil `production`: in Community hat schon
 * `fruehAntworten` mit der Pro-Meldung geantwortet. Daneben `doctor` und `update`.
 */
async function proAchse(argv, command, args) {
  if (argv[0] !== "release") return doctorOderUpdate(argv, command, args);
  const teil = await proTeilLaden("production");
  if (teil !== null) out(teil.dispatchRelease(command, args, { config: readWorkflowConfig() ?? {}, hilfe: HELP, cwd: configWurzel() }));
}

/**
 * Die Achse `config` (Issue #2110, Plan #2102 A12, A16): `strictness` liefert die Strenge, wie
 * Skills und Sitzungsstart sie lesen — aus `strengeVorgaben` und `strengeZeile`, nach dem Muster
 * von `edition show`. Die Datei traegt englische Namen; die Ableitung erwartet die deutschen.
 */
async function configAntwort(command) {
  if (command !== "strictness") unbekannterBefehl("config", command);
  const { strengeVorgaben, strengeZeile } = await import("./board/strenge.mjs");
  const roh = readWorkflowConfig() ?? {};
  const { strenge, abweichungen, pushUmfang, mutation, guete, sicherheit, codeReview, pruefer, auslieferungNachholen } =
    strengeVorgaben(normalisiereConfig(roh).config);
  const vorgaben = { pushUmfang, mutation, guete, sicherheit, codeReview, pruefer, auslieferungNachholen };
  return { strenge, vorgaben, abweichungen, zeile: strengeZeile({ strenge }, projektSprache(roh)) };
}

/**
 * Die Achse `operating-model` (Issue #3838, Plan #3837 E1), ohne Unterbefehl und ohne Board: Anstoss
 * und Ort des Projekts aus derselben Funktion wie die Auskunft in den Einstellungen der App. Die
 * Zustimmung zum Veroeffentlichen von selbst kommt aus dem letzten Befund des Taktgebers (Issue #4012).
 */
async function betriebsweiseAntwort() {
  const [{ betriebsweise, dauerzustimmungAus }, { rechnerErmitteln }, { ausgabe }] = await Promise.all([
    import("./board/betriebsweise.mjs"), import("./board/rechner.mjs"), import("./board/ausgabe.mjs"),
  ]);
  const roh = readWorkflowConfig() ?? {};
  const wurzel = configWurzel();
  let inhalt = null;
  try {
    inhalt = readFileSync(join(wurzel, ".claude", "publish-auto.json"), "utf-8");
  } catch { /* Ohne lesbare Datei gibt es keinen Befund. */ }
  return betriebsweise({
    config: normalisiereConfig(roh).config,
    rechner: rechnerErmitteln({ repoRoot: wurzel, anlegen: false }),
    fassung: ausgabe({ wurzel }),
    sprache: projektSprache(roh),
    dauerzustimmung: dauerzustimmungAus(inhalt),
  });
}

async function main() {
  const argv = process.argv.slice(2);

  if (await fruehAntworten(argv)) return;

  // Hinter einem Proxy (Sandbox von Claude Code) erreicht Nodes fetch das Board nur mit
  // NODE_USE_ENV_PROXY=1 beim Start (Issue #998). Hilfe und --version brauchen kein
  // Netz und sind darum schon beantwortet (auskunftOhneTeile). Ein Tracker ohne fetch
  // braucht den Neustart ebenso wenig (Issue #1259) — ausser `doctor`: Er holt die
  // veroeffentlichte Fassung des Kits per fetch, gleich welcher Tracker (Plan #1767 E9),
  // ebenso `update` (Plan #1830 E3).
  if (proxyNeustartNoetig(process.env) && (argv[0] === "doctor" || argv[0] === "update" || trackerSprichtFetch())) {
    const kind = spawnSync(process.execPath, [...process.execArgv, ...process.argv.slice(1)], {
      stdio: "inherit",
      env: { ...process.env, NODE_USE_ENV_PROXY: "1" },
    });
    process.exit(kind.status ?? 1);
  }

  const [axis, command, ...rest] = argv;
  altnamenAbweisen(axis, command, rest);
  const args = parseArgs(rest);

  if (axis === "doctor" || axis === "update" || axis === "release") {
    await proAchse(argv, command, args);
  } else if (axis === "issue") {
    await issueAchse(command, args);
  } else if (axis === "code") {
    await dispatchCode(command, args);
  } else if (axis === "issue-review") {
    await dispatchIssueReview(command, args, HELP);
  } else if (axis === "context") {
    await dispatchKontext(command, args);
  } else if (axis === "nightrun") {
    await dispatchNightrun(command, args, HELP);
  } else if (axis === "session") {
    await dispatchSitzung(command, args, HELP);
  } else if (axis === "hook") {
    await dispatchHook(command, HELP);
  } else if (axis === "scenarios") {
    await dispatchSzenarien(command);
  } else if (axis === "pacer") {
    await taktgeberZugang();
  } else if (axis === "publish-order") {
    await auftragStatus(command);
  } else {
    antworten(await antwortAchse(axis, command, args));
  }
}

/** Schreibt eine Antwort: JSON, und einen Text, wie er ist — `intake overview` und `create` (Issue #3632, #3635). */
function antworten(antwort) {
  if (typeof antwort === "string") process.stdout.write(`${antwort}\n`);
  else out(antwort);
}

/**
 * Die Achsen, deren Antwort ein JSON auf stdout ist: `config`, `intake`, `consolidate`, `notice`, `names`, `overview` und `operating-model`; jede andere
 * weist den Aufruf nach der Hilfe ab. Ein eigener Verteiler, damit `main` flach bleibt.
 */
async function antwortAchse(axis, command, args) {
  if (axis === "config") return configAntwort(command);
  if (axis === "intake") return aufnahme(command, args);
  if (axis === "consolidate") return aufraeumen(command, args);
  if (axis === "notice") {
    // Die Sammelmeldung je Lauf (Issue #2882): Eintraege sammeln und am Ende schreiben. Nur
    // flush braucht das Board; add schreibt allein die Ablage des Laufs.
    const { dispatchNotice } = await import("./board/sammelmeldung.mjs");
    const tracker = command === "flush" ? resolveTracker(loadConfig()) : null;
    return dispatchNotice(command, args, { tracker, root: configWurzel() });
  }
  if (axis === "names") {
    // Achse ohne Unterbefehl (Issue #1558): die festen Zeilen in der Projektsprache.
    const language = projektSprache(readWorkflowConfig());
    return { language, lines: festeZeilen(language), contract: vertragWoerter(language), delivery: meldungWoerter(language), begriffe: BEGRIFFE[language] };
  }
  if (axis === "overview") {
    // Achse ohne Unterbefehl wie `names` (Issue #3001, Plan #2999 E3): das Gesamtbild im
    // Projektverzeichnis, ohne Netz und ohne Board. Es ist der Pro-Teil `foundations` (Issue #3914):
    // Ohne ihn eine leere Zeile und Exit 0 statt der Pro-Meldung, damit die Planung weiterlaeuft.
    const { ausgabe, proLaden } = await import("./board/pro.mjs");
    const teil = await proLaden("foundations");
    if (teil === null) return { ausgabe: ausgabe({ wurzel: configWurzel() }), zeile: "" };
    return teil.gesamtbild(configWurzel(), projektSprache(readWorkflowConfig()));
  }
  if (axis === "operating-model") return betriebsweiseAntwort();
  process.stdout.write(HELP);
  return abbruch(t("unbekannteAchse", { achse: axis, erwartet: ACHSEN.join(" | ") }));
}

// Nur als CLI ausfuehren, nicht beim Import (z. B. durch die node:test-Suite, #135).
// realpathSync statt resolve: Node loest fuer import.meta.url Symlinks auf (macOS:
// /var -> /private/var), ein nur normalisierter argv[1] wuerde dann nie matchen (#146).
// Eine Funktion, weil die Antwort schon am Dateianfang gebraucht wird (auskunftOhneTeile).
function alsCliGestartet() {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(process.argv[1]) === fileURLToPath(import.meta.url);
  } catch {
    return false; // argv[1] nicht aufloesbar -> kein CLI-Start
  }
}

if (runAsCli) {
  try {
    await main();
  } catch (err) {
    const prefix = t(err instanceof BoardError ? "fehler" : "unerwarteterFehler");
    process.stderr.write(`${prefix}: ${err.message}\n`);
    process.exit(1);
  }
}

