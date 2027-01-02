import assert from "node:assert/strict";
import test from "node:test";
import { AnimationClip, Quaternion, QuaternionKeyframeTrack, Vector3 } from "three";
import { companionAnimations } from "./companion-animation";

function turn(key: string, yaw: number) {
    const axis = new Vector3(0, 1, 0);
    const keys = [yaw, yaw / 2].flatMap(v => new Quaternion().setFromAxisAngle(axis, v).toArray());
    return new QuaternionKeyframeTrack(key + ".quaternion", [0, 1], keys);
}

test("standing actions keep all nine curved tail joints without rebinding the recorded channels", () => {
    const names = ["tail_1", "tail_flex_2", "tail_flex_3", "tail_2", "tail_flex_5",
        "tail_flex_6", "tail_3", "tail_flex_8", "tail_flex_9"];
    const idle = new AnimationClip("trail_idle", 2, names.map((key, i) => turn(key, .37 + .03 * i)));
    const actions = ["guard", "rest", "entrance", "gallop_jump", "victory", "idle_hitreact1", "death"];
    const bank = actions.map(key => new AnimationClip(key, 1, [turn("bank_spine", .2)]));
    const greet = new AnimationClip("greeting", 2, [turn("tail_1", .42)]);
    const overlay = new AnimationClip("custom", 1, [turn("bank_head", .13), turn("tail_1", .02)]);
    const output = companionAnimations([...bank, idle, greet, overlay]);
    assert.equal(output.length, actions.length + 2);
    for (const [i, original] of bank.entries()) {
        const next = output[i];
        assert.equal(original.tracks.length, 1);
        assert.equal(next.tracks.length, 10);
        assert.equal(next.tracks[0], original.tracks[0]);
        assert.equal(next.duration, original.duration);
        assert.equal(next.name, original.name);
        for (const [j, track] of next.tracks.slice(1).entries()) {
            assert.equal(track.name, idle.tracks[j].name);
            assert.deepEqual(track.values, idle.tracks[j].values.slice(0, 4));
        }
    }
    assert.equal(output.at(-2), greet);
    assert.equal(output.at(-1)!.tracks.length, 10);
    assert.equal(output.at(-1)!.tracks[1], overlay.tracks[1]);
    assert.equal(idle.tracks[0].times.length, 2);
});

test("a shorter tail keeps its original attacks and the selected swimming movement", () => {
    const action = new AnimationClip("guard", 1, [turn("bank_spine", .2)]);
    const idle = new AnimationClip("trail_idle", 2, [turn("tail_flex_6", .14)]);
    const swim = new AnimationClip("trail_walk", 2, [turn("tail_flex_6", -.41)]);
    const originals = [action, idle, swim, new AnimationClip("walk", .8, []), new AnimationClip("idle", 1, [])];
    const [guard, walk, ready] = companionAnimations(originals);
    assert.equal(guard, action);
    assert.equal(walk.name, "walk");
    assert.equal(walk.tracks, swim.tracks);
    assert.equal(ready.tracks, idle.tracks);
});
