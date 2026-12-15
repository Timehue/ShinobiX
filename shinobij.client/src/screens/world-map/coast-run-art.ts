/** The three sheets share one four-by-four registration. The names here
 * describe the paint in each cell, not a change to the Coast walk mask. */
export const groundArt = [
    'pavers', 'boards', 'track', 'river', 'shingle', 'moss', 'earth', 'scree',
    'snow', 'maples', 'clay', 'basalt', 'roots', 'jade', 'cliff', 'brick',
] as const;
export const sceneryArt = [
    'pine', 'maple', 'fir', 'root', 'crag', 'peak', 'reed', 'bamboo',
    'turret', 'wall', 'fence', 'gate', 'lantern', 'arch', 'lion', 'column',
] as const;
export const stationArt = [
    'camp', 'shrine', 'shields', 'cart', 'winch', 'blind', 'cache', 'sign',
    'cairn', 'bell', 'timber', 'rope', 'banner', 'oath', 'basin', 'throne',
] as const;
export type Material = typeof groundArt[number];
export type Scenery = typeof sceneryArt[number];
export type Landmark = typeof stationArt[number];

type Route = {
    path: Material;
    verge: Material;
    canopy: Scenery[];
    stations: Landmark[];
    weather: 'spray' | 'snow' | 'petals' | 'leaves' | 'spores' | 'ash' | 'rain';
    /** A single signature piece on the far shore. */
    horizon: Scenery;
};

function act(path: Material, verge: Material, weather: Route['weather'], horizon: Scenery,
    canopy: Scenery[], ...stations: Landmark[]): Route {
    return { path, verge, weather, horizon, canopy, stations };
}

const chart: Record<string, [Route, Route, Route]> = {
    'emptied-garrison': [
        act('pavers', 'moss', 'ash', 'gate', ['turret', 'wall', 'crag', 'fence'], 'shields', 'cart', 'camp'),
        act('earth', 'brick', 'ash', 'turret', ['wall', 'pine', 'fence', 'lantern'], 'banner', 'cache', 'shrine', 'camp'),
        act('pavers', 'cliff', 'spray', 'gate', ['turret', 'wall', 'lion', 'column'], 'winch', 'banner', 'camp'),
    ],
    'relay-ford': [
        act('track', 'moss', 'leaves', 'pine', ['reed', 'bamboo', 'crag', 'pine'], 'sign', 'blind', 'cache'),
        act('earth', 'moss', 'rain', 'gate', ['reed', 'fence', 'wall', 'crag'], 'winch', 'cart', 'shrine', 'camp'),
        act('shingle', 'river', 'spray', 'arch', ['reed', 'crag', 'lantern', 'bamboo'], 'cairn', 'blind', 'basin'),
    ],
    'antler-run': [
        act('earth', 'moss', 'leaves', 'pine', ['pine', 'crag', 'bamboo', 'root'], 'blind', 'timber', 'camp'),
        act('roots', 'moss', 'leaves', 'arch', ['pine', 'lantern', 'crag', 'bamboo'], 'sign', 'timber', 'shrine', 'camp'),
        act('shingle', 'river', 'leaves', 'pine', ['crag', 'reed', 'root', 'pine'], 'timber', 'banner', 'camp'),
    ],
    'horned-rim-climb': [
        act('scree', 'cliff', 'snow', 'peak', ['peak', 'crag', 'fir', 'column'], 'cairn', 'winch', 'camp'),
        act('boards', 'scree', 'snow', 'fir', ['peak', 'fir', 'column', 'lantern'], 'rope', 'blind', 'shrine', 'camp'),
        act('snow', 'cliff', 'snow', 'arch', ['fir', 'peak', 'lantern', 'column'], 'bell', 'cairn', 'camp'),
    ],
    'keelroot-descent': [
        act('earth', 'moss', 'spores', 'root', ['root', 'pine', 'bamboo', 'lantern'], 'timber', 'sign', 'camp'),
        act('boards', 'river', 'spores', 'arch', ['root', 'lantern', 'bamboo', 'crag'], 'basin', 'timber', 'shrine', 'camp'),
        act('roots', 'cliff', 'spores', 'root', ['pine', 'root', 'column', 'crag'], 'cairn', 'oath', 'camp'),
    ],
    'nameless-hunt': [
        act('maples', 'earth', 'petals', 'arch', ['maple', 'pine', 'lantern', 'crag'], 'bell', 'sign', 'oath', 'camp'),
        act('earth', 'maples', 'petals', 'gate', ['maple', 'pine', 'bamboo', 'root'], 'timber', 'blind', 'shrine', 'camp'),
        act('roots', 'moss', 'spores', 'arch', ['root', 'maple', 'lion', 'crag'], 'cairn', 'bell', 'camp'),
    ],
    'shattered-standard': [
        act('clay', 'maples', 'petals', 'gate', ['fence', 'maple', 'wall', 'pine'], 'banner', 'winch', 'shields', 'camp'),
        act('pavers', 'clay', 'ash', 'turret', ['wall', 'maple', 'fence', 'column'], 'shields', 'cart', 'shrine', 'camp'),
        act('clay', 'brick', 'ash', 'gate', ['lion', 'fence', 'turret', 'wall'], 'shields', 'banner', 'camp'),
    ],
    'black-covenant': [
        act('maples', 'basalt', 'petals', 'arch', ['column', 'maple', 'lantern', 'pine'], 'oath', 'sign', 'basin', 'camp'),
        act('basalt', 'cliff', 'rain', 'column', ['column', 'maple', 'lion', 'crag'], 'banner', 'basin', 'shrine', 'camp'),
        act('jade', 'river', 'rain', 'arch', ['lion', 'column', 'lantern', 'crag'], 'basin', 'oath', 'camp'),
    ],
    'throne-of-exiles': [
        act('clay', 'maples', 'petals', 'gate', ['turret', 'wall', 'maple', 'lion'], 'shields', 'basin', 'oath', 'camp'),
        act('pavers', 'brick', 'ash', 'turret', ['wall', 'fence', 'lion', 'maple'], 'banner', 'winch', 'shrine', 'camp'),
        act('jade', 'basalt', 'petals', 'gate', ['wall', 'lion', 'column', 'lantern'], 'banner', 'throne', 'camp'),
    ],
};

export function coastRouteArt(expedition: string, level: number): Route {
    return chart[expedition]?.[level] ?? chart['emptied-garrison']![0];
}

/** Sizes are in the same world units as a footstep. */
export const stature: Record<Scenery, number> = {
    pine: 3.45, maple: 3.85, fir: 3.52, root: 2.95,
    turret: 3.4, gate: 3.35, arch: 2.9, peak: 2.85, wall: 2.05, fence: 2,
    column: 1.85, lion: 1.72, crag: 1.72, bamboo: 1.52, reed: .94, lantern: 1.14,
};
export const landmarkSize: Record<Landmark, number> = {
    camp: 2.03, shrine: 2.03, shields: 1.57, cart: 1.9, winch: 1.68, blind: 2.13, cache: 1.46,
    sign: 1.21, cairn: 1.23, bell: 1.87, timber: 1.81, rope: 1.56, banner: 1.83, oath: 1.46,
    basin: 1.48, throne: 2.12,
};

export function cutout(kind: Scenery | Landmark) {
    const natural = sceneryArt.indexOf(kind as Scenery);
    const index = natural === -1 ? stationArt.indexOf(kind as Landmark) : natural;
    return {
        backgroundImage: 'url(/coast/runs/' + (natural === -1 ? 'stations' : 'scenery') + '-v1.webp)',
        backgroundPosition: index % 4 * 100 / 3 + '% ' + Math.floor(index / 4) * 100 / 3 + '%',
    };
}
