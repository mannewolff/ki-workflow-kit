<!-- SPDX-License-Identifier: MIT -->

Gilt in beiden Betriebsarten; der Skill `issues` liest diese Datei in Schritt 2, bevor er schneidet. Grundlage ist Regel `R-pinned-behavior`.

**Was zu vergeben ist.** Der Unterabschnitt `### Festgeschriebenes Verhalten` unter `## Betroffene Bereiche` des Plans nennt je Stelle eine Zeile `- <Pfad> — <Test|Text|Verweis> — Bezug: <Baustein|Einstellung|Meldung|Anker> — <was gilt>`. Steht dort `Keine Stelle gefunden.` oder `Keine bewusste Verhaltensänderung.`, gibt es nichts zu vergeben, und die Pakete tragen keine Zeile `Festgeschrieben:`; der Aufruf am Ende bleibt.

**Jede Stelle bekommt ein Paket.** Beim Schneiden ordnet die Sitzung jede Stelle mindestens einem Paket zu; keine bleibt ohne zuständiges Paket. Das Paket trägt sie im `## Kontext` als eigene Zeile:

```
Festgeschrieben: <Pfad> — <ändern|läuft mit> — <was>
```

- `ändern` an genau ein Paket: das erste, dessen `## Aufgabe` den Pfad der Stelle oder ihren Bezug wörtlich nennt. Dieses Paket passt die Stelle an; sein Abschluss ist rot, solange die Datei unverändert ist.
- `läuft mit` an jedes weitere Paket, das die Stelle nennt. Ein Test mit dieser Pflicht läuft beim Abschluss mit, auch wenn das Paket ihn nicht ändert.
- Ein Test, den keine Aufgabe nennt, geht als `läuft mit` an jedes Paket des Plans, damit er in dem Paket mitläuft, das das Verhalten ändert.
- Eine Text- oder Verweis-Stelle, die keine Aufgabe nennt, bekommt kein Paket. Besser ist, die Aufgabe des passenden Pakets nennt sie beim Schneiden; sonst steht sie in der Rückfrage bzw. im Bericht (unten).

`<was>` sagt in wenigen Worten, was an der Stelle zu tun ist oder warum sie mitläuft, etwa `prüft den Wortlaut des Skills`. Den Pfad übernimmt die Zeile wörtlich aus dem Plan, ohne Zeilennummer.

**Abgleich am Ende.** Nachdem alle Pakete angelegt sind, gleicht die Sitzung die Stellen des Plans mit den Zeilen `Festgeschrieben:` der Pakete ab:

```bash
node .claude/kit/board.mjs issue pinned-coverage <plan>
```

Die Ausgabe nennt die Stellen, die noch kein Paket trägt.

- **Interaktiv:** Gibt es Stellen ohne Treffer — keine Aufgabe nennt sie —, zeigt die Sitzung sie dem Menschen mit der vorgesehenen Zuordnung (ein Test an jedes Paket, eine Text- oder Verweis-Stelle an keines) und fragt, ob sie so vergeben werden oder ein bestimmtes Paket sie bekommt. Ein genanntes Paket bekommt die Stelle über `issue update`; danach vergibt `--fix` den Rest.
- **Pro.** **Unbeaufsichtigt** (gesetztes `KIT_AGENT_MODEL`): keine Rückfrage. Die Stellen ohne Treffer stehen je eine Zeile im Bericht der Stufe.

Dann vergibt das Kommando die fehlenden Stellen selbst:

```bash
node .claude/kit/board.mjs issue pinned-coverage <plan> --fix
```

Der Abschluss von `/issues` nennt unter **Festgeschriebenes Verhalten** je Stelle das Paket mit seiner Pflicht und jede Stelle ohne Paket; ohne Stellen steht dort die Form des Plans (`Keine Stelle gefunden.` bzw. `Keine bewusste Verhaltensänderung.`).
