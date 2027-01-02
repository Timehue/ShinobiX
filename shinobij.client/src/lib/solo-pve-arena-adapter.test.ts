import { strict as assert } from "node:assert";
import test from "node:test";
import { fetchSoloPveState, type SoloPveSession } from "./solo-pve-api";
import { setActivePlayer } from "../authFetch";
import { soloPveArenaTransport, soloPveSessionForArena } from "./solo-pve-arena-adapter";

function session(): SoloPveSession {
    const fighter = (name: string, pos: number) => ({
        name, hp: 100, maxHp: 100, chakra: 80, maxChakra: 80,
        stamina: 70, maxStamina: 70, shield: 0, statuses: [],
        character: { name, jutsu: [], pvpItems: [] }, pos,
    });
    return {
        runtime: "solo-pve", schemaVersion: 1, sessionId: "solo-1", ownerSlug: "Player",
        encounter: { kind: "generic-ai", id: "bandit" },
        player: fighter("Player", 62), enemy: fighter("Bandit", 33),
        round: 2, activeSide: "player", ap: { player: 70, enemy: 100 }, actionsThisTurn: 1,
        cooldowns: { player: { j1: 2 }, enemy: {} }, groundEffects: [],
        itemCharges: { kunai: 2 }, itemsUsed: {},
        environment: { biome: "forest", blockedTiles: [5] },
        status: "active", winner: null, outcome: null, settlementState: "pending",
        log: ["Battle started."], events: [], eventSeq: 0, version: 7,
        createdAt: 1, lastActionAt: 1, expiresAt: 99_999, recentMoveTokens: [],
    };
}

test("solo session maps into the runtime-neutral normal Arena view", () => {
    const view = soloPveSessionForArena(session());
    assert.equal(view.sessionId, "solo-1");
    assert.equal(view.runtimeVersion, 7);
    assert.equal(view.activeAp, 70);
    assert.equal(view.actors.find((actor) => actor.id === "player")?.itemCharges?.kunai, 2);
    assert.deepEqual(view.map, { width: 12, height: 10, biome: "forest", blockedTiles: [5] });
    assert.equal(view.companionUsed, false);
});

test("a sealed Coast location is displayed independently from the combat terrain and weather", () => {
    const source = session();
    source.encounter = { kind: "world-ai", id: "quest-line", metadata: { sector: 107, locationLabel: "Unmoored Garrison" } };
    source.environment = { biome: "central", blockedTiles: [5], weatherPositiveElement: "wind", weatherNegativeElement: "earth" };
    const view = soloPveSessionForArena(source);
    assert.equal(view.locationLabel, "Unmoored Garrison");
    assert.deepEqual(view.map, { width: 12, height: 10, biome: "central", blockedTiles: [5] });
    assert.equal(view.weather?.positiveElement, "wind");
    assert.equal(view.weather?.negativeElement, "earth");
    assert.equal(soloPveSessionForArena(session()).locationLabel, undefined);
});

test("the Arena view carries the server's VFX plates through, tagged by event seq", () => {
    const source = session();
    source.eventSeq = 12;
    source.events = [
        {
            kind: "action", seq: 11, round: 2, actor: "player", target: "enemy", action: "jutsu",
            before: {} as never, after: {} as never, log: [],
            vfx: [{ key: "fireball", target: "enemy", anchor: "target", tiles: [33, 34] }],
            status: "active", winner: null, outcome: null,
        },
        {
            kind: "action", seq: 12, round: 2, actor: "enemy", target: "player", action: "basicAttack",
            before: {} as never, after: {} as never, log: [],
            vfx: [{ key: "impact", target: "player", anchor: "target" }],
            status: "active", winner: null, outcome: null,
        },
    ] as never;

    const view = soloPveSessionForArena(source);
    assert.equal(view.vfxSeq, 12, "the view must expose the server's newest event seq");
    assert.deepEqual(view.vfx, [
        { seq: 11, key: "fireball", target: "enemy", anchor: "target", tiles: [33, 34] },
        { seq: 12, key: "impact", target: "player", anchor: "target" },
    ]);
    // A plate's target must be an ACTOR ID in the projected view, or the screen
    // cannot anchor it to a fighter's tile.
    const actorIds = new Set(view.actors.map((actor) => actor.id));
    for (const plate of view.vfx ?? []) assert.ok(actorIds.has(plate.target), `${plate.target} is not an actor id`);
});

test("a fight with no VFX yet still projects an empty stream rather than undefined", () => {
    const view = soloPveSessionForArena(session());
    assert.deepEqual(view.vfx, []);
    assert.equal(view.vfxSeq, 0);
});

test("the Arena view preserves every authoritative enemy movement step", () => {
    const source = session();
    source.eventSeq = 14;
    source.enemy.pos = 43;
    source.events = [
        {
            kind: "action", seq: 12, round: 2, actor: "player", target: "enemy", action: "basicAttack",
            before: { player: { pos: 62 }, enemy: { pos: 33 } } as never,
            after: { player: { pos: 62 }, enemy: { pos: 33 } } as never,
            log: [], vfx: [], status: "active", winner: null, outcome: null,
        },
        {
            kind: "action", seq: 13, round: 2, actor: "enemy", target: "tile", action: "move", tile: 44,
            before: { player: { pos: 62 }, enemy: { pos: 33 } } as never,
            after: { player: { pos: 62 }, enemy: { pos: 44 } } as never,
            log: [], vfx: [], status: "active", winner: null, outcome: null,
        },
        {
            kind: "action", seq: 14, round: 2, actor: "enemy", target: "tile", action: "move", tile: 43,
            before: { player: { pos: 62 }, enemy: { pos: 44 } } as never,
            after: { player: { pos: 62 }, enemy: { pos: 43 } } as never,
            log: [], vfx: [], status: "active", winner: null, outcome: null,
        },
    ];

    const view = soloPveSessionForArena(source);
    assert.equal(view.movementSeq, 14);
    assert.deepEqual(view.movements, [
        { seq: 13, actorId: "enemy", from: 33, to: 44 },
        { seq: 14, actorId: "enemy", from: 44, to: 43 },
    ]);
});

test("the Arena view projects each resolved event into a presentation beat with its own hit numbers", () => {
    const source = session();
    source.eventSeq = 21;
    source.enemy.hp = 0;
    source.events = [
        {
            kind: "action", seq: 20, round: 3, actor: "player", target: "enemy", action: "jutsu", actionId: "j1",
            before: { player: { hp: 80, maxHp: 100, shield: 0, pos: 62, statuses: [] }, enemy: { hp: 40, maxHp: 100, shield: 10, pos: 33, statuses: [] } } as never,
            after: { player: { hp: 80, maxHp: 100, shield: 0, pos: 62, statuses: [] }, enemy: { hp: 22, maxHp: 100, shield: 0, pos: 33, statuses: [{ name: "Burn", rounds: 2, kind: "negative" }] } } as never,
            log: [], vfx: [{ key: "fire", target: "enemy", anchor: "target" }], status: "active", winner: null, outcome: null,
        },
        {
            kind: "action", seq: 21, round: 3, actor: "enemy", target: "player", action: "basicAttack",
            before: { player: { hp: 80, maxHp: 100, shield: 0, pos: 62, statuses: [] }, enemy: { hp: 22, maxHp: 100, shield: 0, pos: 33, statuses: [] } } as never,
            after: { player: { hp: 66, maxHp: 100, shield: 0, pos: 62, statuses: [] }, enemy: { hp: 0, maxHp: 100, shield: 0, pos: 33, statuses: [] } } as never,
            log: [], vfx: [], status: "done", winner: "player", outcome: "win",
        },
    ];

    const view = soloPveSessionForArena(source);
    assert.equal(view.beatSeq, 21);
    assert.equal(view.beats?.length, 2);
    const [cast, reply] = view.beats!;
    assert.equal(cast.actorId, "player");
    assert.equal(cast.targetId, "enemy");
    assert.equal(cast.movement, false);
    assert.deepEqual(cast.positions, { player: 62, enemy: 33 });
    assert.deepEqual(cast.maxHp, { player: 100, enemy: 100 });
    // The enemy lost 18 HP and picked up Burn — separate reads, none derived
    // from the client. The guard that broke under the same blow is implied by
    // the HP number rather than shown twice.
    assert.deepEqual(cast.hits, [
        { target: "enemy", amount: 18, kind: "damage" },
        { target: "enemy", amount: 0, kind: "status", label: "Burn" },
    ]);
    assert.deepEqual(cast.downed, []);
    assert.deepEqual(reply.hits, [{ target: "player", amount: 14, kind: "damage" }, { target: "enemy", amount: 22, kind: "damage" }]);
    // A fighter whose HP crossed to zero in an event is reported as downed.
    assert.deepEqual(reply.downed, ["enemy"]);
    // Every hit target must be an actor id the screen can anchor.
    const actorIds = new Set(view.actors.map((actor) => actor.id));
    for (const beat of view.beats!) {
        for (const hit of beat.hits) assert.ok(actorIds.has(hit.target), `${hit.target} is not an actor id`);
    }
});

test("the killing blow reads the engine's true damage, not the clamped HP remainder", () => {
    const source = session();
    source.eventSeq = 9;
    source.enemy.hp = 0;
    source.fx = [{ target: "enemy", amount: 1075, kind: "damage" }, { target: "player", amount: 258, kind: "heal" }];
    source.fxSeq = 4;
    source.events = [{
        kind: "action", seq: 9, round: 2, actor: "player", target: "enemy", action: "jutsu",
        before: { player: { hp: 90, maxHp: 100, pos: 62, statuses: [] }, enemy: { hp: 435, maxHp: 435, pos: 43, statuses: [] } } as never,
        after: { player: { hp: 100, maxHp: 100, pos: 62, statuses: [] }, enemy: { hp: 0, maxHp: 435, pos: 43, statuses: [] } } as never,
        log: [], vfx: [], status: "done", winner: "player", outcome: "win",
    }];
    const [beat] = soloPveSessionForArena(source).beats!;
    assert.deepEqual(beat.hits, [
        { target: "player", amount: 10, kind: "heal", label: "+10" },
        { target: "enemy", amount: 1075, kind: "damage" },
    ]);
    // An older action's feed must not leak onto a later, non-lethal event.
    source.eventSeq = 10;
    source.events.push({
        kind: "action", seq: 10, round: 3, actor: "enemy", target: "tile", action: "move", tile: 44,
        before: { player: { hp: 100, pos: 62, statuses: [] }, enemy: { hp: 30, pos: 43, statuses: [] } } as never,
        after: { player: { hp: 100, pos: 62, statuses: [] }, enemy: { hp: 30, pos: 44, statuses: [] } } as never,
        log: [], vfx: [], status: "active", winner: null, outcome: null,
    });
    assert.deepEqual(soloPveSessionForArena(source).beats![1]!.hits, []);
});

test("a walk step projects as a movement beat with no hits", () => {
    const source = session();
    source.eventSeq = 5;
    source.events = [{
        kind: "action", seq: 5, round: 1, actor: "enemy", target: "tile", action: "move", tile: 44,
        before: { player: { hp: 100, pos: 62, statuses: [] }, enemy: { hp: 100, pos: 33, statuses: [] } } as never,
        after: { player: { hp: 100, pos: 62, statuses: [] }, enemy: { hp: 100, pos: 44, statuses: [] } } as never,
        log: [], vfx: [], status: "active", winner: null, outcome: null,
    }];
    const [beat] = soloPveSessionForArena(source).beats!;
    assert.equal(beat.movement, true);
    assert.equal(beat.targetId, null);
    assert.deepEqual(beat.hits, []);
    assert.deepEqual(beat.positions, { player: 62, enemy: 44 });
});

test("a legacy event without snapshots still projects a beat rather than throwing", () => {
    const source = session();
    source.eventSeq = 3;
    source.events = [{
        kind: "action", seq: 3, round: 1, actor: "player", target: "enemy", action: "basicAttack",
        before: {} as never, after: {} as never, log: [], vfx: [], status: "active", winner: null, outcome: null,
    }];
    const [beat] = soloPveSessionForArena(source).beats!;
    assert.deepEqual(beat.hits, []);
    assert.deepEqual(beat.positions, {});
    assert.deepEqual(beat.downed, []);
});

test("the Arena view preserves whether the one-time PvE pet summon was consumed", () => {
    const source = session();
    source.companionUsage = { petId: "pet-1" };
    assert.equal(soloPveSessionForArena(source).companionUsed, true);
});

test("the Arena view preserves the server-sealed summon price", () => {
    for (const summonApCost of [0, 20]) {
        const source = session();
        source.pendingCompanion = { petId: 'pet-1', name: 'Pet', hp: 200, damage: 50,
            happiness: 100, loyal: false, moves: [], pveGearId: '', summonApCost };
        assert.equal(soloPveSessionForArena(source).pendingCompanion?.summonApCost, summonApCost);
    }
});

test("a lost response retries the same versioned intent token", async () => {
    const originalFetch = globalThis.fetch;
    const bodies: Array<Record<string, unknown>> = [];
    globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
        bodies.push(JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>);
        if (bodies.length === 1) throw new Error("response lost");
        return new Response(JSON.stringify({ applied: true, session: session() }), {
            status: 200,
            headers: { "content-type": "application/json" },
        });
    }) as typeof fetch;
    try {
        const current = soloPveSessionForArena(session());
        const result = await soloPveArenaTransport.submitAction("solo-1", "Player", current, { type: "attack", targetId: "enemy" });
        assert.equal(result.applied, true);
        assert.equal(bodies.length, 2);
        assert.equal(bodies[0]?.moveToken, bodies[1]?.moveToken);
        assert.equal(bodies[0]?.expectedVersion, 7);
        assert.equal(bodies[0]?.type, "basicAttack");
    } finally {
        globalThis.fetch = originalFetch;
    }
});

test("the shared PvE Flee control submits the server-owned probabilistic action", async () => {
    const originalFetch = globalThis.fetch;
    const bodies: Array<Record<string, unknown>> = [];
    globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
        bodies.push(JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>);
        const next = session();
        next.version += 1;
        return new Response(JSON.stringify({ applied: true, session: next }), {
            status: 200,
            headers: { "content-type": "application/json" },
        });
    }) as typeof fetch;
    try {
        const current = soloPveSessionForArena(session());
        await soloPveArenaTransport.submitAction("solo-1", "Player", current, { type: "flee" });
        assert.equal(bodies[0]?.type, "flee");
        assert.equal(bodies.length, 1);
    } finally {
        globalThis.fetch = originalFetch;
    }
});

test('unlimited weekly health reaches the Arena actor without losing its score', () => {
    const source = session();
    source.encounter.kind = 'weekly-boss';
    source.enemy.unlimitedHealth = true;
    source.enemy.damageReceived = 9000000;
    const enemy = soloPveSessionForArena(source).actors.find(a => a.id === 'enemy')!;
    assert.equal(enemy.unlimitedHealth, true);
    assert.equal(enemy.damageReceived, 9000000);
});

test("limit losses display played rounds and leave the server counter intact", () => {
    for (const [kind, limit, sealed] of [
        ["story-boss", 25, undefined],
        ["hollow-gate", 40, 40],
        ["hollow-gate", 25, undefined],
    ] as const) {
        const source = session();
        source.encounter.kind = kind;
        source.status = "done";
        source.terminalReason = "round-limit";
        source.hollowGateRoundLimit = sealed;
        source.round = limit + 1;
        source.log = [`--- Round ${limit} ---`, `--- Round ${limit + 1} ---`, "Round limit reached. The encounter is lost."];
        const original = structuredClone(source);
        const view = soloPveSessionForArena(source);
        assert.equal(view.round, limit);
        assert.deepEqual(view.log, [source.log[0], source.log[2]]);
        assert.deepEqual(source, original);
    }
});

test("timers distinguish ordinary battles from shrine fights and weekly survival", () => {
    const source = session();
    assert.equal(soloPveSessionForArena(source).soloRoundLimit, 25);
    source.encounter.kind = "hollow-gate";
    source.round = 26;
    assert.equal(soloPveSessionForArena(source).soloRoundLimit, 40);
    assert.equal(soloPveSessionForArena(source).round, 26);
    source.encounter.kind = "weekly-boss";
    assert.equal(soloPveSessionForArena(source).soloRoundLimit, undefined);
});

test("battle recovery is bounded and accepts the requested player's terminal result after expiry", async t => {
    let signal: AbortSignal | null | undefined;
    const ended = { ...session(), status: "done", outcome: "loss", winner: "enemy" };
    t.mock.method(globalThis, "fetch", async (_url: string, init?: RequestInit) => {
        signal = init?.signal;
        return Response.json({ lapsed: true, session: ended, error: "Expired" }, { status: 410 });
    });
    const state = await soloPveArenaTransport.fetchState("solo-1", "PLAYER");
    assert.equal(state.status, "done");
    assert.equal(state.winner, "enemy");
    assert.ok(signal instanceof AbortSignal);
});

test("battle recovery rejects an incomplete board, a different encounter, and a different player", async t => {
    let reply: unknown;
    let status = 200;
    t.mock.method(globalThis, "fetch", async () => Response.json({ session: reply }, { status }));
    for (reply of [
        null, {}, { ...session(), player: null }, { ...session(), enemy: {} }, { ...session(), log: null },
        { ...session(), ownerSlug: "Grove" }, { ...session(), sessionId: "solo-2" },
        { ...session(), environment: {} }, { ...session(), events: [null] },
        { ...session(), activeSide: "rival" }, { ...session(), version: -1 },
    ]) await assert.rejects(fetchSoloPveState("solo-1", "Player"));
    reply = session();
    status = 410;
    await assert.rejects(fetchSoloPveState("solo-1", "Player"));
    status = 403;
    reply = { ...session(), status: "done" };
    await assert.rejects(fetchSoloPveState("solo-1", "Player"));
});

test("an incorrect move receipt is never adopted and recovery keeps the same move and version", async t => {
    const requests: string[] = [];
    t.mock.method(globalThis, "fetch", async (_url: string, init?: RequestInit) => {
        requests.push(String(init?.body));
        const board = requests.length === 1 ? { ...session(), sessionId: "solo-2" } : { ...session(), version: 8 };
        return Response.json({ applied: false, duplicate: true, session: board });
    });
    const current = soloPveSessionForArena(session());
    const result = await soloPveArenaTransport.submitAction("solo-1", "Player", current, { type: "wait" });
    assert.equal(result.session.sessionId, "solo-1");
    assert.equal(result.session.runtimeVersion, 8);
    assert.equal(requests.length, 2);
    assert.equal(requests[0], requests[1]);
});

test("a denied move cannot return an attached board or trigger a second request", async t => {
    let calls = 0;
    t.mock.method(globalThis, "fetch", async () => {
        calls++;
        return Response.json({ error: "Sign in again", session: session() }, { status: 403 });
    });
    const current = soloPveSessionForArena(session());
    await assert.rejects(soloPveArenaTransport.submitAction("solo-1", "Player", current, { type: "wait" }), /Sign in again/);
    assert.equal(calls, 1);
});

test("switching sessions during a lost move prevents a retry for the prior player", async t => {
    let calls = 0;
    t.mock.method(globalThis, "fetch", async () => {
        calls++;
        setActivePlayer(null);
        throw new TypeError("Request interrupted");
    });
    const current = soloPveSessionForArena(session());
    await assert.rejects(soloPveArenaTransport.submitAction("solo-1", "Player", current, { type: "wait" }));
    assert.equal(calls, 1);
});
