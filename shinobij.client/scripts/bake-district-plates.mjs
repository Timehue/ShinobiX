// Run from shinobij.client: node --import tsx scripts/bake-district-plates.mjs 44
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';
import sharp from 'sharp';
import { districtPaintings } from '../src/lib/painted-districts.ts';

const client = fileURLToPath(new URL('../', import.meta.url));
const sector = Number(process.argv[2]);
const painting = districtPaintings.find(p => p.sector === sector);
if (!painting) throw new Error('Choose a registered district sector number.');
const shadowFile = path.join(client, 'public', painting.shadows.split('?')[0]);
const district = path.basename(path.dirname(shadowFile));
const proof = process.argv[3] ? path.resolve(process.argv[3]) : path.join(client, '../.ci-evidence', district + '-trial');
const images = {};
for (const {source} of painting.scenery) {
    if (!images[source]) {
        const bytes = await readFile(path.join(client, 'public', source.split('?')[0]));
        images[source] = 'data:image/webp;base64,' + bytes.toString('base64');
    }
}
const browser = await chromium.launch();
try {
    const page = await browser.newPage();
    const result = await page.evaluate(async ({painting,images}) => {
        const [left,top,width,height] = painting.shadowRect ?? painting.rect;
        const art = new Map();
        for (const [source,url] of Object.entries(images)) {
            const image = new Image();
            image.src = url;
            await image.decode();
            art.set(source,image);
        }
        function surface(w,h) {
            const canvas = document.createElement('canvas');
            canvas.width = w; canvas.height = h;
            return canvas;
        }
        const shadowScale = 36, depthScale = 80;
        const shadow = surface(width*shadowScale,height*shadowScale);
        const cast = shadow.getContext('2d');
        cast.scale(shadowScale,shadowScale); cast.translate(-left,-top);
        const depth = surface(width*depthScale,height*depthScale);
        const labels = depth.getContext('2d').createImageData(depth.width,depth.height);
        const sorted = [...painting.scenery].sort((a,b) => a.y-b.y);
        const report = [];
        for (const p of sorted) {
            const image = art.get(p.source);
            // Diffuse and close contact passes use the sun and projection used
            // for Heartwood. The wide gate keeps its contact under both feet.
            if (!p.groundShadow) {
                const ink = surface(112,112), g = ink.getContext('2d');
                g.filter='blur(3px)';
                if(p.crop) g.drawImage(image,...p.crop,8,8,96,96);
                else g.drawImage(image,8,8,96,96);
                g.filter='none';
                g.globalCompositeOperation='source-in'; g.fillStyle='#263439'; g.fillRect(0,0,112,112);
                for(const [stretch,shear,length,opacity] of [[.94,-.38,-.32,.22],[.68,-.06,-.075,.20]]) {
                    cast.save(); cast.translate(p.x,p.y); cast.globalAlpha=opacity;
                    cast.transform(p.posts ? 1 : stretch,0,shear,length,0,0);
                    cast.drawImage(ink,-p.width*(p.anchorX+1/12),-p.height*(p.anchorY+1/12),p.width*7/6,p.height*7/6);
                    cast.restore();
                }
            }
            const x=(p.x-left-p.width*p.anchorX)*depthScale, y=(p.y-top-p.height*p.anchorY)*depthScale;
            const ix=Math.floor(x), iy=Math.floor(y);
            const mask=surface(Math.ceil(x-ix+p.width*depthScale),Math.ceil(y-iy+p.height*depthScale));
            const m=mask.getContext('2d',{willReadFrequently:true});
            if(p.crop) m.drawImage(image,...p.crop,x-ix,y-iy,p.width*depthScale,p.height*depthScale);
            else m.drawImage(image,x-ix,y-iy,p.width*depthScale,p.height*depthScale);
            const alpha=m.getImageData(0,0,mask.width,mask.height).data;
            const feet=(p.posts ?? [p.anchorX]).map(ax=>({
                x:(p.x-left+(ax-p.anchorX)*p.width)*depthScale-ix,
                y:(p.y-top)*depthScale-iy, nearest:Infinity,
            }));
            const value=1+Math.round(65534*Math.max(0,Math.min(1,(p.y-top)/height)));
            let painted=0;
            for(let j=0;j<mask.height;j++) for(let i=0;i<mask.width;i++) {
                const x=ix+i,y=iy+j,a=alpha[4*(j*mask.width+i)+3];
                if(a<24 || x<0 || y<0 || x>=depth.width || y>=depth.height) continue;
                const at=4*(y*depth.width+x);
                labels.data[at]=value>>>8;
                labels.data[at+1]=value&255;
                labels.data[at+3]=255;
                painted++;
                if(a>=128) for(const foot of feet) {
                    const d=(i+.5-foot.x)**2+(j+.5-foot.y)**2;
                    if(d<foot.nearest) foot.nearest=d;
                }
            }
            if(!painted) throw Error('Empty or off-plate scenery: '+p.source);
            report.push({source:p.source,foot:[p.x,p.y],depthValue:value,coveredPixels:painted,
                feetDistanceToOpaqueInkInCells:feet.map(f=>Number((Math.sqrt(f.nearest)/depthScale).toFixed(3)))});
        }
        depth.getContext('2d').putImageData(labels,0,0);
        return {shadow:shadow.toDataURL().split(',')[1], depth:depth.toDataURL().split(',')[1],
            depthScale,report};
    },{painting:{rect:painting.rect,shadowRect:painting.shadowRect,scenery:painting.scenery},images});
    const rect=painting.shadowRect ?? painting.rect;
    const shadow=await sharp(Buffer.from(result.shadow,'base64')).resize(rect[2]*18,rect[3]*18)
        .webp({quality:43,alphaQuality:39,effort:6}).toBuffer();
    await writeFile(shadowFile,shadow);
    await mkdir(proof,{recursive:true});
    // Carry the two depth bytes through the browser canvas without blending
    // adjacent foot levels. Some adjoining structures differ by only .01 cell.
    const {data,info}=await sharp(Buffer.from(result.depth,'base64')).ensureAlpha().raw().toBuffer({resolveWithObject:true});
    const feet=new Uint16Array(info.width*info.height);
    for(let i=0;i<feet.length;i++) feet[i]=(data[i*4]<<8)|data[i*4+1];
    await sharp(feet,{raw:{width:info.width,height:info.height,channels:1}})
        .toColourspace('grey16').png({compressionLevel:9}).toFile(path.join(proof,'depth.png'));
    const metadata={sector,rect,depthPixelsPerCell:result.depthScale,sourceAlphaThreshold:24,
        encoding:'Zero is empty. 1 to 65535 map the plate’s north and south edges to the foremost covered object’s local foot y. Openings retain the underlying depth.',
        northY:rect[1],southY:rect[1]+rect[3],stepInCells:rect[3]/65534,
        shadowBytes:shadow.length,scenery:result.report};
    await writeFile(path.join(proof,'depth.json'),JSON.stringify(metadata,null,2)+'\n');
    console.log('Sector '+sector+': '+shadow.length+' shadow bytes, '+result.report.length+' scenery pieces. '+proof);
} finally {
    await browser.close();
}
