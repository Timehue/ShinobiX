// Whole-roster anatomy audit: every runtime pet model in its idle (and,
// optionally, final death) pose from four fixed angles, tiled into labelled
// contact sheets. The top-down view is the clearest count of tails, wings and
// limbs that leave the body, which is how duplicate appendages baked into the
// generated meshes are found. Local QA only; writes to .tmp/pet-anatomy-audit.
//
//   node scripts/pet-motion-dev.mjs                 (serves petshapeaudit.html on :5199)
//   node ../node_modules/tsx/dist/cli.mjs scripts/capture-pet-roster-anatomy-audit.mjs [--model=a,b] [--clip=idle@0,death@1]
import { chromium } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import sharp from 'sharp';
import { runtimePetModels } from './lib/pet-runtime-audit.mjs';

const argument = (key, fallback) => process.argv.find(a => a.startsWith(`--${key}=`))?.slice(key.length + 3) ?? fallback;
const filter = argument('model')?.split(',');
const base = argument('base-url', 'http://127.0.0.1:5199');
const poses = argument('clip', 'idle@0').split(',').map(entry => { const [clip, at] = entry.split('@'); return { clip, at: Number(at ?? 0) }; });
const views = ['three-quarter', 'side', 'back', 'top'];
const cell = Number(argument('cell', '240'));
const output = resolve(import.meta.dirname, '../.tmp/pet-anatomy-audit');
await mkdir(output, { recursive: true });

// Runtime rows repeat a model for starters/showcases; audit each file once.
const seen = new Set();
const selected = runtimePetModels.filter(row => (!filter || filter.includes(row.pet.id)) && !seen.has(row.model.url) && seen.add(row.model.url));
if (!selected.length) throw Error('Empty pet selection');

const label = text => Buffer.from(`<svg width="${cell * views.length}" height="28" xmlns="http://www.w3.org/2000/svg"><rect width="100%" height="100%" fill="#070b12"/><text x="8" y="20" font-family="Segoe UI,Arial" font-size="16" fill="#e8eefc">${text.replace(/[<&>]/g, '')}</text></svg>`);
const browser = await chromium.launch({ headless: true });
const rows = [], failures = [];
try {
    const page = await browser.newPage({ viewport: { width: 320, height: 320 } });
    page.on('pageerror', error => failures.push(error.message));
    await page.goto(`${base}/petshapeaudit.html`, { waitUntil: 'domcontentloaded', timeout: 120000 });
    await page.waitForFunction(() => !!window.petShapeAudit, {}, { timeout: 120000 });
    for (const row of selected) {
        try {
            const model = await page.evaluate(({ url, yaw }) => window.petShapeAudit.load(url, yaw), { url: row.model.url, yaw: row.model.yawOffset ?? 0 });
            for (const pose of poses) {
                const clip = model.clips.find(c => c.name.split('|').at(-1).toLowerCase() === pose.clip);
                if (!clip) { failures.push(`${row.pet.id}: no ${pose.clip} clip`); continue; }
                const tiles = [];
                for (const view of views) {
                    const url = await page.evaluate(({ name, at, view }) => window.petShapeAudit.render(name, at, view), { name: clip.name, at: pose.at, view });
                    tiles.push(await sharp(Buffer.from(url.split(',')[1], 'base64')).resize(cell, cell).png().toBuffer());
                }
                const strip = await sharp({ create: { width: cell * views.length, height: cell + 28, channels: 3, background: '#101726' } })
                    .composite([{ input: label(`${row.pet.id} | ${row.pet.name} | ${pose.clip}@${pose.at} | ${row.model.url.split('/').pop()}`), left: 0, top: 0 },
                        ...tiles.map((input, i) => ({ input, left: i * cell, top: 28 }))]).png().toBuffer();
                rows.push({ id: row.pet.id, strip });
            }
        } catch (error) { failures.push(`${row.pet.id}: ${error.message}`); }
    }
} finally { await browser.close(); }

const perSheet = 6;
for (let offset = 0; offset < rows.length; offset += perSheet) {
    const page = rows.slice(offset, offset + perSheet);
    await sharp({ create: { width: cell * views.length, height: (cell + 28) * page.length, channels: 3, background: '#070b12' } })
        .composite(page.map((r, i) => ({ input: r.strip, left: 0, top: i * (cell + 28) })))
        .png({ compressionLevel: 7 }).toFile(resolve(output, `sheet-${String(offset / perSheet + 1).padStart(2, '0')}.png`));
}
await writeFile(resolve(output, 'report.json'), JSON.stringify({ models: selected.length, poses, views, failures, order: rows.map(r => r.id) }, null, 2));
console.log(`${rows.length} strips from ${selected.length} models -> ${output}${failures.length ? `\n${failures.length} failures:\n${failures.join('\n')}` : ''}`);
