"""Read the immutable public objects of one fitted revision within browser playback limits."""
from gzip import decompress
from hashlib import sha256
import json
from math import isfinite
import re

COMBAT_WEAPONS = ("sword", "spear", "axe", "staff", "daggers", "fan")


# The bundled NPC roster's per-character budget (scripts/sector-model-release.py). A player model has no
# total size cap (owner, 2026-11-20: an 8 MiB cap failed a finished model at 8,431,780 B); every file
# below keeps its own limit, so the browser still never fetches an oversized page.
# 2026-12-01 owner-approved for the repainted starters
# Larger complete starter (47,392,028 bytes), plus 5%, rounded up to a byte.
PACKAGE_BYTES = 49_761_630
# The client reads a revision header up to 8 MiB (shinobij.client/src/lib/sector-model-manifest.ts).
HEADER_BYTES = 8 * 1024**2
INDEX_BYTES = 128 * 1024
PAGE_BYTES = 512 * 1024
BATTLE_SPRITE_BYTES = 256 * 1024
HOME_SKILLS = ("fishing", "mining", "harvesting", "vanguard", "healer", "jutsu", "hunter", "pet", "petTamer")
HOME_PAGE_BYTES = 512 * 1024
COMBAT_REACTIONS = "recoil-v1"


def check_home_page(key, data):
    """Check the exact static WebP layout emitted by the Home encoder without importing Pillow here."""
    expected = (1152, 576) if key == "travel" else (768, 384)
    if (key not in ("travel", *HOME_SKILLS) or not isinstance(data, bytes) or not 58 <= len(data) <= HOME_PAGE_BYTES
            or data[:4] != b"RIFF" or int.from_bytes(data[4:8], "little") != len(data) - 8
            or data[8:16] != b"WEBPVP8X" or int.from_bytes(data[16:20], "little") != 10
            or data[20:24] != bytes((16, 0, 0, 0)) or data[30:34] != b"ALPH"
            or int.from_bytes(data[24:27], "little") + 1 != expected[0]
            or int.from_bytes(data[27:30], "little") + 1 != expected[1]):
        raise ValueError("Invalid Home sprite dimensions or transparency")
    # An intact canvas header can conceal a truncated alpha plane or a
    # differently sized frame. Both chunks must fit, including RIFF padding.
    alpha = int.from_bytes(data[34:38], "little")
    frame = 38 + alpha + (alpha & 1)
    if alpha < 2 or frame + 18 >= len(data) or data[frame:frame + 4] != b"VP8 ":
        raise ValueError("Invalid Home sprite chunks")
    length = int.from_bytes(data[frame + 4:frame + 8], "little")
    start = frame + 8
    if (length <= 10 or start + length + (length & 1) != len(data)
            or data[start] & 1 or data[start + 3:start + 6] != b"\x9d\x01\x2a"
            or int.from_bytes(data[start + 6:start + 8], "little") != expected[0]
            or int.from_bytes(data[start + 8:start + 10], "little") != expected[1]):
        raise ValueError("Invalid Home sprite frame")


# One decoded pose page. Real pages peak near 6 MB, so 12 MiB failed any costume about twice as wide (owner,
# 2026-11-20: keep every limit above five avatars' worth). The client's decoder refuses a page over the same
# figure (shinobij.client/src/lib/sector-pose.worker.ts); scripts/model-atlas-parity.test.mjs keeps them equal.
ATLAS_BYTES = 32 * 1024**2
DIRECTIONS = ["s", "se", "e", "ne", "n", "nw", "w", "sw"]


def checked_style_battle_sprite(style, expected, data):
    if expected is None and data is None:
        return None  # Older style calls can resume without a combat render.
    if (style != "A" or not isinstance(data, bytes) or not 0 < len(data) <= BATTLE_SPRITE_BYTES
            or sha256(data).hexdigest() != expected):
        raise ValueError("battle-sprite-receipt-mismatch")
    return data


def check_facing(bank, map_width=1080):
    clips, pages = bank["clips"], bank["pages"]
    required = {"idle", "walk", "run", "start-walk", "start-run", "pivot"}
    transitions = {("walk", "idle"), ("run", "idle"), ("run", "walk"), ("walk", "run")}
    available = {(clip.get("source") or clip.get("entryGait"), clip.get("target")) for clip in clips.values()}
    if not (required <= clips.keys() and transitions <= available and
            {clip["file"] for clip in clips.values()} == pages.keys()):
        raise ValueError("Incomplete fitted facing")
    if map_width != 1080:
        # Movement is authored in delivered map pixels: a 1.5x figure walks 46.5 and runs 180 px/s.
        for gait, speed in (("walk", 31), ("run", 120)):
            if abs(clips[gait].get("speed", 0) - speed * map_width / 1080) > 1e-6:
                raise ValueError("Incorrect native movement speed")
    for page in pages.values():
        width, height = page["cell"]
        cols, frames = page["cols"], page["frames"]
        if any(type(number) is not int or number < 1 for number in (width, height, cols, frames)):
            raise ValueError("Invalid fitted page dimensions")
        rows = (frames + cols - 1) // cols
        if width * cols * height * rows * 4 > ATLAS_BYTES:
            raise ValueError("Pose page exceeds browser atlas memory")
    for clip in clips.values():
        count, first = clip["count"], clip.get("firstCell", 0)
        if (type(count) is not int or count < 1 or type(first) is not int or first < 0 or
                first + count > pages[clip["file"]]["frames"] or len(clip["origins"]) != count or
                not isfinite(clip["period"]) or clip["period"] <= 0 or
                any(len(pair) != 2 or not all(map(isfinite, pair)) for pair in clip["origins"])):
            raise ValueError("Invalid fitted clip geometry or timing")
    return {page["file"] for page in pages.values()}


def browser_motion_objects(directory, revision, portrait):
    def read_file(name, limit):
        with (directory / name).open("rb") as stream:
            return stream.read(limit + 1)

    return checked_browser_objects(read_file, revision, portrait)


def worker_delivery_objects(result, asset_id, portrait):
    """Bind a retrieved worker result to the admitted player and return its public files in publish order."""
    model = result["model"]
    payload = result["objects"]
    if not re.fullmatch(r"[a-f0-9]{32}", asset_id) or model["assetId"] != asset_id:
        raise ValueError("Unexpected worker asset")
    if not isinstance(payload, dict) or model["objects"] != len(payload):
        raise ValueError("Incomplete worker delivery")

    def read_payload(name, limit):
        data = payload.get(name)
        if not isinstance(data, bytes):
            raise ValueError("Missing worker object: " + name)
        return data

    checked = checked_browser_objects(read_payload, model["version"], portrait)
    if checked.keys() != payload.keys() or sum(map(len, checked.values())) != model["bytes"]:
        raise ValueError("Unexpected worker delivery contents")
    return checked


def checked_browser_objects(read_bytes, revision, portrait):
    objects = {}

    def read(name, extension, limit):
        if not isinstance(name, str) or not re.fullmatch(r"[a-f0-9]{64}\." + extension, name):
            raise ValueError("Invalid fitted object name")
        data = read_bytes(name, limit)
        if len(data) > limit:
            raise ValueError("Fitted object exceeds browser delivery budget: " + name)
        if sha256(data).hexdigest() != name[:64]:
            raise ValueError("Fitted object checksum mismatch: " + name)
        return data

    root = revision + ".json"
    header = read(root, "json", HEADER_BYTES)
    model = json.loads(header)
    if "combatWeapon" in model and (model["combatWeapon"] not in COMBAT_WEAPONS or "home" not in model):
        raise ValueError("invalid-combat-weapon")
    if "combatReactions" in model and (model["combatReactions"] != COMBAT_REACTIONS or "home" not in model):
        raise ValueError("invalid-combat-reactions")
    if (model["format"] != "sector-motion-v2" or model["portraitSha256"] != portrait or
            model["mapWidth"] not in (1080, 1620) or model["heightFraction"] != .068 or model["directions"] != DIRECTIONS or
            set(model["styles"]) != set("ABC") or any(len(bank) != 8 for bank in model["styles"].values())):
        raise ValueError("Incompatible fitted character")
    # A 1.5x figure (mapWidth 1620) carries its 1080 tier for low-memory phones (player_tiers.py).
    tiers = [(model["styles"], model["mapWidth"])]
    if model["mapWidth"] == 1620 or "styles1x" in model:
        standard = model.get("styles1x")
        if (model["mapWidth"] != 1620 or not isinstance(standard, dict) or set(standard) != set("ABC")
                or any(len(bank) != 8 for bank in standard.values())):
            raise ValueError("Incompatible standard resolution facings")
        tiers.append((standard, 1080))
    pages = set()
    for styles, width in tiers:
        for name in sorted({name for indexes in styles.values() for name in indexes}):
            objects[name] = read(name, "gz", INDEX_BYTES)
            pages.update(check_facing(json.loads(decompress(objects[name])), width))
    for name in sorted(pages):
        objects[name] = read(name, "264", PAGE_BYTES)
    if "battleSprite" in model:
        name = model["battleSprite"]
        objects[name] = read(name, "webp", BATTLE_SPRITE_BYTES)
    if "home" in model:
        home = model["home"]
        if (not isinstance(home, dict) or set(home) != {"travel", *HOME_SKILLS}
                or not all(isinstance(name, str) for name in home.values())
                or len(set(home.values())) != len(home) or "battleSprite" not in model
                or model["battleSprite"] in home.values()):
            raise ValueError("Incomplete Home motion")
        for key, name in home.items():
            data = read(name, "webp", HOME_PAGE_BYTES)
            check_home_page(key, data)
            objects[name] = data
    objects[root] = header  # Publish the revision after its pose pages are available.
    return objects
