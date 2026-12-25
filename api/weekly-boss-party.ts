import type { ApiRequest, ApiResponse } from './_vercel.js';
import { authedPlayerOrAdmin } from './_auth.js';
import { isNpcTarget } from './_npc-guard.js';
import { cors, safeName } from './_utils.js';
import { enforceRateLimit } from './_ratelimit.js';
import { blockRelationship } from './player/_blocks.js';
import { kv } from './_storage.js';
import { weeklyBossSpawnIdentity } from './weekly-boss.js';
import { launchPractice, liveWeeklySpawn, practiceBinding, practiceRoom } from './_weekly-boss-practice.js';
import { TOWER_PARTY_REQUEST_ID, activateTowerPartyLaunch, activeTowerPartyForPlayer, createTowerParty, joinTowerParty,
    declineTowerPartyInvitation, inviteTowerPartyMember, leaveTowerParty, loadTowerParty, revokeTowerPartyInvitation,
    setTowerPartyReady, towerPartyHumanMembers, towerPartyInvitations } from './towers/_party.js';

export default async function handler(req: ApiRequest, res: ApiResponse) {
    cors(res, req);
    if (req.method === 'OPTIONS') return res.status(200).end();
    if (req.method !== 'GET' && req.method !== 'POST') return res.status(405).end();
    try {
        const identity = await authedPlayerOrAdmin(req);
        if (!identity || identity.admin || isNpcTarget(identity.name)) return res.status(401).json({ error: 'Sign in as a player to practice.' });
        const slug = identity.name;
        const read = req.method === 'GET';
        if (!enforceRateLimit(req, res, 'weekly-boss-party', read ? 90 : 30, 60000, slug)) return;
        const boss = await liveWeeklySpawn();
        if (!boss) return res.status(409).json({ error: 'No weekly boss is active.' });
        const spawnId = weeklyBossSpawnIdentity(boss);
        const deps = practiceRoom(spawnId);
        const view = async () => {
            let p = await activeTowerPartyForPlayer(slug, deps);
            // A crash after session publication can lose the activation write.
            // Repair that exact launch on a member read without building a new fight.
            if (p?.status === 'launching' && p.launch && await deps.runState?.(p.launch.runId) === 'live') {
                p = await activateTowerPartyLaunch(p.id, p.launch.requestId, p.launch.runId, deps);
            }
            const invitations = p ? [] : (await towerPartyInvitations(slug, deps))
                .map(({ partyId, hostDisplayName, hostSlug, memberCount }) => ({
                    id: partyId, host: hostDisplayName || hostSlug, memberCount,
                }));
            return res.status(200).json({ spawnId, me: slug, invitations, party: p ? {
                id: p.id, version: p.version, host: p.hostSlug, status: p.status,
                invited: p.hostSlug === slug ? p.invitedSlugs : [],
                members: towerPartyHumanMembers(p).map(({ slug, displayName, ready }) => ({ slug, displayName, ready })),
                runId: p.status === 'active' ? p.launch?.runId : undefined,
            } : null });
        };
        if (read) return await view();
        const input = (typeof req.body === 'string' ? JSON.parse(req.body) : req.body) ?? {};
        if (input.spawnId !== spawnId) return res.status(409).json({ error: 'The weekly boss has changed. Refresh the tracker.' });
        const requestId = String(input.requestId ?? '');
        if (!TOWER_PARTY_REQUEST_ID.test(requestId)) return res.status(400).json({ error: 'Invalid request ID.' });
        const action = String(input.action ?? '');
        const save = await kv.get<{ character?: { name?: string } }>(`save:${slug}`);
        const displayName = String(save?.character?.name || slug);
        if (!save?.character) return res.status(404).json({ error: 'Character unavailable.' });
        const fail = (result: { status: number; error: string }) => res.status(result.status).json({
            error: result.error.replace(/Tower party/g, 'practice party').replace('two to four', 'two to three'),
        });
        if (action === 'create') {
            const result = await createTowerParty({ hostSlug: slug, displayName, binding: practiceBinding }, deps);
            return result.ok ? await view() : fail(result);
        }
        const replying = action === 'accept' || action === 'decline';
        const party = replying ? await loadTowerParty(String(input.partyId ?? ''), deps) : await activeTowerPartyForPlayer(slug, deps);
        if (!party || party.id !== input.partyId) return res.status(404).json({ error: 'This practice room is no longer available.' });
        if (replying && !party.invitedSlugs.includes(slug) && !party.receipts.some(r => r.actor === slug && r.requestId === requestId)) {
            return res.status(403).json({ error: 'That invitation is no longer available.' });
        }
        const expectedVersion = replying ? party.version : input.version;
        if (!Number.isSafeInteger(expectedVersion)) return res.status(400).json({ error: 'Missing room version.' });
        const target = safeName(String(input.target ?? ''));
        if (action === 'invite') {
            if (party.hostSlug !== slug) return res.status(403).json({ error: 'Only the host can invite players.' });
            const other = !target || isNpcTarget(target) || party.members.some(m => m.slug === target)
                ? null : await kv.get<{ character?: unknown }>(`save:${target}`);
            if (!other?.character) return res.status(400).json({ error: 'Choose a player outside this room.' });
            const blocked = await blockRelationship(slug, target);
            if (blocked.aBlockedB || blocked.bBlockedA) return res.status(403).json({ error: 'A player block prevents this invitation.' });
        }
        const base = { partyId: party.id, actor: slug, requestId, expectedVersion, fingerprint: target ? `${action}:${target}` : action };
        const result = action === 'accept' ? await joinTowerParty({ ...base, displayName, requireTargetedInvite: true }, deps)
            : action === 'invite' ? await inviteTowerPartyMember({ ...base, target }, deps)
            : action === 'decline' ? await declineTowerPartyInvitation(base, deps)
            : action === 'revoke-invite' ? await revokeTowerPartyInvitation({ ...base, target }, deps)
            : action === 'leave' ? await leaveTowerParty(base, deps)
            : action === 'ready' || action === 'unready' ? await setTowerPartyReady({ ...base, ready: action === 'ready' }, deps)
            : action === 'start' ? await launchPractice(boss, party.id, slug, requestId, expectedVersion, deps)
            : { ok: false as const, status: 400, error: 'Unknown room action.' };
        return result.ok ? await view() : fail(result);
    } catch (error) {
        console.error('[weekly-boss-party]', error);
        return res.status(503).json({ error: 'Could not update practice. Check the room and try again.' });
    }
}
