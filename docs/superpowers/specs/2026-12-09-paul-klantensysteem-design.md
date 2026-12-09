# paul.vanerumnederland.nl — persoonlijk klantensysteem (ontwerp)

Datum: 9 december 2026 · Voor: Paul Westerhout, accountmanager Vanerum Nederland (rayon Oost)

## Waarom
Paul's klantgegevens staan verspreid: de werklijst Strijdplan 2027 (Claude Sheet), een oude orderexport,
adreslijsten per stichting, Kansen onderweg (aanbestedingen/DAS/nieuwbouw) en losse tools. Hij wil één eigen
plek waar hij ziet wat hij vandaag moet doen, al zijn klanten en leads beheert en nieuwe kansen koppelt aan
scholen en stichtingen. Op telefoon (tussen bezoeken) en op een groot scherm.

## Doelen (stap 1)
- **Overzicht** (startscherm): cijfers, *Vandaag te doen* (volgende acties op datum + signaal "lang geen contact"),
  *Nieuwe kansen* (met label bestaande klant / lead / koppelen), *Stichtingen*.
- **Scholen**: klanten en leads in één lijst met zoeken en filters (type, stichting, status, prioriteit). Lead → klant
  met één knop. Koppelen aan een stichting.
- **Schoolkaart**: gegevens, contactpersonen, orderhistorie (uit de oude export), notities, volgende actie met datum,
  tijdlijn van activiteiten (gebeld, gemaild, bezocht, offerte, notitie), gekoppelde kansen.
- **Stichtingen**: lijst met aantallen en omzet, kaart per stichting met zijn scholen.
- **Kansen**: zelf toevoegen (titel, soort, stichting/school, sluitdatum, bron-link, status) en koppelen.
- **Startvulling**: de 89 scholen uit de werklijst + de signalen uit Kansen onderweg.
- **Export** naar CSV (voor Excel en later Odoo).
- Goed bruikbaar op mobiel (één kolom, menubalk onderin, grote knoppen) en op een groot scherm (raster zoals de schets).

## Niet in stap 1
- Automatisch ophalen uit TenderNed/DAS-bronnen (stap 2).
- Kaart met routes, contractsignalen, Outlook-koppeling (stap 3).
- Koppeling met Odoo of RAW. Collega's als gebruikers.

## Anti-doelen
- Gegevens zichtbaar voor anderen dan Paul (ook niet voor collega's met een portaalaccount).
- Een tweede inlog naast account.vanerumnederland.nl.
- Geheimen in de repo.

## Randvoorwaarden
- Bestaande infrastructuur: Cloudflare Workers + static assets, centrale inlog `vanerum-portaal`
  (account.vanerumnederland.nl), Supabase-project `uqnqopoedgdoahkxhooe` (zelfde als Offertes en portaal).
- Claude kan niet bij Supabase of Cloudflare: Paul draait de SQL één keer en koppelt de Worker/het domein.
- Huisstijl Vanerum (Neue Montreal, geel #fbb900, strepen, logo), Nederlandse teksten.

## Aanpakken
1. Losse pagina met browseropslag — valt af: geen synchronisatie tussen telefoon en laptop.
2. Cloudflare D1 + Cloudflare Access — werkt, maar staat los van de bestaande Supabase-accounts en het portaal.
3. **Gekozen (door Paul): Supabase**, hetzelfde project als het portaal en Offertes. Eén inlog, één database,
   en stap 2 kan de aanbestedingsgegevens in hetzelfde project zetten zodat ook Kansen onderweg ervan kan lezen.

## Hoe (vastgelegd)
- **Repo** `VanerumNL/paul`, Worker `paul`, custom domain `paul.vanerumnederland.nl`.
- **Toegang**: Worker vraagt via service binding `PORTAAL` aan `vanerum-portaal` `/api/check?site=paul`.
  Paul zet de site *paul* in Beheer en geeft alleen zichzelf toegang.
- **Supabase-sessie**: zoals Offertes, via `/_portaal/supabase` → portaal `/api/supabase-sessie`
  (vereist toegang tot *offertes*, die Paul heeft).
- **Database**: tabellen met prefix `crm_` (stichtingen, scholen, contacten, activiteiten, kansen, orders),
  elke rij heeft `eigenaar uuid default auth.uid()`; RLS: alleen `eigenaar = auth.uid()`.
  Startvulling via een import-knop (JSON in de repo, alleen leesbaar na inloggen) die de rijen onder Paul's account aanmaakt.
- **Frontend**: vanilla HTML/CSS/JS-modules, supabase-js via CDN, hash-routes (`#/`, `#/scholen`, `#/school/<id>`,
  `#/stichtingen`, `#/kansen`). Geen buildstap.

## Aan de bouwer
Indeling van schermen in detail, filters, kleuren binnen de huisstijl, testopzet.
