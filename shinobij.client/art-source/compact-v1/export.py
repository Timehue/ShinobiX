"""Export the Compact paintings (owner request 2026-12-16) to the runtime files the game serves.

    python -I export.py [SOURCE_DIR]      default source: ~/shinobix-compact-art (paint.py's output, not in git)

Prompts, models and request ids are in SOURCE_DIR/log.jsonl; provenance.json here records which source made which file.
"""
import hashlib
import json
import sys
from pathlib import Path

from PIL import Image, ImageEnhance

HERE = Path(__file__).resolve().parent
PUBLIC = HERE.parents[1] / "public"
SOURCE = Path(sys.argv[1]) if len(sys.argv) > 1 else Path.home() / "shinobix-compact-art"

SCENES = ["academy-yard-rain", "northroad-toll-post", "wagon-yard", "ashbrook-hills", "ration-stair-wall", "terms-order",
          "old-mill", "war-compound-archive", "war-compound-furnace", "iron-citadel-gate", "census-sanctuary"]


def webp(image, target, quality, **extra):
    target.parent.mkdir(parents=True, exist_ok=True)
    image.save(target, "WEBP", quality=quality, method=6, **extra)
    return target


def trimmed(path, height):
    """A transparent figure cropped to its pixels and scaled to a fixed height."""
    image = Image.open(path).convert("RGBA")
    image = image.crop(image.getbbox())
    return image.resize((round(image.width * height / image.height), height), Image.Resampling.LANCZOS)


def main():
    made = {}
    for name in SCENES:
        image = Image.open(SOURCE / f"{name}.png").convert("RGB").resize((1440, 960), Image.Resampling.LANCZOS)
        made[name] = webp(image, PUBLIC / "scenes/story/cinematic/compact" / f"{name}.webp", 72)
    portrait = Image.open(SOURCE / "ritsu-neutral.png").convert("RGBA").resize((768, 1152), Image.Resampling.LANCZOS)
    made["ritsu-neutral"] = webp(portrait, PUBLIC / "portraits/cinematic/compact/ritsu.webp", 70, exact=True)
    for name in ("kuroto", "renji", "virath", "kat", "carter"):
        cast = Image.open(SOURCE / f"vn-{name}.png").convert("RGBA").resize((768, 1152), Image.Resampling.LANCZOS)
        made[f"vn-{name}"] = webp(cast, PUBLIC / "portraits/cinematic/compact" / f"{name}.webp", 70, exact=True)
    avatar = Image.open(SOURCE / "ritsu-avatar.png").convert("RGB").resize((256, 256), Image.Resampling.LANCZOS)
    made["ritsu-avatar"] = PUBLIC / "npc-portraits/ritsu.avif"
    avatar.save(made["ritsu-avatar"], "AVIF", quality=62)
    made["ritsu-combat"] = webp(trimmed(SOURCE / "ritsu-combat.png", 148), PUBLIC / "combat-actors/named/ritsu-idle.webp", 86,
                                exact=True)
    for clan in ("caldera", "iron", "census"):
        room = Image.open(SOURCE / f"floor-{clan}-room.png").convert("RGB")
        # The room paintings are 3:2; the stronghold room shell is 7:5 (1120 x 800). Trim the sides evenly.
        cut = round((room.width - room.height * 7 / 5) / 2)
        room = room.crop((cut, 0, room.width - cut, room.height)).resize((1120, 800), Image.Resampling.LANCZOS)
        if clan == "census":
            # Pale temple stone glares beside the two dark hideouts; bring it down to their value range.
            room = ImageEnhance.Brightness(room).enhance(.78)
        made[f"floor-{clan}-room"] = webp(room, PUBLIC / "underground" / f"compact-{clan}-room-v1.webp", 80)
        corridor = Image.open(SOURCE / f"floor-{clan}-corridor.png").convert("RGB").resize((320, 320), Image.Resampling.LANCZOS)
        if clan == "census":
            corridor = ImageEnhance.Brightness(corridor).enhance(.78)
        made[f"floor-{clan}-corridor"] = webp(corridor, PUBLIC / "underground" / f"compact-{clan}-corridor-v1.webp", 80)
    log = {}
    for line in (SOURCE / "log.jsonl").read_text(encoding="utf-8").splitlines():
        entry = json.loads(line)
        log[Path(entry["file"]).stem] = entry
    records = []
    for source, target in made.items():
        entry = log.get(source, {})
        records.append(dict(source=f"{source}.png", sourceSha256=hashlib.sha256((SOURCE / f"{source}.png").read_bytes()).hexdigest(),
                            output=target.relative_to(HERE.parents[2]).as_posix(), bytes=target.stat().st_size,
                            model=entry.get("model"), requestId=entry.get("requestId"), prompt=entry.get("prompt")))
    (HERE / "provenance.json").write_text(json.dumps(records, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
    total = sum(r["bytes"] for r in records)
    for r in records:
        print(f"{r['bytes']:>8}  {r['output']}")
    print(f"{total:>8}  total")


if __name__ == "__main__":
    main()
