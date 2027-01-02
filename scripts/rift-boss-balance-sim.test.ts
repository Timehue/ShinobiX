import assert from 'node:assert/strict';
import { test } from 'node:test';
import { RIFT_QUESTS } from '../api/sector/_rift-quest.js';
import { openRiftBoss, playRiftBoss, RIFT_SIM_SCHOOLS } from './rift-boss-balance-sim.js';

test('a prepared player of a rift\'s own level can beat its boss', async () => {
    // Before rift bosses had their own scaling, nearly all of these were lost. The engine is deterministic, so this is a fixed set of
    // fights, not a win rate: the sim's own report measures that.
    for (const rift of Object.values(RIFT_QUESTS)) {
        let won = false;
        for (const school of RIFT_SIM_SCHOOLS) {
            won = playRiftBoss(await openRiftBoss(rift.id, 'rill', rift.levelReq, school, 'keen-edge', 0)).won;
            if (won) break;
        }
        assert.ok(won, `${rift.id}: a level ${rift.levelReq} player lost in all four schools`);
    }
});
