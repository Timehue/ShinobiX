"""Deliver a 1.5x player model with a 1x tier, in the painted NPCs' two-tier format.

New player models render on a 1620-pixel map (player-finish/player_finish.MAP_WIDTH). The game client
draws that tier, and a phone with little memory or Save-Data on draws the 1080 tier in `styles1x`
(the NPC branch's sector-model-manifest.ts and sector-model-tier.ts). Both tiers come from the same
rendered cells: each 1x cell is the 1.5x cell padded and scaled by exactly 2/3, like the NPC roster
(npc_remake_package.resize_page), so the two can never disagree about a pose.

An archive rendered at 1080 (every model before this change) is delivered exactly as before.
"""
from hashlib import sha256
from io import BytesIO
import json
import math
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZipFile

from PIL import Image

HIGH = 1620
STANDARD = 1080
SCALED_LISTS = ("travel", "correction")
SCALED_VALUES = ("speed", "maxSupportDriftPx")


def map_width(archive):
    with ZipFile(archive) as bundle:
        return json.loads(bundle.read("roster-study.json")).get("mapWidth", STANDARD)


def resize_page(data, cell, cols, count):
    """One atlas at 2/3 scale. Each cell is padded to a multiple of 3 first, so every image and origin
    uses the same exact transform, including cells with an odd extent."""
    width, height = cell
    with Image.open(BytesIO(data)) as atlas:
        if atlas.size != (cols * width, math.ceil(count / cols) * height):
            raise ValueError("Rendered atlas dimensions differ from its clips")
        w, h = math.ceil(width / 3) * 2, math.ceil(height / 3) * 2
        result = Image.new("RGBA", (cols * w, math.ceil(count / cols) * h))
        for i in range(count):
            x, y = i % cols * width, i // cols * height
            pad = Image.new("RGBA", (3 * w // 2, 3 * h // 2))
            pad.paste(atlas.crop((x, y, x + width, y + height)).convert("RGBA"))
            result.paste(pad.resize((w, h), Image.Resampling.LANCZOS), (i % cols * w, i // cols * h))
    stream = BytesIO()
    result.save(stream, "WEBP", lossless=True, method=4)
    return stream.getvalue(), [w, h]


def standard_clip(clip, page):
    scaled = dict(clip, **page)
    for field in SCALED_VALUES:
        if field in scaled:
            scaled[field] *= 2 / 3
    for field in SCALED_LISTS:
        if field in scaled:
            scaled[field] = [value * 2 / 3 for value in scaled[field]]
    scaled["origins"] = [[x * 2 / 3, y * 2 / 3] for x, y in scaled["origins"]]
    return scaled


def write_standard(source, destination):
    """The same movement archive at 1080: every page at 2/3, every pixel measure at 2/3."""
    with ZipFile(source) as high:
        model = json.loads(high.read("roster-study.json"))
        if model.get("mapWidth") != HIGH:
            raise ValueError("Only a 1.5x archive has a standard tier")
        pages = {}
        for field in ("banks", "styleBBanks", "styleCBanks"):
            for bank in model[field]:
                for clip in bank.values():
                    count = clip.get("firstCell", 0) + clip["count"]
                    pages[clip["file"]] = max(pages.get(clip["file"], 0), count)
        resized = {}
        with ZipFile(destination, "w") as out:
            for name, count in sorted(pages.items()):
                data = high.read(name)
                clips = [c for f in ("banks", "styleBBanks", "styleCBanks") for b in model[f] for c in b.values()
                         if c["file"] == name]
                first = clips[0]
                if any(sha256(data).hexdigest() != c["sha256"] or c["cell"] != first["cell"] or c["cols"] != first["cols"]
                       for c in clips):
                    raise ValueError("Changed rendered atlas: " + name)
                small, cell = resize_page(data, first["cell"], first["cols"], count)
                digest = sha256(small).hexdigest()
                resized[name] = dict(file=digest + ".webp", cell=cell, sha256=digest)
                out.writestr(digest + ".webp", small)
            for field in ("banks", "styleBBanks", "styleCBanks"):
                model[field] = [{key: standard_clip(clip, resized[clip["file"]]) for key, clip in bank.items()}
                                for bank in model[field]]
            model["mapWidth"] = STANDARD
            # Encode this tier like the 1.5x one (avatar_worker.motion_encoder), not like an old 1080 model.
            model["encoding"] = "fine"
            out.writestr("roster-study.json", json.dumps(model, separators=(",", ":")))


def stage_player(archive, asset_id, portrait, destination, ffmpeg, stage, check):
    """Encode a movement archive for the browser; a 1.5x archive gets its 1x tier beside it.

    `stage` is the release's avatar_worker.motion_encoder.stage_fitted_player and `check` is
    browser_motion.browser_motion_objects, passed in so this stays bound to the installed release."""
    if map_width(archive) != HIGH:
        return stage(archive, asset_id, portrait, destination, ffmpeg)
    with TemporaryDirectory(dir=archive.parent) as temporary:
        work = Path(temporary)
        standard = work / "standard.zip"
        write_standard(archive, standard)
        headers, payloads = [], {}
        for tier, source in (("high", archive), ("standard", standard)):
            content = work / tier
            receipt = stage(source, asset_id, portrait, content, ffmpeg)
            # A tier on its own is not a deliverable model (a 1620 header needs its 1x tier), so its
            # files are taken as staged and the combined revision is checked as a whole below.
            staged = content / "players" / asset_id
            objects = {path.name: path.read_bytes() for path in staged.iterdir() if path.is_file()}
            headers.append(json.loads(objects.pop(receipt["version"] + ".json")))
            payloads.update(objects)
        high, low = headers
        if high["mapWidth"] != HIGH or low["mapWidth"] != STANDARD:
            raise ValueError("Unexpected tier resolutions")
        combined = dict(high, styles1x=low["styles"])
        header = json.dumps(combined, separators=(",", ":"), allow_nan=False).encode()
        revision = sha256(header).hexdigest()
        folder = destination / "players" / asset_id
        folder.mkdir(parents=True, exist_ok=True)
        for name, data in payloads.items():
            (folder / name).write_bytes(data)
        (folder / (revision + ".json")).write_bytes(header)
    checked = check(folder, revision, portrait)
    return dict(assetId=asset_id, version=revision, bytes=sum(map(len, checked.values())), objects=len(checked))
