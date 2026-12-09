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
