import assert from "node:assert/strict";
import test from "node:test";
import { noteServerTime, resetServerClock } from "./server-clock";
import { publishWeeklyBossCard, subscribeWeeklyBossCard, weeklyBossCardSnapshot } from "./weekly-boss";

test("the hub distinguishes unknown status, quiet weeks, real hunts and paid events", () => {
    const window = { weekKey: "autumn", aiId: "summit", startedAt: Date.now() - 40_000, damageByPlayer: {} };
    try {
        for (const input of [undefined, {}, { ...window, startedAt: NaN }]) {
            publishWeeklyBossCard(input);
            assert.deepEqual(weeklyBossCardSnapshot(), { bossId: "", badge: "View hunts", active: false });
        }
        publishWeeklyBossCard(null);
        assert.equal(weeklyBossCardSnapshot().badge, "Weekly idle");
        publishWeeklyBossCard(window);
        assert.deepEqual(weeklyBossCardSnapshot(), { bossId: "summit", badge: "Weekly live", active: true });
        publishWeeklyBossCard({ ...window, rewardsDistributed: true });
        assert.deepEqual(weeklyBossCardSnapshot(), { bossId: "summit", badge: "Weekly ended", active: false });
        publishWeeklyBossCard({ ...window, startedAt: Date.now() - 73 * 60 * 60_000 });
        assert.equal(weeklyBossCardSnapshot().active, false);
    } finally {
        publishWeeklyBossCard(undefined);
    }
});

test("the hub changes at the server deadline, drops old timers on replacement and ignores score-only updates", () => {
    const now = Date.now();
    const boss = { weekKey: "autumn", aiId: "summit", startedAt: now + 30_000, expiresAt: now + 90_000, damageByPlayer: {} };
    const badges: string[] = [];
    const stop = subscribeWeeklyBossCard(() => badges.push(weeklyBossCardSnapshot().badge));
    try {
        publishWeeklyBossCard(boss);
        noteServerTime(now + 60_000);
        const live = weeklyBossCardSnapshot();
        publishWeeklyBossCard({ ...boss, damageByPlayer: { brook: 321 } });
        assert.equal(weeklyBossCardSnapshot(), live);
        noteServerTime(now + 120_000);
        assert.deepEqual(badges, ["Weekly soon", "Weekly live", "Weekly ended"]);
        publishWeeklyBossCard({ ...boss, aiId: "brook", startedAt: now - 10_000, expiresAt: now + 500_000 });
        noteServerTime(now);
        assert.deepEqual(weeklyBossCardSnapshot(), { bossId: "brook", badge: "Weekly live", active: true });
        assert.equal(badges.length, 4);
        stop();
        publishWeeklyBossCard(null);
        assert.equal(badges.length, 4);
    } finally {
        stop();
        publishWeeklyBossCard(undefined);
        resetServerClock();
    }
});
