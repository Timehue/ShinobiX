import { kv as realKv, type KvLike } from '../_storage.js';
import { safeName } from '../_utils.js';
import { aiFightTokenExpiresAt, aiFightTokenKey, AI_FIGHT_EXTENDED_MAX_SECONDS, type AiFightToken } from './_ai-fight-token.js';
import { worldAiActiveKey, worldAiChainKey, WORLD_AI_CHAIN_TTL_SECONDS, type WorldAiChainLease } from './_world-ai-fight.js';

/*
 * An AI fight's reward token, its active pointer and any raid reservation were
 * given a fixed life at mint (30 minutes for an ordinary fight). The Solo-PvE
 * session they authorize lives 30 minutes past its LAST action, so a fight with
 * a long pause could be won after the token was gone: the report was refused
 * (409, nothing paid), a wanderer-ambush wave or reckoning stage was released,
 * and a reload could no longer find the fight.
 *
 * So each applied action keeps the authority alive while the fight is: when
 * fewer than REFRESH_BELOW_MS are left, the token is re-written with
 * `extendedUntil` set past the session's own expiry, and the pointer and the
 * raid reservation get the same life. It never runs past
 * AI_FIGHT_EXTENDED_MAX_SECONDS from mint. Writes are compare-and-set, so a
 * token the report has already consumed is never brought back. Best-effort: a
 * failure here costs nothing that the old fixed life did not already risk.
 */

const GRACE_MS = 10 * 60 * 1000;
const REFRESH_BELOW_MS = 20 * 60 * 1000;
const AI_FIGHT_ACTIVE_PREFIX = 'ai-fight-active:';

type Pointer = { token?: unknown; sessionId?: unknown };
type ExtendStore = Pick<KvLike, 'get' | 'mget' | 'compareSet'>;

export async function extendAiFightAuthority(
    session: { sessionId: string; ownerSlug: string; expiresAt: number },
    now = Date.now(),
    store: ExtendStore = realKv,
): Promise<void> {
    const slug = safeName(session.ownerSlug);
    if (!slug || !session.sessionId) return;
    const pointerKeys = [`${AI_FIGHT_ACTIVE_PREFIX}${slug}`, worldAiActiveKey(slug)];
    const pointers = await store.mget<Pointer[]>(...pointerKeys);
    for (let i = 0; i < pointerKeys.length; i += 1) {
        const pointer = pointers[i] as Pointer | null;
        if (!pointer || pointer.sessionId !== session.sessionId || typeof pointer.token !== 'string') continue;
        const tokenKey = aiFightTokenKey(slug, pointer.token);
        const token = await store.get<AiFightToken>(tokenKey);
        if (!token || token.sessionId !== session.sessionId) continue;
        const current = aiFightTokenExpiresAt(token);
        if (current - now > REFRESH_BELOW_MS) continue;
        const until = Math.min(
            Math.floor(Number(token.mintedAt) || 0) + AI_FIGHT_EXTENDED_MAX_SECONDS * 1000,
            Math.max(session.expiresAt, now) + GRACE_MS,
        );
        if (until <= current) continue;
        const ex = Math.max(60, Math.ceil((until - now) / 1000));
        if (!await store.compareSet(tokenKey, token, { ...token, extendedUntil: until }, { ex })) continue;
        const held = await store.compareSet(pointerKeys[i], pointer, pointer, { ex });
        const wave = token.worldContext;
        if (held && wave?.chainId && (wave.kind === 'wanderer-ambush' || wave.kind === 'hunt-pack')) {
            // A long turn can carry this session beyond the original chain lifetime.
            // Only refresh the same unreported wave. A later wave owns its own expiry.
            const key = worldAiChainKey(slug, wave.kind, wave.sourceId);
            const cursor = await store.get<WorldAiChainLease>(key);
            if (cursor?.status === 'active' && cursor.chainId === wave.chainId && cursor.kind === wave.kind
                && cursor.sourceId === wave.sourceId && cursor.sector === wave.sector
                && cursor.nextStage === wave.stage && cursor.inFlightStage === wave.stage) {
                await store.compareSet(key, cursor, cursor, { ex: Math.max(ex, WORLD_AI_CHAIN_TTL_SECONDS) });
            }
        }
        if (typeof token.raidTokenId === 'string' && token.raidTokenId) {
            const raidKey = `raid-token:${slug}:${token.raidTokenId}`;
            const raid = await store.get<{ status?: unknown; aiFightToken?: unknown; sessionId?: unknown }>(raidKey);
            if (raid && raid.status === 'reserved' && raid.aiFightToken === pointer.token && raid.sessionId === session.sessionId) {
                await store.compareSet(raidKey, raid, raid, { ex });
            }
        }
    }
}
