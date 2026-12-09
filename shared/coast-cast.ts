/*
 * The cast of the quest lines: who the player meets and fights.
 *
 * On the sector map (owner ruling, 2026-11-18), each character
 * wears a world model the game already has, under a new name and in a new
 * role. `model` is the model's file name in
 * shinobij.client/src/data/sector-models/. Scene and fight cutouts are listed in coast-cast-portraits.ts.
 *
 * The game has about thirty generic models and the coast has more named people
 * than that. So a face can be worn twice, by the plan's own rule: never by two
 * named characters who are met in the same sector, and never by two keepers
 * (shared/coast-cast.test.ts).
 *
 * Only generic models are recast: wanderer archetypes, patrols and bandits.
 * Story characters, the Cinderhold NPCs and the First Pact cast are never
 * reused, because players know those faces by name. The one exception is the
 * Wandering Sage, who appears as himself.
 *
 * Names settled 2026-11-20 (the owner asked for them to be decided for the
 * game and its players). Each is a plain word for the character's work or
 * place, in the same register as the coast's own place names.
 */

import { COAST_CAST_NAMES } from './coast-cast-portraits.js';

export { COAST_CAST_PORTRAITS, coastBrokerPortrait, coastCastPortrait } from './coast-cast-portraits.js';

export type CoastCastRole = 'giver' | 'keeper' | 'foe' | 'boss';

export interface CoastCastMember {
    id: string;
    name: string;
    /** What the player is told they are, in a few words. */
    title: string;
    role: CoastCastRole;
    /** An existing world model, by file name without the extension. */
    model: string;
    /** True for the one existing character who appears as himself. */
    existing?: boolean;
}

const member = (id: keyof typeof COAST_CAST_NAMES, title: string, role: CoastCastRole, model: string, existing = false): CoastCastMember =>
    ({ id, name: COAST_CAST_NAMES[id], title, role, model, ...(existing ? { existing: true } : {}) });

export const COAST_CAST: Readonly<Record<string, CoastCastMember>> = Object.fromEntries([
    member('wandering-sage', 'He notices what others walk past', 'giver', 'wandering-sage', true),
    // Home map: The Shuttered Boat.
    // Not "Tomari": the home map already has Toma Reed and Tomoe, and a third name that starts the same reads as one of them.
    member('home-boatwright', 'Boatwright of the Western Piers', 'keeper', 'angler'),
    member('runner-lookout', 'Paid to watch the piers', 'foe', 'world-bandit'),
    member('chart-runner', 'The runner who took the charts', 'boss', 'nightblade'),
    // Saltstair Landing.
    member('slip-boatwright', 'Boatwright of the Saltstair slip', 'giver', 'underground-wayfarer'),
    member('record-keeper', 'Keeper of the Record House', 'keeper', 'courier'),
    member('unmoored-patrol', 'A garrison patrol on the landing trails', 'foe', 'ambush-bandit-2'),
    member('gate-captain', 'Captain of the garrison gate', 'boss', 'bounty-hunter'),
    member('garrison-commander', 'Commander of the Saltstair garrison', 'boss', 'bandit-warlord'),
    // Brackwater Fields.
    member('relay-keeper', 'Keeper of the Reed Relay', 'keeper', 'merchant'),
    member('glasswake-adept', 'The Unmoored adept who holds Glasswake Shelf', 'boss', 'gambler'),
    // Briarwood Deep.
    member('sentinel-warden', 'Warden of the Hollow Sentinel', 'keeper', 'medic'),
    member('leash-tamer', 'Beast tamer of the Leash Garrison', 'boss', 'tracker'),
    // Whitecrown Passes.
    member('assay-keeper', 'Assayer of the Ember Assay House', 'keeper', 'rival-miner'),
    member('rime-warden', 'Warden of the Rime Gate', 'boss', 'patrol'),
    // Hushcrown Heights: the last ward, and the one the Unmoored answer to.
    member('twin-warden', 'Warden of the Double Watch', 'boss', 'nightblade'),
    member('crown-guard', 'Walks the Unheard March', 'foe', 'underground-patrol'),
    member('unmoored-leader', 'The one the Unmoored answer to, written on no roll', 'boss', 'scarred-nemesis'),
    // Raise the Clan Gate: the three the Unmoored send against a clan's founding ground.
    member('plot-reeve', 'Unmoored reeve of the founding ground', 'boss', 'bounty-hunter'),
    member('hall-burner', 'Sent to burn what the clans raise', 'boss', 'tracker'),
    member('raid-captain', 'Captain of the raid on the Landings', 'boss', 'bandit-warlord'),
    // The Boatwright's Tools: the three who keep a village hull from being built.
    member('slip-wrecker', 'Wrecker of Needle Shoal', 'boss', 'ambush-bandit-3'),
    member('pitch-warden', 'She burns the drift at Pitchwrack Strand', 'boss', 'underground-bandit'),
    member('keel-reaver', 'He cuts every keel timber before it is grown', 'boss', 'world-bandit'),
    // The Uncounted: a defector, and the three who keep the Unmoored's rolls.
    member('quay-defector', 'She is on no roll the Unmoored keep', 'keeper', 'underground-medic'),
    member('unmoored-courier', 'Carries sealed word between the garrisons', 'foe', 'ambush-bandit-2'),
    member('quay-warden', 'Warden of the Low Water Quay', 'boss', 'underground-patrol'),
    member('roll-keeper', 'Keeper of the roll in the Sunken Record', 'boss', 'underground-night-ninja'),
    member('pass-captain', 'Toll captain of the Sillward Traverse', 'boss', 'ambush-bandit-2'),
    // Untamed Coast: a keeper of the tracks, and three beasts no one has brought to heel.
    member('trace-keeper', 'Keeper of the Hound Trace', 'keeper', 'pilgrim'),
    member('brinejaw', 'The hound that goes to ground in the sea smoke', 'boss', 'hollow-hound'),
    member('thornmother', 'She runs the Briarwood pack', 'boss', 'riftspawn'),
    member('whitemane', 'The rime-plated fox of the Listening Saddle', 'boss', 'ember-fox'),
    // The Folded Cut: the Black Veil's broker, and the Watch officer who seizes what she moves.
    // Kakeya's face is the adept's, who is only ever met at Glasswake Shelf (114), never in the Folded Cut.
    member('veil-gambler', 'Black Veil broker at the Smugglers’ Den', 'keeper', 'gambler'),
    member('seizure-captain', 'Seizure captain of the Watch checkpoint', 'boss', 'patrol'),
].map(entry => [entry.id, entry]));

export function coastCastMember(id: unknown): CoastCastMember | undefined {
    return typeof id === 'string' && Object.hasOwn(COAST_CAST, id) ? COAST_CAST[id] : undefined;
}

/**
 * Models that must never be given to a new character: named story cast and
 * named quest characters players already know. A recast of any of these would
 * read as that person turning up under a false name.
 */
export const RESERVED_CAST_MODELS: readonly string[] = [
    'elder-mori', 'elder-sova', 'elder-vanta', 'captain-yura', 'mira-volt', 'nyx', 'toma-reed', 'kite-harrow',
    'shade-master-iro', 'chronicle-scribe', 'pet-mentor-tomoe', 'tsukika', 'nemesis',
    'starter-one', 'starter-two',
];
