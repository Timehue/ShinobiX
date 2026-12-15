export type BossReadiness = 'hit' | 'duel' | 'form' | 'ready';

export function bossReadiness(damage: readonly number[], broken?: boolean,
    phases?: readonly { id: string }[], triggered?: readonly string[]): BossReadiness {
    if (!damage.some(amount => amount > 0)) return 'hit';
    if (broken === false) return 'duel';
    if (phases?.some(p => !triggered?.includes(p.id))) return 'form';
    return 'ready';
}

export type ExpeditionVictory = {
    finisher: string;
    members: string[];
    finishedAt: number;
};

/** Only labels and committed contributions travel with the fighter.
 * Other players' session ids, room code and run tokens stay on the server. */
export type ExpeditionCombat = {
    link: string;
    sharedBoss?: true;
    victory?: ExpeditionVictory;
    damage: number[];
    allies: {
        name: string;
        received: number[];
        status: 'joining' | 'fighting' | 'duel' | 'won' | 'out';
        health?: number;
        readiness?: BossReadiness;
    }[];
    lastAssist: number;
};
