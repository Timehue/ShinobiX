import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSectorPatrol, engageMerc, fetchSectorRoster, synthMercWanderer, mercTierName, mercEngageMessage, type RoamingMercView } from './merc-roam-client.js';

test('mercEngageMessage speaks to the attacker a sector band hunts (owner redesign 2026-10-08)', () => {
    assert.equal(mercEngageMessage({ context: 'sector', winner: 'merc' }), 'The mercenary overwhelmed you. The defenders gain ground in this sector.');
    assert.equal(mercEngageMessage({ context: 'sector', winner: 'player' }), 'You cut the mercenary down. Your siege gains a little ground.');
    assert.equal(mercEngageMessage({ context: 'village', winner: 'merc' }), 'The mercenary overwhelmed you. Your village pays for it.');
    assert.equal(mercEngageMessage({ context: 'village', winner: 'player' }), 'You cut the mercenary down.');
    assert.equal(mercEngageMessage({ winner: 'stall' }), 'You traded blows; the mercenary broke off.');
    assert.equal(mercEngageMessage({ error: 'That mercenary is no longer here.' }), 'That mercenary is no longer here.');
});

test('synthMercWanderer makes a hostile, attacking, wanderer-shaped NPC', () => {
    const merc: RoamingMercView = { id: 'merc-stormveilvillage-oni-0', village: 'Stormveil Village', tierId: 'oni', level: 95, context: 'sector' };
    const w = synthMercWanderer(merc);
    assert.equal(w.id, merc.id);        // the id (merc-…) is what engage + isMercAiId key off
    assert.equal(w.verb, 'attack');     // mercs hunt the player
    assert.equal(w.archetype, 'bandit');// renders with the existing bandit visuals
    assert.equal(w.level, 95);
    assert.equal(w.name, 'Oni Mercenary');
    assert.ok(w.homeTile >= 0 && w.homeTile < 144);
    assert.ok(w.waypoints.includes(w.homeTile));
});

test('synthMercWanderer is deterministic (no teleport between roster polls)', () => {
    const merc: RoamingMercView = { id: 'merc-ashenleaf-ronin-2', village: 'Ashenleaf Village', tierId: 'ronin', level: 75, context: 'village' };
    const a = synthMercWanderer(merc);
    const b = synthMercWanderer(merc);
    assert.equal(a.homeTile, b.homeTile);
    assert.deepEqual(a.waypoints, b.waypoints);
    assert.equal(a.greeting, b.greeting);
});

test('mercTierName maps tiers and falls back to "Mercenary"', () => {
    assert.equal(mercTierName('warlord'), 'Mercenary Warlord');
    assert.equal(mercTierName('ronin'), 'Rōnin Blade');
    assert.equal(mercTierName('unknown'), 'Mercenary');
});

test('only server-confirmed clashes resolve and stale or rejected replies never announce a draw', async t => {
    const request = globalThis.fetch;
    t.after(() => { globalThis.fetch = request; });
    const fight = () => engageMerc("Ibis", "Moonshadow Village", 23, "merc-frostfangvillage-merc-ronin-0");
    for (const winner of ["player", "merc", "stall"]) {
        const receipt = { ok: true, context: "sector", winner, mercsRemaining: 1 };
        globalThis.fetch = async () => Response.json(receipt);
        assert.deepEqual(await fight(), receipt);
    }
    for (const body of [null, {}, { ok: false }, { error: {} }, { ok: true, winner: "player" },
        { ok: true, context: "sector", winner: "unknown" }, { context: "sector", winner: "merc" }]) {
        globalThis.fetch = async () => Response.json(body);
        const result = await fight();
        assert.ok(result?.error);
        assert.equal(result.ok, undefined);
        assert.doesNotMatch(mercEngageMessage(result), /traded blows|cut the mercenary down|overwhelmed/);
    }
    globalThis.fetch = async () => Response.json({ ok: true, winner: "player", context: "sector" }, { status: 503 });
    assert.ok((await fight()).error);
    globalThis.fetch = async () => Response.json({ error: "The band has left." }, { status: 409 });
    assert.equal(mercEngageMessage(await fight()), "The band has left.");
    globalThis.fetch = async () => { throw new Error("offline"); };
    assert.ok((await fight()).error);
    assert.doesNotMatch(mercEngageMessage({}), /traded blows/);
});

test('a damaged roster cannot create an invalid fighter or route a contest from another sector', async t => {
    const request = globalThis.fetch;
    t.after(() => { globalThis.fetch = request; });
    const get = () => fetchSectorRoster("Ibis", "Moonshadow Village", 23);
    const merc = { id: "merc-frostfangvillage-merc-ronin-0", tierId: "merc-ronin", level: 35, context: "sector", village: "Frostfang Village" };
    const contest = { id: "campaign", sector: 23, winCondition: "pet", endsAt: 50_000, garrisonReady: true,
        attackerVillage: "Moonshadow Village", defenderVillage: "Frostfang Village" };
    globalThis.fetch = async () => Response.json({ ok: true, mercs: [null, {}, merc, { ...merc, level: -1 },
        { ...merc, tierId: {} }, { ...merc, id: "bandit" }, { ...merc, context: "market" }], contest });
    assert.deepEqual(await get(), { mercs: [merc], contest });
    for (const invalid of [{ sector: 24 }, { id: "" }, { winCondition: "raid" }, { endsAt: null }, { garrisonReady: "false" }]) {
        globalThis.fetch = async () => Response.json({ ok: true, mercs: [], contest: { ...contest, ...invalid } });
        assert.equal((await get()).contest, null);
    }
    globalThis.fetch = async () => Response.json({ ok: false, mercs: [merc], contest });
    assert.deepEqual(await get(), { mercs: [], contest: null });
    globalThis.fetch = async () => { throw new Error("offline"); };
    assert.deepEqual(await get(), { mercs: [], contest: null });
});

test('attacking retires the old poll, refreshes exactly once and ignores a second click or a closed map', async t => {
    const request = globalThis.fetch;
    t.after(() => { globalThis.fetch = request; });
    const calls: string[] = [];
    const answers: ((r: Response) => void)[] = [];
    globalThis.fetch = async (_, init) => {
        calls.push(JSON.parse(String(init?.body)).action);
        return new Promise<Response>(resolve => { answers.push(resolve); });
    };
    const merc = { id: "merc-frostfangvillage-merc-ronin-0", tierId: "merc-ronin", level: 35, context: "sector", village: "Frostfang Village" };
    const shown: number[] = [];
    const visit = createSectorPatrol("Ibis", "Moonshadow Village", 23, roster => shown.push(roster.mercs.length));
    assert.equal(visit.pendingId, null);
    const beforeFight = visit.refresh();
    const fight = visit.engage(merc.id);
    assert.ok(fight);
    assert.equal(visit.pendingId, merc.id);
    assert.equal(visit.engage(merc.id), undefined);
    assert.equal(visit.engage("other-patrol"), undefined);
    assert.equal(visit.pendingId, merc.id);
    await visit.refresh();
    assert.deepEqual(calls, ["roster", "engage"]);
    answers[1](Response.json({ ok: true, winner: "player", context: "sector" }));
    assert.equal((await fight).ok, true);
    assert.equal(visit.pendingId, null);
    assert.deepEqual(calls, ["roster", "engage", "roster"]);
    answers[2](Response.json({ ok: true, mercs: [] }));
    await new Promise(resolve => setImmediate(resolve));
    answers[0](Response.json({ ok: true, mercs: [merc] }));
    await beforeFight;
    assert.deepEqual(shown, [0]);
    const last = visit.refresh();
    visit.close();
    answers[3](Response.json({ ok: true, mercs: [merc] }));
    await last;
    assert.equal(visit.engage(merc.id), undefined);
    assert.deepEqual(shown, [0]);
});
