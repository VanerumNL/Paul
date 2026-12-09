// Gegevenslaag: Supabase op paul.vanerumnederland.nl, anders (lokaal of met ?demo) een demostand in deze browser.
import { SUPABASE_URL, SUPABASE_KEY } from "./config.js";

export const TABELLEN = ["crm_stichtingen", "crm_scholen", "crm_contacten", "crm_activiteiten", "crm_kansen"];
export const DEMO = new URLSearchParams(location.search).has("demo") || !location.hostname.endsWith("vanerumnederland.nl");

const haal = (pad) => fetch(pad, { cache: "no-store", credentials: "same-origin" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);

/** Schoolvelden die in de database staan (de rest van een object wordt niet opgeslagen). */
export const SCHOOL_VELDEN = ["stichting_id", "naam", "type", "prioriteit", "status", "volgende_actie", "volgende_datum", "laatste_contact",
  "productkans", "potentie", "adres", "postcode", "plaats", "telefoon", "email", "omzet_historie", "aantal_orders", "laatste_order",
  "afname", "vorige_am", "naam_orderhistorie", "notities", "bron_sleutel"];
const VELDEN = {
  crm_stichtingen: ["naam", "notities", "bron_sleutel"],
  crm_scholen: SCHOOL_VELDEN,
  crm_contacten: ["school_id", "naam", "functie", "telefoon", "email"],
  crm_activiteiten: ["school_id", "soort", "tekst", "datum"],
  crm_kansen: ["titel", "soort", "organisatie", "plaats", "sluitdatum", "bron_url", "status", "school_id", "stichting_id", "notities", "bron_sleutel"],
};
const leeg = (v) => (v === "" || v === undefined ? null : v);
export function alleenVelden(tabel, rij) {
  const uit = {};
  for (const k of VELDEN[tabel]) if (k in rij) uit[k] = leeg(rij[k]);
  return uit;
}

export async function maakDb() {
  return DEMO ? demoDb() : supabaseDb();
}

/* ---------------- Supabase ---------------- */
async function supabaseDb() {
  const { createClient } = await import("https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm");
  const sb = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: true, autoRefreshToken: true, storageKey: "paul-crm" } });
  const must = ({ data, error }) => {
    if (error) throw new Error(error.message);
    return data;
  };
  const api = {
    demo: false,
    async sessie() {
      const ik = await haal("/_portaal/ik");
      if (!ik) return null;
      let s = (await sb.auth.getSession()).data.session;
      if (!s || String(s.user.email || "").toLowerCase() !== String(ik.email || "").toLowerCase()) {
        if (s) await sb.auth.signOut({ scope: "local" });
        const t = await haal("/_portaal/supabase");
        if (!t || !t.access_token) throw new Error("Geen databasesessie gekregen. Heb je toegang tot Offertes in het accountsysteem?");
        const r = await sb.auth.setSession({ access_token: t.access_token, refresh_token: t.refresh_token });
        if (r.error || !r.data.session) throw new Error("Databasesessie starten lukt niet.");
        s = r.data.session;
      }
      return { naam: ik.naam, email: ik.email };
    },
    async lijst(tabel) {
      const alle = [];
      for (let van = 0; ; van += 1000) {
        const deel = must(await sb.from(tabel).select("*").order("aangemaakt").range(van, van + 999));
        alle.push(...deel);
        if (deel.length < 1000) return alle;
      }
    },
    async opslaan(tabel, rij) {
      const data = alleenVelden(tabel, rij);
      if (!rij.id) return must(await sb.from(tabel).insert(data).select().single());
      return must(await sb.from(tabel).update(data).eq("id", rij.id).select().single());
    },
    async verwijder(tabel, id) {
      must(await sb.from(tabel).delete().eq("id", id));
    },
    async upsertNieuw(tabel, rijen) {
      if (!rijen.length) return [];
      return must(await sb.from(tabel).upsert(rijen, { onConflict: "eigenaar,bron_sleutel", ignoreDuplicates: true }).select());
    },
  };
  return api;
}

/* ---------------- Demostand (localStorage) ---------------- */
function demoDb() {
  const sleutel = (t) => "paul_demo_" + t;
  const lees = (t) => {
    try { return JSON.parse(localStorage.getItem(sleutel(t)) || "[]"); } catch (e) { return []; }
  };
  const schrijf = (t, rijen) => {
    try { localStorage.setItem(sleutel(t), JSON.stringify(rijen)); } catch (e) {}
  };
  const nu = () => new Date().toISOString();
  return {
    demo: true,
    async sessie() { return { naam: "Demo", email: "demo@vanerum.nl" }; },
    async lijst(t) { return lees(t); },
    async opslaan(t, rij) {
      const rijen = lees(t);
      const data = alleenVelden(t, rij);
      if (!rij.id) {
        const n = { id: crypto.randomUUID(), aangemaakt: nu(), ...data };
        if (t === "crm_activiteiten" && !n.datum) n.datum = nu().slice(0, 10);
        rijen.push(n); schrijf(t, rijen); return n;
      }
      const i = rijen.findIndex((x) => x.id === rij.id);
      if (i < 0) throw new Error("Niet gevonden");
      rijen[i] = { ...rijen[i], ...data, gewijzigd: nu() }; schrijf(t, rijen); return rijen[i];
    },
    async verwijder(t, id) { schrijf(t, lees(t).filter((x) => x.id !== id)); },
    async upsertNieuw(t, rijen) {
      const bestaand = lees(t);
      const bekend = new Set(bestaand.map((x) => x.bron_sleutel).filter(Boolean));
      const nieuw = rijen.filter((r) => !bekend.has(r.bron_sleutel)).map((r) => ({ id: crypto.randomUUID(), aangemaakt: nu(), ...r }));
      schrijf(t, [...bestaand, ...nieuw]);
      return nieuw;
    },
  };
}

/**
 * Startgegevens laden. Bestaande rijen (zelfde bron_sleutel) worden overgeslagen, dus dit kan veilig vaker.
 * Contactpersonen ("Naam1, Naam2") worden alleen aangemaakt bij scholen die nu nieuw zijn.
 */
export async function importeer(db, start) {
  await db.upsertNieuw("crm_stichtingen", start.stichtingen.map((s) => ({ naam: s.naam, bron_sleutel: s.bron_sleutel })));
  const stId = Object.fromEntries((await db.lijst("crm_stichtingen")).map((s) => [s.bron_sleutel, s.id]));
  const scholen = start.scholen.map((s) => alleenVelden("crm_scholen", { ...s, stichting_id: s.stichting ? stId[s.stichting] || null : null }));
  const nieuweScholen = await db.upsertNieuw("crm_scholen", scholen);
  const perSleutel = Object.fromEntries(start.scholen.map((s) => [s.bron_sleutel, s]));
  for (const n of nieuweScholen) {
    const bron = perSleutel[n.bron_sleutel];
    const namen = String((bron && bron.contacten) || "").split(",").map((x) => x.trim()).filter(Boolean);
    for (const naam of namen) await db.opslaan("crm_contacten", { school_id: n.id, naam });
  }
  const kansen = start.kansen.map((k) => alleenVelden("crm_kansen", { ...k, stichting_id: k.stichting ? stId[k.stichting] || null : null }));
  const nieuweKansen = await db.upsertNieuw("crm_kansen", kansen);
  return { scholen: nieuweScholen.length, kansen: nieuweKansen.length, overgeslagen: scholen.length - nieuweScholen.length };
}
