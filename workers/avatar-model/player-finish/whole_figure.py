"""Whole painted figures in place of the rig's assembled frame.

The rig draws a frame from separate cutouts (torso, two arms) over rendered legs, and the arms never quite join the
shoulders. A painter redraws a few poses of each facing as whole figures, using the rig's own frames as the pose
guide; here each rig frame is replaced by the painted figure of the nearest pose.

SHINOBIX_WHOLE_FIGURES names a pool folder: <facing>/<pose name>.png, a figure on the rig's full canvas with the feet
on the rig's ground anchor, and <facing>/<pose name>.json, the centred pose it was painted from.
SHINOBIX_WHOLE_GUIDES names a folder to save the rig's own frames into (idle, every eighth walk frame, every fourth
run frame) with their poses: the pose guides for the painter.

A pose that equals a pool pose always gets that figure, whatever clip it is drawn for, so the frames that join two
clips stay identical. A gait takes the nearest figure only when the pool holds figures of that gait.
"""
import json
import os
from pathlib import Path

import numpy as np
from PIL import Image

SAME = 1e-6
WHOLE = {'idle', 'walk', 'run'}
GUIDE_STEPS = dict(idle=1, walk=8, run=4)
_pools = {}
picks = {}


def _pool(label):
    if label not in _pools:
        entries = []
        root = os.environ.get('SHINOBIX_WHOLE_FIGURES')
        folder = Path(root) / label if root else None
        if folder and folder.is_dir():
            for path in sorted(folder.glob('*.json')):
                pose = {k: np.asarray(v, float) for k, v in json.loads(path.read_text()).items() if k != 'root'}
                entries.append((path.stem, pose, path.with_suffix('.png')))
        _pools[label] = entries
    return _pools[label]


def distance(a, b):
    return max(float(np.linalg.norm(np.asarray(a[k], float) - b[k])) for k in b if k in a)


def pick(label, gait, pose):
    """(pose name, file, distance) of the figure for this pose, or None to keep the rig's frame."""
    entries = _pool(label)
    if not entries:
        return None
    name, _, path, far = min(((n, p, f, distance(pose, p)) for n, p, f in entries), key=lambda e: e[3])
    gaits = {n.rsplit('-', 1)[0] for n, _, _ in entries}
    if far <= SAME or gait in gaits or WHOLE <= gaits:
        return name, path, far
    return None


def _standing(label):
    """The facing's painted standing figure, or None. It follows swap's rule for the idle frame (pick: an exact pose
    always takes its figure), so a turn ends on exactly the frame the idle clip shows."""
    return {n: f for n, _, f in _pool(label)}.get('idle-00')


def turn(views, heading, full):
    """A turning frame: the standing figures of the two facings it lies between, dissolved by how far it has turned.

    At a whole facing it is exactly that facing's standing figure, so a turn starts and ends on the idle frame. A facing
    with no painted figures (all its sheets refused) keeps the rig's frame, and a turn towards it dissolves from the
    painted figure into the rig's turning frame. Its neighbour's whole-facing frame still matches that neighbour's idle
    (starter one, 2026-12-09: a refused north-west run left north's turn on the rig, and the render stopped).
    """
    first = int(np.floor(heading)) % 8
    part = float(heading - np.floor(heading))
    a, b = _standing(views[first]), _standing(views[(first + 1) % 8])
    if part < SAME:
        return _placed(a, full.size) if a else full
    if not a and not b:
        return full
    part = part * part * (3 - 2 * part)

    def weighted(path):
        pixels = np.asarray(_placed(path, full.size) if path else full.convert('RGBA'), dtype='float32')
        pixels[..., :3] *= pixels[..., 3:] / 255
        return pixels

    mixed = weighted(a) * (1 - part) + weighted(b) * part
    alpha = mixed[..., 3:]
    mixed[..., :3] = np.divide(mixed[..., :3] * 255, alpha, out=np.zeros_like(mixed[..., :3]), where=alpha > 0)
    return Image.fromarray(np.clip(np.rint(mixed), 0, 255).astype('uint8'), 'RGBA')


def _placed(path, size):
    with Image.open(path) as figure:
        figure = figure.convert('RGBA')
    left = (figure.width - size[0]) // 2
    if left > 0:
        figure = figure.crop((left, 0, left + size[0], figure.height))
    out = Image.new('RGBA', size)
    out.alpha_composite(figure, ((size[0] - figure.width) // 2, 0))
    return out


def save_guide(label, row, full):
    root = os.environ.get('SHINOBIX_WHOLE_GUIDES')
    gait, _, index = row['prefix'].rpartition('-')
    if not root or gait not in GUIDE_STEPS or int(index) % GUIDE_STEPS[gait]:
        return
    folder = Path(root) / label
    folder.mkdir(parents=True, exist_ok=True)
    full.save(folder / (row['prefix'] + '.png'))
    (folder / (row['prefix'] + '.json')).write_text(json.dumps(
        {k: np.asarray(v, float).tolist() for k, v in row['pose'].items()}))


def summary():
    return {gait: dict(frames=len(rows), figures=len({r[1] for r in rows}), farthest=max(r[2] for r in rows))
            for gait, rows in picks.items()}


def swap(label, row, full):
    """The frame to pack for this row: the painted figure of its pose, or the rig's own frame."""
    save_guide(label, row, full)
    chosen = pick(label, row['gait'], row['pose'])
    if not chosen:
        return full
    name, path, far = chosen
    picks.setdefault(row['gait'], []).append((row['prefix'], name, round(far, 4)))
    return _placed(path, full.size)
