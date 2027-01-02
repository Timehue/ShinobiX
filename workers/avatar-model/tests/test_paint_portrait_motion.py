"""An offline provider fixture exercises the portrait release with the real game encoder."""
import base64
from contextlib import redirect_stdout
from gzip import decompress
from io import BytesIO, StringIO
import json
import os
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
from types import SimpleNamespace
import unittest
from unittest.mock import patch
from zipfile import ZipFile

from PIL import Image
from imageio_ffmpeg import get_ffmpeg_exe

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import browser_motion
import finish_sprite
import portrait_archive as archive
import portrait_frames as frames
import portrait_painter as painter
import whole_figures as figures


# What the reviewer read on Rill's correct healing sheet.
HEALING = {f"pose{i+1}": v for i, v in enumerate(
    ["empty", "light", "light", "empty", "gauze", "gauze", "gauze", "empty"])}


def accepted(body):
    content = body["input"][0]["content"]
    schema = body["text"]["format"]["schema"]
    count = int(body["instructions"].split("backdrop. ")[1].split(" frames")[0])
    if len(content) not in (count + 2, count + 3, count + 4):
        raise AssertionError("Missing character references")
    result = dict(figures.PASS, frames="game character", hands=[2] * count, head_aligned=True)
    if "weapon_design" in schema["required"]:
        result["weapon_design"] = dict(source="armor", motif="flame tongues", metal="rose copper", accent="ruby")
    if "combat_motion" in schema["required"]:
        result["combat_motion"] = "match"
    if "pose_actions" in schema["required"]:
        result["pose_actions"] = dict(HEALING)
    if "outfit" in schema["required"]:
        result["outfit"] = "match"
    if "views" in schema["required"]:
        name = next(key for key in frames.SHEETS if painter.direction(key) in body["instructions"] or
                    (key.endswith(("-walk", "-run")) and painter.starter_direction(key) in body["instructions"]))
        result["views"] = {f"pose{i+1}": v for i, v in enumerate(painter.expected_views(name))}
    if "stride" in schema["required"]:
        result["walk_posture"] = {f"pose{i}": "balanced" for i in range(1, 9)}
        result["stride"] = "natural"
        result["walk_order"] = []
    if "swing" in schema["required"]:
        result["swing"] = [2, 1, 0, -1, -2, -1, 0, 1]
    if "right_swing" in schema["required"]:
        result["right_swing"] = [-x for x in result["swing"]]
    if "left_ankle" in schema["required"]:
        result["left_ankle"] = result["right_swing"][:]
    if "left_thigh" in schema["required"]:
        result["left_thigh"] = result["right_swing"][:]
    return result


def review_response(answer):
    part = dict(type="output_text", text=json.dumps(answer))
    return BytesIO(json.dumps(dict(status="completed", model=figures.CHECK_MODEL,
                                   output=[dict(type="message", content=[part])])).encode())


def approved_review(request, *, timeout):
    # Only the transport is fake. The production decoder must accept the exact
    # structured response requested by every sheet, including the weapon review.
    body = json.loads(request.data)
    answer = accepted(body)
    if "weapon_motion" in body["text"]["format"]["schema"]["required"]:
        answer["weapon_motion"] = "match"
    return review_response(answer)


def details_kept(body, key):
    """The details reviewer's stand-in: one detail, painted in every pose."""
    fields = body["text"]["format"]["schema"]["properties"]
    answer = ({"weapon": False, "details": [{"what": "red scarf around the neck", "seen_from": "all around"}]}
              if "details" in fields else {"hands": "bare hands with brown wrist wraps", "feet": ""} if "hands" in fields
              else {"item1": "yes", "headwear": "none"} if fields.get("headwear", {}).get("enum")
              else {f"pose{i}": "treat" if i < 5 else "brush" for i in range(1, 9)} if "pose1" in fields
              else {"look": "", "item1": "shown", "item2": "shown", "weapon": False, "headwear": False})
    return dict(status="completed", model=painter.portrait_details.MODEL,
                output=[dict(type="message", content=[dict(type="output_text", text=json.dumps(answer))])])

class PortraitRelease(unittest.TestCase):
    def test_weapon_guides_register_all_eight_poses_with_the_matching_guard(self):
        self.assertEqual(browser_motion.COMBAT_WEAPONS, ("sword", "spear", "axe", "staff", "daggers", "fan"))
        guards = set()
        for weapon in browser_motion.COMBAT_WEAPONS:
            still = painter.weapon_reference("battle", weapon)
            guards.add(still)
            sheet = painter.weapon_reference("vanguard", weapon)
            with Image.open(BytesIO(sheet)) as page:
                self.assertEqual(page.size, (1024, 512))
                self.assertEqual(frames.png(page.crop((0, 0, 256, 256))), still)
            registered = frames.register("vanguard", sheet, self.guides["vanguard"])
            self.assertEqual(len(registered), 8)
            frames.check_distinct(registered)
            with Image.open(BytesIO(still)) as guard:
                fighter = painter.combat.cut_out(frames.png(guard.resize((1024, 1024))))
                frames.check_frame(fighter)
                archive.verify_combat(painter.combat.encode(fighter))
        self.assertEqual(len(guards), 6)

    def test_each_medallion_changes_only_guard_and_melee_and_requires_two_valid_reviews(self):
        self.assertEqual(set(painter.WEAPONS), set(browser_motion.COMBAT_WEAPONS))
        self.assertEqual(set(painter.WEAPON_FOCAL_POINTS), set(browser_motion.COMBAT_WEAPONS))
        for weapon, action in (("sword", "sweep"), ("axe", "chop"), ("spear", "drive the point"),
                               ("staff", "sweep the leading end"), ("daggers", "slash low"), ("fan", "open fan")):
            self.assertIn(action, painter.direction("vanguard", weapon))
            self.assertIn(weapon, painter.direction("battle", weapon))
            for name in ("jutsu", "hunter", "healer", "w-walk", "s-run"):
                self.assertEqual(painter.direction(name), painter.direction(name, weapon))
            for sheet in ("battle", "vanguard"):
                def review(votes):
                    def vote(body):
                        self.assertIn("weapon_motion", body["text"]["format"]["schema"]["required"])
                        return dict(accepted(body), weapon_motion=next(votes))
                    return painter.checks(sheet, self.images[sheet], self.images["base"], self.images["rest"],
                                          vote, combat_weapon=weapon)
                self.assertIsNone(review(iter(["match", "bad_grip", "match"])))
                for problem in (*painter.WEAPON_FAULTS, "not_valid"):
                    self.assertTrue(review(iter(["match", problem, problem])))
        self.assertIn("Barehanded", painter.direction("vanguard"))
        self.assertIn("open hands", painter.direction("battle"))

    def test_combat_rows_keep_foot_contact_through_hit_stagger_and_defeat(self):
        sheets = set()
        for weapon in (*browser_motion.COMBAT_WEAPONS, None):
            with self.subTest(weapon=weapon):
                task = painter.direction("vanguard", weapon)
                self.assertIn(painter.REACTIONS, task)
                self.assertNotRegex(task.lower(), r"\b(kick|parry|block)\b")
                if weapon is None:
                    self.assertIn("closed-fist punch", task)
                sheet = painter.weapon_reference("vanguard", weapon)
                sheets.add(archive.digest(sheet))
                cells = frames.register("vanguard", sheet, self.guides["vanguard"])
                raw = archive.webp(frames.page(cells, 4))
                browser_motion.check_home_page("vanguard", raw)
                released = archive.audit_page(raw, 4, 2, frames.HOME_CELL, frames.HOME_GROUND)
                heights = []
                for frame in released:
                    _, top, _, bottom = frames.bounds(frame)
                    self.assertLessEqual(abs(bottom - frames.HOME_GROUND), 1)
                    heights.append(bottom - top)
                self.assertLess(heights[7], heights[6])
                self.assertLess(heights[6], min(heights[4:6]))
        self.assertEqual(len(sheets), 7)

    def test_technique_poses_register_as_complete_playable_pages(self):
        for name in ("jutsu", "healer"):
            with self.subTest(name=name):
                sheet = painter.technique_reference(name)
                cells = frames.register(name, sheet, self.guides[name])
                raw = archive.webp(frames.page(cells, 4))
                browser_motion.check_home_page(name, raw)
                released = archive.audit_page(raw, 4, 2, frames.HOME_CELL, frames.HOME_GROUND)
                self.assertEqual(len(released), 8)

    def test_combat_actions_require_two_matching_reviews_with_specific_repair_notes(self):
        for name, issues in painter.COMBAT_BEATS.items():
            if name in painter.POSE_ACTIONS:
                continue

            def review(votes):
                def vote(body):
                    schema = body["text"]["format"]["schema"]
                    self.assertIn("combat_motion", schema["required"])
                    self.assertEqual(schema["properties"]["combat_motion"]["enum"], ["match", *issues])
                    return dict(accepted(body), combat_motion=next(votes))
                return painter.checks(name, self.images[name], self.images["base"], self.images["rest"], vote)
            for fault, note in issues.items():
                self.assertIsNone(review(iter([fault, "match", "match"])))
                self.assertEqual(review(iter(["match", fault, fault])), note)
            self.assertTrue(review(iter(["unknown", "unknown"])))

    def test_healing_is_judged_from_what_each_pose_shows(self):
        light, gauze, empty = "light", "gauze", "empty"
        row, strip = [empty, light, light, light], [gauze, gauze, gauze, empty]
        sheets = {
            # Every reading of Rill's five correct healing sheets on 2026-12-31 was one of these.
            "healer": ([[empty, light, light, empty, *strip], [*row, gauze, gauze, gauze, gauze],
                        [empty, light, light, empty, gauze, gauze, empty, empty]],
                       [[light, light, empty, empty] * 2, [light, gauze, gauze, empty] * 2, [*row, *row],
                        [*strip, *strip], [*strip, *row], [empty] * 8]),
        }
        self.assertEqual(set(sheets), set(painter.POSE_ACTIONS))
        for name, (right, wrong) in sheets.items():
            note, = painter.COMBAT_BEATS[name].values()

            def review(*votes):
                votes = iter(votes)

                def vote(body):
                    schema = body["text"]["format"]["schema"]
                    self.assertIn("pose_actions", schema["required"])
                    # The reviewer never sees the fault's name, so it cannot answer with it.
                    self.assertNotIn("combat_motion", schema["properties"])
                    self.assertNotIn(note, body["instructions"])
                    return dict(accepted(body), pose_actions={f"pose{i+1}": v for i, v in enumerate(next(votes))})
                return painter.checks(name, self.images[name], self.images["base"], self.images["rest"], vote)
            for shown in right:
                self.assertIsNone(review(shown, shown), (name, shown))
            for shown in wrong:
                self.assertEqual(review(shown, shown), note, (name, shown))
            self.assertIsNone(review(wrong[0], right[0], right[0]))

    def test_approved_portrait_drives_design_without_new_requests_or_free_text(self):
        winter = dict(source="hair and eyes", motif="ice facets", metal="frosted silver", accent="ice blue")
        autumn = dict(source="clothing", motif="leaves", metal="smoked bronze", accent="amber")
        rejected = dict(winter, motif="untrusted text")

        def choose(readings):
            design, calls = {}, []
            def check(body):
                schema = body["text"]["format"]["schema"]
                fields = schema["properties"]["weapon_design"]["properties"]
                self.assertEqual(set(fields), set(painter.WEAPON_DESIGN))
                answer = dict(accepted(body), weapon_design=next(readings))
                calls.append(body)
                response = dict(status="completed", model=figures.CHECK_MODEL,
                                output=[dict(type="message", content=[dict(type="output_text", text=json.dumps(answer))])])
                return figures.check_verdict(response, head=True, design_choices=fields,
                                             view_choices=schema["properties"].get("views", {}).get("properties", {}))
            fault = painter.checks("base", self.images["base"], self.images["rest"], None, check,
                                   combat_weapon="sword", design=design)
            return design, fault, len(calls)

        self.assertEqual(choose(iter([winter, winter])), (winter, None, 2))
        self.assertEqual(choose(iter([rejected, autumn, autumn])), (autumn, None, 3))
        design, error, _ = choose(iter([rejected, rejected]))
        self.assertTrue(error)
        self.assertEqual(design, {})
        for weapon in browser_motion.COMBAT_WEAPONS:
            for name in ("battle", "vanguard"):
                ice = painter.direction(name, weapon, winter)
                leaf = painter.direction(name, weapon, autumn)
                self.assertNotEqual(ice, leaf)
                for request in (ice, leaf):
                    self.assertIn(painter.WEAPON_FOCAL_POINTS[weapon], request)
                    for other, detail in painter.WEAPON_FOCAL_POINTS.items():
                        if other != weapon:
                            self.assertNotIn(detail, request)
                for detail in winter.values():
                    self.assertIn(detail, ice)
                for detail in autumn.values():
                    self.assertIn(detail, leaf)
                with self.assertRaisesRegex(ValueError, "invalid-weapon-design"):
                    painter.direction(name, weapon, rejected)
            for name in ("base", "s-run", "jutsu", "rest"):
                self.assertEqual(painter.direction(name, weapon, winter), painter.direction(name))

    def test_weapon_survives_assembly_and_is_bound_to_the_verified_manifest(self):
        painted = {}
        outfit = {}

        def paint(name, attempt, body, *, size):
            request = json.loads(body)
            painted[name] = request["prompt"]
            if name in ("battle", "vanguard"):
                guide = base64.b64decode(request["images"][2]["image_url"].split(",")[1])
                self.assertEqual(guide, painter.weapon_reference(name, "axe"))
                if name == "vanguard":
                    outfit[name] = base64.b64decode(request["images"][1]["image_url"].split(",")[1])
                    return guide
                with Image.open(BytesIO(guide)) as guard:
                    return frames.png(guard.resize(size))
            return self.images[name]

        with patch.object(figures, "urlopen", new=approved_review):
            art, still = painter.draw_set(self.images["base"], self.images["rest"], paint,
                                          lambda body: figures.submit_check(body, "fixture"), lambda _: True,
                                          lambda _: "left", 24, gallery=True, combat_weapon="axe")
        self.assertIn("chop down", painted["vanguard"])
        self.assertNotIn("Barehanded", painted["vanguard"])
        self.assertIn("battle axe", painted["battle"])
        for name in ("battle", "vanguard"):
            self.assertIn("flame tongues", painted[name])
            self.assertIn("rose copper", painted[name])
            self.assertIn("ruby", painted[name])
        self.assertNotIn("flame tongues", painted["jutsu"])
        self.assertNotIn("leading open hand", painted["battle"])
        self.assertNotIn("battle axe", painted["jutsu"])
        with Image.open(BytesIO(still)) as guard:
            self.assertEqual(outfit["vanguard"], frames.png(guard))
        fit = dict(sourceSha256="2"*64, sheetSha256="3"*64)
        template, master, asset = "4"*64, "5"*64, "6"*32
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            sha = archive.build_archive(root / "A.zip", art, fit, template, "axe")
            with self.assertRaisesRegex(ValueError, "binding"):
                archive.audit_archive(root / "A.zip", fit, template, "sword")
            receipt = dict(style="A", master=master, portrait=fit["sourceSha256"], movement="7"*64, archive=sha,
                           checks=dict(releases=dict(archiveSha256=sha, guideSha256=frames.GUIDE_HASH)),
                           battleSpriteSha256=archive.digest(still), choreography=archive.FORMAT)
            (root / "battle.webp").write_bytes(still)
            entry, stage = root / "entry.py", root / "compiled.zip"
            entry.touch()
            (root / "A.json").write_text(json.dumps(receipt))
            with self.assertRaisesRegex(ValueError, "invalid-portrait-style"):
                finish_sprite.combine_styles(entry, root, master, stage)
            (root / "A.json").write_text(json.dumps(dict(receipt, combatWeapon="axe")))
            self.assertEqual(finish_sprite.combine_styles(entry, root, master, stage), (sha, still))
            with patch.dict(sys.modules, motion_worker_paths=SimpleNamespace()):
                delivery = finish_sprite.encode_bound_archive(entry, stage, sha, asset, root / "release",
                    fit["sourceSha256"], fit["sheetSha256"], template, ffmpeg=get_ffmpeg_exe(), battle_sprite=still)
            folder = root / "release" / "players" / asset
            objects = browser_motion.browser_motion_objects(folder, delivery["version"], fit["sourceSha256"])
            self.assertEqual(json.loads(objects[delivery["version"] + ".json"])["combatWeapon"], "axe")
            self.assertEqual(json.loads(objects[delivery["version"] + ".json"])["combatReactions"], "recoil-v1")

            # A previously rendered job can arrive at finish after a worker update.
            with ZipFile(stage) as bundle:
                parts = {key: bundle.read(key) for key in bundle.namelist()}
            header = json.loads(parts["roster-study.json"])
            self.assertEqual(header.pop("combatReactions"), "recoil-v1")
            def repack(path, value):
                with ZipFile(path, "w") as bundle:
                    for key, data in parts.items():
                        bundle.writestr(key, archive.encode(value) if key == "roster-study.json" else data)

            old = root / "older.zip"
            repack(old, dict(header, combatReactions="unknown"))
            with self.assertRaisesRegex(ValueError, "portrait-motion-binding"):
                archive.audit_archive(old, fit, template, "axe")
            repack(old, header)
            with patch.dict(sys.modules, motion_worker_paths=SimpleNamespace()):
                legacy = finish_sprite.encode_bound_archive(entry, old, archive.digest(old.read_bytes()), asset,
                    root / "legacy", fit["sourceSha256"], fit["sheetSha256"], template,
                    ffmpeg=get_ffmpeg_exe(), battle_sprite=still)
            previous = browser_motion.browser_motion_objects(root / "legacy" / "players" / asset,
                                                             legacy["version"], fit["sourceSha256"])
            old_manifest = json.loads(previous[legacy["version"] + ".json"])
            expected = json.loads(objects[delivery["version"] + ".json"])
            del expected["combatReactions"]
            self.assertEqual(old_manifest, expected)

    def test_battle_counts_one_pose_and_rejects_detached_or_extra_hands(self):
        def review(**changes):
            def vote(body):
                hands = body["text"]["format"]["schema"]["properties"]["hands"]
                self.assertEqual((hands["minItems"], hands["maxItems"]), (1, 1))
                return dict(accepted(body), **changes)
            return painter.checks("battle", self.images["battle"], self.images["base"], self.images["rest"], vote)

        self.assertIsNone(review(hands=[2]))
        self.assertIn("legible", review(hands=[2, 2]))
        for changes in (dict(hands=[3]), dict(stray_hand=True), dict(arms_joined=False)):
            self.assertTrue(review(**changes))

    def test_gallery_guides_only_the_anchor_and_preserves_movement_inputs(self):
        calls = {}

        def paint(name, attempt, body, *, size):
            calls[name] = json.loads(body)
            return self.images[name]

        with TemporaryDirectory() as tmp:
            painter.draw_set(self.images["base"], None, paint, accepted, lambda _: True, None, 3,
                             trial_review=Path(tmp), movement_preview=True, preview_angles=("w",),
                             gallery=True, starter=True)
        self.assertIn("Image 4 shows four unrelated characters", calls["base"]["prompt"])
        gallery = base64.b64decode(calls["base"]["images"][3]["image_url"].split(",")[1])
        self.assertEqual(gallery, painter.gallery_style.reference())
        for cycle in ("walk", "run"):
            images = calls["w-" + cycle]["images"]
            self.assertEqual(len(images), 3 if cycle == "walk" else 4)
            self.assertEqual(base64.b64decode(images[0]["image_url"].split(",")[1]), frames.starter_guide("w", cycle))

    def test_gallery_preserves_in_flight_requests(self):
        with TemporaryDirectory() as tmp:
            for new in (False, True):
                edits = Path(tmp) / str(new)
                if new:
                    self.assertTrue(painter.gallery_style.for_render(edits))
                slot = edits / "base-1"
                slot.mkdir(parents=True)
                (slot / "submitting").touch()
                self.assertEqual(painter.gallery_style.for_render(edits), new)

    @classmethod
    def setUpClass(cls):
        cls.guides = frames.guides()
        cls.images = {k: frames.png(v) for k, v in cls.guides.items()}
        fighter = cls.guides["base"].crop((0, 0, 128, 128))
        sheet = Image.new("RGBA", (1024, 1024))
        sheet.alpha_composite(fighter.resize((850, 850)), (87, 87))
        cls.images["battle"] = frames.png(sheet)

    def test_release_covers_all_home_drills_and_each_world_direction(self):
        expected = {"travel", "mining", "fishing", "harvesting", "pet", "petTamer", "jutsu", "hunter", "healer", "vanguard"}
        self.assertEqual(set(archive.HOME), expected)
        self.assertEqual(set(self.guides), set(frames.SHEETS))
        for name in frames.SHEETS + ("battle",):
            self.assertTrue(painter.direction(name))
            cols, rows, size = painter.layout(name)
            self.assertEqual(size[0] * rows, size[1] * cols)
            self.assertLessEqual(size[0] * size[1], figures.SIZE[0] * figures.SIZE[1])

    def test_only_complete_approved_strips_are_delivered(self):
        calls, moderated = [], []
        def paint(name, attempt, body, *, size):
            request = json.loads(body)
            self.assertEqual(request["size"], "%dx%d" % size)
            self.assertEqual(request["background"], "transparent")
            self.assertIn("No yellow", request["prompt"])
            self.assertEqual(len(request["images"]), 4 if name.endswith("-run") else 3)
            calls.append((name, attempt, request["images"][1]["image_url"] if isinstance(request["images"][1], dict)
                          else request["images"][1]))
            if name == "healer" and attempt == 1:
                return frames.png(Image.new("RGBA", (512, 256)))
            return self.images[name]

        def approve(raw):
            moderated.append(archive.digest(raw))
            return True

        art, battle = painter.draw_set(self.images["base"], self.images["rest"], paint, accepted,
                                       approve, lambda _: "left", 24)
        self.assertEqual(len(calls), 23)
        self.assertEqual(len(moderated), len(calls))
        self.assertEqual(calls[0][:2], ("base", 1))
        self.assertEqual(calls[-1][:2], ("healer", 2))
        self.assertEqual(len({reference for _, _, reference in calls[1:]}), 1)
        self.assertNotEqual(calls[0][2], calls[1][2])
        self.assertEqual(len(frames.travel(art)), 32)
        for direction in browser_motion.DIRECTIONS:
            self.assertEqual(len(frames.facing(art, direction)), 20)
        archive.verify_combat(battle)
        fit = dict(declined=None, sourceSha256="a" * 64, sheetSha256="b" * 64)
        template, master = "c" * 64, "d" * 64
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            source = root / "A.zip"
            sha = archive.build_archive(source, art, fit, template)
            home = archive.audit_archive(source, fit, template)
            self.assertEqual(set(home), set(archive.HOME))
            views = {d: frames.facing(art, d) for d in browser_motion.DIRECTIONS}
            court = frames.travel(art)
            archive.audit_phase(views, court)
            shifted = list(views["n"])
            shifted[4] = Image.new("RGBA", shifted[4].size)
            shifted[4].alpha_composite(views["n"][4], (14, 0))
            with self.assertRaisesRegex(ValueError, "walk-weight-shift"):
                archive.audit_phase({**views, "n": shifted}, court)
            with self.assertRaisesRegex(ValueError, "travel-phase"):
                archive.audit_phase(views, court[1:] + court[:1])
            with self.assertRaisesRegex(ValueError, "reflected-stride"):
                wrong = views["e"][:]
                wrong[4:12] = wrong[8:12] + wrong[4:8]
                archive.audit_phase({**views, "e": wrong}, court)
            frozen = views["n"][:]
            frozen[-1] = Image.new("RGBA", frozen[12].size)
            frozen[-1].alpha_composite(frozen[12], (0, -2))
            with self.assertRaisesRegex(ValueError, "duplicate-stride-pose"):
                archive.audit_phase({**views, "n": frozen}, court)
            with self.assertRaisesRegex(ValueError, "binding"):
                archive.audit_archive(source, fit, "e" * 64)
            release = dict(archiveSha256=sha, guideSha256=frames.GUIDE_HASH)
            receipt = dict(style="A", master=master, movement="e" * 64, portrait=fit["sourceSha256"],
                           archive=sha, choreography=archive.FORMAT, checks=dict(releases=release),
                           battleSpriteSha256=archive.digest(battle))
            (root / "A.json").write_text(json.dumps(receipt))
            stage = root / "compiled.zip"
            entry = root / "entry.py"
            entry.touch()
            with self.assertRaisesRegex(ValueError, "battle-sprite-receipt"):
                finish_sprite.combine_styles(entry, root, master, stage)
            (root / "battle.webp").write_bytes(battle)
            self.assertEqual(finish_sprite.combine_styles(entry, root, master, stage), (sha, battle))
            asset = "1" * 32
            with patch.dict(sys.modules, motion_worker_paths=SimpleNamespace()):
                delivery = finish_sprite.encode_bound_archive(entry, stage, sha, asset, root / "release",
                    fit["sourceSha256"], fit["sheetSha256"], template, ffmpeg=get_ffmpeg_exe(), battle_sprite=battle)
            folder = root / "release" / "players" / asset
            objects = browser_motion.browser_motion_objects(folder, delivery["version"], fit["sourceSha256"])
            self.assertEqual(browser_motion.worker_delivery_objects(dict(model=delivery, objects=objects),
                                                                    asset, fit["sourceSha256"]), objects)
            manifest = json.loads(objects[delivery["version"] + ".json"])
            self.assertEqual(manifest["combatReactions"], "recoil-v1")
            self.assertEqual(objects[manifest["battleSprite"]], battle)
            self.assertEqual({k: objects[v] for k, v in manifest["home"].items()}, home)
            for field, scale in (("styles", 1.5), ("styles1x", 1)):
                for filename in manifest[field]["A"]:
                    bank = json.loads(decompress(objects[filename]))
                    self.assertEqual(len(bank["pages"]), 1)
                    self.assertEqual(next(iter(bank["pages"].values()))["frames"], 20)
                    for gait, speed in (("walk", 186), ("run", 450)):
                        clip = bank["clips"]["player-" + gait]
                        self.assertEqual(clip["speed"], speed * scale)
                        self.assertEqual(clip["count"], 8)
            for missing in ("battleSprite", "jutsu", "travel"):
                changed = json.loads(json.dumps(manifest))
                del (changed if missing == "battleSprite" else changed["home"])[missing]
                raw = archive.encode(changed)
                name = archive.digest(raw)
                (folder / (name + ".json")).write_bytes(raw)
                with self.assertRaisesRegex(ValueError, "Incomplete Home"):
                    browser_motion.browser_motion_objects(folder, name, fit["sourceSha256"])
            (folder / manifest["home"]["healer"]).write_bytes(home["mining"])
            with self.assertRaisesRegex(ValueError, "checksum"):
                browser_motion.browser_motion_objects(folder, delivery["version"], fit["sourceSha256"])

    def test_refusal_and_budget_stop_before_another_request(self):
        def run(budget=32, decision=True, check=accepted, refuse=False):
            calls = []
            def paint(name, *_args, **_kwargs):
                calls.append(name)
                if refuse:
                    raise figures.PaintingRefused("rejected")
                return self.images[name]
            with self.assertRaises(painter.Refused):
                painter.draw_set(self.images["base"], self.images["rest"], paint, check, lambda _: decision,
                                 lambda _: "left", budget)
            return calls

        self.assertEqual(run(21), [])
        said = StringIO()
        with redirect_stdout(said):
            self.assertEqual(run(decision=False), ["base"])
        self.assertIn("portrait-flagged base 1", said.getvalue())
        self.assertEqual(run(refuse=True), ["base"])
        for hands in ([2] * 7 + [3], [1] * 7):
            # A sheet that keeps failing is repainted up to twice the usual tries while the allowance lasts,
            # and stops at the usual three when the allowance covers no more.
            self.assertEqual(run(check=lambda body: dict(accepted(body), hands=hands)),
                             ["base"] * (2 * figures.ATTEMPTS))

    def test_only_a_confirmed_faulty_sheet_gets_another_slot(self):
        calls, operations, approved = [], [], []

        def respond(body, operation):
            name, attempt = calls[-1]
            operations.append(operation)
            size = painter.layout(name)[2]
            if name == "n-walk" and attempt == 1:
                pixels = frames.png(Image.new("RGBA", size))
            else:
                self.assertIn("RGBA canvas", json.loads(body)["prompt"])
                pixels = frames.png(self.guides[name].resize(size, Image.Resampling.NEAREST))
            return "fixture", {"data": [{"b64_json": base64.b64encode(pixels).decode()}]}

        with TemporaryDirectory() as tmp:
            received = figures.painter(tmp, "fixture", lambda op: op not in operations, respond)

            def paint(name, attempt, body, *, size):
                calls.append((name, attempt))
                if name == "n-walk":
                    return received(name, attempt, body, size=size)
                return self.images[name]

            art, battle = painter.draw_set(self.images["base"], self.images["rest"], paint, accepted,
                lambda raw: approved.append(len(raw)) is None, lambda _: "left", 23, threads=1)
            self.assertCountEqual(calls, [(k, 1) for k in (*frames.SHEETS, "battle")] + [("n-walk", 2)])
            self.assertEqual({r["operation"] for r in figures.billing(tmp)}, set(operations))
            self.assertEqual(len(set(operations)), 2)
            self.assertEqual(len(approved), 22)
            self.assertEqual(len(art["n-walk"]), 8)
            archive.verify_combat(battle)

    def test_no_extra_call_for_an_unknown_submission_or_an_unaffordable_repair(self):
        def run(error, expected, budget):
            calls = []

            def paint(name, attempt, body, *, size):
                calls.append((name, attempt))
                raise error

            with self.assertRaises(expected):
                painter.draw_set(self.images["base"], self.images["rest"], paint, accepted, lambda _: True,
                                 lambda _: "left", budget)
            self.assertEqual(calls, [("base", 1)])

        run(TimeoutError(), TimeoutError, 32)
        run(ValueError("image-edit-output-encoding"), ValueError, 32)
        run(figures.UnusablePainting("image-edit-output-blank"), painter.Refused, 22)
        for sample in (Image.new("RGBA", (64, 64), "blue"), Image.new("RGB", (256, 256), "blue")):
            with self.assertRaisesRegex(figures.UnusablePainting, "format"):
                data = base64.b64encode(frames.png(sample)).decode()
                figures.painting_of({"data": [{"b64_json": data}]}, (256, 256))

    def test_private_progress_retains_only_approved_movement(self):
        def review(body):
            answer = accepted(body)
            if painter.direction("w-run") in body["instructions"]:
                answer["arms_joined"] = False
            return answer

        with (TemporaryDirectory() as tmp, patch.object(painter, "SHEETS", ("base", "w-walk", "w-run"))):
            folder = Path(tmp)
            with self.assertRaisesRegex(painter.Refused, "incomplete"):
                painter.draw_set(self.images["base"], self.images["rest"],
                    lambda name, *a, **kw: self.images[name], review, lambda _: True, lambda _: "left",
                    4, threads=1, trial_review=folder)
            self.assertEqual([p.name for p in folder.iterdir()], ["w-walk.png"])
            expected = frames.register("w-walk", self.images["w-walk"], self.guides["w-walk"])
            self.assertEqual((folder / "w-walk.png").read_bytes(), frames.png(frames.page(expected, 4)))

    def test_lifting_or_resizing_a_pose_cannot_advance_the_stride(self):
        for name in ("w-run", "nw-run", "w-walk", "n-walk"):
            with self.subTest(name=name):
                guide = self.guides[name]
                original = frames.register(name, self.images[name], guide)
                repeated = guide.copy()
                repeated.paste(guide.crop((0, 0, 128, 128)), (384, 128))
                with self.assertRaisesRegex(ValueError, "duplicate-stride-pose"):
                    frames.register(name, frames.png(repeated), guide)
                # A repair can send back a nearby pose at a different scale.
                replacement = original[:]
                box = frames.bounds(original[0])
                drawn = original[0].crop(box).convert("RGBa")
                size = (drawn.width - 3, drawn.height - 4)
                replacement[-1] = Image.new("RGBA", original[0].size, (100, 100, 100, 0))
                replacement[-1].alpha_composite(drawn.resize(size, Image.Resampling.LANCZOS).convert("RGBA"),
                                                (box[0] + 1, box[3] - size[1]))
                self.assertNotEqual(replacement[-1].tobytes(), original[0].tobytes())
                with self.assertRaisesRegex(ValueError, "duplicate-stride-pose"):
                    frames.check_stride(replacement)
                if name.endswith("-walk"):
                    fix = painter.WalkRepair("last pose", (1, 2, 3, 4, 5, 6, 7, 0), tuple(original))
                    with self.assertRaisesRegex(ValueError, "duplicate-stride-pose"):
                        fix.assemble(name, replacement)

    def test_shoulder_anchor_ignores_sleeves_crossing_the_waist(self):
        # The shoulder stays still as the near arm passes from one side to the other.
        poses = []
        for x in (26, 36, 46, 56, 66, 56, 46, 36):
            cell = Image.new("RGBA", (112, 100))
            cell.paste("navy", (41, 0, 71, 100))
            cell.paste("red", (x, 40, x + 20, 54))
            poses.append(cell)
        waist = frames.stride_centers(poses, profile=False, planted=False)
        self.assertGreater(max(waist) - min(waist), 10)
        self.assertEqual(frames.stride_centers(poses, profile=True, planted=False), [56] * 8)
        frames.check_walk_balance(poses)
        swaying = []
        for cell, offset in zip(poses, (-8, -6, 0, 6, 8, 6, 0, -6)):
            shifted = Image.new("RGBA", cell.size)
            shifted.alpha_composite(cell, (offset, 0))
            swaying.append(shifted)
        with self.assertRaisesRegex(ValueError, "walk-weight-shift"):
            frames.check_walk_balance(swaying)
        # Less than 7.5% total travel, yet a sudden 6% jump at the loop seam.
        snapped = []
        for cell, offset in zip(poses, (3, 2, 1, 0, -1, -2, -3, -3)):
            shifted = Image.new("RGBA", cell.size)
            shifted.alpha_composite(cell, (offset, 0))
            snapped.append(shifted)
        with self.assertRaisesRegex(ValueError, "walk-weight-shift"):
            frames.check_walk_balance(snapped)
        for view in ("n", "s"):
            self.assertIn("one foot planted", painter.direction(view + "-walk"))
            self.assertIn("flight phase", painter.direction(view + "-run"))

    def test_background_is_clear_even_below_the_silhouette_threshold(self):
        guide = self.guides["base"]
        fog = Image.new("RGBA", guide.size, (160, 160, 160, 12))
        fog.alpha_composite(guide)
        with self.assertRaisesRegex(ValueError, "background-haze"):
            frames.split_sheet(frames.png(fog), 2)
        self.assertEqual(len(frames.split_sheet(self.images["base"], 2)), 8)

    def test_cut_leaves_space_on_both_sides_of_a_hand(self):
        import numpy as np
        counts = np.zeros(200, dtype=int)
        counts[90:100] = 12
        self.assertEqual(frames.seams(counts, 2), [0, 101, 200])
        counts[101:120] = 12
        counts[80:90] = 12
        with self.assertRaisesRegex(ValueError, "overlapping-frames"):
            frames.seams(counts, 2)

    def test_projected_depth_exchange_and_rear_lead(self):
        for gait in ("walk", "run"):
            self.assertIn("left boot trailing", painter.direction("n-" + gait))
        for arc in ([1, 1, 0, -1, -1, -1, 0, 1], [2, 1, -1, -2, -2, -1, 1, 2]):
            self.assertTrue(painter.projected_swing(arc))
            self.assertTrue(painter.projected_swing([-x for x in arc]))
            self.assertFalse(painter.smooth_swing(arc))
        for arc in ([1]*4+[-1]*4, [2,1,0,-1,-2,-1,0,-2], [1,0,1,0,-1,0,1,1],
                    [2,2,2,2,-1,0,1,2], [1]*8, [1,-1]*4):
            self.assertFalse(painter.projected_swing(arc))

    def test_stride_rejects_a_frozen_or_snapping_arm_even_with_exactly_two_hands(self):
        smooth = [2, 1, 0, -1, -2, -1, 0, 1]
        self.assertTrue(painter.smooth_swing(smooth))
        self.assertTrue(painter.smooth_swing([-v for v in smooth]))
        self.assertTrue(painter.smooth_swing([2, 1, 0, -1, -1, -1, 0, 1]))
        for broken in ([2] * 4 + [-2] * 4, [0] * 8, [2, 0, -2, 0] * 2,
                       [2, 1, 0, -1, -1, -1, -1, 0], [2, 2, 0, -1, -1, 0, 2, 2],
                       [2, 0, 1, -1, -2, -1, 0, 1], [2, 1, 0, 0, 0, 0, -2, 0],
                       [-2, -1, 0, 1, 2, 1, 0, 2], smooth[:-1]):
            self.assertFalse(painter.smooth_swing(broken), broken)
        def blocked(body):
            self.assertIn("swing", body["text"]["format"]["schema"]["properties"])
            return dict(accepted(body), swing=[-2] * 4 + [2] * 4)
        for name in ("s-walk", "s-run", "w-walk", "w-run", "n-walk", "n-run", "sw-walk", "sw-run", "nw-walk", "nw-run"):
            note = painter.checks(name, self.images[name], self.images["base"], None, blocked)
            self.assertIn("elbow", note)
            self.assertIsNone(painter.checks(name, self.images[name], self.images["base"], None, accepted))

    def test_all_runs_require_independent_arm_and_knee_motion(self):
        for view in frames.VIEWS:
            name = view + "-run"
            for track in ("swing", "right_swing", "left_thigh"):
                def frozen(body):
                    self.assertIn(track, body["text"]["format"]["schema"]["required"])
                    return dict(accepted(body), **{track: [0]*8})
                self.assertIn("elbow", painter.checks(name, self.images[name], self.images["base"], None, frozen))
            for track in ("right_swing", "left_thigh"):
                def same_side(body):
                    vote = accepted(body)
                    vote[track] = vote["swing"]
                    return vote
                self.assertIn("elbow", painter.checks(name, self.images[name], self.images["base"], None, same_side))

    def test_run_guide_has_opposing_limbs_and_matching_landings(self):
        from math import dist
        for beat in range(8):
            pose = frames.run_joints(beat)
            opposite = frames.run_joints((beat + 4) % 8)
            for side in (-1, 1):
                for a, b, length in (("hip", "knee", 24), ("knee", "ankle", 24), ("elbow", "hand", 16)):
                    self.assertAlmostEqual(dist(pose[side,a], pose[side,b]), length)
                for part in ("knee", "elbow", "hand", "ankle"):
                    self.assertEqual(pose[side,part][1:], opposite[-side,part][1:])
                if beat in (0, 4):
                    arm = pose[side,"elbow"][1] - pose[side,"shoulder"][1]
                    self.assertLess(arm * pose[side,"knee"][1], 0)
        for view in frames.VIEWS:
            name = view + "-run"
            cells = frames.register(name, frames.run_guide(view), self.guides[name])
            self.assertEqual([frames.GROUND - frames.bounds(c)[3] for c in cells], [6,0,0,5]*2)

    def test_paid_boundary_and_full_portrait_path_use_one_outfit_and_one_combat_paint(self):
        import paint_sprite_style as style
        # The deployed release supplies these four modules. Only the network
        # boundaries and the private bundle are replaced in this test.
        portrait, costume = self.images["base"], self.images["rest"]
        fit = {"sourceSha256": archive.digest(portrait), "sheetSha256": archive.digest(costume)}
        descriptor = archive.encode({"templateSha256": "c" * 64, "fit": fit})
        movement, master_sha = "d" * 64, archive.digest(descriptor)
        sources = {archive.digest(frames.starter_guide(*name.split("-")) if name.endswith(("-walk", "-run"))
                                  else painter.spaced_guide(painter.with_props(name, raw))): name for name, raw in self.guides.items()}
        sources[archive.digest(painter.combat.stance_reference())] = "battle"
        sources[archive.digest(painter.weapon_reference("vanguard", None))] = "vanguard"
        for name in ("jutsu", "healer"):
            sources[archive.digest(painter.technique_reference(name))] = name
        sent = []
        moderated = []

        def submit(body, key, operation):
            self.assertEqual(key, "fixture")
            request = json.loads(body)
            identity, outfit, pose = [base64.b64decode(i["image_url"].split(",")[1]) for i in request["images"][:3]]
            if archive.digest(identity) in sources:
                pose, identity = identity, pose
            name = sources[archive.digest(pose)]
            if name.endswith(("-walk", "-run")):
                self.assertTrue(request["prompt"].startswith("Edit image 1"))
                self.assertEqual(base64.b64decode(request["images"][0]["image_url"].split(",")[1]), pose)
            if name == "s-walk":
                self.assertNotEqual(identity, portrait)
                self.assertIn("facing straight toward us", request["prompt"])
            elif name == "sw-walk":
                self.assertNotEqual(identity, portrait)
                self.assertIn("front-left three-quarter view", request["prompt"])
            elif name == "w-walk":
                self.assertNotEqual(identity, portrait)
                self.assertIn("strict left profile", request["prompt"])
            elif name.startswith(("n-", "nw-")):
                self.assertNotEqual(identity, portrait)
                self.assertIn("seen from behind", request["prompt"])
            else:
                self.assertEqual(identity, portrait)
            if name == "base":
                self.assertEqual(base64.b64decode(request["images"][3]["image_url"].split(",")[1]),
                                 painter.gallery_style.reference())
                self.assertEqual(outfit, painter.leftward(costume))
            else:
                self.assertNotEqual(outfit, costume)
            sent.append((name, operation, archive.digest(outfit)))
            size = tuple(int(x) for x in request["size"].split("x"))
            if name == "battle":
                self.assertIn("two continuous arm silhouettes", request["prompt"])
                image = self.images[name]
            elif name in ("vanguard", "jutsu", "healer", "petTamer"):
                if name == "petTamer":
                    # A sheet painted with the treat and the brush still cuts into eight clean poses.
                    self.assertIn(painter.TASKS[name], request["prompt"])
                elif name == "vanguard":
                    self.assertEqual(pose, painter.weapon_reference("vanguard", None))
                    self.assertIn("closed-fist punch", request["prompt"])
                else:
                    self.assertEqual(pose, painter.technique_reference(name))
                    self.assertIn(painter.TASKS[name], request["prompt"])
                if name != "petTamer":
                    self.assertNotIn("chin level", request["prompt"])
                with Image.open(BytesIO(pose)) as guide:
                    image = frames.png(guide.resize(size))
            else:
                image = frames.png(self.guides[name].resize(size, Image.Resampling.NEAREST))
            return "test-" + operation, {"data": [{"b64_json": base64.b64encode(image).decode()}]}

        bundle = {
            "avatar_worker.portrait": SimpleNamespace(prepare_portrait=lambda raw: SimpleNamespace(png=raw)),
            "make_masked_avatar": SimpleNamespace(read_fitted_master=lambda *_: (fit, costume, None),
                                                TEMPLATES=(), bake_style=None),
            "package_motion_worker": SimpleNamespace(movement_revision=lambda _: movement),
            "shared_walk_batches": SimpleNamespace(use_for_job=None),
        }
        with (TemporaryDirectory() as tmp, patch.dict(sys.modules, bundle), patch.object(sys, "path", sys.path[:]),
              patch.dict(os.environ, {"SPRITE_PORTRAIT_MOTION": "1", "OPENAI_API_KEY": "fixture"}),
              patch.object(figures, "submit_edit", side_effect=submit),
              patch.object(figures, "urlopen", new=approved_review),
              patch.object(figures, "ask_moderation", side_effect=lambda raw, _: moderated.append(len(raw)) is None),
              patch.object(painter.portrait_details, "submit", side_effect=details_kept) as detailed,
              patch.object(painter.arm_lead, "ask", return_value="opposite") as led,
              patch.object(painter.arm_lead, "ask_poses", return_value=tuple(
                  tuple("ahead" if v >= 10 else "behind" if v <= -10 else "hip" for v in pose)
                  for pose in painter.arm_lead.guide_reach())) as posed,
              patch.object(painter.combat, "facing", return_value="left") as orientation):
            root = Path(tmp)
            master = root / "master"
            master.mkdir()
            entry = root / "entry.py"
            entry.touch()
            source = root / "portrait.png"
            source.write_bytes(portrait)
            (master / "candidate.png").write_bytes(costume)
            (master / "fitted-master.json").write_bytes(descriptor)

            def render(revision=movement):
                style.paint(entry, master, master_sha, "A", None, root, revision,
                            portrait_path=source, figures_job="fixture/1", figures_budget=32)

            with self.assertRaises(style.MovementRevisionMismatch):
                render("e" * 64)
            for path, original in ((source, portrait), (master / "candidate.png", costume),
                                   (master / "fitted-master.json", descriptor)):
                path.write_bytes(original + b"wrong")
                with self.assertRaisesRegex(ValueError, "portrait-paint-binding"):
                    render()
                path.write_bytes(original)
            self.assertEqual(sent, [])
            render()
            self.assertCountEqual([row[0] for row in sent], [*frames.SHEETS, "battle"])
            self.assertEqual(len({row[1] for row in sent}), 22)
            self.assertEqual(len({row[2] for row in sent[1:]}), 1)
            self.assertEqual(len(moderated), 22)
            # Two lists and a second look at the first, a look at two poses in every row of the standing, walking and
            # running sheets, and one question about the treat and the brush.
            self.assertEqual(detailed.call_count, 3 + 4 * 11 + 6 + 1)
            orientation.assert_called_once()
            receipt = json.loads((root / "style.json").read_bytes())
            self.assertEqual(receipt["archive"], archive.digest((root / "style.zip").read_bytes()))
            self.assertEqual(receipt["choreography"], archive.FORMAT)
            self.assertEqual(receipt["battleSpriteSha256"], archive.digest((root / "battle.webp").read_bytes()))
            self.assertEqual(receipt["movement"], movement)
            recorded = json.loads((root / "whole-figures.json").read_bytes())
            self.assertEqual({item["operation"] for item in recorded["edits"]}, {row[1] for row in sent})

    def test_walk_feedback_identifies_the_failed_motion_without_rejecting_still_poses(self):
        for name in ("base", "battle", "w-run", "fishing", "jutsu"):
            def still(body):
                self.assertNotIn("stride", body["text"]["format"]["schema"]["properties"])
                self.assertNotIn("Judge stride", body["instructions"])
                return accepted(body)
            self.assertIsNone(painter.checks(name, self.images[name], self.images["base"], None, still))
        for view, fault in zip(frames.VIEWS, ("march", "same_side", "arm_hold", "step_order", "weave"), strict=True):
            name = view + "-walk"
            seen = []
            def feedback(body):
                schema = body["text"]["format"]["schema"]
                seen.append(body)
                self.assertIn("stride", schema["required"])
                self.assertIn("8 to 1", body["instructions"])
                self.assertEqual(set(schema["properties"]["stride"]["enum"]), {"natural", *painter.WALK_FAULTS})
                return dict(accepted(body), stride=fault if len(seen) != 2 else "natural")
            note = painter.checks(name, self.images[name], self.images["base"], None, feedback)
            self.assertEqual(note, painter.WALK_FAULTS[fault])
            self.assertEqual(len(seen), 3)

    def test_walk_can_correct_the_order_and_only_replace_missing_beats(self):
        shuffled, patchy = "sw-walk", "nw-walk"
        source = {name: frames.register(name, self.images[name], self.guides[name])
                  for name in (shuffled, patchy)}
        corrected = frames.register(patchy, self.images[shuffled], self.guides[patchy])
        order = [1, 2, 4, 3, 5, 6, 8, 7]
        holes = [1, 2, 3, 0, 5, 6, 7, 0]
        expected = {shuffled: [source[shuffled][i - 1] for i in order],
                    patchy: [old if number else new for old, new, number in zip(source[patchy], corrected, holes)]}
        calls, moderated = [], []
        reviews = {name: [] for name in (shuffled, patchy)}

        def paint(name, attempt, body, *, size):
            calls.append((name, attempt))
            request = json.loads(body)
            if attempt == 1:
                self.assertEqual(len(request["images"]), 4 if name.endswith("-run") else 3)
                return self.images[name]
            self.assertEqual((name, attempt), (patchy, 2))
            self.assertIn("4, 8", request["prompt"])
            self.assertEqual(len(request["images"]), 4)
            prior = base64.b64decode(request["images"][3]["image_url"].split(",")[1])
            self.assertEqual(prior, frames.png(frames.page(source[patchy], 4)))
            # Simulate a painter changing the entire sheet. Six poses must still be the originals.
            return self.images[shuffled]

        def check(body):
            answer = accepted(body)
            for name, plan in ((shuffled, order), (patchy, holes)):
                if painter.direction(name) not in body["instructions"]:
                    continue
                preview = base64.b64decode(body["input"][0]["content"][0]["image_url"].split(",")[1])
                reviews[name].append(preview)
                if len(reviews[name]) <= 2:
                    if name == shuffled:
                        answer["swing"] = [answer["swing"][i - 1] for i in plan]
                    return dict(answer, stride="step_order", walk_order=plan)
            return answer

        art, battle = painter.draw_set(self.images["base"], self.images["rest"], paint, check,
            lambda raw: moderated.append(archive.digest(raw)) is None, lambda _: "left", 24)
        self.assertCountEqual(calls, [(name, 1) for name in (*frames.SHEETS, "battle")] + [(patchy, 2)])
        self.assertEqual(len(moderated), 24)
        archive.verify_combat(battle)
        for name in reviews:
            first = figures.check_image(frames.png(frames.page(source[name], 4)))
            last = figures.check_image(frames.png(frames.page(expected[name], 4)))
            self.assertNotEqual(first, last)
            self.assertEqual(reviews[name], [first, first, last, last])
            self.assertEqual([x.tobytes() for x in art[name]], [x.tobytes() for x in expected[name]])

    def test_walk_repair_needs_matching_votes_and_never_preserves_a_bad_figure(self):
        name = "nw-walk"
        plan = [1, 2, 4, 3, 5, 6, 8, 7]
        holes = [1, 2, 3, 0, 5, 6, 7, 0]
        original = frames.register(name, self.images[name], self.guides[name])

        def review(first, second):
            votes = iter([first, second])
            return painter.checks(name, self.images[name], self.images["base"], None,
                lambda body: {**accepted(body), "stride": "step_order", "walk_order": plan,
                              "swing": [2, 1, -1, 0, -2, -1, 1, 0], **next(votes)},
                original=original)

        self.assertIsInstance(review({}, {}), painter.WalkRepair)
        self.assertIsInstance(review({"walk_order": holes}, {"walk_order": holes}), painter.WalkRepair)
        for change in ({"stride": "arm_hold"}, {"walk_order": holes}, {"walk_order": []}):
            self.assertIsInstance(review({}, change), str)
        for fault in ({"arms_joined": False}, {"same_character": False}, {"hands": [2] * 7 + [3]},
                      {"stride": "weave", "walk_order": holes}, {"stride": "natural"},
                      {"walk_order": [1, 2, 3, 4, 5, 6, 7, 8]}, {"walk_order": [1] * 8},
                      {"walk_order": [1, 2, 3, 0, 6, 5, 7, 0]}, {"walk_order": [0] * 8}):
            self.assertIsInstance(review(fault, fault), str)
        swing = [2, 1, 0, -1, -2, -1, 0, 1]
        blocked = dict(stride="step_order", walk_order=plan, swing=swing)
        self.assertFalse(painter.walk_proposal(blocked, ["step_order"]))
        blocked["swing"] = [swing[i - 1] for i in plan]
        self.assertEqual(painter.walk_proposal(blocked, ["step_order", "swing"]), tuple(plan))

    def test_reordered_walk_still_needs_two_passes_and_obeys_the_original_limit(self):
        name = "sw-walk"
        plan = [1, 2, 4, 3, 5, 6, 8, 7]
        calls, reviews = [], []

        def check(body):
            if painter.direction(name) not in body["instructions"]:
                return accepted(body)
            reviews.append(body)
            return dict(accepted(body), stride="step_order", walk_order=plan,
                        swing=[2, 1, -1, 0, -2, -1, 1, 0])

        def paint(sheet, attempt, body, *, size):
            calls.append((sheet, attempt))
            return self.images[sheet]

        with patch.object(painter, "SHEETS", ("base", name)):
            for budget, count in ((3, 2), (4, 4), (5, 6)):
                calls.clear()
                reviews.clear()
                with self.assertRaises(painter.Refused):
                    painter.draw_set(self.images["base"], self.images["rest"], paint, check, lambda _: True,
                                     lambda _: "left", budget, threads=1)
                self.assertEqual(len(reviews), count)
                self.assertEqual([i for k, i in calls if k == name], [1, 3] if budget == 5 else [1])

    def test_preview_survives_an_invalid_vote_without_approving_an_unverified_strip(self):
        seen = []
        def review(body):
            if painter.direction("w-run") in body["instructions"]:
                raise ValueError("figure-check-schema")
            if painter.direction("w-walk") in body["instructions"]:
                seen.append(True)
                if len(seen) == 1:
                    raise ValueError("figure-check-schema")
            return accepted(body)
        with TemporaryDirectory() as tmp, patch.object(painter, "SHEETS", ("base", "w-walk", "w-run")):
            calls = []
            def draw(name, attempt, *_a, **_kw):
                calls.append(name)
                return self.images[name]
            result = painter.draw_set(self.images["base"], None, draw, review, lambda _: True, None,
                                       4, trial_review=Path(tmp), movement_preview=True)
            self.assertIsNone(result)
            self.assertEqual(len(seen), 3)
            self.assertCountEqual(calls, ["base", "w-walk", "w-run", "w-run"])
            self.assertEqual([p.name for p in Path(tmp).iterdir()], ["w-walk.png"])

    def test_private_motion_keeps_other_poses_without_repeating_a_lost_submission(self):
        calls = []
        def draw(name, *_a, **_kw):
            calls.append(name)
            if name == "s-run":
                raise json.JSONDecodeError("empty", "", 0)
            return self.images[name]
        with TemporaryDirectory() as tmp:
            painter.draw_set(self.images["base"], None, draw, accepted, lambda _: True, None,
                             5, trial_review=Path(tmp), movement_preview=True, preview_angles=("s",))
            self.assertCountEqual(calls, ["base", "s-walk", "s-run"])
            self.assertEqual([p.name for p in Path(tmp).iterdir()], ["s-walk.png"])

    def test_diagnostic_cycles_cannot_enter_approved_folder_or_anchor_a_run(self):
        observed = []
        def paint(name, attempt, body, *, size):
            if name == "nw-run":
                self.assertEqual(len(json.loads(body)["images"]), 3)
            return self.images[name]
        def review(body):
            answer = accepted(body)
            if "swing" in answer:
                answer["swing"] = [0] * 8
            return answer
        with TemporaryDirectory() as tmp:
            args = (self.images["base"], None, paint, review, lambda _: True, None, 7)
            observe = lambda name, raw, fault: observed.append(name)
            with self.assertRaisesRegex(ValueError, "private-preview-required"):
                painter.draw_set(*args, diagnostic=observe)
            painter.draw_set(*args, trial_review=Path(tmp), movement_preview=True,
                             preview_angles=("nw",), diagnostic=observe)
            # The walk keeps repainting while the allowance of seven still leaves the run its first try.
            self.assertEqual(observed, ["nw-walk"] * 5 + ["nw-run"])
            self.assertEqual(list(Path(tmp).iterdir()), [])

    def test_turnaround_anchors_rear_motion_and_side_walk_without_copying_a_rejected_row(self):
        rest = frames.register("rest", painter.arms_down(self.images["rest"], 3), self.guides["rest"])
        calls = []

        def paint(name, attempt, body, *, size):
            calls.append(name)
            if name == "rest" and attempt == 1:
                return frames.png(Image.new("RGBA", (512, 384)))
            if name in ("n-walk", "n-run", "w-walk"):
                self.assertEqual(calls[:3], ["base", "rest", "rest"])
                offset = 4 if name == "w-walk" else 8
                ref = json.loads(body)["images"][2]["image_url"]
                self.assertEqual(base64.b64decode(ref.split(",")[1]), frames.png(frames.page(rest[offset:offset+4], 2)))
            return self.images[name]

        with TemporaryDirectory() as tmp:
            painter.draw_set(self.images["base"], None, paint, accepted, lambda _: True, None, 7, threads=1,
                             trial_review=Path(tmp), movement_preview=True, preview_angles=("w", "n"))
            self.assertCountEqual([p.name for p in Path(tmp).iterdir()],
                                  ["n-walk.png", "n-run.png", "w-walk.png", "w-run.png"])

    def test_rear_run_repairs_swapped_push_offs_and_reviews_both_steps_again(self):
        calls, votes = [], []
        wrong = [2, 1, 0, 1, -2, -1, 0, -1]
        order = (1, 2, 3, 8, 5, 6, 7, 4)
        self.assertEqual(painter.rear_run_proposal({"swing": wrong}, ["swing"]), order)
        self.assertFalse(painter.rear_run_proposal({"swing": wrong}, ["gear", "swing"]))
        self.assertFalse(painter.rear_run_proposal({"swing": [0]*8}, ["swing"]))
        def paint(name, attempt, body, *, size):
            calls.append(name)
            return self.images[name]

        def review(body):
            answer = accepted(body)
            if painter.direction("n-run") in body["instructions"]:
                votes.append(body["input"][0]["content"][-1]["image_url"])
                if len(votes) <= 2:
                    answer["swing"] = wrong
                    answer["right_swing"] = [-x for x in wrong]
                    answer["left_thigh"] = [-x for x in wrong]
            return answer

        with TemporaryDirectory() as tmp:
            painter.draw_set(self.images["base"], None, paint, review, lambda _: True, None, 4,
                             trial_review=Path(tmp), movement_preview=True, preview_angles=("n",))
            self.assertEqual(calls, ["base", "n-walk", "n-run"])
            self.assertEqual(len(votes), 4)
            self.assertEqual(len(set(votes)), 1)
            cells = frames.register("n-run", self.images["n-run"], self.guides["n-run"])
            self.assertEqual((Path(tmp) / "n-run.png").read_bytes(),
                             frames.png(frames.page([cells[i-1] for i in order], 4)))

    def test_run_uses_approved_walk_and_repaints_missing_gear(self):
        calls = []
        walk = frames.png(frames.page(frames.register("n-walk", self.images["n-walk"], self.guides["n-walk"]), 4))

        def paint(name, attempt, body, *, size):
            calls.append(name)
            if name == "n-run":
                request = json.loads(body)
                self.assertEqual(base64.b64decode(request["images"][3]["image_url"].split(",")[1]), walk)
                if attempt == 2:
                    self.assertIn("Restore the exact accessories", request["prompt"])
            return self.images[name]

        def review(body):
            answer = accepted(body)
            if painter.direction("n-run") in body["instructions"]:
                ref = body["input"][0]["content"][-1]["image_url"]
                self.assertEqual(base64.b64decode(ref.split(",")[1]), figures.check_image(walk))
                if calls.count("n-run") == 1:
                    answer["outfit"] = "gear"
            return answer

        with TemporaryDirectory() as tmp:
            painter.draw_set(self.images["base"], None, paint, review, lambda _: True, None, 4,
                             trial_review=Path(tmp), movement_preview=True, preview_angles=("n",))
            self.assertEqual(calls, ["base", "n-walk", "n-run", "n-run"])
            self.assertTrue((Path(tmp) / "n-run.png").exists())

    def test_paired_retry_restores_phase_before_review_and_playback(self):
        for view in ("s", "n", "w"):
            name = view + "-walk"
            guide = self.guides[name]
            poses = figures._cells(guide, 4, 2)
            paired = frames.png(frames.page([poses[i] for i in frames.PAIRED_BEATS], 4))
            expected = frames.png(frames.page(frames.register(name, self.images[name], guide), 4))
            self.assertEqual(frames.png(frames.page(frames.register(name, paired, guide, paired=True), 4)), expected)
            calls = []

            def paint(sheet, attempt, body, *, size):
                if sheet == name:
                    calls.append(attempt)
                    if attempt == 2:
                        request = json.loads(body)
                        self.assertIn("matched PAIRS", request["prompt"])
                        source = base64.b64decode(request["images"][0]["image_url"].split(",")[1])
                        self.assertEqual(source, frames.walk_guide(view, paired=True))
                        return paired
                return self.images[sheet]

            def review(body):
                answer = accepted(body)
                if painter.direction(name) in body["instructions"] and calls == [1]:
                    answer["swing"] = [0] * 8
                return answer

            with TemporaryDirectory() as tmp:
                painter.draw_set(self.images["base"], None, paint, review, lambda _: True, None, 4,
                                 trial_review=Path(tmp), movement_preview=True, preview_angles=(view,))
                self.assertEqual(calls, [1, 2])
                self.assertEqual((Path(tmp) / (name + ".png")).read_bytes(), expected)

    def test_walk_checks_both_arms_and_support_foot(self):
        for view in frames.VIEWS:
            name = view + "-walk"
            for track in ("right_swing", "left_ankle"):
                def frozen(body):
                    self.assertIn(track, body["text"]["format"]["schema"]["required"])
                    return dict(accepted(body), **{track: [0]*8})
                self.assertIn("elbow", painter.checks(name, self.images[name], self.images["base"], None, frozen))
            cells = frames.register(name, frames.walk_guide(view), self.guides[name])
            self.assertTrue(all(frames.bounds(c)[3] == frames.GROUND for c in cells))

    def test_limb_objection_needs_a_second_review_reporting_the_same_motion(self):
        swing = [2, 1, 0, -1, -2, -1, 0, 1]
        for name, foot in (("w-walk", "left_ankle"), ("sw-walk", "left_ankle"), ("n-run", "left_thigh")):
            unmeasured, same_side = {foot: [0]*8}, {"right_swing": swing}
            mirrored = {"swing": [-x for x in swing], "right_swing": swing, foot: swing}

            def review(*changes):
                asked = iter(changes)
                verdict = painter.checks(name, self.images[name], self.images["base"], None,
                                         lambda body: dict(accepted(body), **next(asked)))
                self.assertEqual(list(asked), [])
                return verdict

            # One unrepeated reading, or two that contradict each other, are not a fault.
            self.assertIsNone(review(unmeasured, {}))
            self.assertIsNone(review({}, unmeasured))
            self.assertIsNone(review(mirrored, {}))
            # Two different objections get the third review before the sheet passes.
            self.assertIsNone(review(unmeasured, same_side, {}))
            self.assertIsNone(review(unmeasured, same_side, mirrored))
            # The same reading twice is, even with another review in between.
            self.assertIn("elbow", review(same_side, same_side))
            self.assertIn("elbow", review(same_side, {"whole_figures": False}, same_side))
            self.assertIn("elbow", review(mirrored, unmeasured, mirrored))
            # Two reviews that agree on both arms confirm it whatever they say about the foot.
            self.assertIn("elbow", review(dict(same_side, **unmeasured), same_side))
            # Every other fault still counts from each review on its own.
            self.assertNotIn("elbow", review({"whole_figures": False}, {"same_character": False}))
            self.assertIsNotNone(review(unmeasured, {"whole_figures": False}, {"whole_figures": False}))

    def test_arm_lead_reviewer_decides_which_arm_leads_a_walk(self):
        import arm_lead
        swing = [2, 1, 0, -1, -2, -1, 0, 1]
        same_side = {"right_swing": swing}

        def review(name, changes, leads):
            asked, seen = iter(changes), []
            said = iter(leads)

            def lead(view, sheet):
                seen.append(view)
                self.assertEqual(sheet, self.images[name])
                return next(said)

            verdict = painter.checks(name, self.images[name], self.images["base"], None,
                                     lambda body: dict(accepted(body), **next(asked)), arms=lead)
            self.assertEqual((list(asked), list(said)), ([], []))
            return verdict, seen

        for name in ("w-walk", "s-walk", "n-walk"):
            view = name.split("-")[0]
            self.assertEqual(review(name, ({}, {}), ("opposite", "opposite")), (None, [view, view]))
            self.assertEqual(review(name, ({}, {}), ("same", "opposite", "opposite"))[0], None)
            self.assertEqual(review(name, ({}, {}), ("same", "unclear"))[0], arm_lead.REPAIRS[view])
            self.assertEqual(review(name, ({}, {}), ("opposite", "same", "same"))[0], arm_lead.REPAIRS[view])
            # The eight-pose limb scores no longer decide the arms of these walks.
            self.assertIsNone(review(name, (same_side, same_side), ("opposite", "opposite"))[0])
            # Any other fault is reported first, without spending an arm review.
            verdict, seen = review(name, ({"whole_figures": False}, {"whole_figures": False}), ())
            self.assertEqual((bool(verdict), seen), (True, []))
        # Views the arm reviewer was not scored on, and runs, keep the limb scores.
        for name in ("nw-walk", "sw-walk"):
            self.assertEqual(review(name, ({}, {}), ()), (None, []))
            self.assertIn("elbow", review(name, (same_side, same_side), ())[0])
        # Runs: the side run is asked which arm leads, and the limb scores fail none of them.
        self.assertEqual(review("w-run", (same_side, same_side), ("opposite", "opposite")), (None, ["w", "w"]))
        self.assertEqual(review("w-run", ({}, {}), ("same", "same"))[0], arm_lead.REPAIRS["w"])
        for name in ("s-run", "n-run", "sw-run", "nw-run"):
            self.assertEqual(review(name, (same_side, same_side), ()), (None, []))

    def test_arm_lead_reads_the_two_heel_contacts_of_an_enlarged_view(self):
        import arm_lead
        from io import BytesIO
        with Image.open(BytesIO(arm_lead.pair_view(self.images["w-walk"]))) as view:
            self.assertEqual((view.mode, view.size), ("RGB", (4 * arm_lead.SIDE, arm_lead.SIDE)))
            self.assertEqual(view.getpixel((2, arm_lead.SIDE // 2)), arm_lead.BACKDROP[:3])
        answer = lambda text: dict(zip("ABCD", text.split()))
        for text, expected in (("near far near far", "opposite"), ("near near far far", "same"),
                               ("level far near far", "opposite"), ("unclear far near near", "same"),
                               ("level level unclear far", "unclear")):
            self.assertEqual(arm_lead.verdict(answer(text)), expected)
        self.assertEqual(arm_lead.verdict(None), "unclear")
        for view in arm_lead.VIEWS:
            body = arm_lead.body(view, self.images[view + "-walk"])
            choices = body["text"]["format"]["schema"]["properties"]["A"]["enum"]
            self.assertEqual((body["model"], body["store"], len(body["input"][0]["content"])),
                             (arm_lead.MODEL, False, 1))
            said = dict(zip("ABCD", (choices[0], choices[1], choices[0], choices[1])))
            reply = {"status": "completed", "model": arm_lead.MODEL,
                     "output": [{"type": "reasoning"}, {"content": [{"type": "output_text", "text": json.dumps(said)}]}]}
            self.assertEqual(arm_lead.answer_of(reply, view), said)
            self.assertIsNone(arm_lead.answer_of(dict(reply, status="incomplete"), view))
            self.assertIsNone(arm_lead.answer_of(dict(reply, model="another-model"), view))
            self.assertIsNone(arm_lead.answer_of(dict(reply, output=[{"content": [
                {"type": "output_text", "text": json.dumps(dict(said, A="sideways"))}]}]), view))
        self.assertEqual(arm_lead.VIEWS, ("w", "s", "n"))
        with self.assertRaisesRegex(ValueError, "arm-lead-unavailable"):
            arm_lead.ask("nw", self.images["nw-walk"], "key")
        with self.assertRaisesRegex(ValueError, "arm-lead-unavailable"):
            arm_lead.ask("w", self.images["w-walk"], "")

    def test_pose_reviewer_sends_back_the_poses_that_contradict_the_guide(self):
        import arm_lead
        from io import BytesIO
        reach = arm_lead.guide_reach()
        place = lambda v: "ahead" if v >= 10 else "behind" if v <= -10 else "hip"
        right = tuple((place(n), place(f)) for n, f in reach)
        self.assertEqual({pose for pose in right}, {("ahead", "behind"), ("behind", "ahead"), ("hip", "hip"),
                                                    ("hip", "ahead"), ("ahead", "hip")} & set(right))
        change = lambda pose, value: tuple(value if i == pose else p for i, p in enumerate(right, 1))
        for view in arm_lead.POSE_VIEWS:
            self.assertEqual(arm_lead.misplaced(view, right), set())
            self.assertEqual(arm_lead.misplaced(view, change(1, ("behind", "behind"))), {1})
            self.assertEqual(arm_lead.misplaced(view, change(5, ("behind", "behind"))), set() if view == "nw" else {5})
            # A trailing far hand may hide behind the body. A leading one may only on the rear diagonal.
            self.assertEqual(arm_lead.misplaced(view, change(1, ("ahead", "hidden"))), set())
            self.assertEqual(arm_lead.misplaced(view, change(5, ("behind", "hidden"))), set() if view == "nw" else {5})
        # The near hand passes the hip in pose 7. Early or late, the arm jumps in motion.
        for view in arm_lead.POSE_VIEWS:
            self.assertEqual(arm_lead.misplaced(view, change(7, ("ahead", "hip"))), {7})
            self.assertEqual(arm_lead.misplaced(view, change(7, ("behind", "hip"))), {7})
            self.assertEqual(arm_lead.misplaced(view, change(7, ("hidden", "hip"))), set())
        # The rear diagonal judges only the near hand, and lets it lie over the hip as it trails.
        self.assertEqual(arm_lead.misplaced("nw", change(5, ("hip", "behind"))), set())
        self.assertEqual(arm_lead.misplaced("nw", change(5, ("ahead", "ahead"))), {5})
        self.assertEqual(arm_lead.misplaced("nw", change(1, ("hip", "behind"))), {1})
        said = lambda *readings: (lambda it: lambda view, sheet: next(it))(iter(readings))
        slip, other = change(1, ("hip", "behind")), change(6, ("ahead", "ahead"))
        self.assertEqual(arm_lead.wrong_poses("w", b"", said(right, right)), [])
        self.assertEqual(arm_lead.wrong_poses("w", b"", said(slip, None, slip)), [1])
        self.assertEqual(arm_lead.wrong_poses("w", b"", said(slip, other)), [])
        self.assertEqual(arm_lead.wrong_poses("nw", b"", said(slip, other)), [])
        self.assertIsNone(arm_lead.wrong_poses("sw", b"", said(None, right, None)))
        # An unreachable reviewer lets the walk through. An unreadable answer does not.
        self.assertEqual(arm_lead.wrong_poses("w", b"", said(slip, arm_lead.UNAVAILABLE)), [])
        calls = []
        def down(view, sheet, key):
            calls.append(key)
            raise ValueError("arm-lead-provider-503")
        with patch.object(arm_lead, "ask", down), patch.object(arm_lead, "ask_poses", down):
            lead, read = arm_lead.reviewers("key", wait=0)
            self.assertEqual((lead("w", b""), read("w", b"")), ("opposite", arm_lead.UNAVAILABLE))
        self.assertEqual(calls, ["key"] * 8)

        def review(name, readings, original=None):
            seen = []

            def read(view, sheet):
                seen.append(view)
                self.assertEqual(sheet, self.images[name])
                return readings[len(seen) - 1]

            verdict = painter.checks(name, self.images[name], self.images["base"], None, accepted,
                                     arms=lambda view, sheet: "opposite", poses=read, original=original)
            return verdict, len(seen)

        with Image.open(BytesIO(self.images["w-walk"])) as sheet:
            cells = figures._cells(sheet, 4, 2)
        for name in ("w-walk", "sw-walk", "nw-walk"):
            self.assertEqual(review(name, (right, right)), (None, 2))
            self.assertEqual(review(name, (slip, slip)), (arm_lead.repaint_note(name[:-5]), 2))
            self.assertEqual(review(name, (None, None, None)), (arm_lead.POSE_UNREAD, 3))
            repair, _ = review(name, (slip, slip), cells)
            self.assertEqual((type(repair), repair.order), (painter.WalkRepair, (0, 2, 3, 4, 5, 6, 7, 8)))
            many = tuple(("hip", "hip") for _ in range(8))
            self.assertEqual(review(name, (many, many), cells)[0], arm_lead.repaint_note(name[:-5]))
            # The rear diagonal is never told to show the far hand in front of the chest.
            self.assertNotEqual(arm_lead.repaint_note("nw"), arm_lead.POSE_REPAINT)
            self.assertIn("no hand or fist in front of the chest", arm_lead.repaint_note("nw"))
            self.assertIn("no hand or fist in front of", painter.direction("nw-walk"))
            # The pose reading replaces the eight-pose limb scores, which misfire on these views.
            swung = lambda body: dict(accepted(body), right_swing=[2, 1, 0, -1, -2, -1, 0, 1])
            self.assertIn("elbow", painter.checks(name, self.images[name], self.images["base"], None, swung))
            self.assertIsNone(painter.checks(name, self.images[name], self.images["base"], None, swung,
                                             arms=lambda view, sheet: "opposite",
                                             poses=lambda view, sheet: right))
        # Front and back walks, and runs, are never read pose by pose.
        for name in ("s-walk", "n-walk", "w-run"):
            self.assertEqual(review(name, ()), (None, 0))
        body = arm_lead.pose_body("sw", self.images["sw-walk"])
        said = {f"pose{i}": {"near": n, "far": f} for i, (n, f) in enumerate(right, 1)}
        reply = {"status": "completed", "model": arm_lead.MODEL,
                 "output": [{"content": [{"type": "output_text", "text": json.dumps(said)}]}]}
        self.assertEqual((body["model"], body["store"]), (arm_lead.MODEL, False))
        self.assertEqual(arm_lead.reading_of(reply), right)
        self.assertIsNone(arm_lead.reading_of(dict(reply, status="incomplete")))
        with self.assertRaisesRegex(ValueError, "arm-lead-unavailable"):
            arm_lead.ask_poses("s", self.images["s-walk"], "key")

    def test_walk_joints_follow_two_opposed_steps_with_a_level_head(self):
        from math import dist
        for beat in range(8):
            joints = frames.walk_joints(beat)
            self.assertEqual(joints["head"][:2], joints["chest"][:2])
            self.assertLessEqual(min(joints[side, "ankle"][2] for side in (-1, 1)), 5)
            for side in (-1, 1):
                hand = joints[side, "hand"]
                for a, b, length in (("hip", "knee", 24), ("knee", "ankle", 24),
                                     ("ankle", "toe", 9), ("elbow", "hand", 16)):
                    self.assertAlmostEqual(dist(joints[side,a], joints[side,b]), length)
                self.assertEqual(hand[1:], frames.walk_joints((beat+4)%8)[-side, "hand"][1:])
                if beat % 4 != 2:
                    self.assertLess((hand[1]-1) * joints[side, "ankle"][1], 0)
        for view in frames.VIEWS:
            cells = frames.split_sheet(frames.walk_guide(view), 2)
            self.assertEqual(len({cell.tobytes() for cell in cells}), 8)

    def test_rig_bakes_before_moderation_and_review_and_preserves_runs(self):
        from portrait_rig import rig_walk
        source = frames.register("w-walk", self.images["w-walk"], self.guides["w-walk"])
        baked = frames.png(frames.page(rig_walk("w", source), 4))
        reviewed = []
        moderated = []
        def check(body):
            if painter.direction("w-walk") in body["instructions"]:
                reviewed.append(base64.b64decode(body["input"][0]["content"][0]["image_url"].split(",")[1]))
            return accepted(body)
        with TemporaryDirectory() as tmp:
            painter.draw_set(self.images["base"], None, lambda name,*a,**kw: self.images[name], check,
                             lambda raw: moderated.append(raw) is None, None, 3, trial_review=Path(tmp),
                             movement_preview=True, preview_angles=("w",), rigged_walk=True)
            self.assertIn(baked, moderated)
            self.assertEqual(reviewed, [figures.check_image(baked)]*2)
            self.assertEqual((Path(tmp)/"w-walk.png").read_bytes(), baked)
            run = frames.register("w-run", self.images["w-run"], self.guides["w-run"])
            self.assertEqual((Path(tmp)/"w-run.png").read_bytes(), frames.png(frames.page(run, 4)))

    def test_rear_walk_rejects_a_dominant_boot_but_ignores_unclear_contacts(self):
        from portrait_rig import check_rear_contacts
        def pose(x, width=10):
            cell = Image.new("RGBA", (144, 144))
            cell.paste("white", (55, 8, 89, 123))
            cell.paste("white", (x, 123, x+width, 139))
            return cell
        for lead, other in [(pose(57), pose(77)), (pose(77), pose(57))]:
            with self.assertRaisesRegex(ValueError, "rear-walk-contact"):
                check_rear_contacts([lead]*6 + [other]*2)
            check_rear_contacts([lead]*4 + [other]*4)
            check_rear_contacts([lead]*5 + [pose(48, 24), pose(67), other])

    def test_rear_hitch_repair_keeps_contacts_and_protects_the_loop_seam(self):
        import numpy as np
        from portrait_rig import _rear_order
        cost = np.full((8, 8), 100.)
        self.assertEqual(_rear_order(cost).tolist(), list(range(8)))
        cost[3, 4] = cost[4, 3] = 180
        self.assertEqual(_rear_order(cost).tolist(), [0, 1, 3, 2, 4, 5, 7, 6])
        for seam in (120, 10):
            cost[0, 6] = cost[6, 0] = seam
            self.assertEqual(_rear_order(cost).tolist(), list(range(8)))

    def test_rig_is_repeatable_for_every_walk_view(self):
        from portrait_rig import rig_walk
        art = {}
        for view in frames.VIEWS:
            name = view+"-walk"
            cells = frames.register(name, self.images[name], self.guides[name])
            poses = rig_walk(view, cells)
            for source, pose in zip(cells, poses):
                _, top, _, bottom = frames.bounds(source)
                body = (0, top + round(.205 * (bottom - top)), source.width, source.height)
                self.assertEqual(source.crop(body).tobytes(), pose.crop(body).tobytes())
            self.assertEqual([pose.tobytes() for pose in poses],
                             [pose.tobytes() for pose in rig_walk(view, cells)])
            self.assertFalse(frames.diagonal_head_forward(poses))
            art[name] = poses
            art[view+"-run"] = poses
        art["base"] = art["s-walk"]
        art["rest"] = art["s-walk"] + art["n-walk"][:4]
        for view in browser_motion.DIRECTIONS:
            frames.check_stride(frames.facing(art, view)[4:12])

    def test_diagonal_walk_detects_a_persistent_forward_head(self):
        def pose(offset):
            cell = Image.new("RGBA", (144, 144))
            cell.paste("white", (60-offset, 10, 84-offset, 34))
            cell.paste("white", (52, 34, 92, 130))
            return cell
        upright, forward = pose(4), pose(8)
        self.assertFalse(frames.diagonal_head_forward([upright]*6 + [forward]*2))
        self.assertTrue(frames.diagonal_head_forward([forward]*6 + [upright]*2))
        raw = frames.png(frames.page([forward]*8, 4))
        for name in ("sw-walk", "nw-walk"):
            self.assertIn("collar", painter.checks(name, raw, self.images["base"], None, accepted))
        self.assertIsNone(painter.checks("nw-run", raw, self.images["base"], None, accepted))

    def test_bad_walking_posture_blocks_even_a_passing_global_head_vote(self):
        for name in ("sw-walk", "nw-walk", "w-walk", "n-walk", "s-walk"):
            def check(body):
                answer = accepted(body)
                self.assertTrue(answer["head_aligned"])
                answer["walk_posture"]["pose8"] = "forward"
                return answer
            note = painter.checks(name, self.images[name], self.images["base"], None, check)
            self.assertIn("skull", note)
        def run(body):
            self.assertNotIn("walk_posture", body["text"]["format"]["schema"]["required"])
            return accepted(body)
        self.assertIsNone(painter.checks("sw-run", self.images["sw-run"], self.images["base"], None, run))

    def test_bad_head_or_view_cannot_be_fixed_by_reordering_a_walk(self):
        for name, bad, note in (("n-walk", {"views": ["front"] * 8}, "Wrong angle"),
                                ("nw-run", {"views": ["front-left"] + ["back-left"] * 7}, "Wrong angle"),
                                ("sw-walk", {"head_aligned": False}, "skull"),
                                ("base", {"views": ["front-left"] * 8}, "Wrong angle")):
            if "views" in bad:
                bad["views"] = {f"pose{i+1}": v for i, v in enumerate(bad["views"])}
            reason = painter.checks(name, self.images[name], self.images["base"], None,
                lambda body: {**accepted(body), **bad})
            if name == "base":  # Corrected on the same sheet, so the refusal names the figures.
                self.assertEqual(reason.poses, (5, 6, 7, 8))
                reason = reason.note
            self.assertIn(note, reason)

    def test_profile_review_schema_is_strict_and_only_applies_to_side_views(self):
        def parse(values, profile=True, walking=False):
            content = [dict(type="output_text", text=json.dumps(values))]
            return figures.check_verdict(dict(status="completed", model=figures.CHECK_MODEL,
                output=[dict(type="message", content=content)]), profile=profile,
                stride_choices=("natural", *painter.WALK_FAULTS) if walking else ())

        approved = dict(figures.PASS, hands=[1] * 8, frames="walk")
        swing = [2, 1, 0, -1, -2, -1, 0, 1]
        self.assertEqual(parse(dict(approved, swing=swing))["swing"], swing)
        self.assertEqual(parse(approved, False), approved)
        natural = dict(approved, stride="natural", walk_order=[])
        self.assertEqual(parse(natural, False, True), natural)
        repair = dict(approved, stride="step_order", walk_order=[1, 2, 3, 0, 5, 6, 7, 0])
        self.assertEqual(parse(repair, False, True), repair)
        for malformed in (approved, dict(natural, stride=True), dict(natural, stride="maybe"),
                          dict(approved, stride="natural")):
            with self.assertRaisesRegex(ValueError, "schema"):
                parse(malformed, False, True)
        for bad in (None, 1, "12345678", [1] * 7, [0] * 9, [False] * 8, [9] * 8, [-1] * 8):
            with self.assertRaisesRegex(ValueError, "schema"):
                parse(dict(natural, walk_order=bad), False, True)
        with self.assertRaisesRegex(ValueError, "schema"):
            parse(approved)
        for bad in ([True] * 8, [3] * 8, "2", [0] * 7, [0] * 9, [0] * 17):
            with self.assertRaisesRegex(ValueError, "schema"):
                parse(dict(approved, swing=bad))

    def test_a_canvas_header_alone_does_not_make_a_home_page(self):
        sheet = Image.new("RGBA", (768, 384))
        sheet.alpha_composite(self.guides["mining"])
        data = archive.webp(sheet)
        browser_motion.check_home_page("mining", data)
        alpha = int.from_bytes(data[34:38], "little")
        vp8 = 38 + alpha + (alpha & 1)
        header_only = data[:4] + (22).to_bytes(4, "little") + data[8:30]
        for damaged in (header_only, data[:30] + b"JUNK" + data[34:],
                        data[:34] + bytes([255]) * 4 + data[38:],
                        data[:vp8 + 4] + bytes(4) + data[vp8 + 8:],
                        data[:vp8 + 14] + bytes(2) + data[vp8 + 16:]):
            with self.assertRaisesRegex(ValueError, "Home sprite"):
                browser_motion.check_home_page("mining", damaged)

    def test_bad_art_does_not_become_a_model(self):
        guide = self.guides["base"]
        with self.assertRaisesRegex(ValueError, "incomplete"):
            archive.build_archive(None, {}, {}, "")
        with self.assertRaisesRegex(ValueError, "background-or-crop"):
            frames.register("base", frames.png(Image.new("RGBA", guide.size, "white")), guide)
        with self.assertRaisesRegex(ValueError, "duplicate"):
            frames.check_distinct([guide, guide.copy()])
        with self.assertRaisesRegex(ValueError, "combat-required"):
            archive.verify_combat(None)
        with self.assertRaisesRegex(ValueError, "Home sprite"):
            browser_motion.check_home_page("travel", archive.webp(guide))
        with self.assertRaisesRegex(ValueError, "yellow-fringe"):
            cell = Image.new("RGBA", (144, 144))
            cell.paste((255, 230, 50, 255), (22, 8, 124, 138))
            frames.check_frame(cell)
