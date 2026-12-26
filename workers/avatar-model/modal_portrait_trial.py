"""Submit or retrieve a standalone, detached portrait-to-game-package trial."""
import argparse
from hashlib import sha256
import json
import os
from pathlib import Path
import re
import struct
import subprocess
import sys
from tempfile import TemporaryDirectory
from uuid import uuid4

import modal


ENVIRONMENT = "shinobix-avatar-staging"
PAINT_SECRET = os.environ.get("SPRITE_TRIAL_PAINT_SECRET", "shinobix-avatar-costume-paint")
INSTALL = Path("/opt/sprite")
WORKER = Path(__file__).with_name("modal_sprite_worker.py")
MAX_PORTRAIT = 3 * 1024**2
TRIAL_GPUS = ["L4", "A10", "T4"]
app = modal.App("shinobix-avatar-portrait-trial")
reader_image = motion_image = assembly_image = None
# Images and their provider access are configured before the CLI starts the
# detached app. Only an explicit submit can opt in to whole portrait painting.
PORTRAIT_MOTION = (sys.argv[1:2] == ["submit"] and "--portrait-motion" in sys.argv[2:]
                   if modal.is_local() else os.environ.get("SPRITE_PORTRAIT_MOTION") == "1")


def configure_trial(motion, env):
    if motion and any(env.get("SPRITE_TRIAL_" + key) for key in (
            "READER_IMAGE_ID", "MOTION_IMAGE_ID", "ASSEMBLY_IMAGE_ID", "ASSEMBLY_COMBINER")):
        raise ValueError("portrait-motion-requires-current-trial-images")
    env["SPRITE_PAINTED_COSTUMES"] = "1"
    env["SPRITE_WORKER_PLAN_PREWARM"] = "0"
    env["SPRITE_PORTRAIT_MOTION"] = "1" if motion else "0"


def verify_mode(requested):
    if type(requested) is not bool or requested != (os.environ.get("SPRITE_PORTRAIT_MOTION") == "1"):
        raise ValueError("trial-motion-setting-mismatch")


def weapon_options(combat_weapon, portrait_motion):
    """Keep the old unarmed call signature and reject unsupported trials before a paid step."""
    if combat_weapon is None:
        return {}
    from browser_motion import COMBAT_WEAPONS

    if portrait_motion is not True or combat_weapon not in COMBAT_WEAPONS:
        raise ValueError("invalid-trial-combat-weapon")
    return {"combat_weapon": combat_weapon}


def verify_portrait_delivery(result, asset, source, combat_weapon=None):
    from browser_motion import worker_delivery_objects

    objects = worker_delivery_objects(result, asset, source)
    manifest = json.loads(objects[result["model"]["version"] + ".json"])
    if not all(key in manifest for key in ("home", "battleSprite", "styles1x")):
        raise ValueError("incomplete-trial-portrait-motion")
    if manifest.get("combatWeapon") != combat_weapon:
        raise ValueError("trial-delivery-weapon-mismatch")


if modal.is_local() and sys.argv[1:2] != ["collect"] and not {"--help", "-h"}.intersection(sys.argv[1:]):
    configure_trial(PORTRAIT_MOTION, os.environ)
    from modal_sprite_worker import cpu_image, gpu_image, paint_image

    cached_reader = os.environ.get("SPRITE_TRIAL_READER_IMAGE_ID")
    if cached_reader:
        manifest = Path(os.environ.get("SPRITE_WORKER_RELEASE_MANIFEST",
                                       WORKER.with_name("sprite-worker-painted-review.json")))
        intake_hash = json.loads(manifest.read_bytes())["intake"]
        if not re.fullmatch(r"im-[A-Za-z0-9]+", cached_reader) or not re.fullmatch(r"[a-f0-9]{64}", intake_hash):
            raise ValueError("invalid-cached-reader-image")
        gpu_image = modal.Image.from_id(cached_reader).run_commands(
            f"echo '{intake_hash}  /opt/sprite/intake.zip' | sha256sum -c -",
        )
    cached_assembly = os.environ.get("SPRITE_TRIAL_ASSEMBLY_IMAGE_ID")
    if cached_assembly:
        cpu_image = modal.Image.from_id(cached_assembly)
    cached_motion = os.environ.get("SPRITE_TRIAL_MOTION_IMAGE_ID")
    if cached_motion:
        release = json.loads(Path(os.environ["SPRITE_WORKER_RELEASE_MANIFEST"]).read_bytes())
        motion_hash = release["movement"]
        if not re.fullmatch(r"im-[A-Za-z0-9]+", cached_motion) or not re.fullmatch(r"[a-f0-9]{64}", motion_hash):
            raise ValueError("invalid-cached-motion-image")
        # Reuse a sealed renderer only when it contains the exact same movement archive.
        paint_image = modal.Image.from_id(cached_motion).run_commands(
            f"echo '{motion_hash}  /opt/sprite/motion.zip' | sha256sum -c -",
            "/opt/sprite/blender/blender --background --factory-startup --version",
        )
    # The trial module is imported again inside each container. Keep decorator
    # options identical there, including the secret's name (never its value).
    trial_settings = {"SPRITE_TRIAL_PAINT_SECRET": PAINT_SECRET,
                      "SPRITE_PORTRAIT_MOTION": os.environ["SPRITE_PORTRAIT_MOTION"]}
    reader_image, motion_image, assembly_image = (
        image.env(trial_settings).add_local_file(WORKER, (INSTALL / WORKER.name).as_posix(), copy=True)
        for image in (gpu_image, paint_image, cpu_image)
    )
    if PORTRAIT_MOTION:
        motion_image = motion_image.env({"SPRITE_TRIAL_REVIEW": "1"})
    for name in ("closeup_portrait.py", "armored_raccoon.py", "paint_admitted_costume.py", "paint_portrait.py",
                 "upright_animal.py", "animal_build.py", "limb_repair.py", "painted_likeness.py", "costume_palette.py",
                 "paint_battle_sprite.py", "battle-stance-reference.png"):
        reader_image = reader_image.add_local_file(WORKER.with_name(name), (INSTALL / name).as_posix(), copy=True)
    for name in ("paint_sprite_style.py", "battle_pose.py"):
        motion_image = motion_image.add_local_file(WORKER.with_name(name), (INSTALL / name).as_posix(), copy=True)
    for name in ("modal_trial_preview.py", "finish_sprite.py", "player_tiers.py", "browser_motion.py"):
        assembly_image = assembly_image.add_local_file(WORKER.with_name(name), (INSTALL / name).as_posix(), copy=True)
    if not PORTRAIT_MOTION:
        assembly_image = assembly_image.add_local_file(WORKER.parents[2] / "shinobij.client/public/sector-map/s46.webp",
                         "/opt/sprite/trial-sector.webp", copy=True)
    combiner = os.environ.get("SPRITE_TRIAL_ASSEMBLY_COMBINER")
    if combiner:
        assembly_image = assembly_image.add_local_file(combiner, "/opt/sprite/run_style_package.py", copy=True)


@app.function(image=reader_image, gpu=TRIAL_GPUS, cpu=2, memory=6144, timeout=600, retries=0, max_containers=1,
              secrets=[modal.Secret.from_name(PAINT_SECRET, environment_name=ENVIRONMENT, required_keys=["OPENAI_API_KEY"])])
def read_trial(portrait, source, portrait_motion=False):
    verify_mode(portrait_motion)
    sys.path.insert(0, str(INSTALL))
    from modal_sprite_worker import read_private_upload

    entry = Path((INSTALL / "entry.txt").read_text().strip())
    return read_private_upload(portrait, source, entry, INSTALL / "paint/bin/python",
                               INSTALL / "reader/bin/python", painted_costumes=True, stocky=True)


# The same limit as the deployed costume call (PAINT_TIMEOUT), which budgets the combat painting against it.
@app.function(image=reader_image, gpu=TRIAL_GPUS, timeout=2400, retries=0, max_containers=1,
              secrets=[modal.Secret.from_name(PAINT_SECRET, environment_name=ENVIRONMENT,
                                              required_keys=["OPENAI_API_KEY"])])
def paint_trial(asset, descriptor, master, portrait, source, portrait_motion=False):
    verify_mode(portrait_motion)
    sys.path.insert(0, str(INSTALL))
    from modal_sprite_worker import paint_costume

    return paint_costume.local(asset, descriptor, master, portrait, source)


# One container for the three styles, as in the deployed worker: their shared walking frames only
# match byte for byte when one machine renders them (see render_style in modal_sprite_worker.py).
@app.function(image=motion_image, cpu=12, memory=24576, timeout=6 * 3600, retries=0, max_containers=1,
              secrets=[modal.Secret.from_name(PAINT_SECRET, environment_name=ENVIRONMENT,
                                              required_keys=["OPENAI_API_KEY"])] if PORTRAIT_MOTION else [])
@modal.concurrent(max_inputs=3)
def render_trial(descriptor, sheet, master, style, asset=None, portrait=None, combat_weapon=None):
    verify_mode(portrait is not None)
    if portrait is not None and (style != "A" or not asset):
        raise ValueError("invalid-trial-portrait-style")
    sys.path.insert(0, str(INSTALL))
    from modal_sprite_worker import render_style

    return render_style.local(descriptor, sheet, master, style, painted_for=asset, portrait=portrait,
                              **weapon_options(combat_weapon, portrait is not None))


@app.function(image=assembly_image, cpu=2, memory=4096, timeout=1800, retries=0, max_containers=1)
def assemble_trial(asset, descriptor, master, calls, movement, combat_weapon=None):
    motion = set(calls) == {"A"}
    verify_mode(motion)
    sys.path.insert(0, str(INSTALL))
    from modal_sprite_worker import finish_styles

    options = weapon_options(combat_weapon, motion)
    result = finish_styles.local(asset, descriptor, master, calls, movement=movement)
    if result.get("lostStyle"):
        return result
    source = json.loads(descriptor)["fit"]["sourceSha256"]
    if motion:
        verify_portrait_delivery(result, asset, source, **options)
        return result
    with TemporaryDirectory() as temporary:
        folder = Path(temporary)
        (folder / "receipt.json").write_text(json.dumps({"model": result["model"], "sourceSha256": source}))
        objects = folder / "objects"
        objects.mkdir()
        for name, data in result["objects"].items():
            (objects / name).write_bytes(data)
        preview = folder / "preview.png"
        video = folder / "motion.mp4"
        try:
            subprocess.run([INSTALL / "paint/bin/python", INSTALL / "modal_trial_preview.py", folder,
                            INSTALL / "trial-sector.webp", preview, video], check=True, timeout=240)
        except subprocess.SubprocessError as error:
            result["previewError"] = type(error).__name__
        if preview.is_file():
            result["preview"] = preview.read_bytes()
            result["previewSha256"] = sha256(result["preview"]).hexdigest()
        if "previewError" not in result and video.is_file():
            video_bytes = video.read_bytes()
            result["media"] = {"motion.mp4": video_bytes}
            result["mediaSha256"] = {"motion.mp4": sha256(video_bytes).hexdigest()}
    return result


@app.function(image=assembly_image if PORTRAIT_MOTION else None, timeout=7 * 3600, retries=0, max_containers=1)
def portrait_to_game_model(portrait, source, asset, portrait_motion=False, combat_weapon=None):
    if not isinstance(portrait, bytes) or not 0 < len(portrait) <= MAX_PORTRAIT or sha256(portrait).hexdigest() != source:
        raise ValueError("invalid-trial-portrait")
    if combat_weapon is not None:
        sys.path.insert(0, str(INSTALL))
    options = weapon_options(combat_weapon, portrait_motion)
    fit = read_trial.remote(portrait, source, portrait_motion)
    return run_fitted_trial(portrait, source, asset, fit, portrait_motion=portrait_motion, **options)


def run_fitted_trial(portrait, source, asset, fit, *, portrait_motion=False, combat_weapon=None):
    options = weapon_options(combat_weapon, portrait_motion)
    receipt = fit["receipt"]
    if receipt["declined"] is not None:
        raise ValueError("portrait-intake-declined: " + receipt["declined"])
    print("Portrait read complete. Painting the directional costume.", flush=True)
    painted = paint_trial.remote(asset, fit["descriptor"], receipt["fittedMasterSha256"], portrait, source,
                                 portrait_motion)
    descriptor, sheet = painted["descriptor"], painted["sheet"]
    master = painted["receipt"]["fittedMasterSha256"]
    if (painted["screened"] != receipt["fittedMasterSha256"] or painted["receipt"]["sourceSha256"] != source
            or sha256(descriptor).hexdigest() != master or sha256(sheet).hexdigest() != painted["receipt"]["sheetSha256"]):
        raise ValueError("invalid-trial-paint-result")
    if portrait_motion:
        print("Rendering portrait motion, Home and combat.", flush=True)
        stages = {"A": render_trial.spawn(descriptor, sheet, master, "A", asset, portrait, **options)}
    else:
        print("Painting registered. Rendering all three styles.", flush=True)
        stages = {style: render_trial.spawn(descriptor, sheet, master, style, asset) for style in "ABC"}
    movement = None
    for style, call in stages.items():
        rendered = call.get()
        if portrait_motion and "trialReview" in rendered:
            if rendered.get("master") != master or rendered.get("assetId") != asset or rendered.get("sourceSha256") != source:
                raise ValueError("invalid-trial-preview-binding")
            print("Incomplete model. Only approved movement strips are available for private review.", flush=True)
            return rendered
        stage = rendered["receipt"]
        if stage.get("combatWeapon") != combat_weapon:
            raise ValueError("trial-style-weapon-mismatch")
        if portrait_motion and (stage.get("choreography") != "portrait-poses-v1"
                or stage.get("portrait") != source or stage.get("master") != master
                or not stage.get("battleSpriteSha256")):
            raise ValueError("invalid-trial-portrait-motion")
        if stage["style"] != style or (movement is not None and stage["movement"] != movement):
            raise ValueError("inconsistent-trial-motion")
        movement = stage["movement"]
    result = assemble_trial.remote(asset, descriptor, master, {s: call.object_id for s, call in stages.items()},
                                   movement, **options)
    if result.get("lostStyle"):
        raise ValueError("trial-render-expired-before-assembly")
    return {"sourceSha256": source, "paintedMasterSha256": master, **result}


def submit(source_file, output, *, portrait_motion=False, combat_weapon=None):
    if portrait_motion is not PORTRAIT_MOTION:
        raise ValueError("trial-motion-setting-mismatch")
    options = weapon_options(combat_weapon, portrait_motion)
    with source_file.open("rb") as handle:
        portrait = handle.read(MAX_PORTRAIT + 1)
    if not 0 < len(portrait) <= MAX_PORTRAIT:
        raise ValueError("Expected a saved portrait of at most 3 MiB")
    source, asset = sha256(portrait).hexdigest(), uuid4().hex
    output.mkdir(parents=True)
    receipt = {"sourceSha256": source, "assetId": asset, "environment": ENVIRONMENT}
    if portrait_motion:
        receipt["portraitMotion"] = True
    if combat_weapon:
        receipt["combatWeapon"] = combat_weapon
    path = output / "submission.json"
    path.write_text(json.dumps(receipt, indent=2))
    with modal.enable_output(), app.run(detach=True, environment_name=ENVIRONMENT):
        call = portrait_to_game_model.spawn(portrait, source, asset, portrait_motion, **options)
        receipt["callId"] = call.object_id
        staged = path.with_suffix(".tmp")
        staged.write_text(json.dumps(receipt, indent=2))
        staged.replace(path)
        print(f"Submitted {call.object_id}. The job continues in Modal.", flush=True)


def collect_review(output, receipt, result):
    """Keep an incomplete trial isolated from game packages and normal success receipts."""
    if (receipt.get("portraitMotion") is not True or set(result) != {"trialReview", "assetId", "master", "sourceSha256", "hashes"}
            or result["assetId"] != receipt["assetId"] or result["sourceSha256"] != receipt["sourceSha256"]
            or not re.fullmatch(r"[0-9a-f]{64}", result["master"])):
        raise ValueError("invalid-trial-preview-binding")
    images = result["trialReview"]
    if not images or set(images) != set(result["hashes"]):
        raise ValueError("incomplete-trial-preview")
    for name, data in images.items():
        if (not re.fullmatch(r"(s|sw|w|nw|n)-(walk|run)\.png", name) or not isinstance(data, bytes)
                or not 33 <= len(data) <= 1024**2 or data[:16] != b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR"
                or struct.unpack(">IIBB", data[16:26]) != (576, 288, 8, 6)
                or sha256(data).hexdigest() != result["hashes"][name]):
            raise ValueError("damaged-trial-preview")
    directory = output / "incomplete-review"
    directory.mkdir(exist_ok=True)
    for name, data in images.items():
        (directory / name).write_bytes(data)
    (directory / "review.json").write_text(json.dumps(result["hashes"], indent=2))
    print(f"Incomplete trial. Retrieved {len(images)} approved cycles for private review only.")


def collect(output, *, reassembled=False):
    receipt = json.loads((output / "submission.json").read_bytes())
    options = weapon_options(receipt.get("combatWeapon"), receipt.get("portraitMotion"))
    call_id = json.loads((output / "reassembly.json").read_bytes())["callId"] if reassembled else receipt["callId"]
    if receipt["environment"] != ENVIRONMENT or not re.fullmatch(r"fc-[A-Za-z0-9]+", call_id):
        raise ValueError("invalid-trial-submission")
    try:
        result = modal.FunctionCall.from_id(call_id).get(timeout=0)
    except TimeoutError:
        print("The hosted trial is still running.")
        return
    if "trialReview" in result:
        collect_review(output, receipt, result)
        return
    model, objects = result["model"], result["objects"]
    asset, version = model["assetId"], model["version"]
    if (asset != receipt["assetId"] or result["sourceSha256"] != receipt["sourceSha256"]
            or not re.fullmatch(r"[a-f0-9]{32}", asset) or not re.fullmatch(r"[a-f0-9]{64}", version)
            or version + ".json" not in objects or len(objects) != model["objects"]
            or sum(map(len, objects.values())) != model["bytes"]):
        raise ValueError("invalid-trial-delivery")
    for name, data in objects.items():
        if not re.fullmatch(r"[a-f0-9]{64}\.(json|gz|264|webp)", name) or sha256(data).hexdigest() != name.split(".")[0]:
            raise ValueError("damaged-trial-object")
    manifest = json.loads(objects[version + ".json"])
    if manifest["portraitSha256"] != receipt["sourceSha256"]:
        raise ValueError("trial-delivery-portrait-mismatch")
    if receipt.get("portraitMotion"):
        verify_portrait_delivery(result, asset, receipt["sourceSha256"], **options)
    path = output / "sector-models" / "players" / asset
    path.mkdir(parents=True, exist_ok=True)
    manifest_name = version + ".json"
    for name, data in objects.items():
        if name != manifest_name:
            (path / name).write_bytes(data)
    (path / manifest_name).write_bytes(objects[manifest_name])
    if "preview" in result:
        if sha256(result["preview"]).hexdigest() != result["previewSha256"]:
            raise ValueError("damaged-trial-preview")
        (output / "preview.png").write_bytes(result["preview"])
    for name, data in result.get("media", {}).items():
        if name not in ("preview.png", "sky-motion.mp4", "motion.mp4") or sha256(data).hexdigest() != result["mediaSha256"][name]:
            raise ValueError("damaged-trial-media")
        (output / name).write_bytes(data)
    (output / "result.json").write_text(json.dumps({
        k: v for k, v in result.items() if k not in ("objects", "preview", "media")
    }, indent=2))
    print(f"Retrieved the verified game package at {path}")


if __name__ == "__main__":
    from browser_motion import COMBAT_WEAPONS

    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="action", required=True)
    enqueue = commands.add_parser("submit", allow_abbrev=False)
    enqueue.add_argument("--portrait-motion", action="store_true",
                         help="Run the paid full portrait trial with Home and combat, and skip the legacy video.")
    enqueue.add_argument("--combat-weapon", choices=COMBAT_WEAPONS,
                         help="Test a new model with this weapon. Requires --portrait-motion.")
    enqueue.add_argument("portrait", type=Path)
    enqueue.add_argument("output", type=Path)
    retrieve = commands.add_parser("collect")
    retrieve.add_argument("output", type=Path)
    retrieve.add_argument("--reassembled", action="store_true")
    args = parser.parse_args()
    if args.action == "submit":
        submit(args.portrait, args.output, portrait_motion=args.portrait_motion, combat_weapon=args.combat_weapon)
    else:
        collect(args.output, reassembled=args.reassembled)
