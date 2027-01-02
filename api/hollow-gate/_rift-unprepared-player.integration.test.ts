import { isRiftConditionId, riftConditionBonusRyo } from '../../shared/rift-conditions.js';
import { randomBytes } from 'node:crypto';
import { before, test } from 'node:test';
import assert from 'node:assert/strict';
import { HOLLOW_GATE_WEEKLY_AFFIXES, hollowGateAffixFloorExtras } from '../../shared/hollow-gate-depth.js';
import { riftQuestRyo, riftTargetSector } from '../sector/_rift-quest.js';
import { hollowGateCombatReward } from './_combat-session.js';
import { hollowGateRunEventCredit, rollEvent } from './event.js';
import { hollowGateRunRyoScale } from './_gate-scale.js';
import { hollowGateMarkVisited, validateHollowGateFloorManifest } from './_floor-manifest.js';
import { hollowGateRunKey, rewardMultiplierForToken, type HollowGateRunToken } from './_run-token.js';

// The intro rift's real audience, end to end through the real handlers: a
// level-12 shinobi with no companions and a Card Hall that stays sealed until
// the level-17 Scribe. Before this change the rift refused them at the door
// (4 carried pets + a saved 40-card deck). Every encounter they can meet on the
// way down must now resolve without leaving them stuck, and without paying
// anything the server did not decide. Rift card ambushes open at level 20, so
// this player's threat ambush is a shinobi fight; the card duel and its lent
// starter deck are covered in _card-ambush.test.ts.

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.SESSION_SECRET = randomBytes(32).toString('hex');

type Handler = (req: never, res: never) => Promise<unknown>;
type Reply = { status: number; body: Record<string, unknown> };
type Save = { _saveVersion: number; character: Record<string, unknown> } & Record<string, unknown>;

let kv: typeof import('../_storage.js').kv;
let issuePlayerToken: typeof import('../_auth.js').issuePlayerToken;
const handlers: Record<string, Handler> = {};

const PLAYER = 'riftnovice';
const RIFT = 'rift-legacy-echo';
const saveKey = `save:${PLAYER}`;

before(async () => {
    ({ kv } = await import('../_storage.js'));
    ({ issuePlayerToken } = await import('../_auth.js'));
    const load = async (name: string, path: string) => {
        handlers[name] = (await import(path)).default as unknown as Handler;
    };
    await load('riftQuest', '../sector/rift-quest.js');
    await load('start', './start.js');
    await load('choose', './choose-augment.js');
    await load('floorSeal', './floor-seal.js');
    await load('step', './step.js');
    await load('resume', './resume.js');
    await load('cardStart', './card-start.js');
    await load('cardSettle', './card-settle.js');
    await load('combatStart', './combat-start.js');
    await load('combatSettle', './combat-settle.js');
    await load('settle', './settle.js');
});

async function call(name: string, body: Record<string, unknown>): Promise<Reply> {
    const reply: Reply = { status: 200, body: {} };
    const res = {
        setHeader: () => res,
        status: (status: number) => { reply.status = status; return res; },
        json: (data: Record<string, unknown>) => { reply.body = data; return res; },
        end: () => res,
    };
    await handlers[name]({
        method: 'POST', body: { ...body, playerName: PLAYER }, query: {},
        headers: { 'content-type': 'application/json', 'x-player-name': PLAYER, 'x-player-token': issuePlayerToken(PLAYER)! },
        socket: { remoteAddress: '127.0.0.1' },
    } as never, res as never);
    return reply;
}

// The crypt board every new run is sealed at (31 x 21 since 2026-11-04).
const WIDTH = 31;
const HEIGHT = 21;
const tileIndex = (x: number, y: number) => y * WIDTH + x;

/** A legal single-floor rift board. The walk under test runs along row 1:
 * spawn (1,1) → (2,1) → Hound at (3,1) → (4,1) → (5,1) → boss at (6,1). */
function riftBoard(extras: ReturnType<typeof hollowGateAffixFloorExtras>) {
    const tiles = Array.from({ length: WIDTH * HEIGHT }, () => ({ kind: 'empty', terrain: 'room_floor' }));
    const place = (x: number, y: number, kind: string) => { tiles[tileIndex(x, y)] = { kind, terrain: 'room_floor' }; };
    place(3, 1, 'battle');
    place(6, 1, 'boss');
    place(1, 15, 'exit');
    let x = 2;
    for (const [kind, count] of [
        ['battle', 4], ['elite', 1 + extras.elites], ['trap', 3 + extras.traps],
        ['chest', 3], ['shard_vein', 1], ['locked', 1], ['shrine', 1], ['story', 1], ['npc', 1],
    ] as const) {
        for (let placed = 0; placed < count; placed += 1) place(x++, 10, kind);
    }
    return { floor: 1, width: WIDTH, height: HEIGHT, playerX: 1, playerY: 1, tiles };
}

test('the intro rift route seals with every weekly affix', () => {
    for (const affix of HOLLOW_GATE_WEEKLY_AFFIXES) {
        const extras = hollowGateAffixFloorExtras(affix.id);
        const board = riftBoard(extras);
        const result = validateHollowGateFloorManifest({ ...board, finalFloor: true, extras });
        assert.ok(result.ok, affix.id);
        assert.equal(board.tiles.filter(tile => tile.kind === 'trap').length, 3 + extras.traps, affix.id);
    }
});

async function readSave(): Promise<Save> {
    return (await kv.get<Save>(saveKey))!;
}

async function readRun(token: string): Promise<HollowGateRunToken> {
    return (await kv.get<HollowGateRunToken>(hollowGateRunKey(PLAYER, token)))!;
}

let stepCount = 0;
async function step(token: string, from: [number, number], to: [number, number]): Promise<Reply> {
    stepCount += 1;
    return call('step', {
        token, requestId: `rift-novice-step-${stepCount}`,
        fromX: from[0], fromY: from[1], toX: to[0], toY: to[1],
    });
}

/** Finish the server-owned Solo PvE fight exactly as its engine records a
 * terminal outcome; the Gate's settlement then decides everything else. */
async function finishFight(runId: string, outcome: 'win' | 'loss' | 'fled') {
    const { readSoloPveSession, writeSoloPveSession } = await import('../solo-pve/_store.js');
    const session = (await readSoloPveSession(runId))!;
    assert.ok(session, 'combat-start sealed a server session');
    const winner = outcome === 'win' ? 'player' : outcome === 'loss' ? 'enemy' : null;
    session.status = 'done';
    session.outcome = outcome;
    session.winner = winner as never;
    session.settlementState = 'pending';
    session.terminalEvidence = {
        finishedAt: Date.now(), finalMoveToken: `terminal-${runId}`, finalVersion: session.version,
        finalEventSeq: 0, winner: winner as never, outcome, itemsUsed: {}, settlementState: 'pending',
    } as never;
    await writeSoloPveSession(session);
}

test('a Hidden Relic pays its Veil in a Hollow Gate run and none in a Rift', () => {
    const relic = rollEvent('hidden-relic', 1, undefined);
    assert.deepEqual(hollowGateRunEventCredit(undefined, relic.credit).items, { 'veil-of-the-hollow': 1 });
    assert.equal(hollowGateRunEventCredit(RIFT, relic.credit).items, undefined);
    assert.deepEqual(hollowGateRunEventCredit(RIFT, relic.credit).currencies, relic.credit.currencies);
});

test('an unprepared level-12 player descends the intro rift and resolves every encounter', async () => {
    const targetSector = riftTargetSector(PLAYER, RIFT);
    await kv.set(saveKey, {
        _saveVersion: 1,
        currentSector: targetSector,
        character: {
            name: PLAYER, level: 12, hp: 300, maxHp: 300, ryo: 250,
            pets: [], tileCards: [], itemStacks: [],
        },
    });

    // The quest is offered and accepted at level 12, as before.
    const accepted = await call('riftQuest', { action: 'accept', riftId: RIFT });
    assert.equal(accepted.status, 200, JSON.stringify(accepted.body));
    assert.equal(accepted.body.ok, true, JSON.stringify(accepted.body));

    // Descend: no pets, no deck, no key. This is what used to be refused.
    const started = await call('start', { variantId: RIFT, requestId: 'rift-novice-start-1' });
    assert.equal(started.status, 200, JSON.stringify(started.body));
    const token = String(started.body.token ?? '');
    assert.ok(token, 'the rift mints a run token');
    const offered = (await readRun(token)).offeredAugmentIds;
    const chosen = await call('choose', { token, augmentId: offered[0] });
    assert.equal(chosen.status, 200, JSON.stringify(chosen.body));
    const multiplier = rewardMultiplierForToken(await readRun(token));
    // The run seals the player's level, and a level-12 rift pays level-12 ryo
    // (2026-10 rebalance #1), not the L60+ purse.
    assert.equal((await readRun(token)).entryLevel, 12);
    const ryoScale = hollowGateRunRyoScale(await readRun(token));
    assert.ok(ryoScale > 0.2 && ryoScale < 0.3, `level-12 ryo scale ${ryoScale}`);
    // Fixture shortcut: floor-seal seals only the floor the run's seed draws,
    // so this walk's hand-drawn board is pinned in the run as already sealed.
    // floor-seal then reseals it as it would after a reload.
    const unsealed = await readRun(token);
    // A new week can change the required elite count even on the first floor.
    const extras = hollowGateAffixFloorExtras(unsealed.weeklyAffixId);
    const board = riftBoard(extras);
    const pinned = validateHollowGateFloorManifest({ ...board, finalFloor: true, extras, riftDistortionId: unsealed.riftDistortionId });
    if (!pinned.ok) throw new Error(pinned.reason);
    await kv.set(hollowGateRunKey(PLAYER, token), { ...unsealed, floorManifests: { '1': pinned.manifest }, position: pinned.manifest.spawn,
        visitedTiles: hollowGateMarkVisited(unsealed.visitedTiles, pinned.manifest, pinned.manifest.spawn) });
    const sealed = await call('floorSeal', { token, ...board });
    assert.equal(sealed.status, 200, JSON.stringify(sealed.body));

    // ── 1. The first threat ambush. Card ambushes open at level 20, so a
    //      level-12 player meets a shinobi fight here instead: on this
    //      single-floor rift the threat raises the rift boss itself. ──
    // Fixture shortcut: raise the sealed threat instead of walking 25 tiles.
    await kv.set(hollowGateRunKey(PLAYER, token), { ...await readRun(token), threat: 96 });
    const ambushStep = await step(token, [1, 1], [2, 1]);
    assert.equal(ambushStep.status, 200, JSON.stringify(ambushStep.body));
    const ambush = ambushStep.body.ambush as { nodeId: string; kind: string };
    assert.equal(ambush?.kind, 'boss', 'below level 20 the threat raises a shinobi fight, not a card duel');
    assert.equal((await call('cardStart', { token, nodeId: ambush.nodeId })).status, 409, 'no card duel opens for it');

    const bossStart = await call('combatStart', { token, floor: 1, kind: 'boss', nodeId: ambush.nodeId, mode: 'pve' });
    assert.equal(bossStart.status, 200, JSON.stringify(bossStart.body));
    assert.equal(bossStart.body.combatMode, 'solo-pve');
    await finishFight(String(bossStart.body.runId), 'win');
    const bossSettled = await call('combatSettle', { token, runId: bossStart.body.runId });
    assert.equal(bossSettled.status, 200, JSON.stringify(bossSettled.body));
    assert.equal(bossSettled.body.won, true);
    const bossReward = Math.floor(hollowGateCombatReward(1, 'boss', undefined, { ryoScale }).ryo * multiplier);
    assert.ok(bossReward < Math.floor(hollowGateCombatReward(1, 'boss').ryo * multiplier), 'the boss pays below the flat purse');
    let save = await readSave();
    assert.equal(save.character.ryo, 250 + bossReward, 'the boss pays its sealed reward once');
    assert.ok(save.character.riftQuestBossReceipt, 'the boss kill is bound to the accepted rift');
    assert.equal((save.character.riftQuestBossReceipt as { conditionId?: string }).conditionId, undefined, 'no condition was taken, so none is recorded');
    const paidReward = bossSettled.body.reward as { fragments: number; veils: number };
    assert.equal(paidReward.fragments, 2);
    assert.equal(paidReward.veils, 0, 'a Rift boss pays no Veil; closing the quest does');
    assert.deepEqual(save.character.tileCards, [], 'no card is granted along the way');
    const run = await readRun(token);
    assert.equal(run.pendingAmbush, null);
    assert.equal(run.threat, 0);

    // ── 2. A Hollow Hound tile fight, fought as a shinobi (no pet needed). ──
    const toHound = await step(token, [2, 1], [3, 1]);
    assert.equal(toHound.status, 200, 'the won ambush no longer seals movement');
    const houndNode = `floor:1:tile:${tileIndex(3, 1)}`;
    // An outmatched novice tries to flee first. A legal retreat must not pin them to the tile.
    const firstTry = await call('combatStart', { token, floor: 1, kind: 'battle', nodeId: houndNode, mode: 'pve' });
    assert.equal(firstTry.status, 200, JSON.stringify(firstTry.body));
    assert.equal(firstTry.body.combatMode, 'solo-pve');
    let houndRunId = String(firstTry.body.runId);
    if (offered[0] === 'berserkers-gamble') {
        const { readSoloPveSession } = await import('../solo-pve/_store.js');
        const { applySoloPveAction } = await import('../solo-pve/_engine.js');
        const fight = (await readSoloPveSession(houndRunId))!;
        const refused = applySoloPveAction(fight, { type: 'flee' }, { escapeSucceeds: () => true });
        assert.equal(refused.reason, 'retreat-sealed');
        assert.equal(refused.session.status, 'active');
    } else {
        await finishFight(String(firstTry.body.runId), 'fled');
        const fled = await call('combatSettle', { token, runId: firstTry.body.runId });
        assert.equal(fled.status, 200, JSON.stringify(fled.body));
        assert.equal(fled.body.escaped, true);
        assert.equal((await readSave()).character.ryo, 250 + bossReward, 'fleeing pays nothing');
        assert.equal((await step(token, [3, 1], [2, 1])).status, 200, 'a fled Hound no longer seals the tile');
        assert.equal((await step(token, [2, 1], [3, 1])).status, 200);
        const houndStart = await call('combatStart', { token, floor: 1, kind: 'battle', nodeId: houndNode, mode: 'pve' });
        assert.equal(houndStart.status, 200, JSON.stringify(houndStart.body));
        assert.equal(houndStart.body.combatMode, 'solo-pve');
        houndRunId = String(houndStart.body.runId);
    }
    await finishFight(houndRunId, 'win');
    const houndSettled = await call('combatSettle', { token, runId: houndRunId });
    assert.equal(houndSettled.status, 200, JSON.stringify(houndSettled.body));
    assert.equal(houndSettled.body.won, true);
    const houndReward = Math.floor(hollowGateCombatReward(1, 'battle', undefined, { ryoScale }).ryo * multiplier);
    save = await readSave();
    assert.equal(save.character.ryo, 250 + bossReward + houndReward, 'the Hound pays its sealed reward once');

    // ── 3. The boss tile. The boss already fell to the threat ambush, so the
    //      player walks on to it freely and is not asked to fight it twice. ──
    assert.equal((await step(token, [3, 1], [4, 1])).status, 200, 'a won Hound tile lets the player move on');
    assert.equal((await step(token, [4, 1], [5, 1])).status, 200);
    assert.equal((await step(token, [5, 1], [6, 1])).status, 200);
    const bossNode = `floor:1:tile:${tileIndex(6, 1)}`;
    const secondBoss = await call('combatStart', { token, floor: 1, kind: 'boss', nodeId: bossNode, mode: 'pve' });
    assert.equal(secondBoss.status, 409, JSON.stringify(secondBoss.body));
    assert.match(String(secondBoss.body.error), /already resolved/);
    assert.equal((await readSave()).character.ryo, 250 + bossReward + houndReward, 'the boss pays once');

    // The guardian fell to a threat ambush, not on its original tile.
    // The tile must be traversable, even if this step fills the meter again.
    await kv.set(hollowGateRunKey(PLAYER, token), { ...await readRun(token), threat: 96 });
    const walkOff = await step(token, [6, 1], [5, 1]);
    assert.equal(walkOff.status, 200, JSON.stringify(walkOff.body));
    assert.equal(walkOff.body.ambush, null);
    assert.equal(walkOff.body.threat, 0);

    // An older run may already be holding the impossible rematch. Loading
    // twice must retire it without replaying any combat or paying again.
    const afterWalk = await readRun(token);
    const rematch = { kind: 'boss', nodeId: 'floor:1:ambush:threat-v99' };
    await kv.set(hollowGateRunKey(PLAYER, token), { ...afterWalk, threat: 100, pendingAmbush: rematch });
    for (let reload = 0; reload < 2; reload++) {
        const resumed = await call('resume', {});
        assert.equal(resumed.status, 200, JSON.stringify(resumed.body));
        assert.equal(resumed.body.live, true);
        assert.equal((resumed.body.run as HollowGateRunToken).pendingAmbush, null);
    }
    const repaired = await readRun(token);
    assert.equal(repaired.pendingAmbush, null);
    assert.equal(repaired.threat, 0);
    assert.deepEqual(repaired.resolvedEncounterIds, afterWalk.resolvedEncounterIds);
    assert.equal((await readSave()).character.ryo, 250 + bossReward + houndReward);

    // ── 4. The run extracts, then the quest closes and pays the Veil. ──
    const early = await call('riftQuest', { action: 'complete', riftId: RIFT });
    assert.equal(early.body.reason, 'run-open', JSON.stringify(early.body));
    const extracted = await call('settle', { token, action: 'extract' });
    assert.equal(extracted.status, 200, JSON.stringify(extracted.body));
    save = await readSave();
    assert.equal(save.character.ryo, 250 + bossReward + houndReward, 'extraction keeps the entry balance and the sealed run rewards');
    const counted = (itemId: string) => (save.character.itemStacks as Array<{ itemId: string; count: number }>).find((stack) => stack.itemId === itemId)?.count ?? 0;
    assert.equal(counted('dungeon-legendary-fragment'), 2);
    assert.equal(counted('veil-of-the-hollow'), 0, 'the Veil is still unpaid');
    const dailyRuns = save.character.dailyHollowGateRuns;
    const reentry = await call('start', { variantId: RIFT, requestId: 'rift-novice-start-2' });
    assert.equal(reentry.status, 409, JSON.stringify(reentry.body));
    assert.match(JSON.stringify(reentry.body), /rift-claim-pending/);
    save = await readSave();
    assert.equal(save.character.dailyHollowGateRuns, dailyRuns, 'a refused re-entry spends no dive');
    const completed =await call('riftQuest', { action: 'complete', riftId: RIFT });
    assert.equal(completed.status, 200, JSON.stringify(completed.body));
    assert.equal(completed.body.ok, true, JSON.stringify(completed.body));
    const questRyo = riftQuestRyo(12, 5);
    assert.equal(completed.body.ryo, questRyo);
    save = await readSave();
    assert.equal(save.character.ryo, 250 + bossReward + houndReward + questRyo, 'the quest pays on top');
    assert.equal(counted('dungeon-legendary-fragment'), 2);
    assert.equal(counted('veil-of-the-hollow'), 1, 'closing the quest pays the Rift\'s one Veil, and nothing claws it back');
    assert.equal(save.character.hollowGateRun, null);
    assert.equal(await kv.get(hollowGateRunKey(PLAYER, token)), null, 'the settled run token is consumed');
});

test('a breach condition taken at entry is sealed in the run, judged when the boss falls, and paid with the report', async () => {
    await kv.set(saveKey, {
        _saveVersion: 1,
        currentSector: riftTargetSector(PLAYER, RIFT),
        character: { name: PLAYER, level: 12, hp: 300, maxHp: 300, ryo: 250, pets: [], tileCards: [], itemStacks: [] },
    });
    const accepted = await call('riftQuest', { action: 'accept', riftId: RIFT });
    assert.equal(accepted.body.ok, true, JSON.stringify(accepted.body));
    // The client only says yes. A condition it names itself is ignored: the server picks the day's.
    const started = await call('start', { variantId: RIFT, requestId: 'rift-condition-start-1', condition: true, conditionId: 'free-money' });
    assert.equal(started.status, 200, JSON.stringify(started.body));
    const token = String(started.body.token ?? '');
    const conditionId = String(started.body.riftConditionId ?? '');
    assert.ok(isRiftConditionId(conditionId), `the start names the sealed condition: ${conditionId}`);
    assert.equal((await readRun(token) as { riftConditionId?: string }).riftConditionId, conditionId);
    const chosen = await call('choose', { token, augmentId: (await readRun(token)).offeredAugmentIds[0] });
    assert.equal(chosen.status, 200, JSON.stringify(chosen.body));
    const unsealed = await readRun(token);
    const extras = hollowGateAffixFloorExtras(unsealed.weeklyAffixId);
    const board = riftBoard(extras);
    const pinned = validateHollowGateFloorManifest({ ...board, finalFloor: true, extras, riftDistortionId: unsealed.riftDistortionId });
    if (!pinned.ok) throw new Error(pinned.reason);
    await kv.set(hollowGateRunKey(PLAYER, token), { ...unsealed, threat: 96, floorManifests: { '1': pinned.manifest }, position: pinned.manifest.spawn,
        visitedTiles: hollowGateMarkVisited(unsealed.visitedTiles, pinned.manifest, pinned.manifest.spawn) });
    const sealed = await call('floorSeal', { token, ...board });
    assert.equal(sealed.status, 200, JSON.stringify(sealed.body));

    // One step, no relic, no withdrawal: every condition is kept.
    const ambush = (await step(token, [1, 1], [2, 1])).body.ambush as { nodeId: string; kind: string };
    assert.equal(ambush?.kind, 'boss');
    const bossStart = await call('combatStart', { token, floor: 1, kind: 'boss', nodeId: ambush.nodeId, mode: 'pve' });
    assert.equal(bossStart.status, 200, JSON.stringify(bossStart.body));
    await finishFight(String(bossStart.body.runId), 'win');
    const bossSettled = await call('combatSettle', { token, runId: bossStart.body.runId });
    assert.equal(bossSettled.body.won, true, JSON.stringify(bossSettled.body));
    let save = await readSave();
    const receipt = save.character.riftQuestBossReceipt as { conditionId?: string; conditionMet?: boolean };
    assert.equal(receipt.conditionId, conditionId);
    assert.equal(receipt.conditionMet, true);
    const before = Number(save.character.ryo);

    assert.equal((await call('settle', { token, action: 'extract' })).status, 200);
    const completed = await call('riftQuest', { action: 'complete', riftId: RIFT });
    assert.equal(completed.body.ok, true, JSON.stringify(completed.body));
    const questRyo = riftQuestRyo(12, 5);
    assert.equal(completed.body.ryo, questRyo, 'the report\'s own pay is unchanged');
    assert.equal(completed.body.conditionMet, true);
    assert.equal(completed.body.conditionBonusRyo, riftConditionBonusRyo(questRyo));
    assert.ok(riftConditionBonusRyo(questRyo) > 0);
    save = await readSave();
    assert.equal(save.character.ryo, before + questRyo + riftConditionBonusRyo(questRyo), 'the kept condition pays once, on top');
    const again = await call('riftQuest', { action: 'complete', riftId: RIFT });
    assert.notEqual(again.body.ok, true, 'a second claim pays nothing');
    assert.equal((await readSave()).character.ryo, before + questRyo + riftConditionBonusRyo(questRyo));
});