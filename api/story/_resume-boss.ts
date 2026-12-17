import { kv } from '../_storage.js';
import { safeName } from '../_utils.js';
import { readSoloPveSession } from '../solo-pve/_store.js';
import { heldFightsKey } from '../solo-pve/_held-fight-index.js';
import type { SoloPveSession } from '../solo-pve/_session.js';
import { storyCombatBindingKey, type StoryCombatBinding } from './_authoritative-story-combat.js';

/*
 * A story boss fight lives only in the open tab's memory, so a refresh, a crash
 * or a phone backgrounding the browser used to lose it: the chapter scene came
 * back, the player chose again, and /story/boss-start abandoned the fight still
 * open on the server as a walk-away loss (10% of max HP) and sealed a fresh one.
 * A win whose settle never landed was lost the same way, and the boss had to be
 * beaten twice.
 *
 * boss-start now hands such a fight back instead. It must be this player's
 * fight for the milestone the save is on now, still bound, and not yet paid:
 *   - still active and inside its gameplay expiry, so it resumes where it was;
 *   - or finished as a win, so the fight screen settles it as soon as it opens
 *     (MissionArenaFight settles any won session it is given).
 * Anything else (a loss, a lapse, a different milestone, a paid run) is left to
 * settleHeldFights, exactly as before.
 */
export async function findResumableStoryBoss(
    playerName: string,
    character: Record<string, unknown>,
    milestone: { village: string; progressIndex: number },
    now: number,
): Promise<SoloPveSession | null> {
    const slug = safeName(playerName);
    if (!slug) return null;
    const index = await kv.hgetall<Record<string, unknown>>(heldFightsKey(slug));
    const sessionIds = Object.entries(index ?? {})
        .sort(([, a], [, b]) => (Number(b) || 0) - (Number(a) || 0))
        .map(([sessionId]) => sessionId);
    if (sessionIds.length === 0) return null;
    const redeemed = new Set(Array.isArray(character.redeemedStoryBattles)
        ? (character.redeemedStoryBattles as unknown[])
            .map(entry => entry && typeof entry === 'object' ? (entry as { token?: unknown }).token : undefined)
            .filter((token): token is string => typeof token === 'string')
        : []);
    for (const sessionId of sessionIds) {
        const session = await readSoloPveSession(sessionId);
        if (!session || session.ownerSlug.toLowerCase() !== slug) continue;
        if (session.encounter?.kind !== 'story-boss' || session.encounter.bindingId !== sessionId) continue;
        if (redeemed.has(`run:${sessionId}`)) continue;
        const live = session.status === 'active' && session.expiresAt > now;
        const unpaidWin = session.status === 'done' && session.winner === 'player' && session.outcome === 'win';
        if (!live && !unpaidWin) continue;
        const binding = await kv.get<StoryCombatBinding>(storyCombatBindingKey(sessionId));
        if (!binding || binding.kind === 'spar' || safeName(binding.playerName) !== slug) continue;
        if (binding.village !== milestone.village || binding.progressIndex !== milestone.progressIndex) continue;
        return session;
    }
    return null;
}
