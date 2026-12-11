// Pure hulpfuncties zonder browser of database: zo zijn ze los te testen (test/logica.test.mjs).

const HTML = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const esc = (s) => (s == null ? "" : String(s).replace(/[&<>"']/g, (c) => HTML[c]));

export function fmtDatum(iso) {
  if (!iso) return "—";
  const [j, m, d] = String(iso).slice(0, 10).split("-").map(Number);
  return j && m && d ? `${d}-${m}-${j}` : "—";
}

const euro = new Intl.NumberFormat("nl-NL", { maximumFractionDigits: 0 });
export const fmtEuro = (n) => (n == null || n === "" || isNaN(Number(n)) ? "—" : "€ " + euro.format(Number(n)));

const dag = (iso) => Date.UTC(...String(iso).slice(0, 10).split("-").map((x, i) => Number(x) - (i === 1 ? 1 : 0)));
/** Aantal dagen van vandaag tot datum (negatief = verleden). */
export const dagenTot = (iso, vandaag) => Math.round((dag(iso) - dag(vandaag)) / 86400000);

export const vandaagIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

const AFGESLOTEN = new Set(["Geen behoefte (nu)", "Verloren"]);

/**
 * Wat moet er vandaag gebeuren?
 * 1. scholen met een volgende actie op of voor vandaag (oudste eerst)
 * 2. klanten waar al een jaar geen contact of order was (max 3, als signaal)
 */
export function vandaagTeDoen(scholen, vandaag, max = 8) {
  const acties = scholen
    .filter((s) => s.volgende_datum && dagenTot(s.volgende_datum, vandaag) <= 0)
    .map((s) => ({ school: s, reden: s.volgende_actie || "Actie", telaat: Math.max(0, -dagenTot(s.volgende_datum, vandaag)) }))
    .sort((a, b) => b.telaat - a.telaat);
  const metActie = new Set(acties.map((a) => a.school.id));
  const stil = scholen
    .filter((s) => s.type === "klant" && !metActie.has(s.id) && !AFGESLOTEN.has(s.status) && !s.volgende_datum)
    .filter((s) => {
      const laatst = [s.laatste_contact, s.laatste_order].filter(Boolean).sort().pop();
      return !laatst || dagenTot(laatst, vandaag) < -365;
    })
    .slice(0, 3)
    .map((s) => ({ school: s, reden: "Lang geen contact", telaat: null }));
  return [...acties, ...stil].slice(0, max);
}

/** Label voor een kans: hoort hij bij een klant, een lead, of moet hij nog gekoppeld worden? */
export function kansLabel(kans, scholen) {
  if (kans.school_id) {
    const s = scholen.find((x) => x.id === kans.school_id);
    if (s) return s.type === "klant" ? "klant" : "lead";
  }
  if (kans.stichting_id) {
    const onder = scholen.filter((x) => x.stichting_id === kans.stichting_id);
    return onder.some((x) => x.type === "klant") ? "klant" : "lead";
  }
  return "koppelen";
}

const klein = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

export function filterScholen(scholen, f = {}) {
  const zoek = klein(f.zoek).trim();
  return scholen.filter(
    (s) =>
      (!zoek || klein(s.naam).includes(zoek) || klein(s.plaats).includes(zoek) || klein(s.contact_namen).includes(zoek)) &&
      (!f.type || s.type === f.type) &&
      (!f.stichting || (f.stichting === "-" ? !s.stichting_id : s.stichting_id === f.stichting)) &&
      (!f.status || s.status === f.status) &&
      (!f.prioriteit || (f.prioriteit === "-" ? !s.prioriteit : s.prioriteit === f.prioriteit))
  );
}

/** CSV voor Excel (Nederlands): puntkomma's, BOM, waarden met ; " of regeleinde tussen quotes. */
export function naarCsv(rijen, kolommen) {
  const cel = (v) => {
    const t = v == null ? "" : String(v);
    return /[;"\r\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t;
  };
  const kop = kolommen.map(([, titel]) => cel(titel)).join(";");
  const regels = rijen.map((r) => kolommen.map(([k]) => cel(r[k])).join(";"));
  return "﻿" + [kop, ...regels].join("\r\n") + "\r\n";
}

export const STATUSSEN = ["Nog benaderen", "Gemaild", "Gebeld", "Afspraak gepland", "Bezocht", "Offerte uitgebracht", "Gewonnen", "Verloren", "Geen behoefte (nu)"];
export const KANS_STATUSSEN = ["Nieuw", "Bekijken", "Inschrijven", "Ingeschreven", "Gewonnen", "Verloren", "Niet relevant"];
export const SOORTEN = { gebeld: "Gebeld", gemaild: "Gemaild", bezocht: "Bezocht", offerte: "Offerte", notitie: "Notitie" };

/** Datum (jjjj-mm-dd) plus een aantal dagen, zonder tijdzone-gedoe. */
export function plusDagen(iso, n) {
  const d = new Date(dag(iso) + n * 86400000);
  return d.toISOString().slice(0, 10);
}

/** De komende werkdagen (ma-vr) vanaf vandaag, vandaag meegeteld als het een werkdag is. */
export function werkdagen(vandaag, aantal) {
  const uit = [];
  for (let i = 0; uit.length < aantal && i < 30; i++) {
    const d = plusDagen(vandaag, i);
    const wd = new Date(dag(d)).getUTCDay();
    if (wd !== 0 && wd !== 6) uit.push(d);
  }
  return uit;
}

// Kleine vaste hash, zodat "nieuw benaderen" de hele dag dezelfde scholen toont en per dag wisselt.
const hash = (s) => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };
const PRIO = { A: 0, B: 1, C: 2 };

/**
 * Het dagplan voor het werkscherm Vandaag.
 * opties: aantalNieuw (standaard 3), overgeslagen (ids die vandaag niet terug hoeven), gedaanVandaag (aantal activiteiten van vandaag)
 */
export function dagplan(scholen, kansen, vandaag, opties = {}) {
  const { aantalNieuw = 3, overgeslagen = [], gedaanVandaag = 0 } = opties;
  const metDatum = scholen.filter((s) => s.volgende_datum);
  const oud = (a, b) => a.volgende_datum.localeCompare(b.volgende_datum) || String(a.naam).localeCompare(String(b.naam));
  const telaat = metDatum.filter((s) => dagenTot(s.volgende_datum, vandaag) < 0).sort(oud);
  const vandaagLijst = metDatum.filter((s) => dagenTot(s.volgende_datum, vandaag) === 0).sort(oud);

  const overslaan = new Set(overgeslagen);
  const nieuw = scholen
    .filter((s) => s.type === "lead" && s.status === "Nog benaderen" && !s.volgende_datum && !overslaan.has(s.id))
    .sort((a, b) => (PRIO[a.prioriteit] ?? 3) - (PRIO[b.prioriteit] ?? 3) || hash(a.id + vandaag) - hash(b.id + vandaag))
    .slice(0, aantalNieuw);

  const stil = scholen
    .filter((s) => s.type === "klant" && !s.volgende_datum && !AFGESLOTEN.has(s.status))
    .filter((s) => {
      const laatst = [s.laatste_contact, s.laatste_order].filter(Boolean).sort().pop();
      return !laatst || dagenTot(laatst, vandaag) < -365;
    })
    .sort((a, b) => (PRIO[a.prioriteit] ?? 3) - (PRIO[b.prioriteit] ?? 3) || (Number(b.omzet_historie) || 0) - (Number(a.omzet_historie) || 0))
    .slice(0, 3);

  const open = kansen.filter((k) => !["Gewonnen", "Verloren", "Niet relevant", "Ingeschreven"].includes(k.status));
  const kansenNieuw = open.filter((k) => k.status === "Nieuw");
  const kansenSluitend = open
    .filter((k) => k.status !== "Nieuw" && k.sluitdatum && dagenTot(k.sluitdatum, vandaag) >= 0 && dagenTot(k.sluitdatum, vandaag) <= 14)
    .sort((a, b) => a.sluitdatum.localeCompare(b.sluitdatum));

  const week = werkdagen(vandaag, 5).map((d) => ({ datum: d, aantal: metDatum.filter((s) => s.volgende_datum === d).length }));
  const open_ = telaat.length + vandaagLijst.length + nieuw.length;
  return { telaat, vandaag: vandaagLijst, nieuw, stil, kansenNieuw, kansenSluitend, week, gedaan: gedaanVandaag, totaal: gedaanVandaag + open_ };
}

/* ---------- in de buurt ---------- */

/** Afstand in km tussen twee punten [breedte, lengte] (haversine). */
export function afstandKm([la1, lo1], [la2, lo2]) {
  const r = (x) => (x * Math.PI) / 180;
  const a = Math.sin(r(la2 - la1) / 2) ** 2 + Math.cos(r(la1)) * Math.cos(r(la2)) * Math.sin(r(lo2 - lo1) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(a)));
}

const km1 = new Intl.NumberFormat("nl-NL", { maximumFractionDigits: 1, minimumFractionDigits: 1 });
export const fmtKm = (d) => (d < 1 ? Math.round(d * 100) * 10 + " m" : d < 10 ? km1.format(d) + " km" : Math.round(d) + " km");

/** Punt uit een antwoord van de PDOK Locatieserver: "POINT(lengte breedte)" → [breedte, lengte]. */
export function pdokPunt(antwoord) {
  const doc = antwoord?.response?.docs?.[0];
  const m = doc?.centroide_ll?.match(/POINT\(([-\d.]+) ([-\d.]+)\)/);
  return m ? [Number(m[2]), Number(m[1])] : null;
}

/** Vaste sleutel voor een adres, om opgezochte punten te onthouden. */
export function adresSleutel(s) {
  const pc = String(s.postcode || "").replace(/\s/g, "").toUpperCase();
  const delen = [String(s.adres || "").trim().toLowerCase(), pc, pc ? "" : String(s.plaats || "").trim().toLowerCase()].filter(Boolean);
  return s.adres || pc ? delen.join("|") : null;
}

/** School uit OpenStreetMap (Overpass, "out center tags") naar ons formaat; zonder naam → null. */
export function osmNaarSchool(el) {
  const t = el.tags || {};
  if (!t.name) return null;
  const lat = el.lat ?? el.center?.lat, lon = el.lon ?? el.center?.lon;
  if (lat == null || lon == null) return null;
  return {
    osm_id: el.type + "/" + el.id, naam: t.name,
    adres: [t["addr:street"], t["addr:housenumber"]].filter(Boolean).join(" ") || null,
    postcode: t["addr:postcode"] || null, plaats: t["addr:city"] || null,
    soort: t["isced:level"] === "1" || /basis|obs|cbs|kindcentrum|ikc|kc /i.test(t.name) ? "PO" : /college|lyceum|gymnasium|vmbo|havo|vwo/i.test(t.name) ? "VO" : t["isced:level"] ? "VO/MBO" : null,
    website: t.website || t["contact:website"] || null, punt: [lat, lon],
  };
}

const VOORVOEGSELS = /^(obs|cbs|rkbs|pcbs|kbs|ikc|kc|bs|sbo|so|vso|o\.b\.s\.|c\.b\.s\.|basisschool|kindcentrum|integraal kindcentrum|openbare basisschool|christelijke basisschool|school|de|het|'t)\s+/;
const kern = (n) => {
  let s = String(n || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[‘’`´]/g, "'").replace(/[^a-z0-9' ]/g, " ").replace(/\s+/g, " ").trim();
  for (let i = 0; i < 4; i++) s = s.replace(VOORVOEGSELS, "");
  return s.trim();
};
/** Is dit (vrijwel) dezelfde school? Vergelijkt de naam zonder voorvoegsels als OBS, KC, De. */
export function lijktOp(a, b) {
  const x = kern(a), y = kern(b);
  if (!x || !y) return false;
  if (x === y) return true;
  const [kort, lang] = x.length <= y.length ? [x, y] : [y, x];
  return kort.length >= 6 && lang.startsWith(kort) && lang.length - kort.length <= 4;
}

/** Zoek een school uit het systeem in de DAS-lijst: zelfde postcode en lijkende naam, of lijkende naam in dezelfde plaats. */
export function dasMatch(s, dasScholen) {
  const pc = String(s.postcode || "").replace(/\s/g, "").toUpperCase();
  const plaats = String(s.plaats || "").toLowerCase().replace(/^'s[ -]?/, "");
  return dasScholen.find((d) => {
    if (!lijktOp(d.naam, s.naam)) return false;
    const dpc = String(d.postcode || "").replace(/\s/g, "").toUpperCase();
    if (pc && dpc) return pc === dpc;
    return plaats && String(d.plaats || "").toLowerCase().replace(/^'s[ -]?/, "") === plaats;
  }) || null;
}

/* ---------- aanbestedingen / contracten (Scholen & Aanbestedingen) ---------- */
const MAANDEN = ["jan", "feb", "mrt", "apr", "mei", "jun", "jul", "aug", "sep", "okt", "nov", "dec"];
const maandJaar = (iso) => MAANDEN[Number(iso.slice(5, 7)) - 1] + " " + iso.slice(0, 4);

/** Leveranciersnaam zonder rechtsvorm, "Nederland" en hoofdletterverschillen. */
export function kortLev(naam) {
  const s = String(naam || "").replace(/\b(b\.?v\.?|n\.?v\.?)(?=\s|$)/gi, "").replace(/\bnederland\b/gi, "").replace(/\s+/g, " ").trim();
  return s.split(" ").map((w) => (w.length > 2 && w === w.toUpperCase() ? w : w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())).join(" ");
}

/** Zoek een OpenStreetMap-school in de contractenlijst: lijkende naam en zelfde postcode, of (zonder postcode) binnen 3 km. */
export function contractVoorOsm(o, lijst) {
  const pc = String(o.postcode || "").replace(/\s/g, "").toUpperCase();
  return lijst.find((c) => {
    if (!lijktOp(c.naam, o.naam)) return false;
    const cpc = String(c.postcode || "").replace(/\s/g, "").toUpperCase();
    if (pc && cpc) return pc === cpc;
    return c.punt && o.punt && afstandKm(c.punt, o.punt) < 3;
  }) || null;
}

/** Korte tekst en kleur voor de contractstatus van een school. klasse: contract | afloop | das. */
export function contractLabel(c, vandaag) {
  if (!c) return null;
  if (c.status === "das") return { tekst: "DAS", klasse: "das" };
  if (c.status === "aanbesteding") return { tekst: "Aanbesteding loopt", klasse: "afloop" };
  const lev = kortLev(c.leverancier);
  const kop = lev ? "Contract " + lev : "Contract (leverancier onbekend)";
  if (c.einddatum) {
    const dagen = dagenTot(c.einddatum, vandaag);
    if (dagen < 0) return { tekst: kop + " · verlopen " + maandJaar(c.einddatum), klasse: "afloop" };
    if (dagen <= 183) return { tekst: kop + " · loopt af " + maandJaar(c.einddatum), klasse: "afloop" };
    return { tekst: kop + " · tot " + maandJaar(c.einddatum), klasse: "contract" };
  }
  if (c.gegund) return { tekst: kop + " · gegund " + c.gegund.slice(0, 4), klasse: "contract" };
  return { tekst: kop, klasse: "contract" };
}

/* ---------- uit Kansen onderweg ---------- */
/** Plaats van een kans (voor de komma), of null voor landelijke kansen of zonder plaats. */
export function kansPlaats(k) {
  const p = String(k?.plaats || "").split(",")[0].trim();
  if (!p || /^heel nederland$/i.test(p) || p === "*") return null;
  return p;
}

/** Zoekopdrachten voor een plaats (zelfde knoppen als in Kansen onderweg). */
export function zoekLinks(plaats) {
  const g = (q) => "https://www.google.com/search?q=" + encodeURIComponent(q);
  return [
    ["Aanbestedingen", "TenderNed, meubilair", `site:tenderned.nl meubilair school ${plaats}`],
    ["Huisvestingsplan", "IHP van de gemeente", `integraal huisvestingsplan onderwijs ${plaats}`],
    ["Vergunningen", "Officiële bekendmakingen", `site:officielebekendmakingen.nl omgevingsvergunning school ${plaats}`],
    ["Nieuws", "Nieuwbouw en renovatie", `school nieuwbouw OR renovatie OR verbouwing ${plaats} ${new Date().getFullYear()}`],
    ["Raadsstukken", "Krediet onderwijshuisvesting", `raadsvoorstel krediet onderwijshuisvesting ${plaats}`],
    ["Scholen", "Scholen op de kaart", `site:scholenopdekaart.nl ${plaats}`],
  ].map(([titel, sub, q]) => ({ titel, sub, url: g(q) }));
}

/** Woonplaats uit een PDOK reverse-antwoord. */
export function pdokWoonplaats(antwoord) {
  return antwoord?.response?.docs?.[0]?.woonplaatsnaam || null;
}

/* ---------- langs de route ---------- */
/** Kortste afstand (km) van punt p tot een lijn van punten, en hoeveel km langs de lijn dat punt ligt. */
export function afstandTotLijn(p, lijn) {
  const R = 6371, rad = Math.PI / 180, k = Math.cos(p[0] * rad);
  const xy = ([la, lo]) => [(lo - p[1]) * rad * R * k, (la - p[0]) * rad * R];
  let best = { d: Infinity, langs: 0 }, gelopen = 0;
  for (let i = 0; i < lijn.length - 1; i++) {
    const [ax, ay] = xy(lijn[i]), [bx, by] = xy(lijn[i + 1]);
    const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy, len = Math.sqrt(len2);
    const t = len2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2)) : 0;
    const px = ax + t * dx, py = ay + t * dy, d = Math.sqrt(px * px + py * py);
    if (d < best.d) best = { d, langs: gelopen + t * len };
    gelopen += len;
  }
  if (lijn.length === 1) best = { d: afstandKm(p, lijn[0]), langs: 0 };
  return best;
}

/** Route uit een OSRM-antwoord (geojson). */
export function osrmLijn(antwoord) {
  const r = antwoord?.code === "Ok" ? antwoord.routes?.[0] : null;
  if (!r?.geometry?.coordinates?.length) return null;
  return { lijn: r.geometry.coordinates.map(([lo, la]) => [la, lo]), km: Math.round(r.distance / 100) / 10, minuten: Math.round(r.duration / 60) };
}

/** Noodroute: rechte lijn, lengte geschat (x1,3 voor de weg). */
export function rechteLijn(a, b) {
  return { lijn: [a, b], km: Math.round(afstandKm(a, b) * 13) / 10, minuten: null, recht: true };
}
