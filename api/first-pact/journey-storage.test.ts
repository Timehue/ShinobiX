import assert from 'node:assert/strict';
import { before, beforeEach, test } from 'node:test';
import { newJourney, type JourneyProgress } from '../../shared/first-pact-journey.js';
import { journeyArea } from '../../shared/first-pact-journey-world.js';
import { createFirstPactProgress, normalizeFirstPactProgress } from '../../shared/first-pact-contract.js';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.SESSION_SECRET = 'first-pact-storage-test-signing-key';

type Pet = Record<string, any>;
let kv: typeof import('../_storage.js').kv;
let storage: typeof import('./_journey-storage.js');
let partyModule: typeof import('./_journey-party.js');
let sanctuary: typeof import('../pet/_sanctuary.js');
let createOwnedPet: typeof import('../pet/_owned-pet.js').createOwnedPet;

const PLAYER = 'storagekeeper';
const GEAR = 'pvp-ironhide-barding';
const own = (pet: Pet) => 'owned:' + pet.id;
const make = (template: string, patch: Pet = {}): Pet => ({ ...createOwnedPet(template, { origin: 'wild' }), ...patch });
const hero = (pets: Pet[], patch: Pet = {}): Pet => ({ name: PLAYER, level: 50, pets, ...patch });
const store = (pet: Pet, at = 1, player = PLAYER) => sanctuary.storePetInSanctuary(player, pet, 'roster', at);
const walking = (party: string[], patch: Partial<JourneyProgress> = {}): JourneyProgress =>
    ({ ...newJourney(), scene: null, party, members: party.map(key => ({ key, level: 5 })), ...patch });

/** Counts reads, so "costs nothing" is proved rather than assumed. */
async function readsDuring<T>(run: () => Promise<T>): Promise<{ reads: number; value: T }> {
    const { get, mget } = kv;
    let reads = 0;
    kv.get = ((...args: Parameters<typeof get>) => { reads++; return get.apply(kv, args); }) as typeof get;
    kv.mget = ((...args: Parameters<typeof mget>) => { reads++; return mget.apply(kv, args); }) as typeof mget;
    try { return { value: await run(), reads }; }
    finally { kv.get = get; kv.mget = mget; }
}

before(async () => {
    ({ kv } = await import('../_storage.js'));
    storage = await import('./_journey-storage.js');
    partyModule = await import('./_journey-party.js');
    sanctuary = await import('../pet/_sanctuary.js');
    ({ createOwnedPet } = await import('../pet/_owned-pet.js'));
});
beforeEach(async () => { for (const key of await kv.keys('*')) await kv.del(key); });

test('a party that is all carried costs no read and gets the same character back', async () => {
    const pets = [make('standard-0'), make('standard-6')];
    const character = hero(pets);
    const { reads, value } = await readsDuring(() =>
        storage.withStoredCompanions(PLAYER, character, [...pets.map(own), 'loan:rare-24', null, 7, 'owned:'], { recheck: true }));
    assert.equal(reads, 0);
    assert.equal(value, character);

    const j = walking(pets.map(own), { rival: { element: 'Water' } });
    const saved = await readsDuring(() => partyModule.choosePlayerJourneyParty(PLAYER, j, [own(pets[1])], character));
    assert.equal(saved.reads, 0, 'changing a carried party reads nothing');
    assert.deepEqual(saved.value.party, [own(pets[1])]);
});

test('stored companions travel in memory and never reach anything that is saved', async () => {
    const carried = make('standard-0'), resting = make('rare-24', { nickname: 'Moss' });
    await store(resting);
    const character = hero([carried]);
    const before = JSON.stringify(character);
    const traveler = await storage.withStoredCompanions(PLAYER, character, [own(resting)]);
    assert.equal(JSON.stringify(traveler), before);
    assert.equal(JSON.stringify(character), before);
    assert.deepEqual(storage.journeyPets(traveler).map(pet => pet.id), [carried.id, resting.id]);
    assert.deepEqual(storage.journeyPets({ ...traveler }).map(pet => pet.id), [carried.id], 'a spread copy carries nothing along');
    assert.equal(storage.isStoredCompanion(traveler, own(resting)), true);
    assert.equal(storage.isStoredCompanion(traveler, own(carried)), false);
    const [first, second] = partyModule.journeyOptions(traveler);
    assert.equal(first.stored, undefined);
    assert.equal(first.look, undefined);
    assert.equal(second.stored, true);
    assert.equal(second.look?.id, resting.id);
    assert.equal(second.look?.nickname, 'Moss');
});

test('another player\'s companion and an unknown id are never attached', async () => {
    const theirs = make('rare-24');
    await store(theirs, 1, 'someoneelse');
    const character = hero([]);
    const traveler = await storage.withStoredCompanions(PLAYER, character, [own(theirs), 'owned:made-up', 'owned:' + 'x'.repeat(500)], { recheck: true });
    assert.deepEqual(storage.journeyPets(traveler), []);
    await assert.rejects(partyModule.choosePlayerJourneyParty(PLAYER, walking([]), [own(theirs)], character), partyModule.JourneyError);
});

test('a companion briefly in both places counts once, as carried', async () => {
    const pet = make('standard-0', { nickname: 'Carried' });
    await store({ ...pet, nickname: 'Stored' });
    const elsewhere = make('rare-24');
    await store(elsewhere, 2);
    const traveler = await storage.withStoredCompanions(PLAYER, hero([pet]), [own(pet), own(elsewhere)]);
    assert.deepEqual(partyModule.journeyOptions(traveler).map(c => [c.name, c.stored]), [['Carried', undefined], [elsewhere.name, true]]);
    const page = await storage.listJourneyStorage(PLAYER, hero([pet]), {});
    assert.deepEqual(page.stored.map(c => c.key), [own(elsewhere)]);
});

test('gear sold while its wearer was stored stays gone, and owned gear and talent still work', async () => {
    const pet = make('rare-24', { loadout: { pvp: GEAR }, trait: 'Swift' });
    await store(pet);
    const member = { key: own(pet), level: 9, useGear: true, useTrait: true };
    const build = async (character: Pet) => {
        const traveler = await storage.withStoredCompanions(PLAYER, character, [own(pet)]);
        return partyModule.buildJourneyMember(partyModule.journeyOptions(traveler)[0], member, traveler);
    };
    const sold = await build(hero([]));
    assert.equal(sold.loadout?.pvp, undefined);
    assert.equal(sold.trait, 'Swift');
    const held = await build(hero([], { inventory: [GEAR] }));
    assert.equal(held.loadout?.pvp, GEAR);
    assert.equal(held.level, 9);
});

test('ordinary replies name every traveler first and never more than 48 keys', () => {
    const party = Array.from({ length: 6 }, (_, i) => 'owned:traveler-' + i);
    const favorites = Array.from({ length: 100 }, (_, i) => 'owned:favorite-' + i);
    const keys = storage.journeyStorageKeys({ ...walking([...party.slice(0, 5), 'loan:rare-24', party[5]]),
        camp: { ...newJourney().camp, favorites } } as JourneyProgress);
    assert.equal(keys.length, 48);
    assert.deepEqual(keys.slice(0, 6), party);
    assert.equal(new Set(keys).size, 48);
    const used = storage.journeyStorageKeys({ ...walking(['owned:a']), members: [{ key: 'owned:a', level: 1 },
        { key: 'owned:idle', level: 1 }, { key: 'owned:older', level: 2, xp: 5 }, { key: 'owned:newer', level: 2, xp: 5 }] });
    assert.deepEqual(used, ['owned:a', 'owned:newer', 'owned:older']);
});

test('the bowls page through sixty stored companions with no gap or repeat', async () => {
    const pets: Pet[] = [];
    for (let i = 0; i < 60; i++) {
        const pet = make(i % 2 ? 'standard-0' : 'rare-24');
        pets.push(pet);
        await store(pet, i + 1);
    }
    const seen: string[] = [];
    let cursor: string | null = null;
    let pages = 0;
    do {
        const page: Awaited<ReturnType<typeof storage.listJourneyStorage>> = await storage.listJourneyStorage(PLAYER, hero([]), { cursor });
        assert.equal(page.total, 60);
        assert.ok(page.stored.length <= 24);
        assert.ok(page.stored.every(choice => choice.stored && choice.look));
        seen.push(...page.stored.map(choice => choice.key));
        cursor = page.nextCursor;
    } while (cursor && ++pages < 10);
    assert.deepEqual(seen, pets.map(own).reverse());
});

test('a search finds a companion by nickname, element or role', async () => {
    const { PET_CATALOG } = await import('../pet/_catalog.js');
    const templates = ['standard-0', 'standard-6', 'rare-24', 'rare-10', 'rare-33', 'rare-35'];
    const pets = templates.map((template, i) => make(template, i === 0 ? { nickname: 'Zebulon' } : {}));
    for (const [i, pet] of pets.entries()) await store(pet, i + 1);
    const find = async (search: string) => new Set((await storage.listJourneyStorage(PLAYER, hero([]), { search })).stored.map(c => c.key));
    assert.deepEqual(await find('zebul'), new Set([own(pets[0])]));
    const role = String(PET_CATALOG['rare-24'].role ?? 'defender'), element = String(PET_CATALOG['rare-24'].element);
    const byRole = await find(role), byElement = await find(element);
    for (const [i, template] of templates.entries()) {
        if (String(PET_CATALOG[template].role ?? 'defender') === role) assert.ok(byRole.has(own(pets[i])), template);
        if (String(PET_CATALOG[template].element) === element) assert.ok(byElement.has(own(pets[i])), template);
    }
    assert.ok(byRole.size < pets.length, 'a role narrows the list');
    assert.equal((await storage.listJourneyStorage(PLAYER, hero([]), { search: 'no such friend' })).stored.length, 0);
    assert.equal((await storage.listJourneyStorage(PLAYER, hero([]), { search: { odd: 1 }, cursor: 'nonsense' })).stored.length, 6);
});

test('an uploaded picture is left out of a stored choice and kept for a carried one', async () => {
    const image = 'data:image/png;base64,' + 'A'.repeat(5000);
    const pet = make('rare-24', { image, spriteImage: image });
    await store(pet);
    const page = await storage.listJourneyStorage(PLAYER, hero([]), {});
    assert.equal(page.stored[0].image, undefined);
    assert.ok(!JSON.stringify(page).includes('data:'));
    assert.equal(partyModule.journeyOptions(hero([pet]))[0].image, image);
});

test('a journey that has met a thousand stored companions stays under 100 KB', () => {
    const pets = Array.from({ length: 1000 }, () => make('standard-0'));
    const j = { ...walking(pets.slice(0, 6).map(own)), members: pets.map(pet => ({ key: own(pet), level: 1 })) };
    const bytes = Buffer.byteLength(JSON.stringify({ ...createFirstPactProgress(), journey: j }));
    assert.ok(bytes < 100_000, bytes + ' bytes');
    assert.equal(normalizeFirstPactProgress(JSON.parse(JSON.stringify({ ...createFirstPactProgress(), journey: j }))).journey?.members.length, 1000);
});

test('a stored companion joins, keeps its road level while resting, and returns', async () => {
    const carried = make('standard-0'), resting = make('rare-24');
    await store(resting);
    const character = hero([carried]);
    let j = await partyModule.choosePlayerJourneyParty(PLAYER, walking([own(carried)]), [own(carried), own(resting)], character);
    j = { ...j, members: j.members.map(m => m.key === own(resting) ? { ...m, level: 14 } : m) };
    const traveler = await storage.withStoredCompanions(PLAYER, character, j.party);
    assert.deepEqual(partyModule.journeyTeam(j, j.party, traveler).map(pet => [pet.id, pet.level]), [[own(carried), 5], [own(resting), 14]]);
    assert.throws(() => partyModule.journeyTeam(j, j.party, character), partyModule.JourneyError, 'nothing travels unattached');
    j = await partyModule.choosePlayerJourneyParty(PLAYER, j, [own(carried)], character);
    assert.equal(j.members.find(m => m.key === own(resting))?.level, 14);
    j = await partyModule.choosePlayerJourneyParty(PLAYER, j, [own(resting)], character);
    assert.deepEqual(j.party, [own(resting)]);
    assert.equal(j.members.find(m => m.key === own(resting))?.level, 14);
});

test('a lapsed supporter\'s sixth companion can travel while the carry limit stays as it was', async () => {
    const { maxPets } = await import('../_entitlements.js');
    const pets = Array.from({ length: 6 }, () => make('standard-0'));
    const character = hero(pets);
    assert.ok(maxPets(character) < pets.length);
    const j = await partyModule.choosePlayerJourneyParty(PLAYER, walking([]), pets.map(own), character);
    assert.equal(j.party.length, 6);
    assert.equal(partyModule.journeyTeam(j, j.party, character).length, 6);
});

test('a withdrawal landing between the save read and the Sanctuary read loses nothing', async () => {
    const pet = make('rare-24'), other = make('standard-0');
    // The caller read this save before the withdrawal; the row is already gone.
    const stale = hero([other]);
    await kv.set('save:' + PLAYER, { character: hero([other, pet]), _saveVersion: 2 });
    const j = { ...walking([own(other)]), members: [{ key: own(other), level: 5 }, { key: own(pet), level: 31 }] };
    const rested = await partyModule.choosePlayerJourneyParty(PLAYER, j, [own(other)], stale);
    assert.equal(rested.members.find(m => m.key === own(pet))?.level, 31, 'a resting level survives');
    const joined = await partyModule.choosePlayerJourneyParty(PLAYER, j, [own(pet)], stale);
    assert.deepEqual(joined.party, [own(pet)]);
    assert.equal(joined.members.find(m => m.key === own(pet))?.level, 31);
    // Gone from both places: its road record goes too.
    await kv.set('save:' + PLAYER, { character: stale, _saveVersion: 3 });
    const pruned = await partyModule.choosePlayerJourneyParty(PLAYER, j, [own(other)], stale);
    assert.equal(pruned.members.some(m => m.key === own(pet)), false);
});

test('a battle asserts each stored row it was built from, and only those', async () => {
    const carried = make('standard-0'), resting = make('rare-24');
    await store(resting);
    const traveler = await storage.withStoredCompanions(PLAYER, hero([carried]), [own(carried), own(resting)]);
    const ops = storage.storedCompanionAsserts(PLAYER, traveler, [own(carried), own(resting), own(resting), 'loan:rare-24']);
    assert.equal(ops.length, 1);
    assert.equal(await kv.compareSetMany!(ops), true);
    await sanctuary.removePetFromSanctuary(PLAYER, String(resting.id));
    assert.equal(await kv.compareSetMany!(ops), false);
    assert.deepEqual(storage.storedCompanionAsserts(PLAYER, hero([carried]), [own(carried)]), []);
});

test('a road spar seals a stored traveler, and a release before it commits stops the spar cleanly', async () => {
    const { inviteOnRoad, answerRoadInvite } = await import('./_journey-spar.js');
    const { tacticsRoomKey } = await import('../_pet-tactics/session.js');
    const presence = await import('./_journey-presence.js');
    const names = ['sparstorewest', 'sparstoreeast'];
    const pets = [make('rare-24'), make('rare-10')];
    const saves: unknown[] = [];
    const [x, y] = journeyArea('floodbell-road')!.sites.find(site => site.id === 'field-note')!.tile;
    for (const [i, name] of names.entries()) {
        const j = walking([own(pets[i])], { position: { area: 'floodbell-road', x, y } });
        await kv.set('first-pact:' + name, { ...createFirstPactProgress(), journey: j });
        await kv.set('save:' + name, { character: { name, level: 50, pets: [] }, _saveVersion: 1 });
        await store(pets[i], 1, name);
        saves.push(await kv.get('save:' + name));
        presence.visitJourney(name, 'road', j);
    }
    const journey = async (name: string) => normalizeFirstPactProgress(await kv.get('first-pact:' + name)).journey!;
    await inviteOnRoad(names[0], names[1]);
    const real = kv.compareSetMany!;
    kv.compareSetMany = (async (ops: Parameters<typeof real>[0]) => {
        kv.compareSetMany = real;
        await sanctuary.removePetFromSanctuary(names[0], String(pets[0].id));
        return real.call(kv, ops);
    }) as typeof real;
    try { await assert.rejects(answerRoadInvite(names[1], names[0], true), /challenge changed/); }
    finally { kv.compareSetMany = real; }
    for (const name of names) assert.equal((await journey(name)).spar, undefined);
    // Back in the Sanctuary, the same invitation still works.
    await store(pets[0], 1, names[0]);
    await answerRoadInvite(names[1], names[0], true);
    const spar = (await journey(names[0])).spar;
    assert.ok(spar);
    const room = await kv.get<import('../_pet-tactics/session.js').TacticsSession>(tacticsRoomKey(spar.room));
    assert.deepEqual([room!.arena!.player.length, room!.arena!.enemy.length], [1, 1]);
    for (const [i, name] of names.entries()) {
        assert.deepEqual(await kv.get('save:' + name), saves[i], 'the save was not touched');
        presence.leaveJourney(name, 'road');
    }
});

test('Fen\'s companion is settled from the starter once and never redrawn', async () => {
    const starter = make('starter-fire'), other = make('standard-0');
    const { PET_CATALOG } = await import('../pet/_catalog.js');
    const { fenElement } = await import('../../shared/first-pact-rival.js');
    const expected = fenElement(String(PET_CATALOG['starter-fire'].element));
    const character = hero([other, starter]);
    assert.equal(partyModule.withRivalElement(walking([own(other), own(starter)]), character).rival?.element, expected);
    // Resting outside the party, or stored and never attached, it still counts.
    const resting = { ...walking([own(other)]), members: [{ key: own(other), level: 3 }, { key: own(starter), level: 3 }] };
    assert.equal(partyModule.withRivalElement(resting, character).rival?.element, expected);
    assert.equal(partyModule.withRivalElement(resting, hero([other])).rival?.element, expected);
    // No starter: the first traveler decides.
    assert.equal(partyModule.withRivalElement(walking([own(other)]), hero([other])).rival?.element,
        fenElement(String(PET_CATALOG['standard-0'].element)));
    // Nothing readable settles nothing, and a settled one never moves.
    const unknown = walking(['owned:made-up']);
    assert.equal(partyModule.withRivalElement(unknown, hero([])), unknown);
    assert.equal(partyModule.withRivalElement(newJourney(), character).rival?.element, undefined);
    const sealed = walking([own(starter)], { rival: { element: 'Wind', firstBout: 'due' } });
    assert.equal(partyModule.withRivalElement(sealed, character), sealed);
    // The save that drops the starter from the party settles from the party it left.
    await store(starter);
    const swapped = await partyModule.choosePlayerJourneyParty(PLAYER, walking([own(starter)], { rival: { firstBout: 'due' } }), [own(other)], hero([other]));
    assert.deepEqual(swapped.rival, { firstBout: 'due', element: expected });
});
