// Maakt public/data/startdata.json uit de werklijst Strijdplan 2027 en de signalen van Kansen onderweg.
// Gebruik: node tools/maak_startdata.mjs <werklijst-rijen.json> <kansen-onderweg/public/index.html>
// werklijst-rijen.json: rijen A..W van de sheet "Werklijst" (zonder kopregel), zoals in de Claude Sheet.
import { readFileSync, writeFileSync } from "node:fs";

const [rijenPad, kansenPad] = process.argv.slice(2);
const rijen = JSON.parse(readFileSync(rijenPad, "utf8"));
const slug = (s) => String(s).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const datum = (v) => (v && typeof v === "object" && v.date ? v.date : null);
const tekst = (v) => (v == null || v === "" ? null : String(v).replace(/^'/, ""));

const stichtingen = new Map();
const scholen = [];
const gezien = new Map();
for (const r of rijen) {
  const st = r[0] && r[0] !== "Zelfstandig / onbekend" ? r[0] : null;
  if (st && !stichtingen.has(slug(st))) stichtingen.set(slug(st), { bron_sleutel: "st-" + slug(st), naam: st });
  let sleutel = "sch-" + slug(r[1]) + (r[14] ? "-" + slug(r[14]) : "");
  const n = (gezien.get(sleutel) || 0) + 1; gezien.set(sleutel, n);
  if (n > 1) sleutel += "-" + n;
  scholen.push({
    bron_sleutel: sleutel, stichting: st ? "st-" + slug(st) : null,
    naam: r[1], type: r[2] === "Klant" ? "klant" : "lead", prioriteit: r[3] || null, status: r[4] || "Nog benaderen",
    volgende_actie: tekst(r[5]), volgende_datum: datum(r[6]), laatste_contact: datum(r[7]), productkans: tekst(r[8]),
    potentie: typeof r[9] === "number" ? r[9] : null, contacten: tekst(r[10]), telefoon: tekst(r[11]), email: tekst(r[12]),
    adres: tekst(r[13]), postcode: tekst(r[14]), plaats: tekst(r[15]),
    omzet_historie: typeof r[16] === "number" ? r[16] : null, aantal_orders: typeof r[17] === "number" ? r[17] : null,
    laatste_order: datum(r[18]), afname: tekst(r[19]), vorige_am: tekst(r[20]), notities: tekst(r[21]), naam_orderhistorie: tekst(r[22]),
  });
}

// Signalen uit Kansen onderweg (const SIGNALS = [ ... ];)
const html = readFileSync(kansenPad, "utf8");
const blok = html.slice(html.indexOf("const SIGNALS = ["), html.indexOf("];", html.indexOf("const SIGNALS = [")) + 1).replace("const SIGNALS = ", "");
const signalen = Function('"use strict";return (' + blok + ")")();
const stLijst = [...stichtingen.values()];
const kansen = signalen.map((s) => {
  const st = stLijst.find((x) => (s.org || "").toLowerCase().includes(x.naam.toLowerCase()));
  return {
    bron_sleutel: "ko-" + slug(s.tag + "-" + s.name + "-" + s.org).slice(0, 120), titel: s.name, soort: s.tag, organisatie: s.org || null,
    plaats: [s.place, s.prov].filter(Boolean).join(", ") || null, sluitdatum: null, bron_url: s.url || null, status: "Nieuw",
    stichting: st ? st.bron_sleutel : null, notities: [s.when, s.todo].filter(Boolean).join("\n"),
  };
});

// Losse aanvullingen (scholen die niet in de werklijst staan, eigen kansen)
const extra = JSON.parse(readFileSync(new URL("./aanvullingen.json", import.meta.url), "utf8"));
for (const x of extra.stichtingen) if (!stichtingen.has(x.bron_sleutel.replace(/^st-/, ""))) stichtingen.set(x.bron_sleutel.replace(/^st-/, ""), x);
scholen.push(...extra.scholen);
kansen.push(...extra.kansen);
// Signalen uit Scholen & Aanbestedingen (gemaakt met tools/maak_signalen.py)
try { kansen.push(...JSON.parse(readFileSync(new URL("./signalen-kansen.json", import.meta.url), "utf8")).kansen); } catch (e) { /* nog niet gemaakt */ }
const alleStichtingen = [...stichtingen.values()];
const uit = { gemaakt: new Date().toISOString().slice(0, 10), stichtingen: alleStichtingen, scholen, kansen };
writeFileSync(new URL("../public/data/startdata.json", import.meta.url), JSON.stringify(uit, null, 1));
console.log(`${alleStichtingen.length} stichtingen, ${scholen.length} scholen, ${kansen.length} kansen, ${kansen.filter((k) => k.stichting).length} kansen gekoppeld`);
const dub = scholen.length - new Set(scholen.map((s) => s.bron_sleutel)).size;
if (dub) throw new Error(dub + " dubbele sleutels");
