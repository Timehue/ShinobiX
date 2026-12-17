import type { VercelRequest, VercelResponse } from '../_vercel.js';
import { kv } from '../_storage.js';
import { cors, safeName } from '../_utils.js';
import { authedPlayerOrAdmin } from '../_auth.js';
import { enforceRateLimit } from '../_ratelimit.js';
import { loadAdminCombatContent } from '../_admin-content.js';
import { buildSoloPveAiEncounter } from '../solo-pve/_ai-encounter.js';
import { STANDARD_PVE_AI_POLICY } from '../solo-pve/_ai-turn-policy.js';
import { writeSoloPveSession } from '../solo-pve/_store.js';
import { discardFailedStart } from '../solo-pve/_discard-start.js';
import { augmentSaveWithForgedDefs } from '../_forged-item-registry.js';
import { findTowerBattleStartConflict, towerBattleActiveErrorBody } from '../_tower-battle-guard.js';
import { isIncapacitated } from '../_elapsed-state.js';
import { settleHeldFights } from '../pve/_held-fights.js';
import { sectorPlace } from '../../shared/sector-geo.js';
import { storyKageForVillage, STORY_KAGE_DIFFICULTY_LABEL, STORY_KAGE_RECOVERY } from '../../shared/story-kage.js';
import { attachStoryTwinCombat } from './_twin-combat.js';
import { findResumableStoryBoss } from './_resume-boss.js';
import {
    createStoryCombatBinding,
    storyBossEligibility,
    storyBossEnemyTemplate,
    storyBossRunId,
    storyCombatBindingKey,
    STORY_COMBAT_SESSION_TTL_SECONDS,
    STORY_VILLAGE_BIOMES,
} from './_authoritative-story-combat.js';

/**
 * Start a sealed, server-resolved story-boss fight for the player's CURRENT
 * milestone. Body: { playerName }. The milestone, opponent, stats, environment,
 * and reward row are all derived server-side from the save.
 * Mirrors api/missions/combat-start.ts.
 */
export default async function handler(req: VercelRequest, res: VercelResponse) {
    cors(res, req);
    if (req.method === 'OPTIONS') return res.status(200).end();
    if (req.method !== 'POST') return res.status(405).end();
    try {
        const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body ?? {});
        const playerName = safeName(String(body.playerName ?? ''));
        if (!playerName) return res.status(400).json({ error: 'Invalid player name.' });
        if (!enforceRateLimit(req, res, 'story-boss-start-preauth', (12) * 20, 60_000)) return;

        const identity = await authedPlayerOrAdmin(req, playerName);
        if (!identity) return res.status(401).json({ error: 'Authentication required.' });
        if (!identity.admin && identity.name !== playerName) return res.status(403).json({ error: 'Can only start your own story battle.' });
        if (!enforceRateLimit(req, res, 'story-boss-start', 12, 60_000, identity.admin ? playerName : identity.name)) return;
        if (!identity.admin && await findTowerBattleStartConflict([playerName])) {
            return res.status(409).json(towerBattleActiveErrorBody());
        }
        // A refreshed tab gets its open (or won but unpaid) fight for this same
        // milestone back, instead of having it abandoned as a walk-away loss
        // below and the boss sealed again (./_resume-boss.ts).
        const resumeSave = await kv.get<Record<string, unknown>>(`save:${playerName}`);
        const resumeChar = resumeSave?.character as Record<string, unknown> | undefined;
        const resumeMilestone = resumeChar ? storyBossEligibility(resumeChar) : null;
        if (resumeChar && resumeMilestone?.ok) {
            const resumed = await findResumableStoryBoss(playerName, resumeChar, resumeMilestone, Date.now());
            if (resumed) return res.status(200).json({ ok: true, runId: resumed.sessionId, session: resumed, resumed: true });
        }

        // Every other fight this player is holding, a lost or lapsed attempt at
        // this boss included, is settled before this one is sealed from the
        // save (api/pve/_held-fights.ts).
        const held = await settleHeldFights(playerName);
        if (!held.ok) return res.status(held.status).json({ error: held.error, errorCode: held.reason });

        const save = await augmentSaveWithForgedDefs(await kv.get<Record<string, unknown>>(`save:${playerName}`));
        const char = save?.character as Record<string, unknown> | undefined;
        if (!save || !char) return res.status(404).json({ error: 'Player save not found.' });
        const currentSector = Math.floor(Number(save.currentSector));
        const fieldBiome = currentSector > 0 ? sectorPlace(currentSector)?.biome : undefined;
        // A hospitalized character starts no new fight — the same rule every
        // other fight entry point applies (api/_elapsed-state.ts). The Hospital
        // screen holds honest clients; this is the server's answer to the rest.
        if (!identity.admin && isIncapacitated(char)) {
            return res.status(409).json({ error: 'You are in the hospital. Recover before starting a fight.', errorCode: 'hospitalized' });
        }
        const eligibility = storyBossEligibility(char);
        if (!eligibility.ok) return res.status(eligibility.status).json({ error: eligibility.error });

        const runId = storyBossRunId();
        const now = Date.now();
        const bossTemplate = storyBossEnemyTemplate({
            village: eligibility.village,
            progressIndex: eligibility.progressIndex,
        });
        const finale = bossTemplate.masterAi === true ? storyKageForVillage(eligibility.village) : undefined;
        const binding = createStoryCombatBinding({
            runId,
            playerName,
            village: eligibility.village,
            progressIndex: eligibility.progressIndex,
            now,
        });
        const session = buildSoloPveAiEncounter({
            sessionId: runId,
            playerName,
            save,
            now,
            profile: bossTemplate,
            admin: await loadAdminCombatContent(),
            difficultyMode: 'STORY',
            aiTurnPolicy: STANDARD_PVE_AI_POLICY,
            encounter: {
                kind: 'story-boss',
                id: `${eligibility.village}:${eligibility.progressIndex}`,
                sourceId: binding.opponentId,
                bindingId: runId,
                ...(finale ? { metadata: {
                    difficultyLabel: STORY_KAGE_DIFFICULTY_LABEL,
                    tacticalTell: finale.tell,
                    recoveryWindow: STORY_KAGE_RECOVERY,
                } } : {}),
            },
            environment: { biome: fieldBiome ?? STORY_VILLAGE_BIOMES[eligibility.village] ?? 'central' },
        });
        attachStoryTwinCombat(session);
        try {
            await writeSoloPveSession(session);
            await kv.set(storyCombatBindingKey(runId), binding, { ex: STORY_COMBAT_SESSION_TTL_SECONDS });
        } catch (error) {
            // A session with no binding is never returned to the client, and it
            // would hold the player "in battle" until it lapsed.
            await discardFailedStart({ playerName, sessionId: runId, keys: [storyCombatBindingKey(runId)] });
            throw error;
        }
        return res.status(200).json({ ok: true, runId, session });
    } catch (err) {
        console.error('[story/boss-start]', err);
        return res.status(500).json({ error: 'Internal server error.' });
    }
}
