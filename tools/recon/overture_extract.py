#!/usr/bin/env python3
"""
Overture Maps Places extractor for MEDYSPACE Reach.

Pulls a bounded area (default: Nairobi metro) from Overture's free Places
theme into a compact JSONL.GZ slice plus a metadata sidecar. The heavy Parquet
scan is cached locally, so subsequent runs with different category filters or
scoring thresholds take seconds instead of minutes.

Requires: duckdb (pip install duckdb). No API key, no account.

Usage:
  python tools/recon/overture_extract.py
  python tools/recon/overture_extract.py --name nairobi --out-dir tools/recon/out
  python tools/recon/overture_extract.py --all                 # every category
  python tools/recon/overture_extract.py --refresh-cache       # force re-scan
  python tools/recon/overture_extract.py --category-regex "salon|spa|beauty"

Environment:
  OVERTURE_RELEASE   override release pin (default: resolved from STAC latest)
"""
from __future__ import annotations

import argparse
import gzip
import json
import os
import re
import sys
import time
import urllib.request
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path

STAC_URL = "https://stac.overturemaps.org/catalog.json"
FALLBACK_RELEASE = "2026-11-18.0"
DEFAULT_BBOX = "36.65,-1.45,37.05,-1.15"  # lon_min, lat_min, lon_max, lat_max (Nairobi metro)
DEFAULT_CATEGORY_REGEX = (
    r"beauty|salon|spa|hair|nail|barber|dentist|dental|orthodont|pharmac|chemist|drug_store|"
    r"hardware|home_and_garden|home_improvement|do_it_yourself|building_material|restaurant|cafe|coffee|food_and_beverage|bakery|fast_food|"
    r"professional|financial|corporate_or_business|attorney|law|legal|b2b_|real_estate|building_or_construction|architecture|"
    r"manufactur|hospital|health_care|medical|clinic|diagnostic|behavioral|vision|place_of_learning|college|university|school|education|"
    r"hotel|lodging|resort|travel_service|event_or_party|automotive|auto_dealer|vehicle_parts|design_service|media_service|printing_service|"
    r"technical_service|supplier|distributor|transportation_and_storage|industrial"
)
ATTRIBUTION = (
    "Overture Maps Foundation, overturemaps.org. Places data is free to use under "
    "open licences that vary by source: CDLA-Permissive-2.0, Apache-2.0, CC0-1.0, "
    "ODbL-1.0. See https://docs.overturemaps.org/attribution"
)
RELEASE_RE = re.compile(r"^[0-9A-Za-z][0-9A-Za-z._-]*$")
CACHE_COLUMNS = {
    "id", "name", "basic_category", "taxonomy_primary", "address", "locality",
    "region", "postcode", "country", "lon", "lat", "phones", "websites",
    "emails", "socials", "operating_status", "confidence",
    "geo_precision", "legacy_lon", "legacy_lat",
}

GROUP_RULES: list[tuple[str, tuple[str, ...]]] = [
    ("dental", ("dentist", "dental", "orthodont")),
    ("pharmacy", ("pharmac", "chemist", "drug_store")),
    ("salon", ("beauty", "salon", "spa", "hair", "nail", "barber", "personal_care", "wellness")),
    ("restaurant", ("restaurant", "cafe", "coffee", "fast_food", "food_and_beverage", "bakery", "food_court")),
    ("hardware", ("hardware", "home_and_garden", "home_improvement", "do_it_yourself", "building_material")),
    ("healthcare", ("hospital", "health_care", "medical", "clinic", "diagnostic", "behavioral_health", "vision_or_eye", "specialized_health", "specialized_medical")),
    ("education", ("place_of_learning", "college", "university", "school", "education", "preschool")),
    ("property", ("real_estate", "building_or_construction", "architecture", "construction", "civil_engineering")),
    ("industrial", ("manufactur", "b2b_transportation", "b2b_industrial", "b2b_energy", "supplier_or_distributor", "storage", "logistics", "warehouse")),
    ("hospitality", ("hotel", "lodging", "resort", "travel_service", "event_or_party", "guest_house")),
    ("automotive", ("automotive_service", "auto_dealer", "vehicle_parts", "car_dealer", "car_repair")),
    ("creative", ("design_service", "media_service", "printing_service", "technical_service")),
    ("professional", ("professional_service", "financial_service", "corporate_or_business", "attorney", "law_firm", "legal_service", "b2b_service", "b2b_office", "accounting", "consulting")),
]


def utc_now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def resolve_release(requested: str) -> str:
    override = requested.strip()
    if override == "latest":
        override = (os.environ.get("OVERTURE_RELEASE") or "").strip()
    if override and override != "latest":
        if not RELEASE_RE.match(override):
            raise SystemExit(f"invalid release: {override!r}")
        return override
    try:
        with urllib.request.urlopen(STAC_URL, timeout=15) as res:
            catalog = json.loads(res.read().decode("utf-8"))
        latest = str(catalog.get("latest") or "").strip()
        if latest and RELEASE_RE.match(latest):
            return latest
    except Exception as exc:  # offline / TLS hiccup -> pinned fallback
        print(f"warning: could not resolve latest release ({exc}); using {FALLBACK_RELEASE}", file=sys.stderr)
    return FALLBACK_RELEASE


def parse_bbox(value: str) -> tuple[float, float, float, float]:
    parts = [p.strip() for p in value.split(",")]
    if len(parts) != 4:
        raise SystemExit("--bbox expects lon_min,lat_min,lon_max,lat_max")
    lon_min, lat_min, lon_max, lat_max = (float(p) for p in parts)
    if lon_min >= lon_max or lat_min >= lat_max:
        raise SystemExit("--bbox min values must be less than max values")
    return lon_min, lat_min, lon_max, lat_max


def category_group(basic: str | None, taxonomy: str | None) -> str | None:
    haystack = f"{basic or ''} {taxonomy or ''}".lower()
    if not haystack.strip():
        return None
    for group, needles in GROUP_RULES:
        if any(needle in haystack for needle in needles):
            return group
    return "other"


def json_default(value: object) -> str:
    return str(value)


def clean_list(values: object) -> list[str]:
    if not values:
        return []
    return [str(v) for v in values if v is not None and str(v).strip()]


def cache_has_expected_columns(con: object, cache_path: Path) -> bool:
    try:
        rows = con.execute(f"DESCRIBE SELECT * FROM read_parquet('{cache_path.as_posix()}')").fetchall()
    except Exception:
        return False
    return {row[0] for row in rows} >= CACHE_COLUMNS


def scan_to_cache(con: object, release: str, cache_path: Path, bboxes: list[tuple[float, float, float, float]]) -> None:
    src = f"s3://overturemaps-us-west-2/release/{release}/theme=places/type=place/*.parquet"
    started = time.time()
    label = "; ".join(f"{a},{b},{c},{d}" for a, b, c, d in bboxes[:3]) + (" ..." if len(bboxes) > 3 else "")
    print(f"scanning {release} for {len(bboxes)} area(s) [{label}] ... (first run takes a minute or two)")
    con.execute("INSTALL httpfs; LOAD httpfs;")
    con.execute("SET s3_region='us-west-2';")
    where = " OR ".join(
        f"(bbox.xmin BETWEEN {a} AND {c} AND bbox.ymin BETWEEN {b} AND {d})"
        for a, b, c, d in bboxes
    )
    con.execute(
        f"""
        CREATE OR REPLACE TEMP TABLE staging AS
        SELECT
          id,
          names.primary AS name,
          basic_category,
          taxonomy.primary AS taxonomy_primary,
          addresses[1].freeform AS address,
          addresses[1].locality AS locality,
          addresses[1].region AS region,
          addresses[1].postcode AS postcode,
          addresses[1].country AS country,
          (bbox.xmin + bbox.xmax) / 2.0 AS lon,
          (bbox.ymin + bbox.ymax) / 2.0 AS lat,
          'bbox_centre' AS geo_precision,
          bbox.xmin AS legacy_lon,
          bbox.ymin AS legacy_lat,
          phones,
          websites,
          emails,
          socials,
          operating_status,
          confidence
        FROM read_parquet('{src}')
        WHERE {where}
        """
    )
    con.execute(f"COPY staging TO '{cache_path.as_posix()}' (FORMAT PARQUET)")
    print(f"cache written: {cache_path.name} ({time.time() - started:.1f}s)")


def main() -> int:
    parser = argparse.ArgumentParser(description="Extract an Overture Places slice for MEDYSPACE Reach.")
    parser.add_argument("--name", default="nairobi", help="area label used in output filenames (default: nairobi)")
    parser.add_argument("--bbox", default=DEFAULT_BBOX, help="lon_min,lat_min,lon_max,lat_max (WGS84)")
    parser.add_argument("--release", default="latest", help="Overture release e.g. 2026-11-18.0 or latest")
    parser.add_argument("--out-dir", default=str(Path(__file__).resolve().parent / "out"), help="output directory")
    parser.add_argument("--category-regex", default=DEFAULT_CATEGORY_REGEX, help="case-insensitive category filter")
    parser.add_argument("--all", action="store_true", help="export every place in the bbox (ignore category filter)")
    parser.add_argument("--refresh-cache", action="store_true", help="re-scan Overture cloud storage even if cache exists")
    parser.add_argument("--areas-file", default=None, help="JSON file with [{name,bbox:[lon_min,lat_min,lon_max,lat_max]}] for multi-city coverage")
    args = parser.parse_args()

    try:
        import duckdb
    except ImportError:
        print("duckdb is required: python -m pip install duckdb", file=sys.stderr)
        return 1

    area = re.sub(r"[^a-z0-9_-]", "-", args.name.lower()) or "area"
    areas: list[dict] = []
    if args.areas_file:
        raw_areas = json.loads(Path(args.areas_file).expanduser().read_text(encoding="utf-8"))
        entries = raw_areas.get("areas", raw_areas) if isinstance(raw_areas, dict) else raw_areas
        for idx, item in enumerate(entries or []):
            if not isinstance(item, dict) or not isinstance(item.get("bbox"), list) or len(item["bbox"]) != 4:
                raise SystemExit(f"invalid areas-file entry #{idx + 1}")
            coords = tuple(float(v) for v in item["bbox"])
            if coords[0] >= coords[2] or coords[1] >= coords[3]:
                raise SystemExit(f"invalid bbox in areas-file entry #{idx + 1}")
            areas.append({"name": str(item.get("name") or f"area-{idx + 1}"), "bbox": coords})
        bboxes = [a["bbox"] for a in areas]
    else:
        bboxes = [parse_bbox(args.bbox)]
        areas = [{"name": area, "bbox": bboxes[0]}]
    lon_min = min(b[0] for b in bboxes)
    lat_min = min(b[1] for b in bboxes)
    lon_max = max(b[2] for b in bboxes)
    lat_max = max(b[3] for b in bboxes)
    release = resolve_release(args.release or "latest")
    out_dir = Path(args.out_dir).expanduser().resolve()
    cache_dir = out_dir / "cache"
    cache_dir.mkdir(parents=True, exist_ok=True)
    cache_path = cache_dir / f"places-{area}-{release}.parquet"
    data_name = f"overture-{area}-{release}.jsonl.gz"
    meta_name = f"overture-{area}-{release}.meta.json"
    data_path = out_dir / data_name
    meta_path = out_dir / meta_name

    con = duckdb.connect()
    source_label = "cache"
    if args.refresh_cache or not cache_path.exists() or not cache_has_expected_columns(con, cache_path):
        source_label = "overture-s3"
        scan_to_cache(con, release, cache_path, bboxes)
    else:
        print(f"using cached parquet: {cache_path.name}")

    con.execute(f"CREATE OR REPLACE VIEW places AS SELECT * FROM read_parquet('{cache_path.as_posix()}')")
    total_in_bbox = int(con.execute("SELECT count(*) FROM places").fetchone()[0])
    category_rows = con.execute(
        "SELECT coalesce(basic_category, '(none)'), count(*) FROM places GROUP BY 1 ORDER BY 2 DESC LIMIT 50"
    ).fetchall()

    columns = (
        "id, name, basic_category, taxonomy_primary, address, locality, region, postcode, country, "
        "lon, lat, geo_precision, legacy_lon, legacy_lat, phones, websites, emails, socials, operating_status, confidence"
    )
    if args.all:
        cursor = con.execute(f"SELECT {columns} FROM places WHERE coalesce(name, '') <> '' ORDER BY confidence DESC NULLS LAST, basic_category, name")
    else:
        cursor = con.execute(
            f"SELECT {columns} FROM places "
            "WHERE coalesce(name, '') <> '' "
            "AND regexp_matches(lower(coalesce(basic_category, '') || ' ' || coalesce(taxonomy_primary, '')), ?) "
            "ORDER BY confidence DESC NULLS LAST, basic_category, name",
            [args.category_regex],
        )

    group_counts: Counter[str] = Counter()
    written = 0
    generated_at = utc_now()

    with gzip.open(data_path, "wt", encoding="utf-8", newline="\n") as fh:
        while True:
            batch = cursor.fetchmany(25_000)
            if not batch:
                break
            for row in batch:
                (
                    place_id, name, basic_category, taxonomy_primary, address, locality, region, postcode, country,
                    lon, lat, geo_precision, legacy_lon, legacy_lat, phones_raw, websites_raw, emails_raw, socials_raw, operating_status, confidence,
                ) = row
                group = category_group(basic_category, taxonomy_primary)
                phones = clean_list(phones_raw)
                websites = clean_list(websites_raw)
                emails = clean_list(emails_raw)
                socials = clean_list(socials_raw)
                record = {
                    "id": place_id,
                    "name": name,
                    "basicCategory": basic_category,
                    "taxonomyPrimary": taxonomy_primary,
                    "categoryGroup": group,
                    "address": address,
                    "locality": locality,
                    "region": region,
                    "postcode": postcode,
                    "country": country,
                    "geo": {"lon": lon, "lat": lat, "precision": geo_precision} if lon is not None and lat is not None else None,
                    "geoPrecision": geo_precision,
                    "legacyGeo": {"lon": legacy_lon, "lat": legacy_lat} if legacy_lon is not None and legacy_lat is not None else None,
                    "phone": phones[0] if phones else None,
                    "website": websites[0] if websites else None,
                    "email": emails[0] if emails else None,
                    "social": socials[0] if socials else None,
                    "phones": phones,
                    "websites": websites,
                    "emails": emails,
                    "socials": socials,
                    "operatingStatus": operating_status,
                    "confidence": confidence,
                    "source": {"dataset": "overture", "release": release},
                }
                fh.write(json.dumps(record, ensure_ascii=False, separators=(",", ":"), default=json_default) + "\n")
                written += 1
                group_counts[group or "unknown"] += 1

    meta = {
        "generatedAt": generated_at,
        "area": {"label": area, "bbox": {"lonMin": lon_min, "latMin": lat_min, "lonMax": lon_max, "latMax": lat_max}, "areas": [{"name": a["name"], "bbox": {"lonMin": a["bbox"][0], "latMin": a["bbox"][1], "lonMax": a["bbox"][2], "latMax": a["bbox"][3]}} for a in areas]},
        "release": release,
        "source": {
            "dataset": "overture",
            "theme": "places",
            "type": "place",
            "mode": source_label,
            "license": ATTRIBUTION,
        },
        "filter": {"all": bool(args.all), "categoryRegex": None if args.all else args.category_regex},
        "counts": {
            "totalPlacesInBbox": total_in_bbox,
            "exported": written,
            "byCategoryGroup": dict(group_counts),
        },
        "categoryCountsInBbox": [{"category": cat, "count": int(count)} for cat, count in category_rows],
        "output": {"data": data_name, "cache": f"cache/{cache_path.name}"},
    }
    meta_path.write_text(json.dumps(meta, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    print(f"exported {written} of {total_in_bbox} places -> {data_path}")
    print(f"metadata -> {meta_path}")
    for group, count in sorted(group_counts.items(), key=lambda item: (-item[1], item[0])):
        print(f"  {group}: {count}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
