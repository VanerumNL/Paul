# paul.vanerumnederland.nl stap 1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Persoonlijk klantensysteem (overzicht, scholen, schoolkaart, stichtingen, kansen) op paul.vanerumnederland.nl.

**Architecture:** Cloudflare Worker met static assets; toegang via service binding naar `vanerum-portaal` (`/api/check?site=paul`), Supabase-sessie via portaal `/api/supabase-sessie`. Vanilla JS-modules, supabase-js via CDN, demostand (localStorage) als `config.js` leeg is of `?demo` in de url.

**Tech Stack:** Cloudflare Workers, Supabase (Postgres + RLS), vanilla HTML/CSS/ES-modules, Node `node:test` voor logica, Playwright voor schermcontrole.

**Spec:** `docs/superpowers/specs/2026-12-09-paul-klantensysteem-design.md`

## Global Constraints
- Site-id `paul`, domein `paul.vanerumnederland.nl`, Worker `paul`, service binding `PORTAAL` → `vanerum-portaal`.
- Supabase `https://uqnqopoedgdoahkxhooe.supabase.co`, publishable key uit `prijslijsten/public/config.js`. Geen geheimen in de repo.
- Tabellen met prefix `crm_`, kolom `eigenaar uuid not null default auth.uid()`, RLS `eigenaar = auth.uid()` voor select/insert/update/delete.
- Alle teksten Nederlands; huisstijl Vanerum (VN Sans/Neue Montreal, geel `#fbb900`, zwart `#1e1e1e`, achtergrond `#e9e8e4`).
- Mobiel ≤ 760px: één kolom, menubalk onderin; breder: raster.

## Review Focus
- Lege database bij eerste bezoek → overzicht toont uitnodiging "Startgegevens laden", niet een kapot scherm.
- Startgegevens twee keer laden → geen dubbele scholen (import slaat bestaande `bron_sleutel` over).
- School zonder stichting, telefoon of datum → kaarten en lijsten tonen "—", geen "undefined"/"null".
- Teksten uit de data met `<` of `&` (namen, notities) → altijd ge-escaped weergegeven.
- Verlopen of ontbrekende portaalsessie → Worker stuurt naar account.vanerumnederland.nl/login; `/data/*` geeft 401 zonder toegang.

---

### Task 1: Database (supabase/schema.sql)
**Files:** Create `supabase/schema.sql`
**Produces:** tabellen `crm_stichtingen(id, eigenaar, naam, notities, aangemaakt)`, `crm_scholen(id, eigenaar, stichting_id, naam, type['klant','lead'], prioriteit, status, volgende_actie, volgende_datum, laatste_contact, productkans, potentie, adres, postcode, plaats, telefoon, email, omzet_historie, aantal_orders, laatste_order, afname, vorige_am, notities, bron_sleutel, aangemaakt, gewijzigd)`, `crm_contacten(id, eigenaar, school_id, naam, functie, telefoon, email)`, `crm_activiteiten(id, eigenaar, school_id, soort, tekst, datum)`, `crm_kansen(id, eigenaar, titel, soort, organisatie, plaats, sluitdatum, bron_url, status, school_id, stichting_id, notities, bron_sleutel, aangemaakt)`; unieke index `(eigenaar, bron_sleutel)` op scholen en kansen.
- [ ] Schrijf SQL (idempotent: `if not exists`, `drop policy if exists`).
- [ ] Controle: parse met `pglast` zonder fouten; elke tabel heeft `enable row level security` en vier policies.
- [ ] Commit.

### Task 2: Logica (public/logica.js) met tests
**Files:** Create `public/logica.js`, `test/logica.test.mjs`
**Produces:** `esc(s)`, `vandaagTeDoen(scholen, vandaag) -> [{school, reden, telaat}]` (volgende_datum ≤ vandaag, plus "lang geen contact" bij klant zonder laatste_contact/laatste_order binnen 365 dagen, max 8), `kansLabel(kans, scholen) -> 'klant'|'lead'|'koppelen'`, `filterScholen(scholen, {zoek,type,stichting,status,prioriteit})`, `naarCsv(rijen, kolommen) -> string` (`;`-gescheiden, BOM, quotes), `fmtEuro(n)`, `fmtDatum(iso)` (`d-m-jjjj`, leeg → "—").
- [ ] Tests: `esc('<a&>')==='&lt;a&amp;&gt;'`; vervallen actie geeft `telaat:true`; kans met `school_id` van klant → 'klant'; zonder koppeling → 'koppelen'; csv met `;` in waarde wordt gequote; `fmtDatum(null)==='—'`; filter zoekt in naam en plaats, hoofdletterongevoelig.
- [ ] `node --test test/` faalt, implementeer, slaagt. Commit.

### Task 3: Startgegevens (tools/maak_startdata.py → public/data/startdata.json)
**Produces:** `{stichtingen:[{sleutel,naam}], scholen:[{bron_sleutel, stichting, ...kolommen uit Task 1}], kansen:[...]}`; scholen uit de werklijst (89), kansen uit `kansen-onderweg` SIGNALS.
- [ ] Script + controle: 89 scholen, 22 stichtingen, unieke `bron_sleutel`. Commit.

### Task 4: Worker (worker.js, wrangler.jsonc) met tests
**Produces:** `fetch`: `/uitloggen`,`/login` → portaal; `/_portaal/ik`; `/_portaal/supabase` → portaal `/api/supabase-sessie`; alle overige paden alleen na `check` 200 (401 → redirect login met `terug`, 403 → pagina "Geen toegang"); `Cache-Control: private, no-store` op html en `/data/`.
- [ ] Tests met nep-`PORTAAL`/`ASSETS`: 401 html → 302 naar login; 401 op `/data/startdata.json` → 401; 200 → asset; 403 → geen-toegang-pagina. Commit.

### Task 5: Gegevenslaag (public/db.js, public/config.js)
**Produces:** `maakDb() -> {sessie(), lijst(tabel), opslaan(tabel, rij), verwijder(tabel,id), importeer(startdata) -> {nieuw, overgeslagen}}`; Supabase of demo (localStorage `paul_demo_<tabel>`).
- [ ] Demostand handmatig gecontroleerd via Task 7. Commit.

### Task 6: Schermen (public/index.html, app.css, app.js)
- Overzicht (cijfers, Vandaag te doen, Nieuwe kansen, Stichtingen), Scholen (filters, lijst/tabel), Schoolkaart (bewerken, contacten, activiteit toevoegen, lead→klant, kansen), Stichtingen + stichtingkaart, Kansen (toevoegen, koppelen), export CSV, lege-database-uitnodiging.
- [ ] Commit.

### Task 7: Controle en README
- [ ] Playwright in demostand: screenshots 390×844 en 1440×900 van overzicht, scholen, schoolkaart; geen consolefouten; dubbele import geeft 0 nieuw.
- [ ] README met eenmalige stappen (SQL draaien, site in Beheer, Worker koppelen, domein). Commit.
