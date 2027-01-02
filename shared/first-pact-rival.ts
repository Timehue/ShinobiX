import type { FieldElement } from './first-pact-journey.js';
import { SHOWDOWN_ELEMENT_BEATS } from './pet-showdown-contract.js';

/** Fen's first companion: as he meets the player, and grown up from Reedglass on. */
const FEN_FIRST_FORMS: Record<FieldElement, [first: string, grown: string]> = {
    Fire: ['standard-0', 'rare-0'], Wind: ['standard-3', 'rare-35'], Lightning: ['standard-40', 'rare-40'],
    Earth: ['standard-23', 'rare-23'], Water: ['standard-4', 'rare-4'],
};
const GULL = 'standard-17', GROWN_GULL = 'rare-17';
const FROG = 'standard-8', GROWN_FROG = 'rare-8';
const CROW = 'standard-7', GROWN_CROW = 'rare-7';

/** Fen's whole team for each bout, in the order they come out. His first companion is always last. */
export const FEN_TEAMS: Record<string, [species: string | 'first' | 'first-grown', level: number][]> = {
    'fen-first': [['first', 1]],
    'floodbell-spur-b': [[GULL, 12], ['first', 13]],
    'lanternwood-spur-b': [[GULL, 20], [FROG, 21], ['first', 22]],
    'reedglass-spur-b': [[GULL, 33], [FROG, 33], ['first-grown', 35]],
    'embervault-spur-b': [[GROWN_GULL, 50], [FROG, 50], [CROW, 51], ['first-grown', 52]],
    'saltwake-spur-b': [[GROWN_GULL, 63], [GROWN_FROG, 63], [CROW, 64], ['first-grown', 65]],
    'skyweir-spur-b': [[GROWN_GULL, 80], [GROWN_FROG, 80], [GROWN_CROW, 81], ['first-grown', 82]],
};
/** Bouts where Fen's first companion joins a drawn champion team, and the place it takes there. */
export const FEN_FIRST_SLOT: Record<string, number> = { 'sitting-1': 0, 'stilt-row-fen': 5 };

/** The element Fen's first companion has: the one that beats the player's starter. */
export function fenElement(starterElement: string | undefined): FieldElement {
    const beats = Object.entries(SHOWDOWN_ELEMENT_BEATS).find(([, loser]) => loser === starterElement);
    return beats ? beats[0] as FieldElement : 'Water';
}

/** The species of Fen's first companion at this bout. */
export function fenFirstForm(element: FieldElement, encounterId: string): string {
    const forms = Object.hasOwn(FEN_FIRST_FORMS, element) ? FEN_FIRST_FORMS[element] : FEN_FIRST_FORMS.Water;
    const young = Object.hasOwn(FEN_TEAMS, encounterId) && FEN_TEAMS[encounterId].some(([species]) => species === 'first');
    return forms[young ? 0 : 1];
}

/** Fen's named team, or null when the bout is not one he brings his own whole team to. */
export function fenTeam(encounterId: string, element: FieldElement): { templateId: string; level: number }[] | null {
    if (!Object.hasOwn(FEN_TEAMS, encounterId)) return null;
    return FEN_TEAMS[encounterId].map(([species, level]) => ({
        templateId: species === 'first' || species === 'first-grown' ? fenFirstForm(element, encounterId) : species, level,
    }));
}
