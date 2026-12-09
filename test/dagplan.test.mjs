import { test } from "node:test";
import assert from "node:assert/strict";
import { dagplan, werkdagen } from "../public/logica.js";

const V = "2026-12-09"; // woensdag
const lead = (id, extra = {}) => ({ id, naam: id, type: "lead", status: "Nog benaderen", ...extra });

test("te laat en vandaag gescheiden, oudste eerst", () => {
  const p = dagplan([lead("a", { volgende_datum: "2026-12-08" }), lead("b", { volgende_datum: "2026-12-01" }), lead("c", { volgende_datum: V }), lead("d", { volgende_datum: "2026-12-10" })], [], V);
  assert.deepEqual(p.telaat.map((x) => x.id), ["b", "a"]);
  assert.deepEqual(p.vandaag.map((x) => x.id), ["c"]);
});

test("nieuw benaderen: alleen leads 'Nog benaderen' zonder actie, A voor B voor rest, maximaal aantal", () => {
  const sc = [lead("x"), lead("y", { prioriteit: "B" }), lead("z", { prioriteit: "A" }), lead("w", { prioriteit: "A", volgende_datum: "2026-12-20" }),
    lead("v", { status: "Gebeld" }), { id: "k", type: "klant", status: "Nog benaderen" }, lead("u")];
  const p = dagplan(sc, [], V, { aantalNieuw: 3 });
  assert.equal(p.nieuw.length, 3);
  assert.equal(p.nieuw[0].id, "z");
  assert.equal(p.nieuw[1].id, "y");
  assert.ok(!p.nieuw.some((x) => ["w", "v", "k"].includes(x.id)));
});

test("nieuw benaderen is de hele dag dezelfde en wisselt per dag", () => {
  const sc = Array.from({ length: 30 }, (_, i) => lead("l" + i));
  const a = dagplan(sc, [], V, { aantalNieuw: 3 }).nieuw.map((x) => x.id);
  const b = dagplan([...sc].reverse(), [], V, { aantalNieuw: 3 }).nieuw.map((x) => x.id);
  const c = dagplan(sc, [], "2026-12-10", { aantalNieuw: 3 }).nieuw.map((x) => x.id);
  assert.deepEqual(a, b);
  assert.notDeepEqual(a, c);
});

test("overgeslagen leads komen vandaag niet terug", () => {
  const sc = [lead("a", { prioriteit: "A" }), lead("b"), lead("c")];
  const p = dagplan(sc, [], V, { aantalNieuw: 2, overgeslagen: ["a"] });
  assert.ok(!p.nieuw.some((x) => x.id === "a"));
});

test("kansen: nieuw en sluitend binnen 14 dagen, afgesloten niet", () => {
  const k = [{ id: "1", status: "Nieuw" }, { id: "2", status: "Bekijken", sluitdatum: "2026-12-14" }, { id: "3", status: "Bekijken", sluitdatum: "2027-02-01" },
    { id: "4", status: "Niet relevant", sluitdatum: "2026-12-12" }, { id: "5", status: "Inschrijven", sluitdatum: "2026-12-05" }];
  const p = dagplan([], k, V);
  assert.deepEqual(p.kansenNieuw.map((x) => x.id), ["1"]);
  assert.deepEqual(p.kansenSluitend.map((x) => x.id), ["2"]);
});

test("week: vijf werkdagen vanaf vandaag met aantallen", () => {
  assert.deepEqual(werkdagen(V, 5), ["2026-12-09", "2026-12-10", "2026-12-11", "2026-12-14", "2026-12-15"]);
  const p = dagplan([lead("a", { volgende_datum: "2026-12-10" }), lead("b", { volgende_datum: "2026-12-10" }), lead("c", { volgende_datum: "2026-12-14" })], [], V);
  assert.deepEqual(p.week.map((d) => d.aantal), [0, 2, 0, 1, 0]);
});

test("voortgang telt activiteiten van vandaag", () => {
  const p = dagplan([lead("a", { volgende_datum: V })], [], V, { gedaanVandaag: 2 });
  assert.equal(p.gedaan, 2);
  assert.equal(p.totaal, 3);
});
