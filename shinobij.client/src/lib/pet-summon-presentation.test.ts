import test from 'node:test';
import assert from 'node:assert/strict';
import { Bone, BufferGeometry, Float32BufferAttribute, Group, Skeleton, SkinnedMesh, Uint16BufferAttribute, Vector3 } from 'three';
import { advancePetCardState, advanceShowdownPresence, type ShowdownPresence, createPetCardState, petCardRigScale, petCardStatePose, PET_KO_HOLD_SECONDS, PET_RECALL_SECONDS, PET_SUMMON_SECONDS, petRecallPose, petSummonPose } from './pet-summon-presentation';

test('pet appears only when the Beast Seal releases, then settles at its exact battle transform', () => {
    assert.equal(petSummonPose(0).visible, false);
    assert.equal(petSummonPose(PET_SUMMON_SECONDS * .48).visible, false);
    assert.equal(petSummonPose(PET_SUMMON_SECONDS * .5).visible, true);
    for (const time of [PET_SUMMON_SECONDS, PET_SUMMON_SECONDS * 10]) {
        const pose = petSummonPose(time);
        assert.equal(pose.scale, 1);
        assert.ok(Math.abs(pose.lift) < 1e-12);
        assert.equal(pose.visible, true);
    }
});

test('a skinned attack socket stays finite before release, through recall and during an interrupted summon', () => {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute([.25, .75, .5], 3));
    geometry.setAttribute('skinIndex', new Uint16BufferAttribute([0, 0, 0, 0], 4));
    geometry.setAttribute('skinWeight', new Float32BufferAttribute([1, 0, 0, 0], 4));
    const skin = new SkinnedMesh(geometry);
    const joint = new Bone();
    skin.add(joint);
    skin.bind(new Skeleton([joint]));
    const body = new Group();
    body.add(skin);
    joint.position.y = .25;
    const state = createPetCardState();
    const sample = (present: boolean, delta: number, visible: boolean) => {
        advancePetCardState(state, { present }, delta);
        const pose = petCardStatePose(state);
        assert.equal(pose.visible, visible);
        body.visible = pose.visible;
        body.scale.setScalar(petCardRigScale(pose));
        if (visible) assert.equal(body.scale.x, pose.scale);
        body.position.set(.71, pose.lift, -2.37);
        body.updateMatrixWorld(true);
        const point = skin.getVertexPosition(0, new Vector3());
        assert.ok(point.distanceTo(new Vector3(.25, 1, .5)) < 1e-9, state.phase + ' misplaced its socket');
        assert.ok(skin.localToWorld(point).toArray().every(Number.isFinite));
    };
    sample(true, 0, false);
    sample(false, 0, false);
    sample(false, PET_RECALL_SECONDS, false);
    sample(true, PET_SUMMON_SECONDS * .55, true);
    sample(true, PET_SUMMON_SECONDS, true);
    sample(false, PET_RECALL_SECONDS * .6, true);
    sample(false, PET_RECALL_SECONDS * .4, false);
});

test('recall holds the fallen pose, absorbs it, then leaves no visible body', () => {
    const state = createPetCardState(true, false);
    advancePetCardState(state, { present: false }, .5, .9);
    assert.equal(state.phase, 'holding');
    assert.equal(petCardStatePose(state).scale, 1);
    advancePetCardState(state, { present: false }, .5, .9);
    assert.equal(state.phase, 'recall');
    assert.equal(petRecallPose(.1).scale, 1);
    assert.ok(petRecallPose(.5).scale < 1);
    assert.equal(petRecallPose(.85).visible, false);
    advancePetCardState(state, { present: false }, PET_RECALL_SECONDS, .9);
    assert.equal(state.phase, 'hidden');
    assert.deepEqual(petCardStatePose(state), { visible: false, scale: 0, lift: 0 });
});

test('respawns and repeated summon/recall cycles reset the complete card cadence', () => {
    const state = createPetCardState();
    for (let cycle = 0; cycle < 5; cycle++) {
        advancePetCardState(state, { present: true }, PET_SUMMON_SECONDS);
        assert.equal(state.phase, 'settled');
        advancePetCardState(state, { present: false }, PET_RECALL_SECONDS);
        assert.equal(state.phase, 'hidden');
        advancePetCardState(state, { present: true }, 0);
        assert.equal(state.phase, 'summon');
        assert.equal(petCardStatePose(state).visible, false);
    }
});

test('leaving during a KO hold starts a complete recall instead of consuming its flight time', () => {
    const state = createPetCardState(true, false);
    advancePetCardState(state, { present: false }, .8, .9);
    assert.equal(state.phase, 'holding');
    advancePetCardState(state, { present: false }, .05, 0);
    assert.equal(state.phase, 'recall');
    assert.equal(state.elapsed, .05);
    assert.equal(petCardStatePose(state).scale, 1);
    advancePetCardState(state, { present: false }, PET_RECALL_SECONDS - .1, 0);
    assert.equal(state.phase, 'recall');
    advancePetCardState(state, { present: false }, .05, 0);
    assert.equal(state.phase, 'hidden');
});

test('host playback pause freezes recall and a rewind restores its opening summon', () => {
    const state = createPetCardState(true, false);
    advancePetCardState(state, { present: false, timeline: 10 }, 0);
    advancePetCardState(state, { present: false, timeline: 10.4 }, .05);
    const pose = petCardStatePose(state);
    for (let i = 0; i < 30; i++) advancePetCardState(state, { present: false, timeline: 10.4 }, .05);
    assert.deepEqual(petCardStatePose(state), pose);
    advancePetCardState(state, { present: true, timeline: 0 }, .05);
    assert.equal(state.phase, 'summon');
    assert.equal(state.elapsed, 0);
});

test('Warfront opponents hold their landing, then recall and return already on the field on replay', () => {
    const state = createPetCardState(true, false);
    const show = (present: boolean, timeline?: number) =>
        advancePetCardState(state, { present, timeline, skipEntrance: true }, .04, PET_KO_HOLD_SECONDS);
    show(true, 12);
    show(false, 12);
    show(false, 12.8);
    for (let i = 0; i < 60; i++) show(false, 12.8);
    assert.equal(state.phase, 'holding');
    assert.deepEqual(petCardStatePose(state), { scale: 1, lift: 0, visible: true });
    show(false, 12 + PET_KO_HOLD_SECONDS + .2);
    assert.equal(state.phase, 'recall');
    // The paper arrives first, then draws the pet off the mark.
    assert.deepEqual(petCardStatePose(state), { scale: 1, lift: 0, visible: true });
    show(false, 12 + PET_KO_HOLD_SECONDS + PET_RECALL_SECONDS * .5);
    assert.ok(petCardStatePose(state).scale < 1);
    assert.ok(petCardStatePose(state).lift > 0);
    show(false, 13 + PET_KO_HOLD_SECONDS + PET_RECALL_SECONDS);
    assert.equal(state.phase, 'hidden');
    show(true, 1);
    assert.equal(state.phase, 'settled');
    show(false, 1.1);
    show(true);
    assert.equal(state.phase, 'settled');
    assert.deepEqual(petCardStatePose(state), { scale: 1, lift: 0, visible: true });
});

test('an interrupted summon never flashes a full-size body on recall', () => {
    const state = createPetCardState();
    advancePetCardState(state, { present: true }, PET_SUMMON_SECONDS * .55);
    const before = petCardStatePose(state);
    advancePetCardState(state, { present: false }, 0);
    assert.equal(petCardStatePose(state).scale, before.scale);
    assert.equal(petCardStatePose(state).lift, before.lift);
    const hidden = createPetCardState();
    advancePetCardState(hidden, { present: false }, 0);
    assert.equal(petCardStatePose(hidden).visible, false);
});

test('reduced motion preserves authoritative presence without scale or flight effects', () => {
    const state = createPetCardState();
    advancePetCardState(state, { present: true }, 0, .9, true);
    assert.deepEqual(petCardStatePose(state), { scale: 1, lift: 0, visible: true });
    advancePetCardState(state, { present: false }, 0, .9, true);
    assert.equal(state.phase, 'hidden');
    advancePetCardState(state, { present: true }, 0, .9, true);
    assert.equal(state.phase, 'settled');
});

test('both sides finish the knockout and leave above the floor before reinforcement, at either speed', () => {
    for (const speed of [1, 2.1]) {
        const presence: ShowdownPresence = { present: true };
        const card = createPetCardState(true, false);
        let timeline = 0;
        const step = (now: number, beat: number) => {
            // Keep the model under hit stop to make sure it cannot strand
            // the returning pet on the replacement's release mark.
            timeline += .0024;
            advanceShowdownPresence(presence, true, now, beat, timeline, .04, speed);
            advancePetCardState(card, presence, .04);
            return petCardStatePose(card);
        };
        for (let i = 0; i < 26; i++) {
            assert.deepEqual(step(i * 40, 3), { visible: true, scale: 1, lift: 0 });
        }
        assert.equal(presence.koAt, 0);
        let size = 1, raised = false;
        const release = 2200 * .49 / speed;
        for (let ms = 0; ms < release; ms += 40) {
            const pose = step(1040 + ms, 4);
            assert.ok(pose.lift >= 0 && pose.scale <= size);
            raised ||= pose.visible && pose.lift > 0 && pose.scale < 1;
            size = pose.scale;
        }
        assert.ok(raised);
        assert.equal(card.phase, 'hidden');
    }
});

test('resuming with a pet already down skips recall, and a new knockout has its own hold', () => {
    const presence: ShowdownPresence = { present: false };
    const card = createPetCardState(false);
    advanceShowdownPresence(presence, true, 10, 4, .05, .05, 1);
    advancePetCardState(card, presence, .05);
    assert.equal(card.phase, 'hidden');
    assert.equal(presence.koAt, undefined);
    advanceShowdownPresence(presence, false, 60, 5, .1, .05, 1);
    advancePetCardState(card, presence, .05, 0, true);
    assert.equal(card.phase, 'settled');
    advanceShowdownPresence(presence, true, 80, 5, .12, .02, 1);
    advanceShowdownPresence(presence, true, 2479, 5, 2.519, .02, 1);
    assert.ok(presence.present);
    advanceShowdownPresence(presence, true, 2480, 5, 2.52, .001, 1);
    advancePetCardState(card, presence, .001, 0, true);
    assert.equal(card.phase, 'hidden');
    advanceShowdownPresence(presence, false, 2500, 6, 2.54, .02, 1);
    assert.equal(presence.koAt, undefined);
    assert.equal(presence.koBeat, undefined);
    assert.ok(presence.present);
});
