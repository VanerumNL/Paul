"""Zet de signalen uit Scholen & Aanbestedingen om naar kansen (tools/signalen-kansen.json) en voegt ze toe aan
public/data/startdata.json. Kansen die al uit Kansen onderweg komen (zelfde bron-url) worden overgeslagen.

Gebruik: python3 -I tools/maak_signalen.py <import.json> <SCHOLEN.json>
"""
import json
import re
import sys
from datetime import date

STATUS = {"doen": "Inschrijven", "toetreden": "Bekijken", "twijfel": "Bekijken", "gesloten": "Nieuw"}
ADVIES = {
    "doen": "Advies: inschrijven.",
    "toetreden": "Advies: toetreden tot het DAS (als dat nog niet is gebeurd).",
    "twijfel": "Advies: twijfel, eerst de stukken bekijken.",
    "gesloten": "Inschrijving gesloten: volg de gunning en noteer wie het wordt.",
}
MAAND = ["jan", "feb", "mrt", "apr", "mei", "jun", "jul", "aug", "sep", "okt", "nov", "dec"]


def nl(iso):
    return f"{int(iso[8:10])} {MAAND[int(iso[5:7]) - 1]} {iso[:4]}" if iso and re.match(r"\d{4}-\d{2}-\d{2}", iso) else ""


def slug(s):
    return re.sub(r"-+", "-", re.sub(r"[^a-z0-9]+", "-", s.lower())).strip("-")


def main(imp, scholen_pad):
    vandaag = date.today().isoformat()
    duo = {s[1]: f"{s[2]} ({s[5].title()})" for s in json.load(open(scholen_pad, encoding="utf-8"))}
    start_pad = "public/data/startdata.json"
    start = json.load(open(start_pad, encoding="utf-8"))
    bekend = {k.get("bron_url") for k in start["kansen"] if not k["bron_sleutel"].startswith("sa-")}
    stichtingen = start["stichtingen"]
    uit = []
    for x in json.load(open(imp, encoding="utf-8")):
        if not x["path"].startswith("signalen/"):
            continue
        s = x["data"]
        if s.get("url") in bekend:
            continue
        titel = (s.get("titel") or "").strip()
        org = (s.get("organisatie") or "").strip() or None
        is_das = bool(re.search(r"\bDAS\b|dynamisch aankoopsysteem", titel, re.I))
        soort = "DAS" if is_das else "Gunning" if s.get("type") == "gunning" else "Aanbesteding"
        if org and len(titel) < 25:
            titel = f"{titel} · {org}"
        advies = s.get("advies")
        sluit = s.get("sluitingsdatum") or ""
        regels = [
            f"Uit Scholen & Aanbestedingen · {s.get('bron')}" + (f" · gevonden {nl(s.get('gevonden', '')[:10])}" if s.get("gevonden") else ""),
            ("DAS loopt tot " + nl(sluit)) if is_das and sluit else ("Sluitingsdatum " + nl(sluit)) if sluit else "",
            ("Kans: " + s["kans"]) if s.get("kans") else "",
            ("Gegund aan " + s["leverancier"]) if s.get("leverancier") else "",
            ("Geschatte waarde: € " + f"{float(s['waarde']):,.0f}".replace(",", ".")) if isinstance(s.get("waarde"), (int, float)) else ("Waarde: " + str(s["waarde"])) if s.get("waarde") else "",
            ("Provincie " + s["provincie"]) if s.get("provincie") and not s.get("plaats") else "",
            ("Mogelijk de school: " + ", ".join(list(dict.fromkeys(duo.get(c, c) for c in s["suggesties"]))[:5]) + (" en meer" if len(set(duo.get(c, c) for c in s["suggesties"])) > 5 else "")) if s.get("suggesties") else "",
            (s.get("toelichting") or "").strip(),
            (s.get("kansToelichting") or "").strip(),
            ADVIES.get(advies, ""),
        ]
        st = next((t for t in stichtingen if org and t["naam"].lower() in org.lower()), None)
        uit.append({
            "bron_sleutel": "sa-" + slug(x["path"].split("/", 1)[1])[:120],
            "titel": titel,
            "soort": soort,
            "organisatie": org,
            "plaats": ", ".join(p for p in [s.get("plaats"), s.get("provincie")] if p) if s.get("plaats") else None,
            # DAS-einddatum is geen inschrijfdatum; verlopen sluitdatums ook niet meer als deadline
            "sluitdatum": sluit if sluit and not is_das and sluit >= vandaag else None,
            "bron_url": s.get("url") or None,
            "status": STATUS.get(advies, "Nieuw"),
            "stichting": st["bron_sleutel"] if st else None,
            "notities": "\n".join(r for r in regels if r),
        })
    json.dump({"kansen": uit}, open("tools/signalen-kansen.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    start["kansen"] = [k for k in start["kansen"] if not k["bron_sleutel"].startswith("sa-")] + uit
    json.dump(start, open(start_pad, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    from collections import Counter
    print(len(uit), "signalen als kans;", Counter(k["status"] for k in uit), Counter(k["soort"] for k in uit), sum(1 for k in uit if k["stichting"]), "gekoppeld aan stichting")


if __name__ == "__main__":
    main(*sys.argv[1:3])
