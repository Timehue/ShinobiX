"""Bring new player models up to the approved painted NPC look (owner, 2026-11-29/30).

Lessons from the painted NPC roster, made automatic for every new player model:

* Arms hang naturally. The rest pose held the elbows and hands away from the coat, so
  the arms splayed out (fixed by hand on Vesper, the Underground Bandit and Duel Broker
  Kesshi). A hanging arm is drawn closer to the body, the hand furthest; a bent, running
  arm keeps its pump. The shoulder socket never moves sideways, and only the splay beyond
  a visible gap to the painted torso or coat is closed, so no arm is drawn into the body.
  The template's rest pose still kinked the elbow (upper arm out, forearm back in) and held
  the hand at the belt in the side views, so a hanging arm is then re-hung to figure-drawing
  angles (hung_chain): nearly straight, the forearm a little out, a soft bend from the side.
* Arms reach a little further. Every player arm is painted into the template's sleeve
  cutout, which ends with the hand at the waist. The roster's fix was 8.5-9.5% longer
  arms (Akari, Mira Volt, Kite Harrow); a broad lengthening looked "alien". The shoulder
  stays fixed and both segments lengthen by ARM_REACH, which stays within 10%.
* The running arm pumps. The leading forearm folds up toward the chest as it comes forward,
  so the elbow reads as bent even inside a puffy sleeve (lead_fold).
* The painting reads crisply. The starters were repainted with their light and shade
  re-blocked and a dark/light band along each painted edge, kept to the original
  pigment family. The same generic pass runs on each fitted part here, without the
  starter-specific hand strokes.

A stocky (chibi) build keeps its own short arms and is left as it was. Models published
before this change keep their art: nothing here touches a delivered package.
"""
import math
import sys

import cv2
import numpy as np
from PIL import Image

REVISION = 1
# Delivered resolution (owner, 2026-11-30: "yes we are doing the 1.5x"). New player models are
# drawn on a 1620-pixel map like the painted NPCs, with a 1080 tier for low-memory phones added
# at delivery. Speeds, travel and origins are in delivered map pixels, so they scale with it.
MAP_WIDTH = 1620
MAP_SCALE = MAP_WIDTH / 1080
ARM_REACH = 1.08
# Share of the arm's length each joint moves toward the body when it hangs straight down,
# seen from the front (shoulder, elbow, hand). Taken from the bandit/Kesshi refit.
HANG_INWARD = (.018, .077, .15)
# A little lower as it relaxes, so the hand settles beside the thigh (the refit's values; the
# shoulder settles by under 1% of the arm and never moves sideways).
HANG_DROP = (.006, .015, .021)


def enabled(template):
    return template.get('archetype') != 'stocky-biped'


# The gap kept between a hanging arm and the painted torso or coat, in arm lengths, at the
# elbow and at the hand. An arm pressed against the body merges into it at sprite size
# (owner on the Kairo pilot: "the arms still look too close like they are inside his torso").
KEEP_GAP = (.03, .045)
# How far the painted hand hangs below the wrist joint, in arm lengths.
HAND_SPAN = .25


def _edges(part):
    """Each painted row's outer edges (left, right), in rig units, keyed by rig y."""
    left, top, right, bottom = part['box']
    alpha = np.asarray(part['texture'])[:, :, 3] > 96
    height, width = alpha.shape
    sx, sy = (right - left) / width, (bottom - top) / height
    rows = alpha.any(axis=1)
    first = np.argmax(alpha, axis=1)
    last = width - 1 - np.argmax(alpha[:, ::-1], axis=1)
    y = top + (np.arange(height) + .5) * sy
    return dict(y=y, rows=rows, left=left + first * sx, right=left + (last + 1) * sx)


def _half_width(arm, y):
    edges = arm['_edgesAtRest']
    if not edges['rows'].any():
        return 0.
    i = int(np.clip(np.searchsorted(edges['y'], y), 0, len(edges['y']) - 1))
    near = np.flatnonzero(edges['rows'])
    i = near[np.argmin(np.abs(near - i))]
    return float(edges['right'][i] - edges['left'][i]) / 2


def fit_arms(renderer, name, template):
    """Mark every arm of a fitted cast for fitted_chain. Runs after the arm landmark fit."""
    if not enabled(template):
        return
    for view, parts in enumerate(renderer.cast[name]):
        body = _edges(parts['body'])
        for index in (0, 1):
            arm = parts['arm' + str(index)]
            arm['_playerArm'] = (view, index)
            arm['_bodyEdges'] = body
            joints = np.asarray(arm['joints'], dtype=float)
            arm['_edgesAtRest'] = _edges(arm)
            # Painted sleeve half-width at the elbow and the wrist, in rig units.
            arm['_armHalfWidth'] = (_half_width(arm, joints[1, 1]), _half_width(arm, joints[2, 1]))
    # The re-hang needs each arm's rest angles; measure them before the first real render.
    plain = getattr(renderer, 'render', None)
    if plain is None:
        return
    def render(*args, **kwargs):
        if not _REST['measuring']:
            measure_rest(renderer, name, plain)
        return plain(*args, **kwargs)
    renderer.render = render


def _gap(part, point, index, half_width, below):
    """Clear space between the drawn arm's inner edge and the painted body, over the rows from
    point down to point + below (the hand hangs past the wrist, beside a flaring coat)."""
    body = part['_bodyEdges']
    y = body['y']
    rows = body['rows'] & (y >= point[1]) & (y <= point[1] + below)
    if not rows.any():
        return float('inf')
    # Arm 0 hangs on the body's left (moving +x brings it in); arm 1 on its right.
    if index == 0:
        return float(body['left'][rows].min() - (point[0] + half_width))
    return float((point[0] - half_width) - body['right'][rows].max())


def fitted_chain(part, chain):
    """The drawn shoulder-elbow-wrist chain for one arm of a marked player model.

    The chain is in the renderer's 2D rig plane (y down). Unmarked parts pass through
    unchanged, so NPC and stocky renders are byte-identical to before."""
    mark = part.get('_playerArm') if isinstance(part, dict) else None
    if mark is None:
        return chain
    view, index = mark
    chain = np.array(chain, dtype=float)
    delta = np.diff(chain, axis=0)
    chain[1:] = chain[0] + np.cumsum(delta * ARM_REACH, axis=0)
    delta = np.diff(chain, axis=0)
    length = float(np.linalg.norm(delta, axis=1).sum())
    if length <= 0:
        return chain
    # 1 when the arm hangs straight down, 0 once it bends up (a running pump).
    relaxed = float(np.clip(delta[:, 1].sum() / length, 0, 1))
    frontal = abs(math.cos(view * math.pi / 4))
    inward = 1 if index == 0 else -1
    shift = frontal * length * np.array(HANG_INWARD) * (.38 + .62 * relaxed)
    # Only close the part of the splay beyond a visible gap: an arm that already hangs
    # beside the coat stays where it is, and none is drawn into the body.
    for joint, keep, half, below in ((1, KEEP_GAP[0], part['_armHalfWidth'][0], .05),
                                     (2, KEEP_GAP[1], part['_armHalfWidth'][1], HAND_SPAN)):
        room = _gap(part, chain[joint], index, half, below * length) - keep * length
        shift[joint] = float(np.clip(room, 0, shift[joint]))
    shift[0] = 0.
    chain[:, 0] += inward * shift
    chain[:, 1] += length * np.array(HANG_DROP) * relaxed
    return chain


# A relaxed arm, from figure-drawing references (owner, 2026-12-06: "the arms still look weird"; the
# template's rest pose splays the upper arm ~30 degrees and kinks the elbow back in, and in the side
# views holds the hand up at the belt). Degrees from straight down, for an arm hanging at rest:
# front/back views: the upper arm 8 out, the forearm 18 out (the elbow's 5-15 degree carrying angle
# opens the gap at the forearm and hand); side views: the upper arm 3 back, the forearm 10 forward
# (a soft bend). Three-quarter views blend both by the view angle. Each pose keeps its own swing:
# the rest pose's error is added to every pose, weighted by how straight down the arm hangs.
HANG_UPPER = (8., 3.)
HANG_FORE = (18., -10.)


def _angles(chain):
    delta = np.diff(chain, axis=0)
    return [math.degrees(math.atan2(d[0], d[1])) for d in delta], np.linalg.norm(delta, axis=1), delta


def _hang_target(view, index):
    across, along = abs(math.cos(view * math.pi / 4)), math.sin(view * math.pi / 4)
    side = 1 if along > 1e-6 else -1 if along < -1e-6 else 0
    out = -1 if index == 0 else 1
    return [across * out * HANG_UPPER[0] - abs(along) * side * HANG_UPPER[1],
            across * out * HANG_FORE[0] - abs(along) * side * HANG_FORE[1]]


_REST = {'measuring': False}


def _camera():
    """The camera tilt in use: the rest angles are measured, and applied, per tilt (some passes
    render under projection_trial.using, which sets these, and some do not)."""
    upper = sys.modules.get('hand_frame_arm_retarget')
    if upper is None:
        return None
    return (float(upper.GROUND_PROJECTION), float(upper.BODY_PROJECTION))


def measure_rest(renderer, name, plain):
    """Record each arm's rest-pose angles in every view (one rest render per view) at the
    current camera tilt, once per tilt."""
    done = renderer.__dict__.setdefault('_restMeasured', set())
    if _camera() in done:
        return
    done.add(_camera())
    _REST['measuring'] = True
    try:
        for view in range(len(renderer.cast[name])):
            try:
                plain(name, view, renderer.rest)
            except Exception:  # a view that cannot draw its rest pose here re-hangs from its own angles
                pass
    finally:
        _REST['measuring'] = False


def hung_chain(part, chain):
    """fitted_chain, then a hanging arm re-hung to the reference angles above."""
    chain = fitted_chain(part, chain)
    mark = part.get('_playerArm') if isinstance(part, dict) else None
    if mark is None:
        return chain
    angles, lengths, delta = _angles(chain)
    if lengths.sum() <= 0:
        return chain
    relaxed = float(np.clip(delta[:, 1].sum() / lengths.sum(), 0, 1))
    rests = part.setdefault('_restHang', {})
    if _REST['measuring']:
        rests[_camera()] = (angles, relaxed)
        return chain
    target = _hang_target(*mark)
    rest, rest_relaxed = rests.get(_camera(), (angles, relaxed))
    weight = min(1., relaxed / max(rest_relaxed, .5))
    new = [chain[0]]
    for now, was, want, length in zip(angles, rest, target, lengths):
        a = math.radians(now + weight * (want - was))
        new.append(new[-1] + length * np.array([math.sin(a), math.cos(a)]))
    return np.array(new)


# The browser refuses a decoded pose page over 32 MiB (browser_motion.ATLAS_BYTES and the client's
# decoder). Every limit that can fail a model keeps five avatars' headroom (owner, 2026-11-20), so a
# page is split once it would decode past a fifth of that. At 1.5x the grouped run stops reached
# 8.2 MiB on Nero and 10.4 MiB on the stocky dinosaur; Elder Mori's pass grouped NPC stops the same way.
PAGE_DECODED_BUDGET = 32 * 1024**2 // 5
PART = '-part'


def page_parts(label, gaits, groups, budget=PAGE_DECODED_BUDGET):
    """Split one page's clips, in order and never through a clip, into parts that each decode within
    `budget`. A page that already fits is returned whole under its own label, so small pages and
    every model rendered before this keep their exact names and layout."""
    frames = [im for gait in gaits for im, _ in groups[gait]]
    width = max(im.width for im in frames)
    height = max(im.height for im in frames)

    def decoded(count):
        cols = 8 if count > 1 else 1
        return cols * width * math.ceil(count / cols) * height * 4

    if decoded(len(frames)) <= budget:
        return [(label, list(gaits))]
    parts, current, count = [], [], 0
    for gait in gaits:
        size = len(groups[gait])
        if current and decoded(count + size) > budget:
            parts.append(current)
            current, count = [], 0
        current.append(gait)
        count += size
    parts.append(current)
    return [(label if i == 0 else f'{label}{PART}{i + 1}', part) for i, part in enumerate(parts)]


# The running pump (owner, 2026-11-06: "a compact opposing pump with a real back swing, elbows close
# and hands near the chest"). The athletic (A) and guard (B) runs carried the leading forearm level at
# the waist, so on a puffy sleeve the arm read as one straight bar reaching forward. The leading
# forearm now folds up toward the chest as it comes forward, by the run value of the NPC arm study
# (npc_arm_anatomy_pilot.motion_pose), easing in from nothing on the back swing. It never rises past
# the approved ninja run's (C) own lead, which is left as it was.
LEAD_FOLD = math.radians(34)
LEAD_FOREARM = math.radians(147)


def lead_fold(u, upper, bend):
    """Extra elbow bend, in radians, for an arm at drive u (-1 back swing, 1 leading).

    upper is the upper arm's forward swing and bend the elbow's flex, both from straight down.
    Continuous in u, so starts, stops, gait changes and turns that sample the run join exactly."""
    lead = ((1 + u) / 2) ** 2
    return max(0., min(LEAD_FOLD * lead, LEAD_FOREARM - upper - bend))


def lead_lateral(lateral, fold):
    """The forearm's inward angle, eased out as it folds, so a raised fist stays on its own side of
    the chest (the owner's pump never crosses the midline)."""
    return lateral * (1 - fold / LEAD_FOLD)


# A knee counts as bent backward past this (sine of the bend, normalized by segment lengths).
BACKWARD_KNEE = -1e-3


def forward_knee_pose(pose):
    """The same pose with any backward-bent knee folded forward (Elder Mori's transition fix).

    Blending two nearly straight legs can pick the rearward solution of the two-link leg. Every
    player model's walk-to-run change had three such frames per side, the worst at 34.5 degrees.
    The hip, foot and both segment lengths are kept; only the knee moves, mirrored across the
    hip-ankle line. Forward-bent and straight knees are left exactly as they were."""
    fixed = None
    for side in ('l', 'r'):
        hip, knee, ankle = (np.asarray(pose[bone + '_' + side], dtype=float) for bone in ('thigh', 'calf', 'foot'))
        thigh, shin = knee - hip, ankle - knee
        scale = np.linalg.norm(thigh) * np.linalg.norm(shin)
        if scale <= 0 or np.cross(thigh, shin)[0] / scale >= BACKWARD_KNEE:
            continue
        axis = ankle - hip
        on_axis = hip + axis * np.dot(knee - hip, axis) / np.dot(axis, axis)
        if fixed is None:
            fixed = dict(pose)
        fixed['calf_' + side] = (2 * on_axis - knee).tolist() if isinstance(pose['calf_' + side], list) else 2 * on_axis - knee
    return pose if fixed is None else fixed


def forward_transition_knees(clips):
    """Fold forward every backward knee in planned start, stop and gait-change keys, in place.

    Applied once to the loaded plans, so a stop that starts inside a gait change begins on the
    same corrected frame the change shows."""
    for clip in clips.values():
        for key in clip['keys']:
            key['pose'] = forward_knee_pose(key['pose'])
    return clips


def crisp_paint(image):
    """The starter repaint's generic re-block and edge bands on one fitted part.

    Works at twice the part's size and returns it at its own size and alpha, so the rig,
    sockets and fit receipt are unchanged. Light and shade are pushed apart within the
    part's own value range, and each painted contour gets a soft dark/light pair."""
    original = image.convert('RGBA')
    w, h = original.size
    alpha_in = np.asarray(original)[:, :, 3]
    if (alpha_in > 204).sum() < 64:
        return original
    pixels = np.asarray(original.resize((2 * w, 2 * h), Image.Resampling.LANCZOS)).astype('float32')
    rgb = pixels[:, :, :3]
    alpha = pixels[:, :, 3] / 255
    light = rgb @ np.float32([.2126, .7152, .0722])
    inside = alpha > .8
    floor, ceiling = np.percentile(light[inside], [5, 95])
    mid = np.clip((light - floor) / max(18., ceiling - floor), 0, 1)
    change = (2 * mid - 1) * np.sin(mid * np.pi) * (.22 * (ceiling - floor))

    def broad(sigma):
        def blur(a):
            return cv2.GaussianBlur(a, (0, 0), sigma)
        return blur(light * alpha) / np.maximum(.015, blur(alpha))

    wash = broad(max(2., w * .040))
    edge = broad(max(1., w * .009))
    ridge = np.clip((edge - wash) / max(5., .085 * (ceiling - floor)), -1, 1)
    dry = .55 + .45 * np.clip(np.abs(light - wash) / 15, 0, 1)
    color = rgb + change[:, :, None] + ((ridge * (6 + 4 * mid) * dry) + .30 * (light - edge))[:, :, None]
    painted = np.dstack((np.clip(np.rint(color), 0, 255), pixels[:, :, 3])).astype(np.uint8)
    result = Image.fromarray(painted, 'RGBA').resize((w, h), Image.Resampling.LANCZOS)
    result.putalpha(original.getchannel('A'))
    return result


def crisp_parts(parts):
    """Repaint every fitted part of one view in place (body, both arms, both legs)."""
    for key in ('body', 'arm0', 'arm1', 'leg0', 'leg1'):
        parts[key]['texture'] = crisp_paint(parts[key]['texture'])
