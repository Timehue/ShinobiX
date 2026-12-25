import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import sharp from 'sharp';
import { menuTextures, menuTextureForDelivery } from './runtime-menu-textures.mjs';

test('production textures preserve dimensions, alpha and sprite edges at full size', async () => {
    const files = new Set();
    for (const { file, quality } of menuTextures) {
        assert.ok(!files.has(file), file);
        files.add(file);
        const original = readFileSync(join(import.meta.dirname, '..', 'shinobij.client/public', file));
        const output = await menuTextureForDelivery(original, quality);
        assert.ok(output.length < original.length, file);
        const pixels = buffer => sharp(buffer).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
        const a = await pixels(original);
        const b = await pixels(output);
        assert.equal(a.info.width, b.info.width, file);
        assert.equal(a.info.height, b.info.height, file);
        // Ignore RGB in invisible pixels. Compare exactly the alpha mask used
        // for compositing and bound the error of the visible colors.
        let error = 0;
        for (let i = 0; i < a.data.length; i += 4) {
            if (a.data[i + 3] !== b.data[i + 3]) assert.fail(`${file} changed transparency at pixel ${i / 4}`);
            const opacity = a.data[i + 3] / 255;
            for (let c = 0; c < 3; c++) error += ((a.data[i + c] - b.data[i + c]) * opacity) ** 2;
        }
        const rms = Math.sqrt(error / (a.info.width * a.info.height * 3));
        assert.ok(rms < 5.5, `${file} has excessive pixel error (${rms})`);
    }
});
