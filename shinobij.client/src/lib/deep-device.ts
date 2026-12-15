import type { DeepDevice } from '../../../shared/deep-shrine';

export const deviceInfo = {
    vault: ['Scales', 'Step on the scales to draw nearby hunters away from their posts for five moves.'],
    sound: ['Chimes', 'Hunters rush when you change direction. Step on a chime to silence your next three turns.'],
    abyss: ['Tide stone', 'Hunters rush for three steps, then drift for three. Step on a stone during Ebb to stop three Surge steps.'],
} as const;

export function deviceCue({ region, remaining, sites, used }: DeepDevice, player: number, beat?: string) {
    const unused = sites.includes(player) && !used.includes(player);
    const timing = region === 'abyss' && beat ? beat + ' next' : '';
    const effect = remaining
        ? (region === 'vault' ? 'Lure' : region === 'sound' ? 'Quiet turns' : 'Surge shield') + ' · ' + remaining
        : unused ? region === 'abyss' ? 'Revisit on Ebb' : 'Step back on' : '';
    return [timing, effect].filter(Boolean).join(' · ');
}
