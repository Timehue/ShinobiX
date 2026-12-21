// Usage: node scripts/combat-motion/brushes.mjs elements.png dark.png weapons.png blows.png impact-elements.png impact-arcane.png impact-weapons.png
// The 16 attack and defense rows and 12 impacts each play four frames in
// battlefield-strikes.ts. Leave transparent margins around the brush tips.
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const files = process.argv.slice(2);
if (files.length !== 7) throw Error('Supply seven square RGBA effect sheets');
const pack = async (side, name, quality) => {
    const layers = await Promise.all(files.map(async (file, row) => {
        const image = sharp(file);
        const { width, height, hasAlpha } = await image.metadata();
        if (width !== height || width < side || !hasAlpha) throw Error('Check effect sheet ' + (row + 1));
        const input = await image.resize(side, side).png().toBuffer();
        return { input, left: 0, top: row * side };
    }));
    const target = fileURLToPath(new URL('../../shinobij.client/src/assets/' + name, import.meta.url));
    const info = await sharp({ create: {
        width: side, height: side * files.length, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 },
    } }).composite(layers).webp({ quality, effort: 6, smartSubsample: true }).toFile(target);
    console.log(name, 'packed', files.length * 16, 'frames in', info.size, 'bytes.');
};

await pack(512, 'combat-strokes.webp', 90);
await pack(256, 'combat-strokes-lite.webp', 82);
