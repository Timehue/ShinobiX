"""New player models are delivered at 1.5x (mapWidth 1620) with a 1x tier, in the NPCs' two-tier format."""
from gzip import compress
from hashlib import sha256
from io import BytesIO
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest
from zipfile import ZipFile

from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from browser_motion import DIRECTIONS, browser_motion_objects  # noqa: E402
import player_tiers  # noqa: E402


def write(directory, data, extension):
    name = sha256(data).hexdigest() + extension
    (directory / name).write_bytes(data)
    return name


def index(directory, speeds, *, salt=b""):
    page = write(directory, b"\0" + salt, ".264")
    pose = dict(file="shared", count=1, origins=[[0, 0]], period=1)
    clips = {name: dict(pose) for name in ("idle", "walk", "run", "start-walk", "start-run", "pivot")}
    clips["walk"]["speed"], clips["run"]["speed"] = speeds
    for source, target in (("walk", "idle"), ("run", "idle"), ("walk", "run"), ("run", "walk")):
        clips[source + "-" + target] = dict(pose, source=source, target=target)
    bank = dict(clips=clips, pages={"shared": dict(file=page, frames=1, cols=1, cell=[1, 1])})
    return write(directory, compress(json.dumps(bank).encode(), compresslevel=0), ".gz")


def manifest(directory, width, *, standard=True, speeds=None):
    high = index(directory, speeds or (31 * width / 1080, 120 * width / 1080), salt=b"high")
    model = dict(format="sector-motion-v2", portraitSha256="a" * 64, mapWidth=width, heightFraction=.068,
                 directions=DIRECTIONS, styles={s: [high] * 8 for s in "ABC"})
    if standard:
        low = index(directory, (31., 120.), salt=b"low")
        model["styles1x"] = {s: [low] * 8 for s in "ABC"}
    return write(directory, json.dumps(model).encode(), ".json")[:-5]


class TwoTierManifestTest(unittest.TestCase):
    def test_a_one_and_a_half_x_figure_is_delivered_with_its_standard_tier(self):
        with TemporaryDirectory() as tmp:
            folder = Path(tmp)
            revision = manifest(folder, 1620)
            objects = browser_motion_objects(folder, revision, "a" * 64)
            header = json.loads(objects[revision + ".json"])
            self.assertIn(header["styles1x"]["A"][0], objects)
            self.assertIn(header["styles"]["A"][0], objects)
            self.assertEqual(sum(name.endswith(".264") for name in objects), 2)

    def test_a_one_and_a_half_x_figure_without_its_standard_tier_is_refused(self):
        with TemporaryDirectory() as tmp:
            folder = Path(tmp)
            with self.assertRaisesRegex(ValueError, "standard resolution"):
                browser_motion_objects(folder, manifest(folder, 1620, standard=False), "a" * 64)

    def test_speeds_must_be_in_the_delivered_map_pixels(self):
        with TemporaryDirectory() as tmp:
            folder = Path(tmp)
            with self.assertRaisesRegex(ValueError, "movement speed"):
                browser_motion_objects(folder, manifest(folder, 1620, speeds=(31., 120.)), "a" * 64)

    def test_a_1080_figure_is_checked_exactly_as_before(self):
        with TemporaryDirectory() as tmp:
            folder = Path(tmp)
            browser_motion_objects(folder, manifest(folder, 1080, standard=False), "a" * 64)
            with self.assertRaisesRegex(ValueError, "standard resolution"):
                browser_motion_objects(folder, manifest(folder, 1080), "a" * 64)


def atlas(cells, cell):
    w, h = cell
    image = Image.new("RGBA", (w * cells, h))
    for i in range(cells):
        image.paste((40 * i, 200, 90, 255), (i * w + 3, 6, i * w + w - 3, h - 2))
    data = BytesIO()
    image.save(data, "WEBP", lossless=True)
    return data.getvalue()


def high_archive(path):
    data = atlas(2, (31, 46))
    page = dict(file="s-walk.webp", cell=[31, 46], cols=2, sha256=sha256(data).hexdigest())
    walk = dict(page, count=2, period=.7, speed=46.5, origins=[[-15, -42], [-16.5, -43.5]])
    stop = dict(page, count=1, firstCell=1, period=.3, speed=46.5, target="idle", source="walk",
                maxSupportDriftPx=1.5, travel=[0., 6.], times=[0., .3], correction=[3., -1.5], origins=[[-12, -40.5]])
    bank = {"walk": walk, "brake-walk-1": stop}
    model = dict(mapWidth=1620, portrait="p" * 64, directions=DIRECTIONS, heightFraction=.068, sprintStyle="A",
                 banks=[bank] * 8, styleBBanks=[bank] * 8, styleCBanks=[bank] * 8)
    with ZipFile(path, "w") as out:
        out.writestr("roster-study.json", json.dumps(model))
        out.writestr("s-walk.webp", data)


class StandardTierTest(unittest.TestCase):
    def test_every_cell_and_pixel_measure_is_scaled_by_exactly_two_thirds(self):
        with TemporaryDirectory() as tmp:
            source, target = Path(tmp) / "high.zip", Path(tmp) / "standard.zip"
            high_archive(source)
            player_tiers.write_standard(source, target)
            with ZipFile(target) as archive:
                model = json.loads(archive.read("roster-study.json"))
                self.assertEqual(model["mapWidth"], 1080)
                walk, stop = model["banks"][0]["walk"], model["banks"][0]["brake-walk-1"]
                self.assertEqual(walk["cell"], [22, 32])  # each extent padded to a multiple of 3, then 2/3
                self.assertAlmostEqual(walk["speed"], 31)
                self.assertEqual(walk["origins"], [[-10, -28], [-11, -29]])
                self.assertEqual(stop["travel"], [0, 4])
                self.assertEqual(stop["correction"], [2, -1])
                self.assertEqual(stop["maxSupportDriftPx"], 1)
                self.assertEqual(stop["times"], [0., .3])
                self.assertEqual(walk["file"], walk["sha256"] + ".webp")
                with Image.open(BytesIO(archive.read(walk["file"]))) as image:
                    self.assertEqual(image.size, (44, 32))

    def test_a_1080_archive_is_staged_exactly_as_before(self):
        with TemporaryDirectory() as tmp:
            path = Path(tmp) / "a.zip"
            with ZipFile(path, "w") as out:
                out.writestr("roster-study.json", json.dumps({"banks": []}))
            calls = []
            result = player_tiers.stage_player(path, "b" * 32, "p" * 64, Path(tmp), "ffmpeg",
                                               lambda *args: calls.append(args) or "staged", None)
            self.assertEqual(result, "staged")
            self.assertEqual(len(calls), 1)

    def test_both_tiers_are_published_under_one_revision(self):
        with TemporaryDirectory() as tmp:
            folder = Path(tmp)
            source = folder / "high.zip"
            high_archive(source)
            widths = []

            def stage(archive, asset, portrait, content, ffmpeg):
                with ZipFile(archive) as bundle:
                    width = json.loads(bundle.read("roster-study.json"))["mapWidth"]
                widths.append(width)
                out = content / "players" / asset
                out.mkdir(parents=True)
                tier = str(width).encode()
                page = write(out, tier, ".264")
                header = dict(mapWidth=width, styles={s: [page] for s in "ABC"})
                version = write(out, json.dumps(header).encode(), ".json")[:-5]
                return dict(version=version)

            def check(directory, revision, portrait):
                return {p.name: p.read_bytes() for p in directory.iterdir() if p.is_file()}

            result = player_tiers.stage_player(source, "b" * 32, "p" * 64, folder / "out", "ffmpeg", stage, check)
            self.assertEqual(widths, [1620, 1080])
            folder = folder / "out" / "players" / ("b" * 32)
            header = json.loads((folder / (result["version"] + ".json")).read_bytes())
            self.assertEqual(sha256((folder / (result["version"] + ".json")).read_bytes()).hexdigest(), result["version"])
            self.assertEqual(header["mapWidth"], 1620)
            self.assertNotEqual(header["styles"], header["styles1x"])
            self.assertEqual({p.name for p in folder.iterdir()},
                             {result["version"] + ".json", *header["styles"]["A"], *header["styles1x"]["A"]})


if __name__ == "__main__":
    unittest.main()
