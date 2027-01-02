import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.SESSION_SECRET = 'challenge-pet-cap-authority-secret-32-bytes';

type Handler = (req: never, res: never) => Promise<unknown>;
type Out = { statusCode: number; body?: Record<string, unknown> };

let handler: Handler;
let issuePlayerToken: (name: string) => string | null;
let kv: typeof import('../_storage.js').kv;

const pet = (id: string) => ({
    id,
    name: id,
    rarity: 'standard',
    level: 20,
    xp: 0,
    maxLevel: 100,
    hp: 300,
    attack: 60,
    defense: 40,
    speed: 35,
    jutsus: [],
});

function response() {
    const out: Out = { statusCode: 200 };
    const res = {
        setHeader: () => res,
        status: (statusCode: number) => { out.statusCode = statusCode; return res; },
        json: (body: Record<string, unknown>) => { out.body = body; return res; },
        end: () => res,
    };
    return { res: res as never, out };
}

async function post(player: string, body: Record<string, unknown>, address: string): Promise<Out> {
    const { res, out } = response();
    await handler({
        method: 'POST',
        body,
        headers: {
            'content-type': 'application/json',
            'x-player-token': issuePlayerToken(player) ?? '',
        },
        socket: { remoteAddress: address },
    } as never, res);
    return out;
}

async function seedPlayer(name: string, supporter = false) {
    const pets = Array.from({ length: 6 }, (_, index) => pet(`${name}-pet-${index + 1}`));
    await kv.set(`save:${name}`, {
        _saveVersion: 1,
        character: {
            name,
            level: 20,
            activePetId: pets[0].id,
            activePetId2v2: pets[1].id,
            patreon: { active: supporter },
            pets,
        },
    });
    return pets;
}

async function sendPetChallenge(
    challenger: string,
    responder: string,
    id: string,
    petId: string,
    address: string,
): Promise<Out> {
    return post(challenger, {
        targetName: responder,
        challenge: {
            id,
            fromName: challenger,
            toName: responder,
            mode: 'clanWarPet',
            challengerPetId: petId,
        },
    }, address);
}

async function acceptPetChallenge(
    challenger: string,
    responder: string,
    id: string,
    petId: string,
    address: string,
): Promise<Out> {
    return post(responder, {
        targetName: challenger,
        challenge: {
            id,
            fromName: responder,
            toName: challenger,
            accepted: true,
            responderPetId: petId,
        },
    }, address);
}

before(async () => {
    ({ kv } = await import('../_storage.js'));
    ({ issuePlayerToken } = await import('../_auth.js'));
    handler = (await import('./challenge.js')).default as unknown as Handler;
});

after(() => {
    delete process.env.SHINOBIX_QA_MEMORY_KV;
    delete process.env.SESSION_SECRET;
});

test('a Supporter challenge publishes all six eligible pets, then rejects a lapsed overflow selection at accept time', async () => {
    const challenger = 'challengecaplapseone';
    const responder = 'challengecaplapsetwo';
    const challengerPets = await seedPlayer(challenger, true);
    const responderPets = await seedPlayer(responder);
    const id = 'challenge-cap-lapse-001';

    const sent = await sendPetChallenge(challenger, responder, id, challengerPets[5].id, '127.0.0.71');
    assert.equal(sent.statusCode, 200);
    const inbox = await kv.get<Array<Record<string, unknown>>>(`challenges:${responder}`);
    const projected = inbox?.[0]?.challenger as { pets?: Array<{ id: string }> } | undefined;
    assert.deepEqual(projected?.pets?.map(({ id: petId }) => petId), challengerPets.map(({ id: petId }) => petId));

    const stored = await kv.get<Record<string, unknown>>(`save:${challenger}`);
    const character = stored?.character as Record<string, unknown>;
    await kv.set(`save:${challenger}`, {
        ...stored,
        character: { ...character, patreon: { active: false } },
    });

    const accepted = await acceptPetChallenge(challenger, responder, id, responderPets[0].id, '127.0.0.72');
    assert.equal(accepted.statusCode, 409);
    assert.match(String(accepted.body?.error), /reselect eligible, combat-ready carried pets/i);
    assert.equal((await kv.get<Record<string, unknown>>(`challenges:record:${id}`))?.status, 'pending');
});

test('a lapse still allows an originally selected pet that remains inside the base five-pet projection', async () => {
    const challenger = 'challengecapeligibleone';
    const responder = 'challengecapeligibletwo';
    const challengerPets = await seedPlayer(challenger, true);
    const responderPets = await seedPlayer(responder);
    const id = 'challenge-cap-eligible-001';

    const sent = await sendPetChallenge(challenger, responder, id, challengerPets[3].id, '127.0.0.75');
    assert.equal(sent.statusCode, 200);

    const stored = await kv.get<Record<string, unknown>>(`save:${challenger}`);
    const character = stored?.character as Record<string, unknown>;
    await kv.set(`save:${challenger}`, {
        ...stored,
        character: { ...character, patreon: { active: false } },
    });

    const accepted = await acceptPetChallenge(challenger, responder, id, responderPets[0].id, '127.0.0.76');
    assert.equal(accepted.statusCode, 200);
    assert.equal((await kv.get<Record<string, unknown>>(`challenges:record:${id}`))?.status, 'accepted');

    const inbox = await kv.get<Array<Record<string, unknown>>>(`challenges:${challenger}`);
    const projected = inbox?.at(-1)?.challenger as { pets?: Array<{ id: string }> } | undefined;
    assert.deepEqual(
        projected?.pets?.map(({ id: petId }) => petId),
        challengerPets.slice(0, 5).map(({ id: petId }) => petId),
    );
});

for (const activity of ['training', 'expedition'] as const) test(`acceptance permits training but rejects expeditions started after the invitation: ${activity}`, async () => {
    const challenger = `challengecapbusyone${activity}`;
    const responder = `challengecapbusytwo${activity}`;
    const challengerPets = await seedPlayer(challenger);
    const responderPets = await seedPlayer(responder);
    const id = `challenge-cap-busy-${activity}`;

    const sent = await sendPetChallenge(challenger, responder, id, challengerPets[2].id, '127.0.0.73');
    assert.equal(sent.statusCode, 200);

    const stored = await kv.get<Record<string, unknown>>(`save:${challenger}`);
    const character = stored?.character as Record<string, unknown>;
    const pets = (character.pets as Array<Record<string, unknown>>).map((value) =>
        value.id === challengerPets[2].id
            ? { ...value, [activity]: { endsAt: Date.now() + 60_000 } }
            : value,
    );
    await kv.set(`save:${challenger}`, { ...stored, character: { ...character, pets } });

    const accepted = await acceptPetChallenge(challenger, responder, id, responderPets[0].id, '127.0.0.74');
    assert.equal(accepted.statusCode, activity === 'training' ? 200 : 409);
    if (activity === 'training') return;
    assert.match(String(accepted.body?.error), /reselect eligible, combat-ready carried pets/i);
    assert.equal((await kv.get<Record<string, unknown>>(`challenges:record:${id}`))?.status, 'pending');
});

test('new legacy ranked-pet notices stay retired even when private engine flags are enabled', async () => {
    const challenger = 'challengerankedretiredone';
    const responder = 'challengerankedretiredtwo';
    const challengerPets = await seedPlayer(challenger);
    await seedPlayer(responder);
    const id = 'challenge-ranked-retired-001';
    process.env.ENABLE_PET_RANKED_SERVER_V1 = '1';
    process.env.ENABLE_PET_RANKED_PUBLIC_CHALLENGES_V1 = '1';
    try {
        const sent = await post(challenger, {
            targetName: responder,
            challenge: {
                id,
                fromName: challenger,
                toName: responder,
                mode: 'rankedPet',
                challengerPetId: challengerPets[0].id,
            },
        }, '127.0.0.77');
        assert.equal(sent.statusCode, 410);
        assert.match(String(sent.body?.error), /legacy ranked pet challenges are unavailable/i);
        assert.equal(await kv.get(`challenges:record:${id}`), null);
        assert.equal(await kv.get(`challenges:${responder}`), null);
    } finally {
        delete process.env.ENABLE_PET_RANKED_SERVER_V1;
        delete process.env.ENABLE_PET_RANKED_PUBLIC_CHALLENGES_V1;
    }
});

test('Warfront acceptance preserves both sealed plans and a server-minted seed', async () => {
    const challenger = 'challengewarfrontplanone';
    const responder = 'challengewarfrontplantwo';
    const challengerPets = await seedPlayer(challenger);
    const responderPets = await seedPlayer(responder);
    const id = 'challenge-warfront-plan-001';
    const challengerWarfrontPlan = { buyPolicy: 'offense', stance: 'jungle', doctrine: 'warden-pact' };
    const responderWarfrontPlan = { buyPolicy: 'defense', stance: 'turtle', doctrine: 'bulwark' };

    const sent = await post(challenger, {
        targetName: responder,
        challenge: {
            id, fromName: challenger, toName: responder, mode: 'clanWarPet',
            arenaMatch: true, arenaSize: 4, challengerTeamIds: challengerPets.slice(0, 4).map(({ id: petId }) => petId),
            challengerWarfrontPlan,
            petBattleSeed: 777,
        },
    }, '127.0.0.78');
    assert.equal(sent.statusCode, 200);
    const responderInbox = await kv.get<Array<Record<string, unknown>>>(`challenges:${responder}`);
    const invitation = responderInbox?.find((entry) => entry.id === id);
    assert.deepEqual(invitation?.challengerWarfrontPlan, challengerWarfrontPlan);
    assert.ok(Number.isSafeInteger(invitation?.petBattleSeed) && Number(invitation?.petBattleSeed) > 0);
    assert.notEqual(invitation?.petBattleSeed, 777, 'the API replaces a client seed with server authority');

    const accepted = await post(responder, {
        targetName: challenger,
        challenge: {
            ...invitation,
            id, fromName: responder, toName: challenger, accepted: true,
            responderTeam: responderPets.slice(0, 4),
            responderWarfrontPlan,
        },
    }, '127.0.0.79');
    assert.equal(accepted.statusCode, 200);
    const challengerInbox = await kv.get<Array<Record<string, unknown>>>(`challenges:${challenger}`);
    const notice = challengerInbox?.find((entry) => entry.id === id);
    assert.equal(notice?.petBattleSeed, invitation?.petBattleSeed);
    assert.deepEqual(notice?.challengerWarfrontPlan, challengerWarfrontPlan);
    assert.deepEqual(notice?.responderWarfrontPlan, responderWarfrontPlan);
});

test('Warfront challenge authority rejects retired 2v2 invitations', async () => {
    const challenger = 'challengewarfrontfouronlyone';
    const responder = 'challengewarfrontfouronlytwo';
    const challengerPets = await seedPlayer(challenger);
    await seedPlayer(responder);
    const sent = await post(challenger, {
        targetName: responder,
        challenge: {
            id: 'challenge-warfront-retired-2v2',
            fromName: challenger,
            toName: responder,
            mode: 'clanWarPet',
            arenaMatch: true,
            arenaSize: 2,
            challengerTeamIds: challengerPets.slice(0, 2).map(({ id }) => id),
            challengerWarfrontPlan: { buyPolicy: 'balanced', stance: 'balanced', doctrine: 'vanguard' },
        },
    }, '127.0.0.80');
    assert.equal(sent.statusCode, 400);
    assert.match(String(sent.body?.error), /exactly four pets/i);
});


test('a Warfront acceptance retry keeps the original teams, stats, order and plans for both seats', async () => {
    const fromName = 'frostpine', toName = 'mistriver', id = 'warfront-retry-team';
    const host = await seedPlayer(fromName);
    const guests = await seedPlayer(toName);
    const plan = { buyPolicy: 'balanced', stance: 'jungle', doctrine: 'warden-pact' };
    const sent = await post(fromName, { targetName: toName, challenge: {
        id, fromName, toName, mode: 'clanWarPet', arenaMatch: true, arenaSize: 4,
        challengerTeamIds: host.slice(0, 4).map(p => p.id), challengerWarfrontPlan: plan,
    } }, '127.0.0.81');
    assert.equal(sent.statusCode, 200);
    const accept = (responderTeam: typeof guests, stance = 'turtle') => post(toName, { targetName: fromName, challenge: {
        id, fromName: toName, toName: fromName, accepted: true,
        responderTeam, responderWarfrontPlan: { ...plan, stance },
    } }, '127.0.0.82');
    const inbox = async () => (await kv.get<Record<string, unknown>[]>(`challenges:${fromName}`))?.filter(n => n.id === id);
    const original = guests.slice(0, 4).reverse();
    const first = await accept(original.map(p => ({ ...p, attack: 99999 })));
    assert.equal(first.statusCode, 200);
    const match = first.body?.warfrontMatch as { red: typeof guests };
    assert.deepEqual(match.red, original, 'stats come from the live server roster');
    const receipt = await inbox();
    assert.equal(receipt?.length, 1);
    await kv.set(`save:${fromName}`, { _saveVersion: 2, character: {
        name: fromName, level: 54, activePetId: host[0].id, pets: host.map(p => ({ ...p, hp: p.hp + 50 })),
    } });
    const second = await accept(guests.slice(1, 5), 'balanced');
    assert.equal(second.statusCode, 200);
    assert.equal(second.body?.replay, true);
    assert.deepEqual(second.body?.warfrontMatch, first.body?.warfrontMatch);
    assert.deepEqual(await inbox(), receipt);
    await kv.set(`save:${toName}`, { _saveVersion: 3, character: { name: toName, level: 54, pets: [] } });
    const recovery = await accept(original);
    assert.equal(recovery.statusCode, 200);
    assert.deepEqual(recovery.body?.warfrontMatch, first.body?.warfrontMatch);
    assert.deepEqual(await inbox(), receipt);
});

test('only an eligible quartet can send a new Warfront challenge', async () => {
    const fromName = 'flameoak', toName = 'riverlotus';
    const host = await seedPlayer(fromName);
    await seedPlayer(toName);
    const ids = host.map(p => p.id);
    const challenges = [ids.slice(0, 3), ids.slice(0, 5), [ids[1], ...ids.slice(0, 3)], [...ids.slice(0, 3), ids[5]]];
    for (const [index, challengerTeamIds] of challenges.entries()) {
        const id = `warfront-invalid-band-${index}`;
        const reply = await post(fromName, { targetName: toName, challenge: {
            id, fromName, toName, mode: 'clanWarPet', arenaMatch: true, arenaSize: 4,
            challengerTeamIds, challengerWarfrontPlan: { buyPolicy: 'balanced', stance: 'jungle', doctrine: 'warden-pact' },
        } }, '127.0.0.83');
        assert.equal(reply.statusCode, 400);
        assert.equal(await kv.get(`challenges:record:${id}`), null);
    }
    assert.equal(await kv.get(`challenges:${toName}`), null);
});


test('two simultaneous Warfront responses recover the same confirmed band and plan', async () => {
    const fromName = 'birchglen', toName = 'maplerain', id = 'warfront-crossed-replies';
    const host = await seedPlayer(fromName);
    const guests = await seedPlayer(toName);
    const plan = { buyPolicy: 'defense', stance: 'jungle', doctrine: 'vanguard' };
    const sent = await post(fromName, { targetName: toName, challenge: {
        id, fromName, toName, mode: 'clanWarPet', arenaMatch: true, arenaSize: 4,
        challengerTeamIds: host.slice(0, 4).map(p => p.id), challengerWarfrontPlan: plan,
    } }, '127.0.0.84');
    assert.equal(sent.statusCode, 200);
    const accept = (team: typeof guests, stance: string) => post(toName, { targetName: fromName, challenge: {
        id, fromName: toName, toName: fromName, accepted: true, responderTeam: team,
        responderWarfrontPlan: { ...plan, stance },
    } }, '127.0.0.85');
    assert.equal((await accept(guests.slice(0, 5), 'jungle')).statusCode, 409);
    const a = guests.slice(0, 4), b = guests.slice(1, 5);
    const replies = await Promise.all([accept(a, 'siege'), accept(b, 'balanced')]);
    assert.deepEqual(replies.map(r => r.statusCode), [200, 200]);
    const [first, retry] = replies.sort((l, r) => Number(l.body?.replay) - Number(r.body?.replay));
    assert.equal(first.body?.replay, false);
    assert.equal(retry.body?.replay, true);
    assert.deepEqual(first.body?.warfrontMatch, retry.body?.warfrontMatch);
    const match = first.body?.warfrontMatch as { red: typeof guests; plans: { red: typeof plan } };
    const chosen = match.plans.red.stance;
    assert.ok(chosen === 'siege' || chosen === 'balanced');
    assert.deepEqual(match.red, chosen === 'siege' ? a : b);
    const inbox = await kv.get<Record<string, unknown>[]>(`challenges:${fromName}`);
    assert.equal(inbox?.length, 1);
    assert.deepEqual(inbox?.[0].responderTeam, match.red);
    assert.deepEqual(inbox?.[0].responderWarfrontPlan, match.plans.red);
    const foreign = await post('bystander', { targetName: fromName, challenge: {
        id, fromName: toName, toName: fromName, accepted: true,
    } }, '127.0.0.86');
    assert.equal(foreign.statusCode, 403);
    assert.equal(foreign.body?.warfrontMatch, undefined);
});
