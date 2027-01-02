import { strict as assert } from "node:assert";
import test, { beforeEach, afterEach } from "node:test";

// lib/world-state reaches for localStorage at call time (sector territory lives
// there). Give it an in-memory one before importing anything that pulls it in.
const store = new Map<string, string>();
(globalThis as Record<string, unknown>).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, String(v)); },
    removeItem: (k: string) => { store.delete(k); },
    clear: () => store.clear(),
    key: (i: number) => [...store.keys()][i] ?? null,
    get length() { return store.size; },
};

const { settleAiFight, shouldSettleOnClose } = await import("./ai-fight-settle");
const { requestAiFight } = await import("./ai-fight-request");

type Call = { url: string; body: Record<string, unknown> };
let calls: Call[] = [];
let respond: () => { ok: boolean; payload: unknown };
const realFetch = globalThis.fetch;

function win(extra: Record<string, unknown> = {}) {
    return { ok: true, payload: { ok: true, _saveVersion: 15, statPoints: 0, outcome: "win", xp: 0, ryo: 75, capped: false, character: { name: "Rill", ryo: 75 }, ...extra } };
}

beforeEach(() => {
    calls = [];
    store.clear();
    respond = win;
    (globalThis as Record<string, unknown>).fetch = async (url: string, init?: { body?: string }) => {
        calls.push({ url: String(url), body: JSON.parse(init?.body ?? "{}") });
        const { ok, payload } = respond();
        return { ok, json: async () => payload } as unknown as Response;
    };
});

afterEach(() => { (globalThis as Record<string, unknown>).fetch = realFetch; });

function hookSpy() {
    const fired: string[] = [];
    return {
        fired,
        hooks: {
            onMissionRaidComplete: (sector: number, missionIds: readonly string[]) => fired.push(`raid:${sector}:${missionIds.join(",")}`),
        },
    };
}

test("the settle asks for an outcome — it never asserts one", async () => {
    await settleAiFight({ playerName: "Rill", token: "tok", opponentId: "ai-thug", battleKind: "raidAi", sector: 4 });
    assert.equal(calls.length, 1);
    assert.match(calls[0].url, /report-ai-fight$/);
    assert.deepEqual(Object.keys(calls[0].body).sort(), ["aiFightToken", "playerName"],
        "the body must carry ONLY the token — no amount, no outcome, nothing to inflate");
});

test("a practice bout still settles, so the server closes it even though a spar costs nothing", async () => {
    // The server decides practice pays nothing and, as a spar, costs no HP and
    // no hospital stay. The client must still NOT skip the call: the report is
    // what consumes the token, charges any consumable the bout burned, and
    // closes the sealed session.
    const spy = hookSpy();
    respond = () => win({ ryo: 0 });
    const result = await settleAiFight({
        playerName: "Rill", token: "tok", opponentId: "ai-dummy", battleKind: "practice", hooks: spy.hooks,
    });
    assert.equal(calls.length, 1, "practice must still reach the server");
    assert.equal(result.ryo, 0);
    assert.deepEqual(spy.fired, [], "practice fires no world side effects");
});

test("a raid win fires only raid side effects; hunts require a sealed World context", async () => {
    const spy = hookSpy();
    respond = () => win({ fetchMissionsCredited: ["fetch-raid-1"] });
    const result = await settleAiFight({
        playerName: "Rill", token: "tok", opponentId: "ai-hunt-beast", battleKind: "raidAi", sector: 41, hooks: spy.hooks,
    });
    assert.equal(result.settled, true);
    assert.equal(result.outcome, "win");
    assert.equal(result.ryo, 75, "the announced reward is the server's number, not a prediction");
    assert.deepEqual(result.fetchMissionsCredited, ["fetch-raid-1"]);
    assert.deepEqual(spy.fired, ["raid:41:fetch-raid-1"]);
});

test("raid mission presentation mirrors only exact server-credited ids", async () => {
    const spy = hookSpy();
    respond = () => win({ fetchMissionsCredited: ["fetch-b", "", "fetch-b", 7] });
    const result = await settleAiFight({
        playerName: "Rill", token: "tok", opponentId: "ai-guard", battleKind: "raidAi", sector: 8, hooks: spy.hooks,
    });
    assert.deepEqual(result.fetchMissionsCredited, ["fetch-b"]);
    assert.deepEqual(spy.fired, ["raid:8:fetch-b"]);

    respond = () => win({ fetchMissionsCredited: [] });
    const apex = hookSpy();
    await settleAiFight({
        playerName: "Rill", token: "tok-2", opponentId: "apex-ai-wolf", battleKind: "raidAi", hooks: apex.hooks,
    });
    assert.deepEqual(apex.fired, [], "Apex has no sector or field-mission credit");
});

test("an upgrade gear piece the server granted reaches the result, on a win only", async () => {
    const args = { playerName: "Rill", token: "tok", opponentId: "ai-guard", battleKind: "explore" as const };
    respond = () => win({ gearDrop: { itemId: "cloth-hood-s1" } });
    assert.equal((await settleAiFight(args)).gearDropItemId, "cloth-hood-s1");
    respond = () => win();
    assert.equal("gearDropItemId" in (await settleAiFight(args)), false);
    respond = () => win({ outcome: "loss", gearDrop: { itemId: "cloth-hood-s1" } });
    assert.equal("gearDropItemId" in (await settleAiFight(args)), false, "a loss never announces a piece");
    respond = () => win({ gearDrop: { itemId: 12 } });
    assert.equal("gearDropItemId" in (await settleAiFight(args)), false, "a malformed id is ignored");
});

test("an explore ambush never re-credits field progress from combat", async () => {
    const spy = hookSpy();
    await settleAiFight({
        playerName: "Rill", token: "tok", opponentId: "ai-bandit", battleKind: "explore", sector: 7, hooks: spy.hooks,
    });
    assert.deepEqual(spy.fired, [], "the exact /world/explore receipt owns field progress");
});

test("a sealed World win skips generic raid, territory and hunt-board callbacks", async () => {
    const spy = hookSpy();
    respond = () => win({
        worldContext: {
            kind: "hunt-target",
            sourceId: "hunt-wolf",
            missionId: "hunt-wolf",
            sector: 41,
            stage: 0,
            displayName: "Dire Wolf",
            finalStage: true,
        },
    });
    const result = await settleAiFight({
        playerName: "Rill", token: "tok", opponentId: "hunt-wolf", battleKind: "world", sector: 41, hooks: spy.hooks,
    });
    assert.equal(result.worldContext?.kind, "hunt-target");
    assert.deepEqual(spy.fired, [], "the sealed World settlement owns its context-specific progression");
});

test("settlement preserves the server character without locally inventing mission progress", async () => {
    respond = () => win({ character: { name: "Rill", totalMissionsCompleted: 3 } });
    const result = await settleAiFight({
        playerName: "Rill", token: "tok", opponentId: "ai-thug", battleKind: "mission",
    });
    assert.equal(result.character?.totalMissionsCompleted, 3, "the authoritative snapshot must not be mutated after settlement");
});

test("AI raids project exact nested mission, profession, and territory results", async () => {
    const spy = hookSpy();
    respond = () => win({
        raidProgression: {
            fetchMissionsCredited: ["fetch-a", "fetch-a", ""],
            missionsCompleted: [{ id: "vg-1", name: "Hold the Line", xpReward: 30 }],
            xpAwarded: 30,
            bonusRyo: 50,
            bonusSeals: 2,
            territoryDamage: 250,
            sector: 61,
            replayed: false,
        },
    });
    const result = await settleAiFight({
        playerName: "Rill", token: "tok-raid", opponentId: "server-guard", battleKind: "raidAi", sector: 61, hooks: spy.hooks,
    });
    assert.deepEqual(result.fetchMissionsCredited, ["fetch-a"]);
    assert.deepEqual(spy.fired, ["raid:61:fetch-a"]);
    assert.equal(result.raidProgression?.territoryDamage, 250);
    assert.equal(result.raidProgression?.sector, 61);
    assert.deepEqual(result.raidProgression?.missionsCompleted, [{ id: "vg-1", name: "Hold the Line", xpReward: 30 }]);
});

test("a LOSS burns no progress but still returns the hospitalized character", async () => {
    const spy = hookSpy();
    respond = () => ({ ok: true, payload: { ok: true, _saveVersion: 15, statPoints: 0, outcome: "loss", xp: 0, ryo: 0, character: { name: "Rill", hp: 0, hospitalized: true } } });
    const result = await settleAiFight({
        playerName: "Rill", token: "tok", opponentId: "ai-hunt-beast", battleKind: "raidAi", sector: 41, hooks: spy.hooks,
    });
    assert.equal(result.outcome, "loss");
    assert.equal(result.character?.hospitalized, true, "the defeat must reach the character or losing costs nothing");
    assert.deepEqual(spy.fired, [], "a defeat must not consume the accepted hunt or raid");
    assert.equal(result.character?.totalMissionsCompleted, undefined);
});

test("a FORFEIT is reported as such and grants nothing", async () => {
    const spy = hookSpy();
    respond = () => ({ ok: true, payload: { ok: true, _saveVersion: 15, statPoints: 0, outcome: "forfeit", xp: 0, ryo: 0, character: { name: "Rill", hp: 0, hospitalized: true } } });
    const result = await settleAiFight({
        playerName: "Rill", token: "tok", opponentId: "ai-thug", battleKind: "raidAi", sector: 2, hooks: spy.hooks,
    });
    assert.equal(result.outcome, "forfeit");
    assert.equal(result.ryo, 0);
    assert.deepEqual(spy.fired, []);
});

test("an unverifiable settle THROWS so the arena shell's retry engages", async () => {
    // The shell wraps settleFn in a 4x backoff retry and only then offers a
    // manual Retry button. Resolving quietly made all of that dead code: one
    // dropped request on a WIN showed "no reward was granted" while the token sat
    // unspent, with nothing the player could do about it.
    respond = () => ({ ok: false, payload: { error: 'The sealed fight could not be verified.' } });
    const spy = hookSpy();
    await assert.rejects(
        settleAiFight({ playerName: "Rill", token: "tok", opponentId: "ai-hunt-beast", battleKind: "raidAi", sector: 41, hooks: spy.hooks }),
        /could not be settled/,
    );
    assert.deepEqual(spy.fired, [], "a settle that never landed must burn no hunt or raid progress");
});

test("a network failure throws too — retrying is safe because the token is single-use", async () => {
    (globalThis as Record<string, unknown>).fetch = async () => { throw new Error("offline"); };
    await assert.rejects(
        settleAiFight({ playerName: "Rill", token: "tok", opponentId: "ai-thug", battleKind: "raidAi", sector: 3 }),
        /could not be settled/,
    );
});

test("leaving an unresolved fight forfeits it — closing is not an escape hatch", () => {
    // The free-retry hole. A player about to lose must not be able to close the
    // screen and take no damage; the server scores an abandoned run a forfeit,
    // but only if the client actually settles it on the way out.
    assert.equal(shouldSettleOnClose(true, false), true, "an unsettled fight must settle on close");
    assert.equal(shouldSettleOnClose(true, true), false, "an already-settled fight must not settle twice");
    assert.equal(shouldSettleOnClose(false, false), false, "no fight, nothing to settle");
});

test("the bus accepts exactly the battle kinds the token record recognises", () => {
    // A kind createAiFightTokenRecord does not recognise silently degrades to
    // 'practice' server-side, which pays nothing — so a typo here would quietly
    // zero out a reward instead of failing.
    for (const battleKind of ["practice", "mission", "raidAi", "defense", "explore", "endless", "world"] as const) {
        assert.equal(requestAiFight({ opponentId: "x", opponentLevel: 1, battleKind }), false);
    }
});


test('an invalid result cannot mark the battle settled or advance the raid UI', async () => {
    const spy = hookSpy();
    for (const invalid of [
        { ok: 'yes' }, { error: 'Wait' }, { outcome: undefined }, { outcome: 'cancelled' },
        { character: { name: 'Brook' } }, { _saveVersion: undefined }, { _saveVersion: -1 },
        { ryo: -1 }, { statPoints: '4' }, { replayed: 'true' },
    ]) {
        respond = () => win({ fetchMissionsCredited: ['must-not-count'], ...invalid });
        await assert.rejects(settleAiFight({
            playerName: 'Rill', token: 'tok', opponentId: 'ai-thug', battleKind: 'raidAi', sector: 3, hooks: spy.hooks,
        }), /could not be settled/);
    }
    assert.deepEqual(spy.fired, []);
});

test('a replay restores the save and refreshes the trail without counting a second victory', async t => {
    const flags = ['navigator', 'window'].map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const);
    t.after(() => {
        for (const [key, original] of flags) {
            if (original) Object.defineProperty(globalThis, key, original);
            else Reflect.deleteProperty(globalThis, key);
        }
    });
    const events: unknown[] = [];
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { userAgent: 'ShinobiJourneyApp/1' } });
    Object.defineProperty(globalThis, 'window', { configurable: true, value: { flutter_inappwebview: {
        callHandler: async (_channel: string, event: unknown) => { events.push(event); },
    } } });
    const spy = hookSpy();
    for (const replayed of [false, true]) {
        respond = () => win({ replayed, fetchMissionsCredited: ['field-1'] });
        const result = await settleAiFight({
            playerName: 'Rill', token: 'tok', opponentId: 'ai-thug', battleKind: 'raidAi', sector: 3, hooks: spy.hooks,
        });
        assert.equal(result.replayed, replayed);
        assert.equal(result.character?.ryo, 75);
        assert.equal(result._saveVersion, 15);
    }
    assert.deepEqual(events, [{ action: 'recordEvent', key: 'ai_victory', properties: { result: 'win' } }]);
    assert.deepEqual(spy.fired, ['raid:3:field-1', 'raid:3:field-1'], 'both receipts still refresh the trail');
});
