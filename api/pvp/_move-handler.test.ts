import { before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { syncBuiltinESMExports } from 'node:module';
import { isDeepStrictEqual } from 'node:util';
import { activeCombatStatuses } from '../combat-core/statuses.js';
import { ITEM_CATALOG } from './_item-catalog.js';
import { RANKED_FORMAT_LEGENDARY_WEAPON_IDS, RANKED_FORMAT_MAX_HP, RANKED_FORMAT_MAX_STATS } from './_ranked-format.js';
import type { PvpFighter, PvpSession, PvpStatus } from './session.js';

process.env.SUPABASE_URL ??= 'http://localhost:1';
process.env.SUPABASE_SERVICE_KEY ??= 'x';
process.env.SESSION_SECRET = 'pvp-move-handler-test-secret';
process.env.DISABLE_COMBAT_RECEIPTS = '1';

const store = new Map<string, unknown>();
const clone = <T>(v: T): T => (v === undefined || v === null) ? null as T : JSON.parse(JSON.stringify(v));
let beforeCompareSet: ((key: string, expected: unknown, value: unknown) => Promise<void> | void) | null = null;

type Handler = (req: never, res: never) => Promise<unknown>;
let moveHandler: Handler;
let applyJutsu: typeof import('./move.js').applyJutsu;
let applyDoTs: typeof import('./move.js').applyDoTs;
let poisonSpendDamage: typeof import('./move.js').poisonSpendDamage;
let issuePlayerToken: (name: string, ttlMs?: number) => string | null;

before(async () => {
    const storage = await import('../_storage.js');
    const kv = storage.kv;
    kv.get = async <T,>(key: string) => clone(store.get(key)) as T | null;
    kv.set = async (key: string, value: unknown, options?: { ex?: number; nx?: boolean }) => {
        if (options?.nx && store.has(key)) return null;
        store.set(key, clone(value));
        return 'OK' as const;
    };
    kv.compareSet = async (key: string, expected: unknown, value: unknown) => {
        await beforeCompareSet?.(key, clone(expected), clone(value));
        const current = store.has(key) ? clone(store.get(key)) : null;
        if (!isDeepStrictEqual(current, expected)) return false;
        store.set(key, clone(value));
        return true;
    };
    kv.del = async (...keys: string[]) => keys.reduce((n, key) => n + (store.delete(key) ? 1 : 0), 0);
    kv.delIfEqual = async (key: string, expected: string) => {
        if (store.get(key) !== expected) return false;
        store.delete(key);
        return true;
    };
    kv.incr = async (key: string) => {
        const next = (Number(store.get(key)) || 0) + 1;
        store.set(key, next);
        return next;
    };
    kv.keys = async (pattern: string) => {
        const prefix = pattern.replace(/\*.*$/, '');
        return [...store.keys()].filter((key) => key.startsWith(prefix));
    };
    kv.mget = async (...keys: string[]) => keys.map((key) => clone(store.get(key))) as never;
    kv.hgetall = async <T,>(key: string) => clone(store.get(key)) as T | null;
    (kv as unknown as Record<string, unknown>).hkeys = async (key: string) => Object.keys((store.get(key) as object) ?? {});
    (kv as unknown as Record<string, unknown>).hset = async (key: string, fields: Record<string, unknown>) => {
        store.set(key, { ...((store.get(key) as object) ?? {}), ...clone(fields) as object });
        return Object.keys(fields).length;
    };
    (kv as unknown as Record<string, unknown>).hdel = async (key: string, ...fields: string[]) => {
        const current = { ...((store.get(key) as Record<string, unknown>) ?? {}) };
        let removed = 0;
        for (const field of fields) {
            if (field in current) {
                delete current[field];
                removed++;
            }
        }
        store.set(key, current);
        return removed;
    };

    const moveModule = await import('./move.js');
    moveHandler = moveModule.default as unknown as Handler;
    applyJutsu = moveModule.applyJutsu;
    applyDoTs = moveModule.applyDoTs;
    poisonSpendDamage = moveModule.poisonSpendDamage;
    issuePlayerToken = (await import('../_auth.js')).issuePlayerToken;
});

beforeEach(() => {
    store.clear();
    beforeCompareSet = null;
});

function fakeReq(playerName: string, body: Record<string, unknown>) {
    const token = issuePlayerToken(playerName);
    assert.ok(token, 'test session token should be minted');
    return {
        method: 'POST',
        body: { playerName, ...body },
        headers: {
            'x-player-name': playerName,
            'x-player-token': token,
            'x-forwarded-for': '10.0.0.1',
        },
        socket: { remoteAddress: '10.0.0.1' },
    } as never;
}

function fakeRes() {
    const out = { statusCode: 200, body: undefined as unknown, headers: {} as Record<string, unknown> };
    const res = {
        setHeader: (key: string, value: unknown) => { out.headers[key] = value; return res; },
        status: (code: number) => { out.statusCode = code; return res; },
        json: (body: unknown) => { out.body = body; return res; },
        end: () => res,
    };
    return { res: res as never, out };
}

async function postMove(playerName: string, body: Record<string, unknown>) {
    const { res, out } = fakeRes();
    await moveHandler(fakeReq(playerName, body), res);
    return out;
}

const stats = {
    strength: 500,
    speed: 500,
    intelligence: 500,
    willpower: 500,
    bukijutsuOffense: 500,
    bukijutsuDefense: 500,
    taijutsuOffense: 500,
    taijutsuDefense: 500,
    genjutsuOffense: 500,
    genjutsuDefense: 500,
    ninjutsuOffense: 500,
    ninjutsuDefense: 500,
};

const blast = {
    id: 'blast',
    name: 'Test Blast',
    type: 'Ninjutsu',
    target: 'OPPONENT',
    range: 1,
    ap: 60,
    cooldown: 3,
    chakraCost: 25,
    staminaCost: 15,
    effectPower: 30,
    isUtility: false,
    tags: [],
};

const supportJutsu = {
    id: 'support',
    name: 'Test Support',
    type: 'Ninjutsu',
    target: 'SELF',
    range: 0,
    ap: 40,
    cooldown: 2,
    chakraCost: 5,
    staminaCost: 0,
    effectPower: 0,
    isUtility: true,
    tags: [{ name: 'Heal' }, { name: 'Shield' }],
};

const buffedElementAttack = {
    id: 'buffed-element',
    name: 'Buffed Element',
    type: 'Ninjutsu',
    element: 'Lava',
    target: 'OPPONENT',
    range: 1,
    ap: 60,
    cooldown: 3,
    chakraCost: 25,
    staminaCost: 15,
    effectPower: 30,
    isUtility: false,
    tags: [{ name: 'Increase Damage Given', percent: 20 }],
};

const crystalAttack = {
    id: 'crystal-lance',
    name: 'Crystal Lance',
    type: 'Ninjutsu',
    element: 'Crystal',
    target: 'OPPONENT',
    range: 1,
    ap: 60,
    cooldown: 3,
    chakraCost: 25,
    staminaCost: 15,
    effectPower: 30,
    isUtility: false,
    tags: [],
};

const pushJutsu = {
    id: 'push-test',
    name: 'Push Test',
    type: 'Ninjutsu',
    element: 'None',
    target: 'OPPONENT',
    range: 1,
    ap: 40,
    cooldown: 1,
    chakraCost: 5,
    staminaCost: 0,
    effectPower: 0,
    isUtility: false,
    tags: [{ name: 'Push', percent: 0 }],
};

const flickerJutsu = {
    id: 'flicker',
    name: 'Flicker',
    type: 'Taijutsu',
    element: 'None',
    target: 'EMPTY_GROUND',
    range: 5,
    ap: 20,
    cooldown: 2,
    chakraCost: 25,
    staminaCost: 25,
    effectPower: 1,
    method: 'SINGLE',
    tags: [{ name: 'Move', percent: 0 }],
};

const singleMoveWithSecondaryTags = {
    id: 'single-move-secondary',
    name: 'Tagged Step',
    type: 'Genjutsu',
    element: 'Wind',
    target: 'EMPTY_GROUND',
    range: 3,
    ap: 60,
    cooldown: 2,
    chakraCost: 25,
    staminaCost: 25,
    // Deliberately non-zero and 60 AP: SINGLE movement owns utility tags, not a
    // remote damage hit. The handler must apply an explicit zero-damage cap;
    // effectPower=0 alone still gains mastery EP at this tier.
    effectPower: 40,
    method: 'SINGLE',
    tags: [
        { name: 'Move', percent: 0 },
        { name: 'Pierce', percent: 0 },
        { name: 'Wound', percent: 30 },
        { name: 'Siphon', percent: 30 },
        { name: 'Reflect', percent: 30 },
        { name: 'Decrease Damage Given', percent: 30 },
    ],
};

const ringMoveWithPierce = {
    id: 'ring-move-pierce',
    name: 'Piercing Ring Dash',
    type: 'Taijutsu',
    element: 'Wind',
    target: 'EMPTY_GROUND',
    range: 3,
    ap: 60,
    cooldown: 2,
    chakraCost: 25,
    staminaCost: 25,
    effectPower: 40,
    method: 'AOE_CIRCLE',
    tags: [{ name: 'Move', percent: 0 }, { name: 'Pierce', percent: 0 }],
};

const phaseAwareGroundJutsu = {
    id: 'phase-aware-ground',
    name: 'Phase-Aware Ground',
    type: 'Genjutsu',
    element: 'Wind',
    target: 'EMPTY_GROUND',
    range: 4,
    ap: 40,
    cooldown: 2,
    chakraCost: 25,
    staminaCost: 25,
    effectPower: 0,
    method: 'INSTANT_EFFECT',
    tags: [{ name: 'Decrease Damage Given', percent: 30 }],
};

function fighter(name: string, pos: number, patch: Partial<PvpFighter> = {}): PvpFighter {
    return {
        name,
        hp: 5000,
        maxHp: 5000,
        chakra: 1000,
        maxChakra: 1000,
        stamina: 1000,
        maxStamina: 1000,
        shield: 0,
        statuses: [],
        character: {
            name,
            level: 100,
            specialty: 'Ninjutsu',
            stats,
            jutsu: [blast],
            jutsuMastery: [{ jutsuId: 'blast', level: 50 }],
        },
        pos,
        ...patch,
    };
}

function withEquippedItem(base: PvpFighter, item: Record<string, unknown>, slotKey: string): PvpFighter {
    const character = base.character as Record<string, unknown>;
    return {
        ...base,
        character: {
            ...character,
            pvpItems: [...((character.pvpItems as unknown[] | undefined) ?? []), item],
            equipment: {
                ...((character.equipment as Record<string, string | undefined> | undefined) ?? {}),
                [slotKey]: String(item.id),
            },
        },
    };
}

function withExtraJutsu(base: PvpFighter, jutsu: Record<string, unknown>, level = 50): PvpFighter {
    const character = base.character as Record<string, unknown>;
    const jutsuList = (character.jutsu as unknown[] | undefined) ?? [];
    const masteryList = (character.jutsuMastery as unknown[] | undefined) ?? [];
    return {
        ...base,
        character: {
            ...character,
            jutsu: [...jutsuList, jutsu],
            jutsuMastery: [...masteryList, { jutsuId: String(jutsu.id), level }],
        },
    };
}

function session(battleId: string, patch: Partial<PvpSession> = {}): PvpSession {
    return {
        battleId,
        p1: fighter('alice', 0),
        p2: fighter('bob', 1),
        round: 1,
        activePlayer: 'p1',
        ap: { p1: 100, p2: 100 },
        actionsThisTurn: 0,
        cooldowns: { p1: {}, p2: {} },
        log: ['Battle begins.'],
        status: 'active',
        winner: null,
        rewardAuthority: 'challenge',
        joined: { p1: true, p2: true },
        createdAt: Date.now(),
        lastMoveAt: Date.now(),
        ...patch,
    };
}

test('a ranked tombstone returns terminal control instead of dereferencing fighters', async () => {
    store.set('pvp:tombstone-control', {
        version: 'player-ranked-session-close-tombstone-v1',
        battleId: 'tombstone-control',
        matchId: 'player-ranked-tombstone',
        transitionId: 'season-close',
    });

    const out = await postMove('alice', {
        battleId: 'tombstone-control',
        role: 'p1',
        action: 'wait',
        moveToken: 'must-not-dereference',
    });

    assert.equal(out.statusCode, 409);
    assert.match(String((out.body as { error?: string }).error), /no longer active/i);
});

test('runtime role validation rejects non-p1/p2 values before role dereference', async () => {
    const original = session('invalid-role');
    seed(original);

    const out = await postMove('bob', {
        battleId: 'invalid-role',
        role: 'spectator',
        action: 'wait',
        moveToken: 'invalid-role-token',
    });

    assert.equal(out.statusCode, 400);
    assert.match(String((out.body as { error?: string }).error), /invalid pvp role/i);
    assert.deepEqual(storedSession('invalid-role'), original);
});

test('an unsolicited opponent cannot claim an AFK win before both fighters join', async () => {
    seed(session('unjoined-afk', {
        activePlayer: 'p2',
        joined: { p1: true, p2: false },
        // Inside the join window: past it, the server closes the duel instead.
        createdAt: Date.now() - 60_000,
        lastMoveAt: Date.now() - 60_000,
    }));

    const claim = await postMove('alice', {
        battleId: 'unjoined-afk',
        role: 'p1',
        action: 'claim-afk-win',
        moveToken: 'unjoined-afk-claim',
    });
    assert.equal(claim.statusCode, 200);
    // Matches the rejection's meaning, not its exact prose — the copy became
    // "Waiting for both fighters to join before combat can advance."
    assert.match(String((claim.body as PvpSession).rejected?.reason), /both fighters/i);
    assert.equal(storedSession('unjoined-afk').status, 'active');
});

test('a fighter can cancel an unjoined world duel without damage or a winner', async () => {
    const battleId = 'unjoined-world-cancel';
    seed(session(battleId, {
        rewardAuthority: 'world',
        continuousVitals: false,
        joined: { p1: true, p2: false },
    }));

    const blocked = await postMove('alice', {
        battleId, role: 'p1', action: 'move', tile: 2,
    });
    assert.match(String((blocked.body as PvpSession).rejected?.reason), /both fighters/i);

    const cancelled = await postMove('alice', {
        battleId, role: 'p1', action: 'cancel-unjoined',
    });
    assert.equal(cancelled.statusCode, 200);
    assert.equal(storedSession(battleId).status, 'done');
    assert.equal(storedSession(battleId).winner, 'draw');
    assert.equal(storedSession(battleId).p1.hp, session(battleId).p1.hp);
    assert.deepEqual(storedSession(battleId).joined, { p1: true, p2: false });

    const replay = await postMove('alice', {
        battleId, role: 'p1', action: 'cancel-unjoined',
    });
    assert.equal(replay.statusCode, 200);
    assert.equal(storedSession(battleId).log.filter(line => line.includes('cancelled the unstarted duel')).length, 1);
});

test('an already seated world duel cannot be cancelled as unstarted', async () => {
    const battleId = 'seated-world-cancel';
    seed(session(battleId, {
        rewardAuthority: 'world',
        continuousVitals: false,
    }));
    const cancelled = await postMove('alice', {
        battleId, role: 'p1', action: 'cancel-unjoined',
    });
    assert.equal(cancelled.statusCode, 409);
    assert.equal(storedSession(battleId).status, 'active');

    const stampedBattleId = 'stamped-world-cancel';
    seed(session(stampedBattleId, {
        rewardAuthority: 'world',
        joined: { p1: true, p2: false },
        turnStartedAt: Date.now(),
    }));
    const stamped = await postMove('alice', {
        battleId: stampedBattleId, role: 'p1', action: 'cancel-unjoined',
    });
    assert.equal(stamped.statusCode, 409);
    assert.equal(storedSession(stampedBattleId).status, 'active');
});

test('join is an authenticated, idempotent membership handshake even out of turn', async () => {
    seed(session('join-handshake', {
        activePlayer: 'p1',
        joined: { p1: true, p2: false },
        // A different fighter can choose this predictable string as an action
        // token. Membership authority must be the joined bit, not token history.
        recentMoveTokens: ['join-join-handshake-p2'],
    }));
    const joined = await postMove('bob', {
        battleId: 'join-handshake',
        role: 'p2',
        action: 'join',
        moveToken: 'join-handshake-p2',
    });
    assert.equal(joined.statusCode, 200);
    assert.deepEqual(storedSession('join-handshake').joined, { p1: true, p2: true });
    assert.equal(storedSession('join-handshake').stateRevision, 1,
        'the first mutation upgrades a bounded legacy row to revision 1');

    const replay = await postMove('bob', {
        battleId: 'join-handshake',
        role: 'p2',
        action: 'join',
        moveToken: 'join-handshake-p2',
    });
    assert.equal(replay.statusCode, 200);
    assert.equal(storedSession('join-handshake').stateRevision, 1,
        'an idempotent replay must not mint a projection revision');
});

test('join exact-clears a stale sessionless pointer and recovers in the same request', async () => {
    const battleId = 'join-stale-pointer';
    seed(session(battleId, {
        joined: { p1: true, p2: false },
        realFighters: { p1: true, p2: true },
    }));
    store.set('pvp:pending-session:bob', JSON.stringify({
        version: 1,
        playerName: 'bob',
        battleId: 'expired-old-battle',
        role: 'p2',
        createdAt: Date.now() - 60_000,
        phase: 'active',
    }));

    const joined = await postMove('bob', {
        battleId,
        role: 'p2',
        action: 'join',
        moveToken: 'join-stale-pointer-token',
    });
    assert.equal(joined.statusCode, 200);
    assert.equal(storedSession(battleId).joined?.p2, true);
    const pointer = JSON.parse(String(store.get('pvp:pending-session:bob')));
    assert.equal(pointer.battleId, battleId);
    assert.equal(pointer.phase, 'active');
});

test('join preserves a prior draw pointer until its exact completion ACK is durable', async () => {
    const oldBattleId = 'join-prior-kage-draw';
    const newBattleId = 'join-after-kage-draw';
    const old = session(oldBattleId, {
        status: 'done',
        winner: 'draw',
        endedAt: Date.now(),
        joined: { p1: true, p2: true },
        realFighters: { p1: true, p2: true },
    });
    seed(old);
    seed(session(newBattleId, {
        joined: { p1: true, p2: false },
        realFighters: { p1: true, p2: true },
    }));
    store.set('pvp:pending-session:bob', JSON.stringify({
        version: 1,
        playerName: 'bob',
        battleId: oldBattleId,
        role: 'p2',
        createdAt: old.createdAt,
        phase: 'active',
        recoveryExpiresAt: Number(old.endedAt) + 48 * 60 * 60 * 1_000,
    }));

    const blocked = await postMove('bob', {
        battleId: newBattleId,
        role: 'p2',
        action: 'join',
        moveToken: 'join-draw-pending',
    });
    assert.equal(blocked.statusCode, 409);
    assert.equal(storedSession(newBattleId).joined?.p2, false);
    assert.equal(JSON.parse(String(store.get('pvp:pending-session:bob'))).battleId, oldBattleId);

    const completedAt = Date.now();
    store.set(`pvp:rewarded:bob:${oldBattleId}`, {
        version: 2,
        outcome: 'draw',
        claimedAt: completedAt,
        completionRequired: true,
        completionState: 'completed',
        completedAt,
        serverCreditsState: 'completed',
        serverCreditsCompletedAt: completedAt,
    });
    const joined = await postMove('bob', {
        battleId: newBattleId,
        role: 'p2',
        action: 'join',
        moveToken: 'join-draw-completed',
    });
    assert.equal(joined.statusCode, 200);
    assert.equal(storedSession(newBattleId).joined?.p2, true);
    assert.equal(JSON.parse(String(store.get('pvp:pending-session:bob'))).battleId, newBattleId);
});

function seed(s: PvpSession): void {
    store.set(`pvp:${s.battleId}`, clone(s));
}

function storedSession(battleId: string): PvpSession {
    const found = store.get(`pvp:${battleId}`);
    assert.ok(found, `missing stored session ${battleId}`);
    return clone(found) as PvpSession;
}

test('a lethal hit terminalizes the persisted PvP session before Absorb can revive the defender', async () => {
    const battleId = 'lethal-absorb-terminal';
    seed(session(battleId, {
        p2: fighter('bob', 1, {
            hp: 1,
            statuses: [{ name: 'Absorb', rounds: 2, percent: 60, kind: 'positive' }],
        }),
    }));

    const out = await postMove('alice', {
        battleId,
        role: 'p1',
        action: 'jutsu',
        jutsuId: blast.id,
        moveToken: 'lethal-absorb-terminal-token',
    });

    assert.equal(out.statusCode, 200);
    const terminal = storedSession(battleId);
    assert.equal(terminal.p2.hp, 0, 'the defender remains at zero HP');
    assert.equal(terminal.status, 'done', 'the terminal session is persisted in the same move');
    assert.equal(terminal.winner, 'p1');
    assert.equal(terminal.log.some((line) => line.startsWith('bob restores ')), false, 'no post-death absorb heal is recorded');
});

// Owner ruling 2026-10-05: a player who Cleanses as soon as they are debuffed takes
// no Wound or Drain, so Cleanse also strips debuffs cast this round that have not
// started yet. (It used to leave them, so the opener's fresh Drain still ticked twice.)
test('Cleanse strips deferred Stun, Wound, Drain, and prevention in both round phases', async () => {
    const phases = [
        { role: 'p1' as const, player: 'alice', label: 'opener' },
        { role: 'p2' as const, player: 'bob', label: 'closer' },
    ];

    for (const phase of phases) {
        const pending: PvpStatus[] = [
            { name: 'Stun', rounds: 1, activeRound: 2, kind: 'negative' },
            { name: 'Wound', rounds: 2, activeRound: 2, amount: 90, kind: 'negative' },
            { name: 'Drain', rounds: 2, activeRound: 2, amount: 120, kind: 'negative' },
            { name: 'Cleanse Prevent', rounds: 2, activeRound: 2, kind: 'negative' },
        ];
        const active: PvpStatus = { name: 'Ignition', rounds: 2, activeRound: 1, percent: 30, kind: 'negative' };
        const patched = fighter(phase.player, phase.role === 'p1' ? 0 : 1, { statuses: [active, ...pending] });
        const battleId = `cleanse-pending-${phase.label}`;
        seed(session(battleId, {
            round: 1,
            roundOpener: 'p1',
            activePlayer: phase.role,
            ...(phase.role === 'p1' ? { p1: patched } : { p2: patched }),
        }));

        const out = await postMove(phase.player, {
            battleId,
            role: phase.role,
            action: 'cleanse',
            moveToken: `${battleId}-token`,
        });

        assert.equal(out.statusCode, 200);
        const after = storedSession(battleId);
        const statuses = phase.role === 'p1' ? after.p1.statuses : after.p2.statuses;
        assert.equal(statuses.some((status) => status.name === 'Ignition'), false,
            `${phase.label}: active debuff is cleansed`);
        for (const expected of pending) {
            assert.equal(statuses.some((status) => status.name === expected.name), false,
                `${phase.label}: pending ${expected.name} is cleansed before it starts`);
        }
    }
});

// Ranked armor (Ranked Seal set), Decrease Damage Taken and a Defense Pill: none of
// them may reduce a Drain or a Wound tick (owner ruling, 2026-10-05).
function rankedDotVictim(statuses: PvpStatus[]): PvpFighter {
    const base = fighter('bob', 1);
    return {
        ...base,
        character: { ...(base.character as Record<string, unknown>), armorRawDR: 0.35 },
        statuses: [
            ...statuses,
            { name: 'Decrease Damage Taken', rounds: 2, activeRound: 1, percent: 30, kind: 'positive' },
            { name: 'Decrease Damage Taken', rounds: 2, activeRound: 1, percent: 20, source: 'item-defense-pill', kind: 'positive' },
        ],
    };
}
const ACTIVE_DRAIN: PvpStatus = { name: 'Drain', rounds: 2, activeRound: 2, amount: 300, kind: 'negative' };
const ACTIVE_WOUND: PvpStatus = { name: 'Wound', rounds: 2, activeRound: 2, amount: 90, kind: 'negative' };

test('Drain and Wound tick in full at the END of the holder turn, through armor and every defense', async () => {
    const battleId = 'dot-end-of-turn';
    seed(session(battleId, {
        round: 2,
        roundOpener: 'p1',
        activePlayer: 'p1',
        p2: rankedDotVictim([ACTIVE_DRAIN, ACTIVE_WOUND]),
    }));

    await postMove('alice', { battleId, role: 'p1', action: 'wait', moveToken: `${battleId}-1` });
    const turnStart = storedSession(battleId);
    assert.equal(turnStart.activePlayer, 'p2');
    assert.equal(turnStart.p2.hp, 5000, 'nothing ticks before the holder can act');

    await postMove('bob', { battleId, role: 'p2', action: 'wait', moveToken: `${battleId}-2` });
    const turnEnd = storedSession(battleId);
    assert.equal(turnEnd.p2.hp, 5000 - 300 - 90, 'the full 300 Drain and the full 90 Wound land');
    assert.equal(turnEnd.p2.chakra, 1000 - 300, 'Drain takes its full 300 chakra too');
    assert.ok(turnEnd.log.includes('bob loses 300 HP and 300 chakra to Drain.'), turnEnd.log.join(' | '));
    assert.ok(turnEnd.log.includes('bob loses 90 HP to Wound.'), turnEnd.log.join(' | '));
});

test('a player who Cleanses as their first action takes no Wound or Drain', async () => {
    const battleId = 'dot-cleanse-first';
    seed(session(battleId, {
        round: 2,
        roundOpener: 'p1',
        activePlayer: 'p2',
        p2: rankedDotVictim([ACTIVE_DRAIN, ACTIVE_WOUND]),
    }));

    const cleanse = await postMove('bob', { battleId, role: 'p2', action: 'cleanse', moveToken: `${battleId}-1` });
    assert.equal(cleanse.statusCode, 200);
    await postMove('bob', { battleId, role: 'p2', action: 'wait', moveToken: `${battleId}-2` });
    const after = storedSession(battleId);
    assert.equal(after.p2.hp, 5000);
    assert.equal(after.log.some((line) => line.includes('drained') || line.includes('(Wound)')), false, after.log.join(' | '));
});

test('a lethal end-of-turn tick ends the fight before the turn passes', async () => {
    const battleId = 'dot-lethal-end-of-turn';
    seed(session(battleId, {
        round: 2,
        roundOpener: 'p1',
        activePlayer: 'p2',
        p2: { ...rankedDotVictim([ACTIVE_DRAIN]), hp: 250 },
    }));

    await postMove('bob', { battleId, role: 'p2', action: 'wait', moveToken: `${battleId}-1` });
    const after = storedSession(battleId);
    assert.equal(after.status, 'done');
    assert.equal(after.winner, 'p1');
    assert.equal(after.p2.hp, 0);
});

test('Clear preserves deferred positive prevention statuses in both round phases', async () => {
    const phases = [
        { role: 'p1' as const, player: 'alice', target: 'p2' as const, label: 'opener' },
        { role: 'p2' as const, player: 'bob', target: 'p1' as const, label: 'closer' },
    ];

    for (const phase of phases) {
        const pending: PvpStatus[] = [
            { name: 'Clear Prevent', rounds: 2, activeRound: 2, kind: 'positive' },
            { name: 'Debuff Prevent', rounds: 2, activeRound: 2, kind: 'positive' },
            { name: 'Stun Prevent', rounds: 2, activeRound: 2, kind: 'positive' },
        ];
        const active: PvpStatus = { name: 'Increase Heal', rounds: 2, activeRound: 1, percent: 30, kind: 'positive' };
        const target = fighter(phase.target === 'p1' ? 'alice' : 'bob', phase.target === 'p1' ? 0 : 1, { shield: 750, statuses: [active, ...pending] });
        const battleId = `clear-pending-${phase.label}`;
        seed(session(battleId, {
            round: 1,
            roundOpener: 'p1',
            activePlayer: phase.role,
            ...(phase.target === 'p1' ? { p1: target } : { p2: target }),
        }));

        const out = await postMove(phase.player, {
            battleId,
            role: phase.role,
            action: 'clear',
            moveToken: `${battleId}-token`,
        });

        assert.equal(out.statusCode, 200);
        const after = storedSession(battleId);
        const statuses = phase.target === 'p1' ? after.p1.statuses : after.p2.statuses;
        assert.equal((phase.target === 'p1' ? after.p1 : after.p2).shield, 0,
            `${phase.label}: Clear removes the target's shield`);
        assert.equal(statuses.some((status) => status.name === 'Increase Heal'), false,
            `${phase.label}: active buff is cleared`);
        for (const expected of pending) {
            assert.ok(statuses.some((status) => status.name === expected.name && status.activeRound === 2),
                `${phase.label}: pending ${expected.name} survives until activation`);
        }
    }
});

test('active Clear Prevent keeps the target shield intact', async () => {
    seed(session('clear-prevent-shield', {
        p2: fighter('bob', 1, { shield: 700, statuses: [
            { name: 'Clear Prevent', rounds: 2, activeRound: 1, kind: 'positive' },
        ] }),
    }));
    const out = await postMove('alice', {
        battleId: 'clear-prevent-shield', role: 'p1', action: 'clear', moveToken: 'clear-prevent-shield',
    });
    assert.equal(out.statusCode, 200);
    assert.equal(storedSession('clear-prevent-shield').p2.shield, 700);
});

test('Clear reaches four hexes and rejects five without consuming a turn', async () => {
    for (const [pos, expected] of [[4, true], [5, false]] as const) {
        const battleId = `clear-range-${pos}`;
        seed(session(battleId, { p2: fighter('bob', pos, { shield: 700 }) }));
        const out = await postMove('alice', {
            battleId, role: 'p1', action: 'clear', moveToken: `${battleId}-token`,
        });
        assert.equal(out.statusCode, 200);
        const after = storedSession(battleId);
        assert.equal(after.p2.shield, expected ? 0 : 700);
        assert.equal(after.ap.p1, expected ? 40 : 100);
        assert.equal(after.cooldowns.p1.clear ?? 0, expected ? 10 : 0);
    }
});

test('jutsu shield expires after two rounds', async () => {
    const battleId = 'shield-two-rounds';
    seed(session(battleId, { p1: withExtraJutsu(fighter('alice', 0), supportJutsu) }));
    const move = async (player: 'alice' | 'bob', role: 'p1' | 'p2', action: 'jutsu' | 'wait', turn: string) => {
        const out = await postMove(player, {
            battleId, role, action, ...(action === 'jutsu' ? { jutsuId: supportJutsu.id } : {}), moveToken: turn,
        });
        assert.equal(out.statusCode, 200);
    };
    await move('alice', 'p1', 'jutsu', 'shield-cast');
    assert.ok(storedSession(battleId).p1.shield > 0);
    assert.equal(storedSession(battleId).p1.shieldExpiresAtRound, 3);
    await move('alice', 'p1', 'wait', 'shield-r1-opener');
    await move('bob', 'p2', 'wait', 'shield-r1-closer');
    assert.equal(storedSession(battleId).round, 2);
    assert.ok(storedSession(battleId).p1.shield > 0);
    await move('alice', 'p1', 'wait', 'shield-r2-opener');
    await move('bob', 'p2', 'wait', 'shield-r2-closer');
    assert.equal(storedSession(battleId).round, 3);
    assert.equal(storedSession(battleId).p1.shield, 0);
});

test('Copy and Mirror persist their deferred contracts through the authoritative move handler', async () => {
    const copyJutsu = {
        ...blast,
        id: 'copy-handler',
        name: 'Copy Handler',
        cooldown: 0,
        chakraCost: 0,
        staminaCost: 0,
        effectPower: 40,
        method: 'SINGLE',
        tags: [{ name: 'Copy', percent: 0 }],
    };
    const copySourceStatuses: PvpStatus[] = [
        { name: 'Reflect', rounds: 1, inactiveRound: 2, percent: 30, kind: 'positive' },
        { name: 'Absorb', rounds: 2, percent: 30, kind: 'positive' },
        { name: 'Lifesteal', rounds: 2, percent: 30, kind: 'positive' },
        { name: 'Increase Heal', rounds: 2, activeRound: 2, percent: 30, kind: 'positive' },
    ];
    seed(session('copy-handler-contract', {
        p1: withExtraJutsu(fighter('alice', 0), copyJutsu),
        p2: fighter('bob', 1, { statuses: copySourceStatuses }),
    }));

    const copyOut = await postMove('alice', {
        battleId: 'copy-handler-contract',
        role: 'p1',
        action: 'jutsu',
        jutsuId: copyJutsu.id,
        moveToken: 'copy-handler-contract-token',
    });
    assert.equal(copyOut.statusCode, 200);
    const copyStored = storedSession('copy-handler-contract');
    assert.deepEqual(
        copyStored.p1.statuses.map(({ name, rounds, activeRound, inactiveRound }) => ({ name, rounds, activeRound, inactiveRound })),
        [{ name: 'Reflect', rounds: 2, activeRound: 2, inactiveRound: undefined }],
    );
    assert.deepEqual(copyStored.p2.statuses, copySourceStatuses, 'Copy leaves every source status untouched');
    assert.ok(copyStored.log.some((line) => line.startsWith('Copy:')));

    const mirrorJutsu = {
        ...blast,
        id: 'mirror-handler',
        name: 'Mirror Handler',
        cooldown: 0,
        chakraCost: 0,
        staminaCost: 0,
        effectPower: 40,
        method: 'SINGLE',
        tags: [{ name: 'Mirror', percent: 0 }],
    };
    const mirrorSourceStatuses: PvpStatus[] = [
        { name: 'Decrease Damage Given', rounds: 1, inactiveRound: 2, percent: 30, kind: 'negative' },
        { name: 'Wound', rounds: 1, amount: 100, kind: 'negative' },
        { name: 'Ignition', rounds: 1, percent: 20, kind: 'negative' },
        { name: 'Poison', rounds: 1, percent: 6, kind: 'negative' },
        { name: 'Drain', rounds: 1, amount: 50, kind: 'negative' },
        { name: 'Buff Prevent', rounds: 2, activeRound: 2, kind: 'negative' },
    ];
    seed(session('mirror-handler-contract', {
        p1: withExtraJutsu(fighter('alice', 0, { statuses: mirrorSourceStatuses }), mirrorJutsu),
        p2: fighter('bob', 1, { statuses: [
            { name: 'Wound', rounds: 2, amount: 50, kind: 'negative' },
            { name: 'Wound', rounds: 2, amount: 60, kind: 'negative' },
        ] }),
    }));

    const mirrorOut = await postMove('alice', {
        battleId: 'mirror-handler-contract',
        role: 'p1',
        action: 'jutsu',
        jutsuId: mirrorJutsu.id,
        moveToken: 'mirror-handler-contract-token',
    });
    assert.equal(mirrorOut.statusCode, 200);
    const mirrorStored = storedSession('mirror-handler-contract');
    assert.deepEqual(mirrorStored.p1.statuses, mirrorSourceStatuses, 'Mirror leaves every source status untouched');
    const mirroredNames = activeCombatStatuses(mirrorStored.p2.statuses, 2).map((status) => status.name);
    for (const name of ['Decrease Damage Given', 'Wound', 'Ignition', 'Poison', 'Drain']) {
        assert.ok(mirroredNames.includes(name), `Mirror persists ${name} for next round`);
    }
    assert.equal(mirroredNames.includes('Buff Prevent'), false, 'Mirror ignores pending source debuffs');
    assert.deepEqual(
        activeCombatStatuses(mirrorStored.p2.statuses, 2)
            .filter((status) => status.name === 'Wound')
            .map((status) => status.amount)
            .sort((a, b) => Number(a) - Number(b)),
        [60, 100],
        'handler persistence keeps the strongest two Wound stacks at activation',
    );
    assert.equal(
        mirrorStored.p2.statuses.find((status) => status.name === 'Decrease Damage Given')?.inactiveRound,
        undefined,
    );
    assert.ok(mirrorStored.log.some((line) => line.startsWith('Mirror:')));
});

test('Mirror does not hand on the thrower\'s half of a Smoke Bomb', async () => {
    const mirrorJutsu = {
        id: 'mirror-smoke', name: 'Mirror Smoke', rank: 'C', type: 'Ninjutsu', element: 'None', method: 'SINGLE',
        range: 4, cooldown: 0, chakraCost: 0, staminaCost: 0, effectPower: 40, apCost: 40,
        tags: [{ name: 'Mirror', percent: 0 }],
    };
    seed(session('mirror-smoke', {
        p1: withExtraJutsu(fighter('alice', 0, { statuses: [
            { name: 'Decrease Damage Given', rounds: 1, percent: 100, kind: 'negative', source: 'item-smoke-bomb' },
            { name: 'Poison', rounds: 1, percent: 6, kind: 'negative' },
        ] }), mirrorJutsu as never),
    }));
    const out = await postMove('alice', {
        battleId: 'mirror-smoke', role: 'p1', action: 'jutsu', jutsuId: mirrorJutsu.id, moveToken: 'mirror-smoke-token',
    });
    assert.equal(out.statusCode, 200);
    const copied = activeCombatStatuses(storedSession('mirror-smoke').p2.statuses, 2);
    assert.ok(copied.some((status) => status.name === 'Poison'), 'ordinary debuffs are still mirrored');
    assert.equal(copied.some((status) => status.source === 'item-smoke-bomb'), false, 'smoke is never copied');
});

test('two banked skips cannot forfeit an opponent who is back on a fresh turn', async () => {
    const now = Date.now();
    seed(session('afk-returned', {
        activePlayer: 'p2',
        joined: { p1: true, p2: true },
        consecAutoWait: { p2: 2 },
        turnStartedAt: now - 5_000,
        lastMoveAt: now - 5_000,
    }));
    const early = await postMove('alice', { battleId: 'afk-returned', role: 'p1', action: 'claim-afk-win', moveToken: 'afk-returned-1' });
    assert.match(String((early.body as PvpSession).rejected?.reason), /fresh turn/i);
    assert.equal(storedSession('afk-returned').status, 'active');

    // The same fresh turn lapsing as well restores the claim.
    seed({ ...storedSession('afk-returned'), turnStartedAt: now - 50_000 } as PvpSession);
    const late = await postMove('alice', { battleId: 'afk-returned', role: 'p1', action: 'claim-afk-win', moveToken: 'afk-returned-2' });
    assert.equal(late.statusCode, 200);
    assert.equal(storedSession('afk-returned').winner, 'p1');
});

test('non-stackable negative refresh preserves the active copy through opener and closer phases', async () => {
    const refreshDrain = {
        id: 'refresh-drain', name: 'Refresh Drain', type: 'Ninjutsu', target: 'OPPONENT',
        range: 1, ap: 40, cooldown: 0, chakraCost: 0, staminaCost: 0,
        effectPower: 0, isUtility: true, tags: [{ name: 'Drain' }],
    };
    const phases = [
        { role: 'p1' as const, player: 'alice', target: 'p2' as const, label: 'opener' },
        { role: 'p2' as const, player: 'bob', target: 'p1' as const, label: 'closer' },
    ];

    for (const phase of phases) {
        const battleId = `refresh-drain-${phase.label}`;
        const caster = withExtraJutsu(
            fighter(phase.player, phase.role === 'p1' ? 0 : 1),
            refreshDrain,
        );
        const target = fighter(phase.target === 'p1' ? 'alice' : 'bob', phase.target === 'p1' ? 0 : 1, {
            statuses: [{ name: 'Drain', rounds: 2, amount: 40, kind: 'negative' }],
        });
        seed(session(battleId, {
            roundOpener: 'p1',
            activePlayer: phase.role,
            ...(phase.role === 'p1' ? { p1: caster } : { p2: caster }),
            ...(phase.target === 'p1' ? { p1: target } : { p2: target }),
        }));

        const cast = await postMove(phase.player, {
            battleId, role: phase.role, action: 'jutsu', jutsuId: refreshDrain.id,
            moveToken: `${battleId}-cast`,
        });
        assert.equal(cast.statusCode, 200);
        const afterCast = storedSession(battleId);
        const currentTarget = phase.target === 'p1' ? afterCast.p1 : afterCast.p2;
        assert.deepEqual(activeCombatStatuses(currentTarget.statuses, 1).map(status => status.amount), [40],
            `${phase.label}: old Drain remains the sole current-round copy`);
        assert.equal(currentTarget.statuses.filter(status => status.name === 'Drain').length, 2,
            `${phase.label}: active and deferred copies coexist only in storage`);

        await postMove(phase.player, {
            battleId, role: phase.role, action: 'wait', moveToken: `${battleId}-wait`,
        });
        if (phase.role === 'p1') {
            await postMove('bob', {
                battleId, role: 'p2', action: 'wait', moveToken: `${battleId}-close`,
            });
        }
        const nextRound = storedSession(battleId);
        const refreshedTarget = phase.target === 'p1' ? nextRound.p1 : nextRound.p2;
        assert.deepEqual(activeCombatStatuses(refreshedTarget.statuses, 2).map(status => status.amount), [300],
            `${phase.label}: only the refreshed Drain is active at the round-2 boundary`);
    }
});

test('non-stackable positive refresh preserves the active copy through opener and closer phases', async () => {
    const refreshHeal = {
        id: 'refresh-heal', name: 'Refresh Heal', type: 'Ninjutsu', target: 'SELF',
        range: 0, ap: 40, cooldown: 0, chakraCost: 0, staminaCost: 0,
        effectPower: 0, isUtility: true, tags: [{ name: 'Increase Heal', percent: 40 }],
    };
    const phases = [
        { role: 'p1' as const, player: 'alice', label: 'opener' },
        { role: 'p2' as const, player: 'bob', label: 'closer' },
    ];

    for (const phase of phases) {
        const battleId = `refresh-heal-${phase.label}`;
        const caster = withExtraJutsu(fighter(phase.player, phase.role === 'p1' ? 0 : 1, {
            statuses: [{ name: 'Increase Heal', rounds: 2, percent: 10, kind: 'positive' }],
        }), refreshHeal);
        seed(session(battleId, {
            roundOpener: 'p1', activePlayer: phase.role,
            ...(phase.role === 'p1' ? { p1: caster } : { p2: caster }),
        }));

        const cast = await postMove(phase.player, {
            battleId, role: phase.role, action: 'jutsu', jutsuId: refreshHeal.id,
            moveToken: `${battleId}-cast`,
        });
        assert.equal(cast.statusCode, 200);
        const afterCast = storedSession(battleId);
        const currentCaster = phase.role === 'p1' ? afterCast.p1 : afterCast.p2;
        assert.deepEqual(activeCombatStatuses(currentCaster.statuses, 1).map(status => status.percent), [10],
            `${phase.label}: old Increase Heal remains the sole current-round copy`);

        await postMove(phase.player, {
            battleId, role: phase.role, action: 'wait', moveToken: `${battleId}-wait`,
        });
        if (phase.role === 'p1') {
            await postMove('bob', {
                battleId, role: 'p2', action: 'wait', moveToken: `${battleId}-close`,
            });
        }
        const nextRound = storedSession(battleId);
        const refreshedCaster = phase.role === 'p1' ? nextRound.p1 : nextRound.p2;
        assert.deepEqual(activeCombatStatuses(refreshedCaster.statuses, 2).map(status => status.percent), [40],
            `${phase.label}: only the refreshed Increase Heal is active in round 2`);
    }
});

test('pending Stun refresh survives consumption of the currently active Stun', async () => {
    const refreshStun = {
        id: 'refresh-stun', name: 'Refresh Stun', type: 'Genjutsu', target: 'OPPONENT',
        range: 1, ap: 40, cooldown: 0, chakraCost: 0, staminaCost: 0,
        effectPower: 0, isUtility: true, tags: [{ name: 'Stun' }],
    };
    const p2 = fighter('bob', 1, { statuses: [{ name: 'Stun', rounds: 1, kind: 'negative' }] });
    seed(session('refresh-stun-opener', {
        roundOpener: 'p1',
        p1: withExtraJutsu(fighter('alice', 0), refreshStun),
        p2,
    }));

    await postMove('alice', {
        battleId: 'refresh-stun-opener', role: 'p1', action: 'jutsu', jutsuId: refreshStun.id,
        moveToken: 'refresh-stun-cast',
    });
    await postMove('alice', {
        battleId: 'refresh-stun-opener', role: 'p1', action: 'wait', moveToken: 'refresh-stun-handoff',
    });
    const currentTurn = storedSession('refresh-stun-opener');
    assert.equal(currentTurn.ap.p2, 60, 'the active Stun is consumed for the current closer turn');
    assert.ok(currentTurn.p2.statuses.some(status => status.name === 'Stun' && status.activeRound === 2),
        'consuming the active Stun preserves its pending refresh');

    await postMove('bob', {
        battleId: 'refresh-stun-opener', role: 'p2', action: 'wait', moveToken: 'refresh-stun-close',
    });
    await postMove('alice', {
        battleId: 'refresh-stun-opener', role: 'p1', action: 'wait', moveToken: 'refresh-stun-round2-handoff',
    });
    const refreshedTurn = storedSession('refresh-stun-opener');
    assert.equal(refreshedTurn.ap.p2, 60, 'the deferred refresh applies exactly once on the next closer turn');
    assert.equal(refreshedTurn.p2.statuses.some(status => status.name === 'Stun'), false,
        'the activated refresh is consumed without leaving another Stun copy');
});

test('pending third Wound preserves two current stacks, then caps the next boundary in both phases', async () => {
    const woundJutsu = {
        id: 'refresh-wound', name: 'Refresh Wound', type: 'Ninjutsu', target: 'OPPONENT',
        range: 1, ap: 60, cooldown: 0, chakraCost: 0, staminaCost: 0,
        effectPower: 1, isUtility: false, tags: [{ name: 'Wound', percent: 30 }],
    };
    const phases = [
        { role: 'p1' as const, player: 'alice', target: 'p2' as const, label: 'opener' },
        { role: 'p2' as const, player: 'bob', target: 'p1' as const, label: 'closer' },
    ];

    for (const phase of phases) {
        const battleId = `refresh-wound-${phase.label}`;
        const caster = withExtraJutsu(fighter(phase.player, phase.role === 'p1' ? 0 : 1), woundJutsu);
        const target = fighter(phase.target === 'p1' ? 'alice' : 'bob', phase.target === 'p1' ? 0 : 1, {
            statuses: [
                { name: 'Wound', rounds: 2, amount: 40, kind: 'negative' },
                { name: 'Wound', rounds: 2, amount: 60, kind: 'negative' },
            ],
        });
        seed(session(battleId, {
            roundOpener: 'p1', activePlayer: phase.role,
            ...(phase.role === 'p1' ? { p1: caster } : { p2: caster }),
            ...(phase.target === 'p1' ? { p1: target } : { p2: target }),
        }));

        await postMove(phase.player, {
            battleId, role: phase.role, action: 'jutsu', jutsuId: woundJutsu.id,
            moveToken: `${battleId}-cast`,
        });
        const afterCast = storedSession(battleId);
        const castTarget = phase.target === 'p1' ? afterCast.p1 : afterCast.p2;
        assert.deepEqual(
            activeCombatStatuses(castTarget.statuses, 1).filter(status => status.name === 'Wound').map(status => status.amount).sort((a, b) => Number(a) - Number(b)),
            [40, 60],
            `${phase.label}: the pending third stack cannot evict a current-round Wound`,
        );
        const pendingAmount = castTarget.statuses.find(status => status.name === 'Wound' && status.activeRound === 2)?.amount;
        assert.ok(Number(pendingAmount) > 60, 'fixture requires the pending Wound to win a next-round slot');
        const hpAfterCast = castTarget.hp;

        await postMove(phase.player, {
            battleId, role: phase.role, action: 'wait', moveToken: `${battleId}-wait`,
        });
        if (phase.role === 'p1') {
            const closerTurn = storedSession(battleId);
            assert.equal(closerTurn.p2.hp, hpAfterCast,
                'opener cast: nothing ticks on the closer before they act');
            await postMove('bob', {
                battleId, role: 'p2', action: 'wait', moveToken: `${battleId}-close`,
            });
            assert.equal(storedSession(battleId).p2.hp, hpAfterCast - 100,
                'opener cast: both old Wounds tick at the end of the closer turn this round');
        }
        const nextRound = storedSession(battleId);
        const nextTarget = phase.target === 'p1' ? nextRound.p1 : nextRound.p2;
        assert.deepEqual(
            activeCombatStatuses(nextTarget.statuses, 2).filter(status => status.name === 'Wound').map(status => status.amount).sort((a, b) => Number(a) - Number(b)),
            [60, pendingAmount].sort((a, b) => Number(a) - Number(b)),
            `${phase.label}: exactly the strongest two Wounds are active at the refresh boundary`,
        );
    }
});

test('moving off a ground field immediately removes its poison and recoil', async () => {
    const source = 'ground:move-away-zone';
    seed(session('ground-exit', {
        activePlayer: 'p2',
        groundEffects: [{
            id: 'move-away-zone', owner: 'p1', name: 'Field', tiles: [1], rounds: 2,
            tags: [{ name: 'Poison', percent: 10 }, { name: 'Recoil', percent: 20 }],
        }],
        p2: fighter('bob', 1, { statuses: [
            { name: 'Poison', rounds: 1, percent: 10, kind: 'negative', source },
            { name: 'Recoil', rounds: 1, percent: 20, kind: 'negative', source },
        ] }),
    }));
    const response = await postMove('bob', {
        battleId: 'ground-exit', role: 'p2', action: 'move', tile: 2, moveToken: 'leave-field',
    });
    assert.equal(response.statusCode, 200);
    const after = storedSession('ground-exit');
    assert.equal(after.p2.pos, 2);
    assert.equal(after.p2.statuses.some((status) => status.source === source), false);
});

test('moveToken retry returns the current session without double-applying a jutsu', async () => {
    seed(session('idem'));
    const body = { battleId: 'idem', role: 'p1', action: 'jutsu', jutsuId: 'blast', moveToken: 'same-token' };

    const first = await postMove('alice', body);
    assert.equal(first.statusCode, 200);
    const afterFirst = storedSession('idem');
    assert.equal(afterFirst.ap.p1, 40);
    assert.equal(afterFirst.p1.chakra, 975);
    assert.equal(afterFirst.p1.stamina, 985);
    assert.equal(afterFirst.cooldowns.p1.blast, 3);
    assert.ok(afterFirst.p2.hp < 5000, 'first cast should damage the opponent');
    assert.deepEqual(afterFirst.recentMoveTokens, ['same-token']);

    const second = await postMove('alice', body);
    assert.equal(second.statusCode, 200);
    const afterSecond = storedSession('idem');
    assert.equal(afterSecond.p2.hp, afterFirst.p2.hp);
    assert.equal(afterSecond.ap.p1, afterFirst.ap.p1);
    assert.equal(afterSecond.p1.chakra, afterFirst.p1.chakra);
    assert.equal(afterSecond.p1.stamina, afterFirst.p1.stamina);
    assert.equal(afterSecond.log.length, afterFirst.log.length);
    assert.deepEqual(afterSecond.recentMoveTokens, ['same-token']);
});

test('duplicate-token retry repairs an action receipt missing after combat CAS', async () => {
    const previous = process.env.DISABLE_COMBAT_RECEIPTS;
    process.env.DISABLE_COMBAT_RECEIPTS = '0';
    try {
        const { withPvpActionReceiptReplay, pvpActionReceiptKey } = await import('./_action-receipt-replay.js');
        const pre = session('receipt-crash', { stateRevision: 8 });
        const post = {
            ...pre,
            ap: { ...pre.ap, p1: 60 },
            actionsThisTurn: 1,
            log: [...pre.log, 'alice attacks bob.'],
        };
        const candidate = withPvpActionReceiptReplay(pre, post, {
            role: 'p1',
            actionId: 'basicAttack',
            actionName: 'Basic Attack',
            actionType: 'basicAttack',
            moveToken: 'receipt-crash-token',
        }, 1234);
        seed({
            ...candidate,
            stateRevision: 9,
            recentMoveTokens: ['receipt-crash-token'],
        });

        const out = await postMove('alice', {
            battleId: 'receipt-crash',
            role: 'p1',
            action: 'basicAttack',
            moveToken: 'receipt-crash-token',
        });

        assert.equal(out.statusCode, 200);
        const key = pvpActionReceiptKey('receipt-crash', 9);
        const receipt = store.get(key) as { moveToken?: string; createdAt?: number } | undefined;
        assert.equal(receipt?.moveToken, 'receipt-crash-token');
        assert.equal(receipt?.createdAt, 1234);
        assert.equal(storedSession('receipt-crash').ap.p1, 60,
            'repair must not reapply the committed action');
    } finally {
        process.env.DISABLE_COMBAT_RECEIPTS = previous ?? '1';
    }
});

test('insufficient AP rejects without mutating fighter state or persisting the retry token', async () => {
    seed(session('no-ap', { ap: { p1: 40, p2: 100 } }));

    const out = await postMove('alice', {
        battleId: 'no-ap',
        role: 'p1',
        action: 'jutsu',
        jutsuId: 'blast',
        moveToken: 'too-expensive',
    });

    assert.equal(out.statusCode, 200);
    const body = out.body as PvpSession;
    assert.equal(body.rejected?.applied, false);
    assert.match(body.rejected?.reason ?? '', /Not enough AP/);
    const after = storedSession('no-ap');
    assert.equal(after.ap.p1, 40);
    assert.equal(after.p1.chakra, 1000);
    assert.equal(after.p1.stamina, 1000);
    assert.equal(after.p2.hp, 5000);
    assert.equal(after.recentMoveTokens, undefined);
});

test('insufficient chakra rejection is logged but does not spend AP or stamina', async () => {
    seed(session('no-chakra', { p1: fighter('alice', 0, { chakra: 10 }) }));

    const out = await postMove('alice', {
        battleId: 'no-chakra',
        role: 'p1',
        action: 'jutsu',
        jutsuId: 'blast',
        moveToken: 'no-chakra-token',
    });

    assert.equal(out.statusCode, 200);
    const body = out.body as PvpSession;
    assert.equal(body.rejected?.applied, false);
    assert.match(body.rejected?.reason ?? '', /not enough chakra/);
    const after = storedSession('no-chakra');
    assert.equal(after.ap.p1, 100);
    assert.equal(after.p1.chakra, 10);
    assert.equal(after.p1.stamina, 1000);
    assert.equal(after.p2.hp, 5000);
    assert.ok(after.log.at(-1)?.includes('not enough chakra'));
});

test('basic attack spends only AP and stamina and emits matching damage fx', async () => {
    seed(session('basic'));

    const out = await postMove('alice', {
        battleId: 'basic',
        role: 'p1',
        action: 'basicAttack',
        moveToken: 'basic-token',
    });

    assert.equal(out.statusCode, 200);
    const after = storedSession('basic');
    assert.equal(after.ap.p1, 60);
    assert.equal(after.p1.chakra, 1000);
    assert.equal(after.p1.stamina, 990);
    assert.ok(after.p2.hp < 5000, 'basic attack should damage adjacent opponent');
    assert.ok(after.log.some((line) => line.includes('alice uses Basic Attack')));
    const damageFx = after.fx?.find((fx) => fx.target === 'p2' && fx.kind === 'damage');
    assert.ok(damageFx, 'basic attack should expose server-resolved damage fx');
    const attackVfx = after.vfx?.find((fx) => fx.target === 'p2' && fx.key === 'impact');
    assert.ok(attackVfx, 'basic attack should expose enemy-targeted combat vfx');
    assert.equal(attackVfx.anchor, 'target');
    assert.equal(after.vfxSeq, 1);
    assert.ok(after.log.some((line) => line.includes(`${damageFx.amount} damage`)));
});

test('damaging jutsu with incidental support tags keeps its elemental VFX', async () => {
    seed(session('element-vfx', {
        p1: withExtraJutsu(fighter('alice', 0), buffedElementAttack),
    }));

    const out = await postMove('alice', {
        battleId: 'element-vfx',
        role: 'p1',
        action: 'jutsu',
        jutsuId: 'buffed-element',
        moveToken: 'element-vfx-token',
    });

    assert.equal(out.statusCode, 200);
    const after = storedSession('element-vfx');
    assert.equal(after.vfx?.[0]?.key, 'magma');
    assert.equal(after.vfx?.[0]?.target, 'p2');
    assert.equal(after.vfx?.[0]?.anchor, 'target');
});

test('60 AP core-element jutsu emit their literal elemental VFX even with status tags', async () => {
    const fireUltimate = {
        ...blast,
        id: 'fire-ultimate',
        name: 'Fire Ultimate',
        element: 'Fire',
        tags: [{ name: 'Wound', percent: 30 }],
    };
    seed(session('fire-ultimate-vfx', {
        p1: withExtraJutsu(fighter('alice', 0), fireUltimate),
    }));

    const out = await postMove('alice', {
        battleId: 'fire-ultimate-vfx',
        role: 'p1',
        action: 'jutsu',
        jutsuId: 'fire-ultimate',
        moveToken: 'fire-ultimate-vfx-token',
    });

    assert.equal(out.statusCode, 200);
    const after = storedSession('fire-ultimate-vfx');
    assert.equal(after.vfx?.[0]?.key, 'fire60');
    assert.equal(after.vfx?.[0]?.target, 'p2');
    assert.equal(after.vfx?.[0]?.anchor, 'target');
    assert.equal(after.vfx?.[0]?.intensity, 'heavy');
});

test('a saved Bloodline visual choice overrides the automatic 60 AP element VFX', async () => {
    const chosenVisual = {
        ...blast,
        id: 'chosen-visual',
        name: 'Chosen Visual',
        element: 'Fire',
        visualEffect: 'shield',
        tags: [{ name: 'Wound', percent: 30 }],
    };
    seed(session('chosen-visual-vfx', {
        p1: withExtraJutsu(fighter('alice', 0), chosenVisual),
    }));

    const out = await postMove('alice', {
        battleId: 'chosen-visual-vfx',
        role: 'p1',
        action: 'jutsu',
        jutsuId: 'chosen-visual',
        moveToken: 'chosen-visual-vfx-token',
    });

    assert.equal(out.statusCode, 200);
    const after = storedSession('chosen-visual-vfx');
    assert.equal(after.vfx?.[0]?.key, 'shield');
    assert.equal(after.vfx?.[0]?.target, 'p2');
    assert.equal(after.vfx?.[0]?.anchor, 'target');
    assert.equal(after.vfx?.[0]?.intensity, 'heavy');
});

test('custom bloodline element names resolve to the nearest shipped VFX family', async () => {
    seed(session('custom-element-vfx', {
        p1: withExtraJutsu(fighter('alice', 0), crystalAttack),
    }));

    const out = await postMove('alice', {
        battleId: 'custom-element-vfx',
        role: 'p1',
        action: 'jutsu',
        jutsuId: 'crystal-lance',
        moveToken: 'custom-element-vfx-token',
    });

    assert.equal(out.statusCode, 200);
    const after = storedSession('custom-element-vfx');
    assert.equal(after.vfx?.[0]?.key, 'metal');
    assert.equal(after.vfx?.[0]?.target, 'p2');
    assert.equal(after.vfx?.[0]?.anchor, 'target');
});

test('bloodline displacement tags emit wind VFX on the opponent', async () => {
    seed(session('push-vfx', {
        p1: withExtraJutsu(fighter('alice', 0), pushJutsu),
    }));

    const out = await postMove('alice', {
        battleId: 'push-vfx',
        role: 'p1',
        action: 'jutsu',
        jutsuId: 'push-test',
        moveToken: 'push-vfx-token',
    });

    assert.equal(out.statusCode, 200);
    const after = storedSession('push-vfx');
    assert.equal(after.vfx?.[0]?.key, 'wind');
    assert.equal(after.vfx?.[0]?.target, 'p2');
    assert.equal(after.vfx?.[0]?.anchor, 'target');
});

test('pure movement jutsu leaves combat VFX empty so the board trail owns the read', async () => {
    seed(session('flicker-vfx', {
        p1: withExtraJutsu(fighter('alice', 0), flickerJutsu),
    }));

    const out = await postMove('alice', {
        battleId: 'flicker-vfx',
        role: 'p1',
        action: 'jutsu',
        jutsuId: 'flicker',
        tile: 12,
        moveToken: 'flicker-vfx-token',
    });

    assert.equal(out.statusCode, 200);
    const after = storedSession('flicker-vfx');
    assert.equal(after.p1.pos, 12);
    assert.equal(after.vfx, undefined);
    assert.equal(after.vfxSeq, undefined);
});

test('Barrier tile authority honors its deferred activeRound', async () => {
    const pendingBarrier: PvpStatus = {
        name: 'Barrier',
        rounds: 2,
        amount: 12,
        kind: 'positive',
        activeRound: 2,
    };
    seed(session('barrier-pending', {
        round: 1,
        p1: fighter('alice', 0, { statuses: [pendingBarrier] }),
        p2: fighter('bob', 3),
    }));

    const pendingMove = await postMove('alice', {
        battleId: 'barrier-pending',
        role: 'p1',
        action: 'move',
        tile: 12,
        moveToken: 'barrier-pending-token',
    });
    assert.equal(pendingMove.statusCode, 200);
    assert.equal(storedSession('barrier-pending').p1.pos, 12,
        'the deferred wall must not block before activeRound');

    seed(session('barrier-active', {
        round: 2,
        p1: fighter('alice', 0, { statuses: [pendingBarrier] }),
        p2: fighter('bob', 3),
    }));

    const activeMove = await postMove('alice', {
        battleId: 'barrier-active',
        role: 'p1',
        action: 'move',
        tile: 12,
        moveToken: 'barrier-active-token',
    });
    assert.equal(activeMove.statusCode, 200);
    assert.equal(storedSession('barrier-active').p1.pos, 0,
        'the wall must block throughout its active lifecycle');
    assert.match((activeMove.body as PvpSession).rejected?.reason ?? '', /Move blocked/);
});

test('SINGLE movement resolves its secondary self and opponent tags without remote damage', async () => {
    seed(session('single-move-secondary', {
        p1: withExtraJutsu(fighter('alice', 0), singleMoveWithSecondaryTags),
    }));

    const out = await postMove('alice', {
        battleId: 'single-move-secondary',
        role: 'p1',
        action: 'jutsu',
        jutsuId: 'single-move-secondary',
        tile: 12,
        moveToken: 'single-move-secondary-token',
    });

    assert.equal(out.statusCode, 200);
    const after = storedSession('single-move-secondary');
    assert.equal(after.p1.pos, 12);
    assert.equal(after.p2.hp, after.p2.maxHp, 'SINGLE movement does not hit at arbitrary range');
    assert.equal(after.log.some((line) => line.startsWith('Pierce:')), false);
    assert.equal(after.p2.statuses.some((status) => status.name === 'Wound'), false);
    assert.ok(after.p1.statuses.some((status) => status.name === 'Reflect' && status.activeRound === 2));
    assert.ok(after.p2.statuses.some((status) => status.name === 'Decrease Damage Given' && status.activeRound === 2));
});

test('AOE_CIRCLE movement still resolves its Pierce impact footprint', async () => {
    seed(session('ring-move-pierce', {
        p1: withExtraJutsu(fighter('alice', 0), ringMoveWithPierce),
        p2: fighter('bob', 1, { shield: 5000 }),
    }));

    const out = await postMove('alice', {
        battleId: 'ring-move-pierce',
        role: 'p1',
        action: 'jutsu',
        jutsuId: 'ring-move-pierce',
        tile: 12,
        moveToken: 'ring-move-pierce-token',
    });

    assert.equal(out.statusCode, 200);
    const after = storedSession('ring-move-pierce');
    assert.equal(after.p1.pos, 12);
    assert.ok(after.p2.hp < after.p2.maxHp, 'Pierce impact bypasses HP-protecting shield');
    assert.equal(after.p2.shield, 5000);
    assert.ok(after.log.some((line) => line.startsWith('Pierce:')));
});

test('ground cast pulse is phase-aware while both phases begin recurrence on the target turn', async () => {
    seed(session('ground-opener-cast', {
        roundOpener: 'p1',
        p1: withExtraJutsu(fighter('alice', 0), phaseAwareGroundJutsu),
    }));

    const openerCast = await postMove('alice', {
        battleId: 'ground-opener-cast',
        role: 'p1',
        action: 'jutsu',
        jutsuId: 'phase-aware-ground',
        tile: 24,
        moveToken: 'ground-opener-cast-token',
    });
    assert.equal(openerCast.statusCode, 200);
    const afterOpenerCast = storedSession('ground-opener-cast');
    assert.ok(afterOpenerCast.p2.statuses.some((status) => status.name === 'Decrease Damage Given'),
        'the opener pulse applies immediately because the target still acts this round');
    assert.equal(afterOpenerCast.groundEffects?.[0]?.rounds, 2);
    assert.equal(afterOpenerCast.groundEffects?.[0]?.activeRound, 2);
    assert.equal(afterOpenerCast.groundEffects?.[0]?.castPulseConsumed, true);
    assert.ok(afterOpenerCast.groundEffects?.[0]?.tiles.includes(afterOpenerCast.p2.pos),
        'the opponent is caught by the caster range even when far from the clicked tile');

    seed(session('ground-closer-cast', {
        roundOpener: 'p1',
        activePlayer: 'p2',
        p2: withExtraJutsu(fighter('bob', 1), phaseAwareGroundJutsu),
    }));

    const closerCast = await postMove('bob', {
        battleId: 'ground-closer-cast',
        role: 'p2',
        action: 'jutsu',
        jutsuId: 'phase-aware-ground',
        tile: 24,
        moveToken: 'ground-closer-cast-token',
    });
    assert.equal(closerCast.statusCode, 200);
    const afterCloserCast = storedSession('ground-closer-cast');
    assert.equal(afterCloserCast.p1.statuses.some((status) => status.name === 'Decrease Damage Given'), false,
        'the closer cannot consume a pulse after the target has already acted');
    assert.equal(afterCloserCast.groundEffects?.[0]?.rounds, 2);
    assert.equal(afterCloserCast.groundEffects?.[0]?.activeRound, 2);
    assert.equal(afterCloserCast.groundEffects?.[0]?.castPulseConsumed, false);

    const handoff = await postMove('bob', {
        battleId: 'ground-closer-cast',
        role: 'p2',
        action: 'wait',
        moveToken: 'ground-closer-handoff-token',
    });
    assert.equal(handoff.statusCode, 200);
    const afterHandoff = storedSession('ground-closer-cast');
    assert.equal(afterHandoff.round, 2);
    assert.equal(afterHandoff.activePlayer, 'p1');
    assert.ok(afterHandoff.p1.statuses.some((status) => status.name === 'Decrease Damage Given'),
        'the closer cast first applies when its target next begins a turn');
});

test('an off-target opener ground cast records no consumed pulse', async () => {
    seed(session('ground-opener-off-target', {
        roundOpener: 'p1',
        p1: withExtraJutsu(fighter('alice', 0), phaseAwareGroundJutsu),
        p2: fighter('bob', 119),
    }));

    const cast = await postMove('alice', {
        battleId: 'ground-opener-off-target',
        role: 'p1',
        action: 'jutsu',
        jutsuId: 'phase-aware-ground',
        tile: 12,
        moveToken: 'ground-opener-off-target-token',
    });

    assert.equal(cast.statusCode, 200);
    const after = storedSession('ground-opener-off-target');
    assert.equal(after.p2.statuses.some((status) => status.name === 'Decrease Damage Given'), false);
    assert.equal(after.groundEffects?.[0]?.castPulseConsumed, false);
});

test('thrown status weapons layer delivery VFX with their status effect', async () => {
    const serpentDust = {
        id: 'test-serpent-dust',
        name: 'Serpent Dust',
        slot: 'thrown',
        weaponRange: 4,
        weaponCooldown: 0,
        weaponEp: 0,
        weaponEffect: 'Poison',
        weaponEffectValue: 55,
        apCost: 20,
    };
    seed(session('throw-status-vfx', {
        p1: withEquippedItem(fighter('alice', 0), serpentDust, 'thrown'),
    }));

    const out = await postMove('alice', {
        battleId: 'throw-status-vfx',
        role: 'p1',
        action: 'weapon',
        itemId: 'test-serpent-dust',
        moveToken: 'throw-status-vfx-token',
    });

    assert.equal(out.statusCode, 200);
    const after = storedSession('throw-status-vfx');
    assert.equal(after.vfx?.[0]?.key, 'throwable');
    assert.equal(after.vfx?.[0]?.target, 'p2');
    assert.ok(after.vfx?.some(vfx => vfx.key === 'poison' && vfx.target === 'p2' && vfx.anchor === 'target' && vfx.intensity === 'minor'));
});

test('named hand weapons layer delivery VFX with caster-side tag effects', async () => {
    const copyBlade = {
        id: 'test-copy-blade',
        name: 'Copy Blade',
        slot: 'hand',
        weaponRange: 1,
        weaponCooldown: 0,
        weaponEp: 24,
        weaponTags: [{ name: 'Copy', percent: 0 }],
        apCost: 20,
    };
    seed(session('named-weapon-vfx', {
        p1: withEquippedItem(fighter('alice', 0), copyBlade, 'hand'),
    }));

    const out = await postMove('alice', {
        battleId: 'named-weapon-vfx',
        role: 'p1',
        action: 'weapon',
        itemId: 'test-copy-blade',
        moveToken: 'named-weapon-vfx-token',
    });

    assert.equal(out.statusCode, 200);
    const after = storedSession('named-weapon-vfx');
    assert.equal(after.vfx?.[0]?.key, 'namedWeapon');
    assert.equal(after.vfx?.[0]?.target, 'p2');
    assert.ok(after.vfx?.some(vfx => vfx.key === 'reflect' && vfx.target === 'p1' && vfx.anchor === 'caster' && vfx.intensity === 'minor'));
});

test('both-target consumables emit matching self and opponent VFX', async () => {
    const smokeBomb = {
        id: 'test-smoke-bomb',
        name: 'Smoke Bomb',
        slot: 'item',
        weaponCooldown: 0,
        weaponEffect: 'Decrease Damage Given',
        weaponEffectValue: 100,
        weaponEffectTarget: 'both',
        apCost: 20,
    };
    seed(session('smoke-vfx', {
        p1: withEquippedItem(fighter('alice', 0), smokeBomb, 'item1'),
    }));

    const out = await postMove('alice', {
        battleId: 'smoke-vfx',
        role: 'p1',
        action: 'item',
        itemId: 'test-smoke-bomb',
        moveToken: 'smoke-vfx-token',
    });

    assert.equal(out.statusCode, 200);
    const after = storedSession('smoke-vfx');
    assert.ok(after.vfx?.some(vfx => vfx.key === 'debuff' && vfx.target === 'p2' && vfx.anchor === 'target'));
    assert.ok(after.vfx?.some(vfx => vfx.key === 'debuff' && vfx.target === 'p1' && vfx.anchor === 'caster' && vfx.intensity === 'minor'));
});

test('ranked pills and smoke spend a charge without dealing item damage', async () => {
    for (const [id, effect, value] of [
        ['item-attack-pill', 'Increase Damage Given', 15],
        ['item-defense-pill', 'Decrease Damage Taken', 15],
        ['item-smoke-bomb', 'Decrease Damage Given', 100],
    ] as const) {
        const battleId = `ranked-utility-${id}`;
        const item = {
            id, name: id, slot: 'item', apCost: 20, weaponCooldown: 5,
            weaponEffect: effect, weaponEffectValue: value,
            ...(id === 'item-smoke-bomb' ? { weaponEffectTarget: 'both' } : {}),
        };
        seed(session(battleId, {
            p1: withEquippedItem(fighter('alice', 0), item, 'item1'),
            itemCharges: { p1: { [id]: 2 }, p2: {} },
        }));
        const out = await postMove('alice', {
            battleId, role: 'p1', action: 'item', itemId: id, moveToken: `use-${id}`,
        });
        assert.equal(out.statusCode, 200);
        const after = storedSession(battleId);
        assert.equal(after.p1.hp, 5000, `${id} must not hurt its user`);
        assert.equal(after.p2.hp, 5000, `${id} must not hurt its opponent`);
        assert.equal(after.p1.statuses.find(status => status.source === id)?.percent, value);
        assert.equal(after.p2.statuses.some(status => status.source === id), id === 'item-smoke-bomb');
        assert.equal(after.itemCharges?.p1[id], 1);
    }
});

test('the ranked Kunai uses the damaging thrown-weapon path and spends its charge', async () => {
    const id = 'ranked-format-kunai';
    const kunaiEp = ITEM_CATALOG[id]?.weaponEp;
    assert.equal(kunaiEp, 20, 'the server catalog carries the tuned neutral Kunai');
    seed(session('ranked-kunai-damage', {
        p1: withEquippedItem(fighter('alice', 0), {
            id, name: 'Kunai', slot: 'thrown', apCost: 20,
            weaponCooldown: 5, weaponEp: kunaiEp,
            weaponEffect: 'Wound', weaponEffectValue: 300,
        }, 'thrown'),
        itemCharges: { p1: { [id]: 2 }, p2: {} },
    }));
    const out = await postMove('alice', {
        battleId: 'ranked-kunai-damage', role: 'p1', action: 'weapon',
        itemId: id, moveToken: 'ranked-kunai-throw',
    });
    assert.equal(out.statusCode, 200);
    const after = storedSession('ranked-kunai-damage');
    assert.ok(after.p2.hp < 5000, 'Kunai damages the opponent through the weapon resolver');
    assert.equal(after.itemCharges?.p1[id], 1);
    assert.equal(after.itemsUsed?.p1[id], 1);
});

test('a weapon swing hits for its EP alone, like a fully trained technique: no hidden multiplier', () => {
    // Weapon strength is authored in the EP ladder (api/pvp/_item-catalog.ts), with
    // no per-swing multiplier. A weapon cannot be trained, so a swing resolves at
    // the wielder's rank mastery cap (owner ruling 2026-09-25): it lands exactly
    // what a technique of the same EP lands once trained to that cap, Pierce too.
    const attacker = fighter('alice', 0, { character: { ...fighter('alice', 0).character, jutsuMastery: [{ jutsuId: 'trained-technique', level: 50 }] } });
    const defender = fighter('bob', 1);
    const hand = { name: 'Test Blade', type: 'Bukijutsu', ap: 40,
        effectPower: 33, isUtility: false, tags: [] as Array<{ name: string }> };
    const dealt = (weaponSwing: boolean, tags: Array<{ name: string }> = []) => defender.hp - applyJutsu(attacker, defender,
        { ...hand, id: weaponSwing ? 'weapon' : 'trained-technique', weaponSwing, tags }, 1, 'central', 1).opponent.hp;
    assert.equal(dealt(true), dealt(false));
    assert.equal(dealt(true, [{ name: 'Pierce' }]), dealt(false, [{ name: 'Pierce' }]));
});

test('jutsu damage buffs and pills lift both hand swings and thrown Kunai, but never Pierce', () => {
    const attacker = fighter('alice', 0);
    const defender = fighter('bob', 1);
    const withStatus = (source: string, percent: number): PvpFighter => ({
        ...attacker,
        statuses: [{ name: 'Increase Damage Given', source, percent, kind: 'positive', rounds: 2, activeRound: 1 }],
    });
    for (const [name, effectPower, ap] of [['hand', 27, 40], ['Kunai', 38, 20]] as const) {
        const weapon = { id: 'weapon', name, type: 'Bukijutsu' as const, ap, effectPower,
            isUtility: false, weaponSwing: true, suppressBloodline: true, tags: [] as Array<{ name: string }> };
        const dealt = (self: PvpFighter, tags: Array<{ name: string }> = []) =>
            defender.hp - applyJutsu(self, defender, { ...weapon, tags }, 1, 'central', 1).opponent.hp;
        const plain = dealt(attacker);
        assert.ok(dealt(withStatus('jutsu-damage-buff', 35)) > plain, `${name} receives jutsu damage buffs`);
        assert.equal(dealt(withStatus('item-attack-pill', 15)), Math.floor(plain * 1.15), `${name} receives the exact pill bonus`);
        const plainPierce = dealt(attacker, [{ name: 'Pierce' }]);
        assert.equal(dealt(withStatus('jutsu-damage-buff', 35), [{ name: 'Pierce' }]), plainPierce);
        assert.equal(dealt(withStatus('item-attack-pill', 15), [{ name: 'Pierce' }]), plainPierce);
    }
});

test('the ranked hand weapons sit 2 EP above the ranked Kunai and out-hit it on maxed ranked armor', () => {
    // Owner ruling 2026-09-24: no blanket weapon-swing bonus. The highest-damage
    // weapons available in ranked (its legendary hand tier) carry 2 EP more than
    // the neutral Kunai, and the rest of the weapon ladder scales from there.
    const kunaiEp = ITEM_CATALOG['ranked-format-kunai']!.weaponEp!;
    assert.equal(kunaiEp, 20);
    for (const id of RANKED_FORMAT_LEGENDARY_WEAPON_IDS) {
        assert.equal(ITEM_CATALOG[id]?.weaponEp, kunaiEp + 2, `${id} is the ranked hand tier`);
    }
    const maxed = (name: string, pos: number): PvpFighter => {
        const base = fighter(name, pos);
        return { ...base, hp: RANKED_FORMAT_MAX_HP, maxHp: RANKED_FORMAT_MAX_HP,
            character: { ...base.character, level: 100, stats: { ...RANKED_FORMAT_MAX_STATS }, armorRawDR: 0.35 } };
    };
    const attacker = maxed('alice', 0);
    const defender = maxed('bob', 1);
    const direct = (name: string, effectPower: number, ap: number) => defender.hp - applyJutsu(attacker, defender, {
        id: 'weapon', name, type: 'Bukijutsu', ap, range: 4, effectPower,
        isUtility: false, weaponSwing: true, suppressBloodline: true, tags: [],
    }, 1, 'central', 1).opponent.hp;
    const kunai = direct('Kunai', kunaiEp, 20);
    const hand = direct('Ranked blade', kunaiEp + 2, 40);
    assert.ok(hand > kunai, `hand ${hand} must out-hit Kunai ${kunai}`);
    // A swing resolves at the ranked mastery cap (owner ruling 2026-09-25), so the
    // Kunai lands about two thirds of a maxed 36 EP jutsu and the hand blade stays
    // below the mythic tier's three quarters.
    assert.ok(kunai >= 530 && kunai <= 600, `Kunai impact was ${kunai}`);
    const trained = { ...attacker, character: { ...attacker.character, jutsuMastery: [{ jutsuId: 'maxed-60', level: 50 }] } };
    const maxedJutsu = defender.hp - applyJutsu(trained, defender, {
        id: 'maxed-60', name: 'Maxed 60-AP Jutsu', type: 'Bukijutsu', ap: 60, range: 4, effectPower: 36, tags: [],
    }, 1, 'central', 1).opponent.hp;
    assert.ok(hand <= maxedJutsu, `hand ${hand} must not out-hit a maxed 60-AP jutsu (${maxedJutsu})`);
});

test('ranked pill percentages are exact and smoke blocks ordinary hits but not Pierce', () => {
    const attacker = fighter('alice', 0);
    const defender = fighter('bob', 1);
    const dealt = (self: PvpFighter, opponent: PvpFighter, jutsu: Parameters<typeof applyJutsu>[2] = blast) =>
        opponent.hp - applyJutsu(self, opponent, jutsu, 1, 'central', 1).opponent.hp;
    const ordinary = dealt(attacker, defender);
    assert.ok(ordinary > 0);
    const withStatus = (base: PvpFighter, name: string, source: string, percent: number, kind: PvpStatus['kind']): PvpFighter => ({
        ...base, statuses: [{ name, source, percent, kind, rounds: 2, activeRound: 1 }],
    });
    assert.equal(dealt(withStatus(attacker, 'Increase Damage Given', 'item-attack-pill', 15, 'positive'), defender), Math.floor(ordinary * 1.15));
    assert.equal(dealt(attacker, withStatus(defender, 'Decrease Damage Taken', 'item-defense-pill', 15, 'positive')), Math.floor(ordinary * 0.85));
    const smoke = withStatus(attacker, 'Decrease Damage Given', 'item-smoke-bomb', 100, 'negative');
    assert.equal(dealt(smoke, defender), 0);
    assert.ok(dealt(smoke, defender, { ...blast, tags: [{ name: 'Pierce' }] }) > 0);
    const pierce = { ...blast, tags: [{ name: 'Pierce' }] };
    const plainPierce = dealt(attacker, defender, pierce);
    assert.equal(dealt(withStatus(attacker, 'Increase Damage Given', 'item-attack-pill', 15, 'positive'), defender, pierce),
        plainPierce, 'Attack Pill cannot increase Pierce');
    assert.equal(dealt(attacker, withStatus(defender, 'Decrease Damage Taken', 'item-defense-pill', 15, 'positive'), pierce),
        plainPierce, 'Defense Pill cannot reduce Pierce');
    assert.equal(dealt(smoke, defender, pierce), plainPierce, 'Smoke Bomb cannot reduce Pierce');
    const shielded = { ...defender, shield: 1000 };
    const pierced = applyJutsu(smoke, shielded, pierce, 1, 'central', 1).opponent;
    assert.equal(shielded.hp - pierced.hp, plainPierce, 'Pierce reaches HP through smoke and shield');
    assert.equal(pierced.shield, shielded.shield, 'Pierce does not consume the bypassed shield');
    const statBuffed = { ...attacker, statuses: [
        { name: 'Increase Generals', percent: 35, kind: 'positive', rounds: 2, activeRound: 1 },
        { name: 'Increase Discipline', percent: 35, discipline: 'Ninjutsu', kind: 'positive', rounds: 2, activeRound: 1 },
    ] } as PvpFighter;
    assert.equal(dealt(statBuffed, defender, pierce), plainPierce, 'temporary stat buffs cannot increase Pierce');
});

// Owner ruling 2026-10-05: a Wound bleeds its full share of the hit and a Drain takes
// its full amount, so the pill (and armor) no longer trims either tick.
test('Defense Pill does not reduce a Wound or Drain tick', () => {
    const afflicted = { ...fighter('alice', 0), statuses: [
        { name: 'Wound', amount: 100, kind: 'negative', rounds: 2, activeRound: 1 },
        { name: 'Drain', amount: 80, kind: 'negative', rounds: 2, activeRound: 1 },
    ] } as PvpFighter;
    const withPill = { ...afflicted, statuses: [...afflicted.statuses,
        { name: 'Decrease Damage Taken', source: 'item-defense-pill', percent: 15,
            kind: 'positive', rounds: 2, activeRound: 1 } as PvpStatus,
    ] };
    assert.equal(withPill.hp - applyDoTs(withPill, 1).fighter.hp, 180);
});

test('Smoke Bomb leaves Wound, Drain, and Poison damage unchanged', () => {
    const afflicted = { ...fighter('alice', 0), statuses: [
        { name: 'Wound', amount: 100, kind: 'negative', rounds: 2, activeRound: 1 },
        { name: 'Drain', amount: 80, kind: 'negative', rounds: 2, activeRound: 1 },
        { name: 'Poison', percent: 6, kind: 'negative', rounds: 2, activeRound: 1 },
    ] } as PvpFighter;
    const smoked = { ...afflicted, statuses: [...afflicted.statuses,
        { name: 'Decrease Damage Given', source: 'item-smoke-bomb', percent: 100,
            kind: 'negative', rounds: 1, activeRound: 1 } as PvpStatus] };
    const normalTick = applyDoTs(afflicted, 1).fighter;
    const smokedTick = applyDoTs(smoked, 1).fighter;
    assert.ok(normalTick.hp < afflicted.hp);
    assert.equal(smokedTick.hp, normalTick.hp);
    assert.equal(smokedTick.chakra, normalTick.chakra);
    assert.ok(poisonSpendDamage(afflicted, 100, 1) > 0);
    assert.equal(poisonSpendDamage(smoked, 100, 1), poisonSpendDamage(afflicted, 100, 1));
});

test('pills and smoke start next round and cover the same rounds from either seat', async () => {
    // Like every other tag, the neutral items resolve next round. Round ticks
    // age both fighters together, so the round opener and the round closer
    // get exactly the same whole rounds of cover. An instant status gave the
    // closer one opponent turn less.
    for (const [id, effect, value, rounds] of [
        ['item-attack-pill', 'Increase Damage Given', 15, [2, 3]],
        ['item-defense-pill', 'Decrease Damage Taken', 15, [2, 3]],
        ['item-smoke-bomb', 'Decrease Damage Given', 100, [2]],
    ] as const) {
        for (const seat of ['opener', 'closer'] as const) {
            const battleId = `next-round-${id}-${seat}`;
            seed(session(battleId, {
                roundOpener: seat === 'opener' ? 'p1' : 'p2',
                activePlayer: 'p1',
                p1: withEquippedItem(fighter('alice', 0), {
                    id, name: id, slot: 'item', apCost: 20, weaponCooldown: 5,
                    weaponEffect: effect, weaponEffectValue: value,
                    ...(id === 'item-smoke-bomb' ? { weaponEffectTarget: 'both' } : {}),
                }, 'item1'),
                itemCharges: { p1: { [id]: 2 }, p2: {} },
            }));
            assert.equal((await postMove('alice', {
                battleId, role: 'p1', action: 'item', itemId: id, moveToken: `${battleId}-use`,
            })).statusCode, 200);
            const holders = id === 'item-smoke-bomb' ? ['p1', 'p2'] as const : ['p1'] as const;
            const seen = new Map<string, Set<number>>(holders.map(role => [role, new Set<number>()]));
            for (let turn = 1; turn <= 12; turn += 1) {
                const now = storedSession(battleId);
                if (now.round > 5) break;
                for (const role of holders) {
                    if (activeCombatStatuses(now[role].statuses, now.round).some(status => status.source === id)) {
                        seen.get(role)!.add(now.round);
                    }
                }
                const actor = now.activePlayer;
                assert.equal((await postMove(actor === 'p1' ? 'alice' : 'bob', {
                    battleId, role: actor, action: 'wait', moveToken: `${battleId}-wait-${turn}`,
                })).statusCode, 200);
            }
            for (const role of holders) {
                assert.deepEqual([...seen.get(role)!].sort((a, b) => a - b), [...rounds],
                    `${id} used by the round ${seat} is active for ${role} in rounds ${rounds.join(' and ')} only`);
            }
        }
    }
});

test('weapon cooldown blocks a same-turn reswing and is stored under a weapon:-namespaced key', async () => {
    const ironKunai = {
        id: 'test-iron-kunai',
        name: 'Iron Kunai',
        slot: 'hand',
        weaponRange: 1,
        weaponCooldown: 3,
        weaponEp: 20,
        apCost: 20,
    };
    seed(session('weapon-cooldown', {
        p1: withEquippedItem(fighter('alice', 0), ironKunai, 'hand'),
    }));

    const first = await postMove('alice', {
        battleId: 'weapon-cooldown',
        role: 'p1',
        action: 'weapon',
        itemId: 'test-iron-kunai',
        moveToken: 'weapon-cooldown-1',
    });
    assert.equal(first.statusCode, 200);
    const afterFirst = storedSession('weapon-cooldown');
    // The key is namespaced 'weapon:<id>', never the bare weapon id — so it can
    // never collide with a jutsu cooldown sharing this same flat cooldowns map.
    assert.equal(afterFirst.cooldowns.p1['weapon:test-iron-kunai'], 3);
    assert.equal(afterFirst.cooldowns.p1['test-iron-kunai'], undefined);
    assert.equal(afterFirst.ap.p1, 80);

    const second = await postMove('alice', {
        battleId: 'weapon-cooldown',
        role: 'p1',
        action: 'weapon',
        itemId: 'test-iron-kunai',
        moveToken: 'weapon-cooldown-2',
    });
    assert.equal(second.statusCode, 200);
    assert.match(String((second.body as PvpSession).rejected?.reason), /cooldown/i);
    // A cooldown rejection is never committed — AP and the cooldown map stay
    // exactly where the first, accepted cast left them.
    assert.deepEqual(storedSession('weapon-cooldown'), afterFirst);
});

test('combat-item cooldown blocks reuse and is stored under an item:-namespaced key', async () => {
    const stimPill = {
        id: 'test-stim-pill',
        name: 'Stim Pill',
        slot: 'item',
        weaponCooldown: 4,
        weaponEffect: 'Increase Damage Given',
        weaponEffectValue: 20,
        apCost: 20,
    };
    seed(session('item-cooldown', {
        p1: withEquippedItem(fighter('alice', 0), stimPill, 'item1'),
    }));

    const first = await postMove('alice', {
        battleId: 'item-cooldown',
        role: 'p1',
        action: 'item',
        itemId: 'test-stim-pill',
        moveToken: 'item-cooldown-1',
    });
    assert.equal(first.statusCode, 200);
    const afterFirst = storedSession('item-cooldown');
    assert.equal(afterFirst.cooldowns.p1['item:test-stim-pill'], 4);
    assert.equal(afterFirst.cooldowns.p1['test-stim-pill'], undefined);
    assert.equal(afterFirst.ap.p1, 80);

    const second = await postMove('alice', {
        battleId: 'item-cooldown',
        role: 'p1',
        action: 'item',
        itemId: 'test-stim-pill',
        moveToken: 'item-cooldown-2',
    });
    assert.equal(second.statusCode, 200);
    assert.match(String((second.body as PvpSession).rejected?.reason), /cooldown/i);
    assert.deepEqual(storedSession('item-cooldown'), afterFirst);
});

test('successful flee spends the adjusted Overclock cost without negative terminal AP', async () => {
    const originalRandomInt = crypto.randomInt;
    crypto.randomInt = (() => 0) as typeof crypto.randomInt;
    syncBuiltinESMExports();
    try {
        seed(session('flee-overclock-success', {
            p1: fighter('alice', 0, {
                statuses: [{ name: 'Overclock', rounds: 1, percent: 20, kind: 'positive', activeRound: 1 }],
            }),
            ap: { p1: 90, p2: 100 },
        }));

        const out = await postMove('alice', {
            battleId: 'flee-overclock-success',
            role: 'p1',
            action: 'flee',
            moveToken: 'flee-overclock-success-token',
        });
        assert.equal(out.statusCode, 200);

        const after = storedSession('flee-overclock-success');
        assert.equal(after.status, 'done');
        assert.equal(after.winner, 'p2');
        assert.equal(after.fleedBy, 'p1');
        assert.equal(after.ap.p1, 0, '90 AP with Overclock must spend the adjusted 90 AP, not the raw 100 AP');
        assert.equal(after.actionsThisTurn, 1);
        assert.equal(after.log.filter(line => /alice fled the battle/i.test(line)).length, 1);
    } finally {
        crypto.randomInt = originalRandomInt;
        syncBuiltinESMExports();
    }
});

test('consumable-authority v1 refuses a real casual fighter even if a stale worker left a positive charge', async () => {
    const smokeBomb = {
        id: 'test-v1-smoke-bomb',
        name: 'Smoke Bomb',
        slot: 'item',
        weaponCooldown: 0,
        weaponEffect: 'Decrease Damage Given',
        weaponEffectValue: 100,
        weaponEffectTarget: 'both',
        apCost: 20,
    };
    seed(session('smoke-v1-disabled', {
        p1: withEquippedItem(fighter('alice', 0), smokeBomb, 'item1'),
        pvpConsumableAuthorityVersion: 1,
        realFighters: { p1: true, p2: true },
        itemCharges: { p1: { 'test-v1-smoke-bomb': 3 }, p2: {} },
        itemsUsed: { p1: {}, p2: {} },
    }));

    const out = await postMove('alice', {
        battleId: 'smoke-v1-disabled',
        role: 'p1',
        action: 'item',
        itemId: 'test-v1-smoke-bomb',
        moveToken: 'smoke-v1-disabled-token',
    });

    assert.equal(out.statusCode, 200);
    const after = storedSession('smoke-v1-disabled');
    assert.match(after.log.at(-1) ?? '', /out of Smoke Bomb/i);
    assert.equal(after.ap.p1, 100);
    assert.equal(after.itemsUsed?.p1['test-v1-smoke-bomb'], undefined);
    assert.equal(after.itemCharges?.p1['test-v1-smoke-bomb'], 3);
});

test('consumable-authority v2 lets a real casual fighter spend one sealed charge', async () => {
    const smokeBomb = {
        id: 'test-v2-smoke-bomb',
        name: 'Smoke Bomb',
        slot: 'item',
        weaponCooldown: 0,
        weaponEffect: 'Decrease Damage Given',
        weaponEffectValue: 100,
        weaponEffectTarget: 'both',
        apCost: 20,
    };
    seed(session('smoke-v2-enabled', {
        p1: withEquippedItem(fighter('alice', 0), smokeBomb, 'item1'),
        pvpConsumableAuthorityVersion: 2,
        realFighters: { p1: true, p2: true },
        itemCharges: { p1: { 'test-v2-smoke-bomb': 3 }, p2: {} },
        itemsUsed: { p1: {}, p2: {} },
    }));

    const out = await postMove('alice', {
        battleId: 'smoke-v2-enabled',
        role: 'p1',
        action: 'item',
        itemId: 'test-v2-smoke-bomb',
        moveToken: 'smoke-v2-enabled-token',
    });

    assert.equal(out.statusCode, 200);
    const after = storedSession('smoke-v2-enabled');
    assert.doesNotMatch(after.log.at(-1) ?? '', /out of Smoke Bomb/i);
    assert.equal(after.itemsUsed?.p1['test-v2-smoke-bomb'], 1, 'the spend is tallied for settlement');
    assert.equal(after.itemCharges?.p1['test-v2-smoke-bomb'], 2, 'one charge leaves the sealed budget');

    // The sealed budget is the whole supply: a fourth throw is refused at 0.
    seed({ ...after, itemCharges: { p1: { 'test-v2-smoke-bomb': 0 }, p2: {} } });
    const empty = await postMove('alice', {
        battleId: 'smoke-v2-enabled',
        role: 'p1',
        action: 'item',
        itemId: 'test-v2-smoke-bomb',
        moveToken: 'smoke-v2-enabled-token-2',
    });
    assert.equal(empty.statusCode, 200);
    assert.match(storedSession('smoke-v2-enabled').log.at(-1) ?? '', /out of Smoke Bomb/i);
});

test('terminal retry restores a missing battle receipt body with stable endedAt', async () => {
    const previous = process.env.DISABLE_COMBAT_RECEIPTS;
    process.env.DISABLE_COMBAT_RECEIPTS = '0';
    try {
        const battleId = 'terminal-receipt-repair';
        seed(session(battleId, {
            stateRevision: 2,
            p2: fighter('bob', 1, { hp: 1 }),
        }));
        // Model the legacy marker-before-body crash. New PvP replay authority
        // must ignore this orphan marker and CAS the receipt body itself.
        store.set(`receipt:wrote:${battleId}`, { ts: 1 });
        const body = {
            battleId,
            role: 'p1',
            action: 'basicAttack',
            moveToken: 'terminal-receipt-token',
        };
        const first = await postMove('alice', body);
        assert.equal(first.statusCode, 200);
        const terminal = storedSession(battleId);
        assert.equal(terminal.status, 'done');
        assert.ok(Number(terminal.endedAt) > 0);
        const receiptKey = `receipt:battle:${battleId}`;
        const firstReceipt = clone(store.get(receiptKey)) as { endedAt?: number };
        assert.equal(firstReceipt.endedAt, terminal.endedAt);

        store.delete(receiptKey);
        const replay = await postMove('alice', body);
        assert.equal(replay.statusCode, 200);
        const repaired = clone(store.get(receiptKey)) as { endedAt?: number };
        assert.equal(repaired.endedAt, terminal.endedAt,
            'replay must use the immutable terminal timestamp, not fresh wall time');
    } finally {
        process.env.DISABLE_COMBAT_RECEIPTS = previous ?? '1';
    }
});

test('a final move paused past its lease cannot overwrite an advanced session', async () => {
    const originalRandomInt = crypto.randomInt;
    crypto.randomInt = (() => 0) as typeof crypto.randomInt;
    syncBuiltinESMExports();
    try {
        const initial = session('lease-expired-terminal', { stateRevision: 4 });
        const successor = session('lease-expired-terminal', {
            stateRevision: 5,
            round: 7,
            activePlayer: 'p2',
            log: ['A successor committed after the old lease expired.'],
        });
        seed(initial);
        let raced = false;
        beforeCompareSet = (key, expected, candidate) => {
            if (key !== 'pvp:lease-expired-terminal' || raced) return;
            raced = true;
            assert.equal((expected as PvpSession).stateRevision, 4);
            assert.equal((candidate as PvpSession).status, 'done', 'the paused request had derived a terminal candidate');
            assert.equal((candidate as PvpSession).stateRevision, 5, 'only the exact-CAS candidate may mint the successor revision');
            store.set(key, clone(successor));
        };

        const out = await postMove('alice', {
            battleId: 'lease-expired-terminal',
            role: 'p1',
            action: 'flee',
            moveToken: 'lease-expired-terminal-token',
        });

        assert.equal(out.statusCode, 200);
        assert.equal(raced, true);
        assert.deepEqual(storedSession('lease-expired-terminal'), successor);
        assert.match(String((out.body as PvpSession).rejected?.reason), /battle advanced/i);
        assert.equal([...store.keys()].some((key) => key.includes('vanguard-rewarded:lease-expired-terminal')), false,
            'a losing terminal candidate must not run reward effects');
    } finally {
        crypto.randomInt = originalRandomInt;
        syncBuiltinESMExports();
    }
});

test('a ranked close fence that wins before the final CAS is never overwritten', async () => {
    const originalRandomInt = crypto.randomInt;
    crypto.randomInt = (() => 0) as typeof crypto.randomInt;
    syncBuiltinESMExports();
    try {
        const initial = session('ranked-close-terminal', {
            stateRevision: 8,
            ranked: false,
            rankedKind: 'player',
            playerRankedAuthorityVersion: 2,
            rankedMatchId: 'player-ranked-close-handler',
            rankedSeasonId: 3,
            rankedSeasonEpoch: 9,
            rewardAuthority: 'ranked',
            baseRewards: false,
        });
        const fenced = session('ranked-close-terminal', {
            ...initial,
            stateRevision: 9,
            rankedCloseFence: {
                version: 'player-ranked-session-close-fence-v1',
                matchId: 'player-ranked-close-handler',
                seasonId: 3,
                seasonEpoch: 9,
                transitionId: 'ranked-season-3-4',
                fencedAt: Date.now(),
            },
        });
        seed(initial);
        beforeCompareSet = (key) => {
            if (key !== 'pvp:ranked-close-terminal') return;
            store.set(key, clone(fenced));
            beforeCompareSet = null;
        };

        const out = await postMove('alice', {
            battleId: 'ranked-close-terminal',
            role: 'p1',
            action: 'flee',
            moveToken: 'ranked-close-terminal-token',
        });

        assert.equal(out.statusCode, 409);
        assert.deepEqual(storedSession('ranked-close-terminal'), fenced);
        assert.match(String((out.body as { error?: string }).error), /no-contest/i);
    } finally {
        crypto.randomInt = originalRandomInt;
        syncBuiltinESMExports();
    }
});

test('cooldown is applied on cast and ticks when that fighter ends turn', async () => {
    seed(session('cooldown'));

    await postMove('alice', {
        battleId: 'cooldown',
        role: 'p1',
        action: 'jutsu',
        jutsuId: 'blast',
        moveToken: 'cast-token',
    });
    assert.equal(storedSession('cooldown').cooldowns.p1.blast, 3);

    const wait = await postMove('alice', {
        battleId: 'cooldown',
        role: 'p1',
        action: 'wait',
        moveToken: 'wait-token',
    });

    assert.equal(wait.statusCode, 200);
    const afterWait = storedSession('cooldown');
    assert.equal(afterWait.activePlayer, 'p2');
    assert.equal(afterWait.cooldowns.p1.blast, 2);
});

test('active stun on the next fighter applies the AP penalty once at handoff', async () => {
    const stun: PvpStatus = { name: 'Stun', rounds: 1, kind: 'negative' };
    seed(session('stun', { p2: fighter('bob', 1, { statuses: [stun] }) }));

    const out = await postMove('alice', {
        battleId: 'stun',
        role: 'p1',
        action: 'wait',
        moveToken: 'wait-stun-token',
    });

    assert.equal(out.statusCode, 200);
    const after = storedSession('stun');
    assert.equal(after.activePlayer, 'p2');
    assert.equal(after.ap.p2, 60);
    assert.equal(after.p2.statuses.some((status) => status.name === 'Stun'), false);
    assert.ok(after.log.some((line) => line.includes('bob is stunned') && line.includes('60 AP')));
});

type ReplayStep = { player: string; body: Record<string, unknown> };
type ReplayCase = {
    name: string;
    battleId: string;
    initial: () => PvpSession;
    steps: ReplayStep[];
    assertFinal: (final: PvpSession, responses: Array<{ statusCode: number; body: unknown }>) => void;
};

const goldenReplays: ReplayCase[] = [
    {
        name: 'basic jutsu damage, AP spend, resources, cooldown, and log',
        battleId: 'golden-jutsu',
        initial: () => session('golden-jutsu'),
        steps: [{ player: 'alice', body: { battleId: 'golden-jutsu', role: 'p1', action: 'jutsu', jutsuId: 'blast', moveToken: 'golden-jutsu-1' } }],
        assertFinal: (final) => {
            assert.equal(final.p2.hp, 3720);
            assert.equal(final.ap.p1, 40);
            assert.equal(final.p1.chakra, 975);
            assert.equal(final.p1.stamina, 985);
            assert.equal(final.cooldowns.p1.blast, 3);
            assert.ok(final.log.some((line) => line.includes('alice uses Test Blast')));
            assert.ok(final.log.some((line) => line.includes('1280 damage')));
        },
    },
    {
        name: 'basic attack spend and server damage fx',
        battleId: 'golden-basic',
        initial: () => session('golden-basic'),
        steps: [{ player: 'alice', body: { battleId: 'golden-basic', role: 'p1', action: 'basicAttack', moveToken: 'golden-basic-1' } }],
        assertFinal: (final) => {
            assert.equal(final.p2.hp, 4808);
            assert.equal(final.ap.p1, 60);
            assert.equal(final.p1.chakra, 1000);
            assert.equal(final.p1.stamina, 990);
            assert.deepEqual(final.fx, [{ target: 'p2', amount: 192, kind: 'damage' }]);
            assert.equal(final.vfx?.[0]?.target, 'p2');
            assert.equal(final.vfx?.[0]?.key, 'impact');
            assert.equal(final.vfx?.[0]?.anchor, 'target');
            assert.ok(final.log.some((line) => line.includes('192 damage')));
        },
    },
    {
        name: 'support jutsu applies pending heal and shield without damaging opponent',
        battleId: 'golden-support',
        initial: () => session('golden-support', {
            p1: withExtraJutsu(fighter('alice', 0, { hp: 4000 }), supportJutsu),
        }),
        steps: [{ player: 'alice', body: { battleId: 'golden-support', role: 'p1', action: 'jutsu', jutsuId: 'support', moveToken: 'golden-support-1' } }],
        assertFinal: (final) => {
            assert.equal(final.p1.hp, 4750);
            assert.equal(final.p1.shield, 750);
            assert.equal(final.p2.hp, 5000);
            assert.equal(final.ap.p1, 60);
            assert.equal(final.p1.chakra, 995);
            assert.equal(final.cooldowns.p1.support, 2);
            assert.deepEqual(final.fx, [{ target: 'p1', amount: 750, kind: 'heal' }]);
            assert.equal(final.vfx?.[0]?.target, 'p1');
            assert.equal(final.vfx?.[0]?.key, 'heal');
            assert.equal(final.vfx?.[0]?.anchor, 'caster');
            assert.ok(final.log.some((line) => line.includes('Heal: alice restores 750 HP.')));
            assert.ok(final.log.some((line) => line.includes('Shield: alice gains 750 shield.')));
            assert.equal(final.log.some((line) => line.includes('damage to bob')), false);
        },
    },
    {
        name: 'insufficient AP rejection leaves stored state unchanged',
        battleId: 'golden-no-ap',
        initial: () => session('golden-no-ap', { ap: { p1: 40, p2: 100 } }),
        steps: [{ player: 'alice', body: { battleId: 'golden-no-ap', role: 'p1', action: 'jutsu', jutsuId: 'blast', moveToken: 'golden-no-ap-1' } }],
        assertFinal: (final, responses) => {
            assert.equal((responses[0]?.body as PvpSession).rejected?.applied, false);
            assert.match((responses[0]?.body as PvpSession).rejected?.reason ?? '', /Not enough AP/);
            assert.equal(final.p2.hp, 5000);
            assert.equal(final.ap.p1, 40);
            assert.equal(final.p1.chakra, 1000);
            assert.equal(final.p1.stamina, 1000);
            assert.equal(final.recentMoveTokens, undefined);
        },
    },
    {
        name: 'stun AP penalty at turn handoff',
        battleId: 'golden-stun',
        initial: () => session('golden-stun', { p2: fighter('bob', 1, { statuses: [{ name: 'Stun', rounds: 1, kind: 'negative' }] }) }),
        steps: [{ player: 'alice', body: { battleId: 'golden-stun', role: 'p1', action: 'wait', moveToken: 'golden-stun-1' } }],
        assertFinal: (final) => {
            assert.equal(final.activePlayer, 'p2');
            assert.equal(final.ap.p2, 60);
            assert.equal(final.p2.statuses.some((status) => status.name === 'Stun'), false);
            assert.ok(final.log.some((line) => line.includes('bob is stunned') && line.includes('60 AP')));
        },
    },
];

for (const replay of goldenReplays) {
    test(`golden replay: ${replay.name}`, async () => {
        seed(replay.initial());
        const responses: Array<{ statusCode: number; body: unknown }> = [];
        for (const step of replay.steps) {
            const response = await postMove(step.player, step.body);
            assert.equal(response.statusCode, 200);
            responses.push(response);
        }
        replay.assertFinal(storedSession(replay.battleId), responses);
    });
}

const buffTileJutsu = {
    id: 'golden-ground', name: 'Golden Ground', type: 'Any', element: 'Wind',
    target: 'EMPTY_GROUND', method: 'INSTANT_EFFECT', range: 4, ap: 40, cooldown: 2,
    effectPower: 0, chakraCost: 0, staminaCost: 0,
    tags: [{ name: 'Decrease Damage Taken', percent: 30 }],
};

for (const action of ['clear', 'cleanse'] as const) {
    test(`PvP ${action} preserves ground effects and removes only ordinary statuses`, async () => {
        const kind = action === 'clear' ? 'positive' : 'negative';
        const name = action === 'clear' ? 'Reflect' : 'Poison';
        const pos = action === 'clear' ? 1 : 0;
        const target = fighter(action === 'clear' ? 'bob' : 'alice', pos, { shield: 200, statuses: [
            { name, kind, rounds: 2, percent: 20, source: 'ground:immune' },
            { name, kind, rounds: 2, percent: 10, source: 'direct' },
        ] });
        const battleId = `ground-immune-${action}`;
        seed(session(battleId, {
            roundOpener: 'p1',
            p1: action === 'cleanse' ? target : fighter('alice', 0),
            p2: action === 'clear' ? target : fighter('bob', 1),
            groundEffects: [{ id: 'immune', owner: 'p2', name: 'Immune Ground', rounds: 2, tiles: [pos],
                ...(action === 'clear' ? { kind: 'occupant' as const } : {}), tags: [{ name, percent: 20 }] }],
        }));
        const response = await postMove('alice', { battleId, role: 'p1', action, moveToken: battleId });
        assert.equal(response.statusCode, 200);
        const after = storedSession(battleId);
        const holder = action === 'clear' ? after.p2 : after.p1;
        assert.equal(holder.statuses.filter(status => status.name === name).length, 1);
        assert.equal(holder.statuses.find(status => status.name === name)?.source, 'ground:immune');
        assert.equal(after.groundEffects?.length, 1);
        assert.equal(after.ap.p1, 40);
        assert.equal(after.cooldowns.p1[action], 10);
        if (action === 'clear') assert.equal(holder.shield, 0);
        assert.ok(after.log.some(line => line.includes('Ground effects cannot be cleared or cleansed.')));
        assert.equal(after.log.some(line => line.startsWith('Immune Ground:')), false, 'Clear must not remove then re-grant the tile buff');
    });
}

test('a 40 AP buff tile under the caster buffs them at once and holds through the handoff', async () => {
    seed(session('buff-tile-self', {
        roundOpener: 'p1',
        p1: withExtraJutsu(fighter('alice', 0), buffTileJutsu),
        p2: fighter('bob', 30),
    }));
    const cast = await postMove('alice', {
        battleId: 'buff-tile-self', role: 'p1', action: 'jutsu', jutsuId: 'golden-ground', tile: 0, moveToken: 'buff-tile-self-cast',
    });
    assert.equal(cast.statusCode, 200);
    const afterCast = storedSession('buff-tile-self');
    assert.equal(afterCast.groundEffects?.[0]?.kind, 'occupant');
    assert.deepEqual(afterCast.groundEffects?.[0]?.tiles, [0]);
    assert.ok(afterCast.p1.statuses.some((status) => status.name === 'Decrease Damage Taken'), 'buffed on cast');
    assert.equal(afterCast.p2.statuses.some((status) => status.name === 'Decrease Damage Taken'), false);
    assert.ok(afterCast.log.some((line) => line === 'Golden Ground: alice takes 30% less damage while standing on this tile.'));

    const handoff = await postMove('alice', { battleId: 'buff-tile-self', role: 'p1', action: 'wait', moveToken: 'buff-tile-self-wait' });
    assert.equal(handoff.statusCode, 200);
    const afterHandoff = storedSession('buff-tile-self');
    assert.equal(afterHandoff.activePlayer, 'p2');
    assert.ok(afterHandoff.p1.statuses.some((status) => status.name === 'Decrease Damage Taken'), 'still on the tile during the enemy turn');
});

test('a 40 AP buff tile with Move dashes the caster onto the hex', async () => {
    seed(session('buff-tile-dash', {
        roundOpener: 'p1',
        p1: withExtraJutsu(fighter('alice', 0), { ...buffTileJutsu, id: 'golden-dash', tags: [{ name: 'Move', percent: 0 }, { name: 'Reflect', percent: 30 }] }),
        p2: fighter('bob', 30),
    }));
    const dash = await postMove('alice', {
        battleId: 'buff-tile-dash', role: 'p1', action: 'jutsu', jutsuId: 'golden-dash', tile: 2, moveToken: 'buff-tile-dash-cast',
    });
    assert.equal(dash.statusCode, 200);
    const after = storedSession('buff-tile-dash');
    assert.equal(after.p1.pos, 2);
    assert.deepEqual(after.groundEffects?.[0]?.tiles, [2]);
    assert.ok(after.p1.statuses.some((status) => status.name === 'Reflect'));
});

test('a buff tile on a 60 AP jutsu is refused', async () => {
    seed(session('buff-tile-heavy', {
        roundOpener: 'p1',
        p1: withExtraJutsu(fighter('alice', 0), { ...buffTileJutsu, id: 'heavy-ground', ap: 60, effectPower: 40 }),
        p2: fighter('bob', 30),
    }));
    await postMove('alice', {
        battleId: 'buff-tile-heavy', role: 'p1', action: 'jutsu', jutsuId: 'heavy-ground', tile: 1, moveToken: 'buff-tile-heavy-cast',
    });
    const after = storedSession('buff-tile-heavy');
    assert.equal(after.groundEffects?.length ?? 0, 0);
    assert.ok(after.log.some((line) => line.includes('can only make a buff tile as a 40 AP jutsu')));
});


test('a delayed move cannot spend AP on a later turn, even when the same fighter is active again', async () => {
    const battleId = 'delayed-round';
    seed(session(battleId, { stateRevision: 7, p1: fighter('briar', 0), p2: fighter('cairn', 1, { shield: 700 }) }));
    const first = { battleId, role: 'p1', action: 'wait', moveToken: 'original-wait', expectedRevision: 7 };
    assert.equal((await postMove('briar', first)).statusCode, 200);
    assert.equal(storedSession(battleId).activePlayer, 'p2');
    await postMove('cairn', {
        battleId, role: 'p2', action: 'wait', moveToken: 'opponent-wait', expectedRevision: 8,
    });
    const current = storedSession(battleId);
    assert.equal(current.activePlayer, 'p1');
    assert.equal(current.stateRevision, 9);

    // Retrieving a known result must take precedence over checking its original revision.
    const replay = await postMove('briar', first);
    assert.equal(replay.statusCode, 200);
    assert.equal((replay.body as PvpSession).rejected, undefined);
    assert.deepEqual(storedSession(battleId), current);

    const attempt = { battleId, role: 'p1', action: 'clear', moveToken: 'old-shield', expectedRevision: 7 };
    const late = await postMove('briar', attempt);
    assert.equal(late.statusCode, 200);
    assert.deepEqual(storedSession(battleId), current, 'stale inputs cannot modify AP, shield, cooldowns or turn history');
    const rejected = (late.body as PvpSession).rejected;
    assert.equal(rejected?.applied, false);
    assert.equal(rejected?.serverRound, current.round);
    assert.equal(rejected?.activePlayer, 'p1');
    assert.match(rejected?.reason ?? '', /battle advanced/i);

    const chosen = { ...attempt, moveToken: 'new-shield', expectedRevision: current.stateRevision };
    const fresh = await postMove('briar', chosen);
    assert.equal(fresh.statusCode, 200);
    assert.equal(storedSession(battleId).ap.p1, 40);
    assert.equal(storedSession(battleId).p2.shield, 0);
    assert.equal(storedSession(battleId).stateRevision, 10);
    await postMove('briar', chosen);
    assert.equal(storedSession(battleId).stateRevision, 10);
});

test('an unrevisioned duel can accept a first move but cannot reuse its old screen state', async () => {
    const battleId = 'first-move-revision';
    seed(session(battleId, { p1: fighter('briar', 0), p2: fighter('cairn', 1, { shield: 700 }) }));
    const first = { battleId, role: 'p1', action: 'clear', moveToken: 'first-shield', expectedRevision: 0 };
    const start = await postMove('briar', first);
    assert.equal(start.statusCode, 200);
    const after = storedSession(battleId);
    assert.equal(after.stateRevision, 1);
    assert.equal(after.ap.p1, 40);
    const late = await postMove('briar', { ...first, moveToken: 'old-wait', action: 'wait' });
    assert.equal((late.body as PvpSession).rejected?.applied, false);
    assert.deepEqual(storedSession(battleId), after);
    // Existing clients can still send a move without the optional precondition.
    await postMove('briar', { battleId, role: 'p1', action: 'wait', moveToken: 'legacy-wait' });
    assert.equal(storedSession(battleId).activePlayer, 'p2');
});
