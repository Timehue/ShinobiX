import assert from 'node:assert/strict';
import test from 'node:test';
import { PET_TECHNIQUE_TAKES, petTechniquePose, petTechniqueStyle, petTechniqueTake } from './pet-technique-pose';

test('equipped physical techniques and spells get distinct bounded accents', () => {
    const names = ['Quick Jab', 'Open Wound', 'Earth Breaker', 'Eclipse Fang', 'Water Pulse'];
    const styles = names.map((name, i) => petTechniqueStyle(name, i === 4));
    assert.deepEqual(styles, ['jab', 'sweep', 'heavy', 'lunge', 'channel']);
    const poses = styles.map(style => petTechniquePose(style, 'strike', 0));
    assert.equal(new Set(poses.map(p => JSON.stringify(p))).size, 5);
    for (const style of styles) for (const motion of ['windup', 'strike', 'recover']) {
        for (let i = 0; i <= 100; i++) {
            const pose = petTechniquePose(style, motion, i / 100);
            assert.ok(Object.values(pose).every(value => Math.abs(value) <= .1));
            assert.deepEqual(Object.keys(pose), ['pitch', 'yaw', 'roll'], 'no root displacement or mesh stretch');
        }
    }
});
test('move accents release before idle, reactions, locomotion and defeat', () => {
    const zero = { pitch: 0, yaw: 0, roll: 0 };
    for (const style of ['jab', 'sweep', 'heavy', 'lunge', 'channel', 'roar', 'rise'] as const) {
        assert.deepEqual(petTechniquePose(style, 'windup', 0), zero);
        assert.deepEqual(petTechniquePose(style, 'recover', 1), zero);
        for (const motion of ['idle', 'guard', 'rest', 'stagger', 'dead', 'run', 'dodge']) {
            assert.deepEqual(petTechniquePose(style, motion, .5), zero);
        }
        assert.ok(Object.values(petTechniquePose(style, 'strike', NaN)).every(Number.isFinite));
    }
    assert.equal(petTechniqueStyle(), 'neutral');
});
test('the engine move kind picks the body language before the move name', () => {
    assert.equal(petTechniqueStyle('Venom Fang', false, 'debuff'), 'roar');
    assert.equal(petTechniqueStyle('Thunder Howl', true, 'stun'), 'roar');
    assert.equal(petTechniqueStyle('Tail Ward', false, 'barrier'), 'rise');
    assert.equal(petTechniqueStyle('Mending Rain', true, 'heal'), 'rise');
    assert.equal(petTechniqueStyle('Quick Jab', false, 'crush'), 'heavy');
    assert.equal(petTechniqueStyle('Eclipse Fang', false, 'damage'), 'lunge');
    for (const style of ['roar', 'rise'] as const) for (const motion of ['windup', 'strike', 'recover']) {
        for (let i = 0; i <= 100; i++) {
            const pose = petTechniquePose(style, motion, i / 100);
            assert.ok(Object.values(pose).every(value => Number.isFinite(value) && Math.abs(value) <= .1));
            assert.deepEqual(Object.keys(pose), ['pitch', 'yaw', 'roll']);
        }
    }
    const roar = petTechniquePose('roar', 'strike', .3), rise = petTechniquePose('rise', 'strike', .3);
    assert.ok(roar.pitch < 0 && rise.pitch < 0, 'both lift the head and chest');
    assert.notDeepEqual(roar, rise);
});

test('bites, rakes, slams, roars, casts and rises each pick their own move take; others keep the attack take', () => {
    assert.equal(petTechniqueTake(petTechniqueStyle('Eclipse Fang', false)), 'bite');
    assert.equal(petTechniqueTake(petTechniqueStyle('Open Wound', false)), 'swipe');
    assert.equal(petTechniqueTake(petTechniqueStyle('Earth Breaker', false)), 'slam');
    assert.equal(petTechniqueTake(petTechniqueStyle('Frost Glare', false, 'stun')), 'roar');
    assert.equal(petTechniqueTake(petTechniqueStyle('Flame Burst', true)), 'blast');
    assert.equal(petTechniqueTake(petTechniqueStyle('Tidal Mending', true, 'heal')), 'rise');
    for (const style of ['jab', 'neutral'] as const) assert.equal(petTechniqueTake(style), null);
    assert.deepEqual([...PET_TECHNIQUE_TAKES].sort(), ['bite', 'blast', 'rise', 'roar', 'slam', 'swipe']);
});
