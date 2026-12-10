"""Maakt public/data/aanbestedingen.json uit de gegevens van de site Scholen & Aanbestedingen.

Gebruik: python3 -I tools/maak_aanbestedingen.py <import.json> <SCHOLEN.json> <SCHOOL_LOC.json> public/data/aanbestedingen.json

- import.json: export van de collectie edits (status per vestigingscode)
- SCHOLEN.json / SCHOOL_LOC.json: DUO-scholenlijst en punten (zelfde volgorde) uit die site

Alleen meubilair telt: contracten voor leermiddelen, OLP, lesmethoden, kantoorartikelen of lockers vallen eruit.
"""
import json
import re
import sys

MEUBEL = re.compile(r"meubil|meubel|meubiliar|inrichting|inhuizing", re.I)
NIET = re.compile(r"leermiddel|\bolp\b|onderwijsleerpakket|lesmethod|kantoorartikel|locker", re.I)


def soort_contract(r):
    naam = r.get("aanbestedingnaam") or ""
    if r.get("status") == "das" or r.get("onderDAS"):
        return "das"
    if NIET.search(naam) and not MEUBEL.search(naam):
        return None
    if r.get("status") == "aanbesteding":
        return "aanbesteding"
    if r.get("status") == "vast":
        return "contract" if MEUBEL.search(naam) else None
    return None


def main(imp, scholen, loc, uit):
    rows = {}
    for x in json.load(open(imp, encoding="utf-8")):
        if x["path"].startswith("edits/"):
            rows.update(x["data"].get("scholen", {}))
    S = json.load(open(scholen, encoding="utf-8"))
    L = json.load(open(loc, encoding="utf-8"))
    duo = {}
    for i, s in enumerate(S):
        duo[s[1]] = (s, L[i] if i < len(L) else None)
    lijst = []
    for code, r in sorted(rows.items()):
        soort = soort_contract(r)
        if not soort or code not in duo:
            continue
        s, punt = duo[code]
        notities = r.get("notities") or ""
        gegund = re.search(r"\((\d{4}-\d{2}-\d{2})\)", notities)
        link = re.search(r"https://www\.tenderned\.nl/\S+", notities)
        lijst.append({
            "code": code, "naam": s[2], "adres": s[3], "postcode": s[4], "plaats": s[5].title(),
            "soort": s[12] or None, "punt": punt,
            "status": soort,
            "titel": (r.get("aanbestedingnaam") or "").strip() or None,
            "leverancier": (r.get("leverancier") or "").strip() or None,
            "einddatum": r.get("einddatum") or None,
            "gegund": gegund.group(1) if gegund else None,
            "link": link.group(0).rstrip(").,") if link else None,
            "automatisch": "Automatisch" in notities or "matchscore" in notities,
        })
    json.dump({"bron": "Scholen & Aanbestedingen (TenderNed-gunningen en eigen notities), momentopname 23-11-2026. Alleen meubilair.",
               "scholen": lijst}, open(uit, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    from collections import Counter
    print(len(lijst), Counter(x["status"] for x in lijst))


if __name__ == "__main__":
    main(*sys.argv[1:5])
