import assert from "node:assert/strict";
import test from "node:test";
import { CHRONICLE_FIELD_DEFINITIONS, getChronicleCard, validateDeckIds } from "../../shared/chronicle-duel.js";
import { DUNGEON_ELEMENTS } from "../../shared/elemental-dungeons.js";
import { CHRONICLE_AI_DECKS } from "./_ai-engine.js";
import { DUNGEON_GUARDIAN_DECKS, dungeonGuardianOpponent } from "./_dungeon-guardian-decks.js";

const levels = (deck: readonly string[]) => {
    const count: Record<number, number> = {};
    for (const id of deck) {
        const card = getChronicleCard(id);
        if (card?.cardClass === "monster") count[card.level] = (count[card.level] ?? 0) + 1;
    }
    return count;
};

test("every guardian deck is a legal 40-card list on the Medium deck's Level curve", () => {
    const curve = levels(CHRONICLE_AI_DECKS.medium);
    for (const element of DUNGEON_ELEMENTS) {
        const { deck } = DUNGEON_GUARDIAN_DECKS[element];
        const checked = validateDeckIds([...deck]);
        assert.ok(checked.valid, `${element}: ${checked.errors.join(" ")}`);
        assert.equal(deck.length, 40, element);
        assert.deepEqual(levels(deck), curve, `${element} keeps the Medium deck's Level curve`);
    }
});

test("every guardian plays only its own element's Monsters, Field and element Snares", () => {
    for (const element of DUNGEON_ELEMENTS) {
        const { deck } = DUNGEON_GUARDIAN_DECKS[element];
        const field = CHRONICLE_FIELD_DEFINITIONS.find((def) => def.boostElement === element)!;
        assert.ok(deck.includes(field.cardId), `${element} carries its Field Jutsu`);
        for (const id of deck) {
            const card = getChronicleCard(id)!;
            if (card.cardClass === "monster") assert.equal(card.element, element, `${element}: ${id}`);
            else {
                const needs = card.effect.requiresFaceUpElement;
                if (needs) assert.equal(needs, element, `${element}: ${id} needs a ${needs} Monster`);
                if (card.effect.boostElement) assert.equal(card.effect.boostElement, element, `${element}: ${id}`);
            }
        }
    }
    assert.equal(new Set(DUNGEON_ELEMENTS.map((element) => DUNGEON_GUARDIAN_DECKS[element].name)).size, 5);
    assert.equal(new Set(DUNGEON_ELEMENTS.map((element) => DUNGEON_GUARDIAN_DECKS[element].deckName)).size, 5);
});

test("a run's element picks its guardian, and a run without one keeps the Medium deck", () => {
    const fire = dungeonGuardianOpponent("Fire")!;
    assert.equal(fire.name, DUNGEON_GUARDIAN_DECKS.Fire.name);
    assert.deepEqual(fire.deck, [...DUNGEON_GUARDIAN_DECKS.Fire.deck]);
    fire.deck.reverse();
    assert.notDeepEqual(fire.deck, [...DUNGEON_GUARDIAN_DECKS.Fire.deck], "the copy can be shuffled without touching the template");
    for (const missing of [undefined, null, "", "fire", "Shadow", 3]) assert.equal(dungeonGuardianOpponent(missing), undefined);
});
