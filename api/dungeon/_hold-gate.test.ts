import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { dungeonHoldDuelOpen } from './_hold-gate.js';
import type { SoloPveSession } from '../solo-pve/_session.js';

/*
 * Owner ruling 2026-12-04: a hold duel opens only while its Hold is raised in
 * the player's live boss fight, never before the boss fight.
 */
const NOW = 1_800_000_000_000;
const RUN = 'run-token-gate-01';

function liveFight(hold: Partial<NonNullable<SoloPveSession['bossHold']>> | null, over: Partial<SoloPveSession> = {}) {
    return {
        sessionId: 'aifight-gate', status: 'active', expiresAt: NOW + 60_000,
        ...(hold ? { bossHold: { breakerItemId: '', name: 'Card Hold', broken: false, thresholdPct: 66, proof: 'card', runToken: RUN, raised: true, ...hold } } : {}),
        ...over,
    } as unknown as SoloPveSession;
}

const deps = (session: SoloPveSession | null, pointer: unknown = { sessionId: 'aifight-gate' }) => ({
    readPointer: async (name: string) => (name === 'alice' ? pointer : null),
    readSession: async (id: string) => (session && id === session.sessionId ? session : null),
    now: () => NOW,
});

describe('Dungeon hold duels open only while their Hold is raised', () => {
    it('opens the duel the raised Hold waits on, for its own run', async () => {
        assert.equal(await dungeonHoldDuelOpen('alice', RUN, 'card', deps(liveFight({}))), true);
        assert.equal(await dungeonHoldDuelOpen('alice', RUN, 'pet', deps(liveFight({ name: 'Beast Hold', proof: 'pet' }))), true);
    });

    it('stays shut before the boss fight, before the Hold rises, and for anything else', async () => {
        const shut: Array<[string, Parameters<typeof dungeonHoldDuelOpen>]> = [
            ['no live fight', ['alice', RUN, 'card', deps(null, null)]],
            ['a fight with no Hold', ['alice', RUN, 'card', deps(liveFight(null))]],
            ['the Hold not risen yet', ['alice', RUN, 'card', deps(liveFight({ raised: false }))]],
            ['the Hold broken', ['alice', RUN, 'card', deps(liveFight({ broken: true }))]],
            ['the other duel', ['alice', RUN, 'pet', deps(liveFight({}))]],
            ['another run', ['alice', 'run-token-other-1', 'card', deps(liveFight({}))]],
            ['another player', ['bob', RUN, 'card', deps(liveFight({}))]],
            ['a finished fight', ['alice', RUN, 'card', deps(liveFight({}, { status: 'done' }))]],
            ['an expired fight', ['alice', RUN, 'card', deps(liveFight({}, { expiresAt: NOW - 1 }))]],
            ['a pointer to another session', ['alice', RUN, 'card', deps(liveFight({}), { sessionId: 'aifight-other' })]],
        ];
        for (const [why, args] of shut) assert.equal(await dungeonHoldDuelOpen(...args), false, why);
    });
});
