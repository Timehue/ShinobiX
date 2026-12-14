import type { VercelRequest, VercelResponse } from '../_vercel.js';
import { authedPlayerOrAdmin } from '../_auth.js';
import { enforceRateLimitKv } from '../_ratelimit.js';
import { cors, safeName } from '../_utils.js';
import { readSoloPveSession, repairSoloPveTerminalPublication } from './_store.js';
import { reconcileTerminalSoloPveOutcome } from '../pve/_fight-outcome-settlement.js';
import { isSoloPveSessionLapsed, soloPveSessionForResponse } from './_session.js';
import { reconcileLapsedBattle } from '../_battle-lapse.js';
import { settleTerminalGarrisonFight } from './_garrison-terminal-hook.js';
import { bossHoldRaised } from './_boss-hold.js';
import { breakRaisedBossHoldsAtRest } from './_boss-hold-proof.js';
import { receivePartyDamage } from '../dungeon/_expedition-combat.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
    cors(res, req);
    if (req.method === 'OPTIONS') return res.status(200).end();
    if (req.method !== 'GET' && req.method !== 'POST') return res.status(405).end();
    try {
        const source = req.method === 'GET' ? (req.query ?? {}) : (typeof req.body === 'string' ? JSON.parse(req.body) : (req.body ?? {}));
        const playerName = safeName(String(source.playerName ?? ''));
        const sessionId = String(source.sessionId ?? '').slice(0, 128);
        if (!playerName || !sessionId) return res.status(400).json({ error: 'Missing solo-PvE session identity.' });

        const identity = await authedPlayerOrAdmin(req, playerName);
        if (!identity) return res.status(401).json({ error: 'Authentication required.' });
        if (!identity.admin && identity.name !== playerName) return res.status(403).json({ error: 'Can only read your own encounter.' });
        if (!identity.admin && !(await enforceRateLimitKv(req, res, 'solo-pve-state', 180, 60_000, identity.name))) return;

        let session = await readSoloPveSession(sessionId);
        if (!session) return res.status(404).json({ error: 'Solo-PvE session not found.' });
        if (!identity.admin && session.ownerSlug.toLowerCase() !== identity.name.toLowerCase()) {
            return res.status(403).json({ error: 'This solo-PvE session belongs to another player.' });
        }
        // A reconnect repairs an interrupted physical settlement FIRST (a no-op
        // on an active row), so a still-readable expired terminal session never
        // answers 410 with its outcome unsettled.
        await repairSoloPveTerminalPublication(session);
        const outcome = await reconcileTerminalSoloPveOutcome(session, playerName);
        if (outcome && !outcome.ok) return res.status(outcome.status).json({ error: outcome.error });
        // A finished Sector War garrison assault is settled on sight (a no-op
        // for every other encounter, and for one already settled).
        await settleTerminalGarrisonFight(session);
        if(session.status==='done'&&session.encounter.kind==='first-pact-drill'){
            await (await import('../first-pact/_journey-drill.js')).recordTerminalDrill(session);
        }
        // F08: an ACTIVE session past its gameplay expiry is terminalized from
        // its own evidence (the abandon rule at the HP it lapsed with) and its
        // physical consequence settled BEFORE the client learns it expired.
        if (isSoloPveSessionLapsed(session)) {
            await reconcileLapsedBattle({ kind: 'solo-pve', sessionId: session.sessionId }, session.ownerSlug);
            const terminal = await readSoloPveSession(sessionId);
            if (terminal) session = terminal;
            await settleTerminalGarrisonFight(session);
            return res.status(410).json({ error: 'Solo-PvE session expired.', lapsed: true, session });
        }
        // A terminal row past its own retention is readable evidence, not a live fight.
        if (session.expiresAt <= Date.now()) return res.status(410).json({ error: 'Solo-PvE session expired.', session });
        // An Elemental Relic Dungeon boss parked on a raised Hold resumes once
        // the run holds that Hold's duel win, so the screen the player comes
        // back to already shows the fight going on.
        if (bossHoldRaised(session)) session = await breakRaisedBossHoldsAtRest(session.sessionId) ?? session;
        if (session.expedition?.sharedBoss && session.status === 'active') {
            session = await receivePartyDamage(session, Date.now(), 'preview');
        }
        return res.status(200).json({ ok: true, session: soloPveSessionForResponse(session) });
    } catch (error) {
        console.error('[solo-pve/state]', error);
        return res.status(500).json({ error: 'Internal server error.' });
    }
}
