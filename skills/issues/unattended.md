<!-- SPDX-License-Identifier: MIT -->

**Pro.** Gilt nur unbeaufsichtigt (gesetztes `KIT_AGENT_MODEL`); der Skill `issues` liest diese Datei vor Schritt 1.

**Pro.** **Schritt 1, Plan prüfen.** **Unbeaufsichtigt** (gesetztes `KIT_AGENT_MODEL`): Erkennungsmerkmal ist **gesetztes `KIT_AGENT_MODEL`** und ausdrücklich kein zweites Signal. Der Runner stellt dem Auftrag zwar einen Satz voran, der die Betriebsart benennt; **maßgeblich bleibt allein `KIT_AGENT_MODEL`, der Hinweis im Prompt wiederholt es nur** — sein Fehlen ist keine Entwarnung.

**Pro.** **Fehlerpfad:** Fehlt unbeaufsichtigt eine der beiden Bedingungen, wird **nicht gefragt** — unbeaufsichtigt antwortet niemand. Die Session schreibt einen Board-Kommentar an das Dokument, dessen erste Zeile lautet `Kein Eingang für /issues: <fehlendes Praefix | offene Stopp-Frage>`, legt **kein** Issue an und endet. Bei einer offenen Stopp-Frage verweist der Kommentar unter dieser Zeile auf den Abschnitt `## Offene Fragen` des Plans und wiederholt die Frage nicht, denn der Runner nimmt sie von dort. Ein P14-Verstoß endet ebenso, mit der ersten Zeile `Kein Eingang für /issues: offener Vertrag` und der `meldung` darunter.

**Pro.** **Entscheiden statt fragen.** Eine Stopp-Frage gibt es nur noch zu Datenverlust oder Sicherheit (Regel `R-stop-class`). Sie wird interaktiv gestellt; unbeaufsichtigt endet der Skill mit dem Kommentar `Kein Eingang für /issues: offene Stopp-Frage` am Plan und legt kein Paket an. Was früher eine Stopp-Frage war — ein Vertrag nach außen, ein Widerspruch im Fachplan, eine Änderung am Prozess, eine Abweichung von Vorlage oder Ziel —, entscheidet die Sitzung beim Schneiden selbst und vermerkt die `Entscheidung:`-Zeile im `## Kontext` mit `Gemeldet: <frühere Klasse>`; sie setzt kein `kit:clarify`. Eine Änderung an Prüfungen oder Prozess, die die Strenge absenkt, bleibt eine Stopp-Frage.

**Pro.** **Offener Vertrag am Eingang.** Den Plan ändert `/issues` nicht: Die eigene Seite entscheidet `/techplan` (`Entschieden: Plan angepasst`, `Gemeldet:`), und der Kommentar `Kein Eingang für /issues: offener Vertrag` nennt diesen Weg mit der `meldung`.

**Pro.** **Autor-Modell.** Ist `KIT_AGENT_MODEL` gesetzt und weder Zeile noch Flag vorhanden, springt der Wert daraus ein; unbeaufsichtigt kann eine Session also nicht an der eigenen Leitplanke scheitern.

**Pro.** **Wartet auf Push.** `/issues` setzt den Zusatz `(wartet auf Push)` beim Schneiden; die Kette zieht ein so gekennzeichnetes Paket auch unter Variante B nicht nach Ready.

**Pro.** **Stop-Punkt.** Das GO (Ready-Bewegung) macht der Mensch. Ausnahme, ausschliesslich in der Umsetzungsstufe der Kette unter Variante B: Dort zieht der Runner die entstandenen Arbeitspakete selbst nach Ready. Die Ausnahme gilt dem Runner, nicht diesem Skill — keine Ready-Bewegung durch diesen Skill.
