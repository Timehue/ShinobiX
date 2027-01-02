import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import type { Character, HollowGateShrineRun } from '../types/character';
import { finishHollowGateCardAmbushFlow, openHollowGateCardAmbush } from './hollow-gate-card-return';

const originalFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = originalFetch; });
const character = { name: 'diver', hp: 100, maxHp: 10000 } as Character;
const binding = { token: 'live-run', nodeId: 'floor:1:ambush:threat-v20', matchId: 'match' };
const board = [{ kind: 'empty' }] as HollowGateShrineRun['tiles'];

function harness() {
    const state = { run: { runToken: binding.token, floor: 1, tiles: board, threat: 100 } as HollowGateShrineRun,
        screen: 'hollowGateTiles', closed: 0, cleared: 0, commits: 0, current: true, logs: [] as string[] };
    return { state, params: { character, binding, isCurrent: () => state.current,
        commitCharacter: () => { state.commits++; return false; },
        setRun: (update: unknown) => { state.run = typeof update === 'function' ? update(state.run) : update; },
        closeMatch: () => { state.closed++; }, clearRun: () => { state.cleared++; state.run = null!; },
        pushLog: (line: string) => state.logs.push(line), setScreen: (screen: string) => { state.screen = screen; },
    } };
}

for (const won of [true, false]) test(`a sealed card ${won ? 'win' : 'loss'} returns to its board even when the save version is already adopted`, async () => {
    const h = harness();
    globalThis.fetch = (async () => ({ ok: true, json: async () => ({ ok: true, won,
        character: { ...character, hp: won ? 100 : 1, hollowGateRun: { runToken: binding.token, floor: 1, threat: 0 } },
        _saveVersion: 4, reward: { ryo: 12, auraDust: 1 },
    }) })) as typeof fetch;
    await finishHollowGateCardAmbushFlow(h.params);
    assert.equal(h.state.run.tiles, board);
    assert.equal(h.state.run.threat, 0);
    assert.equal(h.state.screen, 'hollowGateShrine');
    assert.equal(h.state.closed, 1);
    assert.equal(h.state.cleared, 0);
});

test('a failed Continue leaves the binding intact; an acknowledged replay returns without another local HP effect', async () => {
    const h = harness();
    globalThis.fetch = (async () => { throw new Error('lost response'); }) as typeof fetch;
    await assert.rejects(finishHollowGateCardAmbushFlow(h.params), /unreachable/);
    assert.equal(h.state.closed, 0);
    assert.equal(h.state.screen, 'hollowGateTiles');
    globalThis.fetch = (async () => ({ ok: true, json: async () => ({ ok: true, won: false, alreadyReported: true,
        character: { ...character, hp: 1, hollowGateRun: { runToken: binding.token } }, _saveVersion: 4,
    }) })) as typeof fetch;
    await finishHollowGateCardAmbushFlow(h.params);
    assert.equal(h.state.closed, 1);
    assert.match(h.state.logs[0], /already sealed/);
    assert.equal(character.hp, 100, 'the client never computes or applies recoil');
});

test('an authoritative ended/zero-HP card result closes the stale board and routes to hospital', async () => {
    const h = harness();
    globalThis.fetch = (async () => ({ ok: true, json: async () => ({ ok: true, won: false, ended: true,
        character: { ...character, hp: 0, hospitalized: true, hollowGateRun: null }, _saveVersion: 4,
    }) })) as typeof fetch;
    await finishHollowGateCardAmbushFlow(h.params);
    assert.equal(h.state.run, null);
    assert.equal(h.state.cleared, 1);
    assert.equal(h.state.screen, 'hospital');
    assert.equal(h.state.logs.length, 0);
});

test('an old card reply cannot affect a different account/run after an await', async () => {
    const h = harness();
    let answer!: (value: unknown) => void;
    globalThis.fetch = (() => new Promise(resolve => { answer = resolve; })) as typeof fetch;
    const pending = finishHollowGateCardAmbushFlow(h.params);
    h.state.current = false;
    answer({ ok: true, json: async () => ({ ok: true, won: true, character: { ...character, hollowGateRun: null } }) });
    await pending;
    assert.equal(h.state.commits, 0);
    assert.equal(h.state.closed, 0);
    assert.equal(h.state.cleared, 0);
    assert.equal(h.state.screen, 'hollowGateTiles');
});

test('a mismatched server run cannot be committed or close the current card binding', async () => {
    const h = harness();
    globalThis.fetch = (async () => ({ ok: true, json: async () => ({ ok: true, won: true,
        character: { ...character, hollowGateRun: { runToken: 'another-run' } }, _saveVersion: 4,
    }) })) as typeof fetch;
    await assert.rejects(finishHollowGateCardAmbushFlow(h.params), /saved rift changed/);
    assert.equal(h.state.commits, 0);
    assert.equal(h.state.closed, 0);
});

function cardStart() {
    const state = harness().state;
    const events: (import('./hollow-gate-tile').HollowGateEventModal)[] = [];
    const opened: string[] = [];
    const busy: boolean[] = [];
    const params: Parameters<typeof openHollowGateCardAmbush>[0] = {
        playerName: character.name, token: binding.token, nodeId: binding.nodeId,
        slot: { current: null }, isCurrent: () => state.current,
        setEvent: event => events.push(typeof event === 'function' ? event(events.at(-1) ?? null) : event),
        setBusy: value => busy.push(value),
        open: record => opened.push(record.matchId), pushLog: line => state.logs.push(line),
        recovered: (_next, version, ended) => { state.commits++; state.screen = ended ? 'hospital' : 'hollowGateShrine'; assert.equal(version, 4); },
    };
    return { state, params, events, opened, busy, begin: () => openHollowGateCardAmbush(params) };
}

test('one Retry Showdown opens the original match with no duplicate forfeit or second start', async () => {
    const f = cardStart();
    let count = 0;
    globalThis.fetch = async () => ++count === 1 ? Response.json({ ok: false, error: 'Busy' }, { status: 503 })
        : Response.json({ ok: true, resumed: true, matchId: 'sealed-card' });
    await f.begin();
    const notice = f.events[0]!;
    assert.deepEqual(notice.choices.map(c => c.label), ['Retry Showdown']);
    notice.choices[0].onSelect();
    notice.choices[0].onSelect();
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(f.opened, ['sealed-card']);
    assert.equal(count, 2);
    assert.deepEqual(f.busy, [true, false, true, false]);
    assert.equal(f.events.at(-1), null);
});

test('a stale card opening cannot steal the next room or clear its controls', async () => {
    const f = cardStart();
    let release!: (response: Response) => void;
    let count = 0;
    globalThis.fetch = () => { count++; return new Promise<Response>(resolve => { release = resolve; }); };
    const first = f.begin();
    await f.begin();
    f.state.current = false;
    const replacement = f.params.slot.current = new AbortController();
    release(Response.json({ ok: true, matchId: 'past-match' }));
    await first;
    assert.deepEqual(f.events, []);
    assert.deepEqual(f.opened, []);
    assert.deepEqual(f.busy, [true]);
    assert.equal(f.params.slot.current, replacement);
    assert.equal(count, 1);
});

test('a recovered card result returns a living diver to the shrine or a fallen one to the hospital', async () => {
    for (const hp of [0, 20]) {
        const f = cardStart();
        const saved = { ...character, hp, hollowGateRun: null, lastHollowGateStart: hp ? { token: binding.token } : null };
        globalThis.fetch = async () => Response.json({ ok: true, resolved: true, character: saved, _saveVersion: 4 });
        await f.begin();
        assert.equal(f.state.commits, 1);
        assert.equal(f.state.screen, hp ? 'hollowGateShrine' : 'hospital');
        assert.deepEqual(f.opened, []);
        assert.deepEqual(f.events, []);
    }
});
