<!-- SPDX-License-Identifier: MIT -->
# Kapitel documents — Issue-Format und Titel-Präfixe

Was nicht als Pro gekennzeichnet ist, gehört zu Community.

## Issue-Format (Vier Abschnitte)

<!-- rule: R-issue-format -->

```markdown
## Kontext
Warum wird diese Aufgabe gemacht?

## Aufgabe
Was konkret ist zu tun?

## Akzeptanzkriterium
Wie wird verifiziert, dass die Aufgabe erledigt ist?
Portabilitaets-Konvention: Wenn eine Datei als eigenstaendig portabel gedacht ist (Installer, kopierbares Script), muss hier stehen: "lauffaehig ohne weiteren Repo-Kontext".

## Abhaengigkeiten
Keine. (oder: Issue #N muss vorher fertig sein)
```

<!-- rule: R-dependency-convention -->

Abhaengigkeits-Konvention: exakt "Keine." oder explizite Referenzen der Form `Issue #N`. Freitext zusaetzlich erlaubt, aber die `#N`-Referenz ist Pflicht, wenn ein anderes Issue gemeint ist — der Runner (`kit/night.mjs`) wertet nur `#N`-Referenzen aus. Fremde Repos als `owner/repo#N` referenzieren (zaehlt nicht als lokales Issue). Jede lokale `#N` im Abschnitt zaehlt als Abhaengigkeit, auch in Erlaeuterungen: „Nicht #N: …" haelt das Paket genauso fest wie `Issue #N`. Nur Verweise der Form `owner/repo#N` zaehlen nicht. Eine Verweiszeile beginnt nach optionalem Leerraum und optionalem Listenzeichen (`-`, `*`, `+`, `1.`) mit `Issue #N` und traegt keine weitere lokale Nummer; der Zusatz `(wartet auf Push)` dahinter sagt, dass das Paket das geaenderte Werkzeug, den Skill oder den Regeltext des anderen Pakets als Werkzeug braucht und erst nach dessen Push laufen kann — baut es nur auf dessen Code auf, entfaellt der Zusatz; jede andere Nummer stammt aus erlaeuterndem Text, auch eine im Codeblock des Abschnitts. Beim Schreiben melden `issue check-form`, `issue create` und `issue update` unter `hinweise` je Nummer aus Text einen Eintrag `schreibweise` und je Verweis auf ein Dokument (`[Plan]`, `[Requirement]`, `[Idea]`) einen Eintrag `dokument`, auch aus einer Verweiszeile, und je Nummer, die das Board nicht kennt, einen Eintrag `unbekannt` — ohne `ok` oder den Exit-Code zu beruehren. Unerfuellt ist eine Abhaengigkeit, solange ihre Karte in Backlog, Ready oder In progress liegt, und ein Arbeitspaket (ohne Praefix oder `[Task]`) in In review, solange kein Commit (`git log --all`) seinen Betreff auf `(Issue #N)` enden laesst — der Befund nennt dann „In review ohne Commit"; jede andere Lage — `[Human]`-Karte oder Dokument in In review, Done, archiviert, nicht auf dem Board — gilt als erfuellt, auch eine vertippte Nummer. Antwortet das Board nicht, bleibt das Paket liegen. Der Dokument-Hinweis sagt: Das Dokument ist kein Arbeitspaket und wird nicht durch Umsetzung erledigt, ein Plandokument nie, eine fachliche Anforderung oder Idee erst, wenn ihre Pakete fertig sind; der Runner wertet den Verweis trotzdem als Abhaengigkeit. Probelauf (`night.mjs --dry-run`) und Rueckstell-Kommentar nennen je Abhaengigkeit, erfuellt oder unerfuellt, ihre Herkunft (Verweiszeile oder erlaeuternder Text) mit der Textstelle. Halten sich Pakete gegenseitig fest, direkt oder ueber eine Kette, steht der Kreis-Befund als eigene Zeile `Kreis: #A -> #B -> #A`; ein Paket, das nicht selbst im Kreis steht, sondern ueber seine unerfuellten Abhaengigkeiten daran haengt, bekommt den Zusatz „dieses Paket wartet auf einen Kreis".

<!-- rule: R-origin-convention -->

Herkunfts-Konvention: `issue create --derived-from <nummer>` traegt die Kartennummer des naechsten Vorfahren zusaetzlich als Feld ans Board — `/requirement` und `/task` nur auf eine Idee als Eingang, sonst nie (Wurzel bzw. kein Vorfahr), `/techplan` auf das fachliche Issue oder auf die Idee, `/issues` auf das Plandokument, `/intake` auf die Karte des Stapels; jede Aufgabe traegt dazu im `## Kontext` und jede Idee in ihrem Text die ganze Zeile `Stapel: Issue #N` (englisch `Intake: Issue #N`). War eine Idee der Eingang, ist sie der Vorfahr; auf sie zeigt nur das Feld, keine Body-Zeile. Die Body-Zeilen `Plan:` und `Fachliche Quelle:` bleiben daneben stehen: Ein Projektwechsel loescht das Feld, der Text ueberlebt ihn. Nur beim Anlegen wirksam, Nachtragen gibt es nicht.

### Fuenf Titel-Praefixe, fuenf Sonderfaelle

<!-- rule: R-title-prefixes -->

Ein Issue ohne Praefix ist ein Arbeitspaket im Vier-Abschnitt-Format oben. Fuenf Praefixe kennzeichnen Karten, die **keine Session umsetzt**; implement-Skills und Runner stellen sie mechanisch kommentiert ins Backlog zurueck, ohne eine Session zu starten. `[Requirement]`, `[Plan]`, `[Idea]` und `[Intake]` sind Dokumente und gehen nie nach Ready; `[Human]` ist ein Arbeitspaket, das nur ein Mensch erledigen kann. **Das Kit schreibt englisch, erkennt beide.** Neue Karten tragen nur die englischen Praefixe, und das Kit setzt nur englische Labels, auch in einem deutschen Projekt; `issue create --art requirement|plan|idea|human|task|intake` setzt das englische Praefix. Karten mit den frueheren deutschen Namen arbeiten weiter: Das Kit erkennt sie beim Lesen mit, behandelt sie gleich, auch bei den Freigaberechten, und raeumt ein deutsches Label ab, wo es das englische abraeumen wuerde. `[Plan]`, `[Task]`, `kit:night`, `kit:nightrun` und `planreview:1|2` heissen in beiden Sprachen gleich. Die vollstaendige Namenstabelle steht im Abschnitt „Labels und Titel-Präfixe“ der Kit-Dokumentation, mit den frueheren Namen.

<!-- rule: R-prefix-table -->

| Praefix | Was es ist | Weg nach vorn |
|---------|-----------|---------------|
| `[Requirement]` | fachliche Anforderung aus `/requirement`, Story-Format | mit dem PO groomen, dann `/techplan #N` |
| `[Plan]` | Plandokument aus `/techplan`, verbindliches Plan-Format | `/issues #N` zerlegt es in Arbeitspakete |
| `[Idea]` | rohe Idee, noch kein Dokument | `/triage #N` — direkt: Abwaegung noetig `/requirement #N`, sonst `/task #N` |
| `[Human]` | Arbeitspaket, dessen Aufgabe ausserhalb des Repositories liegt | der Mensch handelt und zieht die Karte selbst weiter |
| `[Intake]` | Karte eines Stapels aus `/intake` (Pro) | ihre Aufgaben freigeben; sind alle umgesetzt, zieht das Kit die Karte nach In review, Done setzt der Mensch |

<!-- rule: R-plan-documents -->

**Plandokumente** (`[Plan]`) halten den freigegebenen Stand fest, statt ihn umzusetzen. Ein Plan beschreibt einen Weg, er ist keine Aufgabe: Er wird **nie implementiert**, geht **nie nach Ready** und wird zuerst mit `/issues #N` in Arbeitspakete zerlegt. Sein Format ist verbindlich — genau diese sechs Ueberschriften in dieser Reihenfolge:

```markdown
## Ziel
## Betroffene Bereiche
## Architektonische Entscheidungen
## Geplante Änderungen
## Offene Fragen
## Verifizierung
```

<!-- rule: R-pinned-behavior -->

**Festgeschriebenes Verhalten.** Unter `## Betroffene Bereiche` steht vor `### Vorgeschichte` der Unterabschnitt `### Festgeschriebenes Verhalten`. Er nennt die bestehenden Tests, Texte und Verweise, die ein Verhalten festschreiben, das der Plan bewusst ändert, gefunden auch über Namen von Einstellungen, feste Meldungen und Seitenverweise (`node .claude/kit/board.mjs code pinned-behavior`). Er hat genau eine von drei Formen:

- die Zeile `Gesucht nach: <Begriffe>` und je Stelle eine Zeile `- <Pfad> — <Test|Text|Verweis> — Bezug: <Baustein|Einstellung|Meldung|Anker> — <was gilt>`;
- `Keine Stelle gefunden.` mit der Zeile `Gesucht nach:`;
- `Keine bewusste Verhaltensänderung.`

Fehlt er oder trägt er keine der drei Formen, meldet Gate P15 einen Verstoß (`CLAUDE-Plan.md`). Jedes Paket des Plans trägt im `## Kontext` je zugeordneter Stelle eine Zeile `Festgeschrieben: <Pfad> — <ändern|läuft mit> — <was>`. `ändern` geht an genau ein Paket, das erste, dessen `## Aufgabe` den Pfad oder den Bezug wörtlich nennt; `läuft mit` an jedes weitere, das sie nennt. Ein Test ohne Treffer geht als `läuft mit` an jedes Paket des Plans, eine Text- oder Verweis-Stelle ohne Treffer an keines; sie steht im Bericht der Stufe bzw. in der Rückfrage von `/issues`. Den Abgleich macht `node .claude/kit/board.mjs issue pinned-coverage <plan>`, `--fix` vergibt die fehlenden Stellen; `/issues` ruft es am Ende auf, die Kette nach der Stufe `pakete`.

Der Abschluss liest die Zeilen: `issue brief <id>` schreibt sie nach `.claude/berichte/<id>.festgeschrieben.json`, auch als leere Liste, und `checks.mjs run --finish <karte>` liest diese Datei, sonst die Karte am Board; fehlt beides, ist er rot mit `Festgeschrieben: nicht gelesen: <grund>`. Ein genannter Test läuft immer mit, auch aus einem Eintrag mit `notAtCompletion` oder einer späteren Stufe; gehört er zu keinem Prüfkommando, ist der Abschluss rot mit `Festgeschrieben, kein Prüfkommando: <pfad>`. Für Texte und Verweise laufen die Tests mit, die sie laden oder nennen. Ist eine Datei mit `ändern` unverändert, ist der Abschluss rot mit `Festgeschrieben, unverändert: <pfad>`; `läuft mit` verlangt keine Änderung. `--finish` ohne Kartennummer liest weder Datei noch Board.

<!-- rule: R-done-by-human -->

**Done setzt der Mensch** — auch hier. Nach **In review** zieht das Kit Plandokument und fachliche Anforderung, sobald der Plan durch ist: mindestens eines seiner Arbeitspakete liegt feststellbar in In review oder Done, keines in Backlog, Ready oder In progress. Die fachliche Anforderung zieht es erst, wenn jeder ihrer nicht als ueberholt vermerkten Plaene durch ist; der Vermerk zaehlt nur vom Kit oder Berechtigten. Was schon in In review oder Done liegt, bleibt dort. Das gilt fuer Kette, Umsetzungslauf und interaktive Sitzung. In review heisst fuer Ursprungsdokumente ausschliesslich: alles gebaut, Review dran.

<!-- rule: R-consolidate -->

**Das Kit räumt überholte Aufgaben selbst auf.** Das ist eine benannte Ausnahme von „Done setzt der Mensch“: Eine nachweislich überholte Aufgabe zieht das Kit ohne Rückfrage nach Done, mit Grund, Beleg und geprüftem Stand als Kommentar.

- **Anlass:** nach jedem Veröffentlichen auf den Hauptzweig und jederzeit auf `/consolidate`; nicht ohne Veröffentlichung und nicht durch die Auslieferung. Ein Fehler dabei macht das Veröffentlichen nicht rot, der Bericht nennt ihn.
- **Umfang:** im Aufgabenteil, den diese Regel beschreibt, nur Aufgaben mit `[Task]` im Backlog; Karten für einen Menschen (`[Human]`) folgen danach, Kapitel `human-cards`, Regel `R-consolidate-human`. Gemessen wird am zuletzt veröffentlichten Stand.
- **Schon behoben:** Die in der Aufgabe zitierte Passage stand in der Datei, ein veröffentlichter Commit hat sie entfernt, sie fehlt heute in der ganzen Datei, und die Passage, die dort jetzt steht, schließt den Fehler aus. Bei einer Aufgabe mit `Reparatur:` oder `Ursache:` genügt, dass genau dieses Prüfkommando am veröffentlichten Commit grün ist; liegt die Ursache in einer Testdatei, braucht es dazu einen veröffentlichten Commit zur Aufgabe oder eine Änderung an der Testdatei seit dem Rot. Für einen Wackler gilt dieser Weg nie.
- **Gegenstand entfallen:** Jede genannte Datei oder Funktion war veröffentlicht und fehlt heute ohne Umbenennung, eine Funktion auch in jeder anderen Datei; oder die fachliche Anforderung dahinter ist aufgegeben.
- **Aufgegeben** ist eine fachliche Anforderung oder ein Plan nur, wenn der Mensch die Karte nach Done gezogen und in ihren Text eine Zeile geschrieben hat, die mit `Abgewiesen:` beginnt; ein Kommentar genügt nicht, kommentieren darf jeder am Board. `Fachliche Quelle:` zählt nur mit einer `[Requirement]`-Karte, `Plan:` nur mit einer `[Plan]`-Karte; nennt der Plan eine `Fachliche Quelle:`, zählt allein deren Abweisung. Sonst gilt keine als aufgegeben, auch keine archivierte.
- **Herkunft:** Als Beleg zählt ein Kommentar nur, wenn das Board ihn dem Kit zuschreibt (`vonKi`). Ohne ein so belegtes `## Aufgeräumt` misst das Kit nach einem Abbruch neu, und ein erneut gemeldeter Fund folgt ihm nur zu einer zusammengeführten Aufgabe, deren Text die Aufgabe nennt. `Reparatur:` und `Ursache:` aus anderen Kommentaren halten eine Aufgabe höchstens zurück; beim Zusammenführen sind sie markiert.
- **Anderswo abgedeckt:** Eine andere Aufgabe trägt dieselbe Beanstandung an derselben Stelle. Sie ist offen und wird im selben Durchgang nicht bewegt, oder sie ist erledigt, nicht selbst aussortiert und ihre Behebung ist gemessen.
- **Unter der Schwelle** gilt erst, wenn die Schwelle aus #3540 gebaut ist; bis dahin sortiert der Grund nichts aus, und der Bericht sagt es.
- **Beleg:** Das Urteil eines Modells allein ist kein Beleg.
- **Zusammenführen:** Aufgaben mit derselben Ursache, die eine Behebung gemeinsam erledigt, werden zu genau einer neuen, nicht freigegebenen Aufgabe im Backlog. Sie nennt Ursache, Stellen und Ursprungsaufgaben; diese gehen mit Verweis auf sie nach Done.
- **Schutz:** Eine Sicherheitsaufgabe wird nie aussortiert und nur mit ihresgleichen zusammengeführt; unsicher zählt als Sicherheit. Eine Aufgabe mit offener Frage wird nie aussortiert; zusammengeführt bleibt die neue angehalten. Eine vom Menschen aus Done zurückgeholte bleibt unberührt. Die Voraussetzung einer anderen offenen Karte und eine Karte mit `kit:repair` werden nie zusammengeführt und gehen nur als „schon behoben“ oder „Gegenstand entfallen“ nach Done. Aufgaben mit verschiedenen Zeilen `Plan:` werden weder zusammengeführt noch gelten sie als anderswo abgedeckt.
- **Pro.** Im Veröffentlichungslauf ist das Aufräumen eine eigene Sitzung gleich nach der Übertragung, höchstens 30 Minuten, in der Phase `aufraeumen`; danach steht `aufgeraeumt: <commit>` im Zustand des Laufs.
- **Bericht:** Er nennt jede bewegte Aufgabe mit Grund, jede neue mit ihren Ursprungsaufgaben und die Zahl der liegenden. Im Zweifel bleibt die Aufgabe liegen. Gelöscht, archiviert oder freigegeben wird nichts.

<!-- rule: R-ideas -->

**Ideen** (`[Idea]`) sind eine rohe Anforderung, kein implementierbares Issue. Ihr Regelweg ist `/triage #N`: Der Skill spricht die Idee mit dem Menschen durch, schlaegt eine Bahn mit Begruendung vor, und der Mensch waehlt einen von vier Ausgaengen — `1` setzt die Kleinigkeit sofort um und schliesst die Idee mit Verweis auf den Commit, `2, fachlich` fuehrt per `/requirement #N` in eine fachliche Anforderung, `2, technisch` per `/techplan #N` direkt in einen technischen Plan, `3` per `/task #N` in genau ein Arbeitspaket. Wer schon weiss, was die Idee will, ruft zwei dieser Wege ohne `/triage` auf: Verlangt die Idee eine Abwaegung, ist `/requirement #N` der Weg und macht aus ihr eine fachliche Anforderung; ist nichts abzuwaegen oder hat der Mensch bereits entschieden, wird sie per `/task #N` genau ein Arbeitspaket. Den Weg waehlt der Mensch, in `/triage` oder mit dem Aufruf — ein Skill, der ihn sich selbst beantwortet, traefe die Entscheidung, die er abgeben soll. Direkt zum technischen Plan geht eine Idee nur nach `/triage` mit der gewaehlten Bahn `2, technisch`: Dort wird ueber das Ziel entschieden, und der Mensch waehlt die Bahn; ohne diese Stelle uebersprange der Weg sie. Ein solcher Plan hat keine fachliche Quelle und ist sein eigener Bezugspunkt: Er laeuft ueber die Kette (Regel `R-chain`) oder interaktiv ueber `/issues #N` mit der Nummer des Plans; in Pro prueft ihn mit `pacer.stage2` der Taktgeber von selbst und teilt ihn in Arbeitspakete auf. Ohne das Gate wuerde eine Session eine Idee in Ready zwar korrekt ablehnen, aber der Runner kann diese Ablehnung nicht von einem Fehlschlag unterscheiden — die Session ist verbrannt und der Kommentar am Board irrefuehrend.

<!-- rule: R-human-steps -->

**Menschenschritte** (`[Human]`) sind Arbeitspakete im Vier-Abschnitt-Format, aber ihre Aufgabe liegt ausserhalb des Repositories: eine Einstellung in einer Weboberflaeche, ein Konto, ein Zugang, eine Freigabe. Kein Zug einer Sitzung erledigt sie, deshalb startet keine. Bei der Formpruefung fallen sie in die Stufe `issue` wie jedes andere Paket. Der Rueckgabe-Kommentar sagt ausdruecklich, dass die Karte **wartet** und nicht gescheitert ist — im Backlog sieht sie sonst aus wie ein gescheitertes Paket, und wer beim naechsten Blick aufs Board die Spalten liest, findet sie nicht mehr da, wo er sie hingelegt hat. Ohne das Gate startete der Runner eine Session, die den Fall richtig erkennt und nichts tut; er kann diese richtige Untaetigkeit nicht von einem Fehlschlag unterscheiden.

<!-- rule: R-human-step-notice -->

**Pro.** **Ein Menschenschritt in der Kette wird sofort gemeldet.** Stehen unter den geschnittenen Paketen einer Kette offene Menschenschritte, meldet die Kette jeden sofort nach dem Schneiden: mit dem Laufstand `wartet` an der Karte des Menschenschritts und einer Einheit in der Laufmeldung an den Leitstand. Die Meldung nennt die Karte, den Handgriff (den ersten Satz unter `## Aufgabe`, höchstens 300 Zeichen), Zahl und Nummern der Pakete, die direkt oder über andere daran hängen, oder dass nichts daran hängt, und dass In review oder Done genügt. Gewartet wird nur in der letzten Kette des Laufs und nur ohne Budgetgrund, längstens bis zum Rest von `night.chain.implementationMin`; während des Wartens ist die Umsetzungssperre freigegeben. Bleibt ein Menschenschritt offen und umfasst das Ziel die Umsetzung, heißt die Kette „wartet auf dich: <n> Menschenschritt(e), <m> Pakete hängen daran“ bzw. „…, nichts hängt daran“ und trägt kein `fertig bis <ziel>`; endet sie vor der Umsetzung (Ziel `pakete`, Variante A), bleibt es bei `fertig`. Die gekennzeichnete Karte bekommt kein `run:waiting`. Ausnahme zu Regel `R-collective-report`: Die sofort geschriebene Sammelmeldung des Reparatur-Kreislaufs (`menschKarteSofort`) trägt den Laufstand `wartet` und zählt als wartende Sache. Ohne Leitstand steht der Laufstand trotzdem an der Karte, und der Lauf hält nicht an.

<!-- rule: R-task-prefix -->

**`[Task]` ist das einzige Praefix, das ein implementierbares Arbeitspaket kennzeichnet**; es wird implementiert und nach Ready gezogen wie ein Paket ohne Praefix. Die fuenf Praefixe der Tabelle oben bezeichnen Karten, die keine Session umsetzt — `[Task]` gehoert ausdruecklich nicht dazu, und es in dieselbe Liste aufzunehmen kehrte seinen Zweck um. Auch `[Human]` ist ein Arbeitspaket, aber eines, das seine Aufgabe nicht im Repository hat; `[Task]` bleibt das einzige Praefix, dessen Paket eine Sitzung baut.

<!-- rule: R-intake -->

**Pro.** **Aufnahme einer Fundliste mit `/intake`.** `/intake <datei>` nimmt eine Fundliste als Datei, `/intake` ohne Angabe als eingefuegten Text. Ein Stapel entsteht nur im Gespraech mit dem Menschen: nie ohne Aufsicht, auch nicht im Dialog ueber das Board; ein solcher Lauf legt nichts an und sagt, warum. Vor dem Anlegen zeigt der Skill eine Uebersicht in fuenf Teilen, in dieser Reihenfolge: Sicherheit oder Datenverlust, uebrige Aufgaben, eigene Idee, schon vorhanden (mit Nummer), nicht belegt. Ein Fund steht in genau einem Teil; erfuellt er mehrere, gilt der erste zutreffende in der Rangfolge nicht belegt, schon vorhanden, eigene Idee, Sicherheit oder Datenverlust, uebrige Aufgaben. Der Mensch streicht einzelne Zeilen; ein einziges Ja legt die uebrigen Aufgaben und Ideen an. Freigegeben ist keine davon, das GO gibt der Mensch je Aufgabe wie sonst. Die Karte des Stapels (`[Intake]`) entsteht zuerst und nur, wenn mindestens eine Aufgabe entsteht; werden nur Ideen angelegt, nennen sie die Fundliste in ihrem Text. Scheitert das Anlegen mittendrin, bleibt das Angelegte, und eine erneute Aufnahme derselben Fundliste findet die Karte ueber die Kennung der Fundliste wieder und legt nur den Rest an. Was an die Tafel geht, wird vorher geschwaerzt: Geheimnisse aus der Fundliste stehen nie auf einer Karte.

---

## Beispiele der Bahnen

<!-- rule: R-lane-examples -->

| Beispiel | Bahn |
|----------|------|
| Icon-/Favicon-Tausch | 1 |
| Textkorrektur | 1 |
| Config-Default | 1 |
| Umbenennung ueber mehrere Dateien ohne Abwaegung | 3 |
| Architekturaenderung an einer einzigen Datei (mehrere vertretbare Schnitte) | 2 |
| Neue Tabelle | 2 |
| Neuer Endpoint | 2 |
| Neues UI-Feature | 2 |
