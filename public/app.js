// paul.vanerumnederland.nl: overzicht, scholen, schoolkaart, stichtingen en kansen.
import { maakDb, importeer, DEMO } from "./db.js";
import { esc, fmtDatum, fmtEuro, vandaagTeDoen, vandaagIso, plusDagen, kansLabel, filterScholen, naarCsv, dagenTot, STATUSSEN, KANS_STATUSSEN, SOORTEN } from "./logica.js";

const app = document.getElementById("app");
const S = { stichtingen: [], scholen: [], contacten: [], activiteiten: [], kansen: [] };
const TABEL = { stichtingen: "crm_stichtingen", scholen: "crm_scholen", contacten: "crm_contacten", activiteiten: "crm_activiteiten", kansen: "crm_kansen" };
let db;
const filters = { scholen: {}, kansen: { status: "open" } };
let sortering = { kolom: "naam", op: 1 };

/* ---------- hulpjes ---------- */
const $ = (sel, el = app) => el.querySelector(sel);
const stichting = (id) => S.stichtingen.find((x) => x.id === id);
const school = (id) => S.scholen.find((x) => x.id === id);
const opties = (lijst, gekozen, leegTekst) =>
  (leegTekst != null ? `<option value="">${esc(leegTekst)}</option>` : "") +
  lijst.map(([w, t]) => `<option value="${esc(w)}"${w === gekozen ? " selected" : ""}>${esc(t)}</option>`).join("");
const stOpties = (gekozen, leegTekst = "Geen stichting") => opties([...S.stichtingen].sort((a, b) => a.naam.localeCompare(b.naam)).map((s) => [s.id, s.naam]), gekozen, leegTekst);
const pil = (cls, t) => `<span class="pil ${esc(cls)}">${esc(t)}</span>`;
const typePil = (t) => pil(t, t === "klant" ? "Klant" : "Lead");
const of = (v) => (v == null || v === "" ? "—" : esc(v));
const KLAAR = new Set(["Gewonnen", "Verloren", "Niet relevant"]);

let meldTimer;
function meld(tekst, fout = false) {
  const m = document.getElementById("melding");
  m.textContent = tekst;
  m.className = "zicht" + (fout ? " fout" : "");
  clearTimeout(meldTimer);
  meldTimer = setTimeout(() => (m.className = ""), fout ? 6000 : 2500);
}
async function bewaar(soort, rij, stil = false) {
  try {
    const opgeslagen = await db.opslaan(TABEL[soort], rij);
    const lijst = S[soort];
    const i = lijst.findIndex((x) => x.id === opgeslagen.id);
    if (i >= 0) lijst[i] = opgeslagen; else lijst.push(opgeslagen);
    if (!stil) meld("Opgeslagen");
    return opgeslagen;
  } catch (e) {
    meld("Opslaan lukt niet: " + e.message, true);
    throw e;
  }
}
/** Activiteit vastleggen en laatste contact en status van de school meteen bijwerken. */
async function legVast(s, soort, datum = vandaagIso(), tekst = null, stil = false) {
  await bewaar("activiteiten", { school_id: s.id, soort, datum, tekst }, true);
  const auto = { gebeld: "Gebeld", gemaild: "Gemaild", bezocht: "Bezocht", offerte: "Offerte uitgebracht" }[soort];
  const vroeg = ["Nog benaderen", "Gemaild", "Gebeld", "Afspraak gepland"].includes(s.status);
  const patch = { ...s };
  if (!s.laatste_contact || datum > s.laatste_contact) patch.laatste_contact = datum;
  if (auto && (vroeg || (auto === "Offerte uitgebracht" && s.status === "Bezocht"))) patch.status = auto;
  return bewaar("scholen", patch, stil);
}

/** Snelle acties in de scholenlijst: [waarde, tekst in het menu]. */
const SNEL = [
  ["gebeld", "Gebeld (vandaag)"], ["gemaild", "Gemaild (vandaag)"], ["bezocht", "Bezocht (vandaag)"], ["offerte", "Offerte uitgebracht"],
  ["op1", "Opvolgen over 1 week"], ["op2", "Opvolgen over 2 weken"], ["op30", "Opvolgen over 1 maand"],
  ["klaar", "Volgende actie gedaan"], ["klant", "Lead → klant"],
];
async function snelleActie(s, actie) {
  const vandaag = vandaagIso();
  if (SOORTEN[actie]) {
    const n = await legVast(s, actie, vandaag, null, true);
    meld(`${s.naam}: ${SOORTEN[actie].toLowerCase()}, status ${n.status}`);
  } else if (actie.startsWith("op")) {
    const dagen = { op1: 7, op2: 14, op30: 30 }[actie];
    await bewaar("scholen", { ...s, volgende_actie: s.volgende_actie || "Opvolgen", volgende_datum: plusDagen(vandaag, dagen) }, true);
    meld(`${s.naam}: opvolgen op ${fmtDatum(plusDagen(vandaag, dagen))}`);
  } else if (actie === "klaar") {
    if (!s.volgende_actie && !s.volgende_datum) return meld(`${s.naam} heeft geen openstaande actie`);
    await bewaar("activiteiten", { school_id: s.id, soort: "notitie", tekst: (s.volgende_actie || "Actie") + " (gedaan)", datum: vandaag }, true);
    await bewaar("scholen", { ...s, volgende_actie: null, volgende_datum: null, laatste_contact: vandaag }, true);
    meld(`${s.naam}: actie afgerond`);
  } else if (actie === "klant") {
    if (s.type === "klant") return meld(`${s.naam} is al klant`);
    await bewaar("scholen", { ...s, type: "klant" }, true);
    meld(`${s.naam} is nu klant`);
  }
}

async function wis(soort, id) {
  await db.verwijder(TABEL[soort], id);
  S[soort] = S[soort].filter((x) => x.id !== id);
}
const formData = (form) => Object.fromEntries([...new FormData(form)].map(([k, v]) => [k, typeof v === "string" ? v.trim() : v]));

function download(naam, inhoud) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([inhoud], { type: "text/csv;charset=utf-8" }));
  a.download = naam;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/* ---------- router ---------- */
function route() {
  const [pad, query] = (location.hash.slice(1) || "/").split("?");
  const delen = pad.split("/").filter(Boolean);
  const hoofd = delen[0] || "overzicht";
  document.querySelectorAll("[data-r]").forEach((a) => a.classList.toggle("aan", a.dataset.r === (hoofd === "school" ? "scholen" : hoofd === "stichting" ? "stichtingen" : hoofd === "kans" ? "kansen" : hoofd)));
  const q = new URLSearchParams(query || "");
  const scherm = { overzicht, scholen: scholenLijst, school: schoolKaart, stichtingen: stichtingenLijst, stichting: stichtingKaart, kansen: kansenLijst, kans: kansKaart }[hoofd];
  (scherm || overzicht)(delen[1], q);
  window.scrollTo(0, 0);
}

/* ---------- overzicht ---------- */
function overzicht() {
  if (!S.scholen.length) return uitnodiging();
  const vandaag = vandaagIso();
  const taken = vandaagTeDoen(S.scholen, vandaag);
  const klanten = S.scholen.filter((s) => s.type === "klant").length;
  const leads = S.scholen.length - klanten;
  const openKansen = S.kansen.filter((k) => !KLAAR.has(k.status));
  const nieuw = S.kansen.filter((k) => k.status === "Nieuw");
  const offertes = S.scholen.filter((s) => s.status === "Offerte uitgebracht");
  const potentie = offertes.reduce((t, s) => t + (Number(s.potentie) || 0), 0);
  const kansenTop = [...openKansen].sort((a, b) => (a.sluitdatum || "9999").localeCompare(b.sluitdatum || "9999") || (b.aangemaakt || "").localeCompare(a.aangemaakt || "")).slice(0, 5);
  const perSt = S.stichtingen
    .map((st) => {
      const sc = S.scholen.filter((s) => s.stichting_id === st.id);
      return { st, k: sc.filter((s) => s.type === "klant").length, l: sc.filter((s) => s.type === "lead").length };
    })
    .filter((x) => x.k + x.l)
    .sort((a, b) => b.k + b.l - (a.k + a.l))
    .slice(0, 8);

  app.innerHTML = `
  <div class="titel"><h1>Overzicht</h1>${DEMO ? '<span class="demo">Demostand</span>' : ""}<a class="knop geel" href="#/school/nieuw">+ School</a><a class="knop" href="#/kans/nieuw">+ Kans</a></div>
  <div class="cijfers">
    <a class="cijfer" href="#/scholen?type=klant"><span>Klanten</span><b>${klanten}</b></a>
    <a class="cijfer" href="#/scholen?type=lead"><span>Leads</span><b>${leads}</b></a>
    <a class="cijfer" href="#/kansen"><span>Nieuwe kansen</span><b>${nieuw.length}</b></a>
    <a class="cijfer" href="#/scholen?status=Offerte%20uitgebracht"><span>Open offertes</span><b>${offertes.length ? fmtEuro(potentie) : "0"}</b></a>
  </div>
  <div class="raster">
    <section class="paneel"><h2>Vandaag te doen <span class="meer">${fmtDatum(vandaag)}</span></h2>
      ${taken.length ? taken.map((t) => `
        <a class="rij" href="#/school/${t.school.id}"><span class="hoofd"><span class="naam">${esc(t.school.naam)}</span><span class="sub">${esc(t.reden)}</span></span>
        <span class="rechts ${t.telaat ? "telaat" : ""}">${t.telaat == null ? "" : t.telaat ? t.telaat + (t.telaat === 1 ? " dag" : " dagen") + " te laat" : "vandaag"}</span></a>`).join("")
        : `<p class="leeg">Niets gepland voor vandaag. Zet bij een school een volgende actie met datum.</p>`}
    </section>
    <section class="paneel"><h2>Kansen <a class="meer" href="#/kansen">alle ${openKansen.length} open</a></h2>
      ${kansenTop.length ? kansenTop.map(kansRij).join("") : `<p class="leeg">Nog geen open kansen.</p>`}
    </section>
    <section class="paneel breed"><h2>Stichtingen <a class="meer" href="#/stichtingen">alle ${S.stichtingen.length}</a></h2>
      <div class="stichtingen">${perSt.map((x) => `<a href="#/stichting/${x.st.id}"><b>${esc(x.st.naam)}</b><span>${[x.k ? x.k + (x.k === 1 ? " klant" : " klanten") : "", x.l ? x.l + (x.l === 1 ? " lead" : " leads") : ""].filter(Boolean).join(" · ")}</span></a>`).join("")}</div>
    </section>
  </div>`;
}

function kansRij(k) {
  const label = kansLabel(k, S.scholen);
  const bij = k.school_id ? school(k.school_id)?.naam : k.stichting_id ? stichting(k.stichting_id)?.naam : k.organisatie;
  const sluit = k.sluitdatum ? dagenTot(k.sluitdatum, vandaagIso()) : null;
  return `<a class="rij" href="#/kans/${k.id}"><span class="hoofd"><span class="naam">${esc(k.titel)}</span>
    <span class="sub">${[esc(k.soort), esc(bij), sluit == null ? "" : sluit < 0 ? "gesloten" : "sluit over " + sluit + (sluit === 1 ? " dag" : " dagen")].filter(Boolean).join(" · ")}</span></span>
    <span class="rechts">${pil(label, label === "klant" ? "Bestaande klant" : label === "lead" ? "Lead" : "Koppelen")}</span></a>`;
}

function uitnodiging() {
  app.innerHTML = `<div class="uitnodiging"><h1>Welkom</h1>
    <p>Je systeem is nog leeg. Laad de startgegevens: de 89 scholen uit de werklijst Strijdplan 2027 (met contactpersonen en orderhistorie),
    21 stichtingen en de kansen uit Kansen onderweg. Dit kan veilig nog een keer: wat er al staat, wordt overgeslagen.</p>
    <div class="acties"><button class="knop geel" id="laad">Startgegevens laden</button><a class="knop" href="#/school/nieuw">Zelf een school toevoegen</a></div></div>`;
  $("#laad").onclick = laadStart;
}

async function laadStart() {
  const k = $("#laad");
  if (k) { k.disabled = true; k.textContent = "Bezig met laden…"; }
  try {
    const r = await fetch("/data/startdata.json", { cache: "no-store" });
    if (!r.ok) throw new Error("startgegevens niet gevonden (" + r.status + ")");
    const uit = await importeer(db, await r.json());
    await laadAlles();
    meld(`${uit.scholen} scholen en ${uit.kansen} kansen toegevoegd${uit.overgeslagen ? ", " + uit.overgeslagen + " al aanwezig" : ""}`);
    route();
  } catch (e) {
    meld("Laden lukt niet: " + e.message, true);
    if (k) { k.disabled = false; k.textContent = "Startgegevens laden"; }
  }
}

/* ---------- scholen ---------- */
const KOLOMMEN = [
  ["naam", "School"], ["stichting", "Stichting"], ["type", "Type"], ["prioriteit", "Prio"], ["status", "Status"],
  ["volgende_datum", "Volgende actie"], ["plaats", "Plaats"], ["omzet_historie", "Omzet t/m 2025"], ["", "Snelle actie"],
];
const prioSelect = (s) => `<select class="snel-kies" data-id="${s.id}" data-veld="prioriteit" aria-label="Prioriteit ${esc(s.naam)}">${opties([["A", "A"], ["B", "B"], ["C", "C"]], s.prioriteit || "", "—")}</select>`;
const statusSelect = (s) => `<select class="snel-kies" data-id="${s.id}" data-veld="status" aria-label="Status ${esc(s.naam)}">${opties(STATUSSEN.map((x) => [x, x]), s.status)}</select>`;
const actieSelect = (s) => `<select class="snel-kies actie" data-id="${s.id}" data-veld="actie" aria-label="Snelle actie ${esc(s.naam)}">${opties(SNEL.filter(([w]) => !(w === "klant" && s.type === "klant")), "", "Actie…")}</select>`;

// Keuzemenu's in de scholenlijst: meteen opslaan (één luisteraar voor de hele pagina)
let lijstHerteken = null;
app.addEventListener("change", async (e) => {
  const el = e.target.closest(".snel-kies");
  if (!el || !lijstHerteken || !$("#tbody")) return;
  const s = school(el.dataset.id);
  if (!s) return;
  el.disabled = true;
  try {
    if (el.dataset.veld === "actie") await snelleActie(s, el.value);
    else {
      await bewaar("scholen", { ...s, [el.dataset.veld]: el.value || null }, true);
      meld(`${s.naam}: ${el.dataset.veld === "status" ? "status " + el.value : "prioriteit " + (el.value || "geen")}`);
    }
  } catch (fout) {
    /* de foutmelding staat al in beeld */
  }
  lijstHerteken();
});
function scholenLijst(_, q) {
  for (const k of ["type", "status", "stichting", "prioriteit"]) if (q.has(k)) filters.scholen[k] = q.get(k);
  const f = filters.scholen;
  app.innerHTML = `
  <div class="titel"><h1>Scholen</h1><button class="knop" id="export">Exporteren (CSV)</button><a class="knop geel" href="#/school/nieuw">+ School</a></div>
  <div class="filters">
    <input type="search" id="zoek" placeholder="Zoek op school, plaats of contactpersoon" value="${esc(f.zoek || "")}" aria-label="Zoeken">
    <select id="f-type" aria-label="Type">${opties([["klant", "Klanten"], ["lead", "Leads"]], f.type || "", "Klanten en leads")}</select>
    <select id="f-stichting" aria-label="Stichting">${stOpties(f.stichting || "", "Alle stichtingen").replace("</option>", "</option><option value=\"-\"" + (f.stichting === "-" ? " selected" : "") + ">Zonder stichting</option>")}</select>
    <select id="f-status" aria-label="Status">${opties(STATUSSEN.map((s) => [s, s]), f.status || "", "Alle statussen")}</select>
    <select id="f-prioriteit" aria-label="Prioriteit">${opties([["A", "Prioriteit A"], ["B", "Prioriteit B"], ["C", "Prioriteit C"], ["-", "Geen prioriteit"]], f.prioriteit || "", "Alle prioriteiten")}</select>
  </div>
  <p class="aantal" id="aantal"></p>
  <table class="tabel"><thead><tr>${KOLOMMEN.map(([k, t]) => `<th data-k="${k}">${t}${sortering.kolom === k ? (sortering.op > 0 ? " ▲" : " ▼") : ""}</th>`).join("")}</tr></thead><tbody id="tbody"></tbody></table>
  <div class="kaarten" id="kaarten"></div>`;
  const teken = () => {
    const contactNamen = new Map();
    for (const c of S.contacten) contactNamen.set(c.school_id, (contactNamen.get(c.school_id) || "") + " " + c.naam);
    const rijen = filterScholen(S.scholen.map((s) => ({ ...s, contact_namen: contactNamen.get(s.id) || "" })), f);
    const waarde = (s, k) => (k === "stichting" ? stichting(s.stichting_id)?.naam || "~" : s[k] ?? (typeof s[k] === "number" ? 0 : "~"));
    rijen.sort((a, b) => {
      const x = waarde(a, sortering.kolom), y = waarde(b, sortering.kolom);
      return (typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), "nl")) * sortering.op;
    });
    $("#aantal").textContent = rijen.length + (rijen.length === 1 ? " school" : " scholen");
    const vandaag = vandaagIso();
    const actie = (s) => (s.volgende_datum ? `<span class="${dagenTot(s.volgende_datum, vandaag) < 0 ? "telaat" : ""}">${fmtDatum(s.volgende_datum)}</span> ${esc(s.volgende_actie || "")}` : of(s.volgende_actie));
    $("#tbody").innerHTML = rijen.map((s) => `<tr><td><a href="#/school/${s.id}">${esc(s.naam)}</a></td><td>${of(stichting(s.stichting_id)?.naam)}</td><td>${typePil(s.type)}</td>
      <td class="prio-cel">${prioSelect(s)}</td><td>${statusSelect(s)}</td><td>${actie(s)}</td><td>${of(s.plaats)}</td><td class="num">${fmtEuro(s.omzet_historie)}</td><td>${actieSelect(s)}</td></tr>`).join("")
      || `<tr><td colspan="9" class="leeg">Geen scholen gevonden.</td></tr>`;
    $("#kaarten").innerHTML = rijen.map((s) => `<div class="kaart-rij"><a class="rij" href="#/school/${s.id}"><span class="hoofd"><span class="naam">${esc(s.naam)}</span>
      <span class="sub">${[esc(stichting(s.stichting_id)?.naam), esc(s.plaats)].filter(Boolean).join(" · ")}${s.volgende_datum ? ` · <span class="${dagenTot(s.volgende_datum, vandaag) < 0 ? "telaat" : ""}">${fmtDatum(s.volgende_datum)}</span>` : ""}</span></span>
      <span class="rechts">${typePil(s.type)}</span></a>
      <div class="snelbalk">${statusSelect(s)}${prioSelect(s)}${actieSelect(s)}</div></div>`).join("") || `<p class="leeg">Geen scholen gevonden.</p>`;
    return rijen;
  };
  let zichtbaar = teken();
  lijstHerteken = () => { zichtbaar = teken(); };
  $("#zoek").oninput = (e) => { f.zoek = e.target.value; zichtbaar = teken(); };
  for (const k of ["type", "stichting", "status", "prioriteit"]) $("#f-" + k).onchange = (e) => { f[k] = e.target.value; zichtbaar = teken(); };
  app.querySelectorAll("th[data-k]").forEach((th) => (th.onclick = () => {
    sortering = { kolom: th.dataset.k, op: sortering.kolom === th.dataset.k ? -sortering.op : 1 };
    scholenLijst(null, new URLSearchParams());
  }));
  $("#export").onclick = () => {
    const rijen = zichtbaar.map((s) => ({ ...s, stichting: stichting(s.stichting_id)?.naam || "", contacten: S.contacten.filter((c) => c.school_id === s.id).map((c) => c.naam).join(", ") }));
    download("scholen-" + vandaagIso() + ".csv", naarCsv(rijen, [["stichting", "Stichting"], ["naam", "School"], ["type", "Type"], ["prioriteit", "Prioriteit"], ["status", "Status"],
      ["volgende_actie", "Volgende actie"], ["volgende_datum", "Datum volgende actie"], ["laatste_contact", "Laatste contact"], ["productkans", "Productkans"], ["potentie", "Potentie"],
      ["contacten", "Contactpersonen"], ["telefoon", "Telefoon"], ["email", "E-mail"], ["adres", "Adres"], ["postcode", "Postcode"], ["plaats", "Plaats"],
      ["omzet_historie", "Omzet t/m 2025"], ["aantal_orders", "Aantal orders"], ["laatste_order", "Laatste order"], ["afname", "Afname"], ["notities", "Notities"]]));
  };
}

/* ---------- schoolkaart ---------- */
function schoolKaart(id) {
  if (id === "nieuw") return nieuweSchool();
  const s = school(id);
  if (!s) { app.innerHTML = `<p>School niet gevonden. <a href="#/scholen">Naar scholen</a></p>`; return; }
  const st = stichting(s.stichting_id);
  const contacten = S.contacten.filter((c) => c.school_id === s.id);
  const acts = S.activiteiten.filter((a) => a.school_id === s.id).sort((a, b) => (b.datum || "").localeCompare(a.datum || "") || (b.aangemaakt || "").localeCompare(a.aangemaakt || ""));
  const kansen = S.kansen.filter((k) => k.school_id === s.id || (s.stichting_id && k.stichting_id === s.stichting_id && !k.school_id));
  const kaartAdres = [s.adres, s.postcode, s.plaats].filter(Boolean).join(", ");
  const tel = String(s.telefoon || "").split("/")[0].replace(/[^\d+]/g, "");
  const mail = String(s.email || "").split(";")[0].trim();

  app.innerHTML = `
  <a class="terug" href="#/scholen">← Scholen</a>
  <div class="kaartkop">
    <div>${typePil(s.type)} ${s.prioriteit ? pil(s.prioriteit, "Prioriteit " + s.prioriteit) : ""} ${pil("", s.status || "—")}</div>
    <h1>${esc(s.naam)}</h1>
    <div class="sub">${st ? `<a href="#/stichting/${st.id}">${esc(st.naam)}</a> · ` : ""}${esc(kaartAdres) || "Geen adres"}</div>
    <div class="snel">
      ${tel ? `<a href="tel:${esc(tel)}">Bellen</a>` : ""}${mail ? `<a href="mailto:${esc(mail)}">Mailen</a>` : ""}
      ${kaartAdres ? `<a href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(s.naam + ", " + kaartAdres)}" target="_blank" rel="noopener">Route</a>` : ""}
      ${s.type === "lead" ? `<button class="geel" id="maakKlant">Lead → klant</button>` : ""}
    </div>
  </div>
  <div class="kolommen">
    <div class="stapel">
      <section class="paneel"><h2>Volgende stap</h2>
        <form id="stap" class="velden">
          <label class="vol">Volgende actie<input name="volgende_actie" value="${esc(s.volgende_actie || "")}" placeholder="Bellen over offerte"></label>
          <label>Datum<input type="date" name="volgende_datum" value="${esc(s.volgende_datum || "")}"></label>
          <label>Status<select name="status">${opties(STATUSSEN.map((x) => [x, x]), s.status)}</select></label>
          <label>Prioriteit<select name="prioriteit">${opties([["A", "A"], ["B", "B"], ["C", "C"]], s.prioriteit || "", "Geen")}</select></label>
          <label>Potentie (€)<input type="number" inputmode="decimal" min="0" step="100" name="potentie" value="${esc(s.potentie ?? "")}"></label>
          <label class="vol">Productkans<input name="productkans" value="${esc(s.productkans || "")}" placeholder="Versa M, Opti+, Mobiline"></label>
          <div class="acties vol"><button class="knop geel">Opslaan</button><button type="button" class="knop" id="klaar">Actie gedaan</button></div>
        </form>
      </section>
      <section class="paneel"><h2>Activiteit vastleggen</h2>
        <form id="act" class="velden">
          <label>Wat<select name="soort">${opties(Object.entries(SOORTEN), "gebeld")}</select></label>
          <label>Datum<input type="date" name="datum" value="${vandaagIso()}"></label>
          <label class="vol">Notitie<textarea name="tekst" placeholder="Wat is er besproken?"></textarea></label>
          <div class="acties vol"><button class="knop geel">Vastleggen</button></div>
        </form>
        <ul class="tijdlijn">${acts.map((a) => `<li><span class="wanneer">${fmtDatum(a.datum)}</span><span><b>${esc(SOORTEN[a.soort] || a.soort)}</b>${a.tekst ? ` <span class="notitie">${esc(a.tekst)}</span>` : ""}</span>
          <button class="wis" data-wis-act="${a.id}" aria-label="Verwijderen">✕</button></li>`).join("") || `<li class="leeg">Nog niets vastgelegd.</li>`}</ul>
      </section>
      <section class="paneel"><h2>Gegevens</h2>
        <form id="gegevens" class="velden">
          <label class="vol">Naam<input name="naam" required value="${esc(s.naam)}"></label>
          <label>Type<select name="type">${opties([["klant", "Klant"], ["lead", "Lead"]], s.type)}</select></label>
          <label>Stichting<select name="stichting_id">${stOpties(s.stichting_id || "")}</select></label>
          <label class="vol">Adres<input name="adres" value="${esc(s.adres || "")}"></label>
          <label>Postcode<input name="postcode" value="${esc(s.postcode || "")}"></label>
          <label>Plaats<input name="plaats" value="${esc(s.plaats || "")}"></label>
          <label>Telefoon<input type="tel" name="telefoon" value="${esc(s.telefoon || "")}"></label>
          <label>E-mail<input name="email" value="${esc(s.email || "")}"></label>
          <label>Laatste contact<input type="date" name="laatste_contact" value="${esc(s.laatste_contact || "")}"></label>
          <label class="vol">Notities<textarea name="notities">${esc(s.notities || "")}</textarea></label>
          <div class="acties vol"><button class="knop geel">Opslaan</button><button type="button" class="knop" id="verwijder">School verwijderen</button></div>
        </form>
      </section>
    </div>
    <div class="stapel">
      <section class="paneel"><h2>Contactpersonen</h2>
        ${contacten.map((c) => `<div class="contact"><span class="hoofd"><b>${esc(c.naam)}</b><span class="sub">${[esc(c.functie), esc(c.telefoon), esc(c.email)].filter(Boolean).join(" · ") || "Nog geen gegevens"}</span></span>
          ${c.telefoon ? `<a class="knop klein" href="tel:${esc(c.telefoon.replace(/[^\d+]/g, ""))}">Bel</a>` : ""}${c.email ? `<a class="knop klein" href="mailto:${esc(c.email)}">Mail</a>` : ""}
          <button class="knop klein" data-bewerk-contact="${c.id}">Wijzig</button></div>`).join("") || `<p class="leeg">Nog geen contactpersonen.</p>`}
        <div id="contactForm"></div>
        <div class="acties"><button class="knop klein" id="nieuwContact">+ Contactpersoon</button></div>
      </section>
      <section class="paneel"><h2>Kansen</h2>
        ${kansen.map(kansRij).join("") || `<p class="leeg">Geen gekoppelde kansen.</p>`}
        <div class="acties"><a class="knop klein" href="#/kans/nieuw?school=${s.id}">+ Kans voor deze school</a></div>
      </section>
      <section class="paneel"><h2>Orderhistorie</h2>
        <dl class="feiten">
          <dt>Omzet t/m 2025</dt><dd>${fmtEuro(s.omzet_historie)}</dd>
          <dt>Aantal orders</dt><dd>${of(s.aantal_orders)}</dd>
          <dt>Laatste order</dt><dd>${fmtDatum(s.laatste_order)}</dd>
          <dt>Afname</dt><dd>${of(s.afname)}</dd>
          <dt>Vorige AM</dt><dd>${of(s.vorige_am)}</dd>
          <dt>Naam in orders</dt><dd>${of(s.naam_orderhistorie)}</dd>
        </dl>
      </section>
    </div>
  </div>`;

  $("#stap").onsubmit = async (e) => { e.preventDefault(); await bewaar("scholen", { ...s, ...formData(e.target) }); schoolKaart(id); };
  $("#klaar").onclick = async () => {
    const tekst = s.volgende_actie || "Actie";
    await bewaar("activiteiten", { school_id: s.id, soort: "notitie", tekst: tekst + " (gedaan)", datum: vandaagIso() }, true);
    await bewaar("scholen", { ...s, volgende_actie: null, volgende_datum: null, laatste_contact: vandaagIso() });
    schoolKaart(id);
  };
  $("#gegevens").onsubmit = async (e) => { e.preventDefault(); await bewaar("scholen", { ...s, ...formData(e.target) }); schoolKaart(id); };
  $("#act").onsubmit = async (e) => {
    e.preventDefault();
    const a = formData(e.target);
    await legVast(s, a.soort, a.datum, a.tekst);
    schoolKaart(id);
  };
  app.querySelectorAll("[data-wis-act]").forEach((b) => (b.onclick = async () => {
    if (!confirm("Deze activiteit verwijderen?")) return;
    await wis("activiteiten", b.dataset.wisAct); schoolKaart(id);
  }));
  $("#verwijder").onclick = async () => {
    if (!confirm(`${s.naam} verwijderen, met contactpersonen en activiteiten?`)) return;
    await wis("scholen", s.id);
    S.contacten = S.contacten.filter((c) => c.school_id !== s.id);
    S.activiteiten = S.activiteiten.filter((a) => a.school_id !== s.id);
    S.kansen.forEach((k) => { if (k.school_id === s.id) k.school_id = null; });
    meld("School verwijderd"); location.hash = "#/scholen";
  };
  if ($("#maakKlant")) $("#maakKlant").onclick = async () => { await bewaar("scholen", { ...s, type: "klant" }); meld("Nu een klant"); schoolKaart(id); };
  const contactForm = (c = {}) => {
    $("#contactForm").innerHTML = `<form class="velden" id="cf" style="margin-top:12px">
      <label class="vol">Naam<input name="naam" required value="${esc(c.naam || "")}"></label>
      <label>Functie<input name="functie" value="${esc(c.functie || "")}" placeholder="Directeur"></label>
      <label>Telefoon<input type="tel" name="telefoon" value="${esc(c.telefoon || "")}"></label>
      <label class="vol">E-mail<input type="email" name="email" value="${esc(c.email || "")}"></label>
      <div class="acties vol"><button class="knop geel">Opslaan</button><button type="button" class="knop" id="cfAnnuleer">Annuleren</button>${c.id ? `<button type="button" class="knop" id="cfWis">Verwijderen</button>` : ""}</div></form>`;
    $("#cf").onsubmit = async (e) => { e.preventDefault(); await bewaar("contacten", { ...c, school_id: s.id, ...formData(e.target) }); schoolKaart(id); };
    $("#cfAnnuleer").onclick = () => ($("#contactForm").innerHTML = "");
    if (c.id) $("#cfWis").onclick = async () => { if (confirm("Contactpersoon verwijderen?")) { await wis("contacten", c.id); schoolKaart(id); } };
    $("#cf input").focus();
  };
  $("#nieuwContact").onclick = () => contactForm();
  app.querySelectorAll("[data-bewerk-contact]").forEach((b) => (b.onclick = () => contactForm(S.contacten.find((c) => c.id === b.dataset.bewerkContact))));
}

function nieuweSchool() {
  app.innerHTML = `<a class="terug" href="#/scholen">← Scholen</a><div class="titel"><h1>Nieuwe school</h1></div>
  <section class="paneel"><form id="ns" class="velden">
    <label class="vol">Naam<input name="naam" required></label>
    <label>Type<select name="type">${opties([["lead", "Lead"], ["klant", "Klant"]], "lead")}</select></label>
    <label>Stichting<select name="stichting_id">${stOpties("")}</select></label>
    <label class="vol">Adres<input name="adres"></label>
    <label>Postcode<input name="postcode"></label><label>Plaats<input name="plaats"></label>
    <label>Telefoon<input type="tel" name="telefoon"></label><label>E-mail<input name="email"></label>
    <label class="vol">Notities<textarea name="notities"></textarea></label>
    <div class="acties vol"><button class="knop geel">Toevoegen</button></div></form></section>`;
  $("#ns").onsubmit = async (e) => {
    e.preventDefault();
    const n = await bewaar("scholen", { status: "Nog benaderen", ...formData(e.target) });
    location.hash = "#/school/" + n.id;
  };
  $("#ns input").focus();
}

/* ---------- stichtingen ---------- */
function stichtingenLijst() {
  const rijen = S.stichtingen.map((st) => {
    const sc = S.scholen.filter((s) => s.stichting_id === st.id);
    return { st, k: sc.filter((s) => s.type === "klant").length, l: sc.filter((s) => s.type === "lead").length, omzet: sc.reduce((t, s) => t + (Number(s.omzet_historie) || 0), 0), kansen: S.kansen.filter((k) => k.stichting_id === st.id && !KLAAR.has(k.status)).length };
  }).sort((a, b) => b.k + b.l - (a.k + a.l) || a.st.naam.localeCompare(b.st.naam));
  app.innerHTML = `<div class="titel"><h1>Stichtingen</h1><button class="knop geel" id="nieuweSt">+ Stichting</button></div>
  <div id="stForm"></div>
  <section class="paneel">${rijen.map((x) => `<a class="rij" href="#/stichting/${x.st.id}"><span class="hoofd"><span class="naam">${esc(x.st.naam)}</span>
    <span class="sub">${x.k} klanten · ${x.l} leads${x.kansen ? " · " + x.kansen + " open kansen" : ""}</span></span><span class="rechts">${fmtEuro(x.omzet)}</span></a>`).join("") || `<p class="leeg">Nog geen stichtingen.</p>`}</section>`;
  $("#nieuweSt").onclick = () => {
    $("#stForm").innerHTML = `<section class="paneel" style="margin-bottom:16px"><form id="sf" class="velden"><label class="vol">Naam stichting<input name="naam" required></label>
      <div class="acties vol"><button class="knop geel">Toevoegen</button></div></form></section>`;
    $("#sf").onsubmit = async (e) => { e.preventDefault(); const n = await bewaar("stichtingen", formData(e.target)); location.hash = "#/stichting/" + n.id; };
    $("#sf input").focus();
  };
}

function stichtingKaart(id) {
  const st = stichting(id);
  if (!st) { app.innerHTML = `<p>Stichting niet gevonden. <a href="#/stichtingen">Naar stichtingen</a></p>`; return; }
  const sc = S.scholen.filter((s) => s.stichting_id === st.id).sort((a, b) => (a.type === b.type ? a.naam.localeCompare(b.naam) : a.type === "klant" ? -1 : 1));
  const kansen = S.kansen.filter((k) => k.stichting_id === st.id || sc.some((s) => s.id === k.school_id));
  const omzet = sc.reduce((t, s) => t + (Number(s.omzet_historie) || 0), 0);
  app.innerHTML = `<a class="terug" href="#/stichtingen">← Stichtingen</a>
  <div class="kaartkop"><h1>${esc(st.naam)}</h1><div class="sub">${sc.filter((s) => s.type === "klant").length} klanten · ${sc.filter((s) => s.type === "lead").length} leads · omzet t/m 2025 ${fmtEuro(omzet)}</div></div>
  <div class="kolommen"><div class="stapel">
    <section class="paneel"><h2>Scholen</h2>${sc.map((s) => `<a class="rij" href="#/school/${s.id}"><span class="hoofd"><span class="naam">${esc(s.naam)}</span><span class="sub">${[esc(s.plaats), esc(s.status)].filter(Boolean).join(" · ")}</span></span><span class="rechts">${typePil(s.type)}</span></a>`).join("") || `<p class="leeg">Nog geen scholen gekoppeld.</p>`}</section>
  </div><div class="stapel">
    <section class="paneel"><h2>Kansen</h2>${kansen.map(kansRij).join("") || `<p class="leeg">Geen kansen.</p>`}
      <div class="acties"><a class="knop klein" href="#/kans/nieuw?stichting=${st.id}">+ Kans voor deze stichting</a></div></section>
    <section class="paneel"><h2>Gegevens</h2><form id="sg" class="velden">
      <label class="vol">Naam<input name="naam" required value="${esc(st.naam)}"></label>
      <label class="vol">Notities<textarea name="notities" placeholder="Wie beslist er, bestuurskantoor, afspraken">${esc(st.notities || "")}</textarea></label>
      <div class="acties vol"><button class="knop geel">Opslaan</button><button type="button" class="knop" id="stWis">Verwijderen</button></div></form></section>
  </div></div>`;
  $("#sg").onsubmit = async (e) => { e.preventDefault(); await bewaar("stichtingen", { ...st, ...formData(e.target) }); stichtingKaart(id); };
  $("#stWis").onclick = async () => {
    if (!confirm(`${st.naam} verwijderen? De scholen blijven bestaan, zonder stichting.`)) return;
    await wis("stichtingen", st.id);
    S.scholen.forEach((s) => { if (s.stichting_id === st.id) s.stichting_id = null; });
    S.kansen.forEach((k) => { if (k.stichting_id === st.id) k.stichting_id = null; });
    location.hash = "#/stichtingen";
  };
}

/* ---------- kansen ---------- */
function kansenLijst() {
  const f = filters.kansen;
  app.innerHTML = `<div class="titel"><h1>Kansen</h1><a class="knop geel" href="#/kans/nieuw">+ Kans</a></div>
  <div class="filters">
    <input type="search" id="kzoek" placeholder="Zoek op titel, organisatie of plaats" value="${esc(f.zoek || "")}" aria-label="Zoeken">
    <select id="kstatus" aria-label="Status">${opties([["open", "Alle open kansen"], ...KANS_STATUSSEN.map((s) => [s, s]), ["alle", "Alles"]], f.status || "open")}</select>
    <select id="klabel" aria-label="Koppeling">${opties([["klant", "Bij bestaande klant"], ["lead", "Bij lead"], ["koppelen", "Nog koppelen"]], f.label || "", "Alle koppelingen")}</select>
  </div><p class="aantal" id="kaantal"></p><section class="paneel" id="klijst"></section>`;
  const teken = () => {
    const zoek = (f.zoek || "").toLowerCase();
    const rijen = S.kansen.filter((k) =>
      (f.status === "alle" || (f.status === "open" || !f.status ? !KLAAR.has(k.status) : k.status === f.status)) &&
      (!f.label || kansLabel(k, S.scholen) === f.label) &&
      (!zoek || [k.titel, k.organisatie, k.plaats, k.soort].some((x) => String(x || "").toLowerCase().includes(zoek)))
    ).sort((a, b) => (a.sluitdatum || "9999").localeCompare(b.sluitdatum || "9999") || (a.titel || "").localeCompare(b.titel || ""));
    $("#kaantal").textContent = rijen.length + (rijen.length === 1 ? " kans" : " kansen");
    $("#klijst").innerHTML = rijen.map(kansRij).join("") || `<p class="leeg">Geen kansen gevonden.</p>`;
  };
  teken();
  $("#kzoek").oninput = (e) => { f.zoek = e.target.value; teken(); };
  $("#kstatus").onchange = (e) => { f.status = e.target.value; teken(); };
  $("#klabel").onchange = (e) => { f.label = e.target.value; teken(); };
}

function kansKaart(id, q) {
  const nieuw = id === "nieuw";
  const k = nieuw ? { status: "Nieuw", school_id: q.get("school") || null, stichting_id: q.get("stichting") || null } : S.kansen.find((x) => x.id === id);
  if (!k) { app.innerHTML = `<p>Kans niet gevonden. <a href="#/kansen">Naar kansen</a></p>`; return; }
  const scholenOpties = opties([...S.scholen].sort((a, b) => a.naam.localeCompare(b.naam)).map((s) => [s.id, s.naam + (s.plaats ? " (" + s.plaats + ")" : "")]), k.school_id || "", "Geen school");
  const label = kansLabel(k, S.scholen);
  app.innerHTML = `<a class="terug" href="#/kansen">← Kansen</a>
  <div class="titel"><h1>${nieuw ? "Nieuwe kans" : esc(k.titel)}</h1>${nieuw ? "" : pil(label, label === "klant" ? "Bestaande klant" : label === "lead" ? "Lead" : "Koppelen")}</div>
  <section class="paneel"><form id="kf" class="velden">
    <label class="vol">Titel<input name="titel" required value="${esc(k.titel || "")}" placeholder="DAS schoolmeubilair PO"></label>
    <label>Soort<input name="soort" list="soorten" value="${esc(k.soort || "")}"><datalist id="soorten"><option>Aanbesteding</option><option>DAS</option><option>Minicompetitie</option><option>Nieuwbouw</option><option>Renovatie</option><option>Uitbreiding</option></datalist></label>
    <label>Status<select name="status">${opties(KANS_STATUSSEN.map((s) => [s, s]), k.status)}</select></label>
    <label>Organisatie<input name="organisatie" value="${esc(k.organisatie || "")}"></label>
    <label>Plaats<input name="plaats" value="${esc(k.plaats || "")}"></label>
    <label>Sluitdatum<input type="date" name="sluitdatum" value="${esc(k.sluitdatum || "")}"></label>
    <label>Bron (link)<input type="url" name="bron_url" value="${esc(k.bron_url || "")}" placeholder="https://www.tenderned.nl/…"></label>
    <label>Koppel aan school<select name="school_id">${scholenOpties}</select></label>
    <label>Koppel aan stichting<select name="stichting_id">${stOpties(k.stichting_id || "")}</select></label>
    <label class="vol">Notities<textarea name="notities">${esc(k.notities || "")}</textarea></label>
    <div class="acties vol"><button class="knop geel">${nieuw ? "Toevoegen" : "Opslaan"}</button>
      ${k.bron_url ? `<a class="knop" href="${esc(k.bron_url)}" target="_blank" rel="noopener">Bron openen</a>` : ""}
      ${nieuw ? "" : `<button type="button" class="knop" id="kWis">Verwijderen</button>`}</div>
  </form></section>`;
  const form = $("#kf");
  form.school_id.onchange = () => {
    const s = school(form.school_id.value);
    if (s && s.stichting_id && !form.stichting_id.value) form.stichting_id.value = s.stichting_id;
  };
  form.onsubmit = async (e) => {
    e.preventDefault();
    const d = formData(form);
    if (d.bron_url && !/^https?:\/\//i.test(d.bron_url)) d.bron_url = "https://" + d.bron_url;
    const n = await bewaar("kansen", { ...k, ...d });
    location.hash = "#/kans/" + n.id;
    if (!nieuw) kansKaart(n.id, new URLSearchParams());
  };
  if (!nieuw) $("#kWis").onclick = async () => { if (confirm("Deze kans verwijderen?")) { await wis("kansen", k.id); location.hash = "#/kansen"; } };
}

/* ---------- start ---------- */
async function laadAlles() {
  const [st, sc, co, ac, ka] = await Promise.all(Object.values(TABEL).map((t) => db.lijst(t)));
  Object.assign(S, { stichtingen: st, scholen: sc, contacten: co, activiteiten: ac, kansen: ka });
}

async function start() {
  try {
    db = await maakDb();
    const ik = await db.sessie();
    if (!ik) { location.href = "/login?terug=" + encodeURIComponent(location.href); return; }
    document.getElementById("wie").textContent = ik.naam || ik.email || "";
    await laadAlles();
    window.addEventListener("hashchange", route);
    route();
  } catch (e) {
    app.innerHTML = `<div class="uitnodiging"><h1>Er ging iets mis</h1><p>${esc(e.message)}</p><div class="acties"><button class="knop geel" onclick="location.reload()">Opnieuw proberen</button></div></div>`;
  }
}
start();
