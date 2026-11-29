// Versiebeheer: MAJOR.MINOR.PATCH
// - Een nieuwe versie (1.6.0, 1.7.0 …) komt er alleen als er iets nieuws in de app zit.
// - Verbeteringen en reparaties krijgen geen eigen versie; ze staan bij de eerstvolgende versie onder "Verbeteringen".
// - Een 2.0 komt alleen bij echt grote veranderingen.
export const VERSION = '1.6.0';

export const CHANGES = [
  { v: "1.6.0", date: "29 november 2026",
    nieuw: ["Stemmen op ideeën: de directie legt een idee voor en collega's laten weten of ze meedoen",
      "Mededelingen van de directie: bovenaan Home, bij Social en op de TV"],
    beter: ["Meldingen: één schakelaar voor aan of uit", "Ideeënbox: je idee gaat naar de directie",
      "Social en Beheer: de pagina springt niet meer naar boven na een like, reactie of andere tab",
      "Social: Foto van de week en Algemeen zijn weg",
      "Home: de vakjes bij Snel regelen zijn even groot"] },
  { v: "1.5.0", date: "29 november 2026",
    nieuw: ["TV: Installatie Radar met branchenieuws onder het NOS-nieuws (feeds in te stellen door de directie)", "TV: berichten uit de app in het midden", "Beheer: meerdere LinkedIn-feeds koppelen"],
    beter: ["TV: het LinkedIn-blok toont alleen LinkedIn en Instagram, met een grotere foto en posts van de laatste 2 maanden", "TV: wie de tafel dekt en wie de airfryer doet staat bij Vandaag, ook als de beurt is overgenomen", "TV: iconen in plaats van emoji’s, feestdagen alleen nog bij Deze week", "TV: beide nieuwsbalken lopen even snel", "Meldingen: gewoon aan of uit", "Reparatie: ideeënbox, koffieverzoeken en nieuwe accounts konden niet worden opgeslagen"] },
  { v: "1.4.0", date: "29 november 2026",
    nieuw: ["Pushmeldingen op je telefoon (koffie, lunchroulette, activiteiten, punten)", "Lunchroulette loot automatisch; beurt overnemen levert punten op", "Punten voor koffie brengen; de directie stelt de puntwaardes in", "Ideeënbox op Home", "Wachtwoord resetten door de directie", "TV: deze week, feestdagen, weer, polls, dartstand en projectfoto’s", "Korte gebruiksvoorwaarden bij de eerste keer"],
    beter: [] },
  { v: "1.3.0", date: "28 november 2026",
    nieuw: ["LinkedIn-posts automatisch ophalen"],
    beter: ["Reserveringen direct zichtbaar op de TV", "Ruimtes reserveren vanaf vandaag (ook in het weekend)", "Nieuw app-icoon"] },
  { v: "1.2.0", date: "28 november 2026",
    nieuw: ["Punten voor collega van de week", "Darts bijhouden met weekwinnaar"],
    beter: [] },
  { v: "1.1.0", date: "28 november 2026",
    nieuw: ["Inloggen met wachtwoord, nieuwe accounts na goedkeuring"],
    beter: [] },
  { v: "1.0.0", date: "28 november 2026",
    nieuw: ["Eerste versie online"],
    beter: [] }
];
