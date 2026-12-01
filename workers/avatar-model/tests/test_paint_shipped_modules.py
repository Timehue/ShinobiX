"""Every worker module a shipped script imports is shipped too.

The Modal image copies a fixed list of files into /opt/sprite (modal_sprite_worker.worker_image). Local tests
import straight from this folder, so a module missing from that list passes every local test and fails every
job on Modal. finish_sprite.py imports player_tiers on every delivery; leaving it out of the list would have
failed every finished model (found in review, 2026-11-30)."""
import ast
from pathlib import Path
import unittest

WORKER = Path(__file__).resolve().parents[1]


def shipped_files():
    tree = ast.parse((WORKER / "modal_sprite_worker.py").read_text(encoding="utf-8"))
    image = next(node for node in ast.walk(tree) if isinstance(node, ast.FunctionDef) and node.name == "worker_image")
    return {node.value for node in ast.walk(image)
            if isinstance(node, ast.Constant) and isinstance(node.value, str) and node.value.endswith(".py")}


def imported_modules(path):
    tree = ast.parse(path.read_text(encoding="utf-8"))
    names = set()
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            names.update(alias.name.split(".")[0] for alias in node.names)
        elif isinstance(node, ast.ImportFrom) and node.module and node.level == 0:
            names.add(node.module.split(".")[0])
    return names


class ShippedModulesTest(unittest.TestCase):
    def test_the_delivery_modules_are_in_the_image(self):
        self.assertTrue({"finish_sprite.py", "player_tiers.py", "browser_motion.py"} <= shipped_files())

    def test_every_local_module_a_shipped_script_imports_is_shipped(self):
        shipped = shipped_files()
        local = {path.stem for path in WORKER.glob("*.py")}
        missing = sorted(f"{name} imports {module}" for name in shipped
                         for module in imported_modules(WORKER / name)
                         if module in local and module + ".py" not in shipped)
        self.assertEqual(missing, [])


class FinishMachineTest(unittest.TestCase):
    """The finish machine keeps five times what a 1.5x model measured (Nero, 2026-11-30: 728 s, ~1 GB on two
    cores). At 4 GiB and 30 minutes it had 2.5x on time, so a slower machine could have failed a finished model."""

    def test_finish_keeps_five_times_the_measured_need(self):
        tree = ast.parse((WORKER / "modal_sprite_worker.py").read_text(encoding="utf-8"))
        constants = {target.id: ast.literal_eval(node.value) for node in tree.body if isinstance(node, ast.Assign)
                     for target in node.targets if isinstance(target, ast.Name) and target.id.startswith("FINISH_")}
        for name in ("finish_styles", "finish_sprite"):
            function = next(node for node in tree.body if isinstance(node, ast.FunctionDef) and node.name == name)
            options = {keyword.arg: keyword.value for keyword in function.decorator_list[0].keywords}
            value = lambda key: (constants[options[key].id] if isinstance(options[key], ast.Name)
                                 else ast.literal_eval(options[key]))
            self.assertGreaterEqual(value("timeout"), 5 * 728, name)
            self.assertGreaterEqual(value("memory"), 5 * 1024, name)
            self.assertEqual(value("cpu"), 2, name)


if __name__ == "__main__":
    unittest.main()
