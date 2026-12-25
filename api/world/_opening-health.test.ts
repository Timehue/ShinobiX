import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';

import { worldRuntimeAiProfile } from '../missions/_world-ai-fight.js';
import { buildSoloPveAiEncounter } from '../solo-pve/_ai-encounter.js';
import { STANDARD_PVE_AI_POLICY } from '../solo-pve/_ai-turn-policy.js';

/*
 * A foe who enters the fight already hurt. An NPC's body is rebuilt from its
 * level, so a smaller `hp` on its profile is dropped; `openingHpShare` is what
 * reaches the fight. Without it the Wandering Master, the cornered deserter and
 * the hungry holdout all fought at full health.
 */
const enemyAt = (level: number, extra: Record<string, unknown>) => buildSoloPveAiEncounter({
    sessionId: 'opening-health', playerName: 'ann', now: 1, admin: null, aiTurnPolicy: STANDARD_PVE_AI_POLICY,
    save: { character: { name: 'Ann', level, hp: 1000, maxHp: 1000, stats: {}, equippedJutsuIds: [], inventory: [], equipment: {} } },
    profile: { ...worldRuntimeAiProfile('world-master-last', 'Genzo', level, 6, 'defender', true), ...extra },
    encounter: { kind: 'world-ai', id: 'master', sourceId: 'mast-abcdef:1' } as never,
}).enemy;

describe('a foe who opens a fight already hurt', () => {
    for (const level of [15, 50, 100]) {
        it(`has that share of a full body's health at level ${level}`, () => {
            const full = enemyAt(level, {});
            const hurt = enemyAt(level, { openingHpShare: 0.4 });
            assert.equal(hurt.maxHp, Math.floor(full.maxHp * 0.4));
            assert.equal(hurt.hp, hurt.maxHp, 'his forms and his result are measured against what he brought');
            assert.equal(enemyAt(level, { hp: 1 }).maxHp, full.maxHp, 'a smaller profile hp alone changes nothing');
        });
    }

    it('ignores a share that is no share', () => {
        const full = enemyAt(50, {}).maxHp;
        for (const openingHpShare of [0, 1, 4, -1, Number.NaN, 'half']) assert.equal(enemyAt(50, { openingHpShare }).maxHp, full);
    });
});
