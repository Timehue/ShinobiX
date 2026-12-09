// Run with node scripts/gen-painted-sector-previews.mjs from the client.
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { build } from 'esbuild';
import sharp from 'sharp';

const client = fileURLToPath(new URL('../', import.meta.url));
const publicDir = path.join(client,'public');
const folder = path.join(publicDir,'sector-map/previews');
const script = await build({
    entryPoints: [path.join(client,'scripts/render-painted-preview.ts')], bundle: true, write: false,
    format: 'iife', globalName: 'AtlasPainter', platform: 'browser',
    define: {'import.meta.env.DEV': 'false', 'process.env.NODE_ENV': '"production"'},
});
const browser = await chromium.launch();
try {
    const page = await browser.newPage();
    await page.route('**/*', async route => {
        const url = new URL(route.request().url());
        if (url.origin !== 'http://atlas.test') return route.abort();
        if (url.pathname === '/') return route.fulfill({contentType:'text/html',body:'<!doctype html><title>Sector preview authoring</title>'});
        if (!/^\/(?:sector-map|sector-buildings|landmarks|sector-life)\/[\w./-]+\.(?:avif|webp|png)$/.test(url.pathname)) return route.abort();
        return route.fulfill({path: path.join(publicDir,url.pathname)});
    });
    await page.goto('http://atlas.test/');
    await page.addScriptTag({content:script.outputFiles[0].text});
    const {sectors,stateful,retiredBoards} = await page.evaluate(() => {
        const {sectors,stateful,retiredBoards} = globalThis.AtlasPainter;
        return {sectors,stateful,retiredBoards};
    });
    await mkdir(folder,{recursive:true});
    const versions = {};
    for (const sector of sectors) {
        const encoded = await page.evaluate(id => globalThis.AtlasPainter.render(id),sector);
        const buffer = await sharp(Buffer.from(encoded,'base64')).webp({quality:52,effort:5}).toBuffer();
        versions[sector] = createHash('sha256').update(buffer).digest('hex').slice(0,8);
        await writeFile(path.join(folder,'p'+sector+'.webp'),buffer);
    }
    const fallback = await sharp(path.join(publicDir,'sector-map/world-terrain/meadow.webp')).resize(128,128)
        .webp({quality:42,effort:5}).toBuffer();
    await writeFile(path.join(folder,'terrain.webp'),fallback);
    await writeFile(path.join(client,'src/data/painted-sector-previews.json'),JSON.stringify({versions,stateful},null,2)+'\n');
    const retirementList = path.join(client,'scripts/retired-sector-art.json');
    const previous = JSON.parse(await readFile(retirementList,'utf8'));
    const otherArt = previous.filter(file => !/^sector-map\/(?:s\d+|thumbs\/s\d+-[a-f0-9]+)\.webp$/.test(file));
    await writeFile(retirementList,JSON.stringify([...otherArt,...retiredBoards],null,4)+'\n');
    console.log('Generated',sectors.length,'painted boards and one terrain fallback.');
} finally {
    await browser.close();
}
