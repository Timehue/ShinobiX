import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { builtinAiProfile } from '../_ai-profile-catalog.js';
import { isPublicFloor, towerArenaMap } from '../towers/_floor-catalog.js';
import { settlePveFightOutcome } from '../pve/_fight-outcome-settlement.js';
import { CATACOMBS_FLOOR_DEPTH, catacombsBoard, catacombsFloor } from '../../shared/catacombs.js';
import { CATACOMBS_BOSSES_PER_FLOOR, catacombsBossTiles } from '../../shared/catacombs-boss.js';
import { COMBAT_MAX_ROUNDS as MAX_ROUNDS } from '../../shared/combat-limits.js';
import {
    CATACOMBS_MOB_CHASE_STEP_MS, CATACOMBS_MOB_LOOKS, CATACOMBS_MOB_STEP_MS, CATACOMBS_MOBS_PER_FLOOR, catacombsBossPoints, catacombsChaseTile,
    catacombsMobPoints, catacombsMobs, catacombsMobTile, catacombsRoomIds, catacombsTilesTouch,
} from '../../shared/catacombs-mobs.js';
import { catacombsMobCount } from './_mob-fight.js';
import {
    CATACOMBS_MOB_FLOOR_ID, CATACOMBS_MOB_KITS, CATACOMBS_MOB_LEVEL_SPREAD, CATACOMBS_MOB_ROUND_CAP, buildCatacombsMobEncounter, catacombsMobLevel,
} from './_mobs.js';

const SEEDS = ['mob-seed-a', 'mob-seed-b', 'mob-seed-c'];

test('every floor holds its mobs in the owner\'s mix: half combat, a quarter cards, a quarter pets', () => {
    for (const seed of SEEDS) {
        const ids = new Set<string>();
        for (let floor = 1; floor <= CATACOMBS_FLOOR_DEPTH; floor += 1) {
            const mobs = catacombsMobs(seed, floor);
            assert.equal(mobs.length, CATACOMBS_MOBS_PER_FLOOR);
            const count = (kind: string) => mobs.filter((mob) => mob.kind === kind).length;
            assert.deepEqual([count('combat'), count('card'), count('pet')], [mobs.length / 2, mobs.length / 4, mobs.length / 4]);
            for (const mob of mobs) {
                assert.equal(CATACOMBS_MOB_LOOKS[mob.look]?.kind, mob.kind, 'a mob looks like what it fights as');
                assert.equal(mob.floor, floor);
                ids.add(mob.id);
            }
            assert.deepEqual(catacombsMobs(seed, floor), mobs, 'the same seed draws the same mobs');
        }
        assert.equal(ids.size, CATACOMBS_FLOOR_DEPTH * CATACOMBS_MOBS_PER_FLOOR, 'ids are unique in the run');
    }
});

test('a mob walks open floor one tile at a time, there and back, and starts away from stairs, arrival and boss', () => {
    for (const seed of SEEDS) {
        for (let floor = 1; floor <= CATACOMBS_FLOOR_DEPTH; floor += 1) {
            const sealed = catacombsFloor(seed, floor);
            const keep = [sealed.spawn.y * sealed.width + sealed.spawn.x, ...sealed.ups, ...sealed.downs, ...catacombsBossTiles(catacombsBoard(seed, floor), CATACOMBS_BOSSES_PER_FLOOR)];
            for (const mob of catacombsMobs(seed, floor)) {
                for (const tile of mob.path) assert.equal(sealed.walkable[tile], '1');
                for (const end of [mob.path[0]!, mob.path.at(-1)!]) assert.equal(keep.includes(end), false, 'a road ends in a room of its own');
                let last = catacombsMobTile(mob, 0);
                for (let step = 1; step <= 4 * mob.path.length; step += 1) {
                    const here = catacombsMobTile(mob, step * CATACOMBS_MOB_STEP_MS);
                    assert.ok(mob.path.includes(here));
                    assert.ok(catacombsTilesTouch(last, here, sealed.width), 'never more than one tile a step');
                    if (mob.path.length > 1) assert.notEqual(here, last, 'a mob with a road keeps walking');
                    last = here;
                }
                // Between steps it stands still.
                assert.equal(catacombsMobTile(mob, CATACOMBS_MOB_STEP_MS - 1), catacombsMobTile(mob, 0));
            }
        }
    }
});

test('mobs use models and fight kits the game already has', () => {
    for (const [key, look] of Object.entries(CATACOMBS_MOB_LOOKS)) {
        assert.ok(existsSync(`shinobij.client/src/data/sector-models/${look.model}.json`), `${key}: model ${look.model}`);
        if (look.kind === 'combat') assert.ok(builtinAiProfile(CATACOMBS_MOB_KITS[key]?.profile), `${key}: combat kit`);
    }
    assert.equal(isPublicFloor(CATACOMBS_MOB_FLOOR_ID), false, 'the public Tower cannot start a mob floor');
});

test('a mob\'s level is the player\'s, up to five above or below', () => {
    assert.deepEqual([-9, -5, 0, 5, 9].map((roll) => catacombsMobLevel(60, roll)), [55, 55, 60, 65, 65]);
    assert.equal(CATACOMBS_MOB_LEVEL_SPREAD, 5);
    assert.deepEqual([catacombsMobLevel(100, 5), catacombsMobLevel(2, -5)], [100, 1], 'never past the game\'s levels');
});

const fighter = {
    id: 'sq-0', name: 'Fighter', ownerSlug: 'fighter', ai: false,
    character: { level: 60, specialty: 'Taijutsu', maxHp: 8_000, maxChakra: 1000, maxStamina: 1000,
        stats: { taijutsuOffense: 1500, taijutsuDefense: 1500, strength: 700, speed: 700 }, armorRawDR: 0.2 },
};
const encounter = (look: string, level: number, entryHp?: number, count?: number) => buildCatacombsMobEncounter({
    look, mobId: 'm2-1', level, floor: 2, catacombsRunId: `tower-${'a'.repeat(32)}`, squad: [fighter], entryHp: { fighter: entryHp }, count,
    runId: `catab-${'c'.repeat(32)}`, seed: 7, now: 1_000, admin: null,
});

test('a mob fight is one fighter against one enemy of the rolled level, sealed as a Catacombs fight', async () => {
    for (const look of Object.keys(CATACOMBS_MOB_LOOKS)) {
        const session = encounter(look, 57, 4_321);
        const enemies = session.actors.filter((actor) => actor.side === 'enemy');
        assert.equal(enemies.length, 1);
        assert.equal(enemies[0]!.character.name ?? enemies[0]!.name, CATACOMBS_MOB_LOOKS[look]!.name);
        assert.equal(enemies[0]!.character.level, 57);
        assert.deepEqual(session.catacombs, { runId: `tower-${'a'.repeat(32)}`, floor: 2, mobId: 'm2-1' });
        // No round limit of its own: the fight runs to the engine's length.
        assert.equal(session.roundCap, undefined);
        assert.equal(CATACOMBS_MOB_ROUND_CAP, MAX_ROUNDS);
        // The arena of the early Battle Tower floors, so the battlefield is drawn at the same size.
        assert.deepEqual({ width: session.map.width, height: session.map.height }, towerArenaMap('compact'));
        assert.equal(session.actors.find((actor) => actor.ownerSlug === 'fighter')!.hp, 4_321, 'health carries in');
    }
    assert.ok(encounter('robber', 65).actors.find((actor) => actor.side === 'enemy')!.maxHp > encounter('robber', 55).actors.find((actor) => actor.side === 'enemy')!.maxHp);
    assert.equal(encounter('robber', 60).actors.find((actor) => actor.ownerSlug === 'fighter')!.hp, 8_000, 'full health when none is carried');
    assert.deepEqual([1, 2, 3, 9].map((count) => encounter('robber', 60, undefined, count).actors.filter((actor) => actor.side === 'enemy').length), [1, 2, 3, 3]);
    // Like a boss fight, it never opens the save.
    const done = { ...encounter('stalker', 60), status: 'done' as const, winner: 'enemy' as const };
    const result = await settlePveFightOutcome(done, 'fighter', {
        mutateSave: async () => { throw new Error('a Catacombs fight must not open the save'); },
        readLegacyReceipt: async () => null,
        writeLegacyReceipt: async () => { throw new Error('a Catacombs fight must not write a receipt'); },
    });
    assert.deepEqual([result.ok, result.ok && result.applied], [true, false]);
});

test('the owner\'s numbers: a boss pays 50 a floor, a mob 5% of it, and a combat mob brings one to three', () => {
    assert.deepEqual([1, 3, 5].map(catacombsBossPoints), [50, 150, 250]);
    assert.deepEqual([1, 2, 3, 4, 5].map(catacombsMobPoints), [3, 5, 8, 10, 13]);
    const rolls = Array.from({ length: 100 }, (_, roll) => catacombsMobCount(roll));
    assert.deepEqual([1, 2, 3].map((count) => rolls.filter((value) => value === count).length), [34, 33, 33]);
});

test('a chasing mob runs the shortest open way to its target and stops beside it', () => {
    const sealed = catacombsFloor(SEEDS[0]!, 1);
    const rooms = catacombsRoomIds(SEEDS[0]!, 1);
    assert.equal(rooms.length, sealed.walkable.length);
    const [mob] = catacombsMobs(SEEDS[0]!, 1);
    const from = mob!.path[0]!, to = mob!.path.at(-1)!;
    assert.ok(rooms[from]! >= 0, 'a road starts in a room');
    assert.equal(catacombsChaseTile(sealed.walkable, sealed.width, from, to, 0), from);
    let last = from;
    for (let step = 1; step < mob!.path.length + 3; step += 1) {
        const here = catacombsChaseTile(sealed.walkable, sealed.width, from, to, step * CATACOMBS_MOB_CHASE_STEP_MS);
        assert.equal(sealed.walkable[here], '1');
        assert.ok(catacombsTilesTouch(last, here, sealed.width));
        last = here;
    }
    assert.ok(last !== to && catacombsTilesTouch(last, to, sealed.width), 'it stops beside its target, never on it');
});

test('a mob that gives a chase up walks back to its road a tile at a time, and is home when it stands beside it', async () => {
    const { catacombsReturnTile, CATACOMBS_MOB_CHASE_MS } = await import('../../shared/catacombs-mobs.js');
    const mob = { path: [0], phase: 0 };
    const back = { tile: 4, at: 1_000 };
    const at = (now: number) => catacombsReturnTile(mob, '11111', 5, back, 0, now);
    assert.equal(at(1_000), 4);
    assert.equal(at(1_400), 3);
    assert.equal(at(1_800), 2);
    assert.equal(at(2_200), null, 'beside its road tile it is home');
    assert.equal(catacombsReturnTile(mob, '10111', 5, back, 0, 1_000 + CATACOMBS_MOB_CHASE_MS), null, 'a mob that cannot get home is put there when its time is up');
});
