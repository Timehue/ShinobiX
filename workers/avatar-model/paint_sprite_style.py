"""Render and audit one complete run style from a private, sealed player fitting."""
import argparse
from hashlib import sha256
from io import BytesIO
import json
import os
from pathlib import Path
import sys


class MovementRevisionMismatch(ValueError):
    pass


def painted_battle_sprite(path):
    """A combat sprite painted for this model (paint_battle_sprite.py), if it is one sound WebP."""
    from browser_motion import BATTLE_SPRITE_BYTES
    from PIL import Image

    try:
        with path.open("rb") as stream:
            data = stream.read(BATTLE_SPRITE_BYTES + 1)
        if not 0 < len(data) <= BATTLE_SPRITE_BYTES:
            return None
        with Image.open(path) as image:
            if image.format != "WEBP" or max(image.size) > 512:
                return None
            image.verify()
        return data
    except Exception:  # noqa: BLE001
        return None


def whole_figure_pool(bake_guides, source, portrait_path, work, blender, job, budget):
    """Paint whole figures for this model (whole_figures.py), at most budget paintings, and return their pool folder,
    or None to keep every rig frame. Any failure keeps the rig's frames: whole figures never fail a model."""
    try:
        import whole_figures
        from avatar_worker.portrait import prepare_portrait
        from PIL import Image

        api_key = os.environ.get("OPENAI_API_KEY")
        if not api_key:
            print("whole-figures-skipped no-credential", flush=True)
            return None
        folder = work / "whole"
        folder.mkdir(exist_ok=True)
        with Image.open(BytesIO(prepare_portrait(portrait_path.read_bytes()).png)) as frame:
            frame.thumbnail((1536, 1536), Image.Resampling.LANCZOS)
            portrait = BytesIO()
            frame.save(portrait, "PNG")
        bake_guides(source, folder / "guides", blender, lambda msg: print(msg, flush=True))
        pool = folder / "pool"
        summary = whole_figures.run(folder / "guides", portrait.getvalue(), folder, pool, job, api_key,
                                    lambda msg: print(msg, flush=True), max_edits=budget)
        (work / "whole-figures.json").write_text(json.dumps(summary))
        painted = sorted(facing for facing, row in summary["facings"].items() if row.get("pool"))
        print("whole-figures", len(summary["edits"]), "paintings, painted facings", painted, flush=True)
        return pool if painted else None
    except Exception as error:  # noqa: BLE001
        print("whole-figures-skipped", type(error).__name__, error, flush=True)
        return None


def paint(entry, master, digest, style, blender, work, expected_movement=None, battle_sprite_path=None,
          painted_legs=False, portrait_path=None, figures_job=None, figures_budget=0, combat_weapon=None):
    """painted_legs keeps an animal's legs at their painted width (modal_sprite_worker.painted_legs); every other
    model renders them at the movement bundle's LEG_SLIM. The bundle's renderers read it from the environment,
    which the style's render and turn processes inherit.
    portrait_path (style A only) paints whole figures over the rig's standing, walking and running frames
    (whole_figures.py, owner 2026-12-08); figures_job names the job those paintings are billed to, and figures_budget
    is how many it may send (reserved in the job's durable allowance by modal_sprite_worker; 0 paints nothing)."""
    if style not in ("A", "B", "C"):
        raise ValueError("invalid-run-style")
    if portrait_path is not None and (style != "A" or not figures_job):
        raise ValueError("whole-figures-style-a-only")
    if painted_legs:
        os.environ["SHINOBIX_LEG_SLIM"] = "1"
    else:
        os.environ.pop("SHINOBIX_LEG_SLIM", None)
    # Only this job's own paintings may replace its frames.
    os.environ.pop("SHINOBIX_WHOLE_FIGURES", None)
    os.environ.pop("SHINOBIX_WHOLE_GUIDES", None)
    sys.path.insert(0, str(entry.resolve(strict=True).parent))
    from make_masked_avatar import bake_style, read_fitted_master, TEMPLATES
    from package_motion_worker import movement_revision
    from shared_walk_batches import use_for_job

    fit, sheet, template = read_fitted_master(master, TEMPLATES, digest)
    if fit.get("requiresPainting"):
        raise ValueError("closeup-painting-required")
    revision = movement_revision(blender)
    if expected_movement is not None and revision != expected_movement:
        raise MovementRevisionMismatch("movement-worker-revision-mismatch")
    if combat_weapon and (portrait_path is None or os.environ.get("SPRITE_PORTRAIT_MOTION") != "1"):
        raise ValueError("portrait-motion-required")
    if portrait_path is not None and os.environ.get("SPRITE_PORTRAIT_MOTION") == "1":
        from portrait_painter import Refused, render
        try:
            return render(master, fit, digest, revision, portrait_path, work, figures_job, figures_budget,
                          **({"combat_weapon": combat_weapon} if combat_weapon else {}))
        except Refused as error:
            print(error, file=sys.stderr)
            sys.exit(79)
    battle_sprite = None
    if style == "A":
        battle_sprite = painted_battle_sprite(battle_sprite_path) if battle_sprite_path else None
        if battle_sprite is None:
            # No painted fighter for this model: pose the world model instead.
            from battle_pose import render_battle_pose
            battle_sprite = render_battle_pose(fit, sheet, template, work)
        (work / "battle.webp").write_bytes(battle_sprite)
    source = ["--fitted-master", master, "--master-sha256", digest]
    if portrait_path is not None:
        import make_masked_avatar
        bake_guides = getattr(make_masked_avatar, "bake_guides", None)
        if bake_guides is None:
            print("whole-figures-skipped movement-release-without-guides", flush=True)
        elif not figures_budget:
            print("whole-figures-skipped job-allowance-spent", flush=True)
        else:
            pool = whole_figure_pool(bake_guides, source, portrait_path, work, blender, figures_job, figures_budget)
            if pool is not None:
                os.environ["SHINOBIX_WHOLE_FIGURES"] = str(pool)
    cache = work / "lower"
    checks = bake_style(source, fit["sourceSha256"], sheet, template, style, work / "style.zip",
                        blender, lambda msg: print(msg, flush=True), cache,
                        grouped_walk=use_for_job(cache))
    receipt = dict(style=style, master=digest, portrait=fit["sourceSha256"], movement=revision,
                   archive=checks["releases"]["archiveSha256"], checks=checks)
    if battle_sprite is not None:
        receipt["battleSpriteSha256"] = sha256(battle_sprite).hexdigest()
    (work / "style.json").write_text(json.dumps(receipt, allow_nan=False))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("entry", "master", "blender", "work"):
        parser.add_argument(name, type=Path)
    parser.add_argument("--master-sha256", required=True)
    parser.add_argument("--style", choices=("A", "B", "C"), required=True)
    parser.add_argument("--expected-movement", help="Movement revision recorded by a previous style of this job")
    parser.add_argument("--battle-sprite", type=Path, help="Painted combat sprite for style A, in place of the posed model")
    parser.add_argument("--painted-legs", action="store_true", help="An animal: keep its legs at their painted width")
    parser.add_argument("--portrait", type=Path, help="Style A: paint whole figures from this saved portrait")
    from browser_motion import COMBAT_WEAPONS
    parser.add_argument("--combat-weapon", choices=COMBAT_WEAPONS)
    parser.add_argument("--figures-job", help="The job the whole-figure paintings are billed to")
    parser.add_argument("--figures-budget", type=int, default=0,
                        help="How many whole-figure paintings this render may send (its reserved share of the job's)")
    args = parser.parse_args()
    try:
        paint(args.entry, args.master, args.master_sha256, args.style, args.blender, args.work, args.expected_movement,
              args.battle_sprite, args.painted_legs, args.portrait, args.figures_job, args.figures_budget, args.combat_weapon)
    except MovementRevisionMismatch as error:
        print(error, file=sys.stderr)
        sys.exit(78)
