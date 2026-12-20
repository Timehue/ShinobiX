// The intro film (2026-12-17). The owner made one opening video per starter
// look; it replaces the painted still shots. Each film is one 44 s MP4 served
// from public/intro-film/, plus stills cut from the same footage:
//   - the shrine stage Shiranui speaks on (wide, close and eyes-closed), and
//   - one still per shot, shown when the video cannot play (Reduce Motion,
//     which the e2e suites run under, or a failed load).
// While Shiranui explains the Gate, the matching part of the film replays.
import { readStarterWorldModel, type StarterWorldModel } from "../../../../shared/player-model-ref";

export type IntroFilmId = StarterWorldModel;

export type IntroFilmShot = "road" | "pull" | "waking" | "gate" | "taken" | "blank" | "hold";

/** The three framings of the shrine stage. */
export type IntroStageView = "shrine" | "close" | "farewell";

/** How the camera moves across a still. Reduce Motion drops all of them. */
export type IntroCamera = "push" | "pan" | "tilt";

export type IntroFilmShotArt = { src: string; camera: IntroCamera; alt: string };

const SHOTS: Record<IntroFilmShot, { camera: IntroCamera; alt: string }> = {
    road: { camera: "push", alt: "A shinobi on a strange road at dusk, a village gate ahead." },
    pull: { camera: "push", alt: "Violet chains drag the shinobi down through the broken road." },
    waking: { camera: "tilt", alt: "A robed white fox spirit at a waterfall shrine." },
    gate: { camera: "pan", alt: "The Hollow Gate, a stone ring in a cavern beneath the road." },
    taken: { camera: "push", alt: "Travellers walk on as their light drains into a ring in the road." },
    blank: { camera: "push", alt: "The Gate's rings go dark around a thread of gold light." },
    hold: { camera: "push", alt: "White foxfire lifts the shinobi, a small golden light held close." },
};

export type IntroFilm = {
    id: IntroFilmId;
    /** The whole opening, with its own sound. */
    src: string;
    /** When each narrator caption shows, in seconds of film: [from, to]. */
    captions: readonly (readonly [number, number])[];
    /** The part of the film that replays for a shot, in seconds: [from, to]. */
    clips: Record<Exclude<IntroFilmShot, "road" | "pull" | "waking">, readonly [number, number]>;
};

// Clips sit inside one shot, a few frames clear of its cuts (measured with
// ffmpeg's scene detector), so a replay never flashes a neighbouring shot.
export const INTRO_FILMS: Record<IntroFilmId, IntroFilm> = {
    "starter-one": {
        id: "starter-one",
        src: "/intro-film/starter-one.mp4",
        captions: [[4.2, 9.8], [11.4, 16.3], [34.6, 40.8]],
        clips: { gate: [21.2, 24.9], taken: [4.1, 6.9], blank: [27.2, 29.3], hold: [31.6, 33.0] },
    },
    "starter-two": {
        id: "starter-two",
        src: "/intro-film/starter-two.mp4",
        captions: [[4.2, 9.6], [10.4, 15.6], [33.2, 39.6]],
        clips: { gate: [16.8, 20.8], taken: [2.3, 5.0], blank: [24.8, 26.5], hold: [30.9, 32.1] },
    },
};

/** Replays run slowed, so a two-second moment lasts as long as its caption. */
export const INTRO_CLIP_RATE = 0.5;

/** The film for this player: their starter look's, or the first one for a
 *  player wearing their own portrait. */
export function introFilmFor(starterChoice: unknown, portrait: unknown): IntroFilm {
    return INTRO_FILMS[readStarterWorldModel(starterChoice, portrait) ?? "starter-one"];
}

/** The still for a shot, cut from this player's film. */
export function introFilmShotFor(shot: IntroFilmShot, film: IntroFilmId): IntroFilmShotArt {
    return { src: `/intro-film/${film}/${shot}.webp`, ...SHOTS[shot] };
}

export function introStageArt(view: IntroStageView, film: IntroFilmId): string {
    return `/intro-film/${film}/${view}.webp`;
}

/** The stage views that move: Shiranui idling at the shrine. Each loop was
 *  generated from the film's own frame for that view and ends on the frame it
 *  starts on, so it loops without a cut and the film hands over to it. */
export type IntroStageLoopView = "shrine" | "close";
export const INTRO_STAGE_LOOP_VIEWS: readonly IntroStageLoopView[] = ["shrine", "close"];

export function introStageLoop(view: IntroStageLoopView, film: IntroFilmId): string {
    return `/intro-film/${film}/${view}-loop.mp4`;
}

/** Moments that play once, both in the wide shrine view (owner, 2026-12-17:
 *  the close-up "fox face looks creepy"). "nod": Shiranui bows his head to a
 *  choice the player just made (the vow, then the companion); it starts and
 *  ends on the shrine loop's frame. "farewell": he goes up as foxfire, leaving
 *  the shrine empty. */
export type IntroStageClip = "nod" | "farewell";
export const INTRO_STAGE_CLIPS: readonly IntroStageClip[] = ["nod", "farewell"];

export function introStageClip(clip: IntroStageClip, film: IntroFilmId): string {
    return `/intro-film/${film}/${clip}.mp4`;
}

/** Shiranui as a spirit of foxfire light on black, made for the village
 *  reveal (owner, 2026-12-17: a window of shrine footage there "reads as just
 *  a photo"). It is laid over the painted village with a screen blend, so the
 *  black is not drawn and only his light shows. One piece serves both films. */
export const INTRO_SPIRIT_STILL = "/intro-film/spirit.webp";
export const INTRO_SPIRIT_LOOP = "/intro-film/spirit.mp4";

/** Keyed overlay: foxfire for the farewell. */
export const INTRO_FOXFIRE_OVERLAY = "/intro-shots/foxfire.webp";

const STAGE_VIEWS: readonly IntroStageView[] = ["shrine", "close", "farewell"];

/** The stills to warm before the scene starts. */
export function introShotPreload(film: IntroFilmId): string[] {
    return [
        ...STAGE_VIEWS.map((view) => introStageArt(view, film)),
        ...(Object.keys(SHOTS) as IntroFilmShot[]).map((shot) => introFilmShotFor(shot, film).src),
        INTRO_SPIRIT_STILL,
        INTRO_FOXFIRE_OVERLAY,
    ];
}

/** Every file the intro can show, for the shipping checks. */
export const INTRO_SHOT_FILES: readonly string[] = [
    ...new Set((Object.keys(INTRO_FILMS) as IntroFilmId[]).flatMap((id) => [
        INTRO_FILMS[id].src,
        ...INTRO_STAGE_LOOP_VIEWS.map((view) => introStageLoop(view, id)),
        ...INTRO_STAGE_CLIPS.map((clip) => introStageClip(clip, id)),
        ...introShotPreload(id),
    ])),
    INTRO_SPIRIT_LOOP,
];

/** How long a fully written caption stays up before the scene moves on by
 *  itself: about 180 words a minute plus a beat to look at the picture,
 *  never so short it flashes past or so long the scene stalls. */
export function captionHoldMs(text: string): number {
    const words = text.trim() ? text.trim().split(/\s+/).length : 0;
    return Math.min(9_000, Math.max(2_800, 1_400 + Math.round(words * (60_000 / 180))));
}
