/*
 * The solo fight reply check, on its own so the startup modules that only
 * validate a fight (the Hollow Gate start call) do not load the fight client
 * in solo-pve-api with it. solo-pve-battle-shape.test.ts keeps it that way.
 */
import { playerSlug } from './utils';
import type { SoloPveSession } from './solo-pve-api';

// An expired encounter may still carry the server's final result. The board
// can only render it for the fighter and battle that started this request.
export function readableBattle(session: SoloPveSession | undefined, sessionId: string, playerName: string, hunt: boolean): session is SoloPveSession {
    const owner = playerSlug(playerName);
    if (!session || !owner || session.runtime !== 'solo-pve' || session.schemaVersion !== 1
        || session.sessionId !== sessionId || typeof session.ownerSlug !== 'string' || session.ownerSlug.toLowerCase() !== owner
        || !Number.isSafeInteger(session.version) || session.version < 1
        || (session.status !== 'active' && session.status !== 'done')) return false;
    if (hunt) {
        const board = session.huntCombat?.battle;
        return board?.runId === sessionId && board.status === session.status
            && Array.isArray(board.actors) && board.actors.length >= 2 && board.actors.every(actor => !!actor?.id);
    }
    return !session.huntCombat && typeof session.encounter?.kind === 'string'
        && [session.player, session.enemy].every(fighter => typeof fighter?.name === 'string' && !!fighter.character
            && Number.isFinite(fighter.hp) && Number.isFinite(fighter.maxHp) && Number.isInteger(fighter.pos) && Array.isArray(fighter.statuses))
        && (session.activeSide === 'player' || session.activeSide === 'enemy')
        && Number.isFinite(session.ap?.[session.activeSide]) && !!session.cooldowns?.player && !!session.cooldowns?.enemy
        && Array.isArray(session.environment?.blockedTiles) && Array.isArray(session.groundEffects)
        && Array.isArray(session.log) && session.log.every(line => typeof line === 'string')
        && Array.isArray(session.events) && session.events.every(event => !!event && typeof event === 'object');
}
