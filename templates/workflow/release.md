<!-- SPDX-License-Identifier: MIT -->
# Kapitel release — Pflichtchecks vor Push und Merge

Was nicht als Pro gekennzeichnet ist, gehört zu Community.

## Pflichtchecks vor Push

<!-- rule: R-affected-checks-green -->

Alle **betroffenen** `buildChecks` aus der Config laufen gruen; unberuehrte Bereiche werden mit Nachweis ausgelassen. Rote Checks blockieren den Push weiterhin mechanisch. Bei UI-Aenderungen: Dev-Server starten, Golden Path und mindestens einen Edge Case manuell pruefen. Wenn ein Check nicht lokal ausfuehrbar ist: im Abschlussbericht vermerken, nicht verschweigen.

<!-- rule: R-checks-staged -->

**Die Pruefungen laufen gestaffelt:** Jede traegt eine Stufe — `paket` beim Abschluss eines Arbeitspakets, `push` vor dem Veroeffentlichen, `merge` vor der Freigabe; ohne Angabe gilt `paket`. Eine spaetere Stufe laeuft an der frueheren **nicht mit** (eine Pruefung der Stufe `push` bleibt beim Abschluss eines Arbeitspakets aus), und `push` faehrt die **Vorgaengerstufe** mit (`push` fuehrt `paket` und `push` aus). `merge` prueft nur, was `push main` nicht geprueft hat, denn es gibt nie ein `merge production` ohne vorheriges `push main`: die Stufe `merge` immer, die Paketstufe nach Bereichen ueber die Release-Dateien, die Stufe `push` nicht.

<!-- rule: R-no-mandatory-check-dropped -->

**Keine Pflichtpruefung entfaellt damit aus dem Gesamtprozess**; sie laeuft nur zu dem Zeitpunkt, an dem ihr Ergebnis zaehlt, und nicht zweimal fuer denselben Stand. Welche Pruefung in welche Stufe gehoert, entscheidet das Projekt. Die Stufe einer Pflichtpruefung (`stage`) ist dabei etwas anderes als die Pruefstufen des Reviews (`reviewStages`) und als die Stufen der Kette: Sie sagt, *wann* geprueft wird, nicht wie gruendlich gelesen und nicht welcher Abschnitt eines unbeaufsichtigten Laufs dran ist.

<!-- rule: R-quality-measurement -->

**Eine** seiner Pruefungen darf ein Projekt ausserdem als **Guetemessung** benennen (`quality` mit `pattern` und `marker`): Sie misst, wie viele absichtlich eingebauten Fehler die Tests bemerken. Liegt der gemessene Anteil unter der Marke, **wird das gemeldet und haelt nicht an** (W3): ein Eintrag mit Marke und gemessenem Anteil und den Wegen „beheben“ oder „Marke anheben“, der Lauf geht weiter (Regel `R-halt-groups`, Gruppe 2) — kein neuer Stop-Punkt, keine persoenliche Marke (die Marke gilt teamweit, eine Abweichung in `workflow.config.local.json` bleibt unwirksam). Die Marke zu senken bleibt ein Absenken der Strenge. **Ohne Benennung gibt es weder Messung noch Marke noch Eintrag.**

<!-- rule: R-collect-all-findings -->

**Integrationslauf und Pruefung vor dem Veroeffentlichen sammeln alle Funde.** Eine rote Pruefung beendet dort weder die Vorphase noch die folgende Phase, jede Pruefung bekommt ein Ergebnis, bis die Obergrenze erreicht ist; beim ersten Rot hoert nur der Lauf mit `--finish`, mit `--hotfix` und an der Paketstufe ohne Integrationslauf auf.

<!-- rule: R-repair-cards -->

**Ein roter Lauf legt die Reparaturkarten selbst im Backlog an**, alle auf einmal ueber `node .claude/kit/board.mjs issue repair`: je Ursache eine Karte, eine schon offene Karte derselben Ursache bekommt statt einer zweiten einen Kommentar, und ein Fund an der Umgebung wird ein Handgriff statt einer Karte. Eine Ursache ist das rote Pruefkommando zusammen mit der roten Testdatei, wenn der Fund eine nennt, sonst das Kommando allein; Zeilennummern und Zeiten gehoeren nie dazu. So gruppieren `issue repair` und die Pruefung je Karte gleich. Die Karte nennt alle Verursacher, auch aus verschiedenen Plaenen, und traegt je Plan eine Zeile `Plan: Issue #N`; ihr Titel nennt keinen Plan. Die Zeile `Fall:` sagt, ob die rote Stelle laut `### Festgeschriebenes Verhalten` absehbar war (Regel `R-pinned-behavior`): `fehlte im Plan (Plan #M)`, `im Plan, keiner Karte zugeordnet (Plan #M)`, `zugeordnet an #N, nicht erledigt (Plan #M)`, `nicht bestimmbar` oder `kein Plan mit Verhaltensaenderung`. Entsteht zu einer Ursache, deren Karte beiseitegelegt wurde (Regel `R-repair-loop`), wieder eine Karte, traegt sie die Zeile `Frühere Karte: #N`. Die Integrationslaeufe — in Pro der des Runners, dazu der interaktive mit `issue repair --summary` aus `checks.mjs run --integration` — bleiben bei einer Karte je Ursache und Plan und sperren den Plan (#1964). Den Integrationslauf und `push main` liest `issue repair --summary <datei>` aus der Zusammenfassung des Laufs. Im Build-Dienst legt nicht der Build-Job die Karten an, sondern wer sein Urteil liest — in Pro der Runner nach der Vorbereitung und die Sitzung von `push main` —, ueber `issue repair --ci <sha>` aus dem Protokoll der roten Jobs. Nach Ready zieht diese Karten der Mensch, das GO fuer die Reparatur bleibt bei ihm; die Ausnahme bleiben in Pro die Reparaturkarten mit `kit:repair` aus der Pruefung je Karte (Schritt 4). Das weicht bewusst ab von #1964, PO-Antwort 5 (bei rotem Build-Dienst keine Karte) und PO-Antwort 6 (interaktiv loest allein der Mensch den Integrationslauf aus), und von #1827, PO-Antwort 2 (keine Karte durch den Runner bei Rot im Build-Dienst); entschieden hat das die fachliche Quelle #2079 mit Antwort 1 und Kriterium 8 (Plan #2087, A1, A4, A5, A11).

<!-- rule: R-full-run-before-push -->

**Der volle Lauf vor `push main` findet lokal statt, es sei denn, das Projekt verlegt ihn mit `pushCheck` in seinen Build-Dienst** — dann pusht `/push-main` zuerst auf einen Pruefzweig und `mainBranch` erst, wenn der Build-Dienst gruen meldet; die Pflicht ist an beiden Orten dieselbe. Hat das Projekt den Schutz eingerichtet, weist der Code-Host ungepruefte Staende auf `mainBranch` ab; am Schutz vorbei kommt nur der Inhaber ueber `/push-main notfall`, nach gruenem vollem lokalem Lauf. **Pro.** Im Fernbetrieb stoesst statt der getippten Phrase `push main` die Freigabe am Board diesen Lauf an, fuer genau den freigegebenen Commit (Regel `R-remote-approval`); die Pflicht bleibt dieselbe.

<!-- rule: R-push-stage-commit -->

**Die Push-Stufe laeuft beim `push main` oder in der Vorbereitung der Kette für genau den Commit, den `push main` unverändert übernimmt; in Pro mit Build-Dienst läuft sie in der Prüfung je Karte, deren grün geprüften Commit `push main` unverändert veröffentlicht, sonst im Build-Dienst beim `push main` auf dem Prüfzweig.** Kein Commit ohne gruenen Nachweis, keine Uebernahme eines roten oder geaenderten Stands: `push main` uebernimmt eine Vorbereitung der Kette (`.claude/push-vorbereitung.json`) nur mit dem Ergebnis gruen oder gruen mit offener Pruefung und nur, solange `mainBranch`, `origin/<mainBranch>` und der vorbereitete Commit unveraendert stehen; sonst prueft es vollstaendig wie ohne Vorbereitung. Was in der Vorbereitung offen blieb, holt `push main` nach. Die Vorbereitung der Kette gehoert zu Pro.

<!-- rule: R-red-check-retried-once -->

**Eine rote Pruefung wird einmal wiederholt — nur dort, wo ihr Ergebnis entscheidet:** Faehrt der Lauf mit `--finish <kartennummer>` (Abschluss eines Arbeitspakets) oder mit `--retry` (Pruefung vor `push main` und `merge production`), wiederholt `checks.mjs` jede rote Pruefung genau einmal auf demselben Stand, nur diese und nicht den ganzen Lauf; gruen danach ist bestanden, steht als `Gewackelt:`-Zeile im Bericht und wird ohne Frage ein Eintrag der Sammelmeldung (Regel `R-halt-groups`, Gruppe 2); rot auch bei der Wiederholung bleibt rot (Gruppe 4). Waehrend der Umsetzung, in einem Prueflauf von Hand und im Commit-Gate gibt es keine Wiederholung; was die Pruefung je Karte im Build-Dienst wiederholt, sagt Regel `R-card-check-keeps-green`. Ist ein Lauf der Paketstufe rot und `formatFixCommand` gesetzt, faehrt `checks.mjs run` den Fix einmal und einen zweiten Durchgang; das ist keine Wiederholung im Sinn von `--retry`.

<!-- rule: R-security-check-before-push -->

**Vor jedem `push main` laeuft von selbst die Sicherheitspruefung** — in Community wie in Pro, auf dem lokalen Weg, ueber den Build-Dienst und auf dem Notfallweg. Nach dem gruenen Prueflauf und vor dem Commit liest ein Modell die Aenderungen, die hinausgehen (`git diff <anker>...HEAD`, Anker ist `git merge-base HEAD origin/<mainBranch>`), mit der Pruefrolle `sicherheit` — derselbe Pruefer wie bei `/kit-review` (`reviewModel` oder `reviewCommand`), hoechstens 10 Minuten. Das Ergebnis wertet das Kit aus, nicht die Sitzung. **Ein Befund KRITISCH haelt den Push an** wie eine rote Pflichtpruefung: kein Commit, kein Push; fuer unveraenderte Teile des Kits gilt Regel `R-security-kit-parts`. Befunde WICHTIG und HINWEIS stehen im Ergebnis des Pushs und halten nicht an. **Faellt die Pruefung aus** — keine auswertbare Antwort, Zeitgrenze ueberschritten, zu viel Material —, haelt der Push ebenfalls an und fragt; nur ein ausdrueckliches Ja des Menschen veroeffentlicht ohne Sicherheitspruefung, und das steht im Ergebnis des Pushs. **Je Befund KRITISCH oder WICHTIG zum Projekt liegt danach eine `[Task]`-Karte mit dem Label `kit:security-finding` im Backlog** mit dem Befund im Wortlaut und der Verursacher-Karte; derselbe Befund bei einem spaeteren Push bekommt einen Kommentar an der offenen Karte statt einer zweiten, und keine Karte geht von selbst nach Ready, außer nach Regel `R-pacer-follow-ups`. Das Ergebnis einer Vorbereitung der Kette (Pro) uebernimmt `push main` nur gruen und fuer genau den geprueften Stand. **Pro.** Unmittelbar vor dem Push liest das Code-Review nach Regel `R-card-code-review` den Stand, der hinausgeht, auf dem Weg ueber `publish-state` wie auf dem vollen Weg (`/push-main full`) gleich, ueber `worktree.mjs code-review-run`. Anhalten laesst es nur ein geltender Fund KRITISCH der Art Sicherheit oder ohne erkennbare Art der festen Artenliste: Dann veroeffentlicht nur das ausdrueckliche Wort des Menschen, ohne Menschen endet `push main` ohne Push. Jeder andere Fund KRITISCH, auch einer der Auftragstreue, und ein Ausfall werden gemeldet: ein Eintrag, kein Halt, keine Frage, und das Ergebnis des Pushs nennt den Stand als ohne gruenes Code-Review veroeffentlicht. Laeuft es nach der Strenge nicht, haelt nichts an, und der Bericht nennt den Grund. **Ausnahme im Veröffentlichungslauf (Pro):** Dort laeuft die Sicherheitspruefung immer vor dem Veroeffentlichen, auch in einer Strenge, die sie sonst vor die Auslieferung legt, und veroeffentlicht wird nur, wenn die Sicherheitspruefung am Endstand `gruen` ist und das Code-Review nicht anhaelt; `entfallen` und ein Ausfall der Sicherheitspruefung genuegen nicht, weil das Wort des Menschen fehlt (Regel `R-publish-run`).

<!-- rule: R-security-kit-parts -->

**Unveraenderte Teile des Kits sind kein Befund zum Projekt.** Unveraenderte Dateien des Kits (Inhalt gleich dem Lieferstand der eingerichteten Fassung) gehoeren nicht zum Material der Sicherheitspruefung. Ein Befund KRITISCH oder WICHTIG an einem unveraenderten Teil des Kits (Datei oder Eintrag des Kits in einer Einstellungsdatei) wird eine `[Human]`-Karte mit einem Text an den Anbieter, haelt nichts an und entsteht nicht neu, solange eine Karte mit demselben Titel in irgendeiner Spalte oder im Archiv steht. Ein veraenderter Teil des Kits und alles Projekteigene sind Befunde zum Projekt; ohne lesbaren Lieferstand der eingerichteten Fassung ist alles Projekt. Ein einzelnes Stueck Material ueber der Grenze ist der Ausfall „zu viel Material“ mit Grund und naechstem Schritt und haelt an. `node .claude/kit/worktree.mjs push --to main` uebertraegt nur mit gruenem Nachweis fuer den Baum des Commits oder nach dem ausdruecklichen Wort des Menschen (`--with-human-word`); der harte Schutz bleibt der Schutz des Hauptzweigs beim Code-Host.

<!-- rule: R-hotfix-checks-after-delivery -->

**Pro.** **Ausnahme beim Hotfix: Pruefungen erst nach der Auslieferung.** Die Regel, dass jede Pflichtpruefung vor der Freigabe laeuft, hat genau eine Ausnahme, den Hotfix (`hotfix production`). Vor seiner Auslieferung laufen die Tests, die der Fix schreibt oder aendert, der volle Testlauf des Projekts, die Mutationspruefung ueber die geaenderten Zeilen, die Sicherheitspruefung und jede weitere Pflichtpruefung ohne `deferOnHotfix`; ein roter Lauf haelt den Hotfix an wie jeden anderen Weg. Die Pruefungen mit `deferOnHotfix`, die statische Analyse und das Review laufen erst nach der Auslieferung, und der nächste `push main` holt sie nach. Bis dahin ist der Hotfix als „verkürzt geprüft“ ausgewiesen. **Verschoben, nicht erlassen:** Auch beim Hotfix entfaellt keine Pruefung aus dem Gesamtprozess; wird eine nachgeholte Pruefung rot, haelt der regulaere Weg an wie bei jeder roten Pflichtpruefung.

---

## Strenge (strictness)

<!-- rule: R-strictness -->

Jedes Projekt hat genau eine Strenge, festgelegt im Feld `strictness` der Config: `light` (Leicht, fuer Ideen, Prototypen und Experimente), `normal` (Normal, fuer ein gewoehnliches Projekt) oder `strict` (Streng, fuer Projekte mit hohem Sicherheitsanspruch). Ohne Angabe gilt `normal`. Die Strenge bestimmt, **welche** Pruefungen vor dem Veroeffentlichen (`push main`) und vor der Auslieferung (`merge production`) laufen; wie schnell sie laufen, bestimmt der Projekttyp. Was sie vorgibt, leitet das Kit an genau einer Stelle ab; kein Skill traegt eine eigene Auslegung.

<!-- rule: R-strictness-invariants -->

**In jeder Strenge gleich:** Test-First, die Pruefungen beim Abschluss eines Arbeitspakets (`checks.mjs run --finish`, nur die beruehrten Bereiche), die drei Stop-Punkte, das Fertig-Setzen durch den Menschen und die Schutzregeln. Die Strenge wechselt nie von selbst.

<!-- rule: R-strictness-table -->

| Strenge | vor dem Veroeffentlichen (`push main`) | vor der Auslieferung (`merge production`) |
| --- | --- | --- |
| `light` | die Pruefungen der Paket- und Push-Stufe nur ueber die Bereiche, die seit dem letzten Veroeffentlichen beruehrt wurden (`always`-Pruefungen laufen); kein Mutationstest, keine Sicherheitspruefung, kein Code-Review (Pro), kein voller Lauf. Fachplan und Plan prueft je ein Pruefer statt zwei. | zuerst das Nachholen: `checks.mjs run --stage push --catch-up` faehrt den vollen Umfang ueber den ganzen Stand mit Mutationstest, dazu die Sicherheitspruefung ueber alles seit der letzten Auslieferung, beides haltend wie in `normal`; danach die Merge-Stufe wie immer |
| `normal` | voller Lauf wie gewohnt; ein eingerichteter Mutationstest laeuft und berichtet; die Sicherheitspruefung laeuft vor jedem Veroeffentlichen, in Pro dazu unmittelbar davor das Code-Review (Regel `R-card-code-review`); eine benannte Guetemessung meldet, wenn sie unter ihrer Marke liegt | die Merge-Stufe wie gewohnt |
| `strict` | alles aus `normal`, dazu misst der Mutationstest gegen die Marke, die das Projekt in `mutationQuality` gesetzt hat, und meldet, wenn er darunter liegt; ein Mutationstest ohne auswertbares Ergebnis wird als Ausfall gemeldet. Fehlen Mutationstest, Marke oder Guetemessung, nennt der Lauf die Luecke in einer eigenen Zeile | die Merge-Stufe wie gewohnt |

Guetemarke, Mutationsmarke und Quality Gate halten in keiner Strenge an: Eine verfehlte Marke wird ein Eintrag, der Lauf geht weiter (Regel `R-halt-groups`, Gruppe 2). Die Strenge bestimmt weiter, welche Pruefungen laufen; ihre Schalter bleiben, damit eine mildere Einstellung als Absenken erkannt wird.

<!-- rule: R-strictness-postponed -->

**Verschoben, nicht erlassen.** `light` laesst vor dem Veroeffentlichen weg, was vor der Auslieferung nachgeholt wird; aus dem Gesamtprozess entfaellt keine Pruefung, und die Mechanik aus „Pflichtchecks vor Push" bleibt hart: Ein roter Nachhol-Lauf und ein Befund KRITISCH der Sicherheitspruefung halten `merge production` an.

<!-- rule: R-strictness-overrides -->

**Einstellungen uebersteuern die Strenge einzeln.** Ein eigener Block `reviewStages` legt die Pruefer fest, auch in `light`; ein eigener `quality`-Eintrag legt die Guetemessung fest. Ausgenommen sind Mutationstest und Sicherheitspruefung in `light`: Ein eingerichteter `mutationCommand` schaltet sie dort nicht wieder ein, das tut nur ein Eintrag im Block `strictnessOverrides`. Ebenso schaltet in Pro allein `strictnessOverrides.codeReview` (`an` oder `aus`) das Code-Review abweichend von der Strenge; `aus` in Normal oder Streng ist ein Absenken. Jede Abweichung von der Strenge nennt das Kit beim Veroeffentlichen.

<!-- rule: R-strictness-raise-full-run -->

**Ein Aufstieg verlangt einen vollen Lauf.** Ist die Strenge seit dem letzten Veroeffentlichen gestiegen, faehrt der naechste `push main` den Umfang von `--catch-up` in der neuen Strenge, bevor er veroeffentlicht. Ein Abstieg gilt sofort und wird mit Datum und Urheber vermerkt (Zeile `Strenge: <alt> -> <neu> (<Urheber>)` in der Commit-Nachricht).

<!-- rule: R-hotfix-ignores-strictness -->

**Der Hotfix liest die Strenge nicht.** `hotfix production` (Pro) prueft in jeder Strenge, was im Abschnitt „Pflichtchecks vor Push" unter der Ausnahme beim Hotfix steht; `checks.mjs run --hotfix` uebergeht die Strenge.

<!-- rule: R-only-human-lowers-strictness -->

**Nur der Mensch senkt die Strenge.** Absenken heisst: `strictness` milder stellen oder eine Einstellung abschwaechen, die eine von der Strenge verlangte Pruefung traegt — eine Pruefung aus `buildChecks` entfernen, `mutationCommand` leeren, eine Marke (`quality.marker`, `mutationQuality.marker`) senken, Pruefer in `reviewStages` verringern oder in `strictnessOverrides` etwas abschalten. Eine Sitzung der KI und ein automatischer Lauf senken nie: Der Hook weist einen Schreibzugriff auf `.claude/workflow.config.json` ab, der absenkt, und das Commit-Gate weist unbeaufsichtigt (`KIT_AGENT_MODEL` gesetzt) jeden Commit ab, der absenkt; interaktiv laesst es ihn nur mit der `Strenge:`-Zeile durch. Die Einstellungs-Oberflaeche und die App verlangen fuer das Absenken eine Bestaetigung, nie ueber ein Argument. Anheben darf jeder. Wer als KI meint, die Strenge sei zu hoch, schreibt das in den Bericht; die Entscheidung bleibt beim Menschen.

---

## Worktree der Schritte 7 und 8

<!-- rule: R-release-worktree -->

**Schritt 7 und 8 laufen in einem eigenen Worktree.** `/push-main` und `/merge-production` erzeugen ihre Release-Dateien, fahren ihren Prueflauf und committen nicht im Haupt-Working-Tree, sondern in einem frischen Worktree ausserhalb des Repos (`node .claude/kit/worktree.mjs create --prefix release`, derselbe Weg wie beim Worktree der Kette). Der Worktree zum Veroeffentlichen (Praefixe `release` und `vorbereitung`, also auch der von `merge production`) liegt fest unter `~/.cache/claude-workflow-kit/worktrees/<projekt>-<kennung>/` (die Kennung leitet sich aus dem Pfad des Projekts ab und trennt gleichnamige Projekte), in der Sandbox und ohne am selben Ort, ohne Einstellung; alle uebrigen Worktrees bleiben im Temp-Verzeichnis. Holen und Uebertragen laufen ueber `node .claude/kit/worktree.mjs fetch` und `node .claude/kit/worktree.mjs push` (Ziel nur `main`, `check-branch` — der eigene Pruefzweig der Pruefung je Karte — oder `full-check-branch` — `pushCheck.branch` fuer den vollen Lauf ueber den Build-Dienst, getrennt von den Pruefzweigen je Rechner —, nie `productionBranch`, nie `--force`, Loeschen nur mit `--lease`), die die Einrichtung von der Sandbox ausnimmt; `worktree.mjs in` bleibt in der Sandbox. Findet ein solcher Schritt einen `pre-push`- oder `reference-transaction`-Hook des Projekts, weist er ab, und der Skill nimmt den bisherigen `git`-Aufruf in der Sandbox; danach pushen sie von dort und bauen ihn wieder ab, auch nach einem roten Lauf. Der Grund ist die Gleichzeitigkeit: Im Haupt-Tree kann in Pro unter Variante B die Umsetzungsstufe des Runners bauen, und zwei Laeufe in einem Baum vermischen ihre Dateien — der Release-Prueflauf saehe fremde, halbfertige Arbeit, und der Runner fand die Release-Dateien als unkommittierte Reste und stoppte hart. `/merge-production` setzt dabei auf `origin/<mainBranch>` auf, denn veroeffentlicht wird, was gepusht ist; `/push-main` auf dem lokalen `<mainBranch>`, im Worktree auf `origin/<mainBranch>` rebased. Das lokale `<mainBranch>` zieht der Skill danach nur nach, wenn keine Sperre des Runners liegt und der Haupt-Tree sauber ist — sonst gibt er das Kommando aus. **Pro.** Im Fernbetrieb tritt an die Stelle von `push main` und `merge production` eine einzige Freigabe des Kunden am Board, gebunden an den freigegebenen Commit; ein abweichender Stand wird abgewiesen (Regel `R-remote-approval`). Worktree und Prueflauf bleiben, wie sie hier stehen.
