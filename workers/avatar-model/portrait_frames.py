"""Register whole painted poses against the approved starter choreography.

A drawing enters the next stage only as a complete strip. No per-limb transformations
or interpolating between views. Artwork in the release is always freshly painted.
"""
from hashlib import sha256
from functools import lru_cache
from math import cos, sin, pi, sqrt
from io import BytesIO
from pathlib import Path
from statistics import median

import numpy as np
from PIL import Image, ImageFilter, ImageOps

import whole_figures
from browser_motion import DIRECTIONS, HOME_SKILLS

GUIDE_HASH = "728a6cd52cc554d7132819a02a1a650dbe5c5dbf756c3a895edd7b826e6a1de0"
STARTER_HASH = "70fb9d02768b4f434b9bd796ab4cf9c4c7d750060be913cc1b591cf8c1a26355"
VIEWS = ("s", "sw", "w", "nw", "n")
SHEETS = ("base", "rest", *(f"{view}-{gait}" for view in VIEWS for gait in ("walk", "run")), *HOME_SKILLS)
# The same cells render on the 12-tile sector and projected floors.
CELL, GROUND = 144, 139
HOME_CELL, HOME_GROUND = 192, 185
IDLES = {"s": ("rest", 0), "w": ("rest", 4), "n": ("rest", 8), "sw": ("base", 0), "nw": ("base", 4)}


def walk_joints(beat):
    """Anatomical left, forward, up. Both sides share the same path half a cycle apart.

    A brisk, long stride with a wide arm swing. The painter follows large
    pose changes and replaces small ones with a repeated standing figure.
    """
    # Sink into each heel strike and rise over the planted leg.
    hip = (47, 48, 51, 50)[beat % 4]
    # Shift over the planted boot at mid-stance. Both feet stay in their
    # own lanes while the spine carries the head and shoulders together.
    sway = -1.6*sin(beat*pi/4)
    joints = {"pelvis": (sway, 0, hip), "chest": (sway, 2, hip + 28),
              "neck": (sway, 2, hip + 36), "head": (sway, 2, hip + 45)}
    for side in (-1, 1):
        i = (beat + (4 if side == 1 else 0)) % 8
        # Roll off the rear toe, then lift and recover while the other
        # boot travels backwards at constant speed against the ground.
        forward = (20, 10, 0, -10, -20, -17, -2, 13)[i]
        ankle = (5, 5, 5, 5, 8, 14, 11, 7)[i]
        pitch = (.28, 0, 0, 0, -.4, -.7, -.31, .1)[i]
        drop = hip - ankle
        distance = sqrt(forward**2 + drop**2)
        bend = sqrt(24**2 - (distance**2 + sway**2)/4) / distance
        joints[side, "hip"] = (side * 6 + sway, 0, hip)
        joints[side, "knee"] = (side * 6 + sway/2, forward / 2 + bend * drop, hip - drop / 2 + bend * forward)
        joints[side, "ankle"] = (side * 6, forward, ankle)
        joints[side, "toe"] = (side * 6, forward + 9*cos(pitch), ankle + 9*sin(pitch))
        # Each arm swings with the opposite leg. A straight arm swung from
        # the shoulder reads as a rigid stick, so the elbow folds as the
        # hand comes forward and opens as it trails back, and the forearm
        # follows the upper arm one beat late.
        swing = -cos(i * pi / 4)
        trail = -cos((i - 1) * pi / 4)
        # The shoulders turn with the arms: each one comes forward and dips
        # with its own hand, so the swing still reads when seen head-on.
        turn = .42 * swing
        shoulder = (sway + side * 13 * cos(turn), 2 + 13 * sin(turn), hip + 29 - 2 * swing)
        angle = .52 * swing - .02
        # Seen head-on, a hand swinging straight back hides behind the hip.
        # Carry the rear hand wide of the hip and cross the forward hand in
        # front of its own thigh, so front and rear views show two different arms.
        wide = 3*max(0, -swing)
        elbow = (sway + side*(16 + wide), shoulder[1] + 16*sin(angle), shoulder[2] - 16*cos(angle))
        inward = 2 + 7*max(0, swing) - wide/4
        reach = sqrt(16**2 - inward**2)
        flex = angle + .38 + .28*trail
        wrist = (elbow[0]-side*inward, elbow[1]+reach*sin(flex), elbow[2]-reach*cos(flex))
        joints[side, "shoulder"], joints[side, "elbow"], joints[side, "hand"] = shoulder, elbow, wrist
    return joints


# On a retry show the same instant of each opposing step side by side.
# Restore chronological order before applying any scale, lift or gait checks.
PAIRED_BEATS = (0, 4, 1, 5, 2, 6, 3, 7)


def run_joints(beat):
    """Eight beats, two airborne exchanges, constant 24-unit thigh and shin."""
    hip = (49, 44, 45, 49)[beat % 4]
    joints = {"pelvis": (0, 0, hip), "chest": (0, 9, hip+26),
              "neck": (0, 11, hip+34), "head": (0, 13, hip+43)}
    for side in (-1, 1):
        i = (beat + (4 if side == 1 else 0)) % 8
        forward = (26, 13, -5, -23, -32, -28, -6, 16)[i]
        ankle = (10, 5, 5, 12, 16, 26, 25, 17)[i]
        drop = hip - ankle
        distance = sqrt(forward**2 + drop**2)
        bend = sqrt(24**2 - (distance / 2)**2) / distance
        joints[side, "hip"] = (side*6, 0, hip)
        joints[side, "knee"] = (side*6, forward/2+bend*drop, hip-drop/2+bend*forward)
        joints[side, "ankle"] = (side*6, forward, ankle)
        pitch = (.12, -.17, -.17, -.52, -1.05, -1.24, -.85, -.32)[i]
        joints[side, "toe"] = (side*6, forward+9*cos(pitch), ankle+9*sin(pitch))

        # Drive the opposite elbow with the knee. The wrist comes inward on
        # the upswing so front and rear cameras can see the change in depth.
        drive = -cos(i*pi/4)
        shoulder = (side*13, 9+3*drive, hip+27)
        angle = -.44 + .98*drive
        elbow = (side*17, shoulder[1]+16*sin(angle), shoulder[2]-16*cos(angle))
        inward = 3 + 7*max(0, drive)
        reach = sqrt(16**2 - inward**2)
        flex = angle + 1.58
        joints[side, "shoulder"] = shoulder
        joints[side, "elbow"] = elbow
        joints[side, "hand"] = (side*(17-inward), elbow[1]+reach*sin(flex), elbow[2]-reach*cos(flex))
    return joints


@lru_cache(maxsize=5)
def run_guide(view):
    return _movement_guide(view, False, running=True)


@lru_cache(maxsize=10)
def walk_guide(view, paired=False):
    return _movement_guide(view, paired, running=False)


def _movement_guide(view, paired, *, running):
    """Render a depth-tested mannequin for the painter only. Never composite it into game art."""
    yaw = VIEWS.index(view) * pi / 4
    pitch = .26 if view in ("n", "s") else .18
    basis = np.array([[cos(yaw), -sin(yaw), 0],
                      [sin(yaw)*sin(pitch), cos(yaw)*sin(pitch), -cos(pitch)],
                      [sin(yaw)*cos(pitch), cos(yaw)*cos(pitch), sin(pitch)]])
    cells = []
    for beat in PAIRED_BEATS if paired else range(8):
        depth = np.full((256, 256), -np.inf)
        pixels = np.zeros((256, 256, 4), dtype=np.uint8)
        joints = run_joints(beat) if running else walk_joints(beat)

        def limb(start, end, radius, color):
            a, b = [basis @ np.asarray(p) * 1.76 + [128, 222, 0] for p in (start, end)]
            r = radius * 1.76
            lo, top = np.floor(np.minimum(a, b)[:2] - r).astype(int)
            hi, bottom = np.ceil(np.maximum(a, b)[:2] + r).astype(int)
            y, x = np.mgrid[top:bottom, lo:hi]
            dx, dy, dz = b - a
            t = np.clip(((x-a[0])*dx + (y-a[1])*dy) / max(1e-6, dx*dx+dy*dy), 0, 1)
            u, v = x-a[0]-dx*t, y-a[1]-dy*t
            z = np.sqrt(np.maximum(0, r*r-u*u-v*v))
            front = a[2] + dz*t + z
            region = depth[top:bottom, lo:hi]
            visible = (z > 0) & (front > region)
            region[visible] = front[visible]
            light = np.clip(.5 + (.55*z-.35*v-.18*u)/r, .25, 1.18)
            pixels[top:bottom, lo:hi][visible] = np.column_stack(
                (light[visible, None] * color, np.full(visible.sum(), 255)))

        neutral = (151, 162, 180)
        limb(joints["pelvis"], joints["chest"], 10, neutral)
        limb(joints[-1, "shoulder"], joints[1, "shoulder"], 5, neutral)
        limb(joints["chest"], joints["head"], 5, neutral)
        limb(joints["neck"], joints["head"], 7, neutral)
        limb(joints["head"], joints["head"], 9, neutral)
        nose = joints["head"][1] + 7
        x = joints["head"][0]
        limb((x, nose, joints["head"][2]-2), (x, nose+3, joints["head"][2]-2), 2, neutral)
        for side in (-1, 1):
            color = (70, 155, 202) if side == 1 else (181, 84, 104)
            for start, end, radius in (("hip", "knee", 6), ("knee", "ankle", 4.4),
                                       ("ankle", "toe", 3.5), ("shoulder", "elbow", 4.7),
                                       ("elbow", "hand", 3.7), ("hand", "hand", 4.3)):
                shade = np.array(color)
                if view in ("s", "n") and end in ("hand", "elbow"):
                    depth_gain = cos(yaw) * joints[side, end][1] / 100
                    radius *= 1 + depth_gain
                    shade = shade * (1 + min(0, 1.6 * depth_gain))
                limb(joints[side, start], joints[side, end], radius, shade)
        cells.append(Image.fromarray(pixels))
    return png(page(cells, 4))


@lru_cache(maxsize=1)
def _starter_pages():
    raw = Path(__file__).with_name("starter-poses-v1.webp").read_bytes()
    if sha256(raw).hexdigest() != STARTER_HASH:
        raise ValueError("starter-pose-release")
    names = [f"{view}-{gait}" for view in VIEWS for gait in ("walk", "run")]
    with Image.open(BytesIO(raw)) as source:
        if source.size != (1024, 512 * len(names)):
            raise ValueError("starter-pose-layout")
        return {name: png(source.crop((0, 512 * i, 1024, 512 * (i + 1))).convert("RGBA"))
                for i, name in enumerate(names)}


def starter_guide(view, gait):
    """The painted starter's own eight frames for one view, as the painter's pose guide.

    The owner approved these walks and runs in the open world. A painted figure is an
    easier guide to follow than the mannequin. Never composite it into game art."""
    return _starter_pages()[f"{view}-{gait}"]


def guides():
    raw = Path(__file__).with_name("portrait-poses-v1.webp").read_bytes()
    if sha256(raw).hexdigest() != GUIDE_HASH:
        raise ValueError("portrait-pose-release")
    with Image.open(BytesIO(raw)) as source:
        pages, y = {}, 0
        for name in SHEETS:
            bottom = y + (3 if name == "rest" else 2) * 128
            pages[name] = source.crop((0, y, 512, bottom)).convert("RGBA")
            y = bottom
        if source.size != (512, y):
            raise ValueError("portrait-pose-layout")
    return pages


def png(image):
    stream = BytesIO()
    image.save(stream, "PNG")
    return stream.getvalue()


def bounds(image):
    box = image.getchannel("A").point(lambda a: 255 if a >= 80 else 0).getbbox()
    if not box:
        raise ValueError("empty-frame")
    return box


def seams(alpha, count):
    # A small amount of grid drift is common. Use transparent gutters and never
    # cut a hand or tail off to make the cell fit.
    span = len(alpha) / count
    result = [0]
    for i in range(1, count):
        a, b = round((i - .14) * span), round((i + .14) * span)
        # The cut belongs to the next cell. Leave a gutter on the previous
        # cell too, or an extended hand can land flush against its edge.
        score = np.maximum(alpha[a-1:b-1], alpha[a:b]) + np.abs(np.arange(a, b) - i * span) / span
        cut = int(score.argmin()) + a
        if max(alpha[cut-1], alpha[cut]) > 1:
            raise ValueError("overlapping-frames")
        result.append(cut)
    return [*result, len(alpha)]


def split_sheet(raw, rows):
    with Image.open(BytesIO(raw)) as page:
        if (page.format != "PNG" or page.mode != "RGBA" or page.width * page.height > 4096**2
                or getattr(page, "is_animated", False) or min(page.size) < 256):
            raise ValueError("invalid-portrait-sheet")
        alpha = page.getchannel("A")
        pixels = np.asarray(alpha)
        mask = pixels >= 80
        if not .05 < mask.mean() < .78 or any(edge.any() for edge in (mask[0], mask[-1], mask[:, 0], mask[:, -1])):
            raise ValueError("background-or-crop")
        # Mist below the silhouette threshold can leave a visible rectangle
        # on dark floors. Ignore the soft edge of the ink and isolated noise.
        near = np.asarray(alpha.point(lambda a: 255 if a >= 80 else 0).filter(ImageFilter.BoxBlur(8)))
        if np.mean((near == 0) & (pixels >= 4)) > .001:
            raise ValueError("background-haze")
        ys = seams(mask.sum(1), rows)
        frames = []
        for top, bottom in zip(ys, ys[1:]):
            xs = seams(mask[top:bottom].sum(0), 4)
            for left, right in zip(xs, xs[1:]):
                frame = whole_figures._without_strays(page.crop((left, top, right, bottom)))
                box = bounds(frame)
                if box[3] - box[1] < .36 * (bottom - top) or box[2] - box[0] < .13 * (right - left):
                    raise ValueError("incomplete-frame")
                if min(box[0], box[1], frame.width - box[2], frame.height - box[3]) < 1:
                    raise ValueError("clipped-frame")
                frames.append(frame.crop(box))
    return frames


def pivot(frame, planted):
    # Feet locate the standing pose. In motion track the waist, not the tail
    # or the outstretched arm, as the planted foot changes on each contact.
    mask = np.asarray(frame.getchannel("A")) >= 128
    part = mask[round(.94 * frame.height):] if planted else mask[round(.40 * frame.height):round(.54 * frame.height)]
    xs = np.nonzero(part)[1]
    if not len(xs):
        raise ValueError("broken-silhouette")
    return (float(xs.min() + xs.max()) + 1) / 2 if planted else float(np.median(xs)) + .5


def stride_centers(group, profile, planted, rear=False):
    centers = [pivot(frame, planted) for frame in group]
    if not (profile or rear):
        return centers
    # A sleeve crossing the belt can move the median of the waist by nearly
    # the entire width of the head. Keep the typical forward lean of this
    # cycle and locate each pose from the much steadier neck and shoulders.
    shoulders = []
    for frame in group:
        mask = np.asarray(frame.getchannel("A")) >= 128
        band = mask[round(.09 * frame.height):round(.28 * frame.height)]
        xs = np.nonzero(band)[1]
        if not len(xs):
            raise ValueError("broken-silhouette")
        shoulders.append(float(np.median(xs)) + .5)
    if rear:
        # A trailing coat can bias the waist even over a full stride.
        return shoulders
    lean = median((x - neck) / frame.height for x, neck, frame in zip(centers, shoulders, group))
    return [neck + lean * frame.height for neck, frame in zip(shoulders, group)]


def diagonal_head_forward(cells):
    """Detect a sustained forward head offset in the two left-facing diagonal walks."""
    forward = 0
    for cell in cells:
        _, top, _, bottom = bounds(cell)
        mask = np.asarray(cell.getchannel("A"))[top:bottom] >= 128
        h = len(mask)
        head = np.nonzero(mask[round(.04*h):round(.135*h)])[1]
        shoulders = np.nonzero(mask[round(.205*h):round(.27*h)])[1]
        if not len(head) or not len(shoulders):
            continue
        width = int(np.ptp(head)) + 1
        # Ignore narrow crests and wide hair silhouettes. Isolated shoulder
        # rotations during a step belong to the individual pose review.
        if .13*h <= width <= .30*h and np.median(shoulders) - np.median(head) > .25*width:
            forward += 1
    return forward >= 6


def check_walk_balance(cells):
    """A head-on walk may shift weight but must not weave between the two sides."""
    centers, heights = [], []
    for cell in cells:
        _, top, _, bottom = bounds(cell)
        height = bottom - top
        mask = np.asarray(cell.getchannel("A")) >= 128
        band = mask[top + round(.18 * height):top + round(.32 * height)]
        xs = np.nonzero(band)[1]
        if not len(xs):
            raise ValueError("broken-silhouette")
        centers.append(float(np.median(xs)))
        heights.append(height)
    # The last drawing steps into the first. A single sideways snap there
    # can be obvious even when the overall weight shift looks reasonable.
    height = median(heights)
    if (max(centers) - min(centers) > .075 * height
            or any(abs(x - centers[i - 1]) > .045 * height for i, x in enumerate(centers))):
        raise ValueError("walk-weight-shift")


def check_frame(cell):
    left, top, right, bottom = bounds(cell)
    if min(left, top, cell.width - right, cell.height - bottom) < 2:
        raise ValueError("clipped-frame")
    alpha = cell.getchannel("A")
    ring = (np.asarray(alpha) > 96) & (np.asarray(alpha.filter(ImageFilter.MinFilter(3))) < 64)
    r, g, b = np.asarray(cell, dtype=np.int16)[:, :, :3].transpose(2, 0, 1)
    bright = (r > 175) & (g > 132) & (r - b > 75) & (g - b > 42)
    # Gold clothes and buckles are valid. A luminous contour is not.
    if (bright & ring).sum() > max(26, .23 * ring.sum()):
        raise ValueError("yellow-fringe")


def check_distinct(frames):
    if len({sha256(cell.tobytes()).digest() for cell in frames}) != len(frames):
        raise ValueError("duplicate-frame")


def check_stride(cells, *, head_on_walk=False):
    """Compare all eight visible poses, including both sides of the loop seam."""
    if len(cells) != 8:
        raise ValueError("incomplete-stride")
    if head_on_walk:
        check_walk_balance(cells)
    poses = []
    for cell in cells:
        # Vertical lift, a shift on the grid or hidden RGB can give a repeated
        # drawing a different checksum. Compare ink at a common scale instead.
        ink = cell.crop(bounds(cell)).convert("RGBa").resize((40, 56), Image.Resampling.LANCZOS)
        pose = np.asarray(ink, dtype=np.int16)
        for previous in poses:
            coverage = np.maximum(pose[:, :, 3], previous[:, :, 3]).sum()
            # Allow small resampling differences. Weight the four premultiplied
            # channels by visible area so a narrow figure can take small steps.
            if np.abs(pose - previous).sum() <= .01 * 4 * coverage:
                raise ValueError("duplicate-stride-pose")
        poses.append(pose)


def register(name, raw, guide, *, paired=False):
    """One shared scale per beat. Bound extreme outliers before the rest of the model is painted."""
    home = name in HOME_SKILLS
    size, ground = (HOME_CELL, HOME_GROUND) if home else (CELL, GROUND)
    rows = 3 if name == "rest" else 2
    source = split_sheet(raw, rows)
    if paired:
        if name not in ("n-walk", "s-walk", "w-walk"):
            raise ValueError("invalid-paired-stride")
        source = [source[PAIRED_BEATS.index(i)] for i in range(8)]
    target = whole_figures._cells(guide, 4, rows)
    frames = []
    planted = name in ("base", "rest") or home
    profile = name.startswith(("w-", "nw-", "sw-"))
    count = 4 if planted else 8
    for start in range(0, len(source), count):
        group = source[start:start + count]
        centers = stride_centers(group, profile, planted, rear=name.startswith("n-"))
        boxes = [bounds(cell) for cell in target[start:start + len(group)]]
        heights = [(b[3] - b[1]) * size / 128 for b in boxes]
        if name == "vanguard" and start == 4:
            # The last two figures bend and kneel. Fitting them to the
            # standing practice guide would enlarge the head on impact.
            heights = [152, 152, 130, 112]
        scales = [height / frame.height for frame, height in zip(group, heights)]
        shared = median(scales)
        if any(not .65 < ratio / shared < 1.48 for ratio in scales):
            raise ValueError("pose-scale-drift")
        for i, (frame, box, ratio) in enumerate(zip(group, boxes, scales)):
            lift = 0 if home else max(0, round((128 - box[3]) * CELL / 128) - (CELL - GROUND))
            if name.endswith("-run"):
                # Compression and passing stay planted. The guide has an
                # airborne push-off and reach on either side of those beats.
                lift = (6, 0, 0, 5)[i % 4]
            elif name.endswith("-walk"):
                lift = 0
            # Small changes in drawn height preserve breathing. Accommodate a long
            # cloak, ears and swinging props without cutting the silhouette.
            tolerance = .08 if home else .012 if profile or name in ("n-walk", "n-run", "s-walk") else .026
            scale = min(max(shared, ratio * (1 - tolerance)), ratio * (1 + tolerance),
                        (size - 8) / frame.width, (ground - lift - 4) / frame.height)
            shape = (round(frame.width * scale), round(frame.height * scale))
            if shape[1] < heights[i] * .62:
                raise ValueError("pose-too-wide")
            center = centers[i]
            desired = size * .53 if home else size / 2
            x = max(4, min(size - shape[0] - 4, round(desired - center * scale)))
            cell = Image.new("RGBA", (size, size))
            cell.alpha_composite(frame.convert("RGBa").resize(shape, Image.Resampling.LANCZOS).convert("RGBA"),
                                 (x, ground - lift - shape[1]))
            check_frame(cell)
            frames.append(cell)
    if planted:
        check_distinct(frames)
    else:
        check_stride(frames, head_on_walk=name in ("n-walk", "s-walk"))
    return frames


def facing(frames, direction):
    """Four idle frames and two eight-frame cycles. Reflect the three opposing views at half stride."""
    mirror = "e" in direction
    source = direction.replace("e", "w")
    idle, offset = IDLES[source]
    result = frames[idle][offset:offset + 4]
    for gait in ("walk", "run"):
        moving = frames[source + "-" + gait]
        result += moving[4:] + moving[:4] if mirror else moving
    if len(result) != 20 or direction not in DIRECTIONS:
        raise ValueError("incomplete-portrait-view")
    return [ImageOps.mirror(frame) for frame in result] if mirror else result


def page(cells, cols):
    size = cells[0].width
    if len(cells) % cols or any(frame.size != (size, size) for frame in cells):
        raise ValueError("invalid-portrait-layout")
    result = Image.new("RGBA", (cols * size, len(cells) // cols * size))
    for i, frame in enumerate(cells):
        result.alpha_composite(frame, ((i % cols) * size, (i // cols) * size))
    return result


def travel(frames):
    # Row 1: four resting poses per view. Row 2: four foot phases per view.
    # Rows 3 and 4: the entire eight-pose sprint for each view.
    return frames["base"] + frames["sw-walk"][::2] + frames["nw-walk"][::2] + frames["sw-run"] + frames["nw-run"]
