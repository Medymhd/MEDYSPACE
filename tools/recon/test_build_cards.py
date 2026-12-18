#!/usr/bin/env python3
"""Unit tests for the Overture -> Recon Card base layer.

Run: python -m unittest discover -s tools/recon -p "test_*.py" -v
"""
from __future__ import annotations

import json
import sys
import unittest
from datetime import datetime, timezone
from pathlib import Path

from jsonschema import Draft202012Validator

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import build_cards as bc  # noqa: E402

SCHEMA = json.loads((HERE / "recon-card.schema.json").read_text(encoding="utf-8"))
NOW = datetime(2026, 12, 17, 9, 0, 0, tzinfo=timezone.utc)
META = {
    "generatedAt": "2026-12-17T09:00:00Z",
    "release": "2026-11-18.0",
    "area": {"label": "nairobi"},
    "source": {"license": "test licence"},
}


def record(**overrides):
    base = {
        "id": "test-place-1",
        "name": "Glow Hair Studio",
        "basicCategory": "hair_salon",
        "taxonomyPrimary": "hair_salon",
        "categoryGroup": "salon",
        "address": "12 Westlands Road, Westlands",
        "locality": "Nairobi",
        "region": None,
        "postcode": "00100",
        "country": "KE",
        "geo": {"lat": -1.2676, "lon": 36.8065},
        "phones": ["0708 123 456"],
        "websites": ["glowhair.co.ke"],
        "emails": ["hello@glowhair.co.ke"],
        "socials": ["https://www.instagram.com/glowhairke/"],
        "operatingStatus": None,
        "confidence": 0.95,
        "source": {"dataset": "overture", "release": "2026-11-18.0"},
    }
    base.update(overrides)
    return base


class NormalizationTests(unittest.TestCase):
    def test_kenyan_phone_formats(self):
        self.assertEqual(bc.normalize_phone("0708 123 456"), "+254708123456")
        self.assertEqual(bc.normalize_phone("+254 708 123456"), "+254708123456")
        self.assertEqual(bc.normalize_phone("254708123456"), "+254708123456")
        self.assertEqual(bc.normalize_phone("0708-123-456 / 0733-000-000"), "+254708123456")
        self.assertEqual(bc.normalize_phone("020 1234567"), "+254201234567")
        self.assertIsNone(bc.normalize_phone("not a phone"))
        self.assertIsNone(bc.normalize_phone("123"))

    def test_website_and_email_cleanup(self):
        self.assertEqual(bc.clean_url("WWW.Example.co.ke/"), "https://example.co.ke")
        self.assertEqual(bc.clean_url("http://example.co.ke/book?x=1#top"), "http://example.co.ke/book?x=1")
        self.assertIsNone(bc.clean_url("mailto:hello@example.co.ke"))
        self.assertEqual(bc.normalize_email("MailTo:Hello@Example.co.ke"), "hello@example.co.ke")
        self.assertIsNone(bc.normalize_email("bad@@example.com"))
        self.assertIsNone(bc.normalize_email("test@example.com"))

    def test_social_parsing(self):
        social = bc.make_social("https://www.instagram.com/glowhairke/?hl=en", "2026-12-17T09:00:00Z")
        self.assertEqual(social["platform"], "instagram")
        self.assertEqual(social["handle"], "glowhairke")
        fb = bc.make_social("https://www.facebook.com/glow.hair.ke", "2026-12-17T09:00:00Z")
        self.assertEqual(fb["platform"], "facebook")
        self.assertEqual(fb["handle"], "glow.hair.ke")
        wa = bc.make_social("https://wa.me/254708123456", "2026-12-17T09:00:00Z")
        self.assertEqual(wa["platform"], "whatsapp")
        self.assertEqual(wa["handle"], "254708123456")

    def test_area_inference(self):
        self.assertEqual(bc.infer_area("Shop 4, Westlands Square, Waiyaki Way", "Nairobi"), "Westlands")
        self.assertEqual(bc.infer_area("South C Shopping Centre", "Nairobi"), "South C")
        self.assertEqual(bc.infer_area("Somewhere", "Nairobi"), "Nairobi")
        # Countrywide and neighbourhood-priority parsing
        self.assertEqual(bc.infer_area_detail("Nyali, Mombasa", "Mombasa"), ("Nyali", "neighborhood"))
        self.assertEqual(bc.infer_area_detail("Nairobi, Donholm, NTC Centre, Off Outer Ring Road", "Nairobi"), ("Donholm", "neighborhood"))
        self.assertEqual(bc.infer_area_detail("Kisumu CBD", "Kisumu"), ("Kisumu", "city"))
        self.assertEqual(bc.infer_area_detail("Upperhill, Nairobi", "Nairobi"), ("Upper Hill", "neighborhood"))
        self.assertEqual(bc.infer_area_detail("Ganjoni, Mombasa", "Mombasa"), ("Ganjoni", "neighborhood"))
        self.assertEqual(bc.infer_area_detail("Shabab, Nakuru", "Nakuru"), ("Shabab", "neighborhood"))
        self.assertEqual(bc.infer_area_detail("Ngoingwa, Thika", "Kiambu"), ("Ngoingwa", "neighborhood"))
        self.assertEqual(bc.infer_area_detail("Kipkenyo, Eldoret", "Uasin Gishu"), ("Kipkenyo", "neighborhood"))
        self.assertEqual(bc.infer_area_detail("Waiyaki Wy, Nairobi", "Nairobi"), ("Nairobi", "city"))
        self.assertEqual(bc.infer_area_detail("Mfangano Street, Nairobi", "Nairobi"), ("Nairobi", "city"))
        self.assertEqual(bc.infer_area_detail(None, "Machakos"), ("Machakos", "city"))
        self.assertEqual(bc.infer_area_detail(None, None), (None, "unknown"))


class CardTests(unittest.TestCase):
    def setUp(self):
        Draft202012Validator.check_schema(SCHEMA)
        self.validator = Draft202012Validator(SCHEMA)

    def assert_valid(self, card):
        errors = sorted(self.validator.iter_errors(card), key=lambda e: list(e.absolute_path))
        self.assertEqual(errors, [], msg="; ".join(f"/{'/'.join(map(str, e.absolute_path))}: {e.message}" for e in errors[:3]))

    def test_minimal_card_is_schema_valid_and_deterministic(self):
        card = bc.build_card(record(), META, NOW)
        self.assert_valid(card)
        again = bc.build_card(record(), META, NOW)
        self.assertEqual(card["id"], again["id"])
        self.assertEqual(card["schemaVersion"], "1.0")
        self.assertEqual(card["identity"]["phone"], {"e164": "+254708123456", "raw": "0708 123 456"})
        self.assertEqual(card["fingerprint"]["domainKey"], "glowhair.co.ke")
        self.assertEqual(card["fingerprint"]["phoneKey"], "254708123456")
        self.assertTrue(card["sources"][0]["license"] == "test licence")
        self.assertEqual(card["contacts"][0]["type"], "email")
        self.assertEqual(card["recommendation"]["offer"], "booking")
        self.assertEqual(card["recommendation"]["channel"], "email")
        self.assertIsNone(card["recon"])
        self.assertIsNone(card["peerComparison"])
        self.assertTrue(all(e["observedAt"] == "2026-12-17T09:00:00Z" for e in card["evidence"]))
        self.assertTrue(all(e["expiresAt"] == "2027-03-17T09:00:00Z" for e in card["evidence"]))

    def test_social_website_is_not_credited_as_owned_site(self):
        card = bc.build_card(record(websites=["https://www.facebook.com/glowhairke"], socials=[], emails=[]), META, NOW)
        self.assert_valid(card)
        self.assertEqual(card["identity"]["websites"], [])
        self.assertEqual(card["identity"]["socials"][0]["platform"], "facebook")
        self.assertEqual(card["recommendation"]["offer"], "website")
        self.assertEqual(card["recommendation"]["channel"], "phone")
        gap_claims = [e["claim"] for e in card["evidence"] if e["kind"] == "gap"]
        self.assertIn("The Overture listing has no website field.", gap_claims)

    def test_linktree_is_not_credited_as_owned_site(self):
        card = bc.build_card(record(websites=["https://linktr.ee/glowhair"], socials=[], emails=[]), META, NOW)
        self.assert_valid(card)
        self.assertEqual(card["identity"]["websites"], [])
        self.assertEqual(card["identity"]["socials"][0]["platform"], "other")
        self.assertIsNone(card["fingerprint"]["domainKey"])

    def test_no_contact_route_reduces_fit(self):
        reachable = bc.build_card(record(), META, NOW)
        unreachable = bc.build_card(record(phones=[], emails=[], socials=[]), META, NOW)
        self.assert_valid(unreachable)
        self.assertEqual(reachable["scores"]["fit"]["components"]["categoryFit"], 70)
        self.assertEqual(unreachable["scores"]["fit"]["components"]["categoryFit"], 35)
        self.assertEqual(unreachable["recommendation"]["channel"], "other")
        self.assertLess(unreachable["scores"]["fit"]["score"], reachable["scores"]["fit"]["score"])

    def test_email_domain_suggests_candidate_site_without_claiming_it(self):
        card = bc.build_card(record(websites=[], socials=[]), META, NOW)
        self.assert_valid(card)
        identity_claims = [e["claim"] for e in card["evidence"] if e["kind"] == "identity"]
        self.assertTrue(any("candidate website" in claim and "glowhair.co.ke" in claim for claim in identity_claims))
        self.assertIn("glowhair.co.ke", card["recommendation"]["rationale"])
        self.assertIn("verify", card["recommendation"]["rationale"].lower())
        self.assertEqual(card["identity"]["website"], None)
        self.assertEqual(card["fingerprint"]["domainKey"], None)

    def test_free_email_domain_is_not_a_candidate_site(self):
        card = bc.build_card(record(websites=[], socials=[], emails=["glowhair@gmail.com"]), META, NOW)
        self.assert_valid(card)
        identity_claims = [e["claim"] for e in card["evidence"] if e["kind"] == "identity"]
        self.assertFalse(any("candidate website" in claim for claim in identity_claims))
        self.assertNotIn("gmail.com", card["recommendation"]["rationale"])

    def test_closed_business_is_not_contactable_recommendation(self):
        card = bc.build_card(record(operatingStatus="permanently_closed"), META, NOW)
        self.assert_valid(card)
        self.assertEqual(card["identity"]["operatingStatus"], "permanently_closed")
        self.assertEqual(card["recommendation"]["offer"], "other")
        self.assertEqual(card["recommendation"]["channel"], "other")
        self.assertIn("do not contact", card["recommendation"]["rationale"].lower())
        self.assertTrue(any(e["kind"] == "risk" for e in card["evidence"]))

    def test_invalid_phone_is_kept_as_unverified_raw_contact(self):
        card = bc.build_card(record(phones=["call the desk"]), META, NOW)
        self.assert_valid(card)
        self.assertIsNone(card["identity"]["phone"])
        raw_contact = next(c for c in card["contacts"] if c["type"] == "phone")
        self.assertEqual(raw_contact["value"], "call the desk")
        self.assertEqual(raw_contact["verified"], "unverified")


if __name__ == "__main__":
    unittest.main()
