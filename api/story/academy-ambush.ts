import { randomInt, randomUUID } from 'node:crypto';
import type { ApiRequest, ApiResponse } from '../_vercel.js';
import { kv } from '../_storage.js';
import { cors, safeName } from '../_utils.js';
import { safeLogValue } from '../_safe-log.js';
import { authedPlayerOrAdmin } from '../_auth.js';
import { enforceRateLimitKv } from '../_ratelimit.js';
import { LockContendedError, withKvLock } from '../_lock.js';
import { mutatePlayerSave } from '../save/_mutate-player-save.js';
import { resolveShowdownRound, showdownStateView, type ShowdownSession } from '../_pet-showdown/engine.js';
import { chooseShowdownAiCommands } from '../_pet-showdown/ai.js';
import {
    ACADEMY_AMBUSH_TTL_SECONDS,
    academyAmbushCommands,
    academyAmbushEligibility,
    academyAmbushKey,
    createAcademyAmbushSession,
} from './_academy-ambush.js';

/**
 * The Academy ambush fight (api/story/_academy-ambush.ts).
 * Body: { playerName, action: 'start' | 'state' | 'turn' | 'leave', commands?, expectedRound?, sessionId? }.
 * It pays nothing. A finished fight latches `academyAmbushCleared` on the save.
 */
export default async function handler(req: ApiRequest, res: ApiResponse) {
    cors(res, req);
    if (req.method === 'OPTIONS') return res.status(200).end();
    if (req.method !== 'POST') return res.status(405).end();
    try {
        const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body ?? {});
        const playerName = safeName(String(body.playerName ?? ''));
        const action = String(body.action ?? '');
        if (!playerName) return res.status(400).json({ error: 'Invalid player name.' });
        const identity = await authedPlayerOrAdmin(req, playerName);
        if (!identity) return res.status(401).json({ error: 'Authentication required.' });
        if (!identity.admin && identity.name !== playerName) return res.status(403).json({ error: 'Not your fight.' });
        if (!identity.admin && !(await enforceRateLimitKv(req, res, 'academy-ambush', 90, 60_000, identity.name))) return;
        const key = academyAmbushKey(playerName);

        if (action === 'start') {
            const result = await withKvLock(key, async () => {
                const existing = await kv.get<ShowdownSession>(key);
                if (existing && existing.playerName === playerName) return { session: existing };
                const save = await kv.get<Record<string, unknown>>(`save:${playerName}`);
                const character = save?.character as Record<string, unknown> | undefined;
                if (!character) return { error: 'No character save found.', status: 404 };
                const eligible = academyAmbushEligibility(character);
                if (!eligible.ok) return { error: eligible.error, status: eligible.status };
                const session = createAcademyAmbushSession({
                    sessionId: randomUUID().replace(/-/g, ''),
                    playerName,
                    companion: eligible.companion,
                    seed: randomInt(1, 0x7fffffff),
                });
                await kv.set(key, session, { ex: ACADEMY_AMBUSH_TTL_SECONDS });
                return { session };
            }, { failClosed: true });
            if ('error' in result) return res.status(result.status ?? 409).json({ error: result.error });
            const cleared = result.session.finished ? await latchCleared(playerName) : null;
            if (result.session.finished && !cleared) return res.status(503).json({ error: 'The ambush result could not be saved. Retry this fight.' });
            return res.status(200).json({ ok: true, state: showdownStateView(result.session), ...cleared });
        }

        if (action === 'state') {
            const session = await kv.get<ShowdownSession>(key);
            if (!session || session.playerName !== playerName) return res.status(404).json({ error: 'No ambush fight found.' });
            return res.status(200).json({ ok: true, state: showdownStateView(session) });
        }

        if (action === 'turn') {
            const expectedRound = Number(body.expectedRound);
            if (!Number.isSafeInteger(expectedRound) || expectedRound < 0) return res.status(400).json({ error: 'Invalid round.' });
            const result = await withKvLock(key, async () => {
                const session = await kv.get<ShowdownSession>(key);
                if (!session || session.playerName !== playerName) return { error: 'No ambush fight found.', status: 404 };
                // An old tab may still have a round-zero command after the first
                // session expired. Compare under the same lock as resolution.
                if (body.sessionId !== undefined && session.sessionId !== body.sessionId) {
                    return { error: 'This ambush has ended.', status: 409, expired: true };
                }
                let events: ReturnType<typeof resolveShowdownRound> = [];
                if (!session.finished && session.round === expectedRound) {
                    events = resolveShowdownRound(session, academyAmbushCommands(session, body.commands), chooseShowdownAiCommands(session));
                    await kv.set(key, session, { ex: ACADEMY_AMBUSH_TTL_SECONDS });
                }
                return { session, events };
            }, { failClosed: true });
            if ('error' in result) return res.status(result.status ?? 409).json({ error: result.error, expired: result.status === 404 || result.expired });
            const cleared = result.session.finished ? await latchCleared(playerName) : null;
            if (result.session.finished && !cleared) return res.status(503).json({ error: 'The ambush result could not be saved. Retry this fight.' });
            return res.status(200).json({ ok: true, events: result.events, state: showdownStateView(result.session), ...cleared });
        }
        if (action === 'leave') {
            // Walking away is allowed. The bear does not come back, so the first
            // trip still reaches the Explore beat.
            const result = await withKvLock(key, async () => {
                const session = await kv.get<ShowdownSession>(key);
                if (session && body.sessionId !== undefined && session.sessionId !== body.sessionId) {
                    return { replaced: true as const };
                }
                // Keep the old session available until the clear is durable.
                const cleared = await latchCleared(playerName);
                if (cleared) await kv.del(key);
                return { cleared };
            }, { failClosed: true });
            if ('replaced' in result) return res.status(409).json({ error: 'This ambush has ended.', expired: true });
            if (!result.cleared) return res.status(503).json({ error: 'The ambush could not be cleared. Try again.' });
            return res.status(200).json({ ok: true, state: null, ...result.cleared });
        }
        return res.status(400).json({ error: 'Unknown ambush action.' });
    } catch (error) {
        if (error instanceof LockContendedError) return res.status(503).json({ error: 'The fight is resolving. Retry shortly.', retryable: true });
        console.error('[story/academy-ambush]', safeLogValue(error));
        return res.status(500).json({ error: 'The ambush fight could not be resolved.' });
    }
}

/** Any finished ambush clears it: the player's side cannot fall, so the only
 *  other ending is the turn-cap judge, which still means the bear broke off. */
async function latchCleared(playerName: string) {
    const written = await mutatePlayerSave(playerName, ({ character }) => character.academyAmbushCleared === true
        ? { ok: true as const, character, value: null, write: false }
        : { ok: true as const, character: { ...character, academyAmbushCleared: true }, value: null });
    if (!written.ok) return null;
    return { character: written.character, _saveVersion: written._saveVersion };
}
