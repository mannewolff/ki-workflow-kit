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

**Eine** seiner Pruefungen darf ein Projekt ausserdem als **Guetemessung** benennen (`quality` mit `pattern` und `marker`): Sie misst, wie viele absichtlich eingebauten Fehler die Tests bemerken. Liegt der gemessene Anteil unter der Marke, ist das **derselbe Halt wie eine rote Pflichtpruefung** — kein neuer Stop-Punkt, keine Ausnahme, keine persoenliche Marke (die Marke gilt teamweit, eine Abweichung in `workflow.config.local.json` bleibt unwirksam). Der Halt kostet keine Arbeit: Er ist ein roter Lauf **vor Commit und Push**, die bereits fertigen Pakete bleiben lokal committet, und der Versionsbump von `/push-main` bleibt idempotent stehen — nach der Nachbesserung laeuft derselbe Batch weiter. **Ohne Benennung gibt es weder Messung noch Marke noch Halt.**

<!-- rule: R-collect-all-findings -->

**Integrationslauf und Pruefung vor dem Veroeffentlichen sammeln alle Funde.** Eine rote Pruefung beendet dort weder die Vorphase noch die folgende Phase, jede Pruefung bekommt ein Ergebnis, bis die Obergrenze erreicht ist; beim ersten Rot hoert nur der Lauf mit `--finish`, mit `--hotfix` und an der Paketstufe ohne Integrationslauf auf.

<!-- rule: R-repair-cards -->

**Ein roter Lauf legt die Reparaturkarten selbst im Backlog an**, alle auf einmal ueber `node .claude/kit/board.mjs issue repair`: je Ursache und Plan eine Karte, eine schon offene Karte derselben Ursache bekommt statt einer zweiten einen Kommentar, und ein Fund an der Umgebung wird ein Handgriff statt einer Karte. Den Integrationslauf und `push main` liest `issue repair --summary <datei>` aus der Zusammenfassung des Laufs. Im Build-Dienst legt nicht der Build-Job die Karten an, sondern wer sein Urteil liest — der Runner nach der Vorbereitung und die Sitzung von `push main` —, ueber `issue repair --ci <sha>` aus dem Protokoll der roten Jobs. Nach Ready zieht diese Karten der Mensch, das GO fuer die Reparatur bleibt bei ihm; die Ausnahme bleiben in Pro die Reparaturkarten mit `kit:repair` aus der Pruefung je Karte (Schritt 4). Das weicht bewusst ab von #1964, PO-Antwort 5 (bei rotem Build-Dienst keine Karte) und PO-Antwort 6 (interaktiv loest allein der Mensch den Integrationslauf aus), und von #1827, PO-Antwort 2 (keine Karte durch den Runner bei Rot im Build-Dienst); entschieden hat das die fachliche Quelle #2079 mit Antwort 1 und Kriterium 8 (Plan #2087, A1, A4, A5, A11).

<!-- rule: R-full-run-before-push -->

**Der volle Lauf vor `push main` findet lokal statt, es sei denn, das Projekt verlegt ihn mit `pushCheck` in seinen Build-Dienst** — dann pusht `/push-main` zuerst auf einen Pruefzweig und `mainBranch` erst, wenn der Build-Dienst gruen meldet; die Pflicht ist an beiden Orten dieselbe. Hat das Projekt den Schutz eingerichtet, weist der Code-Host ungepruefte Staende auf `mainBranch` ab; am Schutz vorbei kommt nur der Inhaber ueber `/push-main notfall`, nach gruenem vollem lokalem Lauf. **Pro.** Im Fernbetrieb stoesst statt der getippten Phrase `push main` die Freigabe am Board diesen Lauf an, fuer genau den freigegebenen Commit (Regel `R-remote-approval`); die Pflicht bleibt dieselbe.

<!-- rule: R-push-stage-commit -->

**Die Push-Stufe laeuft beim `push main` oder in der Vorbereitung der Kette für genau den Commit, den `push main` unverändert übernimmt; in Pro mit Build-Dienst läuft sie in der Prüfung je Karte, deren grün geprüften Commit `push main` unverändert veröffentlicht, sonst im Build-Dienst beim `push main` auf dem Prüfzweig.** Kein Commit ohne gruenen Nachweis, keine Uebernahme eines roten oder geaenderten Stands: `push main` uebernimmt eine Vorbereitung der Kette (`.claude/push-vorbereitung.json`) nur mit dem Ergebnis gruen oder gruen mit offener Pruefung und nur, solange `mainBranch`, `origin/<mainBranch>` und der vorbereitete Commit unveraendert stehen; sonst prueft es vollstaendig wie ohne Vorbereitung. Was in der Vorbereitung offen blieb, holt `push main` nach.

<!-- rule: R-red-check-retried-once -->

**Eine rote Pruefung wird einmal wiederholt — nur dort, wo ihr Ergebnis entscheidet:** Faehrt der Lauf mit `--finish <kartennummer>` (Abschluss eines Arbeitspakets) oder mit `--retry` (Pruefung vor `push main` und `merge production`), wiederholt `checks.mjs` jede rote Pruefung genau einmal auf demselben Stand, nur diese und nicht den ganzen Lauf; gruen danach steht als `Gewackelt:`-Zeile im Bericht. Waehrend der Umsetzung, in einem Prueflauf von Hand, im Commit-Gate und im Build-Dienst wird nie wiederholt. Ist ein Lauf der Paketstufe rot und `formatFixCommand` gesetzt, faehrt `checks.mjs run` den Fix einmal und einen zweiten Durchgang; das ist keine Wiederholung im Sinn von `--retry`.

<!-- rule: R-security-check-before-push -->

**Vor jedem `push main` laeuft von selbst die Sicherheitspruefung** — ohne Handgriff des Menschen, in Community wie in Pro, auf dem lokalen Weg, ueber den Build-Dienst und auf dem Notfallweg. Nach dem gruenen Prueflauf und vor dem Commit liest ein Modell die Aenderungen, die hinausgehen (`git diff <anker>...HEAD`, Anker ist `git merge-base HEAD origin/<mainBranch>`), mit der Pruefrolle `sicherheit` — derselbe Pruefer wie bei `/kit-review` (`reviewModel` oder `reviewCommand`), hoechstens 10 Minuten. Das Ergebnis wertet das Kit aus, nicht die Sitzung. **Ein Befund KRITISCH haelt den Push an** wie eine rote Pflichtpruefung: kein Commit, kein Push. Befunde WICHTIG und HINWEIS stehen im Ergebnis des Pushs und halten nicht an. **Faellt die Pruefung aus** — keine auswertbare Antwort, Zeitgrenze ueberschritten —, haelt der Push ebenfalls an und fragt; nur ein ausdrueckliches Ja des Menschen veroeffentlicht ohne Sicherheitspruefung, und das steht im Ergebnis des Pushs. **Je Befund KRITISCH oder WICHTIG liegt danach eine `[Task]`-Karte im Backlog** mit dem Befund im Wortlaut und der Verursacher-Karte; derselbe Befund bei einem spaeteren Push bekommt einen Kommentar an der offenen Karte statt einer zweiten, und keine Karte geht nach Ready. Eine Vorbereitung der Kette haelt ihr Ergebnis fest; `push main` uebernimmt sie nur mit dem Ergebnis gruen fuer genau den geprueften Stand, sonst prueft es selbst. **Pro.** Daneben liest in der Pruefung je Karte das Code-Review nach Regel `R-card-code-review`. Ist sein Ergebnis fuer den Stand, der hinausgeht, nicht gruen — ein Fund KRITISCH, auch nach drei Nachpruefungen ohne Gruen, oder ein Ausfall —, veroeffentlicht nur das ausdrueckliche Wort des Menschen, auf dem Weg ueber `publish-state` wie auf dem vollen Weg (`/push-main full`, ueber `worktree.mjs code-review-state`) gleich, und das Ergebnis des Pushs nennt den Stand als ohne gruenes Code-Review veroeffentlicht. Laeuft es nach der Strenge nicht, haelt nichts an, und der Bericht nennt den Grund.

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
| `normal` | voller Lauf wie gewohnt; ein eingerichteter Mutationstest laeuft und berichtet, haelt aber nicht an; die Sicherheitspruefung laeuft vor jedem Veroeffentlichen, in Pro dazu das Code-Review je Karte (Regel `R-card-code-review`); eine benannte Guetemessung haelt unter ihrer Marke an | die Merge-Stufe wie gewohnt |
| `strict` | alles aus `normal`, dazu haelt der Mutationstest an, wenn er unter der Marke liegt, die das Projekt in `mutationQuality` gesetzt hat; ein Mutationstest ohne auswertbares Ergebnis gilt als Ausfall und haelt ebenfalls an. Fehlen Mutationstest, Marke oder Guetemessung, haelt der Lauf nicht an und nennt die Luecke in einer eigenen Zeile | die Merge-Stufe wie gewohnt |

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

**Schritt 7 und 8 laufen in einem eigenen Worktree.** `/push-main` und `/merge-production` erzeugen ihre Release-Dateien, fahren ihren Prueflauf und committen nicht im Haupt-Working-Tree, sondern in einem frischen Worktree ausserhalb des Repos (`node .claude/kit/worktree.mjs create --prefix release`, derselbe Weg wie beim Worktree der Kette); danach pushen sie von dort und bauen ihn wieder ab, auch nach einem roten Lauf. Der Grund ist die Gleichzeitigkeit: Im Haupt-Tree kann unter Variante B die Umsetzungsstufe des Runners bauen, und zwei Laeufe in einem Baum vermischen ihre Dateien — der Release-Prueflauf saehe fremde, halbfertige Arbeit, und der Runner fand die Release-Dateien als unkommittierte Reste und stoppte hart. `/merge-production` setzt dabei auf `origin/<mainBranch>` auf, denn veroeffentlicht wird, was gepusht ist; `/push-main` auf dem lokalen `<mainBranch>`, im Worktree auf `origin/<mainBranch>` rebased. Das lokale `<mainBranch>` zieht der Skill danach nur nach, wenn keine Sperre des Runners liegt und der Haupt-Tree sauber ist — sonst gibt er das Kommando aus. **Pro.** Im Fernbetrieb tritt an die Stelle von `push main` und `merge production` eine einzige Freigabe des Kunden am Board, gebunden an den freigegebenen Commit; ein abweichender Stand wird abgewiesen (Regel `R-remote-approval`). Worktree und Prueflauf bleiben, wie sie hier stehen.
