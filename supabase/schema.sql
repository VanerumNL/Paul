-- paul.vanerumnederland.nl: persoonlijk klantensysteem
-- Draai dit één keer in Supabase → SQL Editor (zelfde project als Offertes en het portaal).
-- Mag vaker gedraaid worden: alles is "if not exists" / "drop policy if exists".
--
-- Elke rij hoort bij één account (kolom eigenaar). De regels hieronder laten alleen de eigenaar
-- zijn eigen rijen zien en wijzigen. Collega's met een portaalaccount zien hier dus niets van.

create table if not exists public.crm_stichtingen (
  id uuid primary key default gen_random_uuid(),
  eigenaar uuid not null default auth.uid() references auth.users (id) on delete cascade,
  naam text not null,
  notities text,
  bron_sleutel text,
  aangemaakt timestamptz not null default now()
);

create table if not exists public.crm_scholen (
  id uuid primary key default gen_random_uuid(),
  eigenaar uuid not null default auth.uid() references auth.users (id) on delete cascade,
  stichting_id uuid references public.crm_stichtingen (id) on delete set null,
  naam text not null,
  type text not null default 'lead' check (type in ('klant', 'lead')),
  prioriteit text check (prioriteit in ('A', 'B', 'C')),
  status text not null default 'Nog benaderen',
  volgende_actie text,
  volgende_datum date,
  laatste_contact date,
  productkans text,
  potentie numeric(12, 2),
  adres text,
  postcode text,
  plaats text,
  telefoon text,
  email text,
  omzet_historie numeric(12, 2),
  aantal_orders integer,
  laatste_order date,
  afname text,
  vorige_am text,
  naam_orderhistorie text,
  notities text,
  bron_sleutel text,
  aangemaakt timestamptz not null default now(),
  gewijzigd timestamptz not null default now()
);

create table if not exists public.crm_contacten (
  id uuid primary key default gen_random_uuid(),
  eigenaar uuid not null default auth.uid() references auth.users (id) on delete cascade,
  school_id uuid not null references public.crm_scholen (id) on delete cascade,
  naam text not null,
  functie text,
  telefoon text,
  email text,
  aangemaakt timestamptz not null default now()
);

create table if not exists public.crm_activiteiten (
  id uuid primary key default gen_random_uuid(),
  eigenaar uuid not null default auth.uid() references auth.users (id) on delete cascade,
  school_id uuid not null references public.crm_scholen (id) on delete cascade,
  soort text not null default 'notitie' check (soort in ('gebeld', 'gemaild', 'bezocht', 'offerte', 'notitie')),
  tekst text,
  datum date not null default current_date,
  aangemaakt timestamptz not null default now()
);

create table if not exists public.crm_kansen (
  id uuid primary key default gen_random_uuid(),
  eigenaar uuid not null default auth.uid() references auth.users (id) on delete cascade,
  titel text not null,
  soort text,
  organisatie text,
  plaats text,
  sluitdatum date,
  bron_url text,
  status text not null default 'Nieuw' check (status in ('Nieuw', 'Bekijken', 'Inschrijven', 'Ingeschreven', 'Gewonnen', 'Verloren', 'Niet relevant')),
  school_id uuid references public.crm_scholen (id) on delete set null,
  stichting_id uuid references public.crm_stichtingen (id) on delete set null,
  notities text,
  bron_sleutel text,
  aangemaakt timestamptz not null default now()
);

-- Indexen: op eigenaar (gebruikt door de regels) en op de koppelingen
create index if not exists crm_stichtingen_eigenaar on public.crm_stichtingen (eigenaar);
create index if not exists crm_scholen_eigenaar on public.crm_scholen (eigenaar);
create index if not exists crm_scholen_stichting on public.crm_scholen (stichting_id);
create index if not exists crm_contacten_school on public.crm_contacten (school_id);
create index if not exists crm_contacten_eigenaar on public.crm_contacten (eigenaar);
create index if not exists crm_activiteiten_school on public.crm_activiteiten (school_id);
create index if not exists crm_activiteiten_eigenaar on public.crm_activiteiten (eigenaar);
create index if not exists crm_kansen_eigenaar on public.crm_kansen (eigenaar);
create index if not exists crm_kansen_school on public.crm_kansen (school_id);
create index if not exists crm_kansen_stichting on public.crm_kansen (stichting_id);
-- Startgegevens twee keer laden geeft geen dubbele rijen
create unique index if not exists crm_stichtingen_bron on public.crm_stichtingen (eigenaar, bron_sleutel);
create unique index if not exists crm_scholen_bron on public.crm_scholen (eigenaar, bron_sleutel);
create unique index if not exists crm_kansen_bron on public.crm_kansen (eigenaar, bron_sleutel);

-- gewijzigd bijhouden op scholen
create or replace function public.crm_gewijzigd() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.gewijzigd := now();
  return new;
end $$;
drop trigger if exists crm_scholen_gewijzigd on public.crm_scholen;
create trigger crm_scholen_gewijzigd before update on public.crm_scholen
  for each row execute function public.crm_gewijzigd();

-- Toegang: alleen de eigenaar, alleen ingelogd
do $$
declare t text;
begin
  foreach t in array array['crm_stichtingen', 'crm_scholen', 'crm_contacten', 'crm_activiteiten', 'crm_kansen'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('drop policy if exists %I on public.%I', t || '_lezen', t);
    execute format('drop policy if exists %I on public.%I', t || '_toevoegen', t);
    execute format('drop policy if exists %I on public.%I', t || '_wijzigen', t);
    execute format('drop policy if exists %I on public.%I', t || '_verwijderen', t);
    execute format('create policy %I on public.%I for select to authenticated using (eigenaar = (select auth.uid()))', t || '_lezen', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (eigenaar = (select auth.uid()))', t || '_toevoegen', t);
    execute format('create policy %I on public.%I for update to authenticated using (eigenaar = (select auth.uid())) with check (eigenaar = (select auth.uid()))', t || '_wijzigen', t);
    execute format('create policy %I on public.%I for delete to authenticated using (eigenaar = (select auth.uid()))', t || '_verwijderen', t);
  end loop;
end $$;

-- Laat de database-API (PostgREST) de nieuwe tabellen meteen kennen
notify pgrst, 'reload schema';
