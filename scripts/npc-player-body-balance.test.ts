/**
 * NPC player-body balance ratchet (owner ruling 2026-12-10): an NPC is a real
 * player of its level. Rill at the fight's level (maxedSaveAtLevel, piloted by
 * the game's own planner) against the same catalog NPCs per tier:
 *   - a same-level standard NPC is tough: she wins, but on part of her bar;
 *   - a weaker-tier NPC gets run over: clearly more HP left than standard.
 * Winning is not a gate (owner): these are bands on HP left, not win rates.
 * The engine is deterministic, so the numbers only move when balance does.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildSoloPveAiEncounter } from '../api/solo-pve/_ai-encounter.js';
import { STANDARD_PVE_AI_POLICY } from '../api/solo-pve/_ai-turn-policy.js';
import { AI_PROFILE_CATALOG } from '../api/_ai-profile-catalog.js';
import { aiPilot } from './npc-balance-pilot.js';
import { maxedSaveAtLevel } from './maxed-fighter-fixture.js';

const SINGLES = (Object.values(AI_PROFILE_CATALOG) as Array<Record<string, unknown>>)
    .filter((p) => !p.isBossAi && !p.narrativeGroupId && !String(p.id).startsWith('dungeon') && !String(p.id).startsWith('hunt-'))
    .slice(0, 6);

function hpLeft(tier: string, level: number): { wins: number; fights: number; avg: number } {
    let wins = 0, left = 0;
    for (const base of SINGLES) {
        const session = buildSoloPveAiEncounter({
            profile: { ...base, pveDifficulty: tier } as never, save: maxedSaveAtLevel(level, true, 'Taijutsu'), playerName: 'rill',
            sessionId: `balance-${tier}-${String(base.id)}-${level}`, now: 1000, admin: null, scaling: { level, statBonus: 0 },
            aiTurnPolicy: STANDARD_PVE_AI_POLICY, continuousVitals: true, environment: { biome: 'forest' },
            encounter: { kind: 'world-ai', id: String(base.id), sourceId: String(base.id) },
        } as never);
        const result = aiPilot(session, 'master');
        if (result.outcome === 'win') { wins++; left += result.hp / result.maxHp; }
    }
    return { wins, fights: SINGLES.length, avg: wins ? left / wins : 0 };
}

for (const level of [50, 80]) {
    test(`level ${level}: a same-level NPC is tough, a weaker one is run over`, () => {
        const standard = hpLeft('standard', level);
        const weaker = hpLeft('weaker', level);
        assert.ok(standard.wins >= standard.fights - 2, `standard ${standard.wins}/${standard.fights}`);
        assert.ok(standard.avg >= 0.2 && standard.avg <= 0.65, `standard leaves ${Math.round(standard.avg * 100)}% (target 30-60%)`);
        assert.equal(weaker.wins, weaker.fights, 'a weaker NPC never beats a same-level player');
        assert.ok(weaker.avg >= 0.55, `weaker leaves ${Math.round(weaker.avg * 100)}%`);
        assert.ok(weaker.avg >= standard.avg + 0.1, `weaker ${Math.round(weaker.avg * 100)}% vs standard ${Math.round(standard.avg * 100)}%`);
    });
}
