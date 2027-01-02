import { kv } from '../_storage.js';
import { elementalFloorRoomAt, type ElementalDungeonFloor } from '../../shared/elemental-dungeon-floor.js';

/** A run's place on its floor (api/dungeon/step.ts), on its own row, never the save. */
export type DungeonMapRow = { token: string; position: number; visited: string; recent: string[]; ward?: boolean; shortcut?: boolean;
    kilnPhase?: number; tidePhase?: number; galePhase?: number; vaultPhase?: number; stormPhase?: number;
    partyPath?: import('../../shared/expedition-path.js').ExpeditionPath };

export const dungeonMapKey = (playerName: string) => `dungeon-map:${playerName}`;

/**
 * The side chamber's elemental ward (owner ruling 2026-12-04): touching it while
 * standing in the side chamber marks the run, and the boss fight started on that
 * run seals 10% less damage taken from the boss's own element
 * (api/missions/ai-fight-start.ts, SoloPveSession.dungeonWard). It pays nothing.
 */
export const DUNGEON_WARD_DAMAGE_TAKEN_PCT = 10;

/** Take the ward. Pure: refused anywhere but the side chamber. */
export function applyDungeonWard(row: DungeonMapRow, floor: ElementalDungeonFloor): { ok: true; row: DungeonMapRow } | { ok: false; error: string } {
    if (elementalFloorRoomAt(floor, row.position) !== 'side') return { ok: false, error: 'The ward stone is in the side chamber.' };
    return { ok: true, row: row.ward ? row : { ...row, ward: true } };
}

/** Whether this run's ward was taken. Read when the boss fight starts. */
export async function dungeonWardTaken(playerName: string, runToken: string): Promise<boolean> {
    // A missing map means no ward. A failed read must stop admission before
    // the session permanently seals combat without an earned protection.
    const row = await kv.get<DungeonMapRow>(dungeonMapKey(playerName));
    return row?.token === runToken && row.ward === true;
}
