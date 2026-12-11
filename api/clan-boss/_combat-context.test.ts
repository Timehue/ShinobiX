import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildTowerEncounter, TOWER_BODY_DAMAGE_PER_PLAYER, TOWER_BODY_HP_PER_PLAYER } from '../towers/_encounter.js';
import { maxHpForLevel } from '../_xp-engine.js';
import { checkTowerWinner, endTurn, startRound } from '../towers/_engine.js';
import { CLAN_BOSS_FLOORS, getFloor } from '../towers/_floor-catalog.js';
import { clanBossOutcomeLog } from '../../shared/clan-boss-operation.js';

const character = { level: 100, maxHp: 10_000, maxChakra: 10_000, maxStamina: 10_000, stats: {}, jutsu: [] };
function encounter(partySize: number, mode: 'clan-boss' | 'celestial' = 'clan-boss', floor = CLAN_BOSS_FLOORS[3]!, runId = 'cboss-context', version: 1 | 2 = 2) {
    return buildTowerEncounter({ floor, runId, towerId: mode, clanBossRulesVersion: mode === 'clan-boss' ? version : undefined, seed: 7, partySize, now: 1,
        squad: Array.from({ length: partySize }, (_, i) => ({ id: `sq-${i}`, name: `Hero${i}`, ownerSlug: `hero${i}`, ai: false, character: structuredClone(character) })) });
}

describe('Clan Boss strength and terminal context', () => {
    // Re-pinned 2026-12-10 (NPC player-body rebalance): every enemy is a player
    // body; the floor's HP is partySize * maxHpForLevel * TOWER_BODY_HP_PER_PLAYER
    // in authored proportions, damage is shared, and the legacy party discount
    // (towerDmgScale < 1) no longer applies on top of that.
    it('sizes player-body clan enemies to the party instead of the legacy discount', () => {
        const enemiesOf = (session: ReturnType<typeof encounter>) => [...session.actors, ...(session.pendingEnemyWaves ?? []).flatMap(wave => wave.actors)]
            .filter(actor => actor.side === 'enemy');
        const reference = enemiesOf(encounter(3));
        for (const [size, mode, version] of [[1, 'clan-boss', 2], [2, 'clan-boss', 2], [3, 'clan-boss', 2], [4, 'clan-boss', 2], [1, 'clan-boss', 1], [1, 'celestial', 2]] as const) {
            const enemies = enemiesOf(encounter(size, mode, CLAN_BOSS_FLOORS[3]!, `cboss-${mode}-${version}`, version));
            assert.equal(enemies.length, reference.length);
            // The boss also carries its floor's authored damage multiplier (2026-12-11 clan tuning).
            const authoredDamage = CLAN_BOSS_FLOORS[3]!.boss?.damageScale ?? 1;
            assert.ok(enemies.every(actor => Number.isFinite(Number(actor.character.npcBodyLevel))
                && actor.character.towerDmgScale === (actor.id === 'boss' ? authoredDamage : 1)), `${mode} v${version} size ${size}`);
            const level = Math.max(...enemies.map(actor => Number(actor.character.npcBodyLevel)));
            const budget = size * maxHpForLevel(level) * TOWER_BODY_HP_PER_PLAYER;
            const total = enemies.reduce((sum, actor) => sum + actor.maxHp, 0);
            assert.ok(total <= budget && total > budget - enemies.length, `${mode} v${version} size ${size}: ${total} vs ${budget}`);
            enemies.forEach((actor, index) => assert.ok(Math.abs(actor.maxHp / reference[index]!.maxHp - size / 3) < 0.01, 'authored proportions are kept'));
            const shares = enemies.reduce((sum, actor) => sum + Number(actor.character.npcBodyDmgShare), 0);
            assert.ok(shares <= size * TOWER_BODY_DAMAGE_PER_PLAYER + 1e-9);
        }
    });

    for (const mode of ['clan-boss', 'celestial'] as const) it(`uses clan victory and wipe logs for ${mode} accepted assaults`, () => {
        for (const victory of [true, false]) {
            const session = encounter(1, mode);
            session.phaseState.pendingPhases = [];
            for (const actor of session.actors) if (actor.side === (victory ? 'enemy' : 'squad')) actor.hp = 0;
            checkTowerWinner(session, CLAN_BOSS_FLOORS[3]!);
            assert.equal(session.status, 'done');
            assert.equal(session.log.at(-1), victory ? 'Clan Boss assault cleared!' : 'Squad wiped — assault ended.');
        }
    });

    it('uses clan round-limit wording and retains normal Tower context', () => {
        const floor = CLAN_BOSS_FLOORS[3]!, session = encounter(1);
        session.roundCap = 1; startRound(session);
        for (let i = 0; i < 30 && session.status === 'active'; i++) endTurn(session, floor);
        assert.equal(session.status, 'done'); assert.equal(session.log.at(-1), 'Round limit reached — assault ended.');
        const towerFloor = getFloor(1)!, tower = encounter(1, 'celestial', towerFloor, 'tower-context');
        for (const actor of tower.actors) if (actor.side === 'enemy') actor.hp = 0;
        checkTowerWinner(tower, towerFloor);
        assert.equal(tower.log.at(-1), 'Floor 1 cleared!');
        const reserved = encounter(1, 'celestial', floor, 'tower-not-clan'); reserved.phaseState.pendingPhases = [];
        for (const actor of reserved.actors) if (actor.side === 'enemy') actor.hp = 0;
        checkTowerWinner(reserved, floor);
        assert.equal(reserved.log.at(-1), 'Floor 9004 cleared!', 'a floor number alone never changes mode');
    });

    it('projects legacy result lines without touching actor actions or raw history', () => {
        const raw = ['Floor 9004 cleared!', 'Hero used Floor 9004 cleared!', 'Squad wiped — floor failed.'];
        assert.deepEqual(raw.map(line => clanBossOutcomeLog(line, 9004)), ['Clan Boss assault cleared!', raw[1], 'Squad wiped — assault ended.']);
        assert.equal(raw[0], 'Floor 9004 cleared!');
        assert.equal(clanBossOutcomeLog('Floor 1 cleared!', 9004), 'Floor 1 cleared!');
    });
});
