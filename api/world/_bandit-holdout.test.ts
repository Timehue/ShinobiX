import assert from 'node:assert/strict';
import { before, beforeEach, describe, it } from 'node:test';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.SESSION_SECRET = 'bandit-holdout-test-secret';

import { onlineStore } from '../_realtime/online-store.js';
import adminHandler from '../admin/bandit-holdout.js';
import { infilEnter, infilLayout, newInfiltration } from '../../shared/infiltration.js';
import { infilGhostRoute } from '../../shared/infiltration-solver.js';
import { merchantResourceDraws } from '../../shared/merchant-run.js';
import { eventMedallion } from './_event-medallion.js';
import { VILLAGE_OUTSKIRTS } from '../../shared/sector-geo.js';
import { heldUnits } from '../../shared/stacked-materials.js';
import {
    HOLDOUT_BOSS_DEFEATS_NEEDED, HOLDOUT_GATE_GUARDS, HOLDOUT_GHOST_SABOTAGE, HOLDOUT_OPEN_MS, HOLDOUT_PAY_BOSS,
    HOLDOUT_PAY_PER_SABOTAGE, HOLDOUT_PAY_PER_STAGE, HOLDOUT_RESOURCE_DRAWS, HOLDOUT_SABOTAGE_NEEDED, HOLDOUT_SECTORS, HOLDOUT_SNEAK_ATTEMPTS, HOLDOUT_SNEAK_LOCKOUT_MS,
    HOLDOUT_GUARD_HP_SHARE, HOLDOUT_HUNGRY_HP_CUT, HOLDOUT_TIMEOUT_SHARE, HOLDOUT_TOWER_LOOKOUTS, holdoutStageSource, type Holdout, type HoldoutDefenceId, type HoldoutPlayer, type HoldoutView,
} from '../../shared/bandit-holdout.js';
import {
    HOLDOUT_KEY, banditHoldoutAct, banditHoldoutFor, holdoutFightStart, holdoutFullRyo, holdoutPublicRow, readHoldoutPlayerRow, readHoldoutRow, readHoldoutSneakSeed, recordHoldoutFight,
    startHoldout, stopHoldout,
    type BanditHoldoutState, type HoldoutAction,
} from './_bandit-holdout.js';

/*
 * The Bandit Holdout on the server: everything is done from the holdout's own
 * sector, every cellar step is played from the server's row, a sabotage counts
 * for everyone, each assault fight is sealed from the holdout as it stands, and
 * every player is paid once.
 */

const VILLAGE = 'Stormveil Village';
const LEVEL = 40;
const START_RYO = 100;
const PLAYERS = ['ann', 'ben', 'cal', 'dee'];

let kv: typeof import('../_storage.js').kv;
before(async () => { ({ kv } = await import('../_storage.js')); });
beforeEach(async () => {
    for (const pattern of ['holdout:*', 'holdout-sneak:*', 'save:*', 'lock:*', 'ledger:*', 'economy:*', 'econ:*', 'ratelimit:*', 'chat:*']) {
        const keys = await kv.keys(pattern);
        if (keys.length) await kv.del(...keys);
    }
    for (const player of onlineStore.list()) onlineStore.remove(player.name);
    for (const name of PLAYERS) await kv.set(`save:${name}`, { _saveVersion: 1, currentSector: 1, character: { name, level: LEVEL, village: VILLAGE, ryo: START_RYO, hp: 100, inventory: [], itemStacks: [] } });
});

const save = (name: string) => kv.get<{ character: Record<string, unknown> }>(`save:${name}`);
const ryo = async (name: string) => Number((await save(name))!.character.ryo);
const stand = (name: string, sector: number) => { onlineStore.remove(name); onlineStore.upsert({ name, sector, character: { name, village: VILLAGE } }); };
const act = async (name: string, action: HoldoutAction, input: { defence?: HoldoutDefenceId; dx?: number; dy?: number } = {}, now?: number) => banditHoldoutAct(name, await save(name), action, input, now);
async function done(name: string, action: HoldoutAction, input: { defence?: HoldoutDefenceId; dx?: number; dy?: number } = {}, now?: number): Promise<HoldoutView> {
    const result = await act(name, action, input, now);
    assert.equal(result.ok, true, JSON.stringify(result));
    const { holdout } = (result as { state: BanditHoldoutState }).state;
    assert.ok(holdout);
    return holdout;
}
const seen = async (name: string, now?: number) => (await banditHoldoutFor(name, await save(name), now))!;
const row = async (now?: number): Promise<Holdout> => { const holdout = await readHoldoutRow(now); assert.ok(holdout); return holdout; };
const mine = async (name: string): Promise<HoldoutPlayer> => { const player = await readHoldoutPlayerRow(name); assert.ok(player); return player; };
async function raise(): Promise<Holdout> {
    const started = await startHoldout();
    assert.equal(started.ok, true, JSON.stringify(started));
    const holdout = (started as { holdout: Holdout }).holdout;
    for (const name of PLAYERS) stand(name, holdout.sector);
    return holdout;
}

/** One whole sabotage, never seen: take the job, go in, walk the solver's route, carry the ledger out. */
async function ghost(name: string, defence: HoldoutDefenceId): Promise<HoldoutView> {
    // A slow machine can take longer over the routes than a silent player stays online.
    const { sector } = await row();
    for (const player of PLAYERS) stand(player, sector);
    await done(name, 'accept', { defence });
    await done(name, 'enter');
    const route = infilGhostRoute((await mine(name)).job!.run);
    assert.ok(route);
    for (const [dx, dy] of route) await done(name, 'step', { dx, dy });
    return done(name, 'extract');
}

const fightSave = (name: string) => ({ character: { name } });
/** Fight one assault from the gate to the chief, winning every fight. Returns what each fight was sealed as. */
async function storm(name: string, holdout: Holdout, token: string) {
    const view = await done(name, 'assault');
    const no = view.assault!.no;
    const fights: Array<Awaited<ReturnType<typeof holdoutFightStart>>> = [];
    for (let index = 0; ; index += 1) {
        const sourceId = holdoutStageSource(holdout.id, no, index);
        const fight = await holdoutFightStart(fightSave(name), holdout.sector, sourceId, Date.now());
        fights.push(fight);
        assert.deepEqual(await recordHoldoutFight({ playerName: name, sourceId, proofId: `${token}-${index}`, won: true }), { counted: true });
        if (fight.stage.kind === 'boss') return fights;
    }
}

describe('the bandit holdout', () => {
    it('is raised one at a time, in a wild sector, and every village is told', async () => {
        assert.deepEqual(await seen('ann'), { holdout: null });
        assert.equal((await act('ann', 'assault')).ok, false);
        const holdout = await raise();
        assert.ok(HOLDOUT_SECTORS.includes(holdout.sector));
        assert.equal(Object.values(VILLAGE_OUTSKIRTS).includes(holdout.sector), false);
        assert.equal(holdout.endsAt - holdout.startedAt, HOLDOUT_OPEN_MS);
        assert.equal((await startHoldout()).ok, false);
        assert.equal((await kv.keys('chat:village:*')).length, Object.keys(VILLAGE_OUTSKIRTS).length);
        const view = (await seen('ann')).holdout!;
        assert.equal(view.status, 'standing');
        assert.equal(view.me.here, true);
        assert.equal(view.defences.every((defence) => defence.standing && defence.points === 0), true);
        assert.equal(view.plan.stages.length, HOLDOUT_GATE_GUARDS + HOLDOUT_TOWER_LOOKOUTS + 1);
        // A sector can be named, when a holdout can stand there.
        assert.equal(await stopHoldout(), true);
        assert.equal(await stopHoldout(), false);
        assert.equal((await startHoldout({ sector: VILLAGE_OUTSKIRTS[VILLAGE] })).ok, false);
        const named = await startHoldout({ sector: HOLDOUT_SECTORS[0], openMs: 10 * 60_000 });
        assert.equal(named.ok && named.holdout.sector, HOLDOUT_SECTORS[0]);
    });

    it('lets nobody do anything who is not standing in its sector', async () => {
        const holdout = await raise();
        const elsewhere = HOLDOUT_SECTORS.find((sector) => sector !== holdout.sector)!;
        stand('ann', elsewhere);
        for (const action of ['accept', 'assault'] as const) {
            const refused = await act('ann', action, { defence: 'tower' });
            assert.equal(refused.ok, false);
            assert.match((refused as { error: string }).error, new RegExp(`sector ${holdout.sector}`));
        }
        assert.equal((await seen('ann')).holdout!.me.here, false);
        stand('ann', holdout.sector);
        await done('ann', 'accept', { defence: 'tower' });
        await done('ann', 'enter');
        // A step sent from somewhere else is refused; walking away is not.
        stand('ann', elsewhere);
        assert.equal((await act('ann', 'step', { dx: 0, dy: 0 })).ok, false);
        assert.equal((await act('ann', 'abandon')).ok, true);
        // The fights are refused from somewhere else too.
        stand('ben', holdout.sector);
        const begun = await done('ben', 'assault');
        stand('ben', elsewhere);
        await assert.rejects(holdoutFightStart(fightSave('ben'), holdout.sector, begun.assault!.next.sourceId, Date.now()));
        stand('ben', holdout.sector);
        await assert.rejects(holdoutFightStart(fightSave('ben'), elsewhere, begun.assault!.next.sourceId, Date.now()));
    });

    it('counts a whole unseen sabotage double, for everyone', async () => {
        await raise();
        const out = await ghost('ann', 'powder');
        assert.equal(out.sneak?.run.status, 'done');
        assert.equal(out.sneak?.run.rating, 'ghost');
        assert.equal(out.sneak?.live, false);
        assert.equal(out.me.sabotage.powder, HOLDOUT_GHOST_SABOTAGE);
        assert.equal(out.me.attemptsLeft, HOLDOUT_SNEAK_ATTEMPTS - 1);
        assert.equal(out.me.share, HOLDOUT_GHOST_SABOTAGE * HOLDOUT_PAY_PER_SABOTAGE);
        // Another player sees it on the defence, and none of it as their own.
        const other = (await seen('ben')).holdout!;
        assert.equal(other.defences.find((defence) => defence.id === 'powder')!.points, HOLDOUT_GHOST_SABOTAGE);
        assert.equal(other.me.sabotage.powder, 0);
        // The infiltration assignment's own row is never touched.
        assert.equal((await kv.keys('infiltration:*')).length, 0);
        // Nothing is paid while it stands.
        assert.equal(await ryo('ann'), START_RYO);
    });

    it('fells a defence at the threshold, and the next assault is sealed without it', async () => {
        const holdout = await raise();
        // An assault begun while everything stands: its first fight is sealed at the health a fed guard has.
        const begun = await done('cal', 'assault');
        assert.equal(begun.assault!.total, HOLDOUT_GATE_GUARDS + HOLDOUT_TOWER_LOOKOUTS + 1);
        const first = await holdoutFightStart(fightSave('cal'), holdout.sector, begun.assault!.next.sourceId, Date.now());
        assert.deepEqual([first.stage.kind, first.hpShare, first.stage.total], ['gate', HOLDOUT_GUARD_HP_SHARE, HOLDOUT_GATE_GUARDS + HOLDOUT_TOWER_LOOKOUTS + 1]);

        const needed = Math.ceil(HOLDOUT_SABOTAGE_NEEDED / HOLDOUT_GHOST_SABOTAGE);
        assert.ok(needed <= 2, 'this test has two saboteurs');
        for (const defence of ['tower', 'supply', 'powder'] as const) {
            for (const name of ['ann', 'ben'].slice(0, needed)) await ghost(name, defence);
            assert.notEqual((await row()).fallen[defence], null);
        }
        // A defence that has fallen takes no more jobs, and the attempts are spent anyway.
        assert.equal((await act('dee', 'accept', { defence: 'tower' })).ok, false);
        assert.equal((await act('ann', 'accept', { defence: 'tower' })).ok, false);

        const view = (await seen('cal')).holdout!;
        assert.equal(view.defences.every((defence) => !defence.standing && defence.points === HOLDOUT_SABOTAGE_NEEDED), true);
        assert.deepEqual(view.plan, { stages: [...Array(HOLDOUT_GATE_GUARDS).fill({ kind: 'gate', name: 'Stockade Gate Guard' }), { kind: 'boss', name: 'Kurogane, the Holdout Chief' }], bossForms: 2, hungry: true });
        // The fight already sealed is unchanged; the ones after it are built from the holdout as it stands now.
        assert.equal((await holdoutFightStart(fightSave('cal'), holdout.sector, begun.assault!.next.sourceId, Date.now())).hpShare, HOLDOUT_GUARD_HP_SHARE);
        assert.deepEqual(await recordHoldoutFight({ playerName: 'cal', sourceId: begun.assault!.next.sourceId, proofId: 'cal-0', won: true }), { counted: true });
        const second = await holdoutFightStart(fightSave('cal'), holdout.sector, holdoutStageSource(holdout.id, 1, 1), Date.now());
        assert.deepEqual([second.stage.kind, second.hpShare, second.stage.total], ['gate', HOLDOUT_GUARD_HP_SHARE * (1 - HOLDOUT_HUNGRY_HP_CUT), HOLDOUT_GATE_GUARDS + 1]);
        await recordHoldoutFight({ playerName: 'cal', sourceId: holdoutStageSource(holdout.id, 1, 1), proofId: 'cal-1', won: true });
        const chief = await holdoutFightStart(fightSave('cal'), holdout.sector, holdoutStageSource(holdout.id, 1, HOLDOUT_GATE_GUARDS), Date.now());
        assert.deepEqual([chief.stage.kind, chief.hpShare, chief.archetype, chief.challenge], ['boss', 1 - HOLDOUT_HUNGRY_HP_CUT, 'boss', true]);
        assert.equal(chief.bossTransformation?.phases.length, 2);
    });

    it('seals each assault fight in order, scores it once, and gives the chief his forms', async () => {
        const holdout = await raise();
        const begun = await done('ann', 'assault');
        const sourceId = begun.assault!.next.sourceId;
        assert.equal(sourceId, holdoutStageSource(holdout.id, 1, 0));
        // Not a later fight, not another assault, not another holdout's.
        await assert.rejects(holdoutFightStart(fightSave('ann'), holdout.sector, holdoutStageSource(holdout.id, 1, 1), Date.now()));
        await assert.rejects(holdoutFightStart(fightSave('ann'), holdout.sector, holdoutStageSource(holdout.id, 2, 0), Date.now()));
        await assert.rejects(holdoutFightStart(fightSave('ann'), holdout.sector, holdoutStageSource('0123456789abcdef', 1, 0), Date.now()));
        await assert.rejects(holdoutFightStart(fightSave('ben'), holdout.sector, sourceId, Date.now()));
        // A result for a fight that was never started counts for nothing.
        assert.deepEqual(await recordHoldoutFight({ playerName: 'ann', sourceId, proofId: 'early', won: true }), { counted: false });
        await holdoutFightStart(fightSave('ann'), holdout.sector, sourceId, Date.now());
        assert.equal((await seen('ann')).holdout!.assault!.fighting, true);
        assert.deepEqual(await recordHoldoutFight({ playerName: 'ann', sourceId, proofId: 'token-a', won: true }), { counted: true });
        assert.deepEqual(await recordHoldoutFight({ playerName: 'ann', sourceId, proofId: 'token-a', won: true }), { counted: false });
        const after = (await seen('ann')).holdout!;
        assert.deepEqual([after.assault!.index, after.assault!.fighting, after.me.stages], [1, false, 1]);

        // A lost fight ends the assault and starts the wait.
        const next = after.assault!.next.sourceId;
        await holdoutFightStart(fightSave('ann'), holdout.sector, next, Date.now());
        assert.deepEqual(await recordHoldoutFight({ playerName: 'ann', sourceId: next, proofId: 'token-b', won: false }), { counted: true });
        const beaten = (await seen('ann')).holdout!;
        assert.equal(beaten.assault, null);
        assert.ok(beaten.me.assaultLockedMs > 0);
        assert.equal((await act('ann', 'assault')).ok, false);

        // Another player goes all the way: gate, lookouts, then the chief with all three forms.
        const fights = await storm('ben', holdout, 'ben');
        assert.deepEqual(fights.map((fight) => fight.stage.kind), [...Array(HOLDOUT_GATE_GUARDS).fill('gate'), ...Array(HOLDOUT_TOWER_LOOKOUTS).fill('lookout'), 'boss']);
        const chief = fights.at(-1)!;
        assert.equal(chief.hpShare, 1);
        assert.equal(chief.bossTransformation?.phases.length, 3);
        assert.equal(fights[0]!.bossTransformation, undefined);
        const won = (await seen('ben')).holdout!;
        assert.deepEqual([won.assault, won.me.bossWins, won.bossDefeats, won.status], [null, 1, 1, 'standing']);
    });

    it('seals the cellar fight, locks a beaten player out, and holds everyone to the attempt limit', async () => {
        const holdout = await raise();
        await done('ann', 'accept', { defence: 'tower' });
        await done('ann', 'enter');
        // Stand the player on the key-room sentry's round with the rest down, then wait a step.
        const stored = await mine('ann');
        await kv.set('holdout-sneak:ann', { ...stored, job: { ...stored.job!, run: { ...stored.job!.run, pos: stored.job!.run.guards[0]!.pos, guards: stored.job!.run.guards.map((guard) => guard.id === 0 ? guard : { ...guard, down: true }) } } });
        const caught = await done('ann', 'step', { dx: 0, dy: 0 });
        assert.equal(caught.sneak?.run.status, 'fight');
        const sourceId = caught.sneak!.run.fight!.sourceId;
        assert.equal(sourceId, `hsneak-${holdout.id}:0:0`);
        const fight = await holdoutFightStart(fightSave('ann'), holdout.sector, sourceId, Date.now());
        assert.deepEqual([fight.name, fight.stage.kind, fight.bossTransformation], ['The Key-room Sentry', 'sentry', undefined]);
        await assert.rejects(holdoutFightStart(fightSave('ann'), holdout.sector, sourceId.replace(/:0$/, ':1'), Date.now()));
        await assert.rejects(holdoutFightStart(fightSave('ben'), holdout.sector, sourceId, Date.now()));
        assert.deepEqual(await recordHoldoutFight({ playerName: 'ann', sourceId, proofId: 'sentry-a', won: false }), { counted: true });
        assert.deepEqual(await recordHoldoutFight({ playerName: 'ann', sourceId, proofId: 'sentry-a', won: false }), { counted: false });
        const out = (await seen('ann')).holdout!;
        assert.equal(out.sneak?.run.status, 'failed');
        assert.ok(out.me.sneakLockedMs > 0 && out.me.sneakLockedMs <= HOLDOUT_SNEAK_LOCKOUT_MS);
        assert.equal(out.me.sabotage.tower, 0);
        assert.equal((await act('ann', 'accept', { defence: 'tower' })).ok, false);
        // Once the wait is over the rest of the attempts can be used, and no more.
        // (The stored wait is moved into the past: presence is read against the real clock.)
        await kv.set('holdout-sneak:ann', { ...(await mine('ann')), sneakLockedUntil: Date.now() - 1 });
        for (let attempt = 1; attempt < HOLDOUT_SNEAK_ATTEMPTS; attempt += 1) {
            await done('ann', 'accept', { defence: 'tower' });
            await done('ann', 'enter');
            await done('ann', 'abandon');
        }
        const spent = await act('ann', 'accept', { defence: 'tower' });
        assert.equal(spent.ok, false);
        assert.match((spent as { error: string }).error, /every attempt/);
        assert.equal((await mine('ann')).attempts, HOLDOUT_SNEAK_ATTEMPTS);
    });

    it('never sends a player the holdout\'s secret or the seed of their cellars', async () => {
        const holdout = await raise();
        assert.match(holdout.secret, /^[a-f0-9]{32}$/);
        assert.equal('secret' in holdoutPublicRow(holdout), false);
        const replies: unknown[] = [await seen('ann')];
        replies.push((await act('ann', 'accept', { defence: 'powder' })));
        const briefed = await mine('ann');
        const seed = briefed.job!.run.key!;
        assert.match(seed, /^[a-f0-9]{32}$/);
        // The same job cannot be had twice, and another player's is not the same.
        await done('ben', 'accept', { defence: 'powder' });
        assert.notEqual((await mine('ben')).job!.run.key, seed);
        replies.push(await act('ann', 'enter'));
        const route = infilGhostRoute((await mine('ann')).job!.run)!;
        for (const [dx, dy] of route.slice(0, 6)) replies.push(await act('ann', 'step', { dx, dy }));
        replies.push(await seen('ann'), await seen('ben'), await seen('cal'));
        // Caught by a sentry: the fight's id and the fight's start carry nothing of it either.
        const stored = await mine('ann');
        await kv.set('holdout-sneak:ann', { ...stored, job: { ...stored.job!, run: { ...stored.job!.run, pos: stored.job!.run.guards[0]!.pos, guards: stored.job!.run.guards.map((guard) => guard.id === 0 ? guard : { ...guard, down: true }) } } });
        const caught = await done('ann', 'step', { dx: 0, dy: 0 });
        replies.push(caught, await holdoutFightStart(fightSave('ann'), holdout.sector, caught.sneak!.run.fight!.sourceId, Date.now()));
        // And the assault's.
        const begun = await done('cal', 'assault');
        replies.push(begun, await holdoutFightStart(fightSave('cal'), holdout.sector, begun.assault!.next.sourceId, Date.now()));

        const call = async (run: typeof adminHandler, method: string, name: string, body?: unknown, headers: Record<string, string> = {}) => {
            let status = 0; let payload: unknown = null;
            const res = { setHeader() { return res; }, status(code: number) { status = code; return res; }, json(value: unknown) { payload = value; return res; }, end() { return res; } };
            await run({ method, headers: { 'x-player-name': name, ...headers }, query: {}, body } as never, res as never);
            return { status, payload };
        };
        // Nobody who is not a full admin gets the admin page's answer.
        const refused = await call(adminHandler, 'POST', 'ann', { action: 'sneak-seed', player: 'ben' });
        assert.equal(refused.status, 403);
        replies.push(refused);

        const sent = JSON.stringify(replies);
        assert.ok(sent.length > 2_000, 'there is something to search');
        for (const [what, value] of [['the secret', holdout.secret], ['ann\'s seed', seed], ['ben\'s seed', (await mine('ben')).job!.run.key!]] as const) {
            assert.equal(sent.includes(value), false, `${what} is in a reply`);
            assert.equal(sent.includes(value.slice(0, 12)), false, `part of ${what} is in a reply`);
        }
        assert.equal(/"(secret|key|seed)":/.test(sent), false);
        // What is sent of the job names only its walls, and the walls say nothing about the key room.
        assert.match(caught.sneak!.run.id, /^holdout-cellar-\d{1,2}$/);

        // The admin's read is what the play-through test rebuilds the job from.
        const job = await readHoldoutSneakSeed('ben');
        const bens = (await mine('ben')).job!.run;
        assert.deepEqual(job, { id: bens.id, key: bens.key, defence: 'powder', attempt: 0, sector: holdout.sector, run: bens });
        const rebuilt = infilEnter(newInfiltration({ id: job!.id, village: VILLAGE, now: 0, key: job!.key })!, 0);
        assert.ok(rebuilt.ok);
        assert.deepEqual(rebuilt.run.guards, (await mine('ben')).job!.run.guards);
        assert.deepEqual(infilLayout(job!.id, job!.key).key, infilLayout((await mine('ben')).job!.run.id, (await mine('ben')).job!.run.key).key);
        assert.equal(await readHoldoutSneakSeed('dee'), null);
    });

    it('falls for everyone at the last beating of the chief, and pays each player once by what they did', async () => {
        const holdout = await raise();
        await ghost('dee', 'supply');
        const before = (await seen('dee')).holdout!;
        assert.equal(before.me.ryoIfFallen, Math.round(holdoutFullRyo(LEVEL) * HOLDOUT_GHOST_SABOTAGE * HOLDOUT_PAY_PER_SABOTAGE));
        const winners = ['ann', 'ben', 'cal'].slice(0, HOLDOUT_BOSS_DEFEATS_NEEDED);
        assert.equal(winners.length, HOLDOUT_BOSS_DEFEATS_NEEDED, 'this test has three assaulters');
        for (const name of winners) await storm(name, holdout, name);
        const fallen = await row();
        assert.equal(fallen.status, 'fallen');
        // Told once when it was raised and once when it fell.
        assert.equal((await kv.keys('chat:village:*')).length, Object.keys(VILLAGE_OUTSKIRTS).length);

        const stages = HOLDOUT_GATE_GUARDS + HOLDOUT_TOWER_LOOKOUTS + 1;
        const share = Math.min(0.25, stages * HOLDOUT_PAY_PER_STAGE) + HOLDOUT_PAY_BOSS;
        const pay = Math.round(holdoutFullRyo(LEVEL) * share);
        const paid = await seen('ann');
        assert.equal(paid.holdout!.status, 'fallen');
        assert.equal(paid.holdout!.paid?.ryo, pay);
        assert.ok(paid.payout?.character);
        assert.equal(await ryo('ann'), START_RYO + pay);
        const draws = [...merchantResourceDraws(holdout.id, 'ann', Math.max(1, Math.round(HOLDOUT_RESOURCE_DRAWS * share))), ...eventMedallion('world', holdout.id, 'ann')];
        assert.deepEqual(paid.holdout!.paid?.items, draws);
        const pack = (await save('ann'))!.character;
        for (const item of draws) assert.equal(heldUnits(pack, item.itemId), item.count, `${item.itemId} is in the pack`);
        // Looking again pays nothing more.
        const again = await seen('ann');
        assert.equal(again.payout, undefined);
        assert.equal(again.holdout!.paid?.ryo, pay);
        assert.equal(await ryo('ann'), START_RYO + pay);
        // The saboteur who never fought is paid for the sabotage.
        const sneakPay = Math.round(holdoutFullRyo(LEVEL) * HOLDOUT_GHOST_SABOTAGE * HOLDOUT_PAY_PER_SABOTAGE);
        assert.equal((await seen('dee')).holdout!.paid?.ryo, sneakPay);
        assert.equal(await ryo('dee'), START_RYO + sneakPay);
        // It takes nothing more once it has fallen.
        assert.equal((await act('dee', 'assault')).ok, false);
        assert.equal((await act('dee', 'accept', { defence: 'tower' })).ok, false);

        // The next holdout pays whoever never looked, and starts everyone afresh.
        assert.equal(await ryo('ben'), START_RYO);
        const next = await startHoldout();
        assert.equal(next.ok, true);
        assert.equal(await ryo('ben'), START_RYO + pay);
        assert.equal(await ryo('ann'), START_RYO + pay);
        stand('ann', (next as { holdout: Holdout }).holdout.sector);
        const fresh = (await seen('ann')).holdout!;
        assert.deepEqual([fresh.me.stages, fresh.me.bossWins, fresh.me.attemptsLeft, fresh.paid, fresh.bossDefeats], [0, 0, HOLDOUT_SNEAK_ATTEMPTS, null, 0]);
    });

    it('pays a reduced share when the time runs out, and nothing when it is called off', async () => {
        const holdout = await raise();
        await ghost('ann', 'tower');
        const late = holdout.endsAt + 1_000;
        const expired = await seen('ann', late);
        assert.equal(expired.holdout!.status, 'expired');
        const pay = Math.round(holdoutFullRyo(LEVEL) * HOLDOUT_GHOST_SABOTAGE * HOLDOUT_PAY_PER_SABOTAGE * HOLDOUT_TIMEOUT_SHARE);
        assert.equal(expired.holdout!.paid?.ryo, pay);
        assert.equal(await ryo('ann'), START_RYO + pay);
        assert.equal((await seen('ann', late + 5)).payout, undefined);
        assert.equal(await ryo('ann'), START_RYO + pay);
        // One who did nothing is handed nothing, and no receipt is written for it.
        assert.equal((await seen('ben', late)).holdout!.paid, null);
        assert.equal(await ryo('ben'), START_RYO);

        const second = await startHoldout({}, late + 10);
        assert.equal(second.ok, true);
        for (const name of PLAYERS) stand(name, (second as { holdout: Holdout }).holdout.sector);
        await ghost('cal', 'tower');
        assert.equal(await stopHoldout(), true);
        const stopped = (await seen('cal')).holdout!;
        assert.deepEqual([stopped.status, stopped.paid], ['stopped', null]);
        assert.equal(await ryo('cal'), START_RYO);
        assert.equal((await kv.get<Holdout>(HOLDOUT_KEY))!.status, 'stopped');
    });
});
