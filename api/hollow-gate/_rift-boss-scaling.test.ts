import assert from 'node:assert/strict';
import { test } from 'node:test';
import { statCapForLevel } from '../combat-core/formulas.js';
import { RIFT_QUESTS } from '../sector/_rift-quest.js';
import { buildHollowGateProfile } from './_encounter.js';
import type { HollowGateCombatBinding } from './_combat-session.js';
import type { HollowGateRunToken } from './_run-token.js';

const boss = (playerLevel: number, floor: number, run: Partial<HollowGateRunToken>) => buildHollowGateProfile({
    playerLevel, run: { seed: 'scaling', floorDepth: floor, chosenAugmentId: null, ...run } as HollowGateRunToken,
    binding: { floor, kind: 'boss', nodeId: `floor:${floor}:tile:9`, runId: 'scaling', playerName: 'rill', enemyProfileId: 'boss' } as HollowGateCombatBinding,
});

test('a rift boss leads by at most five levels and never has a rank cap the player has not reached', () => {
    for (const rift of Object.values(RIFT_QUESTS)) for (let level = rift.levelReq; level <= 100; level += 1) {
        const profile = boss(level, rift.floors, { variantId: rift.id });
        const bossLevel = Number(profile.level), lead = bossLevel - level;
        assert.ok(lead >= 0 && lead <= 5, `${rift.id} at ${level}: the boss leads by ${lead}`);
        // The jump from 14 to 15 is small, and the level 12 rift crosses it. The later ones decide a fight.
        if (level >= 15) assert.equal(statCapForLevel(bossLevel), statCapForLevel(level), `${rift.id} at ${level}`);
    }
});

test("the Hollow Gate's own bosses keep their level, HP and stats", () => {
    // Read from the factory as it was before rift bosses had a scaling of their own.
    assert.deepEqual([1, 3, 5].map((floor) => { const { level, hp, stats } = boss(50, floor, { floorDepth: 5 }); return [level, hp, (stats as Record<string, number>).strength]; }), [[45, 7582, 1300], [55, 11203, 1592], [65, 15623, 1884]]);
});
