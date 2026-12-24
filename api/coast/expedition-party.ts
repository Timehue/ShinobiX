import { createHash } from 'node:crypto';
import type { ApiRequest, ApiResponse } from '../_vercel.js';
import { safeName } from '../_utils.js';
import { enforceRateLimit } from '../_ratelimit.js';
import { kv } from '../_storage.js';
import { isNpcTarget } from '../_npc-guard.js';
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
    towerPartyHumanMembers,
    towerPartyInvitations,
    type StoredTowerParty,
    type TowerPartyMutationResult,
} from '../towers/_party.js';
import { catacombsCaller, catacombsCharacter } from '../catacombs/_http.js';
import { COAST_EXPEDITION_RUNS_PER_DAY } from '../../shared/coast-expeditions.js';
import { COAST_FACTION_NAMES, cleanCoastPledge, type CoastFaction } from '../../shared/coast-factions.js';
import { coastFactionActionCheck } from './_banner.js';
import { activeCoastExpRunId, coastExpRunsToday } from './_expedition.js';
import {
    COAST_EXP_ENTRY_LEVEL,
    COAST_EXP_PARTY_BINDING,
    coastExpPartyDeps,
    coastExpPartyError,
    coastExpPartyView,
    coastRallyOpen,
    loadCoastRally,
    openCoastRallies,
    plantCoastRally,
    readCoastQuestGate,
} from './_expedition-party.js';

/*
 * GET  /api/coast/expedition-party?playerName=…   -> { party, invitations, rallies, entry }
 * POST /api/coast/expedition-party  { playerName, action, requestId, ... }
 *
 *   create                                  open a ready room (you host)
 *   join     { inviteCode }                 enter a room you were invited to by name, found by its code
 *   accept / decline { partyId }            answer an invitation
 *   leave / ready / unready { partyId, expectedVersion }
 *   invite / kick / revoke-invite { partyId, expectedVersion, target }
 *   rally    { partyId }                    Broken Banner: plant the Rally Standard on your room
 *   answer   { partyId }                    join a rallied room of your faction, no invitation needed
 *
 * The host sets out with POST /api/coast/expedition { action: 'start', partyId, ... }.
 */

const deps = coastExpPartyDeps();
// An invitation or a rally shows no version, so answering one runs against the party as it stands.
const VERSIONED = new Set(['leave', 'ready', 'unready', 'invite', 'kick', 'revoke-invite']);
/** The faction whose action the Rally Standard is (plan 7). */
const RALLY_FACTION: CoastFaction = 'banner';

type Entrant = NonNullable<Awaited<ReturnType<typeof catacombsCharacter>>>;

async function pledgeOf(slug: string): Promise<CoastFaction | null> {
    const save = await kv.get<{ character?: Record<string, unknown> }>(`save:${slug}`);
    return cleanCoastPledge(save?.character?.coastPledge)?.faction ?? null;
}

/** The coast's door: level 75 and the first region opened. Each expedition checks its own region at start. */
async function coastAccess(slug: string, character: Entrant | null): Promise<string | null> {
    if (!character) return 'Your save was not found.';
    if (character.level < COAST_EXP_ENTRY_LEVEL) return `${character.displayName} must reach level ${COAST_EXP_ENTRY_LEVEL} to go on a coast expedition.`;
    if ((await readCoastQuestGate(slug)).region < 1) return `${character.displayName} has not reached the coast yet.`;
    return null;
}

async function envelope(slug: string, character: Entrant | null, party?: StoredTowerParty | null) {
    const current = party === undefined ? await activeTowerPartyForPlayer(slug, deps) : party;
    const [invitations, runsToday, activeRunId, pledge, rally] = await Promise.all([
        towerPartyInvitations(slug, deps),
        coastExpRunsToday(slug),
        activeCoastExpRunId(slug),
        pledgeOf(slug),
        current ? loadCoastRally(current.id) : Promise.resolve(null),
    ]);
    const inOpenRoom = !!current && current.status !== 'closed';
    const rallies = pledge && !inOpenRoom ? await openCoastRallies(pledge) : [];
    return {
        party: inOpenRoom ? coastExpPartyView(current!, rally) : null,
        invitations: invitations.map((invite) => ({
            partyId: invite.partyId, hostSlug: invite.hostSlug, hostDisplayName: invite.hostDisplayName, memberCount: invite.memberCount,
        })),
        /** Rooms a member of the player's faction has rallied, open to the player without an invitation. */
        rallies,
        entry: {
            slug,
            minLevel: COAST_EXP_ENTRY_LEVEL,
            level: character?.level ?? 0,
            runsToday,
            runsPerDay: COAST_EXPEDITION_RUNS_PER_DAY,
            activeRunId: activeRunId ?? null,
            pledge,
            /** The Rally Standard is this faction's action. */
            rallyFaction: RALLY_FACTION,
        },
    };
}

/** GET reads the caller's room, invitations, open rallies and limits. POST changes the room. */
export default async function handler(req: ApiRequest, res: ApiResponse) {
    try {
        const caller = await catacombsCaller(req, res, ['GET', 'POST']);
        if (!caller) return;
        const { slug, input } = caller;
        if (!enforceRateLimit(req, res, 'coast-exp-party', req.method === 'GET' ? 90 : 45, 60_000, slug)) return;
        const character = await catacombsCharacter(slug);
        if (req.method === 'GET') return res.status(200).json(await envelope(slug, character));

        if (!character) return res.status(404).json({ error: 'Your save was not found.', errorCode: 'save-not-found' });
        const action = String(input.action ?? '');
        const requestId = String(input.requestId ?? '');
        if (!TOWER_PARTY_REQUEST_ID.test(requestId)) {
            return res.status(400).json({ error: 'That request could not be read. Try again.', errorCode: 'invalid-request-id' });
        }
        // Leaving, declining and unreadying stay open to a player the gate now refuses, so nobody is stuck in a room.
        const entering = action === 'create' || action === 'join' || action === 'accept' || action === 'answer' || action === 'ready';
        if (entering && !caller.admin) {
            const shut = await coastAccess(slug, character);
            if (shut) return res.status(403).json({ error: shut, errorCode: 'coast-gate', requiredLevel: COAST_EXP_ENTRY_LEVEL });
        }

        const fail = (result: Exclude<TowerPartyMutationResult, { ok: true }>) => res.status(result.status).json({
            error: coastExpPartyError(result.error),
            errorCode: result.code,
            party: result.party && result.party.status !== 'closed' ? coastExpPartyView(result.party, null) : null,
        });

        if (action === 'create') {
            const created = await createTowerParty({ hostSlug: slug, displayName: character.displayName, binding: COAST_EXP_PARTY_BINDING }, deps);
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

        if (action === 'rally') {
            // The Broken Banner's faction action: the pledge, the clan's banner and a Dojo (plan 7).
            if (!towerPartyHumanMembers(before).some((member) => member.slug === slug)) {
                return res.status(403).json({ error: 'Plant the standard on your own party.', errorCode: 'not-member' });
            }
            if (before.status !== 'forming') return res.status(409).json({ error: 'This party has already set out.', errorCode: 'party-locked' });
            const allowed = await coastFactionActionCheck(slug, RALLY_FACTION);
            if (!allowed.ok) return res.status(allowed.status).json({ error: allowed.error, errorCode: allowed.code });
            await plantCoastRally({ partyId, by: slug, byName: character.displayName, faction: RALLY_FACTION });
            return res.status(200).json(await envelope(slug, character, before));
        }

        const supplied = input.expectedVersion;
        const hasVersion = typeof supplied === 'number' && Number.isSafeInteger(supplied) && supplied >= 0;
        if (VERSIONED.has(action) && !hasVersion) {
            return res.status(400).json({ error: 'The ready room changed. Open it again and retry.', errorCode: 'invalid-version', party: coastExpPartyView(before, null) });
        }
        const expectedVersion = hasVersion ? supplied as number : before.version;
        const target = safeName(String(input.target ?? ''));
        const fingerprint = createHash('sha256').update(JSON.stringify([action, partyId, target])).digest('hex');
        const base = { partyId, actor: slug, requestId, expectedVersion, fingerprint };

        let result: TowerPartyMutationResult;
        if (action === 'join' || action === 'accept') {
            // Invite-only: the room's code alone lets nobody in. Only an open rally ('answer') needs no invitation.
            result = await joinTowerParty({ ...base, displayName: character.displayName, requireTargetedInvite: true }, deps);
        } else if (action === 'answer') {
            // A rally lets the planter's faction in without an invitation, while the room has a free slot.
            const rally = await loadCoastRally(partyId);
            if (!rally || !coastRallyOpen(before)) return res.status(409).json({ error: 'That rally call has closed.', errorCode: 'rally-closed' });
            if (!caller.admin && (await pledgeOf(slug)) !== rally.faction) {
                return res.status(403).json({ error: `Only players pledged to ${COAST_FACTION_NAMES[rally.faction]} can answer that rally.`, errorCode: 'not-pledged' });
            }
            result = await joinTowerParty({ ...base, displayName: character.displayName, requireTargetedInvite: false }, deps);
        } else if (action === 'decline') {
            result = await declineTowerPartyInvitation(base, deps);
        } else if (action === 'leave') {
            result = await leaveTowerParty(base, deps);
        } else if (action === 'ready' || action === 'unready') {
            result = await setTowerPartyReady({ ...base, ready: action === 'ready' }, deps);
        } else if (action === 'invite') {
            // An invitation the target could never accept is refused here.
            const invited = !target || target === slug || isNpcTarget(target) ? null : await catacombsCharacter(target);
            if (!invited) return res.status(400).json({ error: 'Choose another current player.', errorCode: 'invalid-target' });
            const shut = await coastAccess(target, invited);
            if (shut) return res.status(400).json({ error: shut, errorCode: 'target-coast-gate' });
            result = await inviteTowerPartyMember({ ...base, target }, deps);
        } else if (action === 'kick') {
            result = await kickTowerPartyMember({ ...base, target }, deps);
        } else if (action === 'revoke-invite') {
            result = await revokeTowerPartyInvitation({ ...base, target }, deps);
        } else {
            return res.status(400).json({ error: 'Unknown party action.', errorCode: 'unknown-action' });
        }
        if (!result.ok) return fail(result);
        const mine = result.party.status !== 'closed' && result.party.members.some((member) => member.slug === slug) ? result.party : null;
        return res.status(200).json(await envelope(slug, character, mine));
    } catch (error) {
        console.error('[coast/expedition-party]', error);
        return res.status(500).json({ error: 'The expedition party could not be updated.' });
    }
}
