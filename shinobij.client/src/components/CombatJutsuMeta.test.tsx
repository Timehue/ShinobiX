import { strict as assert } from "node:assert";
import { it } from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { Character } from "../types/character";
import { adjustedCombatApCost } from "../lib/combat-action-display.js";
import { CombatJutsuMeta } from "./CombatJutsuMeta.js";

(globalThis as typeof globalThis & { React: typeof React }).React = React;

it("PvP sealed resource costs override drifting local mastery and character data", () => {
    const character = {
        level: 100,
        specialty: "Ninjutsu",
        jutsuMastery: [{ jutsuId: "sealed", level: 50, xp: 0 }],
    } as Character;
    const html = renderToStaticMarkup(
        <CombatJutsuMeta
            character={character}
            jutsu={{ id: "sealed", ap: 40, chakraCost: 1, staminaCost: 2 }}
            sealedResourceCosts={{ chakraCost: 321, staminaCost: 654 }}
        />,
    );
    assert.match(html, /321 CP/);
    assert.match(html, /654 SP/);
    assert.doesNotMatch(html, />1 CP|>2 SP/);
});

it("displays the exact AP used by the button and the real target of a self buff", () => {
    const character = { level: 50, specialty: "Ninjutsu", jutsuMastery: [] } as unknown as Character;
    for (const name of ["Lag", "Overclock"]) {
        const statuses = [{ name, activeRound: 1 }];
        const apCost = adjustedCombatApCost(statuses, 40, 1);
        const html = renderToStaticMarkup(
            <CombatJutsuMeta
                character={character}
                jutsu={{ id: "buff", ap: 40, target: "OPPONENT", effectPower: 0, tags: [{ name: "Reflect" }] }}
                apCost={apCost}
                round={1}
                statuses={statuses}
            />,
        );
        assert.ok(html.includes(`>${apCost} <span>AP</span>`), html);
        assert.match(html, /Single · Self/);
    }
});
