"""The measured limb checks (player-finish/limb_check.py) on drawn test frames: each break is found
where it is drawn and not where it is not, and a check never raises into a job."""
from importlib.util import module_from_spec, spec_from_file_location
import io
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
from types import SimpleNamespace
import unittest
import zipfile

import cv2
import numpy as np
from PIL import Image

FINISH = Path(__file__).resolve().parents[1] / "player-finish"
sys.path.insert(0, str(FINISH))


def load(name):
    spec = spec_from_file_location(name, FINISH / f"{name}.py")
    module = module_from_spec(spec)
    sys.modules[name] = module
    spec.loader.exec_module(module)
    return module


painted_walk = load("painted_walk")
limb_check = load("limb_check")

W, H = 220, 300
CLOTH, HOLE = (225, 222, 215), (40, 44, 52)


def torso(left=50, right=150, top=20, bottom=280, hole=None):
    """A light coat's torso layer, with a dark painted opening at hole=(x, y) when given."""
    rgba = np.zeros((H, W, 4), np.uint8)
    rgba[top:bottom, left:right] = CLOTH + (255,)
    if hole is not None:
        mask = np.zeros((H, W), np.uint8)
        cv2.ellipse(mask, hole, (6, 10), 0, 0, 360, 1, -1)
        rgba[mask.astype(bool), :3] = HOLE
    return rgba


def arm(chain, thickness=10):
    """An arm layer drawn along a [shoulder, elbow, hand] chain."""
    rgba = np.zeros((H, W, 4), np.uint8)
    for a, b in zip(chain, chain[1:]):
        cv2.line(rgba, tuple(map(int, a)), tuple(map(int, b)), (150, 90, 60, 255), thickness)
    return rgba


def frame(view, body, layers, chains, depth=0.):
    """frame_findings' inputs: arms {i: (layer, field)} with layers {i: (rgba, field value)}."""
    arms = {i: (Image.fromarray(rgba), np.full((H, W), value)) for i, (rgba, value) in layers.items()}
    return limb_check.frame_findings(view, Image.fromarray(body), arms, chains, np.full((H, W), depth))


def codes(found):
    return [item['code'] for item in found['breaks']]


# A far arm well clear of everything, so each test reads one arm.
FAR = [(200, 40), (200, 70), (200, 100)]


class OpenArmholeTest(unittest.TestCase):
    """View 2 (east): the near arm (index 0) must cover the coat's painted opening."""
    HOLE = (75, 125)

    def setUp(self):
        self.body = torso(hole=self.HOLE)
        found = painted_walk.armhole(self.body, 2)
        self.assertIsNotNone(found, "the test coat's opening must be found")
        painted_walk._ACTIVE = SimpleNamespace(view=2, opening=found[0])

    def tearDown(self):
        painted_walk._ACTIVE = None

    def test_a_sleeve_beside_the_opening_leaves_it_open(self):
        near = [(120, 70), (125, 140), (125, 200)]
        found = frame(2, self.body, {0: (arm(near), 1.), 1: (arm(FAR), 1.)}, {0: near, 1: FAR})
        self.assertIn('open-armhole', codes(found))
        self.assertLess(found['armholeCover'], limb_check.ARMHOLE_COVER)

    def test_a_sleeve_seated_in_the_opening_covers_it(self):
        near = [self.HOLE, (78, 190), (80, 250)]
        found = frame(2, self.body, {0: (arm(near, 24), 1.), 1: (arm(FAR), 1.)}, {0: near, 1: FAR})
        self.assertNotIn('open-armhole', codes(found))
        self.assertGreaterEqual(found['armholeCover'], limb_check.ARMHOLE_COVER)

    def test_a_sleeve_drawn_behind_the_coat_does_not_cover_it(self):
        near = [self.HOLE, (78, 190), (80, 250)]
        found = frame(2, self.body, {0: (arm(near, 24), -1.), 1: (arm(FAR), 1.)}, {0: near, 1: FAR})
        self.assertIn('open-armhole', codes(found))

    def test_a_coat_painted_without_an_opening_is_not_judged(self):
        # A dark fold found in one frame is not an opening unless the walk found one in the painting.
        painted_walk._ACTIVE = SimpleNamespace(view=2, opening=None)
        near = [(120, 70), (125, 140), (125, 200)]
        found = frame(2, self.body, {0: (arm(near), 1.), 1: (arm(FAR), 1.)}, {0: near, 1: FAR})
        self.assertNotIn('open-armhole', codes(found))
        self.assertNotIn('armholeCover', found)


class HandAcrossTest(unittest.TestCase):
    """View 1 (south-east): the near hand (index 0, its shoulder right of centre) stays on its side."""

    def test_a_fist_on_the_belly_is_found(self):
        near = [(140, 70), (135, 140), (100, 190)]
        found = frame(1, torso(), {0: (arm(near), 1.), 1: (arm(FAR), 1.)}, {0: near, 1: FAR})
        self.assertIn('hand-across', codes(found))
        self.assertLess(found['handAcross'], limb_check.HAND_ACROSS)

    def test_a_fist_on_its_own_side_is_not(self):
        near = [(140, 70), (142, 140), (140, 190)]
        found = frame(1, torso(), {0: (arm(near), 1.), 1: (arm(FAR), 1.)}, {0: near, 1: FAR})
        self.assertNotIn('hand-across', codes(found))
        self.assertGreater(found['handAcross'], .7)

    def test_only_the_front_obliques_are_judged(self):
        near = [(140, 70), (135, 140), (100, 190)]
        found = frame(2, torso(), {0: (arm(near), 1.), 1: (arm(FAR), 1.)}, {0: near, 1: FAR})
        self.assertNotIn('hand-across', codes(found))


class ForearmAndSplitTest(unittest.TestCase):
    # A narrow torso, so an arm drawn behind it shows only its forearm past the right edge.
    BODY = dict(left=50, right=120)
    OUT = [(100, 60), (100, 120), (170, 120)]

    def test_a_sideways_forearm_with_its_upper_arm_hidden_is_found(self):
        found = frame(0, torso(**self.BODY), {0: (arm(self.OUT), -1.), 1: (arm(FAR), 1.)}, {0: self.OUT, 1: FAR})
        self.assertIn('floating-forearm', codes(found))
        start, shown = found['armVisible']['0']
        self.assertGreaterEqual(start, limb_check.FOREARM_START)
        self.assertGreaterEqual(shown, limb_check.FOREARM_SHOWN)

    def test_the_same_arm_drawn_in_front_is_whole(self):
        found = frame(0, torso(**self.BODY), {0: (arm(self.OUT), 1.), 1: (arm(FAR), 1.)}, {0: self.OUT, 1: FAR})
        self.assertNotIn('floating-forearm', codes(found))
        self.assertEqual(found['armVisible']['0'][0], 0.)

    def test_a_forearm_hanging_below_a_coat_shoulder_is_not_found(self):
        down = [(115, 60), (115, 150), (128, 290)]
        found = frame(0, torso(left=50, right=120, bottom=200), {0: (arm(down), -1.), 1: (arm(FAR), 1.)},
                      {0: down, 1: FAR})
        self.assertNotIn('floating-forearm', codes(found))

    def test_a_hand_drawn_apart_from_its_arm_is_found(self):
        split = arm([(160, 40), (160, 90), (160, 130)])
        cv2.circle(split, (165, 170), 6, (150, 90, 60, 255), -1)
        found = frame(0, torso(), {0: (split, 1.), 1: (arm(FAR), 1.)},
                      {0: [(160, 40), (160, 90), (165, 170)], 1: FAR})
        self.assertIn('arm-split', codes(found))

    def test_a_whole_arm_is_not_split(self):
        found = frame(0, torso(), {0: (arm(self.OUT), 1.), 1: (arm(FAR), 1.)}, {0: self.OUT, 1: FAR})
        self.assertNotIn('arm-split', codes(found))


def legs(knee_y=0., shin=.5):
    """A standing pair of legs in rig space (z up, facing -y); knee_y moves both knees along y, so a
    negative one bends them forward and a positive one backward."""
    pose = {}
    for side, x in (('l', .1), ('r', -.1)):
        pose['thigh_' + side] = np.array([x, 0., 1.])
        pose['calf_' + side] = np.array([x, knee_y, .5])
        pose['foot_' + side] = np.array([x, 0., .5 - shin])
    return pose


class LegTest(unittest.TestCase):
    REST = legs(-.02)

    def test_a_knee_bent_backward_is_found_and_the_folded_one_is_not(self):
        player_finish = load("player_finish")
        bent = legs(.08)
        found = limb_check.leg_findings(bent, self.REST)
        self.assertEqual(sorted(item['leg'] for item in found if item['code'] == 'knee-backward'), ['l', 'r'])
        # player_finish's fix for a backward knee clears the finding (same measure, same sign).
        folded = player_finish.forward_knee_pose(bent)
        self.assertEqual([item for item in limb_check.leg_findings(folded, self.REST)
                          if item['code'] == 'knee-backward'], [])

    def test_a_straight_leg_passes(self):
        self.assertEqual(limb_check.leg_findings(self.REST, self.REST), [])

    def test_a_stretched_shin_is_found(self):
        found = limb_check.leg_findings(legs(-.02, .55), self.REST)
        self.assertEqual({(item['leg'], item['segment']) for item in found if item['code'] == 'leg-stretch'},
                         {('l', 'shin'), ('r', 'shin')})

    def test_a_shin_within_the_allowance_passes(self):
        found = limb_check.leg_findings(legs(-.02, .51), self.REST)
        self.assertEqual([item for item in found if item['code'] == 'leg-stretch'], [])


class PathTest(unittest.TestCase):
    def circle(self, count=16, radius=10.):
        return [{'hands': {'0': [100 + radius * np.cos(t), 100 + radius * np.sin(t)]}}
                for t in np.linspace(0, 2 * np.pi, count, endpoint=False)]

    def test_a_smooth_swing_has_no_jump(self):
        self.assertEqual(limb_check.path_findings(self.circle(), True), [])

    def test_a_hand_that_leaps_is_found_on_its_frame(self):
        frames = self.circle()
        frames[5]['hands']['0'] = [160., 100.]
        jumps = limb_check.path_findings(frames, True)
        self.assertIn(4, [item['frame'] for item in jumps])
        self.assertTrue(all(item['code'] == 'hand-jump' for item in jumps))

    def test_a_one_way_clip_does_not_wrap(self):
        # The last frame of a stop is far from its first; only a loop joins them.
        frames = [{'hands': {'0': [100. + 2 * i, 100.]}} for i in range(12)]
        self.assertEqual(limb_check.path_findings(frames, False), [])
        self.assertTrue(limb_check.path_findings(frames, True))

    def test_view_report_names_each_break_by_its_frame(self):
        rest = legs(-.02)
        rows = [dict(prefix=f'walk-{i:02}', gait='walk', pose=rest,
                     limbCheck={'breaks': [{'code': 'hand-across', 'arm': 0}] if i == 3 else [], 'hands': {}})
                for i in range(6)]
        rows[1]['pose'] = legs(.08)
        report = limb_check.view_report(1, rows, rest)
        self.assertEqual(report['frames'], 6)
        found = {(item['code'], item['frame']) for item in report['breaks']}
        self.assertIn(('hand-across', 'walk-03'), found)
        self.assertIn(('knee-backward', 'walk-01'), found)


class DeliveredFrameTest(unittest.TestCase):
    def test_a_loose_speck_is_counted_and_a_touching_one_is_not(self):
        cell = np.zeros((60, 40, 4), np.uint8)
        cell[10:50, 10:30] = (200, 200, 200, 255)
        self.assertEqual(limb_check.loose_pieces(cell), 0)
        cell[30:32, 31:33] = (200, 200, 200, 255)  # across a one-pixel crack
        self.assertEqual(limb_check.loose_pieces(cell), 0)
        cell[5:8, 35:38] = (200, 200, 200, 255)  # nine pixels well apart
        self.assertEqual(limb_check.loose_pieces(cell), 9)

    def test_a_style_summary_lists_breaks_by_facing_and_loose_cells(self):
        with TemporaryDirectory() as folder:
            root = Path(folder)
            model = root / 'model'
            for name, breaks in (('se', [{'code': 'hand-across', 'frame': 'walk-30'},
                                         {'code': 'hand-across', 'frame': 'walk-34'}]), ('s', [])):
                (model / name).mkdir(parents=True)
                (model / name / 'limb-check.json').write_text(json.dumps({'view': 1, 'frames': 64, 'breaks': breaks}))
            sheet = np.zeros((60, 80, 4), np.uint8)
            sheet[10:50, 10:30] = 255  # cell 0: whole
            sheet[10:50, 50:70] = 255  # cell 1: whole, plus a speck
            sheet[2:5, 74:77] = 255
            page = io.BytesIO()
            Image.fromarray(sheet).save(page, 'PNG')
            archive = root / 'style.zip'
            with zipfile.ZipFile(archive, 'w') as out:
                out.writestr('se-walk.png', page.getvalue())
                out.writestr('roster-study.json', json.dumps({'banks': [
                    {'walk': {'file': 'se-walk.png', 'cell': [40, 60], 'cols': 2, 'firstCell': 0, 'count': 2}}]}))
            summary = limb_check.summary(model, archive)
        self.assertEqual(summary['facings']['se'], {'frames': 64, 'breaks': {'hand-across': ['walk-30', 'walk-34']}})
        self.assertEqual(summary['facings']['s']['breaks'], {})
        self.assertEqual(summary['loosePieces'], ['se/walk-01'])
        self.assertEqual(summary['breaks'], 3)


class NeverFailsTest(unittest.TestCase):
    def test_a_check_that_errors_is_reported_not_raised(self):
        found = limb_check.measure(1, None, {}, {}, None)
        self.assertEqual(found['breaks'], [])
        self.assertIn('error', found)
        self.assertIn('error', limb_check.report(1, [{'gait': 'walk'}], {}))
        self.assertIn('error', limb_check.summary('no-such-folder', 'no-such.zip'))

    def test_an_empty_frame_has_no_findings(self):
        empty = np.zeros((H, W, 4), np.uint8)
        found = frame(1, empty, {0: (empty, 0.), 1: (empty, 0.)}, {0: FAR, 1: FAR})
        self.assertEqual(found['breaks'], [])


if __name__ == "__main__":
    unittest.main()
