import { playerSlug } from './utils';
import type { ArenaSpectatorFight } from './world-state';

function label(value: unknown) {
    return typeof value === 'string' ? value.trim() : '';
}

/** A valid empty list closes the board. A broken read keeps its last good
 * snapshot. Compact broadcasts can supply just the seats, start and battle. */
export function readArenaFights(value: unknown): ArenaSpectatorFight[] | null {
    if (!Array.isArray(value)) return null;
    const fights: ArenaSpectatorFight[] = [];
    const ids = new Set<string>();
    const battles = new Set<string>();
    for (const row of value) {
        const battleId = label(row?.battleId);
        const id = label(row?.id) || battleId;
        if (!id || !battleId || ids.has(id) || battles.has(battleId)
            || !Array.isArray(row.fighters) || row.fighters.length !== 2
            || !Number.isFinite(row.startedAt) || row.startedAt <= 0) continue;
        const fighters = row.fighters.map(label) as string[];
        const [one, two] = fighters.map(playerSlug);
        if (!one || !two || one === two) continue;
        const biome = label(row.biome);
        ids.add(id);
        battles.add(battleId);
        fights.push({ id, battleId, fighters, startedAt: row.startedAt, mode: label(row.mode) || 'PvP',
            title: label(row.title) || fighters.join(' vs '), ...(biome ? { biome } : {}) });
    }
    return value.length && !fights.length ? null : fights;
}
