import assert from 'node:assert/strict';
import { before, beforeEach, describe, it } from 'node:test';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.SESSION_SECRET = 'coast-rematch-test-secret';

import { clanRecordKey } from '../_utils.js';
import { SAVE_DEBIT_SAGAS } from '../_save-debit-kinds.js';
import { SaveDebitRefusal } from '../_save-debit-saga.js';
import { countOwned } from '../craft/_forge.js';
import { readClanRivalRow, recordClanBeatenBy } from '../clan/_clan-rival.js';
import { buildWorldAiFightSpec, cleanWorldAiFightRequest } from '../missions/_world-ai-fight.js';
import {
    COAST_REMATCH_SUPPLY_SAGA, coastRematchDecidesBanner, coastRematchSectorFor, coastRematchSectorsFor, coastRematchViews, openCoastRematchForRun,
    readCoastRematch, recordCoastRematchWin, settleCoastRematch, settleDueCoastRematches, supplyCoastRematchDepot,
} from './_rematch.js';
import { COAST_REMATCH_FIBER, COAST_REMATCH_NOTICE_MS, COAST_REMATCH_OPEN_MS, coastRematchFightSource } from '../../shared/coast-rematch.js';

/*
 * The coast rematch: Avenge the Clan against a clan that took coast land. The
 * rival row, the depots' window, both sides' marks, the fiber delivery and the
 * banner at the close, against the in-memory store.
 */

const HOUR = 60 * 60_000;
const T0 = 1_800_000_000_000;
const STRAND = 102;
const FIBER = 'gather-binding-fiber';
const OPEN = T0 + COAST_REMATCH_NOTICE_MS + HOUR;
const CLOSED = T0 + COAST_REMATCH_NOTICE_MS + COAST_REMATCH_OPEN_MS + HOUR;

let kv: typeof import('../_storage.js').kv;
before(async () => { ({ kv } = await import('../_storage.js')); });
beforeEach(async () => {
    for (const pattern of ['coast:*', 'clan-rival:*', 'clan:*', 'save:*', 'lock:*', 'economy-tx:*', 'ratelimit:*']) {
        const keys = await kv.keys(pattern);
        if (keys.length) await kv.del(...keys);
    }
});

async function player(name: string, clan: string | null, fiber = 0) {
    await kv.set(`save:${name}`, {
        _saveVersion: 1, currentSector: STRAND,
        character: { name, level: 80, clan, hp: 100, maxHp: 100, chakra: 100, maxChakra: 100, stamina: 100, maxStamina: 100, ryo: 0, inventory: [], itemStacks: fiber ? [{ itemId: FIBER, count: fiber }] : [] },
    });
}
async function clan(name: string, members: string[]) {
    await kv.set(clanRecordKey(name), { name, founderName: members[0], createdAt: 1_000, members: members.map((member) => ({ name: member, joinedAt: 1_000 })), roleOverrides: {} });
    for (const member of members) await player(member, name, 12);
}
/** Saltborn took Strand from Tidewatch, and Tidewatch picked Avenge the Clan. */
async function rematch(runId = 'cobj-avenge-1') {
    await clan('Tidewatch', ['tide-1', 'tide-2']);
    await clan('Saltborn', ['salt-1', 'salt-2']);
    await player('outsider', 'Reedwake', 12);
    assert.equal(await recordClanBeatenBy('Tidewatch', 'Saltborn', T0 - HOUR, 'land', T0, STRAND), true);
    const opened = await openCoastRematchForRun({ runId, clan: 'Tidewatch', rival: 'Saltborn' }, T0);
    assert.ok(opened, 'a rematch opens');
    return opened!;
}
const fightSpec = async (name: string, rematchId: string, depot: number, now: number) => {
    const save = (await kv.get<Record<string, unknown>>(`save:${name}`))!;
    const request = cleanWorldAiFightRequest({ kind: 'coast-rematch', sourceId: coastRematchFightSource(rematchId, depot), sector: STRAND })!;
    return buildWorldAiFightSpec({ playerName: name, request, save, now });
};
const win = (name: string, rematchId: string, depot: number, token: string, now = OPEN) =>
    recordCoastRematchWin({ playerName: name, sourceId: coastRematchFightSource(rematchId, depot), proofId: token, now });

describe('the coast rematch', () => {
    it('opens once per Avenge run, a day after notice, on the sector that was taken, and tells both clans', async () => {
        const row = await rematch();
        assert.equal((await readClanRivalRow('Tidewatch', T0))?.coastSector, STRAND);
        assert.deepEqual([row.sector, row.raiders.clan, row.holders.clan, row.opensAt, row.closesAt],
            [STRAND, 'Tidewatch', 'Saltborn', T0 + COAST_REMATCH_NOTICE_MS, T0 + COAST_REMATCH_NOTICE_MS + COAST_REMATCH_OPEN_MS]);
        assert.equal(await openCoastRematchForRun({ runId: 'cobj-avenge-1', clan: 'Tidewatch', rival: 'Saltborn' }, T0 + 1), null, 'a retried pick opens nothing more');
        assert.equal(await coastRematchDecidesBanner('cobj-avenge-1'), true);
        assert.equal(await coastRematchDecidesBanner('cobj-other'), false);
        for (const name of ['Tidewatch', 'Saltborn']) {
            const notices = (await kv.get<{ notices: Array<{ id: string }> }>(clanRecordKey(name)))!.notices;
            assert.equal(notices[0]!.id, `coast-rematch:${row.id}`);
        }
        assert.equal(await coastRematchSectorFor('Saltborn', T0), STRAND, 'the holders see the depots on their map');
        assert.equal(await coastRematchSectorFor('Reedwake', T0), null);
    });

    it('opens nothing for a rival from a clan war, or for a run against another clan', async () => {
        await clan('Tidewatch', ['tide-1']);
        await recordClanBeatenBy('Tidewatch', 'Saltborn', T0 - HOUR, 'war', T0);
        assert.equal(await openCoastRematchForRun({ runId: 'cobj-war', clan: 'Tidewatch', rival: 'Saltborn' }, T0), null);
        await recordClanBeatenBy('Tidewatch', 'Saltborn', T0 - 1, 'land', T0, STRAND);
        assert.equal(await openCoastRematchForRun({ runId: 'cobj-x', clan: 'Tidewatch', rival: 'Reedwake' }, T0), null);
        assert.equal(await openCoastRematchForRun({ runId: 'cobj-y', clan: 'Tidewatch' }, T0), null);
    });

    it('depot fights: only the two clans, only while open, the raiders against the guard, the holders after supplying', async () => {
        const row = await rematch();
        await assert.rejects(fightSpec('tide-1', row.id, 0, T0 + HOUR), /not open yet/);
        const raid = await fightSpec('tide-1', row.id, 0, OPEN);
        assert.deepEqual([raid.context.kind, raid.context.displayName], ['coast-rematch', 'Saltborn Depot Guard']);
        await assert.rejects(fightSpec('salt-1', row.id, 0, OPEN), new RegExp(`Deliver ${COAST_REMATCH_FIBER} binding fiber`));
        await assert.rejects(fightSpec('outsider', row.id, 0, OPEN), /between two other clans/);
        await assert.rejects(fightSpec('tide-1', row.id, 0, CLOSED), /over/);
        assert.equal(cleanWorldAiFightRequest({ kind: 'coast-rematch', sourceId: coastRematchFightSource(row.id, 0), sector: 5 }), null, 'never on the home map');
    });

    it('a refused clan listing leaves no hidden rematch or banner decision, and a retry opens once', async () => {
        await clan('Tidewatch', ['tide-1']);
        await clan('Saltborn', ['salt-1']);
        await recordClanBeatenBy('Tidewatch', 'Saltborn', T0 - HOUR, 'land', T0, STRAND);
        const run = { runId: 'cobj-refused', clan: 'Tidewatch', rival: 'Saltborn' };
        const blocked = 'coast:rematch-clan:saltborn';
        const set = kv.set, cas = kv.compareSet;
        let refused = 0;
        kv.set = async (key, value, opts) => {
            if (key === blocked) { refused++; return null; }
            return set(key, value, opts);
        };
        kv.compareSet = async (key, expected, value, opts) => {
            if (key === blocked) { refused++; return false; }
            return cas(key, expected, value, opts);
        };
        try {
            const opened = await openCoastRematchForRun(run, T0);
            assert.ok(refused > 0);
            assert.equal(opened, null);
            assert.equal(await coastRematchDecidesBanner(run.runId), false);
            assert.deepEqual(await kv.keys('coast:rematch*'), []);
        } finally { kv.set = set; kv.compareSet = cas; }
        const opened = await Promise.all([openCoastRematchForRun(run, T0), openCoastRematchForRun(run, T0)]);
        assert.equal(opened.filter(Boolean).length, 1);
        const id = opened.find(Boolean)!.id;
        for (const name of ['salt-1', 'tide-1']) {
            assert.deepEqual((await coastRematchViews(name, OPEN)).map(view => view.id), [id]);
        }
        assert.deepEqual(await settleDueCoastRematches(CLOSED), [id]);
    });

    it('reports every active sector once when several rivals have overlapping windows', async () => {
        await rematch();
        for (const [clanName, sector] of [['Reedwake', 103], ['Harbor', STRAND]] as const) {
            await clan(clanName, [clanName.toLowerCase() + '-1']);
            await recordClanBeatenBy(clanName, 'Saltborn', T0 - HOUR, 'land', T0, sector);
            assert.ok(await openCoastRematchForRun({ runId: 'cobj-' + clanName, clan: clanName, rival: 'Saltborn' }, T0 + HOUR * 2));
        }
        assert.deepEqual(await coastRematchSectorsFor('Saltborn', OPEN), [STRAND, 103]);
        assert.deepEqual(await coastRematchSectorsFor('Tidewatch', OPEN), [STRAND]);
        assert.deepEqual(await coastRematchSectorsFor('Saltborn', CLOSED), [103, STRAND]);
        assert.deepEqual(await coastRematchSectorsFor('Saltborn', CLOSED + HOUR), []);
        assert.deepEqual(await coastRematchSectorsFor('', OPEN), []);
    });

    it('both clans can still act after the other scores at a depot, in either order', async () => {
        const row = await rematch();
        for (const depot of [0, 1]) {
            const raid = async () => {
                await fightSpec('tide-1', row.id, depot, OPEN);
                assert.equal((await win('tide-1', row.id, depot, 'raid-' + depot)).counted, true);
            };
            if (depot === 0) await raid();
            await supplyCoastRematchDepot({
                playerName: 'salt-' + (depot + 1), rematchId: row.id, depot,
                requestId: 'depot-both-sides-' + depot, now: OPEN,
            });
            await fightSpec('salt-1', row.id, depot, OPEN);
            assert.equal((await win('salt-1', row.id, depot, 'hold-' + depot)).counted, true);
            if (depot === 1) await raid();
            assert.equal((await win('tide-2', row.id, depot, 'other-raid-' + depot)).reason, 'taken');
            assert.equal((await win('salt-2', row.id, depot, 'other-hold-' + depot)).reason, 'defended');
        }
        const [result] = await coastRematchViews('tide-1', CLOSED);
        assert.deepEqual([result!.raidMarks, result!.defenseMarks, result!.winner], [2, 2, 'holders']);
    });

    it('a depot keeps only its first raid mark, and a fight token scores once', async () => {
        const row = await rematch();
        assert.deepEqual(await win('tide-1', row.id, 0, 'fight-a', T0 + HOUR), { counted: false, reason: 'closed' }, 'not before the depots open');
        assert.deepEqual(await win('tide-1', row.id, 0, 'fight-a'), { counted: true, side: 'raiders' });
        assert.equal((await win('tide-1', row.id, 0, 'fight-a')).reason, 'replayed');
        assert.equal((await win('tide-2', row.id, 0, 'fight-b')).reason, 'taken');
        await assert.rejects(fightSpec('tide-2', row.id, 0, OPEN), /already taken this depot/);
        assert.equal((await win('outsider', row.id, 1, 'fight-c')).reason, 'not-in-rematch');
        assert.equal((await win('salt-1', row.id, 1, 'fight-d')).reason, 'unsupplied', 'the ambush needs the fiber first');
    });

    it('Hold Your Ground: a holder delivers fiber once per depot, retry-safe, then the ambush win is the defense mark', async () => {
        const row = await rematch();
        assert.ok(SAVE_DEBIT_SAGAS[COAST_REMATCH_SUPPLY_SAGA.kind], 'the saga is registered for admin reconciliation');
        await assert.rejects(supplyCoastRematchDepot({ playerName: 'salt-1', rematchId: row.id, depot: 1, requestId: 'rematch-supply-0001', now: T0 + HOUR }), /not open yet/);
        await assert.rejects(supplyCoastRematchDepot({ playerName: 'tide-1', rematchId: row.id, depot: 1, requestId: 'rematch-supply-0002', now: OPEN }), /Only Saltborn supplies/);
        const supplied = await supplyCoastRematchDepot({ playerName: 'salt-1', rematchId: row.id, depot: 1, requestId: 'rematch-supply-0003', now: OPEN });
        assert.equal(countOwned(supplied.character, FIBER), 12 - COAST_REMATCH_FIBER);
        const again = await supplyCoastRematchDepot({ playerName: 'salt-1', rematchId: row.id, depot: 1, requestId: 'rematch-supply-0003', now: OPEN });
        assert.equal(again.replayed, true);
        assert.equal(countOwned((await kv.get<{ character: Record<string, unknown> }>('save:salt-1'))!.character, FIBER), 12 - COAST_REMATCH_FIBER, 'a retry takes nothing more');
        await assert.rejects(supplyCoastRematchDepot({ playerName: 'salt-2', rematchId: row.id, depot: 1, requestId: 'rematch-supply-0004', now: OPEN }),
            (error: unknown) => error instanceof SaveDebitRefusal && /already supplied/.test(error.message));
        await player('salt-poor', 'Saltborn', 3);
        await assert.rejects(supplyCoastRematchDepot({ playerName: 'salt-poor', rematchId: row.id, depot: 2, requestId: 'rematch-supply-0005', now: OPEN }), /need 10 binding fiber/);
        const ambush = await fightSpec('salt-2', row.id, 1, OPEN);
        assert.equal(ambush.context.displayName, 'Tidewatch Ambush');
        assert.deepEqual(await win('salt-2', row.id, 1, 'fight-e'), { counted: true, side: 'holders' });
        assert.equal((await readCoastRematch(row.id))!.depots[1]!.supply?.player, 'salt-1');
        const [view] = await coastRematchViews('salt-2', OPEN);
        assert.deepEqual([view!.side, view!.phase, view!.raidMarks, view!.defenseMarks, view!.depots[1]!.suppliedBy, view!.depots[1]!.defendedBy],
            ['holders', 'open', 0, 1, 'salt-1', 'salt-2']);
    });

    it('more raid marks hangs the holders\' banner on the raiders\' wall, once', async () => {
        const row = await rematch();
        await win('tide-1', row.id, 0, 'r0');
        await win('tide-2', row.id, 2, 'r2');
        await supplyCoastRematchDepot({ playerName: 'salt-1', rematchId: row.id, depot: 1, requestId: 'rematch-supply-0010', now: OPEN });
        await win('salt-1', row.id, 1, 'd1');
        assert.equal((await win('tide-1', row.id, 1, 'late', CLOSED)).reason, 'closed', 'the close is the close for both sides');
        assert.deepEqual(await settleDueCoastRematches(OPEN), [], 'nothing settles while open');
        assert.deepEqual(await settleDueCoastRematches(CLOSED), [row.id]);
        assert.equal((await settleCoastRematch(row.id, CLOSED + HOUR))!.settled?.at, CLOSED, 'settling again changes nothing');
        const trophies = (await kv.get<{ trophies: Array<{ kind: string; clan: string; runId: string }> }>(clanRecordKey('Tidewatch')))!.trophies;
        assert.deepEqual(trophies.map((t) => [t.kind, t.clan, t.runId]), [['rival-banner', 'Saltborn', 'cobj-avenge-1']]);
        assert.equal((await kv.get<{ trophies?: unknown[] }>(clanRecordKey('Saltborn')))!.trophies, undefined);
        const [view] = await coastRematchViews('tide-1', CLOSED);
        assert.deepEqual([view!.phase, view!.winner, view!.raidMarks, view!.defenseMarks], ['closed', 'raiders', 2, 1]);
        assert.equal(await coastRematchSectorFor('Tidewatch', CLOSED), null, 'the depots leave the map');
    });

    it('a tie keeps the banner where it is', async () => {
        const row = await rematch();
        await win('tide-1', row.id, 0, 'r0');
        await supplyCoastRematchDepot({ playerName: 'salt-1', rematchId: row.id, depot: 0, requestId: 'rematch-supply-0020', now: OPEN });
        await win('salt-1', row.id, 0, 'd0');
        const settled = await settleCoastRematch(row.id, CLOSED);
        assert.equal(settled!.settled?.winner, 'holders');
        assert.equal((await kv.get<{ trophies?: unknown[] }>(clanRecordKey('Tidewatch')))!.trophies, undefined);
    });
});
