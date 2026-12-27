"""Encode a privately audited movement archive for an admitted game's asset ID."""
import argparse
from contextlib import redirect_stdout
import copy
from hashlib import file_digest, sha256
from io import BytesIO
import json
from pathlib import Path
import re
import sys
from zipfile import ZIP_DEFLATED, ZIP_STORED, ZipFile

from browser_motion import BATTLE_SPRITE_BYTES, browser_motion_objects, checked_style_battle_sprite


def read_rendered_battle_sprite(directory, receipt):
    path = directory / "battle.webp"
    try:
        with path.open("rb") as stream:
            data = stream.read(BATTLE_SPRITE_BYTES + 1)
    except FileNotFoundError:
        data = None
    return checked_style_battle_sprite("A", receipt.get("battleSpriteSha256"), data)


def combine_one_style(first, destination, add_preview):
    """A model with one run style (owner, 2026-12-08: the athletic A). The release's combine() wants three different
    sprints, so this packs A alone and lets its banks stand for B and C: every manifest, tier and client still finds
    the three styles it reads, and they share A's pages, so nothing is stored twice."""
    with ZipFile(first) as archive:
        model = json.loads(archive.read("roster-study.json"))
        if model.get("sprintStyle") != "A" or len(model["banks"]) != 8 or "styleBBanks" in model or "styleCBanks" in model:
            raise ValueError("invalid-sprint-bank")
        with ZipFile(destination, "x", compression=ZIP_STORED) as bundle:
            copied = {}
            for bank in model["banks"]:
                for clip in bank.values():
                    name = clip["file"]
                    if Path(name).name != name:
                        raise ValueError("non-flat-atlas-name")
                    if name not in copied:
                        data = archive.read(name)
                        if sha256(data).hexdigest() != clip["sha256"]:
                            raise ValueError("atlas-checksum")
                        bundle.writestr(name, data)
                        copied[name] = clip["sha256"]
                    if copied[name] != clip["sha256"]:
                        raise ValueError("atlas-collision")
            model["styleBBanks"] = copy.deepcopy(model["banks"])
            model["styleCBanks"] = copy.deepcopy(model["banks"])
            bundle.writestr("roster-study.json", json.dumps(model, separators=(",", ":")).encode(),
                            compress_type=ZIP_DEFLATED, compresslevel=9)
            add_preview(bundle, model)
    with ZipFile(destination) as bundle:
        if bundle.testzip():
            raise ValueError("invalid-movement-zip")


def combine_styles(entry, directory, master_digest, archive):
    """Assemble the rendered styles in directory: A, B and C, or A alone for a one-style model."""
    sys.path.append(str(entry.resolve(strict=True).parent))
    revision = None
    receipts = {}
    styles = "ABC" if any((directory / (style + ".json")).exists() for style in "BC") else "A"
    for style in styles:
        receipt = json.loads((directory / (style + ".json")).read_bytes())
        with (directory / (style + ".zip")).open("rb") as handle:
            checksum = file_digest(handle, "sha256").hexdigest()
        if (receipt["style"] != style or receipt["master"] != master_digest or
                receipt["archive"] != checksum or receipt["checks"]["releases"]["archiveSha256"] != checksum):
            raise ValueError("movement-style-mismatch")
        if not re.fullmatch("[0-9a-f]{64}", receipt["movement"]):
            raise ValueError("invalid-movement-revision")
        if revision is not None and revision != receipt["movement"]:
            raise ValueError("mixed-movement-revisions")
        revision = receipt["movement"]
        receipts[style] = receipt
    if receipts["A"].get("choreography") is not None:
        from portrait_archive import FORMAT, verify_combat

        from portrait_frames import GUIDE_HASH
        with ZipFile(directory / "A.zip") as bundle:
            metadata = bundle.getinfo("roster-study.json")
            if metadata.file_size > 2 * 1024**2:
                raise ValueError("oversized-movement-manifest")
            header = json.loads(bundle.read(metadata))
        if (styles != "A" or receipts["A"]["choreography"] != FORMAT or header.get("choreography") != FORMAT
                or header.get("combatWeapon") != receipts["A"].get("combatWeapon")
                or header.get("portrait") != receipts["A"]["portrait"]
                or receipts["A"]["checks"]["releases"].get("guideSha256") != GUIDE_HASH):
            raise ValueError("invalid-portrait-style")
        # A complete two-tier source, including its Home pages. Its independent
        # timeline and foot-contact audit runs against the fitted master below.
        battle_sprite = read_rendered_battle_sprite(directory, receipts["A"])
        verify_combat(battle_sprite)
        (directory / "A.zip").replace(archive)
        return receipts["A"]["archive"], battle_sprite
    from audit_upload_brake_pages import main as audit_braking
    from audit_upload_pivots import audit as audit_turns
    from portable_player import add_preview
    from run_style_package import combine

    # Verify the actual received frames before one revision can be equipped.
    # A partial transfer may still have an intact receipt from the rendering worker.
    for style, receipt in receipts.items():
        stage = directory / (style + ".zip")
        with redirect_stdout(sys.stderr):
            turns = audit_turns(stage)
            audit_braking(stage)
        braking = json.loads((directory / "release-atlas-check.json").read_bytes())
        if (turns["portrait"] != receipt["portrait"] or turns != receipt["checks"]["turns"] or
                braking != receipt["checks"]["releases"]):
            raise ValueError("movement-style-audit")
    battle_sprite = read_rendered_battle_sprite(directory, receipts["A"])
    if styles == "A":
        combine_one_style(directory / "A.zip", archive, add_preview)
    else:
        combine(directory / "A.zip", directory / "B.zip", archive, directory / "C.zip")
    with archive.open("rb") as handle:
        return file_digest(handle, "sha256").hexdigest(), battle_sprite


def finish(entry, descriptor, master_digest, archive, archive_digest, asset_id, destination, *, ffmpeg=None,
           expected_version=None, battle_sprite=None):
    raw = descriptor.read_bytes()
    if len(raw) > 64 * 1024 or sha256(raw).hexdigest() != master_digest:
        raise ValueError("fitted-master-descriptor")
    master = json.loads(raw)
    fit = master["fit"]
    if master["version"] != 1 or fit["declined"] is not None or fit.get("requiresPainting"):
        raise ValueError("movement-master-mismatch")
    return encode_bound_archive(entry, archive, archive_digest, asset_id, destination,
                                fit["sourceSha256"], fit["sheetSha256"], master["templateSha256"],
                                ffmpeg=ffmpeg, expected_version=expected_version, battle_sprite=battle_sprite)


def encode_bound_archive(entry, archive, archive_digest, asset_id, destination,
                         portrait_digest, sheet_digest, template_digest, *, ffmpeg=None, expected_version=None,
                         battle_sprite=None):
    """Encode movement after its fitting has been independently authenticated."""
    if not re.fullmatch("[0-9a-f]{32}", asset_id):
        raise ValueError("invalid-game-asset")
    with archive.open("rb") as handle:
        if file_digest(handle, "sha256").hexdigest() != archive_digest:
            raise ValueError("movement-archive-mismatch")
    with ZipFile(archive) as bundle:
        member = bundle.getinfo("roster-study.json")
        if member.file_size > 16 * 1024**2:
            raise ValueError("oversized-movement-manifest")
        movement = json.loads(bundle.read(member))
    if (movement["portrait"], movement["sheet"], movement["template"]) != (
            portrait_digest, sheet_digest, template_digest):
        raise ValueError("movement-master-mismatch")
    home = None
    if "choreography" in movement:
        from portrait_archive import audit_archive, verify_combat
        verify_combat(battle_sprite)
        home = audit_archive(archive, {"sourceSha256": portrait_digest, "sheetSha256": sheet_digest}, template_digest,
                             movement.get("combatWeapon"))
    # Only the preinstalled release chooses executable code or an encoder.
    sys.path.insert(0, str(entry.resolve(strict=True).parent))
    import motion_worker_paths  # registers the release's avatar_worker package
    from avatar_worker.motion_encoder import stage_fitted_player
    if ffmpeg is None:
        from imageio_ffmpeg import get_ffmpeg_exe
        ffmpeg = get_ffmpeg_exe()
    from player_tiers import stage_player
    # A 1.5x archive (new player models) is delivered with its 1x tier; a 1080 archive exactly as before.
    result = stage_player(archive, asset_id, portrait_digest, destination, ffmpeg, stage_fitted_player,
                          browser_motion_objects)
    folder = destination / "players" / asset_id
    objects = browser_motion_objects(folder, result["version"], portrait_digest)
    if len(objects) != result["objects"] or sum(map(len, objects.values())) != result["bytes"]:
        raise ValueError("incomplete-browser-delivery")
    # An older job may need its original, motion-only revision reconstructed.
    if home is None and result["version"] == expected_version:
        return result
    result = add_battle_sprite(folder, result, objects, portrait_digest, ffmpeg, battle_sprite=battle_sprite)
    if home is not None:
        from portrait_archive import add_home
        result = add_home(folder, result, home, portrait_digest, movement.get("combatWeapon"),
                          movement.get("combatReactions"))
    return result


def add_battle_sprite(folder, model, objects, portrait_digest, ffmpeg, *, battle_sprite=None):
    if battle_sprite is None:
        from recognition_lineup import posed_views

        # Legacy style calls and archive recovery reproduce their original output.
        [(sprite, _)] = posed_views(dict(model=model, objects=objects), portrait_digest, ffmpeg, "idle", 0, ("sw",))
        output = BytesIO()
        sprite.save(output, format="WEBP", lossless=True)
        battle_sprite = output.getvalue()
    filename = sha256(battle_sprite).hexdigest() + ".webp"
    header = json.loads(objects[model["version"] + ".json"])
    header["battleSprite"] = filename
    manifest = json.dumps(header, separators=(",", ":"), allow_nan=False).encode()
    revision = sha256(manifest).hexdigest()
    (folder / filename).write_bytes(battle_sprite)
    (folder / (revision + ".json")).write_bytes(manifest)
    checked = browser_motion_objects(folder, revision, portrait_digest)
    return dict(model, version=revision, bytes=sum(map(len, checked.values())), objects=len(checked))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("entry", "descriptor", "archive", "destination"):
        parser.add_argument(name, type=Path)
    for name in ("master-sha256", "asset-id"):
        parser.add_argument("--" + name, required=True)
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument("--archive-sha256")
    source.add_argument("--from-styles", type=Path)
    args = parser.parse_args()
    digest = args.archive_sha256
    battle_sprite = None
    if args.from_styles:
        digest, battle_sprite = combine_styles(args.entry, args.from_styles, args.master_sha256, args.archive)
    print(json.dumps(finish(args.entry, args.descriptor, args.master_sha256, args.archive,
                            digest, args.asset_id, args.destination, battle_sprite=battle_sprite)))
