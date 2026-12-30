"""The complete painted A style. Deliver through the existing two-tier sector encoder.

A facing shares one pose page across all gaits and hand-offs. No extra download
for a stop, a turn or a change of speed. Home fetches only travel and the
current activity. All files are bound into the same immutable revision.
"""
from hashlib import sha256
from io import BytesIO
import json
from zipfile import ZipFile, ZipInfo

from PIL import Image, ImageChops, ImageOps, ImageStat

from browser_motion import (BATTLE_SPRITE_BYTES, COMBAT_REACTIONS, COMBAT_WEAPONS, DIRECTIONS, HOME_SKILLS, HOME_PAGE_BYTES,
                            browser_motion_objects, check_home_page)
from portrait_frames import (CELL, GROUND, HOME_CELL, HOME_GROUND, SHEETS, bounds, check_distinct, check_frame,
                             check_stride, facing, page, travel)

FORMAT = "portrait-poses-v1"
HOME = ("travel", *HOME_SKILLS)


def digest(raw):
    return sha256(raw).hexdigest()


def encode(value):
    return json.dumps(value, separators=(",", ":"), allow_nan=False).encode()


def webp(image, *, lossless=False):
    stream = BytesIO()
    image.save(stream, "WEBP", quality=90, lossless=lossless, method=4)
    return stream.getvalue()


def motion_bank(direction, checksum):
    def clip(first, count, period, **timing):
        return dict(file=direction + ".webp", sha256=checksum, cell=[CELL, CELL], cols=4,
                    firstCell=first, origins=[[-CELL / 2, -GROUND]] * count,
                    count=count, period=period, **timing)

    bank = {"idle": clip(0, 4, 3.2, times=[0, 1.12, 1.62, 1.74]), "pivot": clip(1, 2, .14)}
    # Use native player speeds. The resident loops retain the movement release's units.
    for prefix, walk, run in (("", 46.5, 180), ("player-", 279, 675)):
        for name, first, speed, period in (("walk", 4, walk, 120 / 186), ("run", 12, run, .4)):
            gait = prefix + name
            other = prefix + ("run" if name == "walk" else "walk")
            # The clock follows ground travel. These are planted, in-place cycles:
            # the renderer must not subtract motion baked into an older moving frame.
            bank[gait] = clip(first, 8, period, speed=speed, times=[i * period / 8 for i in range(8)])
            bank[prefix + "start-" + name] = clip(first, 1, period / 8, speed=speed,
                                                   times=[0], target=gait, exitFrame=1)
            for i in range(8):
                # Leave from the visible foot and join the matching phase of the other gait.
                bank[prefix + f"change-{name}-{i}"] = clip(first + i, 1, period / 8, speed=speed,
                    times=[0], source=gait, entry=i, target=other, exitFrame=(i + 1) % 8)
                bank[prefix + f"brake-{name}-{i}"] = clip(first + i, 1, .065, source=gait, entry=i,
                    times=[0], travel=[0], target="idle")
    return bank


def model_header(fit, template, hashes, combat_weapon=None):
    if combat_weapon is not None and combat_weapon not in COMBAT_WEAPONS:
        raise ValueError("invalid-combat-weapon")
    banks = [motion_bank(d, hashes[d + ".webp"]) for d in DIRECTIONS]
    return dict(portrait=fit["sourceSha256"], sheet=fit["sheetSha256"], template=template,
                mapWidth=1620, directions=DIRECTIONS, heightFraction=.068, sprintStyle="A",
                banks=banks, styleBBanks=banks, styleCBanks=banks, choreography=FORMAT,
                combatReactions=COMBAT_REACTIONS,
                home={key: hashes["home-" + key + ".webp"] for key in HOME},
                **({"combatWeapon": combat_weapon} if combat_weapon else {}))


def build_archive(destination, frames, fit, template, combat_weapon=None):
    if set(frames) != set(SHEETS):
        raise ValueError("incomplete-portrait-paintings")
    files = {d + ".webp": webp(page(facing(frames, d), 4), lossless=True) for d in DIRECTIONS}
    files["home-travel.webp"] = webp(page(travel(frames), 8))
    for name in HOME_SKILLS:
        files["home-" + name + ".webp"] = webp(page(frames[name], 4))
    hashes = {key: digest(value) for key, value in files.items()}
    files["roster-study.json"] = encode(model_header(fit, template, hashes, combat_weapon))
    with ZipFile(destination, "x") as archive:
        for name, raw in files.items():
            archive.writestr(ZipInfo(name), raw)
    return digest(destination.read_bytes())


def audit_page(raw, cols, rows, cell, floor):
    """Decode all delivered art before accepting a style transfer. No partial or empty actions."""
    with Image.open(BytesIO(raw)) as atlas:
        if (atlas.format != "WEBP" or atlas.size != (cols * cell, rows * cell)
                or atlas.mode != "RGBA" or getattr(atlas, "is_animated", False)):
            raise ValueError("portrait-atlas-geometry")
        frames = []
        for y in range(0, atlas.height, cell):
            for x in range(0, atlas.width, cell):
                frame = atlas.crop((x, y, x + cell, y + cell))
                check_frame(frame)
                _, top, _, bottom = bounds(frame)
                if bottom - top < cell * .4 or not floor - 12 <= bottom <= floor + 1:
                    raise ValueError("portrait-ground-registration")
                frames.append(frame)
        check_distinct(frames)
        return frames


def audit_phase(views, court):
    """Prove a turn preserves the planted foot and Home draws from the same walk and run."""
    for direction in DIRECTIONS:
        check_stride(views[direction][4:12], head_on_walk=direction in ("n", "s"))
        check_stride(views[direction][12:20])
    for west in ("w", "sw", "nw"):
        left = views[west]
        right = views[west.replace("w", "e")]
        # Reflecting the figure swaps left and right feet. A half-cycle offset
        # restores the footfall. Idle has no travelling foot and keeps its order.
        expected = left[:4] + left[8:12] + left[4:8] + left[16:20] + left[12:16]
        for original, reflected in zip(expected, right, strict=True):
            if ImageOps.mirror(original).convert("RGBa").tobytes() != reflected.convert("RGBa").tobytes():
                raise ValueError("portrait-reflected-stride")
    sw, nw = views["sw"], views["nw"]
    expected = sw[:4] + nw[:4] + sw[4:12:2] + nw[4:12:2] + sw[12:] + nw[12:]
    for world, home in zip(expected, court, strict=True):
        if world.getchannel("A").tobytes() != home.getchannel("A").tobytes():
            raise ValueError("portrait-travel-phase")
        # Home compresses colour but preserves alpha. Compare visible colour
        # in premultiplied space so transparent pixels cannot affect the test.
        diff = ImageChops.difference(world.convert("RGBa"), home.convert("RGBa"))
        if max(ImageStat.Stat(diff).mean) > 8:
            raise ValueError("portrait-travel-colour")


def audit_archive(source, fit, template, combat_weapon=None):
    """Recompute the entire timeline, atlas bindings and both Home rows for each skill."""
    names = {d + ".webp" for d in DIRECTIONS} | {"home-" + key + ".webp" for key in HOME}
    hashes, home, views = {}, {}, {}
    with ZipFile(source) as archive:
        if (len(archive.namelist()) != len(names) + 1 or set(archive.namelist()) != names | {"roster-study.json"}
                or archive.getinfo("roster-study.json").file_size > 2 * 1024**2):
            raise ValueError("portrait-archive-members")
        for name in sorted(names):
            activity = name.startswith("home-")
            if archive.getinfo(name).file_size > (HOME_PAGE_BYTES if activity else 4 * 1024**2):
                raise ValueError("portrait-archive-size")
            raw = archive.read(name)
            hashes[name] = digest(raw)
            if activity:
                key = name[5:-5]
                check_home_page(key, raw)
                home[key] = raw
                if key == "travel":
                    court = audit_page(raw, 8, 4, CELL, GROUND)
                else:
                    audit_page(raw, 4, 2, HOME_CELL, HOME_GROUND)
            else:
                views[name[:-5]] = audit_page(raw, 4, 5, CELL, GROUND)
        expected = model_header(fit, template, hashes, combat_weapon)
        header = archive.read("roster-study.json")
        # A job painted before this release can still finish. Only accept
        # the exact older header, and never relabel its second row as hits.
        if header != encode(expected):
            del expected["combatReactions"]
        if len(set(hashes.values())) != len(hashes) or header != encode(expected):
            raise ValueError("portrait-motion-binding")
        audit_phase(views, court)
    return home


def verify_combat(raw):
    if not isinstance(raw, bytes) or not 0 < len(raw) <= BATTLE_SPRITE_BYTES:
        raise ValueError("portrait-combat-required")
    audit_page(raw, 1, 1, 384, 368)


def add_home(folder, result, home, portrait, combat_weapon=None, combat_reactions=None):
    header = json.loads((folder / (result["version"] + ".json")).read_bytes())
    header["home"] = {}
    if combat_weapon:
        header["combatWeapon"] = combat_weapon
    if combat_reactions is not None:
        header["combatReactions"] = combat_reactions
    for key in HOME:
        name = digest(home[key]) + ".webp"
        (folder / name).write_bytes(home[key])
        header["home"][key] = name
    manifest = encode(header)
    revision = digest(manifest)
    (folder / (revision + ".json")).write_bytes(manifest)
    checked = browser_motion_objects(folder, revision, portrait)
    return dict(result, version=revision, bytes=sum(map(len, checked.values())), objects=len(checked))
