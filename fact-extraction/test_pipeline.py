"""Offline tests of deterministic checks; no live model or browser required."""
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace

from pipeline import EXAMPLES, checked_url, combine_regions, grounded_candidates, load_snapshot, save_snapshot


class EvidenceTests(unittest.TestCase):
    def setUp(self):
        self.text, examples = EXAMPLES[0]
        self.quote, self.attrs = examples[1]  # spa telephone, not hotel telephone
        self.start = self.text.index(self.quote)
        self.manifest = {
            "source_url": "https://example.com/contact/",
            "captured_at": "2026-12-28T00:00:00+00:00",
            "text_sha256": "test",
            "regions": [{"start": 0, "end": len(self.text)}],
        }

    def model_item(self, **changes):
        data = {
            "extraction_class": "fact", "extraction_text": self.quote,
            "attributes": dict(self.attrs),
            "char_interval": SimpleNamespace(start_pos=self.start, end_pos=self.start + len(self.quote)),
        }
        data.update(changes)
        return SimpleNamespace(**data)

    def test_grounded_spa_number(self):
        item = self.model_item()
        candidates, rejected = grounded_candidates([item, item], self.manifest, self.text)
        self.assertEqual(len(candidates), 1)
        self.assertEqual(rejected, [])
        self.assertEqual(candidates[0]["entity"], "Harbour Spa")
        self.assertEqual(candidates[0]["source_url"], self.manifest["source_url"])
        self.assertEqual(self.text[candidates[0]["char_start"]:candidates[0]["char_end"]], self.quote)

    def test_reject_wrong_entity(self):
        attrs = dict(self.attrs, entity="Harbour Hotel")
        candidates, rejected = grounded_candidates([self.model_item(attributes=attrs)], self.manifest, self.text)
        self.assertEqual(candidates, [])
        self.assertEqual(rejected[0]["reason"], "attribute_not_in_quote")

    def test_reject_ungrounded_span(self):
        candidates, rejected = grounded_candidates(
            [self.model_item(char_interval=None), self.model_item(extraction_text=self.quote + "!")],
            self.manifest, self.text)
        self.assertEqual(candidates, [])
        self.assertEqual([r["reason"] for r in rejected], ["missing_or_invalid_span", "non_verbatim_span"])

    def test_reject_cross_region(self):
        self.manifest["regions"] = [{"start": self.start, "end": self.start + 11},
                                    {"start": self.start + 13, "end": len(self.text)}]
        candidates, rejected = grounded_candidates([self.model_item()], self.manifest, self.text)
        self.assertEqual(candidates, [])
        self.assertEqual(rejected[0]["reason"], "cross_region_evidence")

    def test_reject_altered_value_or_qualifier(self):
        for attrs in [dict(self.attrs, value="+44 20 7946 9999"),
                      dict(self.attrs, qualifiers="24 hours"),
                      dict(self.attrs, relation_text="Hotel reception")]:
            candidates, rejected = grounded_candidates([self.model_item(attributes=attrs)], self.manifest, self.text)
            self.assertEqual(candidates, [])
            self.assertEqual(rejected[0]["reason"], "attribute_not_in_quote")

    def test_snapshot_integrity_and_redirect(self):
        regions = [{"region": "main", "text": self.text, "headings": []},
                   {"region": "footer", "text": "Contact", "headings": []}]
        text, metadata = combine_regions(regions)
        self.assertEqual(text[metadata[1]["start"]:metadata[1]["end"]], "Contact")
        with tempfile.TemporaryDirectory() as tmp:
            directory = Path(tmp) / "snapshot"
            save_snapshot(directory, "https://example.com/start", "https://example.com/contact",
                          200, "Example", "<html>\r\n</html>", regions, 10000)
            manifest, loaded = load_snapshot(directory)
            self.assertEqual(loaded, text)
            self.assertEqual(manifest["source_url"], "https://example.com/contact")
            (directory / "content.txt").write_text("tampered", encoding="utf-8")
            with self.assertRaises(ValueError):
                load_snapshot(directory)

    def test_url_guard(self):
        for url in ("file:///etc/passwd", "http://localhost", "http://127.0.0.1",
                    "http://10.0.0.1", "https://user:pass@example.com"):
            with self.assertRaises(ValueError):
                checked_url(url)


if __name__ == "__main__":
    unittest.main()
