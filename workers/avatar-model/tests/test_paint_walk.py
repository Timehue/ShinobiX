"""The painted walk's clip timing (player-finish/painted_walk.py): every clip meets the steady walk on the
walk's own frame at full weight, and the walking arm hands over to the running one as the fist closes."""
from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path
import sys
import unittest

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


if __name__ == "__main__":
    unittest.main()
