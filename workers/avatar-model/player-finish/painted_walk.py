"""The painted walk: one stride phase drives the arm swing, the elbow, the glove and the shoulder roll.

The owner approved this walk on Ashbound Cinder on 2026-12-06 (the First Pact walkaround built with
Codex). The template's walking arm swung from a fixed shoulder with a stiff elbow. Here:

* The upper arm pitches from the shoulder in time with the opposite leg. The elbow bends forward
  and trails the shoulder a little, and the glove follows the cuff more slowly than the sleeve.
  One 3D joint chain places the painted arm and sets its depth.
* The shoulders roll as one unit: the leading shoulder dips forward and in, the trailing one opens
  and rises. The torso follows the same roll.
* The near sleeve is drawn over the coat and the far arm behind it, in every side and oblique view.
* A few corrections belong to one painting (the sleeve socket in the coat opening, a cloth lining
  under the east armhole, a rounded sleeve cap). They are stored against that painting's sheet hash
  (ART) and do nothing for any other model.

The arms and shoulders change only. The legs, idle, run and turns render as before. A clip that
starts or stops a walk, or changes between walk and run, blends the walking arm in or out across
the clip (clip_drive), so each clip still meets the steady walk on the exact same frame.

render_fitted_roster.render_view drives this per facing: install, rest, calibrate, then a frame()
around each render. continuous_arm_depth and articulated_torso call the hooks below.
"""
from contextlib import contextmanager
import math
import os
from pathlib import Path

import cv2
import numpy as np
from PIL import Image

import player_finish

TAU = 2 * math.pi
WALK_FRAMES = 64
# The stride-driven arm (degrees): upper-arm pitch and elbow flexion as (mean, swing). The elbow
# trails the shoulder by FLEXION_LAG radians of stride. The upper arm carries out from the body by
# CARRY (mean, change with the swing). The forearm folds forward and HINGE_PLANE toward the midline.
# Kept small on purpose (owner review 2026-12-07): Cinder's first values (pitch -5±21, elbow 38±24,
# carry 13, hinge 23) bent the forward forearm level with the ground, which read as a reach in the
# side views, as wings in the oblique views (the game's projection turns a forward swing sideways
# there), and folded the near fist onto the belly in the southeast and southwest views.
# The elbow's swing and its lag behind the shoulder are what keep the smaller swing from reading as
# wooden in the front and back views, where the upper arm's swing points at the camera.
UPPER_PITCH = (-2., 14.)
FLEXION = (22., 16.)
FLEXION_LAG = .45
CARRY = (6., -2.)
HINGE_PLANE = 10.
# Share of the swing kept in the back oblique views (northeast, northwest). Seen from behind at an
# angle, the coat hides neither swing, and the projection lays the arm out sideways past the hem.
BACK_OBLIQUE_SWING = .4
# LOCAL ARM TRIAL (2026-12-07, owner's four-way test; remove once a version is chosen). Empty keeps
# the values above. 'measured' uses gait-lab numbers (Hejrati 2016: upper arm +13/-12, elbow always
# bent 23-37, elbow peak after the shoulder's) with a short elbow break at each reversal and the
# forearm capped 50 degrees from vertical. 'screen' adds per-facing rules on screen: in the oblique
# views the hand's sideways travel is cut and its up-down travel kept, the near hand stops at the
# torso's centre line (southeast, southwest) and both hands at their hung lines (northeast, northwest).
# 'rig' takes the upper arm's pitch and the elbow's bend from the same motion that poses the legs.
ARM_TRIAL = os.environ.get('SHINOBIX_ARM_TRIAL', '')
if ARM_TRIAL in ('measured', 'screen'):
    UPPER_PITCH, FLEXION, FLEXION_LAG, BACK_OBLIQUE_SWING = (.5, 12.5), (30., 7.), .25, 1.
elif ARM_TRIAL == 'rig':
    BACK_OBLIQUE_SWING = 1.
ELBOW_BREAK = 8. if ARM_TRIAL in ('measured', 'screen') else 0.
FOREARM_CAP = 50. if ARM_TRIAL in ('measured', 'screen') else None
SCREEN_RULES = ARM_TRIAL == 'screen'
OBLIQUE_ACROSS, OBLIQUE_UPDOWN, CLAMP_MARGIN = .5, 1.3, .06
# Southeast and southwest: the camera turns the near arm's forward swing sideways, onto the belly
# (limb_check's hand-across, every model, about 16 of 64 frames). On the frames that would cross,
# only the sideways part of the swing is cut, until the near hand stays NEAR_SIDE of its shoulder's
# offset from the centre line on its own side; the swing's up-down travel is kept. At .45 the fist
# still reached the fly of a wide coat's shorts (Alle, frost); at .6 it rests at the coat's front edge.
NEAR_SIDE = .6
# The glove follows PALM_FOLLOW of the forearm's turn, PALM_LAG radians behind, and tilts by
# PALM_TILT (mean, swing) degrees.
PALM_FOLLOW = .74
PALM_LAG = .52
PALM_TILT = (3., 3.)
# The walking arm is REACH times the hung arm, so the hand passes beside the upper thigh, and in the
# front and oblique views the arm opens FRONT_OPEN degrees (upper, fore) past a flared coat.
REACH = 1.10
FRONT_OPEN = (4., 3.)
# Gaps kept between the arm and the coat in the front and southeast views: (joint, half-width index,
# rows below in arm lengths, gap kept in arm lengths).
FRONT_CLEAR = ((1, 0, .07, .012), (2, 1, .21, .052))
CALIBRATION = range(0, WALK_FRAMES, 8)
# Shoulder roll: lead (radians of stride), the share of the pose's own shoulder motion kept, and
# the shift in rig units for (across, forward, down) as (mean, roll).
ROLL_LEAD = .10
SHOULDER_FOLLOW = .29
SHOULDER_ACROSS = (4., -3.6)
SHOULDER_FORWARD = (0., -4.5)
SHOULDER_DOWN = (-5.6, -4.8)
BODY_PROJECTION = .42

# Corrections stored against one painted sheet (fitted master sheetSha256). Coordinates are in the
# fitted part's unscaled texture pixels (the fit's own output, before body or arm width corrections).
ART = {
    # Ashbound Cinder (Cinderhold roster): the sleeve sits in the painted coat opening.
    '91657cdff48ebad77c4606b075027082cd72bffd3e113205c36d4091f60a60dd': dict(
        sockets={1: (38, 208), 2: (81, 204), 3: (151, 209), 5: (93, 209), 6: (111, 207), 7: (190, 214)},
        rearSockets=((20, 209), (205, 208)),
        # A cloth lining under the east armhole, sampled from the upper sleeve, where the arm
        # rolls past the coat's front lip. The leather rim stays part of the coat.
        lining={2: dict(center=(81, 204), radius=(27, 32), sample=(39, 32), spread=(22, 16), shade=.88)},
        # The rounded east sleeve cap is seated under the collar.
        cap={2: dict(widen=.12, drop=.22)},
    ),
}

_ACTIVE = None


def near_index(view):
    """The arm nearest the camera in a side or oblique view (arm order follows the cast's sides)."""
    near = 'r' if view in (1, 2, 3) else 'l' if view in (5, 6, 7) else None
    if near is None:
        return None
    sides = ['r', 'l'] if view in (0, 1, 2, 7) else ['l', 'r']
    return sides.index(near)


# The views whose near arm is seated in the armhole the torso painting shows: the sides and the back
# obliques. Left on its fitted shoulder there, the arm swings beside an empty painted opening and
# reads as out of its socket. (In the front obliques the opening is on the silhouette edge, where the
# fitted shoulder already sits, and the lapels are the darkest shapes in the band.)
ARMHOLE_VIEWS = (2, 3, 5, 6)
_ARMHOLE_HALF = {2: 'left', 3: 'right', 5: 'left', 6: 'right'}


def find_armhole(rgba, view):
    """The near arm's painted opening on a torso part, in its texture pixels, or None.

    An opening is a compact region much darker than the cloth within a shoulder's reach of it (a
    blue-grey hole in a white coat or a black one in dark leather), in the shoulder band, on the near
    arm's half of the torso. The point is its centre across and a little above its middle, where the
    sleeve cap seats."""
    found = armhole(rgba, view)
    return None if found is None else found[0]


def armhole(rgba, view):
    """find_armhole's point and the opening's own pixels (a boolean mask), or None."""
    alpha = rgba[:, :, 3] > 128
    if view not in _ARMHOLE_HALF or alpha.sum() < 500:
        return None
    rows = np.flatnonzero(alpha.any(axis=1))
    cols = np.flatnonzero(alpha.any(axis=0))
    top, tall = rows[0], rows[-1] - rows[0]
    band = np.zeros_like(alpha)
    band[int(top + .28 * tall):int(top + .55 * tall)] = True
    solid = cv2.erode(alpha.astype(np.uint8), np.ones((5, 5), np.uint8)).astype(bool)
    if (band & solid).sum() < 200:
        return None
    lum = rgba[:, :, :3].astype(np.float32) @ np.array([.299, .587, .114], np.float32)
    lit = cv2.GaussianBlur(np.where(alpha, lum, 0).astype(np.float32), (0, 0), 1.5)
    reach = max(15, int(.06 * tall)) | 1
    local = cv2.dilate(lit, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (reach, reach)))
    dark = ((lit <= .62 * np.maximum(local, 1.)) & solid & band).astype(np.uint8)
    # A collar or hair shadow touching the opening's rim is kept apart by a shoulder-scaled disc.
    disc = max(3, int(.018 * tall)) | 1
    dark = cv2.morphologyEx(dark, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (disc, disc)))
    count, labels, stats, cents = cv2.connectedComponentsWithStats(dark, 8)
    mid = .5 * (cols[0] + cols[-1])
    best, best_score = None, 0.
    for k in range(1, count):
        x, y, bw, bh, area = (int(v) for v in stats[k])
        if area < .004 * alpha.sum() or bw < 8 or bh < 12:
            continue
        if (_ARMHOLE_HALF[view] == 'left') != (cents[k][0] < mid):
            continue
        # Rounded, upright and filling its box (an opening on the silhouette edge is cut in half by
        # it, so a third filled is enough).
        fill = area / float(bw * bh)
        if fill < .34 or bh < .7 * bw:
            continue
        if area * fill > best_score:
            best = (float(cents[k][0]), float(y + .42 * bh)), labels == k
            best_score = area * fill
    return best


def smooth(u):
    u = min(max(float(u), 0.), 1.)
    return u * u * (3 - 2 * u)


def stride_drive(factor, sample=None):
    """Unit (cos, sin) weights of the walk's fore-aft foot separation: drive(angle) follows the
    stride's fundamental, +1 when the right foot leads."""
    if sample is None:
        import normalized_pilot_motion
        sample = normalized_pilot_motion.sample
    sweep = np.arange(WALK_FRAMES) * TAU / WALK_FRAMES
    separation = []
    for q in sweep:
        pose, _ = sample('walk', q / TAU, factor)
        separation.append(pose['foot_r'][1] - pose['foot_l'][1])
    coeff = np.array([np.dot(separation, np.cos(sweep)), np.dot(separation, np.sin(sweep))])
    return coeff / np.linalg.norm(coeff)


def clip_drive(clips, walk_period, count=WALK_FRAMES):
    """(walk phase, weight) for every key of every movement clip. Weight 1 plays the walking arm,
    0 leaves the clip as it was. A clip into the walk ends on the walk's own phase at weight 1, and a
    clip out of the walk starts on it, so each still meets the steady walk on the same frame."""
    resolved = {}

    def resolve(gait):
        if gait in resolved:
            return resolved[gait]
        clip = clips[gait]
        times = [float(key['time']) for key in clip['keys']]
        span = times[-1] - times[0]
        u = [(t - times[0]) / span if span > 0 else 1. for t in times]
        elapsed = [t - times[0] for t in times]
        if clip.get('source') is not None:
            source, entry = clip['source'], clip['entry']
            if source == 'walk':
                start = (entry / count, 1.)
            elif source in clips:
                start = resolve(source)[entry]
            else:
                start = (0., 0.)
            drive = [(start[0] + e / walk_period, start[1] * (1 - smooth(x))) for e, x in zip(elapsed, u)]
        elif clip.get('entryGait') == 'walk':
            drive = [(clip['entry'] / count + e / walk_period, 1 - smooth(x)) for e, x in zip(elapsed, u)]
        elif clip.get('target') == 'walk':
            exit_phase = clip['exitFrame'] / count
            drive = [(exit_phase - (elapsed[-1] - e) / walk_period, smooth(x)) for e, x in zip(elapsed, u)]
        else:
            drive = [(0., 0.)] * len(times)
        resolved[gait] = drive
        return drive

    def handed_over(gait):
        # A closing fist belongs to the running arm: its hand is drawn for that arm and leaves the
        # canvas on a walking one, so the walking arm hands over as the grip closes. A chained clip's
        # first key is its source frame with the same grip, so it plays the same weight.
        return [(phase, weight * (1 - float(key.get('grip', 0.))))
                for (phase, weight), key in zip(resolve(gait), clips[gait]['keys'])]

    return {gait: handed_over(gait) for gait in clips}


def enabled(template, parts):
    """A fitted humanoid with marked arms and nothing held (a held prop's depth is not checked yet)."""
    if template.get('archetype') == 'stocky-biped' or not player_finish.enabled(template):
        return False
    if parts.get('_heldProp') or parts.get('_bedroll'):
        return False
    return all('_playerArm' in parts['arm' + str(i)] for i in (0, 1))


def _angles(chain):
    delta = np.diff(chain, axis=0)
    lengths = np.linalg.norm(delta, axis=1)
    relaxed = float(np.clip(delta[:, 1].sum() / lengths.sum(), 0, 1)) if lengths.sum() > 0 else 0.
    return np.degrees(np.arctan2(delta[:, 0], delta[:, 1])), lengths, relaxed


def _segments(pitch_deg, flexion_deg, carry_deg, sign):
    """Unit upper-arm and forearm directions in rig space (x out to the left, -y forward, z up)."""
    pitch, flexion, carry = (math.radians(v) for v in (pitch_deg, flexion_deg, carry_deg))
    upper = np.array([math.sin(carry), -math.cos(carry) * math.sin(pitch), -math.cos(carry) * math.cos(pitch)])
    front = np.array([0., -math.cos(pitch), math.sin(pitch)])
    medial = sign * np.cross(upper, front)
    plane = math.radians(HINGE_PLANE)
    toward = math.cos(plane) * front + math.sin(plane) * medial
    return upper, upper * math.cos(flexion) + toward * math.sin(flexion)


def _pose_arm(pose, side):
    """The motion's own upper-arm pitch (+ forward) and elbow bend for one side, in degrees."""
    upper = np.asarray(pose['lowerarm_' + side], float) - pose['upperarm_' + side]
    fore = np.asarray(pose['hand_' + side], float) - pose['lowerarm_' + side]
    upper, fore = upper / np.linalg.norm(upper), fore / np.linalg.norm(fore)
    return (math.degrees(math.atan2(-upper[1], -upper[2])),
            math.degrees(math.acos(float(np.clip(upper @ fore, -1., 1.)))))


def _rebuild(start, angles, lengths):
    steps = np.stack([np.sin(angles), np.cos(angles)], axis=1) * np.asarray(lengths)[:, None]
    return np.vstack((start, start + np.cumsum(steps, axis=0)))


def _turn(a, b, w):
    """Angle a turned toward b by share w, the short way round."""
    return a + w * ((b - a + math.pi) % TAU - math.pi)


class ViewWalk:
    def __init__(self, renderer, name, view, factor, template, art=None, parts_dir=None, drive=None):
        self.renderer, self.name, self.view = renderer, name, view
        self.theta = view * math.pi / 4
        self.sides = ['r', 'l'] if view in (0, 1, 2, 7) else ['l', 'r']
        self.near = near_index(view)
        self.coeff = stride_drive(factor) if drive is None else np.asarray(drive, float)
        self.mode, self.phase, self.weight = None, 0., 0.
        self.rests, self.samples, self.lengths = {}, {}, None
        self.art = ART.get(art or '', {})
        cfg = renderer.base.CONFIG[name]
        self.cfg = cfg
        self.sockets = [list(map(float, point)) for point in cfg['shoulders'][view]]
        self.fitted = self._fitted_sockets(template)
        # The painted armhole the near arm is seated in (texture pixels), also read by limb_check.
        self.opening = None
        if parts_dir is not None and self.near is not None and view in _ARMHOLE_HALF:
            with Image.open(Path(parts_dir) / f'{VIEW_NAMES[view]}-body.png') as image:
                self.opening = find_armhole(np.asarray(image.convert('RGBA')), view)
            if (self.opening is not None and view in ARMHOLE_VIEWS
                    and view not in self.art.get('sockets', {})):
                self.fitted[self.near] = self._to_rig(template, self.opening)
        if parts_dir is not None and view in self.art.get('lining', {}):
            self._line_armhole(template, parts_dir, self.art['lining'][view])

    def drive(self, angle):
        return float(self.coeff @ [math.cos(angle), math.sin(angle)])

    def _to_rig(self, template, point):
        """A pixel of the unscaled fitted torso, in the rig units of this cast's (scaled) torso."""
        source = template['views'][VIEW_NAMES[self.view]]['body']['virtualBox']
        box = self.renderer.cast[self.name][self.view]['body']['box']
        x = source[0] + point[0]
        x = box[0] + (x - source[0]) * (box[2] - box[0]) / (source[2] - source[0])
        return [float(x + self.cfg['center'][self.view]), float(source[1] + point[1])]

    def _fitted_sockets(self, template):
        sockets = [list(point) for point in self.sockets]
        if self.near is not None and self.view in self.art.get('sockets', {}):
            sockets[self.near] = self._to_rig(template, self.art['sockets'][self.view])
        elif self.view == 4 and 'rearSockets' in self.art:
            sockets = [self._to_rig(template, point) for point in self.art['rearSockets']]
        return sockets

    def _line_armhole(self, template, parts_dir, spec):
        label = VIEW_NAMES[self.view]
        with Image.open(parts_dir / f'{label}-body.png') as image:
            raw = np.asarray(image.convert('RGBA'))
        with Image.open(parts_dir / f'{label}-arm0.png') as image:
            cloth = np.asarray(image.convert('RGBA'))
        yy, xx = np.indices(raw.shape[:2], dtype=np.float32)
        rx = (xx - spec['center'][0]) / spec['radius'][0]
        ry = (yy - spec['center'][1]) / spec['radius'][1]
        t = np.clip((1.04 - np.sqrt(rx * rx + ry * ry)) / .25, 0, 1)
        patch = cv2.remap(cloth, spec['sample'][0] + rx * spec['spread'][0],
                          spec['sample'][1] + ry * spec['spread'][1], cv2.INTER_LINEAR)
        t = t * t * (3 - 2 * t) * patch[:, :, 3] / 255.
        body = self.renderer.cast[self.name][self.view]['body']
        size = body['texture'].size
        # The torso may have been widened by its painted proportions: carry the lining with it.
        mask = cv2.resize(t.astype(np.float32), size, interpolation=cv2.INTER_LINEAR)[:, :, None]
        colour = cv2.resize(patch[:, :, :3].astype(np.float32), size, interpolation=cv2.INTER_LINEAR)
        base = np.array(body['texture'].convert('RGBA'))
        base[:, :, :3] = np.rint((1 - mask) * base[:, :, :3] + mask * spec['shade'] * colour).astype('uint8')
        body['texture'] = Image.fromarray(base, 'RGBA')

    # -- per-frame state ------------------------------------------------------------------------
    def _set_sockets(self, weight):
        for j, (old, new) in enumerate(zip(self.sockets, self.fitted)):
            self.cfg['shoulders'][self.view][j] = [a + weight * (b - a) for a, b in zip(old, new)]

    # -- arm hooks ------------------------------------------------------------------------------
    def _calibrated(self, part, index, raw):
        """The reference walk's calibration chain: the fitted arm re-hung, REACH longer, opened in
        the front views and kept clear of the coat in the front and southeast views."""
        chain = player_finish.fitted_chain(part, raw)
        angles, lengths, relaxed = _angles(chain)
        old, base = self.rests[index]
        weight = min(1, relaxed / max(base, .5))
        turned = np.radians(angles + weight * (np.array(player_finish._hang_target(self.view, index)) - old))
        frontal = abs(math.cos(self.theta))
        sign = 1 if index else -1
        lengths = lengths * REACH
        turned += np.radians(sign * frontal * np.array(FRONT_OPEN)) * weight
        chain = _rebuild(chain[0], turned, lengths)
        if self.view in (0, 1):
            total = float(lengths.sum())
            for joint, half, span, keep in FRONT_CLEAR:
                gap = player_finish._gap(part, chain[joint], index, part['_armHalfWidth'][half], span * total)
                clear = min(total * .23, max(0., total * keep - gap)) * frontal
                chain[joint:, 0] += sign * clear
        return chain

    def walking_arm(self, part, index, src, start, pose):
        """The stride-driven chain, glove angle and joint positions for one arm."""
        import projection_trial
        side = self.sides[index]
        sign = 1 if side == 'l' else -1
        lead = 1 if side == 'r' else -1
        q = TAU * self.phase
        swing = BACK_OBLIQUE_SWING if self.view in (3, 5) else 1.
        wave = self.drive(q) * lead * swing
        delayed = self.drive(q - FLEXION_LAG) * lead * swing
        pitch_deg = UPPER_PITCH[0] + UPPER_PITCH[1] * wave
        flexion_deg = FLEXION[0] + FLEXION[1] * delayed
        if ARM_TRIAL == 'rig':
            pitch_deg, flexion_deg = _pose_arm(pose, side)
        if ELBOW_BREAK:
            # A short extra bend as the swing turns at either end (wave near +-1).
            flexion_deg += ELBOW_BREAK * smooth((abs(self.drive(q)) - .93) / .07)
        if FOREARM_CAP is not None:
            flexion_deg = min(flexion_deg, max(0., FOREARM_CAP - pitch_deg))
        upper, lower = _segments(pitch_deg, flexion_deg, sign * (CARRY[0] + CARRY[1] * wave), sign)
        moved = np.array([length * projection_trial.project(v, self.theta, BODY_PROJECTION)
                          for length, v in zip(self.lengths, (upper, lower))])
        if SCREEN_RULES and self.view in (1, 3, 5, 7):
            moved = self._screen_rules(moved, start, index, sign, projection_trial)
        elif self.view in (1, 7) and index == self.near:
            moved = self._near_side(moved, start, sign, projection_trial)
        chain = start + np.vstack((np.zeros(2), np.cumsum(moved, axis=0)))
        joints = dict(pose)
        for name, end, v in (('upperarm', 'lowerarm', upper), ('lowerarm', 'hand', lower)):
            a, b = name + '_' + side, end + '_' + side
            joints[b] = joints[a] + np.linalg.norm(np.asarray(pose[b]) - pose[a]) * v
        # The painted palm's own direction, from its opaque distal half.
        forearm = np.asarray(src[2], float) - src[1]
        if '_walkPalmAngle' not in part:
            alpha = np.asarray(part['texture'])[:, :, 3]
            yy, xx = np.where(alpha > 150)
            xy = np.column_stack((xx + .5 + part['box'][0], yy + .5 + part['box'][1])) - np.asarray(src[2])
            along = xy @ (forearm / np.linalg.norm(forearm))
            tip = xy[along > max(1., .60 * np.max(along))].mean(axis=0)
            part['_walkPalmAngle'] = math.atan2(tip[1], tip[0])
        sleeve = math.atan2(moved[1, 0], moved[1, 1])
        trailing = lead * self.drive(q - PALM_LAG)
        desired = PALM_FOLLOW * sleeve - sign * math.radians(PALM_TILT[0] + PALM_TILT[1] * trailing)
        return chain, math.pi / 2 - desired - part['_walkPalmAngle'], joints

    def _near_side(self, moved, start, sign, projection_trial):
        """Southeast and southwest: the near hand kept on its own side of the torso (NEAR_SIDE)."""
        lengths = np.linalg.norm(moved, axis=1)
        neutral = np.array([length * projection_trial.project(v, self.theta, BODY_PROJECTION) for length, v in
                            zip(self.lengths, _segments(UPPER_PITCH[0], FLEXION[0], sign * CARRY[0], sign))])
        points = np.asarray(self.cfg['shoulders'][self.view], float)
        centre = float(points[:, 0].mean())
        out = 1. if start[0] > centre else -1.
        rest_side = out * (float(start[0] + neutral[:, 0].sum()) - centre)
        # Never asked to sit further out than the hung hand does.
        keep = min(NEAR_SIDE * out * (float(start[0]) - centre), rest_side)
        if out * (float(start[0] + moved[:, 0].sum()) - centre) >= keep:
            return moved
        elbow0, hand0 = neutral[0], neutral[0] + neutral[1]
        elbow1, hand1 = moved[0], moved[0] + moved[1]

        def build(k):
            elbow = elbow0 + (elbow1 - elbow0) * (k, 1.)
            hand = hand0 + (hand1 - hand0) * (k, 1.)
            upper = elbow / max(np.linalg.norm(elbow), 1e-9) * lengths[0]
            fore = hand - upper
            return np.array([upper, fore / max(np.linalg.norm(fore), 1e-9) * lengths[1]])

        low, high = 0., 1.
        for _ in range(12):
            middle = (low + high) / 2
            side = out * (float(start[0] + build(middle)[:, 0].sum()) - centre)
            low, high = (middle, high) if side >= keep else (low, middle)
        return build(low)

    def drawn_near_side(self, index, chain, hand_angle):
        """Southeast and southwest, every drawn frame: the near fist held NEAR_SIDE on its own side.

        The run's lead arm points ahead in 3D, and these cameras turn that onto the sternum. The painter copied the
        pose from the guide every time (12-08), so the drawn chain is corrected here, whatever gait drew it. Only
        the sideways travel from the shoulder is cut; the up-down travel and both segment lengths are kept, and
        the glove turns with its forearm."""
        if self.view not in (1, 7) or index != self.near:
            return chain, hand_angle
        chain = np.asarray(chain, float)
        start = chain[0]
        centre = float(np.asarray(self.cfg['shoulders'][self.view], float)[:, 0].mean())
        out = 1. if start[0] > centre else -1.
        keep = NEAR_SIDE * out * (float(start[0]) - centre)
        if keep <= 0 or out * (float(chain[-1, 0]) - centre) >= keep:
            return chain, hand_angle
        lengths = np.linalg.norm(np.diff(chain, axis=0), axis=1)
        elbow1, hand1 = chain[1] - start, chain[2] - start

        def build(k):
            upper = elbow1 * (k, 1.)
            upper = upper / max(np.linalg.norm(upper), 1e-9) * lengths[0]
            fore = hand1 * (k, 1.) - upper
            fore = fore / max(np.linalg.norm(fore), 1e-9) * lengths[1]
            return np.vstack((start, start + upper, start + upper + fore))

        low, high = 0., 1.
        for _ in range(12):
            middle = (low + high) / 2
            side = out * (float(build(middle)[-1, 0]) - centre)
            low, high = (middle, high) if side >= keep else (low, middle)
        kept = build(low)
        old, new = chain[2] - chain[1], kept[2] - kept[1]
        turned = math.atan2(new[1], new[0]) - math.atan2(old[1], old[0])
        return kept, hand_angle + turned

    def _screen_rules(self, moved, start, index, sign, projection_trial):
        """The oblique views' on-screen rules (ARM_TRIAL 'screen'): the elbow's and hand's travel from
        the hung arm keeps OBLIQUE_ACROSS of its sideways part and OBLIQUE_UPDOWN of its up-down part,
        and the swing is then scaled back until the near hand stays short of the torso's centre line
        (southeast, southwest) and both hands inside their hung lines (northeast, northwest)."""
        lengths = np.linalg.norm(moved, axis=1)
        neutral = np.array([length * projection_trial.project(v, self.theta, BODY_PROJECTION) for length, v in
                            zip(self.lengths, _segments(UPPER_PITCH[0], FLEXION[0], sign * CARRY[0], sign))])
        scale = np.array([OBLIQUE_ACROSS, OBLIQUE_UPDOWN])
        elbow0, hand0 = neutral[0], neutral[0] + neutral[1]
        elbow1, hand1 = moved[0], moved[0] + moved[1]

        def build(k):
            elbow = elbow0 + k * scale * (elbow1 - elbow0)
            hand = hand0 + k * scale * (hand1 - hand0)
            upper = elbow / max(np.linalg.norm(elbow), 1e-9) * lengths[0]
            fore = hand - upper
            return np.array([upper, fore / max(np.linalg.norm(fore), 1e-9) * lengths[1]])

        points = np.asarray(self.cfg['shoulders'][self.view], float)
        centre = float(points[:, 0].mean())
        margin = CLAMP_MARGIN * float(lengths.sum())
        rest_x = float(start[0] + hand0[0])

        def fits(segments):
            hand_x = float(start[0] + segments[:, 0].sum())
            if self.view in (1, 7) and index == self.near:
                toward = 1. if centre > start[0] else -1.
                return toward * (hand_x - centre) <= max(-margin, toward * (rest_x - centre))
            if self.view in (3, 5):
                out = 1. if start[0] > centre else -1.
                return out * (hand_x - rest_x) <= margin
            return True

        full = build(1.)
        if fits(full):
            return full
        low, high = 0., 1.
        for _ in range(12):
            middle = (low + high) / 2
            low, high = (middle, high) if fits(build(middle)) else (low, middle)
        return build(low)

    def arm(self, view, part, index, src, raw, dst, hand_angle, pose):
        """continuous_arm_depth's capture_arm: the drawn chain, glove angle and joints for one arm."""
        if view != self.view or player_finish._REST['measuring']:
            return dst, hand_angle, pose
        raw = np.asarray(raw, float)
        if self.mode == 'rest':
            angles, _, relaxed = _angles(raw)
            self.rests[index] = (angles, relaxed)
        elif self.mode == 'calibrate':
            self.samples.setdefault(index, []).append(np.diff(self._calibrated(part, index, raw), axis=0))
        elif self.mode == 'walk' and self.weight > 0:
            start = player_finish.fitted_chain(part, raw)[0]
            chain, angle, joints = self.walking_arm(part, index, src, start, pose)
            w = self.weight
            if w >= 1:
                return (*self.drawn_near_side(index, chain, angle), joints)
            was, old_lengths, _ = _angles(np.asarray(dst, float))
            now, new_lengths, _ = _angles(chain)
            turned = [_turn(math.radians(a), math.radians(b), w) for a, b in zip(was, now)]
            blended = _rebuild(np.asarray(dst, float)[0], turned, old_lengths + w * (new_lengths - old_lengths))
            mixed = {key: (np.asarray(value) + w * (np.asarray(joints[key]) - value)
                           if key in joints and key.startswith(('lowerarm_', 'hand_')) else value)
                     for key, value in pose.items()}
            return (*self.drawn_near_side(index, blended, _turn(hand_angle, angle, w)), mixed)
        else:
            return (*self.drawn_near_side(index, dst, hand_angle), pose)
        return dst, hand_angle, pose

    def depth(self, view, index, art, field, chain, size):
        """The near sleeve over the coat, the far arm behind it; the sleeve cap ahead of its socket."""
        w = self.weight if self.mode == 'walk' else 0.
        if view != self.view or w <= 0:
            return art, field
        base = self.renderer.base
        pivot = np.asarray(base.screen(chain[0]))
        elbow = np.asarray(base.screen(chain[1]))
        cap = self.art.get('cap', {}).get(view)
        if cap and index == self.near:
            yy, xx = np.indices((size[1], size[0]), dtype=np.float32)
            height = max(1., float(np.linalg.norm(elbow - pivot)))
            reach = np.clip((pivot[1] + .58 * height - yy) / (.68 * height), 0, 1)
            reach = reach * reach * (3 - 2 * reach)
            sample_x = pivot[0] + (xx - pivot[0]) / (1 + cap['widen'] * w * reach)
            sample_y = yy + height * cap['drop'] * w * reach
            seated = cv2.remap(np.asarray(art.convert('RGBa')), sample_x.astype('float32'),
                               sample_y.astype('float32'), cv2.INTER_LINEAR)
            art = Image.fromarray(seated, 'RGBa').convert('RGBA')
        axis = elbow - pivot
        yy, xx = np.ogrid[:size[1], :size[0]]
        u = ((xx - pivot[0]) * axis[0] + (yy - pivot[1]) * axis[1]) / max(float(axis @ axis), 1e-9)
        blend = np.clip((.88 - u) / .4, 0, 1)
        blend = blend * blend * (3 - 2 * blend)
        walked = field + .25 * (.12 + .88 * max(0, math.cos(self.theta)) ** 2) * blend
        if self.near is not None:
            walked = np.full_like(walked, 4. if index == self.near else -4.)
        elif view == 4:
            walked = walked + .30 * blend
        return art, field + w * (walked - field)

    def shoulders(self, spine, cfg, view, targets):
        """articulated_torso.make_torso: the rolled shoulder girdle the torso and sockets follow."""
        if view != self.view or self.mode != 'walk' or self.weight <= 0:
            return targets
        import projection_trial
        points = np.asarray(cfg['shoulders'][view], float)
        trunk = np.asarray([spine(point) for point in points])
        residual = np.asarray(targets, float) - trunk
        roll = self.drive(TAU * self.phase + ROLL_LEAD)
        settled = []
        for j in range(len(points)):
            anatomical = (-1 if j == 0 else 1) * (1 if view in (0, 1, 2, 7) else -1)
            leads = -anatomical * roll
            shift = projection_trial.project(
                [anatomical * (SHOULDER_ACROSS[0] + SHOULDER_ACROSS[1] * leads),
                 SHOULDER_FORWARD[0] + SHOULDER_FORWARD[1] * leads,
                 SHOULDER_DOWN[0] + SHOULDER_DOWN[1] * leads], self.theta, BODY_PROJECTION)
            settled.append(trunk[j] + SHOULDER_FOLLOW * residual[j] + shift)
        w = self.weight
        return [np.asarray(t, float) + w * (s - np.asarray(t, float)) for t, s in zip(targets, settled)]

    # -- passes ---------------------------------------------------------------------------------
    @contextmanager
    def using(self, mode, phase=0., weight=0.):
        previous = (self.mode, self.phase, self.weight)
        self.mode, self.phase, self.weight = mode, float(phase), float(weight)
        self._set_sockets(self.weight if mode == 'walk' else 0.)
        try:
            yield
        finally:
            self.mode, self.phase, self.weight = previous
            self._set_sockets(self.weight if self.mode == 'walk' else 0.)

    def calibrate(self, render, sample, factor):
        """Measure the walking arm's segment lengths over eight stride phases (both arms share them)."""
        for j in CALIBRATION:
            phase = j / WALK_FRAMES
            pose, _ = sample('walk', phase, factor)
            with self.using('calibrate', phase):
                render(pose, phase)
        if set(self.samples) != {0, 1}:
            raise ValueError('Painted walk calibration did not reach both arms')
        self.lengths = np.mean([np.linalg.norm(np.mean(chains, axis=0), axis=1)
                                for chains in self.samples.values()], axis=0)


VIEW_NAMES = ('s', 'se', 'e', 'ne', 'n', 'nw', 'w', 'sw')


def install(renderer, name, view, factor, template, parts_dir=None):
    """Start the painted walk for one facing of a cast, or None for a model it does not suit."""
    global _ACTIVE
    _ACTIVE = None
    parts = renderer.cast[name][view]
    if not enabled(template, parts):
        return None
    _ACTIVE = ViewWalk(renderer, name, view, factor, template, os.environ.get('SHINOBIX_PAINTED_ART'), parts_dir)
    return _ACTIVE


def uninstall():
    global _ACTIVE
    _ACTIVE = None


@contextmanager
def frame(walk, mode, phase=0., weight=0.):
    """Render under one pass of the painted walk (a no-op without one)."""
    if walk is None:
        yield
        return
    with walk.using(mode, phase, weight):
        yield


def arm(view, part, index, src, raw, dst, hand_angle, pose):
    if _ACTIVE is None:
        return dst, hand_angle, pose
    return _ACTIVE.arm(view, part, index, src, raw, dst, hand_angle, pose)


def depth(view, index, art, field, chain, size):
    if _ACTIVE is None:
        return art, field
    return _ACTIVE.depth(view, index, art, field, chain, size)


def shoulders(spine, cfg, view, targets):
    if _ACTIVE is None:
        return targets
    return _ACTIVE.shoulders(spine, cfg, view, targets)
