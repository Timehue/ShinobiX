import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { AI_PROFILE_CATALOG } from '../_ai-profile-catalog.js';
import { jutsuLevelCapForLevel } from '../combat-core/formulas.js';
import { buildSoloPveAiEncounter } from '../solo-pve/_ai-encounter.js';
import { npcBodyLevel, npcBossHpMultiplier, npcPlayerBody } from '../_npc-player-body.js';
import { maxHpForLevel, CHAKRA_BASE_V2, STAMINA_BASE_V2 } from '../_xp-engine.js';
import { COMBAT_RESOURCES_V2 } from '../_combat-resources.js';
import { LOADOUT_CAP_BASE } from '../_entitlements.js';
import { JUTSU_CATALOG } from '../pvp/_jutsu-catalog.js';
import { ITEM_CATALOG } from '../pvp/_item-catalog.js';

// Player-body NPC (owner ruling 2026-12-10): HP, stats and gear of a real
// player of the body level, sealed by the same hydrator (../_npc-player-body.ts).
function playerBodyHp(session: ReturnType<typeof buildSoloPveAiEncounter>, source: Record<string, unknown>): number {
    const bodyLevel = Number(session.enemy.character.npcBodyLevel);
    assert.equal(bodyLevel, npcBodyLevel(Number(session.enemy.character.level), source));
    return Math.max(50, Math.floor(maxHpForLevel(bodyLevel) * npcBossHpMultiplier(source)));
}
function playerBodyStats(session: ReturnType<typeof buildSoloPveAiEncounter>, seed: string, authoredStats: Record<string, number>): Record<string, number> {
    return npcPlayerBody({
        seed, specialty: String(session.enemy.character.specialty), bodyLevel: Number(session.enemy.character.npcBodyLevel),
        authoredStats, signature: [], bloodline: null,
    }).character.stats as Record<string, number>;
}
function assertLegalWeapon(session: ReturnType<typeof buildSoloPveAiEncounter>): void {
    const hand = (session.enemy.character.equipment as Record<string, string> | undefined)?.hand;
    assert.ok(hand, 'the NPC carries a catalog weapon from its gear');
    const item = ITEM_CATALOG[hand]!;
    assert.ok(item && Number(item.levelReq) <= Number(session.enemy.character.npcBodyLevel), `${hand} is legal for the body level`);
}
import type { AiFightProfile, AiFightScaling } from './_ai-fight-encounter.js';

const NOW = 1_770_000_000_000;
const profile = AI_PROFILE_CATALOG['builtin-ai-ember-duelist'] as unknown as AiFightProfile;

function makeSave(overrides: Record<string, unknown> = {}): Record<string, unknown> {
    return {
        character: {
            name: 'Rill',
            level: 30,
            specialty: 'Ninjutsu',
            maxHp: 3_000,
            hp: 3_000,
            stats: {
                strength: 300, speed: 300, intelligence: 400, willpower: 350,
                ninjutsuOffense: 800, ninjutsuDefense: 600,
                taijutsuOffense: 200, taijutsuDefense: 200,
                bukijutsuOffense: 200, bukijutsuDefense: 200,
                genjutsuOffense: 200, genjutsuDefense: 200,
            },
            equippedJutsuIds: ['starter-universal-flicker'],
            ...overrides,
        },
        savedBloodlines: [],
        creatorJutsus: [],
    };
}

function build(params: {
    sessionId?: string;
    save?: Record<string, unknown>;
    profile?: AiFightProfile;
    scaling?: AiFightScaling;
    env?: NodeJS.ProcessEnv;
} = {}) {
    return buildSoloPveAiEncounter({
        sessionId: params.sessionId ?? 'aifight-live-test',
        playerName: 'Rill',
        save: params.save ?? makeSave(),
        profile: params.profile ?? profile,
        now: NOW,
        admin: null,
        ...(params.scaling ? { scaling: params.scaling } : {}),
        env: params.env ?? {},
    });
}

describe('live generic-AI Solo-PvE encounter', () => {
    it('seals the authored opponent, its resolved kit and a neutral battlefield', () => {
        const session = build();
        const level = Number(profile.level);
        const expectedStats = playerBodyStats(session, profile.id, profile.stats as Record<string, number>);

        assert.equal(session.runtime, 'solo-pve');
        assert.deepEqual(session.encounter, {
            kind: 'generic-ai',
            id: profile.id,
            sourceId: profile.id,
            level,
        });
        assert.equal(session.environment.biome, 'central');
        assert.equal(session.enemy.name, profile.name);
        assert.equal(session.enemy.character.level, level);
        assert.equal(session.enemy.character.boss, undefined);
        assert.equal(session.enemy.maxHp, playerBodyHp(session, profile as unknown as Record<string, unknown>));
        assert.deepEqual(session.enemy.character.stats, expectedStats);
        assertLegalWeapon(session);
        const loadout = (session.enemy.character.jutsu as Array<{ id: string }>).map((jutsu) => jutsu.id);
        const authoredIds = profile.jutsuIds as string[];
        assert.deepEqual(loadout.slice(0, authoredIds.length), authoredIds, 'the authored kit leads the loadout');
        assert.ok(loadout.length <= Math.max(LOADOUT_CAP_BASE, authoredIds.length));
        assert.equal(new Set(loadout).size, loadout.length);
        for (const id of loadout) assert.ok(JUTSU_CATALOG[id] || id.startsWith('npc-bl-'), id);
        assert.equal(session.player.name, 'Rill');
        assert.equal('towerId' in session, false);
        assert.equal('actors' in session, false);
    });

    it('rebuilds level, stats and HP from server scaling without mutating the catalog', () => {
        const before = JSON.stringify(profile);
        const authored = build({ sessionId: 'authored' });
        const scaled = build({ sessionId: 'scaled', scaling: { level: 60 } });
        const plainThirty = build({ sessionId: 'plain-thirty', scaling: { level: 30 } });
        const bonusThirty = build({ sessionId: 'bonus-thirty', scaling: { level: 30, statBonus: 55 } });
        const floored = build({ sessionId: 'floored', scaling: { level: 2, hpFloor: 1_400 } });
        const highFloor = build({ sessionId: 'high-floor', scaling: { level: 60, hpFloor: 1_400 } });

        assert.equal(scaled.enemy.character.level, 60);
        assert.ok(scaled.enemy.maxHp > authored.enemy.maxHp, 'the level rebuild must move HP');
        assert.ok(
            Number((scaled.enemy.character.stats as Record<string, number>).ninjutsuOffense)
                > Number((authored.enemy.character.stats as Record<string, number>).ninjutsuOffense),
            'the level rebuild must move stats',
        );
        // Player-body NPC (2026-12-10): the stat budget is the level's earned
        // points (earnedForLevel), so a stat bonus only reshapes the split; the
        // total stays a real level-30 player's.
        const total = (s: typeof plainThirty) => Object.values(s.enemy.character.stats as Record<string, number>).reduce((a, b) => a + b, 0);
        assert.ok(Math.abs(total(bonusThirty) - total(plainThirty)) <= 12,
            `the stat bonus must not lift the body over its level budget: ${total(bonusThirty)} vs ${total(plainThirty)}`);
        // Player-body NPC (2026-12-10): a player's HP for the level; the hpFloor no longer binds.
        assert.equal(floored.enemy.maxHp, playerBodyHp(floored, profile as unknown as Record<string, unknown>));
        assert.equal(highFloor.enemy.maxHp, scaled.enemy.maxHp, 'the HP floor is a no-op above the curve');
        assert.equal(build({ sessionId: 'clamp-low', scaling: { level: -5 } }).enemy.character.level, 1);
        assert.equal(build({ sessionId: 'clamp-high', scaling: { level: 999 } }).enemy.character.level, 100);
        assert.equal(JSON.stringify(profile), before, 'the shared catalog profile must remain pristine');
    });

    it('is deterministic for identical sealed inputs', () => {
        const first = build({ sessionId: 'deterministic', scaling: { level: 45, statBonus: 20 } });
        const second = build({ sessionId: 'deterministic', scaling: { level: 45, statBonus: 20 } });
        assert.deepEqual(second, first);
    });

    it('seals the active carried pet and omits a companion when none is active', () => {
        const withPet = build({
            sessionId: 'with-pet',
            save: makeSave({
                activePetId: 'pet-1',
                pets: [{
                    id: 'pet-1', name: 'Kuro', level: 50, unlockedForPve: true,
                    rarity: 'rare', element: 'Fire', trait: 'Balanced', hp: 400,
                    attack: 60, defense: 40, speed: 50, happiness: 100,
                }],
            }),
        });

        assert.equal(withPet.pendingCompanion?.petId, 'pet-1');
        assert.equal(withPet.pendingCompanion?.name, 'Kuro');
        const underLevel = build({
            sessionId: 'under-level-pet',
            save: makeSave({
                activePetId: 'pet-1',
                pets: [{
                    id: 'pet-1', name: 'Kuro', level: 49, unlockedForPve: true,
                    rarity: 'rare', element: 'Fire', trait: 'Balanced', hp: 400,
                    attack: 60, defense: 40, speed: 50, happiness: 100,
                }],
            }),
        });
        assert.equal(underLevel.pendingCompanion, undefined, 'sub-50 pets never enter the sealed encounter');
        assert.equal(build({ sessionId: 'without-pet' }).pendingCompanion, undefined);
    });

    it('seals enemy mastery and the difficulty guard from the rebuilt level', () => {
        const session = build({ sessionId: 'guarded', scaling: { level: 12 } });
        const jutsu = session.enemy.character.jutsu as Array<{ id: string }>;
        const mastery = session.enemy.character.jutsuMastery as Array<{ jutsuId: string; level: number }>;

        assert.equal(mastery.length, jutsu.length);
        assert.deepEqual(mastery.map((entry) => entry.jutsuId), jutsu.map((entry) => entry.id));
        assert.ok(mastery.every((entry) => entry.level === jutsuLevelCapForLevel(Number(session.enemy.character.npcBodyLevel))));
        assert.deepEqual(session.difficultyGuard, {
            enemyLevel: 12,
            playerHpTurnStart: 3_000,
            dealtThisTurn: 0,
            playerBody: true,
        });
    });

    it('honors the AI-fight difficulty rollback switch', () => {
        const unguarded = build({
            sessionId: 'unguarded',
            env: { DISABLE_PVE_DIFFICULTY_GUARD_AI_FIGHT: '1' },
        });

        assert.equal(unguarded.difficultyGuard, undefined);
        // Player-body NPC (2026-12-10): the switch drops the guard; the body is a player's either way.
        assert.equal(unguarded.enemy.maxHp, playerBodyHp(unguarded, profile as unknown as Record<string, unknown>));
        assert.deepEqual(unguarded.enemy.character.stats, playerBodyStats(unguarded, profile.id, profile.stats as Record<string, number>));
    });

    it('preserves authored pools, armor, boss identity and the full stat sheet', () => {
        const authoredProfile: AiFightProfile = {
            id: 'ai-shadow-weaver',
            name: 'Shadow Weaver',
            level: 55,
            hp: 4_200,
            chakra: 900,
            stamina: 800,
            armorRawDR: 0.14,
            isBossAi: true,
            stats: {
                strength: 300, speed: 420, intelligence: 610, willpower: 380,
                genjutsuOffense: 1_700, genjutsuDefense: 1_200,
                ninjutsuOffense: 900, ninjutsuDefense: 700,
                taijutsuOffense: 200, taijutsuDefense: 150,
                bukijutsuOffense: 180, bukijutsuDefense: 140,
            },
            jutsuIds: [],
            rules: [],
        };
        const session = build({
            sessionId: 'authored-fields',
            profile: authoredProfile,
            env: { DISABLE_PVE_DIFFICULTY_GUARD_AI_FIGHT: '1' },
        });
        // Player-body NPC (2026-12-10): the authored sheet sets the stat split and
        // specialty; the budget, pools and armor are a level-55 player's.
        const expectedStats = playerBodyStats(session, authoredProfile.id, authoredProfile.stats as Record<string, number>);
        const body = npcPlayerBody({ seed: authoredProfile.id, specialty: 'Genjutsu', bodyLevel: 55,
            authoredStats: authoredProfile.stats as Record<string, number>, signature: [], bloodline: null });

        assert.equal(session.enemy.character.specialty, 'Genjutsu');
        assert.deepEqual(session.enemy.character.stats, expectedStats);
        const stats = session.enemy.character.stats as Record<string, number>;
        assert.ok(stats.genjutsuOffense > stats.taijutsuOffense, 'the authored split still leads with its school');
        assert.equal(session.enemy.character.armorRawDR, body.character.armorRawDR);
        assertLegalWeapon(session);
        assert.equal(session.enemy.maxHp, playerBodyHp(session, authoredProfile as unknown as Record<string, unknown>));
        assert.equal(session.enemy.maxChakra, body.maxChakra);
        assert.equal(session.enemy.maxStamina, body.maxStamina);
        if (COMBAT_RESOURCES_V2) {
            assert.equal(session.enemy.maxChakra, CHAKRA_BASE_V2);
            assert.equal(session.enemy.maxStamina, STAMINA_BASE_V2);
        }
        assert.equal(session.enemy.character.boss, true);
    });

    it('clamps hostile profile fields at the live Solo-PvE boundary', () => {
        const hostile = {
            id: 'hostile-profile',
            name: 'z'.repeat(500),
            level: 9_999,
            hp: -50,
            chakra: -10,
            stamina: 99_999,
            armorRawDR: 99,
            stats: { genjutsuOffense: -100, speed: 'NaN' },
            jutsuIds: [],
            rules: [],
        } as AiFightProfile;
        const session = build({
            sessionId: 'hostile-fields',
            profile: hostile,
            env: { DISABLE_PVE_DIFFICULTY_GUARD_AI_FIGHT: '1' },
        });
        const stats = session.enemy.character.stats as Record<string, number>;

        assert.equal(session.enemy.character.level, 100);
        // Player-body NPC (2026-12-10): hostile hp/pool/armor fields are ignored;
        // the body is a level-100 player's, so nothing escapes a player's bounds.
        assert.equal(session.enemy.maxHp, playerBodyHp(session, hostile as unknown as Record<string, unknown>));
        assert.ok(session.enemy.maxChakra >= 100 && session.enemy.maxChakra <= 20_000);
        assert.ok(session.enemy.maxStamina >= 100 && session.enemy.maxStamina <= 20_000);
        if (COMBAT_RESOURCES_V2) assert.equal(session.enemy.maxStamina, STAMINA_BASE_V2);
        assert.ok(Number(session.enemy.character.armorRawDR) >= 0 && Number(session.enemy.character.armorRawDR) <= 1.5);
        assert.ok(stats.genjutsuOffense >= 0 && stats.speed >= 0);
        assert.equal(session.enemy.name.length, 80);
    });

    it('keeps an opponent actionable when no authored jutsu resolves', () => {
        const broken = { ...profile, jutsuIds: ['not-a-real-jutsu'], rules: [] } as AiFightProfile;
        const session = build({ sessionId: 'fallback-kit', profile: broken });
        const jutsu = session.enemy.character.jutsu as Array<{ id: string }>;
        assert.ok(jutsu.length > 0, 'the resolver must supply a fallback signature');
        assert.match(jutsu[0]!.id, /signature$/);
    });

    it('does not let the fallback signature validate a broken authored rule program', () => {
        const broken = {
            ...profile,
            jutsuIds: ['missing-authored-jutsu'],
            rules: [{
                condition: 'always',
                value: 0,
                action: 'use_specific_jutsu',
                jutsuId: 'missing-authored-jutsu',
            }],
        } as AiFightProfile;

        assert.throws(
            () => build({ sessionId: 'broken-rules', profile: broken }),
            /invalid server rule program/i,
        );
    });
});
