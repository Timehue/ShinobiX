import { playGameSfx, playSynthSfx } from './game-audio';
import { journeySpecies } from '../screens/first-pact/journey-follower';

import { petCrySamples, RATE, stepSamples, type StepGround } from './pet-voice';
export { petCrySamples, stepSamples, type StepGround } from './pet-voice';

export function playPetCry(id: string, { elder = false, gain = 1 } = {}) {
    const species = journeySpecies(id);
    playSynthSfx('cry:' + id, RATE, () => petCrySamples(id, species?.element, species?.rarity), { gain: .34 * gain, playbackRate: elder ? .76 : 1 });
}

/** A held note under the call, so a rare meeting is heard before it is read. */
export function playWildArrival(id: string, special: boolean, elder: boolean) {
    if (special) playGameSfx('reveal', { gain: .7, playbackRate: .8 });
    playPetCry(id, { elder });
}

let left = false;
export function playFootstep(ground: StepGround) {
    left = !left;
    // One footfall every other tile keeps a run from turning into a drum roll.
    if (left) playSynthSfx('step:' + ground, RATE, () => stepSamples(ground), { gain: .11, playbackRate: .94 + Math.random() * .12 });
}
