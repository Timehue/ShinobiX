"""Measured limb checks on every drawn frame: a broken arm or leg is found by numbers, not by eye.

Owner, 2026-12-07: every walk sent for review had "an arm out of socket at some point", and a few
stills looked at by eye did not show it. Each frame the renderer composites is measured here, in
every facing and every clip, and every finding names its clip, frame and limb:

- ``open-armhole``: a torso painted with an armhole (a sleeveless coat) shows the opening, because
  the near sleeve is not seated in it. The arm then reads as out of its socket.
- ``floating-forearm``: a cuff and fist are seen with no upper arm above them, so the forearm
  reads as sticking out of the hip or the coat.
- ``hand-across``: in a front oblique the near fist swings onto the middle of the body.
- ``arm-split``: an arm's own pixels fall apart into pieces (a forearm or hand drawn away from it).
- ``hand-jump``: a hand moves much further between two frames than anywhere else in its clip.
- ``knee-backward``: a knee bends the wrong way (player_finish.forward_knee_pose's measure).
- ``leg-stretch``: a thigh or shin is drawn longer or shorter than at rest.
- ``loose-piece``: a delivered frame has a visible piece apart from the figure (audit_archive).

The near sleeve's edge contrast over the coat (``sleeveEdge``) is recorded for review, not judged.
"""
import io
import json
import zipfile

import cv2
import numpy as np
from PIL import Image

import painted_walk

ALPHA = 32
# The least share of a painted armhole the near sleeve must cover in a frame.
ARMHOLE_COVER = .6
# A piece of an arm apart from the rest, as a share of the arm's pixels.
SPLIT_SHARE = .02
SPLIT_PIXELS = 12
# A forearm seen without its upper arm: the visible stretch ending at the hand starts past the elbow
# (a share of the arm from the shoulder) and is longer than a hand.
FOREARM_START, FOREARM_SHOWN = .5, .3
# ...and it is held this many degrees or more from hanging straight down.
FOREARM_TILT = 50.
# In the front obliques the near hand stays this share of the torso's half width on its own side of
# the centre line (owner, 2026-12: "the near fist crosses onto the belly").
ACROSS_VIEWS = (1, 7)
HAND_ACROSS = .25
# A hand step this many times its clip's median step, and this far in screen pixels.
JUMP_RATIO, JUMP_PIXELS = 3.5, 6.
# A knee bent backward past this (the sine of the bend; player_finish.BACKWARD_KNEE is the fix's line).
BACKWARD_KNEE = -.02
# A leg segment drawn this much longer or shorter than at rest.
LEG_STRETCH = .03
# A delivered piece apart from the figure by more than this many pixels, and at least this big.
LOOSE_GAP, LOOSE_PIXELS = 1, 4


def _parts(mask):
    count, labels, stats, _ = cv2.connectedComponentsWithStats(mask.astype(np.uint8), 8)
    return count, labels, stats[:, cv2.CC_STAT_AREA]


def _lab(rgb):
    return cv2.cvtColor(np.ascontiguousarray(rgb, np.float32) / 255., cv2.COLOR_RGB2LAB)


def _sleeve_edge(arm_rgba, body_rgba, chain):
    """Median colour difference (CIELAB) across the near arm's outline where it lies on the torso,
    for the upper arm and for the forearm and hand, or None where too little outline is on it."""
    arm = arm_rgba[:, :, 3] > ALPHA
    body = body_rgba[:, :, 3] > ALPHA
    kernel = np.ones((3, 3), np.uint8)
    edge = arm & ~cv2.erode(arm.astype(np.uint8), kernel).astype(bool)
    ring = (cv2.dilate(arm.astype(np.uint8), kernel, iterations=2).astype(bool) & ~arm & body).astype(np.float32)
    weight = cv2.blur(ring, (5, 5))
    near_body = edge & (weight > 0)
    if near_body.sum() < 6:
        return None
    body_lab = _lab(body_rgba[:, :, :3])
    mean = cv2.blur(body_lab * ring[:, :, None], (5, 5)) / np.maximum(weight, 1e-6)[:, :, None]
    diff = np.linalg.norm(_lab(arm_rgba[:, :, :3]) - mean, axis=2)
    yy, xx = np.nonzero(near_body)
    points = np.column_stack((xx, yy)).astype(float)
    shoulder, elbow, hand = (np.asarray(p, float) for p in chain[:3])

    def distance(a, b):
        ab = b - a
        t = np.clip(((points - a) @ ab) / max(float(ab @ ab), 1e-9), 0, 1)
        return np.linalg.norm(points - (a + t[:, None] * ab), axis=1)

    upper = distance(shoulder, elbow) <= distance(elbow, hand)
    values = diff[yy, xx]
    result = {}
    for key, pick in (('upper', upper), ('fore', ~upper)):
        result[key] = round(float(np.median(values[pick])), 1) if pick.sum() >= 6 else None
    return result


def _core(mask, point):
    """The rounded body of an opening's mask: thin shading the dark region runs on into is cut off,
    keeping the part around the opening's point (or the biggest part)."""
    size = max(5, int(.25 * np.sqrt(mask.sum()))) | 1
    opened = cv2.morphologyEx(mask.astype(np.uint8), cv2.MORPH_OPEN,
                              cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (size, size)))
    count, labels, areas = _parts(opened)
    if count < 2:
        return mask
    x, y = (int(round(v)) for v in point)
    keep = labels[min(max(y, 0), mask.shape[0] - 1), min(max(x, 0), mask.shape[1] - 1)]
    if keep == 0:
        keep = 1 + int(np.argmax(areas[1:]))
    return labels == keep


def _hand_across(body_rgba, chain):
    """How far the near hand stays on its own shoulder's side of the torso's centre line at the
    hand's height, as a share of the torso's half width there (negative: across the line)."""
    alpha = body_rgba[:, :, 3] > ALPHA
    shoulder, hand = np.asarray(chain[0], float), np.asarray(chain[-1], float)
    filled = np.flatnonzero(alpha.sum(axis=1) >= 4)
    if len(filled) == 0:
        return None
    # Below the torso part (a hand at the hip), its lowest row stands in for the hips.
    row = int(np.clip(round(hand[1]), filled[0], filled[-1]))
    cols = np.flatnonzero(alpha[row])
    if len(cols) < 4:
        return None
    centre, half = .5 * (cols[0] + cols[-1]), max(.5 * (cols[-1] - cols[0]), 1.)
    side = 1. if shoulder[0] >= centre else -1.
    return round(float(side * (hand[0] - centre) / half), 3)


def _visible_run(arm_rgba, field, body_rgba, depths, chain):
    """(start, length) along the arm, from shoulder (0) to hand (1), of the visible stretch that
    ends at the hand: the arm counts as seen where it is drawn over the torso or off it."""
    arm = arm_rgba[:, :, 3] > ALPHA
    if arm.sum() < 20:
        return None
    seen = arm & ((body_rgba[:, :, 3] <= ALPHA) | (np.asarray(field) >= np.asarray(depths)))
    yy, xx = np.nonzero(arm)
    points = np.column_stack((xx, yy)).astype(float)
    joints = [np.asarray(p, float) for p in chain[:3]]
    lengths = [float(np.linalg.norm(b - a)) for a, b in zip(joints, joints[1:])]
    total = max(sum(lengths), 1e-6)
    best_u, best_d = np.zeros(len(points)), np.full(len(points), np.inf)
    done = 0.
    for (a, b), length in zip(zip(joints, joints[1:]), lengths):
        ab = b - a
        t = np.clip(((points - a) @ ab) / max(float(ab @ ab), 1e-9), 0, 1)
        d = np.linalg.norm(points - (a + t[:, None] * ab), axis=1)
        closer = d < best_d
        best_u[closer], best_d[closer] = ((done + t * length) / total)[closer], d[closer]
        done += length
    bins = np.minimum((best_u * 20).astype(int), 19)
    shown = seen[yy, xx]
    drawn = np.bincount(bins, minlength=20)
    visible = np.bincount(bins, weights=shown.astype(float), minlength=20)
    open_bins = (drawn > 0) & (visible >= .5 * np.maximum(drawn, 1))
    if not open_bins[-1]:
        return 0., 0.
    start = 19
    while start > 0 and (open_bins[start - 1] or drawn[start - 1] == 0):
        start -= 1
    return round(start / 20, 2), round((20 - start) / 20, 2)


def frame_findings(view, body, arms, chains, depths):
    """Findings for one composited upper-body frame.

    body is the torso layer and arms {index: (layer, depth field)} the arm layers, all in the
    frame's screen pixels; chains {index: [shoulder, elbow, hand] screen points}; depths the
    torso's depth field."""
    found = {'breaks': [], 'hands': {str(i): [round(float(v), 2) for v in chain[-1]] for i, chain in chains.items()}}
    # Measured inside the figure's own box (the canvas is several times larger).
    body_rgba = np.asarray(body.convert('RGBA'))
    layers = {i: (np.asarray(layer.convert('RGBA')), np.asarray(field)) for i, (layer, field) in arms.items()}
    drawn = body_rgba[:, :, 3] > ALPHA
    for rgba, _ in layers.values():
        drawn = drawn | (rgba[:, :, 3] > ALPHA)
    rows, cols = np.flatnonzero(drawn.any(axis=1)), np.flatnonzero(drawn.any(axis=0))
    if len(rows) == 0:
        return found
    y0, y1 = max(0, rows[0] - 4), rows[-1] + 5
    x0, x1 = max(0, cols[0] - 4), cols[-1] + 5
    body_rgba = body_rgba[y0:y1, x0:x1]
    depths = np.asarray(depths)[y0:y1, x0:x1]
    arms = {i: (rgba[y0:y1, x0:x1], field[y0:y1, x0:x1]) for i, (rgba, field) in layers.items()}
    chains = {i: [(float(p[0]) - x0, float(p[1]) - y0) for p in chain] for i, chain in chains.items()}
    for i, (layer, _) in sorted(arms.items()):
        count, _, areas = _parts(layer[:, :, 3] > ALPHA)
        if count > 2:
            total = int(areas[1:].sum())
            loose = total - int(areas[1:].max())
            if loose >= max(SPLIT_PIXELS, SPLIT_SHARE * total):
                found['breaks'].append({'code': 'arm-split', 'arm': i, 'pixels': loose})
    found['armVisible'] = {}
    for i, (layer, field) in sorted(arms.items()):
        if i in chains:
            run = _visible_run(layer, field, body_rgba, depths, chains[i])
            found['armVisible'][str(i)] = run
            if run is not None and run[0] >= FOREARM_START and run[1] >= FOREARM_SHOWN:
                # A forearm hanging below a coat's painted shoulder reads as the arm; one held out
                # sideways or forward with nothing above it reads as a stick from the hip.
                (ex, ey), (hx, hy) = chains[i][1][:2], chains[i][-1][:2]
                tilt = float(np.degrees(np.arctan2(abs(hx - ex), max(hy - ey, 1e-6))))
                if tilt > FOREARM_TILT:
                    found['breaks'].append({'code': 'floating-forearm', 'arm': i, 'from': run[0],
                                            'tilt': round(tilt, 1)})
    near = painted_walk.near_index(view)
    if near is None or near not in arms:
        return found
    arm_rgba, field = arms[near]
    if near in chains:
        found['sleeveEdge'] = _sleeve_edge(arm_rgba, body_rgba, chains[near])
        if view in ACROSS_VIEWS:
            across = _hand_across(body_rgba, chains[near])
            if across is not None:
                found['handAcross'] = across
                if across < HAND_ACROSS:
                    found['breaks'].append({'code': 'hand-across', 'arm': near, 'offset': across})
    # Only a torso whose painting shows an opening is judged (the one the walk seats the arm in), so a
    # dark fold found at frame scale on a plain dark coat is not mistaken for one.
    walk = painted_walk._ACTIVE
    painted = walk is not None and walk.view == view and getattr(walk, 'opening', None) is not None
    if painted:
        opening = painted_walk.armhole(body_rgba, view)
        if opening is not None:
            hole = _core(opening[1], opening[0])
            covered = (arm_rgba[:, :, 3] > ALPHA) & (field >= depths)
            share = float(covered[hole].mean())
            found['armholeCover'] = round(share, 3)
            if share < ARMHOLE_COVER:
                found['breaks'].append({'code': 'open-armhole', 'arm': near, 'cover': round(share, 3)})
    return found


def leg_findings(pose, rest):
    """Backward knees and stretched leg segments in one pose (rig joints), against the rest pose."""
    breaks = []
    for side in ('l', 'r'):
        hip, knee, ankle = (np.asarray(pose[bone + '_' + side], float) for bone in ('thigh', 'calf', 'foot'))
        thigh, shin = knee - hip, ankle - knee
        scale = np.linalg.norm(thigh) * np.linalg.norm(shin)
        if scale > 0:
            bend = float(np.cross(thigh, shin)[0] / scale)
            if bend < BACKWARD_KNEE:
                breaks.append({'code': 'knee-backward', 'leg': side, 'bend': round(bend, 3)})
        for name, a, b in (('thigh', 'thigh', 'calf'), ('shin', 'calf', 'foot')):
            now = np.linalg.norm(np.asarray(pose[b + '_' + side], float) - pose[a + '_' + side])
            was = np.linalg.norm(np.asarray(rest[b + '_' + side], float) - rest[a + '_' + side])
            if was > 0 and abs(now / was - 1) > LEG_STRETCH:
                breaks.append({'code': 'leg-stretch', 'leg': side, 'segment': name, 'ratio': round(float(now / was), 3)})
    return breaks


def path_findings(frames, cyclic):
    """Hand jumps along one clip: frames is its findings in order (each with 'hands')."""
    breaks = []
    for arm in sorted({key for frame in frames for key in frame.get('hands', {})}):
        points = [frame['hands'].get(arm) for frame in frames]
        pairs = list(zip(range(len(points)), points, points[1:] + (points[:1] if cyclic else [])))
        steps = [(i, float(np.linalg.norm(np.subtract(b, a)))) for i, a, b in pairs if a is not None and b is not None]
        if len(steps) < 4:
            continue
        typical = max(float(np.median([s for _, s in steps])), .5)
        for i, step in steps:
            if step > JUMP_PIXELS and step > JUMP_RATIO * typical:
                breaks.append({'code': 'hand-jump', 'arm': int(arm), 'frame': i, 'pixels': round(step, 1),
                               'typical': round(typical, 1)})
    return breaks


def view_report(view, rows, rest):
    """The judged report for one facing from its saved frame rows (each with 'prefix', 'gait',
    'pose' and the frame's 'limbCheck')."""
    breaks = []
    clips = {}
    for row in rows:
        clips.setdefault(row['gait'], []).append(row)
        check = row.get('limbCheck') or {}
        for found in check.get('breaks', []) + leg_findings(row['pose'], rest):
            breaks.append(dict(found, frame=row['prefix']))
    for gait, clip_rows in clips.items():
        for found in path_findings([row.get('limbCheck') or {} for row in clip_rows], gait in ('walk', 'run')):
            breaks.append(dict(found, frame=clip_rows[found['frame']]['prefix']))
    return {'view': view, 'frames': len(rows), 'breaks': breaks}


def loose_pieces(rgba):
    """Pixels of visible pieces apart from the main figure in one delivered frame."""
    alpha = rgba[:, :, 3] > ALPHA
    count, labels, areas = _parts(alpha)
    if count <= 2:
        return 0
    main = labels == 1 + int(np.argmax(areas[1:]))
    # Grown by one pixel past the allowed gap, so a piece across a crack that narrow still touches it.
    reach = cv2.dilate(main.astype(np.uint8), np.ones((2 * LOOSE_GAP + 3,) * 2, np.uint8)).astype(bool)
    loose = 0
    for k in range(1, count):
        if areas[k] >= LOOSE_PIXELS and not (labels == k)[reach].any():
            loose += int(areas[k])
    return loose


def audit_archive(path):
    """loose-piece findings for every cell of every clip in a style archive (roster-study.json)."""
    breaks = []
    with zipfile.ZipFile(path) as archive:
        study = json.loads(archive.read('roster-study.json'))
        pages = {}
        for bank in study['banks']:
            for gait, clip in bank.items():
                if not isinstance(clip, dict) or 'file' not in clip:
                    continue
                if clip['file'] not in pages:
                    pages[clip['file']] = np.asarray(Image.open(io.BytesIO(archive.read(clip['file']))).convert('RGBA'))
                sheet = pages[clip['file']]
                (w, h), cols = clip['cell'], clip['cols']
                for i in range(clip['count']):
                    c = clip.get('firstCell', 0) + i
                    cell = sheet[(c // cols) * h:(c // cols + 1) * h, (c % cols) * w:(c % cols + 1) * w]
                    loose = loose_pieces(cell)
                    if loose:
                        breaks.append({'code': 'loose-piece', 'facing': clip['file'].rsplit('.', 1)[0].split('-')[0],
                                       'clip': gait, 'frame': i, 'pixels': loose})
    return breaks


def style_summary(model, archive):
    """One style's limb report: per facing, each break code with the frames it was found in, plus the
    delivered frames' loose pieces. model is the render folder (one folder per facing)."""
    from pathlib import Path
    facings = {}
    for folder in sorted(Path(model).iterdir()):
        report = folder / 'limb-check.json'
        if not report.is_file():
            continue
        found = json.loads(report.read_bytes())
        codes = {}
        for item in found['breaks']:
            codes.setdefault(item['code'], []).append(item['frame'])
        facings[folder.name] = dict(frames=found['frames'], breaks=codes)
    loose = audit_archive(archive)
    total = sum(len(frames) for facing in facings.values() for frames in facing['breaks'].values()) + len(loose)
    return dict(breaks=total, facings=facings,
                loosePieces=[f"{item['facing']}/{item['clip']}-{item['frame']:02}" for item in loose])


# The renderer's entry points. A check never stops a job (owner, 2026-11-20: Make Model must never fail
# on an arbitrary limit), so an error inside one is recorded in place of its findings.
def _guarded(check, *args):
    try:
        return check(*args)
    except Exception as error:  # noqa: BLE001 - reported, never raised
        return {'breaks': [], 'error': f'{type(error).__name__}: {error}'}


def measure(view, body, arms, chains, depths):
    return _guarded(frame_findings, view, body, arms, chains, depths)


def report(view, rows, rest):
    return _guarded(view_report, view, rows, rest)


def summary(model, archive):
    return _guarded(style_summary, model, archive)


if __name__ == '__main__':
    import sys
    found = audit_archive(sys.argv[1])
    print(json.dumps({'loosePieces': len(found), 'first': found[:20]}, indent=1))
