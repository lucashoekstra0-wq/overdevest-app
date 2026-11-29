# Overdevest App

Interne app voor Overdevest Adviseurs: lunch en snacks, lunchroulette, boodschappen, koffie naar de vergadering, ruimtes reserveren, activiteiten en polls, Social met LinkedIn/Instagram, Collega van de week met punten, darts en een TV-scherm voor de kantine.

- **App:** werkt in elke browser en is als app op de telefoon te zetten (geen App Store nodig)
- **Hosting:** gratis via GitHub Pages
- **Database, inloggen en foto's:** Supabase (gratis abonnement, servers in de EU)
- **Inloggen:** met e-mailadres en wachtwoord, alleen voor @overdevestadviseurs.nl-adressen. Nieuwe accounts moeten eerst door een beheerder worden goedgekeurd.

---

## Online zetten: stap voor stap (± 45 minuten)

### 1. Supabase-project aanmaken
1. Ga naar [supabase.com](https://supabase.com), maak een gratis account en klik op **New project**.
2. Naam: `overdevest-app`, regio: **Central EU (Frankfurt)** of een andere EU-regio. Kies een sterk databasewachtwoord en bewaar het.

### 2. Database klaarzetten
1. Open `supabase/schema.sql` en controleer bovenaan de twee regels onder **INSTELLINGEN**:
   - het e-maildomein (`overdevestadviseurs.nl`)
   - de e-mailadressen van de beheerders (directie), die automatisch beheerder worden
2. Ga in Supabase naar **SQL Editor**, klik op **New query**, plak het hele bestand en klik op **Run**.
   Je hoort "Success. No rows returned" te zien. Het bestand mag je later gerust nog eens uitvoeren.

### 3. Inloggen met wachtwoord, e-mail optioneel
Zet in Supabase onder **Authentication → Sign In / Providers** de optie **Confirm email** uit en klik op **Save changes**. De app logt in met een wachtwoord; nieuwe accounts wachten op goedkeuring door een beheerder. De e-mailstappen hieronder zijn alleen nodig als je later toch mail wilt versturen.

Supabase verstuurt standaard alleen e-mail naar leden van je Supabase-team, en maximaal 2 per uur. Voor collega's is daarom een eigen e-mailverzender nodig.

1. Maak een gratis account bij bijvoorbeeld **Brevo** (300 mails per dag gratis) of **Resend**. Je kunt ook de Microsoft 365-mailserver van kantoor gebruiken (vraag IT om SMTP-gegevens).
2. Vul in Supabase onder **Authentication → Emails → SMTP Settings** de gegevens in, met als afzender bijvoorbeeld `app@overdevestadviseurs.nl`.
   > Tip: laat IT het afzenderdomein verifiëren (een DNS-record). Anders kunnen mails in de spam belanden.
3. Ga naar **Authentication → Emails → Templates** en pas zowel **Magic Link** als **Confirm signup** aan, zodat de inlogcode erin staat:

   **Onderwerp:** `Je inlogcode voor de Overdevest App`

   **Bericht:**
   ```html
   <h2>Je inlogcode</h2>
   <p>Vul deze code in de Overdevest App in:</p>
   <p style="font-size:28px;font-weight:bold;letter-spacing:4px">{{ .Token }}</p>
   <p>Of tik op deze link op hetzelfde apparaat: <a href="{{ .ConfirmationURL }}">inloggen</a></p>
   ```
   (De code werkt ook als de app op het beginscherm staat. Een link opent op een iPhone soms in Safari in plaats van in de app.)

### 4. NOS-nieuws voor het TV-scherm
1. Ga in Supabase naar **Edge Functions → Deploy a new function → Via Editor**.
2. Noem de functie precies `nos`, plak de inhoud van `supabase/functions/nos/index.ts` en klik op **Deploy**.
3. Zet bij de instellingen van de functie **Verify JWT** uit, zodat het TV-scherm de koppen mag ophalen.

### 4b. LinkedIn- en Instagram-posts automatisch (optioneel)
1. Plaats op dezelfde manier de functie `social-sync` (`supabase/functions/social-sync/index.ts`), met **Verify JWT** uit.
2. Voer `supabase/social-sync.sql` uit in de SQL Editor. Daarna draait het ophalen elke 2 uur.
3. **Instagram:** maak een gratis account op behold.so, koppel het Instagram-account (moet een zakelijk of creator-account zijn), maak een **JSON-feed** en kopieer de feed-link.
4. **LinkedIn:** maak een account op rss.app, maak een feed van de LinkedIn-bedrijfspagina en kopieer de feed-link (RSS of JSON).
5. Plak de links in de app bij **Beheer → LinkedIn & Insta → Automatisch ophalen** en klik op **Nu ophalen**.
Zonder feed-links tonen de app en de TV alleen de links naar de LinkedIn- en Instagram-pagina.

### 4c. Meldingen, automatische roulette en wachtwoord-reset
1. Plaats de functie `push` (`supabase/functions/push/index.ts`) met **Verify JWT** uit.
2. Plaats de functie `admin-users` (`supabase/functions/admin-users/index.ts`); **Verify JWT** mag aan blijven.
3. Plaats de functie `radar` (`supabase/functions/radar/index.ts`) met **Verify JWT** uit: die haalt het branchenieuws voor de Installatie Radar op.
4. Voer `supabase/v14-setup.sql` uit in de SQL Editor. Daarna zijn pushmeldingen actief en loot de lunchroulette automatisch op werkdagen.
De sleutels voor pushmeldingen maakt de functie zelf aan; daar hoef je niets voor te doen.

### 5. De app aan Supabase koppelen
1. Ga in Supabase naar **Project Settings → API Keys** (of **Data API**).
2. Kopieer de **Project URL** en de **publishable key** (of de **anon key**).
3. Plak ze in `js/config.js`. Die sleutel mag openbaar zijn: de database is beveiligd met regels.
4. Zet daar ook de links naar jullie LinkedIn- en Instagram-pagina.

### 6. Op GitHub Pages zetten
1. Maak op [github.com](https://github.com) een nieuwe repository, bijvoorbeeld `overdevest-app`. Kies **Public**, want GitHub Pages is gratis voor openbare repositories. De code bevat geen geheimen.
2. Upload alle bestanden uit deze map via **Add file → Upload files**.
3. Kies bij **Settings → Pages** onder Source **Deploy from a branch**, met branch `main` en map `/ (root)`, en sla op.
4. Na een minuut staat de app op `https://JOUW-GITHUBNAAM.github.io/overdevest-app/`.

### 7. Inloglinks toestaan
Vul in Supabase onder **Authentication → URL Configuration** het volgende in:
- **Site URL:** `https://JOUW-GITHUBNAAM.github.io/overdevest-app/`
- **Redirect URLs:** hetzelfde adres, plus `https://JOUW-GITHUBNAAM.github.io/overdevest-app/**`

### 8. Testen en inrichten
1. Open de app en log in met je eigen adres. Je bent automatisch beheerder.
2. Ga via je profielfoto naar **Beheer** en controleer:
   - **Ruimtes:** kloppen de namen? De Teams-ruimte staat er al in.
   - **Lunch:** de sluitingstijd, het tijdstip van de roulette, de snackdag en de snacks
   - **LinkedIn & Insta:** zet de nieuwste post neer, met afbeelding
3. **TV-scherm:** open **Beheer → TV-scherm**, kopieer de link en open die in volledig scherm in de browser van de TV. De TV hoeft niet in te loggen.

### 9. Collega's uitnodigen
Stuur de link rond. Iedereen logt in met het werkadres en zet de app op het beginscherm:
- **iPhone:** Safari → deelknop → *Zet op beginscherm*
- **Android:** Chrome → menu → *App installeren*

De beheerders maken als eerste hun account aan (zij worden direct beheerder). Collega's maken daarna een account aan en verschijnen bij **Beheer → Medewerkers** als "niet actief": zet **Actief** aan om ze toe te laten, en weer uit voor wie uit dienst gaat. Bij de eerste keer inloggen accepteert iedereen de korte gebruiksvoorwaarden.

---

## Hoe het werkt

| Onderdeel | Spelregels |
|---|---|
| **Aanwezigheid** | Op Home kies je *Op kantoor / Thuis / Vrij*. Dat telt mee voor de roulette. |
| **Lunchroulette** | Op werkdagen loot de app automatisch om 10:30 (instelbaar) onder wie op kantoor is of meeluncht. Wie de afgelopen 90 dagen het minst aan de beurt was (en het langst geleden), gaat voor, zodat iedereen aan de beurt komt. Je kunt je taak overdragen, of de beurt van een collega overnemen: dat levert extra punten op. |
| **Snacks** | Op de snackdag bestel je per snack tot de sluitingstijd. Daarna kan wijzigen niet meer, dat bewaakt de database. De airfryer-collega ziet de totalen en de bestellingen per persoon. |
| **Koffie** | Je verzoek verschijnt live bij iedereen in de app (en als pushmelding). De eerste die op *Ik pak het op* tikt, krijgt het. Dubbel oppakken kan niet. Wie de koffie brengt, krijgt punten (maximaal een paar keer per dag). |
| **Ruimtes** | Dubbel boeken wordt door de database tegengehouden. Met *Boek nu 30 min* reserveer je in één tik. |
| **Collega van de week** | Punten per ronde (vrijdag 17:00 tot vrijdag 17:00). Beheerders geven punten voor klusjes, de app geeft zelf punten voor de lunchtafel, airfryer, beurt overnemen en koffie brengen, en elke nominatie is 1 punt. Hoeveel punten iets oplevert, stellen beheerders in bij **Beheer → Punten**. Na vrijdag 17:00 staat de winnaar in de app en op de TV. |
| **Darts** | Iedereen kan een potje invoeren (winnaar + verliezers). Meeste overwinningen in de ronde = dartkampioen van de week. |
| **Foto van de week** | Plaats een foto in de categorie *Foto van de week*. De foto met de meeste likes van de afgelopen 7 dagen komt op de TV. |
| **LinkedIn & Instagram** | LinkedIn-posts komen elke 2 uur automatisch binnen via de RSS.app-feed. Beheerders kunnen ook zelf een post neerzetten via *Beheer*. Instagram staat uit (geen feed-link). |
| **Ideeënbox** | Op Home deelt iedereen ideeën. Alleen beheerders lezen ze, bij **Beheer → Ideeën**. |
| **Meldingen** | Iedereen zet pushmeldingen zelf aan of uit via het profiel (koffie, lunchroulette, activiteiten, punten). Op een iPhone werkt dit alleen als de app op het beginscherm staat. |
| **Wachtwoord vergeten** | Een beheerder tikt bij **Beheer → Medewerkers** op *Wachtwoord resetten* en geeft het tijdelijke wachtwoord door. Bij het inloggen kiest de collega zelf een nieuw wachtwoord. |
| **TV-scherm** | Links de ruimtes (live), vandaag (wie de tafel dekt en de airfryer doet, ook bij een overgenomen beurt) en deze week (activiteiten, verjaardagen, feestdagen, polls). In het midden lunch, polls, activiteiten, verjaardagen en berichten uit de app. Rechts de punten- en dartstand en om de beurt LinkedIn- en Instagram-posts van de laatste 2 maanden. Onderin het NOS-nieuws en de Installatie Radar met branchenieuws; de feeds stellen beheerders in bij **Beheer → TV-scherm**. Het weer verschijnt zodra een beheerder de plaats invult bij **Beheer → TV-scherm**. |
| **Versies** | Het versienummer staat onderaan het profiel, met "Wat is er nieuw". Kleine verbeteringen verhogen het laatste cijfer (1.4.1), nieuwe onderdelen het middelste (1.5.0); een 2.0 komt alleen bij echt grote veranderingen. Zie ook `CHANGELOG.md`. |

## Privacy (AVG)
- Alleen ingelogde collega's met een actief account zien gegevens. Dat wordt afgedwongen in de database (Row Level Security).
- Foto's staan in afgeschermde opslag. Alleen afbeeldingen die bewust als LinkedIn- of Instagram-post zijn toegevoegd, zijn openbaar.
- Een verjaardag is alleen zichtbaar als iemand dat zelf aanzet.
- Het TV-scherm toont alleen voornamen, ruimtes en nieuws, en werkt met een geheime link die je in Beheer kunt vervangen.
- Advies: meld de app even bij de directie of IT en vertel collega's welke gegevens erin staan.

## Bestanden
```
index.html            de app
tv.html               het TV-scherm (1920×1080, schaalt mee)
css/app.css           huisstijl
js/config.js          ← hier vul je de Supabase-gegevens in
js/app.js             inloggen, menu, live meldingen
js/pages/*.js         de schermen (home, lunch, koffie, agenda, social, werknemer, darts, profiel, beheer; rounds.js = rondes en standen)
js/tv.js              logica van het TV-scherm
js/push.js            pushmeldingen aan/uit
js/holidays.js        Nederlandse feestdagen
js/version.js         versienummer en "Wat is er nieuw"
supabase/schema.sql   database, beveiliging en startgegevens
supabase/functions/nos/index.ts   NOS-nieuwsfeed
supabase/functions/push/          pushmeldingen
supabase/functions/admin-users/   wachtwoord resetten door beheerders
supabase/functions/social-sync/   LinkedIn/Instagram ophalen
supabase/functions/radar/         Installatie Radar (branchenieuws)
```

## Later uitbreiden
- Koppeling met de Outlook-agenda voor de ruimtes
- Kantoorquiz
- Instagram automatisch ophalen (via Behold, als iemand het Instagram-account kan koppelen)
