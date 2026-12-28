import { campStock } from './first-pact-camp.js';
import type { JourneyProgress } from './first-pact-journey.js';

type Price = { meals?: number; charms?: number };
export type BarterOffer = { id: string; give: Price; get: Price | { keepsake: string }; line: string };

/** What each pedlar keeps back for a traveler with something to trade. No ryo changes hands. */
const keepsakes: Record<string, { keepsake: string; give: Price; line: string }> = {
    'floodbell/eel': { keepsake: 'Eel-skin purse', give: { meals: 2 }, line: '“Feed me and it’s yours. I’ve eaten nothing but eel since spring.”' },
    'lanternwood/lampblack': { keepsake: 'Stick of old lampblack', give: { charms: 1, meals: 1 }, line: '“My father pressed this one. A charm for the door and a hot supper, and I’ll part with it.”' },
    'reedglass/chandler': { keepsake: 'Green glass net float', give: { charms: 2 }, line: '“It came down the sluice whole. Two good charms and you can carry it.”' },
    'embervault/lampoil': { keepsake: 'Brass wick trimmer', give: { meals: 1, charms: 1 }, line: '“Nobody down here has cooked for me in a year. Bring a charm as well and we’re square.”' },
    'saltwake/stall': { keepsake: 'Bell-buoy clapper', give: { meals: 3 }, line: '“Three suppers for the watch. That’s fair for a bell that saved nine boats.”' },
    'skyweir/wool': { keepsake: 'Undyed fold scarf', give: { charms: 2, meals: 1 }, line: '“First wool of the year, so it isn’t cheap. It’s warm, though.”' },
};
const pedlars: Record<string, string> = {
    'stilt-row/stall': 'floodbell/eel',
    'charcoal-row/seller': 'lanternwood/lampblack',
    'sluice-end/seller': 'reedglass/chandler',
    'underlode/seller': 'embervault/lampoil',
    'outer-light/seller': 'saltwake/stall',
    'high-fold/stall': 'skyweir/wool',
};

export function barterOffers(j: JourneyProgress, area: string, site: string): BarterOffer[] {
    const key = pedlars[area + '/' + site], special = key && keepsakes[key];
    if (!special) return [];
    return [
        ...(j.frontier?.keepsakes?.includes(special.keepsake) ? [] : [{ id: 'keepsake', give: special.give, get: { keepsake: special.keepsake }, line: special.line }]),
        { id: 'charm', give: { meals: 2 }, get: { charms: 1 }, line: '“Two hot meals for a charm. I’ll take that any day.”' },
        { id: 'meal', give: { charms: 1 }, get: { meals: 1 }, line: '“I can always use another charm. Take a meal for it.”' },
    ];
}
export function canBarter(j: JourneyProgress, { give }: BarterOffer) {
    const stock = campStock(j.camp);
    return stock.meals >= (give.meals ?? 0) && stock.charms >= (give.charms ?? 0);
}
export function applyBarter(j: JourneyProgress, area: string, site: string, id: unknown): JourneyProgress | string {
    const offer = barterOffers(j, area, site).find(row => row.id === id);
    if (!offer) return 'That trade is no longer on the table.';
    if (!canBarter(j, offer)) return 'You need more camp supplies for that trade.';
    const { gifts, traded } = j.camp ?? {}, { give, get } = offer;
    const camp = { ...j.camp, traded: { meals: (traded?.meals ?? 0) + (give.meals ?? 0), charms: (traded?.charms ?? 0) + (give.charms ?? 0) } };
    if ('keepsake' in get)
        return { ...j, camp, frontier: { ...j.frontier, keepsakes: [...(j.frontier?.keepsakes ?? []), get.keepsake] } };
    return { ...j, camp: { ...camp, gifts: { meals: (gifts?.meals ?? 0) + (get.meals ?? 0), charms: (gifts?.charms ?? 0) + (get.charms ?? 0) } } };
}
