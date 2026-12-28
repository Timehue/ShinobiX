import type { DeepDevice } from '../../../shared/deep-shrine';

export const deviceInfo = {
    vault: ['Scales', 'Step on the scales to lure nearby hunters there for five moves. Leave by another path while they gather.'],
    sound: ['Chimes', 'Hunters rush when you change direction. A chime silences your next three changes of direction. Straight steps cost no charge.'],
    abyss: ['Tide stone', 'Hunters rush for three steps, then drift for three. Land on a stone when Ebb is next to stop three Surge steps. A stone stays ready if you land during Surge.'],
} as const;

export function deviceCue({ region, remaining, sites, used }: DeepDevice, player: number, beat?: string) {
    const unused = sites.includes(player) && !used.includes(player);
    const timing = region === 'abyss' && beat ? beat + ' next' : '';
    const effect = remaining
        ? (region === 'vault' ? 'Lure' : region === 'sound' ? 'Quiet turns' : 'Surge shield') + ' · ' + remaining
        : unused ? region === 'abyss' ? 'Revisit on Ebb' : 'Step back on' : '';
    return [timing, effect].filter(Boolean).join(' · ');
}
