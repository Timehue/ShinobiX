"""The painted walk's clip timing (player-finish/painted_walk.py): every clip meets the steady walk on the
walk's own frame at full weight, and the walking arm hands over to the running one as the fist closes."""
from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path
import sys
import unittest

import numpy as np

FINISH = Path(__file__).resolve().parents[1] / "player-finish"
sys.path.insert(0, str(FINISH))
spec = spec_from_file_location("painted_walk", FINISH / "painted_walk.py")
painted_walk = module_from_spec(spec)
spec.loader.exec_module(painted_walk)

PERIOD = 1.2


def keys(grips, step=.05):
    return [{"time": i * step, "grip": g} for i, g in enumerate(grips)]


class ClipDriveTest(unittest.TestCase):
    def setUp(self):
        self.clips = {
            # Walk to run: leaves the walk at frame 16 with an open hand, ends in a closed fist.
            "change-walk-16": {"entryGait": "walk", "entry": 16, "target": "run",
                               "keys": keys([0., 0., .5, 1., 1.])},
            # Run to walk: arrives on walk frame 40 with the hand open again.
            "change-run-9": {"entryGait": "run", "entry": 9, "target": "walk", "exitFrame": 40,
                             "keys": keys([1., .6, .2, 0., 0.])},
            # A stop out of the walk-to-run change, entered on its third key.
            "stop-change-walk-16-2": {"source": "change-walk-16", "entry": 2, "target": "idle",
                                      "keys": keys([.5, .2, 0.])},
            "stop-walk-8": {"source": "walk", "entry": 8, "target": "idle", "keys": keys([0., 0., 0.])},
        }
        self.drive = painted_walk.clip_drive(self.clips, PERIOD)

    def test_a_clip_out_of_the_walk_starts_on_its_frame_at_full_weight(self):
        self.assertEqual(self.drive["change-walk-16"][0], (16 / 64, 1.))
        self.assertEqual(self.drive["stop-walk-8"][0], (8 / 64, 1.))

    def test_a_clip_into_the_walk_ends_on_its_exit_frame_at_full_weight(self):
        phase, weight = self.drive["change-run-9"][-1]
        self.assertAlmostEqual(phase, 40 / 64)
        self.assertEqual(weight, 1.)

    def test_a_closed_fist_never_carries_the_walking_arm(self):
        for gait, clip in self.clips.items():
            for (_, weight), key in zip(self.drive[gait], clip["keys"]):
                if key["grip"] >= 1:
                    self.assertEqual(weight, 0., gait)
                self.assertLessEqual(weight, 1 - key["grip"] + 1e-12, gait)

    def test_a_half_closed_fist_halves_the_walking_arm(self):
        clip = self.clips["change-walk-16"]
        u = (clip["keys"][2]["time"] - clip["keys"][0]["time"]) / (clip["keys"][-1]["time"] - clip["keys"][0]["time"])
        self.assertAlmostEqual(self.drive["change-walk-16"][2][1], (1 - painted_walk.smooth(u)) * .5)

    def test_a_chained_stop_starts_from_the_weight_its_source_frame_played(self):
        self.assertEqual(self.drive["stop-change-walk-16-2"][0][1], self.drive["change-walk-16"][2][1])
        self.assertGreater(self.drive["stop-change-walk-16-2"][0][1], 0.)
        self.assertAlmostEqual(self.drive["stop-change-walk-16-2"][0][0], self.drive["change-walk-16"][2][0])

    def test_the_walk_phase_keeps_running_through_a_clip(self):
        phases = [phase for phase, _ in self.drive["change-walk-16"]]
        for a, b in zip(phases, phases[1:]):
            self.assertAlmostEqual(b - a, .05 / PERIOD)


class FlatProjection:
    """A stand-in for the game camera: rig x (out to the left) to screen x mirrored, z up to y down."""
    @staticmethod
    def project(v, theta, squash):
        return np.array([-v[0] - .3 * v[1], -v[2]])


class NearSideTest(unittest.TestCase):
    """Southeast: the near (right) arm's fist stays on its own side of the torso."""
    START = np.array([1., 0.])

    def setUp(self):
        walk = painted_walk.ViewWalk.__new__(painted_walk.ViewWalk)
        walk.view, walk.theta, walk.near = 1, np.pi / 4, 0
        walk.lengths = np.array([1., 1.])
        walk.cfg = {"shoulders": {1: [[1., 0.], [-1., 0.]]}}
        self.walk = walk

    def side(self, moved):
        return float(self.START[0] + np.asarray(moved)[:, 0].sum())

    def test_a_fist_swinging_across_the_belly_is_held_on_its_side(self):
        moved = np.array([[-.5, .87], [-.8, .6]])
        self.assertLess(self.side(moved), 0)
        kept = self.walk._near_side(moved, self.START, -1, FlatProjection)
        self.assertGreaterEqual(self.side(kept), painted_walk.NEAR_SIDE - 1e-3)
        # The arm keeps its lengths and its up-down travel.
        np.testing.assert_allclose(np.linalg.norm(kept, axis=1), np.linalg.norm(moved, axis=1))
        self.assertGreater(kept[:, 1].sum(), .9 * moved[:, 1].sum())

    def test_a_fist_on_its_own_side_is_left_alone(self):
        moved = np.array([[.1, .99], [.05, 1.]])
        np.testing.assert_array_equal(self.walk._near_side(moved, self.START, -1, FlatProjection), moved)

    def test_a_running_fist_on_the_sternum_is_drawn_on_its_side(self):
        # The run's raised lead fist: the elbow below the shoulder, the fist back up across the middle.
        chain = np.array([[1., 0.], [.7, .95], [-.1, .4]])
        kept, angle = self.walk.drawn_near_side(0, chain, .3)
        self.assertGreaterEqual(kept[-1, 0], painted_walk.NEAR_SIDE - 1e-3)
        np.testing.assert_allclose(np.linalg.norm(np.diff(kept, axis=0), axis=1),
                                   np.linalg.norm(np.diff(chain, axis=0), axis=1))
        np.testing.assert_array_equal(kept[0], chain[0])
        # The glove turns as far as its forearm did.
        old, new = chain[2] - chain[1], kept[2] - kept[1]
        self.assertAlmostEqual(angle - .3, np.arctan2(new[1], new[0]) - np.arctan2(old[1], old[0]))
        # The fist still rises: it ends above the elbow.
        self.assertLess(kept[2, 1], kept[1, 1])

    def test_only_the_near_arm_of_a_front_oblique_is_moved(self):
        chain = np.array([[1., 0.], [.7, .95], [-.1, .4]])
        for view, index in ((1, 1), (2, 0), (0, 0)):
            self.walk.view = view
            kept, angle = self.walk.drawn_near_side(index, chain, .3)
            self.assertIs(kept, chain)
            self.assertEqual(angle, .3)

    def test_a_drawn_fist_on_its_own_side_is_left_alone(self):
        chain = np.array([[1., 0.], [1.1, 1.], [1.2, 1.9]])
        kept, angle = self.walk.drawn_near_side(0, chain, .3)
        np.testing.assert_array_equal(kept, chain)
        self.assertEqual(angle, .3)


if __name__ == "__main__":
    unittest.main()
