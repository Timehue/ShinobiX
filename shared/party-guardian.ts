import type { RelayActivity } from './seal-relay.js';

export const guardianMoves = [
    ['Strike', 'Deal 3', 1],
    ['Sever', 'Break a chant or deal 1', 2],
    ['Cover', 'Block a rush, gain 1', -1],
    ['Focus', 'Recover 3 chakra', -3],
] as const;

export const guardianMasks = [
    ['Cinder Vow', 'ash-palm-shinobi'],
    ['The Drowned Bell', 'bell-wraith'],
    ['Keeper of Stone', 'ossuary-warden'],
    ['Voice of Thunder', 'hollow-choir'],
    ['The Gale Regent', 'pale-regent'],
    ['Master of the Pack', 'gravedigger'],
    ['The Vault Eater', 'doorless-king'],
    ['The Silent Abbot', 'shackled-abbot'],
    ['The Last Lantern', 'lamp-eater'],
] as const;

export function guardianMask(activity: RelayActivity, element: string, floor: number) {
    if (activity === 'hollow') return 5 + Math.min(3, Math.max(0, Math.floor((floor - 1) / 5)));
    return Math.max(0, ['Fire', 'Water', 'Earth', 'Lightning', 'Wind'].indexOf(element));
}

export type GuardianBattle = {
    id: string; mask: number; turn: number; hp: number; max: number; bond: number;
    chakra: number[]; moves: (number | null)[]; report?: string;
};

export function summonGuardian(id: string, mask: number, count: number): GuardianBattle {
    const max = count === 2 ? 29 : 47;
    return { id, mask, hp: max, max, turn: 1, bond: 9, chakra: Array(count).fill(3), moves: Array(count).fill(null) };
}

export const guardianLimit = 8;
export function guardianIntent(battle: GuardianBattle) {
    const { mask, turn, hp, max, moves } = battle;
    const furious = 2 * hp <= max;
    const target = (mask + turn - 1) % moves.length;
    const hit = furious ? 6 : 4;
    const sequence = ['rush', 'chant', 'mirror', 'opening'] as const;
    const index = (turn - 1 + mask + (furious ? 1 : 0)) % sequence.length;
    return { kind: sequence[index]!, target, hit, furious };
}

// Choices are locked until everyone answers. The turn number and summoning
// nonce distinguish a retransmission from a move in the next fight.
export function guardianTurn(battle: GuardianBattle, index: number, move: number): GuardianBattle | null {
    const choice = guardianMoves[move];
    if (!Number.isInteger(move) || !choice || battle.moves[index] !== null || battle.chakra[index]! < choice[2]) return null;
    const moves = [...battle.moves];
    moves[index] = move;
    if (moves.includes(null)) return { ...battle, moves };
    const { kind, target, hit } = guardianIntent(battle);
    const chakra = battle.chakra.map((c, i) => Math.min(4, c - guardianMoves[moves[i]!]![2]));
    const cover = moves.some((m, i) => i !== target && m === 2);
    const sever = moves.some((m, i) => i !== target && m === 1);
    let damage = 0, loss = 0;
    for (const [i, m] of moves.entries()) {
        if (kind === 'mirror' && target === i && (m === 0 || m === 1)) { loss = hit; continue; }
        if (m === 0) damage += kind === 'opening' ? 5 : 3;
        if (m === 1) damage++;
    }
    if (kind === 'rush') {
        if (!cover) loss = hit;
        else if (moves[target] === 0) damage += 3;
    }
    if (kind === 'chant') {
        if (sever) damage += 5;
        else { loss = hit; damage = 0; }
    }
    return {
        ...battle, turn: battle.turn + 1, hp: Math.max(0, battle.hp - damage), bond: Math.max(0, battle.bond - loss),
        chakra, moves: moves.map(() => null),
        report: 'Turn ' + battle.turn + ' · ' + damage + ' damage · ' + (loss ? loss + ' bond lost' : 'Bond held'),
    };
}
