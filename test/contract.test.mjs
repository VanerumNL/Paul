import { test } from "node:test";
import assert from "node:assert/strict";
import { contractVoorOsm, contractLabel, kortLev, dasMatch } from "../public/logica.js";

const lijst = [
  { code: "01AA00", naam: "OBS De Regenboog", postcode: "7553 VZ", plaats: "Hengelo", punt: [52.2669, 6.7744], status: "contract", leverancier: "Eromesmarko B.V.", einddatum: "2027-09-09", gegund: "2022-09-09" },
  { code: "02BB00", naam: "Het Erasmus", postcode: "7511 AA", plaats: "Enschede", punt: [52.2215, 6.8937], status: "aanbesteding", titel: "Meubilair" },
];

test("kortLev haalt B.V. en Nederland weg en zet hoofdletters gelijk", () => {
  assert.equal(kortLev("Eromesmarko B.V."), "Eromesmarko");
  assert.equal(kortLev("EromesMarko B.V."), "Eromesmarko");
  assert.equal(kortLev("Gispen Nederland BV"), "Gispen");
  assert.equal(kortLev("Heutink Primair Onderwijs B.V."), "Heutink Primair Onderwijs");
  assert.equal(kortLev(null), "");
});

test("contractVoorOsm: lijkende naam binnen 3 km, anders niets", () => {
  assert.equal(contractVoorOsm({ naam: "De Regenboog", punt: [52.27, 6.78] }, lijst)?.code, "01AA00");
  assert.equal(contractVoorOsm({ naam: "De Regenboog", punt: [52.0, 5.1] }, lijst), null);
  assert.equal(contractVoorOsm({ naam: "De Zonnewijzer", punt: [52.27, 6.78] }, lijst), null);
  // met postcode aan beide kanten telt de postcode
  assert.equal(contractVoorOsm({ naam: "De Regenboog", postcode: "7553VZ", punt: [52.0, 5.1] }, lijst)?.code, "01AA00");
});

test("eigen school koppelen via postcode/plaats (zelfde regel als DAS)", () => {
  assert.equal(dasMatch({ naam: "Basisschool De Regenboog", postcode: "7553vz", plaats: "Hengelo" }, lijst)?.code, "01AA00");
});

test("contractLabel: lopend, bijna afgelopen, verlopen, zonder einddatum, aanbesteding, DAS", () => {
  const v = "2026-12-10";
  assert.deepEqual(contractLabel(lijst[0], v), { tekst: "Contract Eromesmarko · tot sep 2027", klasse: "contract" });
  assert.deepEqual(contractLabel({ ...lijst[0], einddatum: "2027-03-01" }, v), { tekst: "Contract Eromesmarko · loopt af mrt 2027", klasse: "afloop" });
  assert.deepEqual(contractLabel({ ...lijst[0], einddatum: "2025-06-01" }, v), { tekst: "Contract Eromesmarko · verlopen jun 2025", klasse: "afloop" });
  assert.deepEqual(contractLabel({ ...lijst[0], einddatum: null }, v), { tekst: "Contract Eromesmarko · gegund 2022", klasse: "contract" });
  assert.deepEqual(contractLabel({ status: "contract", leverancier: null, einddatum: null, gegund: null }, v), { tekst: "Contract (leverancier onbekend)", klasse: "contract" });
  assert.deepEqual(contractLabel(lijst[1], v), { tekst: "Aanbesteding loopt", klasse: "afloop" });
  assert.deepEqual(contractLabel({ status: "das" }, v), { tekst: "DAS", klasse: "das" });
  assert.equal(contractLabel(null, v), null);
});
