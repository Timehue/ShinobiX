// Time-lapse of the PRODUCTION PetModel3D (clip + host choreography) for one
// motion. The page runs in real time from the moment the model mounts (the
// preview's frozen `time` mode stops every filtered host layer, so it cannot
// show a fall), and frames are grabbed at the requested ages.
// Local QA only; writes to .tmp/pet-motion-timelapse.
//   node scripts/capture-pet-motion-timelapse.mjs --pet=legendary-8 --motion=dead [--times=0,.2,.4] [--view=front]
import { chromium } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import sharp from 'sharp';

const argument = (key, fallback) => process.argv.find(a => a.startsWith(`--${key}=`))?.slice(key.length + 3) ?? fallback;
const base = argument('base-url', 'http://127.0.0.1:5199');
const pets = argument('pet', 'legendary-8').split(',');
const motion = argument('motion', 'dead');
const view = argument('view', '');
const extra = argument('query', '');
const times = argument('times', '0,.15,.3,.45,.6,.8,1.1,1.6,2.4').split(',').map(Number);
const label = argument('label', motion);
const cell = 300;
const output = resolve(import.meta.dirname, '../.tmp/pet-motion-timelapse');
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ headless: true });
try {
    const page = await browser.newPage({ viewport: { width: 900, height: 640 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    for (const pet of pets) {
        await page.goto(`${base}/petmotionpreview.html?pet=${pet}&motion=${motion}&quality=low${view ? `&view=${view}` : ''}${extra ? `&${extra}` : ''}`, { waitUntil: 'domcontentloaded', timeout: 180000 });
        await page.waitForFunction(() => document.querySelector('canvas')?.dataset.motionAge !== undefined, {}, { timeout: 120000 });
        const tiles = [];
        for (const time of times) {
            await page.waitForFunction(t => Number(document.querySelector('canvas').dataset.motionAge) >= t, time, { timeout: 30000 });
            const shot = await page.locator('canvas').screenshot();
            const meta = await sharp(shot).metadata();
            const side = Math.min(meta.width, meta.height);
            const age = await page.evaluate(() => Number(document.querySelector('canvas').dataset.motionAge).toFixed(2));
            const tag = Buffer.from(`<svg width="${cell}" height="24" xmlns="http://www.w3.org/2000/svg"><text x="6" y="18" font-family="Arial" font-size="15" fill="#fff">${motion} t=${age}s</text></svg>`);
            tiles.push(await sharp(await sharp(shot).extract({ left: Math.round((meta.width - side) / 2), top: Math.round((meta.height - side) / 2), width: side, height: side }).resize(cell, cell).png().toBuffer())
                .composite([{ input: tag, left: 0, top: 0 }]).png().toBuffer());
        }
        const file = resolve(output, `${pet}-${label}.png`);
        await sharp({ create: { width: cell * tiles.length, height: cell, channels: 3, background: '#000' } })
            .composite(tiles.map((input, i) => ({ input, left: i * cell, top: 0 }))).png().toFile(file);
        console.log(file);
    }
    if (errors.length) console.log(errors.join('\n'));
} finally { await browser.close(); }
