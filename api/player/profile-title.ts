import { PROFILE_TITLE_COST, PROFILE_TITLE_STYLE_COST, PROFILE_TITLE_ICON_COST } from '../../shared/profile-settlement.js';
import { avatarBannerById, bannerProgress } from '../../shared/avatar-banners.js';
import { safeLogValue } from '../_safe-log.js';
import type { VercelRequest, VercelResponse } from '../_vercel.js';
import { cors, safeName } from '../_utils.js';
import { authedPlayerOrAdmin } from '../_auth.js';
import { enforceRateLimitKv } from '../_ratelimit.js';
import { mutatePlayerSave } from '../save/_mutate-player-save.js';
import { isAllowedCustomTitle, sanitizeUserText, TEXT_LIMITS } from '../_text-moderation.js';
import { TITLE_ICON_SET, TITLE_STYLE_IDS, isKnownEarnedTitle } from '../_titles-registry.js';
import { getActiveSilence, silenceRefusal } from '../admin/moderation.js';
import { ownsKnownProfileTitle } from './_profile-title-ownership.js';
import { recordEconomyTxn } from '../_economy.js';

// The same ledger tags api/profile/settle.ts uses for these purchases, so one
// sink is never split across two names.
const TITLE_PURCHASE_SOURCES: Record<string, string> = {
    title: 'profile.purchase-title',
    style: 'profile.purchase-title-style',
    icon: 'profile.purchase-title-icon',
};

export default async function handler(req: VercelRequest, res: VercelResponse) {
    cors(res, req); if (req.method === 'OPTIONS') return res.status(200).end(); if (req.method !== 'POST') return res.status(405).end();
    try {
        const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body ?? {}); const playerName = safeName(String(body.playerName ?? '')); const action = String(body.action ?? '');
        if (!playerName) return res.status(400).json({ error: 'Invalid player name.' });
        const identity = await authedPlayerOrAdmin(req, playerName); if (!identity) return res.status(401).json({ error: 'Authentication required.' });
        if (!identity.admin && identity.name !== playerName) return res.status(403).json({ error: 'Can only edit your own profile.' });
        if (!identity.admin && !(await enforceRateLimitKv(req, res, 'profile-title', 20, 60_000, identity.name))) return;
        // A custom title is free text worn in front of every other player, so it
        // gets the same silence gate as chat. Scoped deliberately: clearing a
        // title and selecting an EARNED one are registry picks, not authored
        // speech, and stay available to a silenced player. Only the free-text
        // branch — the one isAllowedCustomTitle() moderates below — is refused.
        if (!identity.admin && action === 'title') {
            const candidate = sanitizeUserText(body.value, TEXT_LIMITS.customTitle);
            if (candidate && !isKnownEarnedTitle(candidate)) {
                const sil = await getActiveSilence(identity.name);
                if (sil) return res.status(403).json(silenceRefusal(sil));
            }
        }
        const result = await mutatePlayerSave(playerName, ({ character }) => {
            let field = ''; let value = ''; let cost = 0;
            if (action === 'banner') {
                // Free and independent of all paid title cosmetics. Check eligibility
                // inside the versioned mutation on every retry, including old saves.
                if (body.value !== '') {
                    const banner = avatarBannerById(body.value);
                    if (!banner) return { ok: false as const, status: 400, error: 'Unknown avatar banner.' };
                    if (bannerProgress(banner, character) < banner.goal) {
                        return { ok: false as const, status: 403, error: 'That avatar banner has not been earned.' };
                    }
                }
                const unchanged = (character.avatarBanner ?? '') === body.value;
                return {
                    ok: true as const,
                    write: !unchanged,
                    character: unchanged ? character : { ...character, avatarBanner: body.value },
                    value: { action, cost: 0 },
                };
            }
            if (action === 'title') {
                field = 'customTitle'; value = sanitizeUserText(body.value, TEXT_LIMITS.customTitle);
                if (!value) cost = 0;
                else if (isKnownEarnedTitle(value)) {
                    if (!ownsKnownProfileTitle(character, value)) return { ok: false as const, status: 403, error: 'That title has not been earned.' };
                } else {
                    // Old or renamed honors must never fall through to a paid free-text purchase.
                    if (body.earnedOnly === true) return { ok: false as const, status: 400, error: "Unknown earned title." };
                    if (!isAllowedCustomTitle(value)) return { ok: false as const, status: 400, error: "That title is not allowed." };
                    cost = PROFILE_TITLE_COST;
                }
            } else if (action === 'style') {
                field = 'customTitleStyle';
                value = String(body.value ?? '');
                if (!TITLE_STYLE_IDS.has(value)) return { ok: false as const, status: 400, error: 'Invalid title style.' };
                cost = value ? PROFILE_TITLE_STYLE_COST : 0;
            } else if (action === 'icon') {
                field = 'customTitleIcon';
                value = String(body.value ?? '');
                if (!TITLE_ICON_SET.has(value)) return { ok: false as const, status: 400, error: 'Invalid title icon.' };
                cost = value ? PROFILE_TITLE_ICON_COST : 0;
            } else return { ok: false as const, status: 400, error: 'Invalid profile action.' };
            if ((character[field] ?? '') === value) {
                return { ok: true as const, write: false, character, value: { action, cost: 0 } };
            }
            if (cost === 0) return { ok: true as const, character: { ...character, [field]: value }, value: { action, cost } };
            const shards = character.fateShards;
            if (typeof shards !== 'number' || !Number.isSafeInteger(shards) || shards < 0) {
                return { ok: false as const, status: 409, error: 'Stored Fate Shard balance is invalid. Contact support.' };
            }
            if (shards < cost) return { ok: false as const, status: 409, error: `Need ${cost} Fate Shards.` };
            return { ok: true as const, character: { ...character, [field]: value, fateShards: shards - cost }, value: { action, cost } };
        });
        if (!result.ok) return res.status(result.status).json({ error: result.error });
        // Economy telemetry (I-19), after the commit. A repeat of the same pick
        // costs 0 and logs nothing.
        if (result.value.cost > 0) {
            void recordEconomyTxn({
                txnId: `profile-title:${playerName}:${result._saveVersion}`,
                player: playerName,
                currency: 'fateShards',
                delta: -result.value.cost,
                source: TITLE_PURCHASE_SOURCES[result.value.action] ?? 'profile.purchase-title',
                balanceAfter: Number(result.character.fateShards ?? 0),
            });
        }
        return res.status(200).json({ ok: true, ...result.value, character: result.character, _saveVersion: result._saveVersion });
    } catch (error) { console.error('[player/profile-title]', safeLogValue(error)); return res.status(500).json({ error: 'Internal server error.' }); }
}
