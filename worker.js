// Cloudflare Worker "paul": paul.vanerumnederland.nl, Paul's persoonlijke klantensysteem.
//
// Alles staat achter de centrale inlog van account.vanerumnederland.nl (Worker "vanerum-portaal",
// service binding PORTAAL). Alleen wie in Beheer toegang heeft tot de site "paul" komt binnen.
//  - /_portaal/ik        wie is ingelogd
//  - /_portaal/supabase  een Supabase-sessie voor die collega, zodat er geen tweede inlog nodig is
//  - /uitloggen, /login  naar het centrale accountsysteem
// De gegevens zelf staan in Supabase; de regels daar (supabase/schema.sql) laten alleen de eigenaar bij zijn rijen.
// Er staan geen geheimen in deze Worker.

const ACCOUNT = "https://account.vanerumnederland.nl";
const SITE = "paul";
const OPEN = ["/fonts/", "/img/", "/favicon.svg", "/huisstijl.css"];

const checks = new Map();
async function check(env, request) {
  const sleutel = (request.headers.get("Cookie") || "").match(/(?:^|;\s*)vn_sessie=([^;]+)/)?.[1] || "";
  const x = checks.get(sleutel);
  if (sleutel && x && x.tot > Date.now()) return x;
  let status = 502, data = {};
  try {
    const r = await portaal(env, request, "/api/check?site=" + SITE);
    status = r.status;
    data = await r.json().catch(() => ({}));
  } catch (e) {}
  const res = { status, data, tot: Date.now() + (status === 502 ? 0 : 30000) };
  if (checks.size > 500) checks.clear();
  if (sleutel) checks.set(sleutel, res);
  return res;
}

function portaal(env, request, pad) {
  const url = (env.ACCOUNT_URL || ACCOUNT) + pad;
  const init = { headers: { Cookie: request.headers.get("Cookie") || "" } };
  return env.PORTAAL ? env.PORTAAL.fetch(new Request(url, init)) : fetch(url, init);
}

const json = (d, status = 200) =>
  new Response(JSON.stringify(d), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });

const GEEN_TOEGANG = `<!doctype html><html lang="nl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Geen toegang</title><link rel="stylesheet" href="/huisstijl.css"></head>
<body style="margin:0;font-family:'VN Sans',Arial,sans-serif;background:#e9e8e4;display:flex;align-items:center;justify-content:center;min-height:100vh">
<div style="background:#fff;border-top:6px solid #fbb900;padding:32px;max-width:400px;margin:20px"><h1 style="font-size:22px;margin:0 0 8px">Geen toegang</h1>
<p style="color:#6b6b68;line-height:1.45">Je bent ingelogd, maar deze site is persoonlijk.</p>
<p><a href="${ACCOUNT}/" style="color:#1e1e1e;font-weight:700">Naar mijn sites</a> &nbsp; <a href="${ACCOUNT}/uitloggen" style="color:#6b6b68">Ander account</a></p></div></body></html>`;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const pad = url.pathname;
    const account = env.ACCOUNT_URL || ACCOUNT;

    if (pad === "/uitloggen" || pad === "/login") return Response.redirect(account + pad, 302);
    if (OPEN.some((p) => pad.startsWith(p))) return env.ASSETS.fetch(request);

    const r = await check(env, request);
    if (pad === "/_portaal/ik") return r.status === 200 ? json({ naam: r.data.naam, email: r.data.email }) : json({ fout: "Niet ingelogd" }, 401);

    const navigatie = request.method === "GET" && ((request.headers.get("Accept") || "").includes("text/html") || pad === "/" || pad.endsWith(".html"));
    if (r.status === 401) {
      if (!navigatie) return json({ fout: "Niet ingelogd" }, 401);
      const naar = r.data.wachtwoord || account + "/login";
      return Response.redirect(naar + "?terug=" + encodeURIComponent(url.href), 302);
    }
    if (r.status === 403) {
      return navigatie
        ? new Response(GEEN_TOEGANG, { status: 403, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } })
        : json({ fout: "Geen toegang" }, 403);
    }
    if (r.status !== 200) return new Response("Inlogcontrole even niet bereikbaar, probeer het zo opnieuw.", { status: 502, headers: { "content-type": "text/plain; charset=utf-8" } });

    if (pad === "/_portaal/supabase") {
      const s = await portaal(env, request, "/api/supabase-sessie");
      return new Response(s.body, { status: s.status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
    }

    const res = await env.ASSETS.fetch(request);
    const out = new Response(res.body, res);
    out.headers.set("Cache-Control", "private, no-store");
    out.headers.set("X-Robots-Tag", "noindex");
    return out;
  },
};
