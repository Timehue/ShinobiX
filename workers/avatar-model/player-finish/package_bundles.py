"""Build the player-finish movement release from the stocky release and the reviewed source diff.

The intake archive does not change. The movement archive gains `player_finish.py`, `painted_walk.py`,
`limb_check.py`, `whole_figure.py` (painted whole figures in place of the rig's frames, and their guide frames)
and the edits in `movement.patch` (arm hang and reach, the painted walk's arm swing and shoulder roll,
the painted-part repaint, the running pump, forward knees, 1.5x rendering and the CRF 20 sprite
pages), and its index carries their new hashes. Unchanged entries are copied byte for
byte and changed or added ones are stored, so the archive hash matches the pin on any machine
(see stocky/package_bundles.py, whose writer this reuses).

    python player-finish/package_bundles.py <stocky-intake.zip> <stocky-movement.zip> <new-directory>
"""
import argparse
from hashlib import sha256
from importlib.util import module_from_spec, spec_from_file_location
import json
import os
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory
from zipfile import ZipFile

HERE = Path(__file__).resolve().parent
_spec = spec_from_file_location("stocky_package_bundles", HERE.parent / "stocky" / "package_bundles.py")
stocky = module_from_spec(_spec)
_spec.loader.exec_module(stocky)

# The stocky release (sprite-worker-painted-review.json before this change).
BASE = {"intake": "c6f2530a44af089ed958bf4820d87ce480b9d81b022cee64267318eee488dfb1",
        "movement": "d79f4cb185a2ac33e1fa360b036f493be6a6949a0ecbd9cb14a8bdc886586965"}
CODE = ".ci-evidence/avatar-model/target-style-locomotion-v2/"
ADDED = {CODE + "player_finish.py": HERE / "player_finish.py", CODE + "painted_walk.py": HERE / "painted_walk.py",
         CODE + "limb_check.py": HERE / "limb_check.py", CODE + "whole_figure.py": HERE / "whole_figure.py"}
TEMPLATES = ["male-coat-template.json", "female-coat-template.json", "masked-collar-template.json",
             "stocky-template.json"]


def movement_files(source):
    """The changed and added movement entries, as bytes, keyed by archive path."""
    diff = (HERE / "movement.patch").read_text(encoding="utf-8")
    targets = [line[6:] for line in diff.splitlines() if line.startswith("+++ b/")]
    with ZipFile(source) as original, TemporaryDirectory() as temporary:
        work = Path(temporary)
        crlf = set()
        for target in targets:
            path = Path(original.extract(target, work))
            raw = path.read_bytes()
            if b"\r\n" in raw:
                crlf.add(target)
                path.write_bytes(raw.replace(b"\r\n", b"\n"))
        subprocess.run(["git", "-c", "core.autocrlf=false", "apply", "--no-index", "--whitespace=nowarn", "-"],
                       input=diff.encode(), cwd=work,
                       env=dict(os.environ, GIT_CEILING_DIRECTORIES=str(work.parent)), check=True)
        files = {target: (work / target).read_bytes() for target in targets}
    for target in crlf:
        files[target] = files[target].replace(b"\n", b"\r\n")
    for name, path in ADDED.items():
        # Normalized to LF so a Windows checkout packs the same bytes as Linux CI.
        files[name] = path.read_bytes().replace(b"\r\n", b"\n")
    return files


def build_movement(source, folder):
    if stocky.digest(source) != BASE["movement"]:
        raise ValueError("Unexpected movement base release")
    files = movement_files(source)
    with ZipFile(source) as original:
        index = json.loads(original.read("motion-worker.json"))
    index["files"].update({key: sha256(data).hexdigest() for key, data in files.items()})
    destination = folder / "player-finish-movement.zip"
    stocky.rewrite_zip(source, destination, {**files, "motion-worker.json": json.dumps(index, indent=2).encode()})
    for key, data in files.items():
        (folder / (destination.stem + "." + Path(key).name)).write_bytes(data)
    return stocky.digest(destination)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for arg in ("intake", "movement", "output"):
        parser.add_argument(arg, type=Path)
    args = parser.parse_args()
    if args.output.exists():
        raise FileExistsError(args.output)
    if stocky.digest(args.intake) != BASE["intake"]:
        raise ValueError("Unexpected intake base release")
    args.output.parent.mkdir(exist_ok=True, parents=True)
    with TemporaryDirectory(dir=args.output.parent) as tmp:
        staged = Path(tmp) / "release"
        staged.mkdir()
        # The intake archive is unchanged (scripts/deploy-avatar-worker.ps1 finds it by its hash).
        pins = {"intake": BASE["intake"], "movement": build_movement(args.movement, staged),
                "paintedCostumes": True, "paintedTemplates": TEMPLATES}
        (staged / "sprite-worker-painted-review.json").write_text(json.dumps(pins, indent=2) + "\n", newline="\n")
        staged.rename(args.output)
