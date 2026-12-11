import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { bloodlinePoints, pointBudgetForRank } from './_jutsu-points.js';
import {
    gateNpcBloodlineRank,
    NPC_BLOODLINE_DRAFTS,
    NPC_BLOODLINE_KITS,
    npcBloodlineKitFor,
    npcBloodlineRankForProfile,
    sealNpcBloodline,
    type NpcBloodlineRank,
} from './_npc-bloodlines.js';

const RANKS: NpcBloodlineRank[] = ['B Rank', 'A Rank', 'S Rank'];
const COUNT: Record<NpcBloodlineRank, number> = { 'B Rank': 4, 'A Rank': 5, 'S Rank': 5 };
const MULT: Record<NpcBloodlineRank, number> = { 'B Rank': 1.10, 'A Rank': 1.15, 'S Rank': 1.20 };

describe('NPC bloodline kits are Bloodline Maker kits', () => {
    for (const rank of RANKS) {
        for (const [index, kit] of NPC_BLOODLINE_KITS[rank].entries()) {
            it(`${rank} ${kit.name} survives the maker unchanged and spends exactly its budget`, () => {
                const draft = NPC_BLOODLINE_DRAFTS[rank][index]!;
                assert.equal(kit.jutsu.length, COUNT[rank], 'the maker kept every jutsu');
                for (const [position, jutsu] of kit.jutsu.entries()) {
                    const authored = draft.jutsu[position]!.tags.map((tag) => tag.name);
                    assert.deepEqual(jutsu.tags.map((tag) => tag.name), authored, `${jutsu.name} kept every authored tag`);
                    for (const tag of draft.jutsu[position]!.tags) {
                        if (tag.percent === undefined) continue;
                        const sealed = jutsu.tags.find((entry) => entry.name === tag.name)!;
                        assert.equal(sealed.percent, tag.percent, `${jutsu.name} ${tag.name} kept its authored percent`);
                    }
                    if (draft.jutsu[position]!.nuke) assert.equal(jutsu.effectPower, 50, `${jutsu.name} kept its nuke`);
                    if (draft.jutsu[position]!.range === 5) assert.equal(jutsu.range, 5, `${jutsu.name} kept range 5`);
                }
                assert.equal(bloodlinePoints(kit.jutsu, rank), pointBudgetForRank(rank));
            });
        }
    }

    it('uses ids no player bloodline or catalog jutsu can carry', () => {
        const ids = RANKS.flatMap((rank) => NPC_BLOODLINE_KITS[rank].flatMap((kit) => kit.jutsu.map((jutsu) => String(jutsu.id))));
        assert.equal(new Set(ids).size, ids.length);
        for (const id of ids) assert.match(id, /^npc-bl-/);
    });
});

describe('which NPCs carry which rank', () => {
    it('reads the profile: Kage S, bosses and dangerous rolls A, everyone else B', () => {
        assert.equal(npcBloodlineRankForProfile({ pveDifficulty: 'final-kage' }), 'S Rank');
        assert.equal(npcBloodlineRankForProfile({ kage: true }), 'S Rank');
        assert.equal(npcBloodlineRankForProfile({ isBossAi: true }), 'A Rank');
        assert.equal(npcBloodlineRankForProfile({ masterAi: true }), 'A Rank');
        assert.equal(npcBloodlineRankForProfile({ pveNamedChallenge: true }), 'A Rank');
        assert.equal(npcBloodlineRankForProfile({ pveDifficulty: 'dangerous' }), 'A Rank');
        assert.equal(npcBloodlineRankForProfile({ pveDifficulty: 'elite' }), 'A Rank');
        assert.equal(npcBloodlineRankForProfile({ pveDifficulty: 'standard' }), 'B Rank');
        assert.equal(npcBloodlineRankForProfile({}), 'B Rank');
        assert.equal(npcBloodlineRankForProfile({ npcBloodline: 'none', isBossAi: true }), null);
        assert.equal(npcBloodlineRankForProfile({ npcBloodline: 'S Rank' }), 'S Rank');
    });

    it('gates by level: none below 10, B in place of A below 30, the Kage always S', () => {
        assert.equal(gateNpcBloodlineRank('B Rank', 9), null);
        assert.equal(gateNpcBloodlineRank('B Rank', 10), 'B Rank');
        assert.equal(gateNpcBloodlineRank('A Rank', 9), null);
        assert.equal(gateNpcBloodlineRank('A Rank', 29), 'B Rank');
        assert.equal(gateNpcBloodlineRank('A Rank', 30), 'A Rank');
        assert.equal(gateNpcBloodlineRank('S Rank', 1), 'S Rank');
        assert.equal(gateNpcBloodlineRank(null, 80), null);
    });

    it('draws the same kit for the same NPC every time', () => {
        for (const rank of RANKS) {
            assert.equal(npcBloodlineKitFor('road-bandit', rank).key, npcBloodlineKitFor('road-bandit', rank).key);
            const keys = new Set(Array.from({ length: 60 }, (_, index) => npcBloodlineKitFor(`npc-${index}`, rank).key));
            assert.equal(keys.size, NPC_BLOODLINE_KITS[rank].length, `${rank} spreads across the whole pool`);
        }
    });
});

describe('sealing a bloodline onto an NPC', () => {
    for (const rank of RANKS) {
        it(`${rank} sets the forged multiplier, the name, and rank-stamped jutsu in the NPC's discipline`, () => {
            const character: Record<string, unknown> = {};
            const kit = NPC_BLOODLINE_KITS[rank][0]!;
            const jutsu = sealNpcBloodline(character, kit, { specialty: 'Taijutsu', level: 60 });
            assert.equal(character.bloodlineMult, MULT[rank]);
            assert.equal(character.bloodlineName, kit.name);
            assert.equal(jutsu.length, COUNT[rank]);
            for (const entry of jutsu) {
                assert.equal(entry.bloodlineRank, rank);
                assert.equal(entry.type, entry.ap === 40 ? 'Any' : 'Taijutsu');
            }
            // The sealed kit is a copy: sealing never edits the shared pool.
            jutsu[0]!.name = 'changed';
            assert.notEqual(kit.jutsu[0]!.name, 'changed');
        });
    }
});
