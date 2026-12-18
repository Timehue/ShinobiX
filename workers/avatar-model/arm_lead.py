"""Which arm leads each step of a painted walk.

A walk is wrong when the same arm leads both steps. The eight-pose review cannot see that: at game size
a pale sleeve on a pale coat is a few pixels. This asks one plain question about an enlarged view of the
two heel contacts instead: pose 1 beside pose 5, then pose 2 beside pose 6, on a dark backdrop.

Scored on 2026-12-17 against by-eye labels of side, front and back walks: this model matched every one,
and the small review model matched 39 of 58 votes. The diagonals are not in VIEWS. Seen at 45 degrees
the forward hand lands on the same side of the picture in both steps of a correct walk, so "which side
is the forward hand on" cannot tell a right walk from a wrong one there. They need a question about
the near arm crossing the body, scored before it is trusted.
"""
import base64
import json
from io import BytesIO
from urllib.error import HTTPError
from urllib.request import Request, urlopen

from PIL import Image, ImageDraw

MODEL = "gpt-5.5-2026-04-23"
VIEWS = ("w", "s", "n")
BACKDROP = (38, 42, 54, 255)
SIDE = 448
ORDER = (0, 4, 1, 5)

_SIDE = (
    "The picture shows four drawings, labelled A to D, of one character walking toward the left of the "
    "picture. For each drawing decide which arm has its hand further ahead in the direction of travel. "
    "The NEAR arm is the one on the side of the body facing us: its whole sleeve is drawn on top of the coat. "
    "The FAR arm is on the other side of the body: part of it is hidden behind the chest or coat. "
    "Answer near if the near arm's hand is ahead, far if the far arm's hand is ahead, level if both hands hang "
    "at about the same place, and unclear if you cannot tell the arms apart. Judge each drawing on its own "
    "pixels. Do not assume the drawings alternate.")
_FACING = (
    "The picture shows four drawings, labelled A to D, of one character walking {heading}. For each drawing "
    "decide which hand is {cue}. Answer left for the hand on the left of the picture, right for the hand on the "
    "right of the picture, level if both hands are held alike, and unclear if you cannot tell. Judge each "
    "drawing on its own pixels. Do not assume the drawings alternate.")
_SCREEN = ("left", "right", "level", "unclear")
QUESTIONS = {
    "w": (_SIDE, ("near", "far", "level", "unclear")),
    "sw": (_FACING.format(heading="toward the lower left of the picture, seen from the front at an angle",
                          cue="swung forward, ahead of the body in the direction of travel"), _SCREEN),
    "s": (_FACING.format(heading="straight toward us", cue="swung forward, toward us: held in front of the body "
                         "or thigh, usually lower and larger"), _SCREEN),
    "n": (_FACING.format(heading="straight away from us, seen from behind", cue="swung back, toward us: held "
                         "behind the hip, clearly visible, usually lower and larger"), _SCREEN),
}
# What to repaint when the same arm led both steps. No pose numbers: a retry may use another layout.
REPAIRS = {
    "w": "The same arm led both steps. In the first step the near arm swings forward. In the second step the near "
         "arm is back behind the hip and the FAR arm reaches forward from behind the chest.",
    "sw": "The same arm led both steps. One step leads with the screen-left hand ahead of the body. The other "
          "step leads with the screen-right hand ahead while the screen-left hand trails behind the hip.",
    "s": "The same hand led both steps. One step brings the screen-left hand forward over its thigh. The other "
         "step brings the screen-right hand forward while the screen-left hand drops back beside the hip.",
    "n": "The same hand trailed in both steps. One step shows the screen-left hand back behind the hip. The other "
         "step shows the screen-right hand back while the screen-left arm swings ahead, out of sight.",
}


def pair_view(sheet_png):
    """PNG of four figures left to right: A pose 1, B pose 5, C pose 2, D pose 6."""
    with Image.open(BytesIO(sheet_png)) as source:
        sheet = source.convert("RGBA")
    width, height = sheet.width // 4, sheet.height // 2
    page = Image.new("RGBA", (SIDE * 4, SIDE), BACKDROP)
    draw = ImageDraw.Draw(page)
    for slot, beat in enumerate(ORDER):
        figure = sheet.crop((width*(beat % 4), height*(beat // 4), width*(beat % 4) + width, height*(beat // 4) + height))
        box = figure.getchannel("A").point(lambda v: 255 if v > 24 else 0).getbbox()
        if box is None:
            raise ValueError("arm-lead-empty-pose")
        figure = figure.crop(box)
        scale = min((SIDE - 40) / figure.width, (SIDE - 40) / figure.height)
        figure = figure.resize((max(1, round(figure.width * scale)), max(1, round(figure.height * scale))),
                               Image.Resampling.LANCZOS)
        page.alpha_composite(figure, (SIDE*slot + (SIDE - figure.width)//2, SIDE - 16 - figure.height))
        draw.text((SIDE*slot + 10, 8), "ABCD"[slot], fill=(255, 235, 120, 255))
        if slot:
            draw.line((SIDE*slot, 0, SIDE*slot, SIDE), fill=(90, 96, 112, 255), width=3 if slot == 2 else 1)
    out = BytesIO()
    page.convert("RGB").save(out, format="PNG")
    return out.getvalue()


def body(view, sheet_png, model=MODEL):
    text, choices = QUESTIONS[view]
    answer = {"type": "string", "enum": list(choices)}
    schema = {"type": "object", "additionalProperties": False, "required": list("ABCD"),
              "properties": {key: answer for key in "ABCD"}}
    return {"model": model, "store": False, "instructions": text, "max_output_tokens": 6000,
            "input": [{"role": "user", "content": [{
                "type": "input_image", "detail": "high",
                "image_url": "data:image/png;base64," + base64.b64encode(pair_view(sheet_png)).decode("ascii")}]}],
            "text": {"format": {"type": "json_schema", "name": "arm_lead", "strict": True, "schema": schema}}}


def answer_of(response, view, model=MODEL):
    """The four answers of a completed response from the pinned model, or None."""
    if (not isinstance(response, dict) or response.get("status") != "completed"
            or response.get("model") != model):
        return None
    choices = QUESTIONS[view][1]
    for item in response.get("output") or ():
        for part in (item.get("content") or ()) if isinstance(item, dict) else ():
            if isinstance(part, dict) and part.get("type") == "output_text":
                try:
                    found = json.loads(part["text"])
                except (KeyError, TypeError, ValueError):
                    return None
                if (isinstance(found, dict) and set(found) == set("ABCD")
                        and all(value in choices for value in found.values())):
                    return found
    return None


def verdict(answer):
    """opposite, same or unclear from the two heel contacts, falling back to the poses after them."""
    if answer is None:
        return "unclear"
    for first, second in (("A", "B"), ("C", "D")):
        if all(answer[key] not in ("level", "unclear") for key in (first, second)):
            return "opposite" if answer[first] != answer[second] else "same"
    return "unclear"


def ask(view, sheet_png, api_key, model=MODEL):
    """One HTTPS request with no retries. The verdict for a registered eight-pose walk sheet."""
    if not api_key or view not in VIEWS:
        raise ValueError("arm-lead-unavailable")
    request = Request("https://api.openai.com/v1/responses", method="POST",
                      data=json.dumps(body(view, sheet_png, model)).encode(),
                      headers={"Authorization": "Bearer " + api_key, "Content-Type": "application/json"})
    try:
        response = urlopen(request, timeout=300)
    except HTTPError as error:
        raise ValueError("arm-lead-provider-" + str(error.code)) from error
    with response:
        raw = response.read(256 * 1024 + 1)
    if len(raw) > 256 * 1024:
        raise ValueError("arm-lead-response-size")
    return verdict(answer_of(json.loads(raw), view, model))


def fault(view, sheet_png, lead):
    """None when two reviews see opposite arms. The repair note when two do not. lead(view, png) -> verdict."""
    passed = failed = 0
    for _ in range(3):
        if lead(view, sheet_png) == "opposite":
            passed += 1
        else:
            failed += 1
        if passed == 2:
            return None
        if failed == 2:
            return REPAIRS[view]
    raise AssertionError("missing-arm-lead-verdict")


# --- Every pose -----------------------------------------------------------------------------------
# The two-pose question above cannot see a hand that freezes, vanishes or sits on the wrong side in
# the other six poses, which is what shows on side and diagonal walks. This reads where each hand is
# in all eight poses and compares it with the guide. Scored on 2026-12-17 on seven sheets: two
# readings agreed on every pose of four sheets and it told a steady side walk (one wrong pose) from
# a rough one (four). A pose goes back only when both readings fault it.
POSE_VIEWS = ("w", "sw", "nw")
PLACES = ("ahead", "hip", "behind", "hidden")
_EVERY = (
    " The picture shows the eight drawings of one walk cycle, numbered 1 to 8, four per row. For every drawing "
    "report where each of the two hands is, measured from that arm's own shoulder along the direction of travel. "
    "ahead: the hand is clearly on the travel side of its shoulder. hip: the hand hangs roughly below its "
    "shoulder, beside or over the hip or thigh. behind: the hand is clearly on the side opposite to travel. "
    "hidden: that hand cannot be seen at all. Judge each drawing on its own pixels. Do not assume the arms "
    "alternate, and do not copy an answer from a neighbouring drawing.")
POSE_QUESTIONS = {
    "w": "One character walks toward the left of the picture, seen from the side. The NEAR arm is on the side of "
         "the body facing us: its whole sleeve is drawn on top of the coat. The FAR arm is on the other side of "
         "the body and is partly hidden by the chest or coat. Travel is toward the left." + _EVERY,
    "sw": "One character walks toward the lower left of the picture, seen from the front at an angle. The NEAR arm "
          "hangs from the shoulder on the right of the picture, the one closer to us. The FAR arm hangs from the "
          "shoulder on the left of the picture. Travel is toward the lower left, so a near hand that is ahead "
          "crosses in front of the belt or front thigh, and a far hand that is ahead shows on the left of the body."
          + _EVERY,
    "nw": "One character walks toward the upper left of the picture, seen from behind at an angle. The NEAR arm "
          "hangs from the shoulder on the left of the picture, the one closer to us. The FAR arm hangs from the "
          "shoulder on the right of the picture. Travel is toward the upper left, away from us." + _EVERY,
}
POSE_REPAINT = ("In some poses a hand was on the wrong side of the body or missing. Match the blue near arm and the "
                "red far arm of every cell exactly. Where the guide's hand is ahead of the body paint it ahead, "
                "where it is behind the hip paint it behind, and show the far hand in front of the chest whenever "
                "the guide puts it ahead.")
# Seen from behind at an angle the far arm swings forward out of sight. Asked to show that hand, the
# painter put a fist in front of the chest for a few poses, which flickers in motion.
POSE_REPAINT_REAR = ("In some poses a hand was on the wrong side of the body. Match the blue near arm of every "
                     "cell exactly: ahead of the body where the guide's hand is ahead, low beside the hip as it "
                     "passes, behind the hip where it trails. The far arm shows only at the screen-right edge "
                     "of the back, with its hand low behind the hip in poses 8, 1 and 2. In poses 4, 5 and 6 "
                     "the body hides the far forearm and hand: paint no hand or fist in front of the chest.")


def repaint_note(view):
    return POSE_REPAINT_REAR if view == "nw" else POSE_REPAINT


POSE_UNREAD = "The arms could not be read in every pose. Paint both sleeves and hands clearly apart from the coat."


def cycle_view(sheet_png):
    """PNG of all eight poses, enlarged and numbered, four per row."""
    with Image.open(BytesIO(sheet_png)) as source:
        sheet = source.convert("RGBA")
    width, height = sheet.width // 4, sheet.height // 2
    page = Image.new("RGBA", (SIDE * 4, SIDE * 2), BACKDROP)
    draw = ImageDraw.Draw(page)
    for beat in range(8):
        left, top = SIDE * (beat % 4), SIDE * (beat // 4)
        figure = sheet.crop((width*(beat % 4), height*(beat // 4), width*(beat % 4) + width, height*(beat // 4) + height))
        box = figure.getchannel("A").point(lambda v: 255 if v > 24 else 0).getbbox()
        if box is None:
            raise ValueError("arm-lead-empty-pose")
        figure = figure.crop(box)
        scale = min((SIDE - 40) / figure.width, (SIDE - 40) / figure.height)
        figure = figure.resize((max(1, round(figure.width * scale)), max(1, round(figure.height * scale))),
                               Image.Resampling.LANCZOS)
        page.alpha_composite(figure, (left + (SIDE - figure.width)//2, top + SIDE - 16 - figure.height))
        draw.text((left + 10, top + 8), str(beat + 1), fill=(255, 235, 120, 255))
        draw.rectangle((left, top, left + SIDE - 1, top + SIDE - 1), outline=(90, 96, 112, 255))
    out = BytesIO()
    page.convert("RGB").save(out, format="PNG")
    return out.getvalue()


def pose_body(view, sheet_png, model=MODEL):
    place = {"type": "string", "enum": list(PLACES)}
    pose = {"type": "object", "additionalProperties": False, "required": ["near", "far"],
            "properties": {"near": place, "far": place}}
    names = [f"pose{i}" for i in range(1, 9)]
    schema = {"type": "object", "additionalProperties": False, "required": names,
              "properties": {name: pose for name in names}}
    return {"model": model, "store": False, "instructions": POSE_QUESTIONS[view], "max_output_tokens": 16000,
            "reasoning": {"effort": "low"},
            "input": [{"role": "user", "content": [{
                "type": "input_image", "detail": "high",
                "image_url": "data:image/png;base64," + base64.b64encode(cycle_view(sheet_png)).decode("ascii")}]}],
            "text": {"format": {"type": "json_schema", "name": "arm_poses", "strict": True, "schema": schema}}}


def reading_of(response, model=MODEL):
    """Eight (near, far) places from a completed response of the pinned model, or None."""
    if (not isinstance(response, dict) or response.get("status") != "completed"
            or response.get("model") != model):
        return None
    for item in response.get("output") or ():
        for part in (item.get("content") or ()) if isinstance(item, dict) else ():
            if isinstance(part, dict) and part.get("type") == "output_text":
                try:
                    found = json.loads(part["text"])
                    reading = tuple((found[f"pose{i}"]["near"], found[f"pose{i}"]["far"]) for i in range(1, 9))
                except (KeyError, TypeError, ValueError):
                    return None
                return reading if all(place in PLACES for pose in reading for place in pose) else None
    return None


def guide_reach():
    """How far the guide carries each hand ahead of its shoulder: (near, far) for each of the eight poses."""
    from portrait_frames import walk_joints
    reach = []
    for beat in range(8):
        joints = walk_joints(beat)
        # The anatomical left arm is the near one in the side view and in both diagonals.
        reach.append(tuple(joints[side, "hand"][1] - joints[side, "shoulder"][1] for side in (1, -1)))
    return reach


def misplaced(view, reading, reach=None):
    """One-based poses whose hands contradict the guide. A hand near the hip in the guide may be anywhere."""
    found = set()
    for pose, ((near, far), (n, f)) in enumerate(zip(reading, reach or guide_reach()), 1):
        if abs(n) < 5 and near in ("ahead", "behind"):
            # The near hand passes the hip here on its way forward. Painted already ahead, or still
            # behind, the arm jumps in motion although every pose looks right on its own.
            found.add(pose)
        if view == "nw":
            # From behind at an angle the trailing near hand lies over the hip and the far arm is mostly
            # out of sight. The walk the owner approved on 2026-12-17 reads that way, so only a near hand
            # on the wrong side of the body counts here.
            if abs(n) >= 10 and (near != "ahead" if n > 0 else near == "ahead"):
                found.add(pose)
            continue
        if abs(n) >= 10 and near != ("ahead" if n > 0 else "behind"):
            found.add(pose)
        if abs(f) >= 10:
            # The far hand may hide behind the body when it trails.
            if far == ("behind" if f > 0 else "ahead") or (f > 0 and far in ("hidden", "hip")):
                found.add(pose)
    return found


def ask_poses(view, sheet_png, api_key, model=MODEL):
    """One HTTPS request with no retries. The reading of a registered eight-pose walk sheet, or None."""
    if not api_key or view not in POSE_VIEWS:
        raise ValueError("arm-lead-unavailable")
    request = Request("https://api.openai.com/v1/responses", method="POST",
                      data=json.dumps(pose_body(view, sheet_png, model)).encode(),
                      headers={"Authorization": "Bearer " + api_key, "Content-Type": "application/json"})
    try:
        response = urlopen(request, timeout=420)
    except HTTPError as error:
        raise ValueError("arm-lead-provider-" + str(error.code)) from error
    with response:
        raw = response.read(256 * 1024 + 1)
    if len(raw) > 256 * 1024:
        raise ValueError("arm-lead-response-size")
    return reading_of(json.loads(raw), model)


def wrong_poses(view, sheet_png, read):
    """Sorted poses to redraw from two readings, or None if two could not be had. read(view, png) -> reading."""
    readings = []
    for _ in range(3):
        reading = read(view, sheet_png)
        if reading is UNAVAILABLE:
            return []
        if reading is not None:
            readings.append(misplaced(view, reading))
        if len(readings) == 2:
            first, second = readings
            return sorted(first & second)
    return None


# A build must not fail because this second reviewer is unreachable. After three more tries a
# provider error lets the walk through on the rest of its review, as before these checks existed.
# An answer that arrives but cannot be read still counts against the sheet.
UNAVAILABLE = object()


def reviewers(api_key, wait=6):
    """(lead, read) for the walk review of one build."""
    import time

    def attempt(call, view, sheet_png, otherwise):
        # Four sheets are reviewed at once, so a busy provider is common. Wait longer each time, and
        # say so when a walk is let through unread.
        for pause in (wait, 3 * wait, 8 * wait, None):
            try:
                return call(view, sheet_png, api_key)
            except (ValueError, OSError) as error:
                print("arm-review-error", call.__name__, view, str(error)[:60], flush=True)
                if pause is None:
                    print("arm-review-unavailable", call.__name__, view, flush=True)
                    return otherwise
                time.sleep(pause)

    return (lambda view, sheet_png: attempt(ask, view, sheet_png, "opposite"),
            lambda view, sheet_png: attempt(ask_poses, view, sheet_png, UNAVAILABLE))
