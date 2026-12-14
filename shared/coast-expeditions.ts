/*
 * Coast expeditions: the rules both the server and the browser read.
 * Plan: docs/coast-of-exiles-plan.md, section 9 (deck pages 11-12).
 *
 * An expedition is three acts of fights and a champion. The party picks
 * Infamy before entering, chooses a route in act I, takes a boon at the
 * shrine, and at each checkpoint either banks its Spoils (the run ends and
 * they become Tide Coins and standing) or goes on. Losing a fight ends the
 * run and forfeits everything not banked.
 *
 * Everything that decides a payout is read on the server from the sealed run
 * row. The browser uses this file only for names and text.
 *
 * Pure: no KV, auth or locks.
 */
import type { CoastFaction } from './coast-factions.js';

/** Owner ruling 2026-12-06: one expedition run a day per player, across all of them. */
export const COAST_EXPEDITION_RUNS_PER_DAY = 1;
export const COAST_EXPEDITION_PARTY_MAX = 3;
/** The whole run, from entry to the last bank. Turning Tide takes some away. */
export const COAST_EXPEDITION_RUN_MS = 45 * 60_000;
export const COAST_EXPEDITION_RUN_ID = /^cexp-[a-f0-9]{32}$/;
export const COAST_EXPEDITION_REQUEST_ID = /^[A-Za-z0-9:_-]{8,96}$/;

// ─── Infamy ─────────────────────────────────────────────────────────────────

export const COAST_INFAMY_MAX = 8;

export type CoastInfamyId = 'reinforcements' | 'elites' | 'hardened' | 'snares' | 'tide';
export interface CoastInfamyOption { id: CoastInfamyId; name: string; cost: number; detail: string }

/**
 * Numbers owner-approved 2026-12-07: the penalties and what each costs. The deck lists
 * reinforcements plus the Hollow Gate weekly affix types (elites, enemy health,
 * traps and the clock); these are those five, reworded for the coast.
 */
export const COAST_INFAMY: readonly CoastInfamyOption[] = [
    { id: 'reinforcements', name: 'Reinforcements', cost: 2, detail: 'Every fight brings one extra fighter, up to three enemies in all.' },
    { id: 'elites', name: 'Picked Men', cost: 2, detail: 'Enemies fight with 15% higher stats.' },
    { id: 'hardened', name: 'Hardened', cost: 2, detail: 'Enemies have 30% more health.' },
    { id: 'snares', name: 'Snares', cost: 1, detail: 'Each fight starts you at 90% of the health you carry.' },
    { id: 'tide', name: 'Turning Tide', cost: 1, detail: 'The run is 15 minutes shorter.' },
];
export const COAST_TIDE_INFAMY_MS = 15 * 60_000;
export const coastRunDurationMs = (infamyIds: readonly string[]) =>
    COAST_EXPEDITION_RUN_MS - (infamyIds.includes('tide') ? COAST_TIDE_INFAMY_MS : 0);
export const COAST_REINFORCEMENT_EXTRA = 1;
/** The briefing and battle share the three-enemy limit. A reinforcement
 * joins a champion as a separate fighter. */
export function coastExpeditionRanks(count: number, infamyIds: readonly string[]) {
    const regulars = Math.max(1, Math.min(3, count));
    const extra = infamyIds.includes('reinforcements') ? Math.min(3 - regulars, COAST_REINFORCEMENT_EXTRA) : 0;
    return { count: regulars, extra };
}
/**
 * The reinforcement's share of the foe's health and stats, in percent. It joins
 * as a fighter of its own, never a second champion. It was briefly made lighter
 * because the balance sim said Infamy 8 could not be won, but that sim's fighter
 * was badly built. With the endgame fighter (scripts/endgame-fighter-fixture.ts)
 * a careful party of 3 wins every Infamy 8 run even at full strength, so it is
 * back to full strength. A solo player wins none. DRAFT.
 */
export const COAST_REINFORCEMENT_HP_PCT = 100;
export const COAST_REINFORCEMENT_STAT_PCT = 100;
export const COAST_ELITE_STAT_PCT = 15;
export const COAST_HARDENED_HP_PCT = 30;
export const COAST_SNARE_HP_PCT = 90;

/**
 * Extra health every foe has for a party of 2 or 3, in percent. Owner ruling
 * 2026-12-07: scale slightly, so playing together stays the easier way. Damage
 * is not scaled. The percentages are DRAFT.
 */
export const COAST_PARTY_HP_PCT: Readonly<Record<number, number>> = { 1: 0, 2: 30, 3: 60 };
export const coastPartyHpPct = (size: number) => COAST_PARTY_HP_PCT[Math.max(1, Math.min(3, Math.floor(size) || 1))] ?? 0;
/** The Infamy a set of penalties adds up to, or null when the set is not allowed. */
export function coastInfamyOf(ids: readonly unknown[]): { infamy: number; ids: CoastInfamyId[] } | null {
    const picked = new Set<CoastInfamyId>();
    for (const id of ids) {
        const option = COAST_INFAMY.find((entry) => entry.id === id);
        if (!option || picked.has(option.id)) return null;
        picked.add(option.id);
    }
    const infamy = COAST_INFAMY.filter((entry) => picked.has(entry.id)).reduce((sum, entry) => sum + entry.cost, 0);
    if (infamy > COAST_INFAMY_MAX) return null;
    return { infamy, ids: COAST_INFAMY.filter((entry) => picked.has(entry.id)).map((entry) => entry.id) };
}

/** Spoils scale with Infamy, from 1x at 0 to 2x at 8. Returned in whole percent. */
export const coastInfamySpoilsPct = (infamy: number) => 100 + Math.round((Math.max(0, Math.min(COAST_INFAMY_MAX, infamy)) / COAST_INFAMY_MAX) * 100);

// ─── the shape of a run ────────────────────────────────────────────────────

export type CoastExpeditionRoute = 'intercept' | 'follow' | 'third';

export interface CoastExpeditionFoe {
    /** Stable key inside the expedition. Part of a fight's identity. */
    key: string;
    name: string;
    /** The existing AI kit it fights with (api/_ai-profile-catalog.ts). */
    profile: string;
    /** The existing fight sprite it is drawn with (BattleTowerFight). */
    visual: string;
    role: string;
    /** How many of it, before Reinforcements. */
    count: number;
    /** Health and stats as a share of the level curve, in percent. */
    hpPct: number;
    statPct: number;
    /** Spoils it pays when beaten, before Infamy. */
    spoils: number;
    /** What the briefing says. */
    situation: string;
}

export interface CoastExpeditionAct {
    title: string;
    /** The fights of the act, in order. A route can replace them (act I). */
    foes: readonly CoastExpeditionFoe[];
}

export interface CoastExpeditionDef {
    id: string;
    name: string;
    /** The sector its gate stands in, and the coast region (1-5) it belongs to. */
    sector: number;
    region: number;
    gateSite: string;
    keeper: string;
    /** A quest that must be finished before the gate opens, beyond the region being open. */
    requiresQuest?: { id: string; name: string };
    /** Act I is chosen as a route; acts II and III are fixed. */
    routes: Readonly<Record<CoastExpeditionRoute, {
        name: string;
        detail: string;
        foes: readonly CoastExpeditionFoe[];
        /** Extra Spoils once the route's fights are won (the cache). */
        bonusSpoils?: number;
        /** The courier's pouch: act II skips its opening hazard. */
        pouch?: boolean;
        /** Only for players pledged to this faction. */
        pledge?: CoastFaction;
    }>>;
    acts: readonly [CoastExpeditionAct, CoastExpeditionAct];
    /** The fight act II opens with, skipped when the party carries the pouch. */
    hazard: CoastExpeditionFoe;
    champion: CoastExpeditionFoe;
    /** The fight on the back road, when Contraband freight takes the detour round the Watch checkpoint. */
    freightEscort: CoastExpeditionFoe;
}

/** What the leader can earn before the first camp. The cache and each
 * fight round separately, exactly as they do at settlement. */
export function coastOpeningSpoils(route: CoastExpeditionDef['routes'][CoastExpeditionRoute], infamy: number) {
    const pct = coastInfamySpoilsPct(infamy);
    return route.foes.reduce((sum, foe) => sum + Math.floor(foe.spoils * pct / 100),
        Math.floor((route.bonusSpoils ?? 0) * pct / 100));
}

const foe = (value: CoastExpeditionFoe) => value;

/**
 * The Reed Relay (113): the first expedition (plan 9, deck page 11). The gate
 * is Relay Ford, a new point of interest at the ford below the Relay House.
 * Numbers owner-approved 2026-12-07: counts, shares and Spoils.
 */
export const RELAY_FORD: CoastExpeditionDef = {
    id: 'relay-ford',
    name: 'Relay Ford',
    sector: 113,
    region: 2,
    gateSite: 'brackwater-gate-113',
    keeper: 'Hagino',
    routes: {
        intercept: {
            name: 'Intercept the courier',
            detail: 'Catch him before he reaches the relay. Beat him and the pouch is yours, and the convoy will not see you coming.',
            foes: [foe({ key: 'courier', name: 'Relay Courier', profile: 'builtin-ai-shadow-weaver', visual: 'nightblade', role: 'skirmisher', count: 1, hpPct: 95, statPct: 95, spoils: 30, situation: 'The courier has seen you. He will not hand the pouch over.' })],
            pouch: true,
        },
        follow: {
            name: 'Follow him to the cache',
            detail: 'Let him run and follow at a distance. He leads you past his lookouts to a bigger cache, but the convoy is ready for you.',
            foes: [
                foe({ key: 'lookout-1', name: 'Reed Lookout', profile: 'builtin-ai-rogue-ninja', visual: 'bandit', role: 'bruiser', count: 1, hpPct: 75, statPct: 85, spoils: 15, situation: 'A lookout steps out of the reeds.' }),
                foe({ key: 'lookout-2', name: 'Cache Watch', profile: 'builtin-ai-rogue-ninja', visual: 'bandit', role: 'bruiser', count: 2, hpPct: 70, statPct: 80, spoils: 20, situation: 'Two men guard the cache.' }),
            ],
            bonusSpoils: 40,
        },
        third: {
            name: 'Get ahead to the relay',
            detail: 'The Nameless know the back way. Reach the relay first and beat the escort there, and you take the pouch without a chase.',
            foes: [foe({ key: 'escort', name: 'Relay Escort', profile: 'builtin-ai-mist-sentinel', visual: 'archer', role: 'controller', count: 2, hpPct: 75, statPct: 85, spoils: 35, situation: 'The escort waits at the relay. They expected the courier, not you.' })],
            pouch: true,
            pledge: 'nameless',
        },
    },
    hazard: foe({ key: 'hazard', name: 'Convoy Tripwire Crew', profile: 'builtin-ai-rogue-ninja', visual: 'bandit', role: 'bruiser', count: 2, hpPct: 65, statPct: 80, spoils: 15, situation: 'The convoy\'s rear guard has strung the road.' }),
    acts: [
        { title: 'The Convoy', foes: [foe({ key: 'convoy', name: 'Convoy Guard', profile: 'builtin-ai-mist-sentinel', visual: 'archer', role: 'controller', count: 2, hpPct: 80, statPct: 90, spoils: 30, situation: 'The convoy turns to fight.' })] },
        { title: 'The Ford', foes: [
            foe({ key: 'ford-ambush', name: 'Ford Ambusher', profile: 'builtin-ai-shadow-weaver', visual: 'nightblade', role: 'skirmisher', count: 2, hpPct: 80, statPct: 90, spoils: 30, situation: 'They come up out of the water.' }),
            foe({ key: 'ford-wardens', name: 'Ford Warden', profile: 'builtin-ai-rogue-ninja', visual: 'bandit', role: 'bruiser', count: 2, hpPct: 85, statPct: 95, spoils: 35, situation: 'The wardens hold the crossing.' }),
        ] },
    ],
    champion: foe({ key: 'champion', name: 'Sabaki of the Ford', profile: 'builtin-ai-shadow-weaver', visual: 'coast-boss-relay-ford', role: 'skirmisher', count: 1, hpPct: 180, statPct: 110, spoils: 90, situation: 'Sabaki keeps the ford for whoever pays. Today nobody has paid him to let you across.' }),
    freightEscort: foe({ key: 'freight-escort', name: 'Watch Outrider', profile: 'builtin-ai-mist-sentinel', visual: 'archer', role: 'controller', count: 2, hpPct: 80, statPct: 90, spoils: 0, situation: 'Two Watch outriders ride the back road for anyone who would skip the checkpoint.' }),
};

/**
 * The other four (plan 9, Phase 5). Each gate was painted in Wave 3 with three
 * act floors. Hagino's travelling shop goes with every expedition. Counts, shares
 * and Spoils owner-approved 2026-12-07; the champions' names 2026-12-09.
 */
export const EMPTIED_GARRISON: CoastExpeditionDef = {
    id: 'emptied-garrison',
    name: 'The Emptied Garrison',
    sector: 107,
    region: 1,
    gateSite: 'saltstair-gate-107',
    keeper: 'Hagino',
    requiresQuest: { id: 'crossing-war-1', name: 'The Crossing War I' },
    routes: {
        intercept: {
            name: 'Take the breach quietly',
            detail: 'Beat the sentry at the breach before he lights the signal. The barracks will still be asleep when you reach them.',
            foes: [foe({ key: 'breach-sentry', name: 'Breach Sentry', profile: 'builtin-ai-mist-sentinel', visual: 'archer', role: 'artillery', count: 1, hpPct: 95, statPct: 95, spoils: 30, situation: 'The sentry has a torch in one hand and the signal pyre at his back.' })],
            pouch: true,
        },
        follow: {
            name: 'Let the signal burn',
            detail: 'Let him light it and fight the men who answer. Their muster chest is worth having, but the barracks will be ready.',
            foes: [
                foe({ key: 'muster-1', name: 'Garrison Picket', profile: 'builtin-ai-rogue-ninja', visual: 'bandit', role: 'skirmisher', count: 1, hpPct: 75, statPct: 85, spoils: 15, situation: 'The first answer to the signal comes running.' }),
                foe({ key: 'muster-2', name: 'Muster Guard', profile: 'builtin-ai-rogue-ninja', visual: 'blocker', role: 'vanguard', count: 2, hpPct: 70, statPct: 80, spoils: 20, situation: 'Two guards stand over the muster chest.' }),
            ],
            bonusSpoils: 40,
        },
        third: {
            name: 'Go in by the drain',
            detail: 'The Nameless kept the old drain plans. Come up inside the walls and beat the men at the gatehouse, and the barracks never hear a thing.',
            foes: [foe({ key: 'gatehouse', name: 'Gatehouse Watch', profile: 'builtin-ai-frost-sealer', visual: 'acolyte', role: 'controller', count: 2, hpPct: 75, statPct: 85, spoils: 35, situation: 'The gatehouse watch were looking out, not in.' })],
            pouch: true,
            pledge: 'nameless',
        },
    },
    hazard: foe({ key: 'hazard', name: 'Barracks Alarm Squad', profile: 'builtin-ai-rogue-ninja', visual: 'bandit', role: 'bruiser', count: 2, hpPct: 65, statPct: 80, spoils: 15, situation: 'The signal woke the barracks, and a squad meets you at the door.' }),
    acts: [
        { title: 'The Barracks Row', foes: [foe({ key: 'barracks', name: 'Garrison Regular', profile: 'builtin-ai-rogue-ninja', visual: 'blocker', role: 'vanguard', count: 2, hpPct: 80, statPct: 90, spoils: 30, situation: 'The regulars form up between the bunkhouses.' })] },
        { title: 'The Keep Stair', foes: [
            foe({ key: 'stair-archers', name: 'Stair Archer', profile: 'builtin-ai-mist-sentinel', visual: 'archer', role: 'artillery', count: 2, hpPct: 80, statPct: 90, spoils: 30, situation: 'Archers hold the turn of the stair.' }),
            foe({ key: 'keep-guard', name: 'Keep Guard', profile: 'builtin-ai-ember-duelist', visual: 'brute', role: 'bruiser', count: 2, hpPct: 85, statPct: 95, spoils: 35, situation: 'The keep guard bar the last door.' }),
        ] },
    ],
    champion: foe({ key: 'champion', name: 'Commander Tsurugi', profile: 'builtin-ai-ember-duelist', visual: 'coast-boss-emptied-garrison', role: 'boss', count: 1, hpPct: 180, statPct: 110, spoils: 90, situation: 'Tsurugi held this garrison when the war emptied it. He has not stopped holding it.' }),
    freightEscort: foe({ key: 'freight-escort', name: 'Watch Outrider', profile: 'builtin-ai-mist-sentinel', visual: 'archer', role: 'controller', count: 2, hpPct: 80, statPct: 90, spoils: 0, situation: 'Two Watch outriders ride the back road for anyone who would skip the checkpoint.' }),
};

export const ANTLER_RUN: CoastExpeditionDef = {
    id: 'antler-run',
    name: 'Antler Run',
    sector: 121,
    region: 3,
    gateSite: 'briarwood-gate-121',
    keeper: 'Hagino',
    routes: {
        intercept: {
            name: 'Cut off the poacher',
            detail: 'A poacher is carrying the shrine key out of the forest. Beat him on the trail and the shrine opens without a fight at its door.',
            foes: [foe({ key: 'poacher', name: 'Antler Poacher', profile: 'builtin-ai-shadow-weaver', visual: 'nightblade', role: 'skirmisher', count: 1, hpPct: 95, statPct: 95, spoils: 30, situation: 'The poacher drops his pack and draws.' })],
            pouch: true,
        },
        follow: {
            name: 'Track him to his camp',
            detail: 'Let him lead you to the camp where the hunters keep their take. The haul is bigger, but the shrine guards will be waiting.',
            foes: [
                foe({ key: 'camp-1', name: 'Hunter\'s Lookout', profile: 'builtin-ai-mist-sentinel', visual: 'archer', role: 'artillery', count: 1, hpPct: 75, statPct: 85, spoils: 15, situation: 'A lookout in the branches spots you.' }),
                foe({ key: 'camp-2', name: 'Camp Hunter', profile: 'builtin-ai-rogue-ninja', visual: 'bandit', role: 'bruiser', count: 2, hpPct: 70, statPct: 80, spoils: 20, situation: 'Two hunters stand up from the fire.' }),
            ],
            bonusSpoils: 40,
        },
        third: {
            name: 'Take the deer path',
            detail: 'The Nameless know a path the deer use. Reach the shrine first and beat its keepers, and the key is yours without a chase.',
            foes: [foe({ key: 'shrine-keepers', name: 'Shrine Keeper', profile: 'builtin-ai-frost-sealer', visual: 'acolyte', role: 'controller', count: 2, hpPct: 75, statPct: 85, spoils: 35, situation: 'The shrine keepers did not expect anyone by the deer path.' })],
            pouch: true,
            pledge: 'nameless',
        },
    },
    hazard: foe({ key: 'hazard', name: 'Snare Setters', profile: 'builtin-ai-rogue-ninja', visual: 'bandit', role: 'bruiser', count: 2, hpPct: 65, statPct: 80, spoils: 15, situation: 'The shrine path is strung with snares, and the men who set them are close.' }),
    acts: [
        { title: 'The Antler Shrine', foes: [foe({ key: 'shrine-guard', name: 'Antler Guard', profile: 'builtin-ai-ember-duelist', visual: 'brute', role: 'bruiser', count: 2, hpPct: 80, statPct: 90, spoils: 30, situation: 'Two guards in antler masks step out from the shrine posts.' })] },
        { title: 'The Wash', foes: [
            foe({ key: 'wash-raiders', name: 'Wash Raider', profile: 'builtin-ai-shadow-weaver', visual: 'nightblade', role: 'skirmisher', count: 2, hpPct: 80, statPct: 90, spoils: 30, situation: 'Raiders wade out of the shallows.' }),
            foe({ key: 'wash-wardens', name: 'Wash Warden', profile: 'builtin-ai-mist-sentinel', visual: 'blocker', role: 'vanguard', count: 2, hpPct: 85, statPct: 95, spoils: 35, situation: 'The wardens hold the stones of the ford.' }),
        ] },
    ],
    champion: foe({ key: 'champion', name: 'Kojika the Stag Mask', profile: 'builtin-ai-rogue-ninja', visual: 'coast-boss-antler-run', role: 'boss', count: 1, hpPct: 180, statPct: 110, spoils: 90, situation: 'Kojika wears the shrine\'s antlers as a crown and calls the whole forest his.' }),
    freightEscort: foe({ key: 'freight-escort', name: 'Watch Outrider', profile: 'builtin-ai-mist-sentinel', visual: 'archer', role: 'controller', count: 2, hpPct: 80, statPct: 90, spoils: 0, situation: 'Two Watch outriders ride the back road for anyone who would skip the checkpoint.' }),
};

export const HORNED_RIM_CLIMB: CoastExpeditionDef = {
    id: 'horned-rim-climb',
    name: 'Horned Rim Climb',
    sector: 131,
    region: 4,
    gateSite: 'whitecrown-gate-131',
    keeper: 'Hagino',
    routes: {
        intercept: {
            name: 'Catch the rope runner',
            detail: 'A runner is taking the climbing ropes up to the ledge crew. Beat him on the scree and the ledge path has no rope trap.',
            foes: [foe({ key: 'rope-runner', name: 'Rope Runner', profile: 'builtin-ai-shadow-weaver', visual: 'nightblade', role: 'skirmisher', count: 1, hpPct: 95, statPct: 95, spoils: 30, situation: 'The runner turns on the loose stone with the rope coils still on his back.' })],
            pouch: true,
        },
        follow: {
            name: 'Climb after him',
            detail: 'Follow him up to the crew\'s stores. The stores are worth taking, but the crew will have the ledge rigged.',
            foes: [
                foe({ key: 'scree-1', name: 'Scree Lookout', profile: 'builtin-ai-mist-sentinel', visual: 'archer', role: 'artillery', count: 1, hpPct: 75, statPct: 85, spoils: 15, situation: 'A lookout shouts from the rocks above.' }),
                foe({ key: 'scree-2', name: 'Stores Guard', profile: 'builtin-ai-rogue-ninja', visual: 'blocker', role: 'vanguard', count: 2, hpPct: 70, statPct: 80, spoils: 20, situation: 'Two guards sit on the supply crates.' }),
            ],
            bonusSpoils: 40,
        },
        third: {
            name: 'Use the goat cut',
            detail: 'The Nameless mapped a cut the goats use. Reach the ledge first and beat the riggers, and the ropes never go up.',
            foes: [foe({ key: 'riggers', name: 'Ledge Rigger', profile: 'builtin-ai-frost-sealer', visual: 'acolyte', role: 'controller', count: 2, hpPct: 75, statPct: 85, spoils: 35, situation: 'The riggers are still tying off when you come over the edge.' })],
            pouch: true,
            pledge: 'nameless',
        },
    },
    hazard: foe({ key: 'hazard', name: 'Rope Trap Crew', profile: 'builtin-ai-rogue-ninja', visual: 'bandit', role: 'bruiser', count: 2, hpPct: 65, statPct: 80, spoils: 15, situation: 'The ledge is rigged to drop, and its crew waits to cut the line.' }),
    acts: [
        { title: 'The Ledge Path', foes: [foe({ key: 'ledge', name: 'Ledge Crew', profile: 'builtin-ai-frost-sealer', visual: 'acolyte', role: 'controller', count: 2, hpPct: 80, statPct: 90, spoils: 30, situation: 'The crew fights where one wrong step is the last.' })] },
        { title: 'The Rim', foes: [
            foe({ key: 'rim-archers', name: 'Rim Archer', profile: 'builtin-ai-mist-sentinel', visual: 'archer', role: 'artillery', count: 2, hpPct: 80, statPct: 90, spoils: 30, situation: 'Archers line the rim against the sky.' }),
            foe({ key: 'rim-guard', name: 'Horned Guard', profile: 'builtin-ai-ember-duelist', visual: 'brute', role: 'bruiser', count: 2, hpPct: 85, statPct: 95, spoils: 35, situation: 'The horned guard close the last of the pass.' }),
        ] },
    ],
    champion: foe({ key: 'champion', name: 'Iwakaze of the Rim', profile: 'builtin-ai-frost-sealer', visual: 'coast-boss-horned-rim-climb', role: 'boss', count: 1, hpPct: 180, statPct: 110, spoils: 90, situation: 'Iwakaze charges a toll for the pass, and he has never let anyone pay it twice.' }),
    freightEscort: foe({ key: 'freight-escort', name: 'Watch Outrider', profile: 'builtin-ai-mist-sentinel', visual: 'archer', role: 'controller', count: 2, hpPct: 80, statPct: 90, spoils: 0, situation: 'Two Watch outriders ride the back road for anyone who would skip the checkpoint.' }),
};

export const KEELROOT_DESCENT: CoastExpeditionDef = {
    id: 'keelroot-descent',
    name: 'Keelroot Descent',
    sector: 147,
    region: 5,
    gateSite: 'hushcrown-gate-147',
    keeper: 'Hagino',
    routes: {
        intercept: {
            name: 'Stop the lantern carrier',
            detail: 'A carrier is taking the only lantern down into the hollow. Beat him in the roots and the hollow\'s watchers stay blind.',
            foes: [foe({ key: 'lantern', name: 'Lantern Carrier', profile: 'builtin-ai-shadow-weaver', visual: 'nightblade', role: 'skirmisher', count: 1, hpPct: 95, statPct: 95, spoils: 30, situation: 'The carrier shields his lantern and backs into the roots.' })],
            pouch: true,
        },
        follow: {
            name: 'Follow the light down',
            detail: 'Let the lantern lead you to the root cellar where the cult keeps its tithes. The tithes are rich, but the hollow will be lit.',
            foes: [
                foe({ key: 'roots-1', name: 'Root Watcher', profile: 'builtin-ai-mist-sentinel', visual: 'archer', role: 'artillery', count: 1, hpPct: 75, statPct: 85, spoils: 15, situation: 'A watcher in the roots calls a warning.' }),
                foe({ key: 'roots-2', name: 'Cellar Guard', profile: 'builtin-ai-rogue-ninja', visual: 'bandit', role: 'bruiser', count: 2, hpPct: 70, statPct: 80, spoils: 20, situation: 'Two guards stand at the cellar mouth.' }),
            ],
            bonusSpoils: 40,
        },
        third: {
            name: 'Come down the old shaft',
            detail: 'The Nameless know where the old shaft comes out. Drop into the hollow ahead of the lantern and beat its keepers in the dark.',
            foes: [foe({ key: 'hollow-keepers', name: 'Hollow Keeper', profile: 'builtin-ai-frost-sealer', visual: 'acolyte', role: 'controller', count: 2, hpPct: 75, statPct: 85, spoils: 35, situation: 'The hollow keepers were waiting for a light, not for you.' })],
            pouch: true,
            pledge: 'nameless',
        },
    },
    hazard: foe({ key: 'hazard', name: 'Lit Hollow Watch', profile: 'builtin-ai-rogue-ninja', visual: 'bandit', role: 'bruiser', count: 2, hpPct: 65, statPct: 80, spoils: 15, situation: 'The lantern reached the hollow, and its watch saw you coming down.' }),
    acts: [
        { title: 'The Hollow', foes: [foe({ key: 'hollow', name: 'Hollow Acolyte', profile: 'builtin-ai-frost-sealer', visual: 'acolyte', role: 'controller', count: 2, hpPct: 80, statPct: 90, spoils: 30, situation: 'Acolytes rise from among the roots.' })] },
        { title: 'The Saddle', foes: [
            foe({ key: 'saddle-blades', name: 'Saddle Blade', profile: 'builtin-ai-shadow-weaver', visual: 'nightblade', role: 'skirmisher', count: 2, hpPct: 80, statPct: 90, spoils: 30, situation: 'Blades come out of the shadow of the saddle.' }),
            foe({ key: 'saddle-guard', name: 'Keelroot Guard', profile: 'builtin-ai-ember-duelist', visual: 'blocker', role: 'vanguard', count: 2, hpPct: 85, statPct: 95, spoils: 35, situation: 'The guard holds the narrow ground of the saddle.' }),
        ] },
    ],
    champion: foe({ key: 'champion', name: 'Mother Nekko', profile: 'builtin-ai-shadow-weaver', visual: 'coast-boss-keelroot-descent', role: 'boss', count: 1, hpPct: 180, statPct: 110, spoils: 90, situation: 'Mother Nekko has lived under the keelroot so long she says the tree answers her.' }),
    freightEscort: foe({ key: 'freight-escort', name: 'Watch Outrider', profile: 'builtin-ai-mist-sentinel', visual: 'archer', role: 'controller', count: 2, hpPct: 80, statPct: 90, spoils: 0, situation: 'Two Watch outriders ride the back road for anyone who would skip the checkpoint.' }),
};

// A plain object, not a built one: the client imports only constants from this file,
// and with no call here the bundler drops the whole table and its text from the client.
export const COAST_EXPEDITIONS: Readonly<Record<string, CoastExpeditionDef>> = {
    [EMPTIED_GARRISON.id]: EMPTIED_GARRISON,
    [RELAY_FORD.id]: RELAY_FORD,
    [ANTLER_RUN.id]: ANTLER_RUN,
    [HORNED_RIM_CLIMB.id]: HORNED_RIM_CLIMB,
    [KEELROOT_DESCENT.id]: KEELROOT_DESCENT,
};

/**
 * Where a run is. `route` and act I come first; a checkpoint follows each act;
 * the shrine stands between act I's checkpoint and act II.
 */
export type CoastExpeditionStage = 'route' | 'act1' | 'check1' | 'detour' | 'shrine' | 'act2' | 'check2' | 'act3' | 'check3' | 'champion' | 'over';

/** The fights of a stage, in order, for a run that took `route` and holds the pouch or not. */
export function coastExpeditionFoes(def: CoastExpeditionDef, stage: CoastExpeditionStage, route: CoastExpeditionRoute | undefined): readonly CoastExpeditionFoe[] {
    if (stage === 'act1') return route ? def.routes[route].foes : [];
    if (stage === 'detour') return [def.freightEscort];
    if (stage === 'act2') return [...(route && def.routes[route].pouch ? [] : [def.hazard]), ...def.acts[0].foes];
    if (stage === 'act3') return def.acts[1].foes;
    if (stage === 'champion') return [def.champion];
    return [];
}

/** The stage after a stage's last fight is won. */
export const COAST_NEXT_STAGE: Readonly<Partial<Record<CoastExpeditionStage, CoastExpeditionStage>>> = {
    act1: 'check1', detour: 'check1', act2: 'check2', act3: 'check3', champion: 'over',
};
/** The stage a checkpoint's "go on" leads to. */
export const COAST_CONTINUE_STAGE: Readonly<Partial<Record<CoastExpeditionStage, CoastExpeditionStage>>> = {
    check1: 'shrine', check2: 'act3', check3: 'champion',
};

// ─── the shrine ─────────────────────────────────────────────────────────────

export type CoastBoonId = 'tidewater-vigor' | 'reed-edge' | 'salt-skin' | 'deep-breath' | 'ford-runner' | 'second-wind';
export interface CoastBoon { id: CoastBoonId; name: string; detail: string }

/**
 * Numbers owner-approved 2026-12-07: shrine boons, worded for the coast. Each acts on
 * the party's fighters in every fight left in the run, and ends with the run.
 */
export const COAST_BOONS: readonly CoastBoon[] = [
    { id: 'tidewater-vigor', name: 'Tidewater Vigor', detail: '+12% max health in every fight.' },
    { id: 'reed-edge', name: 'Reed Edge', detail: '+8% to every offensive stat.' },
    { id: 'salt-skin', name: 'Salt Skin', detail: '+10% to every defense stat.' },
    { id: 'deep-breath', name: 'Deep Breath', detail: '+20% max chakra and stamina.' },
    { id: 'ford-runner', name: 'Ford Runner', detail: '+10% speed.' },
    { id: 'second-wind', name: 'Second Wind', detail: 'Restore 30% of your health now.' },
];
export const COAST_SHRINE_OFFERS = 3;
export const COAST_SHRINE_REVEAL = 2;
/** What "reveal more" costs, in Spoils, once per shrine. */
export const COAST_SHRINE_REVEAL_SPOILS = 10;
export const COAST_SECOND_WIND_PCT = 30;
export const COAST_BOON_PCT = { vigorHp: 12, edgeOffense: 8, skinDefense: 10, breathPools: 20, runnerSpeed: 10 } as const;

/** The school favour: a smaller boon on the stat line of the player's own fighting school. */
export const COAST_SCHOOL_FAVOUR_PCT = 12;

// ─── Hagino's travelling shop ───────────────────────────────────────────────

export type CoastShopItemId = 'field-dressing' | 'full-mend';
export interface CoastShopItem { id: CoastShopItemId; name: string; detail: string; spoils: number; healPct: number; perRun: number }

/** Owner-approved 2026-12-07. Spent from the party's unbanked Spoils, at a checkpoint. */
export const COAST_SHOP: readonly CoastShopItem[] = [
    { id: 'field-dressing', name: 'Field dressing', detail: 'Restore 35% of every fighter\'s health.', spoils: 15, healPct: 35, perRun: 2 },
    { id: 'full-mend', name: 'Full mend', detail: 'Restore every fighter to full health.', spoils: 35, healPct: 100, perRun: 1 },
];

// ─── banking ────────────────────────────────────────────────────────────────

/** banked Spoils pay this many Tide Coins each, to every member. */
export const COAST_TIDE_COINS_PER_SPOIL = 1;
/** and this share of them as standing with the member's pledged faction. */
export const COAST_STANDING_PER_SPOILS = 4;
/** The most one run can pay a member, whatever happens. */
export const COAST_EXPEDITION_TIDE_COINS_MAX = 1_000;

export function coastBankPayout(spoils: number): { tideCoins: number; standing: number } {
    const whole = Math.max(0, Math.floor(Number(spoils) || 0));
    return {
        tideCoins: Math.min(COAST_EXPEDITION_TIDE_COINS_MAX, whole * COAST_TIDE_COINS_PER_SPOIL),
        standing: Math.floor(whole / COAST_STANDING_PER_SPOILS),
    };
}

// ─── Contraband freight (Black Veil faction action, plan 7) ────────────────

/**
 * Numbers owner-approved 2026-12-07: one freight slot a run, loaded before the first
 * checkpoint for Tide Coins. At the first checkpoint the freight passes the
 * Watch: straight through (a 1-in-3 seizure roll on the server, the chance the
 * player is shown) or round by the back road (an escort fight, no inspection).
 * Seized or lost, it pays nothing; delivered, it pays the loader at once.
 */
export const COAST_FREIGHT_COST = 60;
export const COAST_FREIGHT_PAYOUT = 150;
export const COAST_FREIGHT_SEIZE_ONE_IN = 3;
/** Stages where freight can still be loaded: before the first checkpoint is reached. */
export const COAST_FREIGHT_LOAD_STAGES: readonly CoastExpeditionStage[] = ['route', 'act1'];
export type CoastFreightWay = 'direct' | 'detour';
export type CoastFreightResult = 'delivered' | 'seized' | 'lost';

/** The level a run's enemies fight at: the highest in the party, never below the region's floor. */
export function coastExpeditionLevel(levels: readonly number[], regionLow: number): number {
    const top = Math.max(1, ...levels.map((level) => Math.floor(Number(level) || 1)));
    return Math.max(regionLow, Math.min(100, top));
}
