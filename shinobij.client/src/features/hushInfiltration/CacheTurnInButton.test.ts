import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { turnInCaches } from "../../../../api/_hush-infiltration.js";
import { INFIL_CACHE_ITEM_IDS, type InfilCachePool } from "../../lib/hush-infiltration-api";
import type { Character } from "../../types/character";
import { CacheTurnInButton } from "./CacheTurnInButton";

function renderButton(cache: InfilCachePool, held: number) {
    const character = { itemStacks: [{ itemId: INFIL_CACHE_ITEM_IDS[cache], count: held }] } as Character;
    return renderToStaticMarkup(createElement(CacheTurnInButton, {
        character, cache, onVersionedCharacter: () => true, inline: true,
    }));
}

test("Clan Hall keeps an odd leftover but will not offer to turn it in alone", () => {
    assert.equal(renderButton("warSupply", 0), "");
    const before = renderButton("warSupply", 3);
    assert.doesNotMatch(before, /\bdisabled=/);
    assert.match(before, /Turn in 3 War Supply Caches/);

    const conversion = turnInCaches("warSupply", 3);
    assert.deepEqual(conversion, { points: 1, consumed: 2, dest: "clan" });
    const after = renderButton("warSupply", 3 - conversion.consumed);
    assert.match(after, /<button[^>]*\bdisabled=/);
    assert.match(after, /2 War Supply Caches needed \(1 held\)/);
    assert.doesNotMatch(after, /Turn in 1 War Supply Caches/);
    assert.doesNotMatch(renderButton("warSupply", 2), /\bdisabled=/);
});

test("Town Hall still accepts one War Resource Cache", () => {
    const markup = renderButton("warResources", 1);
    assert.match(markup, /Turn in 1 War Resource Caches/);
    assert.doesNotMatch(markup, /\bdisabled=/);
    assert.deepEqual(turnInCaches("warResources", 1), { points: 1, consumed: 1, dest: "village" });
});
