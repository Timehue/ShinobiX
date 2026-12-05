/**
 * The Relic Dungeon side-chamber ward (api/dungeon/_ward.ts): a boss session
 * sealed with `dungeonWard` takes 10% less damage from attacks of the ward's
 * element. Nothing changes for another element or for the player's own hits.
 */
import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import type { PvpFighter } from '../pvp/session.js';
import { soloPveDamageMultiplier } from './_engine.js';
import { createSoloPveSession, type SoloPveSession } from './_session.js';

function fighter(pos: number): PvpFighter {
    return {
        name: 'F', hp: 10000, maxHp: 10000, chakra: 10000, maxChakra: 10000,
        stamina: 10000, maxStamina: 10000, shield: 0, statuses: [], pos, character: { name: 'F', level: 100 },
    };
}

function session(ward?: SoloPveSession['dungeonWard']): SoloPveSession {
    const s = createSoloPveSession({
        sessionId: 's', ownerSlug: 'alice',
        encounter: { kind: 'generic-ai', id: 'rival', level: 100 },
        player: fighter(62), enemy: fighter(63),
        now: 1_800_000_000_000, difficultyEnemyLevel: 100,
    } as never);
    if (ward) s.dungeonWard = ward;
    return s;
}

describe('Relic Dungeon ward', () => {
    const ward = { element: 'Lightning', damageTakenPct: 10 };
    const bolt = { type: 'Ninjutsu', element: 'Lightning' };

    it('cuts damage the player takes from the ward element by 10%', () => {
        const bare = soloPveDamageMultiplier(session(), 'enemy', bolt);
        assert.ok(Math.abs(soloPveDamageMultiplier(session(ward), 'enemy', bolt) - bare * 0.9) < 1e-9);
    });

    it('changes nothing for another element, an elementless hit, or the player\'s own hits', () => {
        assert.equal(soloPveDamageMultiplier(session(ward), 'enemy', { type: 'Ninjutsu', element: 'Fire' }), soloPveDamageMultiplier(session(), 'enemy', { type: 'Ninjutsu', element: 'Fire' }));
        assert.equal(soloPveDamageMultiplier(session(ward), 'enemy'), soloPveDamageMultiplier(session(), 'enemy'));
        assert.equal(soloPveDamageMultiplier(session(ward), 'player', bolt), soloPveDamageMultiplier(session(), 'player', bolt));
    });
});
