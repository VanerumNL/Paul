import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "../worker.js";

// Nep-portaal en nep-assets
function env(checkStatus, checkData = {}) {
  const calls = [];
  return {
    calls,
    PORTAAL: {
      fetch: async (req) => {
        calls.push(new URL(req.url).pathname);
        if (new URL(req.url).pathname === "/api/supabase-sessie") return new Response(JSON.stringify({ access_token: "a", refresh_token: "r" }), { status: 200 });
        return new Response(JSON.stringify(checkData), { status: checkStatus });
      },
    },
    ASSETS: { fetch: async (req) => new Response("ASSET " + new URL(req.url).pathname, { status: 200, headers: { "content-type": "text/html" } }) },
  };
}
const html = (pad, cookie = "vn_sessie=x" + Math.random()) =>
  new Request("https://paul.vanerumnederland.nl" + pad, { headers: { Accept: "text/html", Cookie: cookie } });

test("niet ingelogd: startpagina stuurt naar login met terug", async () => {
  const r = await worker.fetch(html("/"), env(401, { fout: "Niet ingelogd" }));
  assert.equal(r.status, 302);
  assert.match(r.headers.get("Location"), /^https:\/\/account\.vanerumnederland\.nl\/login\?terug=https%3A%2F%2Fpaul/);
});

test("niet ingelogd: data geeft 401, geen asset", async () => {
  const req = new Request("https://paul.vanerumnederland.nl/data/startdata.json", { headers: { Cookie: "vn_sessie=y1" } });
  const r = await worker.fetch(req, env(401));
  assert.equal(r.status, 401);
  assert.doesNotMatch(await r.text(), /ASSET/);
});

test("wachtwoord kiezen: naar wachtwoordpagina", async () => {
  const r = await worker.fetch(html("/"), env(401, { wachtwoord: "https://account.vanerumnederland.nl/wachtwoord" }));
  assert.match(r.headers.get("Location"), /\/wachtwoord\?terug=/);
});

test("geen toegang: 403-pagina", async () => {
  const r = await worker.fetch(html("/"), env(403, { naam: "Richard" }));
  assert.equal(r.status, 403);
  assert.match(await r.text(), /Geen toegang/);
});

test("ingelogd: asset met no-store", async () => {
  const e = env(200, { ok: true, email: "paul@vanerum.nl", naam: "Paul" });
  const r = await worker.fetch(html("/"), e);
  assert.equal(r.status, 200);
  assert.equal(await r.text(), "ASSET /");
  assert.equal(r.headers.get("Cache-Control"), "private, no-store");
  assert.ok(e.calls[0] === "/api/check");
});

test("ingelogd: /_portaal/supabase haalt sessie bij portaal", async () => {
  const r = await worker.fetch(html("/_portaal/supabase", "vn_sessie=z1"), env(200, { ok: true }));
  assert.equal(r.status, 200);
  assert.equal((await r.json()).access_token, "a");
});

test("uitloggen gaat naar het portaal", async () => {
  const r = await worker.fetch(html("/uitloggen"), env(200));
  assert.equal(r.headers.get("Location"), "https://account.vanerumnederland.nl/uitloggen");
});

test("huisstijlbestanden zijn open (loginscherm)", async () => {
  const req = new Request("https://paul.vanerumnederland.nl/fonts/neue-montreal-regular.woff2");
  const r = await worker.fetch(req, env(401));
  assert.equal(r.status, 200);
});
