process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.SESSION_SECRET = 'sleeper-kill-test-secret-32-bytes-long';

import { test, before } from 'node:test';
import assert from 'node:assert/strict';

// The shared sleeper-KO decision (`decideSleeperKo`, committed by the player
// handler AND by NPC merc raids in api/_merc-auto.ts) plus the player handler
// itself. Runs against the isolated in-memory KV.
//
// The settlement tests below used to call a `koSleeperCamp` wrapper that ONLY
// this file called, so a green run proved nothing about either real caller.
// They now call `settleSleeperKo`, exactly what api/_merc-auto.ts calls (minus
// its cooldown gate), and the handler has its own coverage further down.

let kv: typeof import('../_storage.js').kv;
let settleSleeperKo: typeof import('./sleeper-kill.js').settleSleeperKo;
let handler: (req: never, res: never) => Promise<unknown>;
let onlineStore: typeof import('../_realtime/online-store.js').onlineStore;
let issuePlayerToken: typeof import('../_auth.js').issuePlayerToken;
let pvpWinPurse: typeof import('../pvp/_valid-fight.js').pvpWinPurse;
let setSleeperCamp: typeof import('../_realtime/sleeper-camps.js').setSleeperCamp;
let stampPlayerIp: typeof import('../_player-ips.js').stampPlayerIp;
let hasRecentIpOrFpOverlap: typeof import('../_player-ips.js').hasRecentIpOrFpOverlap;
let getSleeperCamp: typeof import('../_realtime/sleeper-camps.js').getSleeperCamp;

before(async () => {
    ({ kv } = await import('../_storage.js'));
    ({ settleSleeperKo } = await import('./sleeper-kill.js'));
    handler = (await import('./sleeper-kill.js')).default as unknown as typeof handler;
    ({ onlineStore } = await import('../_realtime/online-store.js'));
    ({ issuePlayerToken } = await import('../_auth.js'));
    ({ pvpWinPurse } = await import('../pvp/_valid-fight.js'));
    ({ setSleeperCamp, getSleeperCamp } = await import('../_realtime/sleeper-camps.js'));
    ({ stampPlayerIp, hasRecentIpOrFpOverlap } = await import('../_player-ips.js'));
});

/** Exactly what api/_merc-auto.ts calls, minus its cooldown gate. */
function koUnderLock(targetSlug: string, opts: { now?: number; expectSector?: number } = {}) {
    return settleSleeperKo(targetSlug, opts);
}

function seedSave(name: string, sector: number, extra: Record<string, unknown> = {}) {
    return kv.set(`save:${name}`, {
        currentSector: sector,
        character: { name, village: 'Stormveil Village', hp: 400, maxHp: 500, level: 12, ...extra },
    });
}

test('settleSleeperKo: an offline camper in a wild sector is hospitalized, sent to the village, and the camp is cleared', async () => {
    const NOW = 1_800_000_000_000;
    await seedSave('zed', 7);
    await setSleeperCamp({ name: 'zed', displayName: 'Zed', sector: 7, createdAt: NOW - 1000 });

    const r = await koUnderLock('zed', { now: NOW, expectSector: 7 });
    assert.equal(r.status, 200);
    const after = await kv.get<{ currentSector: number; character: Record<string, unknown> }>('save:zed');
    assert.equal(after?.character.hp, 0);
    assert.equal(after?.character.hospitalized, true);
    assert.equal(after?.character.hospitalizedAt, NOW);
    assert.ok(Number(after?.character.hospitalizedUntil) > NOW);
    assert.equal(after?.currentSector, 0, 'relocated to the village → out of the sleeper pool');
    assert.equal(await getSleeperCamp('zed'), null, 'camp cleared');

    // No double hit: the camp is gone, so a second raid (merc tick, other player) is refused.
    const again = await koUnderLock('zed', { now: NOW + 60_000, expectSector: 7 });
    assert.equal(again.status, 409);
});

test('settleSleeperKo: a camp that moved to another sector is refused when the caller pins the sector', async () => {
    await seedSave('mia', 9);
    await setSleeperCamp({ name: 'mia', displayName: 'Mia', sector: 9, createdAt: 1 });
    const r = await koUnderLock('mia', { now: 2, expectSector: 4 });
    assert.equal(r.status, 409);
    const after = await kv.get<{ character: Record<string, unknown> }>('save:mia');
    assert.equal(after?.character.hospitalized, undefined, 'untouched');
});

test('settleSleeperKo: a village / Central logout never becomes a camp, so it cannot be KO\'d', async () => {
    await seedSave('home', 0);
    await setSleeperCamp({ name: 'home', displayName: 'Home', sector: 0, createdAt: 1 }); // store refuses sector < 1
    assert.equal(await getSleeperCamp('home'), null);
    const r = await koUnderLock('home', { now: 2 });
    assert.equal(r.status, 409);
    const after = await kv.get<{ character: Record<string, unknown> }>('save:home');
    assert.equal(after?.character.hp, 400, 'untouched');
});

test('settleSleeperKo: an already-hospitalized camper is not hit twice', async () => {
    await seedSave('down', 5, { hospitalized: true, hospitalizedUntil: Date.now() + 60_000 });
    await setSleeperCamp({ name: 'down', displayName: 'Down', sector: 5, createdAt: 1 });
    const r = await koUnderLock('down', { now: Date.now() });
    assert.equal(r.status, 409);
});

// ── The PLAYER handler: rewards + the notify wiring ──────────────────────────
//
// Everything above settles a KO with no attacker. The handler is the only path
// that PAYS, and it was previously untested end to end: ryo (a quarter of the
// PvP purse inside the daily pair weights), the PvP kill credit, Vanguard
// seals, and the victim notice.

type ResponseOut = { statusCode: number; body: Record<string, unknown> };

async function postKill(attacker: string, target: string, ip = '10.9.0.1'): Promise<ResponseOut> {
    const token = issuePlayerToken(attacker);
    assert.ok(token, 'test session token should be minted');
    const out: ResponseOut = { statusCode: 200, body: {} };
    const res = {
        setHeader: () => res,
        status: (code: number) => { out.statusCode = code; return res; },
        json: (body: Record<string, unknown>) => { out.body = body; return res; },
        end: () => res,
    };
    await handler({
        method: 'POST',
        body: { targetName: target },
        headers: { 'x-player-name': attacker, 'x-player-token': token, 'x-forwarded-for': ip },
        socket: { remoteAddress: ip },
    } as never, res as never);
    return out;
}

/** A fresh sleeping victim in `sector`, and the attacker standing right there. */
async function stage(attacker: string, victim: string, sector: number, victimExtra: Record<string, unknown> = {}) {
    await seedSave(victim, sector, victimExtra);
    await setSleeperCamp({ name: victim, displayName: victim, sector, createdAt: Date.now() - 1000 });
    onlineStore.upsert({ name: attacker, sector, character: null });
}

const charOf = async (name: string) =>
    (await kv.get<{ character: Record<string, unknown> }>(`save:${name}`))?.character ?? {};

test('sleeper-kill handler: pays the base ryo + a PvP kill credit, and tells the victim who did it', async (t) => {
    const { takeOfflineNotices } = await import('./_offline-notices.js');
    const { recentAnnouncements } = await import('../_announce.js');

    // The credit stamps the attacker's elderWinDays row with the UTC day of
    // the save writer's Date.now(), and the check below rebuilds that day from
    // a no-argument `new Date()`. A run that straddles UTC midnight between
    // the credit and the check would expect the next day's row. Freeze Date
    // (Date.now and new Date alike) after the imports above.
    t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
    await seedSave('raiden', 0, { ryo: 1_000, totalPvpKills: 4 });
    await stage('raiden', 'sleepy', 11);

    const out = await postKill('raiden', 'sleepy');
    assert.equal(out.statusCode, 200, JSON.stringify(out.body));
    const reward = out.body.reward as Record<string, unknown>;
    assert.equal(reward.rewardEligible, true);
    assert.equal(reward.target, 'sleepy');

    // A quarter of the live PvP purse at the lower level (both are Lv12), at
    // full pair weight on the pair's first KO of the day.
    const expected = Math.floor(0.25 * pvpWinPurse({ lMin: 12, sector: 11 }));
    assert.ok(expected > 0);
    assert.equal(reward.ryo, expected, 'first win against this opponent pays in full');
    assert.equal(reward.xp, 0, 'character XP is retired — a sleeper KO grants no stat growth');

    const attacker = await charOf('raiden');
    assert.equal(attacker.ryo, 1_000 + expected, 'the ryo landed on the committed save');
    assert.equal(attacker.totalPvpKills, 5, 'PvP kill credit is applied server-side');
    assert.deepEqual(attacker.elderWinDays, [{ day: new Date().toISOString().slice(0, 10), village: 'stormveilvillage', pvp: 1, pve: 0 }]);
    assert.equal(attacker.monthlyPvpKills, 1);
    assert.equal(typeof attacker.pvpKillMonth, 'string');

    // The victim is settled exactly as the shared path settles them.
    const victim = await charOf('sleepy');
    assert.equal(victim.hp, 0);
    assert.equal(victim.hospitalized, true);
    assert.equal(await getSleeperCamp('sleepy'), null);

    // notifySleeperKill wiring — the one thing a KO owes the offline victim.
    const notices = await takeOfflineNotices('sleepy');
    assert.equal(notices.length, 1, JSON.stringify(notices));
    assert.equal(notices[0].kind, 'sleeper-kill');
    assert.equal(notices[0].by, 'raiden');
    assert.equal(notices[0].sector, 11, 'the notice names the sector the camp was in');
    const post = (await recentAnnouncements(50)).find((a) => a.type === 'sleeper_kill' && a.player === 'raiden');
    assert.ok(post, 'the world feed heard about it');
    assert.equal(post.importance, 'low');
});

test('sleeper-kill handler: returns the bumped save version so the attacker can adopt it', async () => {
    // A server credit that bumps _saveVersion without handing it back leaves the
    // open tab on the old version: its next autosave 409s and has to refetch. The
    // credit was never lost, but the round trip is avoidable — every other credit
    // endpoint returns the version, and this one now does too.
    await seedSave('kiyo', 0, { ryo: 0 });
    await stage('kiyo', 'dozer', 9);

    const before = Number((await kv.get<Record<string, unknown>>('save:kiyo'))?._saveVersion ?? 0);
    const out = await postKill('kiyo', 'dozer');
    assert.equal(out.statusCode, 200, JSON.stringify(out.body));

    const stored = Number((await kv.get<Record<string, unknown>>('save:kiyo'))?._saveVersion ?? 0);
    assert.ok(stored > before, 'the credit must bump the stored version (bumpSaveVersion contract)');
    assert.equal(out.body._saveVersion, stored,
        'the response must carry the version that actually landed on the save');
});

test('sleeper-kill handler: the attacker keeps the recovery earned since their last save', async () => {
    // The raw credit write fenced the attacker's regeneration cursor and erased
    // every point of HP, chakra and stamina recovered since their last save.
    const at = Date.now() - 30_000;
    await kv.set('save:restful', {
        _saveVersion: 1, _saveAt: at, _regenAt: at, currentSector: 0,
        character: {
            name: 'restful', village: 'Stormveil Village', level: 12, ryo: 0,
            hp: 10, maxHp: 100, chakra: 20, maxChakra: 100, stamina: 0, maxStamina: 100,
        },
    });
    await stage('restful', 'snoozer', 8);
    const out = await postKill('restful', 'snoozer', '10.9.0.5');
    assert.equal(out.statusCode, 200, JSON.stringify(out.body));
    const attacker = await charOf('restful');
    assert.ok(Number(attacker.hp) >= 40, `hp ${attacker.hp} lost the idle recovery`);
    assert.ok(Number(attacker.chakra) >= 50, `chakra ${attacker.chakra} lost the idle recovery`);
    assert.ok(Number(attacker.stamina) >= 30, `stamina ${attacker.stamina} lost the idle recovery`);
});

test('sleeper-kill handler: reserves the pair before save writes and keeps a failed credit conservative', async (t) => {
    t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
    const day = new Date().toISOString().slice(0, 10);
    await seedSave('stalker', 0, { ryo: 0 });
    await stage('stalker', 'quarry', 6);
    // The KO commits first; then the attacker's credit write fails.
    const original = kv.compareSet;
    kv.compareSet = async (key, expected, value, options) => {
        if (key === 'save:stalker') throw new Error('attacker-write-down');
        return original.call(kv, key, expected, value, options);
    };
    let failed: ResponseOut;
    try {
        failed = await postKill('stalker', 'quarry', '10.9.0.6');
    } finally {
        kv.compareSet = original;
    }
    assert.equal(failed.statusCode, 500, JSON.stringify(failed.body));
    assert.equal((await charOf('quarry')).hospitalized, true, 'the KO landed, as before');
    assert.equal(await kv.get(`pvp:pair:quarry:stalker:${day}`), 1,
        'an unpaid reservation stays durable instead of allowing another full-credit attempt');

    await stage('stalker', 'prey', 6);
    const ok = await postKill('stalker', 'prey', '10.9.0.7');
    assert.equal(ok.statusCode, 200, JSON.stringify(ok.body));
    assert.equal(Number(await kv.get(`pvp:pair:prey:stalker:${day}`)), 1, 'a clean kill counts exactly once');
});

test('sleeper-kill handler: collects the head bounty, once, and clears it from the board', async () => {
    // A bounty is "kill this player, collect" — and a sleeping-camp KO is a real
    // kill (it hospitalizes them and books a PvP kill credit). It just has no
    // PvpSession, so it could never reach api/pvp/bounty.ts's session-keyed
    // claim route, and the hunter got nothing.
    const BOUNTY_KEY = 'pvp:bounties';
    await kv.set(BOUNTY_KEY, { bounties: [{ target: 'napper', amount: 25_000, contributors: ['someone'], updatedAt: Date.now() }] });

    await seedSave('hunter', 0, { ryo: 500 });
    await stage('hunter', 'napper', 8);
    const before = Number((await charOf('hunter')).ryo);

    const out = await postKill('hunter', 'napper');
    assert.equal(out.statusCode, 200, JSON.stringify(out.body));
    const reward = out.body.reward as Record<string, unknown>;
    assert.equal(reward.bounty, 25_000, 'the head bounty must be paid to the hunter');

    const hunter = await charOf('hunter');
    const baseRyo = Number(reward.ryo);
    assert.equal(hunter.ryo, before + baseRyo + 25_000, 'base ryo AND the bounty land on the committed save');
    const returned = out.body.character as Record<string, unknown>;
    assert.equal(Number(returned.ryo), Number(hunter.ryo),
        'the returned character must match what was persisted, or the client paints a stale balance');

    // The pool pays ONCE: claimBounty removes the head under the board lock.
    const board = await kv.get<{ bounties: unknown[] }>(BOUNTY_KEY);
    assert.deepEqual(board?.bounties, [], 'the claimed head must leave the board');
});

test('sleeper-kill handler: an ineligible (same-device) KO leaves the bounty for a real hunter', async () => {
    const BOUNTY_KEY = 'pvp:bounties';
    await kv.set(BOUNTY_KEY, { bounties: [{ target: 'dozy', amount: 9_000, contributors: ['x'], updatedAt: Date.now() }] });

    await seedSave('altfarm', 0, { ryo: 0 });
    await stage('altfarm', 'dozy', 6);
    // The victim must have been SEEN on that address for the overlap to exist —
    // seeding only the attacker's request IP proves nothing about a shared device.
    const sharedIp = '86.123.45.67';
    await stampPlayerIp({ headers: { 'x-forwarded-for': sharedIp }, socket: { remoteAddress: sharedIp } }, 'dozy');
    await stampPlayerIp({ headers: { 'x-forwarded-for': sharedIp }, socket: { remoteAddress: sharedIp } }, 'altfarm');
    assert.equal(await hasRecentIpOrFpOverlap('altfarm', 'dozy'), true, 'test setup: the two must look same-device');

    const out = await postKill('altfarm', 'dozy', sharedIp);
    assert.equal(out.statusCode, 200, JSON.stringify(out.body));
    assert.equal((out.body.reward as Record<string, unknown>).rewardEligible, false, 'the KO must be ruled ineligible');
    assert.equal((out.body.reward as Record<string, unknown>).bounty, 0, 'an ineligible KO pays no bounty');

    const board = await kv.get<{ bounties: { amount: number }[] }>(BOUNTY_KEY);
    assert.equal(board?.bounties.length, 1, 'an alt-farmed KO must not drain the pool');
    assert.equal(board?.bounties[0].amount, 9_000);
});

test('sleeper-kill handler: repeat kills on the SAME victim taper by the daily pair weights', async (t) => {
    t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
    await seedSave('kaido', 0, { ryo: 0 });

    const ryoAfter: number[] = [];
    for (let i = 0; i < 3; i++) {
        t.mock.timers.tick(1); // Each new logout has a distinct server camp identity.
        await stage('kaido', 'mark', 14);
        const out = await postKill('kaido', 'mark', '10.9.0.2');
        assert.equal(out.statusCode, 200, JSON.stringify(out.body));
        ryoAfter.push(Number((out.body.reward as Record<string, unknown>).ryo));
    }

    const base = pvpWinPurse({ lMin: 12, sector: 14 });
    assert.deepEqual(ryoAfter, [1, 1, 0.5].map((w) => Math.floor(0.25 * base * w)));
    assert.ok(ryoAfter[2] < ryoAfter[0], 'the third win in the window pays less than the first');
    assert.equal(await charOf('kaido').then((c) => c.ryo), ryoAfter.reduce((a, b) => a + b, 0));
    assert.equal(await charOf('kaido').then((c) => c.totalPvpKills), 3);
});

test('sleeper-kill handler: a target under 72 h old pays no ryo, and the KO still counts', async () => {
    await seedSave('freshhunter', 0, { ryo: 0, totalPvpKills: 0 });
    await stage('freshhunter', 'newbie', 7, { createdAt: Date.now() - 71 * 3_600_000 });
    const out = await postKill('freshhunter', 'newbie', '10.9.0.10');
    assert.equal(out.statusCode, 200, JSON.stringify(out.body));
    assert.equal((out.body.reward as Record<string, unknown>).ryo, 0, 'a too-young target pays nothing');
    const hunter = await charOf('freshhunter');
    assert.equal(hunter.ryo, 0);
    assert.equal(hunter.totalPvpKills, 1, 'the KO is still a PvP kill credit');
    assert.equal((await charOf('newbie')).hospitalized, true);
});

test('sleeper-kill handler: a contributor cannot collect the bounty they funded (I-14)', async () => {
    const BOUNTY_KEY = 'pvp:bounties';
    await kv.set(BOUNTY_KEY, { bounties: [{ target: 'funded', amount: 4_000, contributors: ['patron'], updatedAt: Date.now() }] });
    await seedSave('patron', 0, { ryo: 0 });
    await stage('patron', 'funded', 8);
    const out = await postKill('patron', 'funded', '10.9.0.11');
    assert.equal(out.statusCode, 200, JSON.stringify(out.body));
    assert.equal((out.body.reward as Record<string, unknown>).bounty, 0, 'the patron is paid no bounty');
    const board = await kv.get<{ bounties: { target: string; amount: number }[] }>(BOUNTY_KEY);
    assert.equal(board?.bounties.length, 1, 'the head stays on the board for another hunter');
    assert.equal(board?.bounties[0].amount, 4_000);
});

test('sleeper-kill handler: a Vanguard attacker banks capped Honor Seals; anyone else banks none', async () => {
    await seedSave('vanya', 0, { profession: 'vanguard', professionRank: 3, professionXp: 0, honorSeals: 2 });
    await stage('vanya', 'dozer', 8, { createdAt: 1 }); // old enough to pay

    const out = await postKill('vanya', 'dozer', '10.9.0.3');
    assert.equal(out.statusCode, 200, JSON.stringify(out.body));
    const seals = Number((out.body.reward as Record<string, unknown>).seals);
    assert.ok(seals > 0, 'a ranked Vanguard earns seals from a sleeper KO');

    const vanya = await charOf('vanya');
    assert.equal(vanya.honorSeals, 2 + seals, 'seals are added, never overwritten');
    assert.equal((vanya.dailyHonorSealsByTarget as Record<string, number>)?.dozer, seals, 'the per-target daily ledger is stamped');
    assert.equal(vanya.dailyHonorSealsEarned, seals);
    assert.equal(typeof vanya.vanguardDailyResetDate, 'string');
    assert.ok(Number(vanya.professionXp) > 0, 'profession XP advanced');

    // A non-Vanguard attacker takes the ryo and the kill, and nothing else.
    await seedSave('plainjo', 0, { profession: 'medic', honorSeals: 0 });
    await stage('plainjo', 'napper', 8, { createdAt: 1 });
    const plain = await postKill('plainjo', 'napper', '10.9.0.4');
    assert.equal(plain.statusCode, 200, JSON.stringify(plain.body));
    assert.equal((plain.body.reward as Record<string, unknown>).seals, 0);
    assert.equal((await charOf('plainjo')).honorSeals, 0);
});

test('sleeper-kill handler: reward credit does not restore a shield spent by the attack', async () => {
    const shieldUntil = Date.now() + 120_000;
    await seedSave('shieldedhunter', 0, { ryo: 0, pvpShieldUntil: shieldUntil });
    await stage('shieldedhunter', 'dozer', 8);

    const out = await postKill('shieldedhunter', 'dozer', '10.9.0.8');
    assert.equal(out.statusCode, 200, JSON.stringify(out.body));
    assert.equal((out.body.character as Record<string, unknown>).pvpShieldUntil, 0);
    assert.equal((await charOf('shieldedhunter')).pvpShieldUntil, 0, 'persisted credit keeps the shield cleared');
});

test('sleeper-kill handler: an attacker standing in a DIFFERENT sector is refused, and nothing is paid', async () => {
    await seedSave('faraway', 0, { ryo: 500 });
    await seedSave('elsewhere', 6);
    await setSleeperCamp({ name: 'elsewhere', displayName: 'Elsewhere', sector: 6, createdAt: Date.now() - 1000 });
    onlineStore.upsert({ name: 'faraway', sector: 2, character: null });

    const out = await postKill('faraway', 'elsewhere', '10.9.0.5');
    assert.equal(out.statusCode, 409);
    assert.match(String(out.body.error), /no longer in your sector/i);
    assert.equal((await charOf('faraway')).ryo, 500, 'no ryo minted on a refused KO');
    assert.equal((await charOf('elsewhere')).hospitalized, undefined, 'the victim is untouched');
});

// ── Offline notices: the victim must learn WHO knocked them out ──────────────

test('notifySleeperKill: queues a sleeper-kill notice for the victim and a low-importance world announcement', async () => {
    const { notifySleeperKill } = await import('./sleeper-kill.js');
    const { takeOfflineNotices } = await import('./_offline-notices.js');
    const { recentAnnouncements } = await import('../_announce.js');

    await notifySleeperKill({ attackerName: 'Raiden', victimSlug: 'zed', victimName: 'Zed', sector: 17, now: 4242 });

    const notices = await takeOfflineNotices('zed');
    assert.deepEqual(notices, [{ kind: 'sleeper-kill', by: 'Raiden', sector: 17, at: 4242 }]);

    const feed = await recentAnnouncements(50);
    const post = feed.find((a) => a.type === 'sleeper_kill' && a.player === 'Raiden');
    assert.ok(post, 'announcement posted');
    assert.equal(post.importance, 'low');
    assert.equal(post.title, 'Camp Ambushed');
    assert.equal(post.message, "Raiden ambushed Zed's camp in Sector 17.");
});

test('sleeper-kill handler: Vanguard XP from repeat KOs on one target follows the pair weights (I-17)', async (t) => {
    // Needs A-pvp-ranked handoff 1 (the sleeper KO priced by the unordered daily
    // pair counter, with Vanguard XP scaled by the same factor). A rank-2 Vanguard
    // earns 1 seal a KO, so three KOs stay inside the 3-per-target seal cap and
    // only the XP factor moves: vanguardXpForLevel(12) = 100, x 1.1 at rank 2 =
    // 110, weights 1 / 1 / 0.5 (it was 110 every time).
    t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
    await seedSave('pairvan', 0, { profession: 'vanguard', professionRank: 2, professionXp: 100, honorSeals: 0 });
    for (let i = 0; i < 3; i++) {
        t.mock.timers.tick(1); // Each new logout has a distinct server camp identity.
        await stage('pairvan', 'pairmark', 10, { createdAt: 1 });
        const out = await postKill('pairvan', 'pairmark', '10.9.0.9');
        assert.equal(out.statusCode, 200, JSON.stringify(out.body));
    }
    const vanguard = await charOf('pairvan');
    assert.equal(vanguard.honorSeals, 3, 'seals keep their own caps');
    assert.equal(vanguard.professionXp, 100 + 110 + 110 + 55);
});

test('raidSleeperCamp (NPC merc raid): a successful raid leaves a merc-raid notice naming the raiding village', async () => {
    const { raidSleeperCamp } = await import('../_merc-auto.js');
    const { takeOfflineNotices } = await import('./_offline-notices.js');
    const NOW = 1_800_000_100_000;
    await seedSave('raided', 9);
    await setSleeperCamp({ name: 'raided', displayName: 'Raided', sector: 9, createdAt: NOW - 1000 });

    assert.equal(await raidSleeperCamp({ targetPlayer: 'raided', sector: 9, now: NOW, attackerVillage: 'Frostfang' }), true);
    const after = await kv.get<{ character: Record<string, unknown> }>('save:raided');
    assert.equal(after?.character.hospitalized, true);

    const notices = await takeOfflineNotices('raided');
    assert.deepEqual(notices, [{ kind: 'merc-raid', by: 'Frostfang mercenaries', village: 'Frostfang', sector: 9, at: NOW }]);

    // A refused raid (camp gone) leaves no notice.
    assert.equal(await raidSleeperCamp({ targetPlayer: 'raided', sector: 9, now: NOW + 1, attackerVillage: 'Frostfang' }), false);
    assert.deepEqual(await takeOfflineNotices('raided'), []);
});


test('sleeper-kill handler: a lost pair commit reply retries the same legitimate reward weight', async (t) => {
    t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
    const day = new Date().toISOString().slice(0, 10);
    await seedSave('retrycamphunter', 0, { ryo: 0 });
    await stage('retrycamphunter', 'retrycampvictim', 6);
    const counterKey = 'pvp:pair:retrycamphunter:retrycampvictim:' + day;
    await kv.set(counterKey, 2);
    const commit = kv.compareSetMany!.bind(kv);
    let loseReply = true;
    t.mock.method(kv as typeof kv & { compareSetMany: NonNullable<typeof kv.compareSetMany> }, 'compareSetMany', async (ops: Parameters<NonNullable<typeof kv.compareSetMany>>[0]) => {
        const landed = await commit(ops);
        if (landed && loseReply && ops.some(op => op.key === counterKey)) {
            loseReply = false;
            throw new Error('lost pair commit acknowledgement');
        }
        return landed;
    });
    const failed = await postKill('retrycamphunter', 'retrycampvictim', '10.9.8.1');
    assert.equal(failed.statusCode, 503, JSON.stringify(failed.body));
    assert.equal((await charOf('retrycampvictim')).hospitalized, undefined, 'neither save moved before eligibility was confirmed');
    assert.equal((await charOf('retrycamphunter')).ryo, 0);
    assert.ok(await getSleeperCamp('retrycampvictim'), 'the same camp is still available for retry');
    assert.equal(await kv.get(counterKey), 3, 'counter and slot committed together despite the lost reply');
    const level = Math.min(Number((await charOf('retrycamphunter')).level), Number((await charOf('retrycampvictim')).level));
    const retried = await postKill('retrycamphunter', 'retrycampvictim', '10.9.8.2');
    assert.equal(retried.statusCode, 200, JSON.stringify(retried.body));
    const reward = retried.body.reward as Record<string, unknown>;
    assert.equal(reward.ryo, Math.floor(0.25 * pvpWinPurse({ lMin: level }) * 0.5));
    assert.equal(await kv.get(counterKey), 3, 'retry must keep ordinal three, not consume ordinal four');
    const balance = Number((await charOf('retrycamphunter')).ryo);
    const replay = await postKill('retrycamphunter', 'retrycampvictim', '10.9.8.3');
    assert.notEqual(replay.statusCode, 200, 'a committed KO cannot be paid again');
    assert.equal((await charOf('retrycamphunter')).ryo, balance);
});

test('sleeper bounty reply reflects an intervening save under the final payout version', async (t) => {
    const { mutatePlayerSave } = await import('../save/_mutate-player-save.js');
    const board = 'pvp:bounties';
    await kv.set(board, { bounties: [{ target: 'dormant', amount: 9_000, contributors: ['ridge'], updatedAt: Date.now() }] });
    await seedSave('sentry', 0, { ryo: 7_000, honorSeals: 3 });
    await stage('sentry', 'dormant', 8);
    const read = kv.get.bind(kv);
    let intervened = false;
    // Bounties take a separate lock after the KO releases the attacker's save.
    t.mock.method(kv, 'get', async (key: string) => {
        if (key === board && !intervened) {
            intervened = true;
            const changed = await mutatePlayerSave('sentry', ({ character }) => ({
                ok: true, character: { ...character, ryo: Number(character.ryo) - 731, honorSeals: 5 }, value: null,
            }));
            assert.ok(changed.ok);
        }
        return read(key);
    });
    const out = await postKill('sentry', 'dormant', '10.9.0.75');
    assert.equal(out.statusCode, 200);
    assert.equal(intervened, true);
    const stored = await read<{ character: Record<string, unknown>; _saveVersion: number }>('save:sentry');
    const reward = out.body.reward as Record<string, number>;
    assert.equal(reward.bounty, 9_000);
    assert.equal(stored?.character.ryo, 7_000 + reward.ryo - 731 + 9_000);
    assert.equal(out.body._saveVersion, stored?._saveVersion);
    const shown = out.body.character as Record<string, unknown>;
    assert.equal(shown.ryo, stored?.character.ryo);
    assert.equal(shown.honorSeals, 5);
});
