import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import {
    createFirstPactProgress,
    FIRST_PACT_EXHIBITION_ROUNDS,
} from "../../shared/first-pact-contract.js";
import type { ShowdownSession } from "../_pet-showdown/engine.js";
import { JOURNEY_LOANS, newJourney } from "../../shared/first-pact-journey.js";
import type { ShowdownStateView } from "../../shared/pet-showdown-contract.js";

process.env.NODE_ENV = "test";
process.env.SHINOBIX_QA_MEMORY_KV = "1";
process.env.SESSION_SECRET = "first-pact-showdown-authority-secret";

type Handler = (req: never, res: never) => Promise<unknown>;
type Out = { statusCode: number; body?: Record<string, unknown> };

const PLAYER = "firstpactshowdown";
const PET_IDS = ["pact-pet-a", "pact-pet-b", "pact-pet-c", "pact-pet-d"];
let handler: Handler;
let stateHandler: Handler;
let kv: typeof import("../_storage.js").kv;
let closedMessage = "";
let token = "";

function pet(id: string, level: number) {
    return {
        id,
        name: `Companion ${id.slice(-1).toUpperCase()}`,
        element: "Fire",
        role: "assassin",
        rarity: "standard",
        level,
        hp: 800,
        attack: 120,
        defense: 95,
        speed: 105,
        jutsus: [{ name: "Witness Flame", power: 90, kind: "damage" }],
    };
}

function response() {
    const out: Out = { statusCode: 200 };
    const res = {
        setHeader: () => res,
        status: (statusCode: number) => { out.statusCode = statusCode; return res; },
        json: (body: Record<string, unknown>) => { out.body = body; return res; },
        end: () => res,
    };
    return { res: res as never, out };
}

async function call(target: Handler, body: Record<string, unknown>): Promise<Out> {
    const out = response();
    await target({
        method: "POST",
        body: { playerName: PLAYER, ...body },
        headers: { "content-type": "application/json", "x-player-token": token },
        socket: { remoteAddress: "127.0.0.74" },
    } as never, out.res);
    return out.out;
}
const post = (body: Record<string, unknown>) => call(handler, body);

/** Draft an Exhibition run and open its first round: the postgame fight that still seals a First Pact binding. */
async function startExhibitionRound(): Promise<{ started: Out; sessionId: string }> {
    const opened = await call(stateHandler, { action: "exhibition-start" });
    assert.equal(opened.statusCode, 200, JSON.stringify(opened.body));
    const pool = (opened.body?.exhibition as { pool: Array<{ id: string }> }).pool;
    const drafted = await call(stateHandler, { action: "exhibition-draft", petIds: pool.slice(0, 4).map(entry => entry.id) });
    assert.equal(drafted.statusCode, 200, JSON.stringify(drafted.body));
    const started = await post({ action: "first-pact", encounterId: FIRST_PACT_EXHIBITION_ROUNDS[0].id });
    assert.equal(started.statusCode, 200, JSON.stringify(started.body));
    const sessionId = String((started.body?.state as { sessionId?: unknown }).sessionId ?? "");
    assert.ok(sessionId);
    return { started, sessionId };
}

before(async () => {
    ({ kv } = await import("../_storage.js"));
    token = (await import("../_auth.js")).issuePlayerToken(PLAYER)!;
    handler = (await import("./showdown.js")).default as unknown as Handler;
    stateHandler = (await import("../first-pact/state.js")).default as unknown as Handler;
    closedMessage = (await import("../first-pact/_state.js")).FIRST_PACT_COURT_CAMPAIGN_CLOSED;
});

beforeEach(async () => {
    await kv.del(`first-pact:${PLAYER}`);
    await kv.set(`first-pact:${PLAYER}`, { ...createFirstPactProgress(10), mainStep: "complete" });
    await kv.set(`save:${PLAYER}`, {
        _saveVersion: 1,
        character: {
            name: PLAYER,
            level: 100,
            pets: PET_IDS.map((id, index) => pet(id, [100, 96, 91, 88][index])),
        },
    });
});

after(() => {
    delete process.env.SHINOBIX_QA_MEMORY_KV;
    delete process.env.SESSION_SECRET;
});

test("Eda's command preview names whose companion is whose on entry, resume and release", async () => {
    const party=JOURNEY_LOANS.map(id=>'loan:'+id);
    const journey={...newJourney(),party,members:party.map(key=>({key,level:10})),
        scene:null,scenes:['floodbell-challenge'],position:{area:'floodbell-shrine',x:8,y:6},
        cleared:['floodbell-handler','floodbell-acolyte-a','floodbell-acolyte-b']};
    await kv.set('first-pact:'+PLAYER,{...createFirstPactProgress(),journey});
    const started=await post({action:'first-pact',journey:true,revision:journey.revision,
        encounterId:'floodbell-keeper',site:'keeper',petIds:party});
    assert.equal(started.statusCode,200,JSON.stringify(started.body));
    const first=started.body!.state as ShowdownStateView;
    const {sessionId}=first;
    for(const state of [first,(await post({action:'state',sessionId})).body!.state as ShowdownStateView]){
        assert.equal(state.journeyGuardId,state.enemy[0].id);
        assert.deepEqual(state.journeyThreats,[state.player[0].id]);
        assert.equal(state.journeyTell,'Eda’s Tide Otter braces. Glacier Marten aims at your Young Direwolf.');
    }
    // A battle opened before Eda had her own team still holds a Direwolf on each side.
    const key=`pet:showdown:${PLAYER}:${sessionId}`;
    const open=(await kv.get<ShowdownSession>(key))!;
    const older=structuredClone(open);
    older.enemy[0].name='Young Direwolf';
    older.enemy[1].name='Ember Ocelot';
    await kv.set(key,older);
    const resumed=(await post({action:'state',sessionId})).body!.state as ShowdownStateView;
    assert.equal(resumed.journeyTell,'Eda’s Young Direwolf braces. Ember Ocelot aims at your Young Direwolf.');
    await kv.set(key,open);
    const released=await post({action:'turn',sessionId,commands:party.slice(0,2).map(petId=>({kind:'guard',petId}))});
    assert.equal(released.statusCode,200,JSON.stringify(released.body));
    const state=released.body!.state as ShowdownStateView;
    assert.equal(state.journeyGuardId,undefined);
    assert.deepEqual(state.journeyThreats,[first.player[0].id]);
    assert.equal(state.journeyTell,'Eda’s Tide Otter and Glacier Marten aim at your Young Direwolf.');
});

test("the closed Court campaign refuses its old battles for every account and opens no session", async () => {
    for (const mainStep of ["meet-scribe-vey", "challenge-lattice-guardian", "complete"] as const) {
        await kv.set(`first-pact:${PLAYER}`, { ...createFirstPactProgress(10), mainStep });
        const before = await kv.keys(`pet:showdown:${PLAYER}:*`);
        for (const encounterId of ["court-menagerie", "lattice-guardian"]) {
            const refused = await post({ action: "first-pact", encounterId, petIds: PET_IDS });
            assert.equal(refused.statusCode, 410, `${mainStep}/${encounterId}`);
            assert.equal(refused.body?.error, closedMessage);
        }
        assert.deepEqual(await kv.keys(`pet:showdown:${PLAYER}:*`), before, "no battle session is created");
    }
});

test("a postgame First Pact round seals its binding server-side, never in the public view", async () => {
    const { started, sessionId } = await startExhibitionRound();
    const state = started.body?.state as Record<string, unknown>;
    assert.equal("bindingKind" in state, false, "the server-only campaign binding must not enter the public battle view");
    const sealed = await kv.get<ShowdownSession>(`pet:showdown:${PLAYER}:${sessionId}`);
    assert.equal(sealed?.bindingKind, "first-pact");
    assert.equal((started.body?.firstPact as { encounterId?: string })?.encounterId, FIRST_PACT_EXHIBITION_ROUNDS[0].id);
});

test("a live showdown is provable presence (F01): the projection appears at start and retires on forfeit", async () => {
    const { battleStateKey, isBattleStateProjection } = await import("../_realtime/battle-projection.js");
    const { onlineStore } = await import("../_realtime/online-store.js");
    onlineStore.remove(PLAYER);
    onlineStore.upsert({ name: PLAYER, sector: 5, character: null });

    const { sessionId } = await startExhibitionRound();
    const projection = await kv.get(battleStateKey(PLAYER));
    assert.ok(isBattleStateProjection(projection), "start publishes the player's battle projection");
    assert.equal(projection.kind, "pet-showdown");
    assert.equal(projection.sessionId, sessionId);
    assert.equal(onlineStore.get(PLAYER)?.inBattle, true, "presence follows the fight from its start");

    const conceded = await post({ action: "forfeit", sessionId });
    assert.equal(conceded.statusCode, 200);
    assert.equal((await kv.get<ShowdownSession>(`pet:showdown:${PLAYER}:${sessionId}`))?.finished, true);
    assert.equal(await kv.get(battleStateKey(PLAYER)), null, "a finished showdown retires its projection");
    assert.equal(onlineStore.get(PLAYER)?.inBattle, undefined, "and presence ends with it");
    onlineStore.remove(PLAYER);
});

test("an active First Pact fight refreshes its campaign binding with the session lease", async () => {
    const { sessionId } = await startExhibitionRound();
    const bindingKey = `sd-fp:${PLAYER}:${sessionId}`;
    const binding = await kv.get(bindingKey);
    assert.ok(binding);
    await kv.set(bindingKey, binding, { ex: 1 });

    const turn = await post({ action: "turn", sessionId, commands: [] });
    assert.equal(turn.statusCode, 200);
    assert.equal((turn.body?.state as { finished?: boolean }).finished, false);
    await new Promise((resolve) => setTimeout(resolve, 1_100));
    assert.deepEqual(await kv.get(bindingKey), binding);
});

test("a missing campaign binding fails closed before a First Pact turn advances", async () => {
    const { sessionId } = await startExhibitionRound();
    const sessionKey = `pet:showdown:${PLAYER}:${sessionId}`;
    const before = await kv.get<ShowdownSession>(sessionKey);
    await kv.del(`sd-fp:${PLAYER}:${sessionId}`);

    const refused = await post({ action: "turn", sessionId, commands: [] });
    assert.equal(refused.statusCode, 503);
    const after = await kv.get<ShowdownSession>(sessionKey);
    assert.equal(after?.round, before?.round);
    assert.equal(after?.finished, false);
});
