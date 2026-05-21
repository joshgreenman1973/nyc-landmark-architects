#!/usr/bin/env python3
"""
Download and clean the NYC Landmarks Preservation Commission (LPC)
Individual Landmark and Historic District Building Database
(NYC Open Data id: gpmc-yuvp) into a compact JS file for the map.

Source: https://data.cityofnewyork.us/Housing-Development/Individual-Landmark-and-Historic-District-Building/gpmc-yuvp
No API key required. Free, public data.
"""
import json
import re
import urllib.request
from collections import Counter

SRC = "https://data.cityofnewyork.us/resource/gpmc-yuvp.geojson?$limit=60000"
RAW = "raw_data.geojson"
OUT = "data.js"

BORO = {"MN": "Manhattan", "BX": "Bronx", "BK": "Brooklyn",
        "QN": "Queens", "SI": "Staten Island"}


def download():
    print("Downloading from NYC Open Data ...")
    urllib.request.urlretrieve(SRC, RAW)
    print("Saved", RAW)


UNKNOWN = {"not determined", "undetermined", "unknown", "not applicable",
           "none", "n/a", "not available", "tbd"}


def clean(v):
    """LPC uses '0' as an empty placeholder; normalize whitespace."""
    if v is None:
        return ""
    s = str(v).strip()
    if s in ("0", "", "N/A", "n/a", "Not Available", "Not available"):
        return ""
    s = re.sub(r"\s+", " ", s)
    return s


def clean_arch(v):
    """Like clean(), but treat 'Not determined' etc. as empty so the
    architect index isn't polluted with non-attributions."""
    s = clean(v)
    return "" if s.lower() in UNKNOWN else s


def canon_arch(s):
    """Collapse spelling/qualifier variants to a canonical firm/person name
    so 'McKim, Mead & White [Stanford White]', '... (attributed)' and
    '... (architect), Joe Smith (builder)' all group as one.

    Heuristics (documented in METHODOLOGY.md):
      - '(or)' uncertainty -> keep the first candidate
      - an explicit '(architect)' tag -> drop everything after it (the builder)
      - remove remaining [..] and (..) qualifiers
      - keep the lead entity before ' / ' or ';' separators
      - unify ' and ' -> ' & ', collapse whitespace, trim stray punctuation
    No fuzzy matching is applied; this is deterministic string surgery.
    """
    if not s:
        return ""
    # (or) -> first candidate
    s = re.split(r"\s*\(or\)\s*", s, flags=re.I)[0]
    # explicit architect role: keep text before it (drops trailing builder)
    m = re.search(r"\(arch(?:itect)?\)", s, flags=re.I)
    if m:
        s = s[:m.start()]
    # drop bracketed / parenthetical qualifiers
    s = re.sub(r"\[[^\]]*\]", "", s)
    s = re.sub(r"\([^)]*\)", "", s)
    # lead entity before slash / semicolon
    s = re.split(r"\s*/\s*|\s*;\s*", s)[0]
    # normalize connectors + whitespace
    s = re.sub(r"\s+and\s+", " & ", s, flags=re.I)
    s = re.sub(r"\s+", " ", s).strip(" ,;-")
    return s


def ring_centroid(ring):
    """Polygon centroid (shoelace). ring = list of [lon,lat]."""
    a = cx = cy = 0.0
    n = len(ring)
    for i in range(n - 1):
        x0, y0 = ring[i][0], ring[i][1]
        x1, y1 = ring[i + 1][0], ring[i + 1][1]
        cross = x0 * y1 - x1 * y0
        a += cross
        cx += (x0 + x1) * cross
        cy += (y0 + y1) * cross
    if a == 0:
        # degenerate: average the vertices
        xs = [p[0] for p in ring]
        ys = [p[1] for p in ring]
        return sum(xs) / len(xs), sum(ys) / len(ys)
    a *= 0.5
    return cx / (6 * a), cy / (6 * a)


def centroid(geom):
    if not geom:
        return None
    t = geom.get("type")
    coords = geom.get("coordinates")
    try:
        if t == "Polygon":
            return ring_centroid(coords[0])
        if t == "MultiPolygon":
            # use the largest ring by vertex count
            best = max((p[0] for p in coords), key=len)
            return ring_centroid(best)
    except Exception:
        return None
    return None


def year_of(p):
    for k in ("date_low", "date_high"):
        m = re.search(r"(1[6-9]\d{2}|20\d{2})", str(p.get(k, "")))
        if m:
            return int(m.group(1))
    m = re.search(r"(1[6-9]\d{2}|20\d{2})", str(p.get("date_combo", "")))
    return int(m.group(1)) if m else None


def build():
    gj = json.load(open(RAW))
    feats = gj.get("features", [])
    print(len(feats), "raw features")
    out = []
    skipped = 0
    for f in feats:
        p = f.get("properties", {})
        c = centroid(f.get("geometry"))
        if not c:
            skipped += 1
            continue
        lon, lat = c
        arch = clean_arch(p.get("arch_build"))
        arc = canon_arch(arch)
        alt = [clean_arch(p.get("alt_arch_1")), clean_arch(p.get("alt_arch_2"))]
        alt = [a for a in alt if a]
        full = {
            "id": clean(p.get("bin")) or clean(p.get("bbl")),
            "lat": round(lat, 5),
            "lon": round(lon, 5),
            "ad": clean(p.get("des_addres")),
            "ar": arch,
            # canonical name only stored when it differs from the raw string
            "arc": arc if arc and arc != arch else "",
            "aa": alt,
            "ow": clean(p.get("own_devel")),
            "st": clean(p.get("style_prim")),
            "st2": clean(p.get("style_sec")),
            "mt": clean(p.get("mat_prim")),
            "us": clean(p.get("use_orig")),
            "bt": clean(p.get("build_type")),
            "dt": clean(p.get("date_combo")),
            "yr": year_of(p),
            "hd": clean(p.get("hist_dist")),
            "lm": clean(p.get("lm_new")) or clean(p.get("lm_orig")),
            "nm": clean(p.get("build_nme")),
            "bo": BORO.get(clean(p.get("borough")), clean(p.get("borough"))),
            "bbl": clean(p.get("bbl")),
        }
        # drop empty values to shrink the payload
        rec = {k: v for k, v in full.items() if v not in ("", [], None)}
        out.append(rec)
    print("kept", len(out), "skipped (no geometry)", skipped)

    # summary stats (group by canonical name)
    with_arch = [r for r in out if r.get("ar")]
    arch_counts = Counter(r.get("arc") or r["ar"] for r in with_arch)
    styles = Counter(r["st"] for r in out if r.get("st"))
    yrs = [r["yr"] for r in out if r.get("yr")]
    stats = {
        "total": len(out),
        "withArch": len(with_arch),
        "distinctArch": len(arch_counts),
        "topArch": arch_counts.most_common(40),
        "topStyles": styles.most_common(15),
        "yrMin": min(yrs) if yrs else None,
        "yrMax": max(yrs) if yrs else None,
        "boroughs": Counter(r.get("bo", "") for r in out).most_common(),
    }

    with open(OUT, "w") as fh:
        fh.write("window.LPC_STATS = ")
        json.dump(stats, fh, ensure_ascii=False)
        fh.write(";\n")
        fh.write("window.LPC_BUILDINGS = ")
        json.dump(out, fh, ensure_ascii=False, separators=(",", ":"))
        fh.write(";\n")
    import os
    print("Wrote %s (%.1f MB)" % (OUT, os.path.getsize(OUT) / 1e6))
    print("Distinct architects/builders:", stats["distinctArch"])
    print("Buildings with an architect/builder:", stats["withArch"])
    print("Top 8:", arch_counts.most_common(8))


if __name__ == "__main__":
    import sys
    if "--skip-download" not in sys.argv:
        download()
    build()
