import { beforeEach, describe, it } from "node:test";
import { strict as assert } from "node:assert";
import type { Character } from "../types/character";
import {
    ARENA_SAVE_TTL_MS,
    arenaStoryCtxKey,
    arenaStoryKindReader,
    BATTLE_LOCK_RESOLVED_KEY,
    readArenaStoryContext,
    retryResolvedBattleLock,
    battleResumeStateExists,
    type ClientBattleLock,
} from "./battle-save";

class MemoryStorage implements Storage {
    private readonly items = new Map<string, string>();

    get length(): number {
        return this.items.size;
    }

    clear(): void {
        this.items.clear();
    }

    getItem(key: string): string | null {
        return this.items.get(key) ?? null;
    }

    key(index: number): string | null {
        return Array.from(this.items.keys())[index] ?? null;
    }

    removeItem(key: string): void {
        this.items.delete(key);
    }

    setItem(key: string, value: string): void {
        this.items.set(key, value);
    }
}

const storage = new MemoryStorage();
Object.defineProperty(globalThis, "localStorage", { value: storage, configurable: true });

function lock(kind: string): ClientBattleLock {
    return { battleId: `${kind}-lock`, kind, screen: kind, startedAt: Date.now() };
}

function character(overrides: Partial<Character> = {}): Character {
    return {
        name: "ResumeRisk",
        storyProgress: 2,
        hollowGateRun: null,
        ...overrides,
    } as Character;
}

function writeArenaSnapshot(name = "ResumeRisk", ageMs = 0): void {
    localStorage.setItem(`arena.battle.v3.${name}`, JSON.stringify({
        battleStarted: true,
        savedAt: Date.now() - ageMs,
    }));
}

describe("battle resume state checks", () => {
    beforeEach(() => {
        localStorage.clear();
    });

    it("checks a finished fight until a matching clear is confirmed and leaves a newer fight alone", async (t) => {
        const localId = "finished-fight";
        localStorage.setItem(BATTLE_LOCK_RESOLVED_KEY, localId);
        let respond: () => Promise<Response> = async () => { throw new Error("Lost connection"); };
        const post = t.mock.method(globalThis, "fetch", () => respond());
        const retry = () => retryResolvedBattleLock("ResumeRisk", localId);
        await retry();
        assert.equal(localStorage.getItem(BATTLE_LOCK_RESOLVED_KEY), localId);
        respond = async () => Response.json({ ok: false });
        await retry();
        assert.equal(localStorage.getItem(BATTLE_LOCK_RESOLVED_KEY), localId);
        respond = async () => Response.json({ ok: true }, { status: 503 });
        await retry();
        assert.equal(localStorage.getItem(BATTLE_LOCK_RESOLVED_KEY), localId);
        respond = async () => Response.json({ ok: true });
        const pending = retry();
        localStorage.setItem(BATTLE_LOCK_RESOLVED_KEY, "other-fight");
        await pending;
        assert.equal(localStorage.getItem(BATTLE_LOCK_RESOLVED_KEY), "other-fight");
        localStorage.setItem(BATTLE_LOCK_RESOLVED_KEY, localId);
        await retry();
        assert.equal(localStorage.getItem(BATTLE_LOCK_RESOLVED_KEY), null);
        assert.equal(post.mock.callCount(), 5);
        for (const call of post.mock.calls) {
            const [url, init] = call.arguments as unknown as [string, RequestInit];
            assert.equal(url, "/api/battle/lock");
            assert.deepEqual(JSON.parse(String(init.body)), { action: "resolve", playerName: "ResumeRisk", battleId: localId });
        }
    });

    it("reads the legacy destination once per restore and skips unused reads", (t) => {
        const key = arenaStoryCtxKey("Journey");
        const get = t.mock.method(localStorage, "getItem");
        const readKind = arenaStoryKindReader("Journey");
        assert.equal(get.mock.callCount(), 0);
        localStorage.setItem(key, JSON.stringify({ battle: { kind: "academySparring" }, savedAt: Date.now() }));
        assert.equal(readKind(), "academySparring");
        localStorage.removeItem(key);
        assert.equal(readKind(), "academySparring");
        assert.equal(get.mock.callCount(), 1);
        const next = arenaStoryKindReader("Journey");
        assert.equal(next(), null);
        assert.equal(next(), null);
        assert.equal(get.mock.callCount(), 2);
    });

    it("uses a recent story route only for that character and rejects corrupt or stale context", () => {
        const name = "ResumeRisk", battle = { kind: "dungeonAi" };
        const write = (savedAt: unknown, context: unknown = battle) =>
            localStorage.setItem(arenaStoryCtxKey(name), JSON.stringify({ battle: context, savedAt }));
        write(Date.now());
        assert.deepEqual(readArenaStoryContext(name)?.battle, battle);
        assert.equal(readArenaStoryContext("OtherPlayer"), null);
        for (const value of ["bad time", undefined, 0, Date.now() - ARENA_SAVE_TTL_MS - 1, Date.now() + 86_400_000]) {
            write(value);
            assert.equal(readArenaStoryContext(name), null);
        }
        for (const value of [null, [], 1, "legacy", {}, { kind: ["academySparring"] }]) {
            write(Date.now(), value);
            assert.equal(readArenaStoryContext(name), null);
        }
        localStorage.setItem(arenaStoryCtxKey(name), "{");
        assert.equal(readArenaStoryContext(name), null);
    });

    it("never resumes retired local Arena locks, even when a legacy snapshot is live", () => {
        assert.equal(battleResumeStateExists(lock("arena"), "ResumeRisk", character()), false);

        writeArenaSnapshot();
        assert.equal(battleResumeStateExists(lock("arena"), "ResumeRisk", character()), false);

        writeArenaSnapshot("ResumeRisk", ARENA_SAVE_TTL_MS + 1);
        assert.equal(battleResumeStateExists(lock("arena"), "ResumeRisk", character()), false);
    });

    it("never resumes a retired storyBoss lock, even with a leftover local snapshot", () => {
        localStorage.setItem("storyBoss.battle.v1.ResumeRisk", JSON.stringify({
            storyProgress: 2,
            bossHp: 10,
            playerHp: 10,
            savedAt: Date.now(),
        }));
        assert.equal(battleResumeStateExists(lock("storyBoss"), "ResumeRisk", character()), false);
    });

    it("never resumes retired local Endless or arena-story locks", () => {
        const fakeAi = { id: "scaled-ai", name: "Scaled AI" };
        assert.equal(battleResumeStateExists(lock("endless"), "ResumeRisk", character()), false);
        writeArenaSnapshot();
        assert.equal(battleResumeStateExists(lock("endless"), "ResumeRisk", character()), false);

        localStorage.clear();
        writeArenaSnapshot();
        localStorage.setItem(arenaStoryCtxKey("ResumeRisk"), JSON.stringify({
            battle: { kind: "weeklyBoss" },
            aiId: "scaled-ai",
            ai: fakeAi,
            savedAt: Date.now(),
        }));
        assert.equal(battleResumeStateExists(lock("arenaStory"), "ResumeRisk", character()), false);

        localStorage.removeItem(arenaStoryCtxKey("ResumeRisk"));
        assert.equal(battleResumeStateExists(lock("arenaStory"), "ResumeRisk", character()), false);
    });

    it("retires hollow-gate tile locks even while a run is active", () => {
        assert.equal(battleResumeStateExists(lock("hollowGateTiles"), "ResumeRisk", character()), false);
        assert.equal(battleResumeStateExists(lock("hollowGateTiles"), "ResumeRisk", character({
            hollowGateRun: { completed: true },
        })), false);
        assert.equal(battleResumeStateExists(lock("hollowGateTiles"), "ResumeRisk", character({
            hollowGateRun: { completed: false },
        })), false);
    });
});
