"""Use the skeleton for pose guidance and collar registration, never as visible art."""
from math import pi, sin
from statistics import median

import numpy as np
from PIL import Image

from portrait_frames import VIEWS, bounds, check_frame, check_stride


def _anchors(cell):
    _, top, _, bottom = bounds(cell)
    height = bottom - top
    mask = np.asarray(cell.getchannel("A")) > 127

    def center(low, high):
        xs = np.nonzero(mask[top + round(height*low):top + round(height*high)])[1]
        if not len(xs):
            raise ValueError("incomplete-rig")
        return float(np.median(xs))

    return top, height, center(.04, .135), center(.205, .26)


def _align(cell, top, height, shift):
    # Move the painted head as a unit. Ease the small offset out through
    # the collar so the shoulders, fingers, hem and boots stay byte-exact.
    if not shift:
        return cell.copy()
    neck = top + round(.145 * height)
    collar = top + round(.205 * height)
    band = cell.crop((0, 0, cell.width, collar))
    left, _, right, _ = bounds(band)
    if left + shift < 2 or right + shift > cell.width - 2:
        raise ValueError("clipped-frame")
    result = cell.copy()
    result.paste((0, 0, 0, 0), (0, 0, cell.width, neck))
    result.paste(band.crop((0, 0, cell.width, neck)), (shift, 0))
    region = band.crop((0, neck, cell.width, collar))
    slope = shift / region.height
    blend = region.convert("RGBa").transform(
        region.size, Image.Transform.AFFINE, (1, slope, -shift, 0, 1, 0),
        resample=Image.Resampling.BICUBIC)
    result.paste(blend.convert("RGBA"), (0, neck))
    return result


def check_rear_contacts(cells):
    """Reject a repeated trailing boot in a straight rear walk.

    Look only at narrow, well-separated soles. Wide hems, double support
    and centered contacts give no reliable evidence about which foot trails.
    """
    contacts = []
    for cell in cells:
        top, height, _, shoulder = _anchors(cell)
        bottom = top + height
        band = np.asarray(cell.getchannel("A"))[bottom-round(height*.035):bottom]
        xs = np.nonzero(band > 127)[1]
        if len(xs) < 6 or np.ptp(xs) > .13 * height:
            continue
        offset = (float(np.median(xs)) - shoulder) / height
        if .01 <= abs(offset) <= .15:
            contacts.append(offset)
    if len(contacts) < 6:
        return
    # An asymmetric mantle can shift the shoulder median by a boot width.
    # Separate the two sole tracks at their largest clear gap instead.
    contacts.sort()
    gaps = np.diff(contacts)
    split = int(np.argmax(gaps)) + 1
    if max(gaps) >= .05:
        dominant = max(split, len(contacts) - split)
    else:
        dominant = max(sum(side * x >= .04 for x in contacts) for side in (-1, 1))
    if dominant >= 6:
        raise ValueError("rear-walk-contact")


def _rear_transitions(cells):
    # Premultiply so hidden colour cannot influence the ordering. Pool pairs
    # of pixels to suppress line noise and give the small boot area extra weight.
    samples = []
    for cell in cells:
        band = cell.crop((0, 40, 144, 140)).convert("RGBa")
        sample = np.asarray(band, dtype=np.float32).reshape(50, 2, 72, 2, 4).mean((1, 3))
        sample[36:] *= 2
        samples.append(sample)
    ink = np.stack(samples)
    return np.abs(ink[:, None] - ink).sum(axis=(2, 3, 4))


def _rear_order(cost):
    # Preserve contacts 1 and 5 and the order of the two steps. Only try
    # exchanging neighbouring in-between poses at the same phase on each side.
    original = np.arange(8)
    edges = cost[original, np.roll(original, 1)]
    if edges.max() <= 1.45 * np.median(edges):
        return original
    best, peak = original, edges.max()
    for beat in (1, 2):
        order = original.copy()
        for i in (beat, beat + 4):
            order[i], order[i+1] = order[i+1], order[i]
        steps = cost[order, np.roll(order, 1)]
        if (steps.max() < peak and steps.max() <= .8 * edges.max()
                and steps.sum() <= edges.sum() and steps[0] <= 1.1 * edges[0]
                and steps.min() >= .55 * np.median(steps)):
            best, peak = order, steps.max()
    return best


def rig_walk(view, cells, *, preserve_order=False):
    if view not in VIEWS or len(cells) != 8:
        raise ValueError("incomplete-rig")
    anchors = [_anchors(cell) for cell in cells]
    # Keep natural profile lead. Limit sustained leaning and damp isolated
    # jumps relative to the shoulders without pinning the head to the screen.
    yaw = VIEWS.index(view) * pi / 4
    height = median(a[1] for a in anchors)
    offsets = [a[2] - a[3] for a in anchors]
    limit = height * (.006 + .033 * sin(yaw))
    target = float(np.clip(median(offsets), -limit, .006 * height))
    output = []
    for cell, (top, h, head, shoulder) in zip(cells, anchors):
        shift = round(np.clip(target + shoulder - head, -.036*h, .036*h))
        frame = _align(cell, top, h, shift)
        check_frame(frame)
        output.append(frame)
    if view == "n":
        check_rear_contacts(output)
        if not preserve_order:
            output = [output[i] for i in _rear_order(_rear_transitions(output))]
    check_stride(output, head_on_walk=view in ("n", "s"))
    return output
