/** Reviewed upper-body framing for bundled full-length VN illustrations only.
 * Normal waist-up cutouts, uploaded players and custom creator URLs keep their
 * original fit. Fractions refer to the original image; no source bytes change.
 */
import { readStarterWorldModel } from "../../../shared/player-model-ref";

export type VnPortraitFrame = { x: number; y: number; width: number; height: number; aspect: number };

/** The full-body painted figure for a player who still wears a starter
 * portrait, so they stand in the scene like the cast instead of sitting in a
 * framed card. The same standees the intro uses (public/intro-standees/).
 * "" for an uploaded portrait or anything else: that keeps its own art. */
export function vnPlayerFigure(portrait: string): string {
    const starter = readStarterWorldModel(undefined, portrait);
    return starter ? `/intro-standees/${starter}.webp` : "";
}

const fullLengthPortraits = new Set([
    "/portraits/cinematic/kite-harrow.webp",
    ...["kage-raiko-veyr-hollow", "elder-sova-canon", "elder-sova-solemn-canon",
        "pale-pack-runner", "kage-kael-whitefang-hollow", "nyx-resolute", "kage-sable-nocturne-hollow",
    ].map(name => `/portraits/cinematic/storywide/${name}.webp`),
    ...["pell-marrow", "umi", "instructor-havek", "instructor-havek-empty-hand-v1", "petra", "oren-slate",
        "serel", "sefa", "captain-hela-dray", "warden-suvi-rell", "emissary-corvane", "bracken", "sergeant-venn",
        "bellis-crane", "registrar-corin-vell", "sergeant-aldis-rime", "anji-vesk", "proctor-hasse", "sergeant-brekka",
        "captain-joss-arne", "corvo-latch", "foreman-dray", "wandering-sage", "adjutant-denn", "meru", "suma", "verah",
        "undersecretary-corvel", "amra-tull", "deni-cros", "hob-setter", "senna-graveward", "the-unremembered",
        "scout-vessa-clean-alpha-v1", "houndmaster-bel-clean-alpha-v1", "recorder-sann", "keeper-oru", "broker-nemo",
        "village-elder", "dungeon-warden", "scribe-ihara",
    ].map(name => `/portraits/cinematic/side-stories/${name}.webp`),
    // The Elemental Relic Dungeon Wardens (full-length standees).
    ...["cinder", "drowned", "howling", "bedrock", "thunder"].map(name => `/portraits/cinematic/relic/${name}-warden.webp`),
]);

const extendedPropPortraits = new Set([
    "corvo-latch", "emissary-corvane", "proctor-hasse", "village-elder",
].map(name => `/portraits/cinematic/side-stories/${name}.webp`));

// The starter standees are head-to-toe at 308×900. Shown whole they shrink the
// player beside the cast's waist-up cutouts, so crop them the same way.
const STANDEE_FRAME_TOP = -.09, STANDEE_FRAME_HEIGHT = .9;
const standeeFrame: VnPortraitFrame = { x: 0, y: STANDEE_FRAME_TOP, width: 1, height: STANDEE_FRAME_HEIGHT, aspect: (308 / 900) / STANDEE_FRAME_HEIGHT };

export function vnPortraitFrame(source: string, player = false): VnPortraitFrame | undefined {
    const pathname = source.split(/[?#]/, 1)[0];
    if (pathname.startsWith("/intro-standees/")) return standeeFrame;
    if (player || !fullLengthPortraits.has(pathname)) return undefined;
    // Their keys, open book, letter and raised seal extend beyond the torso. Keep that hand
    // inside the phone crop rather than enforcing an identical magnification.
    if (extendedPropPortraits.has(pathname)) return { x: .2, y: 0, width: .8, height: .74, aspect: (1000 / 1536) * .8 / .74 };
    // Keep heads and the hand/waist prop lane. The rescue portrait of Bel with
    // Nara is deliberately absent: the whole kneeling composition is essential.
    return { x: .16, y: 0, width: .68, height: .64, aspect: (1000 / 1536) * .68 / .64 };
}
