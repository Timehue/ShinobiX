/**
 * Guards the server-side daily-agenda seeding port and completion gate
 * (api/_village-agenda.ts) used by claim-daily-agenda.ts.
 *
 *   - seededVillageAgenda must mirror the client's makeVillageDailyAgenda.
 *   - verifyAgendaCompletion must reject when the authoritative "control" task is
 *     seeded but unmet, pass when it is met, and never reward client counters.
 */
import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { agendaRallies, rallyDoneToday, seededVillageAgenda, verifyAgendaCompletion, VILLAGE_AGENDA_POOL } from './_village-agenda.js';

const POOL_KINDS = new Set(VILLAGE_AGENDA_POOL.map((t) => t.kind));
const VILLAGES = ['Stormveil Village', 'Ashen Leaf Village', 'Frostfang Village', 'Moonshadow Village'];

describe('seededVillageAgenda', () => {
    it('returns the server-verifiable task drawn from the pool', () => {
        const tasks = seededVillageAgenda('Stormveil Village', '2026-06-16');
        assert.equal(tasks.length, VILLAGE_AGENDA_POOL.length);
        const kinds = tasks.map((t) => t.kind);
        assert.equal(new Set(kinds).size, kinds.length, 'tasks are distinct');
        for (const k of kinds) assert.ok(POOL_KINDS.has(k), `${k} is a real pool kind`);
    });

    it('is deterministic for the same village + date', () => {
        const a = seededVillageAgenda('Ashen Leaf Village', '2026-06-16').map((t) => t.kind);
        const b = seededVillageAgenda('Ashen Leaf Village', '2026-06-16').map((t) => t.kind);
        assert.deepEqual(a, b);
    });

    it('contains only control tasks until server ledgers exist for client counters', () => {
        for (const v of VILLAGES) {
            for (const d of ['2026-06-16', '2026-06-17', '2026-06-18']) {
                assert.deepEqual(seededVillageAgenda(v, d).map((t) => t.kind), ['control']);
            }
        }
    });
});

describe('verifyAgendaCompletion', () => {
    it('lets a village that holds no sector rally instead of locking it out', () => {
        // A conquered village used to lose its daily agenda income exactly when
        // it needed it to recover.
        assert.equal(agendaRallies(0), true);
        assert.equal(verifyAgendaCompletion(['missions', 'control', 'pet'], 0, true).ok, true);
        assert.equal(agendaRallies(2), false);
    });

    it('a rally is not free: the claimer must have helped the village today', () => {
        const refused = verifyAgendaCompletion(['control'], 0);
        assert.equal(refused.ok, false);
        assert.match(refused.ok ? '' : refused.error, /Village Stores/);
        const today = '2026-12-16';
        assert.equal(rallyDoneToday({}, today), false);
        assert.equal(rallyDoneToday(null, today), false);
        assert.equal(rallyDoneToday({ storesDonatedDate: today, rationsDonatedToday: 2 }, today), true);
        assert.equal(rallyDoneToday({ storesDonatedDate: today, craftPointsDonatedToday: 50 }, today), true);
        assert.equal(rallyDoneToday({ storesDonatedDate: today, rationsDonatedToday: 0, craftPointsDonatedToday: 0 }, today), false);
        assert.equal(rallyDoneToday({ storesDonatedDate: '2026-12-15', rationsDonatedToday: 5 }, today), false, "yesterday's donation");
        assert.equal(rallyDoneToday({ villageWarMissionDate: today, villageWarMissionsCompleted: 1 }, today), true);
        assert.equal(rallyDoneToday({ villageWarMissionDate: today, villageWarMissionsCompleted: 0, villageWarRaidProgress: 2 }, today), false, 'raids without a finished mission');
        // A village that holds ground is unaffected by the rally.
        assert.equal(verifyAgendaCompletion(['control'], 1).ok, true);
    });

    it('passes when "control" is seeded and the village holds >= 1 sector', () => {
        const r = verifyAgendaCompletion(['missions', 'control', 'pet'], 1);
        assert.equal(r.ok, true);
    });

    it('does not include client-counter kinds in the rewardable agenda pool', () => {
        assert.deepEqual(VILLAGE_AGENDA_POOL.map((task) => task.kind), ['control']);
    });
});
