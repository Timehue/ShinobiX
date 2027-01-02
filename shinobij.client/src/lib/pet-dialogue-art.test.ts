import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { STARTER_PETS } from '../data/starter-pets';
import { petDialogueImage } from './pet-dialogue-art';
import { petPoseImage } from './pet-battle-anim';
import { petScenicPortraitImage } from './pet-scenic-portrait';

test('the speaker follows the saved stage, even on old owned and encounter ids', () => {
    for (const { pet } of STARTER_PETS) {
        const art = petDialogueImage(pet);
        assert.notEqual(art, petPoseImage(pet));
        assert.notEqual(art, petScenicPortraitImage(pet));
        for (const instance of [
            { ...pet, id: 'instance', templateId: pet.id },
            { ...pet, id: pet.id + ':owned' },
            { ...pet, id: pet.id + '-1700000000000' },
        ]) {
            assert.equal(petDialogueImage(instance), art);
            for (const evolutionStage of [1, 2] as const) {
                assert.equal(petDialogueImage({ ...instance, evolutionStage }), petPoseImage({ ...pet, evolutionStage }));
            }
        }
    }
});

test('each starter speech cutout ships uncropped with clean transparent edges', async () => {
    for (const { pet } of STARTER_PETS) {
        const [path, version] = petDialogueImage(pet).split('?v=');
        assert.equal(path, `/academy-companions/${pet.id}.webp`);
        const bytes = readFileSync(new URL(`../../public${path}`, import.meta.url));
        assert.equal(version, createHash('sha256').update(bytes).digest('hex').slice(0, 12));
        const { data, info } = await sharp(bytes).raw().toBuffer({ resolveWithObject: true });
        const { width, height } = info;
        assert.deepEqual([width, height, info.channels], [512, 512, 4]);
        let solid = 0;
        let fringe = 0;
        // Check a two-pixel band inside the outline. The old Gale Chick had
        // pale matte patches at its cheek, wing and toes on dark scenes.
        const offsets = [1, -1, width, -width, 2, -2, 2 * width, -2 * width];
        for (let p = 0; p < data.length; p += 4) {
            if (data[p + 3] < 10) continue;
            const x = p / 4 % width;
            const y = Math.floor(p / 4 / width);
            assert.ok(Math.min(x, y, width - x - 1, height - y - 1) >= 12, pet.id);
            if (data[p + 3] > 240) solid++;
            const low = Math.min(data[p], data[p + 1], data[p + 2]);
            if (low > 128 && Math.max(data[p], data[p + 1], data[p + 2]) - low < 50
                && offsets.some(d => data[p + 4 * d + 3] < 10)) fringe++;
        }
        assert.ok(solid > width * height / 4, pet.id);
        // A few touches of pale ink on the seal's whiskers and tortoise claws.
        const tolerance = pet.id === 'starter-water' || pet.id === 'starter-earth' ? 6 : 0;
        assert.ok(fringe <= tolerance, `${pet.name} has ${fringe} light edge pixels`);
    }
});
