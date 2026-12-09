/*
 * The Warlord trials and the Throne of Exiles (docs/coast-of-exiles-plan.md,
 * section 11; Phase 7).
 *
 * All five territory stamps open the three trials, in any order. All three
 * trials cleared open the Throne. Each is played on the expedition engine
 * (api/coast/_expedition.ts): a route, two acts, the shrine and Hagino's shop,
 * then the boss. Spoils are earned as on an expedition, but only to spend at the
 * shop or the shrine during the run. A trial cannot be banked and pays no
 * Tide Coins or standing, so it does not count against the day's expedition and
 * can be retried at once.
 *
 * What a trial gives is its first clear: a title, written to the server-owned
 * title vault. The emblems and the Warlord's Regalia wait for their art; the
 * clear is recorded on the Warlord row (api/coast/_warlord.ts) so they can be
 * given to everyone who has already earned them once the art is admitted.
 *
 * Names and titles owner-approved 2026-12-09. The strength numbers are DRAFT. The four bosses
 * fight with existing kits and are drawn with existing sprites until their
 * portraits and battle sprites are painted.
 */
import type { CoastExpeditionDef, CoastExpeditionFoe } from './coast-expeditions.js';

/** Paid once with a trial's badge, on its first clear (owner 2026-12-09). The Throne pays none. */
export const COAST_TRIAL_CLEAR_RYO = 2_000;
/** Trials are fought at the coast's ceiling. */
export const COAST_TRIAL_LEVEL = 100;

export type CoastTrialId = 'shattered-standard' | 'nameless-hunt' | 'black-covenant';
export type CoastWarlordRunId = CoastTrialId | 'throne-of-exiles';

export interface CoastWarlordRunDef extends CoastExpeditionDef {
    id: CoastWarlordRunId;
    /** The title its first clear writes to the title vault. */
    title: string;
    /** The achievement its clear earns (shared/coast-quest-badges.json), painted in public/badges. */
    badge: string;
}

const foe = (value: CoastExpeditionFoe) => value;
const OUTRIDER = foe({ key: 'freight-escort', name: 'Watch Outrider', profile: 'builtin-ai-mist-sentinel', visual: 'archer', role: 'controller', count: 2, hpPct: 80, statPct: 90, spoils: 0, situation: 'No freight is carried on a trial.' });

export const SHATTERED_STANDARD: CoastWarlordRunDef = {
    id: 'shattered-standard',
    name: 'The Shattered Standard',
    title: 'Standard Sunderer',
    sector: 143,
    region: 5,
    gateSite: 'hushcrown-trial-143',
    badge: 'coast-trial-shattered-standard-v1',
    keeper: 'Hagino',
    routes: {
        intercept: {
            name: 'Take the breach head on',
            detail: 'Go straight at the breach before the marshal\'s line closes it. Beat the standard bearer and his line never forms.',
            foes: [foe({ key: 'bearer', name: 'Standard Bearer', profile: 'builtin-ai-ember-duelist', visual: 'blocker', role: 'vanguard', count: 1, hpPct: 110, statPct: 105, spoils: 30, situation: 'The bearer plants the broken standard and dares you to take it.' })],
            pouch: true,
        },
        follow: {
            name: 'Work round by the seam',
            detail: 'Follow the silver seam round the ridge and come at the breach from above. The line will be formed and waiting.',
            foes: [
                foe({ key: 'seam-1', name: 'Seam Picket', profile: 'builtin-ai-mist-sentinel', visual: 'archer', role: 'artillery', count: 2, hpPct: 85, statPct: 95, spoils: 20, situation: 'Pickets on the seam turn their bows on you.' }),
                foe({ key: 'seam-2', name: 'Ridge Pike', profile: 'builtin-ai-rogue-ninja', visual: 'bandit', role: 'bruiser', count: 2, hpPct: 85, statPct: 95, spoils: 20, situation: 'Two pikemen hold the top of the ridge.' }),
            ],
        },
        third: {
            name: 'Cut the bearer\'s escort',
            detail: 'The Nameless know which of the marshal\'s men were struck off his roll. Reach the escort first and the standard falls without a fight at the breach.',
            foes: [foe({ key: 'escort', name: 'Struck Escort', profile: 'builtin-ai-shadow-weaver', visual: 'nightblade', role: 'skirmisher', count: 2, hpPct: 90, statPct: 100, spoils: 30, situation: 'The escort were waiting for the bearer, not for you.' })],
            pouch: true,
            pledge: 'nameless',
        },
    },
    hazard: foe({ key: 'hazard', name: 'Formed Line', profile: 'builtin-ai-ember-duelist', visual: 'blocker', role: 'vanguard', count: 2, hpPct: 80, statPct: 95, spoils: 15, situation: 'The marshal\'s line has formed across the breach.' }),
    acts: [
        { title: 'The Breach', foes: [foe({ key: 'breach', name: 'Breach Guard', profile: 'builtin-ai-ember-duelist', visual: 'blocker', role: 'vanguard', count: 2, hpPct: 95, statPct: 100, spoils: 30, situation: 'The breach guard lock shields.' })] },
        { title: 'The Muster', foes: [
            foe({ key: 'muster-archers', name: 'Muster Archer', profile: 'builtin-ai-mist-sentinel', visual: 'archer', role: 'artillery', count: 2, hpPct: 90, statPct: 100, spoils: 30, situation: 'Archers loose from the muster ground.' }),
            foe({ key: 'muster-blades', name: 'Marshal\'s Blade', profile: 'builtin-ai-shadow-weaver', visual: 'nightblade', role: 'skirmisher', count: 2, hpPct: 95, statPct: 105, spoils: 35, situation: 'The marshal\'s own blades step forward.' }),
        ] },
    ],
    champion: foe({ key: 'champion', name: 'The Iron Marshal', profile: 'builtin-ai-ember-duelist', visual: 'coast-boss-shattered-standard', role: 'boss', count: 1, hpPct: 230, statPct: 120, spoils: 0, situation: 'The Iron Marshal led an army off this coast once. He has kept its standard, and every man still under it.' }),
    freightEscort: OUTRIDER,
};

export const NAMELESS_HUNT: CoastWarlordRunDef = {
    id: 'nameless-hunt',
    name: 'The Nameless Hunt',
    title: 'Bellward Hunter',
    sector: 141,
    region: 5,
    gateSite: 'hushcrown-trial-141',
    badge: 'coast-trial-nameless-hunt-v1',
    keeper: 'Hagino',
    routes: {
        intercept: {
            name: 'Silence the bell ringer',
            detail: 'Every toll of the bell brings the hunt closer. Reach the ringer before the second toll and the pack runs blind.',
            foes: [foe({ key: 'ringer', name: 'Bell Ringer', profile: 'builtin-ai-frost-sealer', visual: 'acolyte', role: 'controller', count: 1, hpPct: 110, statPct: 105, spoils: 30, situation: 'The ringer has his hand on the rope.' })],
            pouch: true,
        },
        follow: {
            name: 'Let the bell toll',
            detail: 'Let it ring and follow the pack it calls. They lead you to the Fang\'s den, but they know you are coming.',
            foes: [
                foe({ key: 'pack-1', name: 'Bellroot Hound Keeper', profile: 'builtin-ai-rogue-ninja', visual: 'ravager', role: 'bruiser', count: 2, hpPct: 85, statPct: 95, spoils: 20, situation: 'The hound keepers turn on the trail behind them.' }),
                foe({ key: 'pack-2', name: 'Verge Stalker', profile: 'builtin-ai-shadow-weaver', visual: 'nightblade', role: 'skirmisher', count: 2, hpPct: 85, statPct: 95, spoils: 20, situation: 'Stalkers come out of the long grass.' }),
            ],
        },
        third: {
            name: 'Answer the bell yourself',
            detail: 'The Nameless rang this bell for the ones struck off the roll. Ring their answer and the hunt mistakes you for its own.',
            foes: [foe({ key: 'witnesses', name: 'Hunt Witness', profile: 'builtin-ai-mist-sentinel', visual: 'archer', role: 'controller', count: 2, hpPct: 90, statPct: 100, spoils: 30, situation: 'Two witnesses hear the answer and know it is false.' })],
            pouch: true,
            pledge: 'nameless',
        },
    },
    hazard: foe({ key: 'hazard', name: 'Called Pack', profile: 'builtin-ai-rogue-ninja', visual: 'ravager', role: 'bruiser', count: 2, hpPct: 80, statPct: 95, spoils: 15, situation: 'The bell has called the pack down on you.' }),
    acts: [
        { title: 'The Verge', foes: [foe({ key: 'verge', name: 'Verge Hunter', profile: 'builtin-ai-shadow-weaver', visual: 'nightblade', role: 'skirmisher', count: 2, hpPct: 95, statPct: 100, spoils: 30, situation: 'The hunters close from both sides of the verge.' })] },
        { title: 'The Den', foes: [
            foe({ key: 'den-keepers', name: 'Den Keeper', profile: 'builtin-ai-frost-sealer', visual: 'acolyte', role: 'controller', count: 2, hpPct: 90, statPct: 100, spoils: 30, situation: 'The den keepers raise a ward across the mouth of the den.' }),
            foe({ key: 'den-hounds', name: 'Fang\'s Hound Master', profile: 'builtin-ai-rogue-ninja', visual: 'ravager', role: 'bruiser', count: 2, hpPct: 95, statPct: 105, spoils: 35, situation: 'The hound masters loose everything they have.' }),
        ] },
    ],
    champion: foe({ key: 'champion', name: 'The Phantom Fang', profile: 'builtin-ai-shadow-weaver', visual: 'coast-boss-nameless-hunt', role: 'boss', count: 1, hpPct: 230, statPct: 120, spoils: 0, situation: 'The Phantom Fang hunts whatever the bell names. Tonight it named you.' }),
    freightEscort: OUTRIDER,
};

export const BLACK_COVENANT: CoastWarlordRunDef = {
    id: 'black-covenant',
    name: 'The Black Covenant',
    title: 'Oathless',
    sector: 145,
    region: 5,
    gateSite: 'hushcrown-trial-145',
    badge: 'coast-trial-black-covenant-v1',
    keeper: 'Hagino',
    routes: {
        intercept: {
            name: 'Stop the oath carrier',
            detail: 'A carrier brings the covenant\'s oath to the pool to be sworn. Take it from him and the pool has nothing to bind.',
            foes: [foe({ key: 'oath', name: 'Oath Carrier', profile: 'builtin-ai-shadow-weaver', visual: 'nightblade', role: 'skirmisher', count: 1, hpPct: 110, statPct: 105, spoils: 30, situation: 'The carrier holds the oath to his chest and runs.' })],
            pouch: true,
        },
        follow: {
            name: 'Watch the oath sworn',
            detail: 'Let it be sworn and follow the ones who swore it. They lead you to the arbiter, bound and ready.',
            foes: [
                foe({ key: 'sworn-1', name: 'Sworn Watch', profile: 'builtin-ai-mist-sentinel', visual: 'archer', role: 'artillery', count: 2, hpPct: 85, statPct: 95, spoils: 20, situation: 'The sworn watch see you at the water\'s edge.' }),
                foe({ key: 'sworn-2', name: 'Sworn Blade', profile: 'builtin-ai-ember-duelist', visual: 'blocker', role: 'vanguard', count: 2, hpPct: 85, statPct: 95, spoils: 20, situation: 'Two sworn blades stand on the shelf.' }),
            ],
        },
        third: {
            name: 'Unsign the covenant',
            detail: 'The Nameless keep the names the covenant struck out. Read them over the pool and its keepers come to stop you, not the carrier.',
            foes: [foe({ key: 'pool-keepers', name: 'Pool Keeper', profile: 'builtin-ai-frost-sealer', visual: 'acolyte', role: 'controller', count: 2, hpPct: 90, statPct: 100, spoils: 30, situation: 'The pool keepers rise out of the still water.' })],
            pouch: true,
            pledge: 'nameless',
        },
    },
    hazard: foe({ key: 'hazard', name: 'Bound Guard', profile: 'builtin-ai-ember-duelist', visual: 'blocker', role: 'vanguard', count: 2, hpPct: 80, statPct: 95, spoils: 15, situation: 'The oath was sworn, and its guard is bound to it.' }),
    acts: [
        { title: 'The Shelf', foes: [foe({ key: 'shelf', name: 'Shelf Warden', profile: 'builtin-ai-frost-sealer', visual: 'acolyte', role: 'controller', count: 2, hpPct: 95, statPct: 100, spoils: 30, situation: 'Wardens hold the stillwater shelf.' })] },
        { title: 'The Second Sky', foes: [
            foe({ key: 'sky-blades', name: 'Covenant Blade', profile: 'builtin-ai-shadow-weaver', visual: 'nightblade', role: 'skirmisher', count: 2, hpPct: 90, statPct: 100, spoils: 30, situation: 'Blades step out of the sky the pool reflects.' }),
            foe({ key: 'sky-guard', name: 'Arbiter\'s Guard', profile: 'builtin-ai-ember-duelist', visual: 'blocker', role: 'vanguard', count: 2, hpPct: 95, statPct: 105, spoils: 35, situation: 'The arbiter\'s own guard bar the way.' }),
        ] },
    ],
    champion: foe({ key: 'champion', name: 'The Dusk Arbiter', profile: 'builtin-ai-frost-sealer', visual: 'coast-boss-black-covenant', role: 'boss', count: 1, hpPct: 230, statPct: 120, spoils: 0, situation: 'The Dusk Arbiter judges every oath sworn at the pool. You have sworn none.' }),
    freightEscort: OUTRIDER,
};

/** The Throne of Exiles: open once all three trials are cleared, and only after The Crossing War V. */
export const THRONE_OF_EXILES: CoastWarlordRunDef = {
    id: 'throne-of-exiles',
    name: 'The Throne of Exiles',
    title: 'Conqueror of Exiles',
    sector: 150,
    region: 5,
    gateSite: 'hushcrown-throne-150',
    badge: 'coast-throne-v1',
    keeper: 'Hagino',
    requiresQuest: { id: 'crossing-war-5', name: 'The Crossing War V' },
    routes: {
        intercept: {
            name: 'Take the gate stair',
            detail: 'Climb straight up the gate stair before the crown\'s guard can turn out.',
            foes: [foe({ key: 'stair', name: 'Stair Guard', profile: 'builtin-ai-ember-duelist', visual: 'blocker', role: 'vanguard', count: 2, hpPct: 100, statPct: 105, spoils: 30, situation: 'The stair guard turn out half dressed and fully armed.' })],
            pouch: true,
        },
        follow: {
            name: 'Come in by the cistern',
            detail: 'Go in under the walls by the old cistern. The crown will be awake when you come up.',
            foes: [
                foe({ key: 'cistern-1', name: 'Cistern Watch', profile: 'builtin-ai-mist-sentinel', visual: 'archer', role: 'artillery', count: 2, hpPct: 90, statPct: 100, spoils: 20, situation: 'The cistern watch hear you in the water.' }),
                foe({ key: 'cistern-2', name: 'Undercroft Blade', profile: 'builtin-ai-shadow-weaver', visual: 'nightblade', role: 'skirmisher', count: 2, hpPct: 90, statPct: 100, spoils: 20, situation: 'Blades wait in the undercroft.' }),
            ],
        },
        third: {
            name: 'Walk in on the roll',
            detail: 'The Nameless have the crown\'s roll. Walk in under a name on it, and only its keepers can tell you are not who it says.',
            foes: [foe({ key: 'roll-keepers', name: 'Roll Keeper', profile: 'builtin-ai-frost-sealer', visual: 'acolyte', role: 'controller', count: 2, hpPct: 95, statPct: 105, spoils: 30, situation: 'The roll keepers read the name and look up at you.' })],
            pouch: true,
            pledge: 'nameless',
        },
    },
    hazard: foe({ key: 'hazard', name: 'Turned Out Guard', profile: 'builtin-ai-ember-duelist', visual: 'blocker', role: 'vanguard', count: 2, hpPct: 85, statPct: 100, spoils: 15, situation: 'The whole guard has turned out.' }),
    acts: [
        { title: 'The Crown Wall', foes: [foe({ key: 'wall', name: 'Crown Wall Archer', profile: 'builtin-ai-mist-sentinel', visual: 'archer', role: 'artillery', count: 3, hpPct: 90, statPct: 100, spoils: 30, situation: 'Archers line the crown wall.' })] },
        { title: 'The Throne Hall', foes: [
            foe({ key: 'hall-wardens', name: 'Throne Warden', profile: 'builtin-ai-frost-sealer', visual: 'acolyte', role: 'controller', count: 2, hpPct: 100, statPct: 105, spoils: 35, situation: 'The wardens seal the hall doors behind you.' }),
            foe({ key: 'hall-champions', name: 'Warlord\'s Sworn', profile: 'builtin-ai-ember-duelist', visual: 'warden', role: 'vanguard', count: 2, hpPct: 100, statPct: 110, spoils: 35, situation: 'The warlord\'s sworn stand before the throne.' }),
        ] },
    ],
    champion: foe({ key: 'champion', name: 'The Warlord\'s Champion', profile: 'builtin-ai-ember-duelist', visual: 'coast-boss-throne-of-exiles', role: 'boss', count: 1, hpPct: 280, statPct: 125, spoils: 0, situation: 'The Warlord\'s Champion has sat in the throne so long that the exiles think he is the warlord. He means to keep it that way.' }),
    freightEscort: OUTRIDER,
};

export const COAST_TRIALS: Readonly<Record<CoastTrialId, CoastWarlordRunDef>> = {
    'shattered-standard': SHATTERED_STANDARD,
    'nameless-hunt': NAMELESS_HUNT,
    'black-covenant': BLACK_COVENANT,
};

export const COAST_WARLORD_RUNS: Readonly<Record<string, CoastWarlordRunDef>> = Object.fromEntries(
    [SHATTERED_STANDARD, NAMELESS_HUNT, BLACK_COVENANT, THRONE_OF_EXILES].map((def) => [def.id, def]),
);

export const COAST_TRIAL_IDS = Object.keys(COAST_TRIALS) as CoastTrialId[];

/** Every title a trial or the Throne grants, for the title registry. */
export const COAST_WARLORD_TITLES: readonly string[] = Object.values(COAST_WARLORD_RUNS).map((def) => def.title);

export const isCoastWarlordRun = (id: string): boolean => Object.hasOwn(COAST_WARLORD_RUNS, id);
