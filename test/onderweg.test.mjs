import { test } from "node:test";
import assert from "node:assert/strict";
import { kansPlaats, zoekLinks, pdokWoonplaats } from "../public/logica.js";

test("kansPlaats: eerste deel voor de komma, landelijke kansen tellen niet", () => {
  assert.equal(kansPlaats({ plaats: "Rotterdam, Zuid-Holland" }), "Rotterdam");
  assert.equal(kansPlaats({ plaats: "  Gouda " }), "Gouda");
  assert.equal(kansPlaats({ plaats: "Heel Nederland, *" }), null);
  assert.equal(kansPlaats({ plaats: null }), null);
});

test("zoekLinks: zes zoekopdrachten voor de plaats", () => {
  const l = zoekLinks("Hengelo");
  assert.equal(l.length, 6);
  assert.deepEqual(l.map((x) => x.titel), ["Aanbestedingen", "Huisvestingsplan", "Vergunningen", "Nieuws", "Raadsstukken", "Scholen"]);
  assert.ok(l[0].url.startsWith("https://www.google.com/search?q="));
  assert.ok(decodeURIComponent(l[0].url).includes("site:tenderned.nl meubilair school Hengelo"));
  assert.ok(l.every((x) => decodeURIComponent(x.url).includes("Hengelo")));
});

test("pdokWoonplaats leest de woonplaats uit een reverse-antwoord", () => {
  assert.equal(pdokWoonplaats({ response: { docs: [{ woonplaatsnaam: "Hengelo", weergavenaam: "Hengelo, Hengelo, Overijssel" }] } }), "Hengelo");
  assert.equal(pdokWoonplaats({ response: { docs: [] } }), null);
  assert.equal(pdokWoonplaats(null), null);
});
