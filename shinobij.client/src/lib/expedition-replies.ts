import { ELEMENTAL_FLOOR_HEIGHT, ELEMENTAL_FLOOR_WIDTH } from '../../../shared/elemental-dungeon-floor';
import { stormTrials } from '../../../shared/storm-temple';
import { galeTrials } from '../../../shared/gale-monastery';
import { vaultTrials } from '../../../shared/stone-vault';
import { shrineRounds } from '../../../shared/bell-shrine';
import { forgePhases } from '../../../shared/fox-furnace';
import { guardianLimit, guardianMasks, guardianMoves } from '../../../shared/party-guardian';
import { SEAL_RING, type RelayActivity, type RelayView } from '../../../shared/seal-relay';
import { playerSlug } from './utils';

const inRange = (n: unknown, min: number, max: number): n is number =>
    typeof n === 'number' && Number.isInteger(n) && n >= min && n <= max;
const sign = (n: unknown) => n === undefined || inRange(n, 0, SEAL_RING.length - 1);
const text = (s: unknown): s is string => typeof s === 'string' && !!s.trim();

/** A seat identifies this run's party. Keep the previous view if the post
 * returns a different room, no personal seat or an incomplete battle. */
export function confirmedRelay(value: unknown, activity: RelayActivity, player: string, code?: string): value is RelayView {
    const room = value as RelayView;
    if (!room || typeof room.code !== 'string' || !/^[a-f0-9]{12}$/.test(room.code) || (code && room.code !== code)
        || room.activity !== activity || !inRange(room.round, 0, 4) || !Number.isFinite(room.expires)
        || !Array.isArray(room.members) || !inRange(room.members.length, 1, 3)
        || (room.claimed !== undefined && (typeof room.claimed !== 'boolean' || (room.claimed && room.round !== 4)))
        || !sign(room.sent) || !sign(room.message)) return false;
    const names = new Set<string>();
    let self = 0;
    for (const m of room.members) {
        if (!text(m?.name) || typeof m.self !== 'boolean' || (m.title !== undefined && !text(m.title))) return false;
        const id = playerSlug(m.name);
        if (!id || names.has(id)) return false;
        names.add(id);
        if (m.self) {
            if (id !== playerSlug(player)) return false;
            self++;
        }
        if (m.trail && (!Number.isInteger(m.trail.floor) || (m.trail.tile != null && !Number.isInteger(m.trail.tile))
            || (m.trail.foe && !text(m.trail.foe.name)))) return false;
    }
    if (self !== 1 || (room.invited !== undefined && (!Array.isArray(room.invited) || !room.invited.every(text)))
        || (room.feedback !== undefined && typeof room.feedback !== 'string')
        || (room.explored !== undefined && typeof room.explored !== 'string')
        || (room.patrol !== undefined && (!Array.isArray(room.patrol) || !room.patrol.every(n => text(n?.nodeId))))) return false;
    const battle = room.battle;
    if (battle) return room.round === 1 && room.members.length >= 2 && text(battle.id)
        && inRange(battle.mask, 0, guardianMasks.length - 1) && inRange(battle.turn, 1, guardianLimit)
        && inRange(battle.hp, 1, battle.max) && battle.bond > 0
        && Array.isArray(battle.chakra) && battle.chakra.length === names.size && battle.chakra.every(n => inRange(n, 0, 4))
        && Array.isArray(battle.moves) && battle.moves.length === names.size
        && battle.moves.every(n => n === null || inRange(n, 0, guardianMoves.length - 1));
    if (room.round === 0 || room.round === 4) return true;
    return room.members.length >= 2 && text(room.to) && text(room.from) && text(room.clue) && inRange(room.shift, -3, 2);
}

export type DungeonSpot = { position: number; visited: string; sanctumOpen: boolean; ward?: boolean; floorVersion?: number; shortcut?: boolean; pattern?: number; kilnPhase?: number; tidePhase?: number; galePhase?: number; vaultPhase?: number; stormPhase?: number };
const rounds = { stormPhase: stormTrials.length, vaultPhase: vaultTrials.length, galePhase: galeTrials.length,
    tidePhase: shrineRounds, kilnPhase: forgePhases.length };
const phases = Object.keys(rounds) as Array<keyof typeof rounds>;
type FloorReply = Partial<DungeonSpot> & { error?: string };
const area = ELEMENTAL_FLOOR_WIDTH * ELEMENTAL_FLOOR_HEIGHT;
const missing = 'The dungeon floor could not be confirmed. Try again.';

/** Refused moves may carry a valid correction. Preserve it, but never turn
 * a failed request or an unrecognizable position into a successful move. */
export function readFloorReply(value: unknown, ok: boolean): FloorReply {
    const data = value as FloorReply & { ok?: boolean };
    if (!data || typeof data !== 'object' || Array.isArray(data)) return { error: missing };
    const error = typeof data.error === 'string' && data.error.trim() ? data.error
        : !ok || data.ok === false || data.error ? missing : undefined;
    if (!inRange(data.position, 0, area - 1)
        || (data.visited !== undefined && (typeof data.visited !== 'string' || data.visited.length > area || /[^01]/.test(data.visited)))
        || (data.pattern !== undefined && !inRange(data.pattern, 0, 23))
        || (data.floorVersion !== undefined && !inRange(data.floorVersion, 1, 2))
        || [data.shortcut, data.sanctumOpen, data.ward].some(v => v !== undefined && typeof v !== 'boolean')
        || phases.some(key => data[key] !== undefined && !inRange(data[key], 0, rounds[key]))) return { error: error ?? missing };
    return { ...data, error };
}

export function floorSpot(data: FloorReply, previous?: DungeonSpot | null): DungeonSpot {
    const spot = { ...data, position: data.position!, visited: data.visited ?? previous?.visited ?? '',
        sanctumOpen: !!(previous?.sanctumOpen || data.sanctumOpen), ward: !!(previous?.ward || data.ward),
        shortcut: !!(previous?.shortcut || data.shortcut) };
    // A trial can finish while a walk is still returning in this same run.
    if (previous) for (const key of phases) {
        if ((previous[key] ?? 0) > (spot[key] ?? 0)) spot[key] = previous[key];
    }
    return spot;
}
