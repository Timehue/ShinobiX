import { CHRONICLE_RULES_VERSION } from "../../shared/chronicle-duel.js";
import { isCardMatchId } from "../../shared/chronicle-match-id.js";
import { battleStateKey, isBattleStateProjection } from "../_realtime/battle-projection.js";
import { kv } from "../_storage.js";
import { cardDuelEngages } from "./_presence.js";

/** Both random searches and private spars hand off to the same table. Once
 *  either player sits down, the session supersedes the short-lived pair. */
export async function freePlayHandoff(matchId: unknown, first: string, second: string): Promise<"seated" | "pending" | null> {
    if (typeof matchId !== "string" || !matchId || !first || !second || first === second) return null;
    const session = await kv.get<Record<string, unknown>>(`cc-freeplay:${matchId}`);
    if (session && session.status !== "awaiting-opponent" && session.status !== "active") return null;
    const room = session ?? await kv.get<Record<string, unknown>>(`cc-pair:${matchId}`);
    if (room?.matchId !== matchId || room.tournament) return null;
    if (!(room.p1Name === first && room.p2Name === second) && !(room.p1Name === second && room.p2Name === first)) return null;
    return session ? "seated" : "pending";
}

/** A five-minute queue entry is only a way to reach a seat. After it expires,
 * follow the player's existing battle pointer back to the actual duel. The
 * pointer alone cannot identify a resumable table or its participants. */
export async function activeFreePlay(player: string) {
    const projection = await kv.get<unknown>(battleStateKey(player));
    const prefix = "cc-freeplay:";
    if (!isBattleStateProjection(projection) || projection.kind !== "card-clash"
        || projection.expiresAt <= Date.now() || !projection.sessionId.startsWith(prefix)) return;
    const matchId = projection.sessionId.slice(prefix.length);
    if (!isCardMatchId(matchId)) return;
    const session = await kv.get<{
        matchId: string; rulesVersion: string | number; status: string; tournament?: unknown;
        p1Name: string; p2Name: string; state?: { status: string; turnStartedAt: number };
    }>(projection.sessionId);
    if (!session || session.matchId !== matchId || session.tournament || session.rulesVersion !== CHRONICLE_RULES_VERSION
        || session.state?.status !== "active" || !Number.isFinite(session.state.turnStartedAt) || session.state.turnStartedAt <= 0
        || !cardDuelEngages(session, player)) return;
    const p1 = session.p1Name === player;
    if (!p1 && session.p2Name !== player) return;
    const opponent = p1 ? session.p2Name : session.p1Name;
    if (typeof opponent !== "string" || !opponent || opponent === player) return;
    return { matchId, opponent, p1 };
}
