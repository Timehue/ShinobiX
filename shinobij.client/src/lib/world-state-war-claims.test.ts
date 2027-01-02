import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { sharedClanWarCache } from "./clan-war-read-api";
import type { Character } from "../types/character";
import { __resetSettledWarClaimsForTest, applyWarCrateGrants, claimServerWarCrates, claimServerWarRewards, hydrateSharedWorldState } from "./world-state";

const originalFetch = globalThis.fetch;
beforeEach(() => __resetSettledWarClaimsForTest());
afterEach(() => { globalThis.fetch = originalFetch; });

const character = { name: "Kaya", village: "Moonshadow Village", clan: "" } as unknown as Character;

function endedWars(count: number) {
    const others = ["Stormveil Village", "Frostfang Village", "Ashen Leaf Village", "Sunscar Village", "Mistvale Village", "Duskreach Village"];
    return others.slice(0, count).map(other => ({
        villages: ["Moonshadow Village", other] as [string, string],
        endedAt: Date.now() - 60_000,
        winnerVillage: "Moonshadow Village",
        warCrateId: `crate-${other}`,
        // Kaya fought: the winner's crate goes only to those who dealt war damage.
        contributions: { kaya: { damage: 30, raids: 1, pvpKills: 0, side: "Moonshadow Village", name: "Kaya" } },
    }));
}

describe("war reward sweep", () => {
    for (const previouslyGranted of [true, false]) it(`a rematch is claimed in the same session after a ${previouslyGranted ? 'granted' : 'no-grant'} predecessor`, async () => {
        const predecessor = { ...endedWars(1)[0], declarationGeneration: 1 };
        hydrateSharedWorldState({ wars: [predecessor] });
        const posted: Array<{ kind: string; warId: string }> = [];
        globalThis.fetch = (async (_input: string | URL | Request, init?: RequestInit) => {
            posted.push(JSON.parse(String(init?.body)));
            const granted = posted.length === 1 ? previouslyGranted : true;
            return new Response(JSON.stringify({ ok: true, granted, crates: granted ? 1 : 0,
                character, _saveVersion: 7 + posted.length }), { status: 200 });
        }) as typeof fetch;
        await claimServerWarRewards(character);
        await claimServerWarRewards(character);
        assert.equal(posted.length, 1);
        hydrateSharedWorldState({ wars: [{ ...predecessor, declarationGeneration: 2, endedAt: Date.now() - 1 }] });
        assert.equal((await claimServerWarRewards(character))?.crates, 1);
        await claimServerWarRewards(character);
        assert.equal(posted.length, 2);
        assert.deepEqual(posted[1], posted[0], 'the server still receives the canonical pair id');
    });
    it("asks about each ended war once per session instead of on every world poll", async () => {
        hydrateSharedWorldState({ wars: endedWars(6) });
        const posted: string[] = [];
        globalThis.fetch = (async (_input: string | URL | Request, init?: RequestInit) => {
            const body = JSON.parse(String(init?.body)) as { warId: string };
            posted.push(body.warId);
            return new Response(JSON.stringify({ ok: true, granted: false, crates: 0, character: { name: "Kaya" }, _saveVersion: 7 }), { status: 200 });
        }) as typeof fetch;

        for (let poll = 0; poll < 5; poll += 1) await claimServerWarRewards(character);

        assert.equal(posted.length, 6, "six wars, one definitive claim each — not 6 x every 15s poll");
        assert.equal(new Set(posted).size, 6);
    });

    it("does not adopt the unchanged save a no-op claim returns", async () => {
        hydrateSharedWorldState({ wars: endedWars(1) });
        globalThis.fetch = (async () => new Response(JSON.stringify({ ok: true, granted: false, character: { name: "Kaya" }, _saveVersion: 7 }), { status: 200 })) as typeof fetch;
        assert.equal(await claimServerWarRewards(character), null);
    });

    it("keeps retrying a war whose claim failed", async () => {
        hydrateSharedWorldState({ wars: endedWars(1) });
        let calls = 0;
        globalThis.fetch = (async () => {
            calls += 1;
            return calls < 3
                ? new Response(JSON.stringify({ error: "Rate limit exceeded.", retryAfterMs: 1000 }), { status: 429 })
                : new Response(JSON.stringify({ ok: true, granted: true, crates: 1, character: { name: "Kaya" }, _saveVersion: 8 }), { status: 200 });
        }) as typeof fetch;

        assert.equal(await claimServerWarRewards(character), null);
        assert.equal(await claimServerWarRewards(character), null);
        const granted = await claimServerWarRewards(character);
        assert.equal(granted?.crates, 1);
        assert.equal(granted?._saveVersion, 8);
        await claimServerWarRewards(character);
        assert.equal(calls, 3, "settled after the grant");
    });

    it("rechecks a no-grant answer after a while, so a lazily-ended clan war still pays", async (t) => {
        t.mock.timers.enable({ apis: ["Date"], now: 1_000_000_000_000 });
        hydrateSharedWorldState({ wars: endedWars(1).map(w => ({ ...w, endedAt: Date.now() - 60_000 })) });
        let calls = 0;
        globalThis.fetch = (async () => {
            calls += 1;
            return new Response(JSON.stringify({ ok: true, granted: false, character: { name: "Kaya" }, _saveVersion: 7 }), { status: 200 });
        }) as typeof fetch;
        await claimServerWarRewards(character);
        await claimServerWarRewards(character);
        assert.equal(calls, 1);
        t.mock.timers.tick(5 * 60_000 + 1);
        await claimServerWarRewards(character);
        assert.equal(calls, 2);
    });

    it("repairs a lost village payment only from this rematch's receipt without a second reward", async () => {
        const war = { ...endedWars(1)[0], id: "harbor", declarationGeneration: 2 };
        hydrateSharedWorldState({ wars: [war] });
        const updated = { ...character, ryo: 7350, claimedWarCrateIds: ["purse-harbor-g2"] };
        let attempts = 0;
        globalThis.fetch = async (_url, init) => {
            const body = JSON.parse(String(init?.body));
            assert.deepEqual(body, { playerName: character.name, kind: "village", warId: "harbor" });
            if (++attempts === 1) throw new Error("Reply lost after payment");
            return Response.json({ ok: true, granted: false, character: updated, _saveVersion: 42,
                crates: 7, purse: 7350, mvp: true, consolation: true, lifetimeDamage: 80 });
        };
        assert.equal(await claimServerWarRewards(character), null);
        assert.deepEqual(await claimServerWarRewards(character), {
            character: updated, _saveVersion: 42, granted: false, crates: 0, purse: 0,
            mvp: false, consolation: false, lifetimeDamage: 0,
        });
        assert.equal(attempts, 2);
        __resetSettledWarClaimsForTest();
        assert.equal(await claimServerWarRewards(updated), null, "no replay once the character has the receipt");
        hydrateSharedWorldState({ wars: [{ ...war, declarationGeneration: 3 }] });
        assert.equal(await claimServerWarRewards(character), null, "prior rematch stays separate");
    });

    it("does not cache an incomplete or wrong-player no-grant response before the real receipt", async () => {
        hydrateSharedWorldState({ wars: [{ ...endedWars(1)[0], id: "ridge" }] });
        const updated = { ...character, ryo: 2350, claimedWarCrateIds: ["stats-ridge"] };
        let reply: unknown;
        globalThis.fetch = async () => Response.json(reply);
        for (reply of [{ ok: true, granted: false }, { ok: true, granted: false, character: updated },
            { ok: true, granted: false, character: { ...updated, name: "Another" }, _saveVersion: 44 }]) {
            assert.equal(await claimServerWarRewards(character), null);
        }
        reply = { ok: true, granted: false, character: updated, _saveVersion: 44 };
        assert.equal((await claimServerWarRewards(character))?._saveVersion, 44);
    });

    it("recovers the matching clan payout from a newer save without replacing a newer village grant", async (t) => {
        const member = { ...character, clan: "Tide Guard" };
        sharedClanWarCache["harbor-clans"] = {
            id: "harbor-clans", clans: ["Tide Guard", "Lantern"], endedAt: Date.now() - 10,
        } as typeof sharedClanWarCache[string];
        t.after(() => { delete sharedClanWarCache["harbor-clans"]; });
        hydrateSharedWorldState({ wars: [] });
        const paid = { ...member, claimedWarCrateIds: ["clan-war-mvp-harbor-clans-tideguard"], ryo: 10_000 };
        const replay = { ok: true, granted: false, character: paid, _saveVersion: 53 };
        globalThis.fetch = async () => Response.json(replay);
        const recovered = await claimServerWarRewards(member);
        assert.deepEqual(recovered?.character, paid);
        assert.equal(recovered?.granted, false);
        __resetSettledWarClaimsForTest();
        hydrateSharedWorldState({ wars: endedWars(1) });
        globalThis.fetch = async (_url, init) => Response.json(JSON.parse(String(init?.body)).kind === "clan"
            ? replay : { ok: true, granted: true, character: { ...paid, ryo: 13_000 }, _saveVersion: 54, purse: 3000 });
        const newest = await claimServerWarRewards(member);
        assert.equal(newest?._saveVersion, 54);
        assert.equal(newest?.purse, 3000);
        assert.equal(newest?.character.ryo, 13_000);
    });

    it("hands back the versioned save a granted crate wrote", async () => {
        hydrateSharedWorldState({ wars: endedWars(1) });
        globalThis.fetch = (async () => new Response(JSON.stringify({ ok: true, granted: true, reason: "granted",
            character: { name: "Kaya", inventory: ["legendary-war-crate"] }, _saveVersion: 12 }), { status: 200 })) as typeof fetch;
        const crates = await claimServerWarCrates(character);
        assert.deepEqual(crates.ids, ["crate-Stormveil Village"]);
        assert.equal(crates._saveVersion, 12);
        assert.ok(crates.character);
    });
});

describe("same-player war receipts", () => {
    const id = 'crate-Stormveil Village';
    const paid = { ...character, inventory: ['legendary-war-crate'], claimedWarCrateIds: [id], warsWon: 1 };

    it('recovers proof of a lost crate reply without mirroring a crate the player already opened', async () => {
        hydrateSharedWorldState({ wars: endedWars(1) });
        const opened = { ...paid, inventory: [] };
        let calls = 0;
        globalThis.fetch = async () => {
            if (++calls === 1) throw Error("Reply dropped after grant");
            return Response.json({ ok: true, granted: false, reason: "already-claimed", character: opened, _saveVersion: 13 });
        };
        assert.equal((await claimServerWarCrates(character)).character, null);
        const recovered = await claimServerWarCrates(character);
        assert.deepEqual(recovered.character, opened);
        assert.equal(recovered._saveVersion, 13);
        assert.deepEqual(recovered.ids, []);
        await claimServerWarCrates(character);
        assert.equal(calls, 2);
    });

    it('will not adopt a duplicate reply that lacks the exact claimed ID', async () => {
        hydrateSharedWorldState({ wars: endedWars(1) });
        globalThis.fetch = async () => Response.json({ ok: true, granted: false, reason: 'already-claimed',
            character: { ...paid, claimedWarCrateIds: ['other'] }, _saveVersion: 14 });
        assert.equal((await claimServerWarCrates(character)).character, null);
    });

    it('does not settle incomplete replies or credit a different player in either claim sweep', async () => {
        hydrateSharedWorldState({ wars: endedWars(1) });
        const confirmed = { ok: true, granted: true, character: paid, _saveVersion: 18, crates: 1 };
        let reply: unknown;
        globalThis.fetch = async () => Response.json(reply);
        for (reply of [{ ...confirmed, granted: "false" }, {}, { ...confirmed, ok: false },
            { ...confirmed, character: { ...paid, name: "Elsewhere" } }, { ...confirmed, _saveVersion: undefined },
            { ...confirmed, _saveVersion: -1 }, { ...confirmed, character: null }]) {
            const crate = await claimServerWarCrates(character);
            assert.deepEqual(crate.ids, []);
            assert.equal(crate.character, null);
            assert.equal(await claimServerWarRewards(character), null);
        }
        reply = confirmed;
        assert.deepEqual((await claimServerWarCrates(character)).ids, [id]);
        assert.equal((await claimServerWarRewards(character))?.crates, 1);
    });

    it('counts only confirmed grants in a sweep and does not add unrelated no-op totals', async () => {
        hydrateSharedWorldState({ wars: endedWars(2) });
        let calls = 0;
        globalThis.fetch = async () => Response.json(++calls === 1
            ? { ok: true, granted: true, character: paid, _saveVersion: 24, crates: 1, purse: 3000 }
            : { ok: true, granted: false, character: paid, _saveVersion: 24, crates: 8, mvp: true, purse: 4000 });
        const result = await claimServerWarRewards(character);
        assert.equal(result?.crates, 1);
        assert.equal(result.purse, 3000);
        assert.equal(result.mvp, false);
    });

    it('mirrors each valid grant only once within and across updates', () => {
        const mirrored = applyWarCrateGrants(paid as unknown as Character, ['another', id, 'another', '']);
        assert.equal(mirrored.count, 1);
        assert.equal(mirrored.character.inventory.length, 2);
        assert.equal(mirrored.character.warsWon, 2);
        assert.deepEqual(mirrored.character.claimedWarCrateIds, [id, 'another']);
        assert.equal(applyWarCrateGrants(mirrored.character, ['another']).character, mirrored.character);
    });
});
