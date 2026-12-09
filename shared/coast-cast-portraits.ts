// Display names and cutouts used by Coast quest scenes.
import type { CoastFaction } from './coast-factions.js';

export const COAST_CAST_NAMES = {
    'quay-defector': 'Ukishi',
    'record-keeper': 'Orito',
    'slip-boatwright': 'Urabe',
    'trace-keeper': 'Ashigara',
    'unmoored-leader': 'Nanashi',
    'sentinel-warden': 'Kusabi',
    'relay-keeper': 'Hagino',
    'assay-keeper': 'Haizumi',
    'home-boatwright': 'Funade',
    'garrison-commander': 'Nigami',
    'glasswake-adept': 'Minawa',
    'leash-tamer': 'Tazuna',
    'rime-warden': 'Kogarashi',
    'twin-warden': 'Futae',
    'chart-runner': 'Shiokaze',
    'gate-captain': 'Iwao',
    'roll-keeper': 'Kazoe',
    'pass-captain': 'Sekimori',
    'raid-captain': 'Semeguchi',
    'slip-wrecker': 'Sabiro',
    'pitch-warden': 'Yaniko',
    'keel-reaver': 'Hazeru',
    'quay-warden': 'Moyai',
    'plot-reeve': 'Kuiuchi',
    'hall-burner': 'Tsuketa',
    'brinejaw': 'Old Brinejaw',
    'thornmother': 'Thornmother',
    'whitemane': 'Whitemane',
    'unmoored-patrol': 'Unmoored Patrol',
    'unmoored-courier': 'Unmoored Courier',
    'crown-guard': 'Hushcrown Guard',
    'runner-lookout': "Runner's Lookout",
    // The Folded Cut (2026-12-08). Kakeya is the plan's placeholder name and stands until the owner renames her.
    'veil-gambler': 'Kakeya',
    'seizure-captain': 'Kagitori',
    'wandering-sage': 'The Wandering Sage',
} as const;

export const COAST_CAST_PORTRAITS: readonly string[] = Object.keys(COAST_CAST_NAMES)
    .filter(id => id !== 'wandering-sage');

/** The cutout used in quest scenes and boss fights. */
export function coastCastPortrait(id: string): string | undefined {
    if (id === 'wandering-sage') return '/portraits/cinematic/side-stories/wandering-sage.webp';
    if (!Object.hasOwn(COAST_CAST_NAMES, id)) return undefined;
    const revision = id === 'brinejaw' ? 2 : 1;
    return `/portraits/cinematic/coast/${id}-v${revision}.webp`;
}

/**
 * The five faction brokers, each in the pose they keep at their hideout
 * (docs/coast-character-art-brief.md section 1). Four are the same people as
 * their quest-scene cut-outs, repainted after they took up the house: quest
 * scenes keep v1, and only the broker's own card uses this. Kakeya has one pose.
 */
export const COAST_BROKER_POSES: Readonly<Record<CoastFaction, { castId: keyof typeof COAST_CAST_NAMES; revision: number }>> = {
    banner: { castId: 'gate-captain', revision: 2 },
    sovereigns: { castId: 'slip-boatwright', revision: 2 },
    wild: { castId: 'trace-keeper', revision: 2 },
    nameless: { castId: 'quay-defector', revision: 2 },
    veil: { castId: 'veil-gambler', revision: 1 },
};

/** The cut-out a faction's broker is shown in at their hideout, or undefined for an unknown faction. */
export function coastBrokerPortrait(faction: unknown): string | undefined {
    if (typeof faction !== 'string' || !Object.hasOwn(COAST_BROKER_POSES, faction)) return undefined;
    const { castId, revision } = COAST_BROKER_POSES[faction as CoastFaction];
    return `/portraits/cinematic/coast/${castId}-v${revision}.webp`;
}

const castIdsByName = new Map<string, string>(Object.entries(COAST_CAST_NAMES).map(([id, name]) => [name, id]));

/** Resolve a named speaker when a quest payload lacks the cutout path. */
export function coastCastPortraitForSpeaker(name: string): string | undefined {
    const id = castIdsByName.get(name);
    return id === undefined ? undefined : coastCastPortrait(id);
}
