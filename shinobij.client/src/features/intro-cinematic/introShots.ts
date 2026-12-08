// The intro's painted film shots (2026-12, docs/intro-cutscene-plan.md).
// Painted wide (1536x1024) with the subject in the centre third, so the same
// file crops to phone portrait. Served from public/intro-shots/, so they load
// as the scene plays instead of riding in the JS bundle. Art notes:
// art-source/intro-shots/README.md.

export type IntroFilmShot = "pull" | "waking" | "gate" | "taken" | "blank" | "hold";

/** How the camera moves across a shot. Reduce Motion drops all of them. */
export type IntroCamera = "push" | "pan" | "tilt";

export type IntroFilmShotArt = { src: string; camera: IntroCamera; alt: string };

export const INTRO_FILM_SHOTS: Record<IntroFilmShot, IntroFilmShotArt> = {
    pull: { src: "/intro-shots/pull.webp", camera: "push", alt: "Violet light drags a traveller off the road." },
    waking: { src: "/intro-shots/waking.webp", camera: "tilt", alt: "A robed white fox spirit at a waterfall shrine." },
    gate: { src: "/intro-shots/gate.webp", camera: "pan", alt: "The Hollow Gate, a stone ring beneath the road." },
    // The player's own village road; the default is only for an unknown village.
    taken: { src: "/intro-shots/taken-stormveil.webp", camera: "push", alt: "Smiling travellers walk on as their light drains into a ring in the road." },
    blank: { src: "/intro-shots/blank.webp", camera: "push", alt: "Foxfire pulls a light free of the dark Gate." },
    hold: { src: "/intro-shots/hold.webp", camera: "push", alt: "A bandaged hand closes around a small golden light." },
};

/** One "taken" shot per village, so the Gate is shown under the player's own road. */
export const INTRO_TAKEN_SHOT_BY_VILLAGE: Record<string, string> = {
    "Stormveil Village": "/intro-shots/taken-stormveil.webp",
    "Ashen Leaf Village": "/intro-shots/taken-ashen-leaf.webp",
    "Frostfang Village": "/intro-shots/taken-frostfang.webp",
    "Moonshadow Village": "/intro-shots/taken-moonshadow.webp",
};

/** The art for a shot as this player sees it. */
export function introFilmShotFor(shot: IntroFilmShot, village: string | undefined): IntroFilmShotArt {
    const art = INTRO_FILM_SHOTS[shot];
    if (shot !== "taken") return art;
    return { ...art, src: INTRO_TAKEN_SHOT_BY_VILLAGE[village ?? ""] ?? art.src };
}

/** Keyed overlays: foxfire for the farewell, mist for depth at the shrine. */
export const INTRO_FOXFIRE_OVERLAY = "/intro-shots/foxfire.webp";
export const INTRO_MIST_OVERLAY = "/intro-shots/mist.webp";

/** What to warm before the scene starts: every shot this player will see. */
export function introShotPreload(village: string | undefined): string[] {
    return [
        ...(Object.keys(INTRO_FILM_SHOTS) as IntroFilmShot[]).map((shot) => introFilmShotFor(shot, village).src),
        INTRO_MIST_OVERLAY,
        INTRO_FOXFIRE_OVERLAY,
    ];
}

/** Every file the intro can show, for the shipping checks. */
export const INTRO_SHOT_FILES: readonly string[] = [
    ...new Set([...introShotPreload(undefined), ...Object.values(INTRO_TAKEN_SHOT_BY_VILLAGE)]),
];

/** How long a fully written caption stays up before the scene moves on by
 *  itself: about 180 words a minute plus a beat to look at the picture,
 *  never so short it flashes past or so long the scene stalls. */
export function captionHoldMs(text: string): number {
    const words = text.trim() ? text.trim().split(/\s+/).length : 0;
    return Math.min(9_000, Math.max(2_800, 1_400 + Math.round(words * (60_000 / 180))));
}
