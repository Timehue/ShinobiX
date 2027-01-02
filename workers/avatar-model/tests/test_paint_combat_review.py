"""Check the real combat review parser before deployment, offline and without player data."""
from io import BytesIO
import json
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import portrait_painter as painter
import whole_figures as figures


def response(answer):
    part = dict(type="output_text", text=json.dumps(answer))
    return BytesIO(json.dumps(dict(status="completed", model=figures.CHECK_MODEL,
                                   output=[dict(type="message", content=[part])])).encode())


def poses(*shown):
    return {f"pose{i}": value for i, value in enumerate(shown, 1)}


class CombatReviewTest(unittest.TestCase):
    def test_combat_verdict_round_trip_enforces_the_requested_sheet(self):
        portrait = painter.weapon_reference("battle", None)
        cases = [("vanguard", weapon) for weapon in (*painter.COMBAT_WEAPONS, None)]
        for name, weapon in [*cases, ("jutsu", None), ("healer", None)]:
            with self.subTest(name=name, weapon=weapon):
                sheet = (painter.weapon_reference(name, weapon) if name == "vanguard"
                         else painter.technique_reference(name))
                answer = dict(figures.PASS, frames="fighter", hands=[2] * 8, head_aligned=True,
                              outfit="match")
                field = "pose_actions" if name in painter.POSE_ACTIONS else "combat_motion"
                answer[field] = poses(*["light"] * 4, *["gauze"] * 4) if name == "healer" else "match"
                if weapon:
                    answer["weapon_motion"] = "match"

                # Keep the real request schema, parser and two-review decision.
                def submit(body):
                    return figures.submit_check(body, "fixture")

                with patch.object(figures, "urlopen", side_effect=lambda *a, **kw: response(answer)) as transport:
                    fault = painter.checks(name, sheet, portrait, portrait, submit, combat_weapon=weapon)
                    self.assertIsNone(fault)
                    self.assertEqual(transport.call_count, 2)
                    body = json.loads(transport.call_args.args[0].data)

                for issue in painter.COMBAT_BEATS[name] if field == "combat_motion" else ():
                    with patch.object(figures, "urlopen", return_value=response(dict(answer, combat_motion=issue))):
                        self.assertEqual(submit(body)["combat_motion"], issue)
                good = answer.pop(field)
                wrong = ("heal",) if field == "combat_motion" else (
                    poses(*["strike"] * 8), {key: value for key, value in good.items() if key != "pose8"})
                for invalid in (answer, *(dict(answer, **{field: value}) for value in ("unlisted", None, *wrong))):
                    with patch.object(figures, "urlopen", return_value=response(invalid)):
                        with self.assertRaisesRegex(ValueError, "figure-check-schema"):
                            submit(body)


if __name__ == "__main__":
    unittest.main()
