import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HOME_SKILLS } from '../../../shared/residence';
import { practicePose } from './residence-motion';

test('equipped combat training only plays attacks, including the longer variation', () => {
    const cells = new Set<number>();
    for (let t = 0; t < 90000; t += 33) {
        cells.add(practicePose('vanguard', t, true).frame);
        assert.deepEqual(practicePose('healer', t, true), practicePose('healer', t));
    }
    assert.deepEqual([...cells].sort(), [0, 1, 2, 3]);
});

test('every Home routine reaches eight hand-painted poses and stays in bounds through five hours', () => {
    for (const skill of HOME_SKILLS) {
        const seen = new Set<number>();
        for (let time = 0; time < 90000; time += 33) {
            const { frame, phase } = practicePose(skill, time);
            seen.add(frame);
            assert.ok(phase >= 0 && phase <= 1);
        }
        assert.deepEqual([...seen].sort(), [0,1,2,3,4,5,6,7], skill);
        assert.ok(seen.has(practicePose(skill, 18000000).frame));
    }
});
