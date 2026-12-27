import { createHash } from 'node:crypto';
import type { ApiRequest, ApiResponse } from '../_vercel.js';
import { safeName } from '../_utils.js';
import { enforceRateLimit } from '../_ratelimit.js';
import { kv } from '../_storage.js';
import { isNpcTarget } from '../_npc-guard.js';
import { kickCatacombsPlayers } from '../_realtime/notify.js';
import {
    TOWER_PARTY_ID,
    TOWER_PARTY_REQUEST_ID,
    activeTowerPartyForPlayer,
    createTowerParty,
    declineTowerPartyInvitation,
    inviteTowerPartyMember,
    joinTowerParty,
    kickTowerPartyMember,
    leaveTowerParty,
    loadTowerParty,
    resolveTowerPartyCode,
    revokeTowerPartyInvitation,
    setTowerPartyReady,
    towerPartyInvitations,
    type StoredTowerParty,
    type TowerPartyMutationResult,
} from '../towers/_party.js';
import { CATACOMBS_MIN_LEVEL } from '../../shared/catacombs.js';
import { CATACOMBS_PARTY_BINDING, catacombsPartyDeps, catacombsPartyError, catacombsPartyView } from './_party.js';
import { catacombsCaller, catacombsCharacter, sameCatacombsClan, type CatacombsCharacter } from './_http.js';
import { catacombsActiveKey, catacombsRunsToday, loadCatacombsRun } from './_run.js';
import { catacombsRunsPerDay } from './_clan-pass.js';
import { CATACOMBS_CLOSED_ERROR, catacombsClosed } from './_switch.js';

const deps = catacombsPartyDeps();
// An invitation shows no version, so accepting or declining one runs against the party as it stands.
const VERSIONED = new Set(['leave', 'ready', 'unready', 'invite', 'kick', 'revoke-invite']);

async function envelope(slug: string, character: CatacombsCharacter | null, party?: StoredTowerParty | null) {
    const current = party === undefined ? await activeTowerPartyForPlayer(slug, deps) : party;
    const [invitations, runsToday, activeRunId, closed, runsPerDay] = await Promise.all([
        towerPartyInvitations(slug, deps),
        catacombsRunsToday(slug),
        kv.get<string>(catacombsActiveKey(slug)),
        catacombsClosed(),
        catacombsRunsPerDay(character?.clan ?? ''),
    ]);
    // When the member's open run ends, so the Hollow Gate can say how long is left.
    const activeRun = activeRunId ? await loadCatacombsRun(activeRunId) : null;
    return {
        party: current && current.status !== 'closed' ? catacombsPartyView(current) : null,
        invitations: invitations.map((invite) => ({
            partyId: invite.partyId,
            hostSlug: invite.hostSlug,
            hostDisplayName: invite.hostDisplayName,
            memberCount: invite.memberCount,
        })),
        entry: {
            slug,
            minLevel: CATACOMBS_MIN_LEVEL,
            level: character?.level ?? 0,
            eligible: character?.eligible === true,
            clan: character?.clan ?? '',
            runsToday,
            runsPerDay,
            activeRunId: activeRunId ?? null,
            activeRunEndsAt: activeRun?.status === 'active' ? activeRun.endsAt : null,
            /** The owner has closed the mode: no party forms and no run starts. */
            closed,
        },
    };
}

function audience(...parties: Array<StoredTowerParty | null | undefined>): string[] {
    const names = new Set<string>();
    for (const party of parties) {
        for (const member of party?.members ?? []) names.add(member.slug);
        for (const invited of party?.invitedSlugs ?? []) names.add(invited);
    }
    return [...names];
}

/** GET reads the caller's party, invitations and entry limits. POST changes the ready room. */
export default async function handler(req: ApiRequest, res: ApiResponse) {
    try {
        const caller = await catacombsCaller(req, res, ['GET', 'POST']);
        if (!caller) return;
        const { slug, input } = caller;
        if (!enforceRateLimit(req, res, 'catacombs-party', req.method === 'GET' ? 90 : 45, 60_000, slug)) return;
        const character = await catacombsCharacter(slug);
        if (req.method === 'GET') return res.status(200).json(await envelope(slug, character));

        if (!character) return res.status(404).json({ error: 'Your save was not found.', errorCode: 'save-not-found' });
        const action = String(input.action ?? '');
        const requestId = String(input.requestId ?? '');
        if (!TOWER_PARTY_REQUEST_ID.test(requestId)) {
            return res.status(400).json({ error: 'A valid request ID is required.', errorCode: 'invalid-request-id' });
        }
        // Leaving, declining and unreadying stay open to a player the gate now refuses.
        const entering = action === 'create' || action === 'join' || action === 'accept' || action === 'ready';
        // The owner's switch. Leaving, declining and unreadying stay open, so nobody is stuck in a room.
        if (entering && await catacombsClosed()) return res.status(503).json(CATACOMBS_CLOSED_ERROR);
        if (entering && !caller.admin && !character.eligible) {
            return res.status(403).json({ error: `The Catacombs open at level ${CATACOMBS_MIN_LEVEL}.`, errorCode: 'level-gate', requiredLevel: CATACOMBS_MIN_LEVEL });
        }
        if (entering && !caller.admin && !character.clan) {
            return res.status(403).json({ error: 'Join a clan to enter the Catacombs.', errorCode: 'not-in-clan' });
        }

        const fail = (result: Exclude<TowerPartyMutationResult, { ok: true }>) => res.status(result.status).json({
            error: catacombsPartyError(result.error),
            errorCode: result.code,
            party: result.party && result.party.status !== 'closed' ? catacombsPartyView(result.party) : null,
        });

        if (action === 'create') {
            const created = await createTowerParty({ hostSlug: slug, displayName: character.displayName, binding: CATACOMBS_PARTY_BINDING }, deps);
            if (!created.ok) return fail(created);
            return res.status(200).json(await envelope(slug, character, created.party));
        }

        let before: StoredTowerParty | null;
        if (action === 'join') {
            before = await resolveTowerPartyCode(String(input.inviteCode ?? ''), deps);
            if (!before) return res.status(404).json({ error: 'That party is no longer available. Ask the host for a new invitation.', errorCode: 'party-not-found' });
        } else {
            const partyId = String(input.partyId ?? '');
            if (!TOWER_PARTY_ID.test(partyId)) return res.status(400).json({ error: 'Invalid party.', errorCode: 'invalid-party' });
            before = await loadTowerParty(partyId, deps);
            if (!before) return res.status(404).json({ error: 'That party no longer exists.', errorCode: 'party-not-found' });
        }
        const partyId = before.id;
        // A party is one clan's: nobody joins a party led from another clan.
        if ((action === 'join' || action === 'accept') && !caller.admin) {
            const host = await catacombsCharacter(before.hostSlug);
            if (!sameCatacombsClan(character.clan, host?.clan ?? '')) {
                return res.status(403).json({ error: 'That party belongs to another clan.', errorCode: 'other-clan' });
            }
        }
        const supplied = input.expectedVersion;
        const hasVersion = typeof supplied === 'number' && Number.isSafeInteger(supplied) && supplied >= 0;
        if (VERSIONED.has(action) && !hasVersion) {
            return res.status(400).json({ error: 'A valid expectedVersion is required.', errorCode: 'invalid-version', party: catacombsPartyView(before) });
        }
        const expectedVersion = hasVersion ? supplied as number : before.version;
        const target = safeName(String(input.target ?? ''));
        const fingerprint = createHash('sha256').update(JSON.stringify([action, partyId, target])).digest('hex');
        const base = { partyId, actor: slug, requestId, expectedVersion, fingerprint };

        let result: TowerPartyMutationResult;
        if (action === 'join' || action === 'accept') {
            // Invite-only: the room's code alone lets nobody in. The host must have invited the player by name.
            result = await joinTowerParty({ ...base, displayName: character.displayName, requireTargetedInvite: true }, deps);
        } else if (action === 'decline') {
            result = await declineTowerPartyInvitation(base, deps);
        } else if (action === 'leave') {
            result = await leaveTowerParty(base, deps);
        } else if (action === 'ready' || action === 'unready') {
            result = await setTowerPartyReady({ ...base, ready: action === 'ready' }, deps);
        } else if (action === 'invite') {
            // The room is for clanmates of level 50 and up, so an invitation
            // the target could never accept is refused here.
            const invited = !target || target === slug || isNpcTarget(target) ? null : await catacombsCharacter(target);
            if (!invited) return res.status(400).json({ error: 'Choose another current player.', errorCode: 'invalid-target' });
            if (!invited.eligible) return res.status(400).json({ error: `${invited.displayName} is below level ${CATACOMBS_MIN_LEVEL}.`, errorCode: 'target-level-gate' });
            if (!sameCatacombsClan(character.clan, invited.clan)) return res.status(400).json({ error: `${invited.displayName} is not in your clan.`, errorCode: 'target-other-clan' });
            result = await inviteTowerPartyMember({ ...base, target }, deps);
        } else if (action === 'kick') {
            result = await kickTowerPartyMember({ ...base, target }, deps);
        } else if (action === 'revoke-invite') {
            result = await revokeTowerPartyInvitation({ ...base, target }, deps);
        } else {
            return res.status(400).json({ error: 'Unknown party action.', errorCode: 'unknown-action' });
        }
        if (!result.ok) return fail(result);
        kickCatacombsPlayers(audience(before, result.party).filter((name) => name !== slug), { reason: 'party', partyId });
        // The invited player may be anywhere in the game: this is what their invitation notice is shown from.
        if (action === 'invite' && !('replayed' in result && result.replayed)) kickCatacombsPlayers([target], { reason: 'invite', partyId, by: character.displayName });
        const mine = result.party.status !== 'closed' && result.party.members.some((member) => member.slug === slug) ? result.party : null;
        return res.status(200).json(await envelope(slug, character, mine));
    } catch (error) {
        console.error('[catacombs/party]', error);
        return res.status(500).json({ error: 'The Catacombs party could not be updated.' });
    }
}
