import { test } from "node:test";
import assert from "node:assert/strict";
import { afstandKm, osmNaarSchool, lijktOp, pdokPunt, adresSleutel, fmtKm } from "../public/logica.js";

test("afstandKm: Hengelo - Enschede ongeveer 8 km", () => {
  const hengelo = [52.2658, 6.7931], enschede = [52.2215, 6.8937];
  const d = afstandKm(hengelo, enschede);
  assert.ok(d > 7.5 && d < 8.5, String(d));
  assert.equal(afstandKm(hengelo, hengelo), 0);
});

test("fmtKm", () => {
  assert.equal(fmtKm(0.42), "420 m");
  assert.equal(fmtKm(3.456), "3,5 km");
  assert.equal(fmtKm(12.6), "13 km");
});

test("pdokPunt leest centroide_ll (lengte, breedte) om naar [breedte, lengte]", () => {
  const antwoord = { response: { numFound: 1, docs: [{ weergavenaam: "Gieterij 200, 7553VZ Hengelo", centroide_ll: "POINT(6.7744 52.2669)" }] } };
  assert.deepEqual(pdokPunt(antwoord), [52.2669, 6.7744]);
  assert.equal(pdokPunt({ response: { numFound: 0, docs: [] } }), null);
  assert.equal(pdokPunt(null), null);
});

test("adresSleutel: zelfde adres, zelfde sleutel", () => {
  assert.equal(adresSleutel({ adres: "Gieterij 200", postcode: "7553 VZ", plaats: "Hengelo" }), adresSleutel({ adres: " gieterij 200 ", postcode: "7553vz", plaats: "HENGELO" }));
  assert.equal(adresSleutel({ adres: null, postcode: null, plaats: null }), null);
});

test("osmNaarSchool: node en way met center, adres samengesteld", () => {
  const node = { type: "node", id: 1, lat: 52.1, lon: 6.1, tags: { amenity: "school", name: "OBS De Wiekslag", "addr:street": "Molenweg", "addr:housenumber": "4", "addr:postcode": "7461 AB", "addr:city": "Rijssen", "isced:level": "1" } };
  const way = { type: "way", id: 2, center: { lat: 52.2, lon: 6.2 }, tags: { amenity: "school", name: "Pius X College" } };
  const a = osmNaarSchool(node);
  assert.deepEqual([a.naam, a.adres, a.postcode, a.plaats, a.punt[0]], ["OBS De Wiekslag", "Molenweg 4", "7461 AB", "Rijssen", 52.1]);
  assert.equal(a.osm_id, "node/1");
  assert.equal(osmNaarSchool(way).punt[1], 6.2);
  assert.equal(osmNaarSchool({ type: "node", id: 3, lat: 1, lon: 1, tags: { amenity: "school" } }), null, "zonder naam overslaan");
});

test("lijktOp herkent dezelfde school ondanks voorvoegsels en hoofdletters", () => {
  assert.ok(lijktOp("OBS De Regenboog", "De Regenboog"));
  assert.ok(lijktOp("Basisschool de Fonkelsteen", "De Fonkelsteen"));
  assert.ok(lijktOp("KC 't Wikveld", "Kindcentrum ‘t Wikveld"));
  assert.ok(!lijktOp("De Regenboog", "De Regenboogvis Academie Twente"));
  assert.ok(!lijktOp("Lyceum Elst", "Lorentz Lyceum"));
});

test("dasMatch: zelfde school op postcode en naam, of op naam dichtbij", async () => {
  const { dasMatch } = await import("../public/logica.js");
  const das = [
    { code: "06EP00", naam: "Kindcentrum Kornalijn", postcode: "7941 HN", plaats: "Meppel", bestuur: "Florion", punt: [52.69, 6.19] },
    { code: "11AA00", naam: "OBS De Regenboog", postcode: "1234 AB", plaats: "Houten", bestuur: "Openbaar Onderwijs Houten", punt: [52.03, 5.17] },
  ];
  assert.equal(dasMatch({ naam: "KC Kornalijn", postcode: "7941HN" }, das)?.bestuur, "Florion");
  assert.equal(dasMatch({ naam: "De Regenboog", postcode: null, plaats: "Houten" }, das)?.code, "11AA00");
  assert.equal(dasMatch({ naam: "De Regenboog", plaats: "Tiel", postcode: "4005 VH" }, das), null, "andere plaats, andere school");
  assert.equal(dasMatch({ naam: "Iets Anders", postcode: "7941 HN" }, das), null);
});
