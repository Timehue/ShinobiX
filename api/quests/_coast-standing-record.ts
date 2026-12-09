/*
 * The Standing Record: the record keeper's errand that introduces the coast's
 * five houses (shared/coast-factions.ts) before a player is asked to pledge to
 * one (docs/coast-of-exiles-plan.md, section 6).
 *
 * Orito names all five. The three that keep a house on Saltstair Landing speak
 * for themselves: the slip's boatwright for the Iron Sovereigns, the old gate
 * captain for the Broken Banner, and the keeper of the Hound Trace for the Wild
 * Ascendants. The Nameless and the Black Veil keep theirs in Brackwater Fields
 * and are only named here.
 *
 * It is a tale in its own series: worth no marks, with no tool and no fight,
 * so the main line never waits on it. It pays ryo at the tales' low weight and
 * a first purse of Tide Coins, the coast's own currency (50, owner-approved 2026-12-09), so a new
 * arrival can see what the houses trade in.
 *
 * Every step is at a place the coast's art already painted. The hideouts
 * themselves come with Wave 2; until then each house is met at its keeper's
 * own place in the house's sector.
 *
 * Server-only and free of side effects, like the catalogue that includes it.
 */
import type { QuestLine } from './_types.js';

const SLIP = 'saltstair-dock-101';
const RECORD_HOUSE = 'saltstair-counter-105';
const HOUND_TRACE = 'saltstair-tracks-109';

/** The Tide Coins the Standing Record pays. Owner-approved 2026-12-09. */
export const STANDING_RECORD_TIDE_COINS = 50;

const STANDING_RECORD: QuestLine = {
    id: 'standing-record', title: 'The Standing Record', giver: 'record-keeper',
    series: 'coast-record', kind: 'tale', world: 'coast', tier: 1, marks: 0,
    gate: { level: 75, region: 1, quests: ['first-footing'] },
    stages: [
        { key: 'ask', kind: 'enter', buildingId: RECORD_HOUSE, text: 'Ask the Record House keeper about the houses that keep their own count.' },
        { key: 'forge', kind: 'enter', buildingId: SLIP, text: 'Meet the master of the Forge Hall at the Saltstair slip.' },
        { key: 'barracks', kind: 'reach', place: { sector: 104 }, text: 'Find the old gate captain at the Harbor Barracks on Needle Shoal.' },
        { key: 'trace', kind: 'enter', buildingId: HOUND_TRACE, text: 'Meet the keeper of the Hound Trace.' },
        { key: 'record', kind: 'enter', buildingId: RECORD_HOUSE, text: 'Tell the Record House keeper what each house asked of you.' },
    ],
    rewards: { weight: 3, tideCoins: STANDING_RECORD_TIDE_COINS },
};

export const COAST_RECORD_LINES: Readonly<Record<string, QuestLine>> = { [STANDING_RECORD.id]: STANDING_RECORD };
