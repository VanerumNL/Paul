import { test } from "node:test";
import assert from "node:assert/strict";
import { afstandTotLijn, osrmLijn, afstandKm, rechteLijn } from "../public/logica.js";

// Utrecht -> Arnhem ongeveer langs de A12 als rechte lijn
const utrecht = [52.0907, 5.1214], arnhem = [51.9851, 5.8987];
const lijn = [utrecht, arnhem];

test("afstandTotLijn: punt op de lijn heeft afstand ~0 en een positie langs de route", () => {
  const midden = [(utrecht[0] + arnhem[0]) / 2, (utrecht[1] + arnhem[1]) / 2];
  const r = afstandTotLijn(midden, lijn);
  assert.ok(r.d < 0.3, String(r.d));
  const totaal = afstandKm(utrecht, arnhem);
  assert.ok(Math.abs(r.langs - totaal / 2) < 1, String(r.langs));
});

test("afstandTotLijn: punt naast de lijn, en voorbij het eind telt de afstand tot het eindpunt", () => {
  const ede = [52.0402, 5.6649]; // ~5 km ten noorden van de rechte lijn
  const r = afstandTotLijn(ede, lijn);
  assert.ok(r.d > 2 && r.d < 8, String(r.d));
  const nijmegen = [51.8426, 5.8528];
  const n = afstandTotLijn(nijmegen, lijn);
  assert.ok(Math.abs(n.d - afstandKm(nijmegen, arnhem)) < 1.5, String(n.d));
});

test("afstandTotLijn met meerdere stukken kiest het dichtstbijzijnde stuk", () => {
  const knik = [utrecht, [52.2, 5.5], arnhem];
  const r = afstandTotLijn([52.2, 5.5], knik);
  assert.ok(r.d < 0.01);
  assert.ok(Math.abs(r.langs - afstandKm(utrecht, [52.2, 5.5])) < 0.5);
});

test("osrmLijn zet [lon, lat] om naar [lat, lon] en geeft de lengte in km", () => {
  const a = { code: "Ok", routes: [{ distance: 64200, duration: 2700, geometry: { coordinates: [[5.12, 52.09], [5.9, 51.98]] } }] };
  assert.deepEqual(osrmLijn(a), { lijn: [[52.09, 5.12], [51.98, 5.9]], km: 64.2, minuten: 45 });
  assert.equal(osrmLijn({ code: "NoRoute" }), null);
  assert.equal(osrmLijn(null), null);
});

test("rechteLijn: noodroute als de routeserver niet antwoordt", () => {
  const r = rechteLijn(utrecht, arnhem);
  assert.deepEqual(r.lijn, [utrecht, arnhem]);
  assert.ok(r.km > afstandKm(utrecht, arnhem));
  assert.equal(r.recht, true);
});
