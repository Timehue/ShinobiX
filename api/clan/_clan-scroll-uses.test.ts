import { test, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CLAN_JUTSU_ID, CLAN_SCROLL_CHARGES_FIELD, CLAN_SCROLL_USES } from '../../shared/clan-jutsu.js';
import { CLAN_SPIRIT_SCROLL_ID } from '../../shared/clan-spirits.js';
import { createTowerSession, type TowerActor, type TowerMap } from '../towers/_tower-session.js';
import { applyAction, startRound } from '../towers/_engine.js';
import type { TowerFloor } from '../towers/_floor-catalog.js';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';

/*
 * Clan scroll uses (owner ruling 2026-12-03): each member gets 5 uses of a
 * clan scroll per clan win, for the Forbidden Scroll (a jutsu cast) and the
 * Summoning Contract (a spirit call) alike. The scroll ends when the uses run
 * out or its 4 weeks end, and a new win refills it.
 */

type Json = Record<string, any>;
let kv: typeof import('../_storage.js').kv;
let jutsu: typeof import('./_clan-jutsu.js');
let spirits: typeof import('./_clan-spirits.js');
let uses: typeof import('./_clan-scroll-uses.js');

before(async () => {
    ({ kv } = await import('../_storage.js'));
    jutsu = await import('./_clan-jutsu.js');
    spirits = await import('./_clan-spirits.js');
    uses = await import('./_clan-scroll-uses.js');
});
beforeEach(async () => {
    const keys = await kv.keys('*');
    if (keys.length) await kv.del(...keys);
    jutsu.evictClanJutsuCache();
    spirits.evictClanSpiritsCache();
});

const NOW = 1_800_000_000_000;
const GRANT = { grantedAt: NOW - 1000, until: NOW + 5000 };
const spent = (scrollId: string, used: number, grantedAt = GRANT.grantedAt) => ({ [scrollId]: { grantedAt, used } });
const fighter = (scroll: string, used?: Json, extra: Json = {}) => ({
    clan: 'Leaf', scroll, uses: used, character: { name: 'x', level: 60, specialty: 'Ninjutsu', jutsu: [], ...extra } as Json,
});
const hasClanJutsu = (c: Json) => (c.jutsu as Json[]).some((j) => j.id === CLAN_JUTSU_ID);

async function seedClan() {
    await kv.set('save:clan-leaf', { name: 'Leaf', members: [], clanJutsu: GRANT, clanSpirits: GRANT });
}

test('a party fight seals the uses left of the worn scroll, and a used-up scroll adds nothing', async () => {
    await seedClan();
    const fresh = fighter(CLAN_JUTSU_ID), partly = fighter(CLAN_SPIRIT_SCROLL_ID, spent(CLAN_SPIRIT_SCROLL_ID, 3));
    const empty = fighter(CLAN_JUTSU_ID, spent(CLAN_JUTSU_ID, CLAN_SCROLL_USES));
    const emptyContract = fighter(CLAN_SPIRIT_SCROLL_ID, spent(CLAN_SPIRIT_SCROLL_ID, CLAN_SCROLL_USES));
    await jutsu.applyClanJutsuToParty([fresh, partly, empty, emptyContract], NOW);
    assert.equal(fresh.character[CLAN_SCROLL_CHARGES_FIELD], CLAN_SCROLL_USES);
    assert.ok(hasClanJutsu(fresh.character));
    assert.equal(partly.character[CLAN_SCROLL_CHARGES_FIELD], 2);
    assert.equal(partly.character.clanSpiritsUntil, GRANT.until);
    assert.equal(hasClanJutsu(empty.character), false, 'no uses left: no jutsu');
    assert.equal(empty.character[CLAN_SCROLL_CHARGES_FIELD], undefined);
    assert.equal(emptyContract.character.clanSpiritsUntil, undefined, 'no calls left: no spirits');
});

test('a new clan win refills the scroll, and a save cannot carry its own uses into a fight', async () => {
    await seedClan();
    const oldWin = fighter(CLAN_JUTSU_ID, spent(CLAN_JUTSU_ID, CLAN_SCROLL_USES, GRANT.grantedAt - 99));
    const forged = fighter(CLAN_JUTSU_ID, undefined, { [CLAN_SCROLL_CHARGES_FIELD]: 99 });
    forged.clan = 'Mist';
    await jutsu.applyClanJutsuToParty([oldWin, forged], NOW);
    assert.equal(oldWin.character[CLAN_SCROLL_CHARGES_FIELD], CLAN_SCROLL_USES, 'uses from an older grant do not count');
    assert.equal(forged.character[CLAN_SCROLL_CHARGES_FIELD], undefined, 'a save-carried count is removed');
});

const MAP: TowerMap = { width: 8, height: 8, blockedTiles: [], hazardTiles: [], objectiveTiles: [] };
const FLOOR: TowerFloor = {
    id: 1, name: 'Test', biome: 'forest', objective: 'defeat-all', roundBudget: 8,
    map: { width: 8, height: 8 }, fieldRule: { kind: 'none' }, enemies: [], firstClearReward: {},
} as TowerFloor;
function actor(id: string, side: TowerActor['side'], pos: number, character: Json = {}): TowerActor {
    return {
        id, side, name: id, ownerSlug: side === 'squad' ? id : null, ai: side !== 'squad',
        hp: 1000, maxHp: 1000, chakra: 100, maxChakra: 100, stamina: 100, maxStamina: 100,
        shield: 0, statuses: [], cooldowns: {}, pos, character: { specialty: 'Taijutsu', stats: {}, level: 80, ...character },
    };
}

test('the engine counts each use down and refuses one at zero', () => {
    const me = actor('hero', 'squad', 0, { clanSpiritsUntil: NOW, [CLAN_SCROLL_CHARGES_FIELD]: 1 });
    const s = createTowerSession({ towerId: 't', runId: 'r', floor: 1, seed: 1, partySize: 2, map: MAP, actors: [me, actor('en-1', 'enemy', 7)], objectiveKind: 'defeat-all', now: 1000 });
    startRound(s);
    s.turnQueue = ['hero', 'en-1']; s.activeIndex = 0; s.activeAp = 100;
    const before = uses.clanScrollChargesSnapshot(s.actors);
    assert.equal(applyAction(s, FLOOR, { actorId: 'hero', type: 'summon', spiritId: 'inkstorm' }, () => 0.5).applied, true);
    assert.equal(me.character[CLAN_SCROLL_CHARGES_FIELD], 0);
    assert.deepEqual([...before], [['hero', 1]]);
    assert.equal(applyAction(s, FLOOR, { actorId: 'hero', type: 'jutsu', jutsuId: CLAN_JUTSU_ID, targetId: 'en-1' }, () => 0.5).reason, 'scroll-spent');
});

test('the action endpoint debits the save, and an emptied scroll leaves the Scroll slot', async () => {
    await seedClan();
    await kv.set('save:hero', { character: { name: 'hero', clan: 'Leaf', level: 60, equipment: { scroll: CLAN_JUTSU_ID, hand: 'kunai' }, clanScrollUses: spent(CLAN_JUTSU_ID, 3) } });
    const seal = { scrollId: CLAN_JUTSU_ID, grantedAt: GRANT.grantedAt };
    const hero = { id: 'sq-0', ai: false, ownerSlug: 'hero', character: { [CLAN_SCROLL_CHARGES_FIELD]: 1, [uses.CLAN_SCROLL_SEAL_FIELD]: seal } as Json };
    await uses.debitClanScrollUses([hero], new Map([['sq-0', 2]]));
    let saved = (await kv.get<Json>('save:hero'))!.character;
    assert.deepEqual(saved.clanScrollUses[CLAN_JUTSU_ID], { grantedAt: GRANT.grantedAt, used: 4 });
    assert.equal(saved.equipment.scroll, CLAN_JUTSU_ID, 'one use left: still worn');
    hero.character[CLAN_SCROLL_CHARGES_FIELD] = 0;
    await uses.debitClanScrollUses([hero], new Map([['sq-0', 1]]));
    saved = (await kv.get<Json>('save:hero'))!.character;
    assert.equal(saved.clanScrollUses[CLAN_JUTSU_ID].used, CLAN_SCROLL_USES);
    assert.equal(saved.equipment.scroll, undefined, 'the empty scroll is taken off');
    assert.equal(saved.equipment.hand, 'kunai');
    // The slot reports it as not held, and it cannot be worn again until a new win.
    const status = await jutsu.clanScrollStatus('hero', NOW);
    assert.equal(status.until, null);
    assert.equal(status.uses[CLAN_JUTSU_ID], 0);
    assert.equal(status.uses[CLAN_SPIRIT_SCROLL_ID], CLAN_SCROLL_USES);
    await assert.rejects(() => jutsu.setClanScrollEquipped('hero', true, NOW), /no uses left/);
});

test('a client save can neither reset nor forge its scroll uses', async () => {
    const { SERVER_OWNED_CLAN_POINT_FIELDS } = await import('../save/_state-ownership.js');
    assert.ok(SERVER_OWNED_CLAN_POINT_FIELDS.includes(uses.CLAN_SCROLL_USES_FIELD));
    assert.ok(readFileSync('api/towers/action.ts', 'utf8').includes('debitClanScrollUses('), 'the action endpoint debits uses');
});
