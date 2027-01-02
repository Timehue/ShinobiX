import type { Pet, PetTrait } from '../_pet-sim/pet-types.js';
import { PET_CATALOG } from '../pet/_catalog.js';
import { journeyEncounter, journeyOpponentCount } from '../../shared/first-pact-journey.js';
import { JourneyError } from './_journey-party.js';

/** `level` is counted from the encounter's own level. */
type Slot = { id: string; level: number; trait?: PetTrait; gear?: string };
/** One stat budget for each size of party, from one companion to six. */
type Budgets = [number, number, number, number, number, number];
export type KeeperTeam = {
    /** For the road fight, and for Hard and Unbroken replays at level 100. A small party meets an easier
     * team, and nobody should win less often for bringing one more companion. */
    story: Budgets; hard: Budgets;
    /** The first shrine must open for any starter, so a lone companion's budget follows its element. */
    alone?: Partial<Record<string, number>>;
    leads: [Slot, Slot];
    /** The fifth and sixth. They join only against a party of that size, ahead of the other reserves. */
    extra: [Slot, Slot];
    /** The first of these stays home when the keeper brings three. */
    rest: [Slot, Slot];
};

// Order matters. Reserves enter in this order, and some tactics follow a set lead:
// Leth's marks, Renn's hooks and Oss's calls the lamp.
export const KEEPER_TEAMS: Record<string, KeeperTeam> = {
    'floodbell-keeper': { story: [.3, .878, 1.06, 1.03, 1.03, 1.04], hard: [.27, .624, .746, .676, .656, .652],
        alone: { Fire: .273, Wind: .398, Lightning: .3, Earth: .733, Water: .6 },
        leads: [{ id: 'rare-4', level: -1 }, { id: 'rare-34', level: -1 }],
        extra: [{ id: 'rare-12', level: -1 }, { id: 'rare-18', level: -1 }],
        rest: [{ id: 'rare-31', level: 0 }, { id: 'rare-33', level: 1, trait: 'Swift' }],
    },
    'lanternwood-keeper': { story: [.49, .92, 1.065, 1.177, 1.14, 1.148], hard: [.324, .618, .717, .782, .761, .76],
        leads: [{ id: 'rare-29', level: -1 }, { id: 'rare-26', level: -1 }],
        extra: [{ id: 'rare-28', level: -1 }, { id: 'rare-22', level: -1 }],
        rest: [{ id: 'rare-15', level: 0 }, { id: 'legendary-6', level: 2, trait: 'Aggressive', gear: 'pvp-executioners-talon' }],
    },
    'reedglass-keeper': { story: [.55, .887, .995, 1.08, 1.12, 1.16], hard: [.441, .668, .735, .816, .845, .869],
        leads: [{ id: 'legendary-24', level: 2, trait: 'Battleborn', gear: 'pvp-final-bastion-charm' }, { id: 'rare-13', level: -1 }],
        extra: [{ id: 'rare-41', level: -1 }, { id: 'rare-11', level: -1 }],
        rest: [{ id: 'rare-43', level: 0 }, { id: 'rare-16', level: 0 }],
    },
    'embervault-keeper': { story: [.435, .75, .875, .94, .955, .965], hard: [.337, .614, .682, .739, .751, .76],
        leads: [{ id: 'rare-45', level: -1 }, { id: 'rare-48', level: -1 }],
        extra: [{ id: 'rare-46', level: -1 }, { id: 'rare-47', level: -1 }],
        rest: [{ id: 'rare-20', level: 0 }, { id: 'legendary-28', level: 2, trait: 'Guardian', gear: 'pvp-aegis-pendant' }],
    },
    'saltwake-keeper': { story: [.262, .661, .787, .851, .848, .838], hard: [.235, .579, .675, .727, .715, .698],
        leads: [{ id: 'rare-1', level: -1 }, { id: 'rare-30', level: -1 }],
        // The off-element reserve answers a full party. Keep the fifth slot on Water.
        extra: [{ id: 'rare-32', level: -1 }, { id: 'rare-8', level: -1 }],
        rest: [{ id: 'rare-21', level: 0 }, { id: 'legendary-20', level: 2, trait: 'Guardian', gear: 'pvp-bloodthirster-fang' }],
    },
    'skyweir-keeper': { story: [.28, .6, .704, .785, .802, .804], hard: [.288, .571, .679, .745, .75, .756],
        leads: [{ id: 'rare-36', level: -1 }, { id: 'rare-14', level: -1 }],
        extra: [{ id: 'rare-37', level: -1 }, { id: 'rare-39', level: -1 }],
        rest: [{ id: 'rare-44', level: 0 }, { id: 'legendary-21', level: 2, trait: 'Swift', gear: 'pvp-venomfang-bit' }],
    },
};

// Less health and more attack keeps a six-a-side fight inside the turn limit.
const STAT_SHAPE = { hp: .72, attack: 1.10, defense: .85, speed: .95 } as const;

/** The keeper's own companions, in the order they come out. Null for anyone who is not a keeper. */
export function keeperTeam(encounterId: string, level: number, partySize: number, hard: boolean, leadElement = ''): Pet[] | null {
    const encounter = journeyEncounter(encounterId);
    if (encounter?.kind !== 'keeper' || !Object.hasOwn(KEEPER_TEAMS, encounterId)) return null;
    const team = KEEPER_TEAMS[encounterId];
    const size = journeyOpponentCount(encounter, partySize);
    const slots = [...team.leads, ...team.extra.slice(0, Math.max(0, size - 4)), ...team.rest.slice(size < 4 ? 1 : 0)];
    const alone = partySize === 1 && !hard ? team.alone?.[leadElement] : undefined;
    const budget = alone ?? (hard ? team.hard : team.story)[Math.max(1, Math.min(6, partySize)) - 1];
    return slots.map((slot, index) => {
        const species = PET_CATALOG[slot.id];
        if (!species) throw new JourneyError('The opponent is still getting ready.', 503);
        const petLevel = hard ? 100 : Math.max(1, Math.min(100, level + slot.level));
        const growth = (1 + (petLevel - 1) * .012) * budget;
        const stat = (name: keyof typeof STAT_SHAPE) =>
            Math.max(1, Math.round(Number(species[name]) * growth * STAT_SHAPE[name]));
        return {
            ...(structuredClone(species) as unknown as Pet),
            id: 'showdown-ai-' + index + '-' + slot.id, templateId: slot.id, level: petLevel,
            hp: stat('hp'), attack: stat('attack'), defense: stat('defense'), speed: stat('speed'),
            trait: slot.trait, loadout: slot.gear ? { pvp: slot.gear } : {},
        };
    });
}
