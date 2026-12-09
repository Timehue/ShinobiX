"""Planted turns over painted whole figures (player-finish/whole_figure.py).

A turn must start and end on exactly the frame each facing's idle clip shows, or render_upload_pivots.py stops the
render ("Mismatched turn registration"). Starter one (2026-12-09) had every sheet of its north-west run refused, so
north-west kept the rig's frames while north was painted, and the turn at north fell back to the rig.
"""
from importlib.util import module_from_spec, spec_from_file_location
import json
import os
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest import mock

import numpy as np
from PIL import Image

FINISH = Path(__file__).resolve().parents[1] / "player-finish"
sys.path.insert(0, str(FINISH))
VIEWS = ['s', 'se', 'e', 'ne', 'n', 'nw', 'w', 'sw']
SIZE = (40, 60)


def load():
    spec = spec_from_file_location("whole_figure_under_test", FINISH / "whole_figure.py")
    module = module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def figure(folder, name, colour):
    Image.new('RGBA', SIZE, colour).save(folder / (name + '.png'))
    (folder / (name + '.json')).write_text(json.dumps({'hip': [0.0, 0.0]}))


class TurnTest(unittest.TestCase):
    def setUp(self):
        self.tmp = TemporaryDirectory()
        pool = Path(self.tmp.name)
        for label, colour in (('n', (200, 20, 20, 255)), ('ne', (20, 20, 200, 255))):
            (pool / label).mkdir()
            for name in ('idle-00', 'walk-00', 'run-00'):
                figure(pool / label, name, colour)
        # North-west: every sheet refused, so no figures at all. West: only its standing and walking figures passed.
        (pool / 'w').mkdir()
        figure(pool / 'w', 'idle-00', (20, 200, 20, 255))
        figure(pool / 'w', 'walk-00', (20, 200, 20, 255))
        patch = mock.patch.dict(os.environ, {'SHINOBIX_WHOLE_FIGURES': str(pool)})
        patch.start()
        self.addCleanup(patch.stop)
        self.addCleanup(self.tmp.cleanup)
        self.whole = load()
        self.rig = Image.new('RGBA', SIZE, (128, 128, 128, 255))

    def idle(self, label):
        """The frame swap() packs for the facing's standing pose."""
        return self.whole.swap(label, {'prefix': 'idle-00', 'gait': 'idle', 'pose': {'hip': [0.0, 0.0]}}, self.rig)

    def test_a_turn_at_each_facing_is_that_facings_idle_frame(self):
        for view, label in enumerate(VIEWS):
            turned = self.whole.turn(VIEWS, float(view), self.rig)
            self.assertEqual(turned.tobytes(), self.idle(label).tobytes(), label)

    def test_a_painted_facing_beside_an_unpainted_one_still_ends_on_its_own_figure(self):
        north = self.whole.turn(VIEWS, 4.0, self.rig)
        self.assertEqual(north.getpixel((5, 5)), (200, 20, 20, 255))
        self.assertEqual(self.whole.turn(VIEWS, 5.0, self.rig).tobytes(), self.rig.tobytes())

    def test_a_turn_towards_an_unpainted_facing_dissolves_into_the_rig(self):
        red = np.array([200, 20, 20])
        grey = np.array([128, 128, 128])
        previous = None
        for part in (0.1, 0.5, 0.9):
            pixel = np.array(self.whole.turn(VIEWS, 4 + part, self.rig).getpixel((5, 5))[:3])
            travelled = np.linalg.norm(pixel - red) / np.linalg.norm(grey - red)
            self.assertTrue(0 < travelled < 1)
            if previous is not None:
                self.assertGreater(travelled, previous)
            previous = travelled

    def test_two_painted_facings_still_dissolve_figure_to_figure(self):
        pixel = self.whole.turn(VIEWS, 3.5, self.rig).getpixel((5, 5))
        self.assertEqual(pixel[3], 255)
        self.assertTrue(20 < pixel[0] < 200 and 20 < pixel[2] < 200)
        self.assertEqual(pixel[1], 20)


if __name__ == "__main__":
    unittest.main()
