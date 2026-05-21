#!/usr/bin/env python3
"""
Build extras.js:
  window.ARCH_LINKS   { canonical architect name -> verified en.wikipedia URL }
  window.WD_BUILDINGS [ notable NYC buildings with an architect, from Wikidata ]

Sources (both open, free, no key):
  - Wikidata Query Service (SPARQL) for verified architect article links
  - wd_source.json : NYC buildings with architect (P84) + coords (pre-fetched)

Run AFTER prep_data.py (reads canonical architect names out of data.js).
"""
import json
import re
import time
import urllib.parse
import urllib.request
from collections import Counter, defaultdict

WDQS = "https://query.wikidata.org/sparql"
UA = "landmark-architects-map/1.0 (josh.greenman@gmail.com)"


def load_canon_architects():
    txt = open("data.js", encoding="utf-8").read()
    B = json.loads(re.search(r"window.LPC_BUILDINGS = (.*?);\n", txt).group(1))
    c = Counter((b.get("arc") or b.get("ar")) for b in B if b.get("ar"))
    return c


def sparql(query, retries=4):
    """POST the query (avoids URL-length limits). Honors WDQS rate limiting."""
    data = urllib.parse.urlencode({"query": query, "format": "json"}).encode()
    for attempt in range(retries):
        req = urllib.request.Request(WDQS, data=data, headers={
            "User-Agent": UA, "Accept": "application/sparql-results+json",
            "Content-Type": "application/x-www-form-urlencoded",
        })
        try:
            with urllib.request.urlopen(req, timeout=120) as r:
                return json.load(r)["results"]["bindings"]
        except urllib.error.HTTPError as e:
            if e.code == 429:
                wait = 65
                print("    429 rate-limited; waiting %ds (attempt %d)" % (wait, attempt + 1))
                time.sleep(wait); continue
            raise
    raise RuntimeError("exhausted retries")


def fetch_links(names):
    """Match exact architect names to en.wikipedia articles, restricted to
    entities that are architects or are credited as a building's architect
    (P84) somewhere -- avoids matching same-named places."""
    links = {}
    BATCH = 150
    uniq = list(names)
    for i in range(0, len(uniq), BATCH):
        chunk = uniq[i:i + BATCH]
        values = " ".join('"%s"@en' % n.replace("\\", "\\\\").replace('"', '\\"') for n in chunk)
        q = """
SELECT ?name ?article WHERE {
  VALUES ?name { %s }
  ?a rdfs:label ?name .
  { ?a wdt:P106 wd:Q42973 } UNION { ?a wdt:P101 wd:Q42973 } UNION { ?x wdt:P84 ?a } .
  ?article schema:about ?a ; schema:isPartOf <https://en.wikipedia.org/> .
}
""" % values
        try:
            rows = sparql(q)
        except Exception as e:
            print("  batch %d failed: %s" % (i, e)); time.sleep(2); continue
        for r in rows:
            nm = r["name"]["value"]
            if nm not in links:  # first article wins
                links[nm] = r["article"]["value"]
        print("  matched %d / %d names processed" % (len(links), min(i + BATCH, len(uniq))))
        time.sleep(2)
    return links


def process_wd_buildings():
    """Dedupe wd_source.json to one record per building, keeping a primary
    architect (prefer one with an article) and collecting all architects."""
    raw = json.load(open("wd_source.json"))["results"]["bindings"]
    by_item = defaultdict(lambda: {"arch": [], "archArt": {}})
    for r in raw:
        it = r["item"]["value"]
        d = by_item[it]
        d["label"] = r["itemLabel"]["value"]
        d["lat"] = round(float(r["lat"]["value"]), 5)
        d["lon"] = round(float(r["lon"]["value"]), 5)
        if "article" in r:
            d["article"] = r["article"]["value"]
        if "inception" in r:
            m = re.search(r"(\d{3,4})", r["inception"]["value"])
            if m:
                d["yr"] = int(m.group(1))
        if "styleLabel" in r:
            d["style"] = r["styleLabel"]["value"]
        a = r["architectLabel"]["value"]
        if a not in d["arch"]:
            d["arch"].append(a)
        if "archArticle" in r:
            d["archArt"][a] = r["archArticle"]["value"]
    out = []
    for it, d in by_item.items():
        if "lat" not in d:
            continue
        # primary architect: prefer one with an article
        primary = next((a for a in d["arch"] if a in d["archArt"]), d["arch"][0] if d["arch"] else "")
        rec = {
            "lat": d["lat"], "lon": d["lon"],
            "nm": d.get("label", ""),
            "ar": "; ".join(d["arch"]),
            "arp": primary,
            "wp": d.get("article", ""),
            "awp": d["archArt"].get(primary, ""),
        }
        if d.get("yr"):
            rec["yr"] = d["yr"]
        if d.get("style"):
            rec["st"] = d["style"]
        out.append(rec)
    return out, by_item


def main():
    counts = load_canon_architects()
    print("Distinct canonical architects:", len(counts))
    # query the most-attributed names first (these get clicked); cap to keep it quick
    ranked = [n for n, _ in counts.most_common(1200) if n]
    print("Looking up Wikipedia links for top", len(ranked), "architects ...")
    links = fetch_links(ranked)

    # fold in architect articles already known from the NYC-buildings query
    wd_buildings, by_item = process_wd_buildings()
    extra = 0
    for d in by_item.values():
        for a, art in d["archArt"].items():
            if a not in links:
                links[a] = art; extra += 1
    print("Added %d architect links from the Wikidata buildings set" % extra)

    print("TOTAL verified architect links:", len(links))
    coverage = sum(c for n, c in counts.items() if n in links)
    total_attr = sum(counts.values())
    print("Buildings whose architect now has a verified link: %d / %d (%.0f%%)" %
          (coverage, total_attr, 100 * coverage / total_attr))
    print("Wikidata beyond-landmarks buildings:", len(wd_buildings))

    with open("extras.js", "w", encoding="utf-8") as fh:
        fh.write("window.ARCH_LINKS = ")
        json.dump(links, fh, ensure_ascii=False, separators=(",", ":"))
        fh.write(";\n")
        fh.write("window.WD_BUILDINGS = ")
        json.dump(wd_buildings, fh, ensure_ascii=False, separators=(",", ":"))
        fh.write(";\n")
    import os
    print("Wrote extras.js (%.2f MB)" % (os.path.getsize("extras.js") / 1e6))


if __name__ == "__main__":
    main()
