// Run from shinobij.client after moving a structure or editing a cedar silhouette.
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { writeFile } from 'node:fs/promises';
import { build } from 'esbuild';
import { chromium } from '@playwright/test';
import sharp from 'sharp';

const client = fileURLToPath(new URL('../', import.meta.url));
const kit = path.join(client, 'public/sector-map/heartwood');
const bundle = await build({
    stdin: { contents: `
        import { CONTINUOUS_WORLD_SPACE as world } from '../shared/continuous-world-layout';
        import { buildWorldNavigation } from '../shared/continuous-world-navigation';
        import { heartwoodTrial } from './src/lib/heartwood-trial';
        import { heartwoodPropAnchors as anchors, heartwoodShadowPlate as plate } from './src/lib/heartwood-prop-anchors';
        window.scene = { world, navigation: buildWorldNavigation(world), heartwoodTrial, anchors, plate };
    `, resolveDir: client, loader: 'ts' },
    write: false, bundle: true, format: 'iife', logLevel: 'silent',
});
const browser = await chromium.launch({headless:true});
try {
    const page = await browser.newPage();
    await page.route('http://heartwood.local/**', async route => {
        const file = new URL(route.request().url()).pathname.slice(1);
        if (!file) return route.fulfill({contentType:'text/html',body:'<!doctype html><title>Heartwood shadow bake</title>'});
        if (!/^[a-z-]+\.webp$/.test(file)) return route.abort();
        return route.fulfill({path:path.join(kit,file),contentType:'image/webp'});
    });
    await page.goto('http://heartwood.local/');
    await page.addScriptTag({content:bundle.outputFiles[0].text});
    const encoded = await page.evaluate(async () => {
        const {world,navigation,heartwoodTrial,anchors,plate} = window.scene;
        const chunk=world.chunks.find(c=>c.sector===15);
        const images=new Map(), silhouettes=new Map();
        const canvas=(w,h)=>{const c=document.createElement('canvas');c.width=w;c.height=h;return c;};
        for(const name of Object.keys(anchors)) {
            const image=new Image(); image.src=name+'.webp'; await image.decode();
            images.set(name,image);
            const ink=canvas(112,112), pen=ink.getContext('2d');
            pen.filter='blur(3px)'; pen.drawImage(image,8,8,96,96); pen.filter='none';
            pen.globalCompositeOperation='source-in'; pen.fillStyle='#263439'; pen.fillRect(0,0,112,112);
            silhouettes.set(image,{ink,anchor:anchors[name]});
        }
        const left=chunk.x+plate.offset,top=chunk.y+plate.offset, size=plate.cells*32;
        const result=canvas(size,size),ctx=result.getContext('2d');
        ctx.scale(32,32);ctx.translate(-left,-top);
        const trial=heartwoodTrial(chunk,world.roads,navigation.terrain,url=>images.get(url.split('/').at(-1).split('.')[0]));
        const recorder={drawImage(image,x,y,w,h) {
            const {ink,anchor:[ax,ay]}=silhouettes.get(image);
            const dx=-w*(ax+1/12),dy=-h*(ay+1/12);
            for(const [width,shear,length,opacity] of [[.94,-.38,-.32,.22],[.68,-.06,-.075,.20]]) {
                ctx.save();ctx.translate(x+w*ax,y+h*ay);
                ctx.globalAlpha=opacity;ctx.transform(width,0,shear,length,0,0);
                ctx.drawImage(ink,dx,dy,w*7/6,h*7/6);ctx.restore();
            }
        }};
        trial.objects(recorder,left,top,left+plate.cells,top+plate.cells,-10000);
        return result.toDataURL().split(',')[1];
    });
    // The crowns keep their full paint resolution. The diffuse ground shadows
    // need only 18 samples per cell even at desktop zoom.
    const out=await sharp(Buffer.from(encoded,'base64')).resize(720,720).webp({quality:43,alphaQuality:39,effort:6}).toBuffer();
    await writeFile(path.join(kit,'precinct-shadows-v1.webp'),out);
    const revision=createHash('sha256').update(out).digest('hex').slice(0,8);
    console.log(`Baked ${out.length} bytes. Set heartwoodShadowPlate.file to precinct-shadows-v1.webp?v=${revision}.`);
} finally {
    await browser.close();
}
