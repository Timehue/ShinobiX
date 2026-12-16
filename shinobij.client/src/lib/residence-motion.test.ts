import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HOME_SKILLS } from '../../../shared/residence';
import { practicePose } from './residence-motion';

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
