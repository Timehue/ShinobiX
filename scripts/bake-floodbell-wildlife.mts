// Run from the repository root with node --import tsx scripts/bake-floodbell-wildlife.mts.
import { build } from 'esbuild';
import { chromium } from '../shinobij.client/node_modules/playwright/index.mjs';
import type { AddressInfo } from 'node:net';
import { createServer as httpServer } from 'node:http';
import { mkdir, readFile } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import sharp from 'sharp';
import { scaleByName, wildSheetName } from '../shared/first-pact-meadows';
import { PET_TACTICS_IDENTITIES } from '../shared/pet-tactics-catalog';

const root=resolve('shinobij.client/public');
// Keep reference renders separate from the painted runtime sheets packed by pack-field-pets.mts.
const output=resolve('.ci-evidence/field-models');
await mkdir(output,{recursive:true});
const bundle=await build({
    entryPoints:['shinobij.client/src/screens/first-pact/journey-wild-model.ts'],
    bundle:true,format:'esm',platform:'browser',write:false,logLevel:'silent',
});
const server=httpServer(async (req,res)=>{
    const path=new URL(req.url!,'http://localhost').pathname;
    if(path==='/'){res.end('<body></body>');return;}
    if(path==='/model.js'){
        res.setHeader('Content-Type','text/javascript');res.end(bundle.outputFiles[0].contents);return;
    }
    try{
        const file=resolve(root,'.'+path);
        if(!file.startsWith(root+sep))throw Error('Outside the model directory');
        res.end(await readFile(file));
    }catch{res.writeHead(404).end();}
});
await new Promise<void>(ready=>server.listen(0,'127.0.0.1',ready));
try{
    const browser=await chromium.launch({args:['--enable-unsafe-swiftshader']});
    try{
        const page=await browser.newPage();
        await page.addInitScript('globalThis.__name = fn => fn');
        await page.goto('http://127.0.0.1:'+(server.address() as AddressInfo).port);
        for(const [species,name] of PET_TACTICS_IDENTITIES){
            const key=wildSheetName(species);
            if(process.argv.length>2&&!process.argv.slice(2).some(arg=>arg===key||arg===species))continue;
            const cell=Math.ceil(((scaleByName[name]??.9)*82+12)/4)*4;
            const png=await page.evaluate(async ({species,cell})=>{
                const {loadWildModel}=await import('/model.js');
                const controller=new AbortController(),pixels=320;
                const paint=await loadWildModel(species,controller.signal,pixels);
                const sheet=document.createElement('canvas');sheet.width=sheet.height=8*cell;
                const out=sheet.getContext('2d')!;
                out.imageSmoothingQuality='high';
                const scratch=document.createElement('canvas');scratch.width=scratch.height=pixels;
                const ctx=scratch.getContext('2d',{willReadFrequently:true})!;
                const bounds=Array.from({length:8},()=>({l:pixels,t:pixels,r:0,b:0}));
                let now=0;
                function pose(face:number,row:number){
                    const frame=paint(now+=125,row>=4,face*Math.PI/4,false,(row%4)/4);
                    if(!frame)throw Error('Missing model frame for '+species);
                    return frame;
                }
                try{
                    // Find the visible animal, including its whole gait, independently for each heading.
                    // One common pixel scale keeps it from growing as it turns or breathing at every step.
                    for(let face=0;face<8;face++)for(let row=0;row<8;row++){
                        ctx.clearRect(0,0,pixels,pixels);ctx.drawImage(pose(face,row),0,0);
                        const rgba=ctx.getImageData(0,0,pixels,pixels).data,b=bounds[face];
                        let ink=0;
                        for(let y=0;y<pixels;y++)for(let x=0;x<pixels;x++){
                            if(rgba[(y*pixels+x)*4+3]<24)continue;
                            b.l=Math.min(b.l,x);b.r=Math.max(b.r,x);b.t=Math.min(b.t,y);b.b=Math.max(b.b,y);ink++;
                        }
                        if(!ink)throw Error('Empty silhouette '+species+' '+face+'/'+row);
                    }
                    const span=Math.max(...bounds.map(b=>Math.max(b.r-b.l+1,b.b-b.t+1)));
                    const ratio=(cell-4)/span;
                    for(let face=0;face<8;face++)for(let row=0;row<8;row++){
                        const b=bounds[face],w=b.r-b.l+1,h=b.b-b.t+1;
                        out.drawImage(pose(face,row),b.l,b.t,w,h,(face+.5)*cell-w*ratio/2,(row+1)*cell-2-h*ratio,w*ratio,h*ratio);
                    }
                }finally{controller.abort();}
                return sheet.toDataURL('image/png').split(',')[1];
            },{species,cell});
            const {size}=await sharp(Buffer.from(png,'base64')).webp({quality:72,alphaQuality:92}).toFile(resolve(output,key+'.webp'));
            console.log(key,cell+' px cells',size+' installed bytes');
        }
    }finally{await browser.close();}
}finally{server.closeAllConnections();server.close();}

