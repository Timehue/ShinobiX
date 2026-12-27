import type { ShowdownStateView } from '../../../shared/pet-showdown-contract';
import { FRONTIER_ENCOUNTERS, frontierArea } from '../../../shared/first-pact-frontier';
const districts = ['floodbell', 'lanternwood', 'reedglass', 'embervault', 'saltwake', 'skyweir'] as const;
type Place = typeof districts[number] | 'wick-hollow' | 'tournament';

function ground(id: Place, ambient: string, ember: string, sky: string, weather: 'coliseum' | 'grove' | 'frost' = 'coliseum') {
    const path = '/scenes/first-pact/battle/' + id;
    return { id, ambient, ember, sky, weather, bg: path + '-horizon-v1.webp', floor: path + '-ground-v1.webp' };
}

const grounds = {
    floodbell: ground('floodbell', '#cfdeea', '#deb681', '#9aa2ae'),
    lanternwood: ground('lanternwood', '#bfd3c5', '#e7ae63', '#697581', 'grove'),
    reedglass: ground('reedglass', '#c7e1da', '#ccbb90', '#b7cde2'),
    embervault: ground('embervault', '#e1be9f', '#e69b69', '#a1755b'),
    saltwake: ground('saltwake', '#c2ceeb', '#dbb47f', '#6e7e9e'),
    skyweir: ground('skyweir', '#d7e4f4', '#b9d5eb', '#b8ccdf', 'frost'),
    'wick-hollow': ground('wick-hollow', '#a4c3c5', '#87bcb7', '#343e40'),
    tournament: ground('tournament', '#e8d7b4', '#e3b566', '#bfcfdb'),
};

const meadow = { ...grounds.reedglass, id: 'meadow' as const,
    bg: '/assets/harvesting/kama-meadow.webp', weather: 'grove' as const };

export function journeyWildBattlePlace(place: ShowdownStateView['journeyWildPlace']) {
    if (!place) return;
    switch (place.habitat) {
        case 'water': return place.area === 'saltwake-road' ? grounds.saltwake : grounds.reedglass;
        case 'forest': return grounds.lanternwood;
        case 'scree': return place.area === 'saltwake-road' ? grounds.saltwake : grounds.embervault;
        case 'meadow': return place.area === 'skyweir-road' ? grounds.skyweir : meadow;
    }
}

/** The journey session carries its encounter through a loss, rematch or reload. */
export function journeyBattlePlace(encounter?: string) {
    if (encounter === 'wick-hollow-guardian') return grounds['wick-hollow'];
    if (encounter?.startsWith('sitting-')) return grounds.tournament;
    const district = districts.find(id => encounter?.startsWith(id + '-'));
    if (district) return grounds[district];
    // A frontier bout is fought where it is met: under rock in a cave, mine or cellar, otherwise on its district's ground.
    const met = FRONTIER_ENCOUNTERS.find(e => e.id === encounter);
    if (!met) return;
    const look = frontierArea(met.area)?.look;
    if (look === 'cave' || look === 'mine' || look === 'ruin') return grounds['wick-hollow'];
    return met.district === 6 ? grounds.tournament : grounds[districts[met.district]];
}

/** The ambience of a frontier area, by what kind of place it is. */
export function journeyGroundSound(area: string) {
    const look = frontierArea(area)?.look;
    if (!look) return;
    return look === 'cave' || look === 'mine' || look === 'ruin' || look === 'house' ? 'ambience-interior' as const :
        look === 'hamlet' ? 'ambience-village' as const : 'ambience-road' as const;
}

export type JourneyBattlePlace = NonNullable<ReturnType<typeof journeyBattlePlace | typeof journeyWildBattlePlace>>;
