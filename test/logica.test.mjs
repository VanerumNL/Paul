import { test } from "node:test";
import assert from "node:assert/strict";
import { esc, vandaagTeDoen, kansLabel, filterScholen, naarCsv, fmtEuro, fmtDatum, dagenTot } from "../public/logica.js";

test("esc escapet html", () => {
  assert.equal(esc("<a&>\"'"), "&lt;a&amp;&gt;&quot;&#39;");
  assert.equal(esc(null), "");
  assert.equal(esc(undefined), "");
});

test("fmtDatum en fmtEuro", () => {
  assert.equal(fmtDatum(null), "—");
  assert.equal(fmtDatum(""), "—");
  assert.equal(fmtDatum("2026-03-05"), "5-3-2026");
  assert.equal(fmtEuro(null), "—");
  assert.equal(fmtEuro(1234.5), "€ 1.235");
});

test("dagenTot telt kalenderdagen", () => {
  assert.equal(dagenTot("2026-12-12", "2026-12-09"), 3);
  assert.equal(dagenTot("2026-12-07", "2026-12-09"), -2);
});

test("vandaagTeDoen: vervallen en vandaag, gesorteerd, lang geen contact", () => {
  const scholen = [
    { id: "1", naam: "A", type: "lead", volgende_actie: "Bellen", volgende_datum: "2026-12-07" },
    { id: "2", naam: "B", type: "klant", volgende_actie: "Offerte opvolgen", volgende_datum: "2026-12-09" },
    { id: "3", naam: "C", type: "lead", volgende_actie: "Later", volgende_datum: "2026-12-20" },
    { id: "4", naam: "D", type: "klant", laatste_contact: null, laatste_order: "2024-01-01" },
    { id: "5", naam: "E", type: "klant", laatste_contact: "2026-11-01" },
    { id: "6", naam: "F", type: "klant", status: "Geen behoefte (nu)", laatste_order: "2020-01-01" },
  ];
  const t = vandaagTeDoen(scholen, "2026-12-09");
  assert.deepEqual(t.map((x) => x.school.id), ["1", "2", "4"]);
  assert.equal(t[0].telaat, 2);
  assert.equal(t[1].telaat, 0);
  assert.match(t[2].reden, /lang geen contact/i);
});

test("kansLabel", () => {
  const scholen = [{ id: "k", type: "klant", stichting_id: "s1" }, { id: "l", type: "lead", stichting_id: "s2" }];
  assert.equal(kansLabel({ school_id: "k" }, scholen), "klant");
  assert.equal(kansLabel({ school_id: "l" }, scholen), "lead");
  assert.equal(kansLabel({ stichting_id: "s1" }, scholen), "klant");
  assert.equal(kansLabel({ stichting_id: "s2" }, scholen), "lead");
  assert.equal(kansLabel({}, scholen), "koppelen");
});

test("filterScholen zoekt in naam en plaats, filtert op velden", () => {
  const s = [
    { naam: "KC Boschveld", plaats: "'s-Hertogenbosch", type: "klant", stichting_id: "x", status: "Gebeld", prioriteit: "A" },
    { naam: "Lyceum Elst", plaats: "Elst", type: "lead", stichting_id: "y", status: "Nog benaderen", prioriteit: null },
  ];
  assert.equal(filterScholen(s, { zoek: "hertogen" }).length, 1);
  assert.equal(filterScholen(s, { zoek: "LYCEUM" }).length, 1);
  assert.equal(filterScholen(s, { type: "lead" })[0].naam, "Lyceum Elst");
  assert.equal(filterScholen(s, { stichting: "x" }).length, 1);
  assert.equal(filterScholen(s, { prioriteit: "A", status: "Gebeld" }).length, 1);
  assert.equal(filterScholen(s, {}).length, 2);
});

test("naarCsv: puntkomma, quotes, BOM", () => {
  const csv = naarCsv([{ a: "x;y", b: 'zei "hoi"', c: null }], [["a", "A"], ["b", "B"], ["c", "C"]]);
  assert.ok(csv.startsWith("﻿A;B;C\r\n"));
  assert.ok(csv.includes('"x;y";"zei ""hoi""";'));
});

test("plusDagen telt dagen op, ook over de maand en het jaar", async () => {
  const { plusDagen } = await import("../public/logica.js");
  assert.equal(plusDagen("2026-12-09", 7), "2026-12-16");
  assert.equal(plusDagen("2026-12-28", 14), "2027-01-11");
  assert.equal(plusDagen("2027-03-28", 7), "2027-04-04");
});
