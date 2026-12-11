// paul.vanerumnederland.nl: overzicht, scholen, schoolkaart, stichtingen en kansen.
import { maakDb, importeer, DEMO } from "./db.js";
import { esc, fmtDatum, fmtEuro, vandaagTeDoen, vandaagIso, plusDagen, dagplan, werkdagen, afstandKm, osmNaarSchool, lijktOp, pdokPunt, adresSleutel, fmtKm, dasMatch, contractVoorOsm, contractLabel, kortLev, kansPlaats, zoekLinks, pdokWoonplaats, afstandTotLijn, osrmLijn, rechteLijn, kansLabel, filterScholen, naarCsv, dagenTot, STATUSSEN, KANS_STATUSSEN, SOORTEN } from "./logica.js";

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
let behoudScroll = false;
function route() {
  const [pad, query] = (location.hash.slice(1) || "/").split("?");
  const delen = pad.split("/").filter(Boolean);
  const hoofd = delen[0] || "vandaag";
  document.querySelectorAll("[data-r]").forEach((a) => a.classList.toggle("aan", a.dataset.r === (hoofd === "school" ? "scholen" : hoofd === "stichting" ? "stichtingen" : hoofd === "kans" ? "kansen" : hoofd === "overzicht" || hoofd === "buurt" || hoofd === "route" ? "vandaag" : hoofd === "das" ? "stichtingen" : hoofd)));
  const q = new URLSearchParams(query || "");
  const scherm = { vandaag: vandaagScherm, buurt: buurtScherm, route: routeScherm, das: dasScherm, overzicht, scholen: scholenLijst, school: schoolKaart, stichtingen: stichtingenLijst, stichting: stichtingKaart, kansen: kansenLijst, kans: kansKaart }[hoofd];
  (scherm || vandaagScherm)(delen[1], q);
  if (!behoudScroll) window.scrollTo(0, 0);
  behoudScroll = false;
}

/* ---------- werkscherm Vandaag ---------- */
const INSTELLING = "paul_aantalNieuw";
const lees = (k, std) => { try { const v = localStorage.getItem(k); return v == null ? std : JSON.parse(v); } catch (e) { return std; } };
const zet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };
const overslaanSleutel = () => "paul_overgeslagen_" + vandaagIso();
let vandaagOpen = null; // { id, soort } : kaart waarbij de vervolgstap wordt gevraagd
let weekDag = null;

const contactVan = (s) => S.contacten.filter((c) => c.school_id === s.id).map((c) => c.naam).slice(0, 2).join(", ");
const dagNaam = (iso) => ["zo", "ma", "di", "wo", "do", "vr", "za"][new Date(iso + "T12:00:00").getDay()];
const langeDatum = (iso) => new Date(iso + "T12:00:00").toLocaleDateString("nl-NL", { weekday: "long", day: "numeric", month: "long" });

function actieKaart(s, soort, vandaag) {
  const st = stichting(s.stichting_id);
  const laat = s.volgende_datum ? -dagenTot(s.volgende_datum, vandaag) : 0;
  const reden = soort === "nieuw" ? [st?.naam, s.productkans].filter(Boolean).join(" · ") || s.plaats || "Nieuwe lead"
    : soort === "stil" ? [st?.naam, s.laatste_order ? "laatste order " + fmtDatum(s.laatste_order) : "geen contact bekend"].filter(Boolean).join(" · ")
    : [s.volgende_actie || "Actie", contactVan(s)].filter(Boolean).join(" · ");
  const knoppen = soort === "nieuw"
    ? [["gebeld", "Gebeld"], ["gemaild", "Gemaild"], ["week", "Volgende week"], ["overslaan", "Overslaan"], ["geeninteresse", "Geen interesse"]]
    : soort === "stil"
    ? [["gebeld", "Gebeld"], ["gemaild", "Gemaild"], ["bezocht", "Bezocht"], ["week", "Volgende week"]]
    : [["gedaan", "Gedaan"], ["gebeld", "Gebeld"], ["gemaild", "Gemaild"], ["morgen", "Morgen"], ["week", "Volgende week"]];
  const open = vandaagOpen && vandaagOpen.id === s.id;
  return `<div class="taak${open ? " open" : ""}" data-id="${s.id}">
    <div class="taak-kop"><a href="#/school/${s.id}" class="taak-naam">${esc(s.naam)}</a>
      ${soort === "actie" && laat > 0 ? `<span class="telaat">${laat} ${laat === 1 ? "dag" : "dagen"}</span>` : s.prioriteit ? pil(s.prioriteit, s.prioriteit) : ""}</div>
    <div class="taak-sub">${esc(reden)}</div>
    ${open ? vervolgPaneel(s) : `<div class="taak-knoppen">${knoppen.map(([w, t], i) => `<button class="tk${i === 0 ? " eerste" : ""}" data-doe="${w}" data-id="${s.id}">${t}</button>`).join("")}</div>`}
  </div>`;
}

function vervolgPaneel(s) {
  const wat = { gedaan: "Gedaan", gebeld: "Gebeld", gemaild: "Gemaild", bezocht: "Bezocht" }[vandaagOpen.soort];
  return `<div class="vervolg">
    <div class="vervolg-titel"><b>${esc(wat)}</b> · wat is de volgende stap?</div>
    <textarea class="vervolg-notitie" placeholder="Notitie (mag leeg)" rows="2"></textarea>
    <input class="vervolg-actie" placeholder="Volgende actie, bijv. offerte sturen" value="${esc(vandaagOpen.soort === "gedaan" ? "" : s.volgende_actie || "")}">
    <div class="taak-knoppen">
      <button class="tk eerste" data-vervolg="7" data-id="${s.id}">Over 1 week</button>
      <button class="tk" data-vervolg="14" data-id="${s.id}">Over 2 weken</button>
      <button class="tk" data-vervolg="30" data-id="${s.id}">Over 1 maand</button>
      <label class="tk datum">Datum<input type="date" class="vervolg-datum" data-id="${s.id}" min="${vandaagIso()}"></label>
      <button class="tk" data-vervolg="geen" data-id="${s.id}">Geen vervolg</button>
      <button class="tk zacht" data-vervolg="annuleer" data-id="${s.id}">Annuleren</button>
    </div></div>`;
}

function vandaagScherm() {
  if (!S.scholen.length) return uitnodiging();
  const vandaag = vandaagIso();
  const aantalNieuw = lees(INSTELLING, 3);
  const p = dagplan(S.scholen, S.kansen, vandaag, {
    aantalNieuw, overgeslagen: lees(overslaanSleutel(), []), gedaanVandaag: S.activiteiten.filter((a) => a.datum === vandaag).length,
  });
  const pct = p.totaal ? Math.round((p.gedaan / p.totaal) * 100) : 100;
  const blok = (titel, lijst, soort, extra = "", leeg = "") => lijst.length || leeg
    ? `<section class="paneel blok-${soort}"><h2>${titel} <span class="meer">${extra}</span></h2>${lijst.map((s) => actieKaart(s, soort, vandaag)).join("") || `<p class="leeg">${leeg}</p>`}</section>` : "";
  const kansKaartje = (k) => `<div class="taak" data-kans="${k.id}"><div class="taak-kop"><a href="#/kans/${k.id}" class="taak-naam">${esc(k.titel)}</a>
      ${k.sluitdatum ? `<span class="${dagenTot(k.sluitdatum, vandaag) <= 7 ? "telaat" : "zachtrood"}">sluit ${dagenTot(k.sluitdatum, vandaag) === 0 ? "vandaag" : "over " + dagenTot(k.sluitdatum, vandaag) + " d."}</span>` : ""}</div>
      <div class="taak-sub">${esc([k.soort, k.organisatie, k.plaats].filter(Boolean).join(" · "))}</div>
      ${k.status === "Nieuw" ? `<div class="taak-knoppen"><a class="tk eerste" href="#/kans/${k.id}">Koppelen</a><button class="tk" data-kans-status="Bekijken" data-id="${k.id}">Later bekijken</button><button class="tk" data-kans-status="Niet relevant" data-id="${k.id}">Niet relevant</button></div>` : ""}
    </div>`;
  const dagLijst = weekDag ? S.scholen.filter((s) => s.volgende_datum === weekDag) : [];

  app.innerHTML = `
  <div class="titel vandaag-titel"><h1>Vandaag <span class="datum-kop">${esc(langeDatum(vandaag))}</span></h1>${DEMO ? '<span class="demo">Demostand</span>' : ""}<a class="knop klein" href="#/buurt">In de buurt</a><a class="knop klein" href="#/route">Langs de route</a><a class="knop klein" href="#/overzicht">Cijfers</a><a class="knop klein geel" href="#/school/nieuw">+ School</a></div>
  <div class="voortgang"><div class="balk"><div style="width:${pct}%"></div></div><span>${p.gedaan} van ${p.totaal} gedaan</span></div>
  <div class="raster vandaag-raster">
    <div class="stapel">
      ${blok("Te laat", p.telaat, "actie", p.telaat.length)}
      ${blok("Vandaag", p.vandaag, "actie", p.vandaag.length, p.telaat.length ? "" : "Geen geplande acties voor vandaag.")}
      ${blok("Nieuw benaderen", p.nieuw, "nieuw", aantalNieuw + " per dag", "Alle leads zijn benaderd of ingepland.")}
    </div>
    <div class="stapel">
      ${p.kansenSluitend.length || p.kansenNieuw.length ? `<section class="paneel"><h2>Kansen <a class="meer" href="#/kansen">alle kansen</a></h2>
        ${p.kansenSluitend.map(kansKaartje).join("")}
        ${p.kansenNieuw.length ? `<div class="subkop">${p.kansenNieuw.length} nieuwe ${p.kansenNieuw.length === 1 ? "kans" : "kansen"} beoordelen</div>${p.kansenNieuw.slice(0, 4).map(kansKaartje).join("")}
          ${p.kansenNieuw.length > 4 ? `<a class="meer-link" href="#/kansen">Nog ${p.kansenNieuw.length - 4} nieuwe kansen →</a>` : ""}` : ""}
      </section>` : ""}
      ${blok("Klanten: lang geen contact", p.stil, "stil")}
      <section class="paneel"><h2>Komende dagen</h2>
        <div class="week">${p.week.map((d) => `<button class="wdag${d.datum === weekDag ? " aan" : ""}${d.datum === vandaag ? " nu" : ""}" data-dag="${d.datum}"><span>${dagNaam(d.datum)} ${Number(d.datum.slice(8))}</span><b>${d.aantal}</b></button>`).join("")}</div>
        ${weekDag ? `<div class="weeklijst">${dagLijst.map((s) => `<a class="rij" href="#/school/${s.id}"><span class="hoofd"><span class="naam">${esc(s.naam)}</span><span class="sub">${esc(s.volgende_actie || "Actie")}</span></span></a>`).join("") || `<p class="leeg">Niets gepland op ${esc(langeDatum(weekDag))}.</p>`}</div>` : ""}
      </section>
      <p class="instelling">Nieuwe leads per dag <select id="aantalNieuw" aria-label="Nieuwe leads per dag">${opties([1, 2, 3, 4, 5, 6, 8, 10].map((n) => [String(n), String(n)]), String(aantalNieuw))}</select></p>
    </div>
  </div>`;

  $("#aantalNieuw").onchange = (e) => { zet(INSTELLING, Number(e.target.value)); vandaagScherm(); };
  app.querySelectorAll("[data-dag]").forEach((b) => (b.onclick = () => { weekDag = weekDag === b.dataset.dag ? null : b.dataset.dag; vandaagScherm(); }));
  const notitieVeld = $(".vervolg-notitie");
  if (notitieVeld) notitieVeld.focus({ preventScroll: true });
}

// Knoppen op het werkscherm (één luisteraar)
app.addEventListener("click", async (e) => {
  const knop = e.target.closest("button[data-doe], button[data-vervolg], button[data-kans-status]");
  if (!knop || !app.contains(knop) || knop.disabled) return;
  const vandaag = vandaagIso();
  knop.disabled = true;
  try {
    if (knop.dataset.kansStatus) {
      const k = S.kansen.find((x) => x.id === knop.dataset.id);
      await bewaar("kansen", { ...k, status: knop.dataset.kansStatus }, true);
      meld(`${k.titel}: ${knop.dataset.kansStatus.toLowerCase()}`);
      return vandaagScherm();
    }
    const s = school(knop.dataset.id);
    if (!s) return;
    if (knop.dataset.doe) {
      const doe = knop.dataset.doe;
      if (["gedaan", "gebeld", "gemaild", "bezocht"].includes(doe)) { vandaagOpen = { id: s.id, soort: doe }; return vandaagScherm(); }
      if (doe === "morgen") {
        await bewaar("scholen", { ...s, volgende_datum: werkdagen(plusDagen(vandaag, 1), 1)[0] }, true);
        meld(`${s.naam}: verschoven naar ${dagNaam(werkdagen(plusDagen(vandaag, 1), 1)[0])}`);
      } else if (doe === "week") {
        await bewaar("scholen", { ...s, volgende_actie: s.volgende_actie || "Benaderen", volgende_datum: plusDagen(vandaag, 7) }, true);
        meld(`${s.naam}: ingepland op ${fmtDatum(plusDagen(vandaag, 7))}`);
      } else if (doe === "overslaan") {
        zet(overslaanSleutel(), [...lees(overslaanSleutel(), []), s.id]);
        meld(`${s.naam} overgeslagen voor vandaag`);
      } else if (doe === "geeninteresse") {
        await bewaar("scholen", { ...s, status: "Geen behoefte (nu)" }, true);
        meld(`${s.naam}: geen interesse`);
      }
      return vandaagScherm();
    }
    if (knop.dataset.vervolg) {
      const v = knop.dataset.vervolg;
      if (v === "annuleer") { vandaagOpen = null; return vandaagScherm(); }
      await rondAf(s, v === "geen" ? null : plusDagen(vandaag, Number(v)));
    }
  } finally {
    knop.disabled = false;
  }
});
app.addEventListener("change", async (e) => {
  const veld = e.target.closest(".vervolg-datum");
  if (!veld || !veld.value) return;
  const s = school(veld.dataset.id);
  if (s) await rondAf(s, veld.value);
});

/** Activiteit vastleggen vanaf het werkscherm en de volgende stap plannen (datum of null = geen vervolg). */
async function rondAf(s, datum) {
  const kaart = app.querySelector(`.taak[data-id="${s.id}"]`);
  const notitie = kaart?.querySelector(".vervolg-notitie")?.value.trim() || null;
  const volgende = kaart?.querySelector(".vervolg-actie")?.value.trim() || null;
  const soort = vandaagOpen?.soort || "gedaan";
  const vandaag = vandaagIso();
  if (soort === "gedaan") {
    await bewaar("activiteiten", { school_id: s.id, soort: "notitie", tekst: [(s.volgende_actie || "Actie") + " (gedaan)", notitie].filter(Boolean).join(": "), datum: vandaag }, true);
    await bewaar("scholen", { ...s, laatste_contact: vandaag }, true);
  } else {
    await legVast(s, soort, vandaag, notitie, true);
  }
  const nu = school(s.id);
  await bewaar("scholen", { ...nu, volgende_actie: datum ? volgende || "Opvolgen" : null, volgende_datum: datum }, true);
  vandaagOpen = null;
  meld(datum ? `${s.naam}: volgende stap ${fmtDatum(datum)}` : `${s.naam}: afgerond`);
  vandaagScherm();
}

/* ---------- DAS-scholen (DUO, besturen in een DAS meubilair) ---------- */
let DAS = [];
async function laadDas() {
  try {
    const r = await fetch("/data/das-scholen.json", { cache: "no-store" });
    if (r.ok) DAS = (await r.json()).scholen || [];
  } catch (e) { DAS = []; }
}
const dasCache = new Map();
/** DAS-school die bij deze school uit het systeem hoort (of null). */
function dasVan(s) {
  const k = s.id + "|" + s.naam + "|" + s.postcode + "|" + s.plaats;
  if (!dasCache.has(k)) dasCache.set(k, dasMatch(s, DAS));
  return dasCache.get(k);
}
/* ---------- contracten en aanbestedingen meubilair (Scholen & Aanbestedingen) ---------- */
let CONTRACT = [];
const contractPerCode = new Map();
async function laadContracten() {
  try {
    const r = await fetch("/data/aanbestedingen.json", { cache: "no-store" });
    if (r.ok) CONTRACT = (await r.json()).scholen || [];
  } catch (e) { CONTRACT = []; }
  contractPerCode.clear();
  for (const c of CONTRACT) contractPerCode.set(c.code, c);
}
const contractCache = new Map();
/** Contract/aanbesteding die bij deze school uit het systeem hoort (of null). */
function contractVan(s) {
  const k = s.id + "|" + s.naam + "|" + s.postcode + "|" + s.plaats;
  if (!contractCache.has(k)) contractCache.set(k, dasMatch(s, CONTRACT));
  return contractCache.get(k);
}
/** Pil met contractstatus. DAS alleen als er nog geen DAS-pil staat en het geen klant is. */
function contractPil(c, { klant = false, dasAlGetoond = false } = {}) {
  if (!c) return "";
  if (c.status === "das" && (klant || dasAlGetoond)) return "";
  const l = contractLabel(c, vandaagIso());
  const titel = [c.titel, c.leverancier, c.einddatum ? "einddatum " + fmtDatum(c.einddatum) : "", c.automatisch ? "automatisch gekoppeld op bestuursnaam, controleer" : ""].filter(Boolean).join(" · ");
  return `<span class="pil ${l.klasse}" title="${esc(titel)}">${esc(l.tekst)}</span> `;
}
const contractTekst = (c) => contractLabel(c, vandaagIso()).tekst + (c.titel ? " (" + c.titel + ")" : "");
const dasPil = (d) => `<span class="pil das" title="Bestuur koopt meubilair in via een DAS">DAS · ${esc(d.bestuur)}</span>`;

function contractMelding(s) {
  const c = contractVan(s);
  if (!c || c.status === "das") return "";
  const l = contractLabel(c, vandaagIso());
  const bij = [c.titel ? "<b>" + esc(c.titel) + "</b>" : "", c.leverancier ? "leverancier " + esc(kortLev(c.leverancier)) : "", c.einddatum ? "einddatum " + esc(fmtDatum(c.einddatum)) : c.gegund ? "gegund " + esc(fmtDatum(c.gegund)) : ""].filter(Boolean).join(" · ");
  return `<div class="contract-melding ${l.klasse}">${c.status === "aanbesteding" ? "Er loopt een aanbesteding meubilair" : "Meubilaircontract bekend"}${bij ? ": " + bij : ""}.${c.automatisch ? " <span>Automatisch gekoppeld op bestuursnaam, controleer even.</span>" : ""}${c.link ? ` <a href="${esc(c.link)}" target="_blank" rel="noopener">TenderNed</a>` : ""}</div>`;
}

/* ---------- in de buurt ---------- */
const PDOK = "https://api.pdok.nl/bzk/locatieserver/search/v3_1/free";
// Openbare OpenStreetMap-servers (zelfde gegevens). Is er één druk (502/504), dan probeert de app de volgende.
const OVERPASS = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.private.coffee/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
  "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
];
const GEO = "paul_geo";
let buurtOsm = { sleutel: null, lijst: null, fout: null };

async function zoekPunt(s) {
  const sleutel = adresSleutel(s);
  if (!sleutel) return null;
  const cache = lees(GEO, {});
  if (sleutel in cache) return cache[sleutel];
  const q = [s.adres, s.postcode, s.plaats].filter(Boolean).join(" ");
  const url = PDOK + "?rows=1&q=" + encodeURIComponent(q) + (s.adres ? "&fq=type:adres" : "");
  let punt = null;
  try {
    const r = await fetch(url);
    if (!r.ok) throw new Error(r.status);
    punt = pdokPunt(await r.json());
  } catch (e) {
    return undefined; // niet onthouden: later opnieuw proberen
  }
  const c = lees(GEO, {});
  c[sleutel] = punt;
  zet(GEO, c);
  return punt;
}

/** Middelpunt van een woonplaats of gemeente (voor kansen). */
async function plaatsPunt(naam) {
  const sleutel = "plaats|" + naam.toLowerCase();
  const cache = lees(GEO, {});
  if (sleutel in cache) return cache[sleutel];
  let punt = null;
  try {
    const r = await fetch(PDOK + "?rows=1&q=" + encodeURIComponent(naam) + "&fq=" + encodeURIComponent("type:(woonplaats OR gemeente)"));
    if (!r.ok) throw new Error(r.status);
    punt = pdokPunt(await r.json());
  } catch (e) { return undefined; }
  const c = lees(GEO, {}); c[sleutel] = punt; zet(GEO, c);
  return punt;
}
/** Woonplaats bij een punt (voor de zoekknoppen bij je gps-locatie). */
async function woonplaatsBij([lat, lon]) {
  try {
    const r = await fetch(PDOK.replace("/free", "/reverse") + `?lat=${lat}&lon=${lon}&type=woonplaats&rows=1`);
    return r.ok ? pdokWoonplaats(await r.json()) : null;
  } catch (e) { return null; }
}

async function puntenVoorScholen(scholen, voortgang) {
  const uit = new Map();
  let klaar = 0;
  const rij = [...scholen];
  const werker = async () => {
    while (rij.length) {
      const s = rij.shift();
      const p = await zoekPunt(s);
      if (p) uit.set(s.id, p);
      voortgang(++klaar, scholen.length);
    }
  };
  await Promise.all([werker(), werker(), werker(), werker()]);
  return uit;
}

function mijnLocatie() {
  return new Promise((ok, nee) => {
    if (!navigator.geolocation) return nee(new Error("Je browser kan geen locatie geven."));
    navigator.geolocation.getCurrentPosition((p) => ok([p.coords.latitude, p.coords.longitude]),
      (e) => nee(new Error(e.code === 1 ? "Geen toestemming voor je locatie. Sta locatie toe voor deze site in je browser." : "Je locatie is niet te bepalen.")),
      { enableHighAccuracy: false, timeout: 12000, maximumAge: 120000 });
  });
}

async function osmScholen(punt, km) {
  const sleutel = punt.map((x) => x.toFixed(3)).join(",") + "|" + km;
  if (buurtOsm.sleutel === sleutel && buurtOsm.lijst) return buurtOsm.lijst;
  const vraag = `[out:json][timeout:25];nwr["amenity"="school"](around:${Math.round(km * 1000)},${punt[0]},${punt[1]});out center tags;`;
  let laatste = "";
  for (const server of OVERPASS) {
    const stop = new AbortController();
    const klok = setTimeout(() => stop.abort(), 20000);
    try {
      const r = await fetch(server, { method: "POST", body: "data=" + encodeURIComponent(vraag), headers: { "Content-Type": "application/x-www-form-urlencoded" }, signal: stop.signal });
      if (!r.ok) { laatste = String(r.status); continue; }
      const data = await r.json();
      const lijst = (data.elements || []).map(osmNaarSchool).filter(Boolean);
      buurtOsm = { sleutel, lijst };
      return lijst;
    } catch (e) {
      laatste = e.name === "AbortError" ? "te traag" : "geen verbinding";
    } finally {
      clearTimeout(klok);
    }
  }
  throw new Error(`OpenStreetMap is nu op alle servers druk (${laatste}). Probeer het over een paar minuten opnieuw.`);
}

const wazeLink = (s) => {
  const adres = [s.adres, s.postcode, s.plaats].filter(Boolean).join(", ");
  return s.punt && !adres ? `https://waze.com/ul?ll=${s.punt[0]},${s.punt[1]}&navigate=yes` : `https://waze.com/ul?q=${encodeURIComponent(adres + ", Nederland")}&navigate=yes`;
};

async function buurtScherm(_, q) {
  const vanId = q.get("school");
  const van = vanId ? school(vanId) : null;
  const km = lees("paul_straal", 10);
  app.innerHTML = `
  <a class="terug" href="${van ? "#/school/" + van.id : "#/"}">← ${van ? esc(van.naam) : "Vandaag"}</a>
  <div class="titel"><h1>In de buurt</h1>
    <select id="straal" aria-label="Straal" class="straal">${opties([2, 5, 10, 15, 25].map((n) => [String(n), "binnen " + n + " km"]), String(km))}</select>
    ${van ? `<a class="knop klein" href="#/buurt">Mijn locatie</a>` : ""}<a class="knop klein geel" href="#/route${van ? "?school=" + van.id : ""}">Langs de route terug</a></div>
  <p class="aantal" id="buurtWaar">${van ? "Rond " + esc(van.naam) + (van.plaats ? ", " + esc(van.plaats) : "") : "Rond je huidige locatie"}</p>
  <div class="raster">
    <div class="stapel">
      <section class="paneel"><h2>Jouw scholen <span class="meer" id="mijnAantal"></span></h2><div id="mijnLijst"><p class="leeg">Locatie bepalen…</p></div></section>
      <section class="paneel kans-paneel"><h2>Kansen in de buurt <span class="meer" id="kansAantal"></span></h2><div id="kansBuurt"><p class="leeg">Locatie bepalen…</p></div></section>
    </div>
    <div class="stapel">
      <section class="paneel das-paneel"><h2>DAS-scholen <span class="meer" id="dasAantal"></span></h2><div id="dasLijst"><p class="leeg">Locatie bepalen…</p></div></section>
      <section class="paneel"><h2>Andere scholen <span class="meer">OpenStreetMap + aanbestedingen</span></h2><div id="osmLijst"><p class="leeg">Locatie bepalen…</p></div></section>
    </div>
  </div>
  <section class="paneel zoek-paneel" id="zoekPaneel" hidden><h2>Zoek zelf verder <span class="meer" id="zoekPlaats"></span></h2>
    <div class="zoeklinks" id="zoekLinks"></div>
    <p class="aantal">Vanaf 1 januari 2027 moet elke gemeente een integraal huisvestingsplan (IHP) hebben. Vraag er bij elk bezoek naar.</p></section>`;
  $("#straal").onchange = (e) => { zet("paul_straal", Number(e.target.value)); buurtScherm(_, q); };
  const nogHier = () => location.hash.startsWith("#/buurt");

  let punt;
  try {
    punt = van ? await zoekPunt(van) : await mijnLocatie();
    if (!punt) throw new Error(van ? "Het adres van " + van.naam + " is niet gevonden. Controleer adres en postcode op de schoolkaart." : "Geen locatie.");
  } catch (e) {
    if (!nogHier()) return;
    $("#mijnLijst").innerHTML = $("#osmLijst").innerHTML = $("#dasLijst").innerHTML = $("#kansBuurt").innerHTML = `<p class="leeg">${esc(e.message)}</p>`;
    return;
  }
  if (!nogHier()) return;

  // Andere scholen ophalen terwijl we onze eigen adressen opzoeken
  const osmBelofte = osmScholen(punt, km).catch((e) => ({ fout: e.message }));
  zoekKnoppen(van ? van.plaats : null, punt);
  kansenInBuurt(punt, km, nogHier);
  const kandidaten = S.scholen.filter((s) => s.id !== vanId && adresSleutel(s));
  const punten = await puntenVoorScholen(kandidaten, (n, tot) => {
    const el = document.getElementById("mijnLijst");
    if (el && n < tot) el.innerHTML = `<p class="leeg">Adressen opzoeken (${n} van ${tot})…</p>`;
  });
  if (!nogHier()) return;
  const mijn = kandidaten.filter((s) => punten.has(s.id)).map((s) => ({ s, d: afstandKm(punt, punten.get(s.id)) }))
    .filter((x) => x.d <= km).sort((a, b) => a.d - b.d);
  const zonderAdres = S.scholen.length - kandidaten.length - (van ? 1 : 0);
  $("#mijnAantal").textContent = mijn.length ? mijn.length + (mijn.length === 1 ? " school" : " scholen") : "";
  $("#mijnLijst").innerHTML = (mijn.map(({ s, d }) => `<div class="taak"><div class="taak-kop"><a class="taak-naam" href="#/school/${s.id}">${esc(s.naam)}</a><span class="afstand">${fmtKm(d)}</span></div>
      <div class="taak-sub">${typePil(s.type)} ${s.type === "lead" && dasVan(s) ? dasPil(dasVan(s)) + " " : ""}${contractPil(contractVan(s), { klant: s.type === "klant", dasAlGetoond: !!dasVan(s) })}${esc([stichting(s.stichting_id)?.naam, s.status, s.volgende_datum ? "actie " + fmtDatum(s.volgende_datum) : ""].filter(Boolean).join(" · "))}</div>
      <div class="taak-knoppen"><a class="tk eerste" href="${wazeLink(s)}" target="_blank" rel="noopener">Route (Waze)</a><a class="tk" href="#/school/${s.id}">Openen</a></div></div>`).join("")
    || `<p class="leeg">Geen van je scholen binnen ${km} km.</p>`) + (zonderAdres > 0 ? `<p class="aantal">${zonderAdres} ${zonderAdres === 1 ? "school heeft" : "scholen hebben"} geen adres en ${zonderAdres === 1 ? "telt" : "tellen"} niet mee.</p>` : "");

  // DAS-scholen in de buurt die nog niet in het systeem staan
  const inSysteem = new Set(S.scholen.map((s) => dasVan(s)?.code).filter(Boolean));
  const dasHier = DAS.filter((d) => d.punt && !inSysteem.has(d.code)).map((d) => ({ ...d, d: afstandKm(punt, d.punt) }))
    .filter((d) => d.d <= km).sort((a, b) => a.d - b.d);
  $("#dasAantal").textContent = dasHier.length ? dasHier.length + (dasHier.length === 1 ? " school" : " scholen") : "";
  const toonDas = dasHier.slice(0, 30);
  $("#dasLijst").innerHTML = toonDas.map((d) => `<div class="taak"><div class="taak-kop"><span class="taak-naam">${esc(d.naam)}</span><span class="afstand">${fmtKm(d.d)}</span></div>
      <div class="taak-sub">${dasPil(d)} ${contractPil(contractPerCode.get(d.code), { dasAlGetoond: true })}${d.soort ? pil("", d.soort) + " " : ""}${esc([d.adres, d.plaats].filter(Boolean).join(", "))}</div>
      <div class="taak-knoppen"><button class="tk eerste" data-das-lead="${esc(d.code)}">+ Als lead</button><a class="tk" href="${wazeLink(d)}" target="_blank" rel="noopener">Route (Waze)</a>${d.telefoon ? `<a class="tk" href="tel:${esc(d.telefoon)}">Bellen</a>` : ""}</div></div>`).join("")
    + (dasHier.length > toonDas.length ? `<p class="aantal">Nog ${dasHier.length - toonDas.length} verder weg. Kies een kleinere straal.</p>` : "")
    || `<p class="leeg">Geen DAS-scholen binnen ${km} km${inSysteem.size ? " die nog niet in je systeem staan" : ""}.</p>`;
  app.querySelectorAll("[data-das-lead]").forEach((b) => (b.onclick = async () => {
    const d = dasHier.find((x) => x.code === b.dataset.dasLead);
    b.disabled = true;
    const n = await bewaar("scholen", { naam: d.naam, type: "lead", status: "Nog benaderen", adres: d.adres, postcode: d.postcode, plaats: d.plaats, telefoon: d.telefoon,
      notities: `DAS-school: bestuur ${d.bestuur} koopt meubilair in via een DAS (minicompetitie).` + (d.website ? "\nWebsite: " + d.website : ""), bron_sleutel: "das-" + d.code }, true);
    if (adresSleutel(n)) { const c = lees(GEO, {}); c[adresSleutel(n)] = d.punt; zet(GEO, c); }
    meld(`${d.naam} toegevoegd als lead (DAS)`);
    b.closest(".taak").outerHTML = `<div class="taak"><div class="taak-kop"><a class="taak-naam" href="#/school/${n.id}">${esc(n.naam)}</a><span class="afstand">${fmtKm(d.d)}</span></div><div class="taak-sub">${dasPil(d)} Toegevoegd als lead · <a href="#/school/${n.id}">openen</a></div></div>`;
  }));

  const osm = await osmBelofte;
  if (!nogHier()) return;
  if (osm.fout) {
    $("#osmLijst").innerHTML = `<p class="leeg">${esc(osm.fout)}</p><div class="acties"><button class="knop klein" id="osmOpnieuw">Opnieuw proberen</button></div>`;
    $("#osmOpnieuw").onclick = () => buurtScherm(_, q);
    return;
  }
  const bekend = S.scholen.map((s) => ({ naam: s.naam, punt: punten.get(s.id) || (s.id === vanId ? punt : null) }));
  const anders = osm
    .filter((o) => !bekend.some((b) => lijktOp(b.naam, o.naam) && (!b.punt || afstandKm(b.punt, o.punt) < 3)))
    .filter((o) => !DAS.some((d) => d.punt && lijktOp(d.naam, o.naam) && afstandKm(d.punt, o.punt) < 3))
    .map((o) => ({ ...o, d: afstandKm(punt, o.punt), c: contractVoorOsm(o, CONTRACT) })).sort((a, b) => a.d - b.d).slice(0, 40);
  $("#osmLijst").innerHTML = anders.map((o) => `<div class="taak" data-osm="${esc(o.osm_id)}"><div class="taak-kop"><span class="taak-naam">${esc(o.naam)}</span><span class="afstand">${fmtKm(o.d)}</span></div>
      <div class="taak-sub">${contractPil(o.c) || pil("onbekend", "Geen contract bekend") + " "}${o.soort ? pil("", o.soort) + " " : ""}${esc([o.adres, o.plaats].filter(Boolean).join(", ") || "Adres onbekend")}</div>
      <div class="taak-knoppen"><button class="tk eerste" data-osm-lead="${esc(o.osm_id)}">+ Als lead</button><a class="tk" href="${wazeLink(o)}" target="_blank" rel="noopener">Route (Waze)</a>${o.website ? `<a class="tk" href="${esc(/^https?:/i.test(o.website) ? o.website : "https://" + o.website)}" target="_blank" rel="noopener">Website</a>` : ""}</div></div>`).join("")
    || `<p class="leeg">Geen andere scholen gevonden binnen ${km} km.</p>`;
  app.querySelectorAll("[data-osm-lead]").forEach((b) => (b.onclick = async () => {
    const o = anders.find((x) => x.osm_id === b.dataset.osmLead);
    b.disabled = true;
    const n = await bewaar("scholen", { naam: o.naam, type: "lead", status: "Nog benaderen", adres: o.adres, postcode: o.postcode, plaats: o.plaats,
      notities: "Gevonden via In de buurt (OpenStreetMap)" + (o.c ? "\n" + contractTekst(o.c) : "") + (o.website ? "\nWebsite: " + o.website : ""), bron_sleutel: "osm-" + o.osm_id }, true);
    if (adresSleutel(n)) { const c = lees(GEO, {}); c[adresSleutel(n)] = o.punt; zet(GEO, c); }
    meld(`${o.naam} toegevoegd als lead`);
    b.closest(".taak").outerHTML = `<div class="taak"><div class="taak-kop"><a class="taak-naam" href="#/school/${n.id}">${esc(n.naam)}</a><span class="afstand">${fmtKm(o.d)}</span></div><div class="taak-sub">Toegevoegd als lead · <a href="#/school/${n.id}">openen en aanvullen</a></div></div>`;
  }));
}

/** Zoekknoppen (uit Kansen onderweg) voor de plaats van de school of je gps-locatie. */
async function zoekKnoppen(plaats, punt) {
  const p = (plaats || "").replace(/^'+/, "'") || (await woonplaatsBij(punt));
  const el = document.getElementById("zoekPaneel");
  if (!p || !el) return;
  $("#zoekPlaats").textContent = p;
  $("#zoekLinks").innerHTML = zoekLinks(p).map((l) => `<a href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.titel)}<small>${esc(l.sub)}</small></a>`).join("");
  el.hidden = false;
}

/** Open kansen (bouwplannen, aanbestedingen, DAS) waarvan de plaats binnen de straal ligt. */
async function kansenInBuurt(punt, km, nogHier) {
  const open = S.kansen.filter((k) => !KLAAR.has(k.status) && kansPlaats(k));
  const plaatsen = [...new Set(open.map(kansPlaats))];
  const punten = new Map();
  await Promise.all(plaatsen.map(async (p) => { const pt = await plaatsPunt(p); if (pt) punten.set(p, pt); }));
  if (!nogHier() || !document.getElementById("kansBuurt")) return;
  const hier = open.filter((k) => punten.has(kansPlaats(k))).map((k) => ({ k, d: afstandKm(punt, punten.get(kansPlaats(k))) }))
    .filter((x) => x.d <= km).sort((a, b) => a.d - b.d || (a.k.sluitdatum || "9999").localeCompare(b.k.sluitdatum || "9999"));
  $("#kansAantal").textContent = hier.length ? hier.length + (hier.length === 1 ? " kans" : " kansen") : "";
  $("#kansBuurt").innerHTML = hier.map(({ k, d }) => `<div class="taak"><div class="taak-kop"><a class="taak-naam" href="#/kans/${k.id}">${esc(k.titel)}</a><span class="afstand">${fmtKm(d)}</span></div>
      <div class="taak-sub">${k.soort ? pil(/aanbested/i.test(k.soort) ? "afloop" : /das/i.test(k.soort) ? "das" : "bouw", k.soort) + " " : ""}${esc([k.organisatie, kansPlaats(k), k.status, k.sluitdatum ? "sluit " + fmtDatum(k.sluitdatum) : ""].filter(Boolean).join(" · "))}</div>
      ${k.notities ? `<div class="taak-sub kans-tip">${esc(k.notities.split("\n").slice(-1)[0])}</div>` : ""}
      <div class="taak-knoppen"><a class="tk eerste" href="#/kans/${k.id}">Openen</a>${k.bron_url ? `<a class="tk" href="${esc(k.bron_url)}" target="_blank" rel="noopener">Bron</a>` : ""}</div></div>`).join("")
    || `<p class="leeg">Geen open kansen binnen ${km} km.${plaatsen.length > punten.size ? " Niet alle plaatsen konden worden opgezocht." : ""}</p>`;
}

/* ---------- langs de route ---------- */
const OSRM = "https://router.project-osrm.org/route/v1/driving/";
const KANTOOR = "Edisonweg 1A, 3404 LA IJsselstein";

async function adresPunt(tekst) {
  const sleutel = "tekst|" + tekst.toLowerCase().replace(/\s+/g, " ").trim();
  const cache = lees(GEO, {});
  if (sleutel in cache) return cache[sleutel];
  let punt = null;
  try {
    const r = await fetch(PDOK + "?rows=1&q=" + encodeURIComponent(tekst));
    if (!r.ok) throw new Error(r.status);
    punt = pdokPunt(await r.json());
  } catch (e) { return undefined; }
  if (punt) { const c = lees(GEO, {}); c[sleutel] = punt; zet(GEO, c); }
  return punt;
}

async function rijroute(a, b) {
  const stop = new AbortController();
  const klok = setTimeout(() => stop.abort(), 15000);
  try {
    const r = await fetch(`${OSRM}${a[1]},${a[0]};${b[1]},${b[0]}?overview=simplified&geometries=geojson`, { signal: stop.signal });
    const route = r.ok ? osrmLijn(await r.json()) : null;
    return route || rechteLijn(a, b);
  } catch (e) {
    return rechteLijn(a, b);
  } finally { clearTimeout(klok); }
}

const ROUTE_SOORTEN = [["klant", "Klanten"], ["lead", "Leads"], ["kans", "Kansen"], ["contract", "Contract loopt af"], ["das", "DAS-scholen"]];

async function routeScherm(_, q) {
  const vanId = q.get("school");
  const van = vanId ? school(vanId) : null;
  const naar = q.get("naar") || lees("paul_route_naar", KANTOOR);
  const breed = lees("paul_route_breed", 3);
  const aan = lees("paul_route_soorten", ["klant", "lead", "kans", "contract"]);
  app.innerHTML = `
  <a class="terug" href="${van ? "#/school/" + van.id : "#/"}">← ${van ? esc(van.naam) : "Vandaag"}</a>
  <div class="titel"><h1>Langs de route</h1></div>
  <form class="paneel route-form" id="routeForm">
    <div class="velden">
      <label>Van<input value="${esc(van ? van.naam + (van.plaats ? ", " + van.plaats : "") : "Mijn locatie")}" disabled></label>
      <label>Naar<input id="naar" value="${esc(naar)}" list="naarLijst" placeholder="Adres, postcode of plaats" autocomplete="off">
        <datalist id="naarLijst"><option value="${esc(KANTOOR)}">Kantoor Vanerum</option></datalist></label>
      <label>Hoe ver van de route<select id="breed">${opties([1, 2, 3, 5, 10].map((n) => [String(n), "tot " + n + " km"]), String(breed))}</select></label>
    </div>
    <div class="route-soorten">${ROUTE_SOORTEN.map(([k, l]) => `<label class="vink"><input type="checkbox" value="${k}" ${aan.includes(k) ? "checked" : ""}> ${l}</label>`).join("")}</div>
    <div class="acties"><button class="knop geel" type="submit">Route zoeken</button><button class="knop klein" type="button" id="naarKantoor">Naar kantoor</button></div>
  </form>
  <p class="aantal" id="routeInfo">Route bepalen…</p>
  <section class="paneel" id="routeLijst"><p class="leeg">Even geduld…</p></section>`;
  const nogHier = () => location.hash.startsWith("#/route");
  const opnieuw = () => {
    zet("paul_route_naar", $("#naar").value.trim() || KANTOOR);
    zet("paul_route_breed", Number($("#breed").value));
    zet("paul_route_soorten", [...app.querySelectorAll(".route-soorten input:checked")].map((i) => i.value));
    routeScherm(_, q);
  };
  $("#routeForm").onsubmit = (e) => { e.preventDefault(); opnieuw(); };
  $("#breed").onchange = opnieuw;
  app.querySelectorAll(".route-soorten input").forEach((i) => (i.onchange = opnieuw));
  $("#naarKantoor").onclick = () => { $("#naar").value = KANTOOR; opnieuw(); };
  const fout = (m) => { if (nogHier()) { $("#routeInfo").textContent = ""; $("#routeLijst").innerHTML = `<p class="leeg">${esc(m)}</p>`; } };

  let start, eind;
  try {
    start = van ? await zoekPunt(van) : await mijnLocatie();
    if (!start) return fout(van ? "Het adres van " + van.naam + " is niet gevonden. Controleer adres en postcode op de schoolkaart." : "Geen locatie.");
  } catch (e) { return fout(e.message); }
  eind = await adresPunt(naar);
  if (!nogHier()) return;
  if (!eind) return fout(eind === null ? `"${naar}" is niet gevonden. Probeer een postcode of plaatsnaam.` : "Het adres kan nu niet worden opgezocht. Probeer het zo opnieuw.");
  const route = await rijroute(start, eind);
  if (!nogHier()) return;
  $("#routeInfo").innerHTML = `${esc(String(route.km).replace(".", ","))} km${route.minuten ? " · ca. " + route.minuten + " min" : ""}${route.recht ? " · <b>routeserver niet bereikbaar, ik reken met een rechte lijn</b>" : ""} · <a href="https://waze.com/ul?ll=${eind[0]},${eind[1]}&navigate=yes" target="_blank" rel="noopener">Route naar ${esc(naar)} (Waze)</a>`;

  const items = [];
  // "na x km" omrekenen naar weg-km (de vereenvoudigde lijn is korter dan de echte weg)
  const lijnKm = afstandTotLijn(route.lijn[route.lijn.length - 1], route.lijn).langs;
  const schaal = lijnKm > 0 ? route.km / lijnKm : 1;
  const bij = (punt) => { const r = afstandTotLijn(punt, route.lijn); return r.d <= breed ? { d: r.d, langs: r.langs * schaal } : null; };
  // eigen scholen
  if (aan.includes("klant") || aan.includes("lead")) {
    const kandidaten = S.scholen.filter((s) => s.id !== vanId && aan.includes(s.type === "klant" ? "klant" : "lead") && adresSleutel(s));
    const punten = await puntenVoorScholen(kandidaten, (n, tot) => { const el = document.getElementById("routeLijst"); if (el && n < tot) el.innerHTML = `<p class="leeg">Adressen opzoeken (${n} van ${tot})…</p>`; });
    for (const s of kandidaten) { const r = punten.has(s.id) && bij(punten.get(s.id)); if (r) items.push({ soort: s.type === "klant" ? "klant" : "lead", s, ...r }); }
  }
  if (aan.includes("kans")) {
    const open = S.kansen.filter((k) => !KLAAR.has(k.status) && kansPlaats(k));
    const pts = new Map();
    await Promise.all([...new Set(open.map(kansPlaats))].map(async (p) => { const pt = await plaatsPunt(p); if (pt) pts.set(p, pt); }));
    for (const k of open) { const r = pts.has(kansPlaats(k)) && bij(pts.get(kansPlaats(k))); if (r) items.push({ soort: "kans", k, ...r }); }
  }
  const inSysteemDas = new Set(S.scholen.map((s) => dasVan(s)?.code).filter(Boolean));
  const inSysteemContract = new Set(S.scholen.map((s) => contractVan(s)?.code).filter(Boolean));
  if (aan.includes("das")) for (const d of DAS) { const r = d.punt && !inSysteemDas.has(d.code) && bij(d.punt); if (r) items.push({ soort: "das", o: d, ...r }); }
  if (aan.includes("contract")) {
    const v = vandaagIso();
    for (const c of CONTRACT) {
      if (c.status === "das" || inSysteemContract.has(c.code) || contractLabel(c, v).klasse !== "afloop") continue;
      const r = c.punt && bij(c.punt);
      if (r) items.push({ soort: "contract", o: c, ...r });
    }
  }
  if (!nogHier()) return;
  items.sort((a, b) => a.langs - b.langs);
  const omweg = (x) => `na ${fmtKm(x.langs)} · ${x.d < 0.3 ? "aan de route" : fmtKm(x.d) + " van de route"}`;
  const rij = (x) => {
    if (x.soort === "klant" || x.soort === "lead") { const s = x.s;
      return `<div class="taak"><div class="taak-kop"><a class="taak-naam" href="#/school/${s.id}">${esc(s.naam)}</a><span class="afstand">${omweg(x)}</span></div>
      <div class="taak-sub">${typePil(s.type)} ${s.type === "lead" && dasVan(s) ? dasPil(dasVan(s)) + " " : ""}${contractPil(contractVan(s), { klant: s.type === "klant", dasAlGetoond: !!dasVan(s) })}${esc([s.plaats, s.status, s.volgende_datum ? "actie " + fmtDatum(s.volgende_datum) : ""].filter(Boolean).join(" · "))}</div>
      <div class="taak-knoppen"><a class="tk eerste" href="${wazeLink(s)}" target="_blank" rel="noopener">Waze</a>${s.telefoon ? `<a class="tk" href="tel:${esc(s.telefoon)}">Bellen</a>` : ""}<a class="tk" href="#/school/${s.id}">Openen</a></div></div>`; }
    if (x.soort === "kans") { const k = x.k;
      return `<div class="taak"><div class="taak-kop"><a class="taak-naam" href="#/kans/${k.id}">${esc(k.titel)}</a><span class="afstand">${omweg(x)}</span></div>
      <div class="taak-sub">${pil("bouw", "Kans" + (k.soort ? " · " + k.soort : ""))} ${esc([k.organisatie, kansPlaats(k), k.status, k.sluitdatum ? "sluit " + fmtDatum(k.sluitdatum) : ""].filter(Boolean).join(" · "))}</div>
      <div class="taak-knoppen"><a class="tk eerste" href="#/kans/${k.id}">Openen</a>${k.bron_url ? `<a class="tk" href="${esc(k.bron_url)}" target="_blank" rel="noopener">Bron</a>` : ""}</div></div>`; }
    const o = x.o;
    return `<div class="taak"><div class="taak-kop"><span class="taak-naam">${esc(o.naam)}</span><span class="afstand">${omweg(x)}</span></div>
      <div class="taak-sub">${x.soort === "das" ? dasPil(o) + " " : ""}${contractPil(x.soort === "das" ? contractPerCode.get(o.code) : o, { dasAlGetoond: x.soort === "das" })}${esc([o.adres, o.plaats].filter(Boolean).join(", "))}</div>
      <div class="taak-knoppen"><button class="tk eerste" data-route-lead="${esc(x.soort + ":" + o.code)}">+ Als lead</button><a class="tk" href="${wazeLink(o)}" target="_blank" rel="noopener">Waze</a></div></div>`;
  };
  const MAX = 80;
  $("#routeLijst").innerHTML = items.length
    ? `<h2>${items.length} ${items.length === 1 ? "adres" : "adressen"} langs de route <span class="meer">op volgorde van de rit</span></h2>` + items.slice(0, MAX).map(rij).join("") + (items.length > MAX ? `<p class="aantal">Nog ${items.length - MAX} verder. Kies een kleinere afstand tot de route.</p>` : "")
    : `<p class="leeg">Niets gevonden binnen ${breed} km van de route. Kies een grotere afstand of zet meer soorten aan.</p>`;
  app.querySelectorAll("[data-route-lead]").forEach((b) => (b.onclick = async () => {
    const [soort, code] = b.dataset.routeLead.split(":");
    const o = soort === "das" ? DAS.find((d) => d.code === code) : CONTRACT.find((c) => c.code === code);
    b.disabled = true;
    const notitie = soort === "das" ? `DAS-school: bestuur ${o.bestuur} koopt meubilair in via een DAS (minicompetitie).` : contractTekst(o);
    const n = await bewaar("scholen", { naam: o.naam, type: "lead", status: "Nog benaderen", adres: o.adres, postcode: o.postcode, plaats: o.plaats, telefoon: o.telefoon || null,
      notities: "Gevonden via Langs de route\n" + notitie, bron_sleutel: soort + "-" + o.code }, true);
    if (adresSleutel(n)) { const c = lees(GEO, {}); c[adresSleutel(n)] = o.punt; zet(GEO, c); }
    meld(`${o.naam} toegevoegd als lead`);
    b.outerHTML = `<a class="tk eerste" href="#/school/${n.id}">Lead openen</a>`;
  }));
}

/* ---------- DAS-overzicht ---------- */
let dasFilter = { zoek: "", bestuur: "" };
function dasScherm() {
  const besturen = [...new Set(DAS.map((d) => d.bestuur))].sort((a, b) => a.localeCompare(b, "nl"));
  const perCode = new Map();
  for (const s of S.scholen) { const d = dasVan(s); if (d) perCode.set(d.code, s); }
  app.innerHTML = `<a class="terug" href="#/stichtingen">← Stichtingen</a>
  <div class="titel"><h1>DAS-scholen</h1></div>
  <p class="aantal">Scholen van besturen die meubilair inkopen via een DAS (minicompetitie per school). Bron: DUO-scholenlijst en de DAS-lijsten van OIG.</p>
  <div class="filters"><input type="search" id="dzoek" placeholder="Zoek op school of plaats" value="${esc(dasFilter.zoek)}" aria-label="Zoeken">
    <select id="dbestuur" aria-label="Bestuur">${opties(besturen.map((b) => [b, b]), dasFilter.bestuur, "Alle " + besturen.length + " besturen")}</select></div>
  <p class="aantal" id="daantal"></p><section class="paneel" id="dlijst"></section>`;
  const teken = () => {
    const z = dasFilter.zoek.toLowerCase();
    const rijen = DAS.filter((d) => (!dasFilter.bestuur || d.bestuur === dasFilter.bestuur) && (!z || [d.naam, d.plaats].some((x) => String(x || "").toLowerCase().includes(z))))
      .sort((a, b) => a.bestuur.localeCompare(b.bestuur, "nl") || String(a.plaats).localeCompare(String(b.plaats), "nl") || a.naam.localeCompare(b.naam, "nl"));
    const toon = rijen.slice(0, 150);
    $("#daantal").textContent = rijen.length + (rijen.length === 1 ? " school" : " scholen") + (rijen.length > toon.length ? " (eerste 150 getoond, zoek of kies een bestuur)" : "");
    $("#dlijst").innerHTML = toon.map((d) => {
      const s = perCode.get(d.code);
      const rechts = s ? `<a class="tk" href="#/school/${s.id}">${s.type === "klant" ? "Klant" : "Lead"} · openen</a>` : `<button class="tk eerste" data-dasp-lead="${esc(d.code)}">+ Als lead</button>`;
      return `<div class="taak"><div class="taak-kop"><span class="taak-naam">${esc(d.naam)}</span>${d.soort ? pil("", d.soort) : ""}</div>
        <div class="taak-sub">${s && s.type === "klant" ? "" : dasPil(d) + " "}${esc([d.adres, d.plaats].filter(Boolean).join(", "))}</div>
        <div class="taak-knoppen">${rechts}${d.website ? `<a class="tk" href="${esc(/^https?:/i.test(d.website) ? d.website : "https://" + d.website)}" target="_blank" rel="noopener">Website</a>` : ""}</div></div>`;
    }).join("") || `<p class="leeg">Geen DAS-scholen gevonden.</p>`;
    app.querySelectorAll("[data-dasp-lead]").forEach((b) => (b.onclick = async () => {
      const d = DAS.find((x) => x.code === b.dataset.daspLead);
      b.disabled = true;
      const n = await bewaar("scholen", { naam: d.naam, type: "lead", status: "Nog benaderen", adres: d.adres, postcode: d.postcode, plaats: d.plaats, telefoon: d.telefoon,
        notities: `DAS-school: bestuur ${d.bestuur} koopt meubilair in via een DAS (minicompetitie).` + (d.website ? "\nWebsite: " + d.website : ""), bron_sleutel: "das-" + d.code }, true);
      if (d.punt && adresSleutel(n)) { const c = lees(GEO, {}); c[adresSleutel(n)] = d.punt; zet(GEO, c); }
      meld(`${d.naam} toegevoegd als lead (DAS)`);
      perCode.set(d.code, n);
      teken();
    }));
  };
  teken();
  $("#dzoek").oninput = (e) => { dasFilter.zoek = e.target.value; teken(); };
  $("#dbestuur").onchange = (e) => { dasFilter.bestuur = e.target.value; teken(); };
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
  <a class="terug" href="#/">← Vandaag</a><div class="titel"><h1>Cijfers en stichtingen</h1>${DEMO ? '<span class="demo">Demostand</span>' : ""}<button class="knop" id="laad">Nieuwe gegevens ophalen</button><a class="knop geel" href="#/school/nieuw">+ School</a><a class="knop" href="#/kans/nieuw">+ Kans</a></div>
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
  koppelLaadknop();
}

function koppelLaadknop() {
  const k = $("#laad");
  if (k) k.onclick = laadStart;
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
  const tekst = k ? k.textContent : "";
  if (k) { k.disabled = true; k.textContent = "Bezig met laden…"; }
  try {
    const r = await fetch("/data/startdata.json", { cache: "no-store" });
    if (!r.ok) throw new Error("startgegevens niet gevonden (" + r.status + ")");
    const uit = await importeer(db, await r.json());
    await laadAlles();
    meld(uit.scholen || uit.kansen ? `${uit.scholen} ${uit.scholen === 1 ? "school" : "scholen"} en ${uit.kansen} ${uit.kansen === 1 ? "kans" : "kansen"} toegevoegd` : "Alles stond er al in");
    route();
  } catch (e) {
    meld("Laden lukt niet: " + e.message, true);
    if (k) { k.disabled = false; k.textContent = tekst; }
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
    ${s.type === "lead" && dasVan(s) ? `<div class="das-melding">DAS-school: bestuur <b>${esc(dasVan(s).bestuur)}</b> koopt meubilair in via een DAS. Nieuwe inrichting loopt via een minicompetitie.</div>` : ""}
    ${contractMelding(s)}
    <div class="snel">
      ${tel ? `<a href="tel:${esc(tel)}">Bellen</a>` : ""}${mail ? `<a href="mailto:${esc(mail)}">Mailen</a>` : ""}
      ${kaartAdres ? `<a href="https://waze.com/ul?q=${encodeURIComponent(kaartAdres + ", Nederland")}&navigate=yes" target="_blank" rel="noopener">Route (Waze)</a>` : ""}
      ${kaartAdres ? `<a href="#/buurt?school=${s.id}">In de buurt</a><a href="#/route?school=${s.id}">Langs de route terug</a>` : ""}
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
  app.innerHTML = `<div class="titel"><h1>Stichtingen</h1>${DAS.length ? `<a class="knop" href="#/das">DAS-scholen (${DAS.length})</a>` : ""}<button class="knop geel" id="nieuweSt">+ Stichting</button></div>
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
    await Promise.all([laadAlles(), laadDas(), laadContracten()]);
    window.addEventListener("hashchange", route);
    route();
  } catch (e) {
    app.innerHTML = `<div class="uitnodiging"><h1>Er ging iets mis</h1><p>${esc(e.message)}</p><div class="acties"><button class="knop geel" onclick="location.reload()">Opnieuw proberen</button></div></div>`;
  }
}
start();
