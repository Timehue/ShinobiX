"""Encode fitted motion as small, independently verifiable sprite pages."""
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from gzip import compress
from hashlib import file_digest, sha256
from io import BytesIO
import json
from math import ceil
from pathlib import Path
import re
import subprocess
from tempfile import TemporaryDirectory
from zipfile import ZipFile

import numpy as np
from PIL import Image

from .motion_delivery import encoded, stage_motion

# Sprite pages are H.264 with half-resolution colour. At CRF 24 a 73-pixel player read soft
# and grey beside the painted NPCs, which ship at CRF 20 with one keyframe per page
# ("compact", npc_remake_package.stage_tiers). A 1.5x player model (mapWidth 1620) uses the same
# settings; the client decodes every frame of a page in order, so one keyframe is enough. A
# 1080 archive (every model rendered before) is encoded exactly as it always was, so its
# delivery is byte-identical.
#
# A 1.5x page over the first line is re-encoded at CRF 24, and one still over the second line at
# CRF 28, so a page degrades rather than fails the browser's 512 KiB page limit. At 1.5x Nero's
# style A measured 5.9 MB with the largest page 146 KB and none over the first line; plain CRF 20
# was 7.6 MB with 8 pages over it.
FINE_CRFS = (("20", 160 * 1024), ("24", 384 * 1024), ("28", None))
STANDARD_CRF = "24"
# The 1x tier made from a 1.5x cell (2/3 of it) must stay within recognition's 256-pixel cell.
FINE_CELL = 384


def encode_page(source, folder, ffmpeg, name, clips, *, fine=False):
    if not re.fullmatch(r"[a-z0-9-]+[.]webp", name):
        raise ValueError("Invalid fitted page name")
    first = clips[0]
    width, height = first["cell"]
    columns = first["cols"]
    count = max(clip.get("firstCell", 0) + clip["count"] for clip in clips)
    largest = FINE_CELL if fine else 256
    if not (1 <= width <= largest and 1 <= height <= largest and 1 <= columns <= count <= 1024):
        raise ValueError("Invalid fitted page dimensions")
    for clip in clips:
        if any(clip[field] != first[field] for field in ("cell", "cols", "sha256")):
            raise ValueError("Inconsistent fitted page metadata")
    with ZipFile(source) as archive:
        if archive.getinfo(name).file_size > 8 * 1024**2:
            raise ValueError("Oversized fitted page")
        data = archive.read(name)
    if sha256(data).hexdigest() != first["sha256"]:
        raise ValueError("Fitted page checksum mismatch")
    with Image.open(BytesIO(data)) as image:
        if image.format != "WEBP" or image.size != (columns * width, ceil(count/columns) * height):
            raise ValueError("Fitted atlas dimensions differ from the declared page")
        atlas = np.asarray(image.convert("RGBA"))
    padded_width = (width+1)//2*2
    padded_height = (height+1)//2*2
    output = folder / (Path(name).stem + ".264")
    frame = np.zeros((2*padded_height, padded_width, 3), np.uint8)

    def encode(crf):
        preset, group = ("slower", str(count)) if fine else ("slow", "15")
        args = [ffmpeg, "-hide_banner", "-loglevel", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24",
                "-s", f"{padded_width}x{2*padded_height}", "-r", "60", "-i", "-", "-an", "-c:v", "libx264",
                "-threads", "1", "-pix_fmt", "yuv420p", "-preset", preset, "-crf", crf, "-g", group, "-bf", "0",
                "-profile:v", "baseline", "-x264-params", "aud=1", "-f", "h264", str(output)]
        with subprocess.Popen(args, stdin=subprocess.PIPE) as child:
            with child.stdin as stream:
                for index in range(count):
                    left = index % columns * width
                    top = index // columns * height
                    cell = atlas[top:top+height, left:left+width]
                    alpha = cell[:, :, 3:]
                    frame[:height, :width] = (cell[:, :, :3].astype(np.uint16)*alpha+127)//255
                    frame[padded_height:padded_height+height, :width] = alpha
                    stream.write(frame.tobytes())
            if child.wait() != 0:
                raise ValueError(f"Could not encode fitted page {name}")

    if output.exists():
        raise FileExistsError(output)
    if not fine:
        encode(STANDARD_CRF)
    for crf, line in (FINE_CRFS if fine else ()):
        encode(crf)
        if line is None or output.stat().st_size <= line:
            break
    return name, dict(file=output.name, frames=count, cell=[width,height], bytes=output.stat().st_size,
                      sha256=sha256(output.read_bytes()).hexdigest())


def stage_fitted_player(source, asset_id, portrait, destination, ffmpeg):
    """Publish the root only after all source poses, checksums and delivery limits pass."""
    with ZipFile(source) as archive:
        if archive.getinfo("roster-study.json").file_size > 16 * 1024**2:
            raise ValueError("Oversized movement metadata")
        fitted = json.loads(archive.read("roster-study.json"))
    if fitted.get("portrait") != portrait:
        raise ValueError("Fitted portrait checksum mismatch")
    groups = defaultdict(list)
    movement = {field: fitted[field] for field in ("directions", "heightFraction")}
    with source.open("rb") as stream:
        movement["sourceArchiveSha256"] = file_digest(stream, "sha256").hexdigest()
    for field in ("banks", "styleBBanks", "styleCBanks"):
        movement[field] = []
        for bank in fitted[field]:
            compact = {}
            for name, clip in bank.items():
                groups[clip["file"]].append(clip)
                compact[name] = {k:v for k,v in clip.items() if k not in ("cell","cols","sha256","maxSupportDriftPx")}
                compact[name]["origins"] = [[round(x, 3), round(y, 3)] for x,y in clip["origins"]]
            movement[field].append(compact)
    with TemporaryDirectory(dir=source.parent) as staging:
        folder = Path(staging)
        # A 1.5x model, and the 1x tier made from it (player_tiers.write_standard), use the finer
        # encoding; any other 1080 archive keeps its original settings.
        fine = fitted.get("mapWidth", 1080) == 1620 or fitted.get("encoding") == "fine"

        def encode_group(item):
            return encode_page(source, folder, ffmpeg, *item, fine=fine)
        with ThreadPoolExecutor(max_workers=2) as pool:
            movement["pages"] = dict(pool.map(encode_group, groups.items()))
        (folder/"movement.json.gz").write_bytes(compress(encoded(movement), mtime=0))
        return stage_motion(source, folder, asset_id, portrait, destination)
