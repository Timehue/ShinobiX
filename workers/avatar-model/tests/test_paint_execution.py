"""Exercise the deployed function body locally with interrupted provider execution."""
from contextlib import ExitStack
from hashlib import sha256
import json
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import modal


class PaintExecutionTest(unittest.TestCase):
    def test_duplicate_execution_cannot_issue_another_edit_after_a_billed_interruption(self):
        with patch.dict("os.environ", SPRITE_PAINTED_COSTUMES="1"), patch.object(modal, "is_local", return_value=False):
            import modal_sprite_worker as service

        portrait = b"private portrait"
        source = sha256(portrait).hexdigest()
        metadata = json.dumps({"version":1, "templateSha256":"a"*64, "fit":{
            "sourceSha256":source, "template":"male-coat-template.json", "declined":None}}).encode()
        master = sha256(metadata).hexdigest()
        asset = "1"*32
        receipt = {"operation":"costume-1", "requestId":"local-rehearsal", "model":"test",
                   "size":"1536x960", "quality":"high", "usage":{"total_tokens":100}}
        records = {}

        class Claims:
            def put(self, key, value, *, skip_if_exists=False):
                if skip_if_exists and key in records:
                    return False
                records[key] = dict(value)
                return True

        def interrupt(command, *, check):
            self.assertTrue(check)
            self.assertEqual(records[asset], {"master":master, "portrait":source, "callId":"fc-first"})
            work = Path(command[3])
            self.assertEqual((work/"portrait").read_bytes(), portrait)
            self.assertEqual((work/"screened.json").read_bytes(), metadata)
            journal = work/"edits/edit-1/provider.json"
            journal.parent.mkdir(parents=True)
            journal.write_text(json.dumps(receipt))
            raise subprocess.CalledProcessError(1, "local paint process interrupted after edit")

        with TemporaryDirectory() as temp, ExitStack() as stack:
            installation = Path(temp)
            (installation/"entry.txt").write_text(str(installation/"entry.py"))
            stack.enter_context(patch.object(service, "INSTALL", installation))
            stack.enter_context(patch.object(modal.Dict, "from_name", return_value=Claims()))
            stack.enter_context(patch.object(modal, "current_function_call_id", side_effect=["fc-first","fc-second"]))
            # The costume painting runs through run_step, which keeps the step's stderr for a failure's message.
            painter = stack.enter_context(patch.object(service, "run_step",
                                                       side_effect=lambda command, **_: interrupt(command, check=True)))
            with self.assertRaises(subprocess.CalledProcessError):
                service.paint_costume.local(asset, metadata, master, portrait, source)
            with self.assertRaisesRegex(ValueError, "already-claimed"):
                service.paint_costume.local(asset, metadata, master, portrait, source)
            painter.assert_called_once()
        self.assertEqual(records[asset], {"master":master,"portrait":source,"callId":"fc-first","edits":[receipt]})


class RepaintRoundTest(unittest.TestCase):
    """A first round the rig refused three times gets one fresh round inside the same costume call."""

    def run_costume(self, first_round_code, *, late=False):
        with patch.dict("os.environ", SPRITE_PAINTED_COSTUMES="1"), patch.object(modal, "is_local", return_value=False):
            import modal_sprite_worker as service

        portrait = b"private portrait"
        source = sha256(portrait).hexdigest()
        metadata = json.dumps({"version":1, "templateSha256":"a"*64, "fit":{
            "sourceSha256":source, "template":"male-coat-template.json", "declined":None}}).encode()
        asset = "3"*32
        stores, rounds = {}, []

        class Store:
            def __init__(self, name):
                self.rows = stores.setdefault(name, {})

            def put(self, key, value, *, skip_if_exists=False):
                if skip_if_exists and key in self.rows:
                    return False
                self.rows[key] = value
                return True

        def journal(folder, number):
            slot = folder/f"edit-{number}"
            slot.mkdir(parents=True)
            (slot/"provider.json").write_text(json.dumps({"operation":f"{folder.name}-{number}","requestId":"r",
                                                          "model":"m","size":"1536x960","quality":"high","usage":None}))

        def run(command, *, check, timeout=None):
            script, work = Path(command[1]).name, Path(command[3])
            if script != "paint_admitted_costume.py":
                return  # The combat painting; its own tests cover it.
            rounds.append(command[8:])
            if not command[8:]:
                for number in (1, 2, 3):
                    journal(work/"edits", number)
                raise subprocess.CalledProcessError(first_round_code, "three refused paintings")
            journal(work/"edits-2", 1)
            out = work/"painted"
            out.mkdir()
            (out/"read.json").write_text(json.dumps({"fittedMasterSha256":"c"*64}))
            (out/"fitted-master.json").write_bytes(b"descriptor")
            (out/"candidate.png").write_bytes(b"sheet")

        with TemporaryDirectory() as temp, ExitStack() as stack:
            installation = Path(temp)
            (installation/"entry.txt").write_text(str(installation/"entry.py"))
            stack.enter_context(patch.object(service, "INSTALL", installation))
            stack.enter_context(patch.object(modal.Dict, "from_name", side_effect=lambda name, **_: Store(name)))
            stack.enter_context(patch.object(modal, "current_function_call_id", return_value="fc-first"))
            stack.enter_context(patch.object(subprocess, "run", side_effect=run))
            stack.enter_context(patch.object(service, "run_step", side_effect=lambda command, **_: run(command, check=True)))
            if late:  # A round that left less than the room a second one needs.
                stack.enter_context(patch.object(service, "REPAINT_ROOM", service.PAINT_TIMEOUT + 1))
            self.raised = None
            try:
                result = service.paint_costume.local(asset, metadata, sha256(metadata).hexdigest(), portrait, source)
            except (subprocess.CalledProcessError, ValueError) as error:
                result, self.raised = None, error
        edits = stores["shinobix-avatar-costume-executions"][asset]["edits"]
        return result, rounds, [edit["operation"] for edit in edits]

    def test_a_refused_first_round_paints_a_second_and_bills_all_six_edits(self):
        result, rounds, edits = self.run_costume(3)
        self.assertEqual(rounds, [[], ["--round", "2"]])
        self.assertEqual((result["sheet"], result["descriptor"]), (b"sheet", b"descriptor"))
        self.assertEqual(edits, ["edits-1", "edits-2", "edits-3", "edits-2-1"])

    def test_a_crash_is_not_repainted(self):
        result, rounds, edits = self.run_costume(1)
        self.assertIsNone(result)
        self.assertEqual(rounds, [[]])
        self.assertEqual(edits, ["edits-1", "edits-2", "edits-3"])

    def test_no_second_round_without_the_time_for_one(self):
        result, rounds, _ = self.run_costume(3, late=True)
        self.assertIsNone(result)
        self.assertEqual(rounds, [[]])
        # Refused paintings are the portrait's verdict: the game ends the job instead of retrying it.
        self.assertIsInstance(self.raised, ValueError)
        self.assertEqual(str(self.raised), "costume-refused")

    def test_a_crash_is_not_reported_as_a_refusal(self):
        result, rounds, _ = self.run_costume(1)
        self.assertIsNone(result)
        self.assertEqual(rounds, [[]])
        self.assertIsInstance(self.raised, subprocess.CalledProcessError)


class PaintRoundTest(unittest.TestCase):
    """The painter is told what the rig refused in words, and a second round never reuses the first's edits."""

    def test_the_2026_11_21_leg_code_is_said_in_words(self):
        import paint_admitted_costume
        note = paint_admitted_costume.explain("Incompatible painting: ne/leg1:silhouette")
        self.assertTrue(note.startswith("Incompatible painting: ne/leg1:silhouette. In words: "))
        self.assertIn("The second leg in the northeast view (column 4, row 5) does not match the shape", note)

    def test_every_code_gets_its_own_sentence_and_others_pass_unchanged(self):
        import paint_admitted_costume
        note = paint_admitted_costume.explain("Incompatible painting: s/body:slot-edge, w/leg0:profile-boot-direction")
        self.assertIn("The head and torso in the south view (column 1, row 1) runs to the edge", note)
        self.assertIn("The first leg in the west view (column 7, row 4) has its boot pointing the wrong way", note)
        for other in (None, "Check the separated sleeve proportions in the east view",
                      "Incompatible painting: canvas-aspect", "Incompatible painting: ne/tail:silhouette"):
            self.assertEqual(paint_admitted_costume.explain(other), other)

    def test_the_repair_is_sent_the_words_and_the_first_painting_none(self):
        import paint_admitted_costume
        seen = []
        paint = paint_admitted_costume.explained(lambda *args: seen.append(args[4]) or ("painting", "hash"))
        paint("upload", "digest", "template", 1, None)
        paint("upload", "digest", "template", 2, "Incompatible painting: ne/leg1:silhouette")
        self.assertIsNone(seen[0])
        self.assertIn("column 4, row 5", seen[1])

    def test_an_unknown_round_is_refused(self):
        import paint_admitted_costume
        with self.assertRaisesRegex(ValueError, "invalid-paint-round"):
            paint_admitted_costume.paint(None, None, None, None, None, None, None, round_number=3)


class BattlePaintingTest(unittest.TestCase):
    """The combat sprite is painted inside the costume call and waits for the style A render."""

    def run_costume(self, battle_step, *, portrait_motion=False):
        with patch.dict("os.environ", SPRITE_PAINTED_COSTUMES="1"), patch.object(modal, "is_local", return_value=False):
            import modal_sprite_worker as service

        portrait = b"private portrait"
        source = sha256(portrait).hexdigest()
        metadata = json.dumps({"version":1, "templateSha256":"a"*64, "fit":{
            "sourceSha256":source, "template":"male-coat-template.json", "declined":None}}).encode()
        asset, painted = "2"*32, "c"*64
        stores = {}
        commands = []

        class Store:
            def __init__(self, name):
                self.rows = stores.setdefault(name, {})

            def put(self, key, value, *, skip_if_exists=False):
                if skip_if_exists and key in self.rows:
                    return False
                self.rows[key] = value
                return True

            def get(self, key, default=None):
                return self.rows.get(key, default)

            def pop(self, key, default=None):
                return self.rows.pop(key, default)

        def run(command, *, check, timeout=None):
            script, work = Path(command[1]).name, Path(command[3])
            commands.append(script)
            if script == "paint_admitted_costume.py":
                out = work/"painted"
                out.mkdir()
                (out/"read.json").write_text(json.dumps({"fittedMasterSha256":painted}))
                (out/"fitted-master.json").write_bytes(b"descriptor")
                (out/"candidate.png").write_bytes(b"sheet")
                journal = work/"edits/edit-1/provider.json"
                journal.parent.mkdir(parents=True)
                journal.write_text(json.dumps({"operation":"costume-1","requestId":"r1","model":"m","size":"1536x960",
                                               "quality":"high","usage":None}))
            else:
                self.assertIsNotNone(timeout)
                battle_step(work/"battle")

        with TemporaryDirectory() as temp, ExitStack() as stack:
            installation = Path(temp)
            (installation/"entry.txt").write_text(str(installation/"entry.py"))
            stack.enter_context(patch.object(service, "INSTALL", installation))
            stack.enter_context(patch.object(modal.Dict, "from_name", side_effect=lambda name, **_: Store(name)))
            stack.enter_context(patch.object(modal, "current_function_call_id", return_value="fc-first"))
            stack.enter_context(patch.object(subprocess, "run", side_effect=run))
            stack.enter_context(patch.object(service, "run_step", side_effect=lambda command, **_: run(command, check=True)))
            mode = "1" if portrait_motion else "0"
            stack.enter_context(patch.dict("os.environ", SPRITE_PORTRAIT_MOTION=mode))
            result = service.paint_costume.local(asset, metadata, sha256(metadata).hexdigest(), portrait, source)
            waiting = service.painted_battle_sprite(asset, painted)
            other_master = service.painted_battle_sprite(asset, "d"*64)
            service.forget_battle_sprite(asset)
            forgotten = service.painted_battle_sprite(asset, painted)
        expected = ["paint_admitted_costume.py"]
        if not portrait_motion:
            expected.append("paint_battle_sprite.py")
        self.assertEqual(commands, expected)
        self.assertEqual((result["sheet"], result["descriptor"]), (b"sheet", b"descriptor"))
        edits = stores["shinobix-avatar-costume-executions"][asset]["edits"]
        return waiting, other_master, forgotten, edits

    def test_complete_motion_does_not_bill_for_a_second_combat_sprite_during_fitting(self):
        waiting, _, _, edits = self.run_costume(lambda _: self.fail("combat belongs to motion"), portrait_motion=True)
        self.assertIsNone(waiting)
        self.assertEqual([edit["operation"] for edit in edits], ["costume-1"])

    def test_a_painted_sprite_waits_for_its_own_master_and_is_billed(self):
        def battle_step(folder):
            self.journal(folder, 1)
            (folder/"sprite.webp").write_bytes(b"painted sprite")

        waiting, other_master, forgotten, edits = self.run_costume(battle_step)
        self.assertEqual(waiting, b"painted sprite")
        self.assertIsNone(other_master)
        self.assertIsNone(forgotten)
        self.assertEqual([edit["operation"] for edit in edits], ["costume-1", "battle-1"])

    @staticmethod
    def journal(folder, attempt, text=None):
        slot = folder/f"edit-{attempt}"
        slot.mkdir(parents=True)
        (slot/"provider.json").write_text(text or json.dumps({
            "operation":f"battle-{attempt}","requestId":"r2","model":"m","size":"1024x1024","quality":"high","usage":None}))

    def test_two_refused_paintings_keep_the_costume_and_both_billing_records(self):
        def battle_step(folder):
            self.journal(folder, 1)
            self.journal(folder, 2)
            raise subprocess.CalledProcessError(1, "refused painting")

        waiting, _, _, edits = self.run_costume(battle_step)
        self.assertIsNone(waiting)
        self.assertEqual([edit["operation"] for edit in edits], ["costume-1", "battle-1", "battle-2"])

    def test_a_painting_killed_mid_record_cannot_fail_the_costume(self):
        def battle_step(folder):
            self.journal(folder, 1, text='{"operation": "battle-1", "requ')
            raise subprocess.TimeoutExpired("paint_battle_sprite.py", 900)

        waiting, _, _, edits = self.run_costume(battle_step)
        self.assertIsNone(waiting)
        self.assertEqual([edit["operation"] for edit in edits], ["costume-1"])

    def test_no_time_left_skips_the_painting(self):
        with patch.dict("os.environ", SPRITE_PAINTED_COSTUMES="1"), patch.object(modal, "is_local", return_value=False):
            import modal_sprite_worker as service
        with patch.object(subprocess, "run") as run:
            started = service.time.monotonic() - service.PAINT_TIMEOUT + service.BATTLE_PAINT_ROOM - 1
            self.assertEqual(service.paint_battle_sprite(Path("entry"), Path("work"), "2"*32, "a"*64, "c"*64, started), [])
        run.assert_not_called()

    def test_a_malformed_waiting_entry_poses_the_model_instead_of_failing_the_render(self):
        with patch.dict("os.environ", SPRITE_PAINTED_COSTUMES="1"), patch.object(modal, "is_local", return_value=False):
            import modal_sprite_worker as service
        for entry in ("text", ["list"], {"master": "c"*64}, {"master": "c"*64, "sprite": ""}, None):
            store = type("Store", (), {"get": lambda self, key, default=None, entry=entry: entry})()
            with self.subTest(entry=entry), patch.object(modal.Dict, "from_name", return_value=store):
                self.assertIsNone(service.painted_battle_sprite("2"*32, "c"*64))
