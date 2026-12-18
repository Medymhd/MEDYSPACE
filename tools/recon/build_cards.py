#!/usr/bin/env python3
"""
Build base Recon Cards from an Overture Places extract.

Input is the compact JSONL.GZ slice written by overture_extract.py. Output is
one schema-valid Recon Card per place (recon-card.schema.json v1.0) with:

  - normalized identity, fingerprints, contacts and social handles
  - provenance for every imported field
  - explainable provisional scores labelled as listing-level only
  - evidence entries a grounded message may cite, each with source + observedAt

Nothing here measures a live website, DNS, archive history or social reach.
Those belong to the recon worker, which fills recon/scores and lowers (or
raises) confidence once a measurement exists.

Usage:
  python tools/recon/build_cards.py --validate
  python tools/recon/build_cards.py --input tools/recon/out/overture-nairobi-2026-11-18.0.jsonl.gz
"""
from __future__ import annotations

import argparse
import gzip
import hashlib
import json
import re
import sys
from collections import Counter
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlparse

HERE = Path(__file__).resolve().parent
OVERTURE_SOURCE_URL = "https://overturemaps.org"
LISTING_TTL_DAYS = 90
SCHEMA_PATH = HERE / "recon-card.schema.json"

CATEGORY_FIT = {
    "salon": 70,
    "dental": 80,
    "hardware": 75,
    "pharmacy": 65,
    "restaurant": 60,
    "professional": 88,
    "property": 84,
    "healthcare": 86,
    "education": 84,
    "industrial": 84,
    "hospitality": 80,
    "automotive": 80,
    "creative": 78,
    "other": 35,
}
PARKED_OPERATING_STATUS = {"permanently_closed", "temporarily_closed", "closed"}

# Neighbourhood / estate gazetteer (countrywide, starting with Nairobi metro).
NEIGHBORHOOD_AREAS = [
    # Nairobi & metro
    "Nairobi CBD", "Upper Hill", "Spring Valley", "Nairobi West", "Industrial Area",
    "Ngong Road", "Thika Road", "Mombasa Road", "Waiyaki Way", "South B", "South C",
    "Westlands", "Kilimani", "Kileleshwa", "Lavington", "Eastleigh", "Parklands",
    "Riverside", "Hurlingham", "Kawangware", "Dagoretti", "Langata", "Lang'ata",
    "Embakasi", "Kasarani", "Ruaka", "Ruiru", "Juja", "Karen", "Runda", "Gigiri",
    "Muthaiga", "Ngara", "Roysambu", "Kahawa", "Githurai", "Zimmerman", "Dandora",
    "Kayole", "Umoja", "Donholm", "Buruburu", "Kitengela", "Athi River", "Syokimau",
    "Mlolongo", "Rongai", "Ngong", "Kibera", "Madaraka", "Woodley", "Loresho",
    "Kitisuru", "Rosslyn", "Nyari", "Highridge", "Pangani", "Chiromo", "Utalii",
    "Ridgeways", "Garden Estate", "Thome", "Utawala", "Imara Daima", "Tassia",
    "Pipeline", "Kariobangi", "Huruma", "Mathare", "Baba Dogo", "Korogocho",
    "Komarock", "Njiru", "Ruai", "Mihango", "Dandora", "Umoja Innercore",
    "Nairobi Central", "Tsavo", "Hillcrest", "Riruta", "Waithaka", "Mutuini",
    "Kabete", "Lower Kabete", "Kinoo", "Uthiru", "Kikuyu", "Ndenderu", "Banana",
    "Tatu City", "Kamiti", "Kiambu Town", "Juja Farm", "Joska", "Kamulu",
    # Mombasa & coast
    "Nyali", "Bamburi", "Shanzu", "Mtwapa", "Kisauni", "Likoni", "Bombolulu",
    "Tudor", "Mvita", "Changamwe", "Jomvu", "Diani", "Ukunda", "Malindi", "Kilifi",
    "Watamu", "Lamu", "Voi", "Taveta", "Wundanyi",
    # Kisumu & western
    "Milimani", "Nyalenda", "Kondele", "Mamboleo", "Kibos", "Manyatta", "Obunga",
    "Riat Hills", "Kakamega Town", "Kisii Town", "Kitale Town", "Eldoret Town",
    "Elgon View", "Kapsoya", "Langas", "Pioneer", "Bungoma Town", "Webuye",
    "Busia Town", "Homa Bay Town", "Migori Town", "Kericho Town", "Bomet Town",
    # Rift & central
    "Nakuru Town", "Section 58", "Kiamunyi", "Lanet", "Naivasha Town", "Gilgil",
    "Narok Town", "Nyeri Town", "Karatina", "Nanyuki", "Meru Town", "Maua",
    "Embu Town", "Machakos Town", "Athi River Town", "Kitui Town", "Mwingi",
    # Nairobi metro estates, suburbs and markets seen in Overture addresses
    "Starehe", "Gikomba", "Western Heights", "Thindigua", "Fedha", "Lucky Summer",
    "Gachie", "Viwandani", "Mountain View", "Pumwani", "Makadara", "Kangemi",
    "Marurui", "Ngando", "Saika", "Muchatha", "Ziwani", "Upper Savanna",
    "Chokaa", "Kariokor", "Mwiki", "Bahati", "Nyamakima", "Kariobangi South",
    "Thogoto", "Gikambura", "Gitaru", "Kihunguro", "Mwihoko", "Membley", "Kimbo",
    "Karura", "Mukuru Kwa Njenga", "Nyayo Estate",
    # Northern & eastern
    "Garissa Town", "Isiolo Town", "Wajir Town", "Mandera Town", "Marsabit Town",
    "Lodwar Town", "Moyale", "Habaswein",
    # Additional coast, western, rift and central estates/towns from address parsing
    "Ganjoni", "Majengo", "Kizingo", "Mikindani", "Kiembeni", "Magongo", "Shimanzi",
    "Buxton", "Tononoka", "Kongowea", "Mwembe Tayari", "Miritini", "Liwatoni",
    "Makupa", "Duruma", "Mji wa Kale", "Migadini", "Kingorani", "Bondeni", "Mtopanga",
    "Mishomoroni", "Kilindini", "Maweni", "Bakarani", "Mtongwe", "Utange", "Mkomani",
    "Junda", "Kisimani", "Mapembeni", "Kwamwanzia", "Leisure Estate", "Shelly Beach",
    "Kanamai", "Majaoni", "Chaani",
    "Nyamasaria", "Obwolo", "Migosi", "Rabuor", "Kajulu", "Mambo Leo", "Chango",
    "Dunga", "USAID Estate", "Tom Mboya Estate", "Kima-Majengo", "Mowlem",
    "Shabab", "Barnabas", "Kiamaina", "Kiratina", "Ngata", "Kaptembwo",
    "Heshima", "Menengai", "Kivumbini", "Flamingo", "Rhoda", "Lake View",
    "Kipkenyo", "Kapseret", "Teleview", "Kimumu", "Chepkoilel", "Kesses", "Sergoit",
    "Maili Nne", "Oloo", "Annex", "West Indies", "Kipkaren", "Eldoville",
    "Township", "Ngoingwa", "Makongeni", "Jomoko", "Witeithie", "Gatuanyaga", "Sabka",
    "Landless", "Kamenu", "Mangu", "Gachororo", "Gatitu", "Ngoliba",
]
# Cities, towns and counties usable as a city-level area fallback.
CITY_AREAS = [
    "Nairobi", "Mombasa", "Kisumu", "Nakuru", "Eldoret", "Thika", "Nyeri", "Machakos",
    "Meru", "Kisii", "Kakamega", "Kitale", "Garissa", "Naivasha", "Kericho", "Embu",
    "Kitui", "Voi", "Lamu", "Bungoma", "Kiambu", "Kajiado", "Machakos", "Narok",
    "Nanyuki", "Nyahururu", "Ol Kalou", "Murang'a", "Kerugoya", "Homa Bay", "Migori",
    "Busia", "Siaya", "Bondo", "Webuye", "Bungoma", "Busia", "Kapsabet", "Iten",
    "Kabarnet", "Eldama Ravine", "Molo", "Mau Narok", "Gilgil", "Naivasha",
    "Kitengela", "Ruiru", "Juja", "Athi River", "Syokimau", "Mlolongo", "Rongai",
    "Ngong", "Kiambu", "Kikuyu", "Limuru", "Thika", "Karatina", "Nanyuki", "Isiolo",
    "Marsabit", "Moyale", "Wajir", "Mandera", "Garissa", "Dadaab", "Habaswein",
    "Lodwar", "Kakuma", "Lokichogio", "Kitui", "Mwingi", "Wote", "Makindu", "Kibwezi",
    "Mtito Andei", "Voi", "Taveta", "Wundanyi", "Malindi", "Kilifi", "Watamu",
    "Mtwapa", "Diani", "Ukunda", "Lamu", "Hola", "Garsen",
    # Additional towns seen in Overture localities/addresses
    "Kiserian", "Kamakis", "Kenol", "Kabati", "Kikambala", "Njoro", "Elburgon",
    "Molo", "Rongai", "Ngong", "Kitengela", "Athi River", "Syokimau", "Mlolongo",
]
AREA_ALIASES: dict[str, tuple[str, str]] = {
    "upperhill": ("Upper Hill", "neighborhood"),
    "westland": ("Westlands", "neighborhood"),
    "kitusuru": ("Kitisuru", "neighborhood"),
    "lavingtone": ("Lavington", "neighborhood"),
    "eastliegh": ("Eastleigh", "neighborhood"),
    "dagoreti north": ("Dagoretti", "neighborhood"),
    "dagoreti": ("Dagoretti", "neighborhood"),
    "bombululu": ("Bombolulu", "neighborhood"),
    "mshomoroni": ("Mishomoroni", "neighborhood"),
    "mamboloe": ("Mamboleo", "neighborhood"),
    "riat": ("Riat Hills", "neighborhood"),
    "thika town": ("Thika Town", "city"),
    "kaptembwa": ("Kaptembwo", "neighborhood"),
    "kariobagi south": ("Kariobangi South", "neighborhood"),
}
KNOWN_AREAS = NEIGHBORHOOD_AREAS + CITY_AREAS
AREA_GAZETTEER: list[tuple[str, str, str]] = sorted(
    [(a.lower(), a, "neighborhood") for a in NEIGHBORHOOD_AREAS]
    + [(a.lower(), a, "city") for a in CITY_AREAS]
    + [(alias, display, precision) for alias, (display, precision) in AREA_ALIASES.items()],
    key=lambda item: (-len(item[0]), item[0]),
)
AREA_NEEDLES = [entry[0] for entry in AREA_GAZETTEER]
AREA_PRIORITY = {"neighborhood": 2, "city": 1, "region": 0, "unknown": -1}
GENERIC_ADDRESS_WORDS = (
    "road", "rd", "street", "st", "avenue", "ave", "lane", "ln", "way", "drive", "close",
    "plaza", "mall", "centre", "center", "tower", "towers", "building", "bldg", "floor",
    "flr", "shop", "suite", "office", "house", "park", "court", "arcade", "complex",
    "p.o", "box", "kenya", "nairobi", "floor", "block",
)

SOCIAL_HOSTS = (
    ("instagram.com", "instagram"),
    ("facebook.com", "facebook"),
    ("fb.com", "facebook"),
    ("tiktok.com", "tiktok"),
    ("youtube.com", "youtube"),
    ("youtu.be", "youtube"),
    ("linkedin.com", "linkedin"),
    ("x.com", "x"),
    ("twitter.com", "x"),
    ("threads.net", "threads"),
    ("threads.com", "threads"),
    ("wa.me", "whatsapp"),
    ("whatsapp.com", "whatsapp"),
    ("g.page", "google"),
    ("google.com", "google"),
    ("goo.gl", "google"),
)
SOCIAL_PLATFORMS = {
    "instagram", "facebook", "tiktok", "youtube", "linkedin", "x", "threads",
    "whatsapp", "google", "other",
}
# Link-in-bio pages and shorteners are not owned websites. They may still
# carry a contact route, so they are kept as "other" profile links.
NON_OWNED_HOSTS = {
    "linktr.ee", "bit.ly", "tinyurl.com", "beacons.ai", "bio.link", "msha.ke",
    "solo.to", "cutt.ly", "rb.gy", "shorturl.at", "wa.me", "api.whatsapp.com",
}
PLACEHOLDER_EMAIL_DOMAINS = {"example.com", "example.org", "example.net"}
FREE_EMAIL_DOMAINS = {
    "gmail.com", "googlemail.com", "yahoo.com", "yahoo.co.uk", "ymail.com",
    "outlook.com", "hotmail.com", "hotmail.co.uk", "live.com", "msn.com",
    "icloud.com", "me.com", "proton.me", "protonmail.com", "aol.com",
    "mail.com", "zoho.com",
}
EMAIL_RE = re.compile(r"^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$")
PHONE_RE = re.compile(r"^\+[1-9][0-9]{6,14}$")
NAME_SPLIT_RE = re.compile(r"[/,;|]|\bor\b", re.IGNORECASE)


def slug(value: object) -> str:
    return re.sub(r"[^a-z0-9]+", "-", str(value or "").lower()).strip("-")


def iso_utc(value: datetime) -> str:
    return value.strftime("%Y-%m-%dT%H:%M:%SZ")


def parse_iso(value: str | None) -> datetime:
    if not value:
        return datetime.now(timezone.utc)
    try:
        return datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return datetime.now(timezone.utc)


def short_hash(*parts: object) -> str:
    raw = "\x1f".join(str(p) for p in parts)
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


def has_scheme(value: str) -> bool:
    return bool(re.match(r"^[a-z][a-z0-9+.-]*://", value, re.IGNORECASE))


def clean_url(raw: object) -> str | None:
    text = str(raw or "").strip().strip("<>\"'")
    if not text:
        return None
    if text.lower().startswith("mailto:"):
        return None
    if not has_scheme(text):
        text = "https://" + text.lstrip("/")
    try:
        parsed = urlparse(text)
    except ValueError:
        return None
    if parsed.scheme.lower() not in ("http", "https"):
        return None
    host = (parsed.hostname or "").lower().strip(".")
    if not host or "." not in host or " " in host:
        return None
    host = host.removeprefix("www.")
    path = parsed.path or ""
    if path == "/":
        path = ""
    rebuilt = f"{parsed.scheme.lower()}://{host}{path}"
    if parsed.query:
        rebuilt += f"?{parsed.query}"
    return rebuilt


def normalize_phone(raw: object) -> str | None:
    text = str(raw or "").strip()
    if not text:
        return None
    text = NAME_SPLIT_RE.split(text, maxsplit=1)[0].strip()
    digits = re.sub(r"\D", "", text)
    if not digits:
        return None
    if text.startswith("+"):
        candidate = "+" + digits
    elif digits.startswith("00"):
        candidate = "+" + digits[2:]
    elif digits.startswith("254"):
        candidate = "+" + digits
    elif digits.startswith("0") and len(digits) == 10:
        candidate = "+254" + digits[1:]
    elif len(digits) == 9 and digits[0] in ("7", "1"):
        candidate = "+254" + digits
    else:
        return None
    return candidate if PHONE_RE.match(candidate) else None


def normalize_email(raw: object) -> str | None:
    text = str(raw or "").strip()
    if text.lower().startswith("mailto:"):
        text = text[7:].strip()
    text = text.lower()
    if not text or not EMAIL_RE.match(text):
        return None
    domain = text.rsplit("@", 1)[1]
    if domain in PLACEHOLDER_EMAIL_DOMAINS:
        return None
    return text


def unique(items: list[str]) -> list[str]:
    seen: set[str] = set()
    out: list[str] = []
    for item in items:
        key = item.lower()
        if key not in seen:
            seen.add(key)
            out.append(item)
    return out


def social_platform(url: str) -> str:
    host = (urlparse(url).hostname or "").lower()
    for suffix, platform in SOCIAL_HOSTS:
        if host == suffix or host.endswith("." + suffix):
            return platform
    return "other"


def social_handle(platform: str, url: str) -> str | None:
    parsed = urlparse(url)
    segments = [unquote(s).strip() for s in parsed.path.split("/") if s.strip()]
    query = parse_qs(parsed.query)
    if platform == "instagram":
        if segments and segments[0] not in ("p", "reel", "reels", "explore", "stories"):
            return segments[0].lstrip("@") or None
    elif platform == "facebook":
        if segments and segments[0] not in ("profile.php", "pages", "groups", "events", "watch"):
            return segments[0].lstrip("@") or None
        if "id" in query and query["id"]:
            return query["id"][0]
    elif platform == "tiktok":
        if segments and segments[0] != "video":
            return segments[0].lstrip("@") or None
    elif platform == "youtube":
        if segments:
            first = segments[0]
            if first.startswith("@"):
                return first.lstrip("@") or None
            if first in ("channel", "c", "user") and len(segments) > 1:
                return segments[1]
            return first
    elif platform == "linkedin":
        if len(segments) > 1 and segments[0] in ("company", "in", "school"):
            return segments[1]
        if segments:
            return segments[0]
    elif platform == "x":
        if segments and segments[0] not in ("i", "intent", "home", "search"):
            return segments[0].lstrip("@") or None
    elif platform == "threads":
        if segments and segments[0] != "t":
            return segments[0].lstrip("@") or None
    elif platform == "whatsapp":
        if segments:
            return segments[0].lstrip("+") or None
        phone = query.get("phone", [None])[0]
        if phone:
            return phone.lstrip("+") or None
    elif platform == "google":
        if segments:
            return segments[0]
    return None


def make_social(raw: object, observed_at: str) -> dict | None:
    url = clean_url(raw)
    if not url:
        return None
    platform = social_platform(url)
    if platform not in SOCIAL_PLATFORMS:
        platform = "other"
    return {
        "platform": platform,
        "url": url,
        "handle": social_handle(platform, url),
        "followers": None,
        "observedAt": observed_at if platform != "other" else None,
    }


def _clean_area_display(value: str) -> str:
    return " ".join(part.capitalize() if part.islower() else part for part in value.split()).replace("Cbd", "CBD")


def infer_area_detail(address: str | None, locality: str | None) -> tuple[str | None, str]:
    """Infer the most useful area label and its precision from address/locality.

    Neighbourhoods beat city names (e.g. Donholm beats Nairobi). If no gazetteer
    entry matches, fall back to a recognised city/locality (city precision) or
    the region/locality string without pretending to know a estate.
    """
    haystack = f"{address or ''} {locality or ''}".lower()
    matches: list[tuple[int, int, str, str, str]] = []
    for needle, display, precision in AREA_GAZETTEER:
        found = re.search(rf"(?<![a-z0-9]){re.escape(needle)}(?![a-z0-9])", haystack)
        if found:
            matches.append((-AREA_PRIORITY[precision], found.start(), -len(needle), display, precision))
    if matches:
        matches.sort()
        _, _, _, display, precision = matches[0]
        return display, precision
    locality_clean = (locality or "").strip()
    if locality_clean:
        loc_match = next((entry for entry in AREA_GAZETTEER if entry[0] == locality_clean.lower()), None)
        if loc_match:
            return loc_match[1], loc_match[2]
        return _clean_area_display(locality_clean), "city"
    # Last deterministic fallback: a clean comma segment that looks like an area
    # (e.g. estate name) rather than a road/building/postal code.
    for segment in [part.strip() for part in str(address or "").split(",") if part.strip()]:
        low = segment.lower()
        if not re.fullmatch(r"[a-z][a-z' -]{2,34}", low):
            continue
        if any(re.search(rf"(?<![a-z]){re.escape(word)}(?![a-z])", low) for word in GENERIC_ADDRESS_WORDS):
            continue
        if re.search(r"\d", low):
            continue
        return _clean_area_display(segment), "neighborhood"
    return None, "unknown"


def infer_area(address: str | None, locality: str | None) -> str | None:
    return infer_area_detail(address, locality)[0]


def map_operating_status(raw: object) -> str | None:
    if raw is None:
        return None
    text = str(raw).strip().lower().replace(" ", "_")
    if not text:
        return None
    if text in ("open", "opened", "operating"):
        return "open"
    if "permanent" in text or text == "closed":
        return "permanently_closed"
    if "temporar" in text:
        return "temporarily_closed"
    return "unknown"


def value_list(record: dict, array_key: str, single_key: str) -> list[str]:
    values = record.get(array_key)
    if isinstance(values, list):
        return [str(v) for v in values if v is not None and str(v).strip()]
    single = record.get(single_key)
    return [str(single)] if single else []


def score_block(score: int, components: dict[str, int | None], signals: list[str], note: str) -> dict:
    return {
        "score": max(0, min(100, round(score))),
        "components": components,
        "signals": signals,
        "notes": [note],
    }


def build_card(record: dict, meta: dict, generated_at: datetime) -> dict:
    observed_at = iso_utc(generated_at)
    expires_at = iso_utc(generated_at + timedelta(days=LISTING_TTL_DAYS))
    place_id = str(record.get("id") or "")
    name = str(record.get("name") or "").strip()
    if not name:
        raise ValueError("record has no name")

    locality = record.get("locality") or None
    address = record.get("address") or None
    area, area_precision = infer_area_detail(address, locality)
    geo = record.get("geo") if isinstance(record.get("geo"), dict) else None
    if geo is not None and (geo.get("lat") is None or geo.get("lon") is None):
        geo = None
    geo_precision = record.get("geoPrecision") or (geo.get("precision") if geo else None) or "bbox_centre"
    legacy_geo = record.get("legacyGeo") if isinstance(record.get("legacyGeo"), dict) else None
    if legacy_geo is not None and (legacy_geo.get("lat") is None or legacy_geo.get("lon") is None):
        legacy_geo = None

    raw_websites = value_list(record, "websites", "website")
    raw_emails = value_list(record, "emails", "email")
    raw_phones = value_list(record, "phones", "phone")
    raw_socials = value_list(record, "socials", "social")

    websites: list[str] = []
    socials_by_key: dict[str, dict] = {}
    for raw in raw_websites:
        url = clean_url(raw)
        if not url:
            continue
        host = (urlparse(url).hostname or "").lower().removeprefix("www.")
        if social_platform(url) != "other" or host in NON_OWNED_HOSTS:
            # A listing that points "website" at Facebook/Instagram/Linktree is
            # an off-site profile, not an owned site. Do not credit it as one.
            social = make_social(url, observed_at)
            if social:
                socials_by_key[f"{social['platform']}|{social['url'].lower()}"] = social
        else:
            websites.append(url)
    for raw in raw_socials:
        social = make_social(raw, observed_at)
        if social:
            socials_by_key[f"{social['platform']}|{social['url'].lower()}"] = social

    websites = unique(websites)
    socials = list(socials_by_key.values())
    emails = unique([email for email in (normalize_email(e) for e in raw_emails) if email])

    phone_items: list[dict] = []
    seen_phones: set[str] = set()
    normalized_phones: list[str] = []
    for raw in raw_phones:
        e164 = normalize_phone(raw)
        if e164:
            if e164 not in seen_phones:
                seen_phones.add(e164)
                normalized_phones.append(e164)
                phone_items.append({"e164": e164, "raw": raw})
        elif raw.strip():
            phone_items.append({"e164": None, "raw": raw.strip()})

    primary_phone = phone_items[0] if phone_items and phone_items[0]["e164"] else None
    phone_obj = {"e164": primary_phone["e164"], "raw": primary_phone["raw"]} if primary_phone else None

    capabilities = map_operating_status(record.get("operatingStatus"))
    category = record.get("basicCategory") or None
    taxonomy = record.get("taxonomyPrimary") or None
    group = record.get("categoryGroup") if record.get("categoryGroup") in CATEGORY_FIT else "other"
    group = str(group or "other")

    domain_key = None
    if websites:
        domain_key = (urlparse(websites[0]).hostname or "").lower().removeprefix("www.") or None
    phone_key = normalized_phones[0].lstrip("+") if normalized_phones else None
    geo_key = ""
    id_geo = legacy_geo if legacy_geo is not None else geo
    if id_geo is not None:
        geo_key = f"{round(float(id_geo['lat']), 2):.2f},{round(float(id_geo['lon']), 2):.2f}"
    name_geo_key = "|".join(part for part in (slug(name), slug(area or locality or ""), geo_key) if part)
    card_id = "rc_" + short_hash("overture", place_id, name_geo_key, domain_key or "", phone_key or "")[:16]

    identity = {
        "name": name,
        "aliases": [],
        "category": category,
        "taxonomy": taxonomy,
        "categoryGroup": group,
        "area": area,
        "areaPrecision": area_precision,
        "locality": locality,
        "region": record.get("region") or None,
        "country": record.get("country") or None,
        "address": address,
        "geo": {"lat": float(geo["lat"]), "lon": float(geo["lon"]), "precision": geo_precision} if geo is not None else None,
        "phone": phone_obj,
        "website": websites[0] if websites else None,
        "websites": websites,
        "emails": emails,
        "socials": socials,
        "operatingStatus": capabilities,
        "confidence": float(record.get("confidence")) if record.get("confidence") is not None else None,
    }

    contacts: list[dict] = []
    seen_contacts: set[tuple[str, str]] = set()

    def add_contact(kind: str, value: str, verified: str, confidence: float, label: str | None = None, url: str | None = None) -> None:
        key = (kind, value.lower())
        if key in seen_contacts:
            return
        seen_contacts.add(key)
        contacts.append({
            "type": kind,
            "value": value,
            "label": label,
            "source": "overture",
            "sourceUrl": url or OVERTURE_SOURCE_URL,
            "verified": verified,
            "confidence": confidence,
        })

    for email in emails:
        add_contact("email", email, "single_source", 0.45, "Published in Overture listing")
    for item in phone_items:
        if item["e164"]:
            add_contact("phone", item["e164"], "single_source", 0.45, "Published in Overture listing")
        else:
            add_contact("phone", item["raw"], "unverified", 0.2, "Published in Overture listing; could not normalize to E.164")
    for social in socials:
        stype = social["platform"] if social["platform"] in ("instagram", "facebook", "whatsapp") else "other"
        label = f"{social['platform']} profile" + (f" (@{social['handle']})" if social["handle"] else "")
        add_contact(stype, social["url"], "single_source", 0.4, label)

    # ---- listing-level evidence (not live measurements) ----
    evidence: list[dict] = []
    domain = (meta.get("area") or {}).get("label") or "area"
    release = meta.get("release") or (record.get("source") or {}).get("release") or "unknown"

    def add_evidence(kind: str, claim: str, value: object, weight: float | None = None) -> None:
        index = len(evidence)
        evidence.append({
            "id": "ev_" + short_hash(card_id, index, kind, claim)[:10],
            "kind": kind,
            "claim": claim,
            "value": value,
            "method": "overture_attr",
            "sourceUrl": OVERTURE_SOURCE_URL,
            "observedAt": observed_at,
            "expiresAt": expires_at,
            "weight": weight,
        })

    add_evidence(
        "identity",
        f"Overture Places ({release}) lists {name} as {category or taxonomy or 'a business'} in {area or locality or domain}.",
        {"sourceId": place_id, "release": release, "category": category, "taxonomy": taxonomy, "address": address},
    )

    # A business email on its own domain hints at a site even when the listing
    # has no website field. This is a candidate to check, never a recorded site.
    listed_hosts = {(urlparse(w).hostname or "").lower().removeprefix("www.") for w in websites}
    candidate_domains = sorted({
        email.rsplit("@", 1)[1] for email in emails
        if email.rsplit("@", 1)[1] not in FREE_EMAIL_DOMAINS
        and email.rsplit("@", 1)[1] not in listed_hosts
    })
    if not websites and candidate_domains:
        add_evidence(
            "identity",
            "Email domain suggests a candidate website to check; Overture does not record a website: "
            + ", ".join(candidate_domains) + ".",
            [f"https://{d}" for d in candidate_domains],
        )

    # ---- provisional scores: listing-level only ----
    has_site = bool(websites)
    has_email = bool(emails)
    has_phone = bool(phone_key)
    has_social = bool(socials)
    has_geo = bool(address or geo)
    social_count = len(socials)

    presence_components = {
        "websiteListed": 35 if has_site else 0,
        "emailListed": 10 if has_email else 0,
        "phoneListed": 10 if has_phone else 0,
        "socialProfilesListed": min(20, 10 * social_count),
        "addressOrGeoListed": 10 if has_geo else 0,
        "directoryListing": 15,
    }
    reach_components = {
        "directoryListing": 20,
        "socialProfilesListed": min(30, 15 * social_count),
        "publishedEmailRoute": 10 if has_email else 0,
        "publishedPhoneRoute": 10 if has_phone else 0,
    }
    gap_components = {
        "noWebsiteInListing": 0 if has_site else 45,
        "noEmailInListing": 0 if has_email else 15,
        "noSocialInListing": 0 if has_social else 15,
        "noPhoneInListing": 0 if has_phone else 10,
    }
    reachable = has_phone or has_email or has_social
    base_category_fit = CATEGORY_FIT.get(group, 35)
    fit_components = {
        "categoryFit": base_category_fit if reachable else max(10, base_category_fit // 2),
        "phoneReachable": 10 if has_phone else 0,
        "emailReachable": 10 if has_email else 0,
        "socialReachable": 5 if has_social else 0,
        "websitePresent": 5 if has_site else 0,
    }
    if capabilities == "permanently_closed":
        fit_components = {key: 0 for key in fit_components}

    provisional_note = (
        "Provisional: computed from Overture Places listing fields only. "
        "Live site, DNS, archive, search and social-reach checks have not run."
    )
    gap_note = provisional_note
    if not has_site and candidate_domains:
        gap_note += " Email domain(s) " + ", ".join(candidate_domains) + " are candidate site(s) to verify before treating the gap as real."
    presence_signals = [s for s, on in (
        ("website listed", has_site),
        ("email listed", has_email),
        ("phone listed", has_phone),
        ("social profiles listed", has_social),
        ("address or geo listed", has_geo),
        ("Overture listing", True),
    ) if on]
    reach_signals = [s for s, on in (
        ("Overture listing", True),
        ("social profiles listed (count, not followers)", social_count > 0),
        ("published email route", has_email),
        ("published phone route", has_phone),
    ) if on]
    gap_signals = [s for s, on in (
        ("no website in listing", not has_site),
        ("no email in listing", not has_email),
        ("no social profile in listing", not has_social),
        ("no phone in listing", not has_phone),
    ) if on]
    fit_signals = [f"{group} segment"]
    if reachable:
        fit_signals.append("contact route listed")
    if capabilities == "permanently_closed":
        fit_signals = ["listed as permanently closed - do not contact"]

    scores = {
        "presence": score_block(sum(presence_components.values()), presence_components, presence_signals, provisional_note),
        "reach": score_block(sum(reach_components.values()), reach_components, reach_signals, provisional_note),
        "gap": score_block(sum(gap_components.values()), gap_components, gap_signals, gap_note),
        "fit": score_block(sum(fit_components.values()), fit_components, fit_signals, provisional_note),
        "confidence": round(30 * min(1.0, max(0.0, float(record.get("confidence") or 0.5)))),
    }

    add_evidence(
        "presence" if has_site else "gap",
        f"Overture records {len(websites)} website(s): {', '.join(urlparse(w).hostname or w for w in websites)}." if has_site
        else "The Overture listing has no website field.",
        websites if has_site else None,
        None if has_site else gap_components["noWebsiteInListing"],
    )
    add_evidence(
        "contact" if has_email else "gap",
        f"Overture records {len(emails)} published email address(es)." if has_email
        else "The Overture listing has no email field.",
        emails if has_email else None,
        None if has_email else gap_components["noEmailInListing"],
    )
    add_evidence(
        "contact" if raw_phones else "gap",
        f"Overture records {len(raw_phones)} phone number(s)." if raw_phones
        else "The Overture listing has no phone field.",
        raw_phones if raw_phones else None,
        None if raw_phones else gap_components["noPhoneInListing"],
    )
    add_evidence(
        "reach" if has_social else "gap",
        f"Overture records {social_count} social profile link(s)." if has_social
        else "The Overture listing has no social profile field.",
        [s["url"] for s in socials] if has_social else None,
        None if has_social else gap_components["noSocialInListing"],
    )
    if capabilities == "permanently_closed":
        add_evidence("risk", "Overture lists this business as permanently closed.", capabilities)
    elif capabilities == "temporarily_closed":
        add_evidence("risk", "Overture lists this business as temporarily closed.", capabilities)

    instagram = next((s for s in socials if s["platform"] == "instagram"), None)
    whatsapp_link = next((s for s in socials if s["platform"] == "whatsapp"), None)
    if capabilities == "permanently_closed":
        offer, channel = "other", "other"
        rationale = "Overture lists this business as permanently closed; do not contact."
    elif not has_site:
        offer = "website"
        if emails:
            channel, route = "email", "a published email address"
        elif whatsapp_link:
            channel, route = "whatsapp", "a published WhatsApp link"
        elif phone_key:
            channel, route = "phone", "a published phone number"
        elif instagram:
            channel, route = "instagram", "an Instagram profile"
        else:
            channel, route = "other", "no public contact route"
        if candidate_domains:
            rationale = (
                f"No website is recorded in the Overture listing, but the email domain {', '.join(candidate_domains)} "
                f"suggests a site may exist. Verify that domain and check the live gap before outreach; {route} is the available route."
            )
        else:
            rationale = f"No website is recorded in the Overture listing; {route} is the available route. Verify the gap on the live web before outreach."
    else:
        offer = "booking" if group in ("salon", "dental") else "seo" if group == "restaurant" else "care"
        if emails:
            channel, route = "email", "a published email address"
        elif whatsapp_link:
            channel, route = "whatsapp", "a published WhatsApp link"
        elif phone_key:
            channel, route = "phone", "a published phone number"
        elif instagram:
            channel, route = "instagram", "an Instagram profile"
        else:
            channel, route = "other", "no public contact route"
        rationale = f"A website is listed in Overture; {route} is the available route. Check live site and booking/contact gaps before selecting the offer."

    recorded = []
    if websites:
        recorded.append(f"{len(websites)} website(s)")
    if raw_phones:
        recorded.append(f"{len(raw_phones)} phone number(s)")
    if emails:
        recorded.append(f"{len(emails)} email address(es)")
    if socials:
        recorded.append(f"{len(socials)} social profile(s)")
    recorded_text = ", ".join(recorded) if recorded else "no contact fields"
    where = f" in {area}" if area and area.lower() != domain.lower() else ""
    summary = (
        f"{name} ({group}{where}): Overture records {recorded_text}"
        + ("; no website is recorded in the listing (needs live verification)." if not has_site else ".")
    )

    card = {
        "schemaVersion": "1.0",
        "id": card_id,
        "generatedAt": observed_at,
        "updatedAt": observed_at,
        "identity": identity,
        "fingerprint": {
            "domainKey": domain_key,
            "phoneKey": phone_key,
            "nameGeoKey": name_geo_key,
        },
        "sources": [{
            "source": "overture",
            "sourceId": place_id or None,
            "url": OVERTURE_SOURCE_URL,
            "license": (meta.get("source") or {}).get("license") or "Overture Maps Foundation open data licences",
            "retrievedAt": meta.get("generatedAt") or observed_at,
            "fields": sorted(k for k, v in {
                "name": name, "basicCategory": category, "taxonomyPrimary": taxonomy,
                "address": address, "locality": locality, "region": record.get("region"),
                "postcode": record.get("postcode"), "country": record.get("country"),
                "geo": geo, "phones": raw_phones, "websites": raw_websites,
                "emails": raw_emails, "socials": raw_socials,
                "operatingStatus": record.get("operatingStatus"), "confidence": record.get("confidence"),
            }.items() if v not in (None, "", [], {})),
            "snapshotPath": None,
        }],
        "recon": None,
        "contacts": contacts,
        "evidence": evidence,
        "scores": scores,
        "peerComparison": None,
        "recommendation": {"offer": offer, "channel": channel, "rationale": rationale},
        "summary": summary,
        "status": "new",
    }
    return card


def find_latest_input(out_dir: Path) -> Path:
    candidates = sorted(out_dir.glob("overture-*.jsonl.gz"), key=lambda p: p.stat().st_mtime, reverse=True)
    if not candidates:
        raise SystemExit(f"no overture-*.jsonl.gz in {out_dir}; run overture_extract.py first")
    return candidates[0]


def main() -> int:
    parser = argparse.ArgumentParser(description="Build base Recon Cards from an Overture extract.")
    parser.add_argument("--input", help="Overture JSONL.GZ from overture_extract.py (default: newest in --out-dir)")
    parser.add_argument("--meta", help="metadata sidecar (default: inferred from input filename)")
    parser.add_argument("--out-dir", default=str(HERE / "out"), help="directory for extract input and default output")
    parser.add_argument("--out", help="output cards JSONL.GZ (default: recon-cards-<area>-<release>.jsonl.gz)")
    parser.add_argument("--limit", type=int, default=0, help="optional cap for quick runs (0 = all)")
    parser.add_argument("--validate", action="store_true", help="validate every card against recon-card.schema.json")
    args = parser.parse_args()

    out_dir = Path(args.out_dir).expanduser().resolve()
    input_path = Path(args.input).expanduser().resolve() if args.input else find_latest_input(out_dir)
    meta_path = Path(args.meta).expanduser().resolve() if args.meta else input_path.with_name(
        input_path.name.replace(".jsonl.gz", ".meta.json")
    )
    if not input_path.exists():
        raise SystemExit(f"input not found: {input_path}")
    meta = json.loads(meta_path.read_text(encoding="utf-8")) if meta_path.exists() else {}
    area = (meta.get("area") or {}).get("label") or "area"
    release = meta.get("release") or "release"
    generated_at = parse_iso(meta.get("generatedAt"))
    out_path = Path(args.out).expanduser().resolve() if args.out else out_dir / f"recon-cards-{area}-{release}.jsonl.gz"

    validator = None
    if args.validate:
        try:
            from jsonschema import Draft202012Validator
        except ImportError:
            raise SystemExit("--validate needs jsonschema: python -m pip install jsonschema")
        schema = json.loads(SCHEMA_PATH.read_text(encoding="utf-8"))
        Draft202012Validator.check_schema(schema)
        validator = Draft202012Validator(schema)

    written = 0
    invalid = 0
    groups: Counter[str] = Counter()
    has_website = has_phone = has_email = has_social = 0
    seen_ids: set[str] = set()

    with gzip.open(input_path, "rt", encoding="utf-8") as src, gzip.open(out_path, "wt", encoding="utf-8", newline="\n") as dst:
        for line in src:
            if not line.strip():
                continue
            if args.limit and written >= args.limit:
                break
            record = json.loads(line)
            card = build_card(record, meta, generated_at)
            if validator is not None:
                errors = sorted(validator.iter_errors(card), key=lambda e: list(e.absolute_path))
                if errors:
                    invalid += 1
                    first = errors[0]
                    print(f"invalid card {card.get('id')}: /{'/'.join(map(str, first.absolute_path))}: {first.message}", file=sys.stderr)
                    if invalid <= 3:
                        continue
                    raise SystemExit(f"schema validation failed for {invalid} card(s); stopping")
            if card["id"] in seen_ids:
                raise SystemExit(f"duplicate card id generated: {card['id']}")
            seen_ids.add(card["id"])
            dst.write(json.dumps(card, ensure_ascii=False, separators=(",", ":")) + "\n")
            written += 1
            groups[card["identity"]["categoryGroup"] or "other"] += 1
            has_website += bool(card["identity"]["websites"])
            has_phone += bool(card["identity"]["phone"])
            has_email += bool(card["identity"]["emails"])
            has_social += bool(card["identity"]["socials"])

    if invalid:
        out_path.unlink(missing_ok=True)
        raise SystemExit(f"schema validation failed for {invalid} card(s); output discarded")

    print(f"wrote {written} cards -> {out_path}")
    print(f"coverage: website {has_website} ({has_website / max(written, 1):.1%}), phone {has_phone}, email {has_email}, social {has_social}")
    print("groups: " + ", ".join(f"{g}={c}" for g, c in groups.most_common()))
    if validator is not None:
        print("schema validation: all cards valid (draft 2020-12)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
