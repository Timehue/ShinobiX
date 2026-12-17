import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { sanitizeCharacterSave } from './[name].js';

/*
 * The clan counters are server-clamped (a client save can lower them, never
 * raise them), but their shared month stamp used to be client state. On the
 * 1st a client could keep last month's totals and stamp them with the new
 * month, and the roster then counted them toward this month's clan missions
 * a second time. The stamp is now mirrored from the stored save.
 */
describe('clanContribMonth is server-owned', () => {
    const wrap = (character: Record<string, unknown>) => ({ character });
    const base = { name: 'Walker', level: 20, inventory: [], itemStacks: [], equipment: {} };
    const lastMonth = { ...base, clanBattleContrib: 40, clanEventContrib: 12, clanMissionContrib: 9, clanContribMonth: '2026-11' };

    it('keeps the stored month when a client re-dates last month\'s counters', () => {
        const forged = wrap({ ...lastMonth, clanContribMonth: '2026-12' });
        const out = sanitizeCharacterSave(forged, wrap(lastMonth)).character as Record<string, unknown>;
        assert.equal(out.clanContribMonth, '2026-11', 'the counters stay dated to the month they were earned in');
        assert.equal(out.clanBattleContrib, 40);
    });

    it('still lets the client zero its counters for a new month', () => {
        const reset = wrap({ ...base, clanBattleContrib: 0, clanEventContrib: 0, clanMissionContrib: 0, clanContribMonth: '2026-12' });
        const out = sanitizeCharacterSave(reset, wrap(lastMonth)).character as Record<string, unknown>;
        assert.equal(out.clanBattleContrib, 0);
        assert.equal(out.clanContribMonth, '2026-11');
    });
});
