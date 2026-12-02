// Display names and cutouts used by Coast quest scenes.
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

const castIdsByName = new Map<string, string>(Object.entries(COAST_CAST_NAMES).map(([id, name]) => [name, id]));

/** Resolve a named speaker when a quest payload lacks the cutout path. */
export function coastCastPortraitForSpeaker(name: string): string | undefined {
    const id = castIdsByName.get(name);
    return id === undefined ? undefined : coastCastPortrait(id);
}
