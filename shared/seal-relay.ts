export const SEAL_RING = ['Rain', 'Fox', 'Crane', 'Moon', 'Pine'] as const;
export type RelayActivity = 'dungeon' | 'hollow';
export type RelayView = {
    battle?: import('./party-guardian.js').GuardianBattle;
    code: string; activity: RelayActivity; round: number; expires: number;
    invited?: string[];
    members: { name: string; ready: boolean; away: boolean; self: boolean; title?: string;
        trail?: { floor: number; tile?: number; model?: string; call?: 'help' | 'regroup';
            path?: import('./expedition-path.js').ExpeditionPath; foe?: { node: string; name: string } } }[];
    explored?: string;
    patrol?: import('./hollow-gate-wanderers.js').HollowGateWanderer[];
    sent?: number;
    to?: string; from?: string; clue?: string; message?: number; shift?: number;
    feedback?: string; claimed?: boolean;
};

export function relayAnswer(mark: number, shift: number) {
    return (mark + shift + SEAL_RING.length) % SEAL_RING.length;
}
export function relayClue(mark: number, round: number) {
    const sign = (delta: number) => SEAL_RING[relayAnswer(mark, delta)];
    if (round === 1) return 'Send the sign one place right of ' + sign(-1) + '.';
    if (round === 2) return 'Send the sign that touches both ' + sign(-1) + ' and ' + sign(1) + '.';
    return 'Start at ' + sign(2) + ' and send the sign two places left.';
}
