import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { PET_SUMMON_KINDS } from '../lib/pet-summon-index';

test('every companion form ships a transparent four-pose capture strip', async () => {
    for (const id of PET_SUMMON_KINDS.keys()) {
        const path = fileURLToPath(new URL(`../../public/pet-capture/${id}.webp`, import.meta.url));
        const { width, height, hasAlpha } = await sharp(path).metadata();
        assert.deepEqual([width, height, hasAlpha], [1024, 256, true], id);
    }
});
