"""Whole painted figures: guide sheets, registration, the painter's receipts, the check and the per-facing fallback."""
import base64
import io
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest

from PIL import Image, ImageDraw

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import whole_figures  # noqa: E402

CANVAS = (400, 600)


def figure(shift):
    """A rig frame: a stick figure on the rig's canvas, feet on the ground anchor, arm position by pose."""
    image = Image.new("RGBA", CANVAS)
    draw = ImageDraw.Draw(image)
    draw.ellipse((180, 150, 220, 190), fill=(200, 180, 160, 255))
    draw.rectangle((175, 190, 225, 330), fill=(220, 225, 235, 255))
    draw.rectangle((180, 330, 198, 470), fill=(60, 60, 70, 255))
    draw.rectangle((202, 330, 220, 470), fill=(60, 60, 70, 255))
    draw.rectangle((160 + shift, 200, 172 + shift, 300), fill=(220, 225, 235, 255))
    return image


def write_guides(root, facings=whole_figures.FACINGS):
    for facing in facings:
        folder = Path(root) / facing
        folder.mkdir(parents=True)
        for i, name in enumerate(whole_figures.WALK + whole_figures.RUN):
            figure(i % 5).save(folder / (name + ".png"))
            (folder / (name + ".json")).write_text(json.dumps({"hip": [0.0, float(i)]}))


def images_of(body):
    request = json.loads(body)
    return [base64.b64decode(image["image_url"].split(",", 1)[1]) for image in request["images"]], request["prompt"]


def edit_response(png):
    return {"data": [{"b64_json": base64.b64encode(png).decode("ascii")}], "usage": {"output_tokens": 1}}


class PromptTest(unittest.TestCase):
    def test_prompts_name_no_one_character(self):
        for facing in whole_figures.FACINGS:
            for kind in ("walk", "run"):
                for styled in (False, True):
                    text = whole_figures.prompt(facing, kind, styled).lower()
                    for word in ("coat", "emblem", "frost", "silver", "contour line", "cast shadow"):
                        self.assertNotIn(word, text, (facing, kind))

    def test_side_runs_hide_the_far_arm_and_fronts_show_both(self):
        self.assertIn("do not paint the far arm", whole_figures.prompt("e", "run", True))
        self.assertIn("Both arms show", whole_figures.prompt("s", "run", True))
        self.assertIn("right-hand side", whole_figures.prompt("sw", "run", True))
        self.assertNotIn("do not paint the far arm", whole_figures.prompt("e", "walk", True))

    def test_image_three_only_when_styled_and_the_note_is_said(self):
        self.assertNotIn("Image 3", whole_figures.prompt("se", "walk", False))
        self.assertIn("Image 3", whole_figures.prompt("e", "walk", True))
        self.assertIn("refused because a hand", whole_figures.prompt("e", "run", True, "a hand floated."))


class SheetTest(unittest.TestCase):
    def test_guide_sheet_is_a_painter_page_and_places_back_onto_the_rig(self):
        with TemporaryDirectory() as root:
            write_guides(root, ("e",))
            for kind in ("walk", "run"):
                guide, layout = whole_figures.guide_sheet(Path(root) / "e", kind)
                with Image.open(io.BytesIO(guide)) as page:
                    self.assertEqual(page.size, whole_figures.SIZE)
                self.assertEqual(layout["canvas"], list(CANVAS))
                # A painter that returns the guide unchanged puts every figure back where the rig drew it.
                pool = Path(root) / "pool" / "e"
                whole_figures.place(guide, layout, guide, Path(root) / "e", pool)
                for name in layout["names"]:
                    with Image.open(pool / (name + ".png")) as placed, Image.open(Path(root) / "e" / (name + ".png")) as rig:
                        self.assertEqual(placed.size, rig.size)
                        a = whole_figures._solid_box(placed)
                        b = whole_figures._solid_box(rig)
                        self.assertTrue(all(abs(x - y) <= 3 for x, y in zip(a, b)), (name, a, b))
                    self.assertEqual((pool / (name + ".json")).read_text(),
                                     (Path(root) / "e" / (name + ".json")).read_text())

    def test_a_painting_with_an_empty_cell_is_not_placed(self):
        with TemporaryDirectory() as root:
            write_guides(root, ("e",))
            guide, layout = whole_figures.guide_sheet(Path(root) / "e", "walk")
            with Image.open(io.BytesIO(guide)) as page:
                page = page.convert("RGBA")
                page.paste((0, 0, 0, 0), (0, 0, 384, 480))
                out = io.BytesIO()
                page.save(out, "PNG")
            with self.assertRaises(ValueError):
                whole_figures.place(guide, layout, out.getvalue(), Path(root) / "e", Path(root) / "pool" / "e")


class PainterTest(unittest.TestCase):
    def test_a_received_painting_replays_and_a_sent_one_is_never_sent_again(self):
        with TemporaryDirectory() as root:
            png = io.BytesIO()
            figure(0).resize(whole_figures.SIZE).save(png, "PNG")
            calls = []

            def submit(body, operation):
                calls.append(operation)
                return "req-1", edit_response(png.getvalue())
            paint = whole_figures.painter(root, "a" * 32, lambda operation: True, submit)
            body = whole_figures.edit_body("text", [png.getvalue()])
            self.assertEqual(paint("e-walk", 1, body), png.getvalue())
            self.assertEqual(paint("e-walk", 1, body), png.getvalue())
            self.assertEqual(len(calls), 1)
            self.assertEqual(whole_figures.billing(root)[0]["requestId"], "req-1")
            # A different body for the same slot is not a replay.
            with self.assertRaises(ValueError):
                paint("e-walk", 1, whole_figures.edit_body("other", [png.getvalue()]))
            # An interrupted submission is left for reconciliation, never sent again.
            (Path(root) / "e-run-1").mkdir()
            (Path(root) / "e-run-1" / "submitting").write_text("x")
            with self.assertRaises(FileExistsError):
                paint("e-run", 1, body)
            self.assertEqual(len(calls), 1)

    def test_a_blank_painting_is_refused(self):
        png = io.BytesIO()
        Image.new("RGBA", whole_figures.SIZE).save(png, "PNG")
        with self.assertRaises(ValueError):
            whole_figures.painting_of(edit_response(png.getvalue()))


class CheckTest(unittest.TestCase):
    def response(self, answer, model=whole_figures.CHECK_MODEL):
        return {"status": "completed", "model": model, "error": None, "incomplete_details": None,
                "output": [{"type": "message", "content": [{"type": "output_text", "text": json.dumps(answer)}]}]}

    def test_only_a_complete_answer_from_the_pinned_model_counts(self):
        answer = dict(whole_figures.PASS, frames="a runner")
        self.assertEqual(whole_figures.check_verdict(self.response(answer)), answer)
        for broken in (self.response(answer, "other-model"), self.response({"frames": "x"}),
                       {**self.response(answer), "status": "incomplete"}):
            with self.assertRaises(ValueError):
                whole_figures.check_verdict(broken)

    def test_refusal_names_each_fault(self):
        self.assertIsNone(whole_figures.refusal(dict(whole_figures.PASS)))
        note = whole_figures.refusal(dict(whole_figures.PASS, stray_hand=True, shoulder_gap=True))
        self.assertIn("hand", note)
        self.assertIn("shoulder", note)

    def test_the_check_says_one_hand_for_side_runs(self):
        png = io.BytesIO()
        Image.new("RGBA", (8, 8)).save(png, "PNG")
        side = whole_figures.check_body(png.getvalue(), "e", "run")["instructions"]
        front = whole_figures.check_body(png.getvalue(), "s", "run")["instructions"]
        self.assertIn("at most one hand", side)
        self.assertIn("two hands", front)


class PoolTest(unittest.TestCase):
    def run_pool(self, verdicts, facings=whole_figures.FACINGS, fail=()):
        """verdicts(sheet, attempt) -> refusal answer overrides; fail: sheets whose painting crashes."""
        root = TemporaryDirectory()
        self.addCleanup(root.cleanup)
        base = Path(root.name)
        write_guides(base / "guides", facings)
        portrait = io.BytesIO()
        Image.new("RGB", (64, 64), (90, 90, 200)).save(portrait, "PNG")
        painted, attempts = {}, {}

        def paint(sheet, attempt, body):
            if sheet in fail:
                raise RuntimeError("image-edit-http-500")
            images, text = images_of(body)
            attempts[sheet] = attempt
            painted[sheet] = (len(images), text)
            return images[0]

        def check(painting, facing, kind):
            return dict(whole_figures.PASS, frames="x", **verdicts(f"{facing}-{kind}", attempts[f"{facing}-{kind}"]))

        report = whole_figures.paint_pool(base / "guides", portrait.getvalue(), base / "work", base / "pool", paint, check,
                                          log=lambda _: None, threads=2)
        return base / "pool", report, painted, attempts

    def test_every_facing_is_painted_and_pooled(self):
        pool, report, painted, attempts = self.run_pool(lambda sheet, attempt: {})
        self.assertEqual(sorted(p.name for p in pool.iterdir()), sorted(whole_figures.FACINGS))
        self.assertEqual(len(list((pool / "e").glob("*.png"))), len(whole_figures.WALK) + len(whole_figures.RUN))
        self.assertEqual(len(painted), 16)
        # The first walk sets the look of every other sheet.
        self.assertEqual(painted["se-walk"][0], 2)
        self.assertTrue(all(count == 3 for sheet, (count, _) in painted.items() if sheet != "se-walk"))
        self.assertTrue(all(report[f]["pool"] for f in whole_figures.FACINGS))

    def test_a_sheet_refused_once_is_repainted_with_the_note(self):
        pool, report, painted, attempts = self.run_pool(
            lambda sheet, attempt: {"stray_hand": True} if sheet == "e-run" and attempt == 1 else {})
        self.assertEqual(attempts["e-run"], 2)
        self.assertIn("refused because a hand", painted["e-run"][1])
        self.assertTrue((pool / "e").is_dir())
        self.assertEqual(report["e"]["run"], "passed-2")

    def test_a_sheet_refused_twice_leaves_its_facing_on_the_rig(self):
        pool, report, _, attempts = self.run_pool(
            lambda sheet, attempt: {"arms_joined": False} if sheet == "w-run" else {})
        self.assertEqual(attempts["w-run"], 2)
        self.assertFalse((pool / "w").exists())
        self.assertTrue((pool / "e").is_dir())

    def test_a_failed_anchor_moves_to_the_next(self):
        pool, report, painted, _ = self.run_pool(
            lambda sheet, attempt: {"shoulder_gap": True} if sheet == "se-walk" else {})
        self.assertFalse((pool / "se").exists())
        self.assertEqual(painted["s-walk"][0], 2)
        self.assertEqual(len(list(pool.iterdir())), 7)

    def test_no_anchor_paints_nothing_more(self):
        pool, report, painted, _ = self.run_pool(
            lambda sheet, attempt: {"same_character": False} if sheet.endswith("-walk") else {})
        self.assertFalse(pool.exists())
        self.assertEqual(sorted(painted), ["s-walk", "se-walk"])

    def test_a_crashed_painting_keeps_the_rig_frames(self):
        pool, report, _, _ = self.run_pool(lambda sheet, attempt: {}, fail=("n-walk",))
        self.assertFalse((pool / "n").exists())
        self.assertEqual(report["n"]["walk"], "painting-failed")
        self.assertTrue((pool / "s").is_dir())

    def test_missing_guides_keep_the_rig_frames(self):
        pool, report, _, _ = self.run_pool(lambda sheet, attempt: {}, facings=("se", "s", "e"))
        self.assertEqual(sorted(p.name for p in pool.iterdir()), ["e", "s", "se"])


class StyleRenderTest(unittest.TestCase):
    """paint_sprite_style: whole figures are style A's alone, and any failure keeps the rig's frames."""

    def test_only_style_a_paints_figures(self):
        import paint_sprite_style
        with self.assertRaisesRegex(ValueError, "whole-figures-style-a-only"):
            paint_sprite_style.paint(Path("entry"), Path("master"), "0"*64, "B", Path("blender"), Path("work"),
                                     portrait_path=Path("portrait"), figures_job="job")

    def test_a_failure_keeps_the_rig_frames(self):
        import paint_sprite_style
        from unittest.mock import patch
        with TemporaryDirectory() as root:
            work = Path(root)
            portrait = work / "portrait"
            portrait.write_bytes(b"not an image")
            guides = []
            with patch.dict("os.environ", {"OPENAI_API_KEY": ""}):
                self.assertIsNone(paint_sprite_style.whole_figure_pool(
                    lambda *args: guides.append(args), [], portrait, work, Path("blender"), "job"))
            self.assertEqual(guides, [])
            with patch.dict("os.environ", {"OPENAI_API_KEY": "key"}):
                # The portrait cannot be read: no guides are rendered, nothing is painted, and nothing raises.
                self.assertIsNone(paint_sprite_style.whole_figure_pool(
                    lambda *args: guides.append(args), [], portrait, work, Path("blender"), "job"))
            self.assertEqual(guides, [])


if __name__ == "__main__":
    unittest.main()
