# paul.vanerumnederland.nl

Paul's persoonlijke klantensysteem voor rayon Oost: overzicht van wat er vandaag moet gebeuren, klanten en leads,
schoolkaarten met contactpersonen en tijdlijn, stichtingen en kansen (aanbestedingen, DAS, nieuwbouw).
Werkt op telefoon en op een groot scherm.

## Onderdelen

| Bestand | Wat |
| --- | --- |
| `public/index.html`, `app.js`, `app.css` | De site (geen buildstap) |
| `public/logica.js` | Rekenwerk zonder browser: vandaag te doen, kanslabels, filters, CSV (getest in `test/`) |
| `public/db.js`, `public/config.js` | Supabase, of een demostand in de browser (lokaal of met `?demo`) |
| `public/data/startdata.json` | 89 scholen uit de werklijst Strijdplan 2027, 21 stichtingen, 58 kansen uit Kansen onderweg. Alleen bereikbaar na inloggen |
| `tools/maak_startdata.mjs` | Maakt `startdata.json` opnieuw |
| `worker.js`, `wrangler.jsonc` | Cloudflare Worker `paul`: alles achter de centrale inlog |
| `supabase/schema.sql` | Tabellen `crm_*` en de toegangsregels |
| `docs/superpowers/` | Ontwerp en bouwplan |

## In de buurt

Vanaf een schoolkaart (rond die school) of vanaf Vandaag (rond je gps-locatie). Adressen worden omgezet naar
coördinaten met de PDOK Locatieserver (overheid, gratis) en in de browser onthouden. Andere scholen komen uit
OpenStreetMap (Overpass API); scholen die al in het systeem staan worden eruit gefilterd. Er gaan alleen adressen
en coördinaten naar deze diensten, geen namen van contactpersonen of notities.

## DAS-scholen

`public/data/das-scholen.json`: 604 scholen van 45 besturen die meubilair inkopen via een DAS (OIG Meubilair PO en de
DAS-systemen uit Scholen & Aanbestedingen), met adres en coördinaten uit de DUO-scholenlijst. Gebruikt in *In de buurt*
(eigen blok, label DAS) en op de pagina *DAS-scholen* (via Stichtingen). Een klant krijgt geen DAS-label; een lead wel,
ook op de schoolkaart. Alleen bereikbaar na inloggen.

## Contracten en aanbestedingen meubilair

`public/data/aanbestedingen.json`: per school (DUO-vestigingscode) de status uit Scholen & Aanbestedingen: contract
(leverancier, einddatum of gunningsjaar), aanbesteding loopt, of DAS. Alleen meubilair; contracten voor leermiddelen,
OLP, lesmethoden en lockers zijn eruit gefilterd. In *In de buurt* krijgt elke school een label (ook OpenStreetMap-scholen:
koppeling op naam plus postcode of afstand < 3 km), en op de schoolkaart staat een melding. Geel = loopt binnen een half
jaar af, is verlopen, of er loopt een aanbesteding.

Momentopname van 23-11-2026. Opnieuw maken na wijzigingen in Scholen & Aanbestedingen (export van de collectie `edits`
en de DUO-lijsten uit die site):

    python3 -I tools/maak_aanbestedingen.py import.json SCHOLEN.json SCHOOL_LOC.json public/data/aanbestedingen.json

## Uit Kansen onderweg

De kansen uit Kansen onderweg (nieuwbouw, renovatie, IHP's, aanbestedingen, DAS'en) zitten al in de startgegevens. In
*In de buurt* staan nu ook:

- **Kansen in de buurt**: open kansen waarvan de plaats (of gemeente) binnen de straal ligt. Het middelpunt van de plaats
  komt van PDOK en wordt op het apparaat onthouden.
- **Zoek zelf verder**: dezelfde zes zoekknoppen als in Kansen onderweg (TenderNed, IHP, vergunningen, nieuws,
  raadsstukken, Scholen op de kaart) voor de plaats van de school of, bij je gps-locatie, de woonplaats via PDOK.

## Signalen uit Scholen & Aanbestedingen

37 signalen (TenderNed, TED, Offrada, Tenderapp) staan als kansen in de startgegevens, met het advies als status:
*doen* → Inschrijven, *toetreden* (DAS) en *twijfel* → Bekijken, *gesloten* → Nieuw (volg de gunning). Toelichting,
kans, waarde, leverancier en mogelijke scholen staan in de notities. Twee signalen die al uit Kansen onderweg kwamen
(zelfde bron) zijn overgeslagen. In de app: **Cijfers → Nieuwe gegevens ophalen** voegt alleen de nieuwe toe.

Bijwerken: `python3 -I tools/maak_signalen.py import.json SCHOLEN.json` (maakt `tools/signalen-kansen.json` en werkt
`public/data/startdata.json` bij).

## Langs de route

Scherm *Langs de route* (via Vandaag, In de buurt of de schoolkaart): van je locatie of een school naar kantoor of een
ander adres. Toont klanten, leads, open kansen, scholen waar het meubilaircontract afloopt of een aanbesteding loopt, en
(optioneel) DAS-scholen binnen 1–10 km van de route, op volgorde van de rit. De route komt van de openbare
OSRM-server (OpenStreetMap, geen sleutel); is die niet bereikbaar, dan rekent de app met een rechte lijn. Adressen via PDOK.

## Hoe de toegang werkt

- Inloggen gaat via **account.vanerumnederland.nl** (Worker `vanerum-portaal`). De Worker vraagt via de service binding
  `PORTAAL` of de bezoeker toegang heeft tot de site `paul`.
- De site haalt via `/_portaal/supabase` een Supabase-sessie op, net als Offertes. Er is dus geen tweede inlog.
- In Supabase heeft elke rij een `eigenaar`. De regels laten alleen de eigenaar zijn eigen rijen zien en wijzigen,
  dus ook collega's met een portaalaccount zien hier niets van.
- Er staan geen geheimen in deze repo.

## Eenmalig instellen

1. **Database**: Supabase (project van Offertes) → *SQL Editor* → plak `supabase/schema.sql` → *Run*.
   Mag later nog eens: er gaat niets verloren.
2. **Site in het accountsysteem**: account.vanerumnederland.nl → *Beheer* → site toevoegen:
   id `paul`, naam *Rayon Oost (Paul)*, adres `https://paul.vanerumnederland.nl`. Geef alleen jezelf toegang.
3. **Cloudflare**: *Workers & Pages* → *Create* → *Import a repository* → `VanerumNL/paul` (zelfde manier als de andere sites).
   Build command leeg, deploy command `npx wrangler deploy`. `wrangler.jsonc` koppelt het adres paul.vanerumnederland.nl
   en de service binding naar `vanerum-portaal`. Elke push naar `main` wordt daarna vanzelf uitgerold.
4. Open **paul.vanerumnederland.nl** en klik op *Startgegevens laden*.

## Lokaal bekijken en testen

```bash
cd public && python3 -m http.server 8765   # http://localhost:8765 draait in demostand
npm test                                    # logica en Worker
```
