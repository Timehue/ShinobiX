import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MAX_CLAN_POINTS_AWARD } from "../../../../api/_clan-points.js";
import { clanWeekKey } from "../../lib/clan-math";
import { turnInCaches, VILLAGE_TURNIN_MAX_POINTS } from "../../../../api/_hush-infiltration.js";
import { INFIL_CACHE_ITEM_IDS, turnInInfilCaches, type InfilCachePool } from "../../lib/hush-infiltration-api";
import type { Character } from "../../types/character";
import { CacheTurnInButton } from "./CacheTurnInButton";

function renderButton(cache: InfilCachePool, held: number, extra: Partial<Character> = {}) {
    const character = { ...extra, itemStacks: [{ itemId: INFIL_CACHE_ITEM_IDS[cache], count: held }] } as Character;
    return renderToStaticMarkup(createElement(CacheTurnInButton, {
        character, cache, onVersionedCharacter: () => true, inline: true,
    }));
}

test("Clan Hall keeps an odd leftover but will not offer to turn it in alone", () => {
    assert.equal(renderButton("warSupply", 0), "");
    const before = renderButton("warSupply", 3);
    assert.doesNotMatch(before, /\bdisabled=/);
    assert.match(before, /Turn in 2 War Supply Caches for 1 clan point \(3 held\)/);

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
    assert.match(markup, /Turn in 1 War Resource Cache for 1 village merit/);
    assert.doesNotMatch(markup, /\bdisabled=/);
    assert.deepEqual(turnInCaches("warResources", 1), { points: 1, consumed: 1, dest: "village" });
});

test("both halls preview only what fits in one exchange and apply the current clan week", () => {
    assert.match(renderButton("warSupply", 700), new RegExp("Turn in " + MAX_CLAN_POINTS_AWARD * 2 + " War Supply Caches for " + MAX_CLAN_POINTS_AWARD + " clan points"));
    assert.match(renderButton("warResources", 300), new RegExp("Turn in " + VILLAGE_TURNIN_MAX_POINTS + " War Resource Caches for " + VILLAGE_TURNIN_MAX_POINTS + " village merit"));
    const week = { weeklyClanPointsWeek: clanWeekKey() };
    assert.match(renderButton("warSupply", 8, { ...week, weeklyClanPoints: 999 }), /Turn in 2 War Supply Caches for 1 clan point/);
    assert.match(renderButton("warSupply", 8, { ...week, weeklyClanPoints: 1000 }), /disabled=.*Weekly clan point limit reached/);
    assert.match(renderButton("warSupply", 8, { weeklyClanPointsWeek: "2020-W01", weeklyClanPoints: 1000 }), /Turn in 8 War Supply Caches for 4 clan points/);
});

test("the browser sends the previewed quantity and balance and cannot turn zero into all", async (t) => {
    const sent: unknown[] = [];
    t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
        sent.push(JSON.parse(String(init.body)));
        return Response.json({ ok: false, reason: "balance-changed" });
    });
    await assert.rejects(turnInInfilCaches("rill", "warSupply", 0));
    await assert.rejects(turnInInfilCaches("rill", "warSupply", Number.NaN));
    await turnInInfilCaches("rill", "warSupply", 2, 3);
    assert.deepEqual(sent, [{ action: "turn-in", playerName: "rill", cache: "warSupply", count: 2, expectedHeld: 3 }]);
});

test("an exchange reply must reconcile the save, quantity, destination and player", async (t) => {
    const receipt = { ok: true, dest: "clan", points: 1, consumed: 2, remaining: 1,
        character: { name: "rill", itemStacks: [{ itemId: INFIL_CACHE_ITEM_IDS.warSupply, count: 1 }] }, _saveVersion: 8 };
    let body: unknown;
    t.mock.method(globalThis, "fetch", async () => Response.json(body));
    const click = () => turnInInfilCaches("rill", "warSupply", 2, 3);
    for (const broken of [{ _saveVersion: null }, { _saveVersion: 0 }, { character: { name: "other" } },
        { dest: "village" }, { points: 2 }, { consumed: 1 }, { remaining: 0 }, { points: -1 }]) {
        body = { ...receipt, ...broken };
        await assert.rejects(click(), /unconfirmed/i);
    }
    body = receipt;
    assert.deepEqual(await click(), receipt);
});
