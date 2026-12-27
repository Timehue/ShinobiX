import { parseTowerRouteChoice } from './_route-choice.js';
import { createHash } from 'node:crypto';
import type { VercelRequest, VercelResponse } from '../_vercel.js';
import { cors, safeName } from '../_utils.js';
import { authedPlayerOrAdmin } from '../_auth.js';
import { enforceRateLimit } from '../_ratelimit.js';
import { kv } from '../_storage.js';
import { getFloor, isPublicFloor } from './_floor-catalog.js';
import { isValidSpireTier } from './_spire-catalog.js';
import { towerModeDisabled } from './_mode-control.js';
import { STORY_TOWER_MIN_LEVEL, towerLevelEligible } from './_story-eligibility.js';
import { kickTowerPlayers } from '../_realtime/notify.js';
import {
    TOWER_PARTY_ID,
    TOWER_PARTY_REQUEST_ID,
    activeTowerPartyForPlayer,
    addGenericTowerAi,
    createTowerParty,
    declineTowerPartyInvitation,
    inviteTowerPartyMember,
    joinTowerParty,
    kickTowerPartyMember,
    leaveTowerParty,
    loadTowerParty,
    resolveTowerPartyCode,
    revokeTowerPartyInvitation,
    removeGenericTowerAi,
    setTowerPartyReady,
    towerPartyInvitations,
    towerPartyHumanMembers,
    towerPartyView,
    type StoredTowerParty,
    type TowerPartyBinding,
    type TowerPartyMutationResult,
} from './_party.js';
import { isNpcTarget } from '../_npc-guard.js';

const VERSION_REQUIRED_ACTIONS = new Set(['accept', 'decline', 'leave', 'ready', 'unready', 'invite', 'kick', 'revoke-invite', 'add-ai', 'remove-ai']);

function parseBody(req: VercelRequest): Record<string, unknown> {
    return typeof req.body === 'string' ? JSON.parse(req.body) : (req.body ?? {}) as Record<string, unknown>;
}

function bindingFrom(input: Record<string, unknown>): TowerPartyBinding | null {
    const routeChoice = parseTowerRouteChoice(input.routeChoice);
    const mode = String(input.mode ?? 'story') === 'spire' ? 'spire' : 'story';
    if (mode === 'spire') {
        const ascensionTier = Math.floor(Number(input.ascensionTier));
        return isValidSpireTier(ascensionTier) ? { mode, ascensionTier, routeChoice } : null;
    }
    const floor = Math.floor(Number(input.floor));
    return isPublicFloor(floor) && getFloor(floor) ? { mode, floor, routeChoice } : null;
}

function mutationFingerprint(body: Record<string, unknown>): string {
    const action = String(body.action ?? '');
    const value = {
        action,
        binding: action === 'create' ? bindingFrom(body) : undefined,
        partyId: String(body.partyId ?? ''),
        inviteCode: String(body.inviteCode ?? '').trim().toUpperCase(),
        target: safeName(String(body.target ?? '')),
        // Bind an idempotency key to the state the route will actually write.
        // `action: ready, ready: false` is accepted for backwards compatibility
        // and is equivalent to unready, so it must not collide with ready:true.
        ready: action === 'ready' ? body.ready !== false : body.ready === true,
    };
    return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

async function envelope(player: string, party?: StoredTowerParty | null, replayed?: boolean) {
    const current = party === undefined ? await activeTowerPartyForPlayer(player) : party;
    return {
        party: current ? towerPartyView(current) : null,
        invitations: await towerPartyInvitations(player),
        ...(replayed === undefined ? {} : { replayed }),
    };
}

function partyAudience(...parties: Array<StoredTowerParty | null | undefined>): string[] {
    const audience = new Set<string>();
    for (const party of parties) {
        if (!party) continue;
        for (const member of towerPartyHumanMembers(party)) audience.add(member.slug);
        for (const invited of party.invitedSlugs) audience.add(invited);
    }
    return [...audience];
}

function publishPartyChange(
    before: StoredTowerParty | null | undefined,
    after: StoredTowerParty,
    reason: 'created' | 'changed' | 'launched' | 'closed' = 'changed',
): void {
    kickTowerPlayers(partyAudience(before, after), {
        channel: 'party',
        reason,
        partyId: after.id,
        version: after.version,
    });
}

function mutationError(res: VercelResponse, result: Exclude<TowerPartyMutationResult, { ok: true }>) {
    return res.status(result.status).json({
        error: result.error,
        errorCode: result.code,
        party: result.party ? towerPartyView(result.party) : null,
    });
}

/** GET polls status/invitations. POST mutates a Tower-only ready room. */
export default async function handler(req: VercelRequest, res: VercelResponse) {
    cors(res, req);
    if (req.method === 'OPTIONS') return res.status(200).end();
    if (req.method !== 'GET' && req.method !== 'POST') return res.status(405).end();
    try {
        const input = req.method === 'GET' ? req.query as Record<string, unknown> : parseBody(req);
        const playerName = safeName(String(input.playerName ?? input.player ?? ''));
        if (!playerName) return res.status(400).json({ error: 'Missing player.', errorCode: 'invalid-player' });
        if (!enforceRateLimit(req, res, 'tower-party-preauth', (req.method === 'GET' ? 90 : 45) * 20, 60_000)) return;
        const identity = await authedPlayerOrAdmin(req, playerName);
        if (!identity) return res.status(401).json({ error: 'Authentication required.' });
        if (!identity.admin && identity.name !== playerName) return res.status(403).json({ error: 'Can only manage your own Tower party presence.' });
        if (!enforceRateLimit(req, res, 'tower-party', req.method === 'GET' ? 90 : 45, 60_000, identity.admin ? playerName : identity.name)) return;
        res.setHeader('Cache-Control', 'private, no-store');

        if (req.method === 'GET') {
            const requestedId = String(input.partyId ?? '');
            if (!requestedId) return res.status(200).json(await envelope(playerName));
            if (!TOWER_PARTY_ID.test(requestedId)) return res.status(400).json({ error: 'Invalid party.', errorCode: 'invalid-party' });
            const requested = await loadTowerParty(requestedId);
            if (!requested) return res.status(404).json({ error: 'That Tower party no longer exists.', errorCode: 'party-not-found' });
            const allowed = identity.admin
                || towerPartyHumanMembers(requested).some(member => member.slug === playerName)
                || requested.invitedSlugs.includes(playerName);
            if (!allowed) return res.status(403).json({ error: 'You cannot view that Tower party.', errorCode: 'party-forbidden' });
            return res.status(200).json(await envelope(playerName, requested));
        }

        const body = input;
        const action = String(body.action ?? '');
        const requestId = String(body.requestId ?? '');
        if (!TOWER_PARTY_REQUEST_ID.test(requestId)) {
            return res.status(400).json({ error: 'A valid request ID is required.', errorCode: 'invalid-request-id' });
        }

        const save = await kv.get<Record<string, unknown>>(`save:${playerName}`);
        const character = save?.character as Record<string, unknown> | undefined;
        if (!character) return res.status(404).json({ error: 'Your save was not found.', errorCode: 'save-not-found' });
        const displayName = String(character.name ?? playerName).slice(0, 40);

        // Recovery, leaving and unreadiness remain available after a rule change.
        const entering = ['create', 'join', 'accept'].includes(action)
            || (action === 'ready' && body.ready !== false);
        if (entering && !identity.admin && !towerLevelEligible(character)) {
            return res.status(403).json({
                error: `Battle Towers unlock at level ${STORY_TOWER_MIN_LEVEL}.`,
                errorCode: 'member-ineligible',
                members: [playerName],
                requiredLevel: STORY_TOWER_MIN_LEVEL,
            });
        }

        if (action === 'create') {
            if (towerModeDisabled()) return res.status(503).json({ error: 'Battle Towers launches are temporarily disabled.', errorCode: 'tower-mode-disabled' });
            const binding = bindingFrom(body);
            if (!binding) return res.status(400).json({ error: 'Choose a valid Tower floor or Spire tier.', errorCode: 'invalid-binding' });
            const result = await createTowerParty({ hostSlug: playerName, displayName, binding });
            if (!result.ok) return mutationError(res, result);
            publishPartyChange(null, result.party, 'created');
            return res.status(200).json(await envelope(playerName, result.party, result.replayed));
        }

        let partyId = String(body.partyId ?? '');
        let preview: StoredTowerParty | null = null;
        if (action === 'join') {
            preview = await resolveTowerPartyCode(String(body.inviteCode ?? ''));
            if (!preview) return res.status(404).json({ error: 'That party is no longer available. Ask the host for a new invitation.', errorCode: 'party-not-found' });
            partyId = preview.id;
        } else {
            if (!TOWER_PARTY_ID.test(partyId)) return res.status(400).json({ error: 'Invalid party.', errorCode: 'invalid-party' });
            preview = await loadTowerParty(partyId);
            if (!preview) return res.status(404).json({ error: 'That Tower party no longer exists.', errorCode: 'party-not-found' });
        }
        const hasSuppliedVersion = Object.prototype.hasOwnProperty.call(body, 'expectedVersion');
        const suppliedVersion = body.expectedVersion;
        const validSuppliedVersion = typeof suppliedVersion === 'number'
            && Number.isSafeInteger(suppliedVersion)
            && suppliedVersion >= 0;
        if ((VERSION_REQUIRED_ACTIONS.has(action) && !validSuppliedVersion)
            || (action === 'join' && hasSuppliedVersion && !validSuppliedVersion)) {
            return res.status(400).json({
                error: 'A valid expectedVersion is required for this party action.',
                errorCode: 'invalid-version',
                party: towerPartyView(preview),
            });
        }
        // A room is invite-only: the code finds the room, but only a player the
        // host invited by name gets in. A joiner by code may not know the current
        // version yet. Every other mutation carries an explicit optimistic version.
        const expectedVersion = validSuppliedVersion ? suppliedVersion : preview.version;
        const fingerprint = mutationFingerprint({ ...body, partyId });

        let result: TowerPartyMutationResult;
        if (action === 'join' || action === 'accept') {
            result = await joinTowerParty({
                actor: playerName,
                displayName,
                partyId,
                requestId,
                expectedVersion,
                fingerprint,
                requireTargetedInvite: true,
            });
        } else if (action === 'decline') {
            result = await declineTowerPartyInvitation({ partyId, actor: playerName, requestId, expectedVersion, fingerprint });
        } else if (action === 'leave') {
            result = await leaveTowerParty({ partyId, actor: playerName, requestId, expectedVersion, fingerprint });
        } else if (action === 'ready' || action === 'unready') {
            result = await setTowerPartyReady({
                partyId,
                actor: playerName,
                ready: action === 'ready' ? body.ready !== false : false,
                requestId,
                expectedVersion,
                fingerprint,
            });
        } else if (action === 'invite') {
            const target = safeName(String(body.target ?? ''));
            if (isNpcTarget(target)) return res.status(400).json({ error: "You can't invite NPCs to a party.", errorCode: 'invalid-target' });
            if (!target || target === playerName || !(await kv.get(`save:${target}`))) {
                return res.status(400).json({ error: 'Choose another current player.', errorCode: 'invalid-target' });
            }
            result = await inviteTowerPartyMember({ partyId, actor: playerName, target, requestId, expectedVersion, fingerprint });
        } else if (action === 'kick') {
            const target = safeName(String(body.target ?? ''));
            if (!target || target === playerName) {
                return res.status(400).json({ error: 'Choose another current party member.', errorCode: 'invalid-target' });
            }
            result = await kickTowerPartyMember({
                partyId,
                actor: playerName,
                target,
                requestId,
                expectedVersion,
                fingerprint,
            });
        } else if (action === 'revoke-invite') {
            const target = safeName(String(body.target ?? ''));
            if (!target || target === playerName) {
                return res.status(400).json({ error: 'Choose another invited player.', errorCode: 'invalid-target' });
            }
            result = await revokeTowerPartyInvitation({
                partyId,
                actor: playerName,
                target,
                requestId,
                expectedVersion,
                fingerprint,
            });
        } else if (action === 'add-ai') {
            result = await addGenericTowerAi({
                partyId,
                actor: playerName,
                requestId,
                expectedVersion,
                fingerprint,
            });
        } else if (action === 'remove-ai') {
            const target = String(body.target ?? '');
            result = await removeGenericTowerAi({
                partyId,
                actor: playerName,
                target,
                requestId,
                expectedVersion,
                fingerprint,
            });
        } else {
            return res.status(400).json({ error: 'Unknown party action.', errorCode: 'unknown-action' });
        }

        if (!result.ok) return mutationError(res, result);
        publishPartyChange(preview, result.party, result.party.status === 'closed' ? 'closed' : 'changed');
        return res.status(200).json(await envelope(playerName, result.party, result.replayed));
    } catch (error) {
        console.error('[towers/party]', error);
        return res.status(500).json({ error: 'Internal server error.' });
    }
}
