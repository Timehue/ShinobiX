import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { copies, output, emblems, menuDetails } from './gen-menu-art.mjs';

test('menu copies are complete, smaller than the paintings and keep their aspect ratios', async () => {
    for (const folder of [output, emblems, menuDetails]) {
        const expected = copies.filter(copy => copy.destination.startsWith(folder + path.sep))
            .map(copy => path.relative(folder, copy.destination)).sort();
        const actual = fs.readdirSync(folder, { recursive: true }).filter(file => file.endsWith('.webp')).sort();
        assert.deepEqual(actual, expected);
    }
    for (const { source, destination, width } of copies) {
        const hero = await sharp(source).metadata();
        const copy = await sharp(destination).metadata();
        assert.equal(copy.format, 'webp', destination);
        assert.equal(copy.width, width, destination);
        assert.ok(Math.abs(copy.height - width * hero.height / hero.width) <= 1, destination);
        assert.equal(copy.hasAlpha, hero.hasAlpha, destination);
        assert.ok(fs.statSync(destination).size < fs.statSync(source).size, destination);
    }
});
