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

    def test_neutral_light_is_consistent_and_an_old_render_keeps_its_billed_instructions(self):
        with TemporaryDirectory() as root:
            edits = Path(root) / "edits"
            old = Path(root) / "earlier"
            (old / "s-walk-1").mkdir(parents=True)
            (old / "s-walk-1" / "submitting").touch()
            self.assertFalse(whole_figures.neutral_light_for(old))
            self.assertTrue(whole_figures.neutral_light_for(edits))
            (edits / "s-walk-1").mkdir()
            (edits / "s-walk-1" / "submitting").touch()
            self.assertTrue(whole_figures.neutral_light_for(edits))
            for facing in whole_figures.FACINGS:
                for kind in ("walk", "run"):
                    text = whole_figures.prompt(facing, kind, True)
                    self.assertIn("No yellow color cast", text)
                    self.assertIn("bright fringe or halo", text)
                    self.assertEqual(text.rsplit("\n", 1)[0], whole_figures.prompt(facing, kind, True, neutral_light=False))

    def test_side_runs_hide_the_far_arm_and_fronts_show_both(self):
        self.assertIn("do not paint the far arm", whole_figures.prompt("e", "run", True))
        self.assertIn("Both arms show", whole_figures.prompt("s", "run", True))
        self.assertIn("right-hand side", whole_figures.prompt("sw", "run", True))
        self.assertNotIn("do not paint the far arm", whole_figures.prompt("e", "walk", True))

    def test_every_prompt_counts_hands_and_forbids_fists_on_the_body_and_new_markings(self):
        for facing in whole_figures.FACINGS:
            for kind in ("walk", "run"):
                text = whole_figures.prompt(facing, kind, True)
                self.assertIn("Count the hands in every frame", text)
                self.assertIn("No hand or fist ever rests on", text)
                self.assertIn("that image 2 does not show", text)
        self.assertIn("every running frame shows exactly one", whole_figures.prompt("sw", "run", True))
        self.assertNotIn("exactly one", whole_figures.prompt("s", "run", True))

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


class StrayTest(unittest.TestCase):
    def test_a_neighbours_boot_on_the_edge_is_cleared_and_the_figure_kept(self):
        cell = Image.new("RGBA", (120, 200))
        draw = ImageDraw.Draw(cell)
        draw.rectangle((40, 30, 80, 190), fill=(200, 200, 255, 255))   # the figure
        draw.rectangle((70, 100, 119, 110), fill=(200, 200, 255, 255))  # its own fist reaching the edge
        draw.ellipse((20, -6, 44, 8), fill=(30, 40, 90, 255))           # the boot of the figure above
        clean = whole_figures._without_strays(cell)
        alpha = clean.getchannel("A")
        self.assertEqual(alpha.crop((20, 0, 45, 9)).getbbox(), None)
        self.assertEqual(alpha.getpixel((60, 100)), 255)
        self.assertEqual(alpha.getpixel((118, 105)), 255)

    def test_an_empty_or_clean_cell_is_unchanged(self):
        empty = Image.new("RGBA", (40, 40))
        self.assertIs(whole_figures._without_strays(empty), empty)
        cell = Image.new("RGBA", (40, 40))
        ImageDraw.Draw(cell).rectangle((10, 10, 30, 30), fill=(1, 2, 3, 255))
        self.assertIs(whole_figures._without_strays(cell), cell)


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
        answer = dict(whole_figures.PASS, frames="a runner", hands=[2] + [1] * 9)
        self.assertEqual(whole_figures.check_verdict(self.response(answer)), answer)
        for broken in (self.response(answer, "other-model"), self.response({"frames": "x"}),
                       self.response(dict(answer, hands=["two"])), self.response(dict(answer, hands=[-1])),
                       self.response({key: value for key, value in answer.items() if key != "hands"}),
                       {**self.response(answer), "status": "incomplete"}):
            with self.assertRaises(ValueError):
                whole_figures.check_verdict(broken)

    def test_refusal_names_each_fault(self):
        self.assertIsNone(whole_figures.refusal(dict(whole_figures.PASS)))
        note = whole_figures.refusal(dict(whole_figures.PASS, stray_hand=True, shoulder_gap=True))
        self.assertIn("hand", note)
        self.assertIn("shoulder", note)
        for key, word in (("fist_on_body", "belly"), ("smeared", "smeared"), ("new_marks", "marking")):
            self.assertIn(word, whole_figures.refusal(dict(whole_figures.PASS, **{key: not whole_figures.PASS[key]})))

    def test_the_hand_count_refuses_an_extra_hand_in_a_side_run_only(self):
        side_run = dict(whole_figures.PASS, hands=[2, 1, 1, 1, 1, 2, 1, 1, 1, 1])
        for facing in ("e", "w", "ne", "nw"):
            note = whole_figures.refusal(side_run, facing, "run")
            self.assertIn("frame 6 showed more hands", note)
            self.assertIn("exactly one", note)
        # A front three-quarter run may show the far fist swinging ahead, but never a third hand.
        for facing in ("s", "se", "sw"):
            self.assertIsNone(whole_figures.refusal(side_run, facing, "run"))
        self.assertIn("frame 6", whole_figures.refusal(dict(side_run, hands=[2, 1, 1, 1, 1, 3, 1, 1, 1, 1]), "se", "run"))
        self.assertIsNone(whole_figures.refusal(dict(whole_figures.PASS, hands=[2] * 8), "e", "walk"))
        self.assertIn("frames 1 and 8", whole_figures.refusal(dict(whole_figures.PASS, hands=[3] + [2] * 6 + [3]),
                                                              "e", "walk"))
        # A count that does not match the sheet's frames is not trusted either way.
        self.assertIsNone(whole_figures.refusal(dict(whole_figures.PASS, hands=[3, 3]), "e", "walk"))

    def test_the_check_says_one_hand_for_side_runs(self):
        png = io.BytesIO()
        Image.new("RGBA", (8, 8)).save(png, "PNG")
        side = whole_figures.check_body(png.getvalue(), "e", "run")["instructions"]
        front = whole_figures.check_body(png.getvalue(), "s", "run")["instructions"]
        self.assertIn("at most one hand", side)
        self.assertIn("two hands", front)

    def test_the_check_compares_markings_with_the_portrait(self):
        png = io.BytesIO()
        Image.new("RGBA", (8, 8)).save(png, "PNG")
        portrait = io.BytesIO()
        Image.new("RGB", (1200, 900), (90, 90, 200)).save(portrait, "PNG")
        body = whole_figures.check_body(png.getvalue(), "w", "walk", portrait_png=portrait.getvalue())
        # The sheet, then each of its eight frames on its own (so hands are counted per frame), then the portrait.
        images = body["input"][0]["content"]
        self.assertEqual(len(images), 10)
        with Image.open(io.BytesIO(base64.b64decode(images[-1]["image_url"].split(",", 1)[1]))) as sent:
            self.assertEqual(max(sent.size), whole_figures.PORTRAIT_SIDE)
        self.assertIn("Images 2 to 9 are the same frames", body["instructions"])
        self.assertIn("image 10 does not show", body["instructions"])
        run = whole_figures.check_body(png.getvalue(), "w", "run", portrait_png=portrait.getvalue())
        self.assertEqual(len(run["input"][0]["content"]), 12)
        alone = whole_figures.check_body(png.getvalue(), "w", "walk")
        self.assertEqual(len(alone["input"][0]["content"]), 9)
        self.assertNotIn("portrait", alone["instructions"])
        self.assertIn("hands", alone["text"]["format"]["schema"]["required"])


class PoolTest(unittest.TestCase):
    def run_pool(self, verdicts, facings=whole_figures.FACINGS, fail=(), moderate=lambda painting: True, refuse=(),
                 fail_tries=None):
        """verdicts(sheet, attempt) -> refusal answer overrides; fail: sheets whose painting crashes (on its first
        fail_tries tries, or every try); refuse: sheets the painter refuses. The worker's own layout: the pool is
        work/pool (paint_sprite_style.whole_figure_pool)."""
        root = TemporaryDirectory()
        self.addCleanup(root.cleanup)
        base = Path(root.name)
        write_guides(base / "guides", facings)
        portrait = io.BytesIO()
        Image.new("RGB", (64, 64), (90, 90, 200)).save(portrait, "PNG")
        painted, attempts = {}, {}
        self.tries = {}

        def paint(sheet, attempt, body):
            self.tries.setdefault(sheet, []).append(attempt)
            if sheet in refuse:
                raise whole_figures.PaintingRefused("image-edit-http-400")
            if sheet in fail and (fail_tries is None or attempt <= fail_tries):
                raise RuntimeError("image-edit-http-500")
            images, text = images_of(body)
            attempts[sheet] = attempt
            painted[sheet] = (len(images), text)
            return images[0]

        def check(painting, facing, kind):
            return dict(whole_figures.PASS, frames="x", **verdicts(f"{facing}-{kind}", attempts[f"{facing}-{kind}"]))

        pool = base / "work" / "pool"
        report = whole_figures.paint_pool(base / "guides", portrait.getvalue(), base / "work", pool, paint, check,
                                          moderate, log=lambda _: None, threads=2)
        return pool, report, painted, attempts

    def test_a_flagged_sheet_keeps_its_facing_on_the_rig_and_is_not_repainted(self):
        import threading
        seen, lock = [], threading.Lock()

        def moderate(painting):
            # Flag the third sheet moderated, whichever facing's it is.
            with lock:
                seen.append(painting)
                return len(seen) != 3
        pool, report, painted, attempts = self.run_pool(lambda sheet, attempt: {}, moderate=moderate)
        refused = [f for f in whole_figures.FACINGS if report[f].get("walk") == "moderation-flagged"
                   or report[f].get("run") == "moderation-flagged"]
        self.assertEqual(len(refused), 1)
        self.assertFalse((pool / refused[0]).exists())
        self.assertEqual(len(list(pool.iterdir())), 7)
        self.assertTrue(all(attempt == 1 for attempt in attempts.values()))

    def test_moderation_that_cannot_answer_refuses(self):
        def moderate(painting):
            raise ValueError("figure-moderation-provider-503")
        pool, report, painted, _ = self.run_pool(lambda sheet, attempt: {}, moderate=moderate)
        # The anchors are refused in turn, so nothing more is painted and no facing is pooled.
        self.assertFalse(pool.exists())
        self.assertEqual(sorted(painted), ["s-walk", "se-walk"])
        self.assertEqual(report["se"]["walk"], "moderation-unavailable")

    def test_a_flagged_anchor_never_sets_the_look(self):
        pool, report, painted, _ = self.run_pool(lambda sheet, attempt: {}, moderate=lambda painting: False)
        self.assertFalse(pool.exists())
        self.assertEqual(sorted(painted), ["s-walk", "se-walk"])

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

    def vote(self, answers):
        """The looks one ne-run painting gets when the check answers in turn from answers (True = refuse)."""
        looks = []

        def verdicts(sheet, attempt):
            if sheet != "ne-run":
                return {}
            looks.append(attempt)
            refuse = answers[len(looks) - 1] if attempt == 1 else False
            return {"same_character": False} if refuse else {}
        pool, report, painted, attempts = self.run_pool(verdicts)
        return looks, report["ne"]["run"]

    def test_the_check_is_a_vote_of_up_to_three_looks(self):
        # Two clean looks pass; a lone refusal is outvoted; two refusals refuse (and the next try passes).
        self.assertEqual(self.vote([False, False]), ([1, 1], "passed-1"))
        self.assertEqual(self.vote([True, False, False]), ([1, 1, 1], "passed-1"))
        self.assertEqual(self.vote([False, True, False]), ([1, 1, 1], "passed-1"))
        self.assertEqual(self.vote([True, True]), ([1, 1, 2, 2], "passed-2"))
        self.assertEqual(self.vote([False, True, True]), ([1, 1, 1, 2, 2], "passed-2"))

    def test_a_check_that_cannot_reach_a_verdict_refuses(self):
        def check(painting, facing, kind):
            raise ValueError("figure-check-provider-503")
        root = TemporaryDirectory()
        self.addCleanup(root.cleanup)
        base = Path(root.name)
        write_guides(base / "guides", ("se",))
        report = whole_figures.paint_pool(base / "guides", b"", base / "work", base / "work" / "pool",
                                          lambda sheet, attempt, body: images_of(body)[0][0], check,
                                          lambda painting: True, log=lambda _: None, threads=1)
        self.assertEqual(report["se"]["walk"], "check-unavailable")

    def test_a_sheet_refused_on_its_first_two_tries_passes_on_the_third(self):
        pool, report, painted, attempts = self.run_pool(
            lambda sheet, attempt: {"fist_on_body": True} if sheet == "sw-run" and attempt < 3 else {})
        self.assertEqual(attempts["sw-run"], 3)
        self.assertIn("rested on the chest or belly", painted["sw-run"][1])
        self.assertEqual(report["sw"]["run"], "passed-3")
        self.assertTrue((pool / "sw").is_dir())

    def test_a_last_try_with_only_a_fault_the_rig_shares_is_kept(self):
        pool, report, painted, attempts = self.run_pool(
            lambda sheet, attempt: {"fist_on_body": True} if sheet == "se-run" else {})
        self.assertEqual(attempts["se-run"], whole_figures.ATTEMPTS)
        self.assertEqual(report["se"]["run"], f"kept-{whole_figures.ATTEMPTS}")
        self.assertTrue((pool / "se").is_dir())

    def test_a_last_try_with_a_hard_fault_too_is_not_kept(self):
        pool, report, _, _ = self.run_pool(
            lambda sheet, attempt: {"fist_on_body": True, "stray_hand": True} if sheet == "se-run" else {})
        self.assertEqual(report["se"]["run"], "refused")
        self.assertFalse((pool / "se").exists())

    def test_the_front_three_quarter_runs_overrule_the_rigs_fist_on_the_sternum(self):
        self.assertIn("left-hand half of the body", whole_figures.prompt("se", "run", True))
        self.assertIn("that pose is an error in image 1", whole_figures.prompt("sw", "run", True))
        self.assertNotIn("that pose is an error", whole_figures.prompt("e", "run", True))

    def test_a_sheet_refused_on_every_try_leaves_its_facing_on_the_rig(self):
        pool, report, _, attempts = self.run_pool(
            lambda sheet, attempt: {"arms_joined": False} if sheet == "w-run" else {})
        self.assertEqual(attempts["w-run"], whole_figures.ATTEMPTS)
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
        # A crash is retried once, never twice.
        self.assertEqual(self.tries["n-walk"], [1, 2])

    def test_a_painting_the_painter_refuses_is_never_sent_again(self):
        pool, report, _, _ = self.run_pool(lambda sheet, attempt: {}, refuse=("n-walk",))
        self.assertFalse((pool / "n").exists())
        self.assertEqual(report["n"]["walk"], "painting-refused")
        self.assertEqual(self.tries["n-walk"], [1])

    def test_a_crash_then_a_pass_pools_the_facing(self):
        pool, report, _, _ = self.run_pool(lambda sheet, attempt: {}, fail=("n-walk",), fail_tries=1)
        self.assertTrue((pool / "n").is_dir())
        self.assertEqual(report["n"]["walk"], "passed-2")

    def test_missing_guides_keep_the_rig_frames(self):
        pool, report, _, _ = self.run_pool(lambda sheet, attempt: {}, facings=("se", "s", "e"))
        self.assertEqual(sorted(p.name for p in pool.iterdir()), ["e", "s", "se"])


class ModerationTest(unittest.TestCase):
    def test_only_one_clear_unflagged_result_passes(self):
        self.assertTrue(whole_figures.moderation_verdict({"results": [{"flagged": False}]}))
        self.assertFalse(whole_figures.moderation_verdict({"results": [{"flagged": True}]}))
        for broken in ({}, {"results": []}, {"results": [{"flagged": "no"}]},
                       {"results": [{"flagged": False}, {"flagged": False}]}):
            with self.assertRaises(ValueError):
                whole_figures.moderation_verdict(broken)

    def test_the_painting_is_sent_as_one_image_to_the_moderation_model(self):
        png = io.BytesIO()
        Image.new("RGBA", (8, 8)).save(png, "PNG")
        body = whole_figures.moderation_body(png.getvalue())
        self.assertEqual(body["model"], "omni-moderation-latest")
        self.assertEqual(len(body["input"]), 1)
        self.assertTrue(body["input"][0]["image_url"]["url"].startswith("data:image/png;base64,"))
        with self.assertRaises(ValueError):
            whole_figures.ask_moderation(png.getvalue(), "")


class BudgetTest(unittest.TestCase):
    def test_a_render_never_sends_more_than_its_reserved_share(self):
        from unittest.mock import patch
        with TemporaryDirectory() as root:
            base = Path(root)
            write_guides(base / "guides", whole_figures.FACINGS)
            portrait = io.BytesIO()
            Image.new("RGB", (64, 64)).save(portrait, "PNG")
            sent = []

            def submit(body, api_key, operation):
                sent.append(operation)
                images, text = images_of(body)
                if len(sent) == 1:
                    self.assertEqual(images[2], whole_figures.gallery_style.reference())
                    self.assertIn("Image 3 shows four unrelated characters", text)
                return "req", edit_response(images[0])
            answer = dict(whole_figures.PASS, frames="x")
            checked = []
            with patch.object(whole_figures, "submit_edit", submit), \
                    patch.object(whole_figures, "ask_check",
                                 lambda *args, **kwargs: checked.append(kwargs.get("portrait_png")) or answer), \
                    patch.object(whole_figures, "ask_moderation", lambda *args: True):
                summary = whole_figures.run(base / "guides", portrait.getvalue(), base / "work", base / "pool", "job",
                                            "key", lambda _: None, max_edits=3)
            self.assertEqual(len(sent), 3)
            self.assertEqual(len(summary["edits"]), 3)
            # The check compares every painting with the player's portrait.
            self.assertTrue(checked and all(seen == portrait.getvalue() for seen in checked))
            # Only the paintings sent leave a submitting marker (modal_sprite_worker settles the ledger by them).
            self.assertEqual(len(list((base / "work" / "edits").glob("*/submitting"))), 3)
            for bad in (-1, whole_figures.MAX_EDITS + 1):
                with self.assertRaises(ValueError):
                    whole_figures.run(base / "guides", b"", base / "w2", base / "p2", "job", "key", max_edits=bad)


class Ledger(dict):
    """A modal.Dict stand-in."""
    def put(self, key, value):
        self[key] = value


class JobAllowanceTest(unittest.TestCase):
    """modal_sprite_worker: a job's renders share one durable allowance of whole-figure paintings."""

    def service(self):
        import modal
        from unittest.mock import patch
        with patch.dict("os.environ", SPRITE_PAINTED_COSTUMES="1"), patch.object(modal, "is_local", return_value=False):
            import modal_sprite_worker as service
        self.assertEqual(service.RENDER_FIGURE_EDITS, whole_figures.MAX_EDITS)
        return service

    def sent(self, root, count):
        for i in range(count):
            (root / "whole" / "edits" / f"s-walk-{i}").mkdir(parents=True)
            (root / "whole" / "edits" / f"s-walk-{i}" / "submitting").write_text("x")

    def test_a_job_paints_at_most_twice_over_and_an_attempt_never_twice(self):
        service, ledger = self.service(), Ledger()
        self.assertEqual(service.reserve_whole_figure_edits(ledger, "p/m", "1"), 32)
        # The same attempt again (a lost reply, a replay) paints nothing.
        self.assertEqual(service.reserve_whole_figure_edits(ledger, "p/m", "1"), 0)
        with TemporaryDirectory() as root:
            self.sent(Path(root), 20)
            service.record_whole_figure_edits(ledger, "p/m/1", Path(root))
        self.assertEqual(ledger["p/m"], {"1": 20})
        self.assertEqual(service.reserve_whole_figure_edits(ledger, "p/m", "2"), 32)
        # A render that died keeps its whole reservation counted.
        self.assertEqual(service.reserve_whole_figure_edits(ledger, "p/m", "3"), 12)
        self.assertEqual(service.reserve_whole_figure_edits(ledger, "p/m", "4"), 0)
        # Another job has its own allowance.
        self.assertEqual(service.reserve_whole_figure_edits(ledger, "p/other", "1"), 32)

    def test_an_unreadable_ledger_reserves_nothing(self):
        service = self.service()

        class Broken:
            def get(self, key):
                raise ConnectionError("modal unavailable")
        self.assertEqual(service.reserve_whole_figure_edits(Broken(), "p/m", "1"), 0)
        self.assertEqual(service.reserve_whole_figure_edits(Ledger({"p/m": "junk"}), "p/m", "1"), 0)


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
                    lambda *args: guides.append(args), [], portrait, work, Path("blender"), "job", 32))
            self.assertEqual(guides, [])
            with patch.dict("os.environ", {"OPENAI_API_KEY": "key"}):
                # The portrait cannot be read: no guides are rendered, nothing is painted, and nothing raises.
                self.assertIsNone(paint_sprite_style.whole_figure_pool(
                    lambda *args: guides.append(args), [], portrait, work, Path("blender"), "job", 32))
            self.assertEqual(guides, [])


if __name__ == "__main__":
    unittest.main()
