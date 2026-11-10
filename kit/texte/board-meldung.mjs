// SPDX-License-Identifier: MIT
/**
 * texte/board-meldung.mjs — die Texttabelle von board/meldung.mjs (Issue #2294, Plan #2238 E8).
 * Eigener Teil, damit `sonar.cpd.exclusions` die gleich gebauten Haelften de und en ausnehmen
 * kann. Das Modul importiert die Tabelle und exportiert sie unter demselben Namen weiter.
 */

/** Die Saetze fuer den PO; `test/kit-po-texte.test.mjs` prueft sie gegen die Entwicklerbegriffe. */
export const TEXTE = Object.freeze({
  de: Object.freeze({
    poNichtsZuTun: "Du musst nichts tun.",
    poSupportFragen: "Bitte wende dich an den Support.",
    poKitVersuchtSelbst: "Das Kit versucht es selbst noch einmal.",
    poDuEntscheidest: "Das musst du entscheiden.",
    // Die Verstoesse aus haltFormFehler gehen an die Sitzung, nicht an den PO.
    haltFormKeineAngaben: "Die Angaben fehlen.",
    haltFormKeineFrage: "Es fehlt mindestens eine Frage.",
    haltFormPflicht: "{wo} fehlt.",
    haltFormEinzeilig: "{wo} muss genau eine Zeile sein.",
    haltFormFesteZeile: "{wo} darf nicht wie eine feste Zeile der Form beginnen.",
    haltFormZuWenige: "{wo} braucht mindestens zwei Möglichkeiten.",
    haltFormTrenner: "{wo} darf „{trenner}“ nicht enthalten.",
    haltFormEntwederOder: "{wo} braucht entweder eine Empfehlung oder den Satz, warum es keine gibt.",
    haltFormNummer: "{wo} nennt keine vorhandene Möglichkeit.",
    haltFormBegriff: "{wo} enthält den Begriff „{wort}“.",
    haltStelleWorum: "Worum es geht",
    haltStelleFrage: "Frage {frage}",
    haltStelleMoeglichkeit: "Frage {frage}, Möglichkeit {nummer}",
    haltStelleFolge: "Frage {frage}, Folge von Möglichkeit {nummer}",
    haltStelleEmpfehlung: "Frage {frage}, Empfehlung",
    haltStelleOhneEmpfehlung: "Frage {frage}, Keine Empfehlung",
  }),
  en: Object.freeze({
    poNichtsZuTun: "You do not need to do anything.",
    poSupportFragen: "Please contact support.",
    poKitVersuchtSelbst: "The kit will try again on its own.",
    poDuEntscheidest: "This is for you to decide.",
    haltFormKeineAngaben: "The details are missing.",
    haltFormKeineFrage: "At least one question is missing.",
    haltFormPflicht: "{wo} is missing.",
    haltFormEinzeilig: "{wo} must be exactly one line.",
    haltFormFesteZeile: "{wo} must not begin like a fixed line of the form.",
    haltFormZuWenige: "{wo} needs at least two options.",
    haltFormTrenner: "{wo} must not contain \"{trenner}\".",
    haltFormEntwederOder: "{wo} needs either a recommendation or the sentence why there is none.",
    haltFormNummer: "{wo} does not name an existing option.",
    haltFormBegriff: "{wo} contains the term \"{wort}\".",
    haltStelleWorum: "What it is about",
    haltStelleFrage: "Question {frage}",
    haltStelleMoeglichkeit: "Question {frage}, option {nummer}",
    haltStelleFolge: "Question {frage}, consequence of option {nummer}",
    haltStelleEmpfehlung: "Question {frage}, recommendation",
    haltStelleOhneEmpfehlung: "Question {frage}, no recommendation",
  }),
});
