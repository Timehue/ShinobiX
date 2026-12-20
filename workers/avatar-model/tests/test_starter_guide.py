"""The starter-guide option: the painter repaints the painted starter's own walk and run frames."""
import base64
from io import BytesIO
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import portrait_frames as frames
import portrait_painter as painter
import whole_figures as figures

SHEETS = ("base", "w-walk", "w-run", "s-walk")


def review(body):
    """Every still check passes, and every limb score reports a frozen arm."""
    schema = body["text"]["format"]["schema"]
    count = int(body["instructions"].split("backdrop. ")[1].split(" frames")[0])
    result = dict(figures.PASS, frames="game character", hands=[2] * count, head_aligned=True)
    if "outfit" in schema["required"]:
        result["outfit"] = "match"
    if "views" in schema["required"]:
        name = next((key for key in SHEETS if key != "base" and (
            painter.starter_direction(key) in body["instructions"] or painter.direction(key) in body["instructions"])),
            "base")
        result["views"] = {f"pose{i+1}": v for i, v in enumerate(painter.expected_views(name))}
    if "stride" in schema["required"]:
        result["walk_posture"] = {f"pose{i}": "balanced" for i in range(1, 9)}
        result["stride"] = "natural"
        result["walk_order"] = []
    for track in ("swing", "right_swing", "left_ankle", "left_thigh"):
        if track in schema["required"]:
            result[track] = [0] * 8
    return result


class StarterGuide(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.images = {k: frames.png(v) for k, v in frames.guides().items()}

    def test_every_view_has_eight_separate_starter_poses_for_walk_and_run(self):
        for view in frames.VIEWS:
            for gait in ("walk", "run"):
                with Image.open(BytesIO(frames.starter_guide(view, gait))) as sheet:
                    self.assertEqual((sheet.size, sheet.mode), ((1024, 512), "RGBA"))
                    for cell in figures._cells(sheet, 4, 2):
                        box = cell.getchannel("A").point(lambda a: 255 if a >= 80 else 0).getbbox()
                        self.assertIsNotNone(box, (view, gait))
                        # A whole figure with clear space on every side of its cell.
                        self.assertGreater(box[3] - box[1], 120)
                        self.assertTrue(box[0] > 8 and box[1] > 8 and box[2] < 248 and box[3] < 248, (view, gait, box))

    def paint_all(self, starter):
        bodies, leads, reads = {}, [], []

        def paint(name, attempt, body, *, size):
            bodies[name] = json.loads(body)
            return self.images[name]

        def lead(view, sheet):
            leads.append(view)
            return "opposite"

        def read(view, sheet):
            reads.append(view)
            return None

        with TemporaryDirectory() as tmp, patch.object(painter, "SHEETS", SHEETS):
            painter.draw_set(self.images["base"], None, paint, review, lambda _: True, None, 8,
                             trial_review=Path(tmp), movement_preview=True, arm_check=lead, pose_check=read,
                             starter=starter)
            approved = sorted(p.name for p in Path(tmp).iterdir())
        return bodies, leads, reads, approved

    def test_the_painter_edits_the_starter_frames_and_only_the_side_arms_are_asked(self):
        bodies, leads, reads, approved = self.paint_all(True)
        for name in ("w-walk", "w-run", "s-walk"):
            guide = "data:image/png;base64," + base64.b64encode(frames.starter_guide(*name.split("-"))).decode("ascii")
            self.assertEqual(bodies[name]["images"][0]["image_url"], guide, name)
            prompt = bodies[name]["prompt"]
            self.assertIn("DIFFERENT character", prompt)
            self.assertIn("copied pose for pose", prompt)
            # Nothing written for the mannequin reaches the painter.
            for word in ("mannequin", "Blue", "blue in the guide", "red in the guide"):
                self.assertNotIn(word, prompt, name)
        self.assertNotIn("DIFFERENT character", bodies["base"]["prompt"])
        # The frozen limb scores do not reject a faithful copy of the starter's low arms.
        self.assertEqual(approved, ["s-walk.png", "w-run.png", "w-walk.png"])
        self.assertEqual(set(leads), {"w"})
        self.assertEqual(reads, [])

    def test_without_the_option_the_mannequin_and_every_arm_question_remain(self):
        bodies, leads, reads, _ = self.paint_all(False)
        self.assertIn("mannequins", bodies["w-walk"]["prompt"])
        self.assertNotIn("DIFFERENT character", bodies["w-walk"]["prompt"])
        self.assertEqual(set(leads), {"w", "s"})
        self.assertIn("w", reads)


if __name__ == "__main__":
    unittest.main()
