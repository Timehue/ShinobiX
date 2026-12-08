// Sound is on by default for a new player through the Academy, and the muted
// default returns at graduation. An explicit choice always wins. A first-time
// streamer asked "is there sound?" over a silent intro because the game was
// muted until the player found Settings.
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { isAudioMuted, isAudioMutedWithAcademyDefault, setAcademySoundDefault, setAudioMuted, subscribeAudioMute } from "./pet-music";
import { academySoundDefaultActive } from "./academy-sound-default";

class MemoryStorage {
    private readonly values = new Map<string, string>();
    getItem(key: string): string | null { return this.values.get(key) ?? null; }
    setItem(key: string, value: string): void { this.values.set(key, value); }
    removeItem(key: string): void { this.values.delete(key); }
    clear(): void { this.values.clear(); }
}

const storage = new MemoryStorage();
Object.defineProperty(globalThis, "localStorage", { value: storage, configurable: true, writable: true });

afterEach(() => {
    storage.clear();
    setAcademySoundDefault(false);
});

test("with no saved choice, sound is off outside the Academy and on inside it", () => {
    assert.equal(isAudioMuted(), true);
    setAcademySoundDefault(true);
    assert.equal(isAudioMuted(), false);
    setAcademySoundDefault(false);
    assert.equal(isAudioMuted(), true, "graduation brings the muted default back");
});

test("an explicit choice beats the Academy default either way", () => {
    setAcademySoundDefault(true);
    setAudioMuted(true);
    assert.equal(isAudioMuted(), true, "a player who mutes during the intro stays muted");
    setAudioMuted(false);
    setAcademySoundDefault(false);
    assert.equal(isAudioMuted(), false, "a player who chose sound keeps it after graduation");
});

test("changing the default notifies the audio owners once", () => {
    let calls = 0;
    const unsubscribe = subscribeAudioMute(() => { calls += 1; });
    setAcademySoundDefault(true);
    setAcademySoundDefault(true);
    setAcademySoundDefault(false);
    unsubscribe();
    assert.equal(calls, 2);
});

test("the pure read matches what the default would give", () => {
    assert.equal(isAudioMutedWithAcademyDefault(true), false);
    assert.equal(isAudioMutedWithAcademyDefault(false), true);
    storage.setItem("audioMuted", "1");
    assert.equal(isAudioMutedWithAcademyDefault(true), true);
});

test("the default is on from the intro to graduation, and never logged out", () => {
    for (const step of ["academyIntro", "companionIntro", "inventory", "academySpar", "training", "sectorReturn"] as const) {
        assert.equal(academySoundDefaultActive(step, true), true, step);
    }
    assert.equal(academySoundDefaultActive("done", true), false);
    assert.equal(academySoundDefaultActive(undefined, true), false, "veterans with no step keep the muted default");
    assert.equal(academySoundDefaultActive("academyIntro", false), false);
});
