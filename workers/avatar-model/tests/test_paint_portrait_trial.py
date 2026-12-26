"""Exercise the optional private trial without submitting work to the hosted worker."""
from hashlib import sha256
import json
import os
from pathlib import Path
import struct
import sys
from tempfile import TemporaryDirectory
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, patch

import modal

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
with patch.object(modal, "is_local", return_value=False):
    import modal_portrait_trial as trial


class PortraitTrial(unittest.TestCase):
    def setUp(self):
        self.portrait = b"test portrait"
        self.asset = "a" * 32
        self.source = sha256(self.portrait).hexdigest()
        self.sheet = b"fitted costume"
        sheet_hash = sha256(self.sheet).hexdigest()
        self.descriptor = json.dumps({"fit": {"sourceSha256": self.source, "sheetSha256": sheet_hash}}).encode()
        self.master = sha256(self.descriptor).hexdigest()
        self.fit = dict(receipt=dict(declined=None, fittedMasterSha256="c" * 64), descriptor=b"screened")
        self.paint = Mock()
        self.paint.remote.return_value = dict(descriptor=self.descriptor, sheet=self.sheet, screened="c" * 64,
            receipt=dict(sourceSha256=self.source, fittedMasterSha256=self.master, sheetSha256=sheet_hash))
        self.render = Mock()
        self.render.spawn.side_effect = self.spawn
        self.finish = Mock()
        self.finish.remote.return_value = {"model": {"assetId": self.asset}}
        self.stage = dict(movement="d" * 64, choreography="portrait-poses-v1", master=self.master,
                          portrait=self.source, battleSpriteSha256="e" * 64)

    def spawn(self, descriptor, sheet, master, style, asset, portrait=None, combat_weapon=None):
        return SimpleNamespace(object_id="fc-" + style, get=lambda: {"receipt": dict(self.stage, style=style)})

    def run_trial(self, **options):
        with patch.multiple(trial, paint_trial=self.paint, render_trial=self.render, assemble_trial=self.finish):
            return trial.run_fitted_trial(self.portrait, self.source, self.asset, self.fit, **options)

    def test_only_explicit_motion_uses_the_paid_single_style_path(self):
        result = self.run_trial(portrait_motion=True)
        self.assertEqual(result["sourceSha256"], self.source)
        self.paint.remote.assert_called_once_with(self.asset, b"screened", "c" * 64,
                                                  self.portrait, self.source, True)
        self.render.spawn.assert_called_once_with(self.descriptor, self.sheet, self.master, "A",
                                                  self.asset, self.portrait)
        self.finish.remote.assert_called_once_with(self.asset, self.descriptor, self.master,
                                                   {"A": "fc-A"}, self.stage["movement"])

    def test_each_weapon_reaches_the_painter_and_assembly_without_an_extra_edit_pass(self):
        from browser_motion import COMBAT_WEAPONS
        for weapon in COMBAT_WEAPONS:
            with self.subTest(weapon=weapon):
                self.stage["combatWeapon"] = weapon
                self.run_trial(portrait_motion=True, combat_weapon=weapon)
                self.render.spawn.assert_called_with(self.descriptor, self.sheet, self.master,
                                                     "A", self.asset, self.portrait, combat_weapon=weapon)
                self.finish.remote.assert_called_with(self.asset, self.descriptor, self.master,
                                                      {"A": "fc-A"}, self.stage["movement"], combat_weapon=weapon)
        self.assertEqual(self.render.spawn.call_count, len(COMBAT_WEAPONS))
        self.assertEqual(self.paint.remote.call_count, len(COMBAT_WEAPONS))

    def test_no_paid_step_with_an_invalid_choice_and_no_fallback_to_another_weapon(self):
        for motion, weapon in ((False, "axe"), (True, "unknown"), (True, "")):
            with self.assertRaisesRegex(ValueError, "invalid-trial-combat-weapon"):
                self.run_trial(portrait_motion=motion, combat_weapon=weapon)
        self.paint.remote.assert_not_called()
        self.render.spawn.assert_not_called()
        with self.assertRaisesRegex(ValueError, "trial-style-weapon-mismatch"):
            self.run_trial(portrait_motion=True, combat_weapon="axe")
        self.stage["combatWeapon"] = "spear"
        with self.assertRaisesRegex(ValueError, "trial-style-weapon-mismatch"):
            self.run_trial(portrait_motion=True, combat_weapon="axe")
        self.finish.remote.assert_not_called()

    def test_private_submission_and_collection_require_the_exact_requested_weapon(self):
        with (TemporaryDirectory() as folder, patch.object(trial, "PORTRAIT_MOTION", True),
              patch.object(trial.modal, "enable_output"), patch.object(trial.app, "run"),
              patch.object(trial.portrait_to_game_model, "spawn", return_value=SimpleNamespace(object_id="fc-demo")) as spawn):
            source = Path(folder) / "portrait.png"
            source.write_bytes(self.portrait)
            out = Path(folder) / "trial"
            with self.assertRaisesRegex(ValueError, "invalid-trial-combat-weapon"):
                trial.submit(source, out, portrait_motion=True, combat_weapon="any")
            self.assertFalse(out.exists())
            spawn.assert_not_called()
            trial.submit(source, out, portrait_motion=True, combat_weapon="fan")
            receipt = json.loads((out / "submission.json").read_bytes())
            self.assertEqual(receipt["combatWeapon"], "fan")
            asset = receipt["assetId"]
            spawn.assert_called_once_with(self.portrait, self.source, asset, True, combat_weapon="fan")
            with (patch.object(trial.modal.FunctionCall, "from_id") as lookup,
                  patch("browser_motion.worker_delivery_objects", side_effect=lambda result, *_: result["objects"])):
                for weapon in ("staff", None, "fan"):
                    raw = json.dumps(dict(portraitSha256=self.source, combatWeapon=weapon, home={},
                                          styles1x={}, battleSprite="sprite")).encode()
                    version = sha256(raw).hexdigest()
                    lookup.return_value.get.return_value = dict(
                        model=dict(assetId=asset, version=version, objects=1, bytes=len(raw)),
                        sourceSha256=self.source, objects={version + ".json": raw})
                    if weapon != "fan":
                        with self.assertRaisesRegex(ValueError, "trial-delivery-weapon-mismatch"):
                            trial.collect(out)
                        self.assertFalse((out / "sector-models").exists())
                    else:
                        trial.collect(out)
                        self.assertEqual((out / "sector-models" / "players" / asset / (version + ".json")).read_bytes(), raw)

    def test_default_remains_three_styles_without_portrait_edits(self):
        self.run_trial()
        self.assertFalse(self.paint.remote.call_args.args[-1])
        self.assertEqual([c.args for c in self.render.spawn.call_args_list],
                         [(self.descriptor, self.sheet, self.master, style, self.asset) for style in "ABC"])
        self.assertEqual(self.finish.remote.call_args.args[3], {s: "fc-" + s for s in "ABC"})

    def test_an_incomplete_preview_never_reaches_assembly_or_the_model_directory(self):
        raw = b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR" + struct.pack(">IIBB", 576, 288, 8, 6) + bytes(7)
        name = "w-walk.png"
        result = dict(assetId=self.asset, sourceSha256=self.source, master=self.master,
                      trialReview={name: raw}, hashes={name: sha256(raw).hexdigest()})
        self.render.spawn.side_effect = None
        self.render.spawn.return_value = SimpleNamespace(get=lambda: result)
        self.assertIs(self.run_trial(portrait_motion=True), result)
        with patch.dict(result, master="2" * 64), self.assertRaisesRegex(ValueError, "binding"):
            self.run_trial(portrait_motion=True)
        self.finish.remote.assert_not_called()
        with TemporaryDirectory() as folder:
            output = Path(folder)
            receipt = dict(assetId=self.asset, sourceSha256=self.source, portraitMotion=True,
                           callId="fc-review", environment=trial.ENVIRONMENT)
            (output / "submission.json").write_text(json.dumps(receipt))
            for change in (dict(assetId="3" * 32), dict(sourceSha256="4" * 64), dict(model={}),
                           dict(hashes={name: "5" * 64}), dict(trialReview={"../bad.png": raw},
                           hashes={"../bad.png": sha256(raw).hexdigest()})):
                with self.assertRaises(ValueError):
                    trial.collect_review(output, receipt, {**result, **change})
            self.assertFalse((output / "incomplete-review").exists())
            with patch.object(trial.modal.FunctionCall, "from_id") as lookup:
                lookup.return_value.get.return_value = result
                trial.collect(output)
            self.assertEqual((output / "incomplete-review" / name).read_bytes(), raw)
            self.assertFalse((output / "result.json").exists())
            self.assertFalse((output / "sector-models").exists())

    def test_a_stale_or_unbound_renderer_cannot_pass_the_trial(self):
        for key in ("master", "portrait", "choreography", "battleSpriteSha256"):
            with patch.dict(self.stage, {key: None}), self.assertRaisesRegex(ValueError, "invalid-trial-portrait"):
                self.run_trial(portrait_motion=True)
        self.finish.remote.assert_not_called()
        self.fit["receipt"]["declined"] = "unsupported"
        self.paint.remote.reset_mock()
        with self.assertRaisesRegex(ValueError, "intake-declined"):
            self.run_trial(portrait_motion=True)
        self.paint.remote.assert_not_called()

    def test_mode_is_fixed_before_billing_and_cannot_reuse_older_images(self):
        for key in ("READER_IMAGE_ID", "MOTION_IMAGE_ID", "ASSEMBLY_IMAGE_ID", "ASSEMBLY_COMBINER"):
            env = {"SPRITE_TRIAL_" + key: "previous"}
            with self.assertRaisesRegex(ValueError, "requires-current"):
                trial.configure_trial(True, env)
            self.assertNotIn("SPRITE_PORTRAIT_MOTION", env)
        with patch.dict(os.environ, {}, clear=True):
            for mode in (True, False):
                trial.configure_trial(mode, os.environ)
                trial.verify_mode(mode)
                with self.assertRaisesRegex(ValueError, "setting-mismatch"):
                    trial.read_trial.local(self.portrait, self.source, not mode)
                with self.assertRaisesRegex(ValueError, "setting-mismatch"):
                    trial.paint_trial.local(self.asset, self.descriptor, self.master, self.portrait,
                                            self.source, not mode)

    def test_render_uses_the_same_portrait_and_assembly_omits_media(self):
        worker = Mock()
        calls = {"A": "fc-A"}
        result = worker.finish_styles.local.return_value = {"model": {}, "objects": {}}
        with (patch.dict(sys.modules, modal_sprite_worker=worker), patch.object(sys, "path", sys.path[:]),
              patch.dict(os.environ, SPRITE_PORTRAIT_MOTION="1"),
              patch.object(trial, "verify_portrait_delivery") as verify, patch.object(trial.subprocess, "run") as run):
            with self.assertRaisesRegex(ValueError, "setting-mismatch"):
                trial.render_trial.local(self.descriptor, self.sheet, self.master, "A", self.asset)
            with self.assertRaisesRegex(ValueError, "invalid-trial-portrait-style"):
                trial.render_trial.local(self.descriptor, self.sheet, self.master, "B", self.asset, self.portrait)
            trial.render_trial.local(self.descriptor, self.sheet, self.master, "A", self.asset, self.portrait)
            worker.render_style.local.assert_called_once_with(self.descriptor, self.sheet, self.master, "A",
                                                             painted_for=self.asset, portrait=self.portrait)
            self.assertIs(trial.assemble_trial.local(self.asset, self.descriptor, self.master, calls, "d" * 64), result)
            verify.assert_called_once_with(result, self.asset, self.source)
            run.assert_not_called()

    def test_submission_and_collection_bind_the_trial_before_writing_any_art(self):
        spawn = Mock(return_value=SimpleNamespace(object_id="fc-example"))
        with (TemporaryDirectory() as folder, patch.object(trial, "PORTRAIT_MOTION", True),
              patch.object(trial.modal, "enable_output"), patch.object(trial.app, "run"),
              patch.object(trial.portrait_to_game_model, "spawn", spawn)):
            source = Path(folder) / "portrait.png"
            source.write_bytes(self.portrait)
            out = Path(folder) / "trial"
            with self.assertRaisesRegex(ValueError, "setting-mismatch"):
                trial.submit(source, out)
            self.assertFalse(out.exists())
            trial.submit(source, out, portrait_motion=True)
            receipt = json.loads((out / "submission.json").read_bytes())
            self.assertIs(receipt["portraitMotion"], True)
            spawn.assert_called_once_with(self.portrait, self.source, receipt["assetId"], True)
            with self.assertRaises(FileExistsError):
                trial.submit(source, out, portrait_motion=True)
            spawn.assert_called_once()
            raw = json.dumps({"portraitSha256": self.source}).encode()
            version = sha256(raw).hexdigest()
            result = dict(model=dict(assetId=receipt["assetId"], version=version, objects=1, bytes=len(raw)),
                          sourceSha256=self.source, objects={version + ".json": raw})
            with patch.object(trial.modal.FunctionCall, "from_id") as lookup:
                lookup.return_value.get.return_value = result
                with self.assertRaises((KeyError, ValueError)):
                    trial.collect(out)
            self.assertFalse((out / "sector-models").exists())
