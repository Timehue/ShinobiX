import assert from "node:assert/strict";
import test from "node:test";
import type { Pet } from "../types/pet";
import type { DuelChallenge } from "../types/duel-challenge";
import { petInvitationEntry } from "./pet-duel-legacy-challenge";
import {
    buildAcceptedArenaMatch,
    parseWarfrontChallengePlan,
    type WarfrontChallengePlan,
} from "./arena-challenge";

const pet = (id: string): Pet => ({ id, name: id, level: 31, hp: 420, attack: 80, defense: 61, speed: 72, jutsus: [] } as Pet);
const challengerPlan: WarfrontChallengePlan = { buyPolicy: "offense", stance: "jungle", doctrine: "warden-pact" };
const responderPlan: WarfrontChallengePlan = { buyPolicy: "defense", stance: "turtle", doctrine: "bulwark" };

test("accepted Warfront challenges reconstruct the same asymmetric plans for both clients", () => {
    const blue = [1, 2, 3, 4].map((index) => pet(`blue-${index}`));
    const red = [1, 2, 3, 4].map((index) => pet(`red-${index}`));
    const match = buildAcceptedArenaMatch({
        arenaSize: 4,
        challengerTeamIds: blue.map(({ id }) => id),
        challenger: { pets: blue },
        responderTeam: red,
        petBattleSeed: 7319,
        challengerWarfrontPlan: challengerPlan,
        responderWarfrontPlan: responderPlan,
    });

    assert.deepEqual(match, { blue, red, size: 4, seed: 7319, plans: { blue: challengerPlan, red: responderPlan } });
});

test("Warfront plan parsing fails closed for incomplete or interactive network plans", () => {
    assert.deepEqual(parseWarfrontChallengePlan(challengerPlan), challengerPlan);
    assert.equal(parseWarfrontChallengePlan({ ...challengerPlan, buyPolicy: "off" }), null);
    assert.equal(parseWarfrontChallengePlan({ buyPolicy: "offense", stance: "jungle" }), null);
    assert.equal(buildAcceptedArenaMatch({
        challengerTeamIds: ["blue-1"], challenger: { pets: [pet("blue-1")] }, responderTeam: [pet("red-1")],
    }), null);
});

test("only the invited account with four free pets can open a current Warfront offer", () => {
    const pets = ["red", "gold", "azure", "green"].map(pet);
    const current = {
        id: "arena-current", arenaMatch: true, arenaSize: 4, challengerTeamIds: pets.map(p => p.id),
        fromName: "Gale", toName: "Moss", mode: "clanWarPet", challenger: { pets }, createdAt: 2,
        challengerWarfrontPlan: challengerPlan, petBattleSeed: 445,
    } as DuelChallenge;
    const intent = (changes: Partial<DuelChallenge>, count = 4) => petInvitationEntry({ ...current, ...changes }, "moss", count);
    assert.deepEqual(intent({}), { action: "choose" });
    for (const fields of [{ accepted: true }, { declined: true }, { fromName: "Moss" }, { toName: "Other" }, { id: "" }]) {
        assert.deepEqual(intent(fields), { action: "ignore" });
    }
    assert.equal(intent({}, 3).action, "wait");
    for (const fields of [
        { arenaMatch: false }, { arenaSize: 2 as const }, { petBattleSeed: undefined }, { petBattleSeed: 0 },
        { challengerWarfrontPlan: undefined }, { challengerTeamIds: ["red", "gold", "red", "azure"] },
        { challenger: undefined }, { challengerTeamIds: ["red", "gold", "azure", "unknown"] },
    ]) {
        assert.equal(intent(fields).action, "dismiss");
    }
});

test("the inbox requires the same complete match that the responder sees", () => {
    const pets = ["red", "gold", "azure", "green"].map(pet);
    const notice = {
        arenaSize: 4 as const, challengerTeamIds: pets.map(p => p.id).reverse(),
        challenger: { pets }, responderTeam: pets, petBattleSeed: 431,
        challengerWarfrontPlan: challengerPlan, responderWarfrontPlan: responderPlan,
    };
    assert.deepEqual(buildAcceptedArenaMatch(notice)?.blue, [...pets].reverse());
    for (const change of [
        { petBattleSeed: undefined }, { petBattleSeed: 0 }, { petBattleSeed: 2 ** 31 }, { arenaSize: 2 as const },
        { responderTeam: pets.slice(0, 3) }, { responderTeam: [pets[0], ...pets.slice(0, 3)] },
        { challenger: { pets: [] } }, { challengerTeamIds: ["red", "green", "red", "azure"] },
        { challengerTeamIds: ["red", "gold", "green", "azure", "extra"] },
        { responderTeam: pets.map(p => ({ ...p, speed: NaN })) },
    ]) assert.equal(buildAcceptedArenaMatch({ ...notice, ...change }), null);
    assert.equal(buildAcceptedArenaMatch({ ...notice, challenger: null } as unknown as typeof notice), null);
    assert.equal(buildAcceptedArenaMatch({ ...notice, challenger: { pets: {} } } as unknown as typeof notice), null);
});
