import { randomUUID } from 'node:crypto';
import { kv } from '../_storage.js';
import { storedValueEquals } from '../_stored-value.js';
import { partyBossPeers } from '../dungeon/_expedition-combat.js';
import { bossReadiness, type ExpeditionVictory } from '../../shared/expedition-combat.js';
import { applyPartyKnockout } from './_engine.js';
import { SOLO_PVE_TERMINAL_TTL_SECONDS, type SoloPveSession } from './_session.js';
import { compareWriteSoloPveSession, readSoloPveSession, repairSoloPveTerminalPublication, soloPveSessionKey } from './_store.js';

function canShare(s: SoloPveSession, finisher: SoloPveSession, at: number) {
    const party = s.expedition;
    return party?.sharedBoss && party.link === finisher.expedition?.link
        && party.allies.some(a => a.name === finisher.ownerSlug)
        && s.encounter.kind === finisher.encounter.kind
        && s.status === 'active' && s.settlementState === 'pending' && !s.terminalEvidence
        && s.createdAt <= at && s.expiresAt > at && s.player.hp > 0 && s.enemy.hp > 0 && !s.enemy.unlimitedHealth
        && (!s.bossHold || s.bossHold.broken)
        && bossReadiness(party.damage, s.bossHold?.broken, s.bossForms?.plan.phases, s.bossForms?.triggered) === 'ready';
}

function sealResult(s: SoloPveSession, result: ExpeditionVictory) {
    const party = s.expedition!;
    party.victory = result;
    for (const ally of party.allies) if (result.members.includes(ally.name)) ally.status = 'won';
}

function teammateVictory(source: SoloPveSession, result: ExpeditionVictory): SoloPveSession {
    const s = structuredClone(source);
    applyPartyKnockout(s, result.finisher);
    sealResult(s, result);
    s.version++;
    s.lastActionAt = result.finishedAt;
    s.expiresAt = result.finishedAt + SOLO_PVE_TERMINAL_TTL_SECONDS * 1000;
    s.terminalEvidence = {
        finishedAt: result.finishedAt, finalMoveToken: 'party-' + randomUUID(), finalVersion: s.version,
        finalEventSeq: s.eventSeq, winner: 'player', outcome: 'win', reason: 'knockout',
        itemsUsed: { ...s.itemsUsed }, settlementState: 'pending',
        ...(s.companionUsage ? { companionUsage: { ...s.companionUsage } } : {}),
    };
    return s;
}

// Every linked boss move compares its original row. A different player's
// finishing blow can therefore win the race without a late move overwriting it.
// No nested session locks. Each player still settles through their own host.
export async function commitPartyMove(expected: SoloPveSession, next: SoloPveSession): Promise<SoloPveSession[] | null> {
    const at = next.terminalEvidence?.finishedAt;
    const entries = at && next.winner === 'player' && next.terminalReason === 'knockout'
        ? await partyBossPeers(next) : [];
    for (let attempt = 0; attempt < 5; attempt++) {
        const peers: SoloPveSession[] = [];
        if (at && entries.length) {
            const rows = await Promise.all(entries.map(e => readSoloPveSession(e.sessionId)));
            for (const [i, s] of rows.entries()) {
                if (s && s.ownerSlug === entries[i]!.name && s.sessionId === entries[i]!.sessionId &&
                    s.lastActionAt <= at && canShare(s, next, at)) peers.push(s);
            }
        }
        if (!at || !peers.length) {
            return await compareWriteSoloPveSession(expected, next) ? [next] : null;
        }
        const result = { finisher: next.ownerSlug, members: [next.ownerSlug, ...peers.map(p => p.ownerSlug)], finishedAt: at };
        const winner = structuredClone(next);
        sealResult(winner, result);
        const before = [expected, ...peers];
        const finished = [winner, ...peers.map(p => teammateVictory(p, result))];
        if (!kv.compareSetMany) throw new Error('Party settlement unavailable');
        let committed: boolean;
        try {
            committed = await kv.compareSetMany(finished.map((s, i) => ({
                op: 'cas' as const, key: soloPveSessionKey(s.sessionId), expected: before[i], value: s, ex: SOLO_PVE_TERMINAL_TTL_SECONDS,
            })));
        } catch (error) {
            if (!storedValueEquals(await readSoloPveSession(winner.sessionId), winner)) throw error;
            committed = true;
        }
        if (committed) {
            await Promise.all(finished.map(repairSoloPveTerminalPublication));
            return finished;
        }
        if (!storedValueEquals(await readSoloPveSession(expected.sessionId), expected)) return null;
    }
    return null;
}
