import { CARAVAN_EVENTS } from '../../../shared/sunscar/caravan-events';
import type { CaravanChoicePreview } from '../../../shared/sunscar/caravan-types';

// The UI shows the server's log after a choice. It needs the offer and its
// requirements up front, but never rolls outcomes or awards discoveries.
export const CARAVAN_ENCOUNTERS = CARAVAN_EVENTS.map(({ id, title, scene, choices }) => ({
    id, title, scene,
    choices: choices.map(({ result: _result, outcomes: _outcomes, effect, ...offer }): CaravanChoicePreview => ({
        ...offer,
        effect: {
            ...(effect.supplies != null && { supplies: effect.supplies }),
            ...(effect.staminaPercent != null && { staminaPercent: effect.staminaPercent }),
            ...(effect.chakraPercent != null && { chakraPercent: effect.chakraPercent }),
        },
    })),
}));

export function caravanEncounter(id: string) {
    const encounter = CARAVAN_ENCOUNTERS.find(event => event.id === id);
    if (!encounter) throw new Error('This encounter is unavailable.');
    return encounter;
}
