// Run from the repository root with node --import tsx scripts/bake-floodbell-wildlife.mts.
import { build } from 'esbuild';
import { chromium } from '../shinobij.client/node_modules/playwright/index.mjs';
import type { AddressInfo } from 'node:net';
import { createServer as httpServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import sharp from 'sharp';
import { meadowSpecies } from '../shared/first-pact-meadows';

const root=resolve('shinobij.client/public');
const output=resolve('shinobij.client/src/assets/first-pact/journey');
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
        await page.goto('http://127.0.0.1:'+(server.address() as AddressInfo).port);
        for(const [key,{template:species}] of Object.entries(meadowSpecies)){
            if(process.argv.length>2&&!process.argv.slice(2).includes(key))continue;
            const cell=key==='rabbit'?88:key==='heron'?144:112;
            const png=await page.evaluate(async ({species,cell})=>{
                const {loadWildModel}=await import('/model.js');
                const controller=new AbortController(),paint=await loadWildModel(species,controller.signal);
                const sheet=document.createElement('canvas');sheet.width=sheet.height=8*cell;
                const c=sheet.getContext('2d')!;
                let now=0;
                try{
                    for(let face=0;face<8;face++)for(let row=0;row<8;row++){
                        now+=125;
                        const frame=paint(now,row>=4,face*Math.PI/4,false);
                        if(!frame)throw Error('The roster model returned an empty frame');
                        c.drawImage(frame,face*cell,row*cell,cell,cell);
                    }
                }finally{controller.abort();}
                return sheet.toDataURL('image/png').split(',')[1];
            },{species,cell});
            const data=Buffer.from(png,'base64'),raw=await sharp(data).ensureAlpha().raw().toBuffer();
            if(!raw.some((v,i)=>i%4===3&&v>200))throw Error('Transparent '+key+' sheet');
            await sharp(data).webp({quality:68,alphaQuality:88}).toFile(resolve(output,'slipway-'+key+'.webp'));
            console.log(key,cell+' px cells, eight headings, four idle and four walking frames');
        }
    }finally{await browser.close();}
}finally{server.closeAllConnections();server.close();}

