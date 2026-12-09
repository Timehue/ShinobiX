// The intro's song plays once, then the village's theme takes over (owner,
// 2026-12-07: "when it finishes the song have it go into the village music").
import test from "node:test";
import assert from "node:assert/strict";
import { setAcademySoundDefault } from "./pet-music";
import { startVnScore, stopVnScore, VN_SCORE_TRACKS } from "./vn-cinematic-score";

class FakeAudio {
    static all: FakeAudio[] = [];
    src = "";
    loop = false;
    preload = "";
    volume = 0;
    muted = false;
    paused = true;
    currentTime = 0;
    playbackRate = 1;
    onended: (() => void) | null = null;
    constructor() { FakeAudio.all.push(this); }
    play(): Promise<void> { this.paused = false; return Promise.resolve(); }
    pause(): void { this.paused = true; }
    end(): void { this.paused = true; this.onended?.(); }
}

const g = globalThis as unknown as Record<string, unknown>;
g.Audio = FakeAudio;
g.window = {
    requestAnimationFrame: (cb: (t: number) => void) => setTimeout(() => cb(performance.now() + 60_000), 0),
    cancelAnimationFrame: (id: ReturnType<typeof setTimeout>) => clearTimeout(id),
};
setAcademySoundDefault(true); // sound on, as for a new player in the intro

const playing = () => FakeAudio.all.filter((a) => !a.paused).map((a) => a.src);
const settle = () => new Promise((r) => setTimeout(r, 5));

test("the intro's song plays once, then hands over to the village's theme", async () => {
    startVnScore("intro", { then: "frostfang" });
    const song = FakeAudio.all.find((a) => a.src === VN_SCORE_TRACKS.intro);
    assert.ok(song, "the song is loaded");
    assert.equal(song.loop, false, "the song does not loop");
    assert.deepEqual(playing(), [VN_SCORE_TRACKS.intro]);

    song.end();
    await settle();
    assert.deepEqual(playing(), [VN_SCORE_TRACKS.frostfang]);
    const theme = FakeAudio.all.find((a) => a.src === VN_SCORE_TRACKS.frostfang);
    assert.equal(theme?.loop, true, "the village theme loops for the rest of the scene");

    // The scene asks for its score again on every phase change (vow, companion
    // pick). That must not restart the song.
    startVnScore("intro", { then: "frostfang" });
    await settle();
    assert.deepEqual(playing(), [VN_SCORE_TRACKS.frostfang]);

    // A fresh intro (after the scene stopped its score) starts with the song again.
    stopVnScore(0);
    startVnScore("intro", { then: "frostfang" });
    assert.deepEqual(playing(), [VN_SCORE_TRACKS.intro]);
    stopVnScore(0);
});

test("a track started without a follow-up still loops", async () => {
    startVnScore("stormveil");
    const deck = FakeAudio.all.find((a) => a.src === VN_SCORE_TRACKS.stormveil && !a.paused);
    assert.equal(deck?.loop, true);
    stopVnScore(0);
});
