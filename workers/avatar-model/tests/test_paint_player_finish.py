"""New player models: arms hang beside the body and reach a little further, painted parts are
repainted crisply, and sprite pages are encoded at the painted NPCs' CRF (player-finish/)."""
from importlib.util import module_from_spec, spec_from_file_location
from io import BytesIO
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest
from zipfile import ZipFile

import cv2
import numpy as np
from PIL import Image, ImageFilter

WORKER = Path(__file__).resolve().parents[1]
FINISH = WORKER / "player-finish"
spec = spec_from_file_location("player_finish", FINISH / "player_finish.py")
player_finish = module_from_spec(spec)
spec.loader.exec_module(player_finish)
sys.path.insert(0, str(WORKER))
from avatar_worker import motion_encoder  # noqa: E402

LENGTH = 160.


def body_part(half_width=60., top=0., bottom=500.):
    """A plain rectangular torso part centred on x = 0, in rig units (1 texture px = 1 unit)."""
    width = int(2 * half_width)
    texture = Image.new("RGBA", (width, int(bottom - top)), (80, 60, 60, 255))
    return dict(texture=texture, box=[-half_width, top, half_width, bottom])


def arm_part(half_width=12.):
    width = int(2 * half_width)
    texture = Image.new("RGBA", (width, 200), (40, 40, 90, 255))
    return dict(texture=texture, box=[-half_width, 0, half_width, 200], joints=[[0, 10], [0, 100], [0, 190]])


class Renderer:
    def __init__(self, views):
        self.cast = {"avatar": views}


def marked(view=0, index=0, body_half=60., arm_half=12.):
    parts = {"body": body_part(body_half), "arm0": arm_part(arm_half), "arm1": arm_part(arm_half)}
    views = [dict(parts) if v == view else {"body": body_part(body_half), "arm0": arm_part(arm_half),
                                            "arm1": arm_part(arm_half)} for v in range(8)]
    player_finish.fit_arms(Renderer(views), "avatar", {"archetype": "male-coat"})
    return views[view]["arm" + str(index)]


def hanging(index=0, out=.25, x0=70.):
    """Shoulder, elbow, wrist hanging down and splayed outward by `out` arm lengths at the hand."""
    side = -1 if index == 0 else 1
    shoulder = np.array([side * x0, 200.])
    hand = shoulder + [side * out * LENGTH, np.sqrt(LENGTH**2 - (out * LENGTH)**2)]
    return np.array([shoulder, (shoulder + hand) / 2, hand])


def inner_gap(part, chain, index, joint, below):
    half = part["_armHalfWidth"][1 if joint == 2 else 0]
    return player_finish._gap(part, chain[joint], index, half, below)


class ArmFitTest(unittest.TestCase):
    def test_unmarked_parts_and_stocky_builds_are_untouched(self):
        chain = hanging()
        self.assertIs(player_finish.fitted_chain({"texture": None}, chain), chain)
        views = [{"body": body_part(), "arm0": arm_part(), "arm1": arm_part()} for _ in range(8)]
        player_finish.fit_arms(Renderer(views), "avatar", {"archetype": "stocky-biped"})
        self.assertFalse(any("_playerArm" in v["arm0"] for v in views))

    def test_reach_lengthens_both_segments_within_ten_percent_and_keeps_the_shoulder(self):
        self.assertLessEqual(player_finish.ARM_REACH, 1.10)
        # A side view never moves sideways, so only the reach and a small settle apply.
        part = marked(view=2)
        chain = hanging(out=0.)
        result = player_finish.fitted_chain(part, chain)
        self.assertEqual(result[0, 0], chain[0, 0])
        self.assertLess(result[0, 1] - chain[0, 1], .01 * LENGTH)
        before = np.linalg.norm(np.diff(chain, axis=0), axis=1)
        after = np.linalg.norm(np.diff(result, axis=0), axis=1)
        np.testing.assert_allclose(after / before, player_finish.ARM_REACH, rtol=.03)
        np.testing.assert_allclose(result[:, 0], chain[:, 0] * 1, atol=1e-9)

    def test_a_splayed_arm_comes_in_but_keeps_a_visible_gap(self):
        for index in (0, 1):
            part = marked(index=index)
            chain = hanging(index=index, out=.30)
            reached = chain.copy()
            reached[1:] = reached[0] + np.cumsum(np.diff(chain, axis=0) * player_finish.ARM_REACH, axis=0)
            result = player_finish.fitted_chain(part, chain)
            inward = 1 if index == 0 else -1
            self.assertGreater(inward * (result[2, 0] - reached[2, 0]), 1.)
            length = np.linalg.norm(np.diff(reached, axis=0), axis=1).sum()
            gap = inner_gap(part, result, index, 2, player_finish.HAND_SPAN * length)
            self.assertGreaterEqual(gap, player_finish.KEEP_GAP[1] * length - 1e-6)
            self.assertEqual(result[0, 0], chain[0, 0])

    def test_an_arm_already_beside_the_body_is_not_pulled_into_it(self):
        # Shoulder socket on the torso edge, hanging straight: the hand already sits close.
        part = marked(index=0)
        chain = hanging(index=0, out=0., x0=60. + 12. + 4.)
        result = player_finish.fitted_chain(part, chain)
        np.testing.assert_allclose(result[:, 0], chain[:, 0], atol=1e-9)

    def test_the_hang_never_exceeds_the_bandit_refit(self):
        part = marked(index=0, body_half=10.)
        chain = hanging(index=0, out=.30)
        result = player_finish.fitted_chain(part, chain)
        reached = chain.copy()
        reached[1:] = reached[0] + np.cumsum(np.diff(chain, axis=0) * player_finish.ARM_REACH, axis=0)
        length = np.linalg.norm(np.diff(reached, axis=0), axis=1).sum()
        moved = result[:, 0] - reached[:, 0]
        self.assertTrue(np.all(moved <= np.array(player_finish.HANG_INWARD) * length + 1e-9))


def degrees(chain):
    delta = np.diff(np.asarray(chain, float), axis=0)
    return [np.degrees(np.arctan2(d[0], d[1])) for d in delta]


def rotated(chain, upper, fore):
    """The same arm with its upper arm and forearm turned by extra degrees (a swing)."""
    chain = np.asarray(chain, float)
    angles, lengths = degrees(chain), np.linalg.norm(np.diff(chain, axis=0), axis=1)
    out = [chain[0]]
    for angle, length in zip((angles[0] + upper, angles[1] + upper + fore), lengths):
        out.append(out[-1] + length * np.array([np.sin(np.radians(angle)), np.cos(np.radians(angle))]))
    return np.array(out)


def kinked(index=0):
    """The template's rest arm seen from the front: upper arm 30 degrees out, forearm back to 5."""
    side = -1 if index == 0 else 1
    return rotated(np.array([[side * 70., 200.], [side * 70., 280.], [side * 70., 360.]]), side * 30., -side * 25.)


class PoseRenderer:
    """Stands in for the sprite renderer: drawing a pose sends each arm's chain through hung_chain."""

    def __init__(self, rest_chains):
        self.rest = "rest"
        self.cast = {"avatar": [{"body": body_part(), "arm0": arm_part(), "arm1": arm_part()} for _ in range(8)]}
        self.rest_chains, self.drawn = rest_chains, []

    def render(self, name, view, pose, *args, **kwargs):
        chains = self.rest_chains[view] if pose == "rest" else pose
        self.drawn.append([player_finish.hung_chain(self.cast[name][view]["arm" + str(i)], chains[i]) for i in (0, 1)])
        return self.drawn[-1]


def hung_renderer():
    rests = [[kinked(0), kinked(1)] for _ in range(8)]
    renderer = PoseRenderer(rests)
    player_finish.fit_arms(renderer, "avatar", {"archetype": "male-coat"})
    return renderer, rests


class ArmHangTest(unittest.TestCase):
    def test_unmarked_parts_are_untouched(self):
        chain = kinked()
        self.assertIs(player_finish.hung_chain({"texture": None}, chain), chain)

    def test_a_standing_arm_hangs_at_the_reference_angles_in_every_view(self):
        renderer, rests = hung_renderer()
        for view in range(8):
            drawn = renderer.render("avatar", view, "rest")
            for index in (0, 1):
                np.testing.assert_allclose(degrees(drawn[index]), player_finish._hang_target(view, index), atol=1e-6)
                # The reach is kept (the hang above trims a front view's segments by a few percent).
                np.testing.assert_allclose(np.linalg.norm(np.diff(drawn[index], axis=0), axis=1).sum(),
                                           np.linalg.norm(np.diff(rests[view][index], axis=0), axis=1).sum()
                                           * player_finish.ARM_REACH, rtol=.03)
                # The shoulder never moves sideways and settles by under 1% of the arm (HANG_DROP).
                self.assertEqual(drawn[index][0][0], rests[view][index][0][0])
                self.assertLess(abs(drawn[index][0][1] - rests[view][index][0][1]), .01 * 170)

    def test_the_front_view_opens_out_from_the_elbow_and_the_side_view_hangs_down(self):
        renderer, _ = hung_renderer()
        front = renderer.render("avatar", 0, "rest")
        upper, fore = degrees(front[0])
        self.assertLess(fore, upper)  # arm 0 opens further out (negative x) below the elbow
        self.assertLess(abs(upper), 30 - 15)
        side = renderer.render("avatar", 2, "rest")
        upper, fore = degrees(side[0])
        self.assertLess(abs(upper), 5)
        self.assertLess(abs(fore), 12)

    def test_a_walking_swing_is_kept_on_top_of_the_new_hang(self):
        renderer, rests = hung_renderer()
        standing = renderer.render("avatar", 2, "rest")
        for swing in (12., -12.):
            swung = [rotated(rests[2][i], swing, 4.) for i in (0, 1)]
            drawn = renderer.render("avatar", 2, swung)
            for index in (0, 1):
                # The swing, measured from the new standing pose, is close to the one asked for (a
                # swinging arm hangs a little less straight, so it takes slightly less correction).
                moved = np.subtract(degrees(drawn[index]), degrees(standing[index]))
                np.testing.assert_allclose(moved, [swing, swing + 4.], atol=4.)

    def test_a_bent_running_arm_keeps_its_pump(self):
        renderer, rests = hung_renderer()
        pumped = [rotated(rests[2][i], -60., -80.) for i in (0, 1)]
        for index in (0, 1):
            reached = pumped[index].copy()
            reached[1:] = reached[0] + np.cumsum(np.diff(pumped[index], axis=0) * player_finish.ARM_REACH, axis=0)
            drawn = renderer.render("avatar", 2, pumped)[index]
            self.assertLess(np.max(np.abs(np.subtract(degrees(drawn), degrees(player_finish.fitted_chain(
                renderer.cast["avatar"][2]["arm" + str(index)], pumped[index]))))), 3.)

    def test_stocky_builds_are_not_wrapped_or_re_hung(self):
        renderer = PoseRenderer([[kinked(0), kinked(1)] for _ in range(8)])
        plain = renderer.render
        player_finish.fit_arms(renderer, "avatar", {"archetype": "stocky-biped"})
        self.assertEqual(renderer.render, plain)
        drawn = renderer.render("avatar", 0, "rest")
        np.testing.assert_allclose(drawn[0], kinked(0))


def leg_pose(knee_y, side="r"):
    """Hip above the ankle with the knee pushed toward +y (backward when y > 0 here)."""
    pose = {"thigh_l": [0., 0., 1.], "calf_l": [0., -.05, .5], "foot_l": [0., 0., 0.],
            "thigh_r": [0., 0., 1.], "calf_r": [0., -.05, .5], "foot_r": [0., 0., 0.]}
    pose["calf_" + side] = [0., knee_y, .5]
    return pose


def bend(pose, side):
    hip, knee, ankle = (np.asarray(pose[b + "_" + side], float) for b in ("thigh", "calf", "foot"))
    t, s = knee - hip, ankle - knee
    return np.cross(t, s)[0] / (np.linalg.norm(t) * np.linalg.norm(s))


class ForwardKneeTest(unittest.TestCase):
    def test_a_backward_knee_folds_forward_keeping_hip_foot_and_lengths(self):
        backward = leg_pose(.2)
        self.assertLess(bend(backward, "r"), player_finish.BACKWARD_KNEE)
        fixed = player_finish.forward_knee_pose(backward)
        self.assertGreater(bend(fixed, "r"), 0)
        for joint in ("thigh_r", "foot_r", "thigh_l", "calf_l", "foot_l"):
            self.assertEqual(list(fixed[joint]), list(backward[joint]))
        for pose in (backward, fixed):
            pose = {k: np.asarray(v, float) for k, v in pose.items()}
            np.testing.assert_allclose(
                [np.linalg.norm(pose["calf_r"] - pose["thigh_r"]), np.linalg.norm(pose["foot_r"] - pose["calf_r"])],
                [np.linalg.norm(np.subtract(backward["calf_r"], backward["thigh_r"])),
                 np.linalg.norm(np.subtract(backward["foot_r"], backward["calf_r"]))])

    def test_forward_and_straight_knees_are_left_exactly_as_they_were(self):
        for pose in (leg_pose(-.2), leg_pose(0.)):
            self.assertIs(player_finish.forward_knee_pose(pose), pose)

    def test_every_planned_key_is_corrected_in_place(self):
        clips = {"change-walk-16": {"keys": [{"pose": leg_pose(-.1)}, {"pose": leg_pose(.3, "l")}]}}
        player_finish.forward_transition_knees(clips)
        self.assertTrue(all(bend(key["pose"], s) >= 0 for key in clips["change-walk-16"]["keys"] for s in "lr"))


class PagePartsTest(unittest.TestCase):
    def frames(self, count, size=(74, 131)):
        return [(Image.new("RGBA", size), [0, 0]) for _ in range(count)]

    def test_a_page_that_fits_keeps_its_name_and_clips(self):
        groups = {"walk": self.frames(64)}
        self.assertEqual(player_finish.page_parts("walk", ["walk"], groups), [("walk", ["walk"])])

    def test_a_page_past_the_budget_splits_between_clips_into_parts_that_fit(self):
        # The grouped run stops at 1.5x: 29 clips, 326 frames, about 8 MiB decoded.
        sizes = [10, 12] * 14 + [18]
        names = [f"brake-change-run-{i}" for i in range(len(sizes))]
        groups = {name: self.frames(n) for name, n in zip(names, sizes)}
        parts = player_finish.page_parts("brake-change-run", names, groups)
        self.assertGreater(len(parts), 1)
        self.assertEqual(parts[0][0], "brake-change-run")
        self.assertEqual([label for label, _ in parts[1:]],
                         [f"brake-change-run-part{i}" for i in range(2, len(parts) + 1)])
        self.assertEqual([gait for _, chunk in parts for gait in chunk], names)
        for _, chunk in parts:
            count = sum(len(groups[g]) for g in chunk)
            cols = 8 if count > 1 else 1
            self.assertLessEqual(cols * 74 * -(-count // cols) * 131 * 4, player_finish.PAGE_DECODED_BUDGET)

    def test_the_budget_keeps_five_times_headroom_below_the_browser_limit(self):
        sys.path.insert(0, str(WORKER))
        from browser_motion import ATLAS_BYTES
        self.assertLessEqual(player_finish.PAGE_DECODED_BUDGET * 5, ATLAS_BYTES)


class CrispPaintTest(unittest.TestCase):
    def test_repaint_keeps_size_and_alpha_and_sharpens_a_soft_painting(self):
        rng = np.random.default_rng(7)
        rgb = (rng.random((120, 80, 3)) * 255).astype(np.uint8)
        alpha = np.zeros((120, 80), np.uint8)
        alpha[10:110, 12:70] = 255
        soft = Image.fromarray(np.dstack((rgb, alpha))).filter(ImageFilter.GaussianBlur(3))
        soft.putalpha(Image.fromarray(alpha))
        crisp = player_finish.crisp_paint(soft)
        self.assertEqual(crisp.size, soft.size)
        self.assertEqual(crisp.getchannel("A").tobytes(), soft.getchannel("A").tobytes())

        def detail(im):
            g = cv2.cvtColor(np.asarray(im)[:, :, :3], cv2.COLOR_RGB2GRAY).astype(float)
            return cv2.Laplacian(g, cv2.CV_64F)[20:100, 20:62].std()

        self.assertGreater(detail(crisp), detail(soft) * 1.15)

    def test_an_empty_part_is_returned_unchanged(self):
        empty = Image.new("RGBA", (30, 40))
        self.assertEqual(player_finish.crisp_paint(empty).tobytes(), empty.tobytes())


class PageEncodingTest(unittest.TestCase):
    def page(self, folder):
        rng = np.random.default_rng(3)
        frames, (w, h), cols = 8, (32, 48), 4
        atlas = np.zeros((2 * h, cols * w, 4), np.uint8)
        atlas[:, :, :3] = rng.integers(0, 255, atlas.shape[:2] + (3,))
        atlas[:, :, 3] = 255
        data = BytesIO()
        Image.fromarray(atlas).save(data, format="WEBP", lossless=True)
        source = folder / "style.zip"
        with ZipFile(source, "w") as archive:
            archive.writestr("s-walk.webp", data.getvalue())
        from hashlib import sha256
        return source, [dict(cell=[w, h], cols=cols, count=frames, sha256=sha256(data.getvalue()).hexdigest())]

    def encode(self, *, fine, crfs=None):
        import imageio_ffmpeg
        saved = motion_encoder.FINE_CRFS
        try:
            if crfs is not None:
                motion_encoder.FINE_CRFS = crfs
            with TemporaryDirectory() as tmp:
                folder = Path(tmp)
                source, clips = self.page(folder)
                out = folder / "out"
                out.mkdir()
                _, meta = motion_encoder.encode_page(source, out, imageio_ffmpeg.get_ffmpeg_exe(), "s-walk.webp",
                                                     clips, fine=fine)
                return (out / meta["file"]).read_bytes(), meta
        finally:
            motion_encoder.FINE_CRFS = saved

    def original_encoder(self):
        """The page encoder exactly as every model before this change was delivered (CRF 24, -g 15, slow)."""
        import imageio_ffmpeg
        import subprocess
        with TemporaryDirectory() as tmp:
            source, clips = self.page(Path(tmp))
            with ZipFile(source) as archive, Image.open(BytesIO(archive.read("s-walk.webp"))) as image:
                atlas = np.asarray(image.convert("RGBA"))
            frame = np.zeros((96, 32, 3), np.uint8)
            raw = b""
            for index in range(8):
                cell = atlas[index // 4 * 48:index // 4 * 48 + 48, index % 4 * 32:index % 4 * 32 + 32]
                frame[:48] = (cell[:, :, :3].astype(np.uint16) * cell[:, :, 3:] + 127) // 255
                frame[48:] = cell[:, :, 3:]
                raw += frame.tobytes()
            return subprocess.run([imageio_ffmpeg.get_ffmpeg_exe(), "-hide_banner", "-loglevel", "error", "-f", "rawvideo",
                                   "-pix_fmt", "rgb24", "-s", "32x96", "-r", "60", "-i", "-", "-an", "-c:v", "libx264",
                                   "-threads", "1", "-pix_fmt", "yuv420p", "-preset", "slow", "-crf", "24", "-g", "15",
                                   "-bf", "0", "-profile:v", "baseline", "-x264-params", "aud=1", "-f", "h264", "-"],
                                  input=raw, stdout=subprocess.PIPE, check=True).stdout

    def test_a_1080_page_is_encoded_exactly_as_before(self):
        standard, meta = self.encode(fine=False)
        self.assertEqual(standard, self.original_encoder())
        self.assertEqual(meta["bytes"], len(standard))

    def test_a_one_and_a_half_x_page_uses_the_npc_setting_and_degrades_instead_of_failing(self):
        self.assertEqual([crf for crf, _ in motion_encoder.FINE_CRFS], ["20", "24", "28"])
        fine, _ = self.encode(fine=True)
        self.assertNotEqual(fine, self.encode(fine=False)[0])
        only24, _ = self.encode(fine=True, crfs=(("24", None),))
        only28, _ = self.encode(fine=True, crfs=(("28", None),))
        # Over every line but the last, the page ends at the coarsest setting; over the first only, at CRF 24.
        self.assertEqual(self.encode(fine=True, crfs=(("20", 1), ("24", 1), ("28", None)))[0], only28)
        self.assertEqual(self.encode(fine=True, crfs=(("20", 1), ("24", None), ("28", None)))[0], only24)
        self.assertGreater(len(fine), len(only28))


class RunPumpTest(unittest.TestCase):
    """The leading forearm folds toward the chest (owner, 2026-11-06: "hands near the chest")."""
    deg = staticmethod(np.radians)

    def athletic(self, u):
        # paired_shoulder_drive's athletic (A) run, the one the arm used to carry level at the waist.
        return self.deg(-19.5 + 41.5 * u), self.deg(86 + 5 * u)

    def test_the_back_swing_is_left_alone(self):
        self.assertEqual(player_finish.lead_fold(-1., *self.athletic(-1.)), 0.)

    def test_the_lead_rises_to_the_ninja_runs_lead_and_no_further(self):
        upper, bend = self.athletic(1.)
        self.assertAlmostEqual(np.degrees(upper + bend + player_finish.lead_fold(1., upper, bend)), 147., places=6)
        for u in np.linspace(-1, 1, 201):
            upper, bend = self.athletic(u)
            self.assertLessEqual(upper + bend + player_finish.lead_fold(u, upper, bend), player_finish.LEAD_FOREARM + 1e-9)
        # The guard (B) run already carries its fist higher, so it folds less.
        guard = self.deg(-6 + 30), self.deg(93 + 10)
        self.assertLess(player_finish.lead_fold(1., *guard), player_finish.LEAD_FOLD)

    def test_the_fold_is_continuous_so_every_join_stays_exact(self):
        folds = [player_finish.lead_fold(u, *self.athletic(u)) for u in np.linspace(-1, 1, 2001)]
        self.assertLess(max(abs(np.diff(folds))), self.deg(.1))

    def test_a_raised_fist_stays_on_its_own_side(self):
        self.assertEqual(player_finish.lead_lateral(-14., 0.), -14.)
        self.assertEqual(player_finish.lead_lateral(-14., player_finish.LEAD_FOLD), 0.)

    def test_the_ninja_run_and_every_other_gait_are_untouched(self):
        diff = (FINISH / "movement.patch").read_text(encoding="utf-8")
        hunk = diff.split("+++ b/.ci-evidence/avatar-model/target-style-locomotion-v2/paired_shoulder_drive.py")[1]
        hunk = hunk.split("\n--- a/")[0]
        added = [line[1:].strip() for line in hunk.splitlines() if line.startswith("+")]
        self.assertIn("if not ninja:", added)
        # Only additions: no existing line of the arm drive is changed or removed.
        self.assertFalse([line for line in hunk.splitlines() if line.startswith("-")])


class ReleaseSourcesTest(unittest.TestCase):
    def test_the_patch_edits_only_the_arm_hook_the_renderers_and_the_delivery(self):
        diff = (FINISH / "movement.patch").read_text(encoding="utf-8")
        targets = [line[6:] for line in diff.splitlines() if line.startswith("+++ b/")]
        self.assertEqual(targets, [".ci-evidence/avatar-model/target-style-locomotion-v2/articulated_torso.py",
                                   ".ci-evidence/avatar-model/target-style-locomotion-v2/audit_upload_brake_pages.py",
                                   ".ci-evidence/avatar-model/target-style-locomotion-v2/audit_upload_pivots.py",
                                   ".ci-evidence/avatar-model/target-style-locomotion-v2/continuous_arm_depth.py",
                                   ".ci-evidence/avatar-model/target-style-locomotion-v2/make_masked_avatar.py",
                                   ".ci-evidence/avatar-model/target-style-locomotion-v2/paired_shoulder_drive.py",
                                   ".ci-evidence/avatar-model/target-style-locomotion-v2/render_fitted_roster.py",
                                   ".ci-evidence/avatar-model/target-style-locomotion-v2/render_upload_pivots.py",
                                   "workers/avatar-model/avatar_worker/motion_delivery.py",
                                   "workers/avatar-model/avatar_worker/motion_encoder.py"])

    def test_new_models_render_at_one_and_a_half_times_the_map(self):
        self.assertEqual((player_finish.MAP_WIDTH, player_finish.MAP_SCALE), (1620, 1.5))
        diff = (FINISH / "movement.patch").read_text(encoding="utf-8")
        for change in ("uniform_thumbnail(full,delivered)", "mapWidth=player_finish.MAP_WIDTH",
                       "speed={'run':120,'walk':31,'idle':0}[gait]*player_finish.MAP_SCALE",
                       "uniform_thumbnail(full, scale*player_finish.MAP_SCALE)", "width = model.get(\"mapWidth\", 1080)"):
            self.assertIn(change, diff)

    def test_the_pinned_release_is_the_player_finish_build_on_the_stocky_intake(self):
        spec = spec_from_file_location("player_finish_bundles", FINISH / "package_bundles.py")
        bundles = module_from_spec(spec)
        spec.loader.exec_module(bundles)
        pins = json.loads((WORKER / "sprite-worker-painted-review.json").read_bytes())
        self.assertEqual(pins["intake"], bundles.BASE["intake"])
        self.assertNotEqual(pins["movement"], bundles.BASE["movement"])
        self.assertEqual(pins["paintedTemplates"], bundles.TEMPLATES)

    def test_the_repo_encoder_is_the_one_the_release_ships(self):
        diff = (FINISH / "movement.patch").read_text(encoding="utf-8")
        encoder = (WORKER / "avatar_worker" / "motion_encoder.py").read_text(encoding="utf-8")
        added = [line[1:] for line in diff.split("+++ b/workers/avatar-model/avatar_worker/motion_encoder.py")[1]
                 .splitlines() if line.startswith("+") and line.strip("+").strip()]
        for line in added:
            self.assertIn(line, encoder)


if __name__ == "__main__":
    unittest.main()
