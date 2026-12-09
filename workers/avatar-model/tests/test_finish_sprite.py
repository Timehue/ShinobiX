from hashlib import sha256
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest
from zipfile import ZipFile

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from finish_sprite import combine_one_style, finish


class FinishSpriteBindingTest(unittest.TestCase):
    def test_rejects_replaced_archive_or_a_different_fitting_of_the_same_portrait(self):
        with TemporaryDirectory() as directory:
            work = Path(directory)
            fit = {"declined": None, "sourceSha256": "a"*64, "sheetSha256": "b"*64}
            master = work / "master.json"
            master.write_text(json.dumps({"version": 1, "fit": fit, "templateSha256": "c"*64}))
            archive = work / "movement.zip"
            with ZipFile(archive, "x") as z:
                z.writestr("roster-study.json", json.dumps({
                    "portrait": fit["sourceSha256"], "template": "c"*64, "sheet": "d"*64,
                }))
            inputs = (work/"unused-entry", master, sha256(master.read_bytes()).hexdigest(), archive)
            for digest, error in [("0"*64, "movement-archive-mismatch"),
                                  (sha256(archive.read_bytes()).hexdigest(), "movement-master-mismatch")]:
                with self.subTest(error=error), self.assertRaisesRegex(ValueError, error):
                    finish(*inputs, digest, "1"*32, work/"public")
            self.assertFalse((work/"public").exists())


class OneStyleTest(unittest.TestCase):
    """A one-style model (owner, 2026-12-08) is packed with A's banks standing in for B and C."""

    def style_a(self, work, **model):
        pages = {"s-idle.webp": b"idle page", "s-walk.webp": b"walk page", "s-run.webp": b"run page"}
        bank = {gait: {"file": name, "sha256": sha256(data).hexdigest()}
                for gait, (name, data) in zip(("idle", "walk", "run"), pages.items())}
        archive = work / "A.zip"
        with ZipFile(archive, "x") as z:
            z.writestr("roster-study.json", json.dumps({"sprintStyle": "A", "banks": [bank] * 8, **model}))
            for name, data in pages.items():
                z.writestr(name, data)
        return archive, pages

    def test_a_banks_stand_for_b_and_c_and_pages_are_stored_once(self):
        with TemporaryDirectory() as directory:
            work = Path(directory)
            archive, pages = self.style_a(work, portrait="a"*64)
            previews = []
            combine_one_style(archive, work / "movement.zip", lambda bundle, model: previews.append(model))
            with ZipFile(work / "movement.zip") as z:
                model = json.loads(z.read("roster-study.json"))
                self.assertEqual(sorted(z.namelist()), sorted([*pages, "roster-study.json"]))
                for name, data in pages.items():
                    self.assertEqual(z.read(name), data)
            self.assertEqual(model["styleBBanks"], model["banks"])
            self.assertEqual(model["styleCBanks"], model["banks"])
            self.assertEqual(model["portrait"], "a"*64)
            self.assertEqual(len(previews), 1)

    def test_only_an_untouched_style_a_is_packed(self):
        for bad in ({"sprintStyle": "B"}, {"styleBBanks": []}):
            with self.subTest(bad=bad), TemporaryDirectory() as directory:
                work = Path(directory)
                archive, _ = self.style_a(work, **bad)
                with self.assertRaisesRegex(ValueError, "invalid-sprint-bank"):
                    combine_one_style(archive, work / "movement.zip", lambda bundle, model: None)

    def test_a_page_that_does_not_match_its_bank_is_refused(self):
        with TemporaryDirectory() as directory:
            work = Path(directory)
            archive = work / "A.zip"
            bank = {"idle": {"file": "s-idle.webp", "sha256": "0"*64}}
            with ZipFile(archive, "x") as z:
                z.writestr("roster-study.json", json.dumps({"sprintStyle": "A", "banks": [bank] * 8}))
                z.writestr("s-idle.webp", b"idle page")
            with self.assertRaisesRegex(ValueError, "atlas-checksum"):
                combine_one_style(archive, work / "movement.zip", lambda bundle, model: None)
