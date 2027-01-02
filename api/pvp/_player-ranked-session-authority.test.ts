import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import {
    RANKED_FORMAT_CONSUMABLE_CHARGES,
    RANKED_FORMAT_DEFAULT_WEAPON_ID,
    RANKED_FORMAT_MAX_CHAKRA,
    RANKED_FORMAT_MAX_HP,
    RANKED_FORMAT_MAX_STAMINA,
    RANKED_FORMAT_NEUTRAL_EQUIPMENT,
} from './_ranked-format.js';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.SESSION_SECRET = 'player-ranked-session-authority-test-secret';
process.env.ENABLE_PLAYER_RANKED_V2 = '1';

type Handler = (req: never, res: never) => Promise<unknown>;
type Out = { statusCode: number; body?: Record<string, any> };

let handler: Handler;
let kv: typeof import('../_storage.js').kv;
let issuePlayerToken: typeof import('../_auth.js').issuePlayerToken;
let mint: typeof import('../_ranked-match-token.js').mintPlayerRankedMatchToken;

const names = ['rankedsessionalice', 'rankedsessionbob', 'rankedsessioncara', 'rankedsessiondan', 'rankedsessionerin', 'rankedsessionfinn'];

function character(name: string) {
    return {
        name,
        level: 24,
        rankedRating: 1000,
        hp: 200,
        maxHp: 200,
        chakra: 100,
        maxChakra: 100,
        stamina: 100,
        maxStamina: 100,
        stats: { strength: 20, defense: 20, speed: 20, intelligence: 20, chakra: 20 },
        jutsu: [],
        // Ranked Format (api/pvp/_ranked-format.ts) replaces this with the
        // neutral kit entirely, so what's equipped here is deliberately
        // irrelevant to a ranked match — it only matters for the non-ranked
        // paths other tests in this suite would exercise.
        equipment: { hand: 'thrown-shuriken' },
        inventory: ['thrown-shuriken'],
        itemStacks: [],
    };
}

function response() {
    const out: Out = { statusCode: 200 };
    const res = {
        setHeader: () => res,
        status(statusCode: number) { out.statusCode = statusCode; return res; },
        json(body: Record<string, any>) { out.body = body; return res; },
        end: () => res,
    };
    return { out, res: res as never };
}

function request(player: string, body: Record<string, unknown>) {
    return {
        method: 'POST',
        body,
        query: {},
        headers: { 'content-type': 'application/json', 'x-player-token': issuePlayerToken(player) },
        socket: { remoteAddress: '127.0.0.1' },
    } as never;
}

async function sessionRequest(a: string, b: string, matchId?: string, seasonId = 1, seasonEpoch = 1, battleId?: string) {
    const out = response();
    await handler(request(a, {
        ...(battleId ? { battleId } : {}),
        p1Character: { name: a },
        p2Character: { name: b },
        ranked: true,
        rankedKind: 'player',
        ...(matchId ? {
            rankedMatchId: matchId,
            rankedSeasonId: seasonId,
            rankedSeasonEpoch: seasonEpoch,
        } : {}),
    }), out.res);
    return out.out;
}

async function pair(a: string, b: string, matchId: string) {
    return mint({
        a, b, aLevel: 24, bLevel: 24, aRating: 1000, bRating: 1000,
        matchId,
    });
}

before(async () => {
    ({ kv } = await import('../_storage.js'));
    ({ issuePlayerToken } = await import('../_auth.js'));
    ({ mintPlayerRankedMatchToken: mint } = await import('../_ranked-match-token.js'));
    const { startRankedSeason } = await import('../cron/_ranked-season.js');
    await startRankedSeason(Date.now());
    await Promise.all(names.map((name) => kv.set(`save:${name}`, { _saveVersion: 1, character: character(name) })));
    handler = (await import('./session.js')).default as unknown as Handler;
});

after(() => {
    delete process.env.SHINOBIX_QA_MEMORY_KV;
    delete process.env.SESSION_SECRET;
    delete process.env.ENABLE_PLAYER_RANKED_V2;
});

test('ranked request without exact match proof returns 409 and never becomes casual', async () => {
    const out = await sessionRequest(names[0], names[1]);
    assert.equal(out.statusCode, 409);
    assert.match(String(out.body?.error), /ranked match proof/i);
    assert.equal(out.body?.session, undefined);
});

test('session binds exact matchId, pair, season, and epoch', async () => {
    const matchId = 'player-ranked-12345678-1234-4123-8123-1234567890ab';
    await pair(names[0], names[1], matchId);
    const out = await sessionRequest(names[0], names[1], matchId);
    assert.equal(out.statusCode, 200);
    assert.equal(out.body?.session?.ranked, false);
    assert.equal(out.body?.session?.baseRewards, false);
    assert.equal(out.body?.session?.playerRankedAuthorityVersion, 2);
    assert.equal(out.body?.session?.rankedFormatVersion, 1);
    assert.equal(out.body?.session?.rankedKind, 'player');
    assert.equal(out.body?.session?.rankedMatchId, matchId);
    assert.equal(out.body?.session?.rankedSeasonId, 1);
    assert.equal(out.body?.session?.rankedSeasonEpoch, 1);
    assert.equal(out.body?.session?.rewardAuthority, 'ranked');
    assert.equal(out.body?.session?.p1?.maxHp, RANKED_FORMAT_MAX_HP, 'ranked health is equalized at the maximum cap');
    assert.equal(out.body?.session?.p2?.maxHp, RANKED_FORMAT_MAX_HP);
    assert.equal(out.body?.session?.p1?.hp, RANKED_FORMAT_MAX_HP, 'fresh ranked PvP starts at the equalized maximum');
    assert.equal(out.body?.session?.p1?.maxChakra, RANKED_FORMAT_MAX_CHAKRA);
    assert.equal(out.body?.session?.p1?.chakra, RANKED_FORMAT_MAX_CHAKRA);
    assert.equal(out.body?.session?.p1?.maxStamina, RANKED_FORMAT_MAX_STAMINA);
    assert.equal(out.body?.session?.p1?.stamina, RANKED_FORMAT_MAX_STAMINA);
    assert.equal(out.body?.session?.p1?.character?.maxHp, RANKED_FORMAT_MAX_HP, 'the ranked session snapshots the equalized resource cap');
    // Ranked Format seals the fixed neutral kit, not either fighter's real
    // gear — a fighter's own equipped item (even a grandfathered
    // hand->thrown definition) is never a key here at all.
    assert.equal(out.body?.session?.itemCharges?.p1?.['thrown-shuriken'], undefined);
    assert.equal(out.body?.session?.itemCharges?.p2?.['thrown-shuriken'], undefined);
    assert.equal(
        out.body?.session?.itemCharges?.p1?.[RANKED_FORMAT_NEUTRAL_EQUIPMENT.thrown],
        RANKED_FORMAT_CONSUMABLE_CHARGES,
        'ranked format seals the fixed neutral throwable charge instead',
    );
    assert.equal(
        out.body?.session?.itemCharges?.p2?.[RANKED_FORMAT_NEUTRAL_EQUIPMENT.thrown],
        RANKED_FORMAT_CONSUMABLE_CHARGES,
    );
    assert.equal(out.body?.session?.p1?.character?.equipment?.hand, RANKED_FORMAT_DEFAULT_WEAPON_ID,
        'no saved preference resolves to the fixed default legendary weapon');
});

test('session admission precommit failure leaves queued proof retryable', async () => {
    const matchId = 'player-ranked-22345678-1234-4123-8123-1234567890ab';
    await pair(names[2], names[3], matchId);
    const original = kv.compareSet.bind(kv);
    let failed = false;
    kv.compareSet = (async (key: string, expected: unknown | null, value: unknown, options?: { ex?: number }) => {
        const gate = value as { playerAdmissions?: Array<{ matchId?: string; phase?: string }> };
        if (key === 'ranked:season:authority'
            && gate.playerAdmissions?.some((entry) => entry.matchId === matchId && entry.phase === 'active')
            && !failed) {
            failed = true;
            throw new Error('activation-precommit');
        }
        return original(key, expected, value, options);
    }) as typeof kv.compareSet;
    const originalError = console.error;
    console.error = () => undefined;
    try {
        const interrupted = await sessionRequest(names[2], names[3], matchId);
        assert.equal(interrupted.statusCode, 503);
    } finally {
        kv.compareSet = original as typeof kv.compareSet;
        console.error = originalError;
    }
    const retry = await sessionRequest(names[2], names[3], matchId);
    assert.equal(retry.statusCode, 200);
    assert.equal(retry.body?.session?.rankedMatchId, matchId);
});

test('session recognizes activation and session-publication lost acknowledgements', async () => {
    const matchId = 'player-ranked-32345678-1234-4123-8123-1234567890ab';
    await pair(names[4], names[5], matchId);
    const originalCas = kv.compareSet.bind(kv);
    const originalSet = kv.set.bind(kv);
    let lostActivation = false;
    let lostSession = false;
    kv.compareSet = (async (key: string, expected: unknown | null, value: unknown, options?: { ex?: number }) => {
        const committed = await originalCas(key, expected, value, options);
        const gate = value as { playerAdmissions?: Array<{ matchId?: string; phase?: string }> };
        if (committed
            && key === 'ranked:season:authority'
            && gate.playerAdmissions?.some((entry) => entry.matchId === matchId && entry.phase === 'active')
            && !lostActivation) {
            lostActivation = true;
            throw new Error('activation-lost-ack');
        }
        return committed;
    }) as typeof kv.compareSet;
    kv.set = (async (key: string, value: unknown, options?: { ex?: number; nx?: boolean }) => {
        const result = await originalSet(key, value, options);
        if (key.startsWith('pvp:pvp-') && !lostSession) {
            lostSession = true;
            throw new Error('session-lost-ack');
        }
        return result;
    }) as typeof kv.set;
    try {
        const out = await sessionRequest(names[4], names[5], matchId);
        assert.equal(out.statusCode, 200);
        assert.equal(out.body?.session?.rankedMatchId, matchId);
        assert.equal(lostActivation, true);
        assert.equal(lostSession, true);
    } finally {
        kv.compareSet = originalCas as typeof kv.compareSet;
        kv.set = originalSet as typeof kv.set;
    }
});

test('mismatched client season or epoch returns 409 without consuming the queued admission', async () => {
    const matchId = 'player-ranked-52345678-1234-4123-8123-1234567890ab';
    const a = 'rankedsessionirene';
    const b = 'rankedsessionjules';
    await Promise.all([
        kv.set(`save:${a}`, { _saveVersion: 1, character: character(a) }),
        kv.set(`save:${b}`, { _saveVersion: 1, character: character(b) }),
    ]);
    await pair(a, b, matchId);

    const stale = await sessionRequest(a, b, matchId, 1, 999);
    assert.equal(stale.statusCode, 409);
    assert.equal(stale.body?.session, undefined);

    const retry = await sessionRequest(a, b, matchId, 1, 1);
    assert.equal(retry.statusCode, 200);
    assert.equal(retry.body?.session?.rankedMatchId, matchId);
});

test('active retry rejects a battle row whose season authority was corrupted', async () => {
    const matchId = 'player-ranked-42345678-1234-4123-8123-1234567890ab';
    const a = 'rankedsessiongrace';
    const b = 'rankedsessionhugo';
    await Promise.all([
        kv.set(`save:${a}`, { _saveVersion: 1, character: character(a) }),
        kv.set(`save:${b}`, { _saveVersion: 1, character: character(b) }),
    ]);
    await pair(a, b, matchId);
    const created = await sessionRequest(a, b, matchId);
    assert.equal(created.statusCode, 200);
    const battleId = String(created.body?.battleId);
    const session = await kv.get<Record<string, unknown>>(`pvp:${battleId}`);
    assert.ok(session);
    await kv.set(`pvp:${battleId}`, { ...session, rankedSeasonEpoch: 999 }, { ex: 900 });

    const originalError = console.error;
    console.error = () => undefined;
    try {
        const retry = await sessionRequest(a, b, matchId);
        assert.equal(retry.statusCode, 503);
        assert.match(String(retry.body?.error), /confirm the ranked session/i);
    } finally {
        console.error = originalError;
        await kv.set(`pvp:${battleId}`, session, { ex: 900 });
    }
});


// Interleave the real season transition immediately after the battle row is
// inserted. Other tests keep their active admissions in the same fixture.
async function interruptRankedPublication(
    id: string,
    interrupt: (battleId: string, session: Record<string, unknown>) => Promise<void>,
) {
    const a = 'frost' + id, b = 'willow' + id;
    const matchId = 'player-ranked-' + id.padStart(8, 'a') + '-2345-4567-8123-1234567890bc';
    await Promise.all([a, b].map(name => kv.set('save:' + name, { _saveVersion: 1, character: character(name) })));
    await pair(a, b, matchId);
    const original = kv.set.bind(kv);
    let battleId = '';
    kv.set = (async (key: string, value: unknown, options?: { ex?: number; nx?: boolean }) => {
        const result = await original(key, value, options);
        const session = value as Record<string, unknown>;
        if (result === 'OK' && !battleId && key.startsWith('pvp:pvp-') && session?.rankedMatchId === matchId) {
            battleId = key.slice(4);
            await interrupt(battleId, session);
        }
        return result;
    }) as typeof kv.set;
    try {
        const result = await sessionRequest(a, b, matchId);
        assert.ok(battleId);
        return { result, battleId, a, b, matchId };
    } finally {
        kv.set = original as typeof kv.set;
    }
}
test('closing after the session insert blocks activation and both creation retries', async () => {
    const { PET_RANKED_SEASON_GATE_KEY, closePetRankedSeasonGate, getPlayerRankedAdmission, playerRankedSessionIsFencedForClose } =
        await import('../pet/_ranked-preparation.js');
    const open = await kv.get(PET_RANKED_SEASON_GATE_KEY);
    let transitionId = '';
    try {
        const { result, a, b, battleId, matchId } = await interruptRankedPublication('a1', async () => {
            transitionId = (await closePetRankedSeasonGate(kv, 1)).transitionId!;
        });
        assert.equal(result.statusCode, 409);
        assert.equal(result.body?.errorCode, 'pvp-ranked-no-contest');
        assert.ok(transitionId);
        const row = await kv.get('pvp:' + battleId);
        const admission = (await getPlayerRankedAdmission(kv, matchId))!;
        assert.equal(playerRankedSessionIsFencedForClose(row, admission, transitionId), true);
        assert.equal(await kv.get('pvp:pending-session:' + a), null);
        assert.equal((await sessionRequest(a, b, matchId)).statusCode, 409);
        assert.equal((await sessionRequest(a, b, matchId, 1, 1, battleId)).statusCode, 409);
        assert.deepEqual(await kv.get('pvp:' + battleId), row);
        assert.equal(await kv.get('pvp:pending-session:' + a), null);
        assert.equal(await kv.get('pvp:rewarded:' + a + ':' + battleId), null);
    } finally { await kv.set(PET_RANKED_SEASON_GATE_KEY, open); }
});

test('a confirmed ranked session cannot resume on either route after the close fence', async () => {
    const { PET_RANKED_SEASON_GATE_KEY, closePetRankedSeasonGate, getPlayerRankedAdmission } = await import('../pet/_ranked-preparation.js');
    const { fencePlayerRankedSessionForClose } = await import('./_session-mutation.js');
    const open = await kv.get(PET_RANKED_SEASON_GATE_KEY);
    try {
        const { result, a, b, battleId, matchId } = await interruptRankedPublication('a2', async () => {});
        assert.equal(result.statusCode, 200);
        const gate = await closePetRankedSeasonGate(kv, 1);
        const admission = (await getPlayerRankedAdmission(kv, matchId))!;
        await fencePlayerRankedSessionForClose(kv, admission, gate.transitionId!, Date.now());
        assert.equal((await sessionRequest(a, b, matchId, 1, 1, battleId)).statusCode, 409);
        assert.equal((await sessionRequest(a, b, matchId)).statusCode, 409);
    } finally { await kv.set(PET_RANKED_SEASON_GATE_KEY, open); }
});

test('a gate confirmation interrupted before commit is repaired on the identical retry', async () => {
    const { PET_RANKED_SEASON_GATE_KEY, getPlayerRankedAdmission } = await import('../pet/_ranked-preparation.js');
    const original = kv.compareSet.bind(kv);
    let interrupted = false;
    try {
        const { result, a, b, battleId, matchId } = await interruptRankedPublication('a3', async () => {
            kv.compareSet = (async (key: string, expected: unknown, value: unknown, options?: { ex?: number }) => {
                if (key === PET_RANKED_SEASON_GATE_KEY && !interrupted) {
                    interrupted = true;
                    throw new Error('player-ranked-confirmation-interrupted');
                }
                return original(key, expected, value, options);
            }) as typeof kv.compareSet;
        });
        assert.equal(interrupted, true);
        assert.equal(result.statusCode, 503);
        const row = await kv.get('pvp:' + battleId);
        assert.equal((await getPlayerRankedAdmission(kv, matchId))?.sessionPublishedAt, null);
        const retry = await sessionRequest(a, b, matchId, 1, 1, battleId);
        assert.equal(retry.statusCode, 200);
        assert.equal(retry.body?.battleId, battleId);
        assert.ok((await getPlayerRankedAdmission(kv, matchId))?.sessionPublishedAt);
        assert.deepEqual(await kv.get('pvp:' + battleId), row);
        const { loadPvpPendingSessionPointer } = await import('./_pending-session.js');
        assert.equal((await loadPvpPendingSessionPointer(kv, a))?.phase, 'active');
    } finally {
        kv.compareSet = original as typeof kv.compareSet;
    }
});

test('a terminal match that wins the season-close race remains intact', async () => {
    const { PET_RANKED_SEASON_GATE_KEY, closePetRankedSeasonGate } = await import('../pet/_ranked-preparation.js');
    const open = await kv.get(PET_RANKED_SEASON_GATE_KEY);
    let completed: Record<string, unknown> | undefined;
    try {
        const { battleId, result, a, b, matchId } = await interruptRankedPublication('a4', async (id, session) => {
            completed = { ...session, status: 'done', winner: 'p1', endedAt: Date.now() };
            await kv.set('pvp:' + id, completed);
            await closePetRankedSeasonGate(kv, 1);
        });
        assert.ok(completed);
        assert.deepEqual(await kv.get('pvp:' + battleId), completed);
        assert.notEqual(result.body?.session?.status, 'active');
        assert.equal(result.statusCode, 200);
        assert.deepEqual(result.body?.session, completed, 'the original response must show the saved win');
        assert.equal(result.body?.resumed, true);
        for (const id of [undefined, battleId]) {
            const retry = await sessionRequest(a, b, matchId, 1, 1, id);
            assert.equal(retry.statusCode, 200);
            assert.deepEqual(retry.body?.session, completed);
        }
        assert.deepEqual(await kv.get('pvp:' + battleId), completed);
        assert.equal(await kv.get('pvp:rewarded:' + a + ':' + battleId), null, 'publication is not reward settlement');
    } finally { await kv.set(PET_RANKED_SEASON_GATE_KEY, open); }
});
test('a disappeared admission retires only its exact unpublished battle, even after a lost reply', async () => {
    const { PET_RANKED_SEASON_GATE_KEY, playerRankedOrphanTombstoneMatchesAdmission, getPlayerRankedAdmission } =
        await import('../pet/_ranked-preparation.js');
    const open = await kv.get(PET_RANKED_SEASON_GATE_KEY);
    const original = kv.compareSet.bind(kv);
    let admission: Awaited<ReturnType<typeof getPlayerRankedAdmission>>;
    let lost = false;
    try {
        const { battleId, result, a } = await interruptRankedPublication('a5', async (id, session) => {
            admission = await getPlayerRankedAdmission(kv, String(session.rankedMatchId));
            await kv.set(PET_RANKED_SEASON_GATE_KEY, open);
            kv.compareSet = (async (key: string, expected: unknown, value: unknown, options?: { ex?: number }) => {
                const committed = await original(key, expected, value, options);
                if (key === 'pvp:' + id && committed && !lost) {
                    lost = true;
                    throw new Error('lost-cancellation-reply');
                }
                return committed;
            }) as typeof kv.compareSet;
        });
        assert.equal(result.statusCode, 409);
        assert.ok(lost);
        assert.ok(admission!);
        assert.equal(playerRankedOrphanTombstoneMatchesAdmission(await kv.get('pvp:' + battleId), admission!), true);
        assert.equal(await kv.get('pvp:pending-session:' + a), null);
    } finally {
        kv.compareSet = original as typeof kv.compareSet;
        await kv.set(PET_RANKED_SEASON_GATE_KEY, open);
    }
});
test('a different battle occupying the same key survives a publication conflict', async () => {
    const { PET_RANKED_SEASON_GATE_KEY } = await import('../pet/_ranked-preparation.js');
    const open = await kv.get(PET_RANKED_SEASON_GATE_KEY);
    const replacement = { battleId: 'foreign', status: 'active', stateRevision: 42 };
    const { result, battleId } = await interruptRankedPublication('a6', async id => {
        await kv.set('pvp:' + id, replacement);
        await kv.set(PET_RANKED_SEASON_GATE_KEY, open);
    });
    assert.equal(result.statusCode, 503);
    assert.deepEqual(await kv.get('pvp:' + battleId), replacement);
});
test('the match-only retry finishes activation after an interrupted confirmation', async () => {
    const { PET_RANKED_SEASON_GATE_KEY, getPlayerRankedAdmission } = await import('../pet/_ranked-preparation.js');
    const { loadPvpPendingSessionPointer } = await import('./_pending-session.js');
    const original = kv.compareSet.bind(kv);
    let fault = false;
    try {
        const { result, a, b, battleId, matchId } = await interruptRankedPublication('a7', async () => {
            kv.compareSet = (async (key: string, expected: unknown, value: unknown, options?: { ex?: number }) => {
                if (key === PET_RANKED_SEASON_GATE_KEY && !fault) {
                    fault = true;
                    throw new Error('player-ranked-confirmation-interrupted');
                }
                return original(key, expected, value, options);
            }) as typeof kv.compareSet;
        });
        assert.equal(result.statusCode, 503);
        assert.equal((await loadPvpPendingSessionPointer(kv, a))?.phase, 'reserving');
        const retry = await sessionRequest(a, b, matchId);
        assert.equal(retry.statusCode, 200);
        assert.equal(retry.body?.battleId, battleId);
        assert.ok((await getPlayerRankedAdmission(kv, matchId))?.sessionPublishedAt);
        assert.equal((await loadPvpPendingSessionPointer(kv, a))?.phase, 'active');
    } finally { kv.compareSet = original as typeof kv.compareSet; }
});

test('a terminal replacement with a different creation time is never returned for the original request', async () => {
    const { PET_RANKED_SEASON_GATE_KEY, closePetRankedSeasonGate } = await import('../pet/_ranked-preparation.js');
    const open = await kv.get(PET_RANKED_SEASON_GATE_KEY);
    let replacement: Record<string, unknown> | undefined;
    try {
        const { battleId, result } = await interruptRankedPublication('a8', async (id, session) => {
            replacement = { ...session, createdAt: Number(session.createdAt) + 1, status: 'done', winner: 'p2', endedAt: Date.now() + 100 };
            await kv.set('pvp:' + id, replacement);
            await closePetRankedSeasonGate(kv, 1);
        });
        assert.equal(result.statusCode, 503, 'an identity conflict needs recovery');
        assert.equal(result.body?.session, undefined);
        assert.deepEqual(await kv.get('pvp:' + battleId), replacement);
    } finally { await kv.set(PET_RANKED_SEASON_GATE_KEY, open); }
});

for (const useBattleId of [false, true]) {
    test(`a ${useBattleId ? 'stable' : 'queue'} retry returns a win committed between reading the row and closing the season`, async () => {
        const { PET_RANKED_SEASON_GATE_KEY, closePetRankedSeasonGate } = await import('../pet/_ranked-preparation.js');
        const open = await kv.get(PET_RANKED_SEASON_GATE_KEY);
        const original = kv.get.bind(kv);
        try {
            const { result, battleId, a, b, matchId } = await interruptRankedPublication(useBattleId ? 'aa' : 'a9', async () => {});
            assert.equal(result.statusCode, 200);
            const key = 'pvp:' + battleId;
            let completed: Record<string, unknown> | undefined;
            kv.get = (async (name: string) => {
                const row = await original<Record<string, unknown>>(name);
                if (!completed && name === key && row?.status === 'active') {
                    completed = { ...row, status: 'done', winner: 'p2', endedAt: Date.now() };
                    await kv.set(key, completed);
                    await closePetRankedSeasonGate(kv, 1);
                }
                return row;
            }) as typeof kv.get;
            const retry = await sessionRequest(a, b, matchId, 1, 1, useBattleId ? battleId : undefined);
            assert.ok(completed);
            assert.equal(retry.statusCode, 200);
            assert.deepEqual(retry.body?.session, completed);
            assert.deepEqual(await original(key), completed);
        } finally {
            kv.get = original;
            await kv.set(PET_RANKED_SEASON_GATE_KEY, open);
        }
    });
}
