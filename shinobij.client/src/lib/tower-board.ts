import type { TowerSession } from "./towers-api";
import type { Character, VersionedCharacterCommit } from "../types/character";
import { playerSlug } from "./utils";

const plain = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const text = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0;
const count = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;

export const TOWER_BOARD_PENDING = "The battlefield could not be confirmed. Check for a saved run before starting again.";

/** The turn queue can be empty before the engine's first advance. A missing
 * board or another run's board must never displace a published encounter. */
export function isTowerBoard(session: unknown, runId: string, playerName?: string): session is TowerSession {
    if (!text(runId) || !plain(session) || session.runId !== runId) return false;
    const { map, actors, status, turnQueue } = session;
    if ((status !== "active" && status !== "done") || !plain(map)
        || !count(map.width) || !map.width || !count(map.height) || !map.height
        || ![map.blockedTiles, map.hazardTiles, map.objectiveTiles, session.log].every(Array.isArray)
        || (session.actionVersion !== undefined && !count(session.actionVersion))
        || !plain(session.objectiveState) || !count(session.round) || !count(session.floor)
        || !Array.isArray(turnQueue) || !turnQueue.every(text)
        || !Array.isArray(actors) || !actors.length
        || !actors.every(actor => text(actor?.id) && text(actor.name) && Number.isFinite(actor.hp)
            && Number.isFinite(actor.maxHp) && Array.isArray(actor.statuses))) return false;
    if (playerName === undefined) return true;
    const slug = playerSlug(playerName);
    return !!slug && actors.some(actor => actor.side === "squad" && text(actor.ownerSlug) && playerSlug(actor.ownerSlug) === slug);
}

type TowerEntry = {
    runId: string;
    session: TowerSession;
    character?: Character;
    _saveVersion?: number;
};

/** The server can reserve the fee before the board becomes available.
 * Reconcile that receipt independently. A stale charge response never gets
 * to restore an older character, and a valid saved run remains joinable. */
export function confirmTowerEntry(entry: TowerEntry | null, player: string, commit: VersionedCharacterCommit, floor?: number): void {
    if (!entry) throw new Error(TOWER_BOARD_PENDING);
    const { runId, session, character: authoritativeCharacter, _saveVersion } = entry;
    if (!text(runId) || /^(cboss|catab)-/.test(runId)) throw new Error(TOWER_BOARD_PENDING);
    if (session && (!isTowerBoard(session, runId, player) || (floor != null && session.floor !== floor))) {
        throw new Error(TOWER_BOARD_PENDING);
    }
    if (authoritativeCharacter && text(authoritativeCharacter.name)
        && playerSlug(authoritativeCharacter.name) === playerSlug(player) && count(_saveVersion)
        && Number.isFinite(authoritativeCharacter.ryo) && Number.isFinite(authoritativeCharacter.level)
        && plain(authoritativeCharacter.stats)) {
        commit(authoritativeCharacter, _saveVersion);
    }
    if (!session) throw new Error(TOWER_BOARD_PENDING);
}
