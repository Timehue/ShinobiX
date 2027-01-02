import { test } from "node:test";
import assert from "node:assert/strict";
import { weeklyBossRoamState } from "../shared/weekly-boss-roam.js";
import { weeklyBossStandings } from "../shinobij.client/src/lib/weekly-boss-reward-presentation.js";
import { weeklyBossAttemptMatches } from "../shinobij.client/src/lib/weekly-boss-settlement.js";

process.env.NODE_ENV = "test";
process.env.SHINOBIX_QA_MEMORY_KV = "1";
process.env.SESSION_SECRET = "weekly-dispatch-roundtrip-local-only";

test("a real weekly boss opening and its replay belong to one player, encounter and paid run", async () => {
    const { kv } = await import("../api/_storage.js");
    const { issuePlayerToken } = await import("../api/_auth.js");
    const { PET_BREEDING_MIGRATION_VERSION } = await import("../api/pet/_owned-pet.js");
    const { default: handler } = await import("../api/weekly-boss.js");
    const name = "summit-visitor";
    const now = Date.now();
    const boss = { weekKey: "summit-week", aiId: "ashen-dragon", startedAt: now - 60_000 };
    await kv.set("game:weekly-boss-state", {
        ...boss, bossName: "Ashen Dragon", hpMax: 100000, hpRemaining: 100000,
        scaleFactor: 1, damageByPlayer: {}, attemptsByPlayer: {}, expiresAt: now + 3600000,
    });
    const key = "save:" + name;
    await kv.set(key, {
        currentSector: weeklyBossRoamState(boss, now)!.currentSector,
        _saveAt: now, _regenAt: now, _saveVersion: 7,
        character: {
            name, level: 50, hp: 100, maxHp: 100, chakra: 100, maxChakra: 100, stamina: 100, maxStamina: 100,
            petBreedingMigrationVersion: PET_BREEDING_MIGRATION_VERSION, pets: [],
        },
    });
    async function open() {
        let status = 0;
        let data: unknown;
        const response = {
            setHeader: () => response,
            status(code: number) { status = code; return response; },
            json(body: unknown) { data = JSON.parse(JSON.stringify(body)); return response; },
            end() { return response; },
        };
        await handler({
            method: "POST", query: {}, body: {kind:"startFight", weekKey:boss.weekKey},
            headers: { "x-player-token": issuePlayerToken(name) },
            socket: {remoteAddress:"127.0.0.1"},
        } as never, response as never);
        assert.equal(status, 200, JSON.stringify(data));
        return data;
    }
    const first = await open();
    assert.ok(weeklyBossAttemptMatches(first, name, boss));
    const stored = await kv.get<Record<string,unknown>>(key);
    await kv.set(key,{...stored,currentSector:0});
    const retry = await open();
    assert.ok(weeklyBossAttemptMatches(retry, name, boss, first.runId));
    assert.equal(weeklyBossAttemptMatches(retry, name.replace("-", "_"), boss), false);
    assert.equal(weeklyBossAttemptMatches(retry, name, {...boss,startedAt:now}), false);
    assert.equal(weeklyBossAttemptMatches(retry, name, boss, first.runId + "-other"), false);
    assert.equal((await kv.get<Record<string,unknown>>(key))?._saveVersion,stored?._saveVersion);
});

test('the Hall and arena show the same MVP, Core and Key places that the server pays', async () => {
    const { WEEKLY_BOSS_ADMIN_ACTOR, computeWeeklyBossRewardEntries } = await import('../api/weekly-boss.js');
    const damageByPlayer = { [WEEKLY_BOSS_ADMIN_ACTOR]: 99999, idle: 0,
        ...Object.fromEntries(Array.from({ length: 32 }, (_, i) => ['challenger' + i, 18 - Math.floor(i / 2)])) };
    const paid = computeWeeklyBossRewardEntries({ damageByPlayer, weekKey: '2026-W49', aiId: 'summit' });
    const { ranked, top25, staffDamage } = weeklyBossStandings(damageByPlayer);
    assert.equal(staffDamage, 99999);
    assert.deepEqual(ranked, paid.map(p => [p.name, p.damage]));
    assert.deepEqual(top25.map(([name]) => name), paid.filter(p => p.gotKey).map(p => p.name));
    assert.deepEqual(top25.slice(0, 10).map(([name]) => name), paid.filter(p => p.gotCore).map(p => p.name));
    assert.equal(top25[0]?.[0], paid.find(p => p.isMvp)?.name);
});
